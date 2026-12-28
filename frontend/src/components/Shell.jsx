import { useApp } from "../state/app.jsx";
import { navigate, useLocation } from "../router.js";
import { Icon, Link, cx } from "./ui.jsx";
import { DesktopFooter, DesktopHeader } from "./desktop.jsx";
import { useDesktop } from "../state/useDesktop.js";

export function LangToggle() {
  const { lang, setLang } = useApp();
  return (
    <button type="button" className="min-h-11 px-space-sm flex items-center gap-space-2xs rounded-lg bg-surface-container-low hover:bg-surface-container shrink-0" onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
      <span className={cx("font-label-sm text-label-sm", lang === "en" ? "text-primary" : "text-on-surface-variant")}>EN</span>
      <span className="font-label-sm text-label-sm text-outline">/</span>
      <span className={cx("font-label-sm text-label-sm", lang === "ar" ? "text-primary" : "text-on-surface-variant")}>ع</span>
    </button>
  );
}

export function Avatar() {
  const { user, t } = useApp();
  return (
    <Link to={user ? "/account" : "/sign-in"} className="size-11 flex items-center justify-center shrink-0" aria-label={user ? t("حسابي", "Account") : t("دخول", "Sign in")}>
      <span className="size-8 rounded-full bg-primary text-on-primary flex items-center justify-center font-label-md text-label-md">
        {user ? user.userName?.charAt(0).toUpperCase() : <Icon name="person" className="text-[18px]" />}
      </span>
    </Link>
  );
}

export const Logo = () => (
  <span className="flex items-center gap-space-2xs text-primary">
    <Icon name="local_fire_department" fill className="text-[24px]" />
    <span className="font-headline-md text-headline-md">Paprika</span>
  </span>
);

const AUTH = /^\/(sign-|forgot-password|account\/activated|account\/verify-phone|team\/join)/;
/** العميل والسواق ليهم قايمة علوية على الشاشات الكبيرة */
const hasDesktopNav = (path, role) => !["vendor", "admin"].includes(role) && !AUTH.test(path);

/** الشريط العلوي: ثابت على الموبايل، وعنوان صفحة عادي على الديسكتوب */
export function TopBar({ title, back, subtitle, end, children, center, quiet }) {
  const { t, user } = useApp();
  const { path } = useLocation();
  const global = hasDesktopNav(path, user?.role);
  return (
    <header className={cx("sticky top-0 z-30 bg-surface/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]", quiet && "md:hidden", global && (children ? cx("md:top-16 md:bg-surface md:shadow-none", user?.role !== "driver" && "lg:top-20") : "md:static md:bg-transparent md:shadow-none md:backdrop-blur-none"))}>
      <div className="h-16 page-container flex items-center gap-space-xs">
        {back && (
          <button type="button" className="size-11 -ms-space-xs flex items-center justify-center rounded-full hover:bg-surface-container shrink-0" aria-label={t("رجوع", "Back")}
            onClick={() => (window.history.length > 1 ? window.history.back() : navigate(back))}>
            <Icon name="arrow_back" className="text-[22px] rtl:-scale-x-100" />
          </button>
        )}
        <div className={cx("flex-1 min-w-0", center && "text-center md:text-start")}>
          {typeof title === "string" ? <h1 className="font-headline-md text-headline-md truncate">{title}</h1> : title}
          {subtitle && <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{subtitle}</p>}
        </div>
        <div className={cx("flex items-center gap-space-2xs", global && "md:hidden")}>{end === undefined ? <Avatar /> : end}</div>
      </div>
      {children}
    </header>
  );
}

/** شريط ثابت أسفل الشاشة للزرار الأساسي، وعلى الديسكتوب في مكانه وسط المحتوى */
export const BottomBar = ({ children, aboveNav, className }) => (
  <>
    <div className="h-24 md:hidden" aria-hidden />
    <div className={cx("fixed inset-x-0 z-30 mx-auto max-w-[720px] px-gutter py-space-sm bg-surface/95 backdrop-blur-xl shadow-[0_-4px_16px_rgba(0,0,0,0.06)] flex flex-col gap-space-xs md:static md:w-full md:p-0 md:bg-transparent md:shadow-none md:backdrop-blur-none", aboveNav ? "bottom-16" : "bottom-0 pb-safe", className)}>
      {children}
    </div>
  </>
);

function DesktopNav({ tabs, active, count }) {
  const { t, user } = useApp();
  return (
    <div className="hidden md:block sticky top-0 z-40 bg-surface-container-lowest shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
      <div className="page-container h-16 flex items-center gap-space-sm lg:gap-space-xl">
        <Link to={user?.role === "driver" ? "/driver" : "/"}><Logo /></Link>
        <nav className="flex-1 min-w-0 flex items-center gap-space-2xs">
          {tabs.filter(([to]) => to !== "/account").map(([to, icon, label]) => (
            <Link key={to} to={to} aria-current={active(to) ? "page" : undefined} aria-label={label} className={cx("min-h-11 px-space-xs lg:px-space-sm rounded-lg flex items-center gap-1.5 font-label-lg text-label-lg shrink-0", active(to) ? "bg-primary-fixed text-on-primary-fixed" : "text-on-surface-variant hover:bg-surface-container")}>
              <Icon name={icon} fill={active(to)} /><span className="hidden lg:inline">{label}</span>
            </Link>
          ))}
        </nav>
        {user?.role !== "driver" && (
          <Link to="/cart" aria-label={t("السلة", "Basket")} className="h-11 px-space-sm rounded-lg bg-primary text-on-primary font-label-lg text-label-lg flex items-center gap-space-2xs shrink-0">
            <Icon name="shopping_basket" /><span className="hidden lg:inline">{t("السلة", "Basket")}</span>
            {count > 0 && <span className="min-w-6 rounded-full bg-on-primary text-primary px-1.5 text-center font-label-md text-label-md">{count}</span>}
          </Link>
        )}
        <LangToggle />
        {user ? <Avatar /> : <Link to="/sign-in" className="min-h-11 px-space-sm rounded-lg bg-surface-container font-label-lg text-label-lg flex items-center">{t("دخول", "Sign in")}</Link>}
      </div>
    </div>
  );
}

// شاشات المصادقة اللي ليها تصميم كمبيوتر مقسوم نصين (auth/desktop.jsx)
const SPLIT_AUTH = /^\/(sign-in|sign-up|forgot-password|account\/activated)\/?$/;

const NO_NAV = [/^\/cart$/, /^\/checkout/, /^\/branches\//, /^\/restaurants\//, /^\/sign-/, /^\/forgot/, /^\/account\/activated/, /^\/driver\/orders\//];

export default function Shell({ children }) {
  const { user, t, toast, cartView, money, L } = useApp();
  const { path } = useLocation();
  const role = user?.role ?? "customer";
  const staff = role === "vendor" || role === "admin";
  const tabs = {
    customer: [["/", "home", t("الرئيسية", "Home")], ["/search", "search", t("بحث", "Search")], ["/orders", "receipt_long", t("طلباتي", "Orders")], ["/addresses", "location_on", t("العناوين", "Addresses")], ["/account", "person", t("حسابي", "Account")]],
    driver: [["/driver", "moped", t("التوصيلات", "Deliveries")], ["/driver/profile", "badge", t("ملفي", "Profile")]],
  }[role];
  const count = cartView?.cart?.itemCount ?? 0;
  const basket = role === "customer" && count > 0 && ["/", "/search", "/orders"].includes(path);
  // الزائر مالوش قايمة: الرئيسية لوحدها كانت شكلها وحش. بتظهر بعد الدخول.
  const nav = Boolean(user) && tabs && !NO_NAV.some((r) => r.test(path));
  const active = (to) => path === to || (to !== "/" && to !== "/driver" && path.startsWith(to));
  const desktop = useDesktop();
  // شاشات الدخول اللي بتترسم مقسومة نصين على الكمبيوتر: بتاخد ارتفاع الشاشة بالظبط
  const splitAuth = desktop && SPLIT_AUTH.test(path);
  // هيدر وفوتر تصميم الكمبيوتر للعميل والزائر
  const web = desktop && role === "customer" && !AUTH.test(path);

  return (
    <>
      {web ? <DesktopHeader /> : user && tabs && hasDesktopNav(path, user.role) && <DesktopNav tabs={tabs} active={active} count={count} />}
      {staff ? children : <main className={cx("mx-auto w-full max-w-[720px] md:max-w-none", splitAuth ? "h-[100dvh] overflow-hidden" : "min-h-screen md:pb-space-2xl", web && "lg:min-h-[calc(100vh-180px)] lg:pb-0", nav && "pb-20", basket && "pb-40")}>{children}</main>}
      {web && <DesktopFooter />}
      {basket && (
        <aside className="fixed bottom-20 inset-x-0 z-40 mx-auto max-w-[720px] px-gutter md:hidden">
          <div className="flex items-center justify-between gap-space-sm p-space-sm bg-surface-container-lowest rounded-xl shadow-[0_4px_16px_rgba(28,27,26,0.12)]">
            <div className="flex items-center gap-space-sm min-w-0">
              <span className="size-9 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center font-tabular-num-md text-tabular-num-md">{count}</span>
              <span className="flex flex-col min-w-0">
                <span className="font-label-lg text-label-lg truncate">{L(cartView.cart.branch, "restaurantName")}</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant"><bdi>{money(cartView.totals.totalPrice)}</bdi></span>
              </span>
            </div>
            <Link to="/cart" className="basket-bar h-11 px-space-md rounded-lg bg-primary text-on-primary font-label-lg text-label-lg flex items-center gap-space-2xs shrink-0">
              {t("عرض السلة", "View basket")}<Icon name="arrow_forward" className="text-[18px] rtl:-scale-x-100" />
            </Link>
          </div>
        </aside>
      )}
      {nav && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-surface/95 backdrop-blur-xl shadow-[0_-1px_8px_rgba(0,0,0,0.06)]">
          <div className="h-16 mx-auto max-w-[720px] px-space-xs flex items-center">
            {tabs.map(([to, icon, label]) => (
              <Link key={to} to={to} aria-current={active(to) ? "page" : undefined} className={cx("flex-1 min-h-11 flex flex-col items-center justify-center gap-0.5", active(to) ? "text-primary" : "text-on-surface-variant")}>
                <Icon name={icon} fill={active(to)} className="text-[24px]" />
                <span className="font-label-sm text-label-sm">{label}</span>
              </Link>
            ))}
          </div>
        </nav>
      )}
      {toast && (
        <div role="status" className={cx("fixed top-20 inset-x-0 z-[60] flex justify-center px-gutter pointer-events-none")}>
          <div className={cx("rounded-xl px-space-md py-space-sm shadow-lg flex items-center gap-space-xs font-label-md text-label-md", toast.kind === "error" ? "bg-error text-on-error" : "bg-inverse-surface text-inverse-on-surface")}>
            <Icon name={toast.kind === "error" ? "error" : "info"} className="text-[18px]" />{toast.message}
          </div>
        </div>
      )}
    </>
  );
}
