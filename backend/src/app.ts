import express, { Request, Response } from "express";
import cors, { CorsOptions } from "cors";
import helmet from "helmet";
import morgan from "morgan";
import mongoSanitize from "express-mongo-sanitize";
import mongoose from "mongoose";
// @ts-ignore - swagger-ui-express ships no types
import swaggerUi from "swagger-ui-express";

import authRouter from "./modules/Auth/auth.router";
import productsRouter from "./modules/Product/product.router";
import categoryiesRouter from "./modules/Category/category.router";
import cartRouter from "./modules/Cart/cart.router";
import orderRouter from "./modules/Order/order.router";
import ratingRouter from "./modules/Rating/rating.router";
import couponRouter from "./modules/Coupon/coupon.router";
import reviewsRouter from "./modules/Reviews/reviews.router";
import driverRouter from "./modules/Driver/driver.router";
import auditRouter from "./modules/Audit/audit.router";
import settingsRouter from "./modules/Settings/settings.router";
import deliveryRouter from "./modules/Delivery/delivery.router";
import restaurantRouter from "./modules/Restaurant/restaurant.router";
import addressRouter from "./modules/Address/address.router";
import favoriteRouter from "./modules/Favorite/favorite.router";
import searchRouter from "./modules/Search/search.router";
import notificationRouter from "./modules/Notification/notification.router";
import reportRouter from "./modules/Report/report.router";
import financeRouter from "./modules/Finance/finance.router";
import bannerRouter from "./modules/Banner/banner.router";
import jobsRouter from "./modules/Jobs/jobs.router";
import walletRouter from "./modules/Wallet/wallet.router";
import issueRouter from "./modules/Issue/issue.router";
import teamRouter from "./modules/Team/team.router";
import joinRequestRouter from "./modules/JoinRequest/join-request.router";
import chatRouter from "./modules/Chat/chat.router";
import { stripeWebhook } from "./modules/Order/order.controller";
import swaggerSpec from "./utils/swagger";

import { allowedOrigins, env, isProduction } from "./config/env";
import { errorHandler, notFoundHandler } from "./common/middlewares/error-handler";
import { globalLimiter } from "./common/middlewares/rate-limiters";

const app = express();

let connecting: Promise<typeof mongoose> | null = null;

// Behind a reverse proxy the client IP arrives in X-Forwarded-For; the rate
// limiter needs it. Only trusted in production, where such a proxy exists.
app.set("trust proxy", isProduction ? 1 : false);

app.use(helmet());

// ---------------------------------------------------------------------------
// CORS (SEC-05): an explicit allow-list in production, permissive in development.
// ---------------------------------------------------------------------------
const corsOptions: CorsOptions = {
    origin(origin, callback) {
        // Same-origin / server-to-server requests carry no Origin header.
        if (!origin) return callback(null, true);
        if (allowedOrigins.length === 0) {
            // Dev/test convenience only - ALLOWED_ORIGINS is required in production.
            return callback(null, !isProduction);
        }
        return callback(null, allowedOrigins.includes(origin));
    },
    credentials: true,
};
app.use(cors(corsOptions));

// ---------------------------------------------------------------------------
// BUG-11: Stripe verifies the webhook signature against the exact bytes it sent.
// This raw parser MUST be mounted before express.json(), otherwise the JSON
// parser consumes the stream first and the signature can never match.
// body-parser marks the request as parsed, so express.json() below skips it.
// ---------------------------------------------------------------------------
app.use("/order/webhook", express.raw({ type: () => true, limit: "1mb" }));

// On a serverless host the process is created per request and nothing runs the
// listener in server.ts, so the connection is opened here on first use instead.
app.use(async (_req, _res, next) => {
    if (mongoose.connection.readyState !== 1) {
        if (!connecting) {
            connecting = mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
        }
        try {
            await connecting;
        } catch {
            /* the route below reports the failure */
        } finally {
            connecting = null;
        }
    }
    next();
});

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// Strips $-prefixed and dotted keys -> blocks NoSQL operator injection.
app.use(mongoSanitize());

// NOTE: `xss-clean` was removed here. It is unmaintained (last release 2019) and
// it rewrote request payloads in place *before* validation, corrupting legitimate
// data - e.g. the password "P@ss<word>&more" was stored as "P@ss&lt;word>&more",
// and it escapes "<" but not ">", so the protection was partial anyway. For a
// JSON API, escaping belongs at render time in the client; NoSQL injection is
// covered by express-mongo-sanitize above and payload shape by Joi validation.

app.use(morgan(isProduction ? "combined" : "dev", { skip: () => env.NODE_ENV === "test" }));

// The Stripe webhook sits BEFORE the global limiter: it is authenticated by its
// signature, and Stripe delivers from a small shared set of addresses, so a busy
// hour of events would otherwise be answered 429 and settlement delayed by
// Stripe's retry back-off.
app.post("/order/webhook", stripeWebhook);

app.use(globalLimiter);

// ---------------------------------------------------------------------------
// Health probe - reports the real database state, not just "process is alive".
// ---------------------------------------------------------------------------
app.get("/health", (_req: Request, res: Response) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        status: ready ? "ok" : "degraded",
        db: mongoose.STATES[mongoose.connection.readyState],
        uptime: Math.round(process.uptime()),
    });
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.use("/auth", authRouter);
app.use("/products", productsRouter);
// `/categories` is the canonical path; `/categoryies` (the original spelling)
// stays mounted so existing clients keep working, and is marked deprecated in
// the API document.
app.use("/categories", categoryiesRouter);
app.use("/categoryies", categoryiesRouter);
app.use("/cart", cartRouter);
app.use("/order", orderRouter);
app.use("/rating", ratingRouter);
app.use("/coupon", couponRouter);
app.use("/reviews", reviewsRouter);
app.use("/driver", driverRouter);
app.use("/audit", auditRouter);
app.use("/settings", settingsRouter);
app.use("/delivery", deliveryRouter);
app.use("/restaurants", restaurantRouter);
app.use("/addresses", addressRouter);
app.use("/favorites", favoriteRouter);
app.use("/search", searchRouter);
app.use("/notifications", notificationRouter);
app.use("/reports", reportRouter);
app.use("/finance", financeRouter);
app.use("/banners", bannerRouter);
app.use("/jobs", jobsRouter);
app.use("/wallet", walletRouter);
app.use("/issues", issueRouter);
app.use("/team", teamRouter);
app.use("/join-requests", joinRequestRouter);
app.use("/chat", chatRouter);

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// 404 for anything unmatched, then the single central error handler.
// (The old file also registered a route *after* `export default app` and after
// the catch-all, which made it unreachable; it has been removed.)
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
