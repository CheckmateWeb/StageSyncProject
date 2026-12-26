(function () {
    "use strict";
    var config = document.currentScript.dataset;
    var performers = [];
    var search = document.getElementById("performer-search");
    var performerState = document.getElementById("performer-state");
    var announcementState = document.getElementById("announcement-state");
    var performerRows = document.getElementById("performer-rows");
    var announcementRows = document.getElementById("announcement-rows");

    function renderRows(body, rows) {
        var fragment = document.createDocumentFragment();
        rows.forEach(function (values) {
            var row = document.createElement("tr");
            values.forEach(function (value) {
                var cell = document.createElement("td");
                cell.textContent = value == null ? "" : String(value);
                row.appendChild(cell);
            });
            fragment.appendChild(row);
        });
        body.replaceChildren(fragment);
    }

    function dateLabel(value) {
        if (!value) return "—";
        var match = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(value);
        var date = match ? new Date(Number(match[1])) : new Date(value);
        return isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
    }

    async function readList(url) {
        var response = await fetch(url, { headers: { Accept: "application/json" } });
        if (response.status === 401 || response.status === 403 || response.redirected) {
            throw new Error("Sign in as an administrator to view this information.");
        }
        if (!response.ok) throw new Error("Unable to load data. Please try again.");
        var data = await response.json();
        if (!Array.isArray(data)) throw new Error("Unexpected response from the server.");
        return data;
    }

    function showPerformers() {
        var term = search.value.trim().toLowerCase();
        var filtered = performers.filter(function (p) {
            return [p.username, p.firstname, p.lastname, p.email].join(" ").toLowerCase().includes(term);
        });
        renderRows(performerRows, filtered.map(function (p) {
            return [p.id, p.username, [p.firstname, p.lastname].join(" "), p.email, p.contactno, p.performertype];
        }));
        performerState.textContent = filtered.length ? filtered.length + " performer(s)." :
            (term ? "No matching performers." : "No registered performers.");
    }

    async function loadPerformers() {
        performerState.textContent = "Loading performers…";
        performerRows.replaceChildren();
        document.getElementById("performer-count").textContent = "—";
        try {
            performers = await readList(config.performers);
            document.getElementById("performer-count").textContent = performers.length;
            showPerformers();
        } catch (error) {
            performers = [];
            performerState.textContent = error.message || "Unable to load performers.";
        }
    }

    async function loadAnnouncements() {
        announcementState.textContent = "Loading announcements…";
        announcementRows.replaceChildren();
        try {
            var items = await readList(config.announcements);
            renderRows(announcementRows, items.map(function (item) {
                return [item.title, item.message, item.isPublished ? "Published" : "Draft", dateLabel(item.createdAt)];
            }));
            announcementState.textContent = items.length ? items.length + " announcement(s)." : "No announcements.";
        } catch (error) {
            announcementState.textContent = error.message || "Unable to load announcements.";
        }
    }

    search.addEventListener("input", showPerformers);
    document.getElementById("refresh-performers").addEventListener("click", loadPerformers);
    document.getElementById("refresh-announcements").addEventListener("click", loadAnnouncements);
    loadPerformers();
    loadAnnouncements();
}());
