// The directory is for places that are NOT on Zaboni yet. A restaurant that is
// already a partner must not appear twice (once with prices, once without), so
// every save checks it against the restaurants table.

export interface ZaboniRestaurant {
  name: string;
  nameAr: string;
  phone: string;
  lat: number | null;
  lon: number | null;
}

/** Arabic/English name folded for comparison: no diacritics, one alef/yaa/haa, no spaces. */
export function foldName(s: string): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/(^|\s)(مطعم|كافيه|كافي|مطاعم)(?=\s|$)/g, " ")
    .replace(/[^a-z0-9ء-ي]+/g, "");
}

/** The last 9 digits, so 0992…, +963992… and 963992… match. */
export function phoneKey(s: string): string {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}

function metres(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000, toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(bLat - aLat), dLon = toRad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * The Zaboni restaurant this place duplicates, or null. Same phone, same name, or a
 * name that contains the other at almost the same spot (within 150 m).
 */
export function findZaboniDuplicate(
  place: { nameAr: string; phone?: string; lat: number; lon: number },
  restaurants: ZaboniRestaurant[],
): ZaboniRestaurant | null {
  const pName = foldName(place.nameAr);
  const pPhone = phoneKey(place.phone ?? "");
  for (const r of restaurants) {
    if (pPhone && pPhone === phoneKey(r.phone)) return r;
    const names = [foldName(r.nameAr), foldName(r.name)].filter((n) => n.length >= 3);
    if (names.includes(pName)) return r;
    const near = r.lat != null && r.lon != null && metres(place.lat, place.lon, r.lat, r.lon) <= 150;
    if (near && pName.length >= 4 && names.some((n) => n.includes(pName) || pName.includes(n))) return r;
  }
  return null;
}
