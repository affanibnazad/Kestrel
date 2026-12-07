import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { serverSecret } from "@/lib/assistant-server";

// Payment keys for the App's server (database 20261207b). An admin pastes them in Owner → Payments; they are kept in
// Supabase Vault and only come out with the server secret. The browser never sees them.
export type BkashCreds = { env: "sandbox" | "live"; app_key: string; app_secret: string; username: string; password: string };
export type BillingConfig = {
  paddle_env: "sandbox" | "live";
  paddle_api_key: string | null;
  paddle_webhook_secret: string | null;
  paddle_client_token: string | null;
  bkash_env: "sandbox" | "live";
  bkash: BkashCreds | null;
};

// A database client with no signed-in person: the functions it calls check the server secret themselves.
export const serverDb = () => createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export async function billingConfig(): Promise<BillingConfig | { error: string }> {
  const secret = serverSecret();
  if (secret.length < 32) return { error: "The server secret is missing, so payment keys cannot be read." };
  const { data, error } = await serverDb().rpc("billing_config", { server_secret: secret });
  if (error || !data) return { error: "Payments are not set up yet." };
  return data as BillingConfig;
}

export async function attachProviderRef(paymentId: string, ref: string) {
  const { error } = await serverDb().rpc("billing_attach", { server_secret: serverSecret(), p_payment: paymentId, p_ref: ref });
  return error ? error.message : null;
}
