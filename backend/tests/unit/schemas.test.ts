import mongoose from "mongoose";
import { User } from "../../src/modules/Auth/auth.model";
import { Cart } from "../../src/modules/Cart/cart.model";
import { Product } from "../../src/modules/Product/product.model";
import { Coupon } from "../../src/modules/Coupon/coupon.model";
import { Token } from "../../src/models/token.model";

const oid = () => new mongoose.Types.ObjectId();

describe("BUG-02 - activation and reset codes survive the schema", () => {
    it("keeps activationCode / forgetCode instead of dropping them", () => {
        const u = new User({
            userName: "ali",
            email: "a@b.com",
            password: "hash",
            activationCode: "CODE123",
            forgetCode: "123456",
            forgetCodeExpiresAt: new Date(),
        });
        const o = u.toObject();
        expect(o.activationCode).toBe("CODE123");
        expect(o.forgetCode).toBe("123456");
        expect(o.forgetCodeExpiresAt).toBeInstanceOf(Date);
    });
});

describe("SEC-01 - password never leaves the process", () => {
    it("is stripped from the serialised document", () => {
        const u = new User({ userName: "ali", email: "a@b.com", password: "super-secret-hash" });
        const serialised = JSON.parse(JSON.stringify(u));
        expect(serialised.password).toBeUndefined();
        expect(serialised.activationCode).toBeUndefined();
        expect(serialised.forgetCode).toBeUndefined();
    });

    it("is marked select:false on the schema", () => {
        expect(User.schema.path("password").options.select).toBe(false);
    });
});

describe("BUG-09 - the payload the product service builds is valid", () => {
    it("passes validation with available + quantity", () => {
        const p = new Product({
            name: "Pizza",
            price: 10,
            description: "d",
            image: { url: "u", id: "i" },
            category: oid(),
            quantity: 3,
            available: true,
            createdBy: oid(),
            branchId: oid(),
        });
        expect(p.validateSync()).toBeUndefined();
    });

    it("still rejects a payload that omits quantity handling entirely", () => {
        const p = new Product({ name: "Pizza", price: 10, description: "d", category: oid() });
        const err = p.validateSync();
        expect(err && Object.keys(err.errors)).toEqual(expect.arrayContaining(["image.url", "image.id"]));
    });
});

describe("BUG-13 - schema and interface agree", () => {
    it("cart no longer advertises a totalPrice it cannot store", () => {
        expect(Cart.schema.path("totalPrice")).toBeUndefined();
    });

    it("token.expiredAt is required and a Date (was `require` + String)", () => {
        const path = Token.schema.path("expiredAt");
        expect(path.instance).toBe("Date");
        expect(path.isRequired).toBe(true);
        const t = new Token({ user: oid(), token: "x" });
        expect(Object.keys(t.validateSync()?.errors ?? {})).toContain("expiredAt");
    });
});

describe("SEC-03 - coupon carries usage limits", () => {
    it("declares maxUses, usedCount, maxUsesPerUser and a per-user usage map", () => {
        const paths = Object.keys(Coupon.schema.paths);
        expect(paths).toEqual(expect.arrayContaining(["maxUses", "usedCount", "maxUsesPerUser", "usage"]));
    });

    it("rejects a percentage discount above 100", () => {
        const c = new Coupon({ code: "X", discountType: "percentage", discountValue: 150 });
        expect(Object.keys(c.validateSync()?.errors ?? {})).toContain("discountValue");
    });
});
