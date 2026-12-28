/* C22 Account · C23 Security · C24 Delete · C29 Change email · A07 Verify phone · A10 Team invitation */
import { useEffect, useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { useZone } from "../../state/useZone.js";
import { navigate, useLocation } from "../../router.js";
import { Banner, Button, Empty, Field, Icon, INPUT, Link, Pill, Spinner, State, Switch, buttonClass, cx, useAction } from "../../components/ui.jsx";
import { TopBar } from "../../components/Shell.jsx";
import { CodeBoxes, Requirements } from "../auth/Auth.jsx";
import { appleToken, renderGoogleButton, socialConfigured } from "../../components/social.js";

export function AccountNav({ active, children, title }) {
  const { t, user } = useApp();
  const items = [["/account", "account_circle", t("الملف والنظرة العامة", "Profile & Overview")], ["/addresses", "location_on", t("عناويني", "Saved Addresses")], ["/account/security", "security", t("الدخول والأمان", "Sign-in & Security")], ["/favourites", "favorite", t("المفضلة", "Favourites")], ["/wallet", "account_balance_wallet", t("المحفظة والنقاط", "Wallet & Points")], ["/help", "help", t("المساعدة وبلاغاتي", "Help & Reports")], ["/notifications", "notifications", t("الإشعارات", "Notifications")]];
  return (
    <div className="page-container py-space-sm md:py-space-lg grid gap-space-lg lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
      <aside className="hidden lg:flex flex-col gap-space-xs sticky top-28">
        <div className="flex items-center gap-space-sm p-space-sm"><span className="size-12 rounded-full bg-primary text-on-primary flex items-center justify-center font-headline-md">{user.userName.charAt(0).toUpperCase()}</span><div className="min-w-0"><p className="font-label-lg text-label-lg truncate">{user.userName}</p><p className="font-body-sm text-on-surface-variant">{t("عميل", "Customer")}</p></div></div>
        {items.map(([to, icon, label]) => <Link key={to} to={to} className={cx("flex items-center gap-space-sm px-space-sm min-h-11 rounded-lg font-label-lg", active === to ? "bg-surface-container text-primary" : "hover:bg-surface-container-low")}><Icon name={icon} className="text-[20px]" />{label}</Link>)}
        <div className="border-t border-surface-container my-space-xs" />
        <Link to="/account/delete" className={cx("flex items-center gap-space-sm px-space-sm min-h-11 rounded-lg font-label-lg", active === "/account/delete" ? "bg-primary text-on-primary" : "text-primary hover:bg-surface-container-low")}><Icon name="person_remove" className="text-[20px]" />{t("حذف الحساب", "Delete Account")}</Link>
      </aside>
      <div className="flex flex-col gap-space-md min-w-0">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------ C22 */
export function AccountDesktop() {
  const { t, user, setUser, money, notify, logout, lang, setLang, L, locale } = useApp();
  const [zone] = useZone();
  const zones = useLoad(() => api.catalog.zones());
  const wallet = useLoad(() => api.wallet.mine());
  const sum = useLoad(() => api.wallet.summary().catch(() => null));
  const favs = useLoad(() => api.favorites.ids());
  const issues = useLoad(() => api.issues.list({ limit: 50 }).catch(() => null));
  const addresses = useLoad(() => api.addresses.list());
  const orders = useLoad(() => api.orders.list({ limit: 1 }).catch(() => null));
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ userName: user.userName, phone: user.phone ?? "" });
  const [busy, run] = useAction();
  const w = wallet.data?.wallet; const s = sum.data?.summary;
  const hub = (zones.data?.zones ?? []).find((z) => z._id === zone);
  const open = (issues.data?.issues ?? []).filter((i) => ["open", "in_review"].includes(i.status)).length;
  const nFav = (favs.data?.restaurants.length ?? 0) + (favs.data?.products.length ?? 0);
  const places = addresses.data?.addresses ?? [];
  return (
    <AccountNav active="/account">
      <section className="card p-space-lg flex items-center gap-space-lg flex-wrap bg-gradient-to-r from-surface-container-lowest to-primary-fixed/30">
        <span className="size-28 rounded-full bg-primary text-on-primary flex items-center justify-center font-headline-xl text-[48px]">{user.userName.charAt(0).toUpperCase()}</span>
        <div className="flex-1 min-w-[260px] flex flex-col gap-space-xs">
          {edit ? (
            <form className="flex flex-col gap-space-sm" onSubmit={(e) => { e.preventDefault(); run(async () => { const d = await api.auth.updateMe(form); setUser(d.user); setEdit(false); notify(t("تم الحفظ", "Saved")); }); }}>
              <Field label={t("اسم المستخدم", "Username")} required minLength={3} value={form.userName} onChange={(e) => setForm({ ...form, userName: e.target.value })} dir="ltr" />
              <Field label={t("التليفون", "Phone")} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} dir="ltr" />
              <div className="flex gap-space-xs"><Button type="submit" busy={busy} size="md">{t("حفظ", "Save")}</Button><Button kind="tonal" size="md" onClick={() => setEdit(false)}>{t("إلغاء", "Cancel")}</Button></div>
            </form>
          ) : (<>
            <h1 className="hidden md:flex font-headline-xl text-headline-xl items-center gap-space-sm flex-wrap">{user.userName}<button type="button" onClick={() => setEdit(true)} className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-surface-container font-label-sm"><Icon name="edit" className="text-[14px]" />{t("تعديل", "Change")}</button></h1>
            <p className="flex items-center gap-space-sm flex-wrap text-on-surface-variant"><span className="flex items-center gap-1"><Icon name="mail" className="text-[18px]" /><bdi dir="ltr">{user.email}</bdi></span>{user.phone && <span className="flex items-center gap-1"><Icon name="call" className="text-[18px]" /><bdi dir="ltr">{user.phone}</bdi>{user.phoneVerified ? <Pill tone="solidOk" icon="verified_user">{t("موثق", "Verified")}</Pill> : <Link to="/account/verify-phone" className="text-primary font-label-lg underline">{t("وثّق", "Verify")}</Link>}</span>}</p>
            <p className="inline-flex self-start items-center gap-space-xs px-3 py-1 rounded-full bg-primary-fixed font-label-lg"><Icon name="military_tech" className="text-[18px]" />{t("عضو منذ", "Member since")} {new Date(user.createdAt).toLocaleDateString(locale, { month: "short", year: "numeric" })}{orders.data ? ` · ${orders.data.pagination.total} ${t("طلب", "orders")}` : ""}</p>
          </>)}
        </div>
        <div className="text-end"><p className="font-label-sm text-on-surface-variant uppercase">{t("منطقتي", "Preferred hub")}</p><p className="font-headline-lg text-headline-lg text-primary">{hub ? L(hub) : "—"}</p></div>
      </section>
      <div className="grid gap-space-md md:grid-cols-3">
        <Link to="/wallet" className="card p-space-lg flex flex-col gap-space-xs"><span className="flex justify-between"><span className="size-11 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name="account_balance_wallet" /></span><span className="font-label-sm text-on-surface-variant uppercase">{t("المحفظة", "Wallet")}</span></span><bdi className="font-headline-lg text-headline-lg">{w ? money(w.balance, true) : "—"}</bdi><span className="flex justify-between text-primary font-label-lg">{t("افتح الرصيد", "Open culinary balance")}<Icon name="arrow_forward" className="text-[18px] rtl:-scale-x-100" /></span></Link>
        <Link to="/wallet/history" className="card p-space-lg flex flex-col gap-space-xs"><span className="flex justify-between"><span className="size-11 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name="stars" /></span><span className="font-label-sm text-on-surface-variant uppercase">{t("النقاط", "Points")}</span></span><span className="font-headline-lg text-headline-lg">{w ? w.points : "—"} {t("نقطة", "pts")}</span><span className="text-on-surface-variant font-body-sm">{w ? `${t("قيمتها", "Worth")} ${money(w.pointsWorth, true)}` : ""}</span></Link>
        <Link to="/favourites" className="card p-space-lg flex flex-col gap-space-xs"><span className="flex justify-between"><span className="size-11 rounded-lg bg-surface-container flex items-center justify-center text-primary"><Icon name="favorite" /></span><span className="font-label-sm text-on-surface-variant uppercase">{t("المحفوظات", "Saved")}</span></span><span className="font-headline-lg text-headline-lg">{nFav} {t("محفوظ", "saved")}</span><span className="flex justify-between text-on-surface-variant font-body-sm"><span>{favs.data?.restaurants.length ?? 0} {t("مطاعم", "restaurants")}, {favs.data?.products.length ?? 0} {t("أكلات", "dishes")}</span><Icon name="arrow_forward" className="text-primary text-[18px] rtl:-scale-x-100" /></span></Link>
      </div>
      {s && <section className="rounded-2xl bg-surface-container p-space-lg flex items-center justify-between gap-space-md flex-wrap"><div className="flex items-center gap-space-md"><span className="size-14 rounded-full bg-primary-fixed text-primary flex items-center justify-center"><Icon name="local_fire_department" /></span><div><p className="font-label-sm text-on-surface-variant uppercase">{t("رحلة الاستمتاع", "Palate journey")} · {t(s.tier.nameAr, s.tier.name)}</p><p className="font-headline-lg text-headline-lg">{s.nextTier ? t(`باقي ${s.nextTier.pointsNeeded} نقطة لـ ${s.nextTier.nameAr}`, `${s.nextTier.pointsNeeded} pts until ${s.nextTier.name}`) : t("أعلى مستوى!", "Top tier reached!")}</p><p className="text-on-surface-variant">{t("اكسب نقاط مع كل طلب يتسلم.", "Earn points on every delivered order.")}</p></div></div><div className="card px-space-md py-space-sm text-center"><p className="font-headline-md">{s.pointsEarned}</p><p className="font-label-sm text-tertiary">{t("نقطة مكتسبة", "pts earned")}</p></div></section>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-space-md lg:grid-cols-2 lg:items-start">
        <section className="card p-space-lg flex flex-col gap-space-xs"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs mb-space-xs"><Icon name="tune" className="text-primary" />{t("التفضيلات والتوصيل", "Account Preferences & Delivery")}</h2>
          {[["/addresses", "location_on", t("عناويني", "Saved Addresses"), places.length ? `${places.length} ${t("عناوين", "locations")}: ${places.slice(0, 3).map((a) => a.title || a.label).join(", ")}` : t("أضف عنوان توصيل", "Add a delivery address")], ["/favourites", "bookmarks", t("المفضلة", "Favourites & Bookmarks"), `${favs.data?.restaurants.length ?? 0} ${t("مطاعم", "restaurants")}, ${favs.data?.products.length ?? 0} ${t("أكلات", "dishes")}`]].map(([to, icon, title, sub]) => <Link key={to} to={to} className="flex items-center gap-space-sm min-h-16 px-space-xs rounded-lg hover:bg-surface-container-low"><span className="size-11 rounded-lg bg-surface-container flex items-center justify-center"><Icon name={icon} /></span><span className="flex-1 min-w-0"><span className="block font-label-lg">{title}</span><span className="block font-body-sm text-on-surface-variant truncate">{sub}</span></span><Icon name="chevron_right" className="text-primary rtl:-scale-x-100" /></Link>)}
          <div className="flex items-center gap-space-sm min-h-16 px-space-xs rounded-lg bg-surface-container-low"><span className="size-11 rounded-lg bg-surface-container-lowest flex items-center justify-center"><Icon name="translate" /></span><span className="flex-1"><span className="block font-label-lg">{t("لغة التطبيق", "App Language")}</span><span className="block font-body-sm text-on-surface-variant">{lang === "ar" ? "العربية (English متاح)" : "English (العربية available)"}</span></span><div className="flex rounded-lg bg-surface-container p-1">{[["en", "EN"], ["ar", "عربي"]].map(([k, l]) => <button key={k} type="button" onClick={() => setLang(k)} className={cx("px-3 h-8 rounded-md font-label-sm", lang === k ? "bg-surface-container-lowest shadow-sm" : "text-on-surface-variant")}>{l}</button>)}</div></div>
          <div className="flex items-center gap-space-sm min-h-16 px-space-xs"><span className="size-11 rounded-lg bg-surface-container flex items-center justify-center"><Icon name="sms" /></span><span className="flex-1"><span className="block font-label-lg">{t("تحديثات الطلب بالرسائل", "Order updates by SMS")}</span><span className="block font-body-sm text-on-surface-variant">{user.phoneVerified ? t("تنبيهات التوصيل", "Live dispatch & courier alerts") : t("وثّق رقمك الأول", "Verify your phone first")}</span></span><Switch on={Boolean(user.smsNotifications)} disabled={!user.phoneVerified} onChange={(v) => run(async () => { const d = await api.auth.updateMe({ smsNotifications: v }); setUser(d.user); })} /></div></section>
        <section className="card p-space-lg flex flex-col gap-space-xs"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs mb-space-xs"><Icon name="shield" className="text-primary" />{t("الأمان والتواصل", "Security & Communications")}</h2>
          {[["/account/security", "fingerprint", t("الدخول والأمان", "Sign-in & Security"), `${t("باسورد", "Password")}${user.linkedAccounts?.length ? ` · ${user.linkedAccounts.map((p) => (p === "google" ? "Google" : "Apple ID")).join(", ")}` : ""}`], ["/notifications", "notifications_active", t("الإشعارات والتنبيهات", "Notifications & alerts"), t("كل التنبيهات", "Everything that happened")], ["/help", "support_agent", t("المساعدة وبلاغاتي", "Help & My Reports"), `${issues.data?.issues.length ?? 0} ${t("بلاغ", "reports filed")}, ${open} ${t("مفتوح", "open")}`], ["/account/delete", "person_remove", t("حذف الحساب", "Delete Account"), t("حذف نهائي للبيانات والطلبات", "Permanently remove data & orders"), true]].map(([to, icon, title, sub, danger]) => <Link key={to} to={to} className="flex items-center gap-space-sm min-h-16 px-space-xs rounded-lg hover:bg-surface-container-low"><span className={cx("size-11 rounded-lg flex items-center justify-center", danger ? "bg-primary-fixed text-error" : "bg-surface-container")}><Icon name={icon} /></span><span className="flex-1 min-w-0"><span className={cx("block font-label-lg", danger && "text-error")}>{title}</span><span className="block font-body-sm text-on-surface-variant truncate">{sub}</span></span><Icon name="chevron_right" className="text-primary rtl:-scale-x-100" /></Link>)}</section>
      </div>
      <button type="button" className="self-start card px-space-lg min-h-12 flex items-center gap-space-xs font-label-lg" onClick={async () => { await logout(); navigate("/sign-in"); }}><Icon name="logout" />{t("تسجيل الخروج", "Sign out")}</button>
    </AccountNav>
  );
}

/* ------------------------------------------------------------ C23 */
export function Security() {
  const { t, user, setUser, notify, adopt, date } = useApp();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ currentPassword: "", password: "", confirmPassword: "" });
  const [busy, run] = useAction();
  const sessions = useLoad(() => api.auth.sessions().catch(() => ({ sessions: [] })));
  const providers = useLoad(() => api.auth.socialProviders().catch(() => ({ google: false, apple: false })));
  const linked = user.linkedAccounts ?? [];
  const [err, setErr] = useState("");
  const gRef = (el) => { if (el && socialConfigured.google && !linked.includes("google")) renderGoogleButton(el, 160, (tok) => run(async () => { const d = await api.auth.linkSocial("google", tok); setUser(d.user ?? user); notify(t("اتربط", "Linked")); }), () => {}); };
  const sessionsList = sessions.data?.sessions ?? [];
  const dev = (d) => (/iPhone|iPad|Android/.test(d) ? "smartphone" : "laptop");
  const rules = [[f.password.length >= 8, t("٨ حروف على الأقل", "At least 8 characters")], [/\d/.test(f.password), t("رقم واحد على الأقل", "At least 1 number")], [/[^A-Za-z0-9]/.test(f.password), t("رمز واحد على الأقل", "At least 1 symbol (@, #, $, !)")]];
  const done = rules.filter(([ok]) => ok).length;
  const link = (provider) => run(async () => { setErr(""); try { const tok = provider === "apple" ? await appleToken() : null; if (!tok) return; const d = await api.auth.linkSocial(provider, tok); if (d.user) setUser(d.user); notify(t("اتربط", "Linked")); } catch (e) { setErr(e.message); } });
  const unlink = (provider) => run(async () => { try { const d = await api.auth.unlinkSocial(provider); if (d.user) setUser(d.user); else setUser({ ...user, linkedAccounts: linked.filter((p) => p !== provider) }); notify(t("اتفك الربط", "Unlinked")); } catch (e) { setErr(e.code === "LAST_SIGN_IN_METHOD" ? t("حط باسورد الأول — ده الطريقة الوحيدة اللي تدخل بيها", "Set a password first - this is the only way you can sign in") : e.message); } });
  return (
    <>
      <TopBar back="/account" title={t("الدخول والأمان", "Sign-in & Security")} end={null} quiet />
      <AccountNav active="/account/security">
        <header><p className="hidden md:flex items-center gap-1 text-primary font-label-sm uppercase"><Icon name="shield" className="text-[14px]" />{t("حماية الحساب وبيانات الدخول", "Account protection & credentials")}</p><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("الدخول والأمان", "Sign-in and Security")}</h1><p className="text-on-surface-variant">{t("إدارة الباسورد والحسابات المربوطة والأجهزة.", "Manage your password, connected profiles, and active sessions across devices.")}</p></header>
        <section className="card p-space-lg flex flex-col gap-space-md"><div className="flex items-center justify-between gap-space-sm flex-wrap"><div className="flex items-center gap-space-sm min-w-0"><span className="size-12 rounded-xl bg-primary-fixed text-primary flex items-center justify-center"><Icon name="key" /></span><div><p className="font-headline-md text-headline-md flex items-center gap-space-xs">{user.hasPassword ? t("كلمة المرور", "Password") : t("اعمل كلمة مرور", "Set a password")}{user.hasPassword && <Pill tone="solidOk">{t("محمي", "Protected")}</Pill>}</p></div></div><Button kind="tonal" size="md" iconEnd={open ? "expand_less" : "expand_more"} onClick={() => setOpen(!open)}>{user.hasPassword ? t("تغيير", "Change") : t("اعمل", "Set")}</Button></div>
          {open && <form className="flex flex-col gap-space-sm" onSubmit={(e) => { e.preventDefault(); run(async () => { const d = await api.auth.changePassword({ ...(user.hasPassword ? { currentPassword: f.currentPassword } : {}), password: f.password, confirmPassword: f.confirmPassword }); if (d.token) adopt(d); else if (d.user) setUser(d.user); setF({ currentPassword: "", password: "", confirmPassword: "" }); setOpen(false); notify(d.message); }); }}>
            {user.hasPassword && <Field label={t("كلمة المرور الحالية", "Current password")} type="password" required autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} />}
            <div className="grid gap-space-sm md:grid-cols-2"><Field label={t("كلمة المرور الجديدة", "New password")} type="password" required autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><Field label={t("تأكيد كلمة المرور", "Confirm new password")} type="password" required autoComplete="new-password" value={f.confirmPassword} onChange={(e) => setF({ ...f, confirmPassword: e.target.value })} /></div>
            <Requirements password={f.password} />
            <p className="flex items-center gap-space-xs rounded-lg bg-primary-fixed/40 p-space-sm font-body-sm"><Icon name="info" className="text-primary text-[18px]" />{t("تغيير كلمة المرور هيخرّجك من باقي الأجهزة.", "Changing your password will sign you out of all other active sessions.")}</p>
            <div className="flex justify-end gap-space-sm"><Button kind="tonal" size="md" onClick={() => setOpen(false)}>{t("إلغاء", "Cancel")}</Button><Button type="submit" size="md" busy={busy} icon="lock_reset" disabled={f.password !== f.confirmPassword || f.password.length < 8}>{t("حدّث كلمة المرور", "Update password")}</Button></div></form>}</section>
        <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex items-center justify-between"><div><h2 className="font-headline-lg text-headline-lg">{t("الحسابات المربوطة", "Connected Accounts")}</h2><p className="text-on-surface-variant">{t("دخول سريع وآمن بحسابات تانية.", "Fast, secure sign-in via third-party providers")}</p></div><Pill>{linked.length} {t("مربوط", "Linked")}</Pill></div>
          {err && <Banner tone="error">{err}</Banner>}
          {[["google", "Google", providers.data?.google], ["apple", "Apple ID", providers.data?.apple]].map(([p, name, on]) => <div key={p} className="rounded-xl bg-surface-container p-space-sm flex items-center gap-space-sm"><span className="size-11 rounded-lg bg-surface-container-lowest flex items-center justify-center font-bold">{p === "google" ? "G" : ""}</span><div className="flex-1"><p className="font-label-lg">{name}</p><p className="font-body-sm text-on-surface-variant">{linked.includes(p) ? user.email : on ? t("مش مربوط", "Not linked") : t("مش متفعل على السيرفر", "Not enabled on the server")}</p></div>
            {linked.includes(p) ? <Button kind="tonal" size="sm" busy={busy} onClick={() => unlink(p)}>{t("فك الربط", "Unlink")}</Button> : on && p === "apple" ? <Button kind="tonal" size="sm" busy={busy} onClick={() => link("apple")}>{t("اربط", "Link")}</Button> : on && p === "google" ? <span ref={gRef} /> : null}</div>)}
          <div className="rounded-xl bg-surface-container p-space-sm flex items-center gap-space-sm"><span className="size-11 rounded-lg bg-surface-container-lowest flex items-center justify-center"><Icon name="sms" /></span><div className="flex-1"><p className="font-label-lg flex items-center gap-space-xs">{t("دخول بالـ SMS", "SMS Login")}{user.phoneVerified && <Pill tone="solidOk">{t("مفعل", "Active")}</Pill>}</p><p className="font-body-sm text-on-surface-variant"><bdi dir="ltr">{user.phone || "—"}</bdi></p></div><Link to="/account/verify-phone" className={buttonClass("tonal", "sm")}>{user.phoneVerified ? t("إدارة الرقم", "Manage Number") : t("وثّق الرقم", "Verify number")}</Link></div>
          <div className="rounded-xl bg-surface-container p-space-sm flex items-center gap-space-sm"><span className="size-11 rounded-lg bg-surface-container-lowest flex items-center justify-center"><Icon name="mail" /></span><div className="flex-1"><p className="font-label-lg">{t("الإيميل", "Email")}</p><p className="font-body-sm text-on-surface-variant"><bdi dir="ltr">{user.email}</bdi></p></div><Link to="/account/change-email" className={buttonClass("tonal", "sm")}>{t("غيّر", "Change")}</Link></div>
          <p className="flex items-center gap-space-xs rounded-lg bg-surface-container p-space-sm font-body-sm"><Icon name="verified_user" className="text-tertiary text-[18px]" />{t("لازم تفضل طريقة دخول واحدة على الأقل.", "You must keep at least one sign-in method active.")}</p></section>
        <section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex items-center justify-between flex-wrap gap-space-sm"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs">{t("الأجهزة النشطة", "Active Sessions")}<Pill tone="solidOk">{sessionsList.length} {t("متصل", "online")}</Pill></h2><button type="button" className="text-primary font-label-lg flex items-center gap-1" onClick={() => run(async () => { await api.auth.logoutAll(); navigate("/sign-in"); })}><Icon name="logout" className="text-[18px]" />{t("اخرج من كل الأجهزة", "Sign out of all devices")}</button></div>
          {sessions.loading ? <div className="flex justify-center py-space-md text-primary"><Spinner className="size-6" /></div> : sessionsList.map((s) => <div key={s._id} className="rounded-xl bg-surface-container p-space-sm flex items-center gap-space-sm"><span className="size-11 rounded-lg bg-surface-container-lowest flex items-center justify-center"><Icon name={dev(s.device)} /></span><div className="flex-1 min-w-0"><p className="font-label-lg flex items-center gap-space-xs">{s.device}{s.current && <Pill tone="solidOk">{t("الحالي", "Current")}</Pill>}</p><p className="font-body-sm text-on-surface-variant">{s.current ? t("نشط دلوقتي", "Active now") : date(s.createdAt)}</p></div>{s.current ? <span className="px-3 py-1 rounded-lg bg-surface-container-lowest font-label-sm uppercase">{t("الجهاز ده", "This device")}</span> : <button type="button" aria-label={t("اخرج", "Sign out")} className="size-10 rounded-full flex items-center justify-center hover:bg-surface-container-high" onClick={() => run(async () => { await api.auth.revokeSession(s._id); sessions.reload(); })}><Icon name="cancel" /></button>}</div>)}</section>
        <section className="rounded-2xl bg-surface-container p-space-lg flex items-center gap-space-md flex-wrap"><span className="size-14 rounded-full bg-primary-fixed text-primary flex items-center justify-center"><Icon name="verified" /></span><div className="flex-1 min-w-[200px]"><p className="font-headline-md text-headline-md">{t("تقييم الأمان", "Security Rating")}: {user.hasPassword && (linked.length || user.phoneVerified) ? t("ممتاز", "Excellent") : user.hasPassword ? t("جيد", "Good") : t("محتاج تحسين", "Needs attention")}</p><p className="text-on-surface-variant">{user.hasPassword ? t("وثّق رقمك أو اربط حساب لتأمين أعلى.", "Verify your phone or link a provider for stronger protection.") : t("اعمل كلمة مرور لحسابك.", "Set a password to protect your account.")}</p></div></section>
        <p className="flex items-center justify-center gap-space-xs text-on-surface-variant font-body-sm"><Icon name="lock" className="text-[16px]" />{t("اتصال مشفّر بالكامل", "End-to-end encrypted connection")}</p>
      </AccountNav>
    </>
  );
}

/* ------------------------------------------------------------ C24 */
export function DeleteAccount() {
  const { t, user, money, notify, logout } = useApp();
  const wallet = useLoad(() => api.wallet.mine());
  const orders = useLoad(() => api.orders.list({ scope: "active", limit: 1 }).catch(() => null));
  const [word, setWord] = useState("");
  const [password, setPassword] = useState("");
  const [ok, setOk] = useState(false);
  const [busy, run] = useAction();
  const w = wallet.data?.wallet; const active = orders.data?.orders?.[0];
  const ready = ok && word === "DELETE" && (!user.hasPassword || password);
  return (
    <>
      <TopBar back="/account" title={t("حذف الحساب", "Delete Account")} end={null} quiet />
      <AccountNav active="/account/delete">
        {active && <Banner tone="warn" icon="local_shipping">{t(`طلب #${active.orderNumber} لسه شغال — استنى لحد ما يتسلم.`, `Order #${active.orderNumber} is still active — wait until it is delivered.`)}</Banner>}
        <section className="card p-space-lg flex items-center gap-space-lg flex-wrap"><span className="size-20 rounded-full bg-primary-fixed text-error flex items-center justify-center"><Icon name="heart_broken" className="text-[36px]" /></span><div className="flex-1 min-w-[240px]"><p className="font-label-sm uppercase text-primary">{t("إجراء حساس", "Critical account action")} · {t("حذف نهائي", "Permanent eradication")}</p><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("تحذف حسابك نهائياً؟", "Permanently delete your account?")}</h1><p className="text-on-surface-variant">{t("مش هينفع ترجع فيه. كل بياناتك وعناوينك ومكافآتك هتتمسح فوراً.", "This action cannot be undone. Your saved profile, addresses, rewards, and points will be erased immediately.")}</p></div></section>
        {w && <section className="rounded-2xl bg-surface-container p-space-lg flex flex-col gap-space-md"><div className="flex items-center justify-between"><h2 className="font-headline-lg text-headline-lg">{t("هتخسر رصيدك ومكافآتك", "You will forfeit your balance and rewards")}</h2><span className="px-2 py-0.5 rounded bg-primary-fixed text-error font-label-sm uppercase">{t("خسارة فورية", "Immediate forfeit")}</span></div>
          <div className="grid gap-space-sm md:grid-cols-2"><div className="card p-space-md"><p className="font-label-sm text-on-surface-variant">{t("رصيد المحفظة", "Paprika Wallet Credit")}</p><bdi className="font-headline-lg text-headline-lg text-primary">{money(w.balance, true)}</bdi><p className="font-body-sm text-on-surface-variant">{t("مش بيترد بعد الحذف", "Non-refundable after deletion")}</p></div><div className="card p-space-md"><p className="font-label-sm text-on-surface-variant">{t("نقاط الولاء", "Paprika Loyalty Points")}</p><p className="font-headline-lg text-headline-lg text-primary">{w.points} {t("نقطة", "pts")}</p><p className="font-body-sm text-on-surface-variant">{t("قيمتها", "Worth")} {money(w.pointsWorth, true)}</p></div></div>
          {w.balance > 0 && <p className="rounded-lg bg-surface-container-high p-space-sm"><Icon name="lightbulb" className="text-primary text-[18px]" /> <b className="text-primary">{t("نصيحة:", "Helpful tip:")}</b> {t(`استخدم ${money(w.balance, true)} في أي طلب قبل ما تحذف.`, `You can use your remaining ${money(w.balance, true)} on any meal before proceeding.`)}</p>}</section>}
        <section className="card p-space-lg flex flex-col gap-space-sm"><h2 className="font-headline-lg text-headline-lg flex items-center gap-space-xs"><Icon name="info" className="text-primary" />{t("إيه اللي هيحصل", "What happens next")}</h2><div className="grid gap-space-sm md:grid-cols-3">{[["delete_sweep", t("البيانات بتتمسح فوراً", "Data purged immediately"), t("بيانات الحساب والعناوين والمفضلة.", "Profile details, saved addresses and bookmarks are permanently erased.")], ["receipt_long", t("السجلات الضريبية بتفضل", "Statutory records"), t("الطلبات القديمة بتفضل من غير هوية لدفاتر المطاعم.", "Past orders stay in anonymised form for the restaurants' books.")], ["notifications_off", t("التواصل بيقف", "Communications stop"), t("البلاغات المفتوحة بتتقفل ومفيش رسايل بعد كده.", "Open reports are closed and all messages stop.")]].map(([i, h, p]) => <div key={h} className="rounded-xl bg-surface-container p-space-md flex flex-col gap-space-xs"><Icon name={i} className="text-primary" /><p className="font-label-lg">{h}</p><p className="font-body-sm text-on-surface-variant">{p}</p></div>)}</div></section>
        <section className="card p-space-lg flex flex-col gap-space-md"><div><h2 className="font-headline-lg text-headline-lg">{t("تأكيد الهوية والنية", "Verify identity & confirm intent")}</h2><p className="text-on-surface-variant font-body-sm">{t("اكتب DELETE وأدخل كلمة المرور.", "To prevent accidental deletion, type DELETE and enter your current credentials.")}</p></div>
          <div className="grid gap-space-sm md:grid-cols-2"><Field label={t("اكتب DELETE للتأكيد", "Type DELETE to confirm")} dir="ltr" value={word} onChange={(e) => setWord(e.target.value)} placeholder="DELETE" />{user.hasPassword && <Field label={t("كلمة المرور", "Account password")} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</div>
          <label className="rounded-xl bg-surface-container p-space-sm flex gap-space-sm items-start"><input type="checkbox" className="size-5 mt-0.5 accent-[var(--color-primary)]" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>{t(`فاهم إن رصيدي ${money(w?.balance ?? 0, true)} ونقاطي ${w?.points ?? 0} هيتمسحوا ومش هيرجعوا.`, `I understand that my ${money(w?.balance ?? 0, true)} wallet balance and ${w?.points ?? 0} loyalty points will be permanently forfeited and cannot be restored.`)}</span></label>
          <div className="flex justify-between gap-space-sm flex-wrap"><Link to="/account" className={buttonClass("tonal", "lg")}>{t("خلّي حسابي", "Keep my account")}</Link><Button size="lg" busy={busy} disabled={!ready} icon="delete_forever" className={!ready ? "" : "!bg-error"} onClick={() => run(async () => { await api.auth.deleteMe(user.hasPassword ? { password } : { confirmation: "DELETE" }); await logout().catch(() => {}); notify(t("اتحذف حسابك. مع السلامة", "Your account was deleted. Goodbye")); navigate("/sign-in"); })}>{t("احذف حسابي نهائياً", "Delete my account permanently")}</Button></div></section>
      </AccountNav>
    </>
  );
}

/* ------------------------------------------------------------ C29 */
export function ChangeEmail() {
  const { t, user, setUser, notify , locale } = useApp();
  const [step, setStep] = useState(1);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(null);
  const [left, setLeft] = useState(0);
  const [busy, run] = useAction();
  useEffect(() => { if (!left) return undefined; const i = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000); return () => clearInterval(i); }, [left > 0]);
  const request = () => run(async () => { const d = await api.auth.requestEmailChange({ newEmail, ...(user.hasPassword ? { password } : {}) }); setSent(d); setLeft(d.expiresInSeconds); setStep(2); });
  return (
    <>
      <TopBar back="/account/security" title={t("غيّر الإيميل", "Change Email")} end={null} quiet />
      <div className="page-container py-space-sm md:py-space-lg flex flex-col gap-space-md">
        <nav className="hidden md:flex items-center gap-space-xs font-body-sm text-on-surface-variant"><Link to="/account">{t("الحساب", "Account")}</Link>›<Link to="/account/security">{t("الدخول والأمان", "Sign-in & Security")}</Link>›<span className="text-on-surface">{t("غيّر الإيميل", "Change Email")}</span></nav>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-space-lg lg:grid-cols-[1fr_400px] lg:items-start">
          <div className="flex flex-col gap-space-md">
            <section className="card p-space-lg flex flex-col gap-space-md"><div className="flex items-start justify-between gap-space-sm flex-wrap"><div><p className="font-label-sm text-on-surface-variant uppercase">{t("خزنة المصادقة", "Authentication vault")}</p><h1 className="hidden md:block font-headline-xl text-headline-xl">{t("غيّر الإيميل", "Change Email")}</h1></div><span className="px-3 py-1 rounded-full bg-tertiary-fixed/60 text-on-tertiary-fixed-variant font-label-sm uppercase">{t("الحماية مفعلة", "Account protection active")}</span></div>
              <div className="rounded-xl bg-surface-container p-space-md flex items-center gap-space-sm">{[[1, t("إيميل جديد", "New Address")], [2, t("تأكيد", "Confirmation")]].map(([n, label], i) => <span key={n} className="contents">{i > 0 && <span className="flex-1 h-0.5 bg-surface-container-highest"><span className={cx("block h-full bg-tertiary", step > 1 ? "w-full" : "w-0")} /></span>}<span className="flex items-center gap-space-xs"><span className={cx("size-9 rounded-full flex items-center justify-center font-label-lg", step > n ? "bg-tertiary text-on-tertiary" : step === n ? "bg-primary text-on-primary" : "bg-surface-container-highest")}>{step > n ? <Icon name="check" className="text-[18px]" /> : n}</span><span><span className="block font-label-sm text-on-surface-variant">{t("خطوة", "Step")} {n}</span><span className="block font-label-lg">{label}</span></span></span></span>)}</div>
              {step === 1 ? (
                <form className="flex flex-col gap-space-sm" onSubmit={(e) => { e.preventDefault(); request(); }}><h2 className="font-headline-lg text-headline-lg">{t("اكتب الإيميل الجديد", "Enter your new email address")}</h2><Field label={t("الإيميل الجديد", "New email address")} type="email" required dir="ltr" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />{user.hasPassword && <Field label={t("كلمة المرور الحالية", "Current password")} type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}<Button type="submit" size="lg" busy={busy} iconEnd="arrow_forward">{t("ابعت كود التأكيد", "Send confirmation code")}</Button></form>
              ) : (
                <form className="flex flex-col gap-space-sm" onSubmit={(e) => { e.preventDefault(); run(async () => { const d = await api.auth.confirmEmailChange(code); setUser(d.user); notify(d.message); navigate("/account/security"); }); }}><h2 className="font-headline-lg text-headline-lg">{t("اكتب كود التأكيد", "Enter confirmation code")}</h2><p className="text-on-surface-variant">{t(`بعتنا كود من ٦ أرقام على ${sent?.sentTo}.`, `We sent a 6-digit confirmation code to ${sent?.sentTo}. Enter it below to transfer your account.`)}</p>
                  <CodeBoxes value={code} onChange={setCode} label={t("كود الأمان (٦ أرقام)", "Six-digit security token")} />
                  <div className="flex justify-between font-label-lg"><span className="text-primary flex items-center gap-1"><Icon name="schedule" className="text-[18px]" />{t("الكود بينتهي في", "Code expires in")} {String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}</span></div>
                  <div className="rounded-lg bg-surface-container p-space-sm flex items-center justify-between"><span>{t("مجاكش الكود؟", "Didn't receive code?")}</span><button type="button" className="text-primary font-label-lg" onClick={request}>{t("ابعت تاني", "Resend code")}</button></div>
                  <Button type="submit" size="lg" busy={busy} icon="verified_user" disabled={code.length !== 6}>{t("أكّد وحدّث الإيميل", "Verify Code & Update Email")}</Button><button type="button" className="font-label-lg" onClick={() => setStep(1)}>← {t("إلغاء والإبقاء على الإيميل الحالي", "Cancel and keep current email")}</button></form>)}
            </section>
            <section className="rounded-2xl bg-surface-container p-space-lg flex gap-space-md"><span className="size-12 rounded-lg bg-primary-fixed text-primary flex items-center justify-center shrink-0"><Icon name="devices" /></span><div><p className="font-headline-md text-headline-md">{t("خروج من باقي الأجهزة", "Active device revocation")}</p><p className="text-on-surface-variant">{t("تأكيد التغيير هيخرّجك من باقي الأجهزة. عناوينك ومحفظتك هيفضلوا زي ما هما.", "Confirming this change signs out all other active sessions. Your saved addresses and wallet balance remain intact.")}</p></div></section>
          </div>
          <aside className="flex flex-col gap-space-md"><section className="card p-space-lg flex flex-col gap-space-sm"><div className="flex justify-between"><p className="font-label-sm text-on-surface-variant uppercase">{t("ملف الحساب", "Account profile")}</p><Pill tone="solidOk">{t("نشط", "Active")}</Pill></div><div className="flex items-center gap-space-sm"><span className="size-14 rounded-full bg-primary-fixed text-primary flex items-center justify-center font-headline-md">{user.userName.slice(0, 2).toUpperCase()}</span><div><p className="font-headline-md text-headline-md">{user.userName}</p><p className="font-body-sm text-on-surface-variant">{t("عضو منذ", "Member since")} {new Date(user.createdAt).toLocaleDateString(locale, { month: "long", year: "numeric" })}</p></div></div><div className="rounded-lg bg-surface-container p-space-sm"><p className="font-label-sm text-on-surface-variant">{t("الإيميل الحالي", "Current primary email")}</p><bdi dir="ltr" className="font-label-lg">{user.email}</bdi></div>{sent && <div className="rounded-lg bg-primary-fixed/40 p-space-sm"><p className="font-label-sm text-primary">{t("الإيميل المطلوب", "Requested destination email")}</p><bdi dir="ltr" className="font-label-lg">{newEmail}</bdi></div>}</section></aside>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ A07 */
export function VerifyPhone() {
  const { t, user, setUser, notify } = useApp();
  const [phone, setPhone] = useState(user.phone ?? "");
  const [editing, setEditing] = useState(!user.phone);
  const [step, setStep] = useState(1);
  const [code, setCode] = useState("");
  const [meta, setMeta] = useState(null);
  const [left, setLeft] = useState(0);
  const [wait, setWait] = useState(0);
  const [limit, setLimit] = useState(false);
  const [busy, run] = useAction();
  useEffect(() => { const i = setInterval(() => { setLeft((v) => Math.max(0, v - 1)); setWait((v) => Math.max(0, v - 1)); }, 1000); return () => clearInterval(i); }, []);
  const send = () => run(async () => { try { setLimit(false); const d = await api.auth.sendPhoneCode(phone); setMeta(d); setLeft(d.expiresInSeconds); setWait(d.resendInSeconds); setStep(2); } catch (e) { if (e.status === 429) { setLimit(true); setWait(60); } else throw e; } });
  const mm = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return (
    <>
      <TopBar back="/account/security" title={t("توثيق الموبايل", "Verify phone")} end={null} quiet />
      <div className="max-w-[700px] mx-auto px-gutter py-space-lg">
        <section className="card overflow-hidden"><div className="h-1.5 bg-gradient-to-r from-primary via-primary-container to-tertiary" /><div className="p-space-lg flex flex-col gap-space-md">
          <div className="flex items-center justify-between"><h1 className="hidden md:flex font-headline-xl text-headline-xl items-center gap-space-xs"><Icon name="verified_user" className="text-primary" />{t("تأكيد الأمان", "Security Confirmation")}</h1><span className="px-2 py-1 rounded bg-surface-container font-label-sm uppercase">{t("خطوة", "Step")} {step} {t("من", "of")} 2</span></div>
          <div className="grid grid-cols-2 gap-space-xs"><span className="h-1.5 rounded-full bg-primary" /><span className={cx("h-1.5 rounded-full", step === 2 ? "bg-primary" : "bg-surface-container-highest")} /></div>
          <div className="rounded-xl bg-surface-container p-space-md flex gap-space-sm"><span className="size-12 rounded-lg bg-surface-container-highest text-primary flex items-center justify-center shrink-0"><Icon name="two_wheeler" /></span><div><p className="font-label-lg">{t("توثيق بروتوكول التوصيل", "Dispatch protocol verification")}</p><p className="text-on-surface-variant font-body-sm">{t("توثيق الموبايل مطلوب للدفع عند الاستلام وتواصل المندوب.", "Phone verification is required for Cash on Delivery and real-time courier dispatch.")}</p></div></div>
          <div className="rounded-xl bg-surface-container p-space-md flex flex-col gap-space-xs"><div className="flex justify-between"><p className="font-label-sm uppercase">{t("رقم الحساب", "Account phone")}</p><Pill tone="solidOk" icon="lock">{t("محمي", "Protected")}</Pill></div>
            <div className="flex items-center gap-space-sm">{editing ? <input dir="ltr" className="flex-1 h-11 rounded-lg bg-surface-container-lowest px-3 outline-none" inputMode="tel" placeholder="+20 10 0000 0000" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={step === 2} /> : <bdi dir="ltr" className="flex-1 font-headline-md text-headline-md">{phone}</bdi>}{step === 1 && <button type="button" className="text-primary font-label-lg underline" onClick={() => setEditing(!editing)}>{t("غيّر", "Change")}</button>}</div></div>
          {step === 1 ? <Button size="lg" busy={busy} disabled={phone.trim().length < 8 || wait > 0} iconEnd="arrow_forward" onClick={send}>{wait > 0 ? `${t("ابعت كود", "Send code")} (${wait}s)` : t("ابعت كود SMS", "Send SMS code")}</Button> : (
            <form className="flex flex-col gap-space-md" onSubmit={(e) => { e.preventDefault(); run(async () => { const d = await api.auth.verifyPhone({ phone, code }); setUser(d.user); notify(d.message); navigate("/account"); }); }}>
              <div className="flex items-center justify-between"><h2 className="font-headline-lg text-headline-lg">{t("اكتب الكود (٦ أرقام)", "Enter 6-digit passcode")}</h2><span className="px-2 py-1 rounded bg-surface-container font-label-sm">{t("٥ محاولات/ساعة", "Max 5 attempts/hr")}</span></div><p className="text-on-surface-variant">{t("اتبعت SMS على", "Sent via SMS to")} <bdi dir="ltr" className="font-label-lg">{meta?.phone}</bdi></p>
              <CodeBoxes value={code} onChange={setCode} label={t("كود الأمان", "Passcode")} />
              <div className="flex justify-between font-label-lg"><span className="flex items-center gap-1"><Icon name="schedule" className="text-[18px]" />{t("الكود بينتهي في", "Code expires in")} <b>{mm(left)}</b></span><button type="button" disabled={wait > 0} className="text-primary disabled:opacity-60 flex items-center gap-1" onClick={send}><Icon name="history" className="text-[18px]" />{wait > 0 ? `${t("ابعت تاني بعد", "Resend SMS in")} ${wait}s` : t("ابعت تاني", "Resend SMS")}</button></div>
              {limit && <div className="rounded-xl bg-error-container text-on-error-container p-space-md flex gap-space-sm"><Icon name="error" /><div><p className="font-label-lg">{t("وصلت للحد المسموح (429)", "Rate limit reached (429)")}</p><p className="font-body-sm">{t("استنى شوية قبل ما تطلب كود جديد.", "Please wait before requesting another SMS token.")}</p></div></div>}
              <Button type="submit" size="lg" busy={busy} iconEnd="arrow_forward" disabled={code.length !== 6}>{t("وثّق الرقم", "Verify phone number")}</Button></form>)}
          <div className="flex justify-between font-label-lg"><Link to="/help" className="flex items-center gap-1"><Icon name="help" className="text-[18px]" />{t("محتاج مساعدة؟", "Need assistance with OTP?")}</Link><span className="flex items-center gap-1"><Icon name="shield" className="text-[18px]" />{t("سياسة الأمان", "Security Policy")}</span></div></div></section>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ A10 */
export function JoinTeam() {
  const { t, L, user, date, setUser, logout } = useApp();
  const { search, path } = useLocation();
  const token = new URLSearchParams(search).get("token") ?? "";
  const load = useLoad(() => api.team.preview(token), [token]);
  const [ok, setOk] = useState(false);
  const [busy, run] = useAction();
  return (
    <div className="max-w-[760px] mx-auto px-gutter py-space-lg">
      <State load={load}>
        {({ invitation: inv }) => { const owner = inv.kind === "owner"; const customer = user?.role === "customer"; const hours = Math.max(0, Math.round((new Date(inv.expiresAt) - Date.now()) / 36e5)); return (
          <section className="card overflow-hidden"><div className="h-1.5 bg-gradient-to-r from-primary to-primary-container" /><div className="p-space-xl flex flex-col items-center gap-space-md text-center">
            <span className="size-24 rounded-xl bg-surface-container overflow-hidden flex items-center justify-center">{inv.restaurant.logo ? <img src={inv.restaurant.logo} alt="" className="size-full object-cover" /> : <Icon name="restaurant" className="text-[36px] text-primary" />}</span>
            <div className="flex gap-space-xs flex-wrap justify-center"><span className="px-3 py-1 rounded-full bg-tertiary text-on-tertiary font-label-sm uppercase">{owner ? t("الدور: مالك المطعم", "Role: Restaurant owner") : t("الدور: فريق المطعم", "Role: Restaurant staff")}</span></div>
            <h1 className="hidden md:block font-headline-xl text-headline-xl">{t("انضم إلى", "Join")} {L(inv.restaurant)}</h1>
            <p className="text-on-surface-variant">{t(`اتدعيت تنضم لفريق ${L(inv.restaurant)} على Paprika.`, `You have been invited to join the team of ${L(inv.restaurant)} on Paprika.`)}</p>
            <div className="w-full rounded-2xl bg-surface-container p-space-md flex flex-col gap-space-sm text-start"><div className="card p-space-sm flex items-center gap-space-sm"><span className="size-10 rounded-full bg-surface-container flex items-center justify-center"><Icon name="alternate_email" /></span><div className="flex-1"><p className="font-label-sm text-on-surface-variant uppercase">{t("الحساب المدعو", "Invited account")}</p><bdi dir="ltr" className="font-label-lg">{inv.email}</bdi></div>{user && <Pill tone="solidOk" icon="check_circle">{t("الجلسة مطابقة", "Session matched")}</Pill>}</div>
              <div className="card p-space-sm flex items-center gap-space-sm"><span className="size-10 rounded-lg bg-primary-fixed text-primary flex items-center justify-center"><Icon name="schedule" /></span><div><p className="font-label-sm text-on-surface-variant uppercase">{t("انتهاء الدعوة", "Invitation expiry")}</p><p className={cx("font-label-lg", inv.expired ? "text-error" : "text-primary")}>{inv.expired ? t("انتهت", "Expired") : `${hours}h ${t("متبقية", "remaining")}`}</p><p className="font-body-sm text-on-surface-variant">{date(inv.expiresAt)}</p></div></div>
              <div className="card p-space-sm"><p className="font-label-sm text-on-surface-variant uppercase mb-space-xs">{t("الصلاحيات", "Operational permissions granted")}</p><div className="grid grid-cols-2 gap-space-xs">{[["receipt_long", t("طابور الطلبات", "Live order queue")], ["skillet", t("قبول الطلبات", "Kitchen acceptance")], ["inventory_2", t("إتاحة الأصناف", "Dish availability toggles")], ["two_wheeler", t("التسليم للمندوب", "Driver handoff")]].map(([i, l]) => <span key={l} className="flex items-center gap-space-xs"><Icon name={i} className="text-primary text-[18px]" />{l}</span>)}</div></div></div>
            {!user ? <div className="flex flex-col gap-space-sm w-full"><p className="text-on-surface-variant">{t("سجل دخول بنفس الإيميل المدعو لقبول الدعوة.", "Sign in with the invited email to accept.")}</p><Link to={`/sign-in?next=${encodeURIComponent(path + search)}`} className={buttonClass("primary", "lg", "w-full")}>{t("تسجيل الدخول", "Sign in")}</Link><Link to="/sign-up" className={buttonClass("tonal", "lg", "w-full")}>{t("إنشاء حساب", "Create account")}</Link></div> : (<>
              {customer && <div className="w-full rounded-2xl bg-surface-container p-space-md text-start flex flex-col gap-space-sm"><p className="font-label-lg flex items-center gap-space-xs"><Icon name="swap_horiz" className="text-primary" />{t("لازم تحويل الحساب", "Account switch required")}</p><p className="text-on-surface-variant font-body-sm">{t("قبول الدعوة هيحوّل حسابك لحساب مطعم. حسابات المطاعم مش بتطلب أكل.", "Accepting transitions your profile into a Restaurant Operator account. Restaurant accounts cannot place delivery orders.")}</p><label className="card p-space-sm flex gap-space-sm items-start"><input type="checkbox" className="size-5 accent-[var(--color-primary)]" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>{t("فاهم إن حسابي هيتحول لإدارة المطعم.", "I understand my account will transition to restaurant operations.")}</span></label></div>}
              <div className="flex gap-space-sm w-full flex-wrap"><Button className="flex-1 min-w-[240px]" size="lg" busy={busy} disabled={inv.expired || (customer && !ok)} icon="how_to_reg" onClick={() => run(async () => { const d = await api.team.accept({ token, ...(customer ? { switchAccount: true } : {}) }); setUser(d.user); navigate("/vendor"); })}>{customer ? t("حوّل الحساب واقبل", "Switch Account & Accept Invitation") : t("اقبل الدعوة", "Accept invitation")}</Button><Link to="/" className={buttonClass("tonal", "lg")}><Icon name="close" className="text-[18px]" />{t("رفض", "Decline")}</Link></div>
              <p className="font-body-sm text-on-surface-variant">{t("داخل بحساب", "Logged in as")} <b>{user.userName}</b> · <button type="button" className="text-primary underline" onClick={async () => { await logout(); navigate(`/sign-in?next=${encodeURIComponent(path + search)}`); }}>{t("مش حسابك؟ ادخل بإيميل تاني", "Not your account? Sign in with a different email")}</button></p></>)}
          </div></section>); }}
      </State>
    </div>
  );
}
