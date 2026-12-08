"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";
import { dedupeKey, toRow } from "@/lib/leads";
import { dncBlocks, dncIndex, type DncRow } from "@/lib/dnc";
import { MAX_PAGES, PAGE_SIZE, placeExt, type PlaceLead } from "@/lib/places";

// Find leads → Search Google Maps: type a kind of business and a place, see up to 20 businesses a page from Google Maps
// (team's own Google Maps key, /api/leads/places), tick the ones to keep, save them as leads. Saving works like a CSV
// import: one lead per business (website, else phone, else name + place), a business already in Kestrel is left as it
// is, and Do-not-contact businesses cannot be picked. Each page is one paid Google call on the team's key.
type Acct = { team_id: string; role: string } | null;
type Found = PlaceLead & { key: string; have: boolean; dnc: boolean };

export default function PlacesSearch({ account, dnc, demo, onSaved, go }: { account: Acct; dnc: DncRow[]; demo: boolean; onSaved: () => void; go: (v: string) => void }) {
  const [what, setWhat] = useState("");
  const [where, setWhere] = useState("");
  const [asked, setAsked] = useState<{ what: string; where: string } | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [next, setNext] = useState<{ token: string; page: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [needKey, setNeedKey] = useState(false);
  const canEdit = Boolean(account && account.role !== "viewer") && !demo;

  async function search(more: boolean) {
    if (!account || demo) { setMsg("Search needs a signed-in team."); return; }
    const q = more && asked ? asked : { what: what.trim(), where: where.trim() };
    if (q.what.length < 2) { setMsg("Type what kind of business to look for, for example \"dentists\"."); return; }
    setBusy(true); setMsg("Searching Google Maps…"); setNeedKey(false);
    try {
      const res = await fetch("/api/leads/places", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...q, pageToken: more ? next?.token : undefined, page: more ? next?.page : 1 }) });
      const j = await res.json().catch(() => ({})) as { leads?: PlaceLead[]; next?: string | null; page?: number; closed?: number; error?: string; needKey?: boolean };
      if (!res.ok || j.error) { setMsg(j.error || "Search failed. Try again."); setNeedKey(Boolean(j.needKey)); return; }
      const page = j.page ?? 1;
      const idx = dncIndex(dnc);
      const rows = (j.leads ?? []).map((l) => ({ ...l, key: dedupeKey(placeExt(l)), have: false, dnc: dncBlocks({ website: l.website ?? undefined }, idx) }));
      // Which of these are already leads in this team (same one-lead-per-business key as every import).
      const keys = [...new Set(rows.map((r) => r.key))];
      if (keys.length) {
        const { data } = await supabaseBrowser().from("leads").select("dedupe_key").eq("team_id", account.team_id).in("dedupe_key", keys);
        const have = new Set(((data ?? []) as { dedupe_key: string }[]).map((r) => r.dedupe_key));
        rows.forEach((r) => { r.have = have.has(r.key); });
      }
      const all = more ? [...found, ...rows.filter((r) => !found.some((f) => f.key === r.key))] : rows.filter((r, i) => rows.findIndex((x) => x.key === r.key) === i);
      setAsked(q); setFound(all);
      setPicked((p) => { const n = more ? new Set(p) : new Set<string>(); rows.forEach((r) => { if (!r.have && !r.dnc) n.add(r.key); }); return n; });
      setNext(j.next ? { token: j.next, page: page + 1 } : null);
      const fresh = rows.filter((r) => !r.have && !r.dnc).length;
      setMsg(`${rows.length} ${rows.length === 1 ? "business" : "businesses"} found${fresh !== rows.length ? `, ${fresh} new to Kestrel` : ""}.${j.closed ? ` ${j.closed} closed ${j.closed === 1 ? "business was" : "businesses were"} left out.` : ""}`);
    } catch { setMsg("Could not reach Kestrel. Try again."); } finally { setBusy(false); }
  }

  async function save() {
    if (!account) return;
    const chosen = found.filter((f) => picked.has(f.key) && !f.have && !f.dnc);
    if (!chosen.length) return;
    setBusy(true); setMsg("Saving…");
    try {
      // placeExt keeps only the business's own fields (place_id, maps_url, rating… go into the lead's data).
      const rows = chosen.map((f) => toRow(placeExt(f), account.team_id));
      const { data, error } = await supabaseBrowser().from("leads").upsert(rows, { onConflict: "team_id,dedupe_key", ignoreDuplicates: true }).select("id");
      if (error) throw error;
      const added = data?.length ?? 0;
      const savedKeys = new Set(chosen.map((c) => c.key));
      setFound((all) => all.map((f) => (savedKeys.has(f.key) ? { ...f, have: true } : f)));
      setPicked(new Set());
      setMsg(`Saved ${added} new ${added === 1 ? "lead" : "leads"}.${chosen.length - added ? ` ${chosen.length - added} were already in Kestrel.` : ""} They are in Leads.`);
      onSaved();
    } catch (err) { setMsg(`Could not save: ${(err as Error).message}`); } finally { setBusy(false); }
  }

  const toggle = (k: string) => setPicked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const pickable = found.filter((f) => !f.have && !f.dnc);
  const allOn = pickable.length > 0 && pickable.every((f) => picked.has(f.key));

  return (
    <section className="join-card csv-card">
      <div><b>Search Google Maps <Tip text={`Find businesses without the extension. Uses your team's own Google Maps key (Integrations → Services). Each page of up to ${PAGE_SIZE} results is one Google call: 1,000 a month are free, then Google charges your key about $35 per 1,000. At most ${MAX_PAGES * PAGE_SIZE} results per search.`} /></b>
        <p>Type a kind of business and a place, then pick which ones to keep.</p></div>
      <form className="csv-map" onSubmit={(e) => { e.preventDefault(); search(false); }}>
        <label className="in"><span>What</span><input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. dentists" maxLength={120} autoComplete="off" disabled={!canEdit || busy} /></label>
        <label className="in"><span>Where</span><input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="e.g. Leeds, UK" maxLength={120} autoComplete="off" disabled={!canEdit || busy} /></label>
        <button type="submit" className={`btn go${!canEdit || busy ? " off" : ""}`} disabled={!canEdit || busy}>Search</button>
      </form>
      {msg ? <p className="csv-file" role="status">{msg}{needKey ? <> <button type="button" className="btn small" onClick={() => go("connections")}>Add a Google Maps key</button></> : null}</p> : null}
      {found.length ? (
        <>
          <div className="table-card members acct-table">
            <table className="leads">
              <thead><tr>
                <th><input type="checkbox" aria-label="Pick all new businesses" checked={allOn} disabled={!pickable.length || busy}
                  onChange={() => setPicked(allOn ? new Set() : new Set(pickable.map((f) => f.key)))} /></th>
                <th>Business</th><th>Type</th><th>Website</th><th>Phone</th><th>Rating</th><th>Status</th>
              </tr></thead>
              <tbody>{found.map((f) => (
                <tr key={f.key}>
                  <td><input type="checkbox" aria-label={`Pick ${f.name}`} checked={picked.has(f.key)} disabled={f.have || f.dnc || busy} onChange={() => toggle(f.key)} /></td>
                  <td><b>{f.name}</b>{f.address ? <><br /><small>{f.address}</small></> : null}</td>
                  <td className="cap">{f.category ?? ""}</td>
                  <td>{f.website ? <a href={f.website} target="_blank" rel="noopener noreferrer">{f.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "")}</a> : <small>No website</small>}</td>
                  <td>{f.phone ?? ""}</td>
                  <td>{f.rating !== null ? `${f.rating.toFixed(1)}${f.reviews !== null ? ` (${f.reviews.toLocaleString()})` : ""}` : ""}</td>
                  <td>{f.have ? <em className="pill good">In Kestrel</em> : f.dnc ? <em className="pill no">Do-not-contact</em> : <em className="pill maybe">New</em>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="csv-file"><small>Results from Google Maps</small></p>
          <div className="csv-map">
            <button type="button" className={`btn go${!canEdit || busy || !picked.size ? " off" : ""}`} disabled={!canEdit || busy || !picked.size} onClick={save}>
              {picked.size ? `Save ${picked.size} as ${picked.size === 1 ? "lead" : "leads"}` : "Pick businesses to save"}</button>
            {next ? <button type="button" className={`btn${busy ? " off" : ""}`} disabled={busy} onClick={() => search(true)}>Show {PAGE_SIZE} more</button> : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
