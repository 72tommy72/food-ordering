import { useEffect, useRef, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate, useLocation } from "../../router.js";
import { Address, Banner, Button, Empty, Field, Icon, INPUT, Link, MapView, OrderNo, Pill, Segment, Spinner, State, StatusPill, Stepper, Switch, Thumb, addressIcon, addressTitle, buttonClass, cx, useAction } from "../../components/ui.jsx";
import { BottomBar, TopBar } from "../../components/Shell.jsx";
import { useDesktop } from "../../state/useDesktop.js";
import CartDesktop, { readCutlery, readNotes, saveCutlery, saveNotes } from "./desktop/Cart.jsx";
import CheckoutDesktop from "./desktop/Checkout.jsx";

const CARD = "bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-col gap-space-sm";
const TIPS = [0, 5, 10, 20];

function Kitchen({ branch }) {
  const { t, L } = useApp();
  if (!branch) return null;
  return (
    <div className={cx(CARD, "!gap-space-2xs")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-space-xs flex-wrap">
          <span className={cx("inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-label-sm text-label-sm", branch.canTakeOrders ? "bg-tertiary text-on-tertiary" : "bg-error-container text-on-error-container")}>
            <span className="size-1.5 rounded-full bg-current" />{branch.canTakeOrders ? t("المطبخ مفتوح", "Kitchen Open") : t("المطبخ مقفول", "Kitchen Closed")}
          </span>
          <span className="flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant"><Icon name="schedule" className="text-[14px]" />{branch.preparationMinutes} {t("دقيقة", "min")}</span>
        </div>
        <Link to={`/branches/${branch._id}`} className="flex items-center gap-1 py-1 text-primary font-label-md text-label-md shrink-0"><Icon name="add_circle" className="text-[16px]" />{t("زود أصناف", "Add items")}</Link>
      </div>
      <h2 className="font-headline-md text-headline-md">{L(branch, "restaurantName")}</h2>
      <p className="font-body-sm text-body-sm text-on-surface-variant">{L(branch)}</p>
    </div>
  );
}

function MinimumOrder({ delivery }) {
  const { t, L, money } = useApp();
  if (!delivery) return null;
  const ok = delivery.served && delivery.meetsMinimum;
  return (
    <div className="rounded-xl bg-primary-fixed text-on-primary-fixed p-space-sm shadow-sm flex gap-space-xs">
      <Icon name={ok ? "bolt" : "info"} className="text-primary text-[20px]" />
      <div>
        <p className="font-label-md text-label-md">{!delivery.served ? t("المطعم مش بيوصل لمنطقتك", "No delivery to your area") : ok ? t("وصلت للحد الأدنى", "Minimum Order Met") : t("لسه ما وصلتش للحد الأدنى", "Below the minimum order")}</p>
        {delivery.served && <p className="font-body-sm text-body-sm text-primary">{t("الحد الأدنى للتوصيل في", "Minimum delivery for")} {L(delivery.zone)} {t("هو", "is")} <bdi>{money(delivery.minimumOrder, true)}</bdi></p>}
      </div>
    </div>
  );
}

const Row = ({ label, value, className = "text-on-surface-variant" }) => {
  const { money } = useApp();
  return <div className={cx("flex items-center justify-between gap-2", className)}><span>{label}</span><bdi className="font-tabular-num-md text-tabular-num-md">{value < 0 ? "-" : ""}{money(Math.abs(value), true)}</bdi></div>;
};

const TipChips = ({ value, onChange }) => {
  const { t, money } = useApp();
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {TIPS.map((v) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={cx("min-h-9 rounded-lg font-label-md text-label-md", value === v ? "bg-primary text-on-primary shadow-sm" : "bg-surface-container text-on-surface-variant")}>
          <bdi dir="ltr">{v ? "+" : ""}{money(v)}</bdi>
        </button>
      ))}
    </div>
  );
};

export function Cart() {
  const { t, L, money, cartView, setCartView, refreshCart } = useApp();
  const desktop = useDesktop();
  const load = useLoad(refreshCart);
  const [code, setCode] = useState("");
  const [fulfillment, setFulfillment] = useState("delivery");
  const [tip, setTip] = useState(0);
  const [busy, run] = useAction();
  const apply = (action) => run(async () => setCartView(await action()));
  const pickup = fulfillment === "pickup";
  const addresses = useLoad(() => api.addresses.list());
  const address = addresses.data?.addresses.filter((a) => a.isDeliverable).sort((a, b) => Number(b.isDefault) - Number(a.isDefault))[0];
  // تسعير السلة للعنوان الأساسي علشان تظهر رسوم التوصيل والحد الأدنى
  const priced = useLoad(
    () => api.cart.view({ fulfillment, addressId: pickup ? undefined : address?._id }),
    [fulfillment, address?._id, cartView?.cart.updatedAt, cartView?.cart.itemCount, cartView?.cart.coupon?.code]
  );
  const view = cartView;
  const shown = priced.data ?? view;
  const items = view?.cart.items ?? [];
  const blocking = shown?.blockers.filter((b) => !(b.code === "ZONE_NOT_SERVED" && !address)) ?? [];
  const delivery = !pickup ? shown?.delivery : null;
  const addedTip = pickup ? 0 : tip;
  const total = (shown?.totals.totalPrice ?? 0) + addedTip;
  const checkout = () => navigate(`/checkout?fulfillment=${fulfillment}&tip=${addedTip}`);

  if (desktop && items.length > 0) {
    return <CartDesktop {...{ view, shown, items, delivery, blocking, pickup, fulfillment, setFulfillment, address, tip, setTip, code, setCode, busy, apply, addedTip, total }} loading={priced.loading} onCheckout={checkout} />;
  }

  return (
    <>
      <TopBar back="/" center title={t("السلة", "Basket")} />
      <State load={load}>
        {() => !items.length ? (
          <Empty icon="shopping_basket" title={t("السلة فاضية", "Your basket is empty")} text={t("اختار من المطاعم وضيف اللي نفسك فيه", "Pick a kitchen and add what you crave")}>
            <Link to="/" className={buttonClass("primary", "lg")}>{t("تصفح المطاعم", "Browse restaurants")}</Link>
          </Empty>
        ) : (
          <div className="px-margin py-space-xs flex flex-col gap-space-md md:grid md:grid-cols-[minmax(0,1fr)_380px] md:items-start md:gap-space-lg">
           <div className="flex flex-col gap-space-md min-w-0">
            {(view.cart.groups?.length > 1 ? view.cart.groups.map((g) => g.branch) : [view.cart.branch]).map((b, i) => <Kitchen key={b?._id ?? i} branch={b} />)}
            <MinimumOrder delivery={delivery} />
            {blocking.filter((b) => !["BELOW_MINIMUM_ORDER", "ZONE_NOT_SERVED"].includes(b.code)).map((b, i) => <Banner key={i} tone="warn">{b.message}</Banner>)}
            <section className="flex flex-col gap-space-xs">
              <div className="flex items-center justify-between px-space-2xs">
                <span className="font-label-md text-label-md uppercase tracking-wider text-on-surface-variant">{t("أصناف الطلب", "Order Items")} ({view.cart.itemCount})</span>
                <button type="button" disabled={busy} className="flex items-center gap-1 text-secondary font-label-sm text-label-sm" onClick={() => { if (window.confirm(t("تفضي السلة؟", "Empty the basket?"))) apply(api.cart.clear); }}>
                  <Icon name="cleaning_services" className="text-[14px]" />{t("تفريغ السلة", "Empty basket")}
                </button>
              </div>
              {items.map((line) => (
                <div key={line.lineId} className="bg-surface-container-lowest rounded-xl shadow-sm p-space-sm flex gap-space-sm">
                  <Thumb src={line.image} />
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-1">
                        <h3 className="font-label-lg text-label-lg">{L(line)}</h3>
                        <button type="button" disabled={busy} className="text-on-surface-variant hover:text-error p-0.5" aria-label={t("حذف", "Remove")} onClick={() => apply(() => api.cart.remove(line.lineId))}><Icon name="delete" className="text-[18px]" /></button>
                      </div>
                      <p className="font-body-sm text-body-sm text-on-surface-variant">{line.selections.flatMap((s) => s.options.map((o) => L(o))).join(t("، ", ", "))}</p>
                      {line.note && <span className="inline-flex items-center gap-1 bg-surface-container-low px-2 py-0.5 rounded font-label-sm text-label-sm mt-1"><Icon name="edit_note" className="text-[12px] text-primary" />{line.note}</span>}
                      {line.issue && <p className="mt-1 flex items-center gap-1 font-body-sm text-body-sm text-error"><Icon name="warning" fill className="text-[14px]" />{line.issue.message}</p>}
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <bdi className="font-tabular-num-md text-tabular-num-md">{money(line.lineTotal, true)}</bdi>
                      <Stepper value={line.quantity} min={1} disabled={busy} onChange={(quantity) => apply(() => api.cart.update(line.lineId, { quantity }))} />
                    </div>
                  </div>
                </div>
              ))}
            </section>
           </div>
           <aside className="flex flex-col gap-space-md min-w-0 md:sticky md:top-20">
            <section className={CARD}>
              <Segment value={fulfillment} onChange={setFulfillment} options={[
                { value: "delivery", icon: "moped", label: delivery?.served ? <span>{t("توصيل", "Delivery")} (<bdi>{money(delivery.fee)}</bdi>)</span> : t("توصيل", "Delivery") },
                { value: "pickup", icon: "storefront", label: t("استلام (مجاني)", "Pickup (Free)") },
              ]} />
              {!pickup && (
                <div className="flex items-center gap-space-sm">
                  <span className="size-9 rounded-full bg-primary-fixed text-primary flex items-center justify-center shrink-0"><Icon name="location_on" className="text-[18px]" /></span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-label-sm text-label-sm text-on-surface-variant">{t("التوصيل إلى", "Deliver to")}</span>
                    <span className="block font-label-md text-label-md truncate">{address ? <Address value={address} /> : t("مفيش عنوان لسه", "No address yet")}</span>
                  </span>
                  <Link to="/addresses" className="font-label-md text-label-md text-primary shrink-0">{address ? t("تغيير", "Change") : t("إضافة", "Add")}</Link>
                </div>
              )}
            </section>
            <section className={cx(CARD, "!gap-space-xs")}>
              <span className="font-label-sm text-label-sm text-on-surface-variant">{t("العروض والكوبونات", "Promotions & Vouchers")}</span>
              {view.cart.coupon ? (
                <div className="flex items-center gap-space-sm rounded-lg bg-surface-container-low p-space-xs">
                  <span className="size-8 rounded-lg bg-tertiary text-on-tertiary flex items-center justify-center"><Icon name="confirmation_number" className="text-[18px]" /></span>
                  <span className="flex-1 flex items-center gap-space-xs"><bdi className="font-label-lg text-label-lg">{view.cart.coupon.code}</bdi><Pill tone="ok">{t("مطبق", "Applied")}</Pill></span>
                  <Button kind="tertiary" size="sm" busy={busy} onClick={() => apply(api.cart.removeCoupon)}>{t("إزالة", "Remove")}</Button>
                </div>
              ) : (
                <form className="flex gap-space-xs" onSubmit={(e) => { e.preventDefault(); if (code.trim()) apply(() => api.cart.coupon(code.trim())); }}>
                  <input className={cx(INPUT, "flex-1 px-space-md")} value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("كود الخصم", "Coupon code")} dir="auto" />
                  <Button type="submit" kind="tonal" busy={busy}>{t("تطبيق", "Apply")}</Button>
                </form>
              )}
            </section>
            <section className={cx(CARD, "!gap-space-xs")}>
              <h2 className="font-headline-md text-headline-md">{t("ملخص الدفع", "Payment Summary")}</h2>
              <Row label={t("المنتجات", "Items Subtotal")} value={shown.totals.totalBefore} />
              {shown.totals.discount > 0 && <Row label={t("الخصم", "Discount")} value={-shown.totals.discount} className="text-tertiary" />}
              {delivery && <Row label={`${t("رسوم التوصيل", "Delivery Fee")} (${L(delivery.zone)})`} value={shown.totals.deliveryFee} />}
              {!pickup && (
                <div className="flex flex-col gap-space-2xs pt-space-2xs">
                  <div className="flex items-center justify-between font-label-sm text-label-sm">
                    <span className="flex items-center gap-1"><Icon name="volunteer_activism" className="text-[16px] text-primary" />{t("إكرامية السواق (كلها ليه)", "Courier tip (100% goes to driver)")}</span>
                    {tip > 0 && <bdi dir="ltr">+{money(tip, true)}</bdi>}
                  </div>
                  <TipChips value={tip} onChange={setTip} />
                </div>
              )}
              <div className="mt-space-2xs rounded-lg bg-surface-container-low p-space-sm flex items-center justify-between">
                <span className="font-label-sm text-label-sm uppercase text-on-surface-variant">{t("الإجمالي", "Total due")}</span>
                <bdi className="font-headline-md text-headline-md">{money(total, true)}</bdi>
              </div>
            </section>
            <BottomBar>
              <Button className="w-full !justify-between !font-headline-md !text-[18px]" disabled={busy || priced.loading || blocking.length > 0} onClick={checkout}>
                <span className="flex items-center gap-space-xs"><Icon name="shopping_bag" />{t("إتمام الطلب", "Checkout")}</span>
                <span className="flex items-center gap-space-xs"><bdi className="font-tabular-num-lg text-tabular-num-lg">{money(total, true)}</bdi><Icon name="arrow_forward" className="rtl:-scale-x-100" /></span>
              </Button>
            </BottomBar>
           </aside>
          </div>
        )}
      </State>
    </>
  );
}

const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const Choice = ({ checked, onChange, title, text, end, disabled, name }) => (
  <label className={cx("flex items-center gap-space-sm p-space-sm rounded-lg cursor-pointer", checked ? "bg-surface-container-low" : "hover:bg-surface-container-low", disabled && "opacity-50")}>
    <input type="radio" name={name} className="sr-only peer" checked={checked} disabled={disabled} onChange={onChange} />
    <span className={cx("size-5 rounded-full flex items-center justify-center shrink-0 peer-focus-visible:ring-2 ring-primary", checked ? "bg-primary text-on-primary" : "bg-surface-container-highest text-transparent")}><Icon name="check" className="text-[14px]" /></span>
    <span className="flex-1 min-w-0">
      <span className="block font-label-md text-label-md">{title}</span>
      {text && <span className="block font-body-sm text-body-sm text-on-surface-variant">{text}</span>}
    </span>
    {end}
  </label>
);

const IconBox = ({ name }) => <span className="size-9 rounded-lg bg-surface-container flex items-center justify-center shrink-0"><Icon name={name} className="text-primary" /></span>;

export function Checkout() {
  const { t, L, money, user, settings, setCartView, refreshCart, notify, fail } = useApp();
  const desktop = useDesktop();
  const [couponBusy, runCoupon] = useAction();
  const { query } = useLocation();
  const [form, setForm] = useState(() => ({ fulfillment: query.get("fulfillment") === "pickup" ? "pickup" : "delivery", addressId: "", paymentMethod: "cash", tip: Math.max(0, Number(query.get("tip")) || 0), phone: user.phone ?? "", notes: readNotes(), cutlery: readCutlery(), scheduledFor: "", useWallet: false, cashAmount: "" }));
  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));
  const [busy, setBusy] = useState(false);
  const [later, setLater] = useState(false);
  const [changing, setChanging] = useState(false);
  const [customTip, setCustomTip] = useState(() => !TIPS.includes(form.tip));
  const [showNotes, setShowNotes] = useState(() => Boolean(readNotes()));
  const attempt = useRef(null);
  const pickup = form.fulfillment === "pickup";

  const base = useLoad(async () => {
    const [a, w] = await Promise.all([api.addresses.list(), api.wallet.mine()]);
    return { addresses: a.addresses, wallet: w.wallet };
  });
  useEffect(() => {
    const list = base.data?.addresses.filter((a) => a.isDeliverable);
    if (list?.length && !form.addressId) set("addressId", (list.find((a) => a.isDefault) ?? list[0])._id);
  }, [base.data]);

  const scheduled = form.scheduledFor ? new Date(form.scheduledFor).toISOString() : undefined;
  const quote = useLoad(
    () => api.cart.view({ fulfillment: form.fulfillment, addressId: pickup ? undefined : form.addressId, scheduledFor: scheduled }),
    [form.fulfillment, form.addressId, form.scheduledFor]
  );
  const view = quote.data;
  const tip = pickup ? 0 : Number(form.tip) || 0;
  const total = (view?.totals.totalPrice ?? 0) + tip;
  const walletPart = form.useWallet ? Math.min(base.data?.wallet.balance ?? 0, total) : 0;
  const due = Math.round((total - walletPart) * 100) / 100;
  const cashPart = form.paymentMethod === "card" ? Math.min(Math.max(0, Number(form.cashAmount) || 0), due) : 0;
  const payNow = Math.round((due - cashPart) * 100) / 100;
  const removeCoupon = () => runCoupon(async () => { setCartView(await api.cart.removeCoupon()); await quote.reload(); });
  const ready = view?.canCheckout && !quote.loading && !quote.error && (pickup || form.addressId) && (!later || scheduled);

  async function submit(event) {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    const body = {
      fulfillment: form.fulfillment,
      paymentMethod: form.paymentMethod,
      useWallet: form.useWallet,
      ...(pickup ? {} : { addressId: form.addressId }),
      ...(tip ? { tip } : {}),
      ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(form.cutlery === false ? { cutlery: false } : {}),
      ...(scheduled ? { scheduledFor: scheduled } : {}),
      ...(form.paymentMethod === "card" && Number(form.cashAmount) > 0 ? { cashAmount: Number(form.cashAmount) } : {}),
    };
    // نفس المفتاح لإعادة محاولة نفس الطلب، علشان ما يتعملش مرتين لو الرد ضاع
    const signature = JSON.stringify([body, view.cart.updatedAt]);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: newKey() };
    try {
      const result = await api.orders.checkout({ ...body, idempotencyKey: attempt.current.key });
      saveNotes(""); saveCutlery(true);
      if (result.url) { window.location.assign(result.url); return; } // صفحة Stripe
      notify(t("تم تأكيد طلبك 🎉", "Order placed 🎉"));
      await refreshCart().catch(() => {});
      navigate(result.orders?.length > 1 ? `/checkout/success?group=${result.orders[0].group?.id ?? ""}` : `/checkout/success?order=${result.order._id}`, { replace: true });
    } catch (error) {
      fail(error);
      quote.reload();
      setBusy(false);
    }
  }

  return (
    <>
      {!desktop && <TopBar back="/cart" center title={t("إتمام الطلب", "Checkout")} />}
      <State load={base}>
        {({ addresses, wallet }) => {
          const address = addresses.find((a) => a._id === form.addressId);
          const cash = form.paymentMethod === "cash";
          if (desktop) {
            return <CheckoutDesktop {...{ addresses, wallet, address, cash, form, set, later, setLater, customTip, setCustomTip, view, quote, pickup, tip, total, walletPart, due, cashPart, payNow, ready, busy, submit, removeCoupon, couponBusy }} />;
          }
          return (
          <form className="px-margin py-space-xs flex flex-col gap-space-md md:grid md:grid-cols-[minmax(0,1fr)_380px] md:items-start md:gap-space-lg" onSubmit={submit}>
           <div className="flex flex-col gap-space-md min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-space-xs font-label-md text-label-md"><span className="size-5 rounded-full bg-primary text-on-primary flex items-center justify-center font-label-sm text-label-sm">1</span>{t("راجع وادفع", "Review & Pay")}</span>
              <span className="flex items-center gap-1 font-label-sm text-label-sm text-on-surface-variant"><Icon name="shield" className="text-[16px] text-tertiary" />{t("دفع آمن", "Secure checkout")}</span>
            </div>
            <section className={cx(CARD, "!p-space-xs")}>
              <Segment value={form.fulfillment} onChange={(v) => set("fulfillment", v)} options={[{ value: "delivery", label: t("توصيل", "Delivery"), icon: "moped" }, { value: "pickup", label: t("استلام", "Pickup"), icon: "shopping_bag" }]} />
            </section>
            <section className={CARD}>
              {!pickup && (
                <>
                  <div className="flex items-start gap-space-sm">
                    <IconBox name="location_on" />
                    <div className="flex-1 min-w-0">
                      <p className="font-headline-md text-headline-md truncate">{address ? <bdi>{address.line1}</bdi> : t("اختار عنوان", "Choose an address")}</p>
                      {address && <p className="font-body-sm text-body-sm text-on-surface-variant truncate"><Address value={address} /></p>}
                    </div>
                    {addresses.length > 0 && <button type="button" className="font-label-md text-label-md text-primary shrink-0" onClick={() => setChanging(!changing)}>{changing ? t("تم", "Done") : t("تغيير", "Change")}</button>}
                  </div>
                  {(changing || !address) && (
                    <div className="flex flex-col gap-space-2xs">
                      {addresses.map((a) => (
                        <Choice key={a._id} name="address" disabled={!a.isDeliverable} checked={form.addressId === a._id} onChange={() => { set("addressId", a._id); setChanging(false); }}
                          title={<span className="flex items-center gap-2"><Icon name={addressIcon(a.label)} className="text-primary text-[18px]" />{addressTitle(t, a)}</span>}
                          text={<><Address value={a} />{!a.isDeliverable && <span className="block text-error">{t("خارج التغطية", "Not deliverable")}</span>}</>} />
                      ))}
                      <Link to="/addresses" className="flex items-center gap-1 text-primary font-label-md text-label-md w-fit"><Icon name="add_location_alt" />{t("إضافة عنوان", "Add an address")}</Link>
                    </div>
                  )}
                  {address?.location && <MapView key={address._id} point={address.location} className="h-28 rounded-lg" />}
                </>
              )}
              <label className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm h-11">
                <Icon name="call" className="text-[18px]" />
                <input className="flex-1 min-w-0 bg-transparent outline-none" aria-label={t("رقم التليفون", "Phone")} placeholder={t("رقم التليفون", "Phone number")} value={form.phone} onChange={(e) => set("phone", e.target.value)} dir="ltr" type="tel" />
                {user.phoneVerified && form.phone === user.phone && <Pill tone="solidOk" icon="check_circle">{t("موثق", "Verified")}</Pill>}
              </label>
            </section>
            <section className={CARD}>
              <div className="flex items-center gap-space-sm">
                <IconBox name="schedule" />
                <div className="flex-1">
                  <p className="font-label-lg text-label-lg">{later ? t("ميعاد محدد", "Scheduled") : t("في أقرب وقت", "As soon as possible")}</p>
                  {!later && view?.delivery?.served && !pickup && <p className="font-body-sm text-body-sm text-on-surface-variant">{t("الوصول خلال حوالي", "Estimated arrival in")} {view.delivery.etaMinutes} {t("دقيقة", "mins")}</p>}
                </div>
                {!later && <span className="bg-surface-container px-2 py-0.5 rounded font-label-sm text-label-sm text-primary">{t("الأسرع", "Fastest")}</span>}
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-container-low px-space-sm py-space-xs">
                <span className="text-on-surface-variant">{later ? t("عايزه دلوقتي؟", "Want it now?") : t("عايزه في وقت تاني؟", "Need it scheduled for later?")}</span>
                <button type="button" className="font-label-md text-label-md text-primary" onClick={() => { if (later) set("scheduledFor", ""); setLater(!later); }}>{later ? t("أقرب وقت", "ASAP") : t("حدد ميعاد", "Select Slot")}</button>
              </div>
              {later && <Field label={t("اليوم والساعة", "Day and time")} type="datetime-local" required value={form.scheduledFor} onChange={(e) => set("scheduledFor", e.target.value)} />}
            </section>
            {!pickup && (
              <section className={CARD}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-headline-md text-headline-md"><Icon name="volunteer_activism" className="text-primary" />{t("ادعم السواق", "Support your courier")}</h2>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">{t("100% للسواق", "100% goes to driver")}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[...TIPS, "custom"].map((v) => {
                    const on = v === "custom" ? customTip : !customTip && tip === v;
                    return (
                      <button key={v} type="button" aria-pressed={on} onClick={() => { setCustomTip(v === "custom"); if (v !== "custom") set("tip", v); }}
                        className={cx("min-h-10 rounded-lg font-label-md text-label-md", on ? "bg-primary text-on-primary shadow-sm" : "bg-surface-container text-on-surface-variant")}>
                        {v === "custom" ? t("مبلغ", "Custom") : <bdi>{money(v)}</bdi>}
                      </button>
                    );
                  })}
                </div>
                {customTip && <Field label={t("مبلغ الإكرامية", "Tip amount")} type="number" min="0" step="1" value={form.tip} onChange={(e) => set("tip", e.target.value)} />}
              </section>
            )}
            <section className={CARD}>
              <h2 className="font-headline-md text-headline-md">{t("طريقة الدفع", "Payment Breakdown")}</h2>
              {wallet.balance > 0 && (
                <div className="flex items-center gap-space-sm p-space-sm rounded-lg bg-surface-container-low">
                  <IconBox name="account_balance_wallet" />
                  <span className="flex-1"><span className="block font-label-md text-label-md">{t("محفظة Paprika", "Paprika Wallet")}</span><span className="font-body-sm text-body-sm text-on-surface-variant">{t("الرصيد", "Available balance")}: <bdi>{money(wallet.balance, true)}</bdi></span></span>
                  <Switch on={form.useWallet} onChange={(v) => set("useWallet", v)} label={t("استخدم رصيد المحفظة", "Use wallet balance")} />
                </div>
              )}
              {form.useWallet && <div className="flex items-center justify-between px-space-xs font-label-sm text-label-sm uppercase text-on-surface-variant"><span>{t("المتبقي", "Remaining to pay")}</span><bdi className="font-tabular-num-md text-tabular-num-md text-primary">{money(due, true)}</bdi></div>}
              <div className="flex flex-col gap-space-2xs">
                <Choice name="payment" checked={!cash} onChange={() => set("paymentMethod", "card")} title={<span className="flex items-center gap-2">{t("كارت بنكي", "Credit or Debit Card")}<span className="bg-surface-container px-1.5 rounded font-label-sm text-label-sm">Stripe</span></span>} text={t("الدفع على صفحة Stripe الآمنة", "Paid on the secure Stripe page")} end={<Icon name="credit_card" className="text-on-surface-variant" />} />
                <Choice name="payment" checked={cash} onChange={() => set("paymentMethod", "cash")} title={t("كاش عند الاستلام", "Cash on Delivery (COD)")} text={settings?.requireVerifiedPhoneForCash ? t("محتاج رقم تليفون موثق", "Verified phone required") : t("ادفع للسواق وقت الاستلام", "Pay the driver upon receipt")} end={<Icon name="payments" className="text-on-surface-variant" />} />
              </div>
              {cash && settings?.requireVerifiedPhoneForCash && !user.phoneVerified && <Banner tone="warn">{t("الدفع كاش يحتاج رقم تليفون موثق", "Cash needs a verified phone number")}</Banner>}
              {!cash && <Field label={t("جزء تدفعه كاش (اختياري)", "Part to pay in cash (optional)")} type="number" min="0" step="0.01" icon="call_split" value={form.cashAmount} onChange={(e) => set("cashAmount", e.target.value)} />}
            </section>
            <section className={CARD}>
              <button type="button" className="flex items-center gap-space-xs text-start" aria-expanded={showNotes} onClick={() => setShowNotes(!showNotes)}>
                <Icon name="edit_note" /><span className="flex-1 font-label-lg text-label-lg">{t("تعليمات للسواق والمطبخ", "Instructions for Driver & Kitchen")} <span className="font-label-sm text-label-sm text-on-surface-variant">({t("اختياري", "Optional")})</span></span>
                <Icon name={showNotes ? "expand_less" : "expand_more"} />
              </button>
              <label className="flex items-center justify-between gap-space-sm"><span className="flex items-center gap-space-xs font-body-md"><Icon name="eco" className="text-tertiary" />{t("مناديل وأدوات أكل", "Include napkins & cutlery")}</span><Switch on={form.cutlery !== false} label={t("مناديل وأدوات أكل", "Include napkins & cutlery")} onChange={(v) => { set("cutlery", v); saveCutlery(v); }} /></label>
              {showNotes && <textarea className="w-full h-20 p-space-sm rounded-lg bg-surface-container-high outline-none resize-none" value={form.notes} maxLength={300} onChange={(e) => set("notes", e.target.value)} />}
            </section>
           </div>
           <aside className="flex flex-col gap-space-md min-w-0 md:sticky md:top-20">
            {quote.loading && <div className="flex justify-center text-primary"><Spinner className="size-8" /></div>}
            {quote.error && <Banner tone="error">{quote.error.message}</Banner>}
            {view?.blockers.map((b, i) => <Banner key={i} tone="warn">{b.message}</Banner>)}
            {view && (
              <section className={cx(CARD, "!gap-space-xs")}>
                <h2 className="font-headline-md text-headline-md">{t("ملخص الطلب", "Order Summary")}</h2>
                <Row label={`${t("المنتجات", "Basket Subtotal")} (${view.cart.itemCount})`} value={view.totals.totalBefore} />
                {view.totals.discount > 0 && <Row label={t("الخصم", "Discount")} value={-view.totals.discount} className="text-tertiary" />}
                {!pickup && <Row label={`${t("رسوم التوصيل", "Delivery Fee")}${view.delivery ? ` (${L(view.delivery.zone)})` : ""}`} value={view.totals.deliveryFee} />}
                {tip > 0 && <Row label={t("إكرامية السواق", "Courier Support Tip")} value={tip} />}
                <Row label={t("الإجمالي", "Gross Total")} value={total} className="font-label-md text-label-md" />
                {walletPart > 0 && <Row label={t("من المحفظة", "Paprika Wallet Credit")} value={-walletPart} className="bg-tertiary/10 text-tertiary rounded-lg p-space-xs" />}
                {cashPart > 0 && <Row label={t("كاش عند الاستلام", "Cash at the door")} value={cashPart} />}
                <div className="flex items-center justify-between gap-2 pt-space-2xs">
                  <span className="font-headline-md text-headline-md">{cash ? t("المطلوب كاش", "Amount in Cash") : t("المطلوب بالكارت", "Amount via Card")}</span>
                  <bdi className="font-headline-lg text-headline-lg text-primary">{money(payNow, true)}</bdi>
                </div>
              </section>
            )}
            <BottomBar>
              <Button type="submit" className="w-full !justify-between !font-headline-md !text-[18px]" busy={busy} disabled={!ready}>
                <span>{t("تأكيد الطلب", "Place Order")}</span>
                <span className="flex items-center gap-space-xs"><bdi className="font-tabular-num-lg text-tabular-num-lg">{money(due, true)}</bdi><Icon name="arrow_forward" className="rtl:-scale-x-100" /></span>
              </Button>
            </BottomBar>
           </aside>
          </form>
          );
        }}
      </State>
    </>
  );
}

