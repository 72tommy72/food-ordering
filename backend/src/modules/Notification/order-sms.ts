import { authRepository } from "../Auth/auth.repository";
import { getPlatformSettings } from "../Settings/settings.service";
import { OrderSmsEvent, ORDER_SMS_EVENTS } from "../Settings/settings.types";
import type { Localized } from "./notification.messages";
import { maskPhone, sendSms } from "../../utils/sms";
import logger from "../../utils/logger";

/**
 * Order updates by SMS, on top of the in-app notification and the push: only
 * for the events the platform switched on (`smsOrderEvents`), only to a
 * VERIFIED phone, never to someone who switched SMS off, in their language.
 * Sent in the background - an order never waits for (or fails because of)
 * the SMS gateway. The text is never logged.
 */

const inFlight = new Set<Promise<void>>();
const SMS_LIMIT = 300;

const isSmsEvent = (event: string): event is OrderSmsEvent => (ORDER_SMS_EVENTS as readonly string[]).includes(event);

async function send(userId: string, event: OrderSmsEvent, text: Localized): Promise<void> {
    const { smsOrderEvents } = await getPlatformSettings();
    if (!smsOrderEvents.includes(event)) return;
    const user = await authRepository.findById(userId);
    if (!user || user.deletedAt || user.smsNotifications === false || !user.phoneVerifiedAt || !user.verifiedPhone) return;
    const { title, body } = text(user.language ?? "en");
    const message = `${title}: ${body}`.slice(0, SMS_LIMIT);
    if (!(await sendSms(user.verifiedPhone, message))) logger.warn(`Order SMS (${event}) to ${maskPhone(user.verifiedPhone)} was not sent`);
}

/** Texts the customer about an order event when the rules allow. Never throws, never waits. */
export function textOrderEvent(userId: unknown, event: string, text: Localized): void {
    if (!isSmsEvent(event)) return;
    const job: Promise<void> = send(String(userId), event, text)
        .catch((error: Error) => {
            logger.warn(`Order SMS (${event}) failed: ${error.message}`);
        })
        .finally(() => inFlight.delete(job));
    inFlight.add(job);
}

/** Waits for every SMS started so far - for tests and a graceful shutdown. */
export async function settleOrderTexts(): Promise<void> {
    while (inFlight.size) await Promise.all([...inFlight]);
}
