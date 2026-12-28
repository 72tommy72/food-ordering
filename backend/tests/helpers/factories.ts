import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { User, IUser } from "../../src/modules/Auth/auth.model";
import { Token } from "../../src/models/token.model";
import { Product } from "../../src/modules/Product/product.model";
import { Category } from "../../src/modules/Category/category.model";
import { Branch, Restaurant } from "../../src/modules/Restaurant/restaurant.model";
import { DeliveryZone } from "../../src/modules/Delivery/delivery.model";
import { Address } from "../../src/modules/Address/address.model";
import { env } from "../../src/config/env";
import { sha256Hex } from "../../src/common/security/hash";

export const PASSWORD = "Passw0rdTest";

export async function makeUser(
    overrides: Partial<Pick<IUser, "email" | "userName" | "role" | "isConfirmed">> = {}
): Promise<IUser> {
    const suffix = new mongoose.Types.ObjectId().toString().slice(-6);
    return User.create({
        userName: overrides.userName ?? `user${suffix}`,
        email: overrides.email ?? `user${suffix}@example.com`,
        password: await bcrypt.hash(PASSWORD, env.SALT_ROUNDS),
        isConfirmed: overrides.isConfirmed ?? true,
        role: overrides.role ?? "customer",
    });
}

/** Issues a JWT *and* the Token row (its digest) the auth middleware validates against. */
export async function makeSession(user: IUser): Promise<string> {
    // A jwtid per session, as login does: two sessions made in the same second stay distinct.
    const token = jwt.sign({ userId: user._id, role: user.role }, env.JWT_SECRET, {
        expiresIn: "1d",
        jwtid: new mongoose.Types.ObjectId().toString(),
    });
    const decoded = jwt.decode(token) as { exp: number };
    await Token.create({ token: sha256Hex(token), user: user._id, expiredAt: new Date(decoded.exp * 1000) });
    return token;
}

/** The stored form of a session token - what the `tokens` collection holds. */
export const sessionDigest = (token: string): string => sha256Hex(token);

export async function makeAuthedUser(
    overrides: Parameters<typeof makeUser>[0] = {}
): Promise<{ user: IUser; token: string; auth: string }> {
    const user = await makeUser(overrides);
    const token = await makeSession(user);
    return { user, token, auth: `${env.BEARER_TOKEN}${token}` };
}

export async function makeCategory(name = `cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`) {
    return Category.create({ name, image: { url: "http://img/x.png", id: "x" } });
}

export async function makeProduct(
    overrides: {
        price?: number;
        quantity?: number;
        name?: string;
        branchId?: mongoose.Types.ObjectId;
        available?: boolean;
        optionGroups?: Array<{ name: string; minSelect: number; maxSelect: number; options: Array<{ name: string; priceDelta: number; available?: boolean }> }>;
    } = {}
) {
    const category = await makeCategory();
    const branchId = overrides.branchId ?? ((await makeBranch())._id as mongoose.Types.ObjectId);
    return Product.create({
        branchId,
        optionGroups: overrides.optionGroups ?? [],
        name: overrides.name ?? "Margherita",
        description: "Classic pizza",
        price: overrides.price ?? 10,
        quantity: overrides.quantity ?? 5,
        available: overrides.available ?? true,
        image: { url: "http://img/p.png", id: "p" },
        category: category._id,
    });
}

/* ------------------------------------------------ multi-restaurant platform */

const shortId = () => new mongoose.Types.ObjectId().toString().slice(-6);

export async function makeZone(overrides: Partial<{ name: string; city: string; fee: number; minimumOrder: number; etaMinutes: number; isActive: boolean }> = {}) {
    return DeliveryZone.create({
        name: overrides.name ?? `Zone ${shortId()}`,
        city: overrides.city ?? "Cairo",
        fee: overrides.fee ?? 20,
        minimumOrder: overrides.minimumOrder ?? 0,
        etaMinutes: overrides.etaMinutes ?? 25,
        isActive: overrides.isActive ?? true,
    });
}

export async function makeRestaurant(overrides: Partial<{ name: string; ownerId: mongoose.Types.ObjectId; isActive: boolean; cuisines: string[] }> = {}) {
    const name = overrides.name ?? `Restaurant ${shortId()}`;
    return Restaurant.create({
        name,
        slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${shortId()}`,
        cuisines: overrides.cuisines ?? ["burgers"],
        ownerId: overrides.ownerId,
        isActive: overrides.isActive ?? true,
    });
}

export async function makeBranch(
    overrides: Partial<{
        restaurantId: mongoose.Types.ObjectId;
        name: string;
        isAcceptingOrders: boolean;
        openingHours: Array<{ day: number; open: string; close: string }>;
        servesZones: mongoose.Types.ObjectId[];
        preparationMinutes: number;
    }> = {}
) {
    const restaurantId = overrides.restaurantId ?? (await makeRestaurant())._id;
    return Branch.create({
        restaurantId,
        name: overrides.name ?? `Branch ${shortId()}`,
        address: { line1: "1 Test Street", city: "Cairo" },
        phone: "+20 100 000 0000",
        openingHours: overrides.openingHours ?? [],
        isAcceptingOrders: overrides.isAcceptingOrders ?? true,
        preparationMinutes: overrides.preparationMinutes ?? 20,
        servesZones: overrides.servesZones ?? [],
    });
}

/** A vendor, a listed restaurant they own and one branch of it - the usual starting point. */
export async function makeVendorBranch(overrides: { servesZones?: mongoose.Types.ObjectId[] } = {}) {
    const vendor = await makeAuthedUser({ role: "vendor" });
    const restaurant = await makeRestaurant({ ownerId: vendor.user._id as mongoose.Types.ObjectId });
    const branch = await makeBranch({ restaurantId: restaurant._id as mongoose.Types.ObjectId, servesZones: overrides.servesZones });
    return { vendor, restaurant, branch };
}

/**
 * A ready-to-order storefront: a zone, a vendor's listed restaurant with a
 * branch serving that zone, and a customer with a saved address in it.
 */
export async function makeStorefront(
    options: { fee?: number; minimumOrder?: number; etaMinutes?: number; preparationMinutes?: number; phone?: string | null } = {}
) {
    const zone = await makeZone({ fee: options.fee ?? 25, minimumOrder: options.minimumOrder ?? 0, etaMinutes: options.etaMinutes ?? 25 });
    const vendor = await makeAuthedUser({ role: "vendor" });
    const restaurant = await makeRestaurant({ name: `Burger Place ${shortId()}`, ownerId: vendor.user._id as mongoose.Types.ObjectId });
    const branch = await makeBranch({
        restaurantId: restaurant._id as mongoose.Types.ObjectId,
        servesZones: [zone._id as mongoose.Types.ObjectId],
        preparationMinutes: options.preparationMinutes ?? 20,
    });
    const customer = await makeAuthedUser();
    const address = await Address.create({
        userId: customer.user._id,
        label: "home",
        line1: "12 Brazil Street",
        floor: "4",
        city: "Cairo",
        zoneId: zone._id,
        ...(options.phone === null ? {} : { phone: options.phone ?? "+20 100 000 0000" }),
        isDefault: true,
    });
    return { zone, vendor, restaurant, branch, customer, address };
}

/** A burger with a required size and optional extras, on a branch's menu. */
export async function makeBurger(branchId: mongoose.Types.ObjectId, overrides: { price?: number; quantity?: number; name?: string } = {}) {
    return makeProduct({
        branchId,
        name: overrides.name ?? "Smash Burger",
        price: overrides.price ?? 100,
        quantity: overrides.quantity ?? 20,
        optionGroups: [
            { name: "Size", minSelect: 1, maxSelect: 1, options: [{ name: "Single", priceDelta: 0 }, { name: "Double", priceDelta: 50 }] },
            { name: "Extras", minSelect: 0, maxSelect: 2, options: [{ name: "Bacon", priceDelta: 20 }, { name: "Cheese", priceDelta: 10 }] },
        ],
    });
}

/** `{ groupId, optionIds }` picks by option NAME, for readable tests. */
export function pick(product: { optionGroups: Array<{ _id: unknown; name: string; options: Array<{ _id: unknown; name: string }> }> }, choices: Record<string, string[]>) {
    return Object.entries(choices).map(([groupName, names]) => {
        const group = product.optionGroups.find((g) => g.name === groupName)!;
        return { groupId: String(group._id), optionIds: names.map((n) => String(group.options.find((o) => o.name === n)!._id)) };
    });
}
