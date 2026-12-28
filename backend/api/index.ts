// Vercel entry for the food API.
// Every request under /api/* lands here; the /api prefix is stripped so the
// existing Express routes (/auth, /products, /health ...) answer unchanged.
// Mongo is connected once per function instance; the listener, Socket.IO and
// the background jobs in src/server.ts are not used on Vercel.
import mongoose from "mongoose";

import app from "../src/app";
import { env } from "../src/config/env";

let connecting: Promise<typeof mongoose> | null = null;

async function ensureDb(): Promise<void> {
    if (mongoose.connection.readyState === 1) return;
    if (!connecting) {
        connecting = mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
    }
    try {
        await connecting;
    } finally {
        connecting = null;
    }
}

export default async function handler(req: any, res: any): Promise<void> {
    await ensureDb();
    const url: string = typeof req.url === "string" ? req.url : "/";
    const queryAt = url.indexOf("?");
    const search = queryAt >= 0 ? url.slice(queryAt + 1) : "";
    const params = new URLSearchParams(search);
    // The host routes every /api/* request here and passes the real path as
    // ?path=..., so rebuild the path Express expects and drop the routing keys.
    const forwarded = params.getAll("path");
    if (forwarded.length) {
        const rest = new URLSearchParams();
        params.forEach((value, key) => {
            if (!key.includes("path")) rest.append(key, value);
        });
        const suffix = rest.toString();
        // A path may arrive as "api/health" when the host keeps the prefix.
        const target = forwarded[0].replace(/^\/+/, "").replace(/^api\//, "");
        req.url = "/" + target + (suffix ? "?" + suffix : "");
    } else if (url.startsWith("/api")) {
        req.url = url.slice(4) || "/";
    }
    return app(req, res);
}
