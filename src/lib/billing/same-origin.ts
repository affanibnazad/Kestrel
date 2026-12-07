// Payment actions (start a checkout, change a paying plan) only run from Kestrel's own page (7 Dec 2026).
// A plain link or a form on another website must never charge an owner who happens to be signed in.
// Browsers send Sec-Fetch-Site on every request; older ones send Origin on a POST. Neither present = refused.
export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
