import { env } from "../config/env";
import logger from "./logger";

/**
 * Sends text messages - today only phone verification codes. The provider is
 * chosen by `SMS_PROVIDER`:
 *
 *  - twilio:  Twilio's Messages API (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM);
 *  - webhook: any HTTPS gateway - POST {"to","body"} with a bearer token;
 *  - log:     development only - records THAT a message was sent, never its text;
 *  - none:    no provider: `smsAvailable()` is false and nothing is sent.
 *
 * Tests swap the sender with `useSmsSender`. A message body is never logged:
 * it carries a one-time code.
 */

export interface SmsSender {
    /** True when the provider accepted the message. Never throws. */
    send(to: string, body: string): Promise<boolean>;
}

const TIMEOUT_MS = 10_000;

/** The last digits only - enough to tell numbers apart in a log line. */
export const maskPhone = (phone: string): string => (phone.length > 4 ? `${"*".repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}` : "****");

async function post(url: string, init: RequestInit): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        if (!res.ok) logger.error(`SMS provider answered ${res.status}`);
        return res.ok;
    } catch (error) {
        logger.error(`SMS provider unreachable: ${(error as Error).name}`);
        return false;
    } finally {
        clearTimeout(timer);
    }
}

const twilio: SmsSender = {
    send: (to, body) =>
        post(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID!)}/Messages.json`, {
            method: "POST",
            headers: {
                Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({ To: to, From: env.TWILIO_FROM!, Body: body }).toString(),
        }),
};

const webhook: SmsSender = {
    send: (to, body) =>
        post(env.SMS_WEBHOOK_URL!, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(env.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${env.SMS_WEBHOOK_TOKEN}` } : {}) },
            body: JSON.stringify({ to, body }),
        }),
};

const logOnly: SmsSender = {
    async send(to) {
        logger.info(`SMS to ${maskPhone(to)} (log provider - not actually sent)`);
        return true;
    },
};

const configured = (): SmsSender | null =>
    env.SMS_PROVIDER === "twilio" ? twilio : env.SMS_PROVIDER === "webhook" ? webhook : env.SMS_PROVIDER === "log" ? logOnly : null;

let override: SmsSender | null | undefined;

/** Tests: replace the sender (null = no provider); `undefined` restores the configured one. */
export function useSmsSender(sender: SmsSender | null | undefined): void {
    override = sender;
}

const current = (): SmsSender | null => (override !== undefined ? override : configured());

export const smsAvailable = (): boolean => current() !== null;

export async function sendSms(to: string, body: string): Promise<boolean> {
    const sender = current();
    if (!sender) return false;
    try {
        return await sender.send(to, body);
    } catch (error) {
        logger.error(`SMS to ${maskPhone(to)} failed: ${(error as Error).name}`);
        return false;
    }
}
