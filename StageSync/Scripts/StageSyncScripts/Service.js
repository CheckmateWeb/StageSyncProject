app.service("StageSyncService", function ($http) {


    this.getPerformerTypes = function () { return $http.get("/Modules/PerformerTypes"); };
    this.publishedAnnouncements = function () { return $http.get("/Modules/PublishedAnnouncements"); };
    this.publicCmsContents = function (pageName) { return $http.get("/Modules/PublicCmsContents", { params: { pageName: pageName } }); };
    function postForm(url, data) { return $http.post(url, $.param(data), { timeout: 30000, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); }
    this.adminLogin = function (data) { return postForm("/Modules/AdminLogin", data); };
    this.performerLogin = function (data) { return postForm("/Modules/PerformerLogin", data); };
    this.availableStages = function () { return $http.get("/Modules/AvailableStages"); };
    this.availableSchedules = function (stageID, cancelPromise) { return $http.get("/Modules/AvailableSchedules", { params: { stageID: stageID }, timeout: cancelPromise || 10000 }); };
    this.myReservations = function () { return $http.get("/Modules/MyReservations"); };
    this.submitReservation = function (data) { return postForm("/Modules/SubmitReservation", data); };
    this.logout = function (data) { return postForm("/Modules/Logout", data); };
    this.register = function (data) { return postForm("/Modules/Register", data); };

    this.getAccounts = function() {
        return $http.get("/Modules/GetAccounts");
    };


    this.saveAccount = function(formData) {
        return $http.post("/Modules/SaveAccount", formData, {
            transformRequest: angular.identity,
            headers: {
                "Content-Type": undefined
            }
        });
    };

    
    this.deleteAccount = function (id) {
        return $http.post("/Modules/DeleteAccount", {
            id: id
        });
    };

    
    this.fetchMessageFunc = function () {
        return $http.get("/Modules/GetMessage");
    };
});
