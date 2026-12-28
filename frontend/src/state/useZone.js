import { useSyncExternalStore } from "react";

/** منطقة التوصيل المختارة، محفوظة على الجهاز ومشتركة بين الهيدر والشاشات */
const read = () => { try { return localStorage.getItem("food.zone") ?? ""; } catch { return ""; } };
let current = null;
const listeners = new Set();
const snapshot = () => (current ??= read());
const subscribe = (notify) => { listeners.add(notify); return () => listeners.delete(notify); };
function setZone(value) {
  current = value;
  try { localStorage.setItem("food.zone", value); } catch { /* مقفول */ }
  listeners.forEach((notify) => notify());
}

export function useZone() {
  return [useSyncExternalStore(subscribe, snapshot), setZone];
}
