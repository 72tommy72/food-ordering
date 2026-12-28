/* C05 Product Details - Desktop (نافذة فوق المنيو) */
import { useApp } from "../../../state/app.jsx";
import { Banner, Button, Icon, Img, cx, useOtherName } from "../../../components/ui.jsx";
import { StarIcon } from "../../../components/icons.jsx";

export default function ProductDialog({ product, data, picks, toggle, quantity, setQuantity, note, setNote, conflict, busy, add, missing, total, onClose }) {
  const { t, L, money } = useApp();
  const other = useOtherName()(product);
  const step = "size-10 rounded-lg flex items-center justify-center hover:bg-surface-container disabled:opacity-40";
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-space-lg" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={L(product)} onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[920px] h-[min(640px,92vh)] bg-surface-container-lowest rounded-2xl shadow-2xl overflow-hidden flex">
        <button type="button" onClick={onClose} aria-label={t("إغلاق", "Close")} className="absolute top-space-md end-space-md z-10 size-10 rounded-full bg-surface-container-lowest/90 hover:bg-surface-container shadow-md flex items-center justify-center"><Icon name="close" /></button>
        <div className="w-[440px] max-w-[48%] shrink-0 flex flex-col bg-surface-container-low overflow-y-auto">
          <div className="relative h-80 shrink-0 bg-surface-container">
            <Img src={product.image?.url} icon="restaurant" className="size-full object-cover" />
          </div>
          <div className="p-space-lg flex flex-col gap-space-xs">
            <h2 className="font-headline-xl text-headline-xl tracking-tight leading-tight">{L(product)}</h2>
            {other && <p className="font-headline-md text-headline-md text-primary"><bdi>{other}</bdi></p>}
            <div className="mt-space-xs flex items-baseline gap-space-xs">
              <bdi className="font-tabular-num-lg text-tabular-num-lg text-primary">{money(product.price, true)}</bdi>
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("السعر الأساسي", "Base price")}</span>
            </div>
            <p className="text-on-surface-variant leading-relaxed mt-space-xs">{L(product, "description")}</p>
            <div className="flex flex-wrap gap-space-xs pt-space-xs">
              <span className="inline-flex items-center gap-1 font-label-md text-label-md px-space-sm py-1 rounded bg-surface-container text-on-surface-variant"><Icon name="timer" className="text-[16px] text-primary" />{data.branch.preparationMinutes} {t("دقيقة", "min")}</span>
              {product.rating?.count > 0 && <span className="inline-flex items-center gap-1 font-label-md text-label-md px-space-sm py-1 rounded bg-surface-container text-on-surface-variant"><StarIcon state={"full"} className="text-[16px] text-primary" />{product.rating.average.toFixed(1)} ({product.rating.count})</span>}
            </div>
          </div>
        </div>
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto p-space-lg pt-16 flex flex-col gap-space-xl">
            {product.optionGroups.map((g) => (
              <fieldset key={g._id} className="flex flex-col gap-space-xs">
                <legend className="sr-only">{L(g)}</legend>
                <div className="flex items-center justify-between gap-2 bg-surface-container-high/40 px-space-sm py-space-xs rounded-lg">
                  <span className="font-label-lg text-label-lg">{L(g)}{g.maxSelect > 1 && <span className="font-body-sm text-body-sm text-on-surface-variant"> · {t("لحد", "up to")} {g.maxSelect}</span>}</span>
                  <span className={cx("font-label-sm text-label-sm uppercase tracking-wider", g.required ? "px-space-xs py-0.5 rounded bg-primary-fixed text-on-primary-fixed" : "text-on-surface-variant")}>{g.required ? t("مطلوب", "Required") : t("اختياري", "Optional")}</span>
                </div>
                {g.options.map((o) => (
                  <label key={o._id} className={cx("flex items-center justify-between gap-space-sm p-space-sm rounded-xl bg-surface-container-low transition-colors", o.available ? "cursor-pointer hover:bg-surface-container" : "opacity-60")}>
                    <span className="flex items-center gap-space-sm min-w-0">
                      <input type={g.maxSelect === 1 && g.required ? "radio" : "checkbox"} className="size-5 shrink-0 accent-primary" disabled={!o.available} checked={picks[g._id]?.includes(o._id) ?? false} onChange={() => toggle(g, o._id)} />
                      <span className={cx("font-medium", !o.available && "line-through")}>{L(o)}</span>
                    </span>
                    {o.available ? <bdi className={cx("font-tabular-num-md text-tabular-num-md shrink-0", o.priceDelta > 0 ? "text-primary" : "text-on-surface-variant")}>+{money(o.priceDelta, true)}</bdi>
                      : <span className="font-label-sm text-label-sm text-on-surface-variant">{t("خلص النهارده", "Sold out")}</span>}
                  </label>
                ))}
              </fieldset>
            ))}
            <label className="flex flex-col gap-space-xs">
              <span className="flex items-center justify-between font-label-lg text-label-lg"><span className="flex items-center gap-1.5"><Icon name="edit_note" className="text-outline text-[18px]" />{t("ملاحظات خاصة", "Special Instructions")}</span><span className="font-label-sm text-label-sm text-on-surface-variant" dir="ltr">{note.length}/200</span></span>
              <textarea rows="2" className="w-full bg-surface-container-low rounded-xl p-space-sm font-body-sm text-body-sm outline-none focus:bg-surface-container resize-none" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t("مثلاً: من غير بصل، الصوص على جنب", "e.g. no onions, sauce on side")} />
            </label>
          </div>
          <div className="p-space-md bg-surface-container-low shadow-[0_-4px_16px_rgba(28,27,26,0.06)]">
            {conflict ? (
              <div className="flex flex-col gap-space-xs">
                <Banner tone="warn">{t("سلتك فيها أصناف من فرع تاني. تحب تعمل إيه؟", "Your basket has items from another branch.")}</Banner>
                <Button busy={busy} onClick={() => add({ addToGroup: true })}>{t("اطلب من الاثنين (لحد 3 مطاعم)", "Order from both (up to 3)")}</Button>
                <Button kind="tonal" busy={busy} onClick={() => add({ replaceCart: true })}>{t("فضي السلة وابدأ من جديد", "Start a new basket")}</Button>
              </div>
            ) : (
              <div className="flex items-center gap-space-md">
                <div className="flex items-center bg-surface-container-lowest rounded-xl p-1 shadow-sm shrink-0">
                  <button type="button" className={step} disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)} aria-label="-"><Icon name="remove" className="text-[18px]" /></button>
                  <span className="w-10 text-center font-tabular-num-lg text-tabular-num-lg">{quantity}</span>
                  <button type="button" className={step} disabled={quantity >= 99} onClick={() => setQuantity(quantity + 1)} aria-label="+"><Icon name="add" className="text-[18px]" /></button>
                </div>
                <Button className="flex-1 !h-12 !rounded-xl !justify-between !font-headline-md !text-headline-md" busy={busy} disabled={missing} onClick={() => add()}>
                  <span>{t("أضف للسلة", "Add to Basket")}</span>
                  <bdi className="font-tabular-num-lg text-tabular-num-lg">{money(total, true)}</bdi>
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
