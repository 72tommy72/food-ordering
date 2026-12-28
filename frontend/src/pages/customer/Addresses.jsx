import { useEffect, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { Address, Button, Empty, Field, Icon, INPUT, Pill, State, addressIcon, addressTitle, cx, useAction, cityLabel } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";
import { AccountNav } from "./Settings.jsx";

const EMPTY = { label: "home", title: "", line1: "", building: "", floor: "", apartment: "", area: "", city: "", zoneId: "", phone: "", notes: "", isDefault: false };
const LABELS = [["home", "home", "البيت", "Home"], ["work", "apartment", "الشغل", "Work"], ["other", "location_on", "آخر", "Other"]];
const CLEAR = ["title", "building", "floor", "apartment", "area", "phone", "notes"];

/* C19 - Saved addresses: cards + add/edit drawer. */
export function Addresses() {
  const { t, L } = useApp();
  const load = useLoad(async () => {
    const [a, z] = await Promise.all([api.addresses.list(), api.catalog.zones()]);
    return { addresses: a.addresses, limit: a.limit ?? 10, zones: z.zones };
  });
  const [form, setForm] = useState(null); // null = drawer closed
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState(null);
  const [busy, run] = useAction();

  useEffect(() => {
    if (!form) return undefined;
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [form]);

  const close = () => { setForm(null); setEditing(null); setError(null); };
  const openNew = () => { setEditing(null); setError(null); setForm({ ...EMPTY }); };
  const openEdit = (a) => {
    setMenu(null); setEditing(a._id); setError(null);
    setForm({ label: a.label, title: a.title ?? "", line1: a.line1 ?? "", building: a.building ?? "", floor: a.floor ?? "", apartment: a.apartment ?? "", area: a.area ?? "", city: a.city ?? "", zoneId: a.zoneId ?? "", phone: a.phone ?? "", notes: a.notes ?? "", isDefault: a.isDefault });
  };
  const bind = (name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }), error: error?.fields?.[name] });

  const save = (event) => {
    event.preventDefault();
    run(async () => {
      setError(null);
      try {
        if (editing) {
          const body = {};
          for (const [k, v] of Object.entries(form)) { if (k === "isDefault") continue; if (v !== "" || CLEAR.includes(k)) body[k] = v; }
          await api.addresses.update(editing, body);
          if (form.isDefault) await api.addresses.makeDefault(editing);
        } else {
          await api.addresses.create(Object.fromEntries(Object.entries(form).filter(([, v]) => v !== "" && v !== false)));
        }
      } catch (e) { setError(e); throw e; }
      close();
      await load.reload();
    });
  };

  const remove = (a) => run(async () => {
    setMenu(null);
    if (!window.confirm(t("تمسح العنوان؟", "Delete address?"))) return;
    await api.addresses.remove(a._id);
    await load.reload();
  });
  const makeDefault = (a) => run(async () => { setMenu(null); await api.addresses.makeDefault(a._id); await load.reload(); });

  return (
    <>
      <TopBar back="/account" title={t("عناويني", "Saved Addresses")} end={null} quiet />
      <AccountNav active="/addresses">
        <State load={load}>
          {({ addresses, limit, zones }) => (
            <>
              <header className="flex items-start justify-between gap-space-md flex-wrap">
                <div className="flex flex-col gap-space-xs min-w-0">
                  <p className="hidden md:flex items-center gap-1 font-label-sm text-label-sm text-on-surface-variant uppercase"><span>{t("بوابة الحساب", "Account Portal")}</span><span>/</span><span className="text-primary">{t("التوصيل", "Logistics")}</span></p>
                  <h1 className="hidden md:block font-headline-xl text-headline-xl">{t("عناويني المحفوظة", "Saved Addresses")}</h1>
                  <p className="text-on-surface-variant font-body-md">{t("احفظ أماكن التوصيل علشان الطلب يبقى أسرع", "Save fast-dispatch spots for quick checkout across your zones")}</p>
                  <div className="flex items-center gap-space-sm">
                    <span className="h-2 w-32 rounded-full bg-surface-container overflow-hidden"><span className="block h-full bg-primary" style={{ width: `${Math.min(100, (addresses.length / limit) * 100)}%` }} /></span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">{t(`${addresses.length} من ${limit} أماكن مستخدمة`, `${addresses.length} of ${limit} slots active`)}</span>
                  </div>
                </div>
                <Button icon="add_location_alt" onClick={openNew} disabled={addresses.length >= limit}>{t("عنوان جديد", "Add New Address")}</Button>
              </header>

              {!addresses.length && <Empty icon="location_off" title={t("مفيش عناوين لسه", "No saved addresses")} text={t("ضيف عنوانك علشان تقدر تطلب", "Add an address to start ordering")} />}
              <div className="grid grid-cols-[minmax(0,1fr)] gap-space-md md:grid-cols-2 xl:grid-cols-3 items-stretch">
                {addresses.map((a) => (
                  <article key={a._id} className={cx("card flex flex-col justify-between overflow-visible", a.isDefault && "border-t-4 border-primary", !a.isDeliverable && "opacity-90")}>
                    <div className="p-space-md flex flex-col gap-space-sm">
                      <div className="flex items-center justify-between gap-space-xs">
                        <span className="flex items-center gap-space-xs flex-wrap">
                          <Pill tone="warn" icon={addressIcon(a.label)}>{addressTitle(t, a)}</Pill>
                          {a.isDefault && <span className="px-2 py-0.5 rounded bg-primary text-on-primary font-label-sm text-label-sm uppercase">{t("الأساسي", "Default")}</span>}
                        </span>
                        <span className="relative">
                          <button type="button" aria-label={t("خيارات", "Options")} aria-expanded={menu === a._id} onClick={() => setMenu(menu === a._id ? null : a._id)} className="size-9 rounded-full hover:bg-surface-container flex items-center justify-center"><Icon name="more_vert" /></button>
                          {menu === a._id && (
                            <span className="absolute end-0 top-10 z-20 min-w-44 rounded-lg bg-surface-container-lowest shadow-lg border border-surface-container flex flex-col py-1">
                              <button type="button" className="px-space-sm min-h-10 text-start hover:bg-surface-container-low" onClick={() => openEdit(a)}>{t("تعديل", "Edit")}</button>
                              {!a.isDefault && <button type="button" className="px-space-sm min-h-10 text-start hover:bg-surface-container-low" onClick={() => makeDefault(a)}>{t("خليه الأساسي", "Set as default")}</button>}
                              <button type="button" className="px-space-sm min-h-10 text-start text-error hover:bg-surface-container-low" onClick={() => remove(a)}>{t("حذف", "Remove")}</button>
                            </span>
                          )}
                        </span>
                      </div>
                      <div>
                        <h2 className="font-headline-md text-headline-md">{[a.line1, a.building, a.floor, a.apartment].filter(Boolean).join(", ")}</h2>
                        <p className="flex items-start gap-1 text-on-surface-variant font-body-sm mt-1"><Icon name="location_on" className="text-[16px] mt-0.5" /><span><Address value={{ area: a.area, city: a.city }} />{a.zone?.name ? ` (${a.zone.name})` : ""}</span></p>
                      </div>
                      {a.notes && <p className="flex items-start gap-space-xs rounded-lg bg-surface-container-low p-space-xs font-body-sm"><Icon name="vpn_key" className="text-[16px] text-primary mt-0.5" />{a.notes}</p>}
                      {!a.isDeliverable && <p className="flex items-start gap-space-xs rounded-lg bg-error-container text-on-error-container p-space-xs font-body-sm"><Icon name="warning" className="text-[16px] mt-0.5" />{t("مبنوصلش هنا لسه (خارج التغطية)", "We don't deliver here yet (outside coverage)")}</p>}
                      {a.phone && <p className="flex items-center gap-1.5 font-body-sm"><Icon name="call" className="text-[16px] text-on-surface-variant" /><bdi dir="ltr">{a.phone}</bdi></p>}
                    </div>
                    <div className="px-space-md py-space-sm border-t border-surface-container flex items-center justify-between gap-space-xs flex-wrap">
                      {a.isDeliverable
                        ? <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-tertiary"><span className="size-2 rounded-full bg-tertiary" />{a.restaurantsServing != null ? t(`بنوصل من ${a.restaurantsServing} مطعم`, `Delivers from ${a.restaurantsServing} restaurants`) : t("بنوصل هنا", "Deliverable")}</span>
                        : <span className="font-label-sm text-label-sm text-error uppercase">{t("خارج المنطقة", "Out of Zone")}</span>}
                      <span className="flex items-center gap-space-sm">
                        {!a.isDefault && a.isDeliverable && <Button kind="tertiary" size="sm" busy={busy} onClick={() => makeDefault(a)}>{t("خليه الأساسي", "Set as default")}</Button>}
                        <Button kind="tertiary" size="sm" onClick={() => openEdit(a)}>{t("تعديل", "Edit")}</Button>
                        {!a.isDeliverable && <Button kind="tertiary" size="sm" busy={busy} onClick={() => remove(a)}>{t("حذف", "Remove")}</Button>}
                      </span>
                    </div>
                  </article>
                ))}
                {addresses.length < limit && (
                  <button type="button" onClick={openNew} className="rounded-xl border-2 border-dashed border-outline-variant min-h-48 flex flex-col items-center justify-center gap-space-xs text-on-surface-variant hover:bg-surface-container-low">
                    <span className="size-12 rounded-full bg-surface-container flex items-center justify-center text-primary"><Icon name="add" /></span>
                    <span className="font-label-lg text-label-lg text-on-surface">{t("ضيف عنوان تاني", "Add Another Address")}</span>
                    <span className="font-body-sm">{t("أي منطقة من مناطق التوصيل", "Any of our delivery zones")}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)] gap-space-md md:grid-cols-3">
                {[["bolt", t("توصيل سريع", "Sub-30 Minute Express"), t("المناطق القريبة بتوصل مباشرة لمطبخ الفرع علشان أقل وقت في الطريق.", "Nearby hubs route directly to kitchen dispatch for minimum transit friction.")], ["verified_user", t("توصيل من غير تلامس", "Contactless Gate Clearance"), t("كود البوابة وتعليمات الأمن بتتبعت للمندوب أوتوماتيك لما يتحرك.", "Gate codes and security instructions are shared with couriers automatically on departure.")], ["map", t("شبكة التغطية", "Active Network"), t("لو العنوان خارج التغطية هتتنبه فوراً قبل ما تكمل الطلب.", "Real-time validation alerts you instantly if a spot falls outside service coverage.")]].map(([icon, h, p]) => (
                  <div key={h} className="flex items-start gap-space-sm p-space-md rounded-xl bg-surface-container-low"><span className="size-10 shrink-0 rounded-lg bg-primary-fixed text-primary flex items-center justify-center"><Icon name={icon} /></span><div><h3 className="font-label-lg text-label-lg">{h}</h3><p className="font-body-sm text-on-surface-variant">{p}</p></div></div>
                ))}
              </div>

              {form && (
                <div className="fixed inset-0 z-50 flex justify-end">
                  <button type="button" aria-label={t("إغلاق", "Close")} className="absolute inset-0 bg-inverse-surface/50" onClick={close} />
                  <form onSubmit={save} className="relative w-full max-w-[460px] h-full bg-surface-container-lowest shadow-2xl flex flex-col" role="dialog" aria-modal="true">
                    <div className="p-space-md border-b border-surface-container flex items-center justify-between"><h2 className="font-headline-md text-headline-md flex items-center gap-space-xs"><Icon name="edit_location_alt" className="text-primary" />{editing ? t("تعديل العنوان", "Edit Address") : t("إضافة عنوان", "Add / Edit Address")}</h2><button type="button" onClick={close} aria-label={t("إغلاق", "Close")} className="size-10 rounded-full hover:bg-surface-container flex items-center justify-center"><Icon name="close" /></button></div>
                    <div className="flex-1 overflow-y-auto p-space-md flex flex-col gap-space-md">
                      <div className="flex flex-col gap-space-xs"><span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("نوع العنوان", "Address Label")}</span>
                        <div className="grid grid-cols-3 gap-space-xs" role="group">{LABELS.map(([v, icon, ar, en]) => <button key={v} type="button" aria-pressed={form.label === v} onClick={() => setForm({ ...form, label: v })} className={cx("min-h-11 rounded-lg flex items-center justify-center gap-1 font-label-lg border", form.label === v ? "bg-primary-fixed border-primary text-primary" : "bg-surface-container border-transparent")}><Icon name={icon} className="text-[18px]" />{t(ar, en)}</button>)}</div></div>
                      <Field label={t("اسم للعنوان (اختياري)", "Custom name (optional)")} maxLength={40} {...bind("title")} />
                      <Field label={t("المنطقة", "Area zone")} as="select" required {...bind("zoneId")} onChange={(e) => { const z = zones.find((x) => x._id === e.target.value); setForm({ ...form, zoneId: e.target.value, city: form.city || z?.city || "" }); }}>
                        <option value="">—</option>{zones.map((z) => <option key={z._id} value={z._id}>{L(z)} — {cityLabel(z)}</option>)}
                      </Field>
                      <Field label={t("الشارع", "Street & Building")} required minLength={3} placeholder="14 Brazil St" {...bind("line1")} />
                      <div className="grid grid-cols-3 gap-space-xs"><Field label={t("عمارة", "Building")} {...bind("building")} /><Field label={t("دور", "Floor")} {...bind("floor")} /><Field label={t("شقة", "Apt")} {...bind("apartment")} /></div>
                      <div className="grid grid-cols-2 gap-space-xs"><Field label={t("الحي", "District")} {...bind("area")} /><Field label={t("المدينة", "City")} required minLength={2} {...bind("city")} /></div>
                      <label className="flex flex-col gap-space-xs"><span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("تعليمات التوصيل", "Delivery instructions")}</span><textarea className={cx(INPUT, "h-24 py-3 resize-none")} maxLength={300} placeholder={t("كود الباب، رن الجرس مرة...", "Door code, ring bell once...")} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
                      <Field label={t("تليفون للتواصل", "Contact phone")} icon="call" dir="ltr" placeholder="+20 10 XXXX XXXX" {...bind("phone")} />
                      <label className="flex items-center gap-space-sm"><input type="checkbox" className="size-5 accent-[var(--color-primary)]" checked={!!form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} /><span className="font-label-lg">{t("خليه عنوان التوصيل الأساسي", "Set as default delivery address")}</span></label>
                      {error && !error.fields && <p role="alert" className="text-error font-body-sm">{error.message}</p>}
                    </div>
                    <div className="p-space-md border-t border-surface-container flex gap-space-sm"><Button kind="tonal" className="flex-1" onClick={close}>{t("إلغاء", "Cancel")}</Button><Button type="submit" className="flex-1" busy={busy}>{t("حفظ العنوان", "Save Address")}</Button></div>
                  </form>
                </div>
              )}
            </>
          )}
        </State>
      </AccountNav>
    </>
  );
}
