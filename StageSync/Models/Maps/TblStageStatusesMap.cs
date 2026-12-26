using System.Data.Entity.ModelConfiguration;
using StageSync.Models.Tables;

namespace StageSync.Models.Maps
{
    public class TblStageStatusesMap : EntityTypeConfiguration<TblStageStatusesModel>
    {
        public TblStageStatusesMap()
        {
            HasKey(k => k.statusID);
            ToTable("tbl_stage_statuses");
            Property(p => p.statusName).IsRequired().HasMaxLength(20);
        }
    }
}
