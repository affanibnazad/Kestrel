export type AiJobStatus = "queued" | "running" | "done" | "error" | "skipped";
export type AiJobKind = "find_emails" | "research" | "score" | "write" | "qc";

export type AiJobRow = {
  id: string;
  team_id: string;
  lead_id: string | null;
  offer_id: string | null;
  sequence_id: string | null;
  kind: AiJobKind;
  status: AiJobStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  payload?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

export type AiJobCounts = {
  queued: number;
  running: number;
  done: number;
  error: number;
  skipped: number;
};

const MS_24H = 24 * 60 * 60 * 1000;

/** Counts jobs per status within the last 24 hours relative to nowMs. */
export function countJobs24h(
  jobs: ReadonlyArray<Pick<AiJobRow, "status" | "created_at" | "updated_at">>,
  nowMs = Date.now(),
): AiJobCounts {
  const counts: AiJobCounts = { queued: 0, running: 0, done: 0, error: 0, skipped: 0 };
  const cutoff = nowMs - MS_24H;
  for (const job of jobs) {
    const ts = Date.parse(job.updated_at || job.created_at || "");
    if (!Number.isFinite(ts) || ts < cutoff || ts > nowMs + 60_000) continue;
    if (job.status in counts) {
      counts[job.status]++;
    }
  }
  return counts;
}

/** Poll every 10s only while the tab is visible and at least one job is queued or running. */
export function shouldPollAiJobs(
  jobs: ReadonlyArray<Pick<AiJobRow, "status">>,
  tabVisible: boolean,
): boolean {
  if (!tabVisible) return false;
  return jobs.some((j) => j.status === "queued" || j.status === "running");
}

/** Scrubs job last_error to safe plain text for UI display. */
export function cleanJobError(raw: string | null | undefined): string {
  const txt = String(raw ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\b(?:sk-[a-z0-9_-]{8,}|gsk_[a-z0-9_-]{8,}|re_[a-z0-9_-]{8,}|sbp_[a-z0-9_-]{8,}|AIza[a-z0-9_-]{8,})\b/gi, "[key]")
    .replace(/\b(bearer)\s+\S+/gi, "$1 [token]")
    .replace(/\s+/g, " ")
    .trim();
  if (!txt) return "";
  return txt.length > 160 ? `${txt.slice(0, 159)}…` : txt;
}

export function jobKindLabel(kind: string): string {
  switch (kind) {
    case "score": return "Score";
    case "research": return "Research";
    case "write": return "Write";
    case "qc": return "QC";
    case "find_emails": return "Find emails";
    default: return kind;
  }
}

export function enqueueTaskForKind(kind: string): "score" | "research" | "emails" | null {
  if (kind === "score") return "score";
  if (kind === "research") return "research";
  if (kind === "write") return "emails";
  return null;
}

export function isAiJobsSchemaMissing(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const combined = `${error.code ?? ""} ${error.message ?? ""}`;
  return /ai_jobs|schema cache|does not exist|PGRST205|42P01/i.test(combined);
}
