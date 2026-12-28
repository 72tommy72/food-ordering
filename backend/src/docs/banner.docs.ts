import { failure, op, pagingQuery, paginationExample } from "./builder";

/** Home-screen banners: managed by administrators, read by the app. */

const banner = {
    _id: "665f6a119a3e4d0012ab6a01",
    title: "Burger week - 20% off",
    titleAr: "أسبوع البرجر - خصم ٢٠٪",
    subtitle: "At Nile Burger House, until Friday",
    subtitleAr: "في بيت برجر النيل لحد الجمعة",
    image: { url: "https://res.cloudinary.com/demo/image/upload/v1/banner.png", id: "banners/images/abc" },
    link: { type: "restaurant", id: "665f1a119a3e4d0012ab3601" },
    sortOrder: 0,
};
const managed = {
    ...banner,
    zoneIds: ["665f1a119a3e4d0012ab3501"],
    startsAt: "2026-03-01T00:00:00.000Z",
    endsAt: "2026-03-07T21:59:59.000Z",
    isActive: true,
    status: "live",
    createdAt: "2026-02-28T12:00:00.000Z",
    updatedAt: "2026-02-28T12:00:00.000Z",
};

const linkNote =
    "`linkType` says what tapping it opens, `linkTarget` which one: `restaurant`, `product` or `category` (an id that must " +
    "exist), `cuisine` (e.g. `burgers`), `url` (an https:// address) or `none` (the default). The response gives `link` as " +
    "`{ type, id }`, `{ type: \"cuisine\", cuisine }`, `{ type: \"url\", url }` or `{ type: \"none\" }`.";

const fields = (required: boolean) => ({
    type: "object",
    ...(required ? { required: ["title", "bannerImage"] } : {}),
    properties: {
        title: { type: "string", minLength: 2, maxLength: 80 },
        titleAr: { type: "string", maxLength: 80 },
        subtitle: { type: "string", maxLength: 160 },
        subtitleAr: { type: "string", maxLength: 160 },
        linkType: { type: "string", enum: ["none", "restaurant", "product", "category", "cuisine", "url"] },
        linkTarget: { type: "string", maxLength: 500 },
        zoneIds: { type: "string", description: "Comma-separated delivery zone ids (a JSON array on JSON requests); empty = everywhere" },
        startsAt: { type: "string", format: "date-time", description: "Default: now" },
        endsAt: { type: "string", format: "date-time", description: "Optional; empty string removes it (update)" },
        isActive: { type: "boolean" },
        sortOrder: { type: "integer", minimum: -1000, maximum: 1000, description: "Lower first" },
        bannerImage: { type: "string", format: "binary", description: "png, jpg, jpeg or webp, up to 5 MB" },
    },
});

const notFound = failure("BANNER_NOT_FOUND - no banner has this id", "BANNER_NOT_FOUND", "Banner not found");
const linkErrors = {
    404: failure(
        "LINK_TARGET_NOT_FOUND - the linked restaurant, product or category does not exist; ZONE_NOT_FOUND - a zone in zoneIds does not exist",
        "LINK_TARGET_NOT_FOUND",
        "The linked restaurant does not exist"
    ),
    422: failure("VALIDATION_ERROR - a field failed validation, a link without a target, a non-https url, endsAt before startsAt", "VALIDATION_ERROR", "Validation failed"),
};

export const bannerDocs = {
    "/banners": {
        get: op({
            tag: "Banners",
            summary: "Home-screen banners",
            description:
                "Live banners (active, started, not ended) for the customer's zone plus those shown everywhere, lowest `sortOrder` " +
                "first, at most 20. Without `zoneId`, only the banners shown everywhere. A banner linking to a restaurant that is not " +
                "listed, or a dish that cannot be ordered, is left out. " +
                linkNote,
            query: [{ name: "zoneId", schema: { type: "string" }, description: "The customer's delivery zone (from their address)" }],
            ok: { description: "The banners", example: { banners: [banner] } },
        }),
        post: op({
            tag: "Banners",
            summary: "Create a banner",
            description: `Multipart with a \`bannerImage\`. ${linkNote} Recorded in the audit log (field names only).`,
            roles: ["admin"],
            body: { multipart: true, example: { title: banner.title, titleAr: banner.titleAr, linkType: "restaurant", linkTarget: banner.link.id }, schema: fields(true) },
            ok: { status: 201, description: "The new banner", example: { message: "Banner created", banner: managed } },
            errors: {
                400: failure("IMAGE_REQUIRED - no bannerImage was sent", "IMAGE_REQUIRED", "A banner needs an image"),
                ...linkErrors,
            },
        }),
    },

    "/banners/manage": {
        get: op({
            tag: "Banners",
            summary: "Every banner",
            description: "All banners with their run and a computed `status`: live, scheduled (starts later), ended, or inactive (switched off).",
            roles: ["admin"],
            query: [...pagingQuery(), { name: "status", schema: { type: "string", enum: ["live", "scheduled", "ended", "inactive"] } }],
            ok: { description: "One page", example: { banners: [managed], pagination: paginationExample } },
        }),
    },

    "/banners/{id}": {
        patch: op({
            tag: "Banners",
            summary: "Edit a banner",
            description: "Multipart; any field and/or a new `bannerImage` (the old image is removed once the change is saved).",
            roles: ["admin"],
            params: [{ name: "id" }],
            body: { multipart: true, example: { isActive: false }, schema: fields(false) },
            ok: { description: "The updated banner", example: { message: "Banner updated", banner: { ...managed, isActive: false, status: "inactive" } } },
            errors: { ...linkErrors, 404: notFound },
        }),
        delete: op({
            tag: "Banners",
            summary: "Delete a banner",
            description: "Removes the banner and its image.",
            roles: ["admin"],
            params: [{ name: "id" }],
            ok: { description: "Deleted", example: { message: "Banner deleted" } },
            errors: { 404: notFound },
        }),
    },
};
