// Teams without an active plan (9 Dec 2026: no free trial for new teams). Pure logic, used by the App shell.
type TeamState = { active?: boolean | null; role?: string | null } | null | undefined;

// The team cannot add or change anything until it has a plan (a team locked by a Kestrel admin shows the lock instead).
export function needsPlan(a: TeamState, hasLock: boolean): boolean {
  return Boolean(a && a.active === false && !hasLock);
}

// Open "Choose a plan" by itself once, for the owner, when the App opens on Home with no page asked for in the address.
// Members who joined by a link cannot pay, so they stay on Home with the banner.
export function shouldOpenPlan(a: TeamState, hasLock: boolean, view: string, viewFromUrl: boolean): boolean {
  return needsPlan(a, hasLock) && a?.role === "owner" && view === "home" && !viewFromUrl;
}
