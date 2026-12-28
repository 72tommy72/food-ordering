import { useEffect, useState } from "react";
import * as api from "../api/index.js";
import { navigate } from "../router.js";
import { useApp } from "./app.jsx";

const EMPTY = { restaurant: [], product: [] };

/** القلوب المحفوظة للعميل */
export function useFavorites() {
  const { user, fail } = useApp();
  const [ids, setIds] = useState(EMPTY);
  const customer = user?.role === "customer";
  useEffect(() => {
    if (!customer) { setIds(EMPTY); return; }
    api.favorites.ids().then((d) => setIds({ restaurant: d.restaurants ?? [], product: d.products ?? [] })).catch(() => {});
  }, [user?._id]);
  const has = (kind, id) => ids[kind].includes(id);
  const toggle = async (kind, id) => {
    if (!user) return navigate("/sign-in");
    const on = has(kind, id);
    const set = (value) => setIds((v) => ({ ...v, [kind]: value ? [...v[kind], id] : v[kind].filter((x) => x !== id) }));
    set(!on);
    try { await (on ? api.favorites.remove(kind, id) : api.favorites.add(kind, id)); } catch (error) { set(on); fail(error); }
  };
  // المطاعم والسواقين مالهمش مفضلة
  return { enabled: !user || customer, has, toggle };
}
