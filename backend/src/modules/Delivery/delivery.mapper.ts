import { ZoneRecord } from "./delivery.repository";
import { ZoneResponse } from "./delivery.types";
import { ar } from "../../common/i18n/arabic";

export const toZoneResponse = (record: ZoneRecord): ZoneResponse => ({
    _id: String(record._id),
    name: record.name,
    nameAr: ar(record.nameAr),
    city: record.city,
    ...(record.cityAr ? { cityAr: record.cityAr } : {}),
    fee: record.fee,
    minimumOrder: record.minimumOrder,
    etaMinutes: record.etaMinutes,
    isActive: record.isActive,
    boundary: record.boundary?.length ? record.boundary.map((p) => ({ lat: p.lat, lng: p.lng })) : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});
