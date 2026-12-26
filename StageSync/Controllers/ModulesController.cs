using System.Linq;
using System;
using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Text;
using System.Globalization;
using System.Collections.Generic;
using System.IO;
using System.Web;
using System.Web.Helpers;
using System.Web.Mvc;
using StageSync.Models.Context;
using StageSync.Models.Tables;
using Org.BouncyCastle.Crypto.Generators;

namespace StageSync.Controllers
{
    public class ModulesController : Controller
    {
        private const string AdminCookie = "StageSyncAdmin";
        private const string PerformerSessionKey = "StageSyncPerformerID";
        private static readonly object LoginLock = new object();
        private static readonly Dictionary<string, LoginWindow> LoginWindows = new Dictionary<string, LoginWindow>();
        private sealed class LoginWindow { public DateTime Until; public int Count; }
        private static bool AllowLoginAttempt(string address)
        {
            var now = DateTime.UtcNow;
            lock (LoginLock)
            {
                LoginWindow window;
                if (!LoginWindows.TryGetValue(address, out window) || window.Until <= now)
                {
                    foreach (var key in LoginWindows.Where(p => p.Value.Until <= now).Select(p => p.Key).ToList()) LoginWindows.Remove(key);
                    if (LoginWindows.Count >= 10000) return false;
                    LoginWindows[address] = window = new LoginWindow { Until = now.AddMinutes(15) };
                }
                if (window.Count >= 10) return false;
                window.Count++;
                return true;
            }
        }
        private static string TokenDigest(string value)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-", "").ToLowerInvariant();
        }
        private static DateTime PhilippinesNow()
        {
            return DateTime.UtcNow.AddHours(8);
        }
        private static string ResolveAdminRole(StageSyncContext db, TblAdminsModel admin)
        {
            if (admin == null) return null;
            if (admin.roleID.HasValue)
            {
                var roleName = db.tbl_admin_roles.Where(r => r.roleID == admin.roleID.Value)
                    .Select(r => r.roleName).FirstOrDefault();
                if (!string.IsNullOrEmpty(roleName)) return roleName;
            }
            return admin.role;
        }
        private static bool IsDashboardAdminRole(string role)
        {
            return role == "Admin" || role == "Super Admin";
        }
        private static bool IsSuperAdminRole(string role)
        {
            return role == "Super Admin";
        }
        private TblAdminsModel CurrentAdmin(StageSyncContext db)
        {
            var cookie = Request.Cookies[AdminCookie];
            if (cookie == null || !Regex.IsMatch(cookie.Value ?? "", "^[A-Za-z0-9_-]{43}$")) return null;
            string digest = TokenDigest(cookie.Value);
            DateTime now = DateTime.UtcNow;
            var admin = (from s in db.tbl_admin_sessions join a in db.tbl_admins on s.adminID equals a.adminID
                         where s.sessionToken == digest && s.expiresAt > now select a).FirstOrDefault();
            return admin != null && IsDashboardAdminRole(ResolveAdminRole(db, admin)) ? admin : null;
        }
        private TblPerformersModel CurrentPerformer(StageSyncContext db)
        {
            var id = Session[PerformerSessionKey] as int?;
            if (!id.HasValue) return null;
            var performer = db.tbl_performers.SingleOrDefault(p => p.performerID == id.Value);
            return performer != null && (performer.statusID.HasValue
                ? db.tbl_performer_statuses.Any(s => s.statusID == performer.statusID.Value && s.statusName == "Active")
                : performer.status == "Active") ? performer : null;
        }
        private ActionResult Denied()
        {
            Response.StatusCode = 401;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { message = "Authentication required or the session has expired." }, JsonRequestBehavior.AllowGet);
        }
        private ActionResult JsonFailure(int statusCode, string message)
        {
            Response.StatusCode = statusCode;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { message = message });
        }
        private ActionResult Forbidden(string message)
        {
            Response.StatusCode = 403;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { message = message });
        }
        private ActionResult Conflict(string message)
        {
            Response.StatusCode = 409;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { message = message });
        }
        public sealed class AdminLoginRequest { public string username { get; set; } public string password { get; set; } }
        public sealed class PerformerLoginRequest { public string username { get; set; } public string password { get; set; } }
        [HttpGet]
        public ActionResult AdminAntiforgeryToken()
        {
            if (!Request.IsSecureConnection) return new HttpStatusCodeResult(403);
            string oldCookie = Request.Cookies[AntiForgeryConfig.CookieName]?.Value;
            string newCookie, formToken;
            AntiForgery.GetTokens(oldCookie, out newCookie, out formToken);
            if (newCookie != null) Response.Cookies.Add(new HttpCookie(AntiForgeryConfig.CookieName, newCookie) { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/" });
            Response.Cache.SetCacheability(HttpCacheability.NoCache);
            Response.Cache.SetNoStore();
            return Json(new { token = formToken }, JsonRequestBehavior.AllowGet);
        }
        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult AdminLogin(AdminLoginRequest input)
        {
            if (!Request.IsSecureConnection) return new HttpStatusCodeResult(403, "HTTPS required");
            if (input == null || String.IsNullOrWhiteSpace(input.username) || input.username.Length > 50 ||
                String.IsNullOrEmpty(input.password) || input.password.Length > 128) return new HttpStatusCodeResult(400);
            if (!AllowLoginAttempt(Request.UserHostAddress ?? "unknown")) return new HttpStatusCodeResult(429, "Too many attempts; try again later.");
            using (var db = new StageSyncContext())
            {
                var admin = db.tbl_admins.SingleOrDefault(a => a.username == input.username);
                string roleName = ResolveAdminRole(db, admin);
                bool verified = false;
                if (admin != null && IsDashboardAdminRole(roleName))
                    try { verified = admin.passwordHash.StartsWith("$2")
                            ? OpenBsdBCrypt.CheckPassword(admin.passwordHash, input.password.ToCharArray())
                            : Crypto.VerifyHashedPassword(admin.passwordHash, input.password); }
                    catch (Exception) { verified = false; }
                if (!verified) { Response.StatusCode = 401; Response.TrySkipIisCustomErrors = true; return Json(new { message = "Invalid credentials." }); }
                Session.Clear();
                Session.Abandon();
                // Dual-write role consistency during transition (legacy role + roleID).
                if (admin.roleID == null || admin.role != roleName)
                {
                    var role = db.tbl_admin_roles.SingleOrDefault(r => r.roleName == roleName);
                    if (role != null) { admin.roleID = role.roleID; admin.role = role.roleName; admin.updatedAt = DateTime.UtcNow; }
                }
                byte[] bytes = new byte[32];
                using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
                string token = Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
                DateTime now = DateTime.UtcNow;
                db.tbl_admin_sessions.Add(new TblAdminSessionsModel { adminID = admin.adminID, sessionToken = TokenDigest(token), expiresAt = now.AddHours(2), createdAt = now, updatedAt = now });
                db.SaveChanges();
                var cookie = new HttpCookie(AdminCookie, token) { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/", Expires = now.AddHours(2) };
                Response.Cookies.Add(cookie);
                return Json(new { message = "Signed in.", role = roleName });
            }
        }
        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult AdminLogout()
        {
            using (var db = new StageSyncContext())
            {
                var cookie = Request.Cookies[AdminCookie];
                if (cookie != null && Regex.IsMatch(cookie.Value ?? "", "^[A-Za-z0-9_-]{43}$"))
                {
                    var digest = TokenDigest(cookie.Value);
                    var session = db.tbl_admin_sessions.FirstOrDefault(s => s.sessionToken == digest);
                    if (session != null) { session.expiresAt = DateTime.UtcNow; session.updatedAt = DateTime.UtcNow; db.SaveChanges(); }
                }
            }
            Response.Cookies.Add(new HttpCookie(AdminCookie, "") { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/", Expires = DateTime.UtcNow.AddDays(-1) });
            return Json(new { message = "Signed out." });
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult PerformerLogin(PerformerLoginRequest input)
        {
            if (!Request.IsSecureConnection) return new HttpStatusCodeResult(403, "HTTPS required");
            if (input == null || String.IsNullOrWhiteSpace(input.username) || input.username.Trim().Length > 50 ||
                String.IsNullOrEmpty(input.password) || input.password.Length > 128) return new HttpStatusCodeResult(400);
            if (!AllowLoginAttempt(Request.UserHostAddress ?? "unknown")) return new HttpStatusCodeResult(429);
            using (var db = new StageSyncContext())
            {
                string username = input.username.Trim();
                var performer = db.tbl_performers.SingleOrDefault(p => p.username == username);
                bool active = performer != null && (performer.statusID.HasValue
                    ? db.tbl_performer_statuses.Any(s => s.statusID == performer.statusID.Value && s.statusName == "Active")
                    : performer.status == "Active");
                bool verified = false;
                if (active)
                    try { verified = Crypto.VerifyHashedPassword(performer.passwordHash, input.password); }
                    catch (Exception) { verified = false; }
                if (!verified) { Response.StatusCode = 401; Response.TrySkipIisCustomErrors = true; return Json(new { message = "Invalid credentials or inactive account." }); }
                var adminCookie = Request.Cookies[AdminCookie];
                if (adminCookie != null && Regex.IsMatch(adminCookie.Value ?? "", "^[A-Za-z0-9_-]{43}$"))
                {
                    string digest = TokenDigest(adminCookie.Value);
                    var adminSession = db.tbl_admin_sessions.FirstOrDefault(s => s.sessionToken == digest);
                    if (adminSession != null) { adminSession.expiresAt = DateTime.UtcNow; adminSession.updatedAt = DateTime.UtcNow; db.SaveChanges(); }
                    Response.Cookies.Add(new HttpCookie(AdminCookie, "") { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/", Expires = DateTime.UtcNow.AddDays(-1) });
                }
                Session.Clear();
                Session[PerformerSessionKey] = performer.performerID;
                Session.Timeout = 120;
                return Json(new { message = "Signed in." });
            }
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult Logout()
        {
            Session.Clear();
            Session.Abandon();
            using (var db = new StageSyncContext())
            {
                var cookie = Request.Cookies[AdminCookie];
                if (cookie != null && Regex.IsMatch(cookie.Value ?? "", "^[A-Za-z0-9_-]{43}$"))
                {
                    var item = db.tbl_admin_sessions.FirstOrDefault(s => s.sessionToken == TokenDigest(cookie.Value));
                    if (item != null) { item.expiresAt = DateTime.UtcNow; item.updatedAt = DateTime.UtcNow; db.SaveChanges(); }
                }
            }
            return Json(new { message = "Signed out." });
        }

        [HttpGet]
        public ActionResult AdminPage()
        {
            using (var db = new StageSyncContext())
                if (CurrentAdmin(db) == null) return RedirectToAction("LoginPage");
            return View("~/Views/Modules/AdminPage.cshtml");
        }

        [HttpGet]
        public ActionResult ReservationPage()
        {
            using (var db = new StageSyncContext())
                if (CurrentPerformer(db) == null) return RedirectToAction("LoginPage");
            return View();
        }

        [HttpGet]
        public ActionResult AvailableStages()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentPerformer(db) == null) return Denied();
                var list = db.tbl_stages.Where(s => s.statusID.HasValue
                        ? db.tbl_stage_statuses.Any(status => status.statusID == s.statusID.Value && status.statusName == "Open")
                        : s.status == "Open")
                    .Select(s => new { s.stageID, s.stageName, s.capacity, s.hourlyRate }).ToList();
                return Json(list, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AvailableSchedules(int stageID)
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentPerformer(db) == null) return Denied();
                if (stageID <= 0) return new HttpStatusCodeResult(400);

                var selectedStage = db.tbl_stages.AsNoTracking().Where(stage => stage.stageID == stageID)
                    .Select(stage => new { stage.statusID, stage.status }).SingleOrDefault();
                if (selectedStage == null) return Json(new object[0], JsonRequestBehavior.AllowGet);
                bool stageIsOpen = selectedStage.statusID.HasValue
                    ? db.tbl_stage_statuses.AsNoTracking().Any(status => status.statusID == selectedStage.statusID.Value && status.statusName == "Open")
                    : selectedStage.status == "Open";
                if (!stageIsOpen) return Json(new object[0], JsonRequestBehavior.AllowGet);

                int availableStatusID = db.tbl_schedule_statuses.AsNoTracking()
                    .Where(status => status.statusName == "Available").Select(status => status.statusID).FirstOrDefault();
                int pendingStatusID = db.tbl_booking_statuses.AsNoTracking()
                    .Where(status => status.statusName == "Pending").Select(status => status.statusID).FirstOrDefault();
                var philippinesNow = PhilippinesNow();
                var today = philippinesNow.Date;
                var now = philippinesNow.TimeOfDay;
                var scheduleQuery = db.tbl_stage_schedules.AsNoTracking().Where(s => s.stageID == stageID &&
                        (s.scheduleDate > today || (s.scheduleDate == today && s.startTime > now)) &&
                        ((availableStatusID > 0 && s.statusID == availableStatusID) || (!s.statusID.HasValue && s.status == "Available")) &&
                        !db.tbl_booking_requests.Any(b => b.scheduleID == s.scheduleID &&
                            ((pendingStatusID > 0 && b.statusID == pendingStatusID) || (!b.statusID.HasValue && b.status == "Pending"))))
                    .OrderBy(s => s.scheduleDate).ThenBy(s => s.startTime)
                    .Select(s => new { s.scheduleID, s.scheduleDate, s.startTime, s.endTime });
                var scheduleRows = scheduleQuery.ToList();
                var slots = scheduleRows.Select(s => new { s.scheduleID, scheduleDate = FormatDate(s.scheduleDate),
                    startTime = FormatTime(s.startTime), endTime = FormatTime(s.endTime) }).ToList();
                return Json(slots, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult MyReservations()
        {
            using (var db = new StageSyncContext())
            {
                var performer = CurrentPerformer(db);
                if (performer == null) return Denied();
                var list = (from b in db.tbl_booking_requests join sc in db.tbl_stage_schedules on b.scheduleID equals sc.scheduleID
                            join st in db.tbl_stages on sc.stageID equals st.stageID where b.performerID == performer.performerID
                            orderby sc.scheduleDate descending select new { b.bookingID, b.eventTitle, b.attendees, st.stageName, sc.scheduleDate, sc.startTime, sc.endTime, b.totalAmount,
                                status = b.statusID.HasValue ? db.tbl_booking_statuses.Where(status => status.statusID == b.statusID.Value).Select(status => status.statusName).FirstOrDefault() : b.status,
                                b.remarks }).ToList()
                            .Select(b => new { b.bookingID, b.eventTitle, b.attendees, b.stageName, scheduleDate = FormatDate(b.scheduleDate), startTime = FormatTime(b.startTime), endTime = FormatTime(b.endTime), b.totalAmount, b.status, b.remarks }).ToList();
                return Json(list, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AdminReservations()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                var list = (from b in db.tbl_booking_requests join sc in db.tbl_stage_schedules on b.scheduleID equals sc.scheduleID
                            join st in db.tbl_stages on sc.stageID equals st.stageID join p in db.tbl_performers on b.performerID equals p.performerID
                            join pt in db.tbl_performer_types on p.typeID equals pt.typeID
                            orderby sc.scheduleDate descending select new { b.bookingID, b.eventTitle, b.attendees, b.totalAmount,
                                status = b.statusID.HasValue ? db.tbl_booking_statuses.Where(x => x.statusID == b.statusID.Value).Select(x => x.statusName).FirstOrDefault() : b.status,
                                b.remarks, performer = p.firstName + " " + p.lastName, p.username, performerType = pt.typeName,
                                st.stageName, sc.scheduleDate, sc.startTime, sc.endTime }).ToList()
                            .Select(b => new { b.bookingID, b.eventTitle, b.attendees, b.totalAmount, b.status, b.remarks, b.performer, b.username, b.performerType,
                        b.stageName, scheduleDate = FormatDate(b.scheduleDate), startTime = FormatTime(b.startTime), endTime = FormatTime(b.endTime),
                        isExpired = b.status == "Pending" && (b.scheduleDate.Date < PhilippinesNow().Date ||
                            (b.scheduleDate.Date == PhilippinesNow().Date && b.startTime <= PhilippinesNow().TimeOfDay)) }).ToList();
                return Json(list, JsonRequestBehavior.AllowGet);
            }
        }

        private static string FormatTime(TimeSpan value)
        {
            return DateTime.Today.Add(value).ToString("h:mm tt", CultureInfo.InvariantCulture);
        }

        private static string FormatDate(DateTime value)
        {
            return value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        [HttpGet]
        public ActionResult AdminDashboardSummary()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                DateTime today = DateTime.UtcNow.AddHours(8).Date;
                DateTime monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
                DateTime firstWeek = monday.AddDays(-49);
                DateTime rangeStartUtc = firstWeek.AddHours(-8);
                DateTime rangeEndUtc = monday.AddDays(7).AddHours(-8);
                var rawBookingDates = db.tbl_booking_requests
                    .Where(b => b.createdAt.HasValue
                        && b.createdAt.Value >= rangeStartUtc
                        && b.createdAt.Value < rangeEndUtc)
                    .Select(b => b.createdAt)
                    .ToList();
                var bookingDates = rawBookingDates
                    .Where(d => d.HasValue)
                    .Select(d => d.Value.AddHours(8).Date)
                    .ToList();
                var weeks = Enumerable.Range(0, 8).Select(i => {
                    DateTime weekStart = firstWeek.AddDays(i * 7);
                    return new { weekStart = weekStart.ToString("yyyy-MM-dd"), bookings = bookingDates.Count(d => d >= weekStart && d < weekStart.AddDays(7)) };
                }).ToList();
                var approved = (from b in db.tbl_booking_requests
                                where b.statusID.HasValue
                                    ? db.tbl_booking_statuses.Any(status => status.statusID == b.statusID.Value && status.statusName == "Approved")
                                    : b.status == "Approved"
                                join sc in db.tbl_stage_schedules on b.scheduleID equals sc.scheduleID
                                join stage in db.tbl_stages on sc.stageID equals stage.stageID
                                select new { stage.stageName, b.totalAmount }).ToList();
                var estimateByStage = approved.GroupBy(b => b.stageName).Select(g => new { stageName = g.Key, estimate = g.Sum(b => b.totalAmount) }).ToList();
                int totalPerformers = db.tbl_performers.Count();
                int activePerformers = db.tbl_performers.Count(p => p.statusID.HasValue
                    ? db.tbl_performer_statuses.Any(status => status.statusID == p.statusID.Value && status.statusName == "Active")
                    : p.status == "Active");
                int totalReservations = db.tbl_booking_requests.Count();
                int pendingReservations = db.tbl_booking_requests.Count(b => b.statusID.HasValue
                    ? db.tbl_booking_statuses.Any(status => status.statusID == b.statusID.Value && status.statusName == "Pending")
                    : b.status == "Pending");
                return Json(new { totalPerformers, activePerformers, totalReservations, pendingReservations,
                    approvedReservationEstimate = approved.Sum(b => b.totalAmount), weeks, estimateByStage }, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AdminEstimateReport(string startDate, string endDate)
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                DateTime start, end;
                if (!DateTime.TryParseExact(startDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out start) ||
                    !DateTime.TryParseExact(endDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out end) || end < start || (end - start).TotalDays > 3660)
                    return new HttpStatusCodeResult(400);
                DateTime endExclusive = end.Date.AddDays(1);
                var raw = (from booking in db.tbl_booking_requests
                           join schedule in db.tbl_stage_schedules on booking.scheduleID equals schedule.scheduleID
                           join stage in db.tbl_stages on schedule.stageID equals stage.stageID
                           join performer in db.tbl_performers on booking.performerID equals performer.performerID
                           where schedule.scheduleDate >= start.Date && schedule.scheduleDate < endExclusive &&
                               (booking.statusID.HasValue
                                   ? db.tbl_booking_statuses.Any(status => status.statusID == booking.statusID.Value && status.statusName == "Approved")
                                   : booking.status == "Approved")
                           orderby schedule.scheduleDate, schedule.startTime
                           select new { booking.bookingID, booking.eventTitle, booking.totalAmount, performer.username,
                               performerName = performer.firstName + " " + performer.lastName, stage.stageName, schedule.scheduleDate, schedule.startTime, schedule.endTime }).ToList();
                var rows = raw.Select(item => new { item.bookingID, item.eventTitle, performer = item.performerName + " (" + item.username + ")", item.stageName,
                    scheduleDate = FormatDate(item.scheduleDate), startTime = FormatTime(item.startTime), endTime = FormatTime(item.endTime), item.totalAmount }).ToList();
                return Json(new { startDate = start.Date, endDate = end.Date, totalEstimate = rows.Sum(r => r.totalAmount), rows }, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AdminStages()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                var stages = db.tbl_stages.OrderBy(s => s.stageID).Select(s => new { s.stageID, s.stageName, s.capacity, s.hourlyRate,
                    status = s.statusID.HasValue ? db.tbl_stage_statuses.Where(status => status.statusID == s.statusID.Value).Select(status => status.statusName).FirstOrDefault() : s.status }).ToList();
                return Json(stages, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult UpdateStageRate(int stageID, decimal hourlyRate)
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                if (stageID <= 0 || hourlyRate < 0 || hourlyRate > 99999999.99m) return JsonFailure(400, "Enter a valid stage and rate from 0 to 99,999,999.99.");
                var stage = db.tbl_stages.SingleOrDefault(s => s.stageID == stageID);
                if (stage == null) return HttpNotFound();
                stage.hourlyRate = decimal.Round(hourlyRate, 2); stage.updatedAt = DateTime.UtcNow; db.SaveChanges();
                return Json(new { message = "Stage rate updated." });
            }
        }

        public sealed class StageScheduleRequest { public int stageID { get; set; } public string date { get; set; } public string startTime { get; set; } public string endTime { get; set; } public string status { get; set; } }
        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult CreateStageSchedule(StageScheduleRequest input)
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                DateTime date; TimeSpan start, end;
                DateTime philippinesNow = PhilippinesNow();
                if (input == null || input.stageID <= 0 || !DateTime.TryParseExact(input.date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date) || date.Date < philippinesNow.Date ||
                    !TimeSpan.TryParse(input.startTime, out start) || !TimeSpan.TryParse(input.endTime, out end) || end <= start || start.TotalHours >= 24 || end.TotalHours > 24 ||
                    (date.Date == philippinesNow.Date && start <= philippinesNow.TimeOfDay) ||
                    (input.status != "Available" && input.status != "Blocked")) return JsonFailure(400, "Choose an open stage, future Philippine date, valid time range, and Available or Blocked status.");
                if (!db.tbl_stages.Any(s => s.stageID == input.stageID && (s.statusID.HasValue
                    ? db.tbl_stage_statuses.Any(status => status.statusID == s.statusID.Value && status.statusName == "Open") : s.status == "Open"))) return JsonFailure(400, "The selected stage is closed or unavailable.");
                var scheduleStatus = db.tbl_schedule_statuses.SingleOrDefault(s => s.statusName == input.status);
                if (scheduleStatus == null) return JsonFailure(500, "The selected schedule status is not configured.");
                using (var tx = db.Database.BeginTransaction())
                {
                    db.Database.SqlQuery<int>("SELECT stageID FROM tbl_stages WHERE stageID = @p0 FOR UPDATE", input.stageID).FirstOrDefault();
                    if (db.tbl_stage_schedules.Any(s => s.stageID == input.stageID && s.scheduleDate == date.Date && s.startTime < end && s.endTime > start))
                        return Conflict("This time overlaps an existing stage schedule.");
                    db.tbl_stage_schedules.Add(new TblStageSchedulesModel { stageID = input.stageID, createdBy = admin.adminID,
                        scheduleDate = date.Date, startTime = start, endTime = end, status = scheduleStatus.statusName, statusID = scheduleStatus.statusID,
                        createdAt = DateTime.UtcNow, updatedAt = DateTime.UtcNow });
                    db.SaveChanges(); tx.Commit();
                }
                return Json(new { message = "Stage schedule saved." });
            }
        }

        [HttpGet]
        public ActionResult AdminSchedules()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                var raw = (from schedule in db.tbl_stage_schedules join stage in db.tbl_stages on schedule.stageID equals stage.stageID
                           orderby schedule.scheduleDate descending, schedule.startTime
                           select new { schedule.scheduleID, schedule.stageID, stage.stageName, schedule.scheduleDate, schedule.startTime, schedule.endTime,
                               status = schedule.statusID.HasValue ? db.tbl_schedule_statuses.Where(s => s.statusID == schedule.statusID.Value).Select(s => s.statusName).FirstOrDefault() : schedule.status }).ToList();
                var rows = raw.Select(s => new { s.scheduleID, s.stageID, s.stageName, scheduleDate = FormatDate(s.scheduleDate), startTime = FormatTime(s.startTime), endTime = FormatTime(s.endTime), s.status }).ToList();
                return Json(rows, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AdminCmsContents()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                return Json(db.tbl_cms_contents.OrderBy(c => c.pageName).ThenBy(c => c.sectionKey)
                    .Select(c => new { c.pageName, c.sectionKey, c.contentType, c.contentValue, c.createdAt, c.updatedAt }).ToList(), JsonRequestBehavior.AllowGet);
            }
        }

        private static string[] CmsSections(string pageName)
        {
            switch ((pageName ?? "").Trim())
            {
                case "Home": return new[] { "hero-headline", "hero-description", "hero-cta", "hero-image", "hero-video" };
                case "About": return new[] { "overview", "page-image", "page-video" };
                case "Contact": return new[] { "support-email", "hotline", "location", "page-image", "page-video" };
                case "Footer": return new[] { "description", "link-label", "link-destination" };
                default: return null;
            }
        }

        [HttpGet]
        public ActionResult PublicCmsContents(string pageName)
        {
            var allowed = CmsSections(pageName);
            if (allowed == null) return new HttpStatusCodeResult(400);
            using (var db = new StageSyncContext())
                return Json(db.tbl_cms_contents.Where(c => c.pageName == pageName && allowed.Contains(c.sectionKey))
                    .Select(c => new { c.sectionKey, c.contentValue }).ToList(), JsonRequestBehavior.AllowGet);
        }

        public sealed class CmsContentRequest { public string pageName { get; set; } public string sectionKey { get; set; } public string contentValue { get; set; } }

        private static bool MatchesCmsMedia(HttpPostedFileBase file, bool image, out string extension)
        {
            extension = "";
            if (file == null || file.ContentLength <= 0 || file.ContentLength > 20 * 1024 * 1024) return false;
            extension = Path.GetExtension(file.FileName ?? "").ToLowerInvariant();
            var header = new byte[16];
            var stream = file.InputStream;
            if (!stream.CanSeek || stream.Read(header, 0, header.Length) < 12) return false;
            stream.Position = 0;
            bool prefix(params byte[] bytes) { return header.Take(bytes.Length).SequenceEqual(bytes); }
            if (image)
                return ((extension == ".jpg" || extension == ".jpeg") && prefix(0xff, 0xd8, 0xff)) ||
                    (extension == ".png" && prefix(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) ||
                    (extension == ".webp" && Encoding.ASCII.GetString(header, 0, 4) == "RIFF" && Encoding.ASCII.GetString(header, 8, 4) == "WEBP");
            return (extension == ".mp4" && Encoding.ASCII.GetString(header, 4, 4) == "ftyp") ||
                (extension == ".webm" && prefix(0x1a, 0x45, 0xdf, 0xa3));
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult SaveCmsContent(CmsContentRequest input, HttpPostedFileBase mediaFile)
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                if (!CanManageAnnouncements(db, admin)) return Forbidden("CMS management requires Admin or Super Admin.");
                var allowed = input == null ? null : CmsSections(input.pageName);
                if (allowed == null || String.IsNullOrWhiteSpace(input.sectionKey) || !allowed.Contains(input.sectionKey))
                    return JsonFailure(400, "Choose a supported content field.");
                bool image = input.sectionKey == "hero-image" || input.sectionKey == "page-image";
                bool video = input.sectionKey == "hero-video" || input.sectionKey == "page-video";
                bool media = image || video;
                var value = (input.contentValue ?? "").Trim();
                string savedPath = null;
                if (mediaFile != null && mediaFile.ContentLength > 0)
                {
                    if (!media || !MatchesCmsMedia(mediaFile, image, out string extension))
                        return JsonFailure(400, "Choose a JPG, PNG, WebP, MP4 or WebM file up to 20 MB for the selected field.");
                    var folder = Server.MapPath("~/Content/Media");
                    Directory.CreateDirectory(folder);
                    var filename = Guid.NewGuid().ToString("N") + extension;
                    savedPath = Path.Combine(folder, filename);
                    mediaFile.SaveAs(savedPath);
                    value = Url.Content("~/Content/Media/" + filename);
                }
                if ((!media && value.Length == 0) || value.Length > 10000)
                    return JsonFailure(400, "Enter content up to 10,000 characters.");
                if (media && value.Length > 0)
                {
                    bool local = value.StartsWith("/") && !value.StartsWith("//") && !value.Contains("\\") && !value.Any(Char.IsControl);
                    bool remote = Uri.TryCreate(value, UriKind.Absolute, out Uri mediaUri) && mediaUri.Scheme == Uri.UriSchemeHttps;
                    if (value.Length > 2048 || (!local && !remote))
                        return JsonFailure(400, "Enter a local media path or an HTTPS media URL.");
                }
                if (input.pageName == "Contact" && input.sectionKey == "support-email" && !new EmailAddressAttribute().IsValid(value)) return JsonFailure(400, "Enter a valid support email address.");
                if (input.pageName == "Footer" && input.sectionKey == "link-destination" &&
                    !Url.IsLocalUrl(value) && !(Uri.TryCreate(value, UriKind.Absolute, out Uri destination) && (destination.Scheme == Uri.UriSchemeHttp || destination.Scheme == Uri.UriSchemeHttps)))
                    return JsonFailure(400, "Enter a local or HTTP/HTTPS footer link destination.");
                var item = db.tbl_cms_contents.SingleOrDefault(c => c.pageName == input.pageName && c.sectionKey == input.sectionKey);
                if (item == null)
                {
                    item = new TblCmsContentsModel { pageName = input.pageName, sectionKey = input.sectionKey, contentType = "Text", createdAt = DateTime.UtcNow };
                    db.tbl_cms_contents.Add(item);
                }
                item.contentValue = value; item.contentType = image ? "Image" : video ? "Video" : "Text"; item.updatedBy = admin.adminID; item.updatedAt = DateTime.UtcNow;
                try { db.SaveChanges(); }
                catch
                {
                    if (savedPath != null && System.IO.File.Exists(savedPath)) System.IO.File.Delete(savedPath);
                    throw;
                }
                return Json(new { message = "CMS content saved.", contentValue = value });
            }
        }

        [HttpGet]
        public ActionResult AdminProfile()
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                return Json(new { admin.adminID, admin.username, role = ResolveAdminRole(db, admin), admin.createdAt, admin.updatedAt,
                    serverTime = DateTime.UtcNow.AddHours(8).ToString("yyyy-MM-dd h:mm:ss tt", CultureInfo.InvariantCulture) }, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AdminDirectory()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                var list = (from admin in db.tbl_admins
                            select new { admin.adminID, admin.username, role = admin.roleID.HasValue
                                ? db.tbl_admin_roles.Where(r => r.roleID == admin.roleID.Value).Select(r => r.roleName).FirstOrDefault() : admin.role,
                                admin.createdAt, admin.updatedAt }).OrderBy(a => a.adminID).ToList();
                return Json(list, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpGet]
        public ActionResult AdminRoles()
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                return Json(new { canManage = CanManageAdministrators(db, admin), roles = db.tbl_admin_roles.OrderBy(r => r.roleID)
                    .Select(r => new { r.roleID, r.roleName }).ToList() }, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult CreateAdministrator(string username, string password, string confirmPassword, string roleName)
        {
            using (var db = new StageSyncContext())
            {
                var actor = CurrentAdmin(db);
                if (actor == null) return Denied();
                if (!CanManageAdministrators(db, actor)) return Forbidden("Only a Super Admin can create administrator accounts.");
                username = (username ?? "").Trim();
                if (username.Length < 3 || username.Length > 50 || String.IsNullOrEmpty(password) || password != confirmPassword ||
                    Encoding.UTF8.GetByteCount(password) < 12 || Encoding.UTF8.GetByteCount(password) > 72) return JsonFailure(400, "Check the username and matching password length of 12-72 UTF-8 bytes.");
                var role = db.tbl_admin_roles.SingleOrDefault(r => r.roleName == roleName);
                if (role == null) return JsonFailure(400, "Choose a valid administrator role.");
                if (db.tbl_admins.Any(a => a.username == username)) return JsonFailure(409, "Administrator username already exists.");
                byte[] salt = new byte[16];
                using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(salt);
                string hash = OpenBsdBCrypt.Generate(password.ToCharArray(), salt, 12);
                var item = new TblAdminsModel { username = username, passwordHash = hash, role = role.roleName, roleID = role.roleID,
                    createdAt = DateTime.UtcNow, updatedAt = DateTime.UtcNow };
                db.tbl_admins.Add(item);
                try { db.SaveChanges(); }
                catch (System.Data.Entity.Infrastructure.DbUpdateException) { return JsonFailure(409, "Administrator username already exists."); }
                return Json(new { message = "Administrator account created." });
            }
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult UpdateAdministratorRole(int id, string roleName)
        {
            using (var db = new StageSyncContext())
            {
                var actor = CurrentAdmin(db);
                if (actor == null) return Denied();
                if (!CanManageAdministrators(db, actor)) return Forbidden("Only a Super Admin can manage administrator roles.");
                var role = db.tbl_admin_roles.SingleOrDefault(r => r.roleName == roleName);
                if (role == null) return JsonFailure(400, "Choose a valid administrator role.");
                using (var tx = db.Database.BeginTransaction())
                {
                    db.Database.SqlQuery<int>("SELECT adminID FROM tbl_admins FOR UPDATE").ToList();
                    var item = db.tbl_admins.SingleOrDefault(a => a.adminID == id);
                    if (item == null) return HttpNotFound();
                    string currentRole = ResolveAdminRole(db, item);
                    int superAdminCount = db.tbl_admins.ToList().Count(a => ResolveAdminRole(db, a) == "Super Admin");
                    if (currentRole == "Super Admin" && role.roleName != "Super Admin" && superAdminCount <= 1)
                        return JsonFailure(409, "The last Super Admin cannot be demoted.");
                    item.role = role.roleName; item.roleID = role.roleID; item.updatedAt = DateTime.UtcNow;
                    db.SaveChanges(); tx.Commit();
                    return Json(new { message = "Administrator role updated." });
                }
            }
        }

        [HttpGet]
        public ActionResult SystemInformation()
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                var settings = db.tbl_system_settings.Where(s => !s.settingKey.ToLower().Contains("password") &&
                    !s.settingKey.ToLower().Contains("secret") && !s.settingKey.ToLower().Contains("token") &&
                    !s.settingKey.ToLower().Contains("connection") && !s.settingKey.ToLower().Contains("credential"))
                    .Select(s => new { s.settingKey, s.settingValue, s.updatedAt }).ToList();
                return Json(new { systemName = "StageSync Reservation Management System", role = ResolveAdminRole(db, admin),
                    serverTime = DateTime.UtcNow.AddHours(8).ToString("yyyy-MM-dd h:mm:ss tt", CultureInfo.InvariantCulture), settings }, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult ProcessReservation(int id, string decision, string remarks)
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                var booking = db.tbl_booking_requests.SingleOrDefault(b => b.bookingID == id);
                if (booking == null) return HttpNotFound();
                if (decision != "Approved" && decision != "Rejected") return new HttpStatusCodeResult(400);
                var schedule = db.tbl_stage_schedules.SingleOrDefault(s => s.scheduleID == booking.scheduleID);
                var bookingStatus = db.tbl_booking_statuses.SingleOrDefault(s => s.statusName == decision);
                var availableStatus = db.tbl_schedule_statuses.SingleOrDefault(s => s.statusName == "Available");
                var scheduleStatus = decision == "Approved" ? db.tbl_schedule_statuses.SingleOrDefault(s => s.statusName == "Booked") : null;
                if (schedule == null || bookingStatus == null || availableStatus == null || (decision == "Approved" && scheduleStatus == null)) return new HttpStatusCodeResult(500, "Required reservation status is not configured.");
                using (var tx = db.Database.BeginTransaction())
                {
                    db.Database.SqlQuery<int>("SELECT stageID FROM tbl_stages WHERE stageID = @p0 FOR UPDATE", schedule.stageID).FirstOrDefault();
                    db.Entry(booking).Reload(); db.Entry(schedule).Reload();
                    bool isPending = booking.statusID.HasValue
                        ? db.tbl_booking_statuses.Any(status => status.statusID == booking.statusID.Value && status.statusName == "Pending")
                        : booking.status == "Pending";
                if (!isPending) return Conflict("This reservation has already been processed.");
                    if (decision == "Approved")
                    {
                        bool isAvailable = schedule.statusID.HasValue
                            ? db.tbl_schedule_statuses.Any(status => status.statusID == schedule.statusID.Value && status.statusName == "Available")
                            : schedule.status == "Available";
                        var stage = db.tbl_stages.SingleOrDefault(s => s.stageID == schedule.stageID && (s.statusID.HasValue
                            ? db.tbl_stage_statuses.Any(status => status.statusID == s.statusID.Value && status.statusName == "Open") : s.status == "Open"));
                        DateTime philippinesNow = PhilippinesNow();
                        if (schedule.scheduleDate.Date < philippinesNow.Date ||
                            (schedule.scheduleDate.Date == philippinesNow.Date && schedule.startTime <= philippinesNow.TimeOfDay))
                            return Conflict("This reservation has expired and cannot be approved.");
                        if (!isAvailable) return Conflict("The stage schedule is no longer available.");
                        if (stage == null) return Conflict("The stage is closed or unavailable.");
                        if (booking.attendees < 1 || booking.attendees > stage.capacity)
                            return Conflict("The attendee count exceeds the stage capacity.");
                        bool hasConflict = (from other in db.tbl_booking_requests
                                            join otherSchedule in db.tbl_stage_schedules on other.scheduleID equals otherSchedule.scheduleID
                                            where other.bookingID != booking.bookingID && otherSchedule.stageID == schedule.stageID &&
                                                otherSchedule.scheduleDate == schedule.scheduleDate && otherSchedule.startTime < schedule.endTime && otherSchedule.endTime > schedule.startTime &&
                                                (other.statusID.HasValue
                                                    ? db.tbl_booking_statuses.Any(status => status.statusID == other.statusID.Value && status.statusName == "Approved")
                                                    : other.status == "Approved")
                                            select other.bookingID).Any();
                        if (hasConflict) return Conflict("An overlapping reservation is already approved.");
                        int changed = db.Database.ExecuteSqlCommand("UPDATE tbl_stage_schedules SET status = @p0, statusID = @p1, updatedAt = @p2 WHERE scheduleID = @p3 AND (statusID = @p4 OR (statusID IS NULL AND status = @p5))", scheduleStatus.statusName, scheduleStatus.statusID, DateTime.UtcNow, schedule.scheduleID, availableStatus.statusID, "Available");
                        if (changed != 1) return Conflict("This stage time has already been approved or is unavailable.");
                    }
                    booking.status = bookingStatus.statusName; booking.statusID = bookingStatus.statusID; booking.processedBy = admin.adminID;
                    booking.remarks = String.IsNullOrWhiteSpace(remarks) ? null : remarks.Trim().Substring(0, Math.Min(remarks.Trim().Length, 255)); booking.updatedAt = DateTime.UtcNow;
                    db.SaveChanges(); tx.Commit();
                }
                return Json(new { message = "Reservation " + decision.ToLowerInvariant() + "." });
            }
        }

        public sealed class ReservationRequest { public int stageID { get; set; } public int scheduleID { get; set; } public string eventTitle { get; set; } public int attendees { get; set; } }
        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult SubmitReservation(ReservationRequest input)
        {
            using (var db = new StageSyncContext())
            {
                var performer = CurrentPerformer(db);
                if (performer == null) return Denied();
                if (input == null || input.stageID <= 0 || input.scheduleID <= 0 ||
                    String.IsNullOrWhiteSpace(input.eventTitle) || input.eventTitle.Trim().Length > 150 || input.attendees < 1)
                    return JsonFailure(400, "Enter an event title, select a stage and schedule, and provide at least one attendee.");
                DateTime philippinesNow = PhilippinesNow();
                var schedule = db.tbl_stage_schedules.SingleOrDefault(s => s.scheduleID == input.scheduleID && s.stageID == input.stageID &&
                    (s.statusID.HasValue
                        ? db.tbl_schedule_statuses.Any(status => status.statusID == s.statusID.Value && status.statusName == "Available")
                        : s.status == "Available") &&
                    (s.scheduleDate > philippinesNow.Date || (s.scheduleDate == philippinesNow.Date && s.startTime > philippinesNow.TimeOfDay)));
                if (schedule == null) return JsonFailure(409, "The selected schedule is unavailable or in the past. Choose another time.");
                var stage = db.tbl_stages.SingleOrDefault(s => s.stageID == schedule.stageID && (s.statusID.HasValue
                    ? db.tbl_stage_statuses.Any(status => status.statusID == s.statusID.Value && status.statusName == "Open")
                    : s.status == "Open"));
                if (stage == null) return JsonFailure(409, "The selected stage is unavailable.");
                if (input.attendees > stage.capacity) return JsonFailure(400, "Expected attendees exceed this stage's capacity.");
                using (var tx = db.Database.BeginTransaction())
                {
                    db.Database.SqlQuery<int>("SELECT stageID FROM tbl_stages WHERE stageID = @p0 FOR UPDATE", schedule.stageID).FirstOrDefault();
                    db.Entry(schedule).Reload();
                    db.Entry(stage).Reload();
                    DateTime currentPhilippinesTime = PhilippinesNow();
                    bool stageIsOpen = stage.statusID.HasValue
                        ? db.tbl_stage_statuses.Any(status => status.statusID == stage.statusID.Value && status.statusName == "Open")
                        : stage.status == "Open";
                    if (!stageIsOpen) return JsonFailure(409, "The selected stage is no longer available.");
                    if (input.attendees > stage.capacity) return JsonFailure(400, "Expected attendees exceed this stage's capacity.");
                    bool scheduleAvailable = schedule.statusID.HasValue
                        ? db.tbl_schedule_statuses.Any(status => status.statusID == schedule.statusID.Value && status.statusName == "Available")
                        : schedule.status == "Available";
                    if (!scheduleAvailable || schedule.scheduleDate < currentPhilippinesTime.Date ||
                        (schedule.scheduleDate == currentPhilippinesTime.Date && schedule.startTime <= currentPhilippinesTime.TimeOfDay))
                        return JsonFailure(409, "The selected schedule is no longer available. Choose another time.");
                    var pending = db.tbl_booking_statuses.SingleOrDefault(s => s.statusName == "Pending");
                    if (pending == null) return JsonFailure(500, "Reservation status is temporarily unavailable.");
                    if (db.tbl_booking_requests.Any(b => b.scheduleID == schedule.scheduleID && (b.statusID.HasValue
                        ? db.tbl_booking_statuses.Any(status => status.statusID == b.statusID.Value && status.statusName == "Pending")
                        : b.status == "Pending"))) return JsonFailure(409, "This schedule already has a pending reservation request.");
                    db.tbl_booking_requests.Add(new TblBookingRequestsModel { performerID = performer.performerID, scheduleID = schedule.scheduleID,
                        eventTitle = input.eventTitle.Trim(), attendees = input.attendees, totalAmount = decimal.Round((decimal)(schedule.endTime - schedule.startTime).TotalHours * stage.hourlyRate, 2),
                        status = pending.statusName, statusID = pending.statusID, createdAt = DateTime.UtcNow, updatedAt = DateTime.UtcNow });
                    db.SaveChanges(); tx.Commit();
                }
                return Json(new { message = "Reservation request submitted." });
            }
        }
        public sealed class RegistrationRequest
        {
            public string username { get; set; }
            public string firstname { get; set; }
            public string middlename { get; set; }
            public string lastname { get; set; }
            public string email { get; set; }
            public string contactno { get; set; }
            public string password { get; set; }
            public string confirmPassword { get; set; }
            public string performertype { get; set; }
        }

        [HttpGet]
        public JsonResult PerformerTypes()
        {
            using (var db = new StageSyncContext())
                return Json(db.tbl_performer_types.Select(t => new { t.typeID, t.typeName }).ToList(), JsonRequestBehavior.AllowGet);
        }

        [HttpGet]
        public JsonResult PublishedAnnouncements()
        {
            using (var db = new StageSyncContext())
            {
                var announcements = db.tbl_announcements.Where(a => a.isPublished)
                    .OrderByDescending(a => a.createdAt)
                    .Select(a => new { a.announcementID, a.title, a.message, a.createdAt, a.updatedAt })
                    .ToList();
                return Json(announcements, JsonRequestBehavior.AllowGet);
            }
        }

        public sealed class AnnouncementRequest
        {
            public int announcementID { get; set; }
            public string title { get; set; }
            public string message { get; set; }
            public bool isPublished { get; set; }
        }
        [HttpGet]
        public ActionResult AdminAnnouncements()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                return Json(db.tbl_announcements.OrderByDescending(a => a.createdAt).Select(a => new {
                    a.announcementID, a.postedBy, a.title, a.message, a.isPublished, a.createdAt, a.updatedAt
                }).ToList(), JsonRequestBehavior.AllowGet);
            }
        }
        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult SaveAnnouncement(AnnouncementRequest input)
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                if (!CanManageAnnouncements(db, admin)) return Forbidden("Announcement management requires Admin or Super Admin.");
                if (input == null || String.IsNullOrWhiteSpace(input.title) || input.title.Trim().Length > 100 ||
                    (input.message != null && input.message.Length > 150)) return JsonFailure(400, "Enter a title up to 100 characters and a message up to 150 characters.");
                TblAnnouncementsModel item;
                if (input.announcementID == 0)
                {
                    item = new TblAnnouncementsModel { postedBy = admin.adminID, createdAt = DateTime.UtcNow };
                    db.tbl_announcements.Add(item);
                }
                else
                {
                    item = db.tbl_announcements.Find(input.announcementID);
                    if (item == null) return HttpNotFound();
                }
                item.title = input.title.Trim(); item.message = input.message;
                item.isPublished = input.isPublished; item.updatedAt = DateTime.UtcNow;
                db.SaveChanges();
                return Json(new { id = item.announcementID, message = "Announcement saved." });
            }
        }
        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult DeleteAnnouncement(int id)
        {
            using (var db = new StageSyncContext())
            {
                var admin = CurrentAdmin(db);
                if (admin == null) return Denied();
                if (!CanManageAnnouncements(db, admin)) return Forbidden("Announcement management requires Admin or Super Admin.");
                var item = db.tbl_announcements.Find(id);
                if (item == null) return HttpNotFound();
                db.tbl_announcements.Remove(item); db.SaveChanges();
                return Json(new { message = "Announcement deleted." });
            }
        }
        private static bool CanManageAnnouncements(StageSyncContext db, TblAdminsModel admin)
        {
            return IsDashboardAdminRole(ResolveAdminRole(db, admin));
        }
        /// <summary>
        /// Super Admin only: manage administrator accounts, assign roles, manage system settings.
        /// Not exposed as dashboard endpoints yet; used for authorization checks when those APIs are added.
        /// </summary>
        private static bool CanManageAdministrators(StageSyncContext db, TblAdminsModel admin)
        {
            return IsSuperAdminRole(ResolveAdminRole(db, admin));
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public ActionResult Register(RegistrationRequest input)
        {
            if (input == null) return new HttpStatusCodeResult(400);
            var username = (input.username ?? "").Trim();
            var first = (input.firstname ?? "").Trim();
            var middle = (input.middlename ?? "").Trim();
            var last = (input.lastname ?? "").Trim();
            var email = (input.email ?? "").Trim();
            var phone = input.contactno ?? "";
            var password = input.password ?? "";
            if (username.Length < 3 || username.Length > 20 || first.Length < 2 || first.Length > 50 ||
                middle.Length > 50 || last.Length < 2 || last.Length > 50 || email.Length == 0 || email.Length > 100 ||
                !new EmailAddressAttribute().IsValid(email) || !Regex.IsMatch(phone, "^09[0-9]{9}$") ||
                password.Length < 8 || password.Length > 128 || password != input.confirmPassword || string.IsNullOrWhiteSpace(input.performertype))
            {
                Response.StatusCode = 400;
                return Json(new { message = "Check required fields, field lengths, email, matching passwords, and the 11-digit mobile number beginning with 09." });
            }
            using (var db = new StageSyncContext())
            {
                var type = db.tbl_performer_types.SingleOrDefault(t => t.typeName == input.performertype);
                if (type == null) { Response.StatusCode = 400; return Json(new { message = "Choose a valid performer type." }); }
                if (db.tbl_performers.Any(p => p.username == username || p.email == email))
                { Response.StatusCode = 409; return Json(new { message = "Username or email is already registered." }); }
                var activeStatus = db.tbl_performer_statuses.SingleOrDefault(s => s.statusName == "Active");
                db.tbl_performers.Add(new TblPerformersModel { typeID = type.typeID, username = username,
                    firstName = first, middleName = middle.Length == 0 ? null : middle, lastName = last,
                    email = email, contactNumber = phone, passwordHash = Crypto.HashPassword(password),
                    status = "Active", statusID = activeStatus != null ? (int?)activeStatus.statusID : null,
                    createdAt = DateTime.UtcNow, updatedAt = DateTime.UtcNow });
                try { db.SaveChanges(); }
                catch (System.Data.Entity.Infrastructure.DbUpdateException)
                { Response.StatusCode = 409; return Json(new { message = "Could not register; username or email may already be in use." }); }
                return Json(new { message = "Registration completed." });
            }
        }
        public ActionResult LoginPage()
        {
            return View();
        }

        public ActionResult RegistrationPage()
        {
            return View();
        }

        public ActionResult HomePage()
        {

            ViewBag.WelcomeMessage = "Welcome to StageSync — command your show, cue by cue.";
            return View();
        }

        public ActionResult AboutPage()
        {
            return View();
        }

        public ActionResult ContactPage()
        {
            return View();
        }

        
        public string GetSystemStatus()
        {
            return "All Systems Operational";
        }

        
        [HttpGet]
        public ActionResult GetAccounts()
        {
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                var list = (from p in db.tbl_performers join t in db.tbl_performer_types on p.typeID equals t.typeID
                            select new { id = p.performerID, username = p.username, firstname = p.firstName,
                                middlename = p.middleName, lastname = p.lastName, email = p.email, contactno = p.contactNumber, performertype = t.typeName,
                                status = p.statusID.HasValue ? db.tbl_performer_statuses.Where(s => s.statusID == p.statusID.Value).Select(s => s.statusName).FirstOrDefault() : p.status,
                                registrationDate = p.createdAt }).ToList();
                return Json(list, JsonRequestBehavior.AllowGet);
            }
        }

        [HttpPost, ValidateAntiForgeryToken]
        public ActionResult SetPerformerStatus(int id, string status)
        {
            if (status != "Active" && status != "Inactive") return new HttpStatusCodeResult(400);
            using (var db = new StageSyncContext())
            {
                if (CurrentAdmin(db) == null) return Denied();
                var performer = db.tbl_performers.SingleOrDefault(p => p.performerID == id);
                var lookup = db.tbl_performer_statuses.SingleOrDefault(s => s.statusName == status);
                if (performer == null) return HttpNotFound();
                if (lookup == null) return new HttpStatusCodeResult(500, "Performer status is not configured.");
                performer.status = lookup.statusName; performer.statusID = lookup.statusID; performer.updatedAt = DateTime.UtcNow;
                db.SaveChanges();
                return Json(new { message = "Performer status updated." });
            }
        }
    }
}
