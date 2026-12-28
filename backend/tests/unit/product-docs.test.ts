import productRouter from "../../src/modules/Product/product.router";
import { productDocs } from "../../src/docs/product.docs";

/**
 * The published Swagger document had drifted so far from the router that it
 * described a different API: a `data` envelope, `title`/`stock` field names, and
 * PATCH and DELETE at `/products/update/{id}` - a path nothing serves. Nothing
 * caught it, because nothing compared the two.
 *
 * This is deliberately a wiring test, not a content test: it cannot tell whether
 * an example payload is accurate, only whether the operations documented are the
 * operations mounted. That is the half that can be checked mechanically.
 */

type Layer = { route?: { path: string; methods: Record<string, boolean> } };

const mountedRoutes = (): Array<{ path: string; method: string }> =>
    (productRouter as unknown as { stack: Layer[] }).stack
        .filter((layer): layer is Required<Layer> => Boolean(layer.route))
        .flatMap((layer) =>
            Object.keys(layer.route.methods)
                .filter((method) => layer.route.methods[method])
                .map((method) => ({ path: layer.route.path, method }))
        );

/** `/products/{id}` in OpenAPI is `/:id` on a router mounted at `/products`. */
const toRouterPath = (documented: string): string =>
    documented.replace(/^\/products/, "").replace(/\{(\w+)\}/g, ":$1") || "/";

const documentedRoutes = Object.entries(productDocs).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => ({ path: toRouterPath(path), method }))
);

const key = ({ method, path }: { method: string; path: string }) => `${method.toUpperCase()} ${path}`;

describe("the Product swagger document describes the routes that exist", () => {
    it("documents nothing the router does not serve", () => {
        const mounted = new Set(mountedRoutes().map(key));
        const undeliverable = documentedRoutes.map(key).filter((route) => !mounted.has(route));

        expect(undeliverable).toEqual([]);
    });

    it("leaves no mounted route undocumented", () => {
        const documented = new Set(documentedRoutes.map(key));
        const missing = mountedRoutes().map(key).filter((route) => !documented.has(route));

        expect(missing).toEqual([]);
    });
});
