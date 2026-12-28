/* هيرو الرئيسية: كارت غامق دافي (بني محروق)، نص كريمي، زرار برتقالي،
   وصورة الأكل كاملة التباين على ناحيتها وبتذوب بس عند الحد اللي بيلمس الكارت. */
import { useApp } from "../state/app.jsx";
import { Icon, Img, Link, cx } from "./ui.jsx";

export function HeroCard({ banner, href, pager, className }) {
  const { t, L } = useApp();
  const external = banner.link?.type === "url";
  const title = L(banner, "title");
  const subtitle = L(banner, "subtitle");

  const cta = (
    <span className="inline-flex items-center gap-space-sm h-10 ps-space-md pe-[4px] md:h-12 md:pe-[5px] rounded-full bg-brand text-hero-deep font-label-md text-[12px] leading-4 uppercase tracking-wider md:text-label-md shadow-[0_10px_22px_-12px_rgba(228,87,46,0.95)] transition-transform duration-200 group-hover:scale-[1.02] lg:h-14 lg:ps-space-xl lg:pe-[7px] lg:font-label-lg lg:text-label-lg">
      {t("اطلب دلوقتي", "Order now")}
      <span className="grid place-items-center size-7 rounded-full bg-hero-surface text-brand md:size-8 lg:size-11">
        <Icon name="arrow_forward" className="text-[15px] rtl:-scale-x-100 md:text-[16px] lg:text-[20px]" />
      </span>
    </span>
  );

  return (
    <article className={cx("relative isolate overflow-hidden rounded-[24px] bg-hero-surface text-hero-ink shadow-[0_22px_45px_-30px_rgba(43,29,23,0.85)] lg:rounded-[28px]", className)}>
      {/* الصورة: ماسك شفافية بس، من غير أي طبقة لون فوقها */}
      <div className="pointer-events-none absolute inset-y-0 end-0 w-[48%] md:w-[50%] lg:w-[54%]">
        <Img src={banner.image?.url} alt="" loading="eager" fetchPriority="high" className="size-full object-cover hero-dissolve rtl:hero-dissolve-flip" />
      </div>

      {href && (external
        ? <a href={href} target="_blank" rel="noreferrer" aria-label={`${t("افتح العرض", "Open offer")}: ${title}`} className="absolute inset-0 z-10" />
        : <Link to={href} aria-label={`${t("افتح العرض", "Open offer")}: ${title}`} className="absolute inset-0 z-10" />)}

      <div className="pointer-events-none relative z-20 flex min-h-[196px] flex-col justify-between gap-space-md p-space-lg pe-[48%] md:min-h-[250px] md:gap-space-lg md:p-space-xl md:pe-[50%] lg:min-h-[318px] lg:gap-space-xl lg:p-space-2xl lg:pe-[50%]">
        <div className="flex flex-col gap-space-xs lg:gap-space-sm">
          <span className="font-label-sm text-label-sm uppercase tracking-[0.16em] text-primary-fixed-dim lg:text-[12px] lg:leading-4">{t("عرض خاص", "Special offer")}</span>
          <h2 className="font-display-lg text-[22px] leading-[1.12] font-bold md:text-[30px] md:leading-[1.1] tracking-[-0.01em] lg:max-w-[19ch] lg:text-[40px] lg:leading-[1.08] xl:text-[48px] xl:leading-[1.06]">{title}</h2>
          {subtitle && <p className="font-body-sm text-body-sm text-hero-ink/75 md:text-body-md lg:max-w-[38ch] lg:font-body-lg lg:text-body-lg">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-space-md">
          {href
            ? external
              ? <a href={href} target="_blank" rel="noreferrer" className="group pointer-events-auto rounded-full">{cta}</a>
              : <Link to={href} className="group pointer-events-auto rounded-full">{cta}</Link>
            : <span className="group rounded-full">{cta}</span>}
          {pager && pager.count > 1 && (
            <div className="pointer-events-auto flex gap-space-2xs">
              {Array.from({ length: pager.count }, (_, i) => (
                <button key={i} type="button" aria-label={`${t("عرض", "Offer")} ${i + 1}`} aria-current={i === pager.index}
                  onClick={() => pager.onSelect(i)}
                  className={cx("h-2 rounded-full transition-all", i === pager.index ? "w-6 bg-brand" : "w-2 bg-hero-ink/35 hover:bg-hero-ink/60")} />
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
