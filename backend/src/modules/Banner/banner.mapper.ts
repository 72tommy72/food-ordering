import { BannerRecord } from "./banner.repository";
import { BannerLinkResponse, BannerResponse, BannerStatus, ManagedBannerResponse } from "./banner.types";
import { ar } from "../../common/i18n/arabic";

export function linkOf(record: Pick<BannerRecord, "link">): BannerLinkResponse {
    const { type, target } = record.link ?? { type: "none" };
    switch (type) {
        case "restaurant":
        case "product":
        case "category":
            return { type, id: target ?? "" };
        case "cuisine":
            return { type, cuisine: target ?? "" };
        case "url":
            return { type, url: target ?? "" };
        default:
            return { type: "none" };
    }
}

export const statusOf = (record: Pick<BannerRecord, "isActive" | "startsAt" | "endsAt">, now = new Date()): BannerStatus => {
    if (!record.isActive) return "inactive";
    if (record.startsAt > now) return "scheduled";
    if (record.endsAt && record.endsAt < now) return "ended";
    return "live";
};

export const toBannerResponse = (record: BannerRecord): BannerResponse => ({
    _id: String(record._id),
    title: record.title,
    titleAr: ar(record.titleAr),
    subtitle: record.subtitle ?? null,
    subtitleAr: ar(record.subtitleAr),
    image: { url: record.image.url, id: record.image.id },
    link: linkOf(record),
    sortOrder: record.sortOrder,
});

export const toManagedBannerResponse = (record: BannerRecord, now = new Date()): ManagedBannerResponse => ({
    ...toBannerResponse(record),
    zoneIds: (record.zoneIds ?? []).map(String),
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt ? record.endsAt.toISOString() : null,
    isActive: record.isActive,
    status: statusOf(record, now),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});
