"use client";

import { useCallback, useEffect, useState } from "react";

type HealthData = {
  funnel: {
    teams: number;
    withLeads: number;
    withMailbox: number;
    sentEmails: number;
    gotReplies: number;
    paying: number;
  };
  ai: {
    runs24h: number;
    ok24h: number;
    errors24h: number;
    cost24h: number;
    runs30d: number;
    cost30d: number;
    recentErrors: {
      id: number;
      task: string;
      slot: string | null;
      source: string;
      status: string;
      error: string | null;
      created_at: string;
    }[];
  };
  jobs: Record<"queued" | "running" | "done" | "error" | "skipped", number> | null;
};

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : "0%");

export default function OwnerHealth({ demo }: { demo?: boolean }) {
  const [data, setData] = useState<HealthData | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (demo) {
      setLoading(false);
      setErr("Live health metrics require an admin session.");
      return;
    }
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/owner/health");
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        setErr(json?.error || "Could not load health metrics.");
        setData(null);
      } else {
        setData(json as HealthData);
      }
    } catch {
      setErr("Could not reach health endpoint.");
    } finally {
      setLoading(false);
    }
  }, [demo]);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  if (loading) return <p className="ow-muted">Loading funnel &amp; system health…</p>;
  if (err) return <p className="ow-muted">{err}</p>;
  if (!data) return null;

  const { funnel, ai, jobs } = data;
  const funnelSteps: [string, number, string][] = [
    ["Signed up", funnel.teams, "All teams"],
    ["Collected leads", funnel.withLeads, pct(funnel.withLeads, funnel.teams)],
    ["Connected mailbox", funnel.withMailbox, pct(funnel.withMailbox, funnel.teams)],
    ["Sent emails (30d)", funnel.sentEmails, pct(funnel.sentEmails, funnel.teams)],
    ["Got replies (30d)", funnel.gotReplies, pct(funnel.gotReplies, funnel.teams)],
    ["Paying", funnel.paying, pct(funnel.paying, funnel.teams)],
  ];
  const aiStats: [string, string | number, string][] = [
    ["AI runs (24h)", ai.runs24h, `${ai.ok24h} ok · ${ai.errors24h} errors`],
    ["AI cost (24h)", `$${ai.cost24h.toFixed(4)}`, "All providers"],
    ["AI cost (30d)", `$${ai.cost30d.toFixed(4)}`, `${ai.runs30d} runs (capped 1,000)`],
    ["Background queue", jobs ? `${jobs.queued} queued` : "Not enabled", jobs ? `${jobs.running} running · ${jobs.done} done · ${jobs.error} error` : "Run 079_lead_brain.sql"],
  ];

  return (
    <>
      <section className="ow-sec">
        <h2>Growth funnel <small>teams</small></h2>
        <ol className="ow-stats ow-6">
          {funnelSteps.map(([label, val, sub]) => (
            <li className="ow-stat" key={label}><small>{label}</small><b>{val}</b><span>{sub}</span></li>
          ))}
        </ol>
      </section>

      <section className="ow-sec">
        <h2>AI cost &amp; reliability</h2>
        <div className="ow-stats ow-4">
          {aiStats.map(([label, val, sub]) => (
            <div className="ow-stat" key={label}><small>{label}</small><b>{val}</b><span>{sub}</span></div>
          ))}
        </div>
      </section>

      <section className="ow-sec">
        <h2>Recent AI failures <small>30 days</small></h2>
        {ai.recentErrors.length === 0 ? (
          <p className="ow-muted">No AI errors or timeouts in the last 30 days.</p>
        ) : (
          <div className="ow-panel ow-flush">
            <div className="ow-scroll">
              <table className="ow-table">
                <thead><tr><th>Time</th><th>Task</th><th>Slot</th><th>Source</th><th>Status</th><th>Error</th></tr></thead>
                <tbody>
                  {ai.recentErrors.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{new Date(e.created_at).toLocaleString()}</td>
                      <td>{e.task}</td>
                      <td>{e.slot ?? "—"}</td>
                      <td>{e.source}</td>
                      <td><span className="ow-tag t-red"><i />{e.status}</span></td>
                      <td className="ow-err">{e.error ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
