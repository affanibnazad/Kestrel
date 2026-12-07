import { serverDb } from "@/lib/billing/config";
import { signatureParts } from "@/lib/billing/paddle";

// Paddle calls this for every subscription change, paid transaction and refund (database 20261207b).
// The database checks the Paddle-Signature with the secret kept in Vault, stores the event once, and updates the team.
// Set it in Paddle → Developer tools → Notifications: https://kestrelleads.com/api/billing/paddle
export async function POST(request: Request) {
  const payload = await request.text();
  if (!payload || payload.length > 500_000) return new Response("bad request", { status: 400 });
  const { ts, h1 } = signatureParts(request.headers.get("paddle-signature") ?? "");
  if (!ts || !h1) return new Response("bad signature", { status: 401 });
  const { data, error } = await serverDb().rpc("paddle_webhook", { payload, ts, h1 });
  if (error) {
    const bad = /Bad signature/.test(error.message);
    if (!bad) console.error("billing: paddle webhook not saved", error.message);
    return new Response(bad ? "bad signature" : "not saved", { status: bad ? 401 : 500 });
  }
  return new Response(String(data ?? "ok"), { status: 200 });
}
