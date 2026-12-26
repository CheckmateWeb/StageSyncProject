using System.Data.Entity.ModelConfiguration;
using StageSync.Models.Tables;

namespace StageSync.Models.Maps
{
    public class TblScheduleStatusesMap : EntityTypeConfiguration<TblScheduleStatusesModel>
    {
        public TblScheduleStatusesMap()
        {
            HasKey(k => k.statusID);
            ToTable("tbl_schedule_statuses");
            Property(p => p.statusName).IsRequired().HasMaxLength(20);
        }
    }
}
