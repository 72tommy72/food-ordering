/* C12 Rate · C13 Report · C14 Help · C15 Report conversation · C25 Change order · C26 Chat · C27 Tip */
import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate } from "../../router.js";
import { Banner, Button, Empty, Field, Icon, INPUT, Link, OrderNo, Pill, Spinner, State, Stepper, Thumb, buttonClass, cx, useAction, areaLabel } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";

const Crumbs = ({ items }) => (
  <nav className="hidden md:flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant flex-wrap">
    {items.map(([label, to], i) => <span key={i} className="flex items-center gap-space-xs">{i > 0 && <Icon name="chevron_right" className="text-[16px] rtl:-scale-x-100" />}{to ? <Link to={to}>{label}</Link> : <span className="text-primary">{label}</span>}</span>)}
  </nav>
);
const Wrap = ({ children, narrow }) => <div className={cx("py-space-sm flex flex-col gap-space-md md:py-space-lg", narrow ? "mx-auto w-full max-w-[760px] px-gutter" : "page-container")}>{children}</div>;
const Stars = ({ value, onChange, size = "text-[32px]" }) => (
  <div className="flex gap-1" role="radiogroup">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n}`} onClick={() => onChange(value === n ? 0 : n)} className="text-[#f59e0b]"><StarIcon state={n <= value ? "full" : "empty"} className={size} /></button>)}</div>
);
const useOrder = (id) => useLoad(() => api.orders.one(id).then((d) => d.order), [id]);
const short = (o) => `#${o.orderNumber}`;

/* ------------------------------------------------------------ C12 */
const FOOD_TAG = [["محتاج تحسين", "Needs work"], ["مش أوي", "Not great"], ["كويس", "Good"], ["جميل!", "Great! Fresh & piping hot"], ["ممتاز!", "Outstanding!"]];
const DRIVER_TAG = [["مش كويس", "Not great"], ["مقبول", "Okay"], ["كويس", "Good"], ["محترم ووصل في معاده", "Polite & arrived on time"], ["ممتاز!", "Outstanding!"]];
export function Rate({ id }) {
  const { t, L, money, notify } = useApp();
  const load = useOrder(id);
  const [restaurant, setRestaurant] = useState(0);
  const [driver, setDriver] = useState(0);
  const [comment, setComment] = useState("");
  const [dish, setDish] = useState({});
  const [dishText, setDishText] = useState({});
  const [busy, run] = useAction();
  return (
    <>
      <TopBar back={`/orders/${id}`} title={t("قيّم طلبك", "Rate Your Order")} end={null} quiet />
      <State load={load}>
        {(o) => o.rating || !o.canRate ? (
          <Empty icon="star" title={o.rating ? t("شكراً على تقييمك", "Thanks for your rating") : t("التقييم مقفول لهذا الطلب", "Ratings are closed for this order")} text={o.rating ? `${o.rating.restaurant}★${o.rating.driver ? ` · ${o.rating.driver}★` : ""}` : t("التقييم متاح ١٤ يوم بعد التسليم", "Ratings close 14 days after delivery")}><Link to={`/orders/${id}`} className={buttonClass("primary", "md")}>{t("رجوع للطلب", "Back to order")}</Link></Empty>
        ) : (
          <Wrap narrow>
            <Crumbs items={[[t("طلباتي", "My Orders"), "/orders"], [short(o), `/orders/${id}`], [t("قيّم", "Rate Your Order")]]} />
            <header className="flex items-start justify-between gap-space-md flex-wrap"><div><p className="flex items-center gap-1 text-primary font-label-sm text-label-sm uppercase"><Icon name="verified" className="text-[14px]" />{t("تقييم عميل موثّق", "Verified diner review")}</p><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("قيّم طلبك", "Rate Your Order")}</h1><p className="text-on-surface-variant">{t("طلب", "Order")} <OrderNo order={o} /> · {L(o.restaurant)}</p></div></header>
            <section className="card p-space-lg flex flex-col gap-space-md"><div className="flex items-center gap-space-sm"><span className="size-14 rounded-xl bg-primary-fixed text-primary flex items-center justify-center"><Icon name="restaurant" /></span><div><p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("تجربة المطعم", "Restaurant experience")}</p><p className="font-headline-md text-headline-md">{L(o.restaurant)}</p><p className="text-on-surface-variant font-body-sm">{L(o.branch)}</p></div></div>
              <p className="font-label-lg text-label-lg">{t("إيه رأيك في الأكل والخدمة؟", "How was the food and kitchen service?")}</p>
              <div className="flex items-center gap-space-sm flex-wrap"><Stars value={restaurant} onChange={setRestaurant} />{restaurant > 0 && <span className="px-3 py-1 rounded-lg bg-surface-container font-label-sm text-label-sm">{t(...FOOD_TAG[restaurant - 1])}</span>}</div></section>
            {o.delivery?.driverName && <section className="card p-space-lg flex flex-col gap-space-md"><div className="flex items-center gap-space-sm"><span className="size-14 rounded-full bg-surface-container flex items-center justify-center"><Icon name="two_wheeler" /></span><div><p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("المندوب", "Courier partner")}</p><p className="font-headline-md text-headline-md">{o.delivery.driverName}</p></div></div><p className="font-label-lg text-label-lg">{t("التوصيل كان عامل إزاي؟", "How was the delivery?")}</p>
              <div className="flex items-center gap-space-sm flex-wrap"><Stars value={driver} onChange={setDriver} />{driver > 0 && <span className="px-3 py-1 rounded-lg bg-surface-container font-label-sm text-label-sm">{t(...DRIVER_TAG[driver - 1])}</span>}</div></section>}
            {o.delivery?.driverName && <section className="card p-space-lg flex items-center justify-between gap-space-md flex-wrap"><div><p className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="payments" className="text-primary" />{t(`إكرامية لـ ${o.delivery.driverName}؟`, `Add an extra tip for ${o.delivery.driverName}?`)}</p><p className="text-on-surface-variant font-body-sm">{t("١٠٠٪ بتروح للمندوب", "100% goes to the courier")}</p></div><Link to={`/orders/${id}/tip`} className={buttonClass("tonal", "md")}>{t("ادّي إكرامية", "Tip driver")}</Link></section>}
            <section className="card p-space-lg flex flex-col gap-space-xs"><div className="flex justify-between"><h2 className="font-headline-md text-headline-md">{t("رأيك العام وتعليقك", "Overall feedback & comments")}</h2><span className="font-label-sm text-label-sm text-on-surface-variant">{comment.length} / 500</span></div><textarea className={cx(INPUT, "h-32 py-3 resize-none")} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t("اكتب رأيك…", "Tell others what you thought…")} /></section>
            <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex justify-between items-center"><div><h2 className="font-headline-md text-headline-md">{t("قيّم الأطباق", "Review the dishes")}</h2><p className="font-body-sm text-on-surface-variant">{t("قيّم أصناف معينة من الطلب", "Rate specific items from this order")}</p></div><Pill>{Object.values(dish).filter(Boolean).length} / {o.items.length}</Pill></div>
              {o.items.map((l) => <div key={l.productId} className="rounded-xl bg-surface-container p-space-sm flex flex-col gap-space-xs"><div className="flex items-center gap-space-sm"><Thumb src={l.image} className="size-14" /><div className="flex-1 min-w-0"><p className="font-label-lg text-label-lg">{L(l)}</p><p className="font-body-sm text-on-surface-variant">{money(l.unitPrice)}</p></div><Stars size="text-[24px]" value={dish[l.productId] ?? 0} onChange={(v) => setDish({ ...dish, [l.productId]: v })} /></div>{dish[l.productId] > 0 && <input className="h-10 rounded-lg bg-surface-container-lowest px-3 outline-none" maxLength={500} placeholder={t("تعليق على الطبق (اختياري)", "Comment on this dish (optional)")} value={dishText[l.productId] ?? ""} onChange={(e) => setDishText({ ...dishText, [l.productId]: e.target.value })} />}</div>)}</section>
            <section className="card p-space-md flex items-center justify-between gap-space-md flex-wrap"><p className="flex items-center gap-space-xs font-body-sm text-on-surface-variant"><Icon name="lock" className="text-[16px]" />{t("تقييمك هيتنشر باسمك", "Your verified review will be published under your name")}</p><div className="flex gap-space-sm"><Link to={`/orders/${id}`} className={buttonClass("tonal", "md")}>{t("بعدين", "Skip for now")}</Link>
              <Button busy={busy} disabled={!restaurant} iconEnd="arrow_forward" onClick={() => run(async () => {
                await api.orders.rate(id, { restaurant, ...(driver ? { driver } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}) });
                for (const [productId, rating] of Object.entries(dish)) if (rating) { try { await api.reviews.product(productId, { rating, ...(dishText[productId]?.trim() ? { comment: dishText[productId].trim() } : {}) }); } catch { /* موجود قبل كده */ } }
                notify(t("شكراً على تقييمك", "Thanks for your review")); navigate(`/orders/${id}`);
              })}>{t("ابعت التقييم", "Submit Review")}</Button></div></section>
          </Wrap>
        )}
      </State>
    </>
  );
}

/* ------------------------------------------------------------ C13 */
const CATS = [["missing_item", "inventory_2", "ناقص حاجة", "Something missing", true], ["wrong_item", "swap_horiz", "صنف غلط", "Wrong item", true], ["quality", "sentiment_dissatisfied", "جودة الأكل", "Food quality", true], ["late", "schedule", "تأخير", "Late delivery"], ["damaged", "inventory", "تغليف تالف", "Damaged package", true], ["driver", "two_wheeler", "مشكلة مع المندوب", "Driver issue"], ["payment", "credit_card", "مشكلة دفع", "Payment issue"], ["other", "more_horiz", "حاجة تانية", "Other"]];
export function Report({ id }) {
  const { t, L, money, notify } = useApp();
  const load = useOrder(id);
  const [category, setCategory] = useState("missing_item");
  const [picked, setPicked] = useState({});
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState([]);
  const [busy, run] = useAction();
  const file = useRef(null);
  const withItems = CATS.find((c) => c[0] === category)?.[4];
  const send = (o) => run(async () => {
    const items = withItems ? Object.entries(picked).filter(([, q]) => q > 0).map(([productId, quantity]) => ({ productId, quantity })) : [];
    let body;
    if (photos.length) { body = new FormData(); body.set("orderId", o._id); body.set("category", category); body.set("description", description); if (items.length) body.set("items", JSON.stringify(items)); photos.forEach((p) => body.append("photos", p)); }
    else body = { orderId: o._id, category, description, ...(items.length ? { items } : {}) };
    try { const d = await api.issues.create(body); navigate(`/help/${d.issue._id}`); }
    catch (error) {
      if (error.code === "ISSUE_EXISTS") { const d = await api.issues.list({ orderId: o._id }); if (d.issues[0]) return navigate(`/help/${d.issues[0]._id}`); }
      throw error;
    }
  });
  return (
    <>
      <TopBar back={`/orders/${id}`} title={t("بلّغ عن مشكلة", "Report a Problem")} end={null} quiet />
      <State load={load}>
        {(o) => !o.canReport ? <Empty icon="report_off" title={t("مش ممكن الإبلاغ عن الطلب ده", "This order can't be reported")} text={t("ممكن الإبلاغ لمدة ٧ أيام بعد التسليم أو الإلغاء", "Problems can be reported for 7 days after delivery or cancellation")} /> : (
          <Wrap>
            <Crumbs items={[[t("المساعدة", "Help Center"), "/help"], [short(o), `/orders/${id}`], [t("بلّغ عن مشكلة", "Report a Problem")]]} />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[1fr_380px] lg:items-start">
              <div className="flex flex-col gap-space-lg">
                <header><span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-fixed text-primary font-label-sm text-label-sm uppercase"><span className="size-1.5 rounded-full bg-primary" />{t("تصعيد للدعم", "Concierge escalation")}</span><h1 className="hidden md:block font-headline-xl text-headline-xl mt-space-xs">{t("بلّغ عن مشكلة في طلبك", "Report an issue with your order")}</h1><p className="text-on-surface-variant">{t("اختار اللي حصل واكتب التفاصيل عشان نحلها بسرعة.", "Select what went wrong and add details so our concierge can resolve it quickly.")}</p></header>
                <section className="flex flex-col gap-space-sm"><h2 className="flex justify-between font-label-lg text-label-lg"><span>1 · {t("السبب الأساسي", "Primary reason for report")}</span><span className="text-on-surface-variant font-label-sm">{t("مطلوب", "Required")}</span></h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-space-xs">{CATS.map(([k, icon, ar, en]) => <button key={k} type="button" aria-pressed={category === k} onClick={() => setCategory(k)} className={cx("rounded-xl p-space-sm text-start flex flex-col gap-space-xs border transition-colors", category === k ? "bg-primary-fixed border-primary" : "bg-surface-container-lowest border-surface-container")}><span className="flex justify-between"><Icon name={icon} className="text-primary" /><span className={cx("size-4 rounded-full border-2", category === k ? "bg-primary border-primary" : "border-outline-variant")} /></span><span className="font-label-lg text-label-lg">{t(ar, en)}</span></button>)}</div></section>
                {withItems && <section className="flex flex-col gap-space-sm"><h2 className="flex justify-between font-label-lg text-label-lg"><span>2 · {t("أنهي الأصناف؟", "Which items were affected?")}</span><button type="button" className="text-primary font-label-sm" onClick={() => setPicked(Object.fromEntries(o.items.map((l) => [l.productId, l.quantity])))}>{t("اختار الكل", "Select all")}</button></h2>
                  {o.items.map((l) => { const on = picked[l.productId] > 0; return <div key={l.productId} className="card p-space-sm flex items-center gap-space-sm"><input type="checkbox" className="size-5 accent-[var(--color-primary)]" checked={on} onChange={(e) => setPicked({ ...picked, [l.productId]: e.target.checked ? l.quantity : 0 })} aria-label={L(l)} /><Thumb src={l.image} className="size-14" /><div className="flex-1 min-w-0"><p className="font-label-lg text-label-lg truncate">{L(l)}</p><p className="font-body-sm text-on-surface-variant">{money(l.unitPrice)}</p></div><Stepper value={picked[l.productId] ?? 0} min={0} max={l.quantity} disabled={!on} onChange={(v) => setPicked({ ...picked, [l.productId]: v })} /></div>; })}</section>}
                <section className="flex flex-col gap-space-xs"><h2 className="flex justify-between font-label-lg text-label-lg"><span>{withItems ? 3 : 2} · {t("وصف المشكلة", "Detailed description")}</span><span className="text-on-surface-variant font-label-sm">{description.length} / 1000</span></h2><textarea className={cx(INPUT, "h-36 py-3 resize-none")} minLength={5} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("اشرح المشكلة بالتفصيل…", "Describe the problem in detail (e.g. missing sauces, damaged box)…")} /></section>
                <section className="flex flex-col gap-space-sm"><h2 className="flex justify-between font-label-lg text-label-lg"><span>{withItems ? 4 : 3} · {t("صور للإثبات", "Evidence & photos")}</span><span className="flex items-center gap-1 text-tertiary font-label-sm"><Icon name="bolt" className="text-[14px]" />{t("بتسرّع الاسترداد", "Speeds up your refund")}</span></h2>
                  <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { setPhotos([...photos, ...e.target.files].slice(0, 3)); e.target.value = ""; }} />
                  {!photos.length ? <button type="button" onClick={() => file.current.click()} className="card p-space-lg flex flex-col items-center gap-space-xs text-center"><span className="size-12 rounded-full bg-primary-fixed text-primary flex items-center justify-center"><Icon name="add_a_photo" /></span><span className="font-label-lg text-label-lg">{t("ارفع صور (حد أقصى ٣)", "Upload photo evidence (up to 3)")}</span><span className="text-on-surface-variant font-body-sm">{t("صور واضحة للأكل أو التغليف بتسرّع الحل", "Clear photos of food or packaging help us refund faster")}</span></button>
                    : <div className="grid grid-cols-3 gap-space-xs">{photos.map((p, i) => <div key={i} className="relative aspect-[4/3] rounded-lg overflow-hidden bg-surface-container"><img src={URL.createObjectURL(p)} alt="" className="size-full object-cover" /><button type="button" aria-label={t("حذف", "Remove")} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="absolute top-1 end-1 size-7 rounded-full bg-inverse-surface/70 text-inverse-on-surface flex items-center justify-center"><Icon name="close" className="text-[16px]" /></button></div>)}{photos.length < 3 && <button type="button" onClick={() => file.current.click()} className="aspect-[4/3] rounded-lg bg-surface-container flex flex-col items-center justify-center text-on-surface-variant"><Icon name="add" />{t("أضف", "Add more")}</button>}</div>}</section>
                <div className="flex gap-space-sm flex-wrap"><Button className="flex-1 min-w-[220px]" busy={busy} icon="send" disabled={description.trim().length < 5} onClick={() => send(o)}>{t("ابعت البلاغ", "Submit Report & Open Ticket")}</Button><Link to={`/orders/${id}`} className={buttonClass("tonal", "lg")}>{t("إلغاء", "Cancel & Return to Order")}</Link></div>
              </div>
              <aside className="flex flex-col gap-space-md lg:sticky lg:top-24">
                <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex justify-between"><div><p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("ملخص الطلب", "Order summary")}</p><p className="font-headline-lg text-headline-lg">{t("طلب", "Order")} {short(o)}</p></div><Pill tone="solidOk">{t("اتسلم", "Delivered")}</Pill></div>
                  <div className="rounded-lg bg-surface-container p-space-sm"><p className="font-label-lg text-label-lg">{L(o.restaurant)}</p><p className="font-body-sm text-on-surface-variant">{L(o.branch)}</p></div>
                  <ul className="flex flex-col gap-1">{o.items.map((l) => <li key={l.productId} className="flex justify-between"><span>{l.quantity}× {L(l)}</span><bdi>{money(l.lineTotal)}</bdi></li>)}</ul>
                  <div className="border-t border-surface-container pt-space-xs flex justify-between items-end"><span className="font-label-sm text-on-surface-variant uppercase">{t("الإجمالي", "Total paid")}</span><bdi className="font-headline-lg text-headline-lg text-primary">{money(o.totalPrice, true)}</bdi></div></section>
                <section className="rounded-xl bg-surface-container p-space-md flex gap-space-sm"><span className="size-10 rounded-full bg-primary-fixed text-primary flex items-center justify-center shrink-0"><Icon name="verified" /></span><div><p className="font-label-lg text-label-lg">{t("ضمان الجودة", "Quality promise")}</p><p className="font-body-sm text-on-surface-variant">{t("بنراجع البلاغات الموثقة بسرعة، والرصيد بيرجع لمحفظتك أو للكارت.", "Verified issues are reviewed quickly. Credits and refunds go to your wallet or card.")}</p></div></section>
              </aside>
            </div>
          </Wrap>
        )}
      </State>
    </>
  );
}

/* ------------------------------------------------------------ C14 */
const CAT = Object.fromEntries(CATS.map(([k, , ar, en]) => [k, [ar, en]]));
export const IssueStatus = ({ status }) => { const { t } = useApp(); const m = { open: ["مفتوح", "Open", "bg-primary-fixed text-primary"], in_review: ["تحت المراجعة", "Under Review", "bg-primary-fixed text-primary"], resolved: ["اتحل", "Resolved", "bg-tertiary-fixed text-on-tertiary-fixed"], rejected: ["مرفوض", "Closed", "bg-surface-container-high"] }[status] ?? [status, status, "bg-surface-container"]; return <span className={cx("inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label-sm text-label-sm", m[2])}>{t(m[0], m[1])}</span>; };
const FAQ = [["الاسترداد والمحفظة بيشتغلوا إزاي؟", "How do refunds and wallet credits work?", "الاسترداد بيرجع لمحفظتك أو للكارت اللي دفعت بيه، والرصيد بيتخصم تلقائي في الطلب الجاي.", "Refunds go to your wallet or the card you paid with. Wallet credit applies automatically at your next checkout."], ["الأكل وصل بارد أو تالف؟", "What if my food is cold or damaged?", "بلّغ عن الطلب في خلال ٧ أيام وارفع صور، وفريق الدعم هيرد عليك.", "Report the order within 7 days with photos and our team will reply in the conversation."], ["أقدر ألغي بعد ما المطبخ يبدأ؟", "Can I cancel once the kitchen starts?", "الإلغاء متاح قبل ما المطعم يقبل الطلب فقط.", "You can cancel until the restaurant accepts your order."], ["الدعم بيرد في قد إيه؟", "How long does support take to respond?", "الأغلب في دقايق، وبتوصلك إشعارات بالرد.", "Usually within minutes - you get a notification for every reply."], ["لو المندوب اتأخر؟", "What if my driver is delayed?", "تابع الطلب لحظة بلحظة، ولو التأخير كبير بلّغ عن الطلب.", "Follow live tracking; if it is badly late, report the order."]];
export function Help() {
  const { t, L, date } = useApp();
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(-1);
  const issues = useLoad(() => api.issues.list({ limit: 50 }));
  const recent = useLoad(() => api.orders.list({ scope: "past", limit: 5 }).catch(() => null));
  const list = (issues.data?.issues ?? []).filter((i) => !status || (status === "closed" ? i.status === "rejected" : i.status === status || (status === "in_review" && i.status === "open")));
  const count = (s) => (issues.data?.issues ?? []).filter((i) => (s === "closed" ? i.status === "rejected" : s === "in_review" ? ["open", "in_review"].includes(i.status) : i.status === s)).length;
  const reportable = (recent.data?.orders ?? []).find((o) => o.canReport);
  return (
    <>
      <TopBar back="/account" title={t("المساعدة وبلاغاتي", "Help & Support")} end={null} quiet />
      <Wrap>
        <header className="flex items-end justify-between gap-space-md flex-wrap"><div><p className="hidden md:flex items-center gap-1 text-primary font-label-sm uppercase"><Icon name="support_agent" className="text-[16px]" />{t("مركز الحل", "Resolution concierge")}</p><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("المساعدة والدعم / بلاغاتي", "Help & Support / My Reports")}</h1><p className="text-on-surface-variant">{t("تابع بلاغاتك أو بلّغ عن مشكلة جديدة أو اقرا الأسئلة الشائعة.", "Track existing tickets, report a new order issue, or browse frequent answers.")}</p></div><span className="inline-flex items-center gap-space-xs rounded-lg bg-surface-container px-space-md py-space-xs font-label-sm"><span className="size-2 rounded-full bg-tertiary" />{t("الدعم متاح", "Desk Active")}</span></header>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[420px_1fr] lg:items-start">
          <div className="flex flex-col gap-space-md">
            <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex gap-space-sm"><span className="size-12 rounded-xl bg-primary-fixed text-primary flex items-center justify-center"><Icon name="assignment_late" /></span><div><h2 className="font-headline-md text-headline-md">{t("محتاج مساعدة في طلب حديث؟", "Need help with a recent order?")}</h2><p className="text-on-surface-variant font-body-sm">{t("اختار طلب من آخر ٧ أيام.", "Select a recent order to file a claim.")}</p></div></div>
              {reportable ? <div className="rounded-lg bg-surface-container p-space-sm flex items-center justify-between gap-space-sm"><div className="min-w-0"><p className="font-label-sm text-primary uppercase">{t("آخر طلب", "Latest order")}</p><p className="font-label-lg truncate">{L(reportable.restaurant)}</p><p className="font-body-sm text-on-surface-variant"><OrderNo order={reportable} /></p></div><Link to={`/orders/${reportable._id}/report`} className={buttonClass("primary", "sm")}>{t("بلّغ عن الطلب", "Report This Order")}</Link></div> : <p className="text-on-surface-variant font-body-sm">{recent.loading ? "" : t("مفيش طلبات تقدر تبلّغ عنها حالياً", "No recent orders to report")}</p>}
              <Link to="/orders" className="text-primary font-label-lg text-label-lg">{t("شوف الطلبات القديمة", "Browse older orders")} →</Link></section>
            <section className="card p-space-lg flex flex-col gap-space-sm"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="quiz" className="text-primary" />{t("الأسئلة الشائعة", "Frequently Asked Questions")}</h2>
              {FAQ.map(([qa, qe, aa, ae], i) => <div key={i} className="rounded-lg bg-surface-container"><button type="button" className="w-full min-h-12 px-space-sm flex items-center justify-between text-start font-label-lg" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>{t(qa, qe)}<Icon name={open === i ? "expand_less" : "expand_more"} /></button>{open === i && <p className="px-space-sm pb-space-sm text-on-surface-variant">{t(aa, ae)}</p>}</div>)}</section>
            <section className="rounded-xl bg-surface-container p-space-lg flex flex-col gap-space-sm"><div className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-surface-container-lowest text-primary flex items-center justify-center"><Icon name="headset_mic" /></span><div><p className="font-headline-md text-headline-md">{t("لسه محتاج مساعدة؟", "Still need help?")}</p><p className="text-on-surface-variant font-body-sm">{t("كلّم الدعم ٢٤/٧", "Chat with 24/7 concierge")}</p></div></div>
              <div className="grid grid-cols-2 gap-space-xs"><Link to={reportable ? `/orders/${reportable._id}/report` : "/orders"} className={buttonClass("primary", "md")}><Icon name="chat" className="text-[18px]" />{t("ابدأ محادثة", "Start Live Chat")}</Link><a href="tel:+20227914000" className={buttonClass("tonal", "md")}><Icon name="call" className="text-[18px]" /><bdi dir="ltr">+20 2 2791 4000</bdi></a></div></section>
          </div>
          <section className="card p-space-lg flex flex-col gap-space-md"><div className="flex items-center justify-between"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs">{t("بلاغاتي", "My Submitted Reports")}<span className="px-2 rounded-full bg-surface-container font-label-sm">{issues.data?.issues.length ?? 0}</span></h2></div>
            <div className="flex gap-space-xs flex-wrap">{[["", t("الكل", "All"), issues.data?.issues.length ?? 0], ["in_review", t("تحت المراجعة", "Under Review"), count("in_review")], ["resolved", t("اتحل", "Resolved"), count("resolved")], ["closed", t("مقفول", "Closed"), count("closed")]].map(([k, label, n]) => <button key={k} type="button" onClick={() => setStatus(k)} className={cx("px-space-md h-10 rounded-full font-label-lg", status === k ? "bg-primary text-on-primary" : "bg-surface-container")}>{label} ({n})</button>)}</div>
            <State load={issues} isEmpty={() => false}>{() => !list.length ? <Empty icon="task_alt" title={t("مفيش بلاغات — ونتمنى تفضل كده", "No reports - we hope it stays that way")} /> : <ul className="flex flex-col gap-space-sm">{list.map((i) => (
              <li key={i._id}><Link to={`/help/${i._id}`} className="block rounded-xl bg-surface-container p-space-md hover:bg-surface-container-high"><p className="font-label-sm text-on-surface-variant flex flex-wrap gap-x-2"><span className="font-bold text-on-surface">#{i._id.slice(-4).toUpperCase()}</span><span>{i.restaurant ? L(i.restaurant) : ""}</span><bdi dir="ltr">#{i.orderNumber}</bdi></p>
                <p className="font-headline-md text-headline-md my-space-2xs">{t(...CAT[i.category])}{i.items[0] ? ` – ${i.items[0].quantity}× ${i.items[0].name}` : ""}</p><IssueStatus status={i.status} />
                {i.resolution && <p className="mt-space-xs text-on-surface-variant font-body-sm">{i.resolution.type === "none" ? t("اتحل", "Resolved") : `${t("اتحل", "Resolved")} · ${i.resolution.amount} ${i.resolution.type === "wallet_credit" ? t("لمحفظتك", "to your wallet") : t("للكارت", "to your card")}`}{i.resolution.note ? ` — ${i.resolution.note}` : ""}</p>}
                {i.rejection && <p className="mt-space-xs text-on-surface-variant font-body-sm">{i.rejection.note}</p>}
                <p className="mt-space-xs flex justify-between font-label-sm text-on-surface-variant"><span>{date(i.createdAt)}</span><span className="flex items-center gap-1">{i.photos?.length > 0 && <><Icon name="photo_camera" className="text-[14px]" />{i.photos.length}</>}<Icon name="arrow_forward" className="text-[14px] rtl:-scale-x-100" /></span></p></Link></li>))}</ul>}</State></section>
        </div>
        <p className="flex items-center justify-between gap-space-sm rounded-lg bg-surface-container px-space-md py-space-sm font-body-sm text-on-surface-variant"><span className="flex items-center gap-space-xs"><Icon name="verified_user" className="text-tertiary text-[18px]" />{t("ضمان حماية العميل: بنراجع كل البلاغات بسرعة.", "Customer Protection Guarantee: all claims are reviewed promptly.")}</span></p>
      </Wrap>
    </>
  );
}

/* ------------------------------------------------------------ C15 */
function Bubble({ m, who }) {
  const { date } = useApp();
  return <div className={cx("flex flex-col gap-1 max-w-[85%]", m.mine ? "self-end items-end" : "self-start items-start")}><span className="font-label-sm text-on-surface-variant">{m.mine ? who : m.authorRole === "admin" ? "Paprika Support" : m.authorRole === "vendor" ? "Restaurant" : ""} · {date(m.at)}</span>
    <div className={cx("rounded-2xl px-space-md py-space-sm whitespace-pre-wrap break-words", m.mine ? "bg-surface-container-lowest shadow-sm" : "bg-primary text-on-primary")}>{m.body}{m.photos?.length > 0 && <div className="flex gap-space-xs flex-wrap mt-space-xs">{m.photos.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" className="h-36 rounded-lg object-cover" /></a>)}</div>}</div></div>;
}
export function IssueView({ id }) {
  const { t, L, money, date, user, live } = useApp();
  const load = useLoad(() => api.issues.one(id), [id], { refreshKey: live.tick, poll: 15000 });
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState([]);
  const [busy, run] = useAction();
  const file = useRef(null);
  const end = useRef(null);
  const order = useLoad(() => (load.data ? api.orders.one(load.data.issue.orderId).then((d) => d.order) : Promise.resolve(null)), [load.data?.issue?.orderId]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [load.data?.messages?.length]);
  const send = () => run(async () => {
    let body = { body: text.trim() };
    if (photos.length) { body = new FormData(); body.set("body", text.trim()); photos.forEach((p) => body.append("photos", p)); }
    await api.issues.message(id, body); setText(""); setPhotos([]); load.reload();
  });
  return (
    <>
      <TopBar back="/help" title={t("بلاغ", "Report")} end={null} quiet />
      <State load={load}>
        {({ issue, messages }) => { const closed = ["resolved", "rejected"].includes(issue.status); const o = order.data; return (
          <Wrap>
            <div className="flex items-center justify-between flex-wrap gap-space-sm"><Crumbs items={[[t("المساعدة", "Help & Support"), "/help"], [t("بلاغاتي", "My Reports"), "/help"], [`#${issue._id.slice(-4).toUpperCase()}`]]} /></div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[1fr_360px] lg:items-start">
              <div className="flex flex-col gap-space-md min-w-0">
                <section className="card p-space-md border-t-4 border-primary flex items-center justify-between gap-space-sm flex-wrap"><div><p className="font-label-lg"><span className="text-primary">#{issue._id.slice(-4).toUpperCase()}</span> · <bdi dir="ltr">#{issue.orderNumber}</bdi></p><h1 className="font-headline-md text-headline-md">{t(...CAT[issue.category])}{issue.items[0] ? ` – ${issue.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}` : ""}</h1></div><IssueStatus status={issue.status} /></section>
                <section className="card p-space-md flex flex-col gap-space-md"><Bubble who={user.userName} m={{ mine: true, body: issue.description, at: issue.createdAt, photos: issue.photos }} />
                  {messages.map((m) => <Bubble key={m._id} m={m} who={user.userName} />)}
                  {issue.resolution && <div className="rounded-xl bg-tertiary-fixed text-on-tertiary-fixed p-space-md flex items-center gap-space-sm"><Icon name="check_circle" /><div><p className="font-label-lg">{issue.resolution.type === "none" ? t("اتحل", "Resolved") : `${money(issue.resolution.amount, true)} ${issue.resolution.type === "wallet_credit" ? t("اتضافت لمحفظتك", "credited to your wallet") : t("راجعة للكارت", "refunded to your card")}`}</p>{issue.resolution.note && <p className="font-body-sm">{issue.resolution.note}</p>}{issue.resolution.refundStatus && <p className="font-label-sm">{issue.resolution.refundStatus}</p>}</div>{issue.resolution.type === "wallet_credit" && <Link to="/wallet" className="ms-auto font-label-lg underline">{t("المحفظة", "View Wallet")}</Link>}</div>}
                  {issue.rejection && <div className="rounded-xl bg-surface-container p-space-md"><p className="font-label-lg">{t("اتقفل البلاغ", "Report closed")}</p><p className="text-on-surface-variant">{issue.rejection.note}</p></div>}
                  <div ref={end} /></section>
                {closed ? <p className="card p-space-md text-center text-on-surface-variant">{t("البلاغ ده اتقفل", "This report is closed")}</p> : (
                  <section className="card p-space-md flex flex-col gap-space-sm"><textarea className={cx(INPUT, "h-28 py-3 resize-none")} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("اكتب ردك…", "Type your reply…")} />
                    {photos.length > 0 && <div className="flex gap-space-xs">{photos.map((p, i) => <span key={i} className="relative"><img src={URL.createObjectURL(p)} alt="" className="h-16 rounded-lg" /><button type="button" aria-label="x" className="absolute -top-1 -end-1 size-5 rounded-full bg-error text-on-error text-xs" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}>×</button></span>)}</div>}
                    <div className="flex items-center justify-between gap-space-sm flex-wrap"><div className="flex gap-space-xs"><input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { setPhotos([...photos, ...e.target.files].slice(0, 3)); e.target.value = ""; }} /><Button kind="tonal" size="sm" icon="photo_camera" onClick={() => file.current.click()}>{t("أرفق صورة", "Attach Photo")}</Button><Link to={`/orders/${issue.orderId}`} className={buttonClass("tonal", "sm")}><Icon name="receipt_long" className="text-[16px]" />{t("الطلب", "Reference Order")}</Link></div><Button busy={busy} iconEnd="send" disabled={!text.trim() && !photos.length} onClick={send}>{t("ابعت", "Send Reply")}</Button></div></section>)}
              </div>
              <aside className="flex flex-col gap-space-md">
                <section className="card p-space-lg flex flex-col gap-space-sm"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="confirmation_number" className="text-primary" />{t("بيانات البلاغ", "Ticket metadata")}</h2><dl className="grid grid-cols-2 gap-space-sm"><div><dt className="font-label-sm text-on-surface-variant uppercase">{t("الرقم", "Ticket ID")}</dt><dd className="font-label-lg">#{issue._id.slice(-6).toUpperCase()}</dd></div><div><dt className="font-label-sm text-on-surface-variant uppercase">{t("الحالة", "Status")}</dt><dd><IssueStatus status={issue.status} /></dd></div><div><dt className="font-label-sm text-on-surface-variant uppercase">{t("النوع", "Category")}</dt><dd className="font-label-lg">{t(...CAT[issue.category])}</dd></div><div><dt className="font-label-sm text-on-surface-variant uppercase">{t("اتفتح", "Created")}</dt><dd className="font-label-lg">{date(issue.createdAt)}</dd></div></dl></section>
                {o && <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex justify-between"><h2 className="font-headline-md text-headline-md">{t("الطلب المرتبط", "Associated Order")}</h2><bdi dir="ltr" className="font-label-lg">#{o.orderNumber}</bdi></div><p className="font-label-lg">{L(o.restaurant)}</p><p className="font-body-sm text-on-surface-variant">{L(o.branch)}</p>
                  <ul>{o.items.map((l) => <li key={l.productId} className="flex justify-between"><span>{l.quantity}× {L(l)}</span><bdi>{money(l.lineTotal, true)}</bdi></li>)}</ul><div className="rounded-lg bg-surface-container p-space-sm flex justify-between items-end"><span className="font-label-sm text-on-surface-variant uppercase">{t("الإجمالي", "Total paid")}</span><bdi className="font-headline-md text-primary">{money(o.totalPrice, true)}</bdi></div>{o.delivery?.driverName && <p className="flex items-center gap-1 text-on-surface-variant font-body-sm"><Icon name="two_wheeler" className="text-[16px]" />{o.delivery.driverName}</p>}</section>}
                <section className="card p-space-md flex flex-col gap-space-xs"><p className="font-label-sm text-on-surface-variant uppercase">{t("أدوات الحل", "Resolution tools")}</p><Link to={`/orders/${issue.orderId}`} className="rounded-lg bg-surface-container px-space-sm min-h-11 flex items-center justify-between font-label-lg">{t("فاتورة الطلب", "View Original Order Receipt")}<Icon name="open_in_new" className="text-[18px]" /></Link><Link to="/wallet" className="rounded-lg bg-surface-container px-space-sm min-h-11 flex items-center justify-between font-label-lg">{t("المحفظة", "Open wallet")}<Icon name="account_balance_wallet" className="text-[18px]" /></Link></section>
              </aside>
            </div>
          </Wrap>); }}
      </State>
    </>
  );
}

/* ------------------------------------------------------------ C27 */
export function Tip({ id }) {
  const { t, money, notify } = useApp();
  const load = useOrder(id);
  const wallet = useLoad(() => api.wallet.mine());
  const [amount, setAmount] = useState(20);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState("wallet");
  const [busy, run] = useAction();
  const value = custom ? Number(custom) : amount;
  const balance = wallet.data?.wallet.balance ?? 0;
  return (
    <>
      <TopBar back={`/orders/${id}`} title={t("إكرامية بعد التوصيل", "Tip After Delivery")} end={null} quiet />
      <State load={load}>
        {(o) => o.afterTip?.status === "paid" ? <Empty icon="volunteer_activism" title={t("شكراً على إكراميتك", "Thank you - you already tipped")} /> : o.orderStatus !== "delivered" || !o.delivery ? <Empty icon="two_wheeler" title={t("الإكرامية متاحة بعد التسليم", "You can tip once the order has arrived")} /> : (
          <Wrap narrow>
            <section className="card p-space-lg flex flex-col gap-space-md border-t-4 border-primary">
              <div><span className="inline-block px-2 py-0.5 rounded-full bg-primary-fixed text-primary font-label-sm uppercase">{t("تقدير للمندوب", "Courier appreciation")}</span><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("إكرامية بعد التوصيل", "Tip After Delivery")}</h1><p className="text-on-surface-variant">{t(`قدّر ${o.delivery.driverName} على توصيل سريع ومحترم.`, `Show your appreciation to ${o.delivery.driverName} for a swift and careful delivery.`)}</p></div>
              <div className="rounded-xl bg-surface-container p-space-md flex items-center gap-space-sm"><span className="size-14 rounded-full bg-surface-container-highest flex items-center justify-center"><Icon name="two_wheeler" className="text-[28px]" /></span><div><p className="font-headline-md text-headline-md flex items-center gap-1">{o.delivery.driverName}<Icon name="verified" className="text-tertiary text-[18px]" /></p><p className="font-body-sm text-on-surface-variant">{t("طلب", "Order")} <OrderNo order={o} /></p></div></div>
              <div className="flex justify-between"><h2 className="font-label-lg">{t("اختار قيمة الإكرامية", "Select gratuity amount")}</h2><span className="text-tertiary font-label-sm">{t("دفع مباشر", "Direct payout")}</span></div>
              <div className="grid grid-cols-4 gap-space-xs">{[10, 20, 30, 50].map((v) => <button key={v} type="button" aria-pressed={!custom && amount === v} onClick={() => { setAmount(v); setCustom(""); }} className={cx("rounded-xl py-space-sm flex flex-col items-center border-2", !custom && amount === v ? "bg-primary-fixed border-primary text-primary" : "bg-surface-container border-transparent")}><span className="font-headline-lg text-headline-lg">{v}</span><span className="font-label-sm">{t("ج.م", "EGP")}</span></button>)}</div>
              <label className="rounded-xl bg-surface-container-lowest border border-surface-container px-space-md h-12 flex items-center justify-between gap-space-sm"><span className="font-label-lg">{t("مبلغ مخصص:", "Custom amount:")}</span><input inputMode="decimal" dir="ltr" className="flex-1 text-end outline-none bg-transparent" placeholder="e.g. 75" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} /><span>{t("ج.م", "EGP")}</span></label>
              <p className="text-on-surface-variant font-body-sm">{t("١٠٠٪ من الإكرامية بتروح للمندوب.", "100% of your gratuity goes directly to the courier.")}</p>
              <h2 className="font-label-lg">{t("ادفع الإكرامية بـ", "Pay tip with")}</h2>
              {[["wallet", t("محفظة Paprika", "Paprika Wallet Balance"), `${t("المتاح", "Available")}: ${money(balance, true)} · ${t("فوري", "Instant")}`, "account_balance_wallet", balance < value], ["card", t("كارت ائتمان/خصم (Stripe)", "Credit / Debit Card (via Stripe)"), t("دفع آمن خارجي", "External secure authorization"), "credit_card", false]].map(([k, title, sub, icon, off]) => <button key={k} type="button" disabled={off} onClick={() => setMethod(k)} className={cx("rounded-xl p-space-md flex items-center gap-space-sm text-start", method === k ? "bg-surface-container ring-2 ring-primary" : "bg-surface-container", off && "opacity-50")}><span className={cx("size-5 rounded-full border-2 flex items-center justify-center", method === k ? "border-primary" : "border-outline-variant")}>{method === k && <span className="size-2.5 rounded-full bg-primary" />}</span><span className="flex-1"><span className="block font-label-lg">{title}</span><span className="block font-body-sm text-on-surface-variant">{sub}</span></span><Icon name={icon} /></button>)}
              <p className="rounded-xl bg-surface-container p-space-md flex gap-space-sm text-on-surface-variant font-body-sm"><Icon name="favorite" className="text-primary" />{t("المندوب هيوصله إشعار والمبلغ في محفظته فوراً. الإكرامية متاحة ٧ أيام بعد التسليم.", "The courier is notified and credited instantly. The tip window stays open for 7 days after delivery.")}</p>
              <Button size="lg" busy={busy} disabled={!(value >= 1)} iconEnd="arrow_forward" onClick={() => run(async () => { const d = await api.orders.tip(id, { amount: value, paymentMethod: method }); if (d.url) { window.location.href = d.url; return; } notify(d.message); navigate(`/orders/${id}`); })}>{t(`ابعت ${money(value || 0, true)} إكرامية`, `Send ${money(value || 0, true)} Tip to ${o.delivery.driverName}`)}</Button>
              <Link to={`/orders/${id}`} className="text-center font-label-lg">{t("مرة تانية / تخطي", "Maybe next time / Skip tipping")}</Link>
            </section>
          </Wrap>)}
      </State>
    </>
  );
}

/* ------------------------------------------------------------ C26 */
const QUICK = [["أنا قدام العمارة", "I'm at the building door"], ["كلمني لما توصل", "Please call when outside"], ["سيبه مع البواب", "Leave with doorman"], ["الأسانسير شغال", "Buzzing elevator now"]];
export function Chat({ id }) {
  const { t, L, money, live , locale } = useApp();
  const load = useLoad(() => api.chat.get(id).then((d) => d.chat ?? d), [id], { refreshKey: live.tick, poll: 6000 });
  const order = useOrder(id);
  const [text, setText] = useState("");
  const [busy, run] = useAction();
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [load.data?.messages?.length]);
  const send = (body) => run(async () => { await api.chat.send(id, body); setText(""); load.reload(); });
  const o = order.data;
  return (
    <>
      <TopBar back={`/orders/${id}`} title={t("كلّم المندوب", "Chat with Driver")} end={null} quiet />
      <State load={load}>
        {(c) => (
          <Wrap>
            <Crumbs items={[[t("طلباتي", "My Orders"), "/orders"], [`#${c.orderNumber}`, `/orders/${id}`], [t("كلّم المندوب", "Chat with Driver")]]} />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[1fr_380px] lg:items-start">
              <section className="card overflow-hidden flex flex-col min-h-[560px]">
                <div className="p-space-md border-b border-surface-container flex items-center gap-space-sm"><span className="size-12 rounded-full bg-surface-container flex items-center justify-center"><Icon name="two_wheeler" /></span><div className="flex-1 min-w-0"><p className="font-headline-md text-headline-md flex items-center gap-space-xs">{c.driver?.name ?? t("المندوب", "Driver")}{c.open && <span className="px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm">{t("في الطريق", "En Route")}</span>}</p></div></div>
                <p className="mx-space-md mt-space-sm rounded-lg bg-surface-container p-space-sm flex gap-space-xs font-body-sm text-on-surface-variant"><Icon name="shield" className="text-primary text-[18px]" />{t("سلامة أولاً: المندوب بيقود، الرسايل بتتقرا من غير استخدام اليد.", "Safety first: your driver may be riding. Keep messages short.")}</p>
                <div className="flex-1 overflow-y-auto p-space-md flex flex-col gap-space-sm max-h-[520px]">{!c.messages.length && <p className="text-center text-on-surface-variant py-space-xl">{t("ابدأ المحادثة (مثلاً: رقم الشقة أو كود البوابة)", "Say hello — e.g. share a gate code or floor number")}</p>}
                  {c.messages.map((m) => <div key={m._id} className={cx("flex flex-col max-w-[80%]", m.mine ? "self-end items-end" : "self-start items-start")}><div className={cx("rounded-2xl px-space-md py-space-sm break-words whitespace-pre-wrap", m.mine ? "bg-primary text-on-primary" : "bg-surface-container-lowest shadow-sm")}>{m.body}</div><span className="font-label-sm text-on-surface-variant flex items-center gap-1">{new Date(m.at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}{m.mine && <Icon name={m.readAt ? "done_all" : "done"} className="text-[14px]" />}</span></div>)}<div ref={end} /></div>
                {c.open ? <div className="border-t border-surface-container p-space-sm flex flex-col gap-space-xs"><div className="flex gap-space-xs overflow-x-auto"><span className="font-label-sm text-on-surface-variant self-center">{t("سريع:", "QUICK:")}</span>{QUICK.map(([a, e]) => <button key={e} type="button" className="px-3 h-9 rounded-full bg-surface-container whitespace-nowrap font-label-sm" onClick={() => send(t(a, e))}>{t(a, e)}</button>)}</div>
                  <form className="flex gap-space-xs" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text.trim()); }}><input className="flex-1 h-12 rounded-lg bg-surface-container px-3 outline-none" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("اكتب رسالة للمندوب…", `Message ${c.driver?.name ?? ""} (e.g. gate code, buzzer)…`)} /><Button type="submit" busy={busy} iconEnd="send" disabled={!text.trim()}>{t("ابعت", "Send")}</Button></form></div>
                  : <p className="border-t border-surface-container p-space-md text-center text-on-surface-variant">{t("المحادثة مقفولة", "This chat is closed")}</p>}
              </section>
              <aside className="flex flex-col gap-space-md">
                {c.driver && <section className="card p-space-lg flex items-center gap-space-sm"><span className="size-14 rounded-full bg-surface-container flex items-center justify-center"><Icon name="two_wheeler" className="text-[28px]" /></span><div><p className="font-headline-md text-headline-md">{c.driver.name}</p></div></section>}
                {o && <section className="card p-space-lg flex flex-col gap-space-sm"><p className="font-label-sm text-primary uppercase">{t("طلب", "Order")} #{o.orderNumber}</p><div className="flex justify-between"><h2 className="font-headline-md text-headline-md">{L(o.restaurant)}</h2><Pill>{o.items.length}</Pill></div><ul>{o.items.map((l) => <li key={l.productId} className="flex justify-between"><span>{l.quantity}× {L(l)}</span><bdi>{money(l.lineTotal)}</bdi></li>)}</ul><div className="rounded-lg bg-surface-container p-space-sm flex justify-between items-end"><span className="text-on-surface-variant">{t("الإجمالي", "Total")}</span><bdi className="font-headline-md">{money(o.totalPrice, true)}</bdi></div><Link to={`/orders/${id}`} className="text-primary font-label-lg">{t("الفاتورة", "View Full Receipt")} ↗</Link></section>}
              </aside>
            </div>
          </Wrap>)}
      </State>
    </>
  );
}

/* ------------------------------------------------------------ C25 */
export function ChangeOrder({ id }) {
  const { t, L, money, notify, user } = useApp();
  const load = useOrder(id);
  const wallet = useLoad(() => api.wallet.mine());
  const [lines, setLines] = useState(null);
  const [notes, setNotes] = useState(null);
  const [phone, setPhone] = useState(null);
  const [pay, setPay] = useState("wallet");
  const [busy, run] = useAction();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const o = load.data;
  const current = lines ?? o?.items.map((l) => ({ ...l })) ?? [];
  const sub = current.reduce((n, l) => n + l.unitPrice * l.quantity, 0);
  const diff = o ? sub - o.totalBefore : 0;
  const left = o?.acceptBy ? Math.max(0, Math.floor((new Date(o.acceptBy) - now) / 1000)) : null;
  const set = (productId, patchFn) => setLines(current.map((l) => (l.productId === productId ? patchFn(l) : l)).filter((l) => l.quantity > 0));
  return (
    <>
      <TopBar back={`/orders/${id}`} title={t("عدّل طلبي", "Change My Order")} end={null} quiet />
      <State load={load}>
        {() => !o.canEdit ? <Empty icon="lock" title={t("المطعم قبل الطلب — مش ممكن يتغير", "The restaurant accepted your order - it can no longer be changed")}><Link to={`/orders/${id}`} className={buttonClass("primary", "md")}>{t("رجوع للطلب", "Back to order")}</Link></Empty> : (
          <Wrap>
            {left !== null && <section className="rounded-xl bg-surface-container p-space-md flex items-center gap-space-sm"><span className="size-11 rounded-full bg-primary-fixed text-primary flex items-center justify-center"><Icon name="timer" /></span><div><p><b className="font-headline-md text-primary tabular-nums">{String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}</b> <span className="font-label-sm uppercase">{t("متبقي لقبول المطعم", "Acceptance window remaining")}</span></p><p className="text-on-surface-variant font-body-sm">{t(`عدّل الأصناف أو الملاحظات قبل ما ${L(o.restaurant)} يقبل الطلب.`, `Modify dishes or notes before ${L(o.restaurant)} accepts your ticket.`)}</p></div></section>}
            <Crumbs items={[[t("طلباتي", "My Orders"), "/orders"], [`#${o.orderNumber}`, `/orders/${id}`], [L(o.restaurant)]]} />
            <h1 className="hidden md:flex font-headline-xl text-headline-xl items-center gap-space-sm">{t("عدّل طلبي", "Change My Order")}<span className="px-2 py-0.5 rounded bg-primary-fixed text-primary font-label-sm uppercase">{t("تعديل مباشر", "Live modification")}</span></h1>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[1fr_400px] lg:items-start">
              <div className="flex flex-col gap-space-md"><h2 className="font-headline-lg text-headline-lg">{t(`الأطباق في الطلب (${current.length})`, `Dishes in Order (${current.length})`)}</h2>
                {current.map((l) => <article key={l.productId} className="card p-space-md flex gap-space-md"><Thumb src={l.image} className="size-24" /><div className="flex-1 min-w-0 flex flex-col justify-between gap-space-xs"><div className="flex justify-between gap-space-sm"><div className="min-w-0"><p className="font-headline-md text-headline-md">{L(l)}</p>{l.selections.length > 0 && <p className="font-body-sm text-on-surface-variant">{l.selections.flatMap((s) => s.options.map((x) => L(x))).join(" · ")}</p>}{l.note && <p className="inline-block mt-1 px-2 rounded bg-surface-container font-label-sm">{l.note}</p>}</div><div className="text-end"><bdi className="font-headline-md">{money(l.unitPrice * l.quantity, true)}</bdi>{l.quantity > 1 && <p className="font-label-sm text-on-surface-variant">{money(l.unitPrice, true)} {t("للواحد", "ea")}</p>}</div></div>
                  <div className="flex justify-between items-center"><span /> <div className="flex items-center gap-space-sm"><Stepper value={l.quantity} min={1} max={99} onChange={(v) => set(l.productId, (x) => ({ ...x, quantity: v }))} /><button type="button" aria-label={t("حذف", "Remove")} disabled={current.length === 1} className="size-10 rounded-lg text-primary disabled:opacity-30" onClick={() => set(l.productId, (x) => ({ ...x, quantity: 0 }))}><Icon name="delete" /></button></div></div></div></article>)}
                <Link to={`/branches/${o.branch._id}`} className="card p-space-md flex items-center gap-space-sm bg-surface-container"><span className="size-11 rounded-full bg-surface-container-lowest text-primary flex items-center justify-center"><Icon name="add_circle" /></span><div className="flex-1"><p className="font-headline-md text-headline-md">+ {t(`ضيف من ${L(o.restaurant)}`, `Add more from ${L(o.restaurant)}`)}</p><p className="text-on-surface-variant font-body-sm">{t("تصفح منيو الفرع", "Browse full branch menu & sides")}</p></div><span className="text-primary font-label-lg">{t("المنيو", "Explore Menu")} →</span></Link>
                <p className="rounded-xl bg-surface-container p-space-md flex gap-space-sm text-on-surface-variant font-body-sm"><Icon name="info" className="text-primary" />{t("المطبخ بيبدأ التحضير أول ما يقبل الطلب. التعديل قبل القبول مش بيأثر على دورك.", "The kitchen starts preparing once it accepts. Changes before acceptance do not reset your queue position.")}</p></div>
              <aside className="flex flex-col gap-space-md">
                <section className="card p-space-lg flex flex-col gap-space-sm"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="location_on" className="text-primary" />{t("التوصيل والتواصل", "Delivery & Contact")}</h2><div className="rounded-lg bg-surface-container p-space-sm"><p className="font-label-sm text-on-surface-variant uppercase">{t("عنوان التسليم", "Drop-off address")}</p><p>{o.deliveryAddress ? `${o.deliveryAddress.line1}${areaLabel(o.deliveryAddress) ? `, ${areaLabel(o.deliveryAddress)}` : ""}` : "—"}</p></div>
                  <label className="rounded-lg bg-surface-container p-space-sm flex flex-col"><span className="font-label-sm text-on-surface-variant uppercase">{t("رقم التواصل", "Contact number")}</span><input dir="ltr" className="bg-transparent outline-none" value={phone ?? o.contactPhone} onChange={(e) => setPhone(e.target.value)} /></label>
                  <label className="flex flex-col gap-1"><span className="flex justify-between font-label-sm text-on-surface-variant uppercase"><span>{t("ملاحظات للمندوب", "Courier & drop-off notes")}</span><span>{(notes ?? o.notes ?? "").length}/300</span></span><textarea className={cx(INPUT, "h-24 py-3 resize-none")} maxLength={300} value={notes ?? o.notes ?? ""} onChange={(e) => setNotes(e.target.value)} /></label></section>
                <section className="card p-space-lg flex flex-col gap-space-sm"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="receipt_long" className="text-primary" />{t("حساب الطلب", "Order Ledger & Settlement")}</h2>
                  {diff !== 0 && <div className={cx("rounded-lg p-space-sm", diff > 0 ? "bg-primary-fixed/50" : "bg-tertiary-fixed/50")}><p className="font-label-lg">{t("الفرق", "Difference to settle")}: {diff > 0 ? "+" : "−"}{money(Math.abs(diff), true)}</p></div>}
                  {diff > 0 && o.paymentMethod !== "card" ? null : null}
                  {diff > 0 && <div className="flex flex-col gap-space-xs"><p className="font-label-sm text-on-surface-variant uppercase">{t("دفع الفرق بـ", "Payment for difference")}</p>{[["wallet", t("محفظة Paprika", "Paprika Wallet Balance"), `${t("المتاح", "Available")}: ${money(wallet.data?.wallet.balance ?? 0, true)}`], ["cash", t("كاش للمندوب", "Cash to Courier at Door"), t("عند التسليم", "Driver upon handoff")]].map(([k, title, sub]) => <label key={k} className="rounded-lg bg-surface-container p-space-sm flex items-center gap-space-sm"><input type="radio" name="pay" checked={pay === k} onChange={() => setPay(k)} className="accent-[var(--color-primary)]" /><span><span className="block font-label-lg">{title}</span><span className="block font-body-sm text-on-surface-variant">{sub}</span></span></label>)}</div>}
                  <dl className="rounded-lg bg-surface-container p-space-sm flex flex-col gap-1"><div className="flex justify-between"><dt>{t("المجموع الجديد", "New subtotal")}</dt><dd><bdi>{money(sub, true)}</bdi></dd></div><div className="flex justify-between"><dt>{t("التوصيل", "Delivery")}</dt><dd><bdi>{money(o.deliveryFee, true)}</bdi></dd></div>{o.tip > 0 && <div className="flex justify-between"><dt>{t("إكرامية", "Courier tip")}</dt><dd><bdi>{money(o.tip, true)}</bdi></dd></div>}{o.discount > 0 && <div className="flex justify-between text-tertiary"><dt>{t("خصم", "Discount")}</dt><dd><bdi>−{money(o.discount, true)}</bdi></dd></div>}<div className="flex justify-between items-end pt-1 border-t border-surface-container-high"><dt className="font-label-lg">{t("الإجمالي المعدّل", "Total revised order")}</dt><dd className="font-headline-lg text-primary"><bdi>{money(o.totalPrice + diff, true)}</bdi></dd></div></dl>
                  <Button size="lg" busy={busy} icon="check_circle" disabled={!lines && notes === null && phone === null} onClick={() => run(async () => {
                    const body = {};
                    if (lines) body.items = current.map((l) => ({ productId: l.productId, quantity: l.quantity, selections: l.selections.map((s) => ({ groupId: s.groupId, optionIds: s.options.map((x) => x.optionId) })), ...(l.note ? { note: l.note } : {}) }));
                    if (notes !== null) body.notes = notes; if (phone !== null) body.phone = phone;
                    if (diff > 0 && o.paymentMethod !== "card") body.payDifferenceWith = pay;
                    else if (diff > 0) body.payDifferenceWith = pay;
                    const d = await api.orders.edit(id, body); notify(d.message); navigate(`/orders/${id}`);
                  })}>{t("احفظ التعديلات", "Save Changes & Update Order")}</Button>
                  <Link to={`/orders/${id}`} className="text-center font-label-lg">{t("تجاهل ورجوع للطلب", "Discard changes & return to order")}</Link></section>
              </aside>
            </div>
          </Wrap>)}
      </State>
    </>
  );
}
