import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formatAuditAction,
  formatAuditRow,
  formatAuditRows,
  formatChangedColumns,
} from "../src/lib/admin-audit.ts";

describe("Admin audit helpers (087)", () => {
  it("formats a trigger 'change' row with changed column names and target metadata", () => {
    const out = formatAuditRow({
      id: 42,
      at: "2026-11-30T10:15:00.000Z",
      admin_id: "11111111-2222-3333-4444-555555555555",
      admin_email: "affan@kestrelleads.com",
      action: "change",
      op: "update",
      target_table: "ai_slots",
      target_id: "talon",
      changed: ["model", "updated_at", "updated_by"],
      team_id: null,
    });

    assert.equal(out.id, "42");
    assert.notEqual(out.when, "—");
    assert.equal(out.adminEmail, "affan@kestrelleads.com");
    assert.equal(out.action, "change (update)");
    assert.equal(out.table, "ai_slots");
    assert.equal(out.target, "talon");
    assert.equal(out.changedColumns, "model, updated_at, updated_by");
  });

  it("keeps legacy lock/unlock rows formatting cleanly", () => {
    const out = formatAuditRow({
      id: 7,
      at: "2026-11-20T08:00:00.000Z",
      admin_id: "11111111-2222-3333-4444-555555555555",
      admin_email: null,
      action: "lock",
      reason: "Bounce rate exceeded limit",
      team_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    });

    assert.equal(out.adminEmail, "11111111…");
    assert.equal(out.action, "lock");
    assert.equal(out.table, "teams");
    assert.equal(out.target, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    assert.equal(out.changedColumns, "reason: Bounce rate exceeded limit");
  });

  it("handles delete or empty changed arrays gracefully", () => {
    assert.equal(formatAuditAction({ action: "change", op: "delete" }), "change (delete)");
    assert.equal(formatChangedColumns(null, null), "—");
    assert.equal(formatChangedColumns([], ""), "—");
    assert.deepEqual(formatAuditRows(null), []);
  });

  it("migration 087 trigger never touches vault tables or stores field values", () => {
    const sql = readFileSync(new URL("../supabase/migrations/087_admin_audit.sql", import.meta.url), "utf8");
    assert.match(sql, /public\.log_admin_change\(\)/);
    assert.match(sql, /coalesce\(public\.is_admin\(\), false\) or auth\.uid\(\) is null/);
    assert.match(sql, /admin_actions is append-only/);
    assert.doesNotMatch(sql, /after\s+insert.*on\s+vault\./i);
  });
});
