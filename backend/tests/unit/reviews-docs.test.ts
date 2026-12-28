import reviewsRouter from "../../src/modules/Reviews/reviews.router";
import { reviewDocs } from "../../src/docs/reviews.docs";

/**
 * The same guard Product got in the Phase 2A review, applied to Reviews.
 *
 * Reviews is the module where documentation drift did real damage once already:
 * all four operations were documented on `/reviews/{id}` even though `id` meant a
 * product on two of them. That was corrected in Phase 1, but nothing has been
 * comparing the document to the router since, so nothing would catch it again.
 *
 * Deliberately a wiring test, not a content test: it can only tell whether the
 * operations documented are the operations mounted. That is the half a machine
 * can check.
 */

type Layer = { route?: { path: string; methods: Record<string, boolean> } };

const mountedRoutes = (): Array<{ path: string; method: string }> =>
    (reviewsRouter as unknown as { stack: Layer[] }).stack
        .filter((layer): layer is Required<Layer> => Boolean(layer.route))
        .flatMap((layer) =>
            Object.keys(layer.route.methods)
                .filter((method) => layer.route.methods[method])
                .map((method) => ({ path: layer.route.path, method }))
        );

/** `/reviews/{id}` in OpenAPI is `/:id` on a router mounted at `/reviews`. */
const toRouterPath = (documented: string): string =>
    documented.replace(/^\/reviews/, "").replace(/\{(\w+)\}/g, ":$1") || "/";

const documentedRoutes = Object.entries(reviewDocs).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => ({ path: toRouterPath(path), method }))
);

const key = ({ method, path }: { method: string; path: string }) => `${method.toUpperCase()} ${path}`;

describe("the Reviews swagger document describes the routes that exist", () => {
    it("documents nothing the router does not serve", () => {
        const mounted = new Set(mountedRoutes().map(key));
        expect(documentedRoutes.map(key).filter((r) => !mounted.has(r))).toEqual([]);
    });

    it("leaves no mounted route undocumented", () => {
        const documented = new Set(documentedRoutes.map(key));
        expect(mountedRoutes().map(key).filter((r) => !documented.has(r))).toEqual([]);
    });
});
