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
    if (typeof req.url === "string" && req.url.startsWith("/api")) {
        req.url = req.url.slice(4) || "/";
    }
    return app(req, res);
}
