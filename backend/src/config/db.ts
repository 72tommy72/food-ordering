import mongoose from "mongoose";
import { env } from "./env";
import logger from "../utils/logger";

/**
 * The previous version swallowed the connection error in a `.catch(console.log)`,
 * so the HTTP server started and served every request as a 500. It now rejects,
 * and server.ts refuses to listen.
 */
export const connectDB = async (): Promise<typeof mongoose> => {
    mongoose.connection.on("error", (err) => logger.error(`MongoDB connection error: ${err.message}`));
    mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));

    const conn = await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
    logger.info(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
};

export const disconnectDB = async (): Promise<void> => {
    await mongoose.connection.close();
};

export default connectDB;
