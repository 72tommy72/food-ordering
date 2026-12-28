/* C10 My Orders - Desktop */
import { useState } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { Address, Button, Empty, Icon, Link, MapView, OrderNo, Pill, STATUS, State, StatusPill, Thumb, buttonClass, cx, vehicleLabel } from "../../../components/ui.jsx";
import { Pager } from "../Browse.jsx";
import { stepsFor, useReorder } from "../Orders.jsx";
import { StarIcon } from "../../../components/icons.jsx";

const STEP_LABEL = { pending: ["اتبعت", "Placed"], processing: ["بيتحضر", "Preparing"], ready: ["جاهز", "Ready"], out_for_delivery: ["في الطريق", "On the way"], delivered: ["اتسلم", "Delivered"] };

function Summary({ o }) {
  const { t, L } = useApp();
  const count = o.items.reduce((n, l) => n + l.quantity, 0);
  return <>{count} {t("صنف", count === 1 ? "item" : "items")} · {o.items.map((l) => `${l.quantity}× ${L(l)}`).join(t("، ", ", "))}</>;
}

function Tracker({ order }) {
  const { t, time } = useApp();
  const steps = stepsFor(order);
  const at = Math.max(0, steps.indexOf(order.orderStatus));
  const edge = 50 / steps.length;
  return (
    <ol className="relative flex">
      <span className="absolute top-3 h-1 bg-surface-container-high" style={{ insetInline: `${edge}%` }}>
        <span className="block h-full bg-primary rounded-full" style={{ width: `${(at / (steps.length - 1)) * 100}%` }} />
      </span>
      {steps.map((s, i) => {
        const done = i < at;
        const now = i === at;
        const stamp = order.timeline.find((x) => x.status === s)?.at;
        return (
          <li key={s} aria-current={now ? "step" : undefined} className="relative z-10 flex-1 flex flex-col items-center text-center">
            <span className={cx("size-7 rounded-full flex items-center justify-center", done || now ? "bg-primary text-on-primary" : "bg-surface-container-high text-on-surface-variant", now && "ring-4 ring-primary/20")}>
              <Icon name={done ? "check" : STATUS[s].icon} className="text-[16px]" />
            </span>
            <span className={cx("font-label-sm text-label-sm mt-space-xs", now ? "text-primary !font-bold" : !done && "text-on-surface-variant")}>{t(...STEP_LABEL[s])}</span>
            <span className="font-body-sm text-body-sm text-on-surface-variant">{stamp ? time(stamp) : s === "delivered" && order.estimatedDeliveryAt ? `~${time(order.estimatedDeliveryAt)}` : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ActiveCard({ o }) {
  const { t, L, money, date, live } = useApp();
  const track = useLoad(() => api.orders.tracking(o._id).catch(() => null), [o._id], { refreshKey: live.tick, poll: 20000 });
  const tracking = track.data?.tracking;
  const driver = tracking?.driver;
  const position = live.location?.orderId === o._id ? live.location : tracking?.driverLocation;
  const delivery = o.fulfillment === "delivery";
  const action = "h-10 px-space-md rounded-lg bg-surface-container-low hover:bg-surface-container-high font-label-md text-label-md flex items-center gap-space-xs";
  return (
    <article className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg grid grid-cols-12 gap-space-xl items-stretch">
      <div className="col-span-7 flex flex-col gap-space-md min-w-0">
        <div className="flex items-start justify-between gap-space-sm">
          <div className="flex items-center flex-wrap gap-space-xs">
            <span className="px-space-xs py-1 rounded bg-surface-container-high font-label-sm text-label-sm tracking-wider"><OrderNo order={o} /></span>
            <StatusPill status={o.orderStatus} />
            {o.estimatedDeliveryAt && <span className="font-label-sm text-label-sm text-primary">{t("المتوقع", "Est.")} {date(o.estimatedDeliveryAt)}</span>}
          </div>
          <div className="text-end shrink-0">
            <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("الإجمالي", "Total")}</span>
            <div className="font-tabular-num-lg text-tabular-num-lg text-primary"><bdi>{money(o.totalPrice, true)}</bdi></div>
          </div>
        </div>
        <div className="flex items-start gap-space-md">
          <Thumb src={o.items[0]?.image} className="size-16" />
          <div className="min-w-0">
            <h3 className="flex items-center gap-space-xs font-headline-md text-headline-md !font-bold">{L(o.restaurant)}<span className="px-space-2xs py-0.5 rounded bg-surface-container text-on-surface-variant font-label-sm text-label-sm">{L(o.branch)}</span></h3>
            <p className="font-medium mt-1 line-clamp-2"><Summary o={o} /></p>
            <p className="flex items-center gap-1 mt-0.5 font-body-sm text-body-sm text-on-surface-variant">
              <Icon name={o.paymentMethod === "cash" ? "payments" : "credit_card"} className="text-[14px]" />{o.paymentMethod === "cash" ? t("كاش", "Cash") : t("كارت", "Card")}{o.walletApplied > 0 && ` + ${t("المحفظة", "Wallet")}`}
            </p>
          </div>
        </div>
        <Tracker order={o} />
        <div className="flex items-center gap-space-xs px-space-md py-space-xs rounded-lg bg-surface-container-low font-body-sm text-body-sm">
          <Icon name={delivery ? "near_me" : "storefront"} className="text-primary text-[18px]" />
          <span className="text-on-surface-variant">{delivery ? t("التوصيل إلى:", "Delivering to:") : t("استلام من:", "Pickup from:")}</span>
          <strong className="truncate"><Address value={o.deliveryAddress ?? o.branch.address} /></strong>
        </div>
        <div className="flex items-center gap-space-sm mt-auto">
          <Link to={`/orders/${o._id}`} className="h-10 px-space-lg rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-label-md flex items-center gap-space-xs shadow-sm">{t("تابع الطلب مباشر", "Track Live Order")}<Icon name="arrow_forward" className="text-[18px] rtl:-scale-x-100" /></Link>
          {o.branch.phone && <a href={`tel:${o.branch.phone}`} className={action}><Icon name="call" className="text-[18px]" />{t("اتصل بالفرع", "Call Branch")}</a>}
        </div>
      </div>
      <div className="col-span-5 flex flex-col gap-space-sm bg-surface-container-low rounded-xl p-space-md">
        <span className="flex items-center gap-1.5 font-label-sm text-label-sm uppercase tracking-wider"><Icon name="route" className="text-primary text-[18px]" />{delivery ? t("متابعة التوصيل", "Live Dispatch") : t("مكان الفرع", "Pickup Point")}</span>
        <MapView point={position ?? o.deliveryAddress?.location ?? o.branch.address?.location} className="flex-1 min-h-44 rounded-lg" />
        {driver ? (
          <div className="p-space-sm rounded-lg bg-surface-container-lowest flex items-center justify-between gap-space-sm shadow-sm">
            <div className="flex items-center gap-space-sm min-w-0">
              <span className="size-11 rounded-full bg-primary-fixed text-primary flex items-center justify-center shrink-0"><Icon name="sports_motorsports" className="text-[24px]" /></span>
              <div className="min-w-0">
                <p className="flex items-center gap-1 font-label-md text-label-md !font-bold"><bdi className="truncate">{driver.name}</bdi>{driver.rating?.count > 0 && <span className="flex items-center text-primary text-[12px]"><StarIcon state={"full"} className="text-[13px]" />{driver.rating.average.toFixed(1)}</span>}</p>
                <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{vehicleLabel(t, driver.vehicle)}</p>
              </div>
            </div>
            {driver.phone && <a href={`tel:${driver.phone}`} aria-label={t("اتصل بالسواق", "Call courier")} className="size-9 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0"><Icon name="call" className="text-[18px]" /></a>}
          </div>
        ) : delivery && <p className="font-body-sm text-body-sm text-on-surface-variant">{t("السواق هيظهر هنا أول ما يتعين", "Your courier appears here once assigned")}</p>}
      </div>
    </article>
  );
}

function PastCard({ o }) {
  const { t, L, money, date } = useApp();
  const [busy, reorder] = useReorder();
  const cancelled = o.orderStatus === "cancelled";
  // A receipt that was given back reads as refunded in the list too, not only on the page.
  const refunded = [...(o.partialRefunds ?? []), ...(o.refund ? [o.refund] : [])]
    .filter((r) => r.status === "succeeded")
    .reduce((n, r) => n + r.amount, 0);
  const refundState = o.paymentStatus === "refunded" || (refunded > 0 && refunded >= o.totalPrice)
    ? t("مسترد بالكامل", "Refunded")
    : refunded > 0
      ? t("مسترد جزئيًا", "Partly refunded")
      : null;
  const owed = !cancelled && o.paymentStatus !== "paid" && !refundState;
  const soft = "h-9 px-space-md rounded-lg bg-surface-container-low hover:bg-surface-container-high font-label-md text-label-md flex items-center gap-space-2xs";
  return (
    <article className="bg-surface-container-lowest rounded-xl shadow-sm hover:shadow-md transition-shadow p-space-lg flex items-center justify-between gap-space-lg">
      <div className="flex items-start gap-space-md flex-1 min-w-0">
        <Thumb src={o.items[0]?.image} className={cx("size-14", cancelled && "grayscale")} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-space-xs mb-1">
            <h3 className="font-headline-md text-headline-md !font-bold">{L(o.restaurant)}</h3>
            <span className="font-body-sm text-body-sm text-on-surface-variant">· {L(o.branch)}</span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high font-label-sm text-label-sm text-on-surface-variant"><OrderNo order={o} /></span>
            <StatusPill status={o.orderStatus} />
            {refundState && <Pill tone="bad" icon="undo">{refundState}</Pill>}
            {owed && <Pill icon={o.paymentMethod === "cash" ? "payments" : "schedule"}>{o.paymentMethod === "cash" ? t("كاش عند التسليم", "Cash on delivery") : t("في انتظار الدفع", "Awaiting payment")}</Pill>}
          </div>
          <p className={cx("truncate", cancelled && "line-through text-on-surface-variant")}><Summary o={o} /></p>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            {date(o.placedAt)} · {o.paymentMethod === "cash" ? t("كاش", "Cash") : t("كارت", "Card")}
            {cancelled && o.cancellation?.reason && <span className="text-error"> · {o.cancellation.reason}</span>}
          </p>
        </div>
      </div>
      <div className="flex flex-col items-end gap-space-sm shrink-0">
        <bdi className={cx("font-tabular-num-lg text-tabular-num-lg", cancelled && "line-through text-on-surface-variant")}>{money(o.totalPrice, true)}</bdi>
        <div className="flex items-center gap-space-xs">
          <Link to={`/orders/${o._id}`} className={soft}>{t("الإيصال", "View Receipt")}</Link>
          {o.canRate && <Link to={`/orders/${o._id}`} className={soft}><Icon name="star" className="text-[18px] text-primary" />{t("قيم الطلب", "Rate Order")}</Link>}
          <Button size="md" icon="replay" busy={busy} onClick={() => reorder(o._id)} className="!min-h-9 !h-9 !py-0">{t("اطلب تاني", "Reorder")}</Button>
        </div>
      </div>
    </article>
  );
}

export default function OrdersDesktop() {
  const { t, live } = useApp();
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const active = useLoad(() => api.orders.list({ scope: "active", limit: 20 }), [], { refreshKey: live.tick, poll: 30000 });
  const past = useLoad(() => api.orders.list({ scope: "past", page }), [page], { refreshKey: live.tick });
  const a = active.data?.pagination.total;
  const p = past.data?.pagination.total;
  const none = a === 0 && p === 0;
  const tabs = [["all", t("كل الطلبات", "All Orders"), a !== undefined && p !== undefined ? a + p : undefined], ["active", t("الحالية", "Active"), a], ["past", t("السابقة", "Past"), p]];
  const empty = (
    <div className="bg-surface-container-lowest rounded-xl shadow-sm">
      <Empty icon="receipt_long" title={t("مفيش طلبات لسه", "No orders yet")} text={t("لما تطلب هتلاقي طلباتك هنا.", "Your orders will show up here once you place one.")}>
        <Link to="/" className={buttonClass("primary", "lg")}><Icon name="restaurant" />{t("تصفح المطاعم", "Browse Restaurants")}</Link>
      </Empty>
    </div>
  );
  return (
    <div className="page-container py-space-xl flex flex-col">
      <div className="flex items-end justify-between gap-space-md mb-space-2xl">
        <div>
          <p className="flex items-center gap-space-xs mb-space-2xs text-on-surface-variant font-label-sm text-label-sm tracking-wider uppercase"><span className="size-1.5 rounded-full bg-primary" />{t("سجل الطلبات والمتابعة", "Order History & Tracking")}</p>
          <h1 className="font-headline-xl text-headline-xl !font-bold tracking-tight">{t("طلباتي", "My Orders")}</h1>
          <p className="text-on-surface-variant mt-space-2xs">{t("تابع طلباتك، شوف الإيصالات، واطلب تاني.", "Track live deliveries, view receipts, and reorder your favourites.")}</p>
        </div>
        <div className="inline-flex p-1 rounded-lg bg-surface-container-high">
          {tabs.map(([value, label, count]) => (
            <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)} className={cx("px-space-md py-1.5 rounded-lg font-label-md text-label-md", tab === value ? "bg-surface-container-lowest text-primary shadow-sm" : "text-on-surface-variant hover:text-on-surface")}>{label}{count !== undefined && ` (${count})`}</button>
          ))}
        </div>
      </div>
      {none ? empty : (
        <>
          {tab !== "past" && (
            <State load={active} isEmpty={(d) => !d.orders.length} empty={tab === "active" ? empty : null}>
              {(d) => (
                <section className="flex flex-col gap-space-md mb-space-2xl">
                  <div className="flex items-center gap-space-xs">
                    <span className="size-2.5 rounded-full bg-primary animate-pulse" />
                    <h2 className="font-headline-md text-headline-md !font-bold">{t("الطلبات الحالية", d.orders.length === 1 ? "Active Order" : "Active Orders")}</h2>
                    <span className="px-space-xs py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm uppercase">{d.pagination.total} {t("شغال", "in progress")}</span>
                  </div>
                  {d.orders.map((o) => <ActiveCard key={o._id} o={o} />)}
                </section>
              )}
            </State>
          )}
          {tab !== "active" && (
            <State load={past} isEmpty={(d) => !d.orders.length} empty={tab === "past" ? empty : null}>
              {(d) => (
                <section className="flex flex-col gap-space-md">
                  <div>
                    <h2 className="font-headline-md text-headline-md !font-bold">{t("الطلبات السابقة", "Past Orders")}</h2>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">{t(`${d.pagination.total} طلب`, `${d.pagination.total} past ${d.pagination.total === 1 ? "order" : "orders"}`)}</p>
                  </div>
                  {d.orders.map((o) => <PastCard key={o._id} o={o} />)}
                  <Pager meta={d.pagination} onPage={setPage} />
                </section>
              )}
            </State>
          )}
        </>
      )}
    </div>
  );
}
