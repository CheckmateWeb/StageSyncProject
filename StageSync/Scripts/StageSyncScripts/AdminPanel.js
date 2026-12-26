(function () {
    "use strict";
    var config = document.currentScript.dataset;
    var performers = [], reservations = [], schedules = [], administrators = [], adminRoles = [];
    var savingAnnouncement = false, savingCms = false, savingSchedule = false, processingReservations = {};

    function element(id) { return document.getElementById(id); }
    function token() { var input = document.querySelector('input[name="__RequestVerificationToken"]'); return input ? input.value : ""; }
    function money(value) { return "\u20B1" + Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function dateObject(value) {
        if (!value) return null;
        var dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
        if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
        var match = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(value);
        var date = match ? new Date(Number(match[1])) : new Date(value);
        return isNaN(date.getTime()) ? null : date;
    }
    function dateLabel(value) {
        var date = dateObject(value);
        return date ? date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "-";
    }
    function timeRange(item) { return (item.startTime || "-") + " - " + (item.endTime || "-"); }
    function statusCell(status) {
        var cell = document.createElement("td"), badge = document.createElement("span");
        badge.className = "status-pill status-" + String(status || "unknown").toLowerCase();
        badge.textContent = status || "Unknown"; cell.appendChild(badge); return cell;
    }
    function appendCells(row, values) {
        values.forEach(function (value) { var cell = document.createElement("td"); cell.textContent = value == null || value === "" ? "-" : String(value); row.appendChild(cell); });
    }
    function emptyRow(body, colspan, message) {
        var row = document.createElement("tr"), cell = document.createElement("td");
        cell.colSpan = colspan; cell.textContent = message; row.appendChild(cell); body.replaceChildren(row);
    }
    async function getJson(url) {
        var response = await fetch(url, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "Administrator session expired. Sign in again." : "Unable to load database information.");
        return response.json();
    }
    async function postForm(url, values) {
        values.__RequestVerificationToken = token();
        var body = new URLSearchParams(values);
        var response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" }, body: body.toString() });
        var data = null, message = response.statusText, responseText = await response.text();
        try { data = responseText ? JSON.parse(responseText) : null; if (data && data.message) message = data.message; }
        catch (_) { if (responseText) message = responseText; }
        return { ok: response.ok, status: response.status, data: data, message: message };
    }

    function showPerformers() {
        var term = element("performer-search").value.trim().toLowerCase();
        var status = element("performer-status-filter").value;
        var rows = performers.filter(function (p) {
            return [p.username, p.firstname, p.middlename, p.lastname, p.email].join(" ").toLowerCase().includes(term) && (!status || p.status === status);
        });
        var body = element("performer-rows"); body.replaceChildren();
        rows.forEach(function (p) {
            var row = document.createElement("tr");
            appendCells(row, [p.id, p.username, [p.firstname, p.middlename, p.lastname].filter(Boolean).join(" "), p.performertype, p.email, p.contactno]);
            row.appendChild(statusCell(p.status)); appendCells(row, [dateLabel(p.registrationDate)]);
            var action = document.createElement("td"), button = document.createElement("button");
            button.type = "button"; button.className = "secondary"; button.textContent = p.status === "Active" ? "Deactivate" : "Activate";
            button.addEventListener("click", function () {
                var newStatus = p.status === "Active" ? "Inactive" : "Active";
                if (window.confirm(newStatus === "Inactive" ? "Deactivate this performer?" : "Activate this performer?")) setPerformerStatus(p.id, newStatus);
            });
            action.appendChild(button); row.appendChild(action); body.appendChild(row);
        });
        element("performer-state").textContent = rows.length ? rows.length + " performer(s)." : (term || status ? "No performers match these filters." : "No registered performers.");
    }
    async function loadPerformers() {
        element("performer-state").textContent = "Loading performers..."; element("performer-rows").replaceChildren();
        try { performers = await getJson(config.performers); showPerformers(); }
        catch (error) { performers = []; element("performer-state").textContent = error.message; }
    }
    async function setPerformerStatus(id, status) {
        element("performer-state").textContent = "Saving performer status...";
        try {
            var result = await postForm(config.performerStatus, { id: id, status: status });
            if (!result.ok) { element("performer-state").textContent = result.message || "Unable to update performer status."; return; }
            element("performer-state").textContent = result.data.message;
            await loadPerformers(); await loadDashboard();
        } catch (error) { element("performer-state").textContent = "Request failed. Check the administrator session and try again."; }
    }

    function renderDashboardCharts(data) {
        var weekly = element("weekly-chart"), trend = data.weeks || [];
        weekly.replaceChildren();
        if (!trend.length || trend.every(function (w) { return !w.bookings; })) element("weekly-state").textContent = "No booking creation timestamps in this reporting period.";
        else {
            element("weekly-state").textContent = "Bookings created by week; weeks without bookings are shown as zero.";
            var maximum = Math.max.apply(null, trend.map(function (w) { return Number(w.bookings); }).concat([1]));
            trend.forEach(function (week) {
                var line = document.createElement("div"), label = document.createElement("span"), track = document.createElement("span"), fill = document.createElement("span"), count = document.createElement("b");
                line.className = "booking-chart-row"; label.textContent = dateLabel(week.weekStart); track.className = "booking-chart-track"; fill.className = "booking-chart-fill";
                fill.style.width = (Number(week.bookings) / maximum * 100) + "%"; track.appendChild(fill); count.textContent = week.bookings; line.append(label, track, count); weekly.appendChild(line);
            });
        }
        var breakdown = element("estimate-breakdown"), groups = data.estimateByStage || [];
        breakdown.replaceChildren();
        if (!groups.length) element("estimate-state").textContent = "No approved booking estimates are recorded.";
        else {
            element("estimate-state").textContent = "Approved reservation estimates grouped by stage; no payment records are available.";
            var high = Math.max.apply(null, groups.map(function (g) { return Number(g.estimate); }).concat([1]));
            groups.forEach(function (group) {
                var line = document.createElement("div"), title = document.createElement("div"), track = document.createElement("span"), fill = document.createElement("span"), value = document.createElement("b");
                line.className = "estimate-row"; title.textContent = group.stageName; value.textContent = money(group.estimate); track.className = "booking-chart-track";
                fill.className = "booking-chart-fill"; fill.style.width = (Number(group.estimate) / high * 100) + "%"; track.appendChild(fill); line.append(title, track, value); breakdown.appendChild(line);
            });
        }
    }
    async function loadDashboard() {
        try {
            var data = await getJson(config.dashboard);
            element("performer-count").textContent = data.totalPerformers;
            element("reservation-count").textContent = data.totalReservations;
            element("pending-count").textContent = data.pendingReservations;
            element("booking-estimate").textContent = money(data.approvedReservationEstimate);
            renderDashboardCharts(data);
        } catch (error) {
            ["performer-count", "reservation-count", "pending-count", "booking-estimate"].forEach(function (id) { element(id).textContent = "Unavailable"; });
            element("weekly-state").textContent = error.message; element("estimate-state").textContent = error.message;
        }
    }

    function bookingDateTime(item, key) {
        var date = dateObject(item.scheduleDate); if (!date) return null;
        var time = String(item[key] || "").match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (!time) return null;
        var hours = Number(time[1]) % 12 + (time[3].toUpperCase() === "PM" ? 12 : 0);
        return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, Number(time[2]), 0, 0);
    }
    function renderRentalRows(items) {
        var now = new Date(), active = [], upcoming = [], past = [];
        items.forEach(function (item) {
            var start = bookingDateTime(item, "startTime"), end = bookingDateTime(item, "endTime");
            if (item.status === "Approved" && start && end && start <= now && end > now) active.push(item);
            else if (item.status === "Approved" && start && start > now) upcoming.push(item);
            else if ((item.status === "Approved" && end && end <= now) || item.status === "Rejected" || item.status === "Cancelled" ||
                (item.status === "Pending" && (item.isExpired || (end && end <= now)))) past.push(item);
        });
        function fill(id, rows, isPast) {
            var body = element(id); body.replaceChildren();
            if (!rows.length) { emptyRow(body, isPast ? 6 : 6, isPast ? "No past or closed requests." : "No rentals in this period."); return; }
            rows.forEach(function (item) {
                var row = document.createElement("tr");
                appendCells(row, [item.bookingID, item.performer, item.eventTitle, item.stageName, dateLabel(item.scheduleDate) + " | " + timeRange(item)]);
                if (isPast) row.appendChild(statusCell(item.status)); else appendCells(row, [money(item.totalAmount)]);
                body.appendChild(row);
            });
        }
        fill("active-rental-rows", active, false); fill("upcoming-rental-rows", upcoming, false); fill("past-rental-rows", past, true);
    }
    function showReservations() {
        var term = element("reservation-search").value.trim().toLowerCase();
        var status = element("reservation-status-filter").value, type = element("performer-filter").value;
        var rows = reservations.filter(function (item) {
            return (!status || item.status === status) && (!type || item.performerType === type) &&
                [item.bookingID, item.performer, item.username, item.eventTitle, item.stageName].join(" ").toLowerCase().includes(term);
        });
        var body = element("reservation-rows"); body.replaceChildren();
        rows.forEach(function (item) {
            var row = document.createElement("tr");
            appendCells(row, [item.bookingID, item.performer + " (" + item.username + ")", item.performerType, item.eventTitle, item.stageName,
                dateLabel(item.scheduleDate) + " | " + timeRange(item), item.attendees, money(item.totalAmount)]);
            row.appendChild(statusCell(item.status));
            var actions = document.createElement("td");
            if (item.isExpired) { var expired = document.createElement("small"); expired.textContent = "Expired — rejection is available."; expired.className = "expired-reservation-note"; actions.appendChild(expired); }
            if (item.status === "Pending") ["Approved", "Rejected"].forEach(function (decision) {
                var button = document.createElement("button"); button.type = "button"; button.className = decision === "Approved" ? "primary compact-action" : "secondary compact-action"; button.textContent = decision === "Approved" ? "Approve" : "Reject";
                if (decision === "Approved" && item.isExpired) { button.disabled = true; button.title = "Expired reservations cannot be approved."; }
                button.addEventListener("click", function () { processReservation(item, decision, button); }); actions.appendChild(button);
            });
            row.appendChild(actions); body.appendChild(row);
        });
        element("reservation-state").textContent = rows.length ? rows.length + " reservation(s) shown." : "No reservations match these filters.";
        var recent = reservations.slice(0, 5), recentBody = element("recent-reservation-rows"); recentBody.replaceChildren();
        if (!recent.length) emptyRow(recentBody, 6, "No reservations have been recorded.");
        recent.forEach(function (item) { var row = document.createElement("tr"); appendCells(row, [item.bookingID, item.performer, item.eventTitle, item.stageName, dateLabel(item.scheduleDate) + " | " + timeRange(item)]); row.appendChild(statusCell(item.status)); recentBody.appendChild(row); });
        renderRentalRows(reservations);
    }
    function fillPerformerTypes() {
        var select = element("performer-filter"), current = select.value;
        select.replaceChildren(new Option("All performer types", ""));
        var values = Array.from(new Set(reservations.map(function (r) { return r.performerType; }).filter(Boolean))).sort();
        values.forEach(function (value) { select.add(new Option(value, value)); }); select.value = values.includes(current) ? current : "";
    }
    async function loadReservations() {
        element("reservation-state").textContent = "Loading reservations..."; element("reservation-rows").replaceChildren();
        try { reservations = await getJson(config.reservations); fillPerformerTypes(); showReservations(); }
        catch (error) { reservations = []; element("reservation-state").textContent = error.message; }
    }
    async function processReservation(item, decision, button) {
        if (processingReservations[item.bookingID]) return;
        var question = decision === "Approved" ? "Approve this reservation? Check that its stage and time are correct." : "Reject this reservation?";
        if (!window.confirm(question)) return;
        var remarks = decision === "Rejected" ? (window.prompt("Optional feedback for the performer:", item.remarks || "") || "") : "";
        processingReservations[item.bookingID] = true; button.disabled = true;
        element("reservation-state").textContent = "Processing reservation...";
        var result;
        try { result = await postForm(config.processReservation, { id: item.bookingID, decision: decision, remarks: remarks }); }
        catch (error) { element("reservation-state").textContent = "Request failed. Check the administrator session and try again."; processingReservations[item.bookingID] = false; button.disabled = false; return; }
        if (!result.ok) { element("reservation-state").textContent = result.message || "Unable to process this reservation."; processingReservations[item.bookingID] = false; button.disabled = false; return; }
        element("reservation-state").textContent = "Reservation " + decision.toLowerCase() + ".";
        await loadReservations(); await loadDashboard(); await loadStages(); await loadSchedules();
        if (element("report-start").value && element("report-end").value) await loadReport();
    }

    async function loadStages() {
        element("stage-state").textContent = "Loading stages..."; element("stage-rows").replaceChildren();
        try {
            var stages = await getJson(config.stages), select = element("schedule-stage"), filter = element("schedule-filter-stage");
            select.replaceChildren(); filter.replaceChildren(new Option("All stages", ""));
            stages.forEach(function (stage) {
                select.add(new Option(stage.stageName, stage.stageID)); filter.add(new Option(stage.stageName, stage.stageID));
                var row = document.createElement("tr"); appendCells(row, [stage.stageID, stage.stageName, stage.capacity, money(stage.hourlyRate)]); row.appendChild(statusCell(stage.status));
                var action = document.createElement("td"), input = document.createElement("input"), button = document.createElement("button");
                input.type = "number"; input.min = "0"; input.step = "0.01"; input.value = stage.hourlyRate; input.setAttribute("aria-label", "Hourly rate for " + stage.stageName);
                button.type = "button"; button.className = "secondary"; button.textContent = "Save rate";
                button.addEventListener("click", function () { updateStageRate(stage.stageID, input.value, button); }); action.append(input, button); row.appendChild(action); element("stage-rows").appendChild(row);
            });
            element("stage-state").textContent = stages.length ? stages.length + " stage(s)." : "No stages configured.";
            await loadSchedules();
        } catch (error) { element("stage-state").textContent = error.message; }
    }
    async function updateStageRate(stageID, value, button) {
        var rate = Number(value); if (!Number.isFinite(rate) || rate < 0 || rate > 99999999.99) { element("stage-state").textContent = "Enter an hourly rate from 0 to 99,999,999.99."; return; }
        if (!window.confirm("Save this stage's hourly rate? Existing booking estimates will remain unchanged.")) return;
        button.disabled = true; element("stage-state").textContent = "Saving stage rate...";
        try {
            var result = await postForm(config.stageRate, { stageID: stageID, hourlyRate: rate.toFixed(2) });
            if (!result.ok) { element("stage-state").textContent = result.message || "Unable to update stage rate."; return; }
            element("stage-state").textContent = result.data.message; await loadStages();
        } catch (error) { element("stage-state").textContent = "Request failed. Check the administrator session and try again."; }
        finally { button.disabled = false; }
    }
    function showSchedules() {
        var stageID = element("schedule-filter-stage").value, status = element("schedule-filter-status").value, date = element("schedule-filter-date").value;
        var rows = schedules.filter(function (s) { return (!stageID || String(s.stageID) === stageID) && (!status || s.status === status) && (!date || dateObject(s.scheduleDate).toISOString().slice(0, 10) === date); });
        var body = element("schedule-rows"); body.replaceChildren();
        if (!rows.length) { emptyRow(body, 5, schedules.length ? "No schedules match these filters." : "No stage schedules have been created."); return; }
        rows.forEach(function (s) { var row = document.createElement("tr"); appendCells(row, [s.stageName, dateLabel(s.scheduleDate), s.startTime, s.endTime]); row.appendChild(statusCell(s.status)); body.appendChild(row); });
    }
    async function loadSchedules() {
        element("schedule-list-state").textContent = "Loading schedules...";
        try { schedules = await getJson(config.schedules); element("schedule-list-state").textContent = schedules.length ? schedules.length + " schedule(s)." : "No stage schedules have been created."; showSchedules(); }
        catch (error) { schedules = []; element("schedule-list-state").textContent = error.message; element("schedule-rows").replaceChildren(); }
    }

    async function loadAnnouncements() {
        element("announcement-state").textContent = "Loading announcements...";
        try {
            var items = await getJson(config.announcements), body = element("announcement-rows"); body.replaceChildren();
            if (!items.length) emptyRow(body, 5, "No announcements have been created.");
            items.forEach(function (item) {
                var row = document.createElement("tr"); appendCells(row, [item.title, item.message, item.isPublished ? "Published" : "Draft", dateLabel(item.createdAt) + " / " + dateLabel(item.updatedAt)]);
                var action = document.createElement("td"), edit = document.createElement("button"); edit.type = "button"; edit.className = "secondary"; edit.textContent = "Edit";
                edit.addEventListener("click", function () { element("announcement-id").value = item.announcementID; element("announcement-title").value = item.title; element("announcement-message").value = item.message || ""; element("announcement-published").checked = item.isPublished; updateAnnouncementCounts(); });
                action.appendChild(edit); row.appendChild(action); body.appendChild(row);
            });
            element("announcement-state").textContent = items.length ? items.length + " announcement(s)." : "No announcements have been created.";
        } catch (error) { element("announcement-state").textContent = error.message; }
    }
    function updateAnnouncementCounts() {
        element("announcement-title-count").textContent = element("announcement-title").value.length + " / 100";
        element("announcement-message-count").textContent = element("announcement-message").value.length + " / 150";
    }
    function clearAnnouncement() {
        element("announcement-id").value = "0"; element("announcement-title").value = ""; element("announcement-message").value = ""; element("announcement-published").checked = false; updateAnnouncementCounts();
    }
    async function saveAnnouncement() {
        if (savingAnnouncement) return;
        var title = element("announcement-title").value.trim(), message = element("announcement-message").value;
        if (!title || title.length > 100 || message.length > 150) { element("announcement-state").textContent = "Enter a title up to 100 characters and a message up to 150 characters."; return; }
        savingAnnouncement = true; element("save-announcement").disabled = true;
        var result = await postForm(config.saveAnnouncement, { announcementID: element("announcement-id").value, title: title, message: message,
            isPublished: element("announcement-published").checked ? "true" : "false" });
        savingAnnouncement = false; element("save-announcement").disabled = false;
        if (!result.ok) { element("announcement-state").textContent = "Unable to save announcement."; return; }
        clearAnnouncement(); element("announcement-state").textContent = result.data.message; await loadAnnouncements();
    }

    var cmsFields = {
        Home: [["hero-headline", "hero-headline"], ["hero-description", "hero-description"], ["hero-cta", "hero-cta"]],
        About: [["about-overview", "overview"]],
        Contact: [["contact-email", "support-email"], ["contact-hotline", "hotline"], ["contact-location", "location"]],
        Footer: [["footer-description", "description"], ["footer-link", "link-label"], ["footer-destination", "link-destination"]]
    };
    function currentCmsPage() { var tab = document.querySelector('input[name="cms-tab"]:checked'); return tab ? tab.id.replace("cms-", "").replace(/^./, function (c) { return c.toUpperCase(); }) : "Home"; }
    async function loadCms() {
        element("cms-state").textContent = "Loading CMS content...";
        try {
            var rows = await getJson(config.cmsContents);
            Object.keys(cmsFields).forEach(function (page) { cmsFields[page].forEach(function (field) {
                var item = rows.find(function (row) { return row.pageName === page && row.sectionKey === field[1]; });
                if (item && item.contentValue != null) element(field[0]).value = item.contentValue;
            }); });
            element("cms-state").textContent = rows.length ? rows.length + " saved content item(s) loaded." : "No saved CMS values. Current public page content remains the fallback.";
        } catch (error) { element("cms-state").textContent = error.message; }
    }
    async function saveCms() {
        if (savingCms) return;
        var page = currentCmsPage(), fields = cmsFields[page].filter(function (field) { return element(field[0]).value.trim() !== ""; });
        if (!fields.length) { element("cms-state").textContent = "Enter content before saving. Empty fields will not overwrite stored content."; return; }
        savingCms = true; element("save-cms").disabled = true;
        for (var i = 0; i < fields.length; i++) {
            var result = await postForm(config.saveCms, { pageName: page, sectionKey: fields[i][1], contentValue: element(fields[i][0]).value });
            if (!result.ok) { element("cms-state").textContent = "Unable to save " + page + " content. Check supported values and try again."; savingCms = false; element("save-cms").disabled = false; return; }
        }
        element("cms-state").textContent = page + " content saved. Public pages load these values as text.";
        savingCms = false; element("save-cms").disabled = false;
    }

    async function loadReport() {
        var start = element("report-start").value, end = element("report-end").value;
        if (!start || !end || end < start) { element("report-state").textContent = "Choose a valid start and end date."; return; }
        element("report-state").textContent = "Loading approved booking estimates..."; element("report-rows").replaceChildren();
        try {
            var url = config.report + "?startDate=" + encodeURIComponent(start) + "&endDate=" + encodeURIComponent(end), data = await getJson(url), body = element("report-rows");
            if (!data.rows.length) emptyRow(body, 5, "No approved reservations in this date range.");
            data.rows.forEach(function (item) { var row = document.createElement("tr"); appendCells(row, [item.bookingID, item.performer + " / " + item.eventTitle, item.stageName, dateLabel(item.scheduleDate) + " | " + timeRange(item), money(item.totalAmount)]); body.appendChild(row); });
            element("report-total").textContent = "Total approved booking estimate: " + money(data.totalEstimate);
            element("report-state").textContent = "Period: " + dateLabel(data.startDate) + " through " + dateLabel(data.endDate) + ". Estimates only; payment is not verified.";
        } catch (error) { element("report-state").textContent = error.message; }
    }

    async function loadAdminSystem() {
        try {
            var profile = await getJson(config.adminProfile);
            element("admin-profile-username").textContent = profile.username; element("admin-profile-role").textContent = profile.role; element("admin-server-time").textContent = profile.serverTime;
            element("admin-role-tag").textContent = profile.role; element("sidebar-admin-name").textContent = profile.username; element("sidebar-admin-role").textContent = profile.role;
            element("admin-profile-state").textContent = "Authenticated administrator profile loaded.";
        } catch (error) { element("admin-profile-state").textContent = error.message; }
        try {
            var info = await getJson(config.systemInformation), settings = element("system-settings");
            settings.replaceChildren(); element("system-state").textContent = info.settings.length ? "Supported non-sensitive system settings." : "No non-sensitive system settings are stored.";
            info.settings.forEach(function (setting) { var p = document.createElement("p"); p.textContent = setting.settingKey + ": " + setting.settingValue; settings.appendChild(p); });
        } catch (error) { element("system-state").textContent = error.message; }
        try {
            var access = await getJson(config.adminRoles); adminRoles = access.roles || []; element("admin-create-card").hidden = !access.canManage;
            var roleSelect = element("admin-role"); roleSelect.replaceChildren(); adminRoles.forEach(function (role) { roleSelect.add(new Option(role.roleName, role.roleName)); });
        } catch (error) { element("admin-save-state").textContent = error.message; }
        await loadAdministrators();
    }
    async function loadAdministrators() {
        element("admin-directory-state").textContent = "Loading administrator records...";
        try {
            administrators = await getJson(config.adminDirectory); var body = element("admin-rows"); body.replaceChildren();
            if (!administrators.length) emptyRow(body, 6, "No administrator accounts are recorded.");
            administrators.forEach(function (admin) {
                var row = document.createElement("tr"); appendCells(row, [admin.adminID, admin.username, admin.role, dateLabel(admin.createdAt), dateLabel(admin.updatedAt)]);
                var action = document.createElement("td");
                if (!element("admin-create-card").hidden) {
                    var select = document.createElement("select"); adminRoles.forEach(function (role) { select.add(new Option(role.roleName, role.roleName)); }); select.value = admin.role;
                    var button = document.createElement("button"); button.type = "button"; button.className = "secondary"; button.textContent = "Save role";
                    button.addEventListener("click", function () { if (window.confirm("Update this administrator role?")) updateAdministratorRole(admin.adminID, select.value); }); action.append(select, button);
                } else action.textContent = "-";
                row.appendChild(action); body.appendChild(row);
            });
            element("admin-directory-state").textContent = administrators.length + " administrator account(s). Name, email, and account status are not supported by tbl_admins.";
        } catch (error) { element("admin-directory-state").textContent = error.message; }
    }
    async function updateAdministratorRole(id, roleName) {
        var result = await postForm(config.updateAdminRole, { id: id, roleName: roleName });
        element("admin-save-state").textContent = result.ok ? result.data.message : "Unable to update role. The last Super Admin is protected.";
        if (result.ok) { await loadAdministrators(); await loadAdminSystem(); }
    }
    async function createAdministrator() {
        var username = element("admin-username").value.trim(), password = element("admin-password").value, confirmPassword = element("admin-confirm-password").value;
        if (username.length < 3 || username.length > 50 || password !== confirmPassword || new TextEncoder().encode(password).length < 12 || new TextEncoder().encode(password).length > 72) {
            element("admin-save-state").textContent = "Use a 3-50 character username and matching password of 12-72 UTF-8 bytes."; return;
        }
        if (!window.confirm("Create this administrator account with the selected role?")) return;
        var result = await postForm(config.createAdmin, { username: username, password: password, confirmPassword: confirmPassword, roleName: element("admin-role").value });
        element("admin-password").value = ""; element("admin-confirm-password").value = "";
        if (!result.ok) { element("admin-save-state").textContent = result.status === 409 ? "That username already exists." : "Unable to create administrator account."; return; }
        element("admin-username").value = ""; element("admin-save-state").textContent = result.data.message; await loadAdministrators();
    }

    async function saveSchedule() {
        if (savingSchedule) return;
        var values = { stageID: element("schedule-stage").value, date: element("schedule-date").value, startTime: element("schedule-start").value,
            endTime: element("schedule-end").value, status: element("schedule-status").value };
        if (!values.stageID || !values.date || !values.startTime || !values.endTime || values.endTime <= values.startTime) {
            element("schedule-save-state").textContent = "Choose a stage, future date, and valid start/end times."; return;
        }
        if (!window.confirm("Save this " + values.status.toLowerCase() + " schedule for the selected stage and time?")) return;
        savingSchedule = true; element("save-schedule").disabled = true; element("schedule-save-state").textContent = "Saving schedule...";
        try {
            var result = await postForm(config.saveSchedule, values);
            if (!result.ok) { element("schedule-save-state").textContent = result.message || "Unable to save schedule. Check the selected stage and time."; return; }
            element("schedule-save-state").textContent = result.data.message; await loadSchedules();
        } catch (error) { element("schedule-save-state").textContent = "Request failed. Check the administrator session and try again."; }
        finally { savingSchedule = false; element("save-schedule").disabled = false; }
    }

    async function saveStageRate(stageID, input) {
        var rate = Number(input.value);
        if (!Number.isFinite(rate) || rate < 0 || rate > 99999999.99) { element("stage-state").textContent = "Enter a rate from 0 to 99,999,999.99."; return; }
        if (!window.confirm("Save this stage hourly rate? Stored booking estimates will not change.")) return;
        var result = await postForm(config.stageRate, { stageID: stageID, hourlyRate: rate.toFixed(2) });
        element("stage-state").textContent = result.ok ? result.data.message : "Unable to update stage rate.";
        if (result.ok) await loadStages();
    }

    element("performer-search").addEventListener("input", showPerformers);
    element("performer-status-filter").addEventListener("change", showPerformers);
    element("refresh-performers").addEventListener("click", loadPerformers);
    element("refresh-announcements").addEventListener("click", loadAnnouncements);
    element("announcement-title").addEventListener("input", updateAnnouncementCounts);
    element("announcement-message").addEventListener("input", updateAnnouncementCounts);
    element("save-announcement").addEventListener("click", saveAnnouncement);
    element("clear-announcement").addEventListener("click", clearAnnouncement);
    element("reservation-search").addEventListener("input", showReservations);
    element("reservation-status-filter").addEventListener("change", showReservations);
    element("performer-filter").addEventListener("change", showReservations);
    element("refresh-stages").addEventListener("click", loadStages);
    element("save-schedule").addEventListener("click", saveSchedule);
    element("refresh-schedules").addEventListener("click", loadSchedules);
    ["schedule-filter-stage", "schedule-filter-status", "schedule-filter-date"].forEach(function (id) { element(id).addEventListener("change", showSchedules); });
    element("save-cms").addEventListener("click", saveCms);
    element("show-report").addEventListener("click", function () {
        element("report-section").scrollIntoView({ behavior: "smooth" });
        if (element("report-rows").children.length === 0) loadReport();
    });
    element("load-report").addEventListener("click", loadReport);
    element("print-report").addEventListener("click", function () {
        document.body.classList.add("print-report");
        window.addEventListener("afterprint", function clearPrintClass() { document.body.classList.remove("print-report"); window.removeEventListener("afterprint", clearPrintClass); });
        window.print();
    });
    element("create-admin").addEventListener("click", createAdministrator);
    element("refresh-admins").addEventListener("click", loadAdminSystem);
    element("admin-signout").addEventListener("click", async function () {
        if (!window.confirm("Sign out of StageSync?")) return;
        await postForm(config.logout, {}); window.location.href = "/Modules/LoginPage";
    });

    var now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), 1);
    element("report-start").value = start.toISOString().slice(0, 10); element("report-end").value = now.toISOString().slice(0, 10);
    loadPerformers(); loadDashboard(); loadStages(); loadAnnouncements(); loadReservations(); loadCms(); loadAdminSystem();
}());
