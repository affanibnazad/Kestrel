import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { getMailConfig } from "@/lib/platform-mail";
import { reminderEmail, type Due } from "@/lib/billing/reminders";
import { SITE } from "@/lib/site";

// bKash plan reminders (database 20261208e). A bKash plan is prepaid: it ends, it does not renew. pg_cron calls this
// once a day at 03:00 UTC (09:00 in Bangladesh) with the mail server secret. The database names the teams whose plan
// ends within 7 days (kind "7d") or 1 day ("1d") and that have not had that reminder for this period; each owner gets
// one short email through Resend, and only a sent email is recorded, so a failed one is tried again the next day.
// Card plans renew by themselves and get no reminder. Nobody signed in calls this.
export const maxDuration = 60;

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export async function POST(request: Request) {
  const secret = process.env.MAIL_SERVER_SECRET || "";
  const given = request.headers.get("x-kestrel-secret") || "";
  if (secret.length < 32 || !same(given, secret)) return new Response("not allowed", { status: 401 });

  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.rpc("billing_reminders_due", { server_secret: secret });
  if (error) { console.error("billing reminders: due failed", error.message); return Response.json({ error: "due failed" }, { status: 500 }); }
  const due = (data ?? []) as Due[];
  if (!due.length) return Response.json({ sent: 0, failed: 0 });

  const { resendKey } = await getMailConfig({ sb, serverSecret: secret });
  if (!resendKey) { console.error("billing reminders: no Resend key"); return Response.json({ error: "no mail key", due: due.length }, { status: 503 }); }

  const origin = SITE.url; // Kestrel's own address, never the request's
  let sent = 0, failed = 0;
  for (const d of due) {
    const { subject, text } = reminderEmail(d, origin);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${resendKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: "Kestrel <hello@kestrelleads.com>", to: [d.email], subject, text }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!res?.ok) { failed++; console.error("billing reminders: send failed", res?.status ?? "no answer", d.team_id); continue; }
    const mark = await sb.rpc("billing_reminder_sent", { server_secret: secret, p_team: d.team_id, p_period_end: d.period_end, p_kind: d.kind, p_email: d.email });
    if (mark.error) console.error("billing reminders: could not record", d.team_id, mark.error.message);
    sent++;
  }
  return Response.json({ sent, failed });
}
