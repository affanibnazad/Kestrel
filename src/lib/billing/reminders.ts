import { PLANS } from "@/lib/plans";

// One bKash plan reminder (database 20261208e, /api/billing/reminders).
export type Due = { team_id: string; plan: string; period_end: string; kind: "7d" | "1d"; email: string };

export function reminderEmail(d: Due, origin: string) {
  const plan = PLANS.find((p) => p.id === d.plan)?.name ?? d.plan;
  const day = new Date(d.period_end).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
  const subject = d.kind === "1d" ? `Your Kestrel ${plan} plan ends tomorrow` : `Your Kestrel ${plan} plan ends on ${day}`;
  const text = [
    "Hello,",
    "",
    `Your Kestrel ${plan} plan (paid with bKash) ends on ${day}.`,
    "Pay again to keep going. Your leads and campaigns stay as they are.",
    "",
    `Open the Plan page: ${origin}/app?view=plan`,
    "",
    "Kestrel",
  ].join("\n");
  return { subject, text };
}
