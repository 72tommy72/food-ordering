/* C03 Restaurant - Desktop */
import * as api from "../../../api/index.js";
import { useApp } from "../../../state/app.jsx";
import { useLoad } from "../../../state/useLoad.js";
import { useDefaultAddress } from "../../../state/useCartPricing.js";
import { Address, Empty, Heart, Icon, Img, Link, MapView, Pill, buttonClass, cx, useOtherName } from "../../../components/ui.jsx";
import { StarIcon, Stars } from "../../../components/icons.jsx";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * مواعيد النهارده بتوقيت المنصة.
 * فرع من غير أي مواعيد مسجل مش مقفول: معناها إنه مفتوح طول اليوم (نفس قاعدة
 * isOpenAt في الباك إند)، وبنقول كده بدل ما نكتب "مقفول" جنب "مفتوح دلوقتي".
 */
export function useTodayHours() {
  const { settings, t } = useApp();
  return (branch) => {
    const windows = branch?.openingHours ?? [];
    if (!windows.length) return t("مفتوح طول اليوم", "Open 24 hours");
    const day = DAYS.indexOf(new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: settings?.timezone }).format(new Date()));
    return windows.filter((h) => h.day === day).map((h) => `${h.open} – ${h.close}`).join(" · ");
  };
}

function Metric({ icon, label, value, note, tone = "text-primary" }) {
  return (
    <div className="flex flex-col gap-space-2xs p-space-sm rounded-lg bg-surface-container-lowest min-w-0">
      <span className="flex items-center gap-1 font-label-sm text-label-sm text-on-surface-variant"><Icon name={icon} className={cx("text-[16px]", tone)} />{label}</span>
      <span className="font-tabular-num-lg text-tabular-num-lg"><bdi>{value}</bdi></span>
      <span className="font-body-sm text-body-sm text-on-surface-variant">{note}</span>
    </div>
  );
}

function BranchOption({ branch, quote, zone, selected, onSelect }) {
  const { t, L } = useApp();
  return (
    <label className={cx("cursor-pointer block rounded-xl p-space-md shadow-sm transition-all focus-within:ring-2 ring-primary", selected ? "bg-primary/5 ring-2" : "bg-surface-container-low hover:bg-surface-container")}>
      <input type="radio" name="branch" className="sr-only" checked={selected} onChange={onSelect} />
      <span className="flex items-start justify-between gap-space-xs mb-space-2xs">
        <span className="flex items-center gap-space-xs min-w-0">
          <span className={cx("size-4 rounded-full flex items-center justify-center shrink-0", selected ? "bg-primary" : "bg-surface-container-highest")}>{selected && <span className="size-2 rounded-full bg-on-primary" />}</span>
          <span className="font-headline-md text-headline-md">{L(branch)}</span>
        </span>
        <span className={cx("px-space-xs py-0.5 rounded font-label-sm text-label-sm shrink-0", branch.isOpenNow ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-error-container text-on-error-container")}>{branch.isOpenNow ? t("مفتوح", "Open now") : t("مقفول", "Closed")}</span>
      </span>
      <span className="flex flex-col gap-1 ps-6 font-body-sm text-body-sm text-on-surface-variant">
        <span><Address value={branch.address} /></span>
        {quote && zone && (quote.served
          ? <span className="font-label-sm text-label-sm text-tertiary">{t("بيوصل لـ", "Delivers to")} {L(zone)} · {quote.etaMinutes} {t("دقيقة", "min")}</span>
          : <span className="font-label-sm text-label-sm">{t("مش بيوصل لـ", "Doesn’t deliver to")} {L(zone)}{branch.offersPickup && ` · ${t("استلام بس", "Pickup only")}`}</span>)}
        {!branch.isAcceptingOrders && <span><Pill tone="bad">{t("الطلبات متوقفة", "Orders paused")}</Pill></span>}
      </span>
    </label>
  );
}

export function Highlights({ restaurant }) {
  const { t, L } = useApp();
  if (!restaurant.highlights?.length) return null;
  return (
    <section className="flex flex-col gap-space-sm">
      <h3 className="font-headline-md text-headline-md">{t("معايير المطعم", "Dietary & Sourcing Standards")}</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-space-sm">
        {restaurant.highlights.map((h, i) => (
          <div key={i} className="flex items-start gap-space-sm p-space-md rounded-xl bg-surface-container-low">
            <span className="size-10 shrink-0 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center"><Icon name={h.icon || "verified"} /></span>
            <div className="min-w-0"><p className="font-label-lg text-label-lg">{L(h, "title")}</p>{L(h, "text") && <p className="font-body-sm text-body-sm text-on-surface-variant">{L(h, "text")}</p>}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function GuestReviews({ restaurant }) {
  const { t, date } = useApp();
  const load = useLoad(() => api.catalog.restaurantReviews(restaurant._id, 4).catch(() => ({ reviews: [] })), [restaurant._id]);
  const reviews = load.data?.reviews ?? [];
  if (!restaurant.rating?.count && !reviews.length) return null;
  const ago = (at) => { const days = Math.floor((Date.now() - new Date(at)) / 86400000); return days <= 0 ? t("النهارده", "today") : days === 1 ? t("امبارح", "yesterday") : t(`من ${days} أيام`, `${days} days ago`); };
  return (
    <section className="flex flex-col gap-space-md p-space-lg rounded-xl bg-surface-container-lowest shadow-sm">
      <div className="flex items-start justify-between gap-space-md flex-wrap">
        <div><h3 className="font-headline-md text-headline-md">{t("آراء الضيوف", "Guest Reviews & Accolades")}</h3><span className="font-body-sm text-on-surface-variant">{t("من طلبات حقيقية على Paprika", "Verified Paprika orders")}</span></div>
        <div className="flex items-center gap-space-sm"><span className="font-headline-xl text-headline-xl text-primary">{restaurant.rating.average.toFixed(1)}</span>
          <div className="flex flex-col"><Stars value={restaurant.rating.average} className="text-[18px] text-secondary" /><span className="font-label-sm text-on-surface-variant">{restaurant.rating.count} {t("تقييم", "total ratings")}</span></div></div>
      </div>
      {reviews.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-space-sm">
          {reviews.map((r, i) => (
            <figure key={i} className="rounded-xl bg-surface-container-low p-space-md flex flex-col gap-space-xs">
              <Stars value={r.rating} className="text-[14px] text-secondary" />
              <blockquote className="font-body-md text-body-md">“{r.comment}”</blockquote>
              <figcaption className="flex justify-between font-label-md"><span>{r.author}</span><span className="text-on-surface-variant font-body-sm">{t("طلب", "Ordered")} {ago(r.at)}</span></figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}

export default function RestaurantDesktop({ restaurant, branches, branch, setChosen, quotes, zone, cuisines, favorites, other }) {
  const { t, L, money, notify } = useApp();
  const address = useDefaultAddress();
  const hours = useTodayHours()(branch);
  const otherName = useOtherName();
  const quote = quotes?.[branch?._id];
  const served = quote?.served;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: L(restaurant), url: window.location.href });
      else { await navigator.clipboard.writeText(window.location.href); notify(t("اتنسخ الرابط", "Link copied")); }
    } catch { /* المستخدم قفل نافذة المشاركة */ }
  };
  const round = "size-10 rounded-lg bg-surface-container-lowest/90 hover:bg-surface-container-lowest backdrop-blur-md flex items-center justify-center shadow-sm";
  return (
    <div className="page-container py-space-xl flex flex-col">
      <div className="relative w-full h-[380px] 2xl:h-[440px] rounded-xl overflow-hidden shadow-md bg-inverse-surface">
        <Img src={restaurant.cover?.url} alt="" className="size-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-on-surface/90 via-on-surface/30 to-transparent" />
        <span className="absolute top-space-lg end-space-lg px-space-sm py-space-2xs rounded-full bg-surface-container-lowest/90 backdrop-blur-md font-label-sm text-label-sm shadow-sm">{t("من", "Est.")} {new Date(restaurant.createdAt).getFullYear()}</span>
        {branch && (
          <span className="absolute top-space-lg start-space-lg px-space-sm py-space-2xs rounded-full bg-surface-container-lowest/90 backdrop-blur-md font-label-sm text-label-sm flex items-center gap-1 shadow-sm">
            <span className={cx("size-2 rounded-full", branch.canTakeOrders ? "bg-tertiary" : "bg-error")} />{branch.canTakeOrders ? t("بيستقبل طلبات دلوقتي", "Accepting orders now") : t("مش بيستقبل طلبات دلوقتي", "Not taking orders now")}
          </span>
        )}
        <div className="absolute bottom-0 inset-x-0 p-space-xl flex items-end justify-between gap-space-md text-surface">
          <div className="flex flex-col gap-space-2xs min-w-0">
            <div className="flex items-baseline flex-wrap gap-space-sm">
              <h1 className="font-headline-xl text-headline-xl !font-bold tracking-tight">{L(restaurant)}</h1>
              {other && <span className="font-headline-md text-headline-md opacity-80"><bdi>{other}</bdi></span>}
            </div>
            <div className="flex items-center flex-wrap gap-space-sm font-body-sm text-body-sm">
              <span className="flex items-center gap-1 font-label-md text-label-md text-primary-fixed"><StarIcon state={"full"} className="text-[16px]" />{restaurant.rating.average.toFixed(1)}</span>
              <span className="opacity-60">·</span><span>{restaurant.rating.count} {t("تقييم", "reviews")}</span>
              {restaurant.cuisines.length > 0 && <><span className="opacity-60">·</span><span className="font-label-sm text-label-sm uppercase tracking-wider">{restaurant.cuisines.map(cuisines.name).join(t("، ", ", "))}</span></>}
              {restaurant.serviceRating?.count > 0 && <><span className="opacity-60">·</span><span>{t("الخدمة", "Service")} {restaurant.serviceRating.average.toFixed(1)} ★</span></>}
            </div>
          </div>
          <div className="flex items-center gap-space-xs shrink-0">
            <Heart favorites={favorites} kind="restaurant" id={restaurant._id} size="lg" over="image" />
            <button type="button" className={cx(round, "text-on-surface")} aria-label={t("مشاركة", "Share restaurant")} onClick={share}><Icon name="share" /></button>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-12 gap-gutter-desktop mt-space-xl items-start">
        <div className="col-span-8 flex flex-col gap-space-xl min-w-0">
          <div className="grid grid-cols-3 gap-space-sm p-space-md rounded-xl bg-surface-container-low shadow-sm">
            <Metric icon="moped" label={t("رسوم التوصيل", "Delivery Fee")} value={served ? money(quote.fee, true) : "—"} note={!zone ? t("اختار منطقتك من فوق", "Choose your area above") : served ? `${t("لـ", "To")} ${L(zone)}` : t("مفيش توصيل للمنطقة", "No delivery to this area")} />
            <Metric icon="shopping_basket" label={t("الحد الأدنى", "Minimum Order")} value={served ? money(quote.minimumOrder, true) : "—"} note={t("للتوصيل", "For delivery")} />
            <Metric icon="schedule" tone="text-tertiary" label={t("مواعيد النهارده", "Open Hours Today")} value={hours || t("مقفول", "Closed")} note={branch?.isOpenNow ? t("مفتوح دلوقتي", "Open now") : t("مقفول دلوقتي", "Closed now")} />
          </div>
          {L(restaurant, "description") && (
            <section className="flex flex-col gap-space-sm p-space-lg rounded-xl bg-surface-container-lowest shadow-sm">
              <span className="flex items-center gap-space-xs font-label-md text-label-md uppercase tracking-wider text-primary"><Icon name="skillet" />{t("عن المطعم", "About the kitchen")}</span>
              <h2 className="font-headline-lg text-headline-lg">{L(restaurant)}</h2>
              <p className="font-body-lg text-body-lg text-on-surface-variant leading-relaxed">{L(restaurant, "description")}</p>
            </section>
          )}
          <Highlights restaurant={restaurant} />
          <GuestReviews restaurant={restaurant} />
          {branch && (
            <section className="p-space-lg rounded-xl bg-surface-container-low flex flex-col gap-space-sm">
              <h3 className="font-headline-md text-headline-md">{L(branch)}</h3>
              <div className="grid grid-cols-3 gap-space-sm">
                {[["location_on", <Address value={branch.address} />], ["timer", `${t("التحضير", "Preparation")}: ${branch.preparationMinutes} ${t("دقيقة", "min")}`], ["storefront", branch.offersPickup ? t("استلام من الفرع متاح", "Pickup available") : t("توصيل بس", "Delivery only")], ["call", <bdi dir="ltr">{branch.phone}</bdi>]].map(([icon, text]) => (
                  <div key={icon} className="flex items-start gap-space-xs p-space-sm rounded-lg bg-surface-container-lowest min-w-0"><Icon name={icon} className="text-primary text-[18px]" /><span className="font-body-sm text-body-sm break-words min-w-0">{text}</span></div>
                ))}
              </div>
            </section>
          )}
        </div>
        <aside className="col-span-4 sticky top-24 flex flex-col gap-space-md">
          {address && (
            <div className="p-space-md rounded-xl bg-surface-container-low shadow-sm flex items-start gap-space-sm">
              <span className="size-10 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0"><Icon name="pin_drop" /></span>
              <span className="flex flex-col min-w-0">
                <span className="font-label-sm text-label-sm uppercase tracking-wide text-on-surface-variant">{t("التوصيل إلى", "Delivering to")}</span>
                <span className="font-label-md text-label-md truncate"><Address value={address} /></span>
                <Link to="/addresses" className="font-label-sm text-label-sm text-primary">{t("تغيير", "Change")}</Link>
              </span>
            </div>
          )}
          <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-md flex flex-col gap-space-md">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-headline-md text-headline-md">{t("اختار الفرع", "Select a Branch")}</h3>
                <span className="font-body-sm text-body-sm text-on-surface-variant">{t("الفرع اللي هيحضر طلبك", "Choose your preparation kitchen")}</span>
              </div>
              <Icon name="storefront" className="text-on-surface-variant text-[22px]" />
            </div>
            {!branches.length && <Empty icon="storefront" title={t("لا توجد فروع", "No branches")} />}
            <div className="flex flex-col gap-space-sm">
              {branches.map((b) => <BranchOption key={b._id} branch={b} zone={zone} quote={quotes?.[b._id]} selected={b._id === branch?._id} onSelect={() => setChosen(b._id)} />)}
            </div>
            {branch && <Link to={`/branches/${branch._id}`} className={buttonClass("primary", "lg", "w-full !h-12")}>{t("شوف المنيو", "See Menu")}<Icon name="arrow_forward" className="rtl:-scale-x-100" /></Link>}
            {branch && <p className="flex items-center justify-center gap-1 font-label-sm text-label-sm text-on-surface-variant"><Icon name="bolt" className="text-[14px] text-primary" />{t(`وقت التحضير حوالي ${branch.preparationMinutes} دقيقة`, `Kitchen prep time: ~${branch.preparationMinutes} mins`)}</p>}
          </div>
          {branch?.address.location && (
            <div className="rounded-xl overflow-hidden shadow-sm bg-surface-container-low">
              <MapView key={branch._id} point={branch.address.location} className="h-36" />
              <p className="p-space-sm flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant"><Icon name="near_me" className="text-primary text-[16px]" />{L(branch)} {otherName(branch) && <bdi>({otherName(branch)})</bdi>}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
