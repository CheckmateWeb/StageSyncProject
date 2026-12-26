app.controller("StageSyncController", function ($scope, StageSyncService) {


    $scope.userArray = [];
    $scope.user = {};
    $scope.isEditing = false;
    $scope.errorMessage = "";
    $scope.ConfirmPassword = "";

    $scope.loginData = {
        Username: '',
        Password: ''
    };
    $scope.showPassword = false;

    $scope.registeredAccounts = [];
    $scope.loadRegisteredAccounts = function () {
        $scope.registeredAccountsMessage = "Loading registered accounts…";
        StageSyncService.getAccounts().then(function (response) {
            $scope.registeredAccounts = Array.isArray(response.data) ? response.data : [];
            $scope.registeredAccountsMessage = $scope.registeredAccounts.length ? "" : "No registered accounts yet.";
        }, function (error) {
            $scope.registeredAccounts = [];
            $scope.registeredAccountsMessage = error.status === 401 || error.status === 403
                ? "Administrator sign-in is required to view registered accounts."
                : "Unable to load registered accounts.";
        });
    };

    $scope.loadAccounts = function () {
        StageSyncService.getPerformerTypes().then(function (response) {
            $scope.performerTypes = response.data;
            setTimeout(function () { if (typeof M !== 'undefined') M.FormSelect.init(document.querySelectorAll('select')); }, 0);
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
        StageSyncService.register(data).then(function () { $scope.SweetAlertSuccess("Successfully registered!"); $scope.clearFunc(); $scope.loadRegisteredAccounts(); }, function (error) { $scope.SweetAlertError((error.data && error.data.message) || "Registration failed. Please check your details."); }).finally(function () { $scope.registering = false; });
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
        StageSyncService.adminLogin({ username: $scope.loginData.Username, password: $scope.loginData.Password,
            __RequestVerificationToken: token.value }).then(function () {
                $scope.clearLogin(); window.location.href = "/Modules/HomePage";
            }, function () { $scope.SweetAlertError("Unable to sign in. Check your credentials or contact an administrator."); });
    };

    $scope.loginFunc = function () {
        $scope.login();
    };

    $scope.clearLogin = function () {
        $scope.loginData = {
            Username: '',
            Password: ''
        };
        $scope.showPassword = false;

        if (typeof M !== 'undefined' && M.updateTextFields) {
            setTimeout(function () {
                M.updateTextFields();
            }, 50);
        }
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
