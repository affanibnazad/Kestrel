// Find leads → Search Google Maps: the Google Places API (New) Text Search, run with the team's own key.
// Pure helpers (request, answer → leads), shared by the search route and its unit tests. No network here.
//
// Cost (Google price list, 7 Dec 2026): asking for website or phone makes every page a "Text Search Enterprise" call:
// 1,000 free calls a month, then $35 per 1,000. One page holds up to 20 businesses; Google gives at most 3 pages
// (60 businesses) for one search.
//
// Google's terms: only the place ID may be kept without limit. Kestrel saves the businesses a person picks as leads,
// with the place ID in data.place_id. The search page shows "Results from Google Maps", as Google asks when no map is shown.

export const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";
export const PAGE_SIZE = 20;
export const MAX_PAGES = 3;

// Only what a lead needs. websiteUri and the phone fields are Enterprise fields: they set the price (see above).
export const FIELD_MASK = [
  "places.id", "places.displayName", "places.formattedAddress", "places.primaryTypeDisplayName", "places.businessStatus",
  "places.websiteUri", "places.internationalPhoneNumber", "places.nationalPhoneNumber", "places.googleMapsUri",
  "places.rating", "places.userRatingCount", "nextPageToken",
].join(",");

export type PlacesQuery = { what: string; where: string; pageToken?: string };

const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// "video agencies" + "Leeds" → "video agencies in Leeds". Returns null when "what" is empty or the input looks wrong.
export function searchText(q: { what?: unknown; where?: unknown }): string | null {
  const what = clean(q.what, 120), where = clean(q.where, 120);
  if (what.length < 2) return null;
  return where ? `${what} in ${where}` : what;
}

// The request body. A next page must repeat the same text (Google's rule), so the text is always sent.
export function placesBody(text: string, pageToken?: string) {
  const body: Record<string, unknown> = { textQuery: text, pageSize: PAGE_SIZE };
  if (pageToken) body.pageToken = pageToken;
  return body;
}

type GPlace = {
  id?: string; displayName?: { text?: string }; formattedAddress?: string; primaryTypeDisplayName?: { text?: string };
  businessStatus?: string; websiteUri?: string; internationalPhoneNumber?: string; nationalPhoneNumber?: string;
  googleMapsUri?: string; rating?: number; userRatingCount?: number;
};

// One business as the search page shows it and as it is saved (lib/leads.ts toRow reads these names).
export type PlaceLead = {
  name: string; category: string | null; location: string | null; address: string | null; source: "maps";
  website: string | null; phone: string | null; keyword: string;
  place_id: string; maps_url: string | null; rating: number | null; reviews: number | null;
};

// Website as Google gives it, without Google's tracking parts. Only http(s) addresses are kept.
export function cleanWebsite(url: unknown): string | null {
  const s = clean(url, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    for (const p of [...u.searchParams.keys()]) if (/^utm_|^gclid$|^fbclid$/i.test(p)) u.searchParams.delete(p);
    const out = u.toString();
    return u.pathname === "/" && !u.search && !u.hash ? out.replace(/\/$/, "") : out;
  } catch { return null; }
}

// Google's answer → leads. Closed businesses and answers without a place ID or name are left out.
export function placesToLeads(answer: unknown, q: { what: string; where: string }): { leads: PlaceLead[]; next: string | null; closed: number } {
  const a = (answer ?? {}) as { places?: GPlace[]; nextPageToken?: string };
  const leads: PlaceLead[] = [];
  let closed = 0;
  for (const p of Array.isArray(a.places) ? a.places : []) {
    const name = clean(p.displayName?.text, 200);
    const id = clean(p.id, 300);
    if (!name || !id) continue;
    if (p.businessStatus && p.businessStatus !== "OPERATIONAL") { closed++; continue; }
    leads.push({
      name, category: clean(p.primaryTypeDisplayName?.text, 100) || null,
      location: clean(q.where, 120) || null, address: clean(p.formattedAddress, 300) || null, source: "maps",
      website: cleanWebsite(p.websiteUri), phone: clean(p.internationalPhoneNumber || p.nationalPhoneNumber, 40) || null,
      keyword: clean(q.what, 120), place_id: id, maps_url: cleanWebsite(p.googleMapsUri),
      rating: typeof p.rating === "number" ? p.rating : null, reviews: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    });
  }
  const next = typeof a.nextPageToken === "string" && a.nextPageToken ? a.nextPageToken : null;
  return { leads, next, closed };
}

// Google's error → a plain sentence for the page.
export function placesError(status: number, body: unknown): string {
  const msg = String((body as { error?: { message?: string } } | null)?.error?.message ?? "");
  if (status === 400 && /api key/i.test(msg)) return "Google did not accept your team's Google Maps key. Replace it in Integrations → Services.";
  if (status === 403) return /not been used|disabled|SERVICE_DISABLED/i.test(msg)
    ? "The Places API (New) is not switched on for this key's Google Cloud project. Turn it on in Google Cloud → APIs & Services, then try again."
    : "Google refused this key. Check its API restrictions allow the Places API (New), or that billing is set up.";
  if (status === 429) return "Google says this key has reached its limit. Try again later or raise the quota in Google Cloud.";
  if (status === 400) return "Google could not run that search. Change the words and try again.";
  return `Google Maps answered with an error (${status}). Try again in a minute.`;
}

// A PlaceLead without its empty fields, in the shape lib/leads.ts (dedupeKey, toRow) reads. Empty fields are left out,
// so a business with no website is matched by its phone, then by its name and place.
export function placeExt(l: PlaceLead) {
  const u = <T,>(v: T | null) => (v === null || v === "" ? undefined : v);
  return {
    name: l.name, source: l.source, keyword: l.keyword, place_id: l.place_id,
    category: u(l.category), location: u(l.location), address: u(l.address), website: u(l.website), phone: u(l.phone),
    maps_url: u(l.maps_url), rating: u(l.rating), reviews: u(l.reviews),
  };
}
