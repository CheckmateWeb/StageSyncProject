using System.Web.Mvc;

namespace StageSync.Controllers
{
    public class AdminPanelController : Controller
    {
        public ActionResult Index()
        {
            return View("~/Views/Shared/AdminPanel.cshtml");
        }
    }
}
