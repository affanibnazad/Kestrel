// What the person has open on the page right now (a campaign, a reply), for Kestrel AI's panel on that page.
// Pages say it here and the panel follows it. Ids only: the server checks each one and reads the real data itself.
export type AskFocus = { campaign_id?: string | null; conversation_id?: string | null };

let focus: AskFocus = {};
const listeners = new Set<() => void>();

export function setAskFocus(part: AskFocus) {
  const next = { ...focus, ...part };
  if ((Object.keys(next) as (keyof AskFocus)[]).every((k) => next[k] === focus[k])) return;
  focus = next;
  for (const l of listeners) l();
}

export function getAskFocus(): AskFocus {
  return focus;
}

export function subscribeAskFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
