/* C16 Wallet · C17 Wallet history · C18 Invite friends — responsive (mobile + desktop) */
import { useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate } from "../../router.js";
import { Banner, Button, Empty, Icon, Link, Segment, Spinner, State, cx, useAction } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";
import { Pager } from "./Browse.jsx";

export const ENTRY = {
  order_payment: { icon: "shopping_bag", ar: "دفع طلب", en: "Order Payment", tone: "bg-primary-fixed text-primary", channel: ["الطلب", "Checkout"] },
  order_refund: { icon: "undo", ar: "استرداد طلب ملغي", en: "Order Refund", tone: "bg-tertiary-fixed text-tertiary", channel: ["استرداد", "Refund"] },
  issue_credit: { icon: "support_agent", ar: "رصيد من الدعم", en: "Credit from Support", tone: "bg-tertiary-fixed text-tertiary", channel: ["الدعم", "Support"] },
  referral: { icon: "group_add", ar: "مكافأة دعوة", en: "Referral Reward", tone: "bg-tertiary-fixed text-tertiary", channel: ["دعوة صديق", "Friend Invitation"] },
  points_redeemed: { icon: "currency_exchange", ar: "استبدال نقاط", en: "Points Redeemed", tone: "bg-primary-fixed text-primary", channel: ["تحويل النقاط", "Points Conversion"] },
  points_earned: { icon: "stars", ar: "نقاط مكتسبة", en: "Points Earned", tone: "bg-tertiary-fixed text-tertiary", channel: ["طلب مُسلَّم", "Delivered Order"] },
  admin_adjustment: { icon: "tune", ar: "تعديل من الدعم", en: "Adjustment by Support", tone: "bg-surface-container-high text-on-surface", channel: ["الدعم", "Support"] },
  forfeit: { icon: "block", ar: "رصيد ملغي", en: "Forfeited", tone: "bg-surface-container-high text-on-surface", channel: ["الحساب", "Account"] },
  tip: { icon: "volunteer_activism", ar: "إكرامية", en: "Driver Tip", tone: "bg-primary-fixed text-primary", channel: ["بعد التسليم", "After Delivery"] },
};
const kindOf = (type) => ENTRY[type] ?? { icon: "receipt_long", ar: type, en: type, tone: "bg-surface-container-high", channel: ["", ""] };

export function Sign({ e }) {
  const { money, t } = useApp();
  const plus = e.amount > 0;
  const text = e.asset === "points" ? `${plus ? "+" : "−"}${Math.abs(e.amount)} ${t("نقطة", "pts")}` : `${plus ? "+" : "−"}${money(Math.abs(e.amount), true)}`;
  return <bdi dir="ltr" className={cx("font-tabular-num-lg text-tabular-num-lg", plus ? "text-tertiary" : "text-on-surface")}>{text}</bdi>;
}

const shortId = (id) => (id ? id.slice(-6).toUpperCase() : "");

function Crumbs({ items }) {
  return (
    <nav className="hidden md:flex items-center gap-space-xs font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
      {items.map(([label, to], i) => <span key={label} className="flex items-center gap-space-xs">{i > 0 && <Icon name="chevron_right" className="text-[16px] rtl:-scale-x-100" />}{to ? <Link to={to}>{label}</Link> : <span className={i === items.length - 1 ? "text-primary" : ""}>{label}</span>}</span>)}
    </nav>
  );
}

function CopyCode({ code, big }) {
  const { t, notify } = useApp();
  const copy = async () => { try { await navigator.clipboard.writeText(code); notify(t("تم نسخ الكود", "Code copied")); } catch { notify(code); } };
  return (
    <div className="flex items-center justify-between gap-space-sm bg-surface-container-lowest rounded-lg px-space-md py-space-xs border border-dashed border-primary/40">
      <div><p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("كودك", "Your code")}</p><bdi dir="ltr" className={cx("font-headline-md text-headline-md text-primary tracking-wider", big && "!text-[32px]")}>{code}</bdi></div>
      <Button kind="tonal" size="sm" icon="content_copy" onClick={copy}>{t("نسخ", "Copy")}</Button>
    </div>
  );
}

/* ------------------------------------------------------------ C16 */
export function Wallet() {
  const { t, money, date, notify } = useApp();
  const wallet = useLoad(() => api.wallet.mine());
  const recent = useLoad(() => api.wallet.entries({ limit: 5 }));
  const [busy, run] = useAction();
  const [tier, setTier] = useState(null);
  const w = wallet.data?.wallet;
  const tiers = w ? [1, 2, 3].map((n) => w.loyalty.minRedeem * n).filter((p) => p <= w.points) : [];
  const pick = tier ?? tiers[tiers.length - 1];
  return (
    <>
      <TopBar back="/account" title={t("المحفظة والمكافآت", "Wallet & Rewards")} end={null} quiet />
      <State load={wallet}>
        {() => (
          <div className="page-container py-space-sm flex flex-col gap-space-lg md:py-space-lg">
            <header className="flex flex-col gap-space-xs">
              <Crumbs items={[[t("الحساب والمالية", "Account & Finance")], [t("المحفظة والمكافآت", "Wallet & Rewards")]]} />
              <div className="flex items-end justify-between gap-space-md flex-wrap">
                <div><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("المحفظة والمكافآت", "Wallet & Culinary Rewards")}</h1><p className="text-on-surface-variant">{t("رصيدك ونقاطك ودعوة أصحابك.", "Manage your credits, redeem loyalty points, and invite friends.")}</p></div>
                <Link to="/wallet/history" className="inline-flex items-center gap-space-xs px-space-md h-11 rounded-lg bg-surface-container font-label-lg text-label-lg">{t("سجل المعاملات", "View Transaction History")}<Icon name="arrow_forward" className="text-[18px] rtl:-scale-x-100" /></Link>
              </div>
            </header>
            <div className="grid gap-space-md md:grid-cols-2">
              <section className="card p-space-lg flex flex-col gap-space-md">
                <div className="flex justify-between items-center"><span className="flex items-center gap-space-xs font-label-sm text-label-sm text-primary uppercase"><Icon name="account_balance_wallet" className="text-[18px]" />{t("رصيد المحفظة", "Available wallet credit")}</span><span className="px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm text-label-sm">{t("جاهز", "Active & Ready")}</span></div>
                <bdi className="font-headline-xl text-headline-xl !text-[44px]">{money(w.balance, true)}</bdi>
                <div className="rounded-lg bg-surface-container p-space-sm"><p className="flex items-center gap-space-xs font-label-lg text-label-lg"><Icon name="check_circle" className="text-tertiary text-[18px]" />{t("بيتخصم تلقائي عند الدفع.", "Automatically applied at checkout.")}</p><p className="font-body-sm text-body-sm text-on-surface-variant">{t("الرصيد مالوش تاريخ انتهاء.", "No expiration on loaded credits.")}</p></div>
                <p className="flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant"><Icon name="schedule" className="text-primary text-[16px]" />{t("ينتهي: أبداً · صالح في كل المطاعم", "Expires in: Never · Eligible at every restaurant")}</p>
                <Link to="/wallet/history" className="h-11 rounded-lg bg-surface-container flex items-center justify-center gap-space-xs font-label-lg text-label-lg"><Icon name="receipt_long" className="text-[18px]" />{t("سجل المحفظة", "View Wallet Ledger")}</Link>
              </section>
              {w.loyalty.enabled && (
                <section className="card p-space-lg flex flex-col gap-space-md">
                  <div className="flex justify-between items-center"><span className="flex items-center gap-space-xs font-label-sm text-label-sm text-primary uppercase"><Icon name="stars" className="text-[18px]" />{t("نقاط المكافآت", "Foodie points")}</span><span className="font-label-sm text-label-sm text-on-surface-variant">{t("المعدل", "Rate")}: {Math.round(1 / w.loyalty.pointValue)} {t("نقطة", "pts")} = 1 {t("ج.م", "EGP")}</span></div>
                  <p className="flex items-end justify-between flex-wrap gap-space-xs"><span><span className="font-headline-xl text-headline-xl !text-[44px]">{w.points}</span> <span className="text-on-surface-variant">{t("نقطة", "pts")}</span></span><span className="px-3 py-1 rounded-lg bg-tertiary-fixed/50 text-on-tertiary-fixed-variant font-label-sm text-label-sm">{t("قيمتها", "Worth")} {money(w.pointsWorth, true)}</span></p>
                  <p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("شرائح الاستبدال", "Instant redemption tier")}</p>
                  {tiers.length ? (
                    <div className="grid grid-cols-3 gap-space-xs">
                      {[1, 2, 3].map((n) => {
                        const pts = w.loyalty.minRedeem * n; const ok = pts <= w.points;
                        return <button key={n} type="button" disabled={!ok} onClick={() => setTier(pts)} className={cx("rounded-lg p-space-sm text-start border transition-colors", pick === pts ? "bg-primary-fixed border-primary" : "bg-surface-container border-transparent", !ok && "opacity-40")}><p className="font-label-lg text-label-lg">{pts} {t("نقطة", "pts")}</p><p className="font-body-sm text-body-sm text-on-surface-variant">{money(pts * w.loyalty.pointValue, true)}</p>{n === 3 && ok && <span className="font-label-sm text-label-sm text-primary">{t("أفضل قيمة", "BEST VALUE")}</span>}</button>;
                      })}
                    </div>
                  ) : <Banner tone="info">{t(`محتاج ${w.loyalty.minRedeem} نقطة على الأقل للاستبدال`, `You need at least ${w.loyalty.minRedeem} points to redeem`)}</Banner>}
                  <Button busy={busy} disabled={!pick} icon="redeem" onClick={() => run(async () => { const d = await api.wallet.redeem(pick); notify(d.message); setTier(null); wallet.reload(); recent.reload(); })}>
                    {pick ? `${t("استبدل", "Redeem")} ${pick} ${t("نقطة", "pts")} → ${money(pick * w.loyalty.pointValue, true)}` : t("استبدل النقاط", "Redeem points")}
                  </Button>
                  <p className="text-center font-body-sm text-body-sm text-on-surface-variant">{t("النقاط بتتحول فوراً لرصيد المحفظة.", "Redeemed points are converted instantly into your wallet balance.")}</p>
                </section>
              )}
            </div>
            {w.referral.enabled && w.referralCode && (
              <section className="rounded-2xl bg-gradient-to-r from-primary-fixed to-surface-container-lowest p-space-lg grid gap-space-md md:grid-cols-[1fr_auto_auto] md:items-center">
                <div className="flex flex-col gap-space-xs"><span className="flex items-center gap-space-xs font-label-sm text-label-sm text-primary uppercase"><Icon name="redeem" className="text-[18px]" />{t("ادعي أصحابك", "Invite food lovers")}</span>
                  <h2 className="font-headline-lg text-headline-lg">{t(`هات ${w.referral.refereeReward} واحصل على ${w.referral.referrerReward}`, `Give ${money(w.referral.refereeReward)}, Get ${money(w.referral.referrerReward)}`)}</h2>
                  <p className="text-on-surface-variant max-w-xl">{t("لما صاحبك يستلم أول طلب، الاتنين بياخدوا رصيد.", "Share your code. When they receive their first order, you both get credit.")}</p></div>
                <CopyCode code={w.referralCode} />
                <Link to="/invite" className="h-12 px-space-md rounded-lg bg-primary text-on-primary flex items-center justify-center gap-space-xs font-label-lg text-label-lg"><Icon name="person_add" className="text-[18px]" />{t("ادعو أصحابك وتابع الإنجازات", "Invite Friends & View Milestones")}</Link>
              </section>
            )}
            <section className="flex flex-col gap-space-sm">
              <div className="flex items-center justify-between"><h2 className="flex items-center gap-space-xs font-headline-md text-headline-md"><Icon name="history" className="text-primary" />{t("آخر الحركات", "Recent Wallet & Points Movements")}</h2><Link to="/wallet/history" className="text-primary font-label-lg text-label-lg">{t("شوف الكل", "See all in Transaction History")} →</Link></div>
              <div className="card divide-y divide-surface-container">
                {recent.loading ? <div className="p-space-lg flex justify-center text-primary"><Spinner className="size-6" /></div>
                  : !recent.data?.entries.length ? <p className="p-space-lg text-center text-on-surface-variant">{t("الرصيد من الاسترداد والمكافآت هيظهر هنا", "Credit from refunds and rewards shows up here")}</p>
                  : recent.data.entries.map((e) => <EntryRow key={e._id} e={e} />)}
              </div>
            </section>
          </div>
        )}
      </State>
    </>
  );
}

function EntryRow({ e }) {
  const { t, date } = useApp();
  const k = kindOf(e.type);
  const inner = (
    <>
      <span className={cx("size-12 rounded-xl flex items-center justify-center shrink-0", k.tone)}><Icon name={k.icon} /></span>
      <div className="flex-1 min-w-0"><p className="font-label-lg text-label-lg flex items-center gap-space-xs flex-wrap">{t(k.ar, k.en)}{e.orderId && <bdi dir="ltr" className="px-2 rounded bg-surface-container font-label-sm text-label-sm text-primary">#{shortId(e.orderId)}</bdi>}</p><p className="font-body-sm text-body-sm text-on-surface-variant truncate">{date(e.at)}{e.note ? ` · ${e.note}` : ""}</p></div>
      <div className="text-end"><Sign e={e} /><p className="font-label-sm text-label-sm text-on-surface-variant">{e.amount > 0 ? t("اتضاف", "Added to balance") : t("اتخصم", "Deducted")}</p></div>
    </>
  );
  const cls = "flex items-center gap-space-sm p-space-md";
  return e.orderId ? <Link to={`/orders/${e.orderId}`} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

/* ------------------------------------------------------------ C17 */
export function WalletHistory() {
  const { t, money, date } = useApp();
  const [asset, setAsset] = useState("all");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const wallet = useLoad(() => api.wallet.mine());
  const sum = useLoad(() => api.wallet.summary().catch(() => null));
  const list = useLoad(() => api.wallet.entries({ page, limit: 8, ...(asset !== "all" ? { asset } : {}) }), [asset, page]);
  const w = wallet.data?.wallet; const s = sum.data?.summary;
  const rows = (list.data?.entries ?? []).filter((e) => (!type || e.type === type) && (!q || `${e.orderId ?? ""} ${e.note ?? ""} ${kindOf(e.type).en} ${kindOf(e.type).ar}`.toLowerCase().includes(q.toLowerCase())));
  const exportCsv = () => {
    const lines = [["date", "type", "asset", "amount", "order", "note"], ...rows.map((e) => [e.at, e.type, e.asset, e.amount, e.orderId ?? "", (e.note ?? "").replaceAll('"', "'")])];
    const blob = new Blob(["﻿" + lines.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n")], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "wallet-statement.csv" }); a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <TopBar back="/wallet" title={t("سجل المحفظة والنقاط", "Wallet & Points History")} end={null} quiet />
      <div className="page-container py-space-sm flex flex-col gap-space-md md:py-space-lg">
        <header className="flex flex-col gap-space-xs">
          <Crumbs items={[[t("المحفظة", "Wallet"), "/wallet"], [t("السجل", "History")]]} />
          <div className="flex items-end justify-between gap-space-md flex-wrap"><div><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("سجل المحفظة والنقاط", "Wallet & Points History")}</h1><p className="text-on-surface-variant">{t("كل حركات الرصيد والكاش باك والنقاط.", "Detailed ledger of credits, cashback, loyalty points, and order redemptions.")}</p></div>
            <Button kind="tonal" size="md" icon="download" onClick={exportCsv}>{t("تحميل كشف الحساب", "Download Statement")}</Button></div>
        </header>
        {w && (
          <div className="grid gap-space-md md:grid-cols-3">
            <div className="card p-space-md flex flex-col gap-space-xs"><span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("الرصيد المتاح", "Available balance")}</span><bdi className="font-headline-xl text-headline-xl text-primary">{money(w.balance, true)}</bdi><p className="flex justify-between font-body-sm text-body-sm text-on-surface-variant"><span className="flex items-center gap-1 text-tertiary"><Icon name="check_circle" className="text-[16px]" />{t("جاهز للدفع", "Ready for checkout")}</span><span>{t("بيتخصم تلقائي", "Instant auto-apply")}</span></p></div>
            <div className="card p-space-md flex flex-col gap-space-xs"><span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("نقاط الولاء", "Loyalty points")}</span><span className="font-headline-xl text-headline-xl text-tertiary">{w.points} <span className="text-body-md text-on-surface-variant">{t("نقطة", "pts")}</span></span><p className="flex justify-between font-body-sm text-body-sm text-on-surface-variant"><span>{t("القيمة", "Value")}: {money(w.pointsWorth, true)}</span><span className="text-tertiary">{Math.round(1 / w.loyalty.pointValue)} {t("نقطة", "pts")} = {money(1, true)}</span></p></div>
            <div className="card p-space-md flex flex-col gap-space-xs"><span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("إجمالي التوفير", "Lifetime savings")}</span><bdi className="font-headline-xl text-headline-xl">{money(s?.lifetimeSavings ?? 0, true)}</bdi><p className="flex justify-between font-body-sm text-body-sm text-on-surface-variant"><span>{t("من المكافآت والخصومات", "Via rewards & discounts")}</span>{s && <span>{t("المستوى", "Tier")}: {t(s.tier.nameAr, s.tier.name)}</span>}</p></div>
          </div>
        )}
        <div className="card p-space-sm flex flex-wrap items-center gap-space-sm">
          <Segment className="w-full md:w-auto md:min-w-[300px]" value={asset} onChange={(v) => { setAsset(v); setPage(1); }} options={[{ value: "all", label: t("الكل", "All Activity") }, { value: "money", label: t("فلوس", "Money (EGP)") }, { value: "points", label: t("نقاط", "Points (Pts)") }]} />
          <label className="flex-1 min-w-[200px] relative"><span className="absolute inset-y-0 start-3 flex items-center text-outline pointer-events-none"><Icon name="search" /></span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("دور بالطلب أو الملاحظة…", "Search transaction or order ID…")} className="w-full h-11 ps-11 pe-3 rounded-lg bg-surface-container outline-none" /></label>
          <select value={type} onChange={(e) => setType(e.target.value)} className="h-11 rounded-lg bg-surface-container px-3" aria-label={t("النوع", "Type")}><option value="">{t("كل الأنواع", "All Types")}</option>{Object.keys(ENTRY).map((k) => <option key={k} value={k}>{t(ENTRY[k].ar, ENTRY[k].en)}</option>)}</select>
        </div>
        <State load={list} isEmpty={() => false}>
          {() => !rows.length ? <Empty icon="receipt_long" title={t("مفيش حركات", "No transactions yet")} text={t("الرصيد من الاسترداد والمكافآت هيظهر هنا", "Credit from refunds and rewards shows up here")} /> : (
            <div className="card overflow-hidden">
              <div className="hidden md:grid grid-cols-[1.1fr_2.4fr_1fr_1.3fr_1fr] gap-space-md px-space-md py-space-sm bg-surface-container font-label-sm text-label-sm text-on-surface-variant uppercase"><span>{t("التاريخ", "Date & time")}</span><span>{t("النوع والوصف", "Transaction type & description")}</span><span>{t("الطلب / المرجع", "Order / Ref ID")}</span><span>{t("المصدر", "Channel / source")}</span><span className="text-end">{t("المبلغ", "Amount")}</span></div>
              {rows.map((e) => { const k = kindOf(e.type); return (
                <div key={e._id} className="grid md:grid-cols-[1.1fr_2.4fr_1fr_1.3fr_1fr] gap-x-space-md gap-y-1 px-space-md py-space-sm items-center border-t border-surface-container first:border-t-0">
                  <span className="font-body-sm text-body-sm text-on-surface-variant">{date(e.at)}</span>
                  <span className="flex items-center gap-space-sm min-w-0"><span className={cx("size-10 rounded-lg flex items-center justify-center shrink-0", k.tone)}><Icon name={k.icon} className="text-[20px]" /></span><span className="min-w-0"><span className="block font-label-lg text-label-lg">{t(k.ar, k.en)}</span>{e.note && <span className="block font-body-sm text-body-sm text-on-surface-variant truncate">{e.note}</span>}</span></span>
                  <span>{e.orderId ? <Link to={`/orders/${e.orderId}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-primary-fixed text-primary font-label-sm text-label-sm"><bdi dir="ltr">#{shortId(e.orderId)}</bdi><Icon name="open_in_new" className="text-[12px]" /></Link> : <bdi dir="ltr" className="px-2 py-0.5 rounded bg-surface-container font-mono text-[11px] uppercase">{e.type.replace(/_/g, "-")}</bdi>}</span>
                  <span className="font-body-md text-body-md">{t(k.channel[0], k.channel[1])}</span>
                  <span className="md:text-end"><Sign e={e} /></span>
                </div>); })}
              <div className="flex items-center justify-between flex-wrap gap-space-sm p-space-md bg-surface-container-low border-t border-surface-container"><span className="font-body-sm text-body-sm text-on-surface-variant">{t(`${list.data.pagination.total} حركة`, `Showing ${rows.length} of ${list.data.pagination.total} transactions`)}</span><Pager meta={list.data.pagination} onPage={setPage} /></div>
            </div>
          )}
        </State>
        <div className="rounded-xl bg-surface-container p-space-md flex items-center gap-space-md flex-wrap"><span className="size-12 rounded-lg bg-surface-container-lowest flex items-center justify-center text-primary"><Icon name="auto_awesome" /></span><div className="flex-1 min-w-[200px]"><p className="font-label-lg text-label-lg">{t("إزاي النقاط والرصيد بيشتغلوا؟", "How do points & credits interact?")}</p><p className="text-on-surface-variant font-body-sm text-body-sm">{t("الرصيد بيقلل المبلغ المدفوع كاش، والنقاط بتتحول لرصيد في أي وقت من المحفظة.", "Credits directly reduce cash needed at checkout. Loyalty points can be converted anytime inside the Wallet tab.")}</p></div><Link to="/wallet" className="h-11 px-space-md rounded-lg bg-surface-container-lowest flex items-center font-label-lg text-label-lg">{t("إدارة المحفظة", "Manage Wallet")}</Link></div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ C18 */
export function Invite() {
  const { t, money, notify , locale } = useApp();
  const wallet = useLoad(() => api.wallet.mine());
  const ref = useLoad(() => api.wallet.referrals().catch(() => null));
  const w = wallet.data?.wallet; const r = ref.data?.referrals;
  const link = w?.referralCode ? `${location.origin}/sign-up?ref=${w.referralCode}` : "";
  const message = w ? t(`جرّب Paprika! استخدم كودي ${w.referralCode} واحصل على ${money(w.referral.refereeReward)} على أول طلب: ${link}`, `Hey! I've been ordering on Paprika. Use my code ${w.referralCode} to get ${money(w.referral.refereeReward)} off your first order: ${link}`) : "";
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); notify(t("تم النسخ", "Copied")); } catch { notify(text); } };
  const share = (url) => window.open(url, "_blank", "noopener");
  const enc = encodeURIComponent(message);
  const channels = [
    { icon: "chat", name: "WhatsApp", sub: t("رسالة فورية", "Instant chat dispatch"), go: () => share(`https://wa.me/?text=${enc}`) },
    { icon: "send", name: "Telegram", sub: t("قناة أو مباشر", "Channel or direct"), go: () => share(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${enc}`) },
    { icon: "sms", name: t("رسالة SMS", "SMS / Message"), sub: t("رسالة عادية", "Standard messaging"), go: () => { location.href = `sms:?&body=${enc}`; } },
    { icon: "mail", name: t("إيميل", "Email Invite"), sub: t("رسالة منسقة", "Formatted note"), go: () => { location.href = `mailto:?subject=${encodeURIComponent("Paprika")}&body=${enc}`; } },
  ];
  const steps = w ? [
    [t("شارك كودك", "Share your code"), t("ابعت الكود أو اللينك لأصحابك.", "Send your unique invite link or code to friends.")],
    [t(`هما ياخدوا ${money(w.referral.refereeReward)}`, `They get ${money(w.referral.refereeReward)}`), t("بياخدوا الرصيد على أول طلب أوتوماتيك.", "They receive credit on their first meal automatically.")],
    [t(`إنت تاخد ${money(w.referral.referrerReward)}`, `You get ${money(w.referral.referrerReward)}`), t("لما طلبهم يتسلم، الرصيد بيتضاف لمحفظتك.", "Once their order is delivered, credit lands in your wallet.")],
  ] : [];
  return (
    <>
      <TopBar back="/wallet" title={t("ادعو أصحابك", "Invite Friends")} end={null} quiet />
      <State load={wallet}>
        {() => !w.referral.enabled ? <Empty icon="pause_circle" title={t("الدعوات متوقفة حالياً", "Invitations are paused right now")} /> : (
          <div className="page-container py-space-sm flex flex-col gap-space-lg md:py-space-lg">
            <header className="flex items-start justify-between gap-space-md flex-wrap">
              <div className="flex flex-col gap-space-xs"><Crumbs items={[[t("الحساب", "Account"), "/account"], [t("ادعو أصحابك", "Invite Friends")]]} />
                <span className="inline-flex items-center gap-space-xs self-start"><span className="px-2 py-0.5 rounded-full bg-primary-fixed text-primary font-label-sm text-label-sm uppercase">{t("برنامج الدعوات", "Gourmet referral program")}</span><span className="text-tertiary font-label-sm text-label-sm">{r ? `${t("المستوى", "Tier")} ${Math.floor(r.rewarded / 5) + 1}` : ""}</span></span>
                <h1 className="hidden md:block font-headline-xl text-headline-xl">{t("ادعو أصحابك وشاركهم الأكل", "Invite Friends & Share the Table")}</h1>
                <p className="text-on-surface-variant max-w-xl">{t(`اصحابك ياخدوا ${money(w.referral.refereeReward)} على أول طلب، وإنت تاخد ${money(w.referral.referrerReward)} لما طلبهم يوصل.`, `Give your friends ${money(w.referral.refereeReward)} off their first delivery, and earn ${money(w.referral.referrerReward)} when their order arrives.`)}</p></div>
              <div className="card p-space-sm flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-primary-fixed text-primary flex items-center justify-center"><Icon name="account_balance_wallet" /></span><div><p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("رصيد الدعوات", "Referral balance")}</p><bdi className="font-headline-md text-headline-md">{money(r?.rewardsEarned ?? 0, true)}</bdi></div></div>
            </header>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-space-md lg:grid-cols-2 lg:items-start">
              <div className="flex flex-col gap-space-md">
                <section className="card p-space-lg flex flex-col gap-space-sm">
                  <div className="flex items-center justify-between gap-space-sm flex-wrap"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="confirmation_number" className="text-primary" />{t("كود الدعوة الخاص بيك", "Your Exclusive Referral Code")}</h2><span className="px-2 py-0.5 rounded bg-primary text-on-primary font-label-sm text-label-sm">{money(w.referral.referrerReward)} {t("مكافأة", "Bonus")}</span></div>
                  <CopyCode code={w.referralCode} big />
                  <div className="flex items-center justify-between gap-space-sm rounded-lg bg-surface-container px-space-sm py-space-xs"><span className="flex items-center gap-space-xs min-w-0"><Icon name="link" className="text-[18px] text-on-surface-variant" /><bdi dir="ltr" className="truncate font-body-sm text-body-sm">{link}</bdi></span><Button kind="tonal" size="sm" onClick={() => copy(link)}>{t("نسخ اللينك", "Copy Link")}</Button></div>
                </section>
                <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex justify-between items-center"><h2 className="font-headline-md text-headline-md">{t("قنوات المشاركة", "Direct Share Channels")}</h2><span className="font-label-sm text-label-sm text-on-surface-variant">{t("دوس للإرسال", "Tap to dispatch")}</span></div>
                  <div className="grid grid-cols-2 gap-space-xs">{channels.map((c) => <button key={c.name} type="button" onClick={c.go} className="flex items-center gap-space-sm rounded-lg bg-surface-container p-space-sm text-start hover:bg-surface-container-high"><span className="size-10 rounded-lg bg-surface-container-lowest text-primary flex items-center justify-center"><Icon name={c.icon} /></span><span><span className="block font-label-lg text-label-lg">{c.name}</span><span className="block font-body-sm text-body-sm text-on-surface-variant">{c.sub}</span></span></button>)}</div></section>
                <section className="card p-space-lg flex flex-col gap-space-xs"><p className="flex justify-between font-label-sm text-label-sm text-on-surface-variant uppercase"><span>{t("معاينة الرسالة", "Message preview for friends")}</span><span>{t("اللي هيشوفوه", "What they see")}</span></p><p className="rounded-lg bg-surface-container-lowest border border-surface-container p-space-sm italic">“{message}”</p><p className="flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant"><Icon name="check_circle" className="text-tertiary text-[16px]" />{t("فيها لينك شخصي وكودك أوتوماتيك", "Includes personal link & automatic voucher attribution")}</p></section>
              </div>
              <div className="flex flex-col gap-space-md">
                <section className="card p-space-lg flex flex-col gap-space-md">
                  <div className="flex items-start justify-between"><div className="flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-tertiary-fixed text-tertiary flex items-center justify-center"><Icon name="emoji_events" /></span><div><h2 className="font-headline-md text-headline-md">{t("الإنجازات والأثر", "Milestones & Impact")}</h2><p className="font-body-sm text-body-sm text-on-surface-variant">{t("أداء دعواتك ومكافآتك لحظة بلحظة", "Real-time referral performance and reward payouts")}</p></div></div></div>
                  {ref.loading ? <div className="flex justify-center text-primary py-space-md"><Spinner className="size-6" /></div> : r && (
                    <>
                      <div className="grid grid-cols-3 gap-space-xs">
                        {[[t("انضموا", "Friends joined"), r.joined, t("صديق", "Friends"), t("نشطين", "Active dining")], [t("مكافآت", "Rewards earned"), money(r.rewardsEarned, true), "", t("اتضافت للمحفظة", "Credited to wallet")], [t("معلّق", "Inactive / pending"), r.pending, t("صديق", "Friend"), t("مستني أول طلب", "Awaiting 1st meal")]].map(([label, value, unit, sub]) => <div key={label} className="rounded-lg bg-surface-container p-space-sm"><p className="font-label-sm text-label-sm text-on-surface-variant uppercase">{label}</p><p className="font-headline-lg text-headline-lg">{value} <span className="text-label-lg text-on-surface-variant">{unit}</span></p><p className="font-label-sm text-label-sm text-tertiary">{sub}</p></div>)}
                      </div>
                      <div className="rounded-lg bg-surface-container p-space-sm flex flex-col gap-space-xs"><p className="flex justify-between font-label-lg text-label-lg"><span className="flex items-center gap-space-xs"><Icon name="military_tech" className="text-primary text-[18px]" />{t(`${r.milestone.progress} من ${r.milestone.target} أصدقاء`, `${r.milestone.progress} of ${r.milestone.target} friends rewarded`)}</span></p><div className="h-2 rounded-full bg-surface-container-highest overflow-hidden"><div className="h-full bg-primary" style={{ width: `${Math.min(100, (r.milestone.progress / r.milestone.target) * 100)}%` }} /></div><p className="flex justify-between font-label-sm text-label-sm text-on-surface-variant"><span>{t("الحالي", "Current")}: {r.rewarded}</span><span>{t(`باقي ${r.milestone.target - r.milestone.progress} للمستوى الجاي`, `${r.milestone.target - r.milestone.progress} more orders needed for next tier`)}</span></p></div>
                      <div><p className="flex justify-between font-label-lg text-label-lg mb-space-xs"><span>{t("نشاط الأصدقاء", "Invited Friends Activity")}</span></p>
                        {!r.friends.length ? <p className="text-on-surface-variant text-center py-space-md">{t("لسه محدش انضم بكودك", "No one has joined with your code yet")}</p> : (
                          <ul className="flex flex-col gap-space-xs">{r.friends.map((f, i) => (
                            <li key={i} className="flex items-center gap-space-sm rounded-lg bg-surface-container p-space-sm"><span className={cx("size-10 rounded-full flex items-center justify-center font-label-lg", f.status === "rewarded" ? "bg-tertiary text-on-tertiary" : "bg-surface-container-highest")}>{f.name.slice(0, 2).toUpperCase()}</span><div className="flex-1 min-w-0"><p className="font-label-lg text-label-lg truncate"><bdi>{f.name}</bdi> <span className="font-body-sm text-body-sm text-on-surface-variant">· {new Date(f.joinedAt).toLocaleDateString(locale, { day: "numeric", month: "short" })}</span></p><p className={cx("font-body-sm text-body-sm flex items-center gap-1", f.status === "rewarded" ? "text-tertiary" : "text-on-surface-variant")}><Icon name={f.status === "rewarded" ? "done_all" : "schedule"} className="text-[14px]" />{f.status === "rewarded" ? t("الطلب اتسلم", "Order completed") : t("مسجل (مستني أول طلب)", "Registered (awaiting first order)")}</p></div><div className="text-end"><p className={cx("font-label-lg text-label-lg", f.status === "rewarded" && "text-tertiary")}>{f.status === "rewarded" ? "+" : ""}{money(f.reward, true)}</p><p className="font-label-sm text-label-sm text-on-surface-variant">{f.status === "rewarded" ? t("اتسلم", "Delivered") : t("معلّق", "Pending")}</p></div></li>))}</ul>)}
                      </div>
                    </>
                  )}
                </section>
                <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex justify-between items-center"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="menu_book" className="text-primary" />{t("إزاي بتشتغل", "How it works")}</h2><span className="font-label-sm text-label-sm text-tertiary uppercase">{t("٣ خطوات بسيطة", "Simple 3-step flow")}</span></div>
                  <ol className="grid gap-space-xs md:grid-cols-3">{steps.map(([title, text], i) => <li key={i} className="rounded-lg bg-surface-container p-space-sm flex flex-col gap-space-xs"><span className={cx("size-7 rounded-full flex items-center justify-center text-on-primary font-label-lg", i === 2 ? "bg-tertiary" : "bg-primary")}>{i + 1}</span><p className="font-label-lg text-label-lg">{title}</p><p className="font-body-sm text-body-sm text-on-surface-variant">{text}</p></li>)}</ol>
                  <p className="flex items-center gap-space-xs rounded-lg bg-surface-container p-space-sm font-body-sm text-body-sm text-on-surface-variant"><Icon name="info" className="text-[16px]" />{t("للمستخدمين الجدد فقط. رصيد المحفظة مالوش تاريخ انتهاء.", "Valid for new users only. Wallet credits never expire.")}</p></section>
              </div>
            </div>
          </div>
        )}
      </State>
    </>
  );
}
