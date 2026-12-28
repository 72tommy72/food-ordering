/* C20 Favourites · C21 Notifications */
import { useMemo, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { useFavorites } from "../../state/useFavorites.js";
import { navigate } from "../../router.js";
import { Button, Empty, Heart, Icon, Link, Spinner, State, Thumb, buttonClass, cx, useAction } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";
import { RestaurantCard, useCuisines } from "./Browse.jsx";

/** اسم المكان اللي الأكلة منه: place بترجع object فيه restaurantName، أو نص في ردود قديمة. */
const placeName = (place, lang) => {
  if (!place) return "";
  if (typeof place === "string") return place;
  return (lang === "ar" ? place.restaurantNameAr || place.restaurantName : place.restaurantName || place.restaurantNameAr) || place.name || "";
};

export function Favourites() {
  const { t, L, money, lang } = useApp();
  const favorites = useFavorites();
  const cuisines = useCuisines();
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("recent");
  const load = useLoad(() => api.favorites.list());
  const d = load.data;
  const match = (x) => !q || `${x.name ?? ""} ${x.nameAr ?? ""}`.toLowerCase().includes(q.toLowerCase());
  const restaurants = useMemo(() => {
    const list = (d?.restaurants ?? []).filter((r) => match(r) && favorites.has("restaurant", r._id));
    return sort === "name" ? [...list].sort((a, b) => L(a).localeCompare(L(b))) : list;
  }, [d, q, sort, favorites]);
  const products = useMemo(() => {
    const list = (d?.products ?? []).filter((p) => match(p) && favorites.has("product", p._id));
    return sort === "name" ? [...list].sort((a, b) => L(a).localeCompare(L(b))) : list;
  }, [d, q, sort, favorites]);
  const total = (d?.restaurants.length ?? 0) + (d?.products.length ?? 0);
  const showR = tab !== "product" && restaurants.length > 0;
  const showP = tab !== "restaurant" && products.length > 0;
  return (
    <>
      <TopBar back="/account" title={t("مفضلتي", "My Saved Favourites")} end={null} quiet />
      <div className="page-container py-space-sm flex flex-col gap-space-md md:py-space-lg">
        <header className="flex items-start justify-between gap-space-md flex-wrap">
          <div className="flex flex-col gap-space-xs"><nav className="hidden md:flex gap-space-xs font-body-sm text-body-sm text-on-surface-variant"><Link to="/account">{t("الحساب", "Account")}</Link>/<span className="text-on-surface">{t("المفضلة", "Favourites")}</span></nav>
            <h1 className="hidden md:block font-headline-xl text-headline-xl">{t("مفضلتي", "My Saved Favourites")}</h1><p className="text-on-surface-variant">{t("اطلب تاني من مطاعمك وأكلاتك المفضلة بسرعة.", "Quickly reorder your beloved kitchens and signature dishes.")}</p></div>
          {d && <div className="card p-space-sm flex items-center gap-space-sm"><span className="size-12 rounded-full border-4 border-primary-fixed flex items-center justify-center font-label-sm text-label-sm">{Math.round((total / 200) * 100)}%</span><div><p><b className="font-headline-md text-headline-md">{total}</b> <span className="text-on-surface-variant">{t("من ٢٠٠ محفوظ", "of 200 items saved")}</span></p><p className="font-label-sm text-label-sm text-tertiary">{d.restaurants.length} {t("مطاعم", "restaurants")}, {d.products.length} {t("أكلات", "dishes")}</p></div></div>}
        </header>
        <div className="card p-space-sm flex flex-wrap items-center gap-space-sm">
          <div className="flex rounded-lg bg-surface-container p-1 text-label-lg font-label-lg">{[["all", t("الكل", "All"), total], ["restaurant", t("مطاعم", "Restaurants"), d?.restaurants.length ?? 0], ["product", t("أكلات", "Dishes"), d?.products.length ?? 0]].map(([k, label, n]) => <button key={k} type="button" onClick={() => setTab(k)} className={cx("px-space-md h-10 rounded-md", tab === k ? "bg-primary text-on-primary" : "text-on-surface-variant")}>{label} ({n})</button>)}</div>
          <label className="flex-1 min-w-[180px] relative"><span className="absolute inset-y-0 start-3 flex items-center text-outline pointer-events-none"><Icon name="search" /></span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("دور في المحفوظات…", "Search your saved places & dishes…")} className="w-full h-11 ps-11 pe-3 rounded-lg bg-surface-container outline-none" /></label>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-11 rounded-lg bg-surface-container px-3" aria-label={t("ترتيب", "Sort")}><option value="recent">{t("الأحدث إضافة", "Recently Added")}</option><option value="name">{t("بالاسم", "Name")}</option></select>
        </div>
        <State load={load} isEmpty={(x) => !x.restaurants.length && !x.products.length} empty={<Empty icon="favorite" title={t("لسه مفيش مفضلة", "Nothing saved yet")} text={t("دوس على القلب في أي مطعم أو أكلة وهتلاقيها هنا.", "Tap the heart on any restaurant or dish and it shows up here.")}><Link to="/" className={buttonClass("primary", "md")}>{t("استكشف", "Explore restaurants")}</Link></Empty>}>
          {() => (
            <>
              {showR && <section className="flex flex-col gap-space-sm"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs">{t("المطاعم المحفوظة", "Saved Restaurants")}<span className="px-2 rounded-full bg-surface-container font-label-sm text-label-sm">{restaurants.length}</span></h2>
                <div className="grid gap-space-md sm:grid-cols-2 lg:grid-cols-3">{restaurants.map((r) => <RestaurantCard key={r._id} r={r} cuisineName={cuisines.name} favorites={favorites} />)}</div></section>}
              {showP && <section className="flex flex-col gap-space-sm"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs">{t("الأكلات المحفوظة", "Saved Dishes")}<span className="px-2 rounded-full bg-surface-container font-label-sm text-label-sm">{products.length}</span></h2>
                <div className="grid gap-space-md sm:grid-cols-2 lg:grid-cols-3">{products.map((p) => (
                  <article key={p._id} className="card p-space-sm flex gap-space-sm relative"><Link to={`/branches/${p.branchId}?product=${p._id}`} className="absolute inset-0 z-[1]" aria-label={L(p)} />
                    <Thumb src={p.image?.url} className="size-24 shrink-0" /><div className="flex-1 min-w-0 flex flex-col justify-center gap-space-2xs"><p className="font-label-lg text-label-lg leading-tight">{L(p)}</p>{placeName(p.place, lang) && <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{placeName(p.place, lang)}</p>}<bdi className="font-tabular-num-md text-tabular-num-md text-primary">{money(p.price)}</bdi></div>
                    <Heart favorites={favorites} kind="product" id={p._id} className="relative z-[2] self-start" /></article>))}</div></section>}
              {!showR && !showP && <Empty icon="search_off" title={t("مفيش نتيجة", "No matches")} />}
            </>
          )}
        </State>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ C21 */
const GROUP = (type) => (type.startsWith("order.") || type === "chat.message" ? "orders" : type.startsWith("wallet.") || type.startsWith("issue.") ? "rewards" : "account");
const ICON = (type) => ({ "order.new": "receipt_long", "order.updated": "skillet", "order.cancelled": "cancel", "order.refund": "undo", "order.rated": "star", "order.changed": "edit_note", "order.scheduled_reminder": "schedule", "chat.message": "chat", "wallet.referral": "account_balance_wallet" })[type] ?? (type.startsWith("issue.") ? "support_agent" : "notifications");
const ago = (iso, t, locale) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 1 ? t("دلوقتي", "Just now") : m < 60 ? t(`من ${m} دقيقة`, `${m} min ago`) : m < 1440 ? t(`من ${Math.round(m / 60)} ساعة`, `${Math.round(m / 60)} hours ago`) : new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" }); };

export function Notifications() {
  const { t, notify, fail , locale , lang } = useApp();
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const [busy, run] = useAction();
  const load = useLoad(() => api.notifications.list({ page, limit: 30, lang }), [page, lang]);
  const [seen, setSeen] = useState({});
  const items = (load.data?.notifications ?? []).map((n) => ({ ...n, isRead: n.isRead || seen[n._id] }));
  const unread = items.filter((n) => !n.isRead).length;
  const shown = items.filter((n) => (tab === "all" ? true : tab === "unread" ? !n.isRead : GROUP(n.type) === tab));
  const today = new Date().toDateString(); const yest = new Date(Date.now() - 864e5).toDateString();
  const groups = [[t("النهارده", "Today"), shown.filter((n) => new Date(n.createdAt).toDateString() === today)], [t("امبارح", "Yesterday"), shown.filter((n) => new Date(n.createdAt).toDateString() === yest)], [t("قبل كده", "Earlier"), shown.filter((n) => ![today, yest].includes(new Date(n.createdAt).toDateString()))]].filter(([, l]) => l.length);
  const open = async (n) => {
    if (!n.isRead) { setSeen((s) => ({ ...s, [n._id]: true })); api.notifications.read(n._id).catch(() => {}); }
    const d = n.data ?? {};
    if (n.type.startsWith("issue.") && d.issueId) navigate(`/help/${d.issueId}`);
    else if (n.type === "chat.message" && d.orderId) navigate(`/orders/${d.orderId}/chat`);
    else if (d.orderId) navigate(n.type === "order.rated" ? `/orders/${d.orderId}` : `/orders/${d.orderId}`);
    else if (n.type.startsWith("wallet.")) navigate("/wallet");
  };
  const actions = (n) => { const d = n.data ?? {}; if (n.type === "order.updated" && d.status === "delivered" && d.orderId) return [[t("قيّم الطلب", "Rate Order"), `/orders/${d.orderId}/rate`, true], [t("إكرامية", "Tip Driver"), `/orders/${d.orderId}/tip`]]; if (n.type.startsWith("wallet.")) return [[t("المحفظة", "View Wallet"), "/wallet"]]; if (n.type.startsWith("issue.") && d.issueId) return [[t("افتح البلاغ", "Open report"), `/help/${d.issueId}`]]; return []; };
  return (
    <>
      <TopBar back="/account" title={t("الإشعارات", "Notifications")} end={null} quiet />
      <div className="page-container py-space-sm flex flex-col gap-space-md md:py-space-lg">
        <header className="flex items-end justify-between gap-space-md flex-wrap"><div><p className="hidden md:flex items-center gap-space-xs font-label-sm text-label-sm text-primary uppercase"><Icon name="auto_awesome" className="text-[16px]" />{t("آخر النشاط", "Activity feed")}</p><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("الإشعارات", "Notifications")}</h1><p className="text-on-surface-variant">{t("تابع طلباتك ورصيدك وتنبيهات الحساب.", "Stay updated on your deliveries, wallet credits, and account alerts.")}</p></div>
          <Button kind="tonal" size="md" icon="done_all" busy={busy} disabled={!unread} onClick={() => run(async () => { await api.notifications.readAll(); setSeen(Object.fromEntries(items.map((n) => [n._id, true]))); notify(t("اتعلّم الكل كمقروء", "All marked as read")); })}>{t("علّم الكل كمقروء", "Mark all as read")}</Button></header>
        <div className="card p-1 flex items-center gap-1 overflow-x-auto">{[["all", t("الكل", "All"), items.length], ["unread", t("غير مقروء", "Unread"), unread], ["orders", t("الطلبات", "Orders")], ["rewards", t("المكافآت والدعم", "Promos & Rewards")], ["account", t("الحساب", "Account")]].map(([k, label, n]) => <button key={k} type="button" onClick={() => setTab(k)} className={cx("px-space-md h-10 rounded-lg whitespace-nowrap font-label-lg text-label-lg flex items-center gap-space-xs", tab === k ? "bg-surface-container-lowest shadow-sm text-primary" : "text-on-surface-variant")}>{label}{n > 0 && <span className={cx("min-w-5 px-1.5 rounded-full text-[11px]", k === "unread" ? "bg-primary text-on-primary" : "bg-primary-fixed")}>{n}</span>}</button>)}<span className="ms-auto hidden md:flex items-center gap-1 px-space-sm font-label-sm text-label-sm text-on-surface-variant"><span className="size-2 rounded-full bg-tertiary" />{t("مزامنة لحظية", "Realtime sync")}</span></div>
        <State load={load} isEmpty={() => false}>
          {() => !groups.length ? <Empty icon="notifications_off" title={t("مفيش إشعارات جديدة", "You're all caught up")} /> : groups.map(([label, list]) => (
            <section key={label} className="flex flex-col gap-space-xs"><p className="font-label-sm text-label-sm text-on-surface-variant uppercase px-space-xs">{label}{list.some((n) => !n.isRead) && <span className="text-primary"> · {list.filter((n) => !n.isRead).length} {t("غير مقروء", "unread")}</span>}</p>
              {list.map((n) => (
                <article key={n._id} className={cx("rounded-xl p-space-md flex gap-space-sm items-start", n.isRead ? "bg-surface-container-lowest" : "bg-surface-container")}>
                  <button type="button" onClick={() => open(n)} className="flex gap-space-sm items-start flex-1 min-w-0 text-start"><span className="relative size-12 rounded-xl bg-primary-fixed text-primary flex items-center justify-center shrink-0"><Icon name={ICON(n.type)} />{!n.isRead && <span className="absolute -top-1 -end-1 size-2.5 rounded-full bg-error" />}</span>
                    <span className="min-w-0 flex-1"><span className="block font-label-lg text-label-lg">{n.title}</span><span className="block text-on-surface-variant font-body-md text-body-md">{n.body}</span><span className="flex items-center gap-1 mt-1 font-label-sm text-label-sm text-on-surface-variant"><Icon name="schedule" className="text-[14px]" />{ago(n.createdAt, t, locale)}</span></span></button>
                  <div className="flex gap-space-xs shrink-0 flex-wrap justify-end">{actions(n).map(([text, to, primary]) => <Link key={to} to={to} onClick={() => open(n)} className={buttonClass(primary ? "primary" : "tonal", "sm")}>{text}</Link>)}</div>
                </article>))}</section>))}
        </State>
        {load.data?.pagination?.totalPages > 1 && <div className="flex justify-center gap-space-sm"><Button kind="tonal" size="md" disabled={!load.data.pagination.hasPrevPage} onClick={() => setPage(page - 1)}>{t("السابق", "Previous")}</Button><Button kind="tonal" size="md" disabled={!load.data.pagination.hasNextPage} onClick={() => setPage(page + 1)}>{t("التالي", "Next")}</Button></div>}
      </div>
    </>
  );
}
