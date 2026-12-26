using System.Configuration;
using System.Data.Entity;
using MySql.Data.EntityFramework;
using StageSync.Models.Tables;
using StageSync.Models.Maps;

namespace StageSync.Models.Context
{
    [DbConfigurationType(typeof(StageSyncMySqlConfiguration))]
    public class StageSyncContext : DbContext
    {
        static StageSyncContext()
        {
            Database.SetInitializer<StageSyncContext>(null);
        }

        public StageSyncContext() : base(ResolveConnectionName())
        {
        }

        public StageSyncContext(string nameOrConnectionString) : base(nameOrConnectionString)
        {
        }

        /// <summary>
        /// Reads StageSync.DbConnection from appSettings (DefaultConnection or TestConnection).
        /// Testing against stagesync_finals_test must use TestConnection.
        /// </summary>
        public static string ResolveConnectionName()
        {
            var configured = ConfigurationManager.AppSettings["StageSync.DbConnection"];
            if (string.IsNullOrWhiteSpace(configured)) return "DefaultConnection";
            return configured.Trim();
        }

        public virtual DbSet<TblAdminsModel> tbl_admins { get; set; }
        public virtual DbSet<TblAdminRolesModel> tbl_admin_roles { get; set; }
        public virtual DbSet<TblAdminSessionsModel> tbl_admin_sessions { get; set; }
        public virtual DbSet<TblAnnouncementsModel> tbl_announcements { get; set; }
        public virtual DbSet<TblCmsContentsModel> tbl_cms_contents { get; set; }
        public virtual DbSet<TblSystemSettingsModel> tbl_system_settings { get; set; }
        public virtual DbSet<TblPerformerTypesModel> tbl_performer_types { get; set; }
        public virtual DbSet<TblPerformerStatusesModel> tbl_performer_statuses { get; set; }
        public virtual DbSet<TblPerformersModel> tbl_performers { get; set; }
        public virtual DbSet<TblStageStatusesModel> tbl_stage_statuses { get; set; }
        public virtual DbSet<TblStagesModel> tbl_stages { get; set; }
        public virtual DbSet<TblScheduleStatusesModel> tbl_schedule_statuses { get; set; }
        public virtual DbSet<TblStageSchedulesModel> tbl_stage_schedules { get; set; }
        public virtual DbSet<TblBookingStatusesModel> tbl_booking_statuses { get; set; }
        public virtual DbSet<TblBookingRequestsModel> tbl_booking_requests { get; set; }

        protected override void OnModelCreating(DbModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            modelBuilder.Configurations.Add(new TblAdminsMap());
            modelBuilder.Configurations.Add(new TblAdminRolesMap());
            modelBuilder.Configurations.Add(new TblAdminSessionsMap());
            modelBuilder.Configurations.Add(new TblAnnouncementsMap());
            modelBuilder.Configurations.Add(new TblCmsContentsMap());
            modelBuilder.Configurations.Add(new TblSystemSettingsMap());
            modelBuilder.Configurations.Add(new TblPerformerTypesMap());
            modelBuilder.Configurations.Add(new TblPerformerStatusesMap());
            modelBuilder.Configurations.Add(new TblPerformersMap());
            modelBuilder.Configurations.Add(new TblStageStatusesMap());
            modelBuilder.Configurations.Add(new TblStagesMap());
            modelBuilder.Configurations.Add(new TblScheduleStatusesMap());
            modelBuilder.Configurations.Add(new TblStageSchedulesMap());
            modelBuilder.Configurations.Add(new TblBookingStatusesMap());
            modelBuilder.Configurations.Add(new TblBookingRequestsMap());
        }
    }
}
