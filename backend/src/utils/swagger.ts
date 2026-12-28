import authDocs from "../docs/auth.docs";
import { accountDocs } from "../docs/account.docs";
import { productDocs } from "../docs/product.docs";
import { orderDocs } from "../docs/order.docs";
import { ratingDocs } from "../docs/rating.docs";
import { couponDocs } from "../docs/coupon.docs";
import { categoryDocs } from "../docs/category.docs";
import { reviewDocs } from "../docs/reviews.docs";
import { cartDocs } from "../docs/cart.docs";
import { driverDocs } from "../docs/driver.docs";
import { auditDocs } from "../docs/audit.docs";
import { deliveryDocs, settingsDocs } from "../docs/platform.docs";
import { restaurantDocs } from "../docs/restaurant.docs";
import { addressDocs } from "../docs/address.docs";
import { favoriteDocs, searchDocs } from "../docs/discovery.docs";
import { notificationDocs } from "../docs/notification.docs";
import { reportDocs } from "../docs/report.docs";
import { financeDocs } from "../docs/finance.docs";
import { bannerDocs } from "../docs/banner.docs";
import { jobsDocs } from "../docs/jobs.docs";
import { walletDocs } from "../docs/wallet.docs";
import { issueDocs } from "../docs/issue.docs";
import { joinRequestDocs, teamDocs } from "../docs/team.docs";
import { chatDocs } from "../docs/chat.docs";
import { REALTIME_GUIDE } from "../docs/notification.docs";
import { env } from "../config/env";

type PathItem = Record<string, unknown>;
type Paths = Record<string, PathItem>;

/**
 * Several documents can describe different methods of the same path (the
 * original `/auth/me` GET and the later PATCH, for instance). A plain object
 * spread would let the later document silently drop the earlier method, so
 * paths are merged method by method - and a method documented twice is a
 * mistake worth failing loudly on.
 */
export const mergePaths = (...documents: Paths[]): Paths => {
    const merged: Paths = {};
    for (const doc of documents) {
        for (const [path, item] of Object.entries(doc)) {
            const target = (merged[path] ??= {});
            for (const [method, operation] of Object.entries(item)) {
                if (method in target) throw new Error(`OpenAPI: ${method.toUpperCase()} ${path} is documented twice`);
                target[method] = operation;
            }
        }
    }
    return merged;
};

/**
 * The same category operations under the canonical `/categories` path, with
 * the original misspelled `/categoryies` kept and flagged deprecated.
 */
const categoryPaths = (): Paths => {
    const out: Paths = {};
    for (const [path, item] of Object.entries(categoryDocs as Paths)) {
        out[path.replace(/^\/categoryies/, "/categories")] = item;
        out[path] = Object.fromEntries(
            Object.entries(item).map(([method, operation]) => [
                method,
                { ...(operation as Record<string, unknown>), deprecated: true, summary: `${(operation as { summary?: string }).summary ?? ""} (deprecated path - use /categories)` },
            ])
        );
    }
    return out;
};

const swaggerSpec = {
    openapi: "3.0.0",
    info: {
        title: "Food Ordering Platform API",
        version: "2.0.0",
        description:
            "Multi-restaurant food ordering: customers, restaurant owners (vendors), drivers and platform " +
            "administrators. Every success is `{ success: true, ...payload }`; every failure is " +
            "`{ success: false, error: { message, code, details? } }` with a stable machine-readable `code`.\n\n" +
            REALTIME_GUIDE,
    },
    servers: [{ url: env.APP_URL, description: "This deployment" }],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: "http",
                scheme: "bearer",
                bearerFormat: "JWT",
                description:
                    "Send the token returned by POST /auth/login as `Authorization: Bearer <jwt>`. The token is " +
                    "also recorded server-side (as a digest), so logout, a password change and a password reset " +
                    "revoke it immediately.",
            },
        },
    },
    security: [{ bearerAuth: [] }],
    paths: mergePaths(
        authDocs as Paths,
        accountDocs as Paths,
        productDocs as Paths,
        orderDocs as Paths,
        ratingDocs as Paths,
        couponDocs as Paths,
        categoryPaths(),
        reviewDocs as Paths,
        cartDocs as Paths,
        driverDocs as Paths,
        auditDocs as Paths,
        settingsDocs as Paths,
        deliveryDocs as Paths,
        restaurantDocs as Paths,
        addressDocs as Paths,
        searchDocs as Paths,
        favoriteDocs as Paths,
        notificationDocs as Paths,
        reportDocs as Paths,
        financeDocs as Paths,
        bannerDocs as Paths,
        jobsDocs as Paths,
        walletDocs as Paths,
        issueDocs as Paths,
        teamDocs as Paths,
        joinRequestDocs as Paths,
        chatDocs as Paths
    ),
};

export default swaggerSpec;
