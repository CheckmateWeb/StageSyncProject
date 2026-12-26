using System.Data.Entity.ModelConfiguration;
using StageSync.Models.Tables;

namespace StageSync.Models.Maps
{
    public class TblBookingStatusesMap : EntityTypeConfiguration<TblBookingStatusesModel>
    {
        public TblBookingStatusesMap()
        {
            HasKey(k => k.statusID);
            ToTable("tbl_booking_statuses");
            Property(p => p.statusName).IsRequired().HasMaxLength(30);
        }
    }
}
