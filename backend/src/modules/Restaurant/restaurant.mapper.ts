import { BranchRecord, RestaurantRecord } from "./restaurant.repository";
import { BranchResponse, ImageRef, RestaurantResponse } from "./restaurant.types";
import { isOpenAt } from "./opening-hours";
import { ar } from "../../common/i18n/arabic";

const image = (value?: Partial<ImageRef>): ImageRef | null =>
    value?.url && value?.id ? { url: value.url, id: value.id } : null;

/**
 * A restaurant as published. `ownerId` appears only when `forManagement` is
 * set - the owner and administrators see who owns it, customers do not.
 * `access` tells a vendor whether they own it or are on its staff.
 */
export const toRestaurantResponse = (
    record: RestaurantRecord,
    options: { forManagement?: boolean; branchCount?: number; isOpenNow?: boolean; access?: "owner" | "staff" } = {}
): RestaurantResponse => ({
    _id: String(record._id),
    name: record.name,
    nameAr: ar(record.nameAr),
    slug: record.slug,
    ...(record.description ? { description: record.description } : {}),
    descriptionAr: ar(record.descriptionAr),
    highlights: (record.highlights ?? []).map((h) => ({
        ...(h.icon ? { icon: h.icon } : {}),
        title: h.title,
        titleAr: ar(h.titleAr),
        ...(h.text ? { text: h.text } : {}),
        textAr: ar(h.textAr),
    })),
    logo: image(record.logo),
    cover: image(record.cover),
    cuisines: [...(record.cuisines ?? [])],
    isActive: record.isActive,
    rating: { average: record.ratingAverage ?? 0, count: record.ratingCount ?? 0 },
    serviceRating: {
        average: record.serviceRatingAverage ?? 0,
        count: record.serviceRatingCount ?? 0,
        stars: record.serviceRatingStars?.length === 5 ? [...record.serviceRatingStars] : null,
    },
    ...(options.forManagement ? { ownerId: record.ownerId ? String(record.ownerId) : null } : {}),
    // Money stays with the owner: staff do not see the commission.
    ...(options.forManagement && options.access !== "staff" ? { commissionRate: record.commissionRate ?? null } : {}),
    ...(options.access ? { access: options.access } : {}),
    ...(options.branchCount !== undefined ? { branchCount: options.branchCount } : {}),
    ...(options.isOpenNow !== undefined ? { isOpenNow: options.isOpenNow } : {}),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});

/**
 * A branch as published, with its live state computed for `now` in the
 * platform time zone. `canTakeOrders` is the one flag a client needs to decide
 * whether to show "Order" or "Closed".
 */
export const toBranchResponse = (
    record: BranchRecord,
    context: { restaurantActive: boolean; timeZone: string; now?: Date }
): BranchResponse => {
    const isOpenNow = isOpenAt(record.openingHours ?? [], context.now ?? new Date(), context.timeZone);
    return {
        _id: String(record._id),
        restaurantId: String(record.restaurantId),
        name: record.name,
        nameAr: ar(record.nameAr),
        address: {
            line1: record.address.line1,
            ...(record.address.line1Ar ? { line1Ar: record.address.line1Ar } : {}),
            ...(record.address.area ? { area: record.address.area } : {}),
            ...(record.address.areaAr ? { areaAr: record.address.areaAr } : {}),
            city: record.address.city,
            ...(record.address.cityAr ? { cityAr: record.address.cityAr } : {}),
            ...(record.address.location ? { location: { lat: record.address.location.lat, lng: record.address.location.lng } } : {}),
        },
        phone: record.phone,
        openingHours: (record.openingHours ?? []).map((h) => ({ day: h.day, open: h.open, close: h.close })),
        isAcceptingOrders: record.isAcceptingOrders,
        offersPickup: record.offersPickup ?? true,
        preparationMinutes: record.preparationMinutes,
        servesZones: (record.servesZones ?? []).map(String),
        isOpenNow,
        canTakeOrders: context.restaurantActive && record.isAcceptingOrders && isOpenNow,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
    };
};
