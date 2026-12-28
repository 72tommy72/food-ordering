import { useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { navigate } from "../../router.js";
import { Address, Button, Empty, Field, Icon, Link, Pill, Segment, State, addressIcon, addressTitle, cx, useAction } from "../../components/ui.jsx";
import { BottomBar, TopBar } from "../../components/Shell.jsx";
import { useDesktop } from "../../state/useDesktop.js";
import { AccountDesktop } from "./Settings.jsx";

function Row({ icon, title, text, end, to, onClick, danger }) {
  const body = (
    <>
      <span className={cx("size-9 rounded-lg flex items-center justify-center shrink-0", danger ? "bg-primary-fixed text-error" : "bg-surface-container")}><Icon name={icon} /></span>
      <span className="flex-1 min-w-0 text-start"><span className={cx("block font-label-md text-label-md", danger && "text-error")}>{title}</span>{text && <span className="block font-body-sm text-body-sm text-on-surface-variant truncate">{text}</span>}</span>
      {end ?? <Icon name="chevron_right" className="text-on-surface-variant rtl:-scale-x-100" />}
    </>
  );
  const cls = "w-full flex items-center gap-space-sm p-space-sm min-h-16";
  if (to) return <Link to={to} className={cls}>{body}</Link>;
  if (onClick) return <button type="button" className={cls} onClick={onClick}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

export function Account() {
  const { t, user, setUser, money, notify, logout, lang, setLang } = useApp();
  const [form, setForm] = useState({ userName: user.userName, phone: user.phone ?? "" });
  const [editing, setEditing] = useState(false);
  const [busy, run] = useAction();
  const customer = user.role === "customer";
  const desktop = useDesktop();
  const wallet = useLoad(() => (customer ? api.wallet.mine() : Promise.resolve({ wallet: null })));
  if (desktop && customer) return <AccountDesktop />;
  const roles = { customer: t("عميل", "Customer"), vendor: t("مطعم", "Vendor"), driver: t("سواق", "Driver"), admin: t("أدمن", "Admin") };
  return (
    <>
      <TopBar back={customer ? undefined : "/"} title={t("حسابي", "Account")} end={null} />
      <div className="max-w-[720px] mx-auto px-gutter py-space-sm flex flex-col gap-space-md md:max-w-[960px] md:grid md:grid-cols-2 md:items-start">
       <div className="flex flex-col gap-space-md min-w-0">
        <section className="card p-space-md flex flex-col gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="size-14 rounded-full bg-primary text-on-primary flex items-center justify-center font-headline-lg text-headline-lg">{user.userName.charAt(0).toUpperCase()}</span>
            <div className="flex-1 min-w-0">
              <p className="flex items-center gap-space-xs"><span className="font-headline-md text-headline-md truncate">{user.userName}</span><Pill>{roles[user.role]}</Pill></p>
              <p className="font-body-sm text-body-sm text-on-surface-variant truncate"><bdi dir="ltr">{user.email}</bdi></p>
              {user.phone && <p className="flex items-center gap-space-xs"><bdi dir="ltr" className="font-tabular-num-md text-tabular-num-md">{user.phone}</bdi>{user.phoneVerified && <Pill tone="solidOk" icon="verified_user">{t("موثق", "Verified")}</Pill>}</p>}
            </div>
            <button type="button" className="size-11 rounded-full bg-surface-container flex items-center justify-center" aria-expanded={editing} aria-label={t("تعديل", "Edit")} onClick={() => setEditing(!editing)}><Icon name={editing ? "close" : "edit"} /></button>
          </div>
          {editing && (
            <form className="flex flex-col gap-space-sm" onSubmit={(e) => { e.preventDefault(); run(async () => { const d = await api.auth.updateMe(form); setUser(d.user); setEditing(false); notify(t("تم الحفظ", "Saved")); }); }}>
              <Field label={t("اسم المستخدم", "Username")} required minLength={3} value={form.userName} onChange={(e) => setForm({ ...form, userName: e.target.value })} dir="ltr" />
              <Field label={t("التليفون", "Phone")} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} dir="ltr" />
              <Button type="submit" busy={busy}>{t("حفظ", "Save")}</Button>
            </form>
          )}
        </section>
        {wallet.data?.wallet && (
          <div className="grid grid-cols-2 gap-space-xs">
            <div className="card p-space-sm"><span className="flex justify-between font-label-sm text-label-sm text-on-surface-variant uppercase">{t("المحفظة", "Wallet")}<Icon name="account_balance_wallet" className="text-primary text-[16px]" /></span><bdi className="font-tabular-num-lg text-tabular-num-lg">{money(wallet.data.wallet.balance)}</bdi></div>
            <div className="card p-space-sm"><span className="flex justify-between font-label-sm text-label-sm text-on-surface-variant uppercase">{t("النقاط", "Points")}<Icon name="stars" className="text-primary text-[16px]" /></span><span className="font-tabular-num-lg text-tabular-num-lg">{wallet.data.wallet.points}</span></div>
          </div>
        )}
       </div>
       <div className="flex flex-col gap-space-md min-w-0">
        <section className="flex flex-col gap-space-xs">
          <h2 className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("التفضيلات", "Preferences")}</h2>
          <div className="card divide-y divide-surface-container">
            {customer && <Row to="/addresses" icon="location_on" title={t("عناويني", "Saved Addresses")} text={t("إضافة وتعديل عناوين التوصيل", "Manage delivery locations")} />}
            {customer && <Row to="/orders" icon="receipt_long" title={t("طلباتي", "My Orders")} />}
            {customer && <Row to="/favourites" icon="favorite" title={t("المفضلة", "Favourites")} />}
            {customer && <Row to="/wallet" icon="account_balance_wallet" title={t("المحفظة والنقاط", "Wallet & Points")} />}
            {customer && <Row to="/notifications" icon="notifications" title={t("الإشعارات", "Notifications")} />}
            {customer && <Row to="/help" icon="support_agent" title={t("المساعدة وبلاغاتي", "Help & Reports")} />}
            {customer && <Row to="/account/security" icon="security" title={t("الدخول والأمان", "Sign-in & Security")} text={t("كلمة المرور والأجهزة", "Password, linked accounts, devices")} />}
            {!user.phoneVerified && <Row to="/account/verify-phone" icon="phone_iphone" title={t("وثّق رقم الموبايل", "Verify phone number")} />}
            <Row icon="language" title={t("لغة التطبيق", "App Language")} end={<Segment className="w-40 shrink-0" value={lang} onChange={setLang} options={[{ value: "ar", label: "عربي" }, { value: "en", label: "EN" }]} />} />
          </div>
        </section>
        {customer && <div className="card"><Row to="/account/delete" icon="person_remove" title={t("حذف الحساب", "Delete Account")} text={t("حذف نهائي للبيانات والطلبات", "Permanently remove data & orders")} danger /></div>}
        <button type="button" className="card min-h-12 flex items-center justify-center gap-space-xs text-primary font-label-lg text-label-lg" onClick={async () => { await logout(); navigate("/sign-in"); }}><Icon name="logout" />{t("تسجيل الخروج", "Sign out")}</button>
       </div>
      </div>
    </>
  );
}
