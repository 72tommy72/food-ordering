import { useEffect, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { useZone } from "../../state/useZone.js";
import { useFavorites } from "../../state/useFavorites.js";
import { navigate, useLocation } from "../../router.js";
import { Banner, Button, Empty, Heart, Icon, Link, State, cx, useAction, useOtherName } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";
import { useDesktop } from "../../state/useDesktop.js";
import MenuDesktop from "./desktop/Menu.jsx";
import ProductDialog from "./desktop/Product.jsx";
import { StarIcon } from "../../components/icons.jsx";

const headingOf = (group) => group.section ?? group.category;

export default function Menu({ branchId }) {
  const { t, L, money, cartView } = useApp();
  const desktop = useDesktop();
  const wanted = useLocation().query.get("product");
  const load = useLoad(() => api.catalog.menu(branchId), [branchId]);
  const [zoneId] = useZone();
  const quote = useLoad(async () => {
    const zones = (await api.catalog.zones()).zones;
    const zone = zones.find((z) => z._id === zoneId) ?? (zones.length === 1 ? zones[0] : null);
    return zone ? api.catalog.quote(branchId, zone._id) : null;
  }, [branchId, zoneId]);
  const q = quote.data?.quote;
  const [selected, setSelected] = useState(null);
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState(null);
  const favorites = useFavorites();
  const otherName = useOtherName();
  useEffect(() => {
    if (!wanted || !load.data) return;
    const product = load.data.sections.flatMap((s) => s.products).find((p) => p._id === wanted);
    if (product?.isOrderable) setSelected(product);
  }, [wanted, load.data]);
  const count = cartView?.cart.itemCount ?? 0;
  const data = load.data;
  const needle = search?.trim().toLowerCase();
  const sections = (data?.sections ?? [])
    .map((g) => ({ ...g, products: needle ? g.products.filter((p) => `${p.name} ${p.nameAr ?? ""}`.toLowerCase().includes(needle)) : g.products }))
    .filter((g) => g.products.length);
  const round = "size-9 flex items-center justify-center rounded-full hover:bg-surface-container shrink-0";
  const sheet = selected && data && <ProductSheet key={selected._id} product={selected} data={data} onSwitch={setSelected} onClose={() => setSelected(null)} />;

  if (desktop) {
    return (
      <>
        <State load={load} isEmpty={(d) => !d.sections.length} empty={<Empty icon="menu_book" title={t("المنيو فاضي", "The menu is empty")} />}>
          {(d) => <MenuDesktop data={d} sections={sections} search={search} setSearch={setSearch} quote={q} favorites={favorites} onOpen={setSelected} />}
        </State>
        {sheet}
      </>
    );
  }

  return (
    <>
      <TopBar back={data ? `/restaurants/${data.restaurant._id}` : "/"}
        title={data ? (
          <div className="flex items-center gap-2 min-w-0">
            <span className="size-8 rounded-full bg-brand text-on-primary flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
              {data.restaurant.logo ? <img src={data.restaurant.logo.url} alt="" className="size-full object-cover" /> : <Icon name="lunch_dining" className="text-[19px]" />}
            </span>
            <div className="min-w-0">
              <h1 className="font-headline-md text-[15px] font-bold truncate leading-tight">{L(data.restaurant)} - {L(data.branch)}</h1>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className={cx("font-label-sm text-[10px] px-1.5 py-0.5 rounded-full flex items-center gap-1", data.branch.canTakeOrders ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-error-container text-on-error-container")}>
                  <span className={cx("size-1.5 rounded-full", data.branch.canTakeOrders ? "bg-tertiary" : "bg-error")} />{data.branch.canTakeOrders ? t("مفتوح الآن", "Open Now") : t("مقفول", "Closed")}
                </span>
                <span className="font-body-sm text-[11px] text-on-surface-variant flex items-center gap-0.5"><Icon name="schedule" className="text-[13px] text-brand" />{q?.served ? q.etaMinutes : data.branch.preparationMinutes} {t("دقيقة", "min")}</span>
              </div>
            </div>
          </div>
        ) : t("المنيو", "Menu")}
        end={data && (
          <>
            <button type="button" className={round} aria-label={t("دور في المنيو", "Search in menu")} onClick={() => setSearch(search === null ? "" : null)}><Icon name={search === null ? "search" : "close"} /></button>
            <Heart favorites={favorites} kind="restaurant" id={data.restaurant._id} size="lg" />
          </>
        )}>
        {search !== null && (
          <div className="px-gutter pb-2"><input autoFocus className="w-full h-10 px-space-sm rounded-lg bg-surface-container outline-none" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("اسم الأكلة...", "Dish name…")} /></div>
        )}
        {q?.served && (
          <div className="px-gutter py-1.5 bg-surface-container-low flex justify-between gap-2 font-body-sm text-[11.5px] text-on-surface-variant border-t border-surface-container">
            <span>{t("التوصيل", "Delivery fee")}: <bdi className="text-on-surface font-semibold">{money(q.fee, true)}</bdi></span>
            <span className="text-outline-variant">|</span>
            <span>{t("الحد الأدنى", "Min")}: <bdi className="text-on-surface font-semibold">{money(q.minimumOrder, true)}</bdi></span>
          </div>
        )}
      </TopBar>
      <State load={load} isEmpty={(d) => !d.sections.length} empty={<Empty icon="menu_book" title={t("المنيو فاضي", "The menu is empty")} />}>
        {({ branch }) => (
          <div className={cx("flex flex-col", count > 0 ? "pb-28" : "pb-space-lg")}>
            <div className="px-gutter pt-space-xs">
              <div className="bg-surface-container-low border border-surface-container-highest rounded-lg px-space-sm py-2 flex items-center gap-2">
                <Icon name="soup_kitchen" className="text-brand text-[18px] shrink-0" />
                <p className="font-body-sm text-[12px] text-on-surface-variant leading-snug">{t("طلبك بيتحضر في", "Orders are prepared by")} <span className="font-semibold text-on-surface">{L(branch)}</span></p>
              </div>
            </div>
            {!branch.canTakeOrders && <Banner tone="warn" className="mx-gutter mt-space-sm">{t("الفرع مش بيستقبل طلبات دلوقتي", "This branch is not taking orders right now")}</Banner>}
            {sections.length > 1 && (
              <div className="px-gutter mt-space-xs flex gap-space-md overflow-x-auto no-scrollbar border-b border-surface-container-highest">
                {sections.map((g, i) => (
                  <button key={headingOf(g)?._id ?? i} type="button" onClick={() => { setTab(i); document.getElementById(`section-${i}`)?.scrollIntoView({ behavior: "smooth" }); }}
                    className={cx("shrink-0 py-2.5 border-b-2 font-label-md text-label-md flex items-center gap-1", tab === i ? "text-brand border-brand font-bold" : "text-on-surface-variant border-transparent")}>
                    {headingOf(g) ? L(headingOf(g)) : t("أخرى", "Other")}<span className="text-xs opacity-75">({g.products.length})</span>
                  </button>
                ))}
              </div>
            )}
            {sections.map((group, i) => (
              <section key={headingOf(group)?._id ?? i} id={`section-${i}`} className="scroll-mt-44 px-gutter pt-space-md flex flex-col gap-space-sm md:grid md:grid-cols-2 lg:grid-cols-3">
                <h3 className="font-headline-md text-headline-md flex items-center gap-2 md:col-span-full">
                  <span>{headingOf(group) ? L(headingOf(group)) : t("أصناف أخرى", "Other")}</span><span className="text-on-surface-variant font-body-md text-body-md">· {group.products.length}</span>
                </h3>
                {group.products.map((p) => <DishCard key={p._id} p={p} other={otherName(p)} favorites={favorites} onOpen={() => setSelected(p)} />)}
              </section>
            ))}
            {needle && !sections.length && <Empty icon="search_off" title={t("مفيش نتائج", "No results")} />}
          </div>
        )}
      </State>
      {count > 0 && !selected && (
        <div className="fixed bottom-3 inset-x-0 z-30 mx-auto max-w-[448px] px-gutter">
          <div className="bg-inverse-surface text-inverse-on-surface rounded-xl p-space-xs shadow-2xl flex items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-xs ps-space-xs min-w-0">
              <span className="size-8 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0 font-label-md text-label-md">{count}</span>
              <span className="flex flex-col min-w-0">
                <span className="font-tabular-num-md text-tabular-num-md"><bdi>{money(cartView.totals.totalPrice, true)}</bdi></span>
                {cartView.cart.branch && <span className="font-body-sm text-[11px] text-outline-variant truncate">{L(cartView.cart.branch, "restaurantName")} · {L(cartView.cart.branch)}</span>}
              </span>
            </div>
            <Link to="/cart" className="basket-bar h-11 px-space-md rounded-lg bg-brand text-on-primary font-label-lg text-label-lg flex items-center gap-1.5 shrink-0 shadow-md active:scale-95">
              {t("عرض السلة", "View Basket")}<Icon name="arrow_forward" className="text-[18px] rtl:-scale-x-100" />
            </Link>
          </div>
        </div>
      )}
      {sheet}
    </>
  );
}

function DishCard({ p, other, favorites, onOpen }) {
  const { t, L, money } = useApp();
  const on = p.isOrderable;
  const options = p.optionGroups.length > 0;
  return (
    <article className={cx("relative rounded-xl p-space-sm flex gap-space-sm overflow-hidden border", on ? "bg-surface-container-lowest border-surface-container/40 shadow-sm hover:shadow-md transition-all" : "bg-surface-container border-surface-container-highest opacity-75")}>
      {on && <button type="button" className="absolute inset-0 z-[1]" aria-label={L(p)} onClick={onOpen} />}
      <div className="flex-1 flex flex-col justify-between min-w-0">
        <div>
          <div className="flex items-center justify-between gap-1 mb-0.5 min-h-5">
            <div className="flex items-center gap-1 min-w-0">
              {!on && <span className="bg-surface-container-highest text-on-surface-variant font-label-sm text-[10px] px-1.5 py-0.5 rounded">{t("نفد", "Sold Out")}</span>}
              <bdi className="text-on-surface-variant text-[11px] font-body-sm truncate">{other}</bdi>
            </div>
            <Heart favorites={favorites} kind="product" id={p._id} className="relative z-[2]" />
          </div>
          <h4 className={cx("font-headline-md text-[16px] font-bold leading-snug", !on && "text-on-surface-variant")}>{L(p)}</h4>
          <p className="font-body-sm text-[12px] text-on-surface-variant line-clamp-2 mt-1 leading-relaxed">{L(p, "description")}</p>
        </div>
        <div className="flex items-center justify-between gap-2 mt-space-sm pt-space-xs">
          <div className="flex flex-col">
            <span className={cx("font-tabular-num-md text-[14px]", on ? "text-brand" : "text-outline line-through")}>{options && `${t("من", "from")} `}<bdi>{money(p.price, true)}</bdi></span>
            {on && options && <span className="text-[10.5px] font-label-sm text-on-surface-variant">+ {t("اختيارات", "Custom Options")}</span>}
          </div>
          <span className={cx("size-8 rounded-lg flex items-center justify-center shrink-0", on ? "bg-brand text-on-primary shadow-sm" : "bg-surface-container-highest text-outline")}><Icon name={on ? "add" : "block"} className="text-[19px]" /></span>
        </div>
      </div>
      {p.image?.url && (
        <div className="w-28 h-24 rounded-lg overflow-hidden shrink-0 relative bg-surface-container">
          <img src={p.image.url} alt="" loading="lazy" className={cx("size-full object-cover", !on && "grayscale opacity-60")} />
          {!on && <span className="absolute inset-0 bg-inverse-surface/45 flex items-center justify-center"><span className="bg-inverse-surface text-inverse-on-surface font-label-sm text-[9.5px] px-2 py-0.5 rounded uppercase tracking-wider">{t("نفد", "Sold Out")}</span></span>}
        </div>
      )}
    </article>
  );
}

const CARD = "bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-col gap-space-sm";

function ProductSheet({ product, data, onSwitch, onClose }) {
  const { t, L, money, user, setCartView, notify, fail } = useApp();
  const other = useOtherName()(product);
  const [picks, setPicks] = useState({});
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, run] = useAction();
  const desktop = useDesktop();
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // "بيتاكل معاه": أول صنف من قسم تاني من غير اختيارات إجبارية
  const mine = data.sections.findIndex((g) => g.products.some((p) => p._id === product._id));
  const pair = data.sections.filter((_, i) => i !== mine).flatMap((g) => g.products).find((p) => p.isOrderable && !p.optionGroups.some((o) => o.minSelect > 0));

  const toggle = (group, optionId) => setPicks((current) => {
    const chosen = current[group._id] ?? [];
    if (group.maxSelect === 1) {
      return { ...current, [group._id]: chosen[0] === optionId && !group.required ? [] : [optionId] };
    }
    if (chosen.includes(optionId)) return { ...current, [group._id]: chosen.filter((x) => x !== optionId) };
    if (chosen.length >= group.maxSelect) return current;
    return { ...current, [group._id]: [...chosen, optionId] };
  });

  const missing = product.optionGroups.some((g) => (picks[g._id]?.length ?? 0) < g.minSelect);
  const extras = product.optionGroups.flatMap((g) => g.options.filter((o) => picks[g._id]?.includes(o._id))).reduce((sum, o) => sum + o.priceDelta, 0);

  const send = (body, then) => run(async () => {
    if (!user) return navigate(`/sign-in?next=${encodeURIComponent(`/branches/${product.branchId}?product=${product._id}`)}`);
    if (user.role !== "customer") return fail(new Error(t("الطلب متاح لحسابات العملاء فقط", "Only customer accounts can order")));
    try {
      setCartView(await api.cart.add(body));
      notify(t("اتضاف للسلة ✓", "Added to basket ✓"));
      then?.();
    } catch (error) {
      if (error.code === "CART_BRANCH_MISMATCH") setConflict(true);
      else throw error;
    }
  });
  const add = (mode = {}) => {
    const selections = Object.entries(picks).filter(([, ids]) => ids.length).map(([groupId, optionIds]) => ({ groupId, optionIds }));
    return send({ productId: product._id, quantity, selections, ...(note.trim() ? { note: note.trim() } : {}), ...mode }, onClose);
  };

  if (desktop) {
    return <ProductDialog {...{ product, data, picks, toggle, quantity, setQuantity, note, setNote, conflict, busy, add, missing, onClose }} total={(product.price + extras) * quantity} />;
  }

  return (
    <div className="fixed inset-0 z-50 bg-inverse-surface/60 flex md:items-center justify-center md:p-space-lg" onClick={onClose}>
      <div className="w-full max-w-[560px] h-full md:h-auto md:max-h-[90vh] bg-surface md:rounded-[24px] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={L(product)}>
        <div className="h-14 shrink-0 px-gutter flex items-center gap-space-xs bg-surface">
          <button type="button" onClick={onClose} className="size-10 -ms-2 flex items-center justify-center rounded-full hover:bg-surface-container" aria-label={t("رجوع", "Back")}><Icon name="arrow_back" className="text-[22px] rtl:-scale-x-100" /></button>
          <h2 className="flex-1 text-center font-headline-md text-headline-md">{t("تفاصيل الأكلة", "Product Details")}</h2>
          <button type="button" onClick={onClose} className="size-10 -me-2 flex items-center justify-center rounded-full hover:bg-surface-container" aria-label={t("إغلاق", "Close")}><Icon name="close" /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="relative w-full aspect-[4/3] bg-surface-container-high">
            {product.image?.url && <img src={product.image.url} alt="" className="size-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-on-surface/60 via-transparent to-transparent" />
            <div className="absolute bottom-6 inset-x-4 flex items-center justify-between text-on-primary">
              <span className="px-2.5 py-1 rounded-md bg-on-surface/70 backdrop-blur-md font-label-sm text-label-sm flex items-center gap-1"><Icon name="timer" className="text-[14px]" />{data.branch.preparationMinutes} {t("دقيقة", "min")}</span>
              {product.rating?.count > 0 && <span className="flex items-center gap-1"><StarIcon state={"full"} className="text-[16px] text-secondary-container" /><span className="font-tabular-num-md text-tabular-num-md">{product.rating.average.toFixed(1)}</span></span>}
            </div>
          </div>
          <div className="px-margin flex flex-col gap-space-lg -mt-3 relative z-10 pb-space-lg">
            <div className={cx(CARD, "!gap-space-xs")}>
              <div className="flex items-center gap-1.5 text-on-surface-variant font-label-sm text-label-sm">
                <Icon name="storefront" className="text-[16px] text-primary" /><span>{L(data.restaurant)}</span><span>·</span><span>{L(data.branch)}</span>
              </div>
              <div className="flex items-start justify-between gap-space-sm pt-1">
                <div className="min-w-0 flex-1">
                  <h1 className="font-headline-lg text-headline-lg leading-snug">{L(product)}</h1>
                  {other && <p className="text-on-surface-variant mt-0.5"><bdi>{other}</bdi></p>}
                </div>
                <div className="flex flex-col items-end shrink-0">
                  <bdi className="font-tabular-num-lg text-tabular-num-lg text-primary">{money(product.price, true)}</bdi>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">{t("السعر الأساسي", "Base price")}</span>
                </div>
              </div>
              {product.rating?.count > 0 && <span className="flex items-center gap-1"><StarIcon state={"full"} className="text-[18px] text-secondary" />{product.rating.average.toFixed(1)}<span className="text-outline-variant">|</span><span className="font-label-md text-label-md text-primary">{product.rating.count} {t("تقييم", "reviews")}</span></span>}
              <p className="text-on-surface-variant leading-relaxed pt-2">{L(product, "description")}</p>
            </div>
            {product.optionGroups.map((g) => (
              <fieldset key={g._id} className={CARD}>
                <legend className="sr-only">{L(g)}</legend>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline-md text-headline-md">{L(g)}</h2>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">{g.required && g.maxSelect === 1 ? t("اختار واحد", "Select 1 option to proceed") : `${t("اختار لحد", "Choose up to")} ${g.maxSelect}`}</p>
                  </div>
                  <span className={cx("px-2.5 py-1 rounded-full font-label-sm text-label-sm uppercase tracking-wide", g.required ? "bg-primary-fixed text-on-primary-fixed" : "bg-surface-container-high text-on-surface-variant")}>{g.required ? t("مطلوب", "Required") : t("اختياري", "Optional")}</span>
                </div>
                <div className="flex flex-col gap-2 mt-1">
                  {g.options.map((o) => {
                    const on = picks[g._id]?.includes(o._id) ?? false;
                    return (
                      <label key={o._id} className={cx("flex items-center justify-between gap-3 p-3.5 rounded-lg select-none transition-colors", !o.available ? "bg-surface-container-high/50 opacity-60" : on ? "bg-primary-fixed/40 cursor-pointer" : "bg-surface-container-low hover:bg-surface-container cursor-pointer")}>
                        <span className="flex items-center gap-3 min-w-0">
                          <input type={g.maxSelect === 1 && g.required ? "radio" : "checkbox"} className="size-5 shrink-0 accent-primary" disabled={!o.available} checked={on} onChange={() => toggle(g, o._id)} />
                          <span className="flex flex-col">
                            <span className={cx("font-label-lg text-label-lg", !o.available && "line-through")}>{L(o)}</span>
                            {!o.available && <span className="font-body-sm text-body-sm text-error">{t("خلص النهارده", "Sold out today")}</span>}
                          </span>
                        </span>
                        {!o.available ? <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">{t("غير متاح", "Unavailable")}</span>
                          : o.priceDelta === 0 ? <span className="font-label-md text-label-md text-on-surface-variant">{t("ضمن السعر", "Included")}</span>
                          : <bdi className={cx("font-tabular-num-md text-tabular-num-md shrink-0", on && "text-primary")}>{o.priceDelta > 0 ? "+" : ""}{money(o.priceDelta, true)}</bdi>}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <div className={cx(CARD, "!gap-space-xs")}>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-label-lg text-label-lg"><Icon name="room_service" className="text-primary" />{t("ملاحظات خاصة", "Special Instructions")}</h2>
                <span className="font-label-sm text-label-sm text-on-surface-variant" dir="ltr">{note.length}/200</span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">{t("حساسية أو طلبات تغليف.", "Dietary preferences, allergies, or packaging requests.")}</p>
              <textarea className="w-full h-20 p-space-sm rounded-lg bg-surface-container-high outline-none resize-none focus:shadow-[0_0_0_2px_var(--color-primary)]" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("مثلاً: من غير بصل، الصوص على جنب...", "e.g. no onions, sauce on the side…")} />
            </div>
            {pair && (
              <div className={CARD}>
                <h2 className="font-label-lg text-label-lg">{t("بيتاكل معاه", "Pairs well with")}</h2>
                <div className="flex items-center gap-space-sm p-space-xs rounded-lg bg-surface-container-low">
                  {pair.image?.url && <img src={pair.image.url} alt="" className="size-16 rounded-lg object-cover shrink-0" />}
                  <button type="button" className="flex-1 min-w-0 text-start" onClick={() => onSwitch(pair)}>
                    <span className="block font-label-md text-label-md truncate">{L(pair)}</span>
                    <span className="block font-body-sm text-body-sm text-on-surface-variant line-clamp-1">{L(pair, "description")}</span>
                    <bdi className="font-tabular-num-md text-tabular-num-md text-primary">+{money(pair.price, true)}</bdi>
                  </button>
                  <Button kind="secondary" size="sm" icon="add" busy={busy} onClick={() => send({ productId: pair._id, quantity: 1 })}>{t("أضف", "Add")}</Button>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="shrink-0 p-gutter pb-safe bg-surface-container-lowest shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
          {conflict ? (
            <div className="flex flex-col gap-space-xs">
              <Banner tone="warn">{t("سلتك فيها أصناف من فرع تاني. تحب تعمل إيه؟", "Your basket has items from another branch.")}</Banner>
              <Button busy={busy} onClick={() => add({ addToGroup: true })}>{t("اطلب من الاثنين (لحد 3 مطاعم)", "Order from both (up to 3)")}</Button>
              <Button kind="tonal" busy={busy} onClick={() => add({ replaceCart: true })}>{t("فضي السلة وابدأ من جديد", "Start a new basket")}</Button>
            </div>
          ) : (
            <div className="flex items-center gap-space-sm">
              <div className="h-[52px] flex items-center gap-1 bg-surface-container rounded-lg p-1">
                <button type="button" className="size-8 sm:size-10 rounded-md flex items-center justify-center disabled:opacity-40" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)} aria-label="-"><Icon name="remove" /></button>
                <span className="w-6 text-center font-tabular-num-lg text-tabular-num-lg">{quantity}</span>
                <button type="button" className="size-8 sm:size-10 rounded-md bg-surface-container-lowest shadow-sm flex items-center justify-center disabled:opacity-40" disabled={quantity >= 99} onClick={() => setQuantity(quantity + 1)} aria-label="+"><Icon name="add" /></button>
              </div>
              <Button className="flex-1 min-w-0 !justify-between whitespace-nowrap !px-space-sm" busy={busy} disabled={missing} onClick={() => add()}>
                <span className="truncate min-[390px]:hidden">{t("أضف للسلة", "Add")}</span>
                <span className="hidden min-[390px]:inline truncate">{t("أضف للسلة", "Add to Basket")}</span>
                <span className="flex items-center gap-1"><bdi className="font-tabular-num-md text-tabular-num-md sm:font-tabular-num-lg sm:text-tabular-num-lg">{money((product.price + extras) * quantity, true)}</bdi><span className="hidden sm:flex"><Icon name="arrow_forward" className="text-[18px] rtl:-scale-x-100" /></span></span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
