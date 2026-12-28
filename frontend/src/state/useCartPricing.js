import * as api from "../api/index.js";
import { useApp } from "./app.jsx";
import { useLoad } from "./useLoad.js";

/** العنوان الأساسي اللي ينفع يتوصل له */
export function useDefaultAddress(refreshKey = 0) {
  const { user } = useApp();
  const load = useLoad(() => (user?.role === "customer" ? api.addresses.list() : Promise.resolve({ addresses: [] })), [user?._id], { refreshKey });
  return load.data?.addresses.filter((a) => a.isDeliverable).sort((a, b) => Number(b.isDefault) - Number(a.isDefault))[0];
}

/** تسعير السلة من السيرفر (رسوم التوصيل والحد الأدنى) وبيتحدث في الخلفية مع كل تغيير */
export function usePricedCart(address) {
  const { user, cartView } = useApp();
  const cart = cartView?.cart;
  return useLoad(
    () => (user?.role === "customer" ? api.cart.view({ fulfillment: "delivery", addressId: address?._id }) : Promise.resolve(null)),
    [user?._id],
    { refreshKey: [address?._id, cart?.updatedAt, cart?.itemCount, cart?.coupon?.code, cartView?.totals.totalPrice].join("|") }
  );
}
