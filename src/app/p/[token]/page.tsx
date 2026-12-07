import type { Metadata } from "next";
import { Suspense } from "react";
import { supabaseServer } from "@/lib/supabase/server";
import { formatPrice } from "@/lib/proposals";
import AcceptForm from "./accept-form";

export const metadata: Metadata = { title: "Proposal", robots: { index: false, follow: false } };

// The client's proposal page (Proposals step 1, database 20261208a/b). Opened from the link the team shares; no account.
// Shows only what proposal_public returns. Accepting is a button the client clicks (accept-form.tsx), never a GET, so
// link scanners in mail systems cannot accept a proposal.
type Pub = {
  team: string | null; lead: string | null; title: string; problem: string; plan: string; deliverables: string[]; timeline: string;
  price: number | null; currency: string; status: "sent" | "accepted" | "withdrawn"; accepted_name: string | null; accepted_at: string | null; version: string;
};

export default function ProposalPage({ params }: PageProps<"/p/[token]">) {
  return (
    <div className="prop-page">
      <Suspense fallback={<div className="prop-card"><p className="prop-muted">Opening the proposal…</p></div>}>
        <Proposal params={params} />
      </Suspense>
    </div>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

async function Proposal({ params }: { params: PageProps<"/p/[token]">["params"] }) {
  const { token } = await params;
  const sb = await supabaseServer();
  const { data } = /^[0-9a-f]{64}$/.test(token) ? await sb.rpc("proposal_public", { p_token: token }) : { data: null };
  const p = data as Pub | null;
  if (!p || p.status === "withdrawn") {
    return (
      <div className="prop-card">
        <h1>Proposal</h1>
        <p className="prop-muted">This proposal is no longer available.</p>
      </div>
    );
  }
  const team = p.team || "The team";
  const parts: [string, string][] = [["The problem", p.problem], ["What we'll do", p.plan]];
  return (
    <article className="prop-card">
      <p className="prop-from">{team}</p>
      <h1>{p.title}</h1>
      {p.lead ? <p className="prop-muted">Proposal for {p.lead}</p> : null}
      {parts.filter(([, v]) => v.trim()).map(([k, v]) => (
        <section key={k} className="prop-part"><h2>{k}</h2><p>{v}</p></section>
      ))}
      {p.deliverables.length ? (
        <section className="prop-part"><h2>What you get</h2><ul>{p.deliverables.map((d, i) => <li key={i}>{d}</li>)}</ul></section>
      ) : null}
      {p.timeline.trim() ? <section className="prop-part"><h2>Timeline</h2><p>{p.timeline}</p></section> : null}
      {p.price !== null ? <section className="prop-part prop-price"><h2>Price</h2><p>{formatPrice(Number(p.price), p.currency)}</p></section> : null}
      {p.status === "accepted" && p.accepted_name && p.accepted_at ? (
        <p className="prop-done">Accepted by {p.accepted_name} on {day(p.accepted_at)}. {team} will be in touch.</p>
      ) : (
        <AcceptForm token={token} version={p.version} team={team} />
      )}
    </article>
  );
}
