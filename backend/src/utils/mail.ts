import nodemailer, { Transporter } from "nodemailer";
import { env } from "../config/env";
import logger from "./logger";

/**
 * Outgoing mail. The transport is chosen by `MAIL_TRANSPORT`:
 *
 *  - smtp:  nodemailer over SMTP (EMAIL / PASS / SMTP_HOST / SMTP_PORT / SMTP_SECURE).
 *           What runs locally, and on any host that allows outbound 465/587.
 *  - brevo: Brevo's transactional API over HTTPS (BREVO_API_KEY) on port 443, so
 *           mail still goes out on hosts that block the SMTP ports - the free
 *           tiers of Render, Railway, Fly and friends.
 *
 * `MAIL_TRANSPORT` unset (or "auto") means: brevo when BREVO_API_KEY is set,
 * otherwise smtp. Nothing else in the app changes: every message - activation,
 * reset code, deletion code, email change, team invitation, join request - goes
 * through `sendEmail`, so the choice applies to all of them.
 *
 * The sender is `MAIL_FROM` when set, otherwise `EMAIL` (the SMTP mailbox). On
 * Brevo the sender must be a verified sender or domain in the Brevo account.
 */

export interface MailMessage {
    from: string;
    to: string;
    subject: string;
    html: string;
}

export type MailTransportName = "smtp" | "brevo";

export interface MailSender {
    name: MailTransportName;
    /** True when the provider accepted the message. Never throws. */
    send(message: MailMessage): Promise<boolean>;
}

/** Which transport the configuration asks for. */
export const mailTransportName = (): MailTransportName =>
    env.MAIL_TRANSPORT === "brevo" || (env.MAIL_TRANSPORT === "auto" && Boolean(env.BREVO_API_KEY)) ? "brevo" : "smtp";

/** The address mail is sent from. */
export const mailFrom = (): string => env.MAIL_FROM || env.EMAIL;

/**
 * SMTP. Previous version set `host: "localhost"` *and* `service: "gmail"`
 * (mutually exclusive), used port 456 instead of 465, and keyed `secure` off a
 * misspelled ENVIROMENT variable. Host/port/secure now come from validated config.
 */
let transporter: Transporter | undefined;

const getTransporter = (): Transporter => {
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE, // true for 465, false for 587 (STARTTLS)
            auth: { user: env.EMAIL, pass: env.PASS },
            // Observed while smoke-testing the built server: with no timeouts an
            // unreachable SMTP host left POST /auth/register hanging indefinitely
            // instead of returning an error.
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
        });
    }
    return transporter;
};

export const smtp: MailSender = {
    name: "smtp",
    async send({ from, to, subject, html }) {
        try {
            const info = await getTransporter().sendMail({ from, to, subject, html });
            return (info.accepted?.length ?? 0) > 0;
        } catch (error) {
            logger.error(`SMTP send failed for ${to}: ${(error as Error).message}`);
            return false;
        }
    },
};

/** Same ceiling as SMTP: a slow provider must not hang the request that mails. */
const BREVO_TIMEOUT_MS = 15_000;

/**
 * Brevo (formerly Sendinblue): one HTTPS POST with a single `api-key` header.
 * Free tier is 300 messages a day and needs no card.
 */
export const brevo: MailSender = {
    name: "brevo",
    async send({ from, to, subject, html }) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), BREVO_TIMEOUT_MS);
        try {
            const response = await fetch(env.BREVO_API_URL, {
                method: "POST",
                headers: {
                    "api-key": env.BREVO_API_KEY ?? "",
                    "content-type": "application/json",
                    accept: "application/json",
                },
                body: JSON.stringify({ sender: { email: from }, to: [{ email: to }], subject, htmlContent: html }),
                signal: controller.signal,
            });
            if (!response.ok) {
                // Brevo explains refusals as {code,message}: an unverified sender,
                // the daily quota, a revoked key. The body is the provider's own
                // error, never the message being sent.
                const detail = await response.text().catch(() => "");
                logger.error(`Brevo answered ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
                return false;
            }
            return true;
        } catch (error) {
            logger.error(`Brevo unreachable: ${(error as Error).name}`);
            return false;
        } finally {
            clearTimeout(timer);
        }
    },
};

let override: MailSender | null | undefined;

/** Tests: replace the sender (null = none); `undefined` restores the configured one. */
export function useMailSender(sender: MailSender | null | undefined): void {
    override = sender;
}

/** The sender in force: the test override when set, else the configured transport. */
export const currentMailSender = (): MailSender | null =>
    override !== undefined ? override : mailTransportName() === "brevo" ? brevo : smtp;
