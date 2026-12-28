import { useEffect, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate } from "../../router.js";
import { Address, Banner, Button, Empty, Icon, Link, MapView, OrderLines, OrderNo, Pill, Segment, State, StatusPill, buttonClass, cx, mapsLink, useAction } from "../../components/ui.jsx";
import { BottomBar, LangToggle, TopBar } from "../../components/Shell.jsx";
import { OrderRating } from "../../components/OrderRating.jsx";

/** يبعت مكان السواق كل 10 ثواني على الأكثر طول ما الشاشة مفتوحة وهو في الشيفت */
function useShareLocation(active) {
  const [problem, setProblem] = useState(null);
  const [point, setPoint] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    if (!navigator.geolocation) { setProblem("unsupported"); return undefined; }
    let latest = null;
    let sending = false;
    const send = async () => {
      if (!latest || sending) return;
      sending = true;
      const { latitude, longitude, heading, speed, accuracy } = latest.coords;
      const body = { lat: latitude, lng: longitude };
      if (Number.isFinite(heading) && heading >= 0 && heading <= 360) body.heading = heading;
      if (Number.isFinite(speed) && speed >= 0 && speed <= 100) body.speed = speed;
      if (Number.isFinite(accuracy) && accuracy <= 10000) body.accuracy = accuracy;
      setPoint({ lat: latitude, lng: longitude });
      try { await api.driver.location(body); setProblem(null); }
      catch (error) { setProblem(error.message); }
      finally { sending = false; }
    };
    let first = true;
    const watch = navigator.geolocation.watchPosition(
      (position) => { latest = position; if (first) { first = false; send(); } },
      (error) => setProblem(`geo:${error.code}`),
      { enableHighAccuracy: true }
    );
    const timer = setInterval(send, 10000);
    return () => { navigator.geolocation.clearWatch(watch); clearInterval(timer); };
  }, [active]);
  return { problem, point };
}

/** رسائل المتصفح عن الموقع جايه بالإنجليزي؛ بنترجمها للكلام اللي على الشاشة */
const GEO_PROBLEMS = {
  "1": ["صلاحية الموقع مقفولة من المتصفح", "Location permission is blocked in the browser"],
  "2": ["الموقع مش متاح دلوقتي", "Your location is not available right now"],
  "3": ["الموقع أخد وقت أطول من اللازم", "Getting your location timed out"],
};

const VEHICLES = [["motorcycle", "two_wheeler", "موتوسيكل", "Moto"], ["bicycle", "pedal_bike", "عجلة", "Bike"], ["car", "directions_car", "عربية", "Car"], ["on_foot", "directions_walk", "مشي", "Walk"]];

function useProfile() {
  const profile = useLoad(() => api.driver.me());
  const [busy, run] = useAction();
  const update = (body) => run(async () => { await api.driver.update(body); await profile.reload(); });
  return { profile, busy, update };
}

function ShiftPill({ driver, busy, update }) {
  const { t } = useApp();
  if (!driver) return null;
  return (
    <button type="button" disabled={busy || !driver.isActive} aria-pressed={driver.onShift} onClick={() => update({ onShift: !driver.onShift })}
      className={cx("min-h-11 px-space-sm rounded-lg flex items-center gap-1.5 font-label-sm text-label-sm shrink-0 disabled:opacity-50", driver.onShift ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-surface-container text-on-surface-variant")}>
      <Icon name="power_settings_new" />{driver.onShift ? t("في الشيفت · اضغط للإنهاء", "On shift · tap to end") : t("ابدأ الشيفت", "Start shift")}
    </button>
  );
}

const Header = ({ title, online }) => (
  <TopBar end={<><LangToggle /><span className="size-8 rounded-full bg-primary flex items-center justify-center shrink-0"><Icon name="two_wheeler" className="text-on-primary text-[18px]" /></span></>}
    title={<h1 className="flex items-center gap-space-xs font-headline-md text-headline-md"><span className={cx("size-2.5 rounded-full", online ? "bg-tertiary" : "bg-outline-variant")} />{title}</h1>} />
);

/** حالتي على التوصيلة: عرض مستني ردّي، ولا مكان اتقبل، ولا اتاخد مني. */
const myPlaceOf = (order, userId) => (order.driverAssignments ?? []).find((a) => a.driverId === userId) ?? null;

function OfferActions({ order, onDone }) {
  const { t, notify } = useApp();
  const [busy, run] = useAction();
  const answer = (accept) => run(async () => {
    try {
      const d = accept ? await api.driver.accept(order._id) : await api.driver.decline(order._id);
      if (d?.message) notify(d.message);
    } finally { await onDone(); }
  });
  return (
    <div className="flex gap-space-xs">
      <Button className="flex-1" icon="check_circle" busy={busy} onClick={() => answer(true)}>{t("اقبل التوصيلة", "Accept")}</Button>
      <Button kind="destructive" size="md" className="flex-1" busy={busy} onClick={() => answer(false)}>{t("ارفض", "Reject")}</Button>
    </div>
  );
}

function DeliveryCard({ o, onDone }) {
  const { t, L, money, user } = useApp();
  const active = !["delivered", "cancelled"].includes(o.orderStatus);
  const mine = myPlaceOf(o, user?._id);
  const offered = mine?.status === "offered";
  const lost = mine?.status === "cancelled";
  return (
    <article className={cx("card p-space-md flex flex-col gap-space-sm overflow-hidden", active && (offered ? "border-t-4 border-secondary" : "border-t-4 border-tertiary"))}>
      {offered && <p className="rounded-lg bg-secondary-container text-on-secondary-container px-space-sm py-space-xs font-label-md text-label-md flex items-center gap-space-xs"><Icon name="notifications_active" className="text-[18px]" />{t("عرض جديد — محتاج ردك", "New offer - your answer is needed")}</p>}
      {lost && <p className="rounded-lg bg-surface-container px-space-sm py-space-xs font-label-sm text-label-sm text-on-surface-variant flex items-center gap-space-xs"><Icon name="info" className="text-[18px]" />{t("التوصيلة دي اتاخدت من سواق تاني", "Another driver took this delivery")}</p>}
      <div className="flex items-start justify-between gap-space-xs">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-space-xs"><span className="font-headline-md text-headline-md font-bold"><OrderNo order={o} /></span><StatusPill status={o.orderStatus} /></div>
          <p className="font-headline-md text-headline-md truncate">{L(o.restaurant)}</p>
          <p className="font-body-sm text-body-sm text-on-surface-variant">{L(o.branch)}</p>
        </div>
      </div>
      <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col gap-space-sm">
        <div className="flex gap-space-xs"><Icon name="circle" fill className="text-primary text-[14px] mt-1" /><div><span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("الاستلام", "Pick up")}</span><p className="font-label-md text-label-md"><Address value={o.branch.address} /></p></div></div>
        <div className="flex gap-space-xs"><Icon name="circle" fill className="text-tertiary text-[14px] mt-1" /><div><span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("التسليم", "Drop off")}</span><p className="font-label-md text-label-md"><Address value={o.deliveryAddress} /></p></div></div>
      </div>
      <div className="flex items-end justify-between gap-2">
        {o.cashToCollect > 0 ? <Pill tone="warn" icon="payments">{t("حصل", "Collect")} <bdi>{money(o.cashToCollect)}</bdi></Pill> : <Pill tone="ok" icon="credit_card">{t("مفيش كاش", "No cash due")}</Pill>}
        {o.driverPay && <span className="text-end"><span className="block font-label-sm text-label-sm text-on-surface-variant">{t("أجرك", "Your pay")}</span><bdi className="font-tabular-num-lg text-tabular-num-lg text-primary">{money(o.driverPay.amount)}</bdi></span>}
      </div>
      {offered ? <OfferActions order={o} onDone={onDone} /> : (
        <Link to={`/driver/orders/${o._id}`} className={buttonClass(active ? "primary" : "tonal", active ? "lg" : "md", "w-full")}>{t("افتح التوصيلة", "Open delivery")}<Icon name="arrow_forward" className="rtl:-scale-x-100" /></Link>
      )}
    </article>
  );
}

export function Deliveries() {
  const { t, live } = useApp();
  const { profile, busy, update } = useProfile();
  const load = useLoad(() => api.driver.orders("active"), [], { refreshKey: live.tick, poll: 20000 });
  const me = profile.data?.driver;
  const { problem, point } = useShareLocation(Boolean(me?.onShift));
  const vehicle = VEHICLES.find((v) => v[0] === me?.vehicle);

  return (
    <>
      <Header title={t("التوصيلات", "Deliveries")} online={me?.onShift} />
      <div className="px-margin py-space-sm flex flex-col gap-space-sm md:grid md:grid-cols-[360px_minmax(0,1fr)] md:items-start md:gap-space-lg">
       <div className="flex flex-col gap-space-sm min-w-0 md:sticky md:top-20">
        <State load={profile}>
          {({ driver }) => (
            <>
              {!driver.isActive && <Banner tone="error">{t("حسابك موقوف من الإدارة", "Your account is deactivated")}</Banner>}
              <section className="card p-space-md flex flex-col gap-space-sm">
                <div className="flex flex-wrap items-center justify-between gap-space-sm">
                  <h2 className="flex items-center gap-1.5 font-headline-md text-headline-md"><Icon name="sports_motorsports" className="text-primary" />{driver.userName}</h2>
                  <ShiftPill driver={driver} busy={busy} update={update} />
                </div>
                <p className={cx("rounded-lg bg-surface-container-low p-space-xs flex items-center gap-space-xs font-label-sm text-label-sm", driver.onShift && problem ? "text-error" : "text-on-surface-variant")}>
                  <span className={cx("size-2.5 rounded-full shrink-0", !driver.onShift ? "bg-outline-variant" : problem ? "bg-error" : "bg-tertiary")} />
                  {!driver.onShift ? t("ابدأ الشيفت علشان تستقبل توصيلات", "Start your shift to receive deliveries") : problem ? `${t("تعذرت مشاركة الموقع", "Location not shared")}: ${problem.startsWith("geo:") ? t(...(GEO_PROBLEMS[problem.slice(4)] ?? ["مشكلة في تحديد الموقع", "Location problem"])) : problem}` : t("موقعك بيتشارك طول ما الشاشة دي مفتوحة", "Location is shared while this screen is open")}
                </p>
                <Link to="/driver/profile" className="rounded-lg bg-surface-container-low p-space-xs flex items-center gap-space-xs font-label-sm text-label-sm">
                  <Icon name={vehicle?.[1] ?? "two_wheeler"} className="text-secondary text-[18px]" /><span className="flex-1">{vehicle ? t(vehicle[2], vehicle[3]) : t("حدد المركبة", "Choose your vehicle")}</span><Icon name="edit" className="text-[16px]" />
                </Link>
              </section>
              {driver.onShift && point && <MapView point={point} className="h-56 rounded-xl shadow-sm" />}
            </>
          )}
        </State>
       </div>
       <div className="flex flex-col gap-space-sm min-w-0">
        <h2 className="flex items-center gap-space-xs font-headline-lg text-headline-lg pt-space-xs">{t("توصيلات حالية", "Active Deliveries")}{load.data && <span className="size-7 rounded-full bg-primary text-on-primary flex items-center justify-center font-label-md text-label-md">{load.data.orders.length}</span>}</h2>
        <State load={load} isEmpty={(d) => !d.orders.length} empty={<Empty icon="moped" title={t("مفيش توصيلات", "No deliveries")} text={t("التوصيلة هتظهر هنا أول ما تتعين لك", "Assigned deliveries show up here")} />}>
          {(d) => <div className="grid gap-space-sm lg:grid-cols-2 items-start">{d.orders.map((o) => <DeliveryCard key={o._id} o={o} onDone={load.reload} />)}</div>}
        </State>
       </div>
      </div>
    </>
  );
}

export function DriverProfile() {
  const { t, L, money, date, user, logout } = useApp();
  const { profile, busy, update } = useProfile();
  const past = useLoad(() => api.driver.orders("past"));
  return (
    <>
      <Header title={t("ملفي", "Profile")} online={profile.data?.driver.onShift} />
      <div className="px-margin py-space-sm flex flex-col gap-space-md md:grid md:grid-cols-2 md:items-start">
       <div className="flex flex-col gap-space-md min-w-0">
        <State load={profile}>
          {({ driver }) => (
            <>
              <section className="bg-surface-container rounded-xl p-space-md flex items-center gap-space-sm">
                <span className="size-16 rounded-full bg-primary text-on-primary flex items-center justify-center font-headline-lg text-headline-lg">{driver.userName?.charAt(0).toUpperCase()}</span>
                <div className="flex-1 min-w-0">
                  <h2 className="font-headline-lg text-headline-lg truncate">{driver.userName}</h2>
                  <p className="font-body-sm text-body-sm text-on-surface-variant truncate"><bdi dir="ltr">{user.email}</bdi></p>
                  <Pill className="mt-1" icon="star">{driver.rating.count ? `${driver.rating.average.toFixed(1)} (${driver.rating.count})` : t("لسه مفيش تقييم", "No ratings yet")}</Pill>
                </div>
              </section>
              <ShiftPill driver={driver} busy={busy} update={update} />
              <section className="flex flex-col gap-space-xs">
                <h3 className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">{t("المركبة", "Delivery Vehicle")}</h3>
                <Segment value={driver.vehicle} onChange={(vehicle) => !busy && update({ vehicle })} options={VEHICLES.map(([value, icon, ar, en]) => ({ value, icon, label: t(ar, en) }))} />
              </section>
            </>
          )}
        </State>
       </div>
       <div className="flex flex-col gap-space-md min-w-0">
        <section className="flex flex-col gap-space-xs">
          <h3 className="font-headline-md text-headline-md">{t("توصيلات سابقة", "Recent Deliveries")}</h3>
          <State load={past} isEmpty={(d) => !d.orders.length} empty={<p className="card p-space-md text-center text-on-surface-variant">{t("لسه مفيش توصيلات سابقة", "No past deliveries yet")}</p>}>
            {(d) => d.orders.map((o) => (
              <Link key={o._id} to={`/driver/orders/${o._id}`} className="card p-space-sm flex items-center gap-space-sm">
                <span className="size-10 rounded-lg bg-surface-container flex items-center justify-center"><Icon name="restaurant" /></span>
                <span className="flex-1 min-w-0"><span className="block font-label-lg text-label-lg truncate">{L(o.restaurant)}</span><span className="block font-body-sm text-body-sm text-on-surface-variant"><OrderNo order={o} /> · {date(o.placedAt)}</span><StatusPill status={o.orderStatus} /></span>
                {o.driverPay && o.orderStatus === "delivered" && <bdi className="font-tabular-num-lg text-tabular-num-lg text-tertiary">{money(o.driverPay.amount)}</bdi>}
              </Link>
            ))}
          </State>
        </section>
        <Link to="/account" className="card min-h-12 px-space-md flex items-center gap-space-sm"><Icon name="manage_accounts" /><span className="flex-1 font-label-md text-label-md">{t("بيانات الحساب", "Account details")}</span><Icon name="chevron_right" className="rtl:-scale-x-100" /></Link>
        <button type="button" className="card min-h-12 flex items-center justify-center gap-space-xs text-primary font-label-lg text-label-lg" onClick={async () => { await logout(); navigate("/sign-in"); }}><Icon name="logout" />{t("تسجيل الخروج", "Sign out")}</button>
       </div>
      </div>
    </>
  );
}

export function Delivery({ id }) {
  const { t, L, money, live, notify, user } = useApp();
  const load = useLoad(() => api.driver.order(id), [id], { refreshKey: live.tick, poll: 20000 });
  const profile = useLoad(() => api.driver.me());
  useShareLocation(Boolean(profile.data?.driver.onShift));
  const [busy, run] = useAction();
  const move = (status) => run(async () => {
    if (status === "delivered" && !window.confirm(t("تأكيد تسليم الطلب؟", "Confirm delivery?"))) return;
    try { await api.driver.status(id, status); } finally { await load.reload(); }
  });

  const Contact = ({ place, phone, callLabel }) => (
    <div className="grid grid-cols-2 gap-space-xs">
      <a href={`tel:${phone}`} className={buttonClass("tonal", "md")}><Icon name="call" />{callLabel}</a>
      <a href={mapsLink(place)} target="_blank" rel="noreferrer" className={buttonClass("primary", "md")}><Icon name="directions" />{t("الاتجاهات", "Navigate")}</a>
    </div>
  );

  return (
    <>
      <TopBar back="/driver" title={t("تفاصيل التوصيلة", "Delivery Details")} end={<LangToggle />} />
      <State load={load}>
        {({ order }) => {
          const mine = myPlaceOf(order, user?._id);
          const offered = mine?.status === "offered";
          const toCustomer = order.orderStatus === "out_for_delivery";
          const done = ["delivered", "cancelled"].includes(order.orderStatus);
          const target = toCustomer ? order.deliveryAddress : order.branch.address;
          const next = order.nextStatuses;
          return (
            <>
              <div className="bg-primary text-on-primary px-gutter py-space-md flex flex-col gap-space-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-on-primary/20 px-2 py-0.5 font-label-sm text-label-sm uppercase">{done ? t("انتهت", "Closed") : toCustomer ? t("خطوة 2 من 2 · التسليم", "Step 2 of 2 · Drop off") : t("خطوة 1 من 2 · الاستلام", "Step 1 of 2 · Pick up")}</span>
                  <span className="rounded bg-on-primary/20 px-2 py-0.5 font-label-md text-label-md"><OrderNo order={order} /></span>
                </div>
                <h2 className="font-headline-lg text-headline-lg">{toCustomer ? order.customer.userName : L(order.restaurant)}</h2>
                <div className="flex items-center gap-space-xs"><StatusPill status={order.orderStatus} />{!toCustomer && <span className="font-body-sm text-body-sm">{L(order.branch)}</span>}</div>
              </div>
              <div className="px-gutter py-space-md flex flex-col gap-space-md md:grid md:grid-cols-2 md:items-start">
               <div className="contents md:flex md:flex-col md:gap-space-md md:min-w-0">
                {!done && target?.location && <MapView point={target.location} className="order-1 h-44 md:h-72 rounded-xl shadow-sm" />}
                {order.cashToCollect > 0 && (
                  <section className="order-2 bg-secondary-container text-on-secondary-container rounded-xl p-space-md shadow-md">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-black/10 px-2.5 py-1 font-label-sm text-label-sm uppercase"><Icon name="payments" className="text-[16px]" />{t("الدفع عند الاستلام", "Cash on delivery")}</span>
                    <p className="font-label-sm text-label-sm uppercase mt-space-xs">{t("حصل من العميل", "Collect in cash from customer")}</p>
                    <bdi className="font-display-lg-mobile text-display-lg-mobile">{money(order.cashToCollect)}</bdi>
                  </section>
                )}
                {order.driverPay && <div className="order-3 card p-space-sm flex items-center justify-between"><span className="font-label-md text-label-md">{t("أجرك عن التوصيلة", "Your delivery earnings")}</span><bdi className="font-tabular-num-lg text-tabular-num-lg text-tertiary">{money(order.driverPay.amount)}</bdi></div>}
                <div className="order-6"><OrderLines items={order.items} title={t("أصناف الطلب", "Order items")} /></div>
               </div>
               <div className="contents md:flex md:flex-col md:gap-space-md md:min-w-0">
                <section className="order-4 card p-space-md flex flex-col gap-space-sm">
                  <div className="flex gap-space-sm">
                    <span className="size-10 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name="storefront" className="text-[24px]" /></span>
                    <div><span className="font-label-sm text-label-sm uppercase tracking-wider text-primary">{t("الاستلام من", "Pickup station")}</span><h3 className="font-headline-md text-headline-md">{L(order.restaurant)} · {L(order.branch)}</h3><p><Address value={order.branch.address} /></p></div>
                  </div>
                  {!done && <Contact place={order.branch.address} phone={order.branch.phone} callLabel={t("اتصل بالفرع", "Call branch")} />}
                </section>
                {order.deliveryAddress && (
                  <section className="order-5 card p-space-md flex flex-col gap-space-sm">
                    <div className="flex gap-space-sm">
                      <span className="size-10 rounded-lg bg-surface-container flex items-center justify-center text-tertiary"><Icon name="home_pin" className="text-[24px]" /></span>
                      <div><span className="font-label-sm text-label-sm uppercase tracking-wider text-tertiary">{t("التسليم إلى", "Drop off")}</span><h3 className="font-headline-md text-headline-md">{order.customer.userName}</h3><p><Address value={order.deliveryAddress} /></p></div>
                    </div>
                    {order.deliveryAddress.notes && <Banner icon="info">{order.deliveryAddress.notes}</Banner>}
                    {order.notes && <Banner tone="warn" icon="edit_note">{order.notes}</Banner>}
                    {!done && <Contact place={order.deliveryAddress} phone={order.contactPhone} callLabel={t("اتصل بالعميل", "Call customer")} />}
                  </section>
                )}
                {["pending", "processing", "ready"].includes(order.orderStatus) && (
                  <Button kind="destructive" size="md" className="order-7" busy={busy} onClick={() => run(async () => {
                    if (!window.confirm(t("ترفض التوصيلة؟", "Decline this delivery?"))) return;
                    const d = await api.driver.decline(id);
                    notify(d.message);
                    navigate("/driver", { replace: true });
                  })}>{t("رفض التوصيلة", "Decline delivery")}</Button>
                )}
                {offered && (
                  <div className="order-8 flex flex-col gap-space-xs">
                    <p className="rounded-lg bg-secondary-container text-on-secondary-container p-space-sm font-label-md text-label-md">{t("المطعم باعتلك التوصيلة دي — اقبلها أو ارفضها.", "The restaurant offered you this delivery - accept it or turn it down.")}</p>
                    <OfferActions order={order} onDone={load.reload} />
                  </div>
                )}
                {done && order.orderStatus === "delivered" && (
                  <div className="order-8"><OrderRating orderId={order._id} targets={[{ key: "customer", label: ["العميل", "Customer"] }, { key: "restaurant", label: ["المطعم", "Restaurant"] }]} /></div>
                )}
                {!offered && (next.includes("out_for_delivery") || next.includes("delivered")) && (
                  <div className="order-8"><BottomBar>
                    {next.includes("out_for_delivery") && <Button className="w-full" busy={busy} icon="shopping_bag" onClick={() => move("out_for_delivery")}>{t("استلمت الطلب", "Picked up")}</Button>}
                    {next.includes("delivered") && <Button className="w-full" kind="success" busy={busy} icon="check_circle" onClick={() => move("delivered")}>{t("تم التسليم", "Delivered")}</Button>}
                  </BottomBar></div>
                )}
               </div>
              </div>
            </>
          );
        }}
      </State>
    </>
  );
}
