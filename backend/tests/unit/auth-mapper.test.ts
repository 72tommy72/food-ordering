import { Types } from "mongoose";
import { toPublicUser } from "../../src/modules/Auth/auth.mapper";
import { PublicUserSource } from "../../src/modules/Auth/auth.types";

/**
 * The mapper is the whitelist that decides what an account looks like from
 * outside. It is not the only thing protecting the sensitive fields - `select:
 * false` keeps them out of memory and the model's `toJSON` transform is a third
 * layer - but it is the one that runs on every Auth response, so its key set is
 * pinned here rather than left to be discovered.
 */

const id = new Types.ObjectId();

/** Deliberately carries every sensitive field, so "absent" means the mapper
 *  dropped it rather than the fixture never having had it. */
const source = (over: Partial<PublicUserSource> = {}): PublicUserSource =>
    ({
        _id: id,
        userName: "tester",
        email: "tester@example.com",
        role: "customer",
        isConfirmed: false,
        createdAt: new Date("2026-03-01T10:00:00.000Z"),
        ...({
            password: "$2a$04$aVeryRealLookingBcryptHashValue",
            activationCode: "a".repeat(64),
            forgetCode: "042917",
            forgetCodeExpiresAt: new Date(),
            updatedAt: new Date("2026-03-02T10:00:00.000Z"),
            __v: 7,
        } as object),
        ...over,
    }) as PublicUserSource;

describe("toPublicUser publishes exactly the documented projection", () => {
    it("returns the declared keys and nothing else", () => {
        expect(Object.keys(toPublicUser(source())).sort()).toEqual([
            "_id",
            "address",
            "createdAt",
            "email",
            "hasPassword",
            "isConfirmed",
            "language",
            "linkedAccounts",
            "phone",
            "phoneVerified",
            "role",
            "smsNotifications",
            "userName",
        ]);
    });

    it("never carries password, activationCode, forgetCode or forgetCodeExpiresAt", () => {
        const mapped = toPublicUser(source()) as unknown as Record<string, unknown>;

        for (const secret of ["password", "activationCode", "forgetCode", "forgetCodeExpiresAt"]) {
            expect(secret in mapped).toBe(false);
        }
        expect(JSON.stringify(mapped)).not.toContain("bcrypt");
        expect(JSON.stringify(mapped)).not.toContain("042917");
    });

    it("never carries __v or updatedAt", () => {
        const mapped = toPublicUser(source()) as unknown as Record<string, unknown>;
        expect("__v" in mapped).toBe(false);
        expect("updatedAt" in mapped).toBe(false);
    });

    it("renders the id as a string and createdAt as an ISO string", () => {
        const mapped = toPublicUser(source());
        expect(mapped._id).toBe(String(id));
        expect(mapped.createdAt).toBe("2026-03-01T10:00:00.000Z");
    });

    it("copies the remaining fields verbatim", () => {
        const mapped = toPublicUser(source({ role: "admin", isConfirmed: true }));
        expect(mapped).toMatchObject({
            userName: "tester",
            email: "tester@example.com",
            role: "admin",
            isConfirmed: true,
        });
    });

    it("publishes phone and address when the account has them", () => {
        const mapped = toPublicUser(source({ phone: "01000000000", address: "12 Test Street, Cairo" }));
        expect(mapped.phone).toBe("01000000000");
        expect(mapped.address).toBe("12 Test Street, Cairo");
    });

    /**
     * Existing behaviour, preserved deliberately: the two optional fields are
     * emitted as `undefined` rather than omitted, and `JSON.stringify` drops
     * them - so the wire form of a fresh account carries eleven keys, not thirteen (language, phoneVerified, hasPassword, linkedAccounts and smsNotifications are always present).
     */
    it("leaves phone and address undefined when unset, so the wire form drops them", () => {
        const mapped = toPublicUser(source());

        expect(mapped.phone).toBeUndefined();
        expect(mapped.address).toBeUndefined();
        expect(Object.keys(JSON.parse(JSON.stringify(mapped))).sort()).toEqual([
            "_id",
            "createdAt",
            "email",
            "hasPassword",
            "isConfirmed",
            "language",
            "linkedAccounts",
            "phoneVerified",
            "role",
            "smsNotifications",
            "userName",
        ]);
    });

    it("builds a fresh object rather than mutating or aliasing its input", () => {
        const input = source();
        const mapped = toPublicUser(input) as unknown as Record<string, unknown>;

        expect(mapped).not.toBe(input as unknown as Record<string, unknown>);
        expect((input as unknown as Record<string, unknown>).password).toBeDefined();
    });
});
