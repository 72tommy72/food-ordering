/** A point on the map. */
export interface LatLng {
    lat: number;
    lng: number;
}

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres - "as the crow flies", which is what dispatch and pay can know without a routing service. */
export function distanceKm(a: LatLng, b: LatLng): number {
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Whether a point lies inside a polygon (ray casting on lat/lng - a city's
 * zones are small enough for the plane to be exact for practical purposes).
 * A point on the edge counts as inside.
 */
export function pointInPolygon(point: LatLng, polygon: LatLng[]): boolean {
    if (polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i];
        const b = polygon[j];
        // On the segment a-b?
        const cross = (point.lat - a.lat) * (b.lng - a.lng) - (point.lng - a.lng) * (b.lat - a.lat);
        if (Math.abs(cross) < 1e-12 && Math.min(a.lng, b.lng) <= point.lng && point.lng <= Math.max(a.lng, b.lng) && Math.min(a.lat, b.lat) <= point.lat && point.lat <= Math.max(a.lat, b.lat)) {
            return true;
        }
        const crosses = a.lat > point.lat !== b.lat > point.lat && point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng;
        if (crosses) inside = !inside;
    }
    return inside;
}

/** The polygon's area in squared degrees (shoelace) - for comparing zones, not for display. */
export function polygonArea(polygon: LatLng[]): number {
    let sum = 0;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        sum += polygon[j].lng * polygon[i].lat - polygon[i].lng * polygon[j].lat;
    }
    return Math.abs(sum) / 2;
}
