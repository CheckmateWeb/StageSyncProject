app.controller("StageSyncController", function ($scope, $q, StageSyncService) {

    function operationSucceeded(response) {
        return !!(response && response.data && response.data.success !== false && response.data.ok !== false &&
            typeof response.data.message === "string" && response.data.message.length > 0);
    }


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
        $scope.performerTypeLoadState = 'loading';
        StageSyncService.getPerformerTypes().then(function (response) {
            $scope.performerTypes = response.data || [];
            $scope.performerTypeLoadState = $scope.performerTypes.length ? 'ready' : 'empty';
            setTimeout(function () { if (typeof M !== 'undefined') M.FormSelect.init(document.querySelectorAll('select')); }, 0);
        }, function (error) {
            $scope.performerTypes = []; $scope.performerTypeLoadState = 'error';
            $scope.SweetAlertError(error.status === 0 ? "Unable to load performer types. Check the server connection." : "Unable to load performer types. Please refresh and try again.");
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
        var username = (user.username || '').trim(), first = (user.firstname || '').trim();
        var middle = (user.middlename || '').trim(), last = (user.lastname || '').trim();
        var email = (user.email || '').trim(), password = user.password || '';
        if (username.length < 3 || username.length > 20) { $scope.SweetAlertWarning("Username must be between 3 and 20 characters."); return; }
        if (!user.performertype) { $scope.SweetAlertWarning("Please select a performer type."); return; }
        if (first.length < 2 || first.length > 50 || middle.length > 50 || last.length < 2 || last.length > 50) {
            $scope.SweetAlertWarning("Enter a first and last name between 2 and 50 characters. Middle name may be left blank."); return;
        }
        if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $scope.SweetAlertWarning("Please enter a valid email address."); return; }
        if (!/^09[0-9]{9}$/.test(user.contactno || "")) { $scope.SweetAlertWarning("Contact number must contain 11 digits beginning with 09."); return; }
        if (password.length < 8 || password.length > 128) { $scope.SweetAlertWarning("Password must be between 8 and 128 characters."); return; }
        if (password !== $scope.ConfirmPassword) { $scope.SweetAlertWarning("Passwords do not match."); return; }
        if ($scope.registering) return;
        $scope.registering = true;
        var token = document.querySelector('input[name="__RequestVerificationToken"]');
        if (!token) { $scope.registering = false; $scope.SweetAlertError("Unable to register. Reload the page and try again."); return; }
        var data = angular.extend({}, user, { username: username, firstname: first, middlename: middle, lastname: last, email: email,
            confirmPassword: $scope.ConfirmPassword, __RequestVerificationToken: token.value });
        Swal.fire({ title: "Registering performer", text: "Saving your account...", allowOutsideClick: false, allowEscapeKey: false, didOpen: function () { Swal.showLoading(); } });
        StageSyncService.register(data).then(function (response) {
            Swal.close();
            if (!operationSucceeded(response)) { $scope.SweetAlertError("The server did not confirm the registration. Please try again."); return; }
            $scope.clearFunc(); $scope.SweetAlertSuccess(response.data.message);
        }, function (error) {
            Swal.close(); $scope.SweetAlertError((error.data && error.data.message) || (error.status === 0 ? "Unable to connect to the server." : "Registration failed. Please check your details."));
        }).finally(function () { $scope.registering = false; });
    };

    $scope.clearFunc = function () {
        $scope.user = {};
        $scope.ConfirmPassword = "";
        $scope.isEditing = false;
        $scope.errorMessage = "";
    };

    
    $scope.login = function () {
        if ($scope.signingIn) return;
        var token = document.querySelector('input[name="__RequestVerificationToken"]');
        if (!token) { $scope.SweetAlertError("Unable to sign in. Reload the page."); return; }
        var accountType = $scope.loginData.AccountType;
        if (accountType !== 'Administrator' && accountType !== 'Performer') {
            $scope.SweetAlertWarning("Select an account type before signing in.");
            return;
        }
        if (!($scope.loginData.Username || '').trim() || !($scope.loginData.Password || '')) {
            $scope.SweetAlertWarning("Please enter your username and password."); return;
        }
        var isAdmin = accountType === 'Administrator';
        var request = isAdmin ? StageSyncService.adminLogin : StageSyncService.performerLogin;
        $scope.signingIn = true;
        Swal.fire({ title: "Signing in", text: "Checking your account...", allowOutsideClick: false, allowEscapeKey: false, didOpen: function () { Swal.showLoading(); } });
        request({ username: $scope.loginData.Username.trim(), password: $scope.loginData.Password,
            __RequestVerificationToken: token.value }).then(function (response) {
                if (!operationSucceeded(response)) { Swal.close(); $scope.SweetAlertError("The server did not confirm sign in."); return; }
                Swal.close(); $scope.clearLogin();
                $scope.SweetAlertSuccess("Sign in successful.").then(function () { window.location.href = isAdmin ? "/Modules/AdminPage" : "/Modules/ReservationPage"; });
            }, function (error) {
                Swal.close();
                if (error.status === 403) $scope.SweetAlertError("Sign-in requires a secure HTTPS connection.");
                else if (error.status === 429) $scope.SweetAlertError("Too many sign-in attempts. Wait a few minutes and try again.");
                else if (error.status === 0) $scope.SweetAlertError("Unable to connect to the server. Please try again.");
                else $scope.SweetAlertError("Invalid username or password, or this account is not active.");
            }).finally(function () { $scope.signingIn = false; });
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
        if ($scope.signingOut) return;
        Swal.fire({ title: "Sign out?", text: "You will need to sign in again to access your reservations.", icon: "warning", showCancelButton: true,
            confirmButtonText: "Sign out", cancelButtonText: "Cancel", confirmButtonColor: "#8bc34a", cancelButtonColor: "#64748b" }).then(function (answer) {
            if (!answer.isConfirmed) return;
        var token = document.querySelector('#performer-logout-form input[name="__RequestVerificationToken"]');
            $scope.signingOut = true;
            Swal.fire({ title: "Signing out", allowOutsideClick: false, allowEscapeKey: false, didOpen: function () { Swal.showLoading(); } });
            StageSyncService.logout({ __RequestVerificationToken: token ? token.value : '' }).then(function (response) {
                Swal.close();
                if (!operationSucceeded(response)) { $scope.SweetAlertError("The server did not confirm sign out."); return; }
                $scope.SweetAlertSuccess(response.data.message).then(function () { window.location.href = '/Modules/LoginPage'; });
            }, function () { Swal.close(); $scope.SweetAlertError("Unable to sign out. Please try again."); }).finally(function () { $scope.signingOut = false; });
        });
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
            function minutes(value) {
                var match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(String(value || '').trim());
                if (!match) return 0;
                var hours = Number(match[1]);
                if (match[4]) hours = hours % 12 + (match[4].toUpperCase() === 'PM' ? 12 : 0);
                return hours * 60 + Number(match[2]) + (Number(match[3]) || 0) / 60;
            }
            return Math.max(0, (minutes(slot.endTime) - minutes(slot.startTime)) / 60);
        };
        $scope.hasReservationEstimate = function () {
            var stage = $scope.selectedStage();
            return !!stage && !!$scope.selectedSchedule() && stage.hourlyRate != null &&
                Number.isFinite(Number(stage.hourlyRate)) && Number(stage.hourlyRate) >= 0 && $scope.scheduleDuration() > 0;
        };
        $scope.estimatedReservationCost = function () {
            return $scope.hasReservationEstimate() ? Number($scope.selectedStage().hourlyRate) * $scope.scheduleDuration() : 0;
        };
        $scope.validReservation = function () {
            var stage = $scope.selectedStage();
            return !!stage && $scope.hasReservationEstimate() && !!($scope.reservation.eventTitle || '').trim() &&
                ($scope.reservation.eventTitle || '').trim().length <= 150 && Number.isInteger($scope.reservation.attendees) &&
                $scope.reservation.attendees > 0 && $scope.reservation.attendees <= Number(stage.capacity) && !$scope.isSubmittingReservation;
        };
        $scope.filteredReservations = function () {
            return $scope.myReservations.filter(function (booking) { return $scope.reservationStatusFilter === 'All' || booking.status === $scope.reservationStatusFilter; });
        };
        $scope.submitReservation = function () {
            var stage = $scope.selectedStage(), slot = $scope.selectedSchedule();
            if (!($scope.reservation.eventTitle || '').trim() || ($scope.reservation.eventTitle || '').trim().length > 150) { $scope.SweetAlertWarning("Enter an event title up to 150 characters."); return; }
            if (!stage) { $scope.SweetAlertWarning("Please select an available stage."); return; }
            if (!slot) { $scope.SweetAlertWarning("Please select an available schedule."); return; }
            if (!Number.isInteger($scope.reservation.attendees) || $scope.reservation.attendees < 1) { $scope.SweetAlertWarning("Enter a valid expected attendee count."); return; }
            if ($scope.reservation.attendees > Number(stage.capacity)) { $scope.SweetAlertWarning("Expected attendees exceed this stage's capacity."); return; }
            if (!$scope.validReservation()) { $scope.SweetAlertWarning("Please complete all required reservation details."); return; }
            if ($scope.isSubmittingReservation) return;
            var summary = "" + stage.stageName + "\n" + $scope.reservation.eventTitle.trim() + "\n" + $scope.scheduleLabel(slot) +
                "\n" + $scope.reservation.attendees + " attendees\nEstimated cost: ₱" + Number($scope.estimatedReservationCost()).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            Swal.fire({ title: "Submit this reservation?", text: summary, icon: "question", showCancelButton: true,
                confirmButtonText: "Submit reservation", cancelButtonText: "Cancel", confirmButtonColor: "#8bc34a", cancelButtonColor: "#64748b" }).then(function (answer) {
                if (!answer.isConfirmed || $scope.isSubmittingReservation) return;
            $scope.isSubmittingReservation = true;
            var token = document.querySelector('input[name="__RequestVerificationToken"]');
                if (!token) { $scope.isSubmittingReservation = false; $scope.SweetAlertError("Your form security token is missing. Reload the page and try again."); return; }
            var data = angular.extend({}, $scope.reservation, { __RequestVerificationToken: token ? token.value : '' });
                data.eventTitle = ($scope.reservation.eventTitle || '').trim();
                Swal.fire({ title: "Submitting reservation", text: "Checking the selected schedule...", allowOutsideClick: false, allowEscapeKey: false, didOpen: function () { Swal.showLoading(); } });
            StageSyncService.submitReservation(data).then(function (r) {
                if (!operationSucceeded(r)) { Swal.close(); $scope.SweetAlertError("The server did not confirm the reservation. Please try again."); return; }
                var stageID = $scope.reservation.stageID;
                    Swal.close(); $scope.reservationMessage = r.data.message; $scope.reservation = { stageID: stageID };
                $scope.loadAvailableSchedules(); $scope.loadMyReservations();
                    $scope.SweetAlertSuccess(r.data.message || "Reservation submitted successfully.");
            }, function (e) {
                    Swal.close();
                    var message = e.data && e.data.message;
                    if (e.status === 409) message = message || 'That schedule is no longer available. Choose another time.';
                    else if (e.status === 400) message = message || 'Check the event title, schedule, and attendee count.';
                    else if (e.status === 401) message = 'Your performer session expired. Please sign in again.';
                    else if (e.status === 0) message = 'Unable to connect to the server. Please try again.';
                    else message = message || 'The reservation could not be saved. Please try again later.';
                    $scope.reservationMessage = message; $scope.SweetAlertError(message);
            }).finally(function () { $scope.isSubmittingReservation = false; });
            });
        };
        StageSyncService.availableStages().then(function (r) {
            $scope.availableStages = r.data || []; $scope.stageLoadState = $scope.availableStages.length ? 'ready' : 'empty';
            if ($scope.availableStages.length) setTimeout(function () { if (typeof M !== 'undefined' && M.updateTextFields) M.updateTextFields(); }, 0);
        }, function () { $scope.stageLoadState = 'error'; });
        $scope.loadMyReservations();
    };

   
    $scope.SweetAlertError = function (message) {
        return Swal.fire({
            title: "Error!",
            text: message,
            icon: "error",
            confirmButtonColor: "#8bc34a"
        });
    };

    $scope.SweetAlertWarning = function (message) {
        return Swal.fire({ title: "Check your details", text: message, icon: "warning", confirmButtonColor: "#8bc34a" });
    };

    $scope.SweetAlertSuccess = function (message) {
        return Swal.fire({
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
