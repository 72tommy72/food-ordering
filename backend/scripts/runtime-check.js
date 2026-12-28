/**
 * Runtime verification of the whole platform flow against the COMPILED server
 * (dist/), a real database process and real HTTP - no supertest, no jest.
 *
 *   npm run verify:runtime        (builds first)
 *
 * Starts a database and the built app, seeds four accounts (their sessions
 * stored as digests, exactly as login does) plus a menu, then walks one order
 * from browsing to delivery and a review, and checks the dashboards and
 * notifications it produced. Card payment is attempted too: with no route to
 * Stripe from here it must fail cleanly (502) and leave nothing behind.
 */
const { spawn } = require("child_process");
const crypto = require("crypto");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DB_PORT = 27371;
const APP_PORT = 3471;
const BASE = `http://127.0.0.1:${APP_PORT}`;

const ENV = {
    ...process.env,
    NODE_ENV: "development",
    PORT: String(APP_PORT),
    MONGO_URI: `mongodb://127.0.0.1:${DB_PORT}/runtime-check`,
    JWT_SECRET: "runtime-check-secret-value-long-enough-32",
    JWT_EXPIRES_IN: "1d",
    BEARER_TOKEN: "Bearer ",
    SALT_ROUNDS: "4",
    APP_URL: BASE,
    CLIENT_URL: "http://localhost:5173",
    ALLOWED_ORIGINS: "",
    EMAIL: "runtime@example.com",
    PASS: "x",
    CLOUD_NAME: "c",
    API_KEY: "k",
    API_SECRET: "s",
    FOLDER_CLOUD_NAME: "f",
    STRIPE_SECRET_KEY: "sk_test_runtime_check_not_a_real_key",
    STRIPE_WEBHOOK_SECRET: "whsec_runtime_check",
    // No mail server: sending fails at once, which is what the invitation checks need.
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "2526",
};

let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
    if (ok) passed += 1;
    else failed += 1;
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` - ${detail}` : ""}`);
};

const waitFor = (proc, marker, ms) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout waiting for ${marker}`)), ms);
        let buf = "";
        const onData = (chunk) => {
            buf += chunk.toString();
            if (buf.includes(marker)) {
                clearTimeout(timer);
                resolve(buf);
            }
        };
        proc.stdout.on("data", onData);
        proc.stderr.on("data", onData);
    });

const api = async (method, url, { token, body, rawBody, headers } = {}) => {
    const res = await fetch(`${BASE}${url}`, {
        method,
        headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(body || rawBody ? { "Content-Type": "application/json" } : {}),
            ...(headers ?? {}),
        },
        body: rawBody !== undefined ? rawBody : body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json };
};

(async () => {
    const db = spawn(process.execPath, [path.join(ROOT, "tests/setup/mongo-server.js"), String(DB_PORT)], { stdio: ["ignore", "pipe", "pipe"] });
    await waitFor(db, "READY", 60000);
    console.log(`database up on ${DB_PORT}`);

    const appLog = [];
    const app = spawn(process.execPath, [path.join(ROOT, "dist/server.js")], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
    app.stdout.on("data", (c) => appLog.push(c.toString()));
    app.stderr.on("data", (c) => appLog.push(c.toString()));
    app.on("exit", (code, sig) => {
        if (!app.killedOnPurpose) console.log(`\n!! APP EXITED code=${code} signal=${sig}\n${appLog.join("").slice(-2000)}`);
    });
    await waitFor(app, "Server running", 60000);
    console.log(`app up on ${APP_PORT}\n`);

    const mongoose = require(path.join(ROOT, "node_modules/mongoose"));
    const bcrypt = require(path.join(ROOT, "node_modules/bcryptjs"));
    const jwt = require(path.join(ROOT, "node_modules/jsonwebtoken"));
    const { User } = require(path.join(ROOT, "dist/modules/Auth/auth.model"));
    const { Token } = require(path.join(ROOT, "dist/models/token.model"));
    const { Category } = require(path.join(ROOT, "dist/modules/Category/category.model"));
    const { Product } = require(path.join(ROOT, "dist/modules/Product/product.model"));
    const { Order } = require(path.join(ROOT, "dist/modules/Order/order.model"));
    await mongoose.connect(ENV.MONGO_URI);

    const account = async (role, tag = role) => {
        const user = await User.create({
            userName: `${tag}runtime`,
            email: `${tag}@runtime.test`,
            password: await bcrypt.hash("Passw0rdX", 4),
            isConfirmed: true,
            role,
            phone: "+20 100 000 0000",
        });
        const token = jwt.sign({ userId: String(user._id), role }, ENV.JWT_SECRET, { algorithm: "HS256", expiresIn: "1d" });
        await Token.create({ token: crypto.createHash("sha256").update(token).digest("hex"), user: user._id, expiredAt: new Date(Date.now() + 86_400_000) });
        return { user, token };
    };
    const [admin, vendor, driver, customer] = await Promise.all(["admin", "vendor", "driver", "customer"].map(account));
    const burgers = await Category.create({ name: "Burgers", image: { url: "u", id: "i" } });
    console.log("seeded admin, vendor, driver, customer\n");

    console.log("PLATFORM SET-UP (admin, vendor)");
    let r = await api("GET", "/health");
    check("GET /health", r.status === 200, `status ${r.status}`);
    r = await api("PATCH", "/settings", { token: admin.token, body: { currency: "EGP", timezone: "Africa/Cairo" } });
    check("admin sets currency and time zone", r.status === 200 && r.body.settings.currency === "EGP");
    r = await api("POST", "/delivery/zones", { token: admin.token, body: { name: "Zamalek", city: "Cairo", fee: 25, minimumOrder: 100, etaMinutes: 25 } });
    check("admin creates a delivery zone", r.status === 201, `status ${r.status}`);
    const zoneId = r.body?.zone?._id;
    r = await api("POST", "/restaurants", { token: admin.token, body: { name: "Runtime Burgers", cuisines: ["burgers"], ownerId: String(vendor.user._id) } });
    check("admin creates a restaurant owned by the vendor", r.status === 201 && r.body.restaurant.ownerId === String(vendor.user._id), `status ${r.status}`);
    const restaurantId = r.body?.restaurant?._id;
    r = await api("POST", `/restaurants/${restaurantId}/branches`, {
        token: vendor.token,
        body: { name: "Zamalek", address: { line1: "26 July Street", city: "Cairo" }, phone: "+20 2 0000 0000", servesZones: [zoneId], preparationMinutes: 15 },
    });
    check("vendor opens a branch serving the zone", r.status === 201 && r.body.branch.canTakeOrders === true, `status ${r.status}`);
    const branchId = r.body?.branch?._id;

    const burger = await Product.create({
        branchId,
        name: "Smash Burger",
        description: "Two patties",
        price: 120,
        quantity: 10,
        category: burgers._id,
        image: { url: "https://cdn/b.png", id: "b" },
        optionGroups: [{ name: "Size", minSelect: 1, maxSelect: 1, options: [{ name: "Single", priceDelta: 0 }, { name: "Double", priceDelta: 60 }] }],
    });
    const size = burger.optionGroups[0];

    console.log("\nBROWSING (public)");
    r = await api("GET", `/restaurants?zoneId=${zoneId}`);
    check("restaurants delivering to the zone", r.status === 200 && r.body.restaurants.some((x) => x._id === restaurantId));
    r = await api("GET", `/restaurants/branches/${branchId}/menu`);
    check("branch menu grouped by category", r.status === 200 && r.body.sections[0]?.category?.name === "Burgers");
    r = await api("GET", "/search?q=burger");
    check("search finds the restaurant and the dish", r.status === 200 && r.body.restaurants.length === 1 && r.body.products.length === 1);

    console.log("\nORDERING (customer)");
    r = await api("POST", "/addresses", { token: customer.token, body: { label: "home", line1: "12 Brazil Street", city: "Cairo", zoneId } });
    check("customer saves an address", r.status === 201 && r.body.address.isDefault === true);
    const addressId = r.body?.address?._id;
    r = await api("POST", "/cart/items", { token: customer.token, body: { productId: String(burger._id), quantity: 2, selections: [{ groupId: String(size._id), optionIds: [String(size.options[1]._id)] }] } });
    check("adds a configured burger to the basket", r.status === 200 && r.body.cart.items[0]?.unitPrice === 180, `unitPrice ${r.body?.cart?.items?.[0]?.unitPrice}`);
    r = await api("GET", `/cart?addressId=${addressId}`, { token: customer.token });
    check("basket priced with delivery", r.body?.totals?.totalPrice === 385 && r.body.canCheckout === true, JSON.stringify(r.body?.totals ?? r.body));

    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "card" } });
    check("card checkout with no route to Stripe fails cleanly (502)", r.status === 502 && r.body.error.code === "PAYMENT_PROVIDER_UNAVAILABLE", `status ${r.status}`);
    check("...and leaves no order behind", (await Order.countDocuments({})) === 0);

    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "cash", notes: "Ring twice" }, headers: { "Idempotency-Key": "runtime-check-0001" } });
    check("cash checkout places the order", r.status === 201 && r.body.order.totalPrice === 385, `status ${r.status}`);
    const orderId = r.body?.order?._id;
    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "cash" }, headers: { "Idempotency-Key": "runtime-check-0001" } });
    check("a retried request answers the same order", r.status === 200 && r.body.duplicate === true && r.body.order._id === orderId);
    check("stock was taken once", (await Product.findById(burger._id)).quantity === 8);

    console.log("\nFULFILMENT (vendor, driver)");
    r = await api("GET", "/order/manage?status=pending", { token: vendor.token });
    check("the order is in the vendor's queue", r.status === 200 && r.body.orders.some((o) => o._id === orderId));

    // The customer's tracking screen, live over Socket.IO on the same port.
    const { io } = require("socket.io-client");
    const live = io(BASE, { path: "/realtime", auth: { token: customer.token }, transports: ["websocket"], reconnection: false });
    const liveReady = await new Promise((resolve) => {
        live.once("connect", () => resolve(true));
        live.once("connect_error", () => resolve(false));
        setTimeout(() => resolve(false), 5000);
    });
    check("customer connects to /realtime with the session token", liveReady);
    const ack = liveReady ? await live.timeout(5000).emitWithAck("order:subscribe", orderId).catch(() => null) : null;
    check("...and subscribes to the order", ack?.ok === true && ack.order.orderStatus === "pending");
    const heard = new Promise((resolve) => {
        live.on("order.updated", (s) => s.event === "processing" && resolve(s));
        setTimeout(() => resolve(null), 5000);
    });

    r = await api("PATCH", `/order/manage/${orderId}/status`, { token: vendor.token, body: { status: "processing" } });
    check("vendor accepts", r.status === 200 && r.body.order.orderStatus === "processing");
    const signal = await heard;
    check("the customer's screen hears it live", signal?.orderStatus === "processing", JSON.stringify(signal?.event ?? null));
    live.disconnect();
    r = await api("PATCH", "/driver/me", { token: driver.token, body: { onShift: true, vehicle: "motorcycle" } });
    check("driver goes on shift", r.status === 200 && r.body.driver.onShift === true);
    r = await api("PUT", `/order/manage/${orderId}/driver`, { token: vendor.token, body: { driverId: String(driver.user._id) } });
    check("vendor assigns the driver", r.status === 200 && r.body.order.delivery?.driverId === String(driver.user._id));
    r = await api("PATCH", `/order/driver/${orderId}/status`, { token: driver.token, body: { status: "out_for_delivery" } });
    check("driver picks up", r.status === 200 && r.body.order.orderStatus === "out_for_delivery");
    r = await api("PUT", "/driver/me/location", { token: driver.token, body: { lat: 30.0631, lng: 31.2201, heading: 45 } });
    check("driver reports a position, shared for the order", r.status === 200 && r.body.sharedWithOrders === 1, `status ${r.status}`);
    r = await api("GET", `/order/${orderId}/tracking`, { token: customer.token });
    check("customer tracks the driver on the map", r.status === 200 && r.body.tracking.driverLocation?.lat === 30.0631, `status ${r.status}`);
    r = await api("PATCH", `/order/driver/${orderId}/status`, { token: driver.token, body: { status: "delivered" } });
    check("driver delivers and collects cash", r.status === 200 && r.body.order.paymentStatus === "paid" && r.body.order.cashToCollect === 0);

    console.log("\nAFTERWARDS");
    r = await api("GET", `/order/${orderId}`, { token: customer.token });
    check("customer sees the full timeline", r.body?.order?.timeline?.map((t) => t.status).join(">") === "pending>processing>out_for_delivery>delivered");
    r = await api("POST", `/reviews/product/${burger._id}`, { token: customer.token, body: { rating: 5, comment: "Great" } });
    check("customer reviews the burger", r.status === 201);
    r = await api("GET", `/restaurants/${restaurantId}`);
    check("restaurant rating is folded", r.body?.restaurant?.rating?.count === 1 && r.body.restaurant.rating.average === 5);
    r = await api("GET", "/reports/dashboard", { token: vendor.token });
    check("vendor dashboard counts the revenue", r.status === 200 && r.body.summary.revenue === 385, JSON.stringify(r.body?.summary?.revenue));
    r = await api("GET", "/reports/dashboard", { token: admin.token });
    check("admin dashboard includes platform counts", r.status === 200 && r.body.platform?.restaurants === 1);
    r = await api("GET", "/notifications/unread-count", { token: customer.token });
    check("customer was notified at each step", r.status === 200 && r.body.unreadCount >= 4, `unread ${r.body?.unreadCount}`);
    r = await api("GET", "/audit?entity=order", { token: admin.token });
    check("operator moves are in the audit log", r.status === 200 && r.body.events.length >= 3);

    r = await api("POST", `/order/${orderId}/reorder`, { token: customer.token, body: {} });
    check("customer orders it again: the basket is refilled", r.status === 200 && r.body.added === 2 && r.body.skipped.length === 0, `status ${r.status}`);
    r = await api("GET", "/banners");
    check("home-screen banners are served", r.status === 200 && Array.isArray(r.body.banners), `status ${r.status}`);

    console.log("\nFINANCE");
    r = await api("GET", `/finance/restaurants/${restaurantId}`, { token: vendor.token });
    check("the delivery booked the restaurant's earning (items less 15% commission)", r.status === 200 && r.body.balance === 306, JSON.stringify(r.body?.balance));
    r = await api("GET", "/finance/drivers/me", { token: driver.token });
    check("the driver owes the cash taken at the door", r.status === 200 && r.body.balance === -385 && r.body.status === "receivable", JSON.stringify(r.body?.balance));
    r = await api("POST", `/finance/drivers/${driver.user._id}/collections`, { token: admin.token, body: { amount: 385, reference: "RUNTIME-CASH-1" } });
    check("admin records the cash handed in; the driver is settled", r.status === 201 && r.body.balance.status === "settled", `status ${r.status}`);
    r = await api("GET", "/finance/summary", { token: admin.token });
    check("finance summary splits the order", r.status === 200 && r.body.delivered.commission === 54 && r.body.delivered.platformEarnings === 79, JSON.stringify(r.body?.delivered));

    console.log("\nRATINGS, SUPPORT, WALLET");
    r = await api("POST", `/order/${orderId}/rating`, { token: customer.token, body: { restaurant: 5, driver: 5, comment: "Hot and fast" } });
    check("customer rates the restaurant and the driver", r.status === 200 && r.body.order.rating?.driver === 5, `status ${r.status}`);
    r = await api("POST", "/issues", { token: customer.token, body: { orderId, category: "missing_item", description: "The sauce was missing" } });
    check("customer reports a problem with the order", r.status === 201 && r.body.issue.status === "open", `status ${r.status}`);
    const issueId = r.body?.issue?._id;
    r = await api("POST", `/issues/${issueId}/messages`, { token: vendor.token, body: { body: "Sorry - we will make it right" } });
    check("the restaurant answers in the thread", r.status === 201 && r.body.issue.status === "in_review", `status ${r.status}`);
    r = await api("POST", `/issues/${issueId}/resolve`, { token: admin.token, body: { type: "wallet_credit", amount: 50, chargeTo: "restaurant" } });
    check("support credits the wallet at the restaurant's cost", r.status === 200 && r.body.issue.status === "resolved", `status ${r.status}`);
    r = await api("GET", "/wallet", { token: customer.token });
    check("the credit is in the customer's wallet, with an invitation code", r.status === 200 && r.body.wallet.balance === 50 && /^[A-Z0-9]{7}$/.test(r.body.wallet.referralCode ?? ""), JSON.stringify(r.body?.wallet));
    r = await api("GET", `/finance/restaurants/${restaurantId}`, { token: vendor.token });
    check("the restaurant's balance carries the complaint", r.status === 200 && r.body.balance === 256, JSON.stringify(r.body?.balance));
    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "cash", useWallet: true } });
    check("the reordered basket is paid partly from the wallet", r.status === 201 && r.body.order.walletApplied === 50 && r.body.order.cashToCollect === r.body.order.totalPrice - 50, `status ${r.status}`);
    const secondOrder = r.body?.order?._id;
    r = await api("POST", `/order/${secondOrder}/cancel`, { token: customer.token, body: { reason: "Ordered twice" } });
    r = await api("GET", "/wallet", { token: customer.token });
    check("cancelling gives the wallet part back", r.body?.wallet?.balance === 50, JSON.stringify(r.body?.wallet?.balance));

    console.log("\nMENU SECTIONS, ACCOUNTS, JOBS");
    r = await api("POST", `/restaurants/${restaurantId}/sections`, { token: vendor.token, body: { name: "Signature burgers", nameAr: "برجر مميز" } });
    check("vendor adds a menu section", r.status === 201, `status ${r.status}`);
    const sectionId = r.body?.section?._id;
    r = await api("PATCH", `/products/${burger._id}`, { token: vendor.token, body: { sectionId } });
    check("...and places the burger in it", r.status === 200 && r.body.product.sectionId === sectionId, `status ${r.status}`);
    r = await api("GET", `/restaurants/branches/${branchId}/menu`);
    check("the menu follows the restaurant's sections", r.status === 200 && r.body.layout === "sections" && r.body.sections[0]?.section?.name === "Signature burgers");
    r = await api("POST", "/auth/phone/send-code", { token: customer.token, body: { phone: "+20 100 555 1234" } });
    check("a phone verification code is sent (log provider in development)", r.status === 200 && /1234$/.test(r.body.phone ?? ""), `status ${r.status}`);
    r = await api("GET", "/auth/social/providers");
    check("social sign-in is off until client ids are configured", r.status === 200 && r.body.providers.google === false && r.body.providers.apple === false);
    r = await api("GET", "/jobs", { token: admin.token });
    check("the background jobs are listed", r.status === 200 && r.body.jobs.length === 5, `status ${r.status}`);
    const leaver = await account("customer", "leaver").catch(() => null);
    r = leaver ? await api("DELETE", "/auth/me", { token: leaver.token, body: { password: "Passw0rdX" } }) : { status: 0 };
    check("an account is deleted from the app", r.status === 200, `status ${r.status}`);

    console.log("\nTEAMS, JOIN REQUESTS, COUPONS");
    const { RestaurantMember, RestaurantInvitation } = require(path.join(ROOT, "dist/modules/Team/team.model"));
    r = await api("POST", `/team/restaurants/${restaurantId}/invitations`, { token: vendor.token, body: { email: "newstaff@runtime.test" } });
    check("an invitation that cannot be emailed is refused cleanly (502)", r.status === 502 && r.body.error.code === "EMAIL_SEND_FAILED", `status ${r.status}`);
    check("...and leaves no open link", (await RestaurantInvitation.countDocuments({})) === 0);
    const staff = await account("vendor", "staff");
    await RestaurantMember.create({ restaurantId, userId: staff.user._id });
    r = await api("GET", "/restaurants/manage", { token: staff.token });
    check("a staff member sees the restaurant, marked staff, without its commission", r.status === 200 && r.body.restaurants[0]?.access === "staff" && r.body.restaurants[0]?.commissionRate === undefined);
    r = await api("GET", `/finance/restaurants/${restaurantId}`, { token: staff.token });
    check("...and is told money is the owner's", r.status === 403 && r.body.error.code === "OWNER_ONLY", `status ${r.status}`);
    r = await api("POST", "/join-requests", { body: { restaurantName: "Runtime Koshary", cuisines: ["egyptian"], city: "Cairo", contactName: "Hassan", email: "hassan@runtime.test", phone: "+201112223334" } });
    check("a restaurant asks to join (public form)", r.status === 201 && r.body.request.status === "pending", `status ${r.status}`);
    const joinId = r.body?.request?._id;
    r = await api("POST", `/join-requests/${joinId}/approve`, { token: admin.token, body: { commissionRate: 0.12 } });
    check("admin approves: the restaurant is created unlisted; the unsent invitation is reported", r.status === 200 && r.body.restaurant.isActive === false && r.body.invitationSent === false, `status ${r.status}`);
    r = await api("POST", "/coupon", { token: vendor.token, body: { code: "RUNTIME10", discountType: "percentage", discountValue: 10, expiresAt: new Date(Date.now() + 86_400_000).toISOString(), restaurantId } });
    check("the owner creates a coupon for their restaurant (no redemption ledger shown)", r.status === 201 && r.body.coupon.usage === undefined, `status ${r.status}`);

    console.log("\nCHANGE, CHAT, TIP");
    const single = [{ groupId: String(size._id), optionIds: [String(size.options[1]._id)] }];
    await api("POST", "/cart/items", { token: customer.token, body: { productId: String(burger._id), quantity: 1, selections: single } });
    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "cash" } });
    check("a new cash order is placed", r.status === 201 && r.body.order.totalPrice === 205, `status ${r.status}`);
    const thirdOrder = r.body?.order?._id;
    r = await api("PATCH", `/order/${thirdOrder}`, { token: customer.token, body: { items: [{ productId: String(burger._id), quantity: 2, selections: single }], notes: "Two after all" } });
    check("the customer changes it before it is accepted", r.status === 200 && r.body.difference === 180 && r.body.order.totalPrice === 385, `status ${r.status}`);
    await api("PATCH", `/order/manage/${thirdOrder}/status`, { token: staff.token, body: { status: "processing" } });
    r = await api("PUT", `/order/manage/${thirdOrder}/driver`, { token: staff.token, body: { driverId: String(driver.user._id) } });
    check("the restaurant's staff accept it and assign the driver", r.status === 200 && r.body.order.orderStatus === "processing", `status ${r.status}`);
    r = await api("POST", `/chat/orders/${thirdOrder}/messages`, { token: customer.token, body: { body: "Third floor, green door" } });
    check("the customer writes to the driver", r.status === 201, `status ${r.status}`);
    r = await api("GET", `/chat/orders/${thirdOrder}`, { token: driver.token });
    check("the driver reads it", r.status === 200 && r.body.chat.messages[0]?.body === "Third floor, green door");
    await api("PATCH", `/order/driver/${thirdOrder}/status`, { token: driver.token, body: { status: "out_for_delivery" } });
    await api("PATCH", `/order/driver/${thirdOrder}/status`, { token: driver.token, body: { status: "delivered" } });
    r = await api("POST", `/order/${thirdOrder}/tip`, { token: customer.token, body: { amount: 10, paymentMethod: "wallet" } });
    check("the customer tips the driver after delivery, from the wallet", r.status === 201 && r.body.order.afterTip?.status === "paid", `status ${r.status}`);
    r = await api("GET", "/wallet", { token: customer.token });
    check("...which takes it from the wallet once", r.body?.wallet?.balance === 40, JSON.stringify(r.body?.wallet?.balance));

    console.log("\nTWO RESTAURANTS, ONE BASKET");
    const { Restaurant, Branch } = require(path.join(ROOT, "dist/modules/Restaurant/restaurant.model"));
    const other = await Restaurant.create({ name: "Runtime Koshary Two", slug: "runtime-koshary-two", cuisines: ["egyptian"], isActive: true, createdBy: admin.user._id });
    const otherBranch = await Branch.create({ restaurantId: other._id, name: "Downtown", address: { line1: "Tahrir Square", city: "Cairo" }, phone: "+20 2 1111 2222", servesZones: [zoneId], openingHours: [], preparationMinutes: 10 });
    const koshary = await Product.create({ branchId: otherBranch._id, name: "Koshary", description: "Big bowl", price: 80, quantity: 10, category: burgers._id, image: { url: "https://cdn/k.png", id: "k" } });
    await api("POST", "/cart/items", { token: customer.token, body: { productId: String(burger._id), quantity: 1, selections: single } });
    r = await api("POST", "/cart/items", { token: customer.token, body: { productId: String(koshary._id), quantity: 2 } });
    check("adding from a second restaurant asks first", r.status === 409 && r.body.error.code === "CART_BRANCH_MISMATCH");
    r = await api("POST", "/cart/items", { token: customer.token, body: { productId: String(koshary._id), quantity: 2, addToGroup: true } });
    check("...and with addToGroup the basket holds both, part by part", r.status === 200 && r.body.cart.groups.length === 2, `status ${r.status}`);
    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "card" } });
    check("one card payment for both fails cleanly without Stripe (502)", r.status === 502, `status ${r.status}`);
    check("...and leaves no unpaid checkout behind", (await Order.countDocuments({ paymentMethod: "card", paymentStatus: "unpaid" })) === 0);
    r = await api("POST", "/order/checkout", { token: customer.token, body: { addressId, paymentMethod: "cash", tip: 10 } });
    check("cash checkout places one order per restaurant, sharing a group", r.status === 201 && r.body.orders?.length === 2 && r.body.orders.every((o) => o.group?.id === r.body.groupId && o.tip === 5), `status ${r.status}`);

    console.log("\nEDGES");
    r = await api("POST", "/order/webhook", { rawBody: JSON.stringify({ type: "checkout.session.completed" }), headers: { "stripe-signature": "t=1,v1=forged" } });
    check("webhook rejects a forged signature", r.status === 400 && r.body.error.code === "INVALID_SIGNATURE");
    r = await api("GET", "/order/manage", { token: customer.token });
    check("customers cannot read the order queue", r.status === 403);
    r = await api("GET", "/api-docs/");
    check("API documentation is served", r.status === 200 || r.status === null);

    console.log(`\n${passed} passed, ${failed} failed`);
    await mongoose.disconnect();
    app.killedOnPurpose = true;
    app.kill("SIGTERM");
    db.kill("SIGTERM");
    process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
