// Pure row-formatting helpers for Owner -> Audit log (migration 087).

export type RawAuditRow = {
  id: number | string;
  at: string;
  admin_id?: string | null;
  admin_email?: string | null;
  action: "lock" | "unlock" | "change" | string;
  reason?: string | null;
  target_table?: string | null;
  target_id?: string | null;
  op?: "insert" | "update" | "delete" | string | null;
  changed?: string[] | null;
  team_id?: string | null;
};

export type FormattedAuditRow = {
  id: string;
  when: string;
  adminEmail: string;
  action: string;
  table: string;
  target: string;
  changedColumns: string;
};

export function formatAuditWhen(at: string | null | undefined): string {
  if (!at) return "—";
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatAuditAction(row: Pick<RawAuditRow, "action" | "op">): string {
  const act = String(row.action || "").trim();
  const op = String(row.op || "").trim();
  if (act === "change" && op) return `${act} (${op})`;
  return act || "—";
}

export function formatChangedColumns(
  changed: string[] | null | undefined,
  reason?: string | null
): string {
  if (Array.isArray(changed) && changed.length > 0) {
    const clean = changed.map((c) => String(c || "").trim()).filter(Boolean);
    if (clean.length > 0) return clean.join(", ");
  }
  const r = String(reason || "").trim();
  if (r) return `reason: ${r}`;
  return "—";
}

export function formatAuditRow(row: RawAuditRow): FormattedAuditRow {
  const email = String(row.admin_email || "").trim();
  const adminId = String(row.admin_id || "").trim();
  const table = String(row.target_table || "").trim();
  const target = String(row.target_id || row.team_id || "").trim();

  return {
    id: String(row.id),
    when: formatAuditWhen(row.at),
    adminEmail: email || (adminId ? `${adminId.slice(0, 8)}…` : "system"),
    action: formatAuditAction(row),
    table: table || (row.action === "lock" || row.action === "unlock" ? "teams" : "—"),
    target: target || "—",
    changedColumns: formatChangedColumns(row.changed, row.reason),
  };
}

export function formatAuditRows(rows: RawAuditRow[] | null | undefined): FormattedAuditRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map(formatAuditRow);
}
