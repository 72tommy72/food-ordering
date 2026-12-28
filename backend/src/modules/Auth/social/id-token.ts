import crypto, { KeyObject } from "crypto";
import jwt from "jsonwebtoken";
import { SocialProvider } from "../auth.model";
import { env } from "../../../config/env";
import { AppError } from "../../../common/errors/app-error";
import logger from "../../../utils/logger";

/**
 * Verifies the ID token a Google or Apple sign-in hands the app, and answers
 * who it proves: the provider's stable id for the person (`sub`) and, when
 * the provider vouches for it, their email.
 *
 * The token is a JWT signed by the provider. Its key is looked up by `kid` in
 * the provider's published key set (JWKS), which is cached for an hour and
 * refetched when an unknown `kid` appears (at most once a minute - providers
 * rotate keys, attackers invent them). The signature (RS256 only), the issuer,
 * the audience (one of OUR client ids), the expiry and - when the app sent one
 * - the nonce are all checked by `jsonwebtoken` itself.
 */

interface ProviderConfig {
    jwksUrl: string;
    issuers: [string, ...string[]];
    audiences: () => string[];
}

const PROVIDERS: Record<SocialProvider, ProviderConfig> = {
    google: {
        jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
        issuers: ["https://accounts.google.com", "accounts.google.com"],
        audiences: () => list(env.GOOGLE_CLIENT_IDS),
    },
    apple: {
        jwksUrl: "https://appleid.apple.com/auth/keys",
        issuers: ["https://appleid.apple.com"],
        audiences: () => list(env.APPLE_CLIENT_IDS),
    },
};

const list = (value: string | undefined): string[] => (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export const providerEnabled = (provider: SocialProvider): boolean => PROVIDERS[provider].audiences().length > 0;

export interface VerifiedIdentity {
    provider: SocialProvider;
    subject: string;
    /** Only when the provider says the address is verified. */
    email: string | null;
    name: string | null;
}

/* ------------------------------------------------------------------ keys */

type Jwk = crypto.JsonWebKey & { kid?: string; kty?: string; use?: string };
export type JwksFetcher = (url: string) => Promise<{ keys: Jwk[] }>;

const defaultFetcher: JwksFetcher = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`JWKS ${res.status}`);
        return (await res.json()) as { keys: Jwk[] };
    } finally {
        clearTimeout(timer);
    }
};

let fetcher: JwksFetcher = defaultFetcher;
const CACHE_MS = 60 * 60_000;
const REFETCH_GAP_MS = 60_000;
const cache = new Map<string, { keys: Map<string, KeyObject>; fetchedAt: number }>();

/** Tests: serve key sets from memory. `undefined` restores the network. */
export function useJwksFetcher(custom: JwksFetcher | undefined): void {
    fetcher = custom ?? defaultFetcher;
    cache.clear();
    inflight.clear();
    failedAt.clear();
}

async function load(url: string): Promise<Map<string, KeyObject>> {
    const { keys } = await fetcher(url);
    const byKid = new Map<string, KeyObject>();
    for (const jwk of keys ?? []) {
        if (!jwk.kid || jwk.kty !== "RSA" || (jwk.use && jwk.use !== "sig")) continue;
        try {
            byKid.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: "jwk" }));
        } catch {
            logger.warn(`Skipping an unusable key ${jwk.kid} from ${url}`);
        }
    }
    cache.set(url, { keys: byKid, fetchedAt: Date.now() });
    return byKid;
}

/** One fetch per key set at a time, however many sign-ins are waiting on it. */
const inflight = new Map<string, Promise<Map<string, KeyObject>>>();
/** When a fetch last failed - a failing provider is not retried more than once every few seconds. */
const failedAt = new Map<string, number>();
const FAILURE_PAUSE_MS = 5_000;

async function loadOnce(url: string): Promise<Map<string, KeyObject>> {
    const running = inflight.get(url);
    if (running) return running;
    const started = load(url).finally(() => inflight.delete(url));
    inflight.set(url, started);
    return started;
}

async function keyFor(url: string, kid: string): Promise<KeyObject | null> {
    const cached = cache.get(url);
    const fresh = cached && Date.now() - cached.fetchedAt < CACHE_MS;
    if (fresh && cached.keys.has(kid)) return cached.keys.get(kid)!;
    // An unknown kid: refetch - but not more than once a minute.
    if (cached && Date.now() - cached.fetchedAt < REFETCH_GAP_MS) return cached.keys.get(kid) ?? null;
    const unavailable = () => new AppError("Sign-in is unavailable right now - try again", 503, "SOCIAL_UNAVAILABLE");
    if (Date.now() - (failedAt.get(url) ?? 0) < FAILURE_PAUSE_MS) {
        if (cached?.keys.has(kid)) return cached.keys.get(kid)!;
        throw unavailable();
    }
    try {
        return (await loadOnce(url)).get(kid) ?? null;
    } catch (error) {
        failedAt.set(url, Date.now());
        logger.error(`Could not load sign-in keys from ${url}: ${(error as Error).message}`);
        if (cached?.keys.has(kid)) return cached.keys.get(kid)!;
        throw unavailable();
    }
}

/* ------------------------------------------------------------- verifying */

const INVALID = () => AppError.unauthorized("This sign-in could not be verified - try again", "INVALID_SOCIAL_TOKEN");

const truthy = (v: unknown) => v === true || v === "true";

export async function verifyIdToken(provider: SocialProvider, idToken: string, nonce?: string): Promise<VerifiedIdentity> {
    const config = PROVIDERS[provider];
    const audiences = config.audiences();
    if (audiences.length === 0) throw AppError.forbidden(`Sign in with ${provider === "google" ? "Google" : "Apple"} is not enabled`, "SOCIAL_DISABLED");

    const decoded = jwt.decode(idToken, { complete: true });
    const kid = decoded && typeof decoded === "object" ? decoded.header.kid : undefined;
    if (!kid || decoded?.header.alg !== "RS256") throw INVALID();
    const key = await keyFor(config.jwksUrl, kid);
    if (!key) throw INVALID();

    let claims: jwt.JwtPayload;
    try {
        claims = jwt.verify(idToken, key, {
            algorithms: ["RS256"],
            issuer: config.issuers,
            audience: audiences as [string, ...string[]],
            clockTolerance: 60,
        }) as jwt.JwtPayload;
    } catch {
        throw INVALID();
    }
    if (typeof claims.sub !== "string" || !claims.sub) throw INVALID();
    if (nonce !== undefined) {
        const expected = [nonce, crypto.createHash("sha256").update(nonce).digest("hex")];
        if (typeof claims.nonce !== "string" || !expected.includes(claims.nonce)) throw INVALID();
    }

    const email = typeof claims.email === "string" && truthy(claims.email_verified) ? claims.email.trim().toLowerCase() : null;
    const name = typeof claims.name === "string" ? claims.name : null;
    return { provider, subject: claims.sub, email, name };
}
