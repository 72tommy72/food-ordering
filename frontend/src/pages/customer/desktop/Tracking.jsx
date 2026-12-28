/* C09 Live order tracking (desktop). */
import { useEffect } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { Address, Icon, Link, MapView, OrderNo, STATUS, State, StatusPill, buttonClass, cx, vehicleLabel, zoneLabel } from "../../../components/ui.jsx";
import { stepsFor } from "../Orders.jsx";
import { StarIcon } from "../../../components/icons.jsx";

const LABEL = { pending: ["اتأكد الطلب", "Confirmed"], processing: ["بيتحضّر", "Preparing"], ready: ["جاهز للاستلام", "Ready"], out_for_delivery: ["في الطريق", "On the Way"], delivered: ["تم التسليم", "Delivered"] };

const km = (a, b) => {
  if (!a || !b) return null;
  const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};

export default function Tracking({ id }) {
  const { t, L, money, time, live, watchOrder, notify } = useApp();
  const load = useLoad(async () => {
    const [{ order }, track] = await Promise.all([api.orders.one(id), api.orders.tracking(id).catch(() => null)]);
    return { order, tracking: track?.tracking ?? null };
  }, [id], { refreshKey: live.tick, poll: 15000 });
  useEffect(() => watchOrder(id), [id, watchOrder]);

  const share = async () => {
    const url = `${window.location.origin}/orders/${id}`;
    try {
      if (navigator.share) await navigator.share({ title: "Paprika", url });
      else { await navigator.clipboard.writeText(url); notify(t("اتنسخ اللينك", "Link copied")); }
    } catch { /* user dismissed the share sheet */ }
  };

  return (
    <State load={load}>
      {({ order: o, tracking }) => {
        const steps = stepsFor(o);
        const at = steps.indexOf(o.orderStatus);
        const driver = tracking?.driver;
        const position = live.location?.orderId === id ? live.location : tracking?.driverLocation;
        const dest = o.deliveryAddress?.location;
        const origin = o.branch.address.location;
        const pickup = o.fulfillment === "pickup";
        const left = km(position ?? origin, pickup ? origin : dest);
        const eta = o.estimatedDeliveryAt ? Math.max(0, Math.round((new Date(o.estimatedDeliveryAt) - Date.now()) / 60000)) : null;
        const here = o.orderStatus === "out_for_delivery";
        return (
          <div className="page-container py-space-lg flex flex-col gap-space-md">
            <header className="flex items-end justify-between gap-space-md flex-wrap">
              <div>
                <p className="flex items-center gap-space-xs font-label-md text-on-surface-variant"><span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-fixed text-primary font-label-sm uppercase"><span className="size-1.5 rounded-full bg-primary animate-pulse" />{t("تتبع مباشر", "Live Tracking")}</span><span>·</span><span>{t("طلب", "Order")} <OrderNo order={o} /></span></p>
                <h1 className="font-headline-xl text-headline-xl mt-space-xs">{here ? t(`في الطريق من ${L(o.restaurant)}`, `On the way from ${L(o.restaurant)}`) : <>{t(STATUS[o.orderStatus].ar, STATUS[o.orderStatus].en)} · {L(o.restaurant)}</>}</h1>
              </div>
              <div className="flex gap-space-xs">
                <Link to="/help" className={buttonClass("tonal", "md")}><Icon name="support_agent" className="text-[18px]" />{t("مساعدة", "Help")}</Link>
                <button type="button" onClick={share} className={buttonClass("secondary", "md")}><Icon name="share" className="text-[18px]" />{t("شارك اللينك", "Share Link")}</button>
              </div>
            </header>

            <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[minmax(0,1fr)_400px] items-start">
              <MapView className="h-[640px] rounded-2xl shadow-sm" point={position ?? dest ?? origin}>
                <div className="absolute top-space-md start-space-md flex items-center gap-space-sm rounded-xl bg-surface-container-lowest/95 backdrop-blur px-space-sm py-space-xs shadow-md">
                  <span className="size-10 rounded-full bg-primary text-on-primary flex items-center justify-center"><Icon name="two_wheeler" /></span>
                  <div><p className="font-label-sm uppercase text-on-surface-variant">{t("الوصول المتوقع", "Estimated Arrival")}</p><p className="font-label-lg text-label-lg">{eta != null ? (eta > 0 ? t(`هيوصل خلال ${eta} دقيقة`, `Arriving in ${Math.max(1, eta - 2)}–${eta + 1} mins`) : t("قرب يوصل", "Arriving now")) : "—"}</p></div>
                </div>
                <div className="absolute bottom-space-md start-space-md flex flex-col gap-space-xs items-start">
                  <span className="flex items-center gap-1 rounded-full bg-surface-container-lowest/95 px-3 py-1.5 shadow font-label-md"><Icon name="storefront" fill className="text-primary text-[18px]" />{L(o.branch)}</span>
                  {!pickup && o.deliveryAddress && <span className="flex items-center gap-1 rounded-full bg-surface-container-lowest/95 px-3 py-1.5 shadow font-label-md"><Icon name="home" fill className="text-tertiary text-[18px]" /><Address value={{ line1: o.deliveryAddress.line1, building: o.deliveryAddress.building }} /></span>}
                  {left != null && <span className="flex items-center gap-1 rounded-full bg-inverse-surface text-inverse-on-surface px-3 py-1.5 shadow font-label-md"><Icon name="route" className="text-[18px]" />{zoneLabel(o.deliveryAddress) ? `${zoneLabel(o.deliveryAddress)} · ` : ""}{left.toFixed(1)} {t("كم متبقي", "km remaining")}</span>}
                </div>
              </MapView>

              <div className="flex flex-col gap-space-md min-w-0">
                <section className="card p-space-md flex flex-col gap-space-sm">
                  <div className="flex items-center justify-between"><h2 className="font-headline-md text-headline-md">{t("حالة الطلب", "Order Status")}</h2><span className="font-label-sm text-tertiary uppercase">{t("تحديث مباشر", "Live Updates")}</span></div>
                  <ol className="flex flex-col">
                    {steps.map((s, i) => {
                      const done = i < at; const now = i === at;
                      const stamp = o.timeline.find((x) => x.status === s)?.at;
                      return (
                        <li key={s} className="flex gap-space-sm">
                          <span className="flex flex-col items-center"><span className={cx("size-8 rounded-full flex items-center justify-center shrink-0", done ? "bg-tertiary text-on-tertiary" : now ? "bg-primary text-on-primary ring-4 ring-primary-fixed" : "bg-surface-container-high text-on-surface-variant")}><Icon name={done ? "check" : STATUS[s].icon} className="text-[18px]" /></span>{i < steps.length - 1 && <span className={cx("w-0.5 flex-1 min-h-5", done ? "bg-tertiary" : "bg-surface-container-high")} />}</span>
                          <div className="flex-1 min-w-0 flex justify-between gap-2 pb-space-sm"><div><p className={cx("font-label-lg", now && "text-primary", !done && !now && "text-on-surface-variant")}>{t(...LABEL[s])}</p>{now && s === "out_for_delivery" && driver && <p className="font-body-sm text-on-surface-variant">{t(`${driver.name} رايح لحد عندك`, `${driver.name} is heading to you`)}</p>}</div><span className="font-body-sm text-on-surface-variant shrink-0">{stamp ? time(stamp) : s === "delivered" && o.estimatedDeliveryAt ? `${t("متوقع", "Est.")} ${time(o.estimatedDeliveryAt)}` : ""}</span></div>
                        </li>
                      );
                    })}
                  </ol>
                </section>

                {driver && (
                  <section className="card p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center gap-space-sm"><span className="size-14 rounded-full bg-primary text-on-primary flex items-center justify-center font-headline-md shrink-0">{driver.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                      <div className="min-w-0"><p className="flex items-center gap-space-xs"><span className="font-headline-md text-headline-md truncate">{driver.name}</span>{driver.rating?.count > 0 && <span className="flex items-center gap-0.5 px-1.5 rounded bg-surface-container font-label-sm">{driver.rating.average.toFixed(1)}<StarIcon state={"full"} className="text-[12px] text-secondary" /></span>}</p><p className="font-body-sm text-on-surface-variant truncate">{vehicleLabel(t, driver.vehicle) || t("مندوب Paprika", "Paprika courier")}</p></div></div>
                    <div className="grid grid-cols-2 gap-space-xs">{driver.phone ? <a href={`tel:${driver.phone}`} className={buttonClass("tonal", "md")}><Icon name="call" className="text-[18px]" />{t("اتصال", "Call")}</a> : <span />}<Link to={`/orders/${id}/chat`} className={buttonClass("tonal", "md")}><Icon name="chat" className="text-[18px]" />{t("شات", "Chat")}</Link></div>
                  </section>
                )}

                <section className="card p-space-md flex items-start gap-space-sm">
                  <span className="size-10 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0"><Icon name={pickup ? "storefront" : "location_on"} /></span>
                  <div className="min-w-0"><p className="font-label-sm uppercase text-on-surface-variant">{pickup ? t("استلام من", "Pick-up at") : t("عنوان التوصيل", "Delivery Destination")}</p><p className="font-label-lg"><Address value={o.deliveryAddress ?? o.branch.address} /></p>
                    {o.deliveryAddress?.notes && <p className="flex items-center gap-1 mt-1 font-body-sm text-on-surface-variant"><Icon name="sticky_note_2" className="text-[14px]" />{t("ملاحظة", "Note")}: “{o.deliveryAddress.notes}”</p>}</div>
                </section>

                <section className="card p-space-md flex flex-col gap-space-sm">
                  <div className="flex items-start justify-between gap-space-sm"><div><p className="font-label-sm uppercase text-on-surface-variant">{t("طلب", "Order")} <OrderNo order={o} /></p><h3 className="font-headline-md text-headline-md">{L(o.restaurant)}</h3></div><Link to={`/orders/${id}/receipt`} className="text-primary font-label-lg">{t("عرض الإيصال", "View Receipt")}</Link></div>
                  <ul className="flex flex-col gap-1 font-body-md">{o.items.map((l, i) => <li key={`${l.productId}-${i}`} className="flex justify-between gap-2"><span className="min-w-0 truncate">{l.quantity}× {L(l)}</span><bdi className="font-tabular-num-md">{money(l.lineTotal)}</bdi></li>)}</ul>
                  <div className="pt-space-xs border-t border-surface-container flex justify-between items-center"><span className="font-label-lg">{o.paymentStatus === "paid" ? t("إجمالي المدفوع", "Total Paid") : t("الإجمالي", "Total")}</span><bdi className="font-headline-md text-headline-md text-primary">{money(o.totalPrice)}</bdi></div>
                  {o.cashToCollect > 0 && <p className="font-label-md text-on-surface-variant">{t("تدفع كاش", "Cash due")}: <bdi>{money(o.cashToCollect)}</bdi></p>}
                  <div className="flex gap-space-xs flex-wrap">{o.canEdit && <Link to={`/orders/${id}/edit`} className={buttonClass("tonal", "sm")}>{t("غيّر الطلب", "Change order")}</Link>}<StatusPill status={o.orderStatus} /></div>
                </section>
              </div>
            </div>
          </div>
        );
      }}
    </State>
  );
}
