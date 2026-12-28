import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { setSessionEndHandler, tokenStore } from "../api/client.js";
import * as api from "../api/index.js";
import { connectRealtime } from "./realtime.js";

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* التخزين مقفول */ } };

export function AppProvider({ children }) {
  const [lang, setLangState] = useState(() => read("food.lang", "en"));
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(() => Boolean(tokenStore.get()));
  const [bootError, setBootError] = useState(null);
  const [settings, setSettings] = useState(null);
  const [cartView, setCartView] = useState(null);
  const [toast, setToast] = useState(null);
  const [live, setLive] = useState({ tick: 0, location: null });
  const socketRef = useRef(null);
  const toastTimer = useRef(null);

  const t = useCallback((ar, en) => (lang === "ar" ? ar : en), [lang]);
  /** اسم السجل بالعربي لو موجود وإلا الإنجليزي */
  const L = useCallback((record, field = "name") => (lang === "ar" && record?.[`${field}Ar`]) || record?.[field] || "", [lang]);

  const notify = useCallback((message, kind = "info") => {
    clearTimeout(toastTimer.current);
    setToast({ message, kind });
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  const fail = useCallback((error) => notify(error.message, "error"), [notify]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    write("food.lang", lang);
  }, [lang]);

  const setLang = useCallback((next) => {
    setLangState(next);
    if (tokenStore.get()) api.auth.updateMe({ language: next }).catch(() => {});
  }, []);

  const clearSession = useCallback(() => {
    tokenStore.set(null);
    setUser(null);
    setCartView(null);
  }, []);

  useEffect(() => { setSessionEndHandler(clearSession); }, [clearSession]);

  const loadMe = useCallback(() => {
    if (!tokenStore.get()) return;
    setBooting(true);
    setBootError(null);
    api.auth.me()
      .then((d) => setUser(d.user))
      .catch((e) => {
        // 401/403 = الجلسة انتهت. أي خطأ تاني (السيرفر واقع) ما يخرجش المستخدم
        if (e.status === 401 || e.status === 403) clearSession();
        else setBootError(e);
      })
      .finally(() => setBooting(false));
  }, [clearSession]);

  useEffect(() => {
    loadMe();
    api.catalog.settings().then((d) => setSettings(d.settings)).catch(() => {});
  }, [loadMe]);

  const login = useCallback(async (credentials) => {
    const data = await api.auth.login(credentials);
    tokenStore.set(data.token);
    setBootError(null);
    setUser(data.user);
    return data.user;
  }, []);

  /** جلسة جاية من رد الباك مباشرة (دخول Google / Apple) */
  const adopt = useCallback((data) => {
    tokenStore.set(data.token);
    setBootError(null);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    await api.auth.logout().catch(() => {});
    clearSession();
  }, [clearSession]);

  const refreshCart = useCallback(async () => {
    if (!tokenStore.get()) return null;
    const data = await api.cart.view();
    setCartView(data);
    return data;
  }, []);

  useEffect(() => {
    if (user?.role === "customer") refreshCart().catch(() => {});
  }, [user?._id, user?.role, refreshCart]);

  useEffect(() => {
    if (!user) return undefined;
    const socket = connectRealtime({
      token: tokenStore.get(),
      onChange: () => setLive((v) => ({ ...v, tick: v.tick + 1 })),
      onLocation: (location) => setLive((v) => ({ ...v, location })),
      onNotification: (payload) => {
        const n = payload?.notification ?? payload;
        if (n?.title) notify(n.title);
      },
      onSessionEnd: clearSession,
    });
    socketRef.current = socket;
    return () => { socket.close(); socketRef.current = null; };
  }, [user?._id, clearSession, notify]);

  const watchOrder = useCallback((orderId) => socketRef.current?.watch(orderId), []);

  const locale = lang === "ar" ? "ar-EG" : "en-GB";
  const money = useCallback(
    (amount, full = false) => {
      const number = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-GB", { maximumFractionDigits: 2, minimumFractionDigits: full || !Number.isInteger(amount) ? 2 : 0 }).format(amount ?? 0);
      const currency = settings?.currency ?? "EGP";
      return `${number} ${lang === "ar" && currency.toUpperCase() === "EGP" ? "ج.م" : currency.toUpperCase()}`;
    },
    [lang, settings]
  );
  const date = useCallback(
    (iso) => (iso ? new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: settings?.timezone }).format(new Date(iso)) : ""),
    [lang, settings]
  );

  const time = useCallback(
    (iso) => (iso ? new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { timeStyle: "short", timeZone: settings?.timezone }).format(new Date(iso)) : ""),
    [lang, settings]
  );

  const value = useMemo(
    () => ({ lang, setLang, locale, t, L, money, date, time, user, setUser, booting, bootError, loadMe, login, adopt, logout, settings, cartView, setCartView, refreshCart, notify, fail, toast, live, watchOrder }),
    [lang, setLang, locale, t, L, money, date, time, user, booting, bootError, loadMe, login, adopt, logout, settings, cartView, refreshCart, notify, fail, toast, live, watchOrder]
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
