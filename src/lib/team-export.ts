// Allowlisted workspace export tables, columns, and pure payload assembly for GET /api/team/export.
// Never includes team_keys, vault secrets/IDs, mailbox credentials, tokens, or webhook URLs.

export const EXPORT_PAGE_SIZE = 1000;
export const DEFAULT_EXPORT_BUDGET_MS = 50_000;

export function canExportTeamData(
  account: { team_id?: string | null; role?: string | null } | null | undefined,
  demo = false
): boolean {
  if (demo || !account?.team_id || account.team_id === "demo") return false;
  return account.role === "owner";
}

export const EXPORT_TABLES = [
  { key: "team", table: "teams", teamColumn: "id", single: true, orderBy: ["id"] },
  { key: "members", table: "members", teamColumn: "team_id", single: false, orderBy: ["joined_at", "user_id"] },
  { key: "leads", table: "leads", teamColumn: "team_id", single: false, orderBy: ["created_at", "id"] },
  { key: "sequences", table: "sequences", teamColumn: "team_id", single: false, orderBy: ["created_at", "id"] },
  { key: "campaigns", table: "campaigns", teamColumn: "team_id", single: false, orderBy: ["created_at", "id"] },
  { key: "campaign_leads", table: "campaign_leads", teamColumn: "team_id", single: false, orderBy: ["id"] },
  { key: "mail_replies", table: "mail_replies", teamColumn: "team_id", single: false, orderBy: ["created_at", "id"] },
  { key: "do_not_contact", table: "do_not_contact", teamColumn: "team_id", single: false, orderBy: ["created_at", "entry"] },
  { key: "offer_profiles", table: "offer_profiles", teamColumn: "team_id", single: false, orderBy: ["updated_at", "id"] },
  { key: "team_about", table: "team_about", teamColumn: "team_id", single: true, orderBy: ["team_id"] },
] as const;

export type ExportTableSpec = (typeof EXPORT_TABLES)[number];
export type ExportKey = ExportTableSpec["key"];

export const EXPORT_COLUMNS: Record<ExportKey, readonly string[]> = {
  team: [
    "id",
    "name",
    "plan",
    "chosen_plan",
    "trial_ends_at",
    "paid_until",
    "billing_status",
    "website",
    "team_size",
    "country",
    "created_at",
  ],
  members: [
    "team_id",
    "user_id",
    "role",
    "full_name",
    "email",
    "job_title",
    "marketing_ok",
    "marketing_at",
    "accepted_terms_at",
    "joined_at",
  ],
  leads: [
    "id",
    "team_id",
    "name",
    "category",
    "location",
    "source",
    "email",
    "phone",
    "website",
    "verdict",
    "reason",
    "score",
    "tier",
    "hiring",
    "named",
    "sample",
    "status",
    "email_status",
    "email_checked_at",
    "data",
    "created_by",
    "created_at",
    "updated_at",
  ],
  sequences: [
    "id",
    "team_id",
    "offer_id",
    "name",
    "steps",
    "stop_on_reply",
    "weekdays_only",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  campaigns: [
    "id",
    "team_id",
    "name",
    "sequence_id",
    "mailbox_ids",
    "status",
    "time_zone",
    "window_start",
    "window_end",
    "weekdays_only",
    "tested_at",
    "started_at",
    "stopped_at",
    "stopped_by",
    "verify_emails",
    "paused_reason",
    "track_opens",
    "lead_time_zone",
    "stop_company",
    "created_by",
    "created_at",
    "updated_at",
  ],
  campaign_leads: [
    "id",
    "campaign_id",
    "team_id",
    "lead_id",
    "mailbox_id",
    "to_email",
    "lead_name",
    "steps",
    "next_step",
    "next_at",
    "status",
    "first_sent_at",
    "attempts",
    "last_error",
    "stage",
    "stage_at",
    "note",
    "assigned_to",
    "snoozed_until",
    "time_zone",
  ],
  mail_replies: [
    "id",
    "team_id",
    "mailbox_id",
    "campaign_id",
    "campaign_lead_id",
    "kind",
    "from_email",
    "lead_email",
    "subject",
    "snippet",
    "body",
    "message_id",
    "message_uid",
    "received_at",
    "handled",
    "ai_label",
    "ai_reason",
    "ai_by",
    "ai_at",
    "created_at",
  ],
  do_not_contact: [
    "team_id",
    "entry",
    "reason",
    "added_by",
    "created_at",
  ],
  offer_profiles: [
    "id",
    "team_id",
    "name",
    "offer",
    "customer",
    "good",
    "bad",
    "criteria",
    "strictness",
    "one_line",
    "updated_by",
    "updated_at",
  ],
  team_about: [
    "team_id",
    "mode",
    "website",
    "about",
    "proof",
    "tone",
    "avoid",
    "updated_by",
    "updated_at",
  ],
};

export type ExportRow = Record<string, unknown>;

// Reads every page of one table. It stops only on an empty page, never on a short one:
// PostgREST caps each response at the project's max-rows setting, which can be below
// pageSize, and stopping on a short page would cut the export without any error.
export async function readAllPages(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: ExportRow[] | null; error: { message: string } | null }>,
  opts: { pageSize?: number; single?: boolean; outOfTime?: () => boolean } = {}
): Promise<{ pages: ExportRow[][]; rows: number; error?: string; timedOut?: boolean }> {
  const pageSize = opts.pageSize ?? EXPORT_PAGE_SIZE;
  const pages: ExportRow[][] = [];
  let rows = 0;
  let from = 0;
  while (true) {
    if (opts.outOfTime?.()) return { pages, rows, timedOut: true };
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) return { pages, rows, error: error.message };
    const batch = Array.isArray(data) ? data : [];
    if (batch.length === 0) break;
    pages.push(batch);
    rows += batch.length;
    if (opts.single) break;
    from += batch.length;
  }
  return { pages, rows };
}

export type TeamExportPayload = {
  exported_at: string;
  team_id: string;
  counts: Record<ExportKey, number>;
  team: ExportRow | null;
  members: ExportRow[];
  leads: ExportRow[];
  sequences: ExportRow[];
  campaigns: ExportRow[];
  campaign_leads: ExportRow[];
  mail_replies: ExportRow[];
  do_not_contact: ExportRow[];
  offer_profiles: ExportRow[];
  team_about: ExportRow | null;
};

export function buildTeamExportPayload(input: {
  teamId: string;
  exportedAt?: string;
  pagesByTable: Partial<Record<ExportKey, ExportRow[][]>>;
}): TeamExportPayload {
  const flattened = {} as Record<ExportKey, ExportRow[]>;
  const counts = {} as Record<ExportKey, number>;

  for (const spec of EXPORT_TABLES) {
    const pages = input.pagesByTable[spec.key] ?? [];
    const rows: ExportRow[] = [];
    for (const page of pages) {
      if (Array.isArray(page) && page.length > 0) {
        rows.push(...page);
      }
    }
    flattened[spec.key] = rows;
    counts[spec.key] = rows.length;
  }

  return {
    exported_at: input.exportedAt ?? new Date().toISOString(),
    team_id: input.teamId,
    counts,
    team: flattened.team[0] ?? null,
    members: flattened.members,
    leads: flattened.leads,
    sequences: flattened.sequences,
    campaigns: flattened.campaigns,
    campaign_leads: flattened.campaign_leads,
    mail_replies: flattened.mail_replies,
    do_not_contact: flattened.do_not_contact,
    offer_profiles: flattened.offer_profiles,
    team_about: flattened.team_about[0] ?? null,
  };
}
