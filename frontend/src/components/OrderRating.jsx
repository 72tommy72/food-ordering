import { useState } from "react";
import * as api from "../api/index.js";
import { useApp } from "../state/app.jsx";
import { useLoad } from "../state/useLoad.js";
import { Button, Icon, State, cx, useAction } from "./ui.jsx";
import { StarIcon } from "./icons.jsx";

/** نجوم قابلة للضغط: 1..5 */
function StarPicker({ value, onChange, label }) {
  return (
    <div className="flex items-center gap-space-xs">
      <span className="font-label-md text-label-md flex-1">{label}</span>
      <div className="flex" dir="ltr">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`${n}`} aria-pressed={value === n} onClick={() => onChange(n)} className="size-9 flex items-center justify-center">
            <StarIcon state={n <= value ? "full" : "empty"} className="size-[24px] text-[#c98a12]" />
          </button>
        ))}
      </div>
    </div>
  );
}

const TARGET_LABEL = {
  restaurant: ["المطعم", "Restaurant"],
  driver: ["السواق", "Driver"],
  customer: ["العميل", "Customer"],
};

/**
 * تقييم متبادل: كل طرف بيقيّم التاني بعد ما الاوردر يخلص، مرة واحدة لكل طرف.
 * مفيش حد بيشوف تقييم التاني قبل ما يكتب تقييمه.
 */
export function OrderRating({ orderId, targets, selfTarget }) {
  const { t, notify } = useApp();
  const load = useLoad(() => api.ratings.get(orderId), [orderId]);
  const [scores, setScores] = useState({});
  const [comment, setComment] = useState("");
  const [busy, run] = useAction();

  // When the caller is the one being rated (a customer reading the restaurant's
  // rating of them), the row says "you", not "customer".
  const labelOf = (target) => (target === selfTarget ? ["أنت", "You"] : TARGET_LABEL[target] ?? [target, target]);
  const submit = () => run(async () => {
    const body = { ...Object.fromEntries(Object.entries(scores).filter(([, v]) => v > 0)), ...(comment.trim() ? { comment: comment.trim() } : {}) };
    try { const d = await api.ratings.submit(orderId, body); if (d?.message) notify(d.message); setScores({}); setComment(""); } finally { await load.reload(); }
  });

  return (
    <State load={load}>
      {({ ratings }) => (
        <section className="card p-space-md flex flex-col gap-space-sm">
          <h2 className="flex items-center gap-1.5 font-headline-md text-headline-md"><Icon name="star" className="text-primary" />{t("التقييم", "Rating")}</h2>

          {ratings.mine.length > 0 && (
            <ul className="flex flex-col gap-space-2xs">
              {ratings.mine.map((r) => (
                <li key={r.target} className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm py-space-xs">
                  <span className="flex-1 font-label-md text-label-md">{t(...labelOf(r.target))}</span>
                  <span className="flex text-secondary">{Array.from({ length: 5 }, (_, i) => <StarIcon key={i} state={i < r.score ? "full" : "empty"} className="size-[16px]" />)}</span>
                </li>
              ))}
            </ul>
          )}

          {ratings.canRate && (
            <>
              {targets.map(({ key, label }) => (
                <StarPicker key={key} label={t(...label)} value={scores[key] ?? 0} onChange={(n) => setScores((s) => ({ ...s, [key]: n }))} />
              ))}
              <textarea className="w-full rounded-lg bg-surface-container-high p-space-sm font-body-sm text-body-sm outline-none focus:bg-surface-container-lowest" rows={2} maxLength={500}
                placeholder={t("تعليق (اختياري)", "Comment (optional)")} value={comment} onChange={(e) => setComment(e.target.value)} />
              <Button icon="send" busy={busy} disabled={!Object.values(scores).some((v) => v > 0)} onClick={submit}>{t("ابعت التقييم", "Send rating")}</Button>
            </>
          )}

          {ratings.theirs === null && !ratings.canRate && ratings.mine.length === 0 && (
            <p className="font-body-sm text-body-sm text-on-surface-variant">{ratings.reason ?? t("التقييم مش متاح دلوقتي", "Rating is not open right now")}</p>
          )}

          {ratings.theirs && ratings.theirs.length > 0 && (
            <div className="flex flex-col gap-space-2xs border-t border-surface-container pt-space-xs">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">{t("تقييم الطرف التاني", "The other side's rating")}</span>
              {ratings.theirs.map((r, i) => (
                <div key={i} className={cx("rounded-lg bg-surface-container-low px-space-sm py-space-xs")}>
                  <span className="flex items-center justify-between font-label-md text-label-md">
                    {t(...labelOf(r.target))}
                    <span className="flex text-secondary">{Array.from({ length: 5 }, (_, n) => <StarIcon key={n} state={n < r.score ? "full" : "empty"} className="size-[15px]" />)}</span>
                  </span>
                  {r.comment && <p className="font-body-sm text-body-sm text-on-surface-variant">{r.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </State>
  );
}
