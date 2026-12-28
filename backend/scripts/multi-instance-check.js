/**
 * Runs TWO instances of the compiled server against one database and one
 * Redis, and checks that they behave as one platform:
 *
 *   npm run verify:multi-instance        (builds first; needs `redis-server` on PATH)
 *
 *  - an order placed and accepted through instance B reaches the customer's
 *    socket held by instance A (Socket.IO Redis adapter);
 *  - signing out everywhere through B closes the customer's socket on A
 *    (remote disconnect through the adapter);
 *  - failed logins spread across A and B share one rate-limit budget;
 *  - a driver's position throttle holds across instances.
 */
const { spawn } = require("child_process");
const crypto = require("crypto");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DB_PORT = 27381;
const REDIS_PORT = 6391;
const PORTS = { A: 3481, B: 3482 };
const base = (which) => `http://127.0.0.1:${PORTS[which]}`;

const ENV = {
    ...process.env,
    NODE_ENV: "development",
    MONGO_URI: `mongodb://127.0.0.1:${DB_PORT}/multi-instance-check`,
    JWT_SECRET: "multi-instance-check-secret-long-enough-32",
    JWT_EXPIRES_IN: "1d",
    BEARER_TOKEN: "Bearer ",
    SALT_ROUNDS: "4",
    APP_URL: "http://127.0.0.1:3481",
    CLIENT_URL: "http://localhost:5173",
    ALLOWED_ORIGINS: "",
    EMAIL: "multi@example.com",
    PASS: "x",
    CLOUD_NAME: "c",
    API_KEY: "k",
    API_SECRET: "s",
    FOLDER_CLOUD_NAME: "f",
    STRIPE_SECRET_KEY: "sk_test_multi_instance_check_not_real",
    STRIPE_WEBHOOK_SECRET: "whsec_multi_instance_check",
    REDIS_URL: `redis://127.0.0.1:${REDIS_PORT}`,
    JOBS_ENABLED: "false",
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

const api = async (which, method, url, { token, body } = {}) => {
    const res = await fetch(`${base(which)}${url}`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
};

const children = [];
const stopAll = () => children.forEach((c) => c.kill("SIGTERM"));

(async () => {
    const redis = spawn("redis-server", ["--port", String(REDIS_PORT), "--save", "", "--appendonly", "no"], { stdio: ["ignore", "pipe", "pipe"] });
    children.push(redis);
    await waitFor(redis, "Ready to accept connections", 20000);
    const db = spawn(process.execPath, [path.join(ROOT, "tests/setup/mongo-server.js"), String(DB_PORT)], { stdio: ["ignore", "pipe", "pipe"] });
    children.push(db);
    await waitFor(db, "READY", 60000);
    console.log(`redis on ${REDIS_PORT}, database on ${DB_PORT}`);

    for (const which of ["A", "B"]) {
        const app = spawn(process.execPath, [path.join(ROOT, "dist/server.js")], { cwd: ROOT, env: { ...ENV, PORT: String(PORTS[which]) }, stdio: ["ignore", "pipe", "pipe"] });
        children.push(app);
        await waitFor(app, "Server running", 60000);
        console.log(`instance ${which} up on ${PORTS[which]}`);
    }

    const mongoose = require(path.join(ROOT, "node_modules/mongoose"));
    const bcrypt = require(path.join(ROOT, "node_modules/bcryptjs"));
    const jwt = require(path.join(ROOT, "node_modules/jsonwebtoken"));
    const { User } = require(path.join(ROOT, "dist/modules/Auth/auth.model"));
    const { Token } = require(path.join(ROOT, "dist/models/token.model"));
    const { Category } = require(path.join(ROOT, "dist/modules/Category/category.model"));
    const { Product } = require(path.join(ROOT, "dist/modules/Product/product.model"));
    const { DeliveryZone } = require(path.join(ROOT, "dist/modules/Delivery/delivery.model"));
    const { Restaurant, Branch } = require(path.join(ROOT, "dist/modules/Restaurant/restaurant.model"));
    const { Address } = require(path.join(ROOT, "dist/modules/Address/address.model"));
    const { DriverProfile } = require(path.join(ROOT, "dist/modules/Driver/driver.model"));
    await mongoose.connect(ENV.MONGO_URI);

    const account = async (role) => {
        const user = await User.create({ userName: `${role}multi`, email: `${role}@multi.test`, password: await bcrypt.hash("Passw0rdX", 4), isConfirmed: true, role, phone: "+201000000000" });
        const token = jwt.sign({ userId: String(user._id), role }, ENV.JWT_SECRET, { algorithm: "HS256", expiresIn: "1d", jwtid: crypto.randomUUID() });
        await Token.create({ token: crypto.createHash("sha256").update(token).digest("hex"), user: user._id, expiredAt: new Date(Date.now() + 86_400_000) });
        return { user, token };
    };
    const [vendor, customer, driver] = await Promise.all(["vendor", "customer", "driver"].map(account));
    const zone = await DeliveryZone.create({ name: "Zamalek", city: "Cairo", fee: 20, minimumOrder: 0, etaMinutes: 20 });
    const restaurant = await Restaurant.create({ name: "Multi Burgers", slug: "multi-burgers", ownerId: vendor.user._id, cuisines: ["burgers"], isActive: true });
    const branch = await Branch.create({
        restaurantId: restaurant._id,
        name: "Zamalek",
        address: { line1: "26 July Street", city: "Cairo", location: { lat: 30.06, lng: 31.22 } },
        phone: "+20 2 0000 0000",
        servesZones: [zone._id],
        preparationMinutes: 15,
        openingHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "00:00", close: "23:59" })),
    });
    const category = await Category.create({ name: "Burgers", image: { url: "u", id: "i" } });
    const burger = await Product.create({ branchId: branch._id, name: "Smash", description: "Two patties", price: 100, quantity: 10, category: category._id, image: { url: "https://cdn/b.png", id: "b" } });
    const address = await Address.create({ userId: customer.user._id, label: "home", line1: "12 Brazil Street", city: "Cairo", zoneId: zone._id, phone: "+201000000001", isDefault: true });
    await DriverProfile.create({ userId: driver.user._id, isActive: true, onShift: true });
    console.log("seeded\n");

    console.log("REALTIME ACROSS INSTANCES");
    const { io } = require("socket.io-client");
    const live = io(base("A"), { path: "/realtime", auth: { token: customer.token }, transports: ["websocket"], reconnection: false });
    const connected = await new Promise((resolve) => {
        live.once("connect", () => resolve(true));
        live.once("connect_error", () => resolve(false));
        setTimeout(() => resolve(false), 5000);
    });
    check("customer's socket is held by instance A", connected);
    const heard = new Promise((resolve) => {
        live.on("order.updated", (s) => s.event === "processing" && resolve(s));
        setTimeout(() => resolve(null), 8000);
    });

    let r = await api("B", "POST", "/cart/items", { token: customer.token, body: { productId: String(burger._id), quantity: 1 } });
    r = await api("B", "POST", "/order/checkout", { token: customer.token, body: { addressId: String(address._id), paymentMethod: "cash" } });
    check("the order is placed through instance B", r.status === 201, `status ${r.status}`);
    const orderId = r.body?.order?._id;
    r = await api("B", "PATCH", `/order/manage/${orderId}/status`, { token: vendor.token, body: { status: "processing" } });
    check("the restaurant accepts it through instance B", r.status === 200, `status ${r.status}`);
    const signal = await heard;
    check("the customer's socket on A hears it", signal?.orderStatus === "processing", JSON.stringify(signal?.event ?? null));

    const ended = new Promise((resolve) => {
        live.once("session.ended", () => resolve(true));
        setTimeout(() => resolve(false), 8000);
    });
    const closed = new Promise((resolve) => {
        live.once("disconnect", () => resolve(true));
        setTimeout(() => resolve(false), 8000);
    });
    r = await api("B", "POST", "/auth/logout-all", { token: customer.token });
    check("signing out everywhere through B ...", r.status === 200, `status ${r.status}`);
    check("... tells the socket on A", await ended);
    check("... and closes it", await closed);

    console.log("\nSHARED LIMITS");
    const statuses = [];
    for (let i = 0; i < 11; i += 1) {
        const res = await api(i % 2 ? "B" : "A", "POST", "/auth/login", { body: { email: "nobody@multi.test", password: "wrong-password" } });
        statuses.push(res.status);
    }
    check("10 failed logins spread across A and B are allowed ...", statuses.slice(0, 10).every((s) => s === 401), statuses.join(","));
    check("... and the 11th, on either instance, is refused", statuses[10] === 429, String(statuses[10]));

    const fix = (which) =>
        new Promise((resolve) => {
            const s = io(base(which), { path: "/realtime", auth: { token: driver.token }, transports: ["websocket"], reconnection: false });
            s.once("connect", async () => {
                const ack = await s.timeout(5000).emitWithAck("driver:location", { lat: 30.06, lng: 31.22 }).catch(() => null);
                s.disconnect();
                resolve(ack);
            });
            s.once("connect_error", () => resolve(null));
        });
    const [first, second] = await Promise.all([fix("A"), fix("B")]);
    const outcomes = [first, second].map((a) => (a?.ok ? "ok" : a?.error?.code ?? "none")).sort();
    check("a driver reporting through A and B in the same second is throttled once for the platform", outcomes.join(",") === "TOO_FREQUENT,ok", outcomes.join(","));

    console.log(`\n${passed} passed, ${failed} failed`);
    await mongoose.disconnect();
    stopAll();
    process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
    console.error(error);
    stopAll();
    process.exit(1);
});
