"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatAuditRows, type RawAuditRow } from "@/lib/admin-audit";

export default function OwnerAudit({ demo }: { demo?: boolean }) {
  const [rows, setRows] = useState<RawAuditRow[]>([]);
  const [loading, setLoading] = useState(() => !demo);
  const [err, setErr] = useState(() => (demo ? "Audit log requires a live admin session." : ""));
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
    if (demo) return;
    setLoading(true);
    setErr("");
    setRefreshTick((n) => n + 1);
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabaseBrowser().rpc("owner_audit_log", { p_limit: 100 });
        if (!active) return;
        if (error) {
          setErr(
            /owner_audit_log|schema cache/i.test(error.message)
              ? "Audit log needs database update 087."
              : error.message
          );
          setRows([]);
        } else {
          setErr("");
          setRows(Array.isArray(data) ? (data as RawAuditRow[]) : []);
        }
      } catch {
        if (!active) return;
        setErr("Could not load admin audit log.");
        setRows([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [demo, refreshTick]);

  const formatted = formatAuditRows(rows);

  return (
    <div style={{ display: "grid", gap: "14px", marginTop: "12px" }}>
      <div className="owner-bar" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <p className="plan-msg owner-note" style={{ margin: 0 }}>
          Append-only record of admin changes (column names only, never keys or secrets).
        </p>
        {!demo ? (
          <button className="btn small glass" type="button" onClick={refresh} disabled={loading}>
            {loading ? "Loading…" : "Refresh"}
          </button>
        ) : null}
      </div>

      {err ? <p className="plan-msg" role="alert">{err}</p> : null}

      {!err && loading && formatted.length === 0 ? (
        <p className="sub">Loading audit log…</p>
      ) : null}

      {!err && !loading && formatted.length === 0 ? (
        <p className="plan-msg">No admin audit entries recorded yet.</p>
      ) : null}

      {!err && formatted.length > 0 ? (
        <div className="table-card members">
          <table className="leads">
            <thead>
              <tr>
                <th>When</th>
                <th>Admin</th>
                <th>Action</th>
                <th>Table</th>
                <th>Target</th>
                <th>Changed columns</th>
              </tr>
            </thead>
            <tbody>
              {formatted.map((r) => (
                <tr key={r.id}>
                  <td>{r.when}</td>
                  <td>{r.adminEmail}</td>
                  <td>{r.action}</td>
                  <td>{r.table}</td>
                  <td>{r.target}</td>
                  <td>{r.changedColumns}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
