import { useEffect, useRef, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate, useLocation } from "../../router.js";
import { Address, Banner, Button, Chip, Icon, INPUT, Link, OrderLines, OrderNo, Pill, State, StatusPill, STATUS, Switch, Totals, cx, useAction } from "../../components/ui.jsx";
import { LangToggle } from "../../components/Shell.jsx";
import { OrderRating } from "../../components/OrderRating.jsx";

const COLUMNS = ["pending", "processing", "ready", "out_for_delivery"];

/** طلب توصيل لسه ما خرجش: "تم التسليم" معناها إن المطعم وصله بنفسه والسواق بيتشال */
const handsOver = (order) => order.fulfillment === "delivery" && order.orderStatus !== "out_for_delivery";

/** الزرار حسب الانتقال، والمسموح منه بييجي من السيرفر في nextStatuses */
const ACTIONS = {
  processing: ["check_circle", () => ["قبول الطلب", "Accept"]],
  ready: ["done_all", () => ["جاهز", "Mark ready"]],
  out_for_delivery: ["local_shipping", () => ["خرج للتوصيل", "Send out"]],
  delivered: ["verified", (order) => (handsOver(order) ? ["المطعم سلمه بنفسه", "Handed over by us"] : ["تم التسليم", "Delivered"])],
  cancelled: ["cancel", (order) => (order.orderStatus === "pending" ? ["رفض", "Reject"] : ["إلغاء", "Cancel"])],
};

function StatusActions({ order, onDone }) {
  const { t } = useApp();
  const [busy, run] = useAction();
  const move = (to) => run(async () => {
    let reason;
    if (to === "delivered" && !window.confirm(handsOver(order) ? t("المطعم وصل الطلب بنفسه؟ أي سواق متعين هيتشال.", "Did the restaurant deliver this itself? Any assigned driver is removed.") : t("تأكيد التسليم؟", "Confirm delivery?"))) return;
    if (to === "cancelled") {
      reason = window.prompt(t("سبب الإلغاء (مطلوب):", "Reason (required):"))?.trim();
      if (!reason) return;
    }
    try { await api.manage.status(order._id, to, reason); }
    finally { await onDone(); }
  });
  // أول انتقال لقدام هو الزرار الأساسي
  const main = order.nextStatuses.find((s) => s !== "cancelled");
  return (
    <div className="flex flex-wrap gap-space-xs">
      {order.nextStatuses.map((to) => {
        const [icon, label] = ACTIONS[to] ?? ["arrow_forward", () => [to, to]];
        return (
          <Button key={to} size="md" icon={icon} busy={busy} onClick={() => move(to)} className={to === main ? "flex-[2]" : "flex-1"}
            kind={to === "cancelled" ? "destructive" : to === main ? (to === "delivered" && !handsOver(order) ? "success" : "primary") : "tonal"}>
            {t(...label(order))}
          </Button>
        );
      })}
    </div>
  );
}

function NavItem({ to, icon, count, children }) {
  const { path } = useLocation();
  const on = path === to || (to === "/vendor" && path.startsWith("/vendor"));
  return (
    <Link to={to} className={cx("flex items-center justify-between px-space-md py-space-xs min-h-11 rounded-lg font-label-md text-label-md", on ? "bg-primary-container text-on-primary-container" : "text-on-surface-variant hover:bg-surface-container-high")}>
      <span className="flex items-center gap-space-sm"><Icon name={icon} />{children}</span>
      {count > 0 && <span className="bg-secondary text-on-secondary px-space-xs py-0.5 rounded-full font-tabular-num-md text-label-sm">{count}</span>}
    </Link>
  );
}

function Layout({ station, count, tools, children }) {
  const { t, user, settings, logout, lang } = useApp();
  const now = useNow(30000);
  const clock = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { timeStyle: "short", timeZone: settings?.timezone }).format(now);
  return (
    <div className="min-h-screen md:ps-60 lg:ps-72">
      <aside className="hidden md:flex fixed inset-y-0 start-0 w-60 lg:w-72 bg-surface-container-low flex-col z-40 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="p-space-lg flex flex-col gap-space-sm">
          <div className="flex items-center gap-space-xs">
            <span className="size-8 rounded-lg bg-primary flex items-center justify-center"><Icon name="restaurant" className="text-on-primary text-[18px]" /></span>
            <span className="flex flex-col"><span className="font-headline-md text-headline-md text-primary leading-none">PAPRIKA</span><span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">Merchant OS</span></span>
          </div>
          {station}
        </div>
        <span className="px-space-lg py-space-2xs font-label-sm text-label-sm uppercase text-on-surface-variant tracking-wider">{t("التشغيل", "Operations")}</span>
        <nav className="flex-1 px-space-md flex flex-col gap-space-2xs">
          <NavItem to="/vendor" icon="fastfood" count={count}>{t("الطلبات المباشرة", "Live Queue")}</NavItem>
          <NavItem to="/account" icon="person">{t("حسابي", "Account")}</NavItem>
        </nav>
        <button type="button" className="m-space-md p-space-sm min-h-11 rounded-lg bg-surface-container flex items-center gap-space-xs font-label-md text-label-md" onClick={async () => { await logout(); navigate("/sign-in"); }}><Icon name="logout" />{t("تسجيل الخروج", "Sign out")}</button>
      </aside>
      <header className="sticky top-0 z-30 min-h-16 bg-surface/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-wrap items-center justify-between gap-space-sm px-space-md lg:px-space-lg py-2">
        <div className="flex items-center gap-space-xs bg-surface-container px-space-sm py-space-2xs rounded-lg text-on-surface-variant">
          <Icon name="schedule" className="text-[18px]" /><span className="font-tabular-num-md text-tabular-num-md text-on-surface">{clock}</span>
        </div>
        <div className="flex items-center gap-space-sm">
          {tools}
          <LangToggle />
          <Link to="/account" className="flex items-center gap-space-xs">
            <span className="hidden sm:block font-label-md text-label-md">{user.userName}</span>
            <span className="size-8 rounded-full bg-primary text-on-primary flex items-center justify-center font-label-md text-label-md">{user.userName.charAt(0).toUpperCase()}</span>
          </Link>
        </div>
      </header>
      <main className="px-space-md lg:px-space-lg py-space-sm">{children}</main>
    </div>
  );
}

function useNow(every) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), every); return () => clearInterval(timer); }, [every]);
  return now;
}

/** العداد التنازلي لقبول الطلب (acceptBy من السيرفر)، أو من كام دقيقة اتبعت */
function Age({ order }) {
  const { t } = useApp();
  const now = useNow(1000);
  const left = order.orderStatus === "pending" && order.acceptBy ? Math.max(0, Math.floor((new Date(order.acceptBy) - now) / 1000)) : null;
  if (left !== null && left < 3600) {
    return <span className={cx("flex items-center gap-1 rounded-md px-space-xs py-0.5 font-tabular-num-md text-tabular-num-md", left < 180 ? "bg-error-container text-on-error-container" : "bg-[#fff2d6] text-[#845600]")}><Icon name="schedule" className="text-[16px]" /><bdi dir="ltr">{String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}</bdi></span>;
  }
  const minutes = Math.max(0, Math.floor((now - new Date(order.placedAt)) / 60000));
  const text = minutes < 60 ? `${minutes} ${t("د", "m")}` : minutes < 1440 ? `${Math.floor(minutes / 60)} ${t("س", "h")}` : `${Math.floor(minutes / 1440)} ${t("يوم", "d")}`;
  return <span className="flex items-center gap-1 rounded-md bg-surface-container px-space-xs py-0.5 font-label-sm text-label-sm"><Icon name="schedule" className="text-[14px]" />{text}</span>;
}

const PayBadge = ({ order }) => {
  const { t, money } = useApp();
  if (order.cashToCollect > 0) return <Pill tone="warn">{t("كاش", "Cash")} <bdi>{money(order.cashToCollect)}</bdi></Pill>;
  return order.paymentStatus === "paid" ? <Pill tone="ok">{t("مدفوع", "Paid")}</Pill> : <Pill>{order.paymentMethod === "cash" ? t("كاش", "Cash") : t("فيزا", "Card")}</Pill>;
};

function QueueCard({ o, onDone }) {
  const { t, L, money, date } = useApp();
  return (
    <article className="card p-space-md flex flex-col gap-space-sm">
      <div className="flex items-start justify-between gap-space-xs">
        <div className="flex flex-col items-start gap-1">
          <Link to={`/vendor/orders/${o._id}`} className="font-headline-md text-headline-md font-bold hover:text-primary"><OrderNo order={o} /></Link>
          <PayBadge order={o} />
        </div>
        <Age order={o} />
      </div>
      <ul className="flex flex-col gap-1 py-space-xs px-space-sm bg-surface-container-low rounded-lg">
        {o.items.map((l, i) => (
          <li key={i} className="flex flex-wrap justify-between gap-x-2">
            <span className="font-bold">{l.quantity}× {L(l)}</span>
            <span className="font-label-sm text-label-sm text-on-surface-variant">{l.selections?.flatMap((s) => s.options.map((x) => L(x))).join("، ")}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2 font-label-sm text-label-sm text-on-surface-variant">
        <span className="truncate">{t("العميل:", "Customer:")} <strong className="text-on-surface">{o.customer?.userName}</strong></span>
        <bdi className="font-tabular-num-md text-tabular-num-md text-on-surface">{money(o.totalPrice)}</bdi>
      </div>
      <div className="flex flex-wrap items-center gap-space-2xs">
        <Pill icon={o.fulfillment === "pickup" ? "storefront" : "moped"}>{o.fulfillment === "pickup" ? t("استلام", "Pickup") : t("توصيل", "Delivery")}</Pill>
        <Pill>{L(o.branch)}</Pill>
        {o.scheduledFor && <Pill tone="warn" icon="event">{date(o.scheduledFor)}</Pill>}
      </div>
      {o.notes && <Banner tone="warn" icon="edit_note">{o.notes}</Banner>}
      {o.cutlery === false && <Banner tone="warn" icon="no_meals">{t("من غير أدوات أكل ومناديل", "No napkins or cutlery")}</Banner>}
      {o.delivery ? (
        <div className="flex items-center gap-space-xs rounded-lg bg-surface-container-low p-space-xs"><span className="size-7 rounded-full bg-tertiary text-on-tertiary flex items-center justify-center"><Icon name="sports_motorsports" className="text-[16px]" /></span><span className="font-label-md text-label-md">{o.delivery.driverName}</span></div>
      ) : o.fulfillment === "delivery" && o.orderStatus !== "out_for_delivery" && (
        <Link to={`/vendor/orders/${o._id}`} className="flex items-center gap-1 text-primary font-label-md text-label-md"><Icon name="person_add" />{t("تعيين سواق", "Assign driver")}</Link>
      )}
      <StatusActions order={o} onDone={onDone} />
    </article>
  );
}

const COLUMN_TITLE = { pending: ["طلبات جديدة", "New Orders"], processing: ["بيتحضر", "Preparing"], ready: ["جاهز", "Ready"], out_for_delivery: ["في الطريق", "Out for Delivery"] };

const readSound = () => { try { return localStorage.getItem("food.sound") !== "off"; } catch { return true; } };

export function Queue() {
  const { t, L, live } = useApp();
  const [restaurantId, setRestaurant] = useState("");
  const [branchId, setBranch] = useState("");
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [sound, setSound] = useState(readSound);
  const restaurants = useLoad(() => api.manage.restaurants());
  const branches = useLoad(() => (restaurantId ? api.manage.restaurant(restaurantId) : Promise.resolve({ branches: [] })), [restaurantId]);
  const load = useLoad(async () => {
    const pages = await Promise.all(COLUMNS.map((status) => api.manage.orders({ status, restaurantId, branchId, limit: 50 })));
    return Object.fromEntries(COLUMNS.map((s, i) => [s, pages[i]]));
  }, [restaurantId, branchId], { refreshKey: live.tick, poll: 30000 });

  // صاحب مطعم واحد: نختاره على طول
  useEffect(() => { if (restaurants.data?.restaurants.length === 1) setRestaurant(restaurants.data.restaurants[0]._id); }, [restaurants.data]);

  // تنبيه صوتي عند وصول طلب جديد
  const seen = useRef(null);
  useEffect(() => { seen.current = null; }, [restaurantId, branchId]);
  useEffect(() => {
    if (!load.data) return;
    const ids = load.data.pending.orders.map((o) => o._id);
    if (sound && seen.current && ids.some((x) => !seen.current.has(x))) beep();
    seen.current = new Set(ids);
  }, [load.data]);
  const toggleSound = (on) => { setSound(on); try { localStorage.setItem("food.sound", on ? "on" : "off"); } catch { /* مقفول */ } if (on) beep(); };

  const [busy, run] = useAction();
  const restaurant = restaurants.data?.restaurants.find((r) => r._id === restaurantId);
  const branch = branches.data?.branches?.find((b) => b._id === branchId);
  const total = load.data ? COLUMNS.reduce((n, s) => n + load.data[s].pagination.total, 0) : 0;
  const q = search.trim().toLowerCase();
  const visible = (o) => (!kind || o.fulfillment === kind) && (!q || [o.orderNumber, o.customer?.userName, ...o.items.flatMap((l) => [l.name, l.nameAr])].some((x) => x?.toLowerCase().includes(q)));

  const selects = (
    <div className="flex flex-col gap-space-xs">
      <select className="w-full min-h-11 rounded-lg bg-surface-container-lowest px-space-xs font-label-md text-label-md shadow-sm" aria-label={t("المطعم", "Restaurant")} value={restaurantId} onChange={(e) => { setRestaurant(e.target.value); setBranch(""); }}>
        <option value="">{t("كل المطاعم", "All restaurants")}</option>
        {restaurants.data?.restaurants.map((r) => <option key={r._id} value={r._id}>{L(r)}</option>)}
      </select>
      {restaurantId && (
        <select className="w-full min-h-11 rounded-lg bg-surface-container-lowest px-space-xs font-label-md text-label-md shadow-sm" aria-label={t("الفرع", "Branch")} value={branchId} onChange={(e) => setBranch(e.target.value)}>
          <option value="">{t("كل الفروع", "All branches")}</option>
          {branches.data?.branches.map((b) => <option key={b._id} value={b._id}>{L(b)}</option>)}
        </select>
      )}
    </div>
  );

  return (
    <Layout station={selects} count={total} tools={
      <div className="flex items-center gap-space-xs px-space-sm min-h-11 rounded-lg bg-surface-container">
        <Icon name={sound ? "volume_up" : "volume_off"} className="text-on-surface-variant" />
        <span className="hidden sm:inline font-label-sm text-label-sm">{t("تنبيه صوتي", "Audio Alert")}</span>
        <Switch on={sound} onChange={toggleSound} label={t("تنبيه صوتي", "Audio Alert")} />
      </div>
    }>
      <div className="flex flex-col gap-space-sm pb-space-md">
        <div className="md:hidden">{selects}</div>
        <div className="card p-space-md flex flex-wrap items-center justify-between gap-space-md">
          <div className="flex flex-wrap items-center gap-space-md">
            <div>
              <span className="flex items-center gap-space-2xs font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant"><Icon name="storefront" className="text-primary text-[16px]" />{t("محطة المطبخ", "Kitchen Dispatch Station")}</span>
              <h1 className="flex flex-wrap items-center gap-space-xs font-headline-lg text-headline-lg">
                {restaurant ? L(restaurant) : t("الطلبات المباشرة", "Live orders")}
                {branch && <span className="rounded bg-surface-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant">{L(branch)}</span>}
              </h1>
            </div>
            <div className="bg-surface-container-low px-space-md py-space-xs rounded-lg flex flex-col">
              <span className="font-label-sm text-label-sm text-on-surface-variant">{t("طلبات شغالة", "Live Active")}</span>
              <span className="font-tabular-num-lg text-tabular-num-lg">{total}</span>
            </div>
          </div>
          {branch ? (
            <div className="flex items-center gap-space-sm bg-surface-container-low px-space-md py-space-xs rounded-lg">
              <span className="flex flex-col"><span className="font-label-sm text-label-sm">{t("استقبال الطلبات", "Accepting Orders")}</span><span className={cx("font-body-sm text-body-sm", branch.isAcceptingOrders ? "text-tertiary" : "text-error")}>{branch.isAcceptingOrders ? t("شغال", "Active") : t("متوقف", "Paused")}</span></span>
              <Switch on={branch.isAcceptingOrders} disabled={busy} label={t("استقبال الطلبات", "Accepting orders")} onChange={(on) => run(async () => { await api.manage.updateBranch(branch._id, { isAcceptingOrders: on }); await branches.reload(); })} />
            </div>
          ) : <span className="font-body-sm text-body-sm text-on-surface-variant">{t("اختار فرع علشان توقف أو تشغل استقبال الطلبات", "Pick a branch to pause or resume orders")}</span>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-space-sm bg-surface-container-low px-space-md py-space-xs rounded-lg">
          <div className="flex gap-space-xs overflow-x-auto no-scrollbar">
            {[["", t("كل الطلبات", "All Orders")], ["delivery", t("توصيل", "Delivery")], ["pickup", t("استلام", "Pickup")]].map(([value, label]) => <Chip key={value} on={kind === value} onClick={() => setKind(value)}>{label}</Chip>)}
          </div>
          <label className="relative flex-1 min-w-[220px] max-w-md">
            <span className="absolute start-3 top-2.5 flex"><Icon name="search" className="text-on-surface-variant" /></span>
            <input className="w-full ps-10 pe-4 py-2 rounded-lg bg-surface-container-lowest shadow-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("دور برقم الطلب أو العميل أو الصنف", "Search order #, customer, dish…")} />
          </label>
        </div>
        {restaurants.error && <Banner tone="error">{restaurants.error.message}</Banner>}
      </div>
      <State load={load}>
        {(data) => (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-space-md pb-space-2xl items-start">
            {COLUMNS.map((status) => {
              const orders = data[status].orders.filter(visible);
              return (
                <section key={status} data-status={status} className="flex flex-col bg-surface-container rounded-xl p-space-sm gap-space-sm min-w-0">
                  <div className="flex items-center gap-space-xs p-space-xs">
                    <span className={cx("size-2.5 rounded-full", STATUS[status].dot)} />
                    <h2 className="font-headline-md text-headline-md">{t(...COLUMN_TITLE[status])}</h2>
                    <span className="rounded-full bg-surface-container-lowest px-space-xs py-0.5 font-tabular-num-md text-label-sm">{data[status].pagination.total}</span>
                  </div>
                  {orders.map((o) => <QueueCard key={o._id} o={o} onDone={load.reload} />)}
                  {!orders.length && <p className="rounded-xl border border-dashed border-outline-variant p-space-md text-center text-on-surface-variant font-body-sm text-body-sm">{t("مفيش طلبات", "No orders")}</p>}
                  {data[status].pagination.hasNextPage && <small className="text-on-surface-variant">{t("فيه طلبات أكتر من المعروض", "More orders not shown")}</small>}
                </section>
              );
            })}
          </div>
        )}
      </State>
    </Layout>
  );
}

function beep() {
  try {
    const context = new AudioContext();
    const tone = context.createOscillator();
    tone.connect(context.destination);
    tone.frequency.value = 880;
    tone.start();
    tone.stop(context.currentTime + 0.25);
    tone.onended = () => context.close();
  } catch { /* المتصفح مانع الصوت */ }
}


const PLACE = {
  offered: ["مستني رد", "Waiting", "text-[#845600] bg-[#fff2d6]"],
  accepted: ["وافق", "Accepted", "text-tertiary bg-tertiary-fixed"],
  rejected: ["رفض", "Rejected", "text-error bg-error-container"],
  cancelled: ["اتلغى", "Withdrawn", "text-on-surface-variant bg-surface-container"],
};

/**
 * السواقين على الاوردر: المطعم بيحدد محتاج كام سواق، ويختار واحد أو أكتر
 * مرة واحدة. كل واحد بيوصله عرض ويقبل أو يرفض، والاوردر بيتقفل أول ما العدد
 * المطلوب يوافق.
 */
function DriverPanel({ order, drivers, onDone, act, busy }) {
  const { t } = useApp();
  const staffing = { required: order.driversRequired ?? 1, accepted: order.driversAccepted ?? 0 };
  const places = order.driverAssignments ?? [];
  const live = places.filter((p) => p.status === "offered" || p.status === "accepted");
  const [picked, setPicked] = useState([]);
  const [need, setNeed] = useState(staffing.required);
  const [saving, run] = useAction();
  useEffect(() => { setNeed(staffing.required); setPicked(live.filter((p) => p.status === "offered").map((p) => p.driverId)); }, [order._id, order.driversRequired, order.updatedAt]);
  const toggle = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const save = () => run(async () => {
    try { const d = await api.manage.assignMany(order._id, picked, Number(need)); } finally { await onDone(); }
  });
  const full = staffing.accepted >= staffing.required;

  return (
    <section className="card p-space-md flex flex-col gap-space-sm">
      <div className="flex flex-wrap items-center justify-between gap-space-xs">
        <h2 className="flex items-center gap-1.5 font-headline-md text-headline-md"><Icon name="moped" className="text-primary" />{t("السواقين", "Drivers")}</h2>
        <span className={cx("flex items-center gap-1 rounded-lg px-space-sm py-1 font-label-md text-label-md", full ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-surface-container text-on-surface-variant")}>
          <Icon name={full ? "check_circle" : "group"} className="text-[18px]" />
          {staffing.accepted}/{staffing.required} {t("وافقوا", "accepted")}
        </span>
      </div>

      {places.length > 0 && (
        <ul className="flex flex-col gap-space-2xs">
          {places.map((p) => {
            const [ar, en, tone] = PLACE[p.status] ?? PLACE.offered;
            const mine = p.driverId === order.delivery?.driverId;
            return (
              <li key={p.driverId} className="flex items-center gap-space-xs rounded-lg bg-surface-container-low p-space-xs">
                <span className="size-8 rounded-full bg-surface-container flex items-center justify-center font-label-md text-label-md">{(p.driverName ?? "?").charAt(0).toUpperCase()}</span>
                <span className="flex-1 min-w-0 truncate font-label-md text-label-md">{p.driverName}{mine && <span className="text-on-surface-variant"> · {t("القائد", "lead")}</span>}</span>
                <span className={cx("rounded-md px-space-xs py-0.5 font-label-sm text-label-sm", tone)}>{t(ar, en)}</span>
                {(p.status === "offered" || p.status === "accepted") && (
                  <Button kind="tertiary" size="sm" busy={busy || saving} onClick={() => act(() => api.manage.removeDriver(order._id, p.driverId))}>{t("إزالة", "Remove")}</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!full && (
        <>
          <label className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm py-space-xs">
            <Icon name="groups" className="text-primary" />
            <span className="flex-1 font-label-md text-label-md">{t("الاوردر محتاج كام سواق؟", "Drivers needed")}</span>
            <select className={cx(INPUT, "w-20 px-space-xs")} value={need} onChange={(e) => setNeed(Number(e.target.value))} aria-label={t("عدد السواقين المطلوب", "Drivers needed")}>
              {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="flex flex-col gap-space-2xs">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">{t("اختار سواقين في الشيفت (واحد أو أكتر)", "Pick on-shift drivers (one or more)")}</span>
            <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
              {(drivers.data?.drivers ?? []).filter((d) => !live.some((p) => p.driverId === d.userId)).map((d) => (
                <label key={d.userId} className={cx("flex items-center gap-space-xs rounded-lg px-space-sm min-h-11 cursor-pointer", picked.includes(d.userId) ? "bg-primary-fixed text-on-primary-fixed" : "bg-surface-container-lowest hover:bg-surface-container-low")}>
                  <input type="checkbox" checked={picked.includes(d.userId)} onChange={() => toggle(d.userId)} />
                  <span className="flex-1 font-label-md text-label-md truncate">{d.userName}</span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">{d.activeDeliveries} {t("طلبات", "active")}</span>
                </label>
              ))}
              {!(drivers.data?.drivers ?? []).length && <p className="font-body-sm text-body-sm text-on-surface-variant">{t("مفيش سواقين في الشيفت دلوقتي", "No drivers on shift right now")}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-space-xs">
            <Button className="flex-1" icon="send" busy={saving} disabled={!picked.length} onClick={save}>{t("ابعت العرض", "Send offer")}</Button>
            <Button kind="soft" size="md" icon="bolt" busy={busy || saving} onClick={() => act(() => api.manage.dispatch(order._id))}>{t("أقرب سواق تلقائياً", "Auto-dispatch")}</Button>
          </div>
        </>
      )}
      {full && <p className="font-body-sm text-body-sm text-on-surface-variant">{t("الاوردر اتقفل على السواقين اللي وافقوا. أي عرض تاني اتلغى.", "The order is closed to the drivers who accepted; any other offer was withdrawn.")}</p>}
      {drivers.error && <Banner tone="error">{drivers.error.message}</Banner>}
    </section>
  );
}

export function ManagedOrder({ id }) {
  const { t, L, date, money, live, watchOrder, notify } = useApp();
  const load = useLoad(() => api.manage.order(id), [id], { refreshKey: live.tick, poll: 20000 });
  const drivers = useLoad(() => api.manage.drivers());
  const [driverId, setDriver] = useState("");
  const [busy, run] = useAction();
  useEffect(() => watchOrder(id), [id, watchOrder]);
  const act = (fn) => run(async () => { try { const d = await fn(); if (d?.message) notify(d.message); } finally { await load.reload(); } });

  return (
    <Layout>
      <State load={load}>
        {({ order }) => {
          const assignable = order.fulfillment === "delivery" && ["pending", "processing", "ready"].includes(order.orderStatus);
          return (
            <div className="max-w-2xl mx-auto flex flex-col gap-space-md pb-space-2xl">
              <section className="card p-space-lg flex flex-col gap-space-sm shadow-lg">
                <div className="flex items-center justify-between">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">{t("تفاصيل الطلب", "Order Detail")}</span>
                  <Link to="/vendor" className="size-10 rounded-full bg-surface-container flex items-center justify-center" aria-label={t("رجوع للطلبات", "Back to orders")}><Icon name="close" /></Link>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-space-xs">
                  <h1 className="font-headline-xl text-headline-xl"><OrderNo order={order} /></h1>
                  <span className="flex items-center gap-1 rounded-md bg-surface-container px-space-xs py-1 font-label-sm text-label-sm"><Icon name="schedule" className="text-[14px]" />{date(order.placedAt)}</span>
                </div>
                <div className="flex flex-wrap gap-space-2xs">
                  <StatusPill status={order.orderStatus} />
                  <Pill icon={order.fulfillment === "pickup" ? "storefront" : "moped"}>{order.fulfillment === "pickup" ? t("استلام", "Pickup") : t("توصيل", "Delivery")}</Pill>
                  <PayBadge order={order} />
                </div>
                <StatusActions order={order} onDone={load.reload} />
              </section>
              <section className="card p-space-md flex flex-col gap-space-xs">
                <div className="flex items-center gap-space-sm">
                  <span className="size-11 rounded-full bg-primary-fixed text-primary flex items-center justify-center"><Icon name="person" /></span>
                  <div className="flex-1 min-w-0"><p className="font-headline-md text-headline-md truncate">{order.customer.userName}</p><bdi dir="ltr" className="text-on-surface-variant">{order.contactPhone}</bdi></div>
                  <a href={`tel:${order.contactPhone}`} className="min-h-10 px-space-sm rounded-lg bg-surface-container flex items-center gap-1 text-primary font-label-md text-label-md"><Icon name="call" />{t("اتصال", "Call")}</a>
                </div>
                <p className="flex gap-space-xs"><Icon name="storefront" className="text-primary" />{L(order.restaurant)} · {L(order.branch)}</p>
                {order.deliveryAddress && <p className="flex gap-space-xs"><Icon name="location_on" className="text-primary" /><Address value={order.deliveryAddress} /></p>}
                {order.notes && <Banner tone="warn" icon="edit_note">{order.notes}</Banner>}
                {order.cutlery === false && <Banner tone="warn" icon="no_meals">{t("من غير أدوات أكل ومناديل", "No napkins or cutlery")}</Banner>}
                {order.cashToCollect > 0 && <Banner tone="warn" icon="payments">{t("كاش مطلوب تحصيله:", "Cash to collect:")} <bdi>{money(order.cashToCollect)}</bdi></Banner>}
              </section>
              {assignable && <DriverPanel order={order} drivers={drivers} onDone={load.reload} act={act} busy={busy} />}
              {order.orderStatus === "delivered" && (
                <OrderRating orderId={order._id} targets={[
                  { key: "customer", label: ["العميل", "Customer"] },
                  ...(order.delivery ? [{ key: "driver", label: ["السواق", "Driver"] }] : []),
                ]} />
              )}
              <OrderLines items={order.items} />
              <Totals order={order} />
              <ol className="card p-space-md flex flex-col gap-space-sm">
                {order.timeline.map((e, i) => (
                  <li key={i} className="flex gap-space-sm">
                    <Icon name={STATUS[e.status]?.icon ?? "circle"} className="text-tertiary" />
                    <span className="flex-1">{t(STATUS[e.status].ar, STATUS[e.status].en)}{e.note ? ` (${e.note})` : ""}</span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">{date(e.at)}</span>
                  </li>
                ))}
              </ol>
            </div>
          );
        }}
      </State>
    </Layout>
  );
}
