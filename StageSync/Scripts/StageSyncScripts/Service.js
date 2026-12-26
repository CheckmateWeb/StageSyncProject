app.service("StageSyncService", function ($http) {


    this.getPerformerTypes = function () { return $http.get("/Modules/PerformerTypes"); };
    this.adminLogin = function (data) { return $http.post("/Modules/AdminLogin", $.param(data), { headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } }); };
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
