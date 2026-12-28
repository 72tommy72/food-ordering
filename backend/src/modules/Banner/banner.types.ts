import type { PaginationMeta, PaginationParams } from "../../common/http/pagination";
import type { BannerLinkType } from "./banner.model";

export interface ImageUpload {
    buffer: Buffer;
    mimetype: string;
    size: number;
}

export interface BannerInput {
    title: string;
    /** "" or null clears an optional text (update). */
    titleAr?: string | null;
    subtitle?: string | null;
    subtitleAr?: string | null;
    /** What tapping it opens. */
    linkType?: BannerLinkType;
    /** A restaurant, product or category id; a cuisine; or an https URL - by `linkType`. */
    linkTarget?: string;
    /** Only in these delivery zones; empty means everywhere. */
    zoneIds?: string[];
    startsAt?: Date;
    /** null clears it (update). */
    endsAt?: Date | null;
    isActive?: boolean;
    sortOrder?: number;
}

export type BannerUpdateInput = Partial<BannerInput>;

export const BANNER_STATUSES = ["live", "scheduled", "ended", "inactive"] as const;
export type BannerStatus = (typeof BANNER_STATUSES)[number];

export interface ManageBannersQuery extends PaginationParams {
    status?: BannerStatus;
}

export interface PublicBannersQuery {
    zoneId?: string;
}

export type BannerLinkResponse =
    | { type: "none" }
    | { type: "restaurant" | "product" | "category"; id: string }
    | { type: "cuisine"; cuisine: string }
    | { type: "url"; url: string };

export interface BannerResponse {
    _id: string;
    title: string;
    titleAr: string | null;
    subtitle: string | null;
    subtitleAr: string | null;
    image: { url: string; id: string };
    link: BannerLinkResponse;
    sortOrder: number;
}

export interface ManagedBannerResponse extends BannerResponse {
    zoneIds: string[];
    startsAt: string;
    endsAt: string | null;
    isActive: boolean;
    /** Computed now: live, scheduled (starts later), ended, or inactive (switched off). */
    status: BannerStatus;
    createdAt: string;
    updatedAt: string;
}

export interface ManagedBannerPage {
    banners: ManagedBannerResponse[];
    pagination: PaginationMeta;
}
