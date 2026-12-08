import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { getMailConfig } from "@/lib/platform-mail";
import { formatPrice } from "@/lib/proposals";
import { SITE } from "@/lib/site";

// The email a team gets when a client accepts its proposal (database 20261208g). Sent once per proposal, after the
// client's page already has its answer, so a slow mail server never slows the client down.
export type AcceptAlert = { email: string; team: string | null; lead: string | null; title: string; price: number | null; currency: string;
  accepted_name: string; accepted_at: string };

// Links use Kestrel's own address, never the address a request came in on.
export function acceptAlertEmail(a: AcceptAlert, origin: string = SITE.url) {
  const who = a.lead || "Your client";
  const price = a.price !== null ? ` for ${formatPrice(Number(a.price), a.currency)}` : "";
  const subject = `${who} accepted your proposal`;
  const text = [
    "Good news.",
    "",
    `${a.accepted_name} accepted "${a.title}"${price}.`,
    `${who} is now marked Won in your pipeline.`,
    "",
    `Open the pipeline: ${origin}/app?view=pipeline`,
    "",
    "Kestrel",
  ].join("\n");
  return { subject, text };
}

export async function sendAcceptAlert(token: string) {
  const secret = process.env.MAIL_SERVER_SECRET || "";
  if (secret.length < 32) return "no server secret";
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  // The key first: the database marks the alert as sent when it is read, so without a key it is not read at all.
  const { resendKey } = await getMailConfig({ sb, serverSecret: secret });
  if (!resendKey) { console.error("proposal alert: no Resend key"); return "no mail key"; }
  const { data, error } = await sb.rpc("proposal_accept_alert", { server_secret: secret, p_token: token });
  if (error) { console.error("proposal alert: lookup failed", error.message); return "lookup failed"; }
  if (!data) return "nothing to send";
  const { subject, text } = acceptAlertEmail(data as AcceptAlert);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${resendKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "Kestrel <hello@kestrelleads.com>", to: [(data as AcceptAlert).email], subject, text }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) { console.error("proposal alert: send failed", res?.status ?? "no answer"); return "send failed"; }
  return "sent";
}
