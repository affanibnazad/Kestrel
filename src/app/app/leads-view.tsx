"use client";

import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import {
  Bot,
  Briefcase,
  ChevronDown,
  Code2,
  Globe,
  Mail,
  Megaphone,
  MoreHorizontal,
  Palette,
  Phone,
  Search,
  Video,
} from "lucide-react";
import { Line } from "@/components/ui";
import { LEADS_DRAG, placeOf, type LeadRow } from "@/lib/leads";
import { BizAvatar, Socials, siteOfEmail } from "./biz";

export type OfferLite = {
  id: string;
  name: string;
  service_type?: string | null;
};

type ApprovalState = "approved" | "review" | "rejected";

// Page buttons to show: first, last, and two either side of the current one; -1 = a gap (…).
function pageList(page: number, pages: number) {
  const out: number[] = [];
  for (let i = 0; i < pages; i++) if (i === 0 || i === pages - 1 || Math.abs(i - page) <= 2) out.push(i); else if (out[out.length - 1] !== -1) out.push(-1);
  return out;
}

function approvalOf(l: LeadRow): ApprovalState {
  if (l.status === "removed") return "rejected";
  if (l.outreach_approved) return "approved";
  return "review";
}

function resolveOfferForLead(
  l: LeadRow,
  offers: OfferLite[],
  defaultOfferId: string | null
): { name: string; serviceType: string | null } | null {
  if (l.matched_service_id) {
    const matched = offers.find((o) => o.id === l.matched_service_id);
    if (matched) return { name: matched.name, serviceType: matched.service_type ?? null };
  }
  if (l.matched_service_name) {
    const byName = offers.find((o) => o.name === l.matched_service_name);
    return { name: byName?.name ?? l.matched_service_name, serviceType: byName?.service_type ?? null };
  }
  if (l.verdict === "Good" || l.verdict === "Maybe") {
    const def = (defaultOfferId ? offers.find((o) => o.id === defaultOfferId) : null) ?? (offers.length === 1 ? offers[0] : null);
    if (def) return { name: def.name, serviceType: def.service_type ?? null };
  }
  return null;
}

function OfferIcon({ serviceType, offerName }: { serviceType: string | null; offerName: string }) {
  const key = `${serviceType ?? ""} ${offerName}`.toLowerCase();
  if (/video|clip|motion|reel|youtube|film/.test(key)) return <Video size={16} strokeWidth={1.6} aria-hidden="true" />;
  if (/web|app|dev|saas|software|next|code/.test(key)) return <Code2 size={16} strokeWidth={1.6} aria-hidden="true" />;
  if (/design|brand|creative|ui|ux/.test(key)) return <Palette size={16} strokeWidth={1.6} aria-hidden="true" />;
  if (/seo|content|copy|writing|email/.test(key)) return <Search size={16} strokeWidth={1.6} aria-hidden="true" />;
  if (/ad|paid|social|media|pr|market/.test(key)) return <Megaphone size={16} strokeWidth={1.6} aria-hidden="true" />;
  if (/auto|ai|bot/.test(key)) return <Bot size={16} strokeWidth={1.6} aria-hidden="true" />;
  return <Briefcase size={16} strokeWidth={1.6} aria-hidden="true" />;
}

const APPROVAL_META: Record<ApprovalState, { label: string; cls: string }> = {
  approved: { label: "Approved", cls: "a-approved" },
  review: { label: "Review", cls: "a-review" },
  rejected: { label: "Rejected", cls: "a-rejected" },
};

const APPROVAL_OPTIONS: ApprovalState[] = ["approved", "review", "rejected"];

export type LeadsViewProps = {
  title: string;
  view: string;
  accountId: string | null;
  demo: boolean;
  editable: boolean;
  loaded: boolean;
  loadError: string;
  reload: () => void;
  leads: LeadRow[];
  shown: LeadRow[];
  rows: LeadRow[];
  picked: Set<string>;
  setPicked: Dispatch<SetStateAction<Set<string>>>;
  smartTabs: string[][];
  countFor: (id: string) => number;
  pick: (id: string, tab?: string) => void;
  query: string;
  setQuery: (q: string) => void;
  kitFilters: boolean;
  setKitFilters: (open: boolean) => void;
  filterBar: ReactNode;
  exportCsv: () => void;
  saveView: () => void;
  newList: () => Promise<string | null>;
  lists: { id: string; name: string }[];
  approveForOutreach: (ids: string[]) => Promise<boolean>;
  bulk: (
    patch: {
      status?: "kept" | "removed" | "new";
      verdict?: "Good" | "Maybe" | "No";
      outreach_approved?: boolean;
      outreach_approved_at?: string | null;
      outreach_approved_by?: string | null;
    },
    done: string,
    overrideIds?: string[]
  ) => Promise<boolean>;
  addToList: (listId: string) => void;
  removeFromList: () => void;
  finding: { done: number; total: number; found: number } | null;
  verifying: { done: number; total: number } | null;
  onStopFind: () => void;
  findEmails: (list: LeadRow[]) => void;
  verifyEmails: (list: LeadRow[]) => void;
  setReview: (list: LeadRow[]) => void;
  search: string;
  searchToList: () => void;
  deleteList: () => void;
  deleteForGood: (all: boolean) => void;
  setOpenLead: (id: string | null) => void;
  blocked: (l: LeadRow) => boolean;
  mailState: Record<string, "queued" | "emailed" | "replied">;
  perPage: number;
  setPerPage: (n: number) => void;
  page: number;
  pages: number;
  goPage: (n: number) => void;
  offers?: OfferLite[];
  defaultOfferId?: string | null;
  setLeadApproval: (lead: LeadRow, next: ApprovalState) => Promise<boolean>;
};

export default function LeadsView({
  title,
  view,
  accountId,
  demo,
  editable,
  loaded,
  loadError,
  reload,
  leads,
  shown,
  rows,
  picked,
  setPicked,
  smartTabs,
  countFor,
  pick,
  query,
  setQuery,
  kitFilters,
  setKitFilters,
  filterBar,
  exportCsv,
  saveView,
  newList,
  lists,
  approveForOutreach,
  bulk,
  addToList,
  removeFromList,
  finding,
  verifying,
  onStopFind,
  findEmails,
  verifyEmails,
  setReview,
  search,
  searchToList,
  deleteList,
  deleteForGood,
  setOpenLead,
  blocked,
  mailState,
  perPage,
  setPerPage,
  page,
  pages,
  goPage,
  offers = [],
  defaultOfferId = null,
  setLeadApproval,
}: LeadsViewProps) {
  const [openMenu, setOpenMenu] = useState<{ id: string; kind: "approval" | "more" } | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest(".klead-apw, .klead-morew")) return;
      setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  async function handleChooseApproval(l: LeadRow, next: ApprovalState) {
    setOpenMenu(null);
    if (!editable || busyApprovalId) return;
    const current = approvalOf(l);
    if (current === next) return;
    setBusyApprovalId(l.id);
    try {
      await setLeadApproval(l, next);
    } finally {
      setBusyApprovalId(null);
    }
  }

  return (
    <div className="kpage">
      <header className="khead">
        <div>
          <h1>{title}</h1>
          <p className="khead-sub">Every business you collected. Click a lead to open its details.</p>
        </div>
        <div className="klead-head-btns">
          <button
            type="button"
            className="kbtn"
            disabled={!shown.length}
            onClick={() => setReview((picked.size ? shown.filter((l) => picked.has(l.id)) : shown).slice(0, 2000))}
          >
            Review one by one
          </button>
          <details className="kdrop kdrop-right">
            <summary className="kbtn"><Line name="down" /> Export <i className="kcaret" aria-hidden="true" /></summary>
            <div className="kmenu" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>
              <button type="button" disabled={!shown.length} onClick={exportCsv}>{picked.size ? `Export ${picked.size} selected (CSV)` : `Export ${shown.length.toLocaleString()} leads (CSV)`}</button>
              <button type="button" onClick={saveView}>Save this view in the menu</button>
              <button type="button" onClick={async () => { const id = await newList(); if (id) pick(`list:${id}`); }}>New list</button>
            </div>
          </details>
        </div>
      </header>
      {accountId && !demo && !loaded && !loadError ? <p className="plan-msg" role="status">Loading your leads…{leads.length ? ` ${leads.length.toLocaleString()} so far.` : ""}</p> : null}
      {loadError ? <p className="plan-msg lock-msg" role="alert">Your leads did not load (the database answered: “{loadError.slice(0, 160)}”). Nothing is lost. <button type="button" className="link-btn" onClick={reload}>Try again</button></p> : null}
      {smartTabs.some((x) => x[0] === view) ? (
        <div className="ktabs" role="tablist" aria-label="Lead lists">
          {smartTabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? "on" : ""} onClick={() => pick(id)}>{label} <small>{countFor(id).toLocaleString()}</small></button>
          ))}
        </div>
      ) : null}
      <section className="kcard klead-view-card">
        <div className="kcard-tools">
          <label className="kinput">
            <Line name="search" />
            <input type="search" placeholder="Search leads" aria-label="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button type="button" className={`kinput-btn${kitFilters ? " on" : ""}`} aria-label="Filters" aria-expanded={kitFilters} onClick={() => setKitFilters(!kitFilters)}><Line name="sliders" /></button>
          </label>
          <details className="kdrop kdrop-right">
            <summary className="kbtn">Actions <i className="kcaret" aria-hidden="true" /></summary>
            <div className="kmenu" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>
              <p className="kmenu-h">{picked.size ? `${picked.size.toLocaleString()} selected` : `All ${shown.length.toLocaleString()} shown`}</p>
              {picked.size ? <>
                <button type="button" disabled={!editable} onClick={() => void approveForOutreach([...picked])}>Approve selected for outreach</button>
                <button type="button" disabled={!editable} onClick={() => bulk({ verdict: "Good" }, "Marked Good:")}>Mark Good</button>
                <button type="button" disabled={!editable} onClick={() => bulk({ verdict: "Maybe" }, "Marked Maybe:")}>Mark Maybe</button>
                <button type="button" disabled={!editable} onClick={() => bulk({ verdict: "No" }, "Marked No:")}>Mark No</button>
                <button type="button" disabled={!editable} onClick={() => bulk({ status: "kept" }, "Kept")}>Keep</button>
                {view === "removed" ? <button type="button" disabled={!editable} onClick={() => bulk({ status: "new" }, "Put back")}>Put back</button>
                  : <button type="button" disabled={!editable} onClick={() => bulk({ status: "removed" }, "Removed")}>Remove</button>}
                {lists.map((l) => <button key={l.id} type="button" disabled={!editable} onClick={() => addToList(l.id)}>Add to “{l.name}”</button>)}
                <button type="button" disabled={!editable} onClick={async () => { const id = await newList(); if (id) addToList(id); }}>Add to a new list…</button>
                {view.startsWith("list:") ? <button type="button" disabled={!editable} onClick={removeFromList}>Remove from this list</button> : null}
                <hr />
              </> : null}
              <button type="button" disabled={Boolean(finding) || !shown.some((l) => !l.email)} onClick={() => findEmails(picked.size ? shown.filter((l) => picked.has(l.id)) : shown)}>Find emails</button>
              <button type="button" disabled={Boolean(finding) || Boolean(verifying) || !shown.some((l) => l.email)} onClick={() => verifyEmails(picked.size ? shown.filter((l) => picked.has(l.id)) : shown)}>Verify emails</button>
              <button type="button" disabled={!shown.length} onClick={() => setReview((picked.size ? shown.filter((l) => picked.has(l.id)) : shown).slice(0, 2000))}>Review one by one</button>
              {shown.length > rows.length && picked.size < shown.length ? <button type="button" onClick={() => setPicked(new Set(shown.map((l) => l.id)))}>Select all {shown.length.toLocaleString()}</button> : null}
              {picked.size ? <button type="button" onClick={() => setPicked(new Set())}>Clear selection</button> : null}
              {search && editable && shown.length ? <button type="button" onClick={searchToList}>Save this search as a list</button> : null}
              {view.startsWith("list:") && editable ? <><hr /><button type="button" className="danger" onClick={deleteList}>Delete this list</button></> : null}
              {view === "removed" && editable ? <><hr /><button type="button" className="danger" onClick={() => deleteForGood(picked.size === 0)}>{picked.size ? "Delete selected for good" : "Empty Removed"}</button></> : null}
            </div>
          </details>
        </div>
        {kitFilters ? <div className="kfilters">{filterBar}</div> : null}
        {picked.size > 0 ? (
          <div className="klead-bulk" role="region" aria-label="Selected leads">
            <span className="klead-bcount">{picked.size.toLocaleString()} selected</span>
            <button type="button" className="klead-bulk-btn" disabled={!editable} onClick={() => void approveForOutreach([...picked])}>Approve</button>
            <button type="button" className="klead-bulk-btn" disabled={!editable} onClick={() => bulk({ verdict: "Good" }, "Marked Good:")}>Mark Good</button>
            <button type="button" className="klead-bulk-btn" disabled={!editable} onClick={() => bulk({ verdict: "Maybe" }, "Marked Maybe:")}>Mark Maybe</button>
            <button type="button" className="klead-bulk-btn" disabled={!editable} onClick={() => bulk({ verdict: "No" }, "Marked No:")}>Mark No</button>
            <span className="klead-bulk-sep" aria-hidden="true" />
            <button type="button" className="klead-bulk-btn" disabled={Boolean(finding) || !shown.some((l) => picked.has(l.id) && !l.email)} onClick={() => findEmails(shown.filter((l) => picked.has(l.id)))}>Find emails</button>
            <button type="button" className="klead-bulk-btn" disabled={Boolean(finding) || Boolean(verifying) || !shown.some((l) => picked.has(l.id) && l.email)} onClick={() => verifyEmails(shown.filter((l) => picked.has(l.id)))}>Verify emails</button>
            <span className="klead-bulk-sep" aria-hidden="true" />
            <button type="button" className="klead-bulk-btn" disabled={!editable} onClick={() => bulk({ status: "kept" }, "Kept")}>Keep</button>
            <button type="button" className="klead-bulk-btn danger" disabled={!editable} onClick={() => bulk({ status: "removed", outreach_approved: false, outreach_approved_at: null, outreach_approved_by: null }, "Removed")}>Remove</button>
            <button type="button" className="link-btn klead-bulk-clear" onClick={() => setPicked(new Set())}>Clear</button>
          </div>
        ) : null}
        {finding || verifying ? <p className="kstatus" role="status">{finding ? `Finding emails: ${finding.done.toLocaleString()} of ${finding.total.toLocaleString()}` : `Verifying emails: ${verifying!.done.toLocaleString()} of ${verifying!.total.toLocaleString()}`} <button type="button" className="link-btn" onClick={onStopFind}>Stop</button></p> : null}

        {/* Column Header */}
        <div className="klead-list-head">
          <div className="klead-head-chk-col">
            <div
              className="klead-chk-box klead-head-chk-lbl"
              role="button"
              tabIndex={0}
              aria-label="Select all on this page"
              onClick={(e) => {
                e.stopPropagation();
                setPicked((prev) => {
                  const allSelected = rows.length > 0 && rows.every((l) => prev.has(l.id));
                  const n = new Set(prev);
                  if (allSelected) {
                    rows.forEach((l) => n.delete(l.id));
                  } else {
                    rows.forEach((l) => n.add(l.id));
                  }
                  return n;
                });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.currentTarget.click();
                }
              }}
            >
              <input
                type="checkbox"
                aria-label="Select this page"
                checked={rows.length > 0 && rows.every((l) => picked.has(l.id))}
                readOnly
                style={{ pointerEvents: "none" }}
              />
            </div>
          </div>
          <div className="klead-col-biz">Business</div>
          <div className="klead-col-offer">Offer</div>
          <div className="klead-col-contact">Contact</div>
          <div className="klead-col-socials">Social</div>
          <div className="klead-col-fit">Fit</div>
          <div className="klead-col-action"><span className="sr-only">Approval and actions</span></div>
        </div>

        {/* Slim White Pill Rows */}
        <div className="klead-cards-wrap" role="list" ref={wrapRef}>
          {rows.map((l) => {
            const isGood = l.verdict === "Good";
            const isMaybe = l.verdict === "Maybe";
            const isNo = l.verdict === "No";
            const fitClass = isGood ? "good" : isMaybe ? "maybe" : isNo ? "no" : "to-review";
            const fitText = isGood ? "Good fit" : isMaybe ? "Maybe" : isNo ? "Bad fit" : "To review";
            const offerMatch = resolveOfferForLead(l, offers, defaultOfferId);
            const mailClass =
              l.email_status === "valid"
                ? "m-valid"
                : l.email_status === "risky"
                  ? "m-risky"
                  : l.email_status === "invalid"
                    ? "m-invalid"
                    : "m-none";
            const mailLabel =
              l.email_status === "valid"
                ? "Email checked"
                : l.email_status === "risky"
                  ? "Email may bounce"
                  : l.email_status === "invalid"
                    ? "Email will bounce"
                    : l.email
                      ? "Email not checked"
                      : "No email yet";
            const ap = approvalOf(l);
            const apMeta = APPROVAL_META[ap];
            const isMenuRow = openMenu?.id === l.id;
            const isApprovalOpen = isMenuRow && openMenu?.kind === "approval";
            const isMoreOpen = isMenuRow && openMenu?.kind === "more";

            return (
              <div
                key={l.id}
                role="listitem"
                className={`klead-card${picked.has(l.id) ? " sel" : ""}${isMenuRow ? " menu-open" : ""}`}
                draggable
                onDragStart={(e) => {
                  const list = picked.has(l.id) ? leads.filter((x) => picked.has(x.id)).slice(0, 50) : [l];
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setData(LEADS_DRAG, JSON.stringify(list.map((x) => ({ id: x.id, name: x.name ?? "Lead" }))));
                }}
                onClick={() => setOpenLead(l.id)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
                    e.preventDefault();
                    setOpenLead(l.id);
                  }
                }}
              >
                {/* 1. Checkbox */}
                <div
                  className="klead-chk-box"
                  role="button"
                  tabIndex={0}
                  aria-label={`Select ${l.name ?? "lead"}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPicked((prev) => {
                      const n = new Set(prev);
                      if (n.has(l.id)) n.delete(l.id);
                      else n.add(l.id);
                      return n;
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.currentTarget.click();
                    }
                  }}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${l.name ?? "lead"}`}
                    checked={picked.has(l.id)}
                    readOnly
                    style={{ pointerEvents: "none" }}
                  />
                </div>

                {/* 2. Business (round avatar, name + globe icon, category · city) */}
                <div className="klead-biz-section">
                  <BizAvatar name={l.name} website={l.website || siteOfEmail(l.email)} size={36} />
                  <div className="klead-biz-info">
                    <div className="klead-biz-name-row">
                      <b className="klead-biz-title">{l.name}</b>
                      {l.website ? (
                        <a
                          href={l.website.startsWith("http") ? l.website : `https://${l.website}`}
                          target="_blank"
                          rel="noreferrer"
                          className="klead-online-link"
                          onClick={(e) => e.stopPropagation()}
                          title={l.website}
                          aria-label={`Visit ${l.name ?? "business"} website`}
                        >
                          <Globe size={14} strokeWidth={1.7} aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                    <div className="klead-biz-meta">
                      {l.category ? <span className="klead-cat">{l.category}</span> : null}
                      {placeOf(l) ? <span className="klead-place">{l.category ? `· ${placeOf(l)}` : placeOf(l)}</span> : null}
                      {!l.category && !placeOf(l) ? <span className="klead-missing">—</span> : null}
                    </div>
                  </div>
                </div>

                {/* 3. Offer (icon in circle + name) */}
                <div className={`klead-offer-section${offerMatch ? "" : " muted"}`}>
                  <span className={`klead-oic${offerMatch ? "" : " klead-oic-empty"}`} aria-hidden="true">
                    {offerMatch ? <OfferIcon serviceType={offerMatch.serviceType} offerName={offerMatch.name} /> : null}
                  </span>
                  <span className="klead-offer-name" title={offerMatch?.name ?? "No match"}>
                    {offerMatch?.name ?? "No match"}
                  </span>
                </div>

                {/* 4. Contact (2 lines: color-coded mail icon + email; phone) */}
                <div className="klead-contact-section">
                  <div className="klead-contact-item klead-email">
                    <span className={`klead-mi ${mailClass}`} title={mailLabel} aria-label={mailLabel}>
                      <Mail size={14} strokeWidth={1.85} aria-hidden="true" />
                    </span>
                    {l.email ? (
                      <span className="klead-email-txt" title={l.email}>
                        {l.email}
                      </span>
                    ) : (
                      <span className="klead-missing">
                        No email yet{" "}
                        {editable && !blocked(l) ? (
                          <button
                            type="button"
                            className="klead-find-link"
                            disabled={Boolean(finding)}
                            onClick={(e) => {
                              e.stopPropagation();
                              findEmails([l]);
                            }}
                          >
                            Find email
                          </button>
                        ) : null}
                      </span>
                    )}
                    {blocked(l) ? (
                      <em className="kpill no">Do not contact</em>
                    ) : mailState[l.id] ? (
                      <em className={`kpill ${mailState[l.id] === "queued" ? "mute" : "blue"}`}>
                        {mailState[l.id] === "queued" ? "Waiting" : mailState[l.id] === "replied" ? "Replied" : "Emailed"}
                      </em>
                    ) : null}
                  </div>
                  <div className="klead-contact-item klead-phone">
                    <span className="klead-mi m-none" aria-hidden="true">
                      <Phone size={14} strokeWidth={1.6} />
                    </span>
                    <span className={l.phone ? "klead-phone-txt" : "klead-missing"}>
                      {l.phone || "No phone"}
                    </span>
                  </div>
                </div>

                {/* 5. Social (bare brand icons) */}
                <div className="klead-social-section" onClick={(e) => e.stopPropagation()}>
                  {l.socials && Object.keys(l.socials).length > 0 ? (
                    <Socials socials={l.socials} max={4} />
                  ) : (
                    <span className="klead-no-social">—</span>
                  )}
                </div>

                {/* 6. Fit pill (dot + label + score) */}
                <div className="klead-fit-section">
                  <span className={`klead-verdict ${fitClass}`}>
                    <span className="klead-verdict-dot" />
                    <span>{fitText}{l.verdict && typeof l.score === "number" ? ` · ${l.score}` : ""}</span>
                  </span>
                </div>

                {/* 7. Approval pill + More menu */}
                <div className="klead-actions-section" onClick={(e) => e.stopPropagation()}>
                  <div className="klead-apw">
                    <button
                      type="button"
                      className={`klead-ap ${apMeta.cls}`}
                      aria-haspopup="menu"
                      aria-expanded={isApprovalOpen}
                      aria-label={`Approval: ${apMeta.label}. Change`}
                      disabled={!editable || busyApprovalId === l.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenu(isApprovalOpen ? null : { id: l.id, kind: "approval" });
                      }}
                    >
                      <span className="klead-ad" aria-hidden="true" />
                      <span className="klead-at">{busyApprovalId === l.id ? "Saving…" : apMeta.label}</span>
                      <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    {isApprovalOpen ? (
                      <div className="klead-apm" role="menu" aria-label={`Approval status for ${l.name ?? "lead"}`}>
                        {APPROVAL_OPTIONS.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            role="menuitemradio"
                            aria-checked={ap === opt}
                            className={`klead-apm-item ${APPROVAL_META[opt].cls}${ap === opt ? " on" : ""}`}
                            onClick={() => void handleChooseApproval(l, opt)}
                          >
                            <span className="klead-ad" aria-hidden="true" />
                            <span>{APPROVAL_META[opt].label}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="klead-morew">
                    <button
                      type="button"
                      className="klead-more-btn"
                      aria-haspopup="menu"
                      aria-expanded={isMoreOpen}
                      aria-label={`More actions for ${l.name ?? "lead"}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenu(isMoreOpen ? null : { id: l.id, kind: "more" });
                      }}
                    >
                      <MoreHorizontal size={17} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    {isMoreOpen ? (
                      <div className="klead-apm" role="menu" aria-label={`Actions for ${l.name ?? "lead"}`}>
                        <button
                          type="button"
                          role="menuitem"
                          className="klead-apm-item"
                          onClick={() => {
                            setOpenMenu(null);
                            setOpenLead(l.id);
                          }}
                        >
                          Open details
                        </button>
                        {!l.email && editable && !blocked(l) ? (
                          <button
                            type="button"
                            role="menuitem"
                            className="klead-apm-item"
                            disabled={Boolean(finding)}
                            onClick={() => {
                              setOpenMenu(null);
                              findEmails([l]);
                            }}
                          >
                            Find email
                          </button>
                        ) : null}
                        {l.email && editable && !blocked(l) ? (
                          <button
                            type="button"
                            role="menuitem"
                            className="klead-apm-item"
                            disabled={Boolean(finding) || Boolean(verifying)}
                            onClick={() => {
                              setOpenMenu(null);
                              verifyEmails([l]);
                            }}
                          >
                            Verify email
                          </button>
                        ) : null}
                        {editable ? (
                          <button
                            type="button"
                            role="menuitem"
                            className="klead-apm-item"
                            onClick={() => {
                              setOpenMenu(null);
                              void bulk(
                                { status: l.status === "kept" ? "new" : "kept" },
                                l.status === "kept" ? "Removed Keep for" : "Kept",
                                [l.id]
                              );
                            }}
                          >
                            {l.status === "kept" ? "Remove Keep" : "Keep"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {loaded && !shown.length ? <div className="empty"><div><b>{leads.length ? "No leads match" : "No leads yet"}</b></div></div> : null}
        <nav className="kpager" aria-label="Pages">
          <label className="kpager-size"><span className="sr-only">Leads per page</span><select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))}>{[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <span className="kpager-info">Showing {shown.length ? (page * perPage + 1).toLocaleString() : 0} - {Math.min(shown.length, page * perPage + perPage).toLocaleString()} of {shown.length.toLocaleString()}</span>
          <span className="kpager-btns">
            <button type="button" className="kpg-arrow" aria-label="First page" disabled={page === 0} onClick={() => goPage(0)}>«</button>
            <button type="button" className="kpg-arrow" aria-label="Previous page" disabled={page === 0} onClick={() => goPage(page - 1)}>‹</button>
            {pageList(page, pages).map((n, i) => n < 0 ? <span key={`g${i}`} className="kpg-gap">...</span> : <button key={n} type="button" className={n === page ? "on" : ""} aria-current={n === page ? "page" : undefined} onClick={() => goPage(n)}>{n + 1}</button>)}
            <button type="button" className="kpg-arrow next" aria-label="Next page" disabled={page >= pages - 1} onClick={() => goPage(page + 1)}>›</button>
            <button type="button" className="kpg-arrow next" aria-label="Last page" disabled={page >= pages - 1} onClick={() => goPage(pages - 1)}>»</button>
          </span>
        </nav>
      </section>
    </div>
  );
}
