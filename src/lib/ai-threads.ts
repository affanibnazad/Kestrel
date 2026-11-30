"use client";

// Kestrel AI conversations saved in the database (table assistant_threads, migration 20261130a), so they come back
// on every device. Only the person who had the conversation can read it (row level security). Every call is
// best-effort: with no session, no Supabase, or before the migration has run, it answers null and the chat keeps
// working from this browser's copy.

import { supabaseBrowser } from "@/lib/supabase/client";
import { supabaseReady } from "@/lib/supabase/config";
import type { AskContext } from "@/lib/assistant";

export type SavedThread = { id: string; place_key: string; title: string; context: AskContext | null; msgs: unknown[]; updated_at: string };
export type ThreadRow = Omit<SavedThread, "msgs">;

const WAIT_MS = 4_000;
const within = <T,>(p: PromiseLike<T>): Promise<T | null> =>
  Promise.race([Promise.resolve(p), new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS))]).catch(() => null);

// The newest conversation for a place, or one conversation by id.
export async function loadThread(placeKey: string, id?: string | null): Promise<SavedThread | null> {
  if (!supabaseReady) return null;
  const sb = supabaseBrowser();
  const q = sb.from("assistant_threads").select("id,place_key,title,context,msgs,updated_at");
  const res = await within(id ? q.eq("id", id).maybeSingle() : q.eq("place_key", placeKey).order("updated_at", { ascending: false }).limit(1).maybeSingle());
  if (!res || res.error || !res.data) return null;
  return res.data as SavedThread;
}

// Saves the conversation: a new row the first time (returns its id), the same row after that.
export async function saveThread(t: { id: string | null; placeKey: string; title: string; context: AskContext | null; msgs: unknown[] }): Promise<string | null> {
  if (!supabaseReady) return null;
  const sb = supabaseBrowser();
  const row = { place_key: t.placeKey, title: t.title.slice(0, 120), context: t.context ?? {}, msgs: t.msgs };
  if (t.id) {
    const res = await within(sb.from("assistant_threads").update(row).eq("id", t.id).select("id").maybeSingle());
    if (res && !res.error && res.data) return t.id;
    // Gone (deleted on another device): save it as a new one.
  }
  const res = await within(sb.from("assistant_threads").insert(row).select("id").single());
  if (!res || res.error || !res.data) return null;
  return (res.data as { id: string }).id;
}

export async function listThreads(limit = 100): Promise<ThreadRow[] | null> {
  if (!supabaseReady) return null;
  const res = await within(supabaseBrowser().from("assistant_threads").select("id,place_key,title,context,updated_at").order("updated_at", { ascending: false }).limit(limit));
  if (!res || res.error) return null;
  return (res.data ?? []) as ThreadRow[];
}

export async function deleteThread(id: string): Promise<boolean> {
  if (!supabaseReady) return false;
  const res = await within(supabaseBrowser().from("assistant_threads").delete().eq("id", id));
  return Boolean(res && !res.error);
}
