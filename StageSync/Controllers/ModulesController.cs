using System.Linq;
using System;
using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Text;
using System.Collections.Generic;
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
        private ActionResult Denied()
        {
            Response.StatusCode = 401;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { message = "Administrator authentication required." }, JsonRequestBehavior.AllowGet);
        }
        private ActionResult Forbidden(string message)
        {
            Response.StatusCode = 403;
            Response.TrySkipIisCustomErrors = true;
            return Json(new { message = message });
        }
        public sealed class AdminLoginRequest { public string username { get; set; } public string password { get; set; } }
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
        public sealed class RegistrationRequest
        {
            public string username { get; set; }
            public string firstname { get; set; }
            public string middlename { get; set; }
            public string lastname { get; set; }
            public string email { get; set; }
            public string contactno { get; set; }
            public string password { get; set; }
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
                    (input.message != null && input.message.Length > 150)) return new HttpStatusCodeResult(400);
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
                password.Length < 8 || password.Length > 128 || string.IsNullOrWhiteSpace(input.performertype))
            {
                Response.StatusCode = 400;
                return Json(new { message = "Check the required fields, lengths, email, password and 11-digit mobile number beginning with 09." });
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
                                lastname = p.lastName, email = p.email, contactno = p.contactNumber, performertype = t.typeName }).ToList();
                return Json(list, JsonRequestBehavior.AllowGet);
            }
        }
    }
}
