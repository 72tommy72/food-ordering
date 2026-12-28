/**
 * Brings a database written by the single-restaurant version up to the
 * multi-restaurant platform. Idempotent: run it as often as you like; a second
 * run finds nothing left to change.
 *
 *   npm run migrate:legacy -- --dry-run     # report what would change
 *   npm run migrate:legacy                  # apply
 *
 * What it does, in order:
 *
 *  1. accounts with the old `user` role become `customer`;
 *  2. if anything needs a home, it makes one storefront - a "Default" delivery
 *     zone, a listed restaurant and a branch serving that zone (names from
 *     LEGACY_RESTAURANT_NAME / LEGACY_CITY, with sensible defaults);
 *  3. products without a branch are put on that branch's menu;
 *  4. old orders are rewritten into the new snapshot shape - the old
 *     free-text shipping address becomes the delivery address line, `stripe`
 *     becomes `card`, a one-entry timeline records the import - and keep their
 *     status, totals and payment state;
 *  5. old baskets (a different line shape, and holding no prices) are emptied;
 *  6. product and restaurant ratings are recomputed from the reviews.
 *
 * Legacy documents do not satisfy the new schemas, so they are read and
 * written through the driver's collections, not through validated models.
 */
import "dotenv/config";
import mongoose, { Types } from "mongoose";
import { User } from "../modules/Auth/auth.model";
import { Product } from "../modules/Product/product.model";
import { Order } from "../modules/Order/order.model";
import { Cart } from "../modules/Cart/cart.model";
import { Review } from "../modules/Reviews/reviews.model";
import { DeliveryZone } from "../modules/Delivery/delivery.model";
import { Branch, Restaurant } from "../modules/Restaurant/restaurant.model";
import { getPlatformSettings } from "../modules/Settings/settings.service";
import { refreshRatings } from "../modules/Reviews/reviews.service";
import { money } from "../common/money/totals";

export interface MigrationReport {
    dryRun: boolean;
    usersRenamed: number;
    storefrontCreated: boolean;
    productsAssigned: number;
    ordersRewritten: number;
    cartsEmptied: number;
    ratingsRefreshed: number;
}

interface LegacyOrder {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    items?: Array<{ product?: Types.ObjectId; productId?: Types.ObjectId; name?: string; price?: number; quantity?: number }>;
    shippingAddress?: string;
    paymentMethod?: string;
    orderStatus?: string;
    createdAt?: Date;
    updatedAt?: Date;
}

const LEGACY_NOTE = "Imported from the single-restaurant version";

interface Home {
    zone: { _id: Types.ObjectId; name: string; city: string } | null;
    restaurant: { _id: Types.ObjectId; name: string } | null;
    branch: { _id: Types.ObjectId; name: string; address?: { line1: string; area?: string; city: string }; phone?: string } | null;
    created: boolean;
}

async function ensureStorefront(dryRun: boolean): Promise<Home> {
    const city = process.env.LEGACY_CITY?.trim() || "Main city";
    const name = process.env.LEGACY_RESTAURANT_NAME?.trim() || "Main Restaurant";
    const plain = <T>(doc: unknown) => doc as T;

    let zone = plain<Home["zone"]>(await DeliveryZone.findOne({ name: "Default", city }).lean());
    let restaurant = plain<Home["restaurant"]>(await Restaurant.findOne({ slug: "main-restaurant" }).lean());
    let branch = restaurant ? plain<Home["branch"]>(await Branch.findOne({ restaurantId: restaurant._id }).sort({ createdAt: 1 }).lean()) : null;
    const created = !zone || !restaurant || !branch;
    if (dryRun) return { zone, restaurant, branch, created };

    if (!zone) zone = plain((await DeliveryZone.create({ name: "Default", city, fee: 0, minimumOrder: 0, etaMinutes: 30, isActive: true })).toObject());
    if (!restaurant) restaurant = plain((await Restaurant.create({ name, slug: "main-restaurant", cuisines: [], isActive: true })).toObject());
    if (!branch) {
        branch = plain(
            (
                await Branch.create({
                    restaurantId: restaurant!._id,
                    name: "Main branch",
                    address: { line1: "Main branch", city },
                    phone: "0000000000",
                    openingHours: [],
                    isAcceptingOrders: true,
                    preparationMinutes: 20,
                    servesZones: [zone!._id],
                })
            ).toObject()
        );
    }
    return { zone, restaurant, branch, created };
}

export async function migrateLegacyData(options: { dryRun?: boolean } = {}): Promise<MigrationReport> {
    const dryRun = options.dryRun === true;
    const report: MigrationReport = { dryRun, usersRenamed: 0, storefrontCreated: false, productsAssigned: 0, ordersRewritten: 0, cartsEmptied: 0, ratingsRefreshed: 0 };

    // 1. Roles.
    const legacyUsers = await User.collection.countDocuments({ role: "user" });
    report.usersRenamed = legacyUsers;
    if (!dryRun && legacyUsers) await User.collection.updateMany({ role: "user" }, { $set: { role: "customer" } });

    const orphanProducts = await Product.collection.countDocuments({ branchId: { $exists: false } });
    const legacyOrders = (await Order.collection.find({ branchId: { $exists: false } }).toArray()) as unknown as LegacyOrder[];
    const legacyCarts = await Cart.collection.countDocuments({ revision: { $exists: false } });
    report.productsAssigned = orphanProducts;
    report.ordersRewritten = legacyOrders.length;
    report.cartsEmptied = legacyCarts;

    if (orphanProducts === 0 && legacyOrders.length === 0) {
        report.storefrontCreated = false;
    } else {
        // 2. A home for everything that has none.
        const { zone, restaurant, branch, created } = await ensureStorefront(dryRun);
        report.storefrontCreated = created;

        if (!dryRun && zone && restaurant && branch) {
            // 3. Products.
            await Product.collection.updateMany(
                { branchId: { $exists: false } },
                { $set: { branchId: branch._id, optionGroups: [], ratingAverage: 0, ratingCount: 0 } }
            );

            // 4. Orders.
            const settings = await getPlatformSettings();
            for (const legacy of legacyOrders) {
                const user = await User.collection.findOne({ _id: legacy.userId });
                const items = (legacy.items ?? []).map((line) => {
                    const price = line.price ?? 0;
                    const quantity = line.quantity ?? 1;
                    return {
                        productId: line.productId ?? line.product,
                        name: line.name ?? "Item",
                        basePrice: price,
                        selections: [],
                        unitPrice: price,
                        quantity,
                        lineTotal: money(price * quantity),
                    };
                });
                const status = ["pending", "processing", "out_for_delivery", "delivered", "cancelled"].includes(String(legacy.orderStatus))
                    ? legacy.orderStatus
                    : "pending";
                const at = legacy.updatedAt ?? legacy.createdAt ?? new Date();
                await Order.collection.updateOne(
                    { _id: legacy._id },
                    {
                        $set: {
                            restaurantId: restaurant._id,
                            restaurantName: restaurant.name,
                            branchId: branch._id,
                            branchName: branch.name,
                            items,
                            deliveryFee: 0,
                            tip: 0,
                            fulfillment: "delivery",
                            contactPhone: (user?.phone as string | undefined) ?? "Not recorded",
                            branchAddress: branch.address ?? { line1: "Main branch", city: zone.city },
                            branchPhone: branch.phone ?? "0000000000",
                            currency: settings.currency,
                            deliveryAddress: {
                                line1: legacy.shippingAddress?.trim() || "Not recorded",
                                city: zone.city,
                                zoneId: zone._id,
                                zoneName: zone.name,
                                phone: (user?.phone as string | undefined) ?? "Not recorded",
                            },
                            etaMinutes: 0,
                            paymentMethod: legacy.paymentMethod === "stripe" ? "card" : legacy.paymentMethod ?? "cash",
                            orderStatus: status,
                            timeline: [{ status, at, byRole: "system", note: LEGACY_NOTE }],
                            placedAt: legacy.createdAt ?? at,
                            ...(status === "cancelled" ? { cancellation: { byRole: "system", reason: LEGACY_NOTE, at } } : {}),
                        },
                        $unset: { shippingAddress: 1 },
                    }
                );
            }
        }
    }

    // 5. Baskets of the old shape carry no prices and cannot be read by the new cart.
    if (!dryRun && legacyCarts) {
        await Cart.collection.updateMany(
            { revision: { $exists: false } },
            { $set: { items: [], revision: 0 }, $unset: { coupon: 1, branchId: 1, checkoutLockedUntil: 1 } }
        );
    }

    // 6. Ratings, from the reviews.
    const reviewed = (await Review.collection.distinct("productId")) as Types.ObjectId[];
    report.ratingsRefreshed = reviewed.length;
    if (!dryRun) for (const productId of reviewed) await refreshRatings(String(productId));

    return report;
}

if (require.main === module) {
    (async () => {
        const { env } = await import("../config/env");
        const dryRun = process.argv.includes("--dry-run");
        await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
        try {
            const report = await migrateLegacyData({ dryRun });
            console.log(JSON.stringify(report, null, 2));
        } finally {
            await mongoose.disconnect();
        }
    })().catch((error) => {
        console.error(`Migration failed: ${(error as Error).message}`);
        process.exit(1);
    });
}
