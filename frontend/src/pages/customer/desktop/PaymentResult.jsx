/* C08 Payment result (all states) and C28 Orders from one basket. */
import { useEffect, useState } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { useLocation } from "../../../router.js";
import { Address, Button, Icon, Link, MapView, OrderNo, STATUS, Spinner, State, StatusPill, Thumb, buttonClass, cx } from "../../../components/ui.jsx";
import { TopBar } from "../../../components/Shell.jsx";
import { stepsFor } from "../Orders.jsx";

const STEP = { pending: ["تم التأكيد", "Confirmed"], processing: ["المطبخ بيحضّر", "Preparing"], ready: ["جاهز", "Ready"], out_for_delivery: ["اتبعت مع المندوب", "Dispatched"], delivered: ["تم التسليم", "Delivered"] };
const Shell = ({ children, title }) => (<><TopBar back="/orders" title={title} end={null} quiet /><div className="page-container py-space-md md:py-space-xl flex flex-col gap-space-lg">{children}</div></>);

function Variant({ tone, icon, label, title, text, note, noteIcon, actions }) {
  const rail = { amber: "bg-secondary", red: "bg-error", gray: "bg-outline" }[tone];
  const chip = { amber: "bg-secondary-container text-on-secondary-container", red: "bg-error-container text-on-error-container", gray: "bg-surface-container-high text-on-surface-variant" }[tone];
  return (
    <section className="card overflow-hidden max-w-[640px] w-full mx-auto">
      <div className={cx("h-1.5", rail)} />
      <div className="p-space-lg flex flex-col gap-space-md">
        <div className="flex items-center gap-space-sm"><span className={cx("size-12 rounded-full flex items-center justify-center", chip)}>{icon === "spin" ? <Spinner className="size-6" /> : <Icon name={icon} className="text-[26px]" />}</span><span className="font-label-lg text-label-lg uppercase tracking-wider">{label}</span></div>
        <div><h1 className="font-headline-xl text-headline-xl">{title}</h1><p className="text-on-surface-variant mt-space-xs">{text}</p></div>
        {note && <p className="flex items-center gap-space-xs rounded-lg bg-surface-container-low p-space-sm font-label-md"><Icon name={noteIcon} className="text-[18px]" />{note}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-xs">{actions}</div>
      </div>
    </section>
  );
}

export function PaymentResult() {
  const { t, L, money, date, time, refreshCart, notify } = useApp();
  const { path, query } = useLocation();
  const cancelled = path.endsWith("cancelled");
  const orderId = query.get("order");
  const groupId = query.get("group");
  const [tries, setTries] = useState(0);
  const [found, setFound] = useState([]);
  const [copied, setCopied] = useState(false);
  const settled = found.length > 0 && found.every((o) => o.paymentStatus === "paid" || o.paymentMethod === "cash");

  // The real confirmation comes from the payment webhook, so the server is asked rather than trusting the return link.
  useEffect(() => {
    if (cancelled || settled || tries > 10) return undefined;
    const timer = setTimeout(async () => {
      try {
        if (orderId) setFound([(await api.orders.one(orderId)).order]);
        else if (groupId) setFound((await api.orders.list({ limit: 30 })).orders.filter((o) => o.group?.id === groupId));
      } catch { /* the order is not confirmed yet */ }
      setTries((n) => n + 1);
    }, tries ? 2000 : 0);
    return () => clearTimeout(timer);
  }, [tries, cancelled, settled]);
  useEffect(() => { refreshCart().catch(() => {}); }, [settled]);

  const dead = found.find((o) => o.orderStatus === "cancelled");
  const waiting = !cancelled && !dead && !settled && tries <= 10;
  const title = t("نتيجة الدفع", "Payment Result");

  if (cancelled) return (
    <Shell title={title}><Variant tone="red" icon="error" label={t("الدفع اتعلّق", "Payment not completed")} title={t("الدفع اتلغى", "Payment Cancelled")} text={t("مفيش فلوس اتخصمت. سلّتك لسه زي ما هي وتقدر تجرب تاني.", "Nothing was charged. Your basket is still intact - you can try again.")} note={t("ممكن تجرب وسيلة دفع تانية أو تدفع كاش عند الاستلام", "Try another payment method or pay cash on delivery")} noteIcon="credit_card_off"
      actions={<><Link to="/checkout" className={buttonClass("primary", "lg")}>{t("جرّب وسيلة دفع تانية", "Try Another Payment Method")}</Link><Link to="/cart" className={buttonClass("tonal", "lg")}>{t("رجوع للسلة", "Back to basket")}</Link></>} /></Shell>
  );
  if (dead) return (
    <Shell title={title}><Variant tone={dead.cancellation?.byRole === "system" ? "red" : "gray"} icon="inventory_2" label={t("المطبخ مش متاح", "Kitchen Unavailable")} title={t("الطلب اتلغى", "Order Cancelled")} text={dead.cancellation?.reason || t("المطعم مقدرش ينفّذ الطلب.", "The restaurant could not fulfil the order.")} note={dead.refund ? t(`استرداد ${money(dead.refund.amount)} ${dead.refund.status === "succeeded" ? "اتحوّل" : "قيد التحويل"}`, `Refund of ${money(dead.refund.amount)} ${dead.refund.status === "succeeded" ? "released" : "pending release"}`) : t("مفيش مبالغ اتحصّلت", "Nothing was charged")} noteIcon="cached"
      actions={<><Link to="/cart" className={buttonClass("primary", "lg")}>{t("عدّل الطلب", "Modify Order")}</Link><Link to="/search" className={buttonClass("tonal", "lg")}>{t("شوف مطاعم تانية", "Browse Others")}</Link></>} /></Shell>
  );
  if (!found.length) return (
    <Shell title={title}><Variant tone="amber" icon={waiting ? "spin" : "hourglass_top"} label={t("بنراجع الدفع", "Waiting Verification")} title={tries > 10 ? t("لسه بنأكد الدفع", "Still confirming payment") : t("جاري تأكيد الدفع…", "Processing Gateway")} text={t("بنستنى تأكيد البنك / التحقق 3D Secure. الصفحة بتتحدّث لوحدها.", "Waiting for payment confirmation from your bank (3D Secure may be pending). This refreshes automatically.")} note={t("في انتظار رد البنك…", "Awaiting authorization callback...")} noteIcon="hourglass_top"
      actions={<><Button kind="tonal" size="lg" onClick={() => setTries(0)}>{t("اتأكد من الحالة", "Check Status")}</Button><Link to="/help" className={buttonClass("tonal", "lg")}>{t("كلّم الدعم", "Contact Support")}</Link></>} /></Shell>
  );

  if (found.length > 1) return <BasketOrders orders={found} />;

  const o = found[0];
  const steps = stepsFor(o);
  const at = Math.max(0, steps.indexOf(o.orderStatus));
  const paid = o.paymentStatus === "paid";
  const copy = async () => { try { await navigator.clipboard.writeText(`#${o.orderNumber}`); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { notify(`#${o.orderNumber}`); } };
  return (
    <Shell title={title}>
      <header className="flex flex-col items-center text-center gap-space-xs">
        <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm uppercase tracking-wider"><span className="size-1.5 rounded-full bg-tertiary" />{paid ? t("تم التحقق من الدفع", "Payment Clearance Verified") : t("الطلب اتسجّل", "Order Placed")}</span>
        <h1 className="font-headline-xl text-headline-xl">{t("تأكيد الطلب", "Order Confirmation")}</h1>
        <p className="text-on-surface-variant max-w-xl">{t(`طلبك وصل لمطبخ ${L(o.restaurant)} دلوقتي.`, `Your order has been sent instantly to the ${L(o.restaurant)} kitchen.`)}</p>
      </header>
      <section className="card overflow-hidden max-w-[900px] w-full mx-auto">
        <div className="h-1.5 bg-primary" />
        <div className="p-space-lg flex flex-col gap-space-lg">
          <div className="flex items-center justify-between gap-space-md flex-wrap">
            <div className="flex items-center gap-space-sm"><span className="size-14 rounded-full bg-tertiary text-on-tertiary flex items-center justify-center"><Icon name="check_circle" fill className="text-[32px]" /></span>
              <div><p className="flex items-center gap-space-xs"><span className="font-headline-md text-headline-md">{paid ? t("تم تأكيد الدفع", "Payment Confirmed") : t("تدفع عند الاستلام", "Pay on delivery")}</span>{paid && <span className="px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed font-label-sm">{t("مدفوع بالكامل", "Paid in Full")}</span>}</p>
                <p className="font-body-sm text-on-surface-variant">{o.paymentMethod === "card" || o.payment?.card > 0 ? t("اتحصّل عن طريق Stripe", "Cleared via Stripe Secure Engine") : o.payment?.wallet > 0 && paid ? t("اتدفع من المحفظة", "Paid from your wallet") : t("كاش للمندوب", "Cash to the courier")}</p></div></div>
            <div className="flex items-center gap-space-xs rounded-xl bg-surface-container-low px-space-sm py-space-xs"><div><p className="font-label-sm uppercase text-on-surface-variant">{t("رقم الطلب", "Order Reference")}</p><p className="font-headline-md text-headline-md"><OrderNo order={o} /></p></div><button type="button" onClick={copy} title={t("نسخ", "Copy Reference")} className="size-9 rounded-full hover:bg-surface-container flex items-center justify-center"><Icon name={copied ? "check" : "content_copy"} className="text-[18px]" /></button></div>
          </div>
          <div>
            <ol className="flex items-start">{steps.map((s, i) => { const done = i < at; const now = i === at; const stamp = o.timeline.find((x) => x.status === s)?.at; return (
              <li key={s} className="flex-1 flex flex-col items-center text-center gap-1 relative">
                {i > 0 && <span className={cx("absolute top-4 -translate-y-1/2 h-0.5 w-full end-1/2", i <= at ? "bg-tertiary" : "bg-surface-container-high")} />}
                <span className={cx("relative size-8 rounded-full flex items-center justify-center", done ? "bg-tertiary text-on-tertiary" : now ? "bg-primary text-on-primary ring-4 ring-primary-fixed" : "bg-surface-container-high text-on-surface-variant")}><Icon name={done ? "check" : STATUS[s].icon} className="text-[18px]" /></span>
                <span className={cx("font-label-md", now && "text-primary")}>{t(...STEP[s])}</span>
                <span className="font-body-sm text-on-surface-variant">{stamp ? time(stamp) : now ? t("دلوقتي", "Active Now") : s === "delivered" ? `${t("متوقع", "Est.")} ${time(o.estimatedDeliveryAt)}` : ""}</span>
              </li>); })}</ol>
            <div className="mt-space-md flex items-start gap-space-sm rounded-xl bg-primary-fixed/50 p-space-sm"><span className="size-9 rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0"><Icon name="info" className="text-[18px]" /></span>
              <div><p><strong>{L(o.restaurant)}</strong> {o.orderStatus === "pending" ? t("لسه هيأكد طلبك.", "will confirm your order shortly.") : t("استلم طلبك وبدأ التحضير.", "has accepted your order and started preparing it.")}</p>
                {o.estimatedDeliveryAt && <p className="flex items-center gap-1 font-label-md text-primary"><Icon name="schedule" className="text-[16px]" />{t("وقت التوصيل المتوقع", "Estimated delivery")}: {time(o.estimatedDeliveryAt)} <span className="text-on-surface-variant font-body-sm">({t(`حوالي ${Math.max(0, Math.round((new Date(o.estimatedDeliveryAt) - Date.now()) / 60000))} دقيقة`, `~${Math.max(0, Math.round((new Date(o.estimatedDeliveryAt) - Date.now()) / 60000))} mins remaining`)})</span></p>}</div></div>
          </div>
          <div className="grid gap-space-lg md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className="flex flex-col gap-space-sm">
              <p className="flex justify-between font-label-sm uppercase tracking-wider text-on-surface-variant"><span>{t("ملخص الأصناف", "Order Items Summary")}</span><span>{o.items.reduce((n, l) => n + l.quantity, 0)} {t("صنف", "Items")}</span></p>
              {o.items.map((l, i) => <div key={`${l.productId}-${i}`} className="flex items-center justify-between gap-space-sm"><div className="flex items-center gap-space-sm min-w-0"><Thumb src={l.image} className="size-14 rounded-lg shrink-0" /><div className="min-w-0"><p className="font-label-lg truncate">{l.quantity}× {L(l)}</p>{(l.selections?.length > 0 || l.note) && <p className="font-body-sm text-on-surface-variant truncate">{[...(l.selections ?? []).flatMap((s) => s.options.map((x) => L(x))), l.note].filter(Boolean).join(" · ")}</p>}</div></div><bdi className="font-tabular-num-md shrink-0">{money(l.lineTotal)}</bdi></div>)}
            </div>
            <div className="flex flex-col gap-space-sm">
              <div className="rounded-xl bg-surface-container-low p-space-sm flex flex-col gap-1"><p className="flex items-center gap-1 font-label-sm uppercase text-on-surface-variant"><Icon name="near_me" className="text-[16px]" />{o.fulfillment === "pickup" ? t("استلام من الفرع", "Pick-up") : t("عنوان التوصيل", "Delivery Destination")}</p><p className="font-label-lg"><Address value={o.deliveryAddress ?? o.branch.address} /></p>{(o.notes || o.deliveryAddress?.notes) && <p className="flex items-center gap-1 font-body-sm text-on-surface-variant"><Icon name="comment" className="text-[14px]" />{t("ملاحظات للمندوب", "Courier notes")}: {o.notes || o.deliveryAddress.notes}</p>}</div>
              <div className="rounded-xl bg-surface-container-low p-space-sm flex flex-col gap-space-xs"><p className="font-label-sm uppercase text-on-surface-variant">{t("تفاصيل الدفع", "Settlement Details")}</p>
                <p className="flex justify-between"><span className="text-on-surface-variant">{t("طريقة الدفع", "Payment Method")}</span><span className="flex items-center gap-1 font-label-lg"><Icon name={o.payment?.card > 0 ? "credit_card" : o.payment?.wallet > 0 && !o.payment?.cash ? "account_balance_wallet" : "local_atm"} className="text-[18px]" />{[o.payment?.wallet > 0 && t("محفظة", "Wallet"), o.payment?.card > 0 && t("كارت", "Card"), o.payment?.cash > 0 && t("كاش", "Cash")].filter(Boolean).join(" + ")}</span></p>
                <p className="flex justify-between"><span className="text-on-surface-variant">{t("رقم المرجع", "Transaction ID")}</span><bdi className="font-label-md">{o._id.slice(-10).toUpperCase()}</bdi></p>
                <p className="pt-space-xs border-t border-outline-variant flex justify-between items-end"><span className="font-label-lg">{paid ? t("إجمالي المسوّى", "Total Settled") : t("الإجمالي", "Total")}</span><bdi className="font-headline-md text-headline-md text-primary">{money(o.totalPrice)}</bdi></p></div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-space-sm flex-wrap pt-space-sm border-t border-surface-container">
            <div className="flex gap-space-xs flex-wrap"><Link to={`/orders/${o._id}/receipt`} className={buttonClass("tonal", "md")}><Icon name="receipt_long" className="text-[18px]" />{t("عرض الإيصال", "View Receipt")}</Link><Link to="/" className={buttonClass("tonal", "md")}><Icon name="arrow_back" className="text-[18px] rtl:-scale-x-100" />{t("الرئيسية", "Back to Home")}</Link></div>
            <Link to={`/orders/${o._id}`} className={buttonClass("primary", "lg")}>{t("تابع الطلب مباشر", "Track Live Order")}<Icon name="arrow_forward" className="rtl:-scale-x-100" /></Link>
          </div>
        </div>
      </section>
    </Shell>
  );
}

/* ------------------------------------------------------------ C28 */
const bucket = (o) => (o.orderStatus === "out_for_delivery" ? ["two_wheeler", ["في الطريق", "On the way"]] : o.orderStatus === "delivered" ? ["check_circle", ["تم التسليم", "Delivered"]] : ["skillet", ["بيتحضّر", "Preparing in kitchen"]]);

export function BasketOrders({ orders: given }) {
  const { path } = useLocation();
  const id = path.split("/").filter(Boolean).pop();
  const load = useLoad(async () => (given ? { orders: given } : { orders: (await api.orders.list({ limit: 30 })).orders.filter((o) => o.group?.id === id) }), [id]);
  return <State load={load}>{({ orders }) => <BasketView orders={orders} />}</State>;
}

function BasketView({ orders }) {
  const { t, L, money, time } = useApp();
  const [track, setTrack] = useState(null);
  const total = orders.reduce((n, o) => n + o.totalPrice, 0);
  const fees = orders.reduce((n, o) => n + o.deliveryFee, 0);
  const discount = orders.reduce((n, o) => n + o.discount, 0);
  const active = orders.filter((o) => !["delivered", "cancelled"].includes(o.orderStatus)).length;
  const first = orders[0];
  if (!first) return (
    <Shell title={t("طلبات من سلة واحدة", "Orders From One Basket")}>
      <div className="card p-space-xl text-center flex flex-col items-center gap-space-sm">
        <Icon name="receipt_long" className="text-outline text-[36px]" />
        <p className="font-label-lg text-label-lg">{t("مفيش طلبات في السلة دي", "No orders in this basket")}</p>
        <p className="font-body-sm text-body-sm text-on-surface-variant">{t("الرابط ممكن يكون قديم أو السلة اتلغت.", "The link may be old, or the basket was cancelled.")}</p>
      </div>
    </Shell>
  );
  return (
    <Shell title={t("طلبات من سلة واحدة", "Orders From One Basket")}>
      <header className="flex items-end justify-between gap-space-md flex-wrap">
        <div><p className="flex items-center gap-1 font-label-sm uppercase tracking-wider text-primary"><span>{t("توصيل منفصل", "Split Delivery")}</span><span>·</span><span>{active} {t("طلبات شغالة", "Active Orders")}</span></p>
          <h1 className="font-headline-xl text-headline-xl">{t("طلبات من سلة واحدة", "Orders From One Basket")}</h1>
          <p className="text-on-surface-variant">{t("دي توصيلات منفصلة من مطاعم مختلفة، وممكن توصل في أوقات مختلفة.", "These are separate deliveries from different restaurants that may arrive at different times.")}</p></div>
        <div className="flex items-center gap-space-sm rounded-xl bg-tertiary-fixed text-on-tertiary-fixed px-space-md py-space-xs"><Icon name="check_circle" fill /><div><p className="font-label-lg">{t("الدفع تم", "Checkout Complete")}</p><p className="font-body-sm">{first.paymentStatus === "paid" ? t("اتدفع في معاملة واحدة", "Paid in one transaction") : t("هتدفع عند الاستلام", "Pay on delivery")}</p></div></div>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div className="flex flex-col gap-space-md min-w-0">
          {orders.map((o) => { const [icon, label] = bucket(o); const steps = stepsFor(o); const pct = Math.round(((Math.max(0, steps.indexOf(o.orderStatus)) + 1) / steps.length) * 100); return (
            <article key={o._id} className="card overflow-hidden">
              <div className="relative h-32 bg-surface-container-high"><Thumb src={o.items[0]?.image} className="absolute inset-0 size-full" />
                <div className="absolute inset-0 bg-gradient-to-t from-inverse-surface/70 to-transparent" />
                <div className="absolute top-space-sm start-space-sm end-space-sm flex justify-between"><span className="px-2 py-0.5 rounded bg-surface-container-lowest/90 font-label-sm"><OrderNo order={o} /></span><StatusPill status={o.orderStatus} /></div>
                <div className="absolute bottom-space-sm start-space-sm text-on-primary"><h2 className="font-headline-md text-headline-md">{L(o.restaurant)}</h2><p className="font-body-sm opacity-90">{L(o.branch)}</p></div></div>
              <div className="p-space-md flex flex-col gap-space-sm">
                <div><p className="flex items-center gap-1 font-label-lg"><Icon name={icon} fill className="text-primary text-[18px]" />{t(...label)}{o.orderStatus !== "delivered" && o.estimatedDeliveryAt ? ` · ${t("متوقع", "Est.")} ${time(o.estimatedDeliveryAt)}` : ""}</p><span className="block h-1.5 rounded-full bg-surface-container mt-1 overflow-hidden"><span className="block h-full bg-primary" style={{ width: `${pct}%` }} /></span></div>
                <ul className="flex flex-col gap-1">{o.items.map((l, i) => <li key={i} className="flex justify-between gap-2 font-body-md"><span className="truncate">{l.quantity}× {L(l)}</span><bdi className="font-tabular-num-md">{money(l.lineTotal)}</bdi></li>)}</ul>
                <div className="pt-space-xs border-t border-surface-container flex items-center justify-between gap-space-sm"><span className="font-label-lg">{t("إجمالي المطعم", "Subtotal")} <bdi className="font-tabular-num-md">{money(o.totalBefore)}</bdi></span><span className="flex gap-space-xs"><Link to={`/orders/${o._id}`} className={buttonClass("tonal", "sm")}>{t("التفاصيل", "Details")}</Link>{o.fulfillment === "delivery" && o.orderStatus !== "cancelled" && <Button size="sm" icon="my_location" onClick={() => setTrack(o)}>{t("تتبع الطلب", "Track Order")}</Button>}</span></div>
              </div>
            </article>); })}
        </div>
        <aside className="card p-space-md flex flex-col gap-space-md lg:sticky lg:top-28">
          <div className="flex items-center justify-between"><h2 className="font-headline-md text-headline-md">{t("ملخص الدفع", "Payment Summary")}</h2><span className="px-2 py-0.5 rounded bg-surface-container font-label-sm uppercase">{t("مجمّع", "Combined")}</span></div>
          <div className="flex flex-col gap-1 font-body-md">{orders.map((o) => <p key={o._id} className="flex justify-between gap-2"><span className="truncate">{L(o.restaurant)}</span><bdi className="font-tabular-num-md">{money(o.totalBefore)}</bdi></p>)}
            <p className="flex justify-between text-on-surface-variant"><span>{t("رسوم التوصيل", "Combined Delivery Fees")}</span><bdi>{money(fees)}</bdi></p>
            {discount > 0 && <p className="flex justify-between text-tertiary"><span>{t("خصم", "Promo Discount")}</span><bdi>-{money(discount)}</bdi></p>}</div>
          <p className="pt-space-sm border-t border-outline-variant flex justify-between items-end"><span className="font-label-lg">{t("إجمالي المدفوع", "Total Paid")}</span><bdi className="font-headline-lg text-headline-lg text-primary">{money(total)}</bdi></p>
          <p className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name={first.payment?.card > 0 ? "credit_card" : "local_atm"} /></span><span><span className="block font-label-sm uppercase text-on-surface-variant">{t("طريقة الدفع", "Payment Method")}</span><span className="font-label-lg">{[first.payment?.wallet > 0 && t("محفظة", "Wallet"), first.payment?.card > 0 && t("كارت", "Card"), first.payment?.cash > 0 && t("كاش", "Cash")].filter(Boolean).join(" + ") || t("كاش", "Cash")}</span></span></p>
          {first.deliveryAddress && <p className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name="location_on" /></span><span><span className="block font-label-sm uppercase text-on-surface-variant">{t("عنوان التوصيل", "Delivery Address")}</span><span className="font-label-lg"><Address value={first.deliveryAddress} /></span></span></p>}
        </aside>
      </div>
      {track && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-space-md"><button type="button" className="absolute inset-0 bg-inverse-surface/60" aria-label={t("إغلاق", "Close")} onClick={() => setTrack(null)} />
          <div role="dialog" aria-modal="true" className="relative w-full max-w-[640px] rounded-2xl bg-surface-container-lowest overflow-hidden shadow-2xl">
            <div className="p-space-md flex items-center justify-between"><div><p className="font-label-sm uppercase text-on-surface-variant"><OrderNo order={track} /></p><h3 className="font-headline-md text-headline-md">{L(track.restaurant)}</h3></div><button type="button" onClick={() => setTrack(null)} aria-label={t("إغلاق", "Close")} className="size-10 rounded-full hover:bg-surface-container flex items-center justify-center"><Icon name="close" /></button></div>
            <MapView className="h-72" point={track.deliveryAddress?.location ?? track.branch.address.location} />
            <div className="p-space-md flex items-center justify-between gap-space-sm"><span className="flex items-center gap-1 font-label-lg"><Icon name="local_shipping" className="text-primary" />{t(...bucket(track)[1])}</span><Link to={`/orders/${track._id}`} className={buttonClass("primary", "md")}>{t("افتح التتبع", "Open tracking")}</Link></div>
          </div></div>
      )}
    </Shell>
  );
}
