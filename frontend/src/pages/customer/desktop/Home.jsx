/* C01 Home - Desktop */
import { useState } from "react";
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { Button, Chip, Empty, Heart, Icon, Img, Link, State, Thumb, cx, useOtherName } from "../../../components/ui.jsx";
import { HeroCard } from "../../../components/hero.jsx";
import { BANNER_LINK, Pager, useOrderAgain } from "../Browse.jsx";
import { StarIcon } from "../../../components/icons.jsx";

function Hero({ zoneId }) {
  const load = useLoad(() => api.catalog.banners(zoneId), [zoneId]);
  const [index, setIndex] = useState(0);
  const list = load.data?.banners ?? [];
  const b = list[index] ?? list[0];
  if (!b) return null;
  return <HeroCard banner={b} href={BANNER_LINK(b.link)} pager={{ index: list.indexOf(b), count: list.length, onSelect: setIndex }} />;
}

function OrderAgain() {
  const { t, L, money, user } = useApp();
  const { list, busy, reorder } = useOrderAgain(user?.role === "customer");
  if (!list.length) return null;
  return (
    <section className="flex flex-col gap-space-md">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-space-xs font-headline-md text-headline-md !font-bold"><Icon name="history" className="text-primary text-[22px]" />{t("اطلب تاني", "Order again")}</h3>
        <Link to="/orders" className="flex items-center gap-1 font-label-md text-label-md text-primary">{t("كل الطلبات السابقة", "View all past orders")}<Icon name="chevron_right" className="text-[16px] rtl:-scale-x-100" /></Link>
      </div>
      <div className="grid grid-cols-1 gap-space-md lg:grid-cols-2 xl:grid-cols-3">
        {list.slice(0, 3).map((o) => (
          <div key={o._id} className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-space-md h-full">
            <Thumb src={o.items[0]?.image} className="size-20" />
            <div className="flex items-center gap-space-md min-w-0">
              <div className="flex flex-col min-w-0">
                <span className="font-label-sm text-label-sm text-on-surface-variant truncate">{L(o.restaurant)}</span>
                <h4 className="font-label-lg text-label-lg !font-bold truncate">{L(o.items[0])}</h4>
                <span className="flex items-center gap-space-xs mt-space-2xs">
                  <bdi className="font-tabular-num-md text-tabular-num-md text-primary">{money(o.totalPrice)}</bdi>
                  {o.items.length > 1 && <span className="font-body-sm text-body-sm text-on-surface-variant">· {t(`+${o.items.length - 1} أصناف`, `+${o.items.length - 1} more`)}</span>}
                </span>
              </div>
            </div>
            <button type="button" disabled={busy} onClick={() => reorder(o._id)} className="h-10 px-space-md rounded-lg bg-surface-container-low hover:bg-surface-container text-primary font-label-md text-label-md flex items-center gap-space-xs shrink-0 disabled:opacity-50">
              <Icon name="replay" className="text-[18px]" />{t("إعادة الطلب", "Reorder")}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function Card({ r, zone, cuisineName, favorites }) {
  const { t, L, money } = useApp();
  const other = useOtherName()(r);
  const branches = r.branchCount > 0 && (r.branchCount === 1 ? t("فرع واحد", "1 branch") : t(`${r.branchCount} فروع`, `${r.branchCount} branches`));
  return (
    <article className="relative flex h-full flex-col rounded-xl overflow-hidden bg-surface-container-lowest shadow-sm hover:shadow-md transition-shadow group">
      <Link to={`/restaurants/${r._id}`} className="absolute inset-0 z-[1]" aria-label={L(r)} />
      <div className="relative aspect-[16/10] shrink-0 overflow-hidden bg-surface-container">
        <Img src={r.cover?.url} icon="restaurant" className="size-full object-cover group-hover:scale-105 transition-transform duration-300" />
        {r.isOpenNow === false && <span className="absolute top-space-xs start-space-xs px-space-xs py-0.5 rounded bg-inverse-surface text-inverse-on-surface font-label-sm text-label-sm">{t("مقفول", "Closed")}</span>}
        <Heart favorites={favorites} kind="restaurant" id={r._id} over="image" className="absolute top-space-xs end-space-xs z-[2]" />
      </div>
      <div className="p-space-md flex flex-col gap-space-xs flex-1">
        <div className="flex items-start justify-between gap-space-xs">
          <div className="min-w-0">
            <h4 className="font-headline-md text-headline-md !font-bold truncate">{L(r)}</h4>
            <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{other && <bdi>{other}</bdi>}{other && branches && " · "}{branches}</p>
          </div>
          <span className="flex items-center gap-[2px] px-space-xs py-[2px] rounded bg-surface-container shrink-0">
            <StarIcon state={"full"} className="text-[16px] text-primary" /><span className="font-tabular-num-md text-tabular-num-md">{r.rating.average.toFixed(1)}</span>
          </span>
        </div>
        <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{r.cuisines.map(cuisineName).join(" · ")}</p>
        <div className="flex items-center justify-between gap-2 pt-space-xs mt-auto text-on-surface-variant font-label-sm text-label-sm">
          {zone?.fee !== undefined ? (
            <><span>{t("أقل طلب", "Min")} <bdi>{money(zone.minimumOrder)}</bdi></span><span className="text-primary !font-bold"><bdi>{money(zone.fee)}</bdi> {t("توصيل", "Delivery")}</span></>
          ) : (
            <><span>{r.serviceRating?.count > 0 && `${t("الخدمة", "Service")} ${r.serviceRating.average.toFixed(1)}`}</span><span className="text-primary">{t("شوف المنيو", "Explore Menu")}</span></>
          )}
        </div>
      </div>
    </article>
  );
}

export default function HomeDesktop({ zoneId, zone, cuisine, sort, cuisines, list, favorites, filtered, clear, setPage, pickCuisine, pickSort }) {
  const { t, L, lang } = useApp();
  const chip = "!h-9 !px-space-md !font-label-md !text-label-md";
  const off = "!bg-surface-container-lowest hover:!bg-surface-container-high !text-on-surface shadow-sm";
  return (
    <div className="page-container py-space-xl flex flex-col gap-space-2xl">
      <div className="empty:hidden"><Hero zoneId={zoneId} /></div>
      {cuisines.list.length > 0 && (
        <section className="flex flex-col gap-space-sm">
          <div className="flex items-center justify-between gap-space-md">
            <h3 className="font-label-lg text-label-lg uppercase tracking-wider text-on-surface-variant">{t("الأصناف", "Explore by Culinary Category")}</h3>
            {zone && <span className="font-body-sm text-body-sm text-on-surface-variant">{L(zone)}</span>}
          </div>
          <div className="flex flex-wrap gap-space-xs">
            <Chip className={cx(chip, cuisine && off)} on={!cuisine} onClick={() => pickCuisine("")}>{t("الكل", "All")}</Chip>
            {cuisines.list.map((c) => <Chip key={c.value} className={cx(chip, cuisine !== c.value && off)} on={cuisine === c.value} onClick={() => pickCuisine(c.value)}>{c[lang]}</Chip>)}
          </div>
        </section>
      )}
      <div className="empty:hidden"><OrderAgain /></div>
      <section className="flex flex-col gap-space-lg">
        <div className="flex items-end justify-between gap-space-md">
          <div>
            <h3 className="font-headline-lg text-headline-lg !font-bold tracking-tight">{zone ? t("مطاعم قريبة منك", "Restaurants near you") : t("المطاعم", "Restaurants")}</h3>
            <p className="text-on-surface-variant">
              {list.data ? t(`${list.data.pagination.total} مطعم`, `${list.data.pagination.total} ${list.data.pagination.total === 1 ? "kitchen" : "kitchens"}`) : "…"}
              {zone && ` ${t("بيوصلوا لـ", "delivering to")} ${L(zone)}`}
            </p>
          </div>
          <div className="flex items-center gap-space-xs p-1 bg-surface-container rounded-lg">
            <span className="font-label-sm text-label-sm text-on-surface-variant px-space-xs uppercase">{t("الترتيب", "Sort by")}</span>
            {[["newest", t("الأحدث", "Newest")], ["rating", t("التقييم", "Rating")], ["name", t("الاسم", "Name")]].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={sort === value} onClick={() => pickSort(value)}
                className={cx("h-8 px-space-sm rounded font-label-md text-label-md transition-colors", sort === value ? "bg-surface-container-lowest text-primary !font-bold shadow-sm" : "text-on-surface-variant hover:text-on-surface")}>{label}</button>
            ))}
          </div>
        </div>
        <State load={list} isEmpty={(d) => !d.restaurants.length} empty={
          <Empty icon="storefront" title={t("مفيش مطاعم متاحة", "No restaurants yet")} text={filtered ? t("جرب منطقة أو صنف تاني", "Try another area or cuisine") : t("المطاعم هتظهر هنا أول ما تتضاف", "Restaurants will show here once they are added")}>
            {filtered && <Button size="md" kind="soft" onClick={clear}>{t("امسح الفلاتر", "Clear filters")}</Button>}
          </Empty>
        }>
          {(d) => (
            <>
              <div className="grid grid-cols-1 gap-space-lg sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{d.restaurants.map((r) => <Card key={r._id} r={r} zone={zone} cuisineName={cuisines.name} favorites={favorites} />)}</div>
              <Pager meta={d.pagination} onPage={setPage} />
            </>
          )}
        </State>
      </section>
    </div>
  );
}
