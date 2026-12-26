using System.Web.Mvc;

namespace StageSync.Controllers
{
    public class AdminPanelController : Controller
    {
        public ActionResult Index() { return RedirectToAction("AdminPage", "Modules"); }
    }
}
