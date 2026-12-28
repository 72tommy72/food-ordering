/* C02 Search (desktop): filters sidebar, tabs, sort, matching restaurants and dishes. */
import { useEffect, useState } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { useZone } from "../../../state/useZone.js";
import { navigate, useLocation } from "../../../router.js";
import { Button, Empty, Icon, Img, Link, Spinner, State, Thumb, cx, cityLabel } from "../../../components/ui.jsx";
import { useCuisines } from "../Browse.jsx";
import { StarIcon } from "../../../components/icons.jsx";

const readRecent = () => { try { return JSON.parse(localStorage.getItem("food.recent")) ?? []; } catch { return []; } };
const saveRecent = (list) => { try { localStorage.setItem("food.recent", JSON.stringify(list)); } catch { /* storage blocked */ } };
const TIMES = [[0, "أي وقت", "Any time"], [25, "أقل من ٢٥ دقيقة", "< 25 mins"], [35, "أقل من ٣٥ دقيقة", "< 35 mins"], [45, "أقل من ٤٥ دقيقة", "< 45 mins"]];
const SORTS = [["relevance", "الأنسب", "Relevance"], ["rating", "الأعلى تقييماً", "Top rated"], ["fastest", "الأسرع", "Fastest delivery"], ["cheapest", "الأرخص", "Lowest price"]];

function Highlight({ text, q }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark className="bg-transparent text-primary">{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

function DishCard({ p, q }) {
  const { t, L, money, user, setCartView, notify, fail } = useApp();
  const [busy, setBusy] = useState(false);
  const needsChoice = p.optionGroups?.some((g) => g.minSelect > 0);
  const open = `/branches/${p.branchId}?product=${p._id}`;
  const add = async () => {
    if (!user) return navigate(`/sign-in?next=${encodeURIComponent(open)}`);
    if (user.role !== "customer") return fail(new Error(t("الطلب متاح لحسابات العملاء فقط", "Only customer accounts can order")));
    if (needsChoice || p.optionGroups?.length) return navigate(open);
    setBusy(true);
    try { setCartView(await api.cart.add({ productId: p._id, quantity: 1 })); notify(t("اتضاف للسلة ✓", "Added to basket ✓")); }
    catch (error) { if (error.code === "CART_BRANCH_MISMATCH") navigate(open); else fail(error); }
    finally { setBusy(false); }
  };
  const ok = p.isOrderable !== false;
  return (
    <article className={cx("card overflow-hidden flex flex-col justify-between", !ok && "opacity-70")}>
      <Link to={open} className="flex flex-col">
        <span className="relative block aspect-[4/3] bg-surface-container"><Thumb src={p.image?.url} className="size-full" />{p.place && <span className="absolute bottom-space-xs start-space-xs px-2 py-0.5 rounded-full bg-surface-container-lowest/90 font-label-sm">{L({ name: p.place.restaurantName, nameAr: p.place.restaurantNameAr })}</span>}</span>
        <span className="p-space-md block"><h4 className="font-headline-md text-headline-md"><Highlight text={L(p)} q={q} /></h4><span className="block font-body-sm text-on-surface-variant line-clamp-2 mt-1">{L(p, "description")}</span></span>
      </Link>
      <div className="px-space-md pb-space-md flex items-end justify-between gap-space-sm">
        <div><span className="block font-label-sm uppercase text-on-surface-variant">{t("السعر", "Price")}</span><bdi className="font-headline-md text-headline-md">{money(p.price)}</bdi></div>
        <Button size="sm" icon={ok ? "add" : undefined} busy={busy} disabled={!ok} onClick={add}>{ok ? t("أضف", "Add") : t("غير متاح", "Unavailable")}</Button>
      </div>
    </article>
  );
}

function PlaceCard({ r, cuisineName }) {
  const { t, L, money } = useApp();
  return (
    <article className="relative card overflow-hidden flex flex-col transition-shadow hover:shadow-md">
      <Link to={`/restaurants/${r._id}`} className="absolute inset-0 z-[1]" aria-label={L(r)} />
      <div className="relative aspect-video bg-surface-container">
        <Img src={r.cover?.url} icon="restaurant" className="size-full object-cover" />
        {r.rating?.count > 0 && <span className="absolute top-space-xs start-space-xs flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-lowest/95 font-label-md"><StarIcon state={"full"} className="text-[14px] text-secondary" />{r.rating.average.toFixed(1)}<span className="text-on-surface-variant font-body-sm">({r.rating.count})</span></span>}
        {r.delivery && <span className="absolute bottom-space-xs end-space-xs px-2 py-0.5 rounded-full bg-inverse-surface/85 text-inverse-on-surface font-label-sm">{r.delivery.minMinutes}-{r.delivery.maxMinutes} {t("دقيقة", "min")}</span>}
        {r.isOpenNow === false && <span className="absolute top-space-xs end-space-xs px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-label-sm">{t("مقفول", "Closed")}</span>}
      </div>
      <div className="p-space-md flex flex-col gap-space-xs">
        <div><h4 className="font-headline-md text-headline-md">{L(r)}</h4><p className="font-body-sm text-on-surface-variant">{r.cuisines.map(cuisineName).join(" · ")}</p></div>
        <div className="flex items-center justify-between gap-space-xs font-label-md text-on-surface-variant">
          <span className="flex items-center gap-1"><Icon name="moped" className="text-[16px] text-primary" />{r.delivery ? (r.delivery.fee > 0 ? <><bdi>{money(r.delivery.fee)}</bdi> {t("توصيل", "delivery")}</> : t("توصيل مجاني", "Free delivery")) : t("اختار منطقتك", "Pick your zone")}</span>
          <span className="flex items-center gap-2">{r.priceLevel && <span aria-label={t("مستوى السعر", "Price level")} className="tracking-widest"><span className="text-on-surface">{"$".repeat(r.priceLevel)}</span><span className="opacity-30">{"$".repeat(3 - r.priceLevel)}</span></span>}{r.zoneName && <span>{r.zoneName}</span>}</span>
        </div>
      </div>
    </article>
  );
}

export default function SearchDesktop() {
  const { t, L } = useApp();
  const { query } = useLocation();
  const q = query.get("q") ?? "";
  const [zone] = useZone();
  const zones = useLoad(() => api.catalog.zones().catch(() => ({ zones: [] })));
  const cuisineNames = useCuisines();
  const [text, setText] = useState(q);
  const [tab, setTab] = useState("all");
  const [sort, setSort] = useState("relevance");
  const [picked, setPicked] = useState([]);
  const [budget, setBudget] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [recent, setRecent] = useState(readRecent);

  const go = (value) => navigate(value ? `/search?q=${encodeURIComponent(value)}` : "/search", { replace: true });
  useEffect(() => { if (text.trim() !== q) setText(q); }, [q]);
  useEffect(() => {
    const value = text.trim();
    if (value === q) return undefined;
    const timer = setTimeout(() => go(value), 450);
    return () => clearTimeout(timer);
  }, [text]);

  const filters = { cuisines: picked.join(","), budget: budget || undefined, maxMinutes: minutes || undefined, zoneId: zone || undefined, sort };
  const key = JSON.stringify(filters);
  const results = useLoad(() => (q.length >= 2 ? api.catalog.search(q, filters) : Promise.resolve(null)), [q, key]);
  const d = results.data;
  useEffect(() => {
    if (q.length < 2 || !d || !((d.counts?.restaurants ?? d.restaurants.length) + (d.counts?.products ?? d.products.length))) return;
    const next = [q, ...recent.filter((x) => x !== q)].slice(0, 6);
    setRecent(next); saveRecent(next);
  }, [d]);

  const zoneName = zones.data?.zones?.find((z) => z._id === zone);
  const toggle = (c) => setPicked((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const filtered = picked.length > 0 || budget > 0 || minutes > 0;
  const total = d ? d.restaurants.length + d.products.length : 0;
  const tabBtn = (id, label, count) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cx("relative h-12 px-space-md flex items-center gap-space-xs font-label-lg", tab === id ? "text-primary" : "text-on-surface-variant hover:text-on-surface")}>{label}<span className={cx("px-1.5 rounded-full font-label-sm", tab === id ? "bg-primary text-on-primary" : "bg-surface-container")}>{count}</span>{tab === id && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />}</button>;

  return (
    <div className="page-container py-space-lg flex flex-col gap-space-lg">
      <section className="flex flex-col gap-space-xs">
        <form className="card flex items-center gap-space-sm px-space-md h-16 focus-within:shadow-[0_0_0_2px_var(--color-primary)]" onSubmit={(e) => { e.preventDefault(); go(text.trim()); }}>
          <Icon name="search" className="text-primary text-[26px]" />
          <input className="flex-1 bg-transparent outline-none font-body-lg text-body-lg" autoFocus maxLength={80} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("دور على مطعم أو أكلة أو مطبخ...", "Search restaurants, cuisines, or dishes...")} />
          {text && <button type="button" aria-label={t("مسح", "Clear")} title={t("مسح", "Clear search query")} className="size-9 rounded-full hover:bg-surface-container flex items-center justify-center" onClick={() => { setText(""); go(""); }}><Icon name="close" /></button>}
          <Button type="submit" size="md">{t("بحث", "Find")}</Button>
        </form>
        <div className="flex items-center justify-between gap-space-sm flex-wrap font-body-md text-on-surface-variant">
          <span className="flex items-center gap-space-xs flex-wrap"><span>{t("التوصيل إلى", "Targeting")}: <strong className="text-on-surface">{zoneName ? `${L(zoneName)}, ${cityLabel(zoneName)}` : t("كل المناطق", "All areas")}</strong></span>{d && q.length >= 2 && <><span className="size-1 rounded-full bg-outline" /><span>{t("عرض", "Showing")} <strong className="text-on-surface">{total}</strong> {t("نتيجة", "results")}</span></>}</span>
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm"><Icon name="bolt" className="text-[14px]" />{t("توصيل فوري متاح", "Instant Dispatch Available")}</span>
        </div>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)] gap-space-lg items-start">
        <aside className="flex flex-col gap-space-md lg:sticky lg:top-28">
          {recent.length > 0 && (
            <section className="card p-space-md flex flex-col gap-space-xs">
              <div className="flex items-center justify-between"><h2 className="flex items-center gap-space-xs font-headline-md text-headline-md"><Icon name="history" className="text-primary" />{t("بحثت قبل كده", "Recent")}</h2><button type="button" className="font-label-sm text-primary" onClick={() => { setRecent([]); saveRecent([]); }}>{t("مسح الكل", "Clear all")}</button></div>
              {recent.map((r) => <button key={r} type="button" onClick={() => { setText(r); go(r); }} className="flex items-center justify-between gap-space-xs rounded-lg px-space-xs min-h-10 hover:bg-surface-container-low text-start"><span className="flex items-center gap-space-xs min-w-0"><Icon name="schedule" className="text-[16px] text-on-surface-variant" /><span className="truncate">{r}</span></span><Icon name="north_west" className="text-[16px] text-on-surface-variant rtl:-scale-x-100" /></button>)}
            </section>
          )}
          <section className="card p-space-md flex flex-col gap-space-md">
            <div className="flex items-center justify-between"><h2 className="font-headline-md text-headline-md">{t("المطابخ", "Cuisines")}</h2>{filtered ? <button type="button" className="font-label-sm text-primary" onClick={() => { setPicked([]); setBudget(0); setMinutes(0); }}>{t("إلغاء الفلاتر", "Reset")}</button> : <span className="font-label-sm text-on-surface-variant uppercase">{t("فلتر", "Filter")}</span>}</div>
            <div className="flex flex-col gap-1">
              {(d?.facets?.cuisines ?? []).map((f) => (
                <label key={f.cuisine} className="flex items-center justify-between gap-space-xs min-h-10 px-space-xs rounded-lg cursor-pointer hover:bg-surface-container-low">
                  <span className="flex items-center gap-space-xs"><input type="checkbox" className="size-5 accent-[var(--color-primary)]" checked={picked.includes(f.cuisine)} onChange={() => toggle(f.cuisine)} /><span>{cuisineNames.name(f.cuisine)}</span></span>
                  <span className="font-label-sm text-on-surface-variant">{f.count}</span>
                </label>
              ))}
              {d && !(d.facets?.cuisines?.length) && <p className="text-on-surface-variant font-body-sm">{t("مفيش مطابخ للنتايج دي", "No cuisines for these results")}</p>}
            </div>
            <div className="flex flex-col gap-space-xs"><span className="font-label-sm uppercase text-on-surface-variant tracking-wider">{t("مستوى الميزانية", "Budget Level")}</span>
              <div className="grid grid-cols-3 gap-space-xs" role="group">{[1, 2, 3].map((n) => <button key={n} type="button" aria-pressed={budget === n} onClick={() => setBudget(budget === n ? 0 : n)} className={cx("h-10 rounded-lg font-label-lg border", budget === n ? "bg-primary text-on-primary border-primary" : "bg-surface-container border-transparent hover:bg-surface-container-high")}>{"$".repeat(n)}</button>)}</div></div>
            <div className="flex flex-col gap-space-xs"><span className="font-label-sm uppercase text-on-surface-variant tracking-wider flex items-center gap-1"><Icon name="two_wheeler" className="text-[16px]" />{t("وقت التوصيل", "Delivery Time")}</span>
              <div className="flex flex-wrap gap-space-xs" role="group">{TIMES.map(([m, ar, en]) => <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={cx("px-3 h-9 rounded-full font-label-md border", minutes === m ? "bg-primary-fixed text-primary border-primary" : "bg-surface-container border-transparent hover:bg-surface-container-high")}>{t(ar, en)}</button>)}</div></div>
          </section>
        </aside>

        <main className="flex flex-col gap-space-lg min-w-0">
          {q.length < 2 ? <Empty icon="search" title={t("نفسك في إيه؟", "What are you craving?")} text={t("اكتب حرفين على الأقل", "Type at least 2 characters")} /> : (
            <State load={results}>
              {(r) => (
                <>
                  <div className="flex items-center justify-between gap-space-md border-b border-surface-container flex-wrap">
                    <div role="tablist" className="flex">{[tabBtn("all", t("كل النتائج", "All Results"), r.restaurants.length + r.products.length), tabBtn("restaurants", t("مطاعم", "Restaurants"), r.restaurants.length), tabBtn("dishes", t("أكلات", "Dishes"), r.products.length)]}</div>
                    <label className="flex items-center gap-space-xs font-label-md text-on-surface-variant">{t("ترتيب", "Sort by")}
                      <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-10 rounded-lg bg-surface-container px-space-sm text-on-surface font-label-lg outline-none">{SORTS.map(([v, ar, en]) => <option key={v} value={v}>{t(ar, en)}</option>)}</select></label>
                  </div>
                  {!r.restaurants.length && !r.products.length && <Empty icon="search_off" title={t("مفيش نتائج", "No results")} text={filtered ? t("جرّب تقلل الفلاتر", "Try removing some filters") : undefined} />}
                  {tab !== "dishes" && r.restaurants.length > 0 && (
                    <section className="flex flex-col gap-space-sm">
                      <div className="flex items-baseline justify-between"><h3 className="font-headline-lg text-headline-lg">{t("المطاعم", "Featured Restaurants")} <span className="font-body-md text-on-surface-variant">{t(`لـ "${q}"`, `for "${q}"`)}</span></h3>{tab === "all" && <Link to="/" className="flex items-center gap-1 text-primary font-label-lg">{t("كل المطاعم", "View all restaurants")}<Icon name="chevron_right" className="text-[18px] rtl:-scale-x-100" /></Link>}</div>
                      <div className="grid gap-space-md md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{r.restaurants.map((x) => <PlaceCard key={x._id} r={x} cuisineName={cuisineNames.name} />)}</div>
                    </section>
                  )}
                  {tab !== "restaurants" && r.products.length > 0 && (
                    <section className="flex flex-col gap-space-sm">
                      <div className="flex items-baseline justify-between"><h3 className="font-headline-lg text-headline-lg">{t("أكلات مطابقة", "Matching Dishes")} <span className="font-body-md text-on-surface-variant">{t("متاحة للتوصيل الفوري", "Available for instant delivery")}</span></h3><span className="font-label-sm text-on-surface-variant">{t("الأسعار شاملة الضريبة", "Prices include VAT")}</span></div>
                      <div className="grid gap-space-md md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{r.products.map((p) => <DishCard key={p._id} p={p} q={q} />)}</div>
                    </section>
                  )}
                </>
              )}
            </State>
          )}
        </main>
      </div>
    </div>
  );
}
