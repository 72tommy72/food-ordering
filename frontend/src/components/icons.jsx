/**
 * الأيقونات اللي ليها حالة (قلب، نجوم) بترسم SVG بدل خط الأيقونات.
 * خط Material Symbols بيوصل من جوجل، ومحور الـ FILL فيه مش بيتحمّل دايمًا،
 * فكان القلب بيتحفظ والنجمة بتتلوّن من غير ما الشكل نفسه يتغيّر.
 * الـ SVG مرسوم هنا: نفس المقاس ونفس المحاذاة في كل شاشة، ومفيش اعتماد على خط.
 */
import { useId } from "react";

const cx = (...list) => list.filter(Boolean).join(" ");

const STAR = "M12 17.6 18.5 21.4 16.7 14.1 22.4 9.2 14.9 8.6 12 1.8 9.1 8.6 1.6 9.2 7.3 14.1 5.5 21.4z";
const HEART = "M12 20.8C10.9 20 4 15.6 2.6 11.9 1.7 9.5 3.2 6.6 5.9 6.1c1.9-.4 3.8.4 4.9 2 .3.4.8.6 1.2.6s.9-.2 1.2-.6c1.1-1.6 3-2.4 4.9-2 2.7.5 4.2 3.4 3.3 5.8C20 15.6 13.1 20 12 20.8z";

/** نجمة واحدة: مليانة، نص، أو فاضية. */
export function StarIcon({ state = "full", className = "size-[1em]" }) {
  const id = useId();
  if (state === "full") {
    return (
      <svg viewBox="0 0 24 24" className={cx("shrink-0", className)} aria-hidden="true">
        <path d={STAR} fill="currentColor" />
      </svg>
    );
  }
  if (state === "empty") {
    return (
      <svg viewBox="0 0 24 24" className={cx("shrink-0", className)} aria-hidden="true">
        <path d={STAR} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" opacity="0.45" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={cx("shrink-0", className)} aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
      </defs>
      <path d={STAR} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" opacity="0.45" />
      <path d={STAR} fill="currentColor" clipPath={`url(#${id})`} />
    </svg>
  );
}

/** خمس نجوم لمعدّل: النص بيتقسم على النجمة اللي في نصها. */
export function Stars({ value = 0, className = "size-[18px]", label }) {
  const score = Number.isFinite(value) ? Math.max(0, Math.min(5, value)) : 0;
  return (
    <span className={cx("inline-flex items-center gap-0.5", className)} role="img" aria-label={label ?? `${score.toFixed(1)} / 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} state={score >= n ? "full" : score >= n - 0.5 ? "half" : "empty"} className="size-[1em]" />
      ))}
    </span>
  );
}

/**
 * القلب: مليان لما الحفظ شغّال، ومخطط لما لأ.
 * المقاس بيتحدد من هنا (مش من حجم الزرار) عشان الشكل يبقى واحد في كل شاشة:
 * 18px على الكروت، و22px في الهيدر.
 */
export function HeartIcon({ on, size = 18, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cx("shrink-0 transition-transform duration-150", on && "scale-110", className)} aria-hidden="true">
      <path d={HEART} fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}
