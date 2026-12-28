/* الهيدر والفوتر زي تصميمات الكمبيوتر */
import { useEffect, useRef, useState } from "react";
import * as api from "../api/index.js";
import { useApp } from "../state/app.jsx";
import { useLoad } from "../state/useLoad.js";
import { useZone } from "../state/useZone.js";
import { useDefaultAddress } from "../state/useCartPricing.js";
import { navigate, useLocation } from "../router.js";
import { Dropdown, Icon, Link, cx, cityLabel } from "./ui.jsx";
import { Avatar, LangToggle } from "./Shell.jsx";

export const Brand = ({ small }) => (
  <span className="flex items-center gap-space-xs">
    <span className={cx("rounded-lg bg-primary flex items-center justify-center", small ? "size-8" : "size-9")}><Icon name="restaurant" className="text-on-primary text-[20px]" /></span>
    <span className={cx("text-primary tracking-tight !font-bold", small ? "font-headline-md text-headline-md" : "font-headline-lg text-headline-lg")}>Paprika</span>
  </span>
);

function DeliverTo() {
  const { t, L } = useApp();
  const { path } = useLocation();
  const [zoneId, setZone] = useZone();
  const zones = useLoad(() => api.catalog.zones());
  const address = useDefaultAddress(path);
  const list = zones.data?.zones ?? [];
  const zone = list.find((z) => z._id === zoneId);
  const here = address && (!zoneId || String(address.zoneId?._id ?? address.zoneId ?? "") === zoneId);
  const label = here ? [address.line1, zone && L(zone)].filter(Boolean).join(t("، ", ", ")) : zone ? `${L(zone)}${t("، ", ", ")}${cityLabel(zone)}` : t("كل المناطق", "All areas");
  const options = [{ value: "", label: t("كل المناطق", "All areas") }, ...list.map((z) => ({ value: z._id, label: `${L(z)}${t("، ", ", ")}${cityLabel(z)}` }))];
  return (
    <Dropdown value={zoneId} options={options} onChange={setZone} label={t("منطقة التوصيل", "Delivery area")} panelClassName="min-w-[260px]"
      trigger={({ open }) => (
        <span className={cx("flex items-center gap-space-xs px-space-sm py-space-xs rounded-lg transition-colors", open ? "bg-surface-container-high ring-2 ring-primary" : "bg-surface-container-low hover:bg-surface-container-high")}>
          <Icon name="location_on" className="text-primary text-[18px]" />
          <span className="flex flex-col text-start">
            <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("التوصيل إلى", "Deliver to")}</span>
            <span className="font-label-md text-label-md truncate max-w-[120px] xl:max-w-[170px]"><bdi>{label}</bdi></span>
          </span>
          <Icon name="keyboard_arrow_down" className={cx("text-on-surface-variant text-[16px] transition-transform", open && "rotate-180")} />
        </span>
      )} />
  );
}

function HeaderSearch() {
  const { t } = useApp();
  const { path } = useLocation();
  const [value, setValue] = useState("");
  const input = useRef(null);
  useEffect(() => { setValue(""); }, [path]);
  useEffect(() => {
    const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form role="search" className="flex-1 max-w-sm min-w-0 relative flex items-center" onSubmit={(e) => { e.preventDefault(); if (value.trim()) navigate(`/search?q=${encodeURIComponent(value.trim())}`); }}>
      <span className="absolute start-space-sm flex pointer-events-none"><Icon name="search" className="text-on-surface-variant text-[18px]" /></span>
      <input ref={input} className="w-full h-11 ps-10 pe-space-sm xl:pe-14 rounded-lg bg-surface-container-lowest font-body-sm text-body-sm shadow-[0_1px_2px_rgba(28,27,26,0.04)] outline-none focus:ring-2 focus:ring-primary/20 placeholder:text-on-surface-variant"
        value={value} maxLength={80} onChange={(e) => setValue(e.target.value)} aria-label={t("دور على مطعم أو أكلة", "Search restaurants or dishes")} placeholder={t("دور على أكلة...", "Search food...")} />
      <kbd className="hidden xl:block absolute end-space-sm px-space-2xs py-[2px] rounded bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm">Ctrl K</kbd>
    </form>
  );
}

export function DesktopHeader() {
  const { t, money, user, cartView } = useApp();
  const { path } = useLocation();
  const count = cartView?.cart.itemCount ?? 0;
  const unread = useLoad(() => (user?.role === "customer" ? api.notifications.unreadCount().catch(() => null) : Promise.resolve(null)), [user?._id, path]);
  const links = [["/", t("الرئيسية", "Home")], ["/orders", t("طلباتي", "My Orders")], ["/favourites", t("المفضلة", "Favourites")], ["/wallet", t("المحفظة", "Wallet")]];
  return (
    <header className="sticky top-0 z-40 bg-surface/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(28,27,26,0.05)]">
      <div className="h-20 page-container flex items-center justify-between gap-space-md xl:gap-space-lg">
        <div className="flex items-center gap-space-md xl:gap-space-lg shrink-0">
          <Link to="/"><Brand /></Link>
          <DeliverTo />
        </div>
        <HeaderSearch />
        {/* الزائر مالوش قايمة: كانت بتطلع "Home" لوحدها. بتظهر بعد الدخول. */}
        <nav className={cx("items-center gap-space-md", user ? "flex" : "hidden")}>
          {links.map(([to, label]) => {
            const on = to === "/" ? path === "/" : path.startsWith(to);
            return <Link key={to} to={to} aria-current={on ? "page" : undefined} className={cx("font-label-md text-label-md whitespace-nowrap transition-colors py-space-xs", on ? "text-primary !font-bold" : "text-on-surface-variant hover:text-on-surface")}>{label}</Link>;
          })}
        </nav>
        <div className="flex items-center gap-space-xs shrink-0">
          <LangToggle />
          {user && (
            <Link to="/notifications" aria-label={t("الإشعارات", "Notifications")} className="relative size-10 rounded-lg hover:bg-surface-container-low flex items-center justify-center text-on-surface-variant">
              <Icon name="notifications" />
              {unread.data?.unreadCount > 0 && <span className="absolute top-2 end-2 size-2 rounded-full bg-error" />}
            </Link>
          )}
          <Link to="/cart" className="h-10 px-space-md rounded-lg bg-primary hover:bg-primary-container text-on-primary flex items-center gap-space-xs whitespace-nowrap font-label-md text-label-md">
            <Icon name="shopping_bag" className="text-[18px]" />
            <span>{t("السلة", "Basket")}{count > 0 && ` (${count})`}</span>
            {count > 0 && <span className="hidden xl:flex items-center gap-space-xs"><span className="opacity-40">·</span><bdi className="font-tabular-num-md text-tabular-num-md">{money(cartView.totals.totalPrice)}</bdi></span>}
          </Link>
          {user ? <Avatar /> : <Link to="/sign-in" className="h-10 px-space-md rounded-lg bg-surface-container-low hover:bg-surface-container-high font-label-md text-label-md flex items-center whitespace-nowrap">{t("دخول", "Sign in")}</Link>}
        </div>
      </div>
    </header>
  );
}

export function DesktopFooter() {
  const { t, user } = useApp();
  const columns = [
    [t("اكتشف", "Discover"), [["/", t("المطاعم", "Restaurants")], ["/search", t("البحث", "Search")], ["/favourites", t("المفضلة", "Favourites")]]],
    [t("حسابك", "Account"), user
      ? [["/orders", t("طلباتك", "Order History")], ["/addresses", t("العناوين", "Saved Addresses")], ["/wallet", t("المحفظة", "Paprika Credits")], ["/account", t("الإعدادات", "Settings")]]
      : [["/sign-in", t("تسجيل الدخول", "Sign in")], ["/sign-up", t("حساب جديد", "Create account")]]],
    [t("الدعم", "Support"), [["/help", t("مركز المساعدة", "Help Center")], ["/invite", t("ادعُ صحابك", "Invite Friends")]]],
  ];
  return (
    <footer className="w-full bg-surface-container-low mt-space-2xl">
      <div className="page-container py-space-2xl">
        <div className="flex justify-between gap-space-2xl mb-space-xl">
          <div className="max-w-xs flex flex-col gap-space-sm">
            <Brand small />
            <p className="text-on-surface-variant">{t("أكل راقي وتوصيل سريع في القاهرة والإسكندرية.", "Curated gastronomy and swift local restaurant delivery across Cairo and Alexandria.")}</p>
            <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-on-surface-variant"><Icon name="verified_user" className="text-[16px]" />{t("مشغل أغذية مرخص في مصر", "Licensed Egyptian Food Operator")}</span>
          </div>
          <div className="grid grid-cols-3 gap-space-xl flex-1">
            {columns.map(([title, links]) => (
              <div key={title}>
                <h4 className="font-label-md text-label-md uppercase tracking-wider mb-space-sm">{title}</h4>
                <ul className="flex flex-col gap-space-xs">
                  {links.map(([to, label]) => <li key={to}><Link to={to} className="text-on-surface-variant hover:text-on-surface">{label}</Link></li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-space-md text-on-surface-variant font-body-sm text-body-sm">
          <p><bdi>© {new Date().getFullYear()} Paprika Food Delivery Technologies Ltd. All rights reserved.</bdi></p>
          <span className="font-label-sm text-label-sm">{t("الدفع بالكارت عن طريق Stripe", "Card payments secured via Stripe")}</span>
        </div>
      </div>
    </footer>
  );
}
