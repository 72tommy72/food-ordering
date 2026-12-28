/* C04 Branch Menu - Desktop */
import { useEffect, useState } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useDefaultAddress, usePricedCart } from "../../../state/useCartPricing.js";
import { Address, Banner, Empty, Heart, Icon, Img, Link, Stepper, buttonClass, cx, useAction, useOtherName } from "../../../components/ui.jsx";
import { useCuisines } from "../Browse.jsx";
import { useTodayHours } from "./Restaurant.jsx";
import { StarIcon } from "../../../components/icons.jsx";

const headingOf = (group) => group.section ?? group.category;

function Dish({ p, other, favorites, onOpen }) {
  const { t, L, money } = useApp();
  const on = p.isOrderable;
  const options = p.optionGroups.length > 0;
  return (
    <article className={cx("relative rounded-xl overflow-hidden flex flex-col group", on ? "bg-surface-container-lowest shadow-sm hover:shadow-md transition-shadow" : "bg-surface-container opacity-75")}>
      {on && <button type="button" className="absolute inset-0 z-[1] rounded-xl" aria-label={L(p)} onClick={onOpen} />}
      {p.image?.url && (
        <div className="relative aspect-[4/3] shrink-0 overflow-hidden bg-surface-container">
          <Img src={p.image.url} icon="restaurant" className={cx("size-full object-cover group-hover:scale-105 transition-transform duration-300", !on && "grayscale opacity-60")} />
          {!on && <span className="absolute inset-0 flex items-center justify-center"><span className="bg-inverse-surface text-inverse-on-surface font-label-sm text-label-sm px-space-xs py-0.5 rounded uppercase">{t("نفد", "Sold Out")}</span></span>}
        </div>
      )}
      <Heart favorites={favorites} kind="product" id={p._id} over="image" className="absolute top-space-xs end-space-xs z-[2]" />
      <div className="p-space-md flex flex-col flex-1 justify-between gap-space-sm">
        <div className={cx(!p.image?.url && "pe-8")}>
          <h3 className="font-headline-md text-headline-md !font-bold">{L(p)}</h3>
          {other && <p className="font-body-sm text-body-sm text-on-surface-variant"><bdi>{other}</bdi></p>}
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 line-clamp-2">{L(p, "description")}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-col">
            <bdi className={cx("font-tabular-num-lg text-tabular-num-lg whitespace-nowrap", on ? "text-primary" : "text-outline line-through")}>{money(p.price, true)}</bdi>
            {on && options && <span className="font-label-sm text-label-sm text-on-surface-variant">+ {t("اختيارات", "Options")}</span>}
          </span>
          <span className={cx("h-9 px-space-sm rounded-lg font-label-md text-label-md flex items-center gap-1 shrink-0", on ? "bg-primary text-on-primary" : "bg-surface-container-highest text-outline")} title={on ? t("أضف للسلة", "Add to Basket") : undefined}>
            <Icon name={on ? "add" : "block"} className="text-[18px]" />{on ? t("أضف", "Add") : t("نفد", "Sold")}
          </span>
        </div>
      </div>
    </article>
  );
}

function BasketPanel() {
  const { t, L, money, user, cartView, setCartView } = useApp();
  const address = useDefaultAddress();
  const priced = usePricedCart(address);
  const [busy, run] = useAction();
  const apply = (action) => run(async () => setCartView(await action()));
  const items = cartView?.cart.items ?? [];
  const view = priced.data ?? cartView;
  const delivery = view?.delivery;
  const branch = cartView?.cart.branch;
  return (
    <aside className="col-span-3 sticky top-24 self-start">
      <div className="bg-surface-container-lowest rounded-xl shadow-md overflow-hidden flex flex-col max-h-[calc(100vh-7rem)]">
        <div className="p-space-md bg-surface-container-low">
          <h2 className="font-headline-md text-headline-md !font-bold">{t("سلتك", "Your Basket")}{items.length > 0 && ` (${cartView.cart.itemCount})`}</h2>
          {branch && items.length > 0 && <p className="mt-1 flex items-center gap-1 font-label-md text-label-md text-on-surface-variant"><Icon name="storefront" className="text-[16px] text-primary" />{L(branch, "restaurantName")} - {L(branch)}</p>}
        </div>
        {!items.length ? (
          <div className="p-space-lg flex flex-col items-center text-center gap-space-xs text-on-surface-variant">
            <Icon name="shopping_basket" className="text-[40px] text-outline-variant" />
            <p className="font-label-lg text-label-lg text-on-surface">{t("السلة فاضية", "Your basket is empty")}</p>
            <p className="font-body-sm text-body-sm">{user ? t("ضيف أكلة من المنيو", "Add a dish from the menu") : t("سجل دخول علشان تطلب", "Sign in to start ordering")}</p>
            {!user && <Link to={`/sign-in?next=${encodeURIComponent(window.location.pathname)}`} className={buttonClass("primary", "md")}>{t("دخول", "Sign in")}</Link>}
          </div>
        ) : (
          <>
            <div className="p-space-md flex flex-col gap-space-md overflow-y-auto min-h-0 divide-y divide-surface-container">
              {items.map((line, i) => (
                <div key={line.lineId} className={cx("flex flex-col gap-1", i > 0 && "pt-space-sm")}>
                  <div className="flex items-start justify-between gap-space-xs">
                    <div className="flex items-start gap-2 min-w-0">
                      <bdi className="font-tabular-num-md text-tabular-num-md text-primary">{line.quantity}×</bdi>
                      <div className="min-w-0">
                        <h3 className="font-label-lg text-label-lg !font-bold">{L(line)}</h3>
                        <p className="font-body-sm text-body-sm text-on-surface-variant">{line.selections.flatMap((s) => s.options.map((o) => L(o))).join(t("، ", ", "))}</p>
                        {line.note && <p className="font-body-sm text-body-sm text-on-surface-variant italic">{line.note}</p>}
                        {line.issue && <p className="font-body-sm text-body-sm text-error">{line.issue.message}</p>}
                      </div>
                    </div>
                    <bdi className="font-tabular-num-md text-tabular-num-md whitespace-nowrap">{money(line.lineTotal, true)}</bdi>
                  </div>
                  <div className="flex items-center justify-between ps-6">
                    <Stepper value={line.quantity} min={1} disabled={busy} onChange={(quantity) => apply(() => api.cart.update(line.lineId, { quantity }))} />
                    <button type="button" disabled={busy} className="text-on-surface-variant hover:text-error p-1" aria-label={t("حذف", "Remove")} onClick={() => apply(() => api.cart.remove(line.lineId))}><Icon name="delete" className="text-[18px]" /></button>
                  </div>
                </div>
              ))}
            </div>
            <div className="p-space-md bg-surface-container-low flex flex-col gap-space-xs shrink-0">
              {[[t("المنتجات", "Subtotal"), view.totals.totalBefore], view.totals.discount > 0 && [t("الخصم", "Discount"), -view.totals.discount], delivery?.served && [t("رسوم التوصيل", "Delivery fee"), view.totals.deliveryFee]].filter(Boolean).map(([label, value]) => (
                <div key={label} className="flex justify-between text-on-surface-variant"><span>{label}</span><bdi className="font-tabular-num-md text-tabular-num-md text-on-surface">{money(value, true)}</bdi></div>
              ))}
              <div className="flex justify-between items-center pt-space-xs border-t border-surface-container-highest">
                <span className="font-headline-md text-headline-md !font-bold">{t("الإجمالي", "Total")}</span>
                <bdi className="font-tabular-num-lg text-tabular-num-lg text-primary">{money(view.totals.totalPrice, true)}</bdi>
              </div>
              {delivery?.served && !delivery.meetsMinimum && <p className="font-body-sm text-body-sm text-primary">{t("الحد الأدنى", "Minimum order")}: <bdi>{money(delivery.minimumOrder, true)}</bdi></p>}
              <Link to="/cart" className={buttonClass("primary", "lg", "basket-bar mt-space-xs w-full !h-12 !rounded-xl")}>{t("كمل الطلب", "Proceed to Checkout")}<Icon name="arrow_forward" className="rtl:-scale-x-100" /></Link>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

export default function MenuDesktop({ data, sections, search, setSearch, quote, favorites, onOpen }) {
  const { t, L } = useApp();
  const otherName = useOtherName();
  const cuisines = useCuisines();
  const { branch, restaurant } = data;
  const hours = useTodayHours()(branch);
  const [active, setActive] = useState(0);
  // القسم الظاهر على الشاشة يتعلم في القايمة
  useEffect(() => {
    const onScroll = () => {
      const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let current = 0;
      sections.forEach((_, i) => { const el = document.getElementById(`section-${i}`); if (el && el.getBoundingClientRect().top < 160) current = i; });
      if (!bottom) setActive(current);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [sections.length]);

  return (
    <div className="page-container py-space-xl flex flex-col">
      <div className="relative h-60 xl:h-72 w-full rounded-xl overflow-hidden bg-inverse-surface shadow-sm mb-space-xl">
        <Img src={restaurant.cover?.url} alt="" className="size-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-on-surface/90 via-on-surface/40 to-transparent" />
        <Link to={`/restaurants/${restaurant._id}`} className="absolute top-space-md start-space-md size-10 rounded-lg bg-surface-container-lowest/90 flex items-center justify-center shadow-sm" aria-label={t("رجوع", "Back")}><Icon name="arrow_back" className="rtl:-scale-x-100" /></Link>
        <Heart favorites={favorites} kind="restaurant" id={restaurant._id} size="lg" over="image" className="absolute top-space-md end-space-md" />
        <div className="absolute bottom-0 inset-x-0 p-space-lg flex items-end justify-between gap-space-md">
          <div className="flex items-center gap-space-md min-w-0">
            <span className="size-16 rounded-xl bg-surface p-1 shadow-md flex items-center justify-center overflow-hidden shrink-0">
              <Img src={restaurant.logo?.url} icon="lunch_dining" className="size-full object-cover rounded-lg" />
            </span>
            <div className="min-w-0 text-surface">
              <div className="flex items-center gap-space-xs mb-1">
                <span className={cx("px-space-xs py-0.5 rounded font-label-sm text-label-sm uppercase", branch.canTakeOrders ? "bg-primary text-on-primary" : "bg-error-container text-on-error-container")}>{branch.canTakeOrders ? t("مفتوح الآن", "Open Now") : t("مقفول", "Closed")}</span>
                <span className="flex items-center gap-1 font-body-sm text-body-sm"><Icon name="schedule" fill className="text-[16px] text-tertiary-fixed" />{quote?.served ? quote.etaMinutes : branch.preparationMinutes} {t("دقيقة", "mins")}</span>
              </div>
              <h1 className="font-headline-xl text-headline-xl !font-bold tracking-tight truncate">{L(restaurant)} - {L(branch)}</h1>
              <p className="font-body-sm text-body-sm opacity-90 truncate"><Address value={branch.address} />{restaurant.cuisines.length > 0 && ` · ${restaurant.cuisines.map(cuisines.name).join(t("، ", ", "))}`}</p>
            </div>
          </div>
          <div className="flex items-center gap-space-sm bg-surface/90 backdrop-blur-md px-space-md py-space-xs rounded-lg shadow-sm shrink-0">
            <span className="flex items-center gap-1"><StarIcon state={"full"} className="text-[18px] text-primary" /><span className="font-headline-md text-headline-md !font-bold">{restaurant.rating.average.toFixed(1)}</span></span>
            <span className="text-on-surface-variant font-body-sm text-body-sm">({restaurant.rating.count} {t("تقييم", "reviews")})</span>
          </div>
        </div>
      </div>
      {!branch.canTakeOrders && <Banner tone="warn" className="mb-space-md">{t("الفرع مش بيستقبل طلبات دلوقتي", "This branch is not taking orders right now")}</Banner>}
      <div className="grid grid-cols-12 gap-gutter-desktop items-start">
        <aside className="col-span-2 sticky top-24 self-start">
          <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-col gap-space-sm max-h-[calc(100vh-7rem)] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label-md text-label-md uppercase tracking-wider text-on-surface-variant">{t("المنيو", "Menu Catalog")}</span>
              <span className="hidden xl:inline font-label-sm text-label-sm px-space-xs py-0.5 rounded bg-surface-container text-on-surface-variant whitespace-nowrap">{data.sections.length} {t("أقسام", data.sections.length === 1 ? "Category" : "Categories")}</span>
            </div>
            <label className="flex items-center gap-space-xs h-10 px-space-xs rounded-lg bg-surface-container-low focus-within:ring-2 ring-primary/30">
              <Icon name="search" className="text-[18px] text-on-surface-variant" />
              <input className="flex-1 min-w-0 bg-transparent outline-none font-body-sm text-body-sm" aria-label={t("دور في المنيو", "Search in menu")} placeholder={t("دور في المنيو", "Search this menu")} value={search ?? ""} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <nav className="flex flex-col gap-1">
              {sections.map((g, i) => (
                <button key={headingOf(g)?._id ?? i} type="button" aria-current={active === i} onClick={() => { setActive(i); document.getElementById(`section-${i}`)?.scrollIntoView({ behavior: "smooth" }); }}
                  className={cx("flex items-center justify-between gap-2 px-space-sm py-space-xs rounded-lg font-label-md text-label-md text-start transition-colors", active === i ? "bg-primary text-on-primary" : "text-on-surface-variant hover:bg-surface-container-low")}>
                  <span>{headingOf(g) ? L(headingOf(g)) : t("أخرى", "Other")}</span><span className="font-tabular-num-md text-tabular-num-md">{g.products.length}</span>
                </button>
              ))}
            </nav>
            <div className="mt-space-xs bg-surface-container-low rounded-lg p-space-sm">
              <span className="flex items-center gap-space-xs font-label-md text-label-md mb-1"><Icon name="schedule" className="text-[18px] text-tertiary" />{t("مواعيد النهارده", "Hours Today")}</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant"><bdi>{hours || t("مقفول", "Closed")}</bdi></p>
            </div>
          </div>
        </aside>
        <div className="col-span-7 flex flex-col gap-space-2xl min-w-0">
          {sections.map((g, i) => (
            <section key={headingOf(g)?._id ?? i} id={`section-${i}`} className="scroll-mt-24 flex flex-col gap-space-md">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-headline-lg text-headline-lg !font-bold">{headingOf(g) ? L(headingOf(g)) : t("أصناف أخرى", "Other")}</h2>
                <span className="font-label-sm text-label-sm text-on-surface-variant">{g.products.length} {t("صنف", g.products.length === 1 ? "item" : "items")}</span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-space-md">{g.products.map((p) => <Dish key={p._id} p={p} other={otherName(p)} favorites={favorites} onOpen={() => onOpen(p)} />)}</div>
            </section>
          ))}
          {!sections.length && <Empty icon="search_off" title={t("مفيش نتائج", "No results")} />}
        </div>
        <BasketPanel />
      </div>
    </div>
  );
}
