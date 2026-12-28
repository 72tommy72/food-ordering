/* C11 Order details & receipt (responsive). */
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { Address, Button, Icon, Link, MapView, OrderNo, STATUS, State, StatusPill, Thumb, buttonClass, cx, vehicleLabel, zoneLabel, streetLine } from "../../../components/ui.jsx";
import { TopBar } from "../../../components/Shell.jsx";
import { stepsFor, useReorder } from "../Orders.jsx";
import { StarIcon } from "../../../components/icons.jsx";
import { OrderRating } from "../../../components/OrderRating.jsx";

const STEP = { pending: ["اتبعت واتدفع", "Order Placed"], processing: ["المطبخ استلم وبيحضّر", "Kitchen Accepted"], ready: ["الطلب جاهز ومتغلّف", "Packed & Ready"], out_for_delivery: ["المندوب في الطريق", "Courier Dispatched"], delivered: ["تم التسليم", "Delivered"] };
const LIVE = ["pending", "processing", "ready", "out_for_delivery"];

export default function Receipt({ id }) {
  const { t, L, money, date, time, live } = useApp();
  const load = useLoad(async () => {
    const { order } = await api.orders.one(id);
    const [track, rest] = await Promise.all([
      api.orders.tracking(id).catch(() => null),
      api.catalog.restaurant(order.restaurant._id).catch(() => null),
    ]);
    return { order, tracking: track?.tracking ?? null, restaurant: rest?.restaurant ?? null };
  }, [id], { refreshKey: live.tick, poll: 30000 });
  const [reordering, reorder] = useReorder();

  return (
    <>
      <TopBar back={`/orders/${id}`} title={t("الإيصال", "Order Receipt")} end={null} quiet />
      <State load={load}>
        {({ order: o, tracking, restaurant }) => {
          const going = LIVE.includes(o.orderStatus);
          const steps = stepsFor(o);
          const at = steps.indexOf(o.orderStatus);
          const driver = going ? tracking?.driver : null;
          const pay = o.payment ?? { wallet: o.walletApplied ?? 0, card: Math.max(0, o.amountDue ?? 0), cash: 0 };
          const vat = o.receipt;
          const pickup = o.fulfillment === "pickup";
          // Money given back: a full refund and the administrator's partial ones together.
          const refunded = [...(o.partialRefunds ?? []), ...(o.refund ? [o.refund] : [])]
            .filter((r) => r.status === "succeeded")
            .reduce((n, r) => n + r.amount, 0);
          const afterTipPaid = o.afterTip?.status === "paid" ? o.afterTip.amount : 0;
          // What was actually collected: the wallet is taken at checkout, the card once it
          // is charged, cash when it is handed over - less whatever was refunded.
          const collectedCash = o.cashToCollect > 0 ? Math.max(0, pay.cash - o.cashToCollect) : pay.cash;
          const collected =
            pay.wallet + (o.paymentStatus === "paid" ? pay.card : 0) + collectedCash + afterTipPaid - refunded;
          // The receipt has to read differently for a paid order, one still owed, and one
          // given back in full or in part - not only in the small print.
          const state =
            o.paymentStatus === "refunded" || (refunded > 0 && collected <= 0)
              ? "refunded"
              : refunded > 0
                ? "partially_refunded"
                : o.paymentStatus === "paid"
                  ? "paid"
                  : "unpaid";
          const settled = state === "paid";
          const row = (label, value, cls = "") => <div className={cx("flex items-center justify-between gap-space-sm", cls)}><span>{label}</span><span className="font-tabular-num-md text-tabular-num-md"><bdi>{money(value)}</bdi></span></div>;
          return (
            <div className="page-container py-space-sm md:py-space-lg flex flex-col gap-space-md">
              <nav className="hidden md:flex items-center gap-1 font-label-md text-on-surface-variant no-print">
                <Link to="/orders" className="hover:text-primary">{t("طلباتي", "My Orders")}</Link><Icon name="chevron_right" className="text-[18px] rtl:-scale-x-100" />
                <Link to={`/orders/${id}`} className="hover:text-primary">{t("طلب", "Order")} <OrderNo order={o} /></Link><Icon name="chevron_right" className="text-[18px] rtl:-scale-x-100" />
                <span className="text-on-surface">{t("إيصال ضريبي", "Tax Receipt")}</span>
              </nav>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
                <div className="flex flex-col gap-space-md min-w-0">
                  <section className="card overflow-hidden">
                    <div className="h-1.5 bg-primary" />
                    <div className="p-space-lg flex flex-col gap-space-md">
                      <div className="flex items-start justify-between gap-space-md flex-wrap">
                        <div className="flex flex-col gap-space-xs min-w-0">
                          <p className="flex items-center gap-space-xs font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant"><span>{t("مستند رسمي", "Official Document")}</span><span className="size-1 rounded-full bg-outline" /><span className="text-tertiary">{t("متوافق مع الضرائب", "Tax Compliant")}</span></p>
                          <h1 className="font-headline-xl text-headline-xl">{t("تفاصيل الطلب والإيصال", "Order Details & Receipt")}</h1>
                          <p className="flex items-center gap-space-xs flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-surface-container-high font-label-md"><OrderNo order={o} /></span>
                            <StatusPill status={o.orderStatus} />
                            {state === "paid" && <span className="flex items-center gap-1 text-tertiary font-label-md"><Icon name="check_circle" fill className="text-[18px]" />{t("مدفوع ومسوّى", "Paid & Settled")}</span>}
                            {state === "partially_refunded" && <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed font-label-md"><Icon name="undo" className="text-[16px]" />{t("مسترد جزئيًا", "Partly refunded")}</span>}
                            {state === "refunded" && <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-label-md"><Icon name="undo" className="text-[16px]" />{t("مسترد بالكامل", "Refunded")}</span>}
                            {state === "unpaid" && <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-md"><Icon name="schedule" className="text-[16px]" />{o.paymentMethod === "cash" ? t("الدفع عند التسليم", "Cash on delivery") : t("في انتظار الدفع", "Awaiting payment")}</span>}
                          </p>
                        </div>
                        <Button icon="download" className="no-print" onClick={() => window.print()}>{t("تحميل الإيصال PDF", "Download PDF Tax Receipt")}</Button>
                      </div>
                      <dl className="grid grid-cols-2 md:grid-cols-4 gap-space-sm rounded-xl bg-surface-container-low p-space-sm">
                        {[[t("وقت الطلب", "Placed At"), `${date(o.placedAt)} · ${time(o.placedAt)}`], [pickup ? t("جاهز في", "Ready By") : t("الوصول المتوقع", "Est. Arrival"), o.orderStatus === "delivered" ? t("تم", "Delivered") : time(o.estimatedDeliveryAt)], [t("طريقة الاستلام", "Dining Format"), pickup ? t("استلام من الفرع", "Pickup") : t("توصيل", "Delivery")], [t("الرقم الضريبي", "Tax Registration"), vat?.taxRegistration ?? "—"]].map(([k, v]) => <div key={k} className="min-w-0"><dt className="font-label-sm text-label-sm uppercase text-on-surface-variant">{k}</dt><dd className="font-label-lg text-label-lg break-words"><bdi>{v}</bdi></dd></div>)}
                      </dl>
                    </div>
                  </section>

                  <section className="card overflow-hidden">
                    <div className="p-space-md border-b border-surface-container flex items-center justify-between"><h2 className="font-headline-md text-headline-md">{t("ملخص الأصناف", "Itemized Order Summary")}</h2><span className="font-label-sm text-on-surface-variant">{o.items.reduce((n, l) => n + l.quantity, 0)} {t("صنف", "items")}</span></div>
                    <ul className="divide-y divide-surface-container">
                      {o.items.map((l, i) => (
                        <li key={`${l.productId}-${i}`} className="p-space-md flex items-start justify-between gap-space-md">
                          <div className="flex gap-space-sm min-w-0">
                            <span className="relative shrink-0"><Thumb src={l.image} className="size-16 rounded-lg" /><span className="absolute -bottom-1 -end-1 px-1.5 rounded bg-inverse-surface text-inverse-on-surface font-label-sm">{l.quantity}×</span></span>
                            <div className="min-w-0">
                              <h3 className="font-label-lg text-label-lg">{L(l)}</h3>
                              {l.selections?.length > 0 && <p className="font-body-sm text-on-surface-variant">{l.selections.flatMap((s) => s.options.map((x) => L(x))).join(" · ")}</p>}
                              {l.note && <p className="inline-flex items-center gap-1 mt-1 font-body-sm text-on-surface-variant"><Icon name="sticky_note_2" className="text-[14px]" />{l.note}</p>}
                            </div>
                          </div>
                          <div className="text-end shrink-0"><bdi className="font-tabular-num-md text-tabular-num-md block">{money(l.lineTotal)}</bdi>{l.quantity > 1 && <span className="font-label-sm text-on-surface-variant">{money(l.unitPrice)} {t("للواحد", "each")}</span>}</div>
                        </li>
                      ))}
                    </ul>
                    <div className="p-space-md bg-surface-container-low flex flex-col gap-space-xs font-body-md">
                      <p className="flex items-center gap-1 font-body-sm text-on-surface-variant"><Icon name="eco" className="text-[16px] text-tertiary" />{o.cutlery === false ? t("من غير مناديل وأدوات أكل", "No napkins or cutlery") : t("مناديل وأدوات أكل مرفقة", "Napkins & wooden cutlery included")}</p>
                      {row(t("إجمالي المنتجات", "Items Subtotal"), o.totalBefore)}
                      {o.discount > 0 && row(<span className="flex items-center gap-1 text-tertiary"><Icon name="sell" className="text-[16px]" />{t("خصم", "Voucher Promo")}{o.coupon ? ` (${o.coupon.code})` : ""}</span>, -o.discount, "text-tertiary")}
                      {!pickup && row(`${t("رسوم التوصيل", "Delivery Fee")}${zoneLabel(o.deliveryAddress) ? ` (${zoneLabel(o.deliveryAddress)})` : ""}`, o.deliveryFee)}
                      {o.tip > 0 && row(<span className="flex items-center gap-1">{t("إكرامية المندوب", "Courier Support Tip")}<Icon name="volunteer_activism" className="text-[16px] text-primary" /></span>, o.tip)}
                      <div className="mt-space-xs pt-space-sm border-t border-outline-variant flex items-end justify-between gap-space-sm">
                        <div><p className="font-headline-md text-headline-md">{settled ? t("إجمالي المدفوع", "Total Paid") : t("إجمالي الطلب", "Order Total")}</p>{vat && <p className="font-label-sm text-on-surface-variant">{t(`شامل ضريبة قيمة مضافة ${Math.round(vat.vatRate * 100)}% (${money(vat.vatAmount)})`, `Inclusive of ${Math.round(vat.vatRate * 100)}% Statutory VAT (${money(vat.vatAmount)})`)}</p>}</div>
                        <div className="text-end"><bdi className="font-headline-xl text-headline-xl text-primary block">{money(o.totalPrice)}</bdi>{settled && <span className="font-label-sm text-tertiary">{t("تم التحصيل بالكامل", "Full Settlement Verified")}</span>}{state === "refunded" && <span className="font-label-sm text-error">{t("تم رد المبلغ", "Refunded in full")}</span>}{state === "unpaid" && <span className="font-label-sm text-on-surface-variant">{t("لم يُحصّل بعد", "Not collected yet")}</span>}</div>
                      </div>
                    </div>
                  </section>

                  <section className="grid gap-space-sm no-print">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-xs">
                      {o.orderStatus === "delivered" && <Link to={`/orders/${id}/tip`} className={buttonClass("tonal", "md")}><Icon name="volunteer_activism" className="text-[18px]" />{t("إكرامية للمندوب", "Tip your driver")}</Link>}
                      {o.canRate && <Link to={`/orders/${id}/rate`} className={buttonClass("tonal", "md")}><Icon name="hotel_class" className="text-[18px]" />{t("قيّم الطلب", "Rate Order")}</Link>}
                      <Button kind="tonal" icon="replay" busy={reordering} onClick={() => reorder(id)}>{t("اطلب تاني", "Reorder Items")}</Button>
                    </div>
                    <div className="flex items-center justify-between gap-space-sm flex-wrap">
                      {o.canReport ? <Link to={`/orders/${id}/report`} className="flex items-center gap-1 text-primary font-label-lg"><Icon name="flag" className="text-[18px]" />{t("بلّغ عن مشكلة في الطلب", "Report an issue with this order")}</Link> : <span />}
                      <Link to="/help" className="flex items-center gap-1 text-on-surface-variant font-label-md"><Icon name="support_agent" className="text-[18px]" />{t("الدعم متاح ٢٤/٧", "24/7 Priority Concierge Available")}</Link>
                    </div>
                  </section>
                </div>

                <aside className="flex flex-col gap-space-md min-w-0 lg:sticky lg:top-28">
                  <section className="card p-space-md flex flex-col gap-space-md">
                    <div className="flex items-center justify-between"><h2 className="font-headline-md text-headline-md">{t("رحلة الطلب", "Order Journey")}</h2>{going && <Link to={`/orders/${id}`} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-fixed text-primary font-label-sm"><span className="size-1.5 rounded-full bg-primary animate-pulse" />{t("تتبع مباشر", "Live Tracking")}</Link>}</div>
                    {o.orderStatus === "cancelled" ? <p className="flex items-center gap-space-xs text-error font-label-lg"><Icon name="cancel" />{t("الطلب اتلغى", "Cancelled")}{o.cancellation?.reason ? `: ${o.cancellation.reason}` : ""}</p> : (
                      <ol className="flex flex-col">
                        {steps.map((s, i) => {
                          const stamp = o.timeline.find((x) => x.status === s)?.at;
                          const done = i < at || o.orderStatus === "delivered";
                          const now = i === at && o.orderStatus !== "delivered";
                          return (
                            <li key={s} className="flex gap-space-sm">
                              <span className="flex flex-col items-center"><span className={cx("size-8 rounded-full flex items-center justify-center shrink-0", done ? "bg-tertiary text-on-tertiary" : now ? "bg-primary text-on-primary ring-4 ring-primary-fixed" : "bg-surface-container-high text-on-surface-variant")}><Icon name={done ? "check" : STATUS[s].icon} className="text-[18px]" /></span>{i < steps.length - 1 && <span className={cx("w-0.5 flex-1 min-h-6", done ? "bg-tertiary" : "bg-surface-container-high")} />}</span>
                              <div className="pb-space-sm min-w-0 flex-1"><p className="flex justify-between gap-2 font-label-lg"><span className={cx(!done && !now && "text-on-surface-variant")}>{t(...STEP[s])}</span><span className="font-body-sm text-on-surface-variant">{stamp ? time(stamp) : ""}</span></p>
                                {s === "pending" && settled && <p className="font-body-sm text-on-surface-variant">{[pay.wallet > 0 && t("المحفظة", "Wallet"), pay.card > 0 && t("كارت", "Card"), pay.cash > 0 && t("كاش", "Cash")].filter(Boolean).join(" + ")}</p>}
                                {now && s === "out_for_delivery" && <p className="flex items-center gap-1 font-body-sm text-primary"><Icon name="navigation" className="text-[16px]" />{t("وقت الوصول المتوقع", "Estimated arrival")}: {time(o.estimatedDeliveryAt)}</p>}
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                    {going && !pickup && <MapView className="h-40 rounded-lg" point={tracking?.driverLocation ?? o.deliveryAddress?.location ?? o.branch.address.location} />}
                  </section>

                  <section className="card p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between"><span className="font-label-sm uppercase text-on-surface-variant">{t("المطعم", "Culinary Partner")}</span>{restaurant?.rating?.count > 0 && <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm"><Icon name="verified" className="text-[14px]" />{t("شريك مميز", "Premier Partner")}</span>}</div>
                    <div className="flex items-center gap-space-sm"><span className="size-12 rounded-xl bg-primary-fixed text-primary flex items-center justify-center"><Icon name="lunch_dining" /></span>
                      <div className="min-w-0"><h3 className="font-headline-md text-headline-md truncate">{L(o.restaurant)}</h3><p className="font-body-sm text-on-surface-variant truncate">{L(o.branch)} • {streetLine(o.branch.address)}</p>
                        {restaurant?.rating?.count > 0 && <p className="flex items-center gap-1 font-label-md"><StarIcon state={"full"} className="text-[14px] text-secondary" />{restaurant.rating.average.toFixed(1)} <span className="text-on-surface-variant font-body-sm">({restaurant.rating.count} {t("تقييم", "reviews")})</span></p>}</div></div>
                    <div className="grid grid-cols-2 gap-space-xs no-print"><Link to={`/restaurants/${o.restaurant._id}`} className={buttonClass("tonal", "md")}><Icon name="menu_book" className="text-[18px]" />{t("منيو الفرع", "Branch Menu")}</Link><a href={`tel:${o.branch.phone}`} className={buttonClass("tonal", "md")}><Icon name="call" className="text-[18px]" />{t("اتصل بالفرع", "Contact Staff")}</a></div>
                  </section>

                  <section className="card p-space-md flex flex-col gap-space-sm">
                    {driver ? <>
                      <span className="font-label-sm uppercase text-on-surface-variant">{t("المندوب", "Assigned Courier")}</span>
                      <div className="flex items-center justify-between gap-space-sm"><div className="flex items-center gap-space-sm min-w-0"><span className="size-11 rounded-full bg-primary text-on-primary flex items-center justify-center font-label-lg shrink-0">{driver.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span><div className="min-w-0"><p className="font-label-lg truncate">{driver.name}</p><p className="font-body-sm text-on-surface-variant truncate">{vehicleLabel(t, driver.vehicle)}</p></div></div>{driver.phone && <a href={`tel:${driver.phone}`} aria-label={t("اتصل بالمندوب", "Call Courier")} className="size-10 rounded-full bg-primary-fixed text-primary flex items-center justify-center no-print"><Icon name="phone" /></a>}</div>
                    </> : o.delivery?.driverName ? <p className="flex items-center gap-space-xs font-label-lg"><Icon name="two_wheeler" className="text-primary" />{o.delivery.driverName}</p> : null}
                    <div className="flex items-start gap-space-sm rounded-lg bg-surface-container-low p-space-sm"><Icon name={pickup ? "storefront" : "location_on"} className="text-primary" /><div className="min-w-0"><span className="block font-label-sm uppercase text-on-surface-variant">{pickup ? t("استلام من", "Pick-up at") : t("عنوان التوصيل", "Drop-off Destination")}</span><span className="block font-label-lg"><Address value={o.deliveryAddress ?? o.branch.address} /></span></div></div>
                  </section>

                  {o.orderStatus === "delivered" && (
                    <div className="no-print">
                      <OrderRating orderId={o._id} selfTarget="customer" targets={[
                        { key: "restaurant", label: ["المطعم", "Restaurant"] },
                        ...(o.delivery ? [{ key: "driver", label: ["السواق", "Driver"] }] : []),
                      ]} />
                    </div>
                  )}

                  <section className="card p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between"><h2 className="font-headline-md text-headline-md">{t("تفاصيل الدفع", "Settlement Audit")}</h2><span className="flex items-center gap-1 font-label-sm text-on-surface-variant"><Icon name="lock" className="text-[14px]" />{t("مشفّر", "Encrypted")}</span></div>
                    {[[pay.wallet, "account_balance_wallet", t("محفظة Paprika", "Paprika Wallet"), t("خصم فوري", "Instant settlement")], [pay.card, "credit_card", t("كارت (Stripe)", "Stripe Card"), settled ? t("تم التحصيل", "Captured") : t("في انتظار الدفع", "Awaiting payment")], [pay.cash, "local_atm", t("كاش", "Cash"), o.cashToCollect > 0 ? t("هيتحصّل عند التسليم", "Collected on hand-over") : t("تم التحصيل", "Collected")]].filter(([v]) => v > 0).map(([v, icon, name, sub]) => (
                      <div key={name} className="flex items-center justify-between gap-space-sm"><div className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name={icon} /></span><div><p className="font-label-lg">{name}</p><p className="font-body-sm text-on-surface-variant">{sub}</p></div></div><bdi className="font-tabular-num-md">{money(v)}</bdi></div>
                    ))}
                    {afterTipPaid > 0 && <div className="flex items-center justify-between gap-space-sm"><div className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name="volunteer_activism" /></span><div><p className="font-label-lg">{t("إكرامية بعد التسليم", "Tip after delivery")}</p><p className="font-body-sm text-on-surface-variant">{o.afterTip?.method === "card" ? t("كارت", "Card") : t("محفظة Paprika", "Paprika Wallet")}</p></div></div><bdi className="font-tabular-num-md">{money(afterTipPaid)}</bdi></div>}
                    {o.partialRefunds?.filter((r) => r.status === "succeeded").map((r, i) => <div key={i} className="flex justify-between text-tertiary font-body-sm"><span>{t("استرداد", "Refund")}</span><bdi>-{money(r.amount)}</bdi></div>)}
                    {o.refund && o.refund.status === "succeeded" && <div className="flex justify-between text-tertiary font-body-sm"><span>{t("استرداد", "Refund")}</span><bdi>-{money(o.refund.amount)}</bdi></div>}
                    <div className="pt-space-sm border-t border-surface-container flex justify-between font-label-lg"><span>{settled || refunded > 0 ? t("إجمالي المسوّى", "Total Settled") : t("المحصّل حتى الآن", "Collected so far")}</span><bdi className="font-tabular-num-md">{money(Math.max(0, collected))}</bdi></div>
                  </section>
                </aside>
              </div>
            </div>
          );
        }}
      </State>
    </>
  );
}
