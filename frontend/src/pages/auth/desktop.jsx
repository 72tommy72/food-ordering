/* A02-A06 Auth - Desktop (شاشة مقسومة نصين) */
import { useEffect, useRef, useState } from "react";
import * as api from "../../api/index.js";
import DemoAccounts from "./demoAccounts.jsx";
import { useApp } from "../../state/app.jsx";
import { useLoad } from "../../state/useLoad.js";
import { Banner, Icon, Img, Link, cx } from "../../components/ui.jsx";
import { LangToggle } from "../../components/Shell.jsx";
import { AUTH_ART } from "../../components/authArt.js";
import { appleToken, renderGoogleButton, socialConfigured } from "../../components/social.js";

const PILL = "inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-surface/90 backdrop-blur-md shadow-sm";

export function ArtPanel({ art, badge, tag, title, text, right, stats }) {
  const { t } = useApp();
  const { data } = useLoad(() => (stats ? api.catalog.publicStats() : Promise.resolve(null)), [stats]);
  const cells = data ? [
    [data.kitchens > 0 && `${data.kitchens}`, t("مطبخ", "Kitchens")],
    [data.avgCourierMinutes && `${data.avgCourierMinutes}m`, t("متوسط التوصيل", "Avg courier run")],
    [data.dinerRating && data.dinerRating.toFixed(2), t("تقييم الزبائن", "Diner rating")],
  ].filter(([v]) => v) : [];
  return (
    <div className="relative w-5/12 xl:w-1/2 h-full flex flex-col justify-between p-14 overflow-hidden bg-inverse-surface text-on-primary">
      <Img src={AUTH_ART[art]} alt="" loading="eager" className="absolute inset-0 size-full object-cover scale-105" />
      <div className="absolute inset-0 bg-gradient-to-t from-inverse-surface via-inverse-surface/40 to-transparent" />
      <div className="absolute inset-0 bg-primary/10 mix-blend-multiply" />
      <div className="relative z-10 flex items-center justify-between gap-space-sm">
        <Link to="/" className={PILL}>
          <span className="size-2.5 rounded-full bg-primary animate-pulse" />
          <span className="font-headline-md text-headline-md tracking-tight text-primary">PAPRIKA</span>
          {badge && <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant/80 ms-1">{badge}</span>}
        </Link>
        {right}
      </div>
      <div className="relative z-10 max-w-lg mt-auto pt-16 flex flex-col gap-space-sm">
        {tag && <span className="w-fit px-3 py-1 rounded bg-secondary-container/90 text-on-secondary-container font-label-sm text-label-sm uppercase tracking-widest">{tag}</span>}
        <h1 className="font-headline-xl text-headline-xl text-surface-bright leading-tight">{title}</h1>
        {text && <p className="font-body-md text-body-md text-surface-container-high/90 max-w-md">{text}</p>}
        {cells.length > 0 && <div className="mt-space-sm flex gap-space-lg">{cells.map(([v, l]) => <div key={l} className="flex flex-col"><bdi className="font-headline-lg text-headline-lg text-surface-bright">{v}</bdi><span className="font-label-sm text-label-sm uppercase tracking-wider text-surface-container-high/80">{l}</span></div>)}</div>}
      </div>
    </div>
  );
}

export function Split({ art, children }) {
  return (
    <div className="h-full w-full flex bg-surface overflow-hidden">
      {art}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <div className="shrink-0 flex justify-end p-space-md"><LangToggle /></div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-16 xl:px-20">
          <div className="h-full flex flex-col">
            <div className="my-auto w-full max-w-[460px] mx-auto flex flex-col">{children}</div>
            {/* مسافة سفلية بتتصغر لصفر لو المحتوى أطول من الشاشة، علشان الكارت يفضل في نص الشاشة */}
            <div aria-hidden="true" className="h-16 shrink" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function DField({ label, icon, error, action, hint, children, className, ...props }) {
  const { t } = useApp();
  const [shown, setShown] = useState(false);
  const password = props.type === "password";
  return (
    <label className={cx("flex flex-col gap-1.5 text-start min-w-0", className)}>
      <span className="flex items-center justify-between gap-2">
        <span className="font-label-md text-label-md text-on-surface-variant">{label}</span>
        {action}
      </span>
      <span className="relative flex items-center">
        {icon && <span className="absolute start-3.5 flex pointer-events-none"><Icon name={icon} className="text-[20px] text-on-surface-variant/60" /></span>}
        <input {...props} type={password && shown ? "text" : props.type}
          className={cx("w-full h-11 rounded-lg bg-surface-container-lowest text-on-surface font-body-md text-body-md shadow-sm outline-none focus:ring-2 focus:ring-primary/30 transition-all", icon ? "ps-10" : "ps-4", password ? "pe-11" : "pe-4", error && "ring-1 ring-error")} />
        {password && (
          <button type="button" className="absolute end-3 flex text-on-surface-variant/70 hover:text-on-surface p-1" aria-label={t("إظهار كلمة السر", "Show password")} onClick={(e) => { e.preventDefault(); setShown(!shown); }}>
            <Icon name={shown ? "visibility_off" : "visibility"} className="text-[19px]" />
          </button>
        )}
      </span>
      {error ? <span className="font-body-sm text-body-sm text-error">{error}</span> : hint}
    </label>
  );
}

export const Submit = ({ busy, children, disabled, icon = "arrow_forward" }) => (
  <button type="submit" disabled={busy || disabled} className="w-full h-[52px] rounded-lg bg-primary hover:bg-surface-tint active:scale-[0.99] disabled:opacity-60 text-on-primary font-headline-md text-headline-md flex items-center justify-center gap-2 shadow-sm transition-all duration-150 mt-2">
    {busy ? <span className="inline-block size-5 animate-spin rounded-full border-2 border-current border-e-transparent" /> : <><span>{children}</span><Icon name={icon} className="text-[20px] rtl:-scale-x-100" /></>}
  </button>
);

export const AlertBox = ({ tone = "error", icon, children, onClose }) => (
  <div role="alert" className={cx("mb-5 p-3.5 rounded-lg flex items-start gap-2.5", tone === "error" ? "bg-error-container/40 text-on-error-container" : "bg-secondary-fixed/40 text-on-secondary-fixed")}>
    <Icon name={icon ?? (tone === "error" ? "error" : "warning")} fill={tone !== "error"} className={cx("text-[20px] mt-0.5", tone === "error" ? "text-error" : "text-secondary")} />
    <div className="flex-1 min-w-0 font-label-md text-label-md">{children}</div>
    {onClose && <button type="button" aria-label="Dismiss" onClick={onClose} className="opacity-70 hover:opacity-100"><Icon name="close" className="text-[18px]" /></button>}
  </div>
);

/** Google و Apple: بيظهروا بس لو الباك مفعلهم والمفاتيح في .env */
export function Social({ onSession }) {
  const { t, lang, adopt, fail } = useApp();
  const providers = useLoad(() => api.auth.socialProviders().catch(() => ({ providers: {} })), []);
  const on = providers.data?.providers ?? {};
  const google = on.google && socialConfigured.google;
  const apple = on.apple && socialConfigured.apple;
  const cell = useRef(null);
  const [busy, setBusy] = useState(false);
  const finish = async (provider, token) => {
    setBusy(true);
    try { onSession(adopt(await api.auth.social(provider, { ...token, language: lang }))); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (google && cell.current) renderGoogleButton(cell.current, cell.current.clientWidth, (token) => finish("google", token), () => {});
  }, [google]);
  if (!google && !apple) return null;
  return (
    <>
      <div className="relative my-7 flex items-center justify-center">
        <div className="w-full h-px bg-surface-container-highest" />
        <span className="absolute px-3 bg-surface font-label-sm text-label-sm text-on-surface-variant/80 uppercase tracking-wider">{t("أو سجل بـ", "or sign in with")}</span>
      </div>
      <div className={cx("grid gap-3", google && apple ? "grid-cols-2" : "grid-cols-1")}>
        {google && <div ref={cell} className="h-11 flex items-center justify-center rounded-lg bg-surface-container-lowest shadow-sm overflow-hidden" />}
        {apple && (
          <button type="button" disabled={busy} onClick={() => appleToken().then((token) => finish("apple", token)).catch(() => {})} className="h-11 px-4 rounded-lg bg-surface-container-lowest hover:bg-surface-container-low text-on-surface font-label-md text-label-md flex items-center justify-center gap-2.5 shadow-sm">
            <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.37 12.6c-.03-2.7 2.2-4 2.3-4.06-1.25-1.83-3.2-2.08-3.9-2.1-1.66-.17-3.24.98-4.08.98-.84 0-2.14-.96-3.52-.93-1.81.03-3.48 1.05-4.42 2.67-1.88 3.26-.48 8.1 1.35 10.75.9 1.3 1.97 2.76 3.37 2.7 1.35-.05 1.86-.87 3.5-.87 1.63 0 2.1.87 3.53.84 1.46-.03 2.38-1.32 3.27-2.63 1.03-1.5 1.45-2.96 1.48-3.03-.03-.01-2.84-1.09-2.88-4.32zM13.7 4.6c.74-.9 1.25-2.15 1.11-3.4-1.07.04-2.37.71-3.14 1.61-.69.8-1.29 2.07-1.13 3.29 1.19.09 2.42-.6 3.16-1.5z" /></svg>
            Apple
          </button>
        )}
      </div>
    </>
  );
}

export function SignInDesktop({ form, login, next }) {
  const { t } = useApp();
  const [closed, setClosed] = useState(false);
  useEffect(() => setClosed(false), [form.error]);
  const notActivated = form.error?.code === "ACCOUNT_NOT_ACTIVATED";
  return (
    <Split art={<ArtPanel stats art="a02" badge={t("إرسال القاهرة", "Cairo Dispatch")} tag={t("منصة التوصيل", "Dispatch Platform")}
      right={<span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-highest/30 backdrop-blur-sm text-on-primary font-label-sm text-label-sm"><Icon name="verified" className="text-[16px] text-tertiary-fixed" />{t("مطابخ موثقة", "Verified Kitchens")}</span>}
      title={t("أكل متميز وتوصيل سريع في كل القاهرة.", "Curated gastronomy and swift local delivery across Cairo.")}
      text={t("تنسيق مباشر بين أمهر المطابخ المصرية ومطابخ السحابة والموائد الخاصة.", "Direct orchestration between Egypt’s master culinary ateliers, bespoke cloud kitchens, and private tables.")} />}>
      {notActivated && !closed && <AlertBox tone="warn" onClose={() => setClosed(true)}><p className="text-secondary">{t("الحساب لسه متفعلش", "Activate your account first")}</p><p className="font-body-sm text-body-sm text-on-secondary-fixed/90 mt-0.5 font-normal">{t("راجع بريدك واضغط على رابط التفعيل", "Check your inbox for the activation link")}</p></AlertBox>}
      <div className="mb-8">
        <h2 className="font-headline-xl text-headline-xl tracking-tight">{t("أهلاً بيك تاني", "Welcome back")}</h2>
        <p className="font-body-md text-body-md text-on-surface-variant mt-1.5">{t("سجل دخولك علشان تتابع طلباتك وتدير محفظتك", "Sign in to track orders and manage your wallet")}</p>
      </div>
      {form.error && !notActivated && !closed && <AlertBox onClose={() => setClosed(true)}>{form.error.message}</AlertBox>}
      <form className="space-y-5" onSubmit={form.submit(login)}>
        <DField label={t("البريد الإلكتروني", "Email Address")} icon="mail" type="email" required autoComplete="email" placeholder="e.g. tarek@example.com" dir="ltr" {...form.bind("email")} />
        <DField label={t("كلمة السر", "Password")} icon="lock" type="password" required autoComplete="current-password" dir="ltr" {...form.bind("password")}
          action={<Link to="/forgot-password" className="font-label-sm text-label-sm text-primary hover:underline underline-offset-2">{t("نسيت كلمة السر؟", "Forgot password?")}</Link>} />
        <Submit busy={form.busy}>{t("دخول", "Sign in")}</Submit>
      </form>
      <Social onSession={next} />
      <div className="mt-6"><DemoAccounts login={async (values) => next(await login(values))} /></div>
      <p className="mt-8 text-center text-on-surface-variant">{t("أول مرة هنا؟", "New here?")} <Link to="/sign-up" className="font-label-md text-label-md text-primary hover:underline underline-offset-4">{t("إنشاء حساب", "Create an account")}</Link></p>
    </Split>
  );
}

const RULES = (p, t) => [
  [p.length >= 8 && p.length <= 64, t("من 8 لـ 64 حرف", "8-64 characters")],
  [/[a-z]/.test(p), t("حرف صغير", "Lowercase letter")],
  [/[A-Z]/.test(p), t("حرف كبير", "Uppercase letter")],
  [/[0-9]/.test(p), t("رقم", "Number/digit")],
];
export function Rules({ password, title }) {
  const { t } = useApp();
  return (
    <div className="flex flex-col gap-1.5">
      {title && <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">{title}</span>}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {RULES(password, t).map(([ok, label]) => (
          <span key={label} className={cx("flex items-center gap-1.5 font-body-sm text-body-sm", ok ? "text-tertiary" : "text-on-surface-variant")}>
            <Icon name={ok ? "check_circle" : "radio_button_unchecked"} fill={ok} className="text-[16px]" />{label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function SignUpDesktop({ form, register, done, reset }) {
  const { t, lang, setLang } = useApp();
  const [invite, setInvite] = useState(false);
  const name = form.values.userName;
  const nameOk = /^[A-Za-z0-9]{3,20}$/.test(name);
  if (done) {
    return (
      <Split art={<ArtPanel stats art="a04" badge={t("باباريكا", "Paprika Culinary Dispatch")} tag={t("أكل أصيل", "Authentic taste")} title={t("حيث تلتقي أفضل مطابخ القاهرة بحرفية الأكل.", "Where Cairo’s finest kitchens meet deliberate culinary craftsmanship.")} text={t("من الكفتة المشوية في الزمالك للمخبوزات في المعادي.", "From slow-charred kofta skewers in Zamalek to flaky viennoiserie in Maadi.")} />}>
        <div className="flex flex-col items-center text-center gap-space-md">
          <div className="size-28 rounded-full bg-surface-container flex items-center justify-center"><div className="size-16 rounded-full bg-surface-container-lowest shadow-sm flex items-center justify-center"><Icon name="mark_email_unread" className="text-primary text-[32px]" /></div></div>
          <h1 className="font-headline-xl text-headline-xl tracking-tight">{t("راجع بريدك", "Check your email")}</h1>
          <p className="text-on-surface-variant">{t("بعتنا رابط تفعيل على", "We sent an activation link to")} <bdi className="font-label-lg text-label-lg text-on-surface">{done.replace(/^(.{1,4}).*(@.*)$/, "$1****$2")}</bdi>. {t("اضغط عليه علشان تفعل حسابك.", "Tap the link in your email to activate your Paprika account.")}</p>
          <a href="mailto:" className="w-full h-[52px] rounded-lg bg-primary text-on-primary font-headline-md text-headline-md flex items-center justify-center gap-2 shadow-sm"><Icon name="open_in_new" className="text-[20px]" />{t("افتح البريد", "Open mail app")}</a>
          <button type="button" onClick={reset} className="font-label-md text-label-md text-primary hover:underline underline-offset-4">{t("استخدم إيميل تاني", "Use another email")}</button>
          <Link to="/sign-in" className="font-label-md text-label-md text-on-surface-variant hover:text-on-surface">{t("رجوع لتسجيل الدخول", "Back to sign in")}</Link>
        </div>
      </Split>
    );
  }
  return (
    <Split art={<ArtPanel art="a03" badge={t("مجموعة القاهرة", "Cairo Collective")} tag={t("الطاولة مستنياك", "The Table Awaits")}
      title={t("مطابخ راقية ونكهات مصرية أصيلة، بتوصلك بدقة.", "Gourmet kitchens, timeless Egyptian flavors, dispatched with white-glove precision.")}
      text={t("انضم لأفضل مجتمع أكل وتوصيل في القاهرة.", "Join Cairo's premier dining and delivery collective.")} />}>
      <header className="mb-7">
        <h1 className="font-headline-xl text-headline-xl tracking-tight">{t("إنشاء حساب", "Create your account")}</h1>
        <p className="text-on-surface-variant mt-1.5">{t("انضم لـ Paprika واطلب من أحسن مطابخ القاهرة", "Join Paprika to order from top kitchens across Cairo")}</p>
      </header>
      {form.error && <AlertBox>{form.error.message}</AlertBox>}
      <form className="space-y-5" onSubmit={form.submit(register)}>
        <DField label={t("اسم المستخدم", "User name")} icon="person" required minLength={3} maxLength={20} pattern="[A-Za-z0-9]+" placeholder={t("اكتب اسم المستخدم", "Enter username")} dir="ltr" {...form.bind("userName")}
          hint={<span className="flex items-center justify-between font-label-sm text-label-sm"><span className="text-on-surface-variant">{t("من 3 لـ 20 حرف إنجليزي وأرقام، من غير مسافات", "3-20 characters, letters and numbers, no spaces")}</span>{name && <span className={nameOk ? "text-tertiary" : "text-error"}>{nameOk ? `✓ ${t("تمام", "Valid")}` : t("غير صالح", "Invalid")}</span>}</span>} />
        <DField label={t("البريد الإلكتروني", "Email Address")} icon="mail" type="email" required placeholder="you@domain.com" dir="ltr" {...form.bind("email")} />
        <div className="flex flex-col gap-3">
          <DField label={t("كلمة السر", "Password")} icon="lock" type="password" required minLength={8} autoComplete="new-password" dir="ltr" {...form.bind("password")} />
          <Rules password={form.values.password} />
          <DField label={t("تأكيد كلمة السر", "Confirm password")} icon="lock_reset" type="password" required autoComplete="new-password" placeholder={t("أكد كلمة السر", "Confirm password")} dir="ltr" {...form.bind("confirmPassword")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="font-label-md text-label-md text-on-surface-variant">{t("اللغة المفضلة", "Preferred language")}</span>
          <div className="grid grid-cols-2 gap-3">
            {[["en", "English"], ["ar", "العربية"]].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={lang === value} onClick={() => setLang(value)} className={cx("h-11 rounded-lg font-label-md text-label-md flex items-center justify-center gap-1.5 shadow-sm", lang === value ? "bg-primary-fixed text-on-primary-fixed ring-2 ring-primary" : "bg-surface-container-lowest hover:bg-surface-container-low")}>
                {lang === value && <span>✓</span>}{label}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-surface-container-low p-3.5 flex flex-col gap-3">
          <button type="button" aria-expanded={invite} onClick={() => setInvite(!invite)} className="flex items-center justify-between font-label-md text-label-md"><span>{t("معاك كود دعوة؟", "Have an invitation code?")}</span><Icon name="loyalty" className="text-primary" /></button>
          {invite && <DField label={t("كود الدعوة", "Invitation code")} dir="ltr" placeholder="CODE" {...form.bind("referralCode")} />}
        </div>
        <Submit busy={form.busy}>{t("إنشاء الحساب", "Create account")}</Submit>
        <p className="text-center font-body-sm text-body-sm text-on-surface-variant">{t("بالضغط على إنشاء الحساب فأنت توافق على شروط Paprika وسياسة الخصوصية.", "By tapping Create account, you accept Paprika Terms & Privacy Policy.")}</p>
        <p className="flex items-center justify-center gap-1.5 text-on-surface-variant">{t("عندك حساب؟", "Already have an account?")} <Link to="/sign-in" className="font-label-md text-label-md text-primary inline-flex items-center gap-1">{t("دخول", "Sign in")}<Icon name="arrow_forward" className="text-[16px] rtl:-scale-x-100" /></Link></p>
      </form>
    </Split>
  );
}

export function ActivatedDesktop({ ok }) {
  const { t } = useApp();
  return (
    <Split art={<ArtPanel stats art="a04" badge={t("باباريكا", "Paprika Culinary Dispatch")} tag={t("أكل أصيل", "Authentic taste")} title={t("حيث تلتقي أفضل مطابخ القاهرة بحرفية الأكل.", "Where Cairo’s finest kitchens meet deliberate culinary craftsmanship.")} text={t("من الكفتة المشوية في الزمالك للمخبوزات في المعادي.", "From slow-charred kofta skewers in Zamalek to flaky viennoiserie in Maadi.")} />}>
      <div className="flex flex-col items-center text-center gap-space-md">
        <div className="relative size-24 flex items-center justify-center">
          <div className={cx("absolute inset-0 rounded-full opacity-20", ok ? "bg-tertiary" : "bg-error")} />
          <div className={cx("size-16 rounded-full flex items-center justify-center shadow-md", ok ? "bg-tertiary text-on-tertiary" : "bg-error-container text-error")}><Icon name={ok ? "verified" : "link_off"} className="text-[34px]" /></div>
        </div>
        <h1 className="font-headline-xl text-headline-xl tracking-tight">{ok ? t("تم تفعيل الحساب!", "Account Activated!") : t("رابط التفعيل غير صالح", "Invalid activation link")}</h1>
        <p className="text-on-surface-variant">{ok ? t("تم التحقق من بريدك. أهلاً بيك في Paprika، سجل دخولك وابدأ اطلب.", "Your email has been verified. Welcome to Paprika - sign in and start ordering.") : t("الرابط منتهي أو اتستخدم قبل كده. سجل دخولك أو أنشئ حساب جديد.", "The link has expired or was already used. Sign in or create a new account.")}</p>
        <Link to="/sign-in" className="w-full h-[52px] rounded-lg bg-primary text-on-primary font-headline-md text-headline-md flex items-center justify-center gap-2 shadow-sm">{ok ? t("كمل لتسجيل الدخول", "Continue to Sign in") : t("تسجيل الدخول", "Sign in")}<Icon name="arrow_forward" className="text-[20px] rtl:-scale-x-100" /></Link>
      </div>
    </Split>
  );
}

export function ForgotDesktop({ step, setStep, form, send, resend, CodeBoxes }) {
  const { t } = useApp();
  const limited = form.error?.status === 429;
  if (step === 2) {
    return (
      <div className="h-full bg-surface flex flex-col overflow-hidden">
        <header className="h-20 shrink-0 px-14 flex items-center justify-between bg-surface-container-low">
          <Link to="/" className="flex items-center gap-space-xs"><span className="size-9 rounded-lg bg-primary flex items-center justify-center"><Icon name="restaurant" className="text-on-primary text-[20px]" /></span><span className="font-headline-lg text-headline-lg text-primary !font-bold">Paprika</span></Link>
          <LangToggle />
        </header>
        <main className="flex-1 min-h-0 overflow-y-auto p-10">
          <div className="mx-auto w-full max-w-[560px] bg-surface-container-lowest rounded-2xl shadow-md p-10 flex flex-col gap-space-lg">
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => setStep(1)} className="flex items-center gap-1 font-label-md text-label-md text-on-surface-variant hover:text-on-surface"><Icon name="arrow_back" className="text-[18px] rtl:-scale-x-100" />{t("رجوع", "Back")}</button>
              <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container font-label-sm text-label-sm"><Icon name="verified_user" className="text-[16px] text-tertiary" />{t("أمان الحساب", "Account Security")}</span>
            </div>
            <div>
              <h1 className="font-headline-xl text-headline-xl tracking-tight">{t("كلمة سر جديدة", "Reset your password")}</h1>
              <p className="text-on-surface-variant mt-1.5">{t("اكتب الكود من 6 أرقام اللي وصل بريدك، وبعدها اختار كلمة سر جديدة.", "Enter the 6-digit verification code sent to your inbox, then choose a fresh password for your Paprika account.")}</p>
            </div>
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-surface-container-low">
              <span className="flex items-center gap-3 min-w-0"><span className="size-10 rounded-lg bg-surface-container-lowest flex items-center justify-center"><Icon name="mail" className="text-primary" /></span><span className="flex flex-col min-w-0"><span className="font-label-sm text-label-sm text-on-surface-variant">{t("اتبعت الكود إلى", "Verification sent to")}</span><bdi className="font-label-lg text-label-lg truncate">{form.values.email}</bdi></span></span>
              <button type="button" className="font-label-md text-label-md text-primary" onClick={() => setStep(1)}>{t("تغيير", "Change")}</button>
            </div>
            <form className="flex flex-col gap-space-md" onSubmit={form.submit(send)}>
              <CodeBoxes label={t("كود التحقق من 6 أرقام", "6-Digit Verification Code")} value={form.values.forgetCode} onChange={(v) => form.set("forgetCode", v)} />
              <div className="flex items-center justify-between font-body-sm text-body-sm text-on-surface-variant">
                <span className="flex items-center gap-1"><Icon name="info" className="text-[16px]" />{t("الكود بينتهي بعد 10 دقايق.", "Codes expire automatically after 10:00.")}</span>
                <button type="button" className="font-label-md text-label-md text-primary" onClick={resend}>{t("ابعت الكود تاني", "Resend code")}</button>
              </div>
              <DField label={t("كلمة السر الجديدة", "New Password")} type="password" required minLength={8} autoComplete="new-password" placeholder={t("اكتب كلمة سر قوية", "Enter secure password")} dir="ltr" {...form.bind("password")} />
              <Rules password={form.values.password} title={t("شروط كلمة السر", "Password Requirements")} />
              <DField label={t("تأكيد كلمة السر الجديدة", "Confirm New Password")} type="password" required autoComplete="new-password" placeholder={t("أعد كتابتها", "Re-enter password")} dir="ltr" {...form.bind("confirmPassword")} />
              <div className="flex items-start gap-2 p-3 rounded-lg bg-surface-container-low font-body-sm text-body-sm text-on-surface-variant"><Icon name="security_update_warning" className="text-[20px] text-secondary" /><p>{t("تغيير كلمة السر هيسجلك خروج من كل الأجهزة التانية.", "Resetting your password will sign out all active sessions on other devices and browser tabs for security.")}</p></div>
              {form.error && <AlertBox>{form.error.message}</AlertBox>}
              <Submit busy={form.busy}>{t("غير كلمة السر", "Set new password")}</Submit>
            </form>
            <p className="text-center text-on-surface-variant">{t("افتكرت كلمة السر؟", "Remember your credentials?")} <Link to="/sign-in" className="font-label-md text-label-md text-primary">{t("رجوع للدخول", "Back to Sign In")}</Link></p>
          </div>
        </main>
      </div>
    );
  }
  return (
    <Split art={<ArtPanel art="a05" badge={t("جناح الضيافة", "Culinary Hospitality Suite")} tag={t("حماية الحساب", "Account Protection")} title={t("ادخل على أكلك المفضل بأمان", "Secure access to your culinary favorites")} text={t("استرجع حسابك في دقيقة بكود لمرة واحدة على بريدك.", "Recover your account in a minute with a one-time code sent to your inbox.")} />}>
      <span className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider mb-6"><Icon name="lock_reset" className="text-[18px]" />{t("الدخول", "Authentication")} <span>/</span> {t("استرجاع الحساب", "Account Recovery")}</span>
      {limited ? (
        <div className="flex flex-col gap-space-md">
          <span className="w-fit flex items-center gap-1.5 px-3 py-1 rounded-full bg-error-container text-on-error-container font-label-sm text-label-sm uppercase"><Icon name="warning" fill className="text-[16px]" />{t("متوقف مؤقتاً", "Temporarily restricted")}</span>
          <h1 className="font-headline-xl text-headline-xl tracking-tight">{t("محاولات كتير", "Too many attempts")}</h1>
          <p className="text-on-surface-variant">{form.error.message}</p>
          <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-low"><span className="size-10 rounded-lg bg-surface-container-lowest flex items-center justify-center shrink-0"><Icon name="timer_off" className="text-secondary" /></span><div><h4 className="font-label-lg text-label-lg">{t("فترة انتظار أمان", "Security Cooldown Triggered")}</h4><p className="font-body-sm text-body-sm text-on-surface-variant">{t("بنوقف الطلبات من الجهاز ده مؤقتاً علشان نحمي الحسابات.", "To prevent brute-force attacks, recovery requests from this client are paused.")}</p></div></div>
          <Link to="/sign-in" className="font-label-md text-label-md text-primary inline-flex items-center gap-1"><Icon name="arrow_back" className="text-[18px] rtl:-scale-x-100" />{t("رجوع للدخول", "Return to Sign In")}</Link>
        </div>
      ) : (
        <>
          <span className="w-fit flex items-center gap-1.5 px-2.5 py-1 rounded bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm uppercase tracking-wider mb-3"><Icon name="shield" className="text-[16px]" />{t("حماية الحساب", "Account Protection")}</span>
          <h1 className="font-headline-xl text-headline-xl tracking-tight">{t("استرجاع كلمة السر", "Reset your password")}</h1>
          <p className="text-on-surface-variant mt-1.5 mb-8">{t("اكتب إيميلك المسجل وهنبعتلك كود استرجاع من 6 أرقام.", "Enter your registered email address and we'll send you a 6-digit recovery code.")}</p>
          {form.error && <AlertBox>{form.error.message}</AlertBox>}
          <form className="flex flex-col gap-space-md" onSubmit={form.submit(send)}>
            <DField label={t("البريد الإلكتروني المسجل", "Registered Email Address")} icon="mail" type="email" required placeholder="e.g. tarek@example.com" dir="ltr" {...form.bind("email")}
              hint={<span className="flex items-center gap-1 font-label-sm text-label-sm text-on-surface-variant"><Icon name="check_circle" className="text-[14px] text-tertiary" />{t("هنبعتلك كود آمن لمرة واحدة.", "We will dispatch a secure single-use authentication passcode.")}</span>} />
            <Submit busy={form.busy}>{t("ابعت الكود", "Send reset code")}</Submit>
          </form>
          <div className="mt-8 flex items-start gap-3 p-4 rounded-xl bg-surface-container-low">
            <span className="size-10 rounded-lg bg-surface-container-lowest flex items-center justify-center shrink-0"><Icon name="privacy_tip" className="text-primary" /></span>
            <div><h4 className="font-label-lg text-label-lg">{t("حماية الخصوصية", "Security & Privacy Protocol")}</h4><p className="font-body-sm text-body-sm text-on-surface-variant">{t("لأمانك، بنأكد إرسال الكود من غير ما نوضح لو فيه حساب بالإيميل ده ولا لأ.", "For security, we confirm code transmission without revealing whether an active Paprika account exists for that address.")}</p></div>
          </div>
          <Link to="/sign-in" className="mt-6 font-label-md text-label-md text-primary inline-flex items-center gap-1"><Icon name="arrow_back" className="text-[18px] rtl:-scale-x-100" />{t("افتكرت كلمة السر؟ رجوع للدخول", "Remembered your credentials? Return to Sign In")}</Link>
        </>
      )}
    </Split>
  );
}
