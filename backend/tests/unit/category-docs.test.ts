import categoryRouter from "../../src/modules/Category/category.router";
import { categoryDocs } from "../../src/docs/category.docs";
import {
    addCategorySchema,
    listCategoriesSchema,
    updateCategorySchema,
} from "../../src/modules/Category/category.validation";

/**
 * The same docs-versus-router guard the other six modules carry. Category was
 * the only module with a swagger document and nothing checking it, so a route
 * could be added, renamed or removed and the document would simply drift.
 *
 * The stronger half is the second describe: a documented request body is only
 * worth having if the real schema would accept it, and a documented response
 * code is only worth having if the endpoint can actually produce it.
 */

type Layer = { route?: { path: string; methods: Record<string, boolean> } };

const mountedRoutes = (): Array<{ path: string; method: string }> =>
    (categoryRouter as unknown as { stack: Layer[] }).stack
        .filter((layer): layer is Required<Layer> => Boolean(layer.route))
        .flatMap((layer) =>
            Object.keys(layer.route.methods)
                .filter((method) => layer.route.methods[method])
                .map((method) => ({ path: layer.route.path, method }))
        );

/** The router is mounted at `/categoryies`, misspelling and all. */
const toRouterPath = (documented: string): string =>
    documented.replace(/^\/categoryies/, "").replace(/\{(\w+)\}/g, ":$1") || "/";

const documentedRoutes = Object.entries(categoryDocs).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => ({ path: toRouterPath(path), method }))
);

const key = ({ method, path }: { method: string; path: string }) => `${method.toUpperCase()} ${path}`;

describe("the Category swagger document describes the routes that exist", () => {
    it("documents nothing the router does not serve", () => {
        const mounted = new Set(mountedRoutes().map(key));
        expect(documentedRoutes.map(key).filter((r) => !mounted.has(r))).toEqual([]);
    });

    it("leaves no mounted route undocumented", () => {
        const documented = new Set(documentedRoutes.map(key));
        expect(mountedRoutes().map(key).filter((r) => !documented.has(r))).toEqual([]);
    });

    /**
     * The path really is `/categoryies`. It is wrong, it is the contract, and
     * publishing the correct spelling would describe an endpoint nobody serves.
     */
    it("publishes no /categories path - the router is mounted at /categoryies", () => {
        expect(Object.keys(categoryDocs).filter((p) => p.startsWith("/categories"))).toEqual([]);
    });
});

describe("the documented request shapes are the ones the schemas accept", () => {
    it("the create body the document describes passes addCategorySchema", () => {
        const schema = categoryDocs["/categoryies"].post.requestBody.content["multipart/form-data"].schema;
        // `categoryImage` is the file part, handled by multer rather than Joi.
        const body = { name: "x".repeat(schema.properties.name.minLength as number) };

        const { error } = addCategorySchema.validate(body, { abortEarly: false, stripUnknown: true, convert: true });

        expect(error?.details.map((d) => d.message) ?? []).toEqual([]);
    });

    it("documents the name bounds the schema actually enforces", () => {
        const name = categoryDocs["/categoryies"].post.requestBody.content["multipart/form-data"].schema.properties.name;

        expect(addCategorySchema.validate({ name: "x".repeat((name.minLength as number) - 1) }).error).toBeDefined();
        expect(addCategorySchema.validate({ name: "x".repeat(name.minLength as number) }).error).toBeUndefined();
        expect(addCategorySchema.validate({ name: "x".repeat(name.maxLength as number) }).error).toBeUndefined();
        expect(addCategorySchema.validate({ name: "x".repeat((name.maxLength as number) + 1) }).error).toBeDefined();
    });

    it("documents the list query the schema accepts, including the limit cap", () => {
        const parameters = categoryDocs["/categoryies"].get.parameters as unknown as Array<{
            name: string;
            schema: Record<string, number | string | string[]>;
        }>;
        const limit = parameters.find((p) => p.name === "limit");

        expect(limit).toBeDefined();
        const cap = limit!.schema.maximum as number;
        expect(listCategoriesSchema.validate({ limit: cap }).error).toBeUndefined();
        expect(listCategoriesSchema.validate({ limit: cap + 1 }).error).toBeDefined();
    });

    /** The document says an empty PATCH is accepted; the schema has to agree. */
    it("an empty update really is accepted, as the document claims", () => {
        const described = categoryDocs["/categoryies/{id}"].patch.description as string;
        expect(described).toContain("Sending neither is accepted");

        const { error } = updateCategorySchema.validate(
            { id: "665f1a119a3e4d0012ab3400" },
            { abortEarly: false, stripUnknown: true, convert: true }
        );

        expect(error).toBeUndefined();
    });
});

describe("the documented responses match the ones the module can produce", () => {
    const responsesFor = (path: keyof typeof categoryDocs, method: string) =>
        Object.keys(
            (categoryDocs[path] as Record<string, { responses: Record<string, unknown> }>)[method].responses
        );

    it("documents 200 for the two reads and 201 for a created category", () => {
        expect(responsesFor("/categoryies", "get")).toContain("200");
        expect(responsesFor("/categoryies/{id}", "get")).toContain("200");
        expect(responsesFor("/categoryies", "post")).toContain("201");
    });

    it("documents the 409 a delete now answers while products still reference the category", () => {
        const del = categoryDocs["/categoryies/{id}"].delete;

        expect(responsesFor("/categoryies/{id}", "delete")).toContain("409");
        expect(JSON.stringify(del.responses["409"])).toContain("CATEGORY_IN_USE");
        expect(del.description as string).toContain("CATEGORY_IN_USE");
    });

    it("documents that a delete cascades nothing and nulls nothing", () => {
        const described = categoryDocs["/categoryies/{id}"].delete.description as string;

        expect(described).toContain("Nothing is cascaded");
        expect(described).toContain("CATEGORY_NOT_FOUND");
    });

    it("documents the admin gate on every write", () => {
        for (const [path, method] of [
            ["/categoryies", "post"],
            ["/categoryies/{id}", "patch"],
            ["/categoryies/{id}", "delete"],
        ] as const) {
            expect(responsesFor(path, method)).toContain("401");
            expect(responsesFor(path, method)).toContain("403");
        }
    });

    it("leaves the two reads public, with no auth response documented", () => {
        expect(responsesFor("/categoryies", "get")).not.toContain("401");
        expect(responsesFor("/categoryies/{id}", "get")).not.toContain("403");
    });
});
