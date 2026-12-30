import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/app.jsx";
import { navigate } from "../router.js";
import { HeartIcon } from "./icons.jsx";

export const cx = (...list) => list.filter(Boolean).join(" ");

export function Link({ to, children, onClick, ...props }) {
  return (
    <a href={to} {...props} onClick={(e) => { onClick?.(e); if (e.defaultPrevented || e.metaKey || e.ctrlKey) return; e.preventDefault(); navigate(to); }}>
      {children}
    </a>
  );
}

export const Icon = ({ name, className = "text-[20px]", fill }) => (
  <span className={cx("material-symbols-outlined", fill && "icon-fill", className)} aria-hidden="true">{name}</span>
);

const KINDS = {
  primary: "bg-primary text-on-primary hover:bg-primary-container shadow-md",
  secondary: "bg-surface-container-lowest text-on-surface hover:bg-surface-container shadow-sm",
  tonal: "bg-surface-container-high text-on-surface hover:bg-surface-container-highest",
  soft: "bg-primary-fixed text-on-primary-fixed hover:bg-primary-fixed-dim",
  tertiary: "text-primary hover:underline",
  destructive: "bg-error-container text-on-error-container hover:brightness-95",
  success: "bg-tertiary text-on-tertiary hover:bg-tertiary-container shadow-md",
};
const SIZES = {
  lg: "h-[52px] px-space-lg font-label-lg text-label-lg",
  md: "min-h-11 px-space-md py-2 font-label-md text-label-md",
  sm: "min-h-8 px-space-sm py-1 font-label-sm text-label-sm",
};
export const buttonClass = (kind = "primary", size = "lg", extra) =>
  cx("inline-flex items-center justify-center gap-space-xs rounded-lg transition-all active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100", KINDS[kind], SIZES[size], extra);

export function Button({ kind, size, busy, icon, iconEnd, children, className, disabled, type = "button", ...props }) {
  return (
    <button type={type} className={buttonClass(kind, size, className)} disabled={busy || disabled} {...props}>
      {busy ? <Spinner /> : icon && <Icon name={icon} className="text-[18px]" />}
      {children}
      {iconEnd && <Icon name={iconEnd} className="text-[18px] rtl:-scale-x-100" />}
    </button>
  );
}

export const Spinner = ({ className = "size-4" }) => <span className={cx("inline-block animate-spin rounded-full border-2 border-current border-e-transparent", className)} />;

/** يشغل أمر async ويمنع الضغط المزدوج ويعرض الخطأ */
export function useAction() {
  const { fail } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async (action) => {
    if (busy) return;
    setBusy(true);
    try { return await action(); } catch (error) { fail(error); } finally { setBusy(false); }
  };
  return [busy, run];
}

export const INPUT = "w-full h-[52px] rounded-lg bg-surface-container-high text-on-surface placeholder:text-outline font-body-md text-body-md outline-none transition-all focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_var(--color-primary)]";

export function Field({ label, error, as = "input", icon, iconEnd, children, type, className, action, ...props }) {
  const { t } = useApp();
  const [shown, setShown] = useState(false);
  const Tag = as;
  const password = type === "password";
  return (
    <label className={cx("flex flex-col gap-space-2xs min-w-0", className)}>
      <span className="flex items-center justify-between gap-2">
        <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{label}</span>
        {action}
      </span>
      <span className="relative block">
        {icon && <span className="absolute start-space-md top-1/2 -translate-y-1/2 flex pointer-events-none"><Icon name={icon} className="text-outline text-[20px]" /></span>}
        <Tag
          className={cx(INPUT, icon ? "ps-12" : "ps-space-md", password || iconEnd ? "pe-12" : "pe-space-md", as === "textarea" && "h-24 py-3 resize-none", error && "shadow-[0_0_0_1px_var(--color-error)]")}
          type={password && shown ? "text" : type}
          {...props}
        >
          {children}
        </Tag>
        {iconEnd && !password && <span className="absolute end-space-md top-1/2 -translate-y-1/2 flex pointer-events-none"><Icon name={iconEnd} className="text-outline text-[20px]" /></span>}
        {password && (
          <button type="button" className="absolute end-0 inset-y-0 w-12 flex items-center justify-center text-outline hover:text-on-surface" onClick={(e) => { e.preventDefault(); setShown(!shown); }} aria-label={t("إظهار كلمة السر", "Show password")}>
            <Icon name={shown ? "visibility_off" : "visibility"} />
          </button>
        )}
      </span>
      {error && <ErrorLine>{error}</ErrorLine>}
    </label>
  );
}

export const ErrorLine = ({ children }) => (
  <span className="flex items-center gap-space-2xs font-body-sm text-body-sm text-error"><Icon name="error" fill className="text-[16px]" />{children}</span>
);

const TONES = {
  info: ["bg-surface-container", "info", "text-secondary"],
  warn: ["bg-primary-fixed text-on-primary-fixed", "warning", "text-primary"],
  error: ["bg-error-container text-on-error-container", "error", "text-error"],
  ok: ["bg-tertiary-fixed text-on-tertiary-fixed", "check_circle", "text-tertiary"],
};
export function Banner({ tone = "info", icon, children, className }) {
  const [box, name, color] = TONES[tone];
  return (
    <div className={cx("rounded-xl p-space-sm shadow-sm flex items-start gap-space-xs", box, className)}>
      <Icon name={icon ?? name} fill className={cx("text-[20px] mt-px", color)} />
      <div className="flex-1 min-w-0 font-body-md text-body-md">{children}</div>
    </div>
  );
}

export function Empty({ icon = "restaurant", title, text, children }) {
  return (
    <div className="flex flex-col items-center text-center gap-space-sm px-space-lg py-space-2xl">
      <div className="size-24 rounded-full bg-surface-container flex items-center justify-center">
        <div className="size-14 rounded-full bg-surface-container-lowest shadow-sm flex items-center justify-center">
          <Icon name={icon} className="text-primary text-[28px]" />
        </div>
      </div>
      <h2 className="font-headline-md text-headline-md">{title}</h2>
      {text && <p className="text-on-surface-variant max-w-xs">{text}</p>}
      {children}
    </div>
  );
}

export function State({ load, empty, isEmpty, children }) {
  const { t } = useApp();
  if (load.loading) return <div className="flex justify-center py-space-2xl text-primary"><Spinner className="size-8" /></div>;
  if (!load.data) {
    return (
      <Empty icon="cloud_off" title={t("حصلت مشكلة", "Something went wrong")} text={load.error?.message}>
        <Button size="md" icon="refresh" onClick={load.reload}>{t("حاول تاني", "Retry")}</Button>
      </Empty>
    );
  }
  if (isEmpty?.(load.data)) return typeof empty === "string" ? <Empty title={empty} /> : empty;
  return (
    <>
      {load.error && <Banner tone="warn" className="m-space-md">{load.error.message}</Banner>}
      {children(load.data)}
    </>
  );
}

export const STATUS = {
  pending: { ar: "قيد الانتظار", en: "Pending", icon: "receipt_long", pill: "bg-surface-container-high text-on-surface", dot: "bg-[#c98a12]" },
  processing: { ar: "بيتحضر", en: "Preparing", icon: "skillet", pill: "bg-primary-fixed text-on-primary-fixed", dot: "bg-[#3559c7]" },
  ready: { ar: "جاهز", en: "Ready", icon: "shopping_bag", pill: "bg-tertiary-fixed text-on-tertiary-fixed", dot: "bg-tertiary" },
  out_for_delivery: { ar: "في الطريق", en: "On the way", icon: "moped", pill: "bg-secondary-container text-on-secondary-container", dot: "bg-primary" },
  delivered: { ar: "تم التسليم", en: "Delivered", icon: "check_circle", pill: "bg-tertiary text-on-tertiary", dot: "bg-tertiary" },
  cancelled: { ar: "ملغي", en: "Cancelled", icon: "cancel", pill: "bg-error-container text-on-error-container", dot: "bg-error" },
};
export function StatusPill({ status }) {
  const { t } = useApp();
  const s = STATUS[status] ?? STATUS.pending;
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label-sm text-label-sm whitespace-nowrap", s.pill)}><Icon name={s.icon} className="text-[14px]" />{t(s.ar, s.en)}</span>;
}

export const Pill = ({ tone = "neutral", icon, children, className }) => (
  <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-label-sm text-label-sm whitespace-nowrap",
    { neutral: "bg-surface-container text-on-surface-variant", ok: "bg-tertiary-fixed text-on-tertiary-fixed", solidOk: "bg-tertiary text-on-tertiary", warn: "bg-primary-fixed text-on-primary-fixed", bad: "bg-error-container text-on-error-container", brand: "bg-primary text-on-primary" }[tone], className)}>
    {icon && <Icon name={icon} className="text-[14px]" />}{children}
  </span>
);

export function Segment({ value, onChange, options, className }) {
  return (
    <div className={cx("bg-surface-container rounded-lg p-1 flex gap-1", className)}>
      {options.map((o) => (
        <button type="button" key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={cx("flex-1 min-h-10 rounded-md font-label-md text-label-md flex items-center justify-center gap-1.5 transition-all", value === o.value ? "bg-surface-container-lowest text-primary shadow-sm" : "text-on-surface-variant hover:text-on-surface")}>
          {o.icon && <Icon name={o.icon} className="text-[18px]" />}{o.label}
          {o.count !== undefined && <span className="rounded-full bg-primary-fixed text-on-primary-fixed px-1.5 text-label-sm">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export const Chip = ({ on, children, className, small, ...props }) => (
  <button type="button" aria-pressed={on} className={cx("shrink-0 whitespace-nowrap px-space-sm rounded-lg flex items-center justify-center gap-1 transition-all active:scale-95",
    small ? "h-8 font-label-sm text-label-sm" : "min-h-9 font-label-md text-label-md", on ? "bg-primary text-on-primary shadow-sm" : "bg-surface-container text-on-surface-variant hover:text-on-surface", className)} {...props}>
    {children}
  </button>
);

export function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cx("relative shrink-0 w-11 h-6 rounded-full transition-colors disabled:opacity-50", on ? "bg-primary" : "bg-surface-container-highest")}>
      <span className={cx("absolute top-0.5 size-5 rounded-full bg-surface-container-lowest shadow-sm transition-all", on ? "start-[22px]" : "start-0.5")} />
    </button>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, disabled }) {
  const button = "size-9 flex items-center justify-center rounded-md hover:bg-surface disabled:opacity-40";
  return (
    <div className="flex items-center bg-surface-container-low rounded-lg p-0.5 shadow-inner">
      <button type="button" className={button} disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label="-"><Icon name="remove" className="text-[16px]" /></button>
      <span className="w-7 text-center font-tabular-num-md text-tabular-num-md">{value}</span>
      <button type="button" className={button} disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label="+"><Icon name="add" className="text-[16px]" /></button>
    </div>
  );
}

/**
 * صورة مش بتكسر: لو الملف مش موجود أو الشبكة قطعت الصورة، الخانة بتفضل لون
 * الخلفية وبينزل مكانها أيقونة - مش علامة الصورة المكسورة بتاعة المتصفح.
 */
export function Img({ src, alt = "", icon, className, ...props }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return icon ? (
      <span className={cx("flex items-center justify-center bg-surface-container", className)} aria-hidden="true"><Icon name={icon} className="text-outline text-[24px]" /></span>
    ) : null;
  }
  return <img src={src} alt={alt} loading="lazy" {...props} onError={() => setBroken(true)} className={className} />;
}

export const Thumb = ({ src, className = "size-20", icon = "restaurant" }) =>
  <Img src={src} icon={icon} className={cx("object-cover rounded-lg shrink-0 bg-surface-container", className)} />;

export function Totals({ order, children }) {
  const { t, money } = useApp();
  const row = (label, value, cls = "text-on-surface-variant") => (
    <div className={cx("flex items-center justify-between gap-2", cls)}><span>{label}</span><span className="font-tabular-num-md text-tabular-num-md"><bdi>{money(value)}</bdi></span></div>
  );
  return (
    <div className="card p-space-md flex flex-col gap-space-xs">
      <h2 className="font-headline-md text-headline-md mb-space-2xs">{t("ملخص الدفع", "Payment Summary")}</h2>
      {row(t("المنتجات", "Items subtotal"), order.totalBefore)}
      {order.discount > 0 && row(t("الخصم", "Discount"), -order.discount, "text-tertiary")}
      {row(t("رسوم التوصيل", "Delivery fee"), order.deliveryFee)}
      {order.tip > 0 && row(t("إكرامية السواق", "Courier tip"), order.tip)}
      <div className="mt-space-2xs pt-space-xs border-t border-surface-variant flex items-center justify-between">
        <span className="font-headline-md text-headline-md">{t("الإجمالي", "Total")}</span>
        <span className="font-headline-md text-headline-md text-primary"><bdi>{money(order.totalPrice)}</bdi></span>
      </div>
      {order.walletApplied > 0 && row(t("من المحفظة", "From wallet"), order.walletApplied, "text-tertiary")}
      {children}
    </div>
  );
}

export function OrderLines({ items, title }) {
  const { t, L, money } = useApp();
  return (
    <div className="card overflow-hidden">
      <div className="px-space-md py-space-xs bg-surface-container-low flex justify-between font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">
        <span>{title ?? t("تفاصيل الأصناف", "Itemized receipt")}</span><span>{items.reduce((n, l) => n + l.quantity, 0)} {t("صنف", "items")}</span>
      </div>
      <div className="px-space-md divide-y divide-surface-container">
        {items.map((line, i) => (
          <div className="flex items-start gap-space-sm py-space-sm" key={i}>
            <span className="rounded bg-primary-fixed text-on-primary-fixed px-1.5 font-label-sm text-label-sm"><bdi>{line.quantity}×</bdi></span>
            <div className="flex-1 min-w-0">
              <p className="font-label-lg text-label-lg">{L(line)}</p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">{line.selections?.flatMap((s) => s.options.map((o) => L(o))).join("، ")}</p>
              {line.note && <span className="inline-flex items-center gap-1 mt-1 rounded bg-surface-container-low px-2 py-0.5 font-label-sm text-label-sm"><Icon name="edit_note" className="text-[12px] text-primary" />{line.note}</span>}
            </div>
            <span className="font-tabular-num-md text-tabular-num-md"><bdi>{money(line.lineTotal)}</bdi></span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** خريطة OpenStreetMap حقيقية حوالين نقطة (من غير مفتاح API) */
export function MapView({ point, className = "h-56", children }) {
  const { t } = useApp();
  const d = 0.008;
  return (
    <div className={cx("relative overflow-hidden bg-surface-container-high", className)}>
      {point ? (
        <iframe title={t("الخريطة", "Map")} className="absolute inset-0 size-full border-0" loading="lazy"
          src={`https://www.openstreetmap.org/export/embed.html?bbox=${point.lng - d},${point.lat - d},${point.lng + d},${point.lat + d}&layer=mapnik&marker=${point.lat},${point.lng}`} />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-on-surface-variant"><Icon name="map" className="text-[32px] text-outline" /><span className="font-body-sm text-body-sm">{t("الموقع على الخريطة مش متاح", "No map position yet")}</span></div>
      )}
      {children}
    </div>
  );
}

export const mapsLink = (place) => {
  const q = place?.location ? `${place.location.lat},${place.location.lng}` : [place?.line1, place?.area, place?.city].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
};
/** The city to print: its Arabic name when the reader is in Arabic and the stored one is not Arabic. */
export const cityLabel = (place) => ((document.documentElement.lang === "ar" && place?.cityAr) || place?.city || "");

/** The street line to print: exactly one field, the Arabic one when the reader is in Arabic and we kept it. */
export const streetLine = (place) => ((document.documentElement.lang === "ar" && place?.line1Ar) || place?.line1 || "");

/** The delivery zone's name to print: Arabic when the reader is in Arabic and we kept an Arabic name. */
export const zoneLabel = (address) => ((document.documentElement.lang === "ar" && address?.zoneNameAr) || address?.zoneName || "");
/** The area name to print, same rule as the city. */
export const areaLabel = (place) => ((document.documentElement.lang === "ar" && place?.areaAr) || place?.area || "");

export const addressText = (a) => {
  const ar = document.documentElement.lang === "ar";
  const part = (value, arLabel, enLabel) => value && `${ar ? arLabel : enLabel} ${value}`;
  const area = (ar && a?.areaAr) || a?.area;
  const street = streetLine(a);
  return [street, part(a?.building, "عمارة", "Bldg"), part(a?.floor, "دور", "Floor"), part(a?.apartment, "شقة", "Apt"), area, (ar && a?.cityAr) || a?.city].filter(Boolean).join(ar ? "، " : ", ");
};
/** العنوان ورقم الطلب ياخدوا اتجاههم الصح جوه صفحة RTL */
export const Address = ({ value }) => <bdi>{addressText(value)}</bdi>;
/** How a courier gets around: the stored value is an enum, the screen shows words. */
export const VEHICLE_LABELS = {
  motorcycle: ["موتوسيكل", "Moto"],
  bicycle: ["عجلة", "Bike"],
  car: ["عربية", "Car"],
  on_foot: ["مشي", "Walk"],
};
export const vehicleLabel = (t, vehicle) => (vehicle ? t(...(VEHICLE_LABELS[vehicle] ?? [vehicle, vehicle])) : "");

export const OrderNo = ({ order }) => <bdi dir="ltr">#{order.orderNumber}</bdi>;
export const addressTitle = (t, a) => a.title || { home: t("البيت", "Home"), work: t("الشغل", "Work"), other: t("آخر", "Other") }[a.label] || a.label;
export const addressIcon = (label) => ({ home: "home", work: "work" })[label] ?? "location_on";


/**
 * قايمة منسدلة بالتصميم بدل select بتاع المتصفح: نفس الاستدارة والظل والحركة،
 * وتشتغل بالكيبورد (Enter / مسافة / الأسهم / Esc) وتتقفل بالضغط برّه.
 * الشكل اللي بيظهر في الزرار بييجي من برّه عن طريق `trigger`.
 */
export function Dropdown({ value, options, onChange, label, trigger, className, panelClassName = "min-w-[240px]" }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  useEffect(() => {
    if (open) setActive(Math.max(0, options.findIndex((o) => o.value === value)));
  }, [open, value, options]);

  const pick = (next) => { onChange(next); setOpen(false); button.current?.focus(); };
  const onKeyDown = (event) => {
    if (!open && (event.key === "Enter" || event.key === " " || event.key === "ArrowDown")) { event.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (options[active]) pick(options[active].value); }
  };

  return (
    <div ref={box} className={cx("relative", className)}>
      <button ref={button} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((v) => !v)} onKeyDown={onKeyDown}>
        {trigger({ open, selected: options.find((o) => o.value === value) })}
      </button>
      {open && (
        <div role="listbox" aria-label={label} className={cx("absolute start-0 top-[calc(100%+6px)] z-50 rounded-xl bg-surface-container-lowest p-space-2xs shadow-[0_12px_32px_rgba(28,27,26,0.16)] border border-surface-container animate-in", panelClassName)}>
          {options.map((option, index) => {
            const on = option.value === value;
            return (
              <button key={option.value} type="button" role="option" aria-selected={on}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option.value)}
                className={cx("w-full min-h-11 px-space-sm rounded-lg flex items-center gap-space-xs text-start font-label-md text-label-md transition-colors", on ? "bg-primary-fixed text-on-primary-fixed" : index === active ? "bg-surface-container" : "hover:bg-surface-container-low")}>
                <Icon name={on ? "check" : "location_on"} className={cx("text-[18px]", on ? "text-primary" : "text-on-surface-variant")} />
                <span className="flex-1 truncate">{option.label}</span>
                {typeof option.count === "number" && <span className="shrink-0 font-label-sm text-label-sm text-on-surface-variant">{option.count}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * زرار القلب الموحّد: نفس الشكل ونفس اللون في كل شاشة.
 * size="md" (٣٢px) على الكروت، size="lg" (٤٠px) في الهيدر والهيرو.
 * over="image" بيحط دايرة بيضا تحت القلب لما يكون فوق صورة عشان يفضل واضح.
 */
export function Heart({ favorites, kind, id, className, size = "md", over = "surface" }) {
  const { t } = useApp();
  if (!favorites.enabled) return null;
  const on = favorites.has(kind, id);
  const big = size === "lg";
  return (
    <button type="button" aria-pressed={on} aria-label={on ? t("شيلها من المفضلة", "Remove from favourites") : t("المفضلة", "Save to favourites")}
      title={on ? t("شيلها من المفضلة", "Remove from favourites") : t("المفضلة", "Save to favourites")}
      className={cx("flex items-center justify-center rounded-full text-primary active:scale-90 transition-colors",
        big ? "size-10" : "size-8",
        over === "image" ? "bg-surface-container-lowest/90 shadow-sm hover:bg-surface-container-lowest" : "hover:bg-surface-container",
        className)}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); favorites.toggle(kind, id); }}>
      <HeartIcon on={on} size={big ? 22 : 18} />
    </button>
  );
}

/** الاسم باللغة التانية، زي التصميم (اسم إنجليزي وتحته العربي) */
export function useOtherName() {
  const { lang } = useApp();
  return (record) => (lang === "ar" ? (record?.nameAr ? record.name : "") : record?.nameAr ?? "");
}
