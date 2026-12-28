/* دخول Google / Apple: بنجيب idToken من مكتبة المزود، والباك هو اللي بيتحقق منه */
const GOOGLE_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const APPLE_ID = import.meta.env.VITE_APPLE_CLIENT_ID;
const APPLE_REDIRECT = import.meta.env.VITE_APPLE_REDIRECT_URI || (typeof window !== "undefined" ? window.location.origin : "");

export const socialConfigured = { google: Boolean(GOOGLE_ID), apple: Boolean(APPLE_ID) };

const scripts = new Map();
const loadScript = (src) => {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src; el.async = true; el.onload = resolve;
      el.onerror = () => { scripts.delete(src); reject(new Error("SCRIPT_LOAD")); };
      document.head.appendChild(el);
    }));
  }
  return scripts.get(src);
};
const makeNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** بيرسم زرار Google الرسمي جوه العنصر، وبينادي onToken({idToken, nonce}) */
export async function renderGoogleButton(element, width, onToken, onError) {
  try {
    await loadScript("https://accounts.google.com/gsi/client");
    const nonce = makeNonce();
    window.google.accounts.id.initialize({ client_id: GOOGLE_ID, nonce, callback: (r) => (r.credential ? onToken({ idToken: r.credential, nonce }) : onError(new Error("NO_TOKEN"))) });
    element.replaceChildren();
    window.google.accounts.id.renderButton(element, { type: "standard", theme: "outline", size: "large", text: "signin_with", shape: "rectangular", width: Math.max(200, Math.min(400, Math.round(width))) });
  } catch (e) { onError(e); }
}

export async function appleToken() {
  await loadScript("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js");
  const nonce = makeNonce();
  window.AppleID.auth.init({ clientId: APPLE_ID, scope: "name email", redirectURI: APPLE_REDIRECT, state: makeNonce(), nonce, usePopup: true });
  const result = await window.AppleID.auth.signIn();
  return { idToken: result.authorization.id_token, nonce };
}
