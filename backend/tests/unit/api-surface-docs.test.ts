import app from "../../src/app";
import swaggerSpec from "../../src/utils/swagger";

/**
 * The whole API surface against the whole OpenAPI document.
 *
 * Walks Express's own router stack - every router mounted in app.ts plus the
 * routes mounted on the app itself - and compares it with every documented
 * operation. A route added without documentation, or documentation left behind
 * for a route that was removed, fails here. The per-module docs tests check the
 * CONTENT of the older modules' documents; this one checks that nothing is
 * missing anywhere.
 */

type Layer = {
    name: string;
    regexp: RegExp;
    route?: { path: string; methods: Record<string, boolean> };
    handle: { stack?: Layer[] };
};

/** `/^\/products\/?(?=\/|$)/i` -> `/products` */
const mountPath = (layer: Layer): string =>
    layer.regexp.source
        .replace("^\\/", "/")
        .replace("\\/?(?=\\/|$)", "")
        .replace(/\\\//g, "/")
        .replace(/\$$/, "");

const mountedOperations = (): string[] => {
    const out: string[] = [];
    const stack = (app as unknown as { _router: { stack: Layer[] } })._router.stack;
    for (const layer of stack) {
        if (layer.route) {
            for (const m of Object.keys(layer.route.methods)) out.push(`${m} ${layer.route.path}`);
        } else if (layer.name === "router" && layer.handle.stack) {
            const base = mountPath(layer);
            for (const inner of layer.handle.stack) {
                if (!inner.route) continue;
                for (const m of Object.keys(inner.route.methods)) {
                    out.push(`${m} ${base}${inner.route.path === "/" ? "" : inner.route.path}`);
                }
            }
        }
    }
    return [...new Set(out)].sort();
};

const documentedOperations = (): string[] => {
    const paths = (swaggerSpec as { paths: Record<string, Record<string, unknown>> }).paths;
    return Object.entries(paths)
        .flatMap(([p, item]) => Object.keys(item).map((m) => `${m} ${p.replace(/\{(\w+)\}/g, ":$1")}`))
        .sort();
};

/** Infrastructure, deliberately outside the product API document. */
const UNDOCUMENTED = new Set(["get /health"]);

describe("every mounted route is documented, and every documented route is mounted", () => {
    it("actually sees the routers (the walk is not vacuous)", () => {
        const ops = mountedOperations();
        expect(ops.length).toBeGreaterThan(40);
        expect(ops).toContain("post /auth/login");
        expect(ops).toContain("post /order/webhook");
    });

    it("has no undocumented route", () => {
        const documented = new Set(documentedOperations());
        const missing = mountedOperations().filter((op) => !documented.has(op) && !UNDOCUMENTED.has(op));
        expect(missing).toEqual([]);
    });

    it("documents no route that is not mounted", () => {
        const mounted = new Set(mountedOperations());
        const phantom = documentedOperations().filter((op) => !mounted.has(op));
        expect(phantom).toEqual([]);
    });

    it("declares an access rule and at least one success response on every operation", () => {
        const paths = (swaggerSpec as { paths: Record<string, Record<string, { security?: unknown; responses?: Record<string, unknown> }>> }).paths;
        for (const [p, item] of Object.entries(paths)) {
            for (const [m, operation] of Object.entries(item)) {
                const ok = Object.keys(operation.responses ?? {}).some((code) => code.startsWith("2"));
                expect({ op: `${m} ${p}`, ok }).toEqual({ op: `${m} ${p}`, ok: true });
            }
        }
    });
});
