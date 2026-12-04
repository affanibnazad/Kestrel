"use client";

import { useEffect, useState } from "react";
import { askText } from "@/components/dialog";
import { supabaseBrowser } from "@/lib/supabase/client";
import { pickAngle, type AnglePrinciple } from "@/lib/angles";
import type { About, Proof } from "@/lib/about";
import type { LeadData, Offer } from "@/lib/ai";
import type { LeadRow } from "@/lib/leads";

// The Opportunity Report on a lead (Service Matching step 5): the matched service by its real name, the buying trigger,
// the website evidence, what the email will lean on (Next actions), and the person's own controls: change the service,
// edit the trigger, decline, or approve for outreach. Everything shown comes from the lead's saved data and the team's
// own services and proof; nothing is made up here.

export type OppData = Record<string, unknown> & {
  emails?: string[];
  contacts?: { name?: string; email?: string }[];
  ai?: { verdict?: string; reason?: string; fit?: string | number; matched_service_id?: string; matched_service_name?: string; buying_trigger?: string; matched_by?: string; trigger_by?: string };
  research?: {
    problem?: string; how?: string; detail?: string; at?: number;
    observations?: { fact: string; quote: string; url?: string }[];
    hypotheses?: string[]; unknowns?: string[];
  };
  outreach_approved?: boolean;
  rejected_reason?: string;
};

type Service = Pick<Offer, "id" | "name" | "active" | "first_step" | "proof_ids">;

const PRINCIPLE: Record<AnglePrinciple, string> = {
  timing: "Timing (their buying trigger)",
  social_proof: "Proof from your past work",
  reciprocity: "Your low-risk first step",
  evidence: "What their website says",
};

// Only http(s) links are shown as links; anything else stays plain text.
const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : "");

export default function OpportunityCard({ lead, f, editable, demo, approving, onToggleApprove, reading, onResearch, setF, onChange }: {
  lead: LeadRow; f: OppData; editable: boolean; demo: boolean;
  approving: boolean; onToggleApprove: () => void; reading: string; onResearch: () => void;
  setF: (next: OppData) => void; onChange: (patch: Partial<LeadRow>) => void;
}) {
  const [services, setServices] = useState<Service[]>([]);
  const [proof, setProof] = useState<Proof[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (demo) return;
    let live = true;
    const sb = supabaseBrowser();
    Promise.all([
      sb.from("offer_profiles").select("id,name,active,first_step,proof_ids").order("name"),
      sb.from("team_about").select("proof").maybeSingle(),
    ]).then(([s, a]) => {
      if (!live) return;
      setServices(((s.data ?? []) as Service[]).filter((x) => x.id));
      const p = (a.data as { proof?: Proof[] } | null)?.proof;
      setProof(Array.isArray(p) ? p : []);
    });
    return () => { live = false; };
  }, [demo]);

  const matchedId = f.ai?.matched_service_id || lead.matched_service_id || "";
  const matched = services.find((s) => s.id === matchedId);
  const serviceName = matched?.name || f.ai?.matched_service_name || "";
  const trigger = f.ai?.buying_trigger || lead.buying_trigger || "";
  const approved = Boolean(lead.outreach_approved || f.outreach_approved);
  const active = services.filter((s) => s.active !== false);
  const obs = f.research?.observations ?? [];

  // Next actions: the same code picker the writer uses (lib/angles), with this lead's service and the team's proof.
  const angle = matched ? pickAngle(f as LeadData, matched as Offer, { proof } as About, trigger || null) : null;
  const hasEmail = Boolean(lead.email || f.emails?.length);
  const todo: string[] = [];
  if (!matched && active.length && lead.verdict !== "No") todo.push("Choose a service below, so the email is written for it. Without one, Kestrel uses the offer you pick when writing.");
  if (!obs.length) todo.push("Research their website first: emails are written only from facts on it.");
  if (!hasEmail) todo.push("Find an email address before writing.");
  if (!approved) todo.push("Approve for outreach so Kestrel can write the email.");

  // Saves the person's change in data.ai (what scoring and writing read) and, where the database has them, in the
  // lead's own columns. A database without those columns keeps working with data only.
  async function saveAi(aiPatch: Record<string, unknown>, cols: Record<string, unknown>, leadPatch: Partial<LeadRow>) {
    const next: OppData = { ...f, ai: { ...(f.ai ?? {}), ...aiPatch } };
    if (demo) { setF(next); onChange(leadPatch); return true; }
    setBusy("saving"); setNote("");
    const sb = supabaseBrowser();
    let { error } = await sb.from("leads").update({ data: next, ...cols }).eq("id", lead.id);
    if (error && /column.*does not exist|schema cache/i.test(error.message)) ({ error } = await sb.from("leads").update({ data: next }).eq("id", lead.id));
    setBusy("");
    if (error) { setNote("Could not save just now. Try again in a minute."); return false; }
    setF(next); onChange(leadPatch);
    return true;
  }

  async function changeService(id: string) {
    const s = services.find((x) => x.id === id);
    await saveAi(
      s ? { matched_service_id: s.id, matched_service_name: s.name, matched_by: "hand" } : { matched_service_id: undefined, matched_service_name: undefined, matched_by: "hand" },
      { matched_service_id: s?.id ?? null },
      { matched_service_id: s?.id ?? null } as Partial<LeadRow>,
    );
  }

  async function editTrigger() {
    const v = await askText("Buying trigger\nWhat is happening at this business that makes now a good time? Use only what you know is true.", trigger, { placeholder: "e.g. Opening a second clinic", ok: "Save" });
    if (v === null) return;
    await saveAi({ buying_trigger: v, trigger_by: "hand" }, { buying_trigger: v }, { buying_trigger: v } as Partial<LeadRow>);
  }

  async function decline() {
    const why = await askText("Decline this lead?\nIt is marked No and removed from outreach. You can change the fit again at any time.", "", { placeholder: "Reason, e.g. too small for us", ok: "Decline" });
    if (why === null) return;
    const next: OppData = { ...f, outreach_approved: false, rejected_reason: why.slice(0, 300) };
    const patch = { verdict: "No", outreach_approved: false } as Partial<LeadRow>;
    if (demo) { setF(next); onChange(patch); return; }
    setBusy("saving"); setNote("");
    const sb = supabaseBrowser();
    let { error } = await sb.from("leads").update({ data: next, verdict: "No", outreach_approved: false, outreach_approved_at: null, outreach_approved_by: null }).eq("id", lead.id);
    if (error && /column.*does not exist|schema cache/i.test(error.message)) ({ error } = await sb.from("leads").update({ data: next, verdict: "No" }).eq("id", lead.id));
    setBusy("");
    if (error) { setNote("Could not save just now. Try again in a minute."); return; }
    setF(next); onChange(patch);
  }

  return (
    <div className="dr-opp-card">
      <div className="dr-opp-head">
        <div className="dr-opp-title">
          <b>Opportunity Report</b>
          <span className="dr-opp-chip research">Stage C</span>
        </div>
        {approved
          ? <span className="dr-opp-chip success">Approved for outreach ✓</span>
          : <span className="dr-opp-chip warning">Approval required</span>}
      </div>

      <div className="dr-opp-summary">
        <div className="dr-opp-line">
          <span className="dr-opp-label">Service Fit:</span>
          <b className={serviceName ? "dr-opp-service on" : "dr-opp-service"}>{serviceName || "None"}</b>
          {lead.verdict ? <span className={`seg-pill dr-opp-fit ${lead.verdict.toLowerCase()}`}>{lead.verdict} ({lead.score ?? f.ai?.fit ?? "—"})</span> : null}
          {f.ai?.matched_by === "hand" ? <span className="dr-opp-by">set by you</span> : null}
        </div>
        {trigger ? (
          <div className="dr-opp-line">
            <span className="dr-opp-label">Buying Trigger:</span>
            <span className="dr-opp-trigger">⚡ {trigger}</span>
          </div>
        ) : null}
        {f.rejected_reason && lead.verdict === "No" ? (
          <div className="dr-opp-line"><span className="dr-opp-label">Declined:</span><span>{f.rejected_reason}</span></div>
        ) : null}
      </div>

      {obs.length > 0 ? (
        <div className="dr-opp-sec">
          <p className="dr-opp-h">
            Verified Observations ({obs.length})
            {f.research?.at ? <span className="dr-opp-when"> · read {new Date(f.research.at).toLocaleDateString()}</span> : null}
          </p>
          <div className="dr-opp-obs-list">
            {obs.map((o, i) => (
              <div key={i} className="dr-opp-obs">
                <div className="dr-opp-fact">• {o.fact}</div>
                <blockquote>&ldquo;{o.quote}&rdquo;</blockquote>
                {safeUrl(o.url) ? <a className="dr-opp-src" href={safeUrl(o.url)} target="_blank" rel="noopener noreferrer nofollow">{safeUrl(o.url).replace(/^https?:\/\/(www\.)?/i, "").slice(0, 60)}</a> : null}
              </div>
            ))}
          </div>
        </div>
      ) : f.research?.problem ? (
        <div className="dr-opp-sec">
          <p className="dr-opp-h">Website Research</p>
          <div className="dr-opp-old">
            <div><b>Problem:</b> {f.research.problem}</div>
            <div><b>How you help:</b> {f.research.how}</div>
            {f.research.detail ? <div><b>Detail:</b> {f.research.detail}</div> : null}
          </div>
        </div>
      ) : null}

      {f.research?.hypotheses?.length ? (
        <div className="dr-opp-sec">
          <p className="dr-opp-h">Hypotheses</p>
          <ul className="dr-opp-guesses">
            {f.research.hypotheses.map((h, i) => <li key={i}><span className="dr-opp-guess">[Guess]</span>{h.replace(/^Guess:\s*/i, "")}</li>)}
          </ul>
        </div>
      ) : null}

      {f.research?.unknowns?.length ? (
        <div className="dr-opp-sec">
          <p className="dr-opp-h">Unknowns</p>
          <ul className="dr-opp-unknowns">{f.research.unknowns.map((u, i) => <li key={i}>{u}</li>)}</ul>
        </div>
      ) : null}

      {lead.verdict !== "No" && (angle || todo.length) ? (
        <div className="dr-opp-sec">
          <p className="dr-opp-h">Next Actions</p>
          <ul className="dr-opp-next">
            {todo.map((t) => <li key={t}>{t}</li>)}
            {angle ? <li><b>Email angle:</b> {angle.principles.map((p) => PRINCIPLE[p]).join(" + ")}</li> : null}
            {angle?.proof ? <li><b>Proof to mention:</b> {angle.proof.title}{angle.proof.result ? `: ${angle.proof.result}` : ""}</li> : null}
            {matched?.first_step ? <li><b>First step offer:</b> {matched.first_step}</li> : null}
          </ul>
        </div>
      ) : null}

      {editable ? (
        <div className="dr-opp-actions">
          {!approved ? (
            <button type="button" className="btn go small" disabled={approving || lead.verdict === "No"} onClick={onToggleApprove}>
              {approving ? "Approving…" : "Approve for Outreach"}
            </button>
          ) : (
            <button type="button" className="btn glass small dr-opp-revoke" disabled={approving} onClick={onToggleApprove}>
              {approving ? "Revoking…" : "Revoke approval"}
            </button>
          )}
          {active.length ? (
            <span className="dr-opp-pick"><select className="dr-opp-select" aria-label="Change service" value={matched && matched.active !== false ? matched.id : ""} disabled={Boolean(busy)} onChange={(e) => changeService(e.target.value)}>
              <option value="">No service</option>
              {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></span>
          ) : null}
          <button type="button" className="link-btn" disabled={Boolean(busy)} onClick={editTrigger}>{trigger ? "Edit trigger" : "Add trigger"}</button>
          {lead.verdict !== "No" ? <button type="button" className="link-btn" disabled={Boolean(busy)} onClick={decline}>Decline</button> : null}
          <button type="button" className="link-btn" disabled={reading === "busy"} onClick={onResearch}>
            {reading === "busy" ? "Reading website…" : "Re-read website"}
          </button>
        </div>
      ) : null}
      {note ? <p className="dr-muted" role="status">{note}</p> : null}
    </div>
  );
}
