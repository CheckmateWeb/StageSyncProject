app.controller("StageSyncController", function ($scope, $q, StageSyncService) {


    $scope.userArray = [];
    $scope.user = {};
    $scope.isEditing = false;
    $scope.errorMessage = "";
    $scope.ConfirmPassword = "";

    $scope.loginData = {
        Username: '',
        Password: '',
        AccountType: ''
    };
    $scope.showPassword = false;

    $scope.loadAccounts = function () {
        StageSyncService.getPerformerTypes().then(function (response) {
            $scope.performerTypes = response.data;
            setTimeout(function () { if (typeof M !== 'undefined') M.FormSelect.init(document.querySelectorAll('select')); }, 0);
        });
    };
    $scope.loadPublishedAnnouncements = function () {
        $scope.publicAnnouncements = [];
        StageSyncService.publishedAnnouncements().then(function (r) {
            $scope.publicAnnouncements = r.data || [];
            $scope.publicAnnouncements.forEach(function (item) { var match = /^\/Date\((-?\d+)/.exec(item.createdAt || ''); if (match) item.createdAt = new Date(Number(match[1])); });
        });
    };
    $scope.publicCmsByPage = {};
    $scope.loadPublicCms = function (pageName) {
        StageSyncService.publicCmsContents(pageName).then(function (response) {
            var content = {};
            (response.data || []).forEach(function (item) { content[item.sectionKey] = item.contentValue; });
            $scope.publicCmsByPage[pageName] = content;
        });
    };
    $scope.sanitizeContact = function () { $scope.user.contactno = ($scope.user.contactno || '').replace(/[^0-9]/g, ''); };
    $scope.registrationFunc = function () {
        var user = $scope.user;
        if (!/^09[0-9]{9}$/.test(user.contactno || "")) { $scope.SweetAlertError("Enter an 11-digit mobile number beginning with 09."); return; }
        if (user.password !== $scope.ConfirmPassword) { $scope.SweetAlertError("Passwords do not match."); return; }
        if ($scope.registering) return;
        $scope.registering = true;
        var data = angular.extend({}, user, { __RequestVerificationToken: document.querySelector('input[name="__RequestVerificationToken"]').value });
        StageSyncService.register(data).then(function () { $scope.SweetAlertSuccess("Successfully registered!"); $scope.clearFunc(); }, function (error) { $scope.SweetAlertError((error.data && error.data.message) || "Registration failed. Please check your details."); }).finally(function () { $scope.registering = false; });
    };

    $scope.clearFunc = function () {
        $scope.user = {};
        $scope.ConfirmPassword = "";
        $scope.isEditing = false;
        $scope.errorMessage = "";
    };

    
    $scope.login = function () {
        var token = document.querySelector('input[name="__RequestVerificationToken"]');
        if (!token) { $scope.SweetAlertError("Unable to sign in. Reload the page."); return; }
        var accountType = $scope.loginData.AccountType;
        if (accountType !== 'Administrator' && accountType !== 'Performer') {
            $scope.SweetAlertError("Select an account type before signing in.");
            return;
        }
        var isAdmin = accountType === 'Administrator';
        var request = isAdmin ? StageSyncService.adminLogin : StageSyncService.performerLogin;
        request({ username: $scope.loginData.Username, password: $scope.loginData.Password,
            __RequestVerificationToken: token.value }).then(function () {
                $scope.clearLogin(); window.location.href = isAdmin ? "/Modules/AdminPage" : "/Modules/ReservationPage";
            }, function (error) {
                if (error.status === 403) $scope.SweetAlertError("Sign-in requires a secure HTTPS connection.");
                else if (error.status === 429) $scope.SweetAlertError("Too many sign-in attempts. Wait a few minutes and try again.");
                else $scope.SweetAlertError("Unable to sign in. Check your credentials or contact an administrator.");
            });
    };

    $scope.loginFunc = function () {
        $scope.login();
    };

    $scope.initLoginForm = function () {
        if (typeof M !== 'undefined' && M.updateTextFields) {
            setTimeout(function () { M.updateTextFields(); }, 0);
        }
    };

    $scope.clearLogin = function () {
        $scope.loginData = {
            Username: '',
            Password: '',
            AccountType: ''
        };
        $scope.showPassword = false;

        if (typeof M !== 'undefined' && M.updateTextFields) {
            setTimeout(function () {
                M.updateTextFields();
            }, 50);
        }
    };

    $scope.logout = function () {
        var token = document.querySelector('#performer-logout-form input[name="__RequestVerificationToken"]');
        StageSyncService.logout({ __RequestVerificationToken: token ? token.value : '' }).finally(function () { window.location.href = '/Modules/LoginPage'; });
    };

    $scope.initReservations = function () {
        $scope.reservation = {}; $scope.availableStages = []; $scope.myReservations = [];
        $scope.reservationMessage = ''; $scope.myReservationsMessage = '';
        $scope.stageLoadState = 'loading'; $scope.scheduleLoadState = 'choose-stage'; $scope.reservationLoadState = 'loading';
        $scope.reservationStatusFilter = 'All'; $scope.isSubmittingReservation = false;
        var scheduleRequestID = 0, scheduleCancelRequest = null, requestedStageID = null;
        function parseScheduleDate(value) {
            var dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
            if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
            var match = /^\/Date\((-?\d+)/.exec(value || '');
            return match ? new Date(Number(match[1])) : value;
        }
        $scope.availableSchedules = [];
        $scope.loadAvailableSchedules = function (retry) {
            var stageID = $scope.reservation.stageID;
            if (stageID && !retry && requestedStageID === Number(stageID) && $scope.scheduleLoadState === 'loading') return;
            $scope.reservation.scheduleID = null;
            $scope.availableSchedules = [];
            $scope.reservationMessage = '';
            $scope.scheduleErrorMessage = '';
            if (scheduleCancelRequest) { scheduleCancelRequest.resolve(); scheduleCancelRequest = null; }
            scheduleRequestID++;
            var requestID = scheduleRequestID;
            if (!stageID) { requestedStageID = null; $scope.scheduleLoadState = 'choose-stage'; return; }
            requestedStageID = Number(stageID);
            $scope.scheduleLoadState = 'loading';
            scheduleCancelRequest = $q.defer();
            StageSyncService.availableSchedules(stageID, scheduleCancelRequest.promise).then(function (r) {
                if (requestID !== scheduleRequestID || Number($scope.reservation.stageID) !== Number(stageID)) return;
                $scope.availableSchedules = r.data || [];
                $scope.availableSchedules.forEach(function (slot) { slot.scheduleDate = parseScheduleDate(slot.scheduleDate); });
                $scope.scheduleLoadState = $scope.availableSchedules.length ? 'ready' : 'empty';
            }, function (error) {
                if (requestID !== scheduleRequestID || Number($scope.reservation.stageID) !== Number(stageID)) return;
                $scope.scheduleLoadState = 'error';
                $scope.scheduleErrorMessage = error.xhrStatus === 'timeout' ? 'Schedule request timed out. Please try again.' : 'Unable to load schedules. Please try again.';
            }).finally(function () {
                if (requestID === scheduleRequestID) scheduleCancelRequest = null;
            });
        };
        $scope.retryAvailableSchedules = function () { $scope.loadAvailableSchedules(true); };
        $scope.loadMyReservations = function () {
            $scope.reservationLoadState = 'loading';
            StageSyncService.myReservations().then(function (r) {
                $scope.myReservations = r.data; $scope.myReservations.forEach(function (booking) { booking.scheduleDate = parseScheduleDate(booking.scheduleDate); });
                $scope.reservationLoadState = $scope.myReservations.length ? 'ready' : 'empty';
            }, function () { $scope.reservationLoadState = 'error'; });
        };
        $scope.selectedStage = function () { return $scope.availableStages.find(function (stage) { return Number(stage.stageID) === Number($scope.reservation.stageID); }); };
        $scope.selectedSchedule = function () { return $scope.availableSchedules.find(function (slot) { return Number(slot.scheduleID) === Number($scope.reservation.scheduleID); }); };
        $scope.scheduleTime = function (value) { var parts = String(value || '').split(':'); return parts.length > 1 ? parts[0] + ':' + parts[1] : '--'; };
        $scope.scheduleLabel = function (slot) {
            var date = slot.scheduleDate instanceof Date ? slot.scheduleDate.toLocaleDateString() : String(slot.scheduleDate || '');
            return date + ' - ' + $scope.scheduleTime(slot.startTime) + ' to ' + $scope.scheduleTime(slot.endTime);
        };
        $scope.scheduleDuration = function () {
            var slot = $scope.selectedSchedule(); if (!slot) return 0;
            function minutes(value) { var p = String(value || '').split(':'); return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0) + (Number(p[2]) || 0) / 60; }
            return Math.max(0, (minutes(slot.endTime) - minutes(slot.startTime)) / 60);
        };
        $scope.estimatedReservationCost = function () { var stage = $scope.selectedStage(); return stage ? Number(stage.hourlyRate) * $scope.scheduleDuration() : 0; };
        $scope.validReservation = function () {
            var stage = $scope.selectedStage();
            return !!stage && !!$scope.selectedSchedule() && !!($scope.reservation.eventTitle || '').trim() &&
                ($scope.reservation.eventTitle || '').trim().length <= 150 && Number.isInteger($scope.reservation.attendees) &&
                $scope.reservation.attendees > 0 && $scope.reservation.attendees <= Number(stage.capacity) && !$scope.isSubmittingReservation;
        };
        $scope.filteredReservations = function () {
            return $scope.myReservations.filter(function (booking) { return $scope.reservationStatusFilter === 'All' || booking.status === $scope.reservationStatusFilter; });
        };
        $scope.submitReservation = function () {
            if (!$scope.validReservation()) { $scope.reservationMessage = 'Complete the required fields and check the attendee limit.'; return; }
            if ($scope.isSubmittingReservation) return;
            $scope.isSubmittingReservation = true;
            var token = document.querySelector('input[name="__RequestVerificationToken"]');
            var data = angular.extend({}, $scope.reservation, { __RequestVerificationToken: token ? token.value : '' });
            StageSyncService.submitReservation(data).then(function (r) {
                var stageID = $scope.reservation.stageID;
                $scope.reservationMessage = r.data.message; $scope.reservation = { stageID: stageID };
                $scope.loadAvailableSchedules(); $scope.loadMyReservations();
            }, function (e) {
                if (e.status === 409) $scope.reservationMessage = 'That schedule is no longer available. Choose another time.';
                else if (e.status === 400) $scope.reservationMessage = 'Check the event title, schedule, and attendee count.';
                else if (e.status === 401) $scope.reservationMessage = 'Your performer session expired. Please sign in again.';
                else $scope.reservationMessage = 'The reservation could not be saved. Please try again later.';
            }).finally(function () { $scope.isSubmittingReservation = false; });
        };
        StageSyncService.availableStages().then(function (r) {
            $scope.availableStages = r.data || []; $scope.stageLoadState = $scope.availableStages.length ? 'ready' : 'empty';
            if ($scope.availableStages.length) setTimeout(function () { if (typeof M !== 'undefined' && M.updateTextFields) M.updateTextFields(); }, 0);
        }, function () { $scope.stageLoadState = 'error'; });
        $scope.loadMyReservations();
    };

   
    $scope.SweetAlertError = function (message) {
        Swal.fire({
            title: "Error!",
            text: message,
            icon: "error",
            confirmButtonColor: "#8bc34a"
        });
    };

    $scope.SweetAlertSuccess = function (message) {
        Swal.fire({
            title: "Success!",
            text: message,
            icon: "success",
            confirmButtonColor: "#8bc34a"
        });
    };

    // --- Page Navigation ---
    $scope.redirectHomePage = function () { window.location.href = "/Modules/HomePage"; };
    $scope.redirectAboutPage = function () { window.location.href = "/Modules/AboutPage"; };
    $scope.redirectContactPage = function () { window.location.href = "/Modules/ContactPage"; };
    $scope.redirectLoginPage = function () { window.location.href = "/Modules/LoginPage"; };
    $scope.redirectRegistrationPage = function () { window.location.href = "/Modules/RegistrationPage"; };

});
