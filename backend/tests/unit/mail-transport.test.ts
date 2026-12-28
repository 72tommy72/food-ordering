import { env } from "../../src/config/env";
import { brevo, mailFrom, mailTransportName } from "../../src/utils/mail";
import { sendEmail } from "../../src/utils/sendEmail";

/**
 * Transport selection and the Brevo request. No mail leaves: `fetch` is stubbed,
 * and `sendEmail` short-circuits under NODE_ENV=test.
 */

const original = { ...env };

afterEach(() => {
    Object.assign(env, original);
    jest.restoreAllMocks();
});

const setMail = (values: Partial<typeof env>) => Object.assign(env, values);

describe("mail transport selection", () => {
    it("uses smtp when nothing points at Brevo", () => {
        setMail({ MAIL_TRANSPORT: "auto", BREVO_API_KEY: undefined });
        expect(mailTransportName()).toBe("smtp");
    });

    it("uses brevo under auto as soon as an API key is present", () => {
        setMail({ MAIL_TRANSPORT: "auto", BREVO_API_KEY: "xkeysib-test" });
        expect(mailTransportName()).toBe("brevo");
    });

    it("lets MAIL_TRANSPORT override the key, in both directions", () => {
        setMail({ MAIL_TRANSPORT: "smtp", BREVO_API_KEY: "xkeysib-test" });
        expect(mailTransportName()).toBe("smtp");
        setMail({ MAIL_TRANSPORT: "brevo", BREVO_API_KEY: undefined });
        expect(mailTransportName()).toBe("brevo");
    });

    it("sends from MAIL_FROM when set and EMAIL otherwise", () => {
        setMail({ MAIL_FROM: undefined });
        expect(mailFrom()).toBe(env.EMAIL);
        setMail({ MAIL_FROM: "orders@example.com" });
        expect(mailFrom()).toBe("orders@example.com");
    });
});

describe("brevo transport", () => {
    const message = { from: "shop@example.com", to: "customer@example.com", subject: "Activate your account", html: "<p>hello</p>" };

    it("posts the message to the API with the key header", async () => {
        setMail({ BREVO_API_KEY: "xkeysib-test", BREVO_API_URL: "https://api.brevo.test/v3/smtp/email" });
        const fetchMock = jest.fn(async () => new Response(JSON.stringify({ messageId: "<abc@brevo>" }), { status: 201 }));
        (global as unknown as { fetch: unknown }).fetch = fetchMock;

        await expect(brevo.send(message)).resolves.toBe(true);

        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe("https://api.brevo.test/v3/smtp/email");
        expect(init.method).toBe("POST");
        expect((init.headers as Record<string, string>)["api-key"]).toBe("xkeysib-test");
        expect(JSON.parse(String(init.body))).toEqual({
            sender: { email: "shop@example.com" },
            to: [{ email: "customer@example.com" }],
            subject: "Activate your account",
            htmlContent: "<p>hello</p>",
        });
    });

    it("reports a refusal as false instead of throwing", async () => {
        setMail({ BREVO_API_KEY: "xkeysib-test" });
        (global as unknown as { fetch: unknown }).fetch = jest.fn(
            async () => new Response(JSON.stringify({ code: "unauthorized", message: "Key not found" }), { status: 401 })
        );
        await expect(brevo.send(message)).resolves.toBe(false);
    });

    it("reports an unreachable provider as false", async () => {
        setMail({ BREVO_API_KEY: "xkeysib-test" });
        (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
            throw new TypeError("fetch failed");
        });
        await expect(brevo.send(message)).resolves.toBe(false);
    });
});

describe("sendEmail", () => {
    it("does not touch the network under test and reports success", async () => {
        const fetchMock = jest.fn();
        (global as unknown as { fetch: unknown }).fetch = fetchMock;
        await expect(sendEmail({ to: "a@b.test", subject: "s", html: "<p>x</p>" })).resolves.toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
