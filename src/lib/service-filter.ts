// Service Matching step 3: Kestrel's own check before the AI. A service is skipped for a lead only when one of its
// disqualifiers is a short plain name (1 to 3 words, like "agency" or "law firm") that appears as whole words in the
// lead's business category. Sentences ("Has an in-house team", "No website") need evidence, so only the AI judges
// them. Skipped services are not shown to the AI, and when every service is skipped the AI is not called at all.
import type { CandidateMatch, LeadData, Offer } from "./ai";

export type SkippedService = { service: Offer; disqualified_by: string };

// A disqualifier that starts like a sentence is a claim to check, never a name to look up.
const CLAIM_START = /^(no|not|non|has|have|had|is|are|was|were|does|do|doesn't|don't|already|uses|using|without|only|less|more|under|over|with|in-house|in house)\b/i;

function phrases(bad: string): string[] {
  return String(bad || "")
    .split(/[,;\n]+/)
    .map((x) => x.trim().replace(/^[-•*]\s*/, "").replace(/[.]+$/, "").trim())
    .filter((x) => x.length >= 3 && x.split(/\s+/).length <= 3 && !CLAIM_START.test(x) && /[a-z]/i.test(x));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function prefilterServices(services: readonly Offer[] | undefined, lead: LeadData | null | undefined): { keep: Offer[]; skipped: SkippedService[] } {
  const keep: Offer[] = [];
  const skipped: SkippedService[] = [];
  const category = String(lead?.category ?? "").toLowerCase();
  for (const s of services ?? []) {
    const hit = category ? phrases(s.bad).find((p) => new RegExp(`(^|[^a-z0-9])${escapeRe(p.toLowerCase())}($|[^a-z0-9])`).test(category)) : undefined;
    if (hit) skipped.push({ service: s, disqualified_by: hit });
    else keep.push(s);
  }
  return { keep, skipped };
}

export function skippedAsMatches(skipped: readonly SkippedService[], category: string): CandidateMatch[] {
  return skipped
    .filter((x) => x.service.id)
    .map((x) => ({
      service_id: String(x.service.id),
      service_name: x.service.name,
      fit: 0,
      why: `Business type "${category}" matches your disqualifier.`.slice(0, 160),
      disqualified_by: x.disqualified_by,
      by: "rules" as const,
    }));
}
