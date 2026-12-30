import { useEffect, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate, useLocation } from "../../router.js";
import { Address, Button, Chip, Dropdown, Empty, Heart, Icon, Link, Pill, Segment, State, Thumb, buttonClass, cx, useAction, useOtherName, cityLabel } from "../../components/ui.jsx";
import { useFavorites } from "../../state/useFavorites.js";
import { HeroCard } from "../../components/hero.jsx";
import { Avatar, BottomBar, LangToggle, TopBar } from "../../components/Shell.jsx";
import { useZone } from "../../state/useZone.js";
import { useDesktop } from "../../state/useDesktop.js";
import HomeDesktop from "./desktop/Home.jsx";
import RestaurantDesktop, { GuestReviews, Highlights } from "./desktop/Restaurant.jsx";
import SearchDesktop from "./desktop/Search.jsx";
import { StarIcon } from "../../components/icons.jsx";


export function useCuisines() {
  const { lang } = useApp();
  const load = useLoad(() => api.catalog.cuisines());
  const name = (value) => load.data?.labels.find((c) => c.value === value)?.[lang] ?? value;
  // The API splits the vocabulary into "what the food is" and "which kitchen
  // it comes from". An older API that sends no groups still works: everything
  // lands in one row instead of nothing rendering.
  const groups = load.data?.groups?.length
    ? load.data.groups
    : [{ key: "all", en: "Explore by culinary category", ar: "الأصناف", values: (load.data?.labels ?? []).map((c) => c.value) }];
  return { list: load.data?.labels ?? [], groups, name };
}

/**
 * The two dimensions as two dropdowns, so a customer picks from a list instead
 * of scanning a row: "Food type" holds what the dish is, "Cuisine" holds where
 * the kitchen is from. Both keep an "All" option, and a food type and a kitchen
 * can be picked together (Italian + Pizza).
 *
 * `counts` (value -> how many results carry it) is optional: the search page
 * passes it, so each list shows how much is behind a pick. `variant="stack"`
 * puts the two lists one under the other in a narrow column, like a sidebar.
 */
export function CuisineSelects({ groups, labels, dish, cuisine, onPick, variant = "mobile", counts }) {
  const { t, lang } = useApp();
  const label = (value) => labels.find((c) => c.value === value)?.[lang] ?? value;
  const desktop = variant === "desktop";
  const layout = desktop
    ? "flex flex-wrap items-end gap-space-md"
    : variant === "stack"
      ? "flex flex-col gap-space-xs"
      : "grid grid-cols-1 gap-space-xs px-gutter sm:grid-cols-2 sm:gap-space-sm";
  return (
    <div className={layout}>
      {groups.map((g) => {
        const kind = g.key === "cuisine" ? "cuisine" : "dish";
        const value = kind === "cuisine" ? cuisine : dish;
        const heading = t(g.ar, g.en);
        // A pick always shows, even when the current results do not carry it.
        const values = value && !g.values.includes(value) ? [value, ...g.values] : g.values;
        const options = [{ value: "", label: t("الكل", "All") }, ...values.map((v) => ({ value: v, label: label(v), count: counts?.[v] }))];
        return (
          <div key={g.key} className={desktop ? "w-60 shrink-0" : "w-full"}>
            <Dropdown value={value} options={options} onChange={(next) => onPick(kind, next)} label={heading}
              className="w-full [&>button]:w-full" panelClassName="w-full max-h-[min(60vh,22rem)] overflow-y-auto"
              trigger={({ open, selected }) => (
                <span className={cx("flex items-center justify-between gap-space-sm min-h-11 w-full px-space-sm rounded-xl transition-colors",
                  open ? "bg-surface-container-high ring-2 ring-primary" : "bg-surface-container/60 hover:bg-surface-container")}>
                  <span className="flex flex-col min-w-0 text-start">
                    <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider leading-none">{heading}</span>
                    <span className="font-label-lg text-label-lg truncate">{selected?.label ?? t("الكل", "All")}</span>
                  </span>
                  <Icon name="keyboard_arrow_down" className={cx("text-on-surface-variant text-[20px] shrink-0 transition-transform", open && "rotate-180")} />
                </span>
              )} />
          </div>
        );
      })}
    </div>
  );
}

const initials = (name) => {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
  return words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join("").toUpperCase() : (words[0] ?? "").slice(0, 2);
};

const OpenBadge = ({ open }) => {
  const { t } = useApp();
  return (
    <span className={cx("inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-label-sm text-label-sm shadow-sm", open ? "bg-tertiary text-on-tertiary" : "bg-inverse-surface text-inverse-on-surface")}>
      <span className={cx("size-1.5 rounded-full", open ? "bg-tertiary-fixed animate-pulse" : "bg-outline-variant")} />{open ? t("مفتوح الآن", "Open Now") : t("مقفول", "Closed")}
    </span>
  );
};

export function RestaurantCard({ r, cuisineName = (x) => x, favorites, zone }) {
  const { t, L, money } = useApp();
  const other = useOtherName()(r);
  const meta = [...r.cuisines.map(cuisineName), r.branchCount > 0 && (r.branchCount === 1 ? t("فرع واحد", "1 branch") : t(`${r.branchCount} فروع`, `${r.branchCount} branches`))].filter(Boolean);
  return (
    <article className="relative bg-surface-container-lowest rounded-xl overflow-hidden shadow-sm flex flex-col transition-all hover:shadow-md">
      <Link to={`/restaurants/${r._id}`} className="absolute inset-0 z-[1]" aria-label={L(r)} />
      <div className="relative w-full aspect-video bg-surface-container">
        {r.cover ? <img src={r.cover.url} alt="" loading="lazy" className="size-full object-cover" />
          : <span className="size-full flex items-center justify-center"><Icon name="restaurant" className="text-outline-variant text-[48px]" /></span>}
        {r.isOpenNow !== undefined && <span className="absolute top-space-xs start-space-xs"><OpenBadge open={r.isOpenNow} /></span>}
        {favorites && <Heart favorites={favorites} kind="restaurant" id={r._id} over="image" className="absolute top-space-xs end-space-xs z-[2]" />}
        <div className="absolute -bottom-3 end-space-md size-12 rounded-full bg-surface-container-lowest shadow-md p-0.5 flex items-center justify-center overflow-hidden">
          {r.logo ? <img src={r.logo.url} alt="" className="size-full rounded-full object-cover" />
            : <span className="size-full rounded-full bg-primary-container text-on-primary-container flex items-center justify-center font-bold text-xs">{initials(r.name)}</span>}
        </div>
      </div>
      <div className="p-space-md flex flex-col gap-space-2xs">
        <div className="pe-10">
          <div className="flex items-center flex-wrap gap-x-1.5">
            <h4 className="font-headline-md text-headline-md leading-tight">{L(r)}</h4>
            {other && <span className="font-label-sm text-label-sm text-on-surface-variant">(<bdi>{other}</bdi>)</span>}
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">{meta.join(" · ")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-space-xs mt-1">
          <span className="flex items-center gap-1 bg-surface-container-low px-2 py-0.5 rounded-md">
            <StarIcon state="full" className="size-[15px] text-secondary" />
            <span className="font-tabular-num-md text-tabular-num-md">{r.rating.average.toFixed(1)}</span>
            <span className="font-body-sm text-body-sm text-on-surface-variant">({r.rating.count})</span>
          </span>
          {r.serviceRating?.count > 0 && <span className="bg-tertiary-fixed text-on-tertiary-fixed px-2 py-0.5 rounded-md font-label-sm text-label-sm">{t("الخدمة", "Service")} {r.serviceRating.average.toFixed(1)}</span>}
        </div>
        <div className="mt-space-2xs pt-space-xs border-t border-surface-container flex items-center justify-between gap-2">
          <span className="font-body-sm text-body-sm text-on-surface-variant">
            {zone?.fee !== undefined && <><span className="text-primary font-medium"><bdi>{money(zone.fee)}</bdi> {t("توصيل", "delivery")}</span> · {t("الحد الأدنى", "Min")} <bdi>{money(zone.minimumOrder)}</bdi></>}
          </span>
          <span className="flex items-center gap-0.5 text-primary font-label-md text-label-md shrink-0">{t("شوف المنيو", "Explore Menu")}<Icon name="chevron_right" className="text-[16px] rtl:-scale-x-100" /></span>
        </div>
      </div>
    </article>
  );
}

function ZonePicker({ zones, zoneId, onChange }) {
  const { t, L } = useApp();
  const current = zones.find((z) => z._id === zoneId);
  const options = [{ value: "", label: t("كل المناطق", "All areas") }, ...zones.map((z) => ({ value: z._id, label: `${L(z)}${t("، ", ", ")}${cityLabel(z)}` }))];
  return (
    <Dropdown value={zoneId} options={options} onChange={onChange} label={t("منطقة التوصيل", "Delivery area")} className="max-w-full" panelClassName="w-[min(88vw,320px)]"
      trigger={({ open }) => (
        <span className={cx("flex items-center gap-space-2xs min-h-11 px-space-xs rounded-xl max-w-full transition-colors", open ? "bg-surface-container-high ring-2 ring-primary" : "bg-surface-container/60")}>
          <Icon name="location_on" className="text-primary" />
          <span className="flex flex-col min-w-0 text-start">
            <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider leading-none">{t("التوصيل إلى", "Deliver to")}</span>
            <span className="flex items-center gap-1">
              <span className="font-label-lg text-label-lg truncate max-w-48">{current ? `${L(current)}${t("، ", ", ")}${cityLabel(current)}` : t("كل المناطق", "All areas")}</span>
              <Icon name="keyboard_arrow_down" className={cx("text-on-surface-variant text-[18px] transition-transform", open && "rotate-180")} />
            </span>
          </span>
        </span>
      )} />
  );
}

export const BANNER_LINK = (link) => {
  if (link.type === "restaurant") return `/restaurants/${link.id}`;
  if (link.type === "url") return link.url;
  return null;
};
function Banners({ zoneId }) {
  const load = useLoad(() => api.catalog.banners(zoneId), [zoneId]);
  const list = load.data?.banners ?? [];
  if (!list.length) return null;
  return (
    <section className="flex gap-space-sm overflow-x-auto no-scrollbar px-gutter snap-x">
      {list.map((b) => (
        <HeroCard key={b._id} banner={b} href={BANNER_LINK(b.link)} className={cx("shrink-0 snap-start", list.length === 1 ? "w-full" : "w-[88%] md:w-[520px]")} />
      ))}
    </section>
  );
}

export function useOrderAgain(enabled = true) {
  const { t, setCartView, notify } = useApp();
  const load = useLoad(() => (enabled ? api.orders.list({ scope: "past", limit: 5 }) : Promise.resolve({ orders: [] })), [enabled]);
  const [busy, run] = useAction();
  const list = load.data?.orders.filter((o) => o.orderStatus === "delivered") ?? [];
  const reorder = (id) => run(async () => {
    let result;
    try { result = await api.orders.reorder(id); }
    catch (error) {
      if (error.code !== "CART_BRANCH_MISMATCH" || !window.confirm(t("السلة فيها مطعم تاني. تستبدلها؟", "Replace your current basket?"))) throw error;
      result = await api.orders.reorder(id, true);
    }
    setCartView(result);
    if (result.skipped?.length) notify(result.skipped.map((s) => s.message).join(" · "));
    navigate("/cart");
  });
  return { list, busy, reorder };
}

function OrderAgain() {
  const { t, L, money } = useApp();
  const { list, busy, reorder } = useOrderAgain();
  if (!list.length) return null;
  return (
    <section>
      <div className="px-gutter flex items-center justify-between mb-space-xs">
        <h3 className="flex items-center gap-1.5 font-headline-md text-headline-md"><Icon name="history" className="text-primary" />{t("اطلب تاني", "Order again")}</h3>
        <Link to="/orders" className="font-label-sm text-label-sm text-primary">{t("الكل", "View all")}</Link>
      </div>
      <div className="flex gap-space-sm overflow-x-auto px-gutter no-scrollbar py-1">
        {list.map((o) => (
          <div key={o._id} className="card w-64 shrink-0 p-space-sm flex flex-col gap-space-xs">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0"><p className="font-label-md text-label-md truncate">{L(o.restaurant)}</p><p className="font-body-sm text-body-sm text-on-surface-variant truncate">{o.items.map((l) => L(l)).join("، ")}</p></div>
              <Thumb src={o.items[0]?.image} className="size-10" />
            </div>
            <div className="flex items-center justify-between"><bdi className="font-tabular-num-md text-tabular-num-md">{money(o.totalPrice)}</bdi><Button kind="soft" size="sm" className="!min-h-7 h-7" icon="replay" busy={busy} onClick={() => reorder(o._id)}>{t("إعادة الطلب", "Reorder")}</Button></div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Home() {
  const { t, lang, user } = useApp();
  const desktop = useDesktop();
  const [zoneId, setZone] = useZone();
  const [dish, setDish] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const cuisines = useCuisines();
  const zones = useLoad(() => api.catalog.zones());
  // Food type and kitchen combine, so a shopper can ask for Italian pizza.
  const picked = [dish, cuisine].filter(Boolean);
  const list = useLoad(() => api.catalog.restaurants({
    zoneId,
    cuisine: picked.length === 1 ? picked[0] : undefined,
    cuisines: picked.length > 1 ? picked.join(",") : undefined,
    sort, page, limit: 12,
  }), [zoneId, dish, cuisine, sort, page]);
  // منطقة محفوظة اتمسحت من السيرفر
  useEffect(() => {
    if (zoneId && zones.data && !zones.data.zones.some((z) => z._id === zoneId)) setZone("");
  }, [zones.data, zoneId]);
  const pick = (setter) => (value) => { setter(value); setPage(1); };
  /** One handler for both dropdowns: "all" clears everything, a pick replaces that dimension. */
  const pickFilter = (kind, value) => {
    if (kind === "all") { setDish(""); setCuisine(""); }
    else if (kind === "cuisine") setCuisine(value);
    else setDish(value);
    setPage(1);
  };
  const filtered = Boolean(zoneId || dish || cuisine);
  const favorites = useFavorites();
  const allZones = zones.data?.zones ?? [];
  const zone = allZones.find((z) => z._id === zoneId) ?? (allZones.length === 1 ? allZones[0] : undefined);
  // أول مرة: نختار منطقة العنوان الأساسي للعميل
  useEffect(() => {
    if (user?.role !== "customer" || zoneId) return;
    try { if (sessionStorage.getItem("food.zone.auto")) return; sessionStorage.setItem("food.zone.auto", "1"); } catch { return; }
    api.addresses.list().then((d) => {
      const address = d.addresses.find((a) => a.isDefault && a.isDeliverable);
      if (address?.zoneId) setZone(String(address.zoneId?._id ?? address.zoneId));
    }).catch(() => {});
  }, [user?._id]);

  const clear = () => { setZone(""); setDish(""); setCuisine(""); setPage(1); };
  if (desktop) {
    return <HomeDesktop {...{ zoneId, zone, dish, cuisine, sort, cuisines, list, favorites, filtered, clear, setPage }} pickFilter={pickFilter} pickSort={pick(setSort)} />;
  }

  return (
    <>
      <TopBar title={<ZonePicker zones={allZones} zoneId={zoneId} onChange={pick(setZone)} />} end={<><LangToggle /><Avatar /></>} />
      <div className="flex flex-col py-space-xs">
        <div className="mb-space-md empty:mb-0"><Banners zoneId={zoneId} /></div>
        <section className="mb-space-md flex flex-col gap-space-xs">
          <CuisineSelects groups={cuisines.groups} labels={cuisines.list} dish={dish} cuisine={cuisine} onPick={pickFilter} />
        </section>
        {user?.role === "customer" && <div className="mb-space-lg empty:mb-0"><OrderAgain /></div>}
        <section className="px-gutter mb-space-sm">
          <div className="flex items-baseline gap-1.5 mb-space-xs">
            <h3 className="font-headline-lg text-headline-lg">{zoneId ? t("مطاعم قريبة منك", "Restaurants near you") : t("المطاعم", "Restaurants")}</h3>
            {list.data && <span className="font-tabular-num-md text-tabular-num-md text-on-surface-variant">({list.data.pagination.total})</span>}
          </div>
          <div className="flex gap-space-2xs overflow-x-auto no-scrollbar py-1">
            {[["newest", "new_releases", t("الأحدث", "Newest")], ["rating", "star", t("الأعلى تقييماً", "Top rated")], ["name", "sort_by_alpha", t("الاسم", "Name A-Z")]].map(([value, icon, label]) => (
              <button key={value} type="button" aria-pressed={sort === value} onClick={() => pick(setSort)(value)}
                className={cx("shrink-0 h-7 px-space-xs rounded-md font-label-sm text-label-sm flex items-center gap-1", sort === value ? "bg-surface-container-high text-on-surface" : "bg-surface-container text-on-surface-variant hover:text-on-surface")}>
                <Icon name={icon} className={cx("text-[14px]", sort === value && "text-primary")} />{label}
              </button>
            ))}
          </div>
        </section>
        <State load={list} isEmpty={(d) => !d.restaurants.length} empty={
          <Empty icon="storefront" title={t("مفيش مطاعم متاحة", "No restaurants yet")} text={filtered ? t("جرب منطقة أو صنف تاني", "Try another area or cuisine") : t("المطاعم هتظهر هنا أول ما تتضاف", "Restaurants will show here once they are added")}>
            {filtered && <Button size="md" kind="soft" onClick={clear}>{t("امسح الفلاتر", "Clear filters")}</Button>}
          </Empty>
        }>
          {(d) => (
            <section className="px-gutter flex flex-col gap-space-md mb-space-lg">
              <div className="grid gap-space-md sm:grid-cols-2 lg:grid-cols-3">{d.restaurants.map((r) => <RestaurantCard key={r._id} r={r} cuisineName={cuisines.name} favorites={favorites} zone={zone} />)}</div>
              <Pager meta={d.pagination} onPage={setPage} />
            </section>
          )}
        </State>
      </div>
    </>
  );
}

export function Pager({ meta, onPage }) {
  const { t } = useApp();
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-space-md py-space-xs">
      <Button kind="tonal" size="md" disabled={!meta.hasPrevPage} onClick={() => onPage(meta.page - 1)}>{t("السابق", "Previous")}</Button>
      <span className="font-tabular-num-md text-tabular-num-md">{meta.page} / {meta.totalPages}</span>
      <Button kind="tonal" size="md" disabled={!meta.hasNextPage} onClick={() => onPage(meta.page + 1)}>{t("التالي", "Next")}</Button>
    </div>
  );
}

const readRecent = () => { try { return JSON.parse(localStorage.getItem("food.recent")) ?? []; } catch { return []; } };
const saveRecent = (list) => { try { localStorage.setItem("food.recent", JSON.stringify(list)); } catch { /* مقفول */ } };

function Highlight({ text, q }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0 || !q) return text;
  return <>{text.slice(0, i)}<span className="text-primary">{text.slice(i, i + q.length)}</span>{text.slice(i + q.length)}</>;
}

export function Search() {
  const desktop = useDesktop();
  return desktop ? <SearchDesktop /> : <SearchMobile />;
}

function SearchMobile() {
  const { t, L, money } = useApp();
  const q = useLocation().query.get("q") ?? "";
  const [text, setText] = useState(q);
  const [tab, setTab] = useState("all");
  const [recent, setRecent] = useState(readRecent);
  const cuisines = useCuisines();
  const go = (value) => navigate(value ? `/search?q=${encodeURIComponent(value)}` : "/search", { replace: true });
  // البحث من الهيدر بيغير الرابط، فالخانة تتبعه
  useEffect(() => { if (text.trim() !== q) setText(q); }, [q]);
  useEffect(() => {
    const value = text.trim();
    if (value === q) return undefined;
    const timer = setTimeout(() => go(value), 450);
    return () => clearTimeout(timer);
  }, [text]);
  const results = useLoad(() => (q.length >= 2 ? api.catalog.search(q) : Promise.resolve({ restaurants: [], products: [] })), [q]);
  useEffect(() => {
    if (q.length < 2 || !results.data || !(results.data.products.length || results.data.restaurants.length)) return;
    const next = [q, ...recent.filter((x) => x !== q)].slice(0, 6);
    setRecent(next);
    saveRecent(next);
  }, [results.data]);

  return (
    <>
      <TopBar title={t("البحث", "Search")} />
      <div className="px-gutter py-space-sm flex flex-col gap-space-md">
        <label className="card flex items-center gap-space-xs px-space-sm h-[52px] shrink-0 focus-within:shadow-[0_0_0_2px_var(--color-primary)]">
          <Icon name="search" className="text-primary text-[22px]" />
          <input className="flex-1 bg-transparent outline-none" autoFocus value={text} maxLength={80} onChange={(e) => setText(e.target.value)} placeholder={t("دور على مطعم أو أكلة...", "Search restaurants or dishes…")} />
          {text && <button type="button" className="size-8 rounded-full bg-surface-container flex items-center justify-center" onClick={() => { setText(""); go(""); }} aria-label={t("مسح", "Clear")}><Icon name="close" className="text-[16px]" /></button>}
        </label>
        {recent.length > 0 && (
          <section className="flex flex-col gap-space-2xs">
            <div className="flex justify-between"><span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("بحثت قبل كده", "Recent searches")}</span><Button kind="tertiary" size="sm" onClick={() => { setRecent([]); saveRecent([]); }}>{t("مسح الكل", "Clear all")}</Button></div>
            <div className="flex gap-space-xs overflow-x-auto no-scrollbar">{recent.map((r) => <Chip key={r} onClick={() => { setText(r); go(r); }}><Icon name="history" className="text-[14px]" />{r}</Chip>)}</div>
          </section>
        )}
        {q.length < 2 ? <Empty icon="search" title={t("نفسك في إيه؟", "What are you craving?")} text={t("اكتب حرفين على الأقل", "Type at least 2 characters")} /> : (
          <State load={results} isEmpty={(d) => !d.restaurants.length && !d.products.length} empty={<Empty icon="search_off" title={t("مفيش نتائج", "No results")} />}>
            {(d) => (
              <>
                <Segment className="md:max-w-md" value={tab} onChange={setTab} options={[
                  { value: "all", label: t("الكل", "All"), count: d.restaurants.length + d.products.length },
                  { value: "restaurants", label: t("مطاعم", "Restaurants"), count: d.restaurants.length },
                  { value: "dishes", label: t("أكلات", "Dishes"), count: d.products.length },
                ]} />
                {tab !== "restaurants" && d.products.length > 0 && (
                  <section className="flex flex-col gap-space-sm md:grid md:grid-cols-2 lg:grid-cols-3">
                    <h2 className="flex items-center gap-2 font-headline-md text-headline-md md:col-span-full"><Icon name="lunch_dining" className="text-primary" />{t("أكلات", "Dishes")}</h2>
                    {d.products.map((p) => (
                      <Link key={p._id} to={`/branches/${p.branchId}?product=${p._id}`} className={cx("card p-space-sm flex gap-space-sm", p.isOrderable === false && "opacity-60")}>
                        <Thumb src={p.image?.url} className="size-24" />
                        <div className="flex-1 min-w-0 flex flex-col justify-between gap-1">
                          <div>
                            <p className="font-label-lg text-label-lg"><Highlight text={L(p)} q={q} /></p>
                            <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2">{L(p, "description")}</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <bdi className="font-tabular-num-md text-tabular-num-md">{money(p.price)}</bdi>
                            <span className={buttonClass(p.isOrderable === false ? "tonal" : "primary", "sm")}>{p.isOrderable === false ? t("غير متاح", "Unavailable") : <><Icon name="add" className="text-[16px]" />{t("أضف", "Add")}</>}</span>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </section>
                )}
                {tab !== "dishes" && d.restaurants.length > 0 && (
                  <section className="flex flex-col gap-space-sm">
                    <h2 className="flex items-center gap-2 font-headline-md text-headline-md"><Icon name="restaurant" className="text-primary" />{t("مطاعم", "Restaurants")}</h2>
                    <div className="grid gap-space-md sm:grid-cols-2 lg:grid-cols-3">{d.restaurants.map((r) => <RestaurantCard key={r._id} r={r} cuisineName={cuisines.name} />)}</div>
                  </section>
                )}
              </>
            )}
          </State>
        )}
      </div>
    </>
  );
}

function BranchCard({ branch, quote: q, zone, selected, onSelect }) {
  const { t, L, money } = useApp();
  const other = useOtherName()(branch);
  return (
    <label className={cx("cursor-pointer rounded-xl p-space-md bg-surface-container-lowest shadow-sm transition-all", selected ? "ring-2 ring-primary" : "opacity-90")}>
      <input type="radio" name="branch" className="sr-only peer" checked={selected} onChange={onSelect} />
      <span className="flex items-start justify-between gap-space-sm">
        <span className="flex flex-col min-w-0">
          <span className="flex items-center gap-space-xs flex-wrap">
            <span className="font-label-lg text-label-lg">{L(branch)}</span>
            <span className={cx("font-label-sm text-label-sm px-2 py-0.5 rounded-full flex items-center gap-1", branch.isOpenNow ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-error-container text-on-error-container")}>
              <span className={cx("size-1.5 rounded-full", branch.isOpenNow ? "bg-tertiary" : "bg-error")} />{branch.isOpenNow ? t("مفتوح", "Open now") : t("مقفول", "Closed")}
            </span>
          </span>
          <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">{other && <><bdi>{other}</bdi> · </>}<Address value={branch.address} /></span>
        </span>
        <span className={cx("shrink-0 size-6 rounded-full flex items-center justify-center", selected ? "bg-primary text-on-primary" : "bg-surface-container text-transparent")}><Icon name="check" className="text-[16px]" /></span>
      </span>
      {q && zone && (
        <span className="mt-space-sm bg-surface-container-low rounded-lg p-space-xs flex flex-col gap-1">
          {q.served ? (
            <>
              <span className="flex items-center gap-1.5 flex-wrap">
                <Icon name="moped" className="text-[16px] text-tertiary" />
                <span className="font-label-md text-label-md">{t("بيوصل لـ", "Delivers to")} {L(zone)}</span>
                <span className="text-on-surface-variant font-body-sm text-body-sm">· {q.etaMinutes} {t("دقيقة", "min")}</span>
              </span>
              <span className="flex items-center gap-2 flex-wrap text-on-surface-variant font-body-sm text-body-sm ps-6">
                <span><bdi>{money(q.fee)}</bdi> {t("رسوم توصيل", "delivery fee")}</span><span>•</span><span>{t("أقل طلب", "Min order")} <bdi>{money(q.minimumOrder)}</bdi></span>
              </span>
            </>
          ) : (
            <span className="flex items-center gap-1.5 flex-wrap text-on-surface-variant">
              <Icon name="do_not_disturb_on" className="text-[16px] text-outline" />
              <span className="font-label-md text-label-md">{t("مش بيوصل لـ", "Doesn’t deliver to")} {L(zone)}</span>
              {branch.offersPickup && <span className="font-body-sm text-body-sm text-secondary font-semibold">· {t("استلام بس", "Pickup only")}</span>}
            </span>
          )}
        </span>
      )}
      <span className="mt-space-xs flex flex-wrap items-center gap-space-2xs">
        {[branch.offersPickup && ["storefront", t("استلام متاح", "Pickup available")], ["timer", `${t("التحضير", "Preparation")}: ${branch.preparationMinutes} ${t("دقيقة", "min")}`]].filter(Boolean).map(([icon, label]) => (
          <span key={icon} className="inline-flex items-center gap-1 font-label-sm text-label-sm text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-md"><Icon name={icon} className="text-[14px]" />{label}</span>
        ))}
        {!branch.isAcceptingOrders && <Pill tone="bad">{t("الطلبات متوقفة", "Orders paused")}</Pill>}
      </span>
    </label>
  );
}

export function Restaurant({ id }) {
  const { t, L, money } = useApp();
  const desktop = useDesktop();
  const load = useLoad(() => api.catalog.restaurant(id), [id]);
  const [zoneId] = useZone();
  const [chosen, setChosen] = useState("");
  const cuisines = useCuisines();
  const favorites = useFavorites();
  const otherName = useOtherName();
  const zones = useLoad(() => api.catalog.zones());
  const zone = zones.data?.zones.find((z) => z._id === zoneId) ?? (zones.data?.zones.length === 1 ? zones.data.zones[0] : undefined);
  const quotes = useLoad(async () => {
    if (!zone || !load.data) return {};
    const list = await Promise.all(load.data.branches.slice(0, 10).map((b) => api.catalog.quote(b._id, zone._id).then((d) => [b._id, d.quote]).catch(() => [b._id, null])));
    return Object.fromEntries(list);
  }, [zone?._id, load.data]);
  return (
    <>
      {!desktop && <TopBar back="/" title={t("المطعم", "Restaurant Detail")} />}
      <State load={load}>
        {({ restaurant, branches }) => {
          const branch = branches.find((b) => b._id === chosen) ?? branches.find((b) => b.canTakeOrders) ?? branches[0];
          const q = quotes.data?.[branch?._id];
          const other = otherName(restaurant);
          if (desktop) return <RestaurantDesktop {...{ restaurant, branches, branch, setChosen, quotes: quotes.data, zone, cuisines, favorites, other }} />;
          return (
            <div className="flex flex-col pb-space-md">
              <div className="relative w-full aspect-video md:aspect-auto md:h-80 md:px-0 md:mx-gutter md:w-auto md:rounded-xl overflow-hidden bg-surface-container-high">
                {restaurant.cover && <img src={restaurant.cover.url} alt="" className="size-full object-cover" />}
                <div className="absolute inset-0 bg-gradient-to-t from-on-background/60 via-transparent to-transparent" />
                <div className="absolute top-space-sm inset-x-space-md flex items-center justify-between">
                  <Link to="/" aria-label={t("رجوع", "Back")} className="size-10 rounded-full bg-surface-container-lowest/80 backdrop-blur-md flex items-center justify-center shadow-sm md:invisible"><Icon name="arrow_back" className="rtl:-scale-x-100" /></Link>
                  <Heart favorites={favorites} kind="restaurant" id={restaurant._id} size="lg" over="image" />
                </div>
              </div>
              <div className="md:grid md:grid-cols-2 md:gap-space-lg md:items-start">
                <div className="px-space-md -mt-7 relative z-10 min-w-0">
                  <div className="size-14 rounded-full bg-surface-container-lowest p-1 shadow-md overflow-hidden">
                    {restaurant.logo ? <img src={restaurant.logo.url} alt="" className="size-full rounded-full object-cover" />
                      : <span className="size-full rounded-full bg-primary text-on-primary flex items-center justify-center font-headline-md text-headline-md">{L(restaurant).charAt(0)}</span>}
                  </div>
                  <div className="mt-space-sm">
                    <h2 className="font-headline-lg text-headline-lg tracking-tight">{L(restaurant)}</h2>
                    {other && <p className="text-on-surface-variant mt-0.5"><bdi>{other}</bdi></p>}
                    <div className="flex flex-wrap items-center gap-space-2xs mt-space-xs">
                      {restaurant.cuisines.map((c) => <span key={c} className="bg-surface-container text-on-surface-variant px-2.5 py-1 rounded-lg font-label-sm text-label-sm">{cuisines.name(c)}</span>)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-space-xs mt-space-sm">
                    <span className="flex items-center gap-1 bg-surface-container-low px-2.5 py-1 rounded-lg">
                      <StarIcon state={"full"} className="text-[16px] text-primary" />
                      <span className="font-tabular-num-md text-tabular-num-md">{restaurant.rating.average.toFixed(1)}</span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">({restaurant.rating.count} {t("تقييم", "reviews")})</span>
                    </span>
                    {restaurant.serviceRating?.count > 0 && (
                      <span className="flex items-center gap-1 bg-tertiary-fixed text-on-tertiary-fixed px-2.5 py-1 rounded-lg font-label-sm text-label-sm">
                        <Icon name="thumb_up" fill className="text-[15px] text-tertiary" />{t("الخدمة", "Service")} {restaurant.serviceRating.average.toFixed(1)} ★
                      </span>
                    )}
                  </div>
                  <p className="text-on-surface-variant mt-space-sm leading-relaxed">{L(restaurant, "description")}</p>
                </div>
                <div className="mt-space-md px-space-md flex flex-col gap-space-md min-w-0"><Highlights restaurant={restaurant} /><GuestReviews restaurant={restaurant} /></div>
                <div className="mt-space-lg md:mt-space-md px-space-md flex flex-col gap-space-sm min-w-0">
                  <h3 className="font-headline-md text-headline-md">{t("اختار الفرع", "Select Serving Branch")}</h3>
                  {!branches.length && <Empty icon="storefront" title={t("لا توجد فروع", "No branches")} />}
                  {branches.map((b) => <BranchCard key={b._id} branch={b} zone={zone} quote={quotes.data?.[b._id]} selected={b._id === branch?._id} onSelect={() => setChosen(b._id)} />)}
                  {branch && (
                    <BottomBar>
                      <Link to={`/branches/${branch._id}`} className={buttonClass("primary", "lg", "w-full !font-headline-md !text-[18px]")}>{t("منيو", "See")} {L(branch)} {t("", "Menu")}<Icon name="arrow_forward" className="rtl:-scale-x-100" /></Link>
                      {q?.served && <p className="text-center font-body-sm text-body-sm text-on-surface-variant">{t("التوصيل", "Delivery")}: {q.etaMinutes} {t("دقيقة", "min")} · <bdi>{money(q.fee)}</bdi></p>}
                    </BottomBar>
                  )}
                </div>
              </div>
            </div>
          );
        }}
      </State>
    </>
  );
}
