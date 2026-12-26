app.service("StageSyncService", function ($http) {


    this.getPerformerTypes = function () { return $http.get("/Modules/PerformerTypes"); };
    this.publishedAnnouncements = function () { return $http.get("/Modules/PublishedAnnouncements"); };
    this.publicCmsContents = function (pageName) { return $http.get("/Modules/PublicCmsContents", { params: { pageName: pageName } }); };
    this.adminLogin = function (data) { return $http.post("/Modules/AdminLogin", $.param(data), { headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); };
    this.performerLogin = function (data) { return $http.post("/Modules/PerformerLogin", $.param(data), { headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); };
    this.availableStages = function () { return $http.get("/Modules/AvailableStages"); };
    this.availableSchedules = function (stageID, cancelPromise) { return $http.get("/Modules/AvailableSchedules", { params: { stageID: stageID }, timeout: cancelPromise || 10000 }); };
    this.myReservations = function () { return $http.get("/Modules/MyReservations"); };
    this.submitReservation = function (data) { return $http.post("/Modules/SubmitReservation", $.param(data), { headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); };
    this.logout = function (data) { return $http.post("/Modules/Logout", $.param(data), { headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); };
    this.register = function (data) { return $http.post("/Modules/Register", $.param(data), { headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); };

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
