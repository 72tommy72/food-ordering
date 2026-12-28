import { env, isTest } from "../config/env";
import logger from "./logger";
import { currentMailSender, mailFrom, mailTransportName } from "./mail";
import type { MailMessage, MailSender, MailTransportName } from "./mail";

/**
 * The one place the app sends mail. The transport (SMTP or Brevo over HTTPS) is
 * picked from the environment in `./mail`; callers here stay transport-agnostic
 * and only learn whether the provider accepted the message.
 */

export type MailInput = Omit<MailMessage, "from">;
export type { MailMessage, MailSender, MailTransportName };

/** Tests swap the sender with `useMailSender`. */
export { useMailSender } from "./mail";

let announced = false;

const sender = (): MailSender | null => {
    const chosen = currentMailSender();
    if (!announced && chosen) {
        announced = true;
        const where = chosen.name === "smtp" ? `${env.SMTP_HOST}:${env.SMTP_PORT}` : "HTTPS API";
        logger.info(`Mail transport: ${chosen.name} (${where})`);
    }
    return chosen;
};

/** Returns true when the provider accepted the message. */
export const sendEmail = async ({ to, subject, html }: MailInput): Promise<boolean> => {
    // No round-trip in tests; delivery itself is not what the suite asserts.
    if (isTest) return true;

    try {
        const chosen = sender();
        if (!chosen) {
            logger.error(`No mail transport configured; "${subject}" was not sent to ${to}`);
            return false;
        }
        return await chosen.send({ from: mailFrom(), to, subject, html });
    } catch (error) {
        logger.error(`sendEmail failed for ${to}: ${(error as Error).message}`);
        return false;
    }
};

/** Which transport the environment selects - for logs and diagnostics. */
export const activeMailTransport = (): MailTransportName => mailTransportName();

export default sendEmail;
