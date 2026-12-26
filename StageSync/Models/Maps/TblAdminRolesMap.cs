using System.Data.Entity.ModelConfiguration;
using StageSync.Models.Tables;

namespace StageSync.Models.Maps
{
    public class TblAdminRolesMap : EntityTypeConfiguration<TblAdminRolesModel>
    {
        public TblAdminRolesMap()
        {
            HasKey(k => k.roleID);
            ToTable("tbl_admin_roles");
            Property(p => p.roleName).IsRequired().HasMaxLength(30);
        }
    }
}
