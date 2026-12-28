import { createLogger, format, transports, Logger } from "winston";
import "winston-mongodb";
import { env, isProduction, isTest } from "../config/env";

/**
 * The MongoDB transport used to read process.env.MONGO_URI at import time, before
 * dotenv had run, so it silently fell back to mongodb://localhost:27017/food-app
 * and logs went to the wrong database (BUG-14). It now reads the validated config,
 * and is skipped entirely under tests so no test needs a live database to log.
 */
/**
 * Typed as winston's own transport list (the element type of `Logger.transports`)
 * instead of letting the array infer from its first element, a Console transport:
 * the MongoDB transport is pushed below, and an inferred Console-only type
 * rejects it. `winston-mongodb` ships its own typings, which augment
 * `winston.transports` with `MongoDB`, so no cast or @types package is needed.
 */
type LogTransport = Logger["transports"][number];
const logTransports: LogTransport[] = [
    new transports.Console({
        format: isProduction
            ? format.combine(format.timestamp(), format.json())
            : format.combine(format.colorize(), format.timestamp({ format: "HH:mm:ss" }), format.simple()),
        silent: isTest,
    }),
];

if (!isTest) {
    logTransports.push(
        new transports.MongoDB({
            db: env.MONGO_URI,
            collection: "logs",
            level: "warn", // only warnings and errors are persisted
            tryReconnect: true,
        })
    );
}

const logger = createLogger({
    level: isProduction ? "info" : "debug",
    format: format.combine(format.timestamp(), format.errors({ stack: true }), format.json()),
    transports: logTransports,
    exitOnError: false,
});

export default logger;
