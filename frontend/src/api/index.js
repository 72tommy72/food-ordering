import { request } from "./client.js";

const get = (path, query) => request(path, { query });
const post = (path, body = {}) => request(path, { method: "POST", body });
const patch = (path, body = {}) => request(path, { method: "PATCH", body });
const put = (path, body = {}) => request(path, { method: "PUT", body });
const del = (path, body) => request(path, { method: "DELETE", ...(body ? { body } : {}) });

export const auth = {
  login: (body) => post("/auth/login", body),
  register: (body) => post("/auth/register", body),
  forgot: (email) => patch("/auth/forget-password", { email }),
  reset: (body) => patch("/auth/reset-password", body),
  me: () => get("/auth/me"),
  updateMe: (body) => patch("/auth/me", body),
  logout: () => post("/auth/logout"),
  logoutAll: () => post("/auth/logout-all"),
  sessions: () => get("/auth/sessions"),
  revokeSession: (id) => del(`/auth/sessions/${id}`),
  socialProviders: () => get("/auth/social/providers"),
  social: (provider, body) => post(`/auth/social/${provider}`, body),
  linkSocial: (provider, body) => post(`/auth/social/${provider}/link`, body),
  unlinkSocial: (provider) => del(`/auth/social/${provider}`),
  sendPhoneCode: (phone) => post("/auth/phone/send-code", { phone }),
  verifyPhone: (body) => post("/auth/phone/verify", body),
  requestEmailChange: (body) => post("/auth/email/change", body),
  confirmEmailChange: (code) => post("/auth/email/confirm", { code }),
  changePassword: (body) => post("/auth/change-password", body),
  requestDeletion: (body) => post("/auth/account-deletion/request", body),
  confirmDeletion: (body) => post("/auth/account-deletion/confirm", body),
  deleteMe: (body) => del("/auth/me", body),
};

export const catalog = {
  settings: () => get("/settings"),
  publicStats: () => get("/settings/stats"),
  zones: () => get("/delivery/zones"),
  cuisines: () => get("/restaurants/cuisines"),
  restaurants: (query) => get("/restaurants", query),
  restaurant: (id) => get(`/restaurants/${id}`),
  restaurantReviews: (id, limit = 6) => get(`/restaurants/${id}/reviews`, { limit }),
  banners: (zoneId) => get("/banners", { zoneId }),
  quote: (branchId, zoneId) => get("/delivery/quote", { branchId, zoneId }),
  menu: (branchId) => get(`/restaurants/branches/${branchId}/menu`),
  search: (q, filters = {}) => get("/search", { q, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== "" && v !== null)) }),
};

export const favorites = {
  ids: () => get("/favorites/ids"),
  list: (kind) => get("/favorites", kind ? { kind } : undefined),
  add: (kind, id) => put(`/favorites/${kind}/${id}`),
  remove: (kind, id) => del(`/favorites/${kind}/${id}`),
};

export const cart = {
  view: (query) => get("/cart", query),
  add: (body) => post("/cart/items", body),
  update: (lineId, body) => patch(`/cart/items/${lineId}`, body),
  remove: (lineId) => del(`/cart/items/${lineId}`),
  clear: () => del("/cart"),
  coupon: (code) => post("/cart/coupon", { code }),
  removeCoupon: () => del("/cart/coupon"),
};

export const addresses = {
  list: () => get("/addresses"),
  create: (body) => post("/addresses", body),
  update: (id, body) => patch(`/addresses/${id}`, body),
  makeDefault: (id) => put(`/addresses/${id}/default`),
  remove: (id) => del(`/addresses/${id}`),
};

export const orders = {
  checkout: (body) => post("/order/checkout", body),
  list: (query) => get("/order", query),
  one: (id) => get(`/order/${id}`),
  tracking: (id) => get(`/order/${id}/tracking`),
  cancel: (id, reason) => post(`/order/${id}/cancel`, reason ? { reason } : {}),
  reorder: (id, replaceCart = false) => post(`/order/${id}/reorder`, { replaceCart }),
  rate: (id, body) => post(`/order/${id}/rating`, body),
  tip: (id, body) => post(`/order/${id}/tip`, body),
  edit: (id, body) => patch(`/order/${id}`, body),
};

export const notifications = {
  /** `lang` decides which stored translation of each notification comes back. */
  list: (query) => get("/notifications", query),
  unreadCount: () => get("/notifications/unread-count"),
  readAll: () => post("/notifications/read-all"),
  read: (id) => patch(`/notifications/${id}/read`),
};

export const wallet = {
  mine: () => get("/wallet"),
  summary: () => get("/wallet/summary"),
  referrals: () => get("/wallet/referrals"),
  entries: (query) => get("/wallet/entries", query),
  redeem: (points) => post("/wallet/points/redeem", { points }),
};

export const manage = {
  restaurants: () => get("/restaurants/manage", { limit: 100 }),
  restaurant: (id) => get(`/restaurants/manage/${id}`),
  updateBranch: (id, body) => patch(`/restaurants/branches/${id}`, body),
  orders: (query) => get("/order/manage", query),
  order: (id) => get(`/order/manage/${id}`),
  status: (id, status, reason) => patch(`/order/manage/${id}/status`, reason ? { status, reason } : { status }),
  assign: (id, driverId) => put(`/order/manage/${id}/driver`, { driverId }),
  /** أكتر من سواق مرة واحدة + عدد السواقين المطلوب للاوردر */
  assignMany: (id, driverIds, required) => put(`/order/manage/${id}/drivers`, required ? { driverIds, required } : { driverIds }),
  setRequired: (id, required) => patch(`/order/manage/${id}/drivers/required`, { required }),
  removeDriver: (id, driverId) => del(`/order/manage/${id}/drivers/${driverId}`),
  unassign: (id) => del(`/order/manage/${id}/driver`),
  dispatch: (id) => post(`/order/manage/${id}/dispatch`),
  drivers: () => get("/driver", { onShift: true, limit: 100 }),
};

export const driver = {
  me: () => get("/driver/me"),
  update: (body) => patch("/driver/me", body),
  location: (body) => put("/driver/me/location", body),
  orders: (scope) => get("/order/driver", { scope, limit: 50 }),
  order: (id) => get(`/order/driver/${id}`),
  status: (id, status) => patch(`/order/driver/${id}/status`, { status }),
  accept: (id) => post(`/order/driver/${id}/accept`, {}),
  decline: (id, reason) => post(`/order/driver/${id}/decline`, reason ? { reason } : {}),
};

export const ratings = {
  /** تقييمات الاوردر: اللي أنا كتبته، وتقييمات الطرف التاني بعد ما أكتب */
  get: (orderId) => get(`/rating/orders/${orderId}`),
  submit: (orderId, body) => post(`/rating/orders/${orderId}`, body),
};

export const issues = {
  list: (query) => get("/issues", query),
  one: (id) => get(`/issues/${id}`),
  create: (body) => post("/issues", body),
  message: (id, body) => post(`/issues/${id}/messages`, body),
};
export const chat = {
  get: (orderId) => get(`/chat/orders/${orderId}`),
  send: (orderId, body) => post(`/chat/orders/${orderId}/messages`, { body }),
};
export const reviews = {
  product: (productId, body) => post(`/reviews/product/${productId}`, body),
  edit: (id, body) => patch(`/reviews/${id}`, body),
};
export const team = {
  preview: (token) => get("/team/invitations/preview", { token }),
  accept: (body) => post("/team/invitations/accept", body),
};
