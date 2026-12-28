export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/$/, "");

const TOKEN_KEY = "food.token";
export const tokenStore = {
  get() {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set(token) {
    try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* التخزين مقفول */ }
  },
};

export class ApiError extends Error {
  constructor(message, { code, status, details } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
  /** أخطاء 422 مربوطة باسم الحقل */
  get fields() {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(this.details.map((d) => [String(d.field ?? "").split(".").pop(), d.message]));
  }
}

const SESSION_CODES = ["TOKEN_EXPIRED", "INVALID_TOKEN", "SESSION_REVOKED", "USER_NOT_FOUND", "TOKEN_MALFORMED"];
let onSessionEnd = () => {};
export const setSessionEndHandler = (fn) => { onSessionEnd = fn; };

export async function request(path, { method = "GET", body, query } = {}) {
  const url = new URL(API_URL + path);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
  }
  const token = tokenStore.get();
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(url, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
  } catch {
    throw new ApiError("تعذر الاتصال بالسيرفر. تأكد إن الباك شغال. / Cannot reach the server.", { code: "NETWORK_ERROR", status: 0 });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    const error = new ApiError(data?.error?.message || `HTTP ${response.status}`, {
      code: data?.error?.code,
      status: response.status,
      details: data?.error?.details,
    });
    // نتجاهل رد طلب قديم لو المستخدم سجل دخول من جديد
    if (response.status === 401 && token && token === tokenStore.get() && SESSION_CODES.includes(error.code)) onSessionEnd();
    throw error;
  }
  return data;
}
