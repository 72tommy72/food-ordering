/* C07 Checkout - Desktop */
import { useApp } from "../../../state/app.jsx";
import { Address, Banner, Button, Icon, Link, MapView, Pill, Segment, Spinner, Switch, addressIcon, addressTitle, cx } from "../../../components/ui.jsx";
import { useState } from "react";

const TIPS = [0, 10, 20, 30];

function Step({ number, title, end, children }) {
  return (
    <section className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-col gap-space-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-space-xs font-headline-md text-headline-md"><span className="size-6 rounded-full bg-primary text-on-primary font-label-sm text-label-sm flex items-center justify-center">{number}</span>{title}</h2>
        {end}
      </div>
      {children}
    </section>
  );
}

const Option = ({ name, checked, onChange, disabled, title, text, end, children }) => (
  <div className={cx("rounded-lg bg-surface-container-low", checked && "ring-2 ring-primary", disabled && "opacity-50")}>
    <label className={cx("flex items-start gap-space-sm p-space-sm", !disabled && "cursor-pointer")}>
      <input type="radio" name={name} className="mt-1 size-4 accent-primary shrink-0" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="flex-1 min-w-0">
        <span className="flex items-center justify-between gap-2"><span className="font-label-lg text-label-lg">{title}</span>{end}</span>
        {text && <span className="block font-body-sm text-body-sm text-on-surface-variant">{text}</span>}
      </span>
    </label>
    {children}
  </div>
);

export default function CheckoutDesktop({ addresses, wallet, address, cash, form, set, later, setLater, customTip, setCustomTip, view, quote, pickup, tip, walletPart, cashPart, payNow, due, ready, busy, submit, removeCoupon, couponBusy }) {
  const { t, L, money, user, settings } = useApp();
  const [changing, setChanging] = useState(false);
  const branch = view?.cart.branch;
  let n = 0;
  const row = (label, value, tone = "text-on-surface-variant") => (
    <div className={cx("flex items-center justify-between gap-2", tone)}><span>{label}</span><bdi className="font-tabular-num-md text-tabular-num-md">{value < 0 ? "-" : ""}{money(Math.abs(value), true)}</bdi></div>
  );
  return (
    <form className="page-container pb-space-2xl flex flex-col" onSubmit={submit}>
      <nav className="pt-space-md pb-space-xs flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant">
        {[["/", t("الرئيسية", "Home")], branch && [`/branches/${branch._id}`, L(branch, "restaurantName")], ["/cart", t("السلة", "Basket")]].filter(Boolean).map(([to, label]) => (
          <span key={to} className="flex items-center gap-space-xs"><Link to={to} className="hover:text-primary">{label}</Link><Icon name="chevron_right" className="text-[14px] text-outline rtl:-scale-x-100" /></span>
        ))}
        <span aria-current="page" className="text-on-surface font-semibold">{t("إتمام الطلب", "Checkout")}</span>
      </nav>
      <div className="flex items-baseline justify-between mb-space-lg">
        <h1 className="font-headline-xl text-headline-xl tracking-tight">{t("إتمام الطلب", "Checkout")}</h1>
        <span className="flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant"><Icon name="lock" className="text-[16px] text-tertiary" />{t("دفع آمن", "Secure checkout")}</span>
      </div>
      <div className="grid grid-cols-12 gap-gutter-desktop items-start">
        <div className="col-span-7 flex flex-col gap-space-md min-w-0">
          <Step number={++n} title={pickup ? t("الاستلام من الفرع", "Pickup") : t("عنوان التوصيل", "Delivery Address")}
            end={!pickup && (
              <span className="flex items-center gap-space-xs font-label-md text-label-md">
                {addresses.length > 0 && <button type="button" className="text-primary" onClick={() => setChanging(!changing)}>{changing ? t("تم", "Done") : t("تغيير", "Change")}</button>}
                <span className="text-outline-variant">|</span>
                <Link to="/addresses" className="text-on-surface-variant hover:text-on-surface">+ {t("إضافة عنوان", "Add New")}</Link>
              </span>
            )}>
            <Segment value={form.fulfillment} onChange={(v) => set("fulfillment", v)} options={[{ value: "delivery", label: t("توصيل", "Delivery"), icon: "moped" }, { value: "pickup", label: t("استلام", "Pickup"), icon: "shopping_bag" }]} />
            {!pickup && (changing || !address ? (
              <div className="flex flex-col gap-space-xs">
                {!addresses.length && <Banner>{t("ضيف عنوان علشان نوصلك", "Add an address so we can deliver")}</Banner>}
                {addresses.map((a) => (
                  <Option key={a._id} name="address" disabled={!a.isDeliverable} checked={form.addressId === a._id} onChange={() => { set("addressId", a._id); setChanging(false); }}
                    title={<span className="flex items-center gap-space-xs"><Icon name={addressIcon(a.label)} className="text-primary text-[18px]" />{addressTitle(t, a)}</span>}
                    text={<><Address value={a} />{!a.isDeliverable && <span className="block text-error">{t("خارج التغطية", "Not deliverable")}</span>}</>} />
                ))}
              </div>
            ) : (
              <div className="bg-surface-container-low rounded-lg p-space-sm flex gap-space-md items-stretch">
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-space-sm">
                  <div>
                    <p className="flex items-center gap-space-2xs font-label-md text-label-md"><Icon name={addressIcon(address.label)} className="text-primary text-[18px]" />{addressTitle(t, address)}</p>
                    <p className="font-medium leading-relaxed mt-space-2xs"><Address value={address} /></p>
                  </div>
                  <p className="flex items-center gap-space-xs font-label-sm text-label-sm uppercase tracking-wide text-tertiary"><Icon name="check_circle" className="text-[16px]" />{t("داخل منطقة التوصيل", "Within delivery area")}</p>
                </div>
                {address.location && <MapView key={address._id} point={address.location} className="w-48 min-h-28 rounded-lg shrink-0" />}
              </div>
            ))}
          </Step>
          <Step number={++n} title={pickup ? t("ميعاد الاستلام", "Pickup Time") : t("ميعاد التوصيل", "Delivery Time")}>
            <div className="grid grid-cols-2 gap-space-sm">
              <Option name="when" checked={!later} onChange={() => { set("scheduledFor", ""); setLater(false); }} title={<span className="flex items-center gap-space-xs">{t("في أقرب وقت", "As soon as possible")}<Pill tone="warn">{t("الأسرع", "Fastest")}</Pill></span>}
                text={!pickup && view?.delivery?.served && !later ? `${t("خلال حوالي", "Estimated")} ${view.delivery.etaMinutes} ${t("دقيقة", "mins")}` : t("نبدأ نحضر على طول", "The kitchen starts right away")} />
              <Option name="when" checked={later} onChange={() => setLater(true)} title={t("حدد ميعاد", "Schedule for Later")} text={t("اختار اليوم والساعة", "Choose a day and time")}>
                {later && <input type="datetime-local" required aria-label={t("اليوم والساعة", "Day and time")} value={form.scheduledFor} onChange={(e) => set("scheduledFor", e.target.value)} className="mx-space-sm mb-space-sm w-[calc(100%-1.5rem)] h-10 px-space-xs rounded-lg bg-surface-container-lowest outline-none focus:ring-2 focus:ring-primary/40" />}
              </Option>
            </div>
          </Step>
          {!pickup && (
            <Step number={++n} title={t("إكرامية السواق", "Courier Gratuity")} end={<Icon name="moped" className="text-primary" />}>
              <p className="font-body-sm text-body-sm text-on-surface-variant">{t("الإكرامية كلها بتروح للسواق.", "100% of your tip goes directly to your courier.")}</p>
              <div className="flex flex-wrap items-center gap-space-xs">
                {TIPS.map((v) => {
                  const on = !customTip && tip === v;
                  return <button key={v} type="button" aria-pressed={on} onClick={() => { setCustomTip(false); set("tip", v); }} className={cx("px-space-md py-1.5 rounded-lg font-label-md text-label-md", on ? "bg-primary text-on-primary shadow-sm" : "bg-surface-container-low hover:bg-surface-container")}>{v ? <bdi>{money(v)}</bdi> : t("بدون", "No tip")}</button>;
                })}
                <label className={cx("flex items-center gap-1 px-space-xs rounded-lg bg-surface-container-low", customTip && "ring-2 ring-primary")}>
                  <input type="number" min="0" step="1" aria-label={t("مبلغ الإكرامية", "Custom tip")} placeholder={t("مبلغ", "Custom")} value={customTip ? form.tip : ""} onFocus={() => setCustomTip(true)} onChange={(e) => { setCustomTip(true); set("tip", e.target.value); }} className="w-20 py-1.5 bg-transparent text-center outline-none font-body-sm text-body-sm" />
                  <span className="font-label-sm text-label-sm text-outline">{settings?.currency ?? "EGP"}</span>
                </label>
              </div>
            </Step>
          )}
          <Step number={++n} title={t("طريقة الدفع", "Payment Method")} end={<span className="flex items-center gap-1 font-label-sm text-label-sm text-on-surface-variant"><Icon name="verified_user" className="text-[16px] text-tertiary" />Stripe</span>}>
            {wallet.balance > 0 && (
              <div className="p-space-sm bg-surface-container-low rounded-lg flex items-center justify-between gap-space-sm">
                <span className="flex items-center gap-space-sm">
                  <span className="size-10 rounded-lg bg-surface-container-high flex items-center justify-center text-primary"><Icon name="account_balance_wallet" className="text-[22px]" /></span>
                  <span>
                    <span className="flex items-center gap-space-2xs font-label-lg text-label-lg">{t("استخدم محفظة Paprika", "Use Paprika Wallet")}<Pill tone="ok"><bdi>{money(wallet.balance, true)}</bdi></Pill></span>
                    <span className="block font-body-sm text-body-sm text-on-surface-variant">{t("بيتخصم من رصيدك", "Deducted from your wallet balance")}</span>
                  </span>
                </span>
                <Switch on={form.useWallet} onChange={(v) => set("useWallet", v)} label={t("استخدم رصيد المحفظة", "Use wallet balance")} />
              </div>
            )}
            <div role="radiogroup" className="flex flex-col gap-space-xs">
              <Option name="payment" checked={!cash} onChange={() => set("paymentMethod", "card")} title={t("كارت بنكي (Stripe)", "Credit / Debit Card (via Stripe)")} text={t("هتتحول لصفحة Stripe الآمنة تكمل الدفع", "You will be redirected to Stripe’s secure page to pay")} end={<Icon name="credit_card" className="text-on-surface-variant" />}>
                {!cash && (
                  <label className="mx-space-sm mb-space-sm flex items-center gap-space-xs px-space-sm h-10 rounded-lg bg-surface-container-lowest">
                    <Icon name="call_split" className="text-[18px] text-on-surface-variant" />
                    <span className="font-body-sm text-body-sm text-on-surface-variant">{t("جزء كاش عند الباب (اختياري)", "Part in cash at the door (optional)")}</span>
                    <input type="number" min="0" step="0.01" aria-label={t("المبلغ الكاش", "Cash amount")} value={form.cashAmount} onChange={(e) => set("cashAmount", e.target.value)} placeholder="0" className="flex-1 min-w-0 bg-transparent text-end outline-none" />
                  </label>
                )}
              </Option>
              <Option name="payment" checked={cash} onChange={() => set("paymentMethod", "cash")} title={t("كاش عند الاستلام", "Cash on Delivery")} text={settings?.requireVerifiedPhoneForCash ? t("محتاج رقم تليفون موثق", "Verified phone required") : t("ادفع للسواق وقت الاستلام", "Pay the driver upon receipt")} end={<Icon name="payments" className="text-on-surface-variant" />} />
            </div>
            {cash && settings?.requireVerifiedPhoneForCash && !user.phoneVerified && <Banner tone="warn">{t("الدفع كاش يحتاج رقم تليفون موثق", "Cash needs a verified phone number")}</Banner>}
          </Step>
          <Step number={++n} title={t("التواصل والتعليمات", "Contact & Courier Instructions")}>
            <div className="flex flex-col gap-space-2xs">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("رقم الموبايل", "Recipient Mobile")}</span>
              <label className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm h-11 focus-within:ring-2 ring-primary/40">
                <Icon name="call" className="text-[18px]" />
                <input className="flex-1 min-w-0 bg-transparent outline-none" aria-label={t("رقم التليفون", "Phone")} value={form.phone} onChange={(e) => set("phone", e.target.value)} dir="ltr" type="tel" />
                {user.phoneVerified && form.phone === user.phone && <Pill tone="solidOk" icon="check_circle">{t("موثق", "Verified")}</Pill>}
              </label>
            </div>
            <label className="flex flex-col gap-space-2xs">
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("تعليمات للسواق والمطبخ", "Instructions for Courier & Kitchen")}</span>
              <textarea rows="2" className="w-full p-space-sm rounded-lg bg-surface-container-low outline-none focus:ring-2 focus:ring-primary/40 resize-none" value={form.notes} maxLength={300} onChange={(e) => set("notes", e.target.value)} />
              <span className="self-end font-label-sm text-label-sm text-outline" dir="ltr">{form.notes.length}/300</span>
            </label>
          </Step>
        </div>
        <aside className="col-span-5 sticky top-24 flex flex-col gap-space-md min-w-0">
          {quote.loading && <div className="flex justify-center text-primary"><Spinner className="size-8" /></div>}
          {quote.error && <Banner tone="error">{quote.error.message}</Banner>}
          {view?.blockers.map((b, i) => <Banner key={i} tone="warn">{b.message}</Banner>)}
          {view && (
            <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-md flex flex-col">
              {branch && (
                <div className="flex items-center gap-space-sm pb-space-sm">
                  <span className="size-12 rounded-lg bg-surface-container-high overflow-hidden flex items-center justify-center shrink-0">{branch.restaurantLogo ? <img src={branch.restaurantLogo} alt="" className="size-full object-cover" /> : <Icon name="storefront" className="text-primary" />}</span>
                  <span className="min-w-0">
                    <span className="block font-headline-md text-headline-md truncate">{L(branch, "restaurantName")}</span>
                    <span className="block font-body-sm text-body-sm text-on-surface-variant truncate">{L(branch)} · {view.cart.itemCount} {t("صنف", view.cart.itemCount === 1 ? "item" : "items")}</span>
                  </span>
                </div>
              )}
              <div className="flex flex-col gap-space-sm py-space-sm max-h-60 overflow-y-auto">
                {view.cart.items.map((line) => (
                  <div key={line.lineId} className="flex items-start justify-between gap-space-xs">
                    <div className="flex items-start gap-space-xs min-w-0">
                      <bdi className="min-w-6 h-5 px-1 rounded bg-surface-container text-on-surface-variant font-label-sm text-label-sm flex items-center justify-center mt-0.5">{line.quantity}×</bdi>
                      <span className="min-w-0">
                        <span className="block font-semibold leading-tight">{L(line)}</span>
                        <span className="block font-body-sm text-body-sm text-on-surface-variant">{line.selections.flatMap((s) => s.options.map((o) => L(o))).join(t("، ", ", "))}</span>
                      </span>
                    </div>
                    <bdi className="font-tabular-num-md text-tabular-num-md whitespace-nowrap">{money(line.lineTotal, true)}</bdi>
                  </div>
                ))}
              </div>
              {view.cart.coupon && (
                <div className="my-space-xs p-space-xs bg-surface-container-low rounded-lg flex items-center justify-between">
                  <span className="flex items-center gap-space-xs"><Icon name="local_activity" className="text-primary text-[18px]" /><bdi className="font-label-md text-label-md uppercase">{view.cart.coupon.code}</bdi></span>
                  <button type="button" disabled={couponBusy} onClick={removeCoupon} aria-label={t("إزالة الكود", "Remove promo")} className="text-outline hover:text-error flex"><Icon name="cancel" className="text-[16px]" /></button>
                </div>
              )}
              <div className="flex flex-col gap-space-xs pt-space-sm">
                {row(t("المنتجات", "Subtotal"), view.totals.totalBefore)}
                {!pickup && row(t("رسوم التوصيل", "Delivery Fee"), view.totals.deliveryFee)}
                {view.totals.discount > 0 && row(t("الخصم", "Discount"), -view.totals.discount, "text-tertiary")}
                {tip > 0 && row(t("إكرامية السواق", "Courier Tip"), tip)}
                {walletPart > 0 && row(t("من المحفظة", "Paprika Wallet Credit"), -walletPart, "text-primary font-medium")}
                {cashPart > 0 && row(t("كاش عند الاستلام", "Cash at the door"), cashPart)}
              </div>
              <div className="mt-space-md bg-surface-container rounded-lg p-space-sm flex items-center justify-between gap-2">
                <span className="flex flex-col">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">{t("المطلوب دفعه", "Total to Pay")}</span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">{cash ? t("كاش عند الاستلام", "Cash on delivery") : t("عن طريق Stripe", "via Stripe Checkout")}</span>
                </span>
                <bdi className="font-tabular-num-lg text-tabular-num-lg text-primary">{money(cash ? due : payNow, true)}</bdi>
              </div>
              <Button type="submit" className="w-full mt-space-md !h-12" busy={busy} disabled={!ready} iconEnd="arrow_forward">
                <span>{cash ? t("تأكيد الطلب", "Place Order") : t("تأكيد الطلب والدفع", "Place Order & Pay")} <bdi>{money(cash ? due : payNow, true)}</bdi></span>
              </Button>
            </div>
          )}
        </aside>
      </div>
    </form>
  );
}
