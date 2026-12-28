import { generateKeyPairSync } from "crypto";
import jwt from "jsonwebtoken";
import { createFcmClient, FCM_SCOPE, FCM_TOKEN_URL } from "../../src/utils/fcm";

/** The FCM HTTP v1 client, against a scripted `fetch`. */

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });

interface Call {
    url: string;
    headers: Record<string, string>;
    body: string;
}

function fakeFetch(sendReplies: Array<{ status: number; body?: unknown }>) {
    const calls: Call[] = [];
    let exchanges = 0;
    const impl = async (url: string, init: { headers: Record<string, string>; body: string }) => {
        calls.push({ url, headers: init.headers, body: init.body });
        if (url === FCM_TOKEN_URL) {
            exchanges += 1;
            await new Promise((r) => setTimeout(r, 5));
            return { ok: true, status: 200, json: async () => ({ access_token: `access-${exchanges}`, expires_in: 3600 }) };
        }
        const reply = sendReplies.shift() ?? { status: 200, body: { name: "projects/p/messages/1" } };
        return { ok: reply.status < 300, status: reply.status, json: async () => reply.body ?? {} };
    };
    return { impl, calls, exchanges: () => exchanges };
}

const credentials = { projectId: "food-platform", clientEmail: "push@food-platform.iam.gserviceaccount.com", privateKey: privateKey.replace(/\n/g, "\\n") };
const message = { title: "Order #AB12CD accepted", body: "Preparing", data: { orderId: "o1" } };

describe("FCM client", () => {
    it("signs a service-account assertion, trades it once for concurrent sends, and posts v1 messages", async () => {
        const fake = fakeFetch([]);
        const client = createFcmClient(credentials, fake.impl);

        const outcomes = await Promise.all([client.send("tok-1", message), client.send("tok-2", message), client.send("tok-3", message)]);

        expect(outcomes).toEqual(["sent", "sent", "sent"]);
        expect(fake.exchanges()).toBe(1);
        const exchange = fake.calls.find((c) => c.url === FCM_TOKEN_URL)!;
        const assertion = new URLSearchParams(exchange.body).get("assertion")!;
        expect(jwt.verify(assertion, publicKey, { algorithms: ["RS256"] })).toMatchObject({ iss: credentials.clientEmail, scope: FCM_SCOPE, aud: FCM_TOKEN_URL });

        const send = fake.calls.find((c) => c.url.includes("messages:send"))!;
        expect(send.url).toBe("https://fcm.googleapis.com/v1/projects/food-platform/messages:send");
        expect(send.headers.authorization).toBe("Bearer access-1");
        expect(JSON.parse(send.body).message).toMatchObject({ token: "tok-1", notification: { title: message.title, body: "Preparing" }, data: { orderId: "o1" } });
    });

    it("reuses the access token until a minute before it expires", async () => {
        let clock = 1_000_000;
        const fake = fakeFetch([]);
        const client = createFcmClient(credentials, fake.impl, () => clock);
        await client.send("t", message);
        clock += 58 * 60_000;
        await client.send("t", message);
        expect(fake.exchanges()).toBe(1);
        clock += 2 * 60_000;
        await client.send("t", message);
        expect(fake.exchanges()).toBe(2);
    });

    it("reports a token FCM no longer knows, and keeps others for a retry", async () => {
        const fake = fakeFetch([
            { status: 404, body: { error: { status: "NOT_FOUND", message: "Requested entity was not found.", details: [{ errorCode: "UNREGISTERED" }] } } },
            { status: 400, body: { error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } } },
            { status: 400, body: { error: { status: "INVALID_ARGUMENT", message: "Invalid JSON payload received." } } },
            { status: 404, body: { error: { status: "NOT_FOUND", message: "Project not found" } } },
            { status: 503 },
            { status: 401 },
        ]);
        const client = createFcmClient(credentials, fake.impl);
        const outcomes = [];
        for (let i = 0; i < 6; i++) outcomes.push(await client.send(`t${i}`, message));
        // A 404 without FCM's UNREGISTERED verdict (a wrong project id, a proxy) forgets nobody.
        expect(outcomes).toEqual(["unregistered", "unregistered", "failed", "failed", "failed", "failed"]);

        // A 401 drops the cached access token: the next send exchanges again.
        await client.send("t", message);
        expect(fake.exchanges()).toBe(2);
    });

    it("an authorisation failure is an error that names only the status", async () => {
        const client = createFcmClient(credentials, async () => ({ ok: false, status: 400, json: async () => ({ error: "invalid_grant" }) }));
        await expect(client.send("t", message)).rejects.toThrow("FCM authorisation failed with status 400");
    });
});
