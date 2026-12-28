/**
 * Single source of truth for configuration.
 *
 * Importing this module validates the whole environment. If anything required is
 * missing or malformed the process exits immediately with a readable report -
 * the application never boots half-configured.
 *
 * NOTE ON LEGACY NAMES: earlier code read three different spellings for the same
 * concept (ENVIROMENT / ENVIRONMENT / NODE_ENV, DEV_URL / DEV_DOMAIN /
 * PRODUCTION_URL / PRODUCTION_DOMAIN / PRODUCTION_DEV_DOMAIN). The canonical
 * names are below; the old spellings are still accepted as fallbacks so an
 * existing .env keeps working, but .env.example documents only the new ones.
 */
import Joi from "joi";

const pick = (...names: string[]): string | undefined => {
    for (const n of names) {
        const v = process.env[n];
        if (v !== undefined && v !== "") return v;
    }
    return undefined;
};

const raw = {
    NODE_ENV: pick("NODE_ENV", "ENVIRONMENT", "ENVIROMENT") ?? "development",
    PORT: pick("PORT"),

    MONGO_URI: pick("MONGO_URI", "DATABASE_URL", "MONGO_URL"),

    JWT_SECRET: pick("JWT_SECRET"),
    JWT_EXPIRES_IN: pick("JWT_EXPIRES_IN"),
    BEARER_TOKEN: pick("BEARER_TOKEN"),
    SALT_ROUNDS: pick("SALT_ROUNDS"),

    APP_URL: pick("APP_URL", "DEV_URL", "DEV_DOMAIN", "PRODUCTION_URL", "PRODUCTION_DOMAIN", "PRODUCTION_DEV_DOMAIN"),
    CLIENT_URL: pick("CLIENT_URL"),
    ALLOWED_ORIGINS: pick("ALLOWED_ORIGINS"),

    EMAIL: pick("EMAIL", "EMAIL_USER"),
    PASS: pick("PASS", "EMAIL_PASS"),
    SMTP_HOST: pick("SMTP_HOST"),
    SMTP_PORT: pick("SMTP_PORT"),
    SMTP_SECURE: pick("SMTP_SECURE"),
    MAIL_TRANSPORT: pick("MAIL_TRANSPORT"),
    MAIL_FROM: pick("MAIL_FROM"),
    BREVO_API_KEY: pick("BREVO_API_KEY"),
    BREVO_API_URL: pick("BREVO_API_URL"),

    CLOUD_NAME: pick("CLOUD_NAME"),
    API_KEY: pick("API_KEY"),
    API_SECRET: pick("API_SECRET"),
    FOLDER_CLOUD_NAME: pick("FOLDER_CLOUD_NAME"),

    STRIPE_SECRET_KEY: pick("STRIPE_SECRET_KEY"),
    STRIPE_WEBHOOK_SECRET: pick("STRIPE_WEBHOOK_SECRET"),

    FCM_PROJECT_ID: pick("FCM_PROJECT_ID"),
    FCM_CLIENT_EMAIL: pick("FCM_CLIENT_EMAIL"),
    FCM_PRIVATE_KEY: pick("FCM_PRIVATE_KEY"),

    JOBS_ENABLED: pick("JOBS_ENABLED"),

    SMS_PROVIDER: pick("SMS_PROVIDER"),
    TWILIO_ACCOUNT_SID: pick("TWILIO_ACCOUNT_SID"),
    TWILIO_AUTH_TOKEN: pick("TWILIO_AUTH_TOKEN"),
    TWILIO_FROM: pick("TWILIO_FROM"),
    SMS_WEBHOOK_URL: pick("SMS_WEBHOOK_URL"),
    SMS_WEBHOOK_TOKEN: pick("SMS_WEBHOOK_TOKEN"),

    GOOGLE_CLIENT_IDS: pick("GOOGLE_CLIENT_IDS"),
    APPLE_CLIENT_IDS: pick("APPLE_CLIENT_IDS"),

    REDIS_URL: pick("REDIS_URL"),
};

const isProd = raw.NODE_ENV === "production";

const schema = Joi.object({
    NODE_ENV: Joi.string().valid("development", "production", "test").required(),
    PORT: Joi.number().port().default(3000),

    MONGO_URI: Joi.string().pattern(/^mongodb(\+srv)?:\/\//).required()
        .messages({ "string.pattern.base": "MONGO_URI must start with mongodb:// or mongodb+srv://" }),

    JWT_SECRET: Joi.string().min(32).required()
        .messages({ "string.min": "JWT_SECRET must be at least 32 characters (generate with: openssl rand -hex 32)" }),
    JWT_EXPIRES_IN: Joi.string().default("1d"),
    BEARER_TOKEN: Joi.string().default("Bearer "),
    // Cheap costs are for the test suite only; production refuses anything below 10.
    SALT_ROUNDS: Joi.number().integer().min(isProd ? 10 : 4).max(15).default(10),

    APP_URL: Joi.string().uri().required(),
    CLIENT_URL: Joi.string().uri().required(),
    // In production an explicit allow-list is mandatory; in dev/test it may be omitted.
    ALLOWED_ORIGINS: isProd ? Joi.string().required() : Joi.string().allow("").default(""),

    EMAIL: Joi.string().email().required(),
    // Only the SMTP transport needs a mailbox password; with MAIL_TRANSPORT=brevo
    // mail leaves over HTTPS and PASS may stay empty.
    PASS: Joi.string()
        .when("MAIL_TRANSPORT", { is: "brevo", then: Joi.string().allow("").default(""), otherwise: Joi.string().required() }),
    SMTP_HOST: Joi.string().default("smtp.gmail.com"),
    SMTP_PORT: Joi.number().port().default(465),
    SMTP_SECURE: Joi.boolean().default(true),

    // How mail leaves the app: "smtp" (any host that allows 465/587), "brevo"
    // (Brevo's HTTPS API on 443, for hosts that block SMTP), or "auto" - brevo
    // when BREVO_API_KEY is set, otherwise smtp. Nothing here is required.
    MAIL_TRANSPORT: Joi.string().valid("smtp", "brevo", "auto").default("auto"),
    // Sender address; defaults to EMAIL. On Brevo it must be verified in the account.
    MAIL_FROM: Joi.string().email(),
    BREVO_API_KEY: Joi.string().when("MAIL_TRANSPORT", { is: "brevo", then: Joi.required() }),
    // Defaults to Brevo's transactional endpoint; http is a development convenience.
    BREVO_API_URL: Joi.string()
        .uri({ scheme: ["https", ...(isProd ? [] : ["http"])] })
        .default("https://api.brevo.com/v3/smtp/email"),

    CLOUD_NAME: Joi.string().required(),
    API_KEY: Joi.string().required(),
    API_SECRET: Joi.string().required(),
    FOLDER_CLOUD_NAME: Joi.string().default("food-app"),

    STRIPE_SECRET_KEY: Joi.string().required(),
    STRIPE_WEBHOOK_SECRET: isProd ? Joi.string().required() : Joi.string().allow("").default(""),

    // Push notifications (Firebase Cloud Messaging) - optional, but all three or none.
    FCM_PROJECT_ID: Joi.string(),
    FCM_CLIENT_EMAIL: Joi.string().email(),
    // Background jobs (auto-cancel, reminders, reconciliation). On unless switched off.
    JOBS_ENABLED: Joi.boolean().default(true),
    FCM_PRIVATE_KEY: Joi.string().pattern(/BEGIN (RSA )?PRIVATE KEY/).messages({ "string.pattern.base": "FCM_PRIVATE_KEY must be the service account's PEM private key" }),

    // Text messages (phone verification codes). "log" only records that a code
    // was sent (never the code) and is refused in production; "none" switches
    // phone verification off.
    SMS_PROVIDER: Joi.string()
        .valid(...(isProd ? ["twilio", "webhook", "none"] : ["twilio", "webhook", "log", "none"]))
        .default(isProd ? "none" : "log"),
    TWILIO_ACCOUNT_SID: Joi.string().when("SMS_PROVIDER", { is: "twilio", then: Joi.required() }),
    TWILIO_AUTH_TOKEN: Joi.string().when("SMS_PROVIDER", { is: "twilio", then: Joi.required() }),
    TWILIO_FROM: Joi.string().when("SMS_PROVIDER", { is: "twilio", then: Joi.required() }),
    SMS_WEBHOOK_URL: Joi.string().uri({ scheme: ["https", ...(isProd ? [] : ["http"])] }).when("SMS_PROVIDER", { is: "webhook", then: Joi.required() }),
    SMS_WEBHOOK_TOKEN: Joi.string(),

    // Sign in with Google / Apple: the OAuth client ids whose ID tokens are
    // accepted (comma-separated - web, Android and iOS clients). Unset = off.
    GOOGLE_CLIENT_IDS: Joi.string(),
    APPLE_CLIENT_IDS: Joi.string(),

    // Running more than one API instance: realtime events, rate limits and
    // throttles are shared through this Redis. Unset = one instance, in memory.
    REDIS_URL: Joi.string().uri({ scheme: ["redis", "rediss"] }),
})
    .and("FCM_PROJECT_ID", "FCM_CLIENT_EMAIL", "FCM_PRIVATE_KEY")
    .unknown(false);

const { value, error } = schema.validate(raw, { abortEarly: false, convert: true });

if (error) {
    // Only variable NAMES and rule violations are printed - never a value.
    const lines = error.details.map((d) => `  - ${d.path.join(".")}: ${d.message.replace(/"/g, "")}`);
    // eslint-disable-next-line no-console
    console.error(
        `\nInvalid environment configuration (${lines.length} problem${lines.length > 1 ? "s" : ""}):\n` +
        lines.join("\n") +
        `\n\nCopy .env.example to .env and fill in the missing values.\n`
    );
    process.exit(1);
}

export interface AppEnv {
    NODE_ENV: "development" | "production" | "test";
    PORT: number;
    MONGO_URI: string;
    JWT_SECRET: string;
    JWT_EXPIRES_IN: string;
    BEARER_TOKEN: string;
    SALT_ROUNDS: number;
    APP_URL: string;
    CLIENT_URL: string;
    ALLOWED_ORIGINS: string;
    EMAIL: string;
    PASS: string;
    SMTP_HOST: string;
    SMTP_PORT: number;
    SMTP_SECURE: boolean;
    MAIL_TRANSPORT: "smtp" | "brevo" | "auto";
    MAIL_FROM?: string;
    BREVO_API_KEY?: string;
    BREVO_API_URL: string;
    CLOUD_NAME: string;
    API_KEY: string;
    API_SECRET: string;
    FOLDER_CLOUD_NAME: string;
    STRIPE_SECRET_KEY: string;
    STRIPE_WEBHOOK_SECRET: string;
    FCM_PROJECT_ID?: string;
    FCM_CLIENT_EMAIL?: string;
    FCM_PRIVATE_KEY?: string;
    JOBS_ENABLED: boolean;
    SMS_PROVIDER: "twilio" | "webhook" | "log" | "none";
    TWILIO_ACCOUNT_SID?: string;
    TWILIO_AUTH_TOKEN?: string;
    TWILIO_FROM?: string;
    SMS_WEBHOOK_URL?: string;
    SMS_WEBHOOK_TOKEN?: string;
    GOOGLE_CLIENT_IDS?: string;
    APPLE_CLIENT_IDS?: string;
    REDIS_URL?: string;
}

export const env: AppEnv = value as AppEnv;

export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";

/** Origins allowed by CORS. Empty array means "reflect the request origin" (dev only). */
export const allowedOrigins: string[] = env.ALLOWED_ORIGINS
    ? env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
    : [];

export default env;
