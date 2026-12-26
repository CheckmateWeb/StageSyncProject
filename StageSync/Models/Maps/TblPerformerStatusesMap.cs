using System.Data.Entity.ModelConfiguration;
using StageSync.Models.Tables;

namespace StageSync.Models.Maps
{
    public class TblPerformerStatusesMap : EntityTypeConfiguration<TblPerformerStatusesModel>
    {
        public TblPerformerStatusesMap()
        {
            HasKey(k => k.statusID);
            ToTable("tbl_performer_statuses");
            Property(p => p.statusName).IsRequired().HasMaxLength(20);
        }
    }
}
