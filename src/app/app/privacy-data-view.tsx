"use client";

import { useState } from "react";
import { askConfirm } from "@/components/dialog";
import { Button, PageHeader } from "@/components/ui";
import { canExportTeamData } from "@/lib/team-export";

export default function PrivacyDataView({
  account,
  demo,
  toast,
}: {
  account: { team_id?: string; role?: string } | null;
  demo: boolean;
  toast: (t: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const isOwner = canExportTeamData(account, demo);

  async function handleExport() {
    if (!isOwner || busy) return;
    const confirmed = await askConfirm(
      "Export all of your team's stored data as a JSON file?\nIncludes team info, members, leads, sequences, campaigns, campaign leads, replies, do-not-contact entries, offers, and business profile. API keys, tokens, mailbox passwords, and webhook URLs are never included.",
      { ok: "Export JSON" }
    );
    if (!confirmed) return;

    setBusy(true);
    setStatus("Preparing export…");
    try {
      const res = await fetch("/api/team/export", { method: "GET" });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        const msg = errBody?.error || `Export failed (HTTP ${res.status}).`;
        setStatus(msg);
        toast(msg);
        return;
      }

      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const match = /filename="([^"]+)"/i.exec(cd);
      const filename = match?.[1] || `kestrel-export-${new Date().toISOString().slice(0, 10)}.json`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      const okMsg = `Downloaded ${filename}.`;
      setStatus(okMsg);
      toast(okMsg);
    } catch {
      const msg = "Could not reach the export endpoint.";
      setStatus(msg);
      toast(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Privacy and data"
        description="Manage workspace data exports and review what is stored for your team."
      />
      <div style={{ marginTop: 24, maxWidth: 640 }}>
        <section className="join-card">
          <b>Workspace data export</b>
          <p className="sub" style={{ margin: "6px 0 0" }}>
            Download a JSON archive of your team profile, members, leads, sequences, campaigns, campaign leads,
            replies, do-not-contact list, offers, and business settings. API keys, mailbox passwords, tokens, and
            webhooks are excluded.
          </p>
          {isOwner ? (
            <div className="join-row" style={{ marginTop: 14 }}>
              <Button type="button" variant="primary" disabled={busy} onClick={() => void handleExport()}>
                {busy ? "Exporting…" : "Export all data"}
              </Button>
            </div>
          ) : (
            <p className="plan-msg" style={{ marginTop: 12, marginBottom: 0 }}>
              {demo
                ? "Sign in as a workspace owner to export team data."
                : "Only the team owner can export all workspace data."}
            </p>
          )}
          {status ? (
            <p className="plan-msg" role="status" style={{ marginTop: 10, marginBottom: 0 }}>
              {status}
            </p>
          ) : null}
        </section>
      </div>
    </>
  );
}
