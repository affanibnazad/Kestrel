import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildTeamExportPayload,
  canExportTeamData,
  EXPORT_COLUMNS,
  EXPORT_TABLES,
} from "../src/lib/team-export.ts";

describe("Team export allowlist & builder", () => {
  it("allows only authenticated team owners outside demo mode", () => {
    assert.equal(canExportTeamData({ team_id: "t1", role: "owner" }, false), true);
    assert.equal(canExportTeamData({ team_id: "t1", role: "manager" }, false), false);
    assert.equal(canExportTeamData({ team_id: "t1", role: "researcher" }, false), false);
    assert.equal(canExportTeamData({ team_id: "t1", role: "viewer" }, false), false);
    assert.equal(canExportTeamData({ team_id: "t1", role: "owner" }, true), false);
    assert.equal(canExportTeamData({ team_id: "demo", role: "owner" }, false), false);
    assert.equal(canExportTeamData(null, false), false);
  });
  it("contains zero columns matching /secret|token|password|key|webhook/i", () => {
    const forbiddenPattern = /secret|token|password|key|webhook/i;
    for (const spec of EXPORT_TABLES) {
      assert.doesNotMatch(spec.table, /team_keys|vault|webhook/i);
      const cols = EXPORT_COLUMNS[spec.key];
      assert.ok(Array.isArray(cols) && cols.length > 0, `Expected columns for ${spec.key}`);
      for (const col of cols) {
        assert.doesNotMatch(
          col,
          forbiddenPattern,
          `Forbidden column name "${col}" found in ${spec.table}`
        );
      }
    }
  });

  it("buildTeamExportPayload preserves exact row counts across paginated chunks", () => {
    const leadsPage1 = Array.from({ length: 1000 }, (_, i) => ({ id: `l-${i}`, name: `Lead ${i}` }));
    const leadsPage2 = Array.from({ length: 245 }, (_, i) => ({ id: `l-${1000 + i}`, name: `Lead ${1000 + i}` }));

    const result = buildTeamExportPayload({
      teamId: "team-123",
      exportedAt: "2026-11-30T10:00:00.000Z",
      pagesByTable: {
        team: [[{ id: "team-123", name: "Norven Studio", plan: "pro" }]],
        members: [[{ email: "affan@norven.studio", role: "owner" }, { email: "ops@norven.studio", role: "manager" }]],
        leads: [leadsPage1, leadsPage2],
        sequences: [[]],
        campaigns: [[{ id: "c-1", name: "Q4 Outreach" }]],
        campaign_leads: [[{ id: "cl-1" }, { id: "cl-2" }, { id: "cl-3" }]],
        mail_replies: [],
        do_not_contact: [[{ entry: "spam@test.com" }]],
        offer_profiles: [[{ id: "off-1", name: "Main offer" }]],
        team_about: [[{ team_id: "team-123", mode: "agency", website: "https://norven.studio" }]],
      },
    });

    assert.equal(result.exported_at, "2026-11-30T10:00:00.000Z");
    assert.equal(result.team_id, "team-123");
    assert.deepEqual(result.team, { id: "team-123", name: "Norven Studio", plan: "pro" });
    assert.deepEqual(result.team_about, {
      team_id: "team-123",
      mode: "agency",
      website: "https://norven.studio",
    });
    assert.equal(result.counts.team, 1);
    assert.equal(result.counts.members, 2);
    assert.equal(result.counts.leads, 1245);
    assert.equal(result.leads.length, 1245);
    assert.equal(result.counts.sequences, 0);
    assert.equal(result.counts.campaigns, 1);
    assert.equal(result.counts.campaign_leads, 3);
    assert.equal(result.counts.mail_replies, 0);
    assert.equal(result.counts.do_not_contact, 1);
    assert.equal(result.counts.offer_profiles, 1);
    assert.equal(result.counts.team_about, 1);
  });
});
