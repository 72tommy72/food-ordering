import { useEffect, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate } from "../../router.js";
import { Address, Banner, Button, Empty, Icon, INPUT, Link, MapView, OrderLines, OrderNo, Pill, Segment, State, StatusPill, STATUS, Thumb, Totals, buttonClass, cx, mapsLink, useAction, vehicleLabel } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";
import { Pager } from "./Browse.jsx";
import { useDesktop } from "../../state/useDesktop.js";
import OrdersDesktop from "./desktop/Orders.jsx";
import Receipt from "./desktop/Receipt.jsx";
import Tracking from "./desktop/Tracking.jsx";
import { StarIcon } from "../../components/icons.jsx";
import { OrderRating } from "../../components/OrderRating.jsx";

const LIVE = ["pending", "processing", "ready", "out_for_delivery"];
export const stepsFor = (order) => (order.fulfillment === "pickup" ? ["pending", "processing", "ready", "delivered"] : ["pending", "processing", "ready", "out_for_delivery", "delivered"]);

export function useReorder() {
  const { t, setCartView, notify } = useApp();
  const [busy, run] = useAction();
  const reorder = (id) => run(async () => {
    let result;
    try { result = await api.orders.reorder(id); }
    catch (error) {
      if (error.code !== "CART_BRANCH_MISMATCH" || !window.confirm(t("السلة فيها مطعم تاني. تستبدلها؟", "Replace your current basket?"))) throw error;
      result = await api.orders.reorder(id, true);
    }
    if (result.cart) setCartView(result);
    if (result.skipped?.length) notify(result.skipped.map((s) => s.message).join(" · "));
    navigate("/cart");
  });
  return [busy, reorder];
}

function OrderCard({ o }) {
  const { t, L, money, date } = useApp();
  const [busy, reorder] = useReorder();
  const live = LIVE.includes(o.orderStatus);
  const steps = stepsFor(o);
  return (
    <article className={cx("card p-space-md flex flex-col gap-space-sm overflow-hidden", live && "border-t-4 border-primary")}>
      <Link to={`/orders/${o._id}`} className="flex flex-col gap-space-sm">
        <span className="flex items-start gap-space-sm">
          <Thumb src={o.items[0]?.image} className="size-12" />
          <span className="flex-1 min-w-0">
            <span className="block font-headline-md text-headline-md truncate">{L(o.restaurant)}</span>
            <span className="block font-body-sm text-body-sm text-on-surface-variant truncate">{L(o.branch)} · <OrderNo order={o} /></span>
          </span>
          <StatusPill status={o.orderStatus} />
        </span>
        {live && (
          <span className="rounded-lg bg-surface-container-low p-space-sm block">
            <span className="flex justify-between font-label-md text-label-md mb-2"><span>{t("الوصول المتوقع", "Est. arrival")}</span><span className="text-primary">{date(o.estimatedDeliveryAt)}</span></span>
            <span className="block h-1.5 rounded-full bg-surface-variant overflow-hidden"><span className="block h-full bg-primary rounded-full" style={{ width: `${((steps.indexOf(o.orderStatus) + 1) / steps.length) * 100}%` }} /></span>
          </span>
        )}
        <span className="flex justify-between gap-2">
          <span className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2">{o.items.map((l) => `${l.quantity}× ${L(l)}`).join("، ")}</span>
          <bdi className="font-tabular-num-lg text-tabular-num-lg shrink-0">{money(o.totalPrice)}</bdi>
        </span>
        {!live && <span className="font-body-sm text-body-sm text-on-surface-variant">{date(o.placedAt)}</span>}
      </Link>
      {live ? (
        <Link to={`/orders/${o._id}`} className={buttonClass("primary", "lg", "w-full")}>{t("تابع الطلب مباشر", "Track live order")}<Icon name="arrow_forward" className="rtl:-scale-x-100" /></Link>
      ) : (
        <div className="grid grid-cols-2 gap-space-xs">
          <Button kind="tonal" size="md" icon="replay" busy={busy} onClick={() => reorder(o._id)} className={o.canRate ? "" : "col-span-2"}>{t("اطلب تاني", "Reorder")}</Button>
          {o.canRate && <Link to={`/orders/${o._id}`} className={buttonClass("tonal", "md")}><Icon name="star" className="text-[18px] text-primary" />{t("قيم الطلب", "Rate order")}</Link>}
        </div>
      )}
    </article>
  );
}

export function Orders() {
  return useDesktop() ? <OrdersDesktop /> : <OrdersMobile />;
}

function OrdersMobile() {
  const { t, live } = useApp();
  const [scope, setScope] = useState("active");
  const [page, setPage] = useState(1);
  const load = useLoad(() => api.orders.list({ scope, page }), [scope, page], { refreshKey: live.tick, poll: 30000 });
  return (
    <>
      <TopBar title={<h1 className="flex items-center gap-space-xs font-headline-md text-headline-md"><Icon name="soup_kitchen" className="text-primary text-[24px]" />{t("طلباتي", "My Orders")}</h1>} />
      <div className="px-gutter py-space-sm flex flex-col gap-space-md">
        <Segment className="md:max-w-sm" value={scope} onChange={(v) => { setScope(v); setPage(1); }} options={[{ value: "active", label: t("الحالية", "Active") }, { value: "past", label: t("السابقة", "Past Orders") }]} />
        <State load={load} isEmpty={(d) => !d.orders.length} empty={<Empty icon="receipt_long" title={t("مفيش طلبات", "No orders")}><Link to="/" className={buttonClass("primary", "md")}>{t("اطلب دلوقتي", "Order now")}</Link></Empty>}>
          {(d) => (
            <div className="flex flex-col gap-space-md md:grid md:grid-cols-2 md:items-start">
              {d.orders.map((o) => <OrderCard key={o._id} o={o} />)}
              <div className="md:col-span-full"><Pager meta={d.pagination} onPage={setPage} /></div>
            </div>
          )}
        </State>
      </div>
    </>
  );
}

const STEP_LABEL = { pending: ["اتبعت", "Placed"], processing: ["المطبخ", "Kitchen"], ready: ["جاهز", "Ready"], out_for_delivery: ["في الطريق", "On way"], delivered: ["اتسلم", "Delivered"] };

function Timeline({ order }) {
  const { t, time } = useApp();
  const steps = stepsFor(order);
  const at = steps.indexOf(order.orderStatus);
  const when = (s) => order.timeline.find((x) => x.status === s)?.at;
  return (
    <ol className="card p-space-sm flex">
      {steps.map((s, i) => {
        const done = i < at || order.orderStatus === "delivered";
        const now = i === at && !done;
        return (
          <li key={s} aria-current={now ? "step" : undefined} className="relative flex-1 flex flex-col items-center text-center">
            {i > 0 && <span className={cx("absolute top-3.5 end-1/2 w-full h-0.5", i <= at ? "bg-tertiary-container" : "bg-surface-container-highest")} />}
            <span className={cx("relative z-10 size-7 rounded-full flex items-center justify-center", done ? "bg-tertiary text-on-tertiary" : now ? "bg-primary text-on-primary ring-4 ring-primary/20" : "bg-surface-container-high text-on-surface-variant")}>
              <Icon name={done ? "check" : STATUS[s].icon} className="text-[16px]" />
            </span>
            <span className={cx("mt-1.5 font-label-sm text-label-sm", now && "text-primary", !done && !now && "text-on-surface-variant")}>{t(...STEP_LABEL[s])}</span>
            {when(s) && <span className="text-[10px] text-on-surface-variant">{time(when(s))}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function OrderDetail({ id }) {
  const { t, L, date, time, money, live, watchOrder } = useApp();
  const load = useLoad(async () => {
    const [{ order }, track] = await Promise.all([api.orders.one(id), api.orders.tracking(id).catch(() => null)]);
    return { order, tracking: track?.tracking ?? null };
  }, [id], { refreshKey: live.tick, poll: 20000 });
  const [busy, run] = useAction();
  const [reordering, reorder] = useReorder();
  const desktop = useDesktop();
  useEffect(() => watchOrder(id), [id, watchOrder]);
  const current = load.data?.order;
  const tracked = current && LIVE.includes(current.orderStatus);

  return (
    <>
      {!(desktop && current) && <TopBar back="/orders" title={tracked ? t("متابعة الطلب", "Live Order Tracking") : t("تفاصيل الطلب", "Order Details")} />}
      <State load={load}>
        {({ order, tracking }) => {
          const going = LIVE.includes(order.orderStatus);
          if (desktop) return going && order.orderStatus !== "cancelled" ? <Tracking id={id} /> : <Receipt id={id} />;
          const position = live.location?.orderId === id ? live.location : tracking?.driverLocation;
          const driver = going ? tracking?.driver : null;
          const mapped = going && order.fulfillment === "delivery";
          return (
            <div className={mapped ? "md:grid md:grid-cols-2 md:items-start md:px-gutter" : "md:max-w-2xl md:mx-auto"}>
              {mapped && (
                <MapView className="h-64 md:h-[520px] md:rounded-xl md:shadow-sm md:sticky md:top-20 lg:top-24" point={position ?? order.deliveryAddress?.location ?? order.branch.address.location}>
                  <span className="absolute top-space-sm start-gutter"><StatusPill status={order.orderStatus} /></span>
                </MapView>
              )}
              <div className={cx("px-gutter py-space-md flex flex-col gap-space-md", mapped && "relative -mt-5 bg-surface rounded-t-[24px] shadow-[0_-8px_30px_rgba(0,0,0,0.08)] md:mt-0 md:rounded-none md:shadow-none md:py-0 min-w-0")}>
                <div className="flex items-start justify-between gap-space-sm">
                  <div className="min-w-0">
                    <span className="font-label-sm text-label-sm tracking-widest text-on-surface-variant uppercase">{t("طلب", "Order")} <OrderNo order={order} /></span>
                    <h2 className="font-headline-lg text-headline-lg">{going ? <>{t("هيوصل", "Arrives")} {new Date(order.estimatedDeliveryAt).toDateString() === new Date().toDateString() ? time(order.estimatedDeliveryAt) : date(order.estimatedDeliveryAt)}</> : L(order.restaurant)}</h2>
                    <p className="text-on-surface-variant">{going ? `${L(order.restaurant)} · ${L(order.branch)}` : `${L(order.branch)} · ${date(order.placedAt)}`}</p>
                  </div>
                  {!going && <StatusPill status={order.orderStatus} />}
                </div>
                {order.orderStatus === "cancelled" ? (
                  <Banner tone="error" icon="cancel">{t("الطلب اتلغى", "Cancelled")}{order.cancellation?.reason ? `: ${order.cancellation.reason}` : ""}</Banner>
                ) : <Timeline order={order} />}
                {driver && (
                  <div className="card p-space-sm flex items-center gap-space-sm">
                    <span className="size-12 rounded-full bg-primary-fixed text-primary flex items-center justify-center"><Icon name="sports_motorsports" className="text-[26px]" /></span>
                    <div className="flex-1 min-w-0">
                      <p className="font-headline-md text-headline-md truncate"><bdi>{driver.name}</bdi></p>
                      <p className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1">
                        {driver.rating?.count > 0 && <><StarIcon state={"full"} className="text-[14px] text-secondary" />{driver.rating.average.toFixed(1)} · </>}{vehicleLabel(t, driver.vehicle)}
                      </p>
                    </div>
                    {position && <a className="size-11 rounded-full bg-surface-container flex items-center justify-center" href={mapsLink({ location: position })} target="_blank" rel="noreferrer" aria-label={t("مكان السواق على الخريطة", "Driver on the map")}><Icon name="my_location" className="text-primary" /></a>}
                    {driver.phone && <a className="size-11 rounded-full bg-primary text-on-primary flex items-center justify-center" href={`tel:${driver.phone}`} aria-label={t("اتصل بالسواق", "Call driver")}><Icon name="call" /></a>}
                  </div>
                )}
                <div className="card p-space-md flex flex-col gap-space-xs">
                  <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider"><Icon name={order.deliveryAddress ? "location_on" : "storefront"} className="text-primary text-[16px]" />{order.deliveryAddress ? t("التوصيل إلى", "Destination") : t("استلام من الفرع", "Pickup from")}</span>
                  <p className="font-label-lg text-label-lg"><Address value={order.deliveryAddress ?? order.branch.address} /></p>
                  <div className="pt-space-xs border-t border-surface-container flex justify-between gap-2 font-body-sm text-body-sm">
                    <span className="flex items-center gap-1"><Icon name={order.paymentMethod === "cash" ? "local_atm" : "credit_card"} className="text-tertiary text-[16px]" />{order.paymentMethod === "cash" ? t("كاش", "Cash") : t("فيزا", "Card")}</span>
                    {order.cashToCollect > 0 && going && <span className="font-label-md text-label-md">{t("تدفع كاش", "Cash due")}: <bdi>{money(order.cashToCollect)}</bdi></span>}
                    {order.paymentStatus === "paid" && <Pill tone="ok" icon="check_circle">{t("مدفوع", "Paid")}</Pill>}
                  </div>
                </div>
                <OrderLines items={order.items} />
                <Totals order={order} />
                {/* تقييمي، وتقييم المطعم والسواق ليّا بعد ما أقيّم */}
                {order.orderStatus === "delivered" && (
                  <OrderRating orderId={order._id} selfTarget="customer" targets={[
                    { key: "restaurant", label: ["المطعم", "Restaurant"] },
                    ...(order.delivery ? [{ key: "driver", label: ["السواق", "Driver"] }] : []),
                  ]} />
                )}
                {(
                  <div className="grid grid-cols-2 gap-space-xs">
                    <Link to={`/orders/${id}/receipt`} className={buttonClass("tonal", "md")}><Icon name="receipt_long" className="text-[18px]" />{t("الإيصال", "Receipt")}</Link>
                    {order.canEdit && <Link to={`/orders/${id}/edit`} className={buttonClass("tonal", "md")}><Icon name="edit" className="text-[18px]" />{t("غيّر الطلب", "Change order")}</Link>}
                    {driver && <Link to={`/orders/${id}/chat`} className={buttonClass("tonal", "md")}><Icon name="chat" className="text-[18px]" />{t("كلّم المندوب", "Chat with driver")}</Link>}
                    {order.orderStatus === "delivered" && <Link to={`/orders/${id}/tip`} className={buttonClass("tonal", "md")}><Icon name="volunteer_activism" className="text-[18px]" />{t("بقشيش للمندوب", "Tip driver")}</Link>}
                    {order.canReport && <Link to={`/orders/${id}/report`} className={buttonClass("tonal", "md")}><Icon name="report" className="text-[18px]" />{t("بلّغ عن مشكلة", "Report a problem")}</Link>}
                  </div>
                )}
                <a href={`tel:${order.branch.phone}`} className={buttonClass("secondary", "md", "w-full")}><Icon name="call" className="text-primary" />{t("اتصل بالفرع", "Call branch")}</a>
                {order.canCancel && (
                  <Button kind="destructive" icon="cancel" busy={busy} onClick={() => run(async () => {
                    if (!window.confirm(t("تلغي الطلب؟", "Cancel this order?"))) return;
                    await api.orders.cancel(id);
                    await load.reload();
                  })}>{t("إلغاء الطلب", "Cancel order")}</Button>
                )}
                {!going && <Button icon="replay" busy={reordering} onClick={() => reorder(id)}>{t("اطلب تاني", "Reorder")}</Button>}
              </div>
            </div>
          );
        }}
      </State>
    </>
  );
}

const WORDS = [null, ["وحش", "Poor"], ["مقبول", "Fair"], ["كويس", "Good"], ["حلو جداً", "Great"], ["ممتاز", "Excellent!"]];
function Stars({ value, onChange, label }) {
  const { t } = useApp();
  return (
    <div className="flex flex-col items-center gap-space-2xs">
      <span className="font-label-md text-label-md">{label}</span>
      <div className="flex" dir="ltr">
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} className="size-12 flex items-center justify-center" onClick={() => onChange(n)} aria-label={`${n}`} aria-pressed={value === n}>
            <StarIcon state={n <= value ? "full" : "empty"} className="size-[32px] text-[#c98a12]" />
          </button>
        ))}
      </div>
      <span className="h-4 font-label-sm text-label-sm text-primary">{value ? t(...WORDS[value]) : ""}</span>
    </div>
  );
}

function Rating({ order, onDone }) {
  const { t, L, notify } = useApp();
  const [restaurant, setRestaurant] = useState(0);
  const [driver, setDriver] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, run] = useAction();
  return (
    <div className="card p-space-md flex flex-col gap-space-sm">
      <h2 className="font-headline-lg text-headline-lg">{t("قيم طلبك", "Rate your order")}</h2>
      <div className="rounded-xl bg-surface-container-low p-space-sm"><Stars value={restaurant} onChange={setRestaurant} label={L(order.restaurant)} /></div>
      {order.delivery && <div className="rounded-xl bg-surface-container-low p-space-sm"><Stars value={driver} onChange={setDriver} label={`${t("التوصيل", "Delivery")} · ${order.delivery.driverName}`} /></div>}
      <textarea className={cx(INPUT, "h-20 p-space-sm resize-none")} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder={t("اكتب تعليقك (اختياري)", "Your comment (optional)")} />
      <Button busy={busy} disabled={!restaurant} onClick={() => run(async () => {
        await api.orders.rate(order._id, { restaurant, ...(driver ? { driver } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}) });
        notify(t("شكراً لتقييمك", "Thanks!"));
        await onDone();
      })}>{t("إرسال التقييم", "Submit review")}</Button>
    </div>
  );
}
