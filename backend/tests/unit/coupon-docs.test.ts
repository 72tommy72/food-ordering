import couponRouter from "../../src/modules/Coupon/coupon.router";
import { couponDocs } from "../../src/docs/coupon.docs";
import { addCouponSchema } from "../../src/modules/Coupon/coupon.validation";

/**
 * Two guards. The first is the same docs-versus-router wiring check Product and
 * Reviews have. The second is stronger, and Coupon earned it: the previous
 * document's request example could not succeed — it showed `discount` and
 * `expireDate`, neither of which exists — so a client following the docs got a
 * 422. Validating the documented example against the real schema catches that
 * class of drift, which a path check never would.
 */

type Layer = { route?: { path: string; methods: Record<string, boolean> } };

const mountedRoutes = (): Array<{ path: string; method: string }> =>
    (couponRouter as unknown as { stack: Layer[] }).stack
        .filter((layer): layer is Required<Layer> => Boolean(layer.route))
        .flatMap((layer) =>
            Object.keys(layer.route.methods)
                .filter((method) => layer.route.methods[method])
                .map((method) => ({ path: layer.route.path, method }))
        );

const toRouterPath = (documented: string): string =>
    documented.replace(/^\/coupon/, "").replace(/\{(\w+)\}/g, ":$1") || "/";

const documentedRoutes = Object.entries(couponDocs).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => ({ path: toRouterPath(path), method }))
);

const key = ({ method, path }: { method: string; path: string }) => `${method.toUpperCase()} ${path}`;

describe("the Coupon swagger document describes the routes that exist", () => {
    it("documents nothing the router does not serve", () => {
        const mounted = new Set(mountedRoutes().map(key));
        expect(documentedRoutes.map(key).filter((r) => !mounted.has(r))).toEqual([]);
    });

    it("leaves no mounted route undocumented", () => {
        const documented = new Set(documentedRoutes.map(key));
        expect(mountedRoutes().map(key).filter((r) => !documented.has(r))).toEqual([]);
    });
});

describe("the documented create example is actually accepted", () => {
    it("passes the real validation schema", () => {
        const docs = couponDocs["/coupon"].post.requestBody.content["application/json"];
        const example = docs.example as Record<string, unknown>;

        const { error } = addCouponSchema.validate(example, {
            abortEarly: false,
            stripUnknown: true,
            convert: true,
        });

        expect(error?.details.map((d) => d.message) ?? []).toEqual([]);
    });

    it("documents every field the schema requires", () => {
        const schema = couponDocs["/coupon"].post.requestBody.content["application/json"].schema;
        const described = Object.keys(schema.properties);

        for (const required of schema.required) {
            expect(described).toContain(required);
        }
        // and the fields that must never be settable are absent from the document
        expect(described).not.toContain("usedCount");
        expect(described).not.toContain("usage");
    });
});
