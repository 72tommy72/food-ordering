import { deviceRepository } from "./device.repository";
import { createFcmClient, PushClient } from "../../utils/fcm";
import { env } from "../../config/env";
import logger from "../../utils/logger";

/**
 * Push notifications to phones and browsers, alongside every in-app
 * notification. Off unless Firebase is configured (FCM_PROJECT_ID,
 * FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY); the in-app feed and the realtime
 * events work either way.
 *
 * Sending never holds up the request that caused it and never fails it: pushes
 * go out in the background, a failure is logged (with a count, never a token),
 * and a token FCM reports gone is forgotten.
 */

let client: PushClient | null | undefined;
const inFlight = new Set<Promise<void>>();

function pushClient(): PushClient | null {
    if (client === undefined) {
        client =
            env.FCM_PROJECT_ID && env.FCM_CLIENT_EMAIL && env.FCM_PRIVATE_KEY
                ? createFcmClient({ projectId: env.FCM_PROJECT_ID, clientEmail: env.FCM_CLIENT_EMAIL, privateKey: env.FCM_PRIVATE_KEY })
                : null;
    }
    return client;
}

/** Replaces the sender - a fake in tests, or null to switch pushes off. */
export function setPushClient(replacement: PushClient | null | undefined): void {
    client = replacement;
}

export const pushEnabled = (): boolean => pushClient() !== null;

export interface PushItem {
    userId: string;
    title: string;
    body: string;
    data?: Record<string, unknown>;
}

const asStrings = (data: Record<string, unknown> = {}): Record<string, string> =>
    Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));

async function send(items: PushItem[]): Promise<void> {
    const sender = pushClient();
    if (!sender || items.length === 0) return;
    const devices = await deviceRepository.tokensFor([...new Set(items.map((i) => i.userId))]);
    if (devices.length === 0) return;

    const gone: string[] = [];
    let failed = 0;
    const jobs = items.flatMap((item) =>
        devices
            .filter((d) => d.userId === item.userId)
            .map(async (d) => {
                const outcome = await sender.send(d.token, { title: item.title, body: item.body, data: asStrings(item.data) }).catch(() => "failed" as const);
                if (outcome === "unregistered") gone.push(d.token);
                if (outcome === "failed") failed += 1;
            })
    );
    await Promise.all(jobs);
    if (gone.length) await deviceRepository.removeTokens(gone);
    if (failed) logger.warn(`Push: ${failed} of ${jobs.length} messages could not be delivered`);
}

/** Sends in the background. Never throws, never waits. */
export function pushToUsers(items: PushItem[]): void {
    if (!pushClient() || items.length === 0) return;
    const job: Promise<void> = send(items)
        .catch((error: Error) => {
            logger.warn(`Push delivery failed: ${error.message}`);
        })
        .finally(() => inFlight.delete(job));
    inFlight.add(job);
}

/** Waits for every push started so far - for tests and for a graceful shutdown. */
export async function settlePushes(): Promise<void> {
    while (inFlight.size) await Promise.all([...inFlight]);
}
