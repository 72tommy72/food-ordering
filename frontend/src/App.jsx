import { useEffect } from "react";
import { useApp } from "./state/app.jsx";
import { match, navigate, useLocation } from "./router.js";
import Shell from "./components/Shell.jsx";
import { Button, Empty, Link, Spinner, buttonClass } from "./components/ui.jsx";
import { SignIn, SignUp, ForgotPassword, Activated } from "./pages/auth/Auth.jsx";
import { Home, Search, Restaurant } from "./pages/customer/Browse.jsx";
import Menu from "./pages/customer/Menu.jsx";
import { Cart, Checkout } from "./pages/customer/Basket.jsx";
import { PaymentResult, BasketOrders } from "./pages/customer/desktop/PaymentResult.jsx";
import { Orders, OrderDetail } from "./pages/customer/Orders.jsx";
import Receipt from "./pages/customer/desktop/Receipt.jsx";
import { Account } from "./pages/customer/Account.jsx";
import { Addresses } from "./pages/customer/Addresses.jsx";
import { Wallet, WalletHistory, Invite } from "./pages/customer/Wallet.jsx";
import { Favourites, Notifications } from "./pages/customer/Favourites.jsx";
import { Rate, Report, Help, IssueView, Tip, Chat, ChangeOrder } from "./pages/customer/Help.jsx";
import { Security, DeleteAccount, ChangeEmail, VerifyPhone, JoinTeam } from "./pages/customer/Settings.jsx";
import { Queue, ManagedOrder } from "./pages/vendor/Vendor.jsx";
import { Deliveries, Delivery, DriverProfile } from "./pages/driver/Driver.jsx";

// [المسار، الشاشة، الأدوار المسموح لها (null = للكل)]
const ROUTES = [
  ["/sign-in", SignIn, null],
  ["/sign-up", SignUp, null],
  ["/forgot-password", ForgotPassword, null],
  ["/account/activated", Activated, null],
  ["/", Home, null],
  ["/search", Search, null],
  ["/restaurants/:id", Restaurant, null],
  ["/branches/:branchId", Menu, null],
  ["/cart", Cart, ["customer"]],
  ["/checkout", Checkout, ["customer"]],
  ["/checkout/success", PaymentResult, ["customer"]],
  ["/checkout/cancelled", PaymentResult, ["customer"]],
  ["/basket-orders/:id", BasketOrders, ["customer"]],
  ["/orders", Orders, ["customer"]],
  ["/orders/:id", OrderDetail, ["customer"]],
  ["/orders/:id/receipt", Receipt, ["customer"]],
  ["/orders/:id/rate", Rate, ["customer"]],
  ["/orders/:id/report", Report, ["customer"]],
  ["/orders/:id/tip", Tip, ["customer"]],
  ["/orders/:id/chat", Chat, ["customer"]],
  ["/orders/:id/edit", ChangeOrder, ["customer"]],
  ["/addresses", Addresses, ["customer"]],
  ["/wallet", Wallet, ["customer"]],
  ["/wallet/history", WalletHistory, ["customer"]],
  ["/wallet/invite", Invite, ["customer"]],
  ["/invite", Invite, ["customer"]],
  ["/favourites", Favourites, ["customer"]],
  ["/notifications", Notifications, ["customer"]],
  ["/help", Help, ["customer"]],
  ["/help/:id", IssueView, ["customer"]],
  ["/account/security", Security, ["customer", "vendor", "driver", "admin"]],
  ["/account/delete", DeleteAccount, ["customer"]],
  ["/account/change-email", ChangeEmail, ["customer", "vendor", "driver", "admin"]],
  ["/account/verify-phone", VerifyPhone, ["customer", "vendor", "driver", "admin"]],
  ["/team/join", JoinTeam, null],
  ["/account", Account, ["customer", "vendor", "driver", "admin"]],
  ["/vendor", Queue, ["vendor", "admin"]],
  ["/vendor/orders/:id", ManagedOrder, ["vendor", "admin"]],
  ["/driver", Deliveries, ["driver"]],
  ["/driver/orders/:id", Delivery, ["driver"]],
  ["/driver/profile", DriverProfile, ["driver"]],
];

export const homeFor = (role) => ({ vendor: "/vendor", admin: "/vendor", driver: "/driver" })[role] ?? "/";

export default function App() {
  const { user, booting, bootError, loadMe, t } = useApp();
  const { path, search } = useLocation();

  let found = null;
  for (const [pattern, Page, roles] of ROUTES) {
    const params = match(pattern, path);
    if (params) { found = { Page, roles, params }; break; }
  }
  const needsLogin = !booting && !bootError && found?.roles && !user;
  const staffOnHome = !booting && path === "/" && user && user.role !== "customer";

  useEffect(() => {
    if (needsLogin) navigate(`/sign-in?next=${encodeURIComponent(path + search)}`, { replace: true });
    else if (staffOnHome) navigate(homeFor(user.role), { replace: true });
  }, [needsLogin, staffOnHome]);

  let content;
  if (booting) content = <div className="flex justify-center py-32 text-primary"><Spinner className="size-10" /></div>;
  else if (bootError && found?.roles) {
    content = <Empty icon="cloud_off" title={t("حصلت مشكلة", "Something went wrong")} text={bootError.message}><Button size="md" icon="refresh" onClick={loadMe}>{t("حاول تاني", "Retry")}</Button></Empty>;
  } else if (!found) content = <Empty icon="explore_off" title={t("الصفحة مش موجودة", "Page not found")}><Link to="/" className={buttonClass("primary", "md")}>{t("الرئيسية", "Home")}</Link></Empty>;
  else if (needsLogin || staffOnHome) content = null;
  else if (found.roles && !found.roles.includes(user.role)) {
    content = <Empty icon="lock" title={t("الصفحة دي مش متاحة لحسابك", "Not available for your account")}><Link to={homeFor(user.role)} className={buttonClass("primary", "md")}>{t("رجوع", "Back")}</Link></Empty>;
  } else content = <found.Page key={path} {...found.params} />;

  return <Shell>{content}</Shell>;
}
