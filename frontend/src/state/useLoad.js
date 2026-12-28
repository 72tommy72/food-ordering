import { useCallback, useEffect, useRef, useState } from "react";

/** تحميل بيانات مع إعادة التحميل. refreshKey يحدث البيانات في الخلفية من غير ما يفضي الشاشة */
export function useLoad(loader, deps = [], { refreshKey = 0, poll = 0 } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const sequence = useRef(0);

  const run = useCallback(async (reset) => {
    const id = ++sequence.current;
    if (reset) setState({ data: null, error: null, loading: true });
    try {
      const data = await loaderRef.current();
      if (id === sequence.current) setState({ data, error: null, loading: false });
    } catch (error) {
      // في التحديث الصامت نسيب البيانات القديمة ونعرض الخطأ فوقها
      if (id === sequence.current) setState((s) => ({ data: s.data, error, loading: false }));
    }
  }, []);

  useEffect(() => { run(true); return () => { sequence.current++; }; }, deps);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    run(false);
  }, [refreshKey]);
  useEffect(() => {
    if (!poll) return undefined;
    const timer = setInterval(() => run(false), poll);
    return () => clearInterval(timer);
  }, [poll, run]);

  return { ...state, reload: () => run(false) };
}
