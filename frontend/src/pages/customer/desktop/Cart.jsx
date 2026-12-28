/* C06 Basket - Desktop */
import { useState } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { Address, Banner, Button, Icon, Link, Pill, Segment, Stepper, Switch, Thumb, cx } from "../../../components/ui.jsx";

const TIPS = [0, 10, 20, 30];
export const readNotes = () => { try { return sessionStorage.getItem("food.notes") ?? ""; } catch { return ""; } };
export const readCutlery = () => { try { return sessionStorage.getItem("food.cutlery") !== "0"; } catch { return true; } };
export const saveCutlery = (on) => { try { if (on) sessionStorage.removeItem("food.cutlery"); else sessionStorage.setItem("food.cutlery", "0"); } catch { /* storage blocked */ } };
export const saveNotes = (value) => { try { if (value) sessionStorage.setItem("food.notes", value); else sessionStorage.removeItem("food.notes"); } catch { /* مقفول */ } };

function Line({ line, busy, apply }) {
  const { t, L, money } = useApp();
  const picks = line.selections.flatMap((s) => s.options);
  return (
    <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-space-md">
      <div className="flex items-start gap-space-md flex-1 min-w-0">
        <span className="relative shrink-0"><Thumb src={line.image} className="size-24" />{line.chefPick && <span className="absolute bottom-1 start-1 px-1.5 py-0.5 rounded bg-primary text-on-primary font-label-sm text-label-sm">{t("اختيار الشيف", "Chef Pick")}</span>}</span>
        <div className="flex flex-col min-w-0 flex-1">
          <h3 className="font-headline-md text-headline-md">{L(line)}</h3>
          {line.basePrice != null && <p className="mt-0.5"><bdi className="font-tabular-num-md text-tabular-num-md text-primary">{money(line.basePrice, true)}</bdi> <span className="font-body-sm text-body-sm text-on-surface-variant">{t("السعر الأساسي", "base price")}</span></p>}
          {picks.length > 0 && (
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1.5 leading-relaxed">
              {picks.map((o, i) => <span key={i}>{i > 0 && " · "}{L(o)}{o.priceDelta > 0 && <bdi className="text-secondary"> (+{money(o.priceDelta, true)})</bdi>}</span>)}
            </p>
          )}
          {line.note && <span className="mt-space-xs w-fit inline-flex items-center gap-1 bg-surface-container-low px-space-xs py-0.5 rounded font-label-sm text-label-sm"><Icon name="edit_note" className="text-[14px] text-primary" />{line.note}</span>}
          {line.issue && <p className="mt-space-xs flex items-center gap-1 font-body-sm text-body-sm text-error"><Icon name="warning" fill className="text-[14px]" />{line.issue.message}</p>}
        </div>
      </div>
      <div className="flex flex-col items-end gap-space-sm shrink-0">
        <bdi className="font-tabular-num-lg text-tabular-num-lg">{money(line.lineTotal, true)}</bdi>
        <div className="flex items-center gap-space-xs">
          <Stepper value={line.quantity} min={1} disabled={busy} onChange={(quantity) => apply(() => api.cart.update(line.lineId, { quantity }))} />
          <button type="button" disabled={busy} aria-label={t("حذف", "Remove")} onClick={() => apply(() => api.cart.remove(line.lineId))} className="size-8 rounded-lg flex items-center justify-center text-outline hover:text-error hover:bg-error-container/40"><Icon name="delete" className="text-[18px]" /></button>
        </div>
      </div>
    </div>
  );
}

export default function CartDesktop({ view, shown, items, delivery, blocking, pickup, fulfillment, setFulfillment, address, tip, setTip, code, setCode, busy, apply, addedTip, total, loading, onCheckout }) {
  const { t, L, money } = useApp();
  const [custom, setCustom] = useState(!TIPS.includes(tip));
  const [notes, setNotes] = useState(readNotes);
  const [cutlery, setCutlery] = useState(readCutlery);
  const branches = view.cart.groups?.length > 1 ? view.cart.groups.map((g) => g.branch) : [view.cart.branch].filter(Boolean);
  const first = branches[0];
  const eta = pickup ? first?.preparationMinutes : delivery?.served ? delivery.etaMinutes : null;
  const blocked = busy || loading || blocking.length > 0;
  const row = (label, value, tone = "text-on-surface-variant") => (
    <div className={cx("flex items-center justify-between gap-2", tone)}><span>{label}</span><bdi className="font-tabular-num-md text-tabular-num-md text-on-surface">{value < 0 ? "-" : ""}{money(Math.abs(value), true)}</bdi></div>
  );
  return (
    <div className="page-container py-space-lg flex flex-col">
      <div className="flex items-end justify-between gap-space-md pb-space-md">
        <div className="flex flex-col">
          {first && (
            <span className={cx("w-fit mb-space-2xs inline-flex items-center gap-1.5 px-space-xs py-0.5 rounded font-label-sm text-label-sm uppercase tracking-wider", first.canTakeOrders ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-error-container text-on-error-container")}>
              <span className="size-1.5 rounded-full bg-current" />{first.canTakeOrders ? t("المطبخ مفتوح", "Kitchen Open") : t("المطبخ مقفول", "Kitchen Closed")}
            </span>
          )}
          <h1 className="font-headline-xl text-headline-xl !font-bold tracking-tight">{t("سلتك", "Your Basket")}</h1>
          <p className="flex items-center gap-space-2xs flex-wrap text-on-surface-variant">
            <Icon name="storefront" className="text-primary text-[18px]" />
            {branches.map((b, i) => <span key={b._id}>{i > 0 && " + "}<span className="font-semibold text-on-surface">{L(b, "restaurantName")}</span> / {L(b)}</span>)}
            <span className="font-label-sm text-label-sm text-outline">({view.cart.itemCount} {t("صنف", view.cart.itemCount === 1 ? "item" : "items")})</span>
          </p>
        </div>
        {eta && (
          <div className="flex items-center gap-space-sm bg-surface-container px-space-md py-space-xs rounded-xl shadow-sm">
            <span className="size-8 rounded-lg bg-surface-container-lowest flex items-center justify-center text-primary shadow-sm"><Icon name="timer" /></span>
            <span className="flex flex-col">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{pickup ? t("التحضير", "Preparation") : t("الوصول المتوقع", "Estimated delivery")}</span>
              <span className="font-tabular-num-md text-tabular-num-md">{eta} {t("دقيقة", "mins")}</span>
            </span>
          </div>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-gutter-desktop items-start mt-space-sm">
        <div className="flex flex-col gap-space-md min-w-0">
          {delivery && (!delivery.served || !delivery.meetsMinimum) && (
            <Banner tone="warn">{!delivery.served ? t("المطعم مش بيوصل لمنطقتك", "No delivery to your area") : <>{t("لسه ما وصلتش للحد الأدنى", "Below the minimum order")}: <bdi>{money(delivery.minimumOrder, true)}</bdi></>}</Banner>
          )}
          {blocking.filter((b) => !["BELOW_MINIMUM_ORDER", "ZONE_NOT_SERVED"].includes(b.code)).map((b, i) => <Banner key={i} tone="warn">{b.message}</Banner>)}
          <div className="flex flex-col gap-space-sm">{items.map((line) => <Line key={line.lineId} line={line} busy={busy} apply={apply} />)}</div>
          <div className="flex items-center gap-space-sm">
            {first && (
              <Link to={`/branches/${first._id}`} className="group flex-1 flex items-center justify-between gap-space-md p-space-md rounded-xl bg-surface-container-low hover:bg-surface-container shadow-sm">
                <span className="flex items-center gap-space-md">
                  <span className="size-10 rounded-lg bg-surface-container-lowest group-hover:bg-primary group-hover:text-on-primary text-primary flex items-center justify-center shadow-sm"><Icon name="add_circle" /></span>
                  <span className="flex flex-col">
                    <span className="font-label-lg text-label-lg !font-bold group-hover:text-primary">{t("لسه جعان؟ شوف منيو", "Hungry for more? Browse the menu of")} {L(first, "restaurantName")}</span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">{t("ضيف أصناف قبل ما تأكد", "Add more dishes before checking out")}</span>
                  </span>
                </span>
                <Icon name="arrow_forward" className="text-outline rtl:-scale-x-100" />
              </Link>
            )}
            <button type="button" disabled={busy} onClick={() => { if (window.confirm(t("تفضي السلة؟", "Empty the basket?"))) apply(api.cart.clear); }} className="self-stretch px-space-md rounded-xl bg-surface-container-low hover:bg-surface-container text-secondary font-label-md text-label-md flex items-center gap-1 shrink-0">
              <Icon name="cleaning_services" className="text-[18px]" />{t("تفريغ السلة", "Empty basket")}
            </button>
          </div>
          <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-col gap-space-xs">
            <div className="flex items-center justify-between gap-space-sm rounded-lg bg-surface-container-low p-space-sm">
              <span className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center"><Icon name="eco" /></span><span><span className="block font-label-lg text-label-lg">{t("مناديل وأدوات أكل", "Include napkins & wooden cutlery")}</span><span className="block font-body-sm text-body-sm text-on-surface-variant">{t("أدوات صديقة للبيئة مجاناً", "Eco-friendly utensils provided complimentary")}</span></span></span>
              <Switch on={cutlery} label={t("مناديل وأدوات أكل", "Include napkins & wooden cutlery")} onChange={(v) => { setCutlery(v); saveCutlery(v); }} />
            </div>
            <label htmlFor="order-notes" className="flex items-center gap-space-xs font-label-lg text-label-lg !font-bold"><Icon name="restaurant_menu" className="text-primary" />{t("تعليمات للمطبخ أو السواق", "Special Instructions for Chef or Courier")}<span className="ms-auto font-label-sm text-label-sm text-outline">{t("اختياري", "Optional")}</span></label>
            <textarea id="order-notes" rows="2" maxLength={300} value={notes} onChange={(e) => { setNotes(e.target.value); saveNotes(e.target.value); }} placeholder={t("مثلاً: رن الجرس مرتين، سيب الطلب عند الباب...", "e.g. ring the bell twice, leave at the door...")} className="w-full bg-surface-container-low rounded-lg p-space-sm font-body-sm text-body-sm outline-none focus:ring-2 focus:ring-primary/40 resize-none" />
          </div>
        </div>
        <aside className="sticky top-24 flex flex-col gap-space-md">
          <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-md flex flex-col gap-space-md">
            <Segment value={fulfillment} onChange={setFulfillment} options={[
              { value: "delivery", icon: "moped", label: delivery?.served ? <span>{t("توصيل", "Delivery")} · <bdi>{money(delivery.fee)}</bdi></span> : t("توصيل", "Delivery") },
              { value: "pickup", icon: "shopping_bag", label: t("استلام (مجاني)", "Self Pickup (Free)") },
            ]} />
            {!pickup && (
              <div className="flex items-center justify-between gap-space-xs p-space-sm bg-surface-container-low rounded-lg">
                <span className="flex items-center gap-space-xs min-w-0">
                  <Icon name="pin_drop" className="text-primary" />
                  <span className="flex flex-col min-w-0">
                    <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("عنوان التوصيل", "Delivery Address")}</span>
                    <span className="font-label-md text-label-md truncate">{address ? <Address value={address} /> : t("مفيش عنوان لسه", "No address yet")}</span>
                  </span>
                </span>
                <Link to="/addresses" className="font-label-sm text-label-sm text-primary uppercase !font-bold shrink-0">{address ? t("تغيير", "Edit") : t("إضافة", "Add")}</Link>
              </div>
            )}
            <div className="flex flex-col gap-space-xs">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("كود الخصم", "Voucher Code")}</span>
              {view.cart.coupon ? (
                <div className="flex items-center justify-between px-space-sm py-space-xs rounded-lg bg-tertiary/10 text-tertiary">
                  <span className="flex items-center gap-1.5"><Icon name="check_circle" className="text-[16px]" /><bdi className="font-label-md text-label-md">{view.cart.coupon.code}</bdi><Pill tone="ok">{t("مطبق", "Applied")}</Pill></span>
                  <button type="button" disabled={busy} aria-label={t("إزالة", "Remove")} onClick={() => apply(api.cart.removeCoupon)}><Icon name="close" className="text-[16px]" /></button>
                </div>
              ) : (
                <form className="flex gap-space-xs" onSubmit={(e) => { e.preventDefault(); if (code.trim()) apply(() => api.cart.coupon(code.trim())); }}>
                  <label className="flex-1 min-w-0 flex items-center gap-space-xs px-space-sm rounded-lg bg-surface-container-low focus-within:ring-2 ring-primary/40">
                    <Icon name="confirmation_number" className="text-outline text-[18px]" />
                    <input className="flex-1 min-w-0 py-space-xs bg-transparent outline-none uppercase font-body-sm text-body-sm font-semibold" value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("اكتب الكود", "Enter promo code")} dir="auto" />
                  </label>
                  <Button type="submit" kind="tonal" size="md" busy={busy}>{t("تطبيق", "Apply")}</Button>
                </form>
              )}
            </div>
            {!pickup && (
              <div className="flex flex-col gap-space-xs">
                <div className="flex items-center justify-between font-label-sm text-label-sm uppercase"><span className="text-on-surface-variant">{t("إكرامية السواق", "Courier Tip")}</span><span className="text-tertiary">{t("100% للسواق", "100% goes to driver")}</span></div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[...TIPS, "custom"].map((v) => {
                    const on = v === "custom" ? custom : !custom && tip === v;
                    return (
                      <button key={v} type="button" aria-pressed={on} onClick={() => { setCustom(v === "custom"); if (v !== "custom") setTip(v); }}
                        className={cx("py-1.5 rounded-lg font-label-sm text-label-sm", on ? "bg-primary text-on-primary shadow-sm" : "bg-surface-container-low hover:bg-surface-container text-on-surface-variant")}>
                        {v === "custom" ? t("مبلغ", "Custom") : v === 0 ? t("بدون", "None") : <bdi>{money(v)}</bdi>}
                      </button>
                    );
                  })}
                </div>
                {custom && <input type="number" min="0" step="1" aria-label={t("مبلغ الإكرامية", "Tip amount")} value={tip || ""} onChange={(e) => setTip(Math.max(0, Number(e.target.value) || 0))} placeholder="0" className="h-10 px-space-sm rounded-lg bg-surface-container-low outline-none focus:ring-2 focus:ring-primary/40" />}
              </div>
            )}
            <div className="flex flex-col gap-space-xs pt-space-xs">
              {row(t("المنتجات", "Items Subtotal"), shown.totals.totalBefore)}
              {delivery?.served && row(`${t("رسوم التوصيل", "Delivery Fee")} (${L(delivery.zone)})`, shown.totals.deliveryFee)}
              {shown.totals.discount > 0 && row(t("الخصم", "Discount"), -shown.totals.discount, "text-tertiary")}
              {addedTip > 0 && row(t("إكرامية السواق", "Courier Tip"), addedTip)}
              <div className="mt-space-xs rounded-lg bg-surface-container-low p-space-sm flex items-center justify-between">
                <span className="font-label-lg text-label-lg">{t("الإجمالي", "Total to Pay")}</span>
                <bdi className="font-headline-xl text-headline-xl !font-bold text-primary">{money(total, true)}</bdi>
              </div>
            </div>
            <Button className="w-full !h-14 !rounded-xl !font-headline-md !text-headline-md" icon="shopping_bag" disabled={blocked} onClick={onCheckout}>{t("إتمام الطلب", "Proceed to Checkout")}</Button>
            <p className="flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant"><Icon name="verified_user" className="text-tertiary text-[16px]" />{t("الدفع بالكارت آمن عن طريق Stripe", "Card payments are secured by Stripe")}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
