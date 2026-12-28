import jwt from "jsonwebtoken";

/**
 * Firebase Cloud Messaging over its HTTP v1 API, with nothing but `fetch` and
 * the JWT library already in use: a service account signs a short assertion,
 * Google trades it for an access token (cached until a minute before it
 * expires), and each message is one POST.
 *
 * Nothing here logs or returns a credential, an access token or a device
 * token - only outcomes and HTTP status codes.
 */

export interface PushMessage {
    title: string;
    body: string;
    /** FCM data values are strings. */
    data?: Record<string, string>;
}

/** `unregistered`: the token is gone for good (app removed, token rotated) and should be forgotten. */
export type SendOutcome = "sent" | "unregistered" | "failed";

export interface PushClient {
    send(token: string, message: PushMessage): Promise<SendOutcome>;
}

export interface FcmCredentials {
    projectId: string;
    clientEmail: string;
    /** PEM. `\n` escapes (as stored in a one-line environment variable) are accepted. */
    privateKey: string;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
}>;

interface FcmError {
    error?: { status?: string; message?: string; details?: Array<{ errorCode?: string }> };
}

/** FCM's error codes for a failed send: the v1 `details[].errorCode`s, plus the top-level status. */
const errorCodes = (body: FcmError | null): string[] => [
    ...(body?.error?.details ?? []).map((d) => d.errorCode ?? "").filter(Boolean),
    ...(body?.error?.status ? [body.error.status] : []),
];

export const FCM_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const TIMEOUT_MS = 10_000;

export function createFcmClient(credentials: FcmCredentials, fetchImpl: FetchLike = fetch as unknown as FetchLike, now: () => number = Date.now): PushClient {
    const privateKey = credentials.privateKey.replace(/\\n/g, "\n");
    const sendUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(credentials.projectId)}/messages:send`;
    let cached: { token: string; expiresAt: number } | null = null;
    let pending: Promise<string> | null = null;

    async function exchange(): Promise<string> {
        const iat = Math.floor(now() / 1000);
        const assertion = jwt.sign({ iss: credentials.clientEmail, scope: FCM_SCOPE, aud: FCM_TOKEN_URL, iat, exp: iat + 3600 }, privateKey, { algorithm: "RS256" });
        const res = await fetchImpl(FCM_TOKEN_URL, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`FCM authorisation failed with status ${res.status}`);
        const body = (await res.json()) as { access_token?: string; expires_in?: number };
        if (!body.access_token) throw new Error("FCM authorisation returned no access token");
        cached = { token: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 };
        return cached.token;
    }

    /** One exchange at a time: concurrent sends share it. */
    function accessToken(): Promise<string> {
        if (cached && cached.expiresAt - 60_000 > now()) return Promise.resolve(cached.token);
        pending ??= exchange().finally(() => {
            pending = null;
        });
        return pending;
    }

    return {
        async send(token, message) {
            const res = await fetchImpl(sendUrl, {
                method: "POST",
                headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
                body: JSON.stringify({
                    message: {
                        token,
                        notification: { title: message.title, body: message.body },
                        ...(message.data ? { data: message.data } : {}),
                        android: { priority: "high" },
                        apns: { payload: { aps: { sound: "default" } } },
                    },
                }),
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });
            // Always read the body: an unread one holds its connection until collected.
            const body = (await res.json().catch(() => null)) as FcmError | null;
            if (res.ok) return "sent";
            if (res.status === 401) cached = null; // expired early or revoked: exchange again next time
            // Only FCM's own verdict on the TOKEN forgets a device - never a bare status, which a
            // misconfigured project or proxy could return for every message.
            if (errorCodes(body).includes("UNREGISTERED")) return "unregistered";
            if (res.status === 400 && errorCodes(body).includes("INVALID_ARGUMENT") && /registration token/i.test(body?.error?.message ?? "")) return "unregistered";
            return "failed";
        },
    };
}
