import { useEffect, useState } from "react";

const listeners = new Set();
export function navigate(to, { replace = false } = {}) {
  window.history[replace ? "replaceState" : "pushState"]({}, "", to);
  listeners.forEach((fn) => fn());
  window.scrollTo(0, 0);
}

export function useLocation() {
  const read = () => ({ path: window.location.pathname, search: window.location.search });
  const [location, setLocation] = useState(read);
  useEffect(() => {
    const update = () => setLocation(read());
    listeners.add(update);
    window.addEventListener("popstate", update);
    update();
    return () => { listeners.delete(update); window.removeEventListener("popstate", update); };
  }, []);
  return { ...location, query: new URLSearchParams(location.search) };
}

/** match("/orders/:id", "/orders/12") => { id: "12" } */
export function match(pattern, path) {
  const a = pattern.split("/").filter(Boolean);
  const b = path.split("/").filter(Boolean);
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}
