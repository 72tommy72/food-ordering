import { useState } from "react";
import * as api from "../../api/index.js";
import { useApp } from "../../state/app.jsx";
import { navigate, useLocation } from "../../router.js";
import { homeFor } from "../../App.jsx";
import { Banner, Button, Field, Icon, Link, Segment, buttonClass, cx } from "../../components/ui.jsx";
import { LangToggle, Logo, TopBar } from "../../components/Shell.jsx";
import { useDesktop } from "../../state/useDesktop.js";
import { ActivatedDesktop, ForgotDesktop, SignInDesktop, SignUpDesktop } from "./desktop.jsx";
import DemoAccounts from "./demoAccounts.jsx";

function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (name, value) => setValues((v) => ({ ...v, [name]: value }));
  const bind = (name) => ({ name, value: values[name], onChange: (e) => set(name, e.target.value), error: error?.fields?.[name] });
  const submit = (action) => async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try { await action(values); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return { values, set, bind, submit, error, busy };
}
const FormError = ({ error }) => (error ? <Banner tone="error">{error.message}</Banner> : null);

const Page = ({ children }) => (
  <>
    <TopBar back="/" title={<Logo />} end={<LangToggle />} />
    <div className="max-w-[440px] mx-auto px-margin py-space-lg flex flex-col gap-space-lg md:card md:max-w-[520px] md:my-space-xl md:p-space-xl">{children}</div>
  </>
);
const Heading = ({ title, text, eyebrow, icon }) => (
  <section className="flex flex-col gap-space-2xs">
    {icon && <span className="size-11 rounded-xl bg-primary-fixed flex items-center justify-center mb-space-xs"><Icon name={icon} className="text-primary text-[22px]" /></span>}
    {eyebrow && <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-primary uppercase tracking-wider"><span className="size-2 rounded-full bg-primary" />{eyebrow}</span>}
    <h1 className="font-headline-lg text-headline-lg">{title}</h1>
    {text && <p className="text-on-surface-variant">{text}</p>}
  </section>
);

export function SignIn() {
  const { t, login } = useApp();
  const { query } = useLocation();
  const form = useForm({ email: "", password: "" });
  const desktop = useDesktop();
  const go = (user) => {
    const next = query.get("next");
    // مسار داخلي فقط
    navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : homeFor(user.role), { replace: true });
  };
  if (desktop) return <SignInDesktop form={form} next={go} login={async (values) => go(await login(values))} />;
  return (
    <Page>
      {form.error?.code === "ACCOUNT_NOT_ACTIVATED" && <Banner tone="info">{t("فعل حسابك الأول من الرابط اللي اتبعت على بريدك", "Activate your account first from the email we sent")}</Banner>}
      <section className="flex flex-col gap-space-2xs">
        <h1 className="flex items-end gap-1.5 font-headline-lg text-headline-lg">{t("أهلاً بيك تاني", "Welcome back")}<span className="size-2 mb-2 rounded-full bg-primary" /></h1>
        <p className="text-on-surface-variant">{t("سجل دخولك بالإيميل وكلمة السر علشان تتابع طلباتك.", "Sign in with your email and password to track orders.")}</p>
      </section>
      <form className="flex flex-col gap-space-md" onSubmit={form.submit(async (values) => {
        const user = await login(values);
        const next = query.get("next");
        // مسار داخلي فقط
        navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : homeFor(user.role), { replace: true });
      })}>
        <Field label={t("البريد الإلكتروني", "Email address")} iconEnd="mail" type="email" required autoComplete="email" placeholder="name@example.com" dir="ltr" {...form.bind("email")} />
        <Field label={t("كلمة السر", "Password")} type="password" required autoComplete="current-password" placeholder="••••••••" dir="ltr" {...form.bind("password")}
          action={<Link to="/forgot-password" className="font-label-sm text-label-sm text-primary">{t("نسيت كلمة السر؟", "Forgot password?")}</Link>} />
        <FormError error={form.error} />
        <Button type="submit" busy={form.busy} iconEnd="arrow_forward">{t("دخول", "Sign in")}</Button>
      </form>
      <DemoAccounts login={async (values) => { const user = await login(values); go(user); }} />
      <p className="text-center text-on-surface-variant">
        {t("أول مرة هنا؟", "New here?")} <Link to="/sign-up" className="font-label-md text-label-md text-primary underline underline-offset-4">{t("إنشاء حساب", "Create an account")}</Link>
      </p>
    </Page>
  );
}

export function Requirements({ password }) {
  const { t } = useApp();
  const rules = [
    [password.length >= 8 && password.length <= 64, t("من 8 لـ 64 حرف", "8–64 characters")],
    [/[a-z]/.test(password), t("حرف صغير", "Lowercase letter")],
    [/[A-Z]/.test(password), t("حرف كبير", "Uppercase letter")],
    [/[0-9]/.test(password), t("رقم", "Number / digit")],
  ];
  return (
    <div className="rounded-xl bg-surface-container-low p-space-sm grid grid-cols-2 gap-space-xs">
      {rules.map(([ok, label]) => (
        <span key={label} className={cx("flex items-center gap-1.5 font-body-sm text-body-sm", ok ? "text-tertiary" : "text-on-surface-variant")}>
          <Icon name={ok ? "check_circle" : "radio_button_unchecked"} fill={ok} className="text-[16px]" />{label}
        </span>
      ))}
    </div>
  );
}

export function SignUp() {
  const { t, lang, setLang } = useApp();
  const ref = new URLSearchParams(window.location.search).get("ref") ?? "";
  const form = useForm({ userName: "", email: "", password: "", confirmPassword: "", referralCode: ref.toUpperCase() });
  const [done, setDone] = useState(null);
  const [invite, setInvite] = useState(Boolean(ref));
  const desktop = useDesktop();
  const register = async ({ referralCode, ...values }) => {
    await api.auth.register({ ...values, language: lang, ...(referralCode ? { referralCode } : {}) });
    setDone(values.email);
  };
  if (desktop) return <SignUpDesktop form={form} register={register} done={done} reset={() => setDone(null)} />;
  if (done) {
    return (
      <Page>
        <div className="flex flex-col items-center text-center gap-space-md">
          <div className="size-28 rounded-full bg-surface-container flex items-center justify-center">
            <div className="size-16 rounded-full bg-surface-container-lowest shadow-sm flex items-center justify-center"><Icon name="mark_email_unread" className="text-primary text-[32px]" /></div>
          </div>
          <h1 className="font-headline-lg text-headline-lg">{t("راجع بريدك", "Check your email")}</h1>
          <p className="text-on-surface-variant">{t("بعتنا رابط تفعيل على", "We sent an activation link to")} <bdi className="font-label-lg text-label-lg text-on-surface">{done}</bdi></p>
          <a href="mailto:" className={buttonClass("secondary", "lg", "w-full")}><Icon name="mail" className="text-primary" />{t("افتح البريد", "Open mail app")}</a>
          <Link to="/sign-in" className={buttonClass("primary", "lg", "w-full")}>{t("تسجيل الدخول", "Sign in")}</Link>
        </div>
      </Page>
    );
  }
  return (
    <Page>
      <Heading eyebrow={t("أهلاً بيك", "Welcome foodie")} title={t("حساب جديد", "Create account")} text={t("انضم لـ Paprika واطلب من أحسن المطاعم.", "Join Paprika to order from top kitchens.")} />
      <form className="flex flex-col gap-space-md" onSubmit={form.submit(async ({ referralCode, ...values }) => {
        await api.auth.register({ ...values, language: lang, ...(referralCode ? { referralCode } : {}) });
        setDone(values.email);
      })}>
        <Field label={t("اسم المستخدم (حروف إنجليزي وأرقام)", "User name (letters and digits)")} icon="badge" required minLength={3} maxLength={20} pattern="[A-Za-z0-9]+" dir="ltr" {...form.bind("userName")} />
        <Field label={t("البريد الإلكتروني", "Email address")} icon="mail" type="email" required placeholder="name@example.com" dir="ltr" {...form.bind("email")} />
        <Field label={t("كلمة السر", "Password")} type="password" required minLength={8} dir="ltr" {...form.bind("password")} />
        <Requirements password={form.values.password} />
        <Field label={t("تأكيد كلمة السر", "Confirm password")} type="password" required dir="ltr" {...form.bind("confirmPassword")} />
        <div className="flex flex-col gap-space-2xs">
          <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{t("لغة التطبيق", "App language")}</span>
          <Segment value={lang} onChange={setLang} options={[{ value: "en", label: "English" }, { value: "ar", label: "العربية" }]} />
        </div>
        <div className="rounded-xl bg-surface-container-low p-space-sm flex flex-col gap-space-sm">
          <button type="button" className="flex items-center gap-space-xs min-h-8" aria-expanded={invite} onClick={() => setInvite(!invite)}>
            <Icon name="redeem" className="text-primary" /><span className="flex-1 text-start font-label-lg text-label-lg">{t("معاك كود دعوة؟", "Have an invitation code?")}</span><Icon name={invite ? "expand_less" : "expand_more"} />
          </button>
          {invite && <Field label={t("كود الدعوة", "Invitation code")} dir="ltr" {...form.bind("referralCode")} />}
        </div>
        <FormError error={form.error} />
        <Button type="submit" busy={form.busy} iconEnd="arrow_forward">{t("إنشاء الحساب", "Create account")}</Button>
      </form>
      <p className="text-center text-on-surface-variant">{t("عندك حساب؟", "Already have an account?")} <Link to="/sign-in" className="font-label-md text-label-md text-primary underline underline-offset-4">{t("دخول", "Sign in")}</Link></p>
    </Page>
  );
}

export function CodeBoxes({ value, onChange, label }) {
  return (
    <label className="flex flex-col gap-space-xs">
      <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{label}</span>
      <span className="relative block" dir="ltr">
        <span className="grid grid-cols-6 gap-space-xs" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={cx("h-14 rounded-lg flex items-center justify-center font-headline-md text-headline-md", value[i] ? "bg-surface-container-high" : "bg-surface-container-lowest shadow-sm", i === value.length && "ring-2 ring-primary")}>{value[i] ?? ""}</span>
          ))}
        </span>
        <input className="absolute inset-0 w-full opacity-0" inputMode="numeric" autoComplete="one-time-code" required pattern="\d{6}" maxLength={6} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
      </span>
    </label>
  );
}

export function ForgotPassword() {
  const { t, notify } = useApp();
  const [step, setStep] = useState(1);
  const form = useForm({ email: "", forgetCode: "", password: "", confirmPassword: "" });
  const desktop = useDesktop();
  const send = async (v) => {
    if (step === 1) {
      const data = await api.auth.forgot(v.email);
      notify(data.message);
      setStep(2);
    } else {
      const data = await api.auth.reset(v);
      notify(data.message);
      navigate("/sign-in");
    }
  };
  if (desktop) return <ForgotDesktop {...{ step, setStep, form, send, CodeBoxes }} resend={() => api.auth.forgot(form.values.email).then((d) => notify(d.message)).catch(() => {})} />;
  return (
    <Page>
      <Heading icon={step === 1 ? "key" : "lock_reset"} title={step === 1 ? t("استرجاع كلمة السر", "Reset your password") : t("كلمة سر جديدة", "Create new password")}
        text={step === 1 ? t("اكتب إيميلك وهنبعتلك كود من 6 أرقام.", "Enter your email and we'll send you a 6-digit code.") : t("اكتب الكود اللي وصلك واختار كلمة سر جديدة.", "Enter the 6-digit code, then choose a new password.")} />
      <form className="card p-space-md flex flex-col gap-space-md" onSubmit={form.submit(async (v) => {
        if (step === 1) {
          const data = await api.auth.forgot(v.email);
          notify(data.message);
          setStep(2);
        } else {
          const data = await api.auth.reset(v);
          notify(data.message);
          navigate("/sign-in");
        }
      })}>
        {step === 1 ? (
          <Field label={t("البريد الإلكتروني", "Email address")} icon="mail" type="email" required dir="ltr" {...form.bind("email")} />
        ) : (
          <>
            <div className="flex items-center gap-space-xs rounded-lg bg-surface-container-low p-space-sm"><Icon name="mail" className="text-primary" /><bdi className="flex-1 truncate">{form.values.email}</bdi><Button kind="tertiary" size="sm" onClick={() => setStep(1)}>{t("تغيير", "Change")}</Button></div>
            <CodeBoxes label={t("كود التحقق", "Verification code")} value={form.values.forgetCode} onChange={(v) => form.set("forgetCode", v)} />
            <Field label={t("كلمة السر الجديدة", "New password")} type="password" required minLength={8} dir="ltr" {...form.bind("password")} />
            <Requirements password={form.values.password} />
            <Field label={t("تأكيد كلمة السر", "Confirm password")} type="password" required dir="ltr" {...form.bind("confirmPassword")} />
          </>
        )}
        <FormError error={form.error} />
        <Button type="submit" busy={form.busy} iconEnd="arrow_forward">{step === 1 ? t("ابعت الكود", "Send reset code") : t("غير كلمة السر", "Set new password")}</Button>
      </form>
      <p className="text-center text-on-surface-variant">{t("افتكرت كلمة السر؟", "Remember your password?")} <Link to="/sign-in" className="font-label-md text-label-md text-primary">{t("دخول", "Sign in")}</Link></p>
    </Page>
  );
}

export function Activated() {
  const { t } = useApp();
  const ok = useLocation().query.get("status") === "success";
  if (useDesktop()) return <ActivatedDesktop ok={ok} />;
  return (
    <Page>
      <div className="flex flex-col items-center text-center gap-space-md pt-space-xl">
        <div className={cx("size-24 rounded-full flex items-center justify-center shadow-md", ok ? "bg-tertiary text-on-tertiary" : "bg-error-container text-error")}><Icon name={ok ? "check_circle" : "link_off"} className="text-[48px]" /></div>
        <h1 className="font-headline-lg text-headline-lg">{ok ? t("تم تفعيل الحساب", "Account activated") : t("رابط التفعيل غير صالح", "Invalid activation link")}</h1>
        <Link to="/sign-in" className={buttonClass("primary", "lg", "w-full")}>{t("تسجيل الدخول", "Sign in")}</Link>
      </div>
    </Page>
  );
}
