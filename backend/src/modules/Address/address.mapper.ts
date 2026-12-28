import { AddressRecord } from "./address.repository";
import { AddressResponse, ZoneSummary } from "./address.types";

const optional = <K extends string>(key: K, value: string | undefined) => (value ? { [key]: value } : {});

export const toAddressResponse = (record: AddressRecord, zone: ZoneSummary | null, deliverable = !!zone?.isActive): AddressResponse => ({
    _id: String(record._id),
    label: record.label,
    ...optional("title", record.title),
    line1: record.line1,
    ...optional("building", record.building),
    ...optional("floor", record.floor),
    ...optional("apartment", record.apartment),
    ...optional("area", record.area),
    ...optional("areaAr", record.areaAr),
    city: record.city,
    ...optional("cityAr", record.cityAr),
    zoneId: String(record.zoneId),
    zone,
    ...optional("phone", record.phone),
    ...optional("notes", record.notes),
    ...(record.location ? { location: { lat: record.location.lat, lng: record.location.lng } } : {}),
    isDefault: record.isDefault,
    isDeliverable: deliverable,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
});
