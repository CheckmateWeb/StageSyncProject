(function () {
    "use strict";
    var config = document.currentScript.dataset;
    var performers = [], reservations = [], schedules = [], administrators = [], adminRoles = [];
    var savingAnnouncement = false, savingCms = false, savingSchedule = false, processingReservations = {}, announcementOriginalPublished = false;

    function element(id) { return document.getElementById(id); }
    function token() { var input = document.querySelector('input[name="__RequestVerificationToken"]'); return input ? input.value : ""; }
    function alertUser(title, text, icon) {
        return Swal.fire({ title: title, text: text, icon: icon, confirmButtonColor: "#8bc34a" });
    }
    function confirmAction(title, text, confirmText) {
        return Swal.fire({ title: title, text: text, icon: "warning", showCancelButton: true,
            confirmButtonText: confirmText || "Confirm", cancelButtonText: "Cancel", confirmButtonColor: "#8bc34a", cancelButtonColor: "#64748b" })
            .then(function (answer) { return answer.isConfirmed; });
    }
    function showSaving(title, text) {
        Swal.fire({ title: title, text: text || "Please wait...", allowOutsideClick: false, allowEscapeKey: false,
            didOpen: function () { Swal.showLoading(); } });
    }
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
    function manilaClockPart(options) {
        return new Intl.DateTimeFormat("en-CA", Object.assign({ timeZone: "Asia/Manila" }, options)).format(new Date());
    }
    function manilaDate() { return manilaClockPart({ year: "numeric", month: "2-digit", day: "2-digit" }); }
    function manilaTime() { return manilaClockPart({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
    function inputDate(value) {
        var date = value instanceof Date ? value : dateObject(value);
        if (!date) return "";
        return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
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
        var controller = new AbortController(), timer = window.setTimeout(function () { controller.abort(); }, 30000);
        try {
            var response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" }, body: body.toString(), signal: controller.signal });
            var data = null, message = response.statusText, responseText = await response.text();
            try { data = responseText ? JSON.parse(responseText) : null; if (data && data.message) message = data.message; }
            catch (_) { message = response.statusText || "The server could not complete the request."; }
            var hasSuccessMessage = !!(data && typeof data.message === "string" && data.message.length);
            var applicationFailed = data && (data.success === false || data.ok === false || !!data.error);
            return { ok: response.ok && hasSuccessMessage && !applicationFailed, status: response.status, data: data, message: message };
        } finally { window.clearTimeout(timer); }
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
            button.addEventListener("click", async function () {
                var newStatus = p.status === "Active" ? "Inactive" : "Active";
                var confirmed = await confirmAction(newStatus === "Inactive" ? "Deactivate performer?" : "Activate performer?",
                    "This will " + newStatus.toLowerCase() + " " + p.username + "'s account.", newStatus);
                if (confirmed) setPerformerStatus(p.id, newStatus, button);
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
    async function setPerformerStatus(id, status, button) {
        button.disabled = true;
        element("performer-state").textContent = "Saving performer status...";
        showSaving(status === "Active" ? "Activating performer" : "Deactivating performer", "Saving account status...");
        try {
            var result = await postForm(config.performerStatus, { id: id, status: status });
            if (!result.ok) { Swal.close(); element("performer-state").textContent = result.message || "Unable to update performer status."; alertUser("Unable to update performer", element("performer-state").textContent, "error"); return; }
            element("performer-state").textContent = result.data.message;
            await loadPerformers(); await loadDashboard();
            Swal.close(); await alertUser("Performer status updated", pStatusMessage(status), "success");
        } catch (error) { Swal.close(); element("performer-state").textContent = "Request failed. Check the administrator session and try again."; alertUser("Request failed", element("performer-state").textContent, "error"); }
        finally { button.disabled = false; }
    }

    function pStatusMessage(status) { return status === "Active" ? "Performer activated successfully." : "Performer deactivated successfully."; }

    function chartNumber(value) {
        var n = Number(value);
        return Number.isFinite(n) ? Math.max(0, n) : 0;
    }
    function chartSvg(tag, attributes) {
        var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
        Object.keys(attributes).forEach(function (key) { node.setAttribute(key, attributes[key]); });
        return node;
    }
    function renderDashboardCharts(data) {
        var weekly = element("weekly-chart"), trend = data.weeks || [];
        weekly.replaceChildren();
        element("weekly-state").textContent = trend.some(function (w) { return chartNumber(w.bookings); }) ? "" : "No bookings in this period.";
        if (trend.length && trend.some(function (w) { return chartNumber(w.bookings); })) {
            var max = Math.max.apply(null, trend.map(function (w) { return chartNumber(w.bookings); }).concat([1]));
            var svg = chartSvg("svg", { viewBox: "0 0 600 235", role: "img", "aria-label": "Weekly bookings line chart" });
            for (var tick = 0; tick <= 4; tick++) {
                var y = 190 - tick * 42;
                svg.appendChild(chartSvg("line", { x1: 40, y1: y, x2: 580, y2: y, class: "chart-grid" }));
                var label = chartSvg("text", { x: 32, y: y + 4, "text-anchor": "end", class: "chart-label" });
                label.textContent = String(Math.round(max * tick / 4)); svg.appendChild(label);
            }
            var points = trend.map(function (week, index) {
                return [40 + index * 540 / Math.max(1, trend.length - 1), 190 - chartNumber(week.bookings) / max * 168];
            });
            svg.appendChild(chartSvg("polyline", { points: points.map(function (p) { return p.join(","); }).join(" "), class: "chart-line" }));
            points.forEach(function (point, index) {
                var dot = chartSvg("circle", { cx: point[0], cy: point[1], r: 4, class: "chart-dot" });
                var title = chartSvg("title", {}); title.textContent = dateLabel(trend[index].weekStart) + ": " + trend[index].bookings;
                dot.appendChild(title); svg.appendChild(dot);
                var label = chartSvg("text", { x: point[0], y: 216, "text-anchor": index === 0 ? "start" : index === points.length - 1 ? "end" : "middle", class: "chart-label" });
                label.textContent = dateObject(trend[index].weekStart) ? dateObject(trend[index].weekStart).toLocaleDateString("en-PH", { month: "short", day: "numeric" }) : "";
                svg.appendChild(label);
            });
            weekly.appendChild(svg);
        }
        var breakdown = element("estimate-breakdown"), groups = data.estimateByStage || [];
        breakdown.replaceChildren();
        var total = groups.reduce(function (sum, g) { return sum + chartNumber(g.estimate); }, 0);
        element("estimate-state").textContent = total ? "" : "No approved booking estimates.";
        if (!total) return;
        var colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
        var offset = 0, slices = [], legend = document.createElement("div"), pie = document.createElement("div");
        legend.className = "pie-legend"; pie.className = "chart-pie"; pie.setAttribute("role", "img"); pie.setAttribute("aria-label", "Estimated value by stage");
        groups.forEach(function (group, index) {
            var value = chartNumber(group.estimate), end = offset + value / total * 100, color = colors[index % colors.length];
            slices.push(color + " " + offset + "% " + end + "%"); offset = end;
            var item = document.createElement("div"), swatch = document.createElement("span"), label = document.createElement("span");
            swatch.className = "chart-swatch"; swatch.style.background = color;
            label.textContent = group.stageName + " · " + Math.round(value / total * 100) + "%";
            item.append(swatch, label); legend.appendChild(item);
        });
        pie.style.background = "conic-gradient(" + slices.join(",") + ")";
        breakdown.append(pie, legend);
    }
    function renderStatusBars(items) {
        var bars = element("stage-bar-chart");
        bars.replaceChildren();
        if (!items.length) { bars.textContent = "No reservation requests."; return; }
        var counts = new Map();
        items.forEach(function (item) {
            var status = item.status || "Unknown";
            counts.set(status, (counts.get(status) || 0) + 1);
        });
        var high = Math.max.apply(null, Array.from(counts.values()));
        var colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
        Array.from(counts.entries()).sort(function (a, b) { return a[0].localeCompare(b[0]); }).forEach(function (entry, index) {
            var bar = document.createElement("div"), track = document.createElement("span"), fill = document.createElement("span"), caption = document.createElement("span");
            bar.className = "stage-bar-item"; track.className = "stage-bar-track"; fill.className = "stage-bar-fill";
            fill.style.height = (entry[1] / high * 100) + "%"; fill.style.background = colors[index % colors.length];
            caption.textContent = entry[0] + " · " + entry[1];
            track.appendChild(fill); bar.append(track, caption); bars.appendChild(bar);
        });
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
        try { reservations = await getJson(config.reservations); fillPerformerTypes(); showReservations(); renderStatusBars(reservations); }
        catch (error) { reservations = []; element("reservation-state").textContent = error.message; element("stage-bar-chart").textContent = "Unable to load reservation statuses."; }
    }
    async function processReservation(item, decision, button) {
        if (processingReservations[item.bookingID]) return;
        var confirmed = await confirmAction(decision === "Approved" ? "Approve reservation?" : "Reject reservation?",
            item.performer + " — " + item.eventTitle + " on " + dateLabel(item.scheduleDate) + " (" + timeRange(item) + ").",
            decision === "Approved" ? "Approve" : "Reject");
        if (!confirmed) return;
        var remarks = "";
        if (decision === "Rejected") {
            var feedback = await Swal.fire({ title: "Rejection feedback", input: "textarea", inputLabel: "Optional reason for the performer",
                inputValue: item.remarks || "", showCancelButton: true, confirmButtonText: "Reject reservation", cancelButtonText: "Cancel",
                confirmButtonColor: "#8bc34a", cancelButtonColor: "#64748b", inputAttributes: { maxlength: 255 } });
            if (!feedback.isConfirmed) return;
            remarks = feedback.value || "";
        }
        processingReservations[item.bookingID] = true; button.disabled = true;
        element("reservation-state").textContent = "Processing reservation...";
        showSaving(decision === "Approved" ? "Approving reservation" : "Rejecting reservation", "Saving reservation status...");
        var result;
        try { result = await postForm(config.processReservation, { id: item.bookingID, decision: decision, remarks: remarks }); }
        catch (error) { Swal.close(); element("reservation-state").textContent = "Request failed. Check the administrator session and try again."; processingReservations[item.bookingID] = false; button.disabled = false; alertUser("Request failed", element("reservation-state").textContent, "error"); return; }
        if (!result.ok) { Swal.close(); element("reservation-state").textContent = result.message || "Unable to process this reservation."; processingReservations[item.bookingID] = false; button.disabled = false; alertUser("Reservation could not be processed", element("reservation-state").textContent, "error"); return; }
        element("reservation-state").textContent = "Reservation " + decision.toLowerCase() + ".";
        await loadReservations(); await loadDashboard(); await loadStages(); await loadSchedules();
        if (element("report-start").value && element("report-end").value) await loadReport();
        Swal.close(); await alertUser("Reservation " + decision.toLowerCase(), "Reservation " + decision.toLowerCase() + " successfully.", "success");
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
                var controls = document.createElement("div"), amount = document.createElement("div"), prefix = document.createElement("span");
                controls.className = "rate-controls"; amount.className = "rate-amount"; prefix.textContent = "₱"; prefix.setAttribute("aria-hidden", "true");
                button.addEventListener("click", function () { updateStageRate(stage.stageID, input.value, button); });
                amount.append(prefix, input); controls.append(amount, button); action.appendChild(controls); row.appendChild(action); element("stage-rows").appendChild(row);
            });
            element("stage-state").textContent = stages.length ? stages.length + " stage(s)." : "No stages configured.";
            await loadSchedules();
        } catch (error) { element("stage-state").textContent = error.message; }
    }
    async function updateStageRate(stageID, value, button) {
        var rate = Number(value); if (!Number.isFinite(rate) || rate < 0 || rate > 99999999.99) { alertUser("Invalid hourly rate", "Enter a rate from 0 to 99,999,999.99.", "warning"); return; }
        if (!await confirmAction("Update stage rate?", "Existing booking estimates will remain unchanged.", "Save rate")) return;
        button.disabled = true; element("stage-state").textContent = "Saving stage rate...";
        showSaving("Saving stage rate", "Updating the database...");
        try {
            var result = await postForm(config.stageRate, { stageID: stageID, hourlyRate: rate.toFixed(2) });
            if (!result.ok) { element("stage-state").textContent = result.message || "Unable to update stage rate."; Swal.close(); alertUser("Unable to update stage rate", element("stage-state").textContent, "error"); return; }
            element("stage-state").textContent = result.data.message; await loadStages(); Swal.close();
            await alertUser("Stage rate updated", "The hourly rate was saved successfully.", "success");
        } catch (error) { Swal.close(); element("stage-state").textContent = "Request failed. Check the administrator session and try again."; alertUser("Request failed", element("stage-state").textContent, "error"); }
        finally { button.disabled = false; }
    }
    function showSchedules() {
        var stageID = element("schedule-filter-stage").value, status = element("schedule-filter-status").value, date = element("schedule-filter-date").value;
        var rows = schedules.filter(function (s) { return (!stageID || String(s.stageID) === stageID) && (!status || s.status === status) && (!date || inputDate(s.scheduleDate) === date); });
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
                edit.addEventListener("click", function () { element("announcement-id").value = item.announcementID; element("announcement-title").value = item.title; element("announcement-message").value = item.message || ""; element("announcement-published").checked = item.isPublished; announcementOriginalPublished = item.isPublished; updateAnnouncementCounts(); });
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
        element("announcement-id").value = "0"; element("announcement-title").value = ""; element("announcement-message").value = ""; element("announcement-published").checked = false; announcementOriginalPublished = false; updateAnnouncementCounts();
    }
    async function saveAnnouncement() {
        if (savingAnnouncement) return;
        var title = element("announcement-title").value.trim(), message = element("announcement-message").value;
        if (!title || title.length > 100 || message.length > 150) { alertUser("Check announcement details", "Enter a title up to 100 characters and a message up to 150 characters.", "warning"); return; }
        var published = element("announcement-published").checked;
        if (published !== announcementOriginalPublished) {
            var confirmText = published ? "Publish" : "Unpublish";
            if (!await confirmAction(confirmText + " announcement?", "This changes whether the announcement appears on the public Home page.", confirmText)) return;
        }
        savingAnnouncement = true; element("save-announcement").disabled = true;
        showSaving("Saving announcement", "Updating announcement content...");
        try {
            var result = await postForm(config.saveAnnouncement, { announcementID: element("announcement-id").value, title: title, message: message,
                isPublished: published ? "true" : "false" });
            if (!result.ok) { Swal.close(); element("announcement-state").textContent = result.message || "Unable to save announcement."; await alertUser("Unable to save announcement", element("announcement-state").textContent, "error"); return; }
            clearAnnouncement(); element("announcement-state").textContent = result.data.message; await loadAnnouncements(); Swal.close();
            await alertUser(published ? "Announcement published" : "Announcement saved", published ? "The announcement is now visible on the public Home page." : "Announcement changes were saved successfully.", "success");
        } catch (error) { Swal.close(); element("announcement-state").textContent = "Unable to connect to the server."; await alertUser("Request failed", element("announcement-state").textContent, "error"); }
        finally { savingAnnouncement = false; element("save-announcement").disabled = false; }
    }

    var cmsOriginal = {};
    var cmsFields = {
        Home: [["hero-headline", "hero-headline"], ["hero-description", "hero-description"], ["hero-cta", "hero-cta"], ["hero-image", "hero-image", true], ["hero-video", "hero-video", true]],
        About: [["about-overview", "overview"], ["about-image", "page-image", true], ["about-video", "page-video", true]],
        Contact: [["contact-email", "support-email"], ["contact-hotline", "hotline"], ["contact-location", "location"], ["contact-image", "page-image", true], ["contact-video", "page-video", true]],
        Footer: [["footer-description", "description"], ["footer-link", "link-label"], ["footer-destination", "link-destination"]]
    };
    function currentCmsPage() { var tab = document.querySelector('input[name="cms-tab"]:checked'); return tab ? tab.id.replace("cms-", "").replace(/^./, function (c) { return c.toUpperCase(); }) : "Home"; }
    async function loadCms() {
        element("cms-state").textContent = "Loading CMS content...";
        try {
            var rows = await getJson(config.cmsContents);
            Object.keys(cmsFields).forEach(function (page) { cmsFields[page].forEach(function (field) {
                var item = rows.find(function (row) { return row.pageName === page && row.sectionKey === field[1]; });
                var value = item && item.contentValue != null ? item.contentValue : "";
                element(field[0]).value = value;
                cmsOriginal[field[0]] = value;
            }); });
            element("cms-state").textContent = rows.length ? rows.length + " saved content item(s) loaded." : "No saved CMS values. Current public page content remains the fallback.";
        } catch (error) { element("cms-state").textContent = error.message; }
    }
    function selectedCmsFile(field) {
        var input = field[2] && element(field[0] + "-file");
        return input && input.files.length ? input.files[0] : null;
    }
    async function uploadCmsField(page, field, file) {
        var body = new FormData();
        body.append("__RequestVerificationToken", token());
        body.append("pageName", page); body.append("sectionKey", field[1]);
        body.append("mediaFile", file);
        var response = await fetch(config.saveCms, { method: "POST", body: body });
        var data = null;
        try { data = await response.json(); } catch (_) { }
        return { ok: response.ok && !!(data && data.message && data.success !== false), data: data, message: data && data.message };
    }
    async function saveCms() {
        if (savingCms) return;
        var page = currentCmsPage(), fields = cmsFields[page].filter(function (field) {
            return !!selectedCmsFile(field) || element(field[0]).value.trim() !== "" || (field[2] && !!cmsOriginal[field[0]]);
        });
        if (!fields.length) { await alertUser("Content required", "Enter content before saving. Empty fields will not overwrite stored content.", "warning"); return; }
        if (fields.some(function (field) { return element(field[0]).value.length > 10000 || (selectedCmsFile(field) && selectedCmsFile(field).size > 20 * 1024 * 1024); })) { await alertUser("Content is too large", "Text is limited to 10,000 characters and files to 20 MB.", "warning"); return; }
        if (!await confirmAction("Publish " + page + " content?", "The saved content will appear on the corresponding public page.", "Publish content")) return;
        savingCms = true; element("save-cms").disabled = true;
        showSaving("Publishing " + page + " content", "Saving content and media...");
        try {
            for (var i = 0; i < fields.length; i++) {
                var file = selectedCmsFile(fields[i]);
                var result = file ? await uploadCmsField(page, fields[i], file) :
                    await postForm(config.saveCms, { pageName: page, sectionKey: fields[i][1], contentValue: element(fields[i][0]).value });
                if (!result.ok) { element("cms-state").textContent = result.message || "Unable to save " + page + " content. Check supported values and try again."; Swal.close(); await alertUser("Unable to publish content", element("cms-state").textContent, "error"); return; }
                if (file) { element(fields[i][0]).value = result.data.contentValue; element(fields[i][0] + "-file").value = ""; }
            }
            element("cms-state").textContent = page + " content published.";
            await loadCms(); Swal.close(); await alertUser("Content published", page + " content was saved successfully.", "success");
        } catch (error) {
            Swal.close(); element("cms-state").textContent = "Unable to connect to the server.";
            await alertUser("Request failed", element("cms-state").textContent, "error");
        } finally {
            savingCms = false; element("save-cms").disabled = false;
        }
    }

    async function loadReport() {
        var start = element("report-start").value, end = element("report-end").value;
        if (!start || !end || end < start) { element("report-state").textContent = "Choose a valid start and end date."; await alertUser("Invalid report dates", "Choose a start date and an end date on or after it.", "warning"); return; }
        element("report-state").textContent = "Loading approved booking estimates..."; element("report-rows").replaceChildren();
        try {
            var url = config.report + "?startDate=" + encodeURIComponent(start) + "&endDate=" + encodeURIComponent(end), data = await getJson(url), body = element("report-rows");
            if (!data.rows.length) { emptyRow(body, 5, "No approved reservations in this date range."); await alertUser("No report records", "There are no approved booking estimates in this date range.", "info"); }
            data.rows.forEach(function (item) { var row = document.createElement("tr"); appendCells(row, [item.bookingID, item.performer + " / " + item.eventTitle, item.stageName, dateLabel(item.scheduleDate) + " | " + timeRange(item), money(item.totalAmount)]); body.appendChild(row); });
            element("report-total").textContent = "Total approved booking estimate: " + money(data.totalEstimate);
            element("report-state").textContent = "Period: " + dateLabel(data.startDate) + " through " + dateLabel(data.endDate) + ". Estimates only; payment is not verified.";
        } catch (error) { element("report-state").textContent = error.message; await alertUser("Report unavailable", error.message, "error"); }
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
                    button.addEventListener("click", async function () {
                        if (select.value === admin.role) { await alertUser("No role change", "Select a different role before saving.", "info"); return; }
                        if (await confirmAction("Change administrator role?", "This changes the permissions assigned to " + admin.username + ".", "Change role"))
                            updateAdministratorRole(admin.adminID, select.value, button);
                    }); action.append(select, button);
                } else action.textContent = "-";
                row.appendChild(action); body.appendChild(row);
            });
            element("admin-directory-state").textContent = administrators.length + " administrator account(s). Name, email, and account status are not supported by tbl_admins.";
        } catch (error) { element("admin-directory-state").textContent = error.message; }
    }
    async function updateAdministratorRole(id, roleName, button) {
        button.disabled = true; showSaving("Updating administrator role", "Checking permissions and saving...");
        try {
            var result = await postForm(config.updateAdminRole, { id: id, roleName: roleName });
            if (!result.ok) { Swal.close(); element("admin-save-state").textContent = result.message || (result.status === 409 ? "The last Super Admin cannot be demoted." : "Unable to update role."); await alertUser("Unable to update role", element("admin-save-state").textContent, "error"); return; }
            element("admin-save-state").textContent = result.data.message; await loadAdminSystem(); Swal.close();
            await alertUser("Administrator role updated", "The role change was saved successfully.", "success");
        } catch (error) { Swal.close(); element("admin-save-state").textContent = "Unable to connect to the server."; await alertUser("Request failed", element("admin-save-state").textContent, "error"); }
        finally { button.disabled = false; }
    }
    async function createAdministrator() {
        var username = element("admin-username").value.trim(), password = element("admin-password").value, confirmPassword = element("admin-confirm-password").value;
        if (username.length < 3 || username.length > 50 || password !== confirmPassword || new TextEncoder().encode(password).length < 12 || new TextEncoder().encode(password).length > 72) {
            await alertUser("Check administrator details", "Use a 3-50 character username and matching password of 12-72 UTF-8 bytes.", "warning"); return;
        }
        var roleName = element("admin-role").value;
        if (!roleName) { await alertUser("Select a role", "Choose an administrator role before continuing.", "warning"); return; }
        if (!await confirmAction("Create administrator?", "Create " + username + " with the " + roleName + " role?", "Create account")) return;
        var button = element("create-admin"); button.disabled = true; showSaving("Creating administrator", "Saving the administrator account...");
        try {
            var result = await postForm(config.createAdmin, { username: username, password: password, confirmPassword: confirmPassword, roleName: roleName });
            element("admin-password").value = ""; element("admin-confirm-password").value = "";
            if (!result.ok) { Swal.close(); element("admin-save-state").textContent = result.message || (result.status === 409 ? "That username already exists." : "Unable to create administrator account."); await alertUser("Unable to create administrator", element("admin-save-state").textContent, "error"); return; }
            element("admin-username").value = ""; element("admin-save-state").textContent = result.data.message; await loadAdministrators(); Swal.close();
            await alertUser("Administrator registered", "The administrator account was saved successfully.", "success");
        } catch (error) { Swal.close(); element("admin-save-state").textContent = "Unable to connect to the server."; await alertUser("Request failed", element("admin-save-state").textContent, "error"); }
        finally { button.disabled = false; }
    }

    async function saveSchedule() {
        if (savingSchedule) return;
        var values = { stageID: element("schedule-stage").value, date: element("schedule-date").value, startTime: element("schedule-start").value,
            endTime: element("schedule-end").value, status: element("schedule-status").value };
        if (!values.stageID) { alertUser("Select a stage", "Choose a stage before saving a schedule.", "warning"); return; }
        if (!values.date || values.date < manilaDate() || (values.date === manilaDate() && values.startTime <= manilaTime())) {
            alertUser("Choose a future date and time", "Schedules must start in the future using Philippine local time.", "warning"); return;
        }
        if (!values.startTime || !values.endTime || values.endTime <= values.startTime) {
            alertUser("Invalid time range", "End time must be later than start time.", "warning"); return;
        }
        if (!await confirmAction(values.status === "Blocked" ? "Block this stage time?" : "Save available schedule?",
            dateLabel(values.date) + ", " + values.startTime + " to " + values.endTime + ".", values.status === "Blocked" ? "Block schedule" : "Save schedule")) return;
        savingSchedule = true; element("save-schedule").disabled = true; element("schedule-save-state").textContent = "Saving schedule...";
        showSaving("Saving schedule", "Checking stage availability and overlaps...");
        try {
            var result = await postForm(config.saveSchedule, values);
            if (!result.ok) { element("schedule-save-state").textContent = result.message || "Unable to save schedule. Check the selected stage and time."; Swal.close(); alertUser("Unable to save schedule", element("schedule-save-state").textContent, "error"); return; }
            element("schedule-save-state").textContent = result.data.message; await loadSchedules(); Swal.close();
            await alertUser("Schedule saved", "The schedule was saved successfully.", "success");
        } catch (error) { Swal.close(); element("schedule-save-state").textContent = "Request failed. Check the administrator session and try again."; alertUser("Request failed", element("schedule-save-state").textContent, "error"); }
        finally { savingSchedule = false; element("save-schedule").disabled = false; }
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
    element("refresh-dashboard").addEventListener("click", function () { loadDashboard(); loadReservations(); });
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
    element("admin-signout").addEventListener("click", async function (event) {
        var button = event.currentTarget;
        if (!await confirmAction("Sign out?", "You will need to sign in again to access the Admin Dashboard.", "Sign out")) return;
        button.disabled = true; showSaving("Signing out", "Ending your administrator session...");
        try {
            var result = await postForm(config.logout, {});
            if (!result.ok) { Swal.close(); button.disabled = false; await alertUser("Unable to sign out", result.message || "Please try again.", "error"); return; }
            Swal.close(); await alertUser("Signed out", "Your administrator session has ended.", "success"); window.location.href = "/Modules/LoginPage";
        } catch (error) { Swal.close(); button.disabled = false; await alertUser("Sign out failed", "Unable to connect to the server. Please try again.", "error"); }
    });

    var today = manilaDate();
    element("report-start").value = today.slice(0, 7) + "-01"; element("report-end").value = today;
    var adminNav = document.querySelector(".admin-nav-disclosure"), compactNav = window.matchMedia("(max-width: 1024px)");
    function syncAdminNav() { adminNav.open = !compactNav.matches; }
    if (adminNav) {
        syncAdminNav();
        compactNav.addEventListener("change", syncAdminNav);
        adminNav.addEventListener("click", function (event) {
            if (compactNav.matches && event.target.closest("a")) adminNav.open = false;
        });
    }
    loadPerformers(); loadDashboard(); loadStages(); loadAnnouncements(); loadReservations(); loadCms(); loadAdminSystem();
}());
