import { useSyncExternalStore } from "react";

/** تصميمات الكمبيوتر بتبدأ من 1024px */
const QUERY = "(min-width: 1024px)";
const subscribe = (notify) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
export const useDesktop = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
