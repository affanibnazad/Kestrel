import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { FIELD_MASK, MAX_PAGES, PLACES_URL, placesBody, placesError, placesToLeads, searchText } from "@/lib/places";

// Find leads → Search Google Maps. Runs one page (up to 20 businesses) of a Google Places Text Search with the team's
// own Google Maps key (database 20261207a). Nothing is saved here: the page shows the results and the person picks
// which ones become leads (saved like a CSV import, with the same duplicate and Do-not-contact rules).
// The key is read on the server and never returned. Each call is one paid Google call on the team's key (lib/places.ts).
export const maxDuration = 30;

export async function POST(request: Request) {
  if (!(await currentUser())) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { what?: unknown; where?: unknown; pageToken?: unknown; page?: unknown };
  const text = searchText(body);
  if (!text) return NextResponse.json({ error: "Type what kind of business to look for, for example \"dentists\"." }, { status: 400 });
  const page = typeof body.page === "number" && Number.isInteger(body.page) ? body.page : 1;
  if (page < 1 || page > MAX_PAGES) return NextResponse.json({ error: `Google gives at most ${MAX_PAGES * 20} results for one search. Change the words or the place to see others.` }, { status: 400 });
  const pageToken = typeof body.pageToken === "string" && body.pageToken.length <= 2000 ? body.pageToken : undefined;
  if (page > 1 && !pageToken) return NextResponse.json({ error: "Nothing more to show." }, { status: 400 });

  const secret = process.env.MAIL_SERVER_SECRET || "";
  if (secret.length < 32) return NextResponse.json({ error: "Search is not switched on yet (server secret)." }, { status: 503 });
  const sb = await supabaseServer();
  const { data: key, error } = await sb.rpc("places_key_for_server", { server_secret: secret });
  if (error) {
    const m = error.message;
    const say = /PLAN_NEEDED/.test(m) ? m.replace(/^PLAN_NEEDED:\s*/, "")
      : /can change leads|search for leads/.test(m) ? "Your role can view leads but not search for new ones. Ask your team owner."
      : "Search Google Maps is coming soon to your workspace.";
    return NextResponse.json({ error: say }, { status: 403 });
  }
  if (!key) return NextResponse.json({ error: "Your team has no Google Maps key yet. Add one in Integrations → Services.", needKey: true }, { status: 400 });

  let res: Response;
  try {
    res = await fetch(PLACES_URL, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", "x-goog-api-key": String(key), "x-goog-fieldmask": FIELD_MASK },
      body: JSON.stringify(placesBody(text, pageToken)),
    });
  } catch { return NextResponse.json({ error: "Could not reach Google Maps. Try again in a minute." }, { status: 502 }); }
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) return NextResponse.json({ error: placesError(res.status, answer) }, { status: 502 });

  const what = String(body.what ?? "").replace(/\s+/g, " ").trim(), where = String(body.where ?? "").replace(/\s+/g, " ").trim();
  const { leads, next, closed } = placesToLeads(answer, { what, where });
  return NextResponse.json({ leads, next: page < MAX_PAGES ? next : null, page, closed });
}
