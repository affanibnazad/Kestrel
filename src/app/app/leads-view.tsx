"use client";

import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Globe } from "lucide-react";
import { Line } from "@/components/ui";
import { LEADS_DRAG, placeOf, type LeadRow } from "@/lib/leads";
import { BizAvatar, Socials, siteOfEmail } from "./biz";

// Page buttons to show: first, last, and two either side of the current one; -1 = a gap (…).
function pageList(page: number, pages: number) {
  const out: number[] = [];
  for (let i = 0; i < pages; i++) if (i === 0 || i === pages - 1 || Math.abs(i - page) <= 2) out.push(i); else if (out[out.length - 1] !== -1) out.push(-1);
  return out;
}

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
}: LeadsViewProps) {
  return (
    // Design v2: Leads laid out exactly like the Flower kit's "E-Commerce - Orders V.1".
    <div className="kpage">
      <header className="khead">
        <h1>{title}</h1>
        <details className="kdrop kdrop-right">
          <summary className="kbtn"><Line name="down" /> Export <i className="kcaret" aria-hidden="true" /></summary>
          <div className="kmenu" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>
            <button type="button" disabled={!shown.length} onClick={exportCsv}>{picked.size ? `Export ${picked.size} selected (CSV)` : `Export ${shown.length.toLocaleString()} leads (CSV)`}</button>
            <button type="button" onClick={saveView}>Save this view in the menu</button>
            <button type="button" onClick={async () => { const id = await newList(); if (id) pick(`list:${id}`); }}>New list</button>
          </div>
        </details>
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
            <input type="search" placeholder="Search leads..." aria-label="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} />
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
        {finding || verifying ? <p className="kstatus" role="status">{finding ? `Finding emails: ${finding.done.toLocaleString()} of ${finding.total.toLocaleString()}` : `Verifying emails: ${verifying!.done.toLocaleString()} of ${verifying!.total.toLocaleString()}`} <button type="button" className="link-btn" onClick={onStopFind}>Stop</button></p> : null}
        {/* Header / Sub-bar with select-all and column labels */}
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
          <div className="klead-col-biz">Business & Online</div>
          <div className="klead-col-contact">Contact (Email & Phone)</div>
          <div className="klead-col-socials">Social Media</div>
          <div className="klead-col-fit">Evaluation / Fit</div>
          <div className="klead-col-action">Action</div>
        </div>

        {/* Individual Lead Cards: separately one by one */}
        <div className="klead-cards-wrap" role="list">
          {rows.map((l) => {
            const isGood = l.verdict === "Good";
            const isMaybe = l.verdict === "Maybe";
            const isNo = l.verdict === "No";

            return (
              <div
                key={l.id}
                role="listitem"
                className={`klead-card${picked.has(l.id) ? " sel" : ""}`}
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
                {/* Checkbox */}
                <div
                  className="klead-chk-box"
                  role="button"
                  tabIndex={0}
                  aria-label={`Select ${l.name}`}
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
                    aria-label={`Select ${l.name}`}
                    checked={picked.has(l.id)}
                    readOnly
                    style={{ pointerEvents: "none" }}
                  />
                </div>

                {/* Business & Online Profile */}
                <div className="klead-biz-section">
                  <BizAvatar name={l.name} website={l.website || siteOfEmail(l.email)} size={42} />
                  <div className="klead-biz-info">
                    <div className="klead-biz-name-row">
                      <b className="klead-biz-title">{l.name}</b>
                    </div>
                    <div className="klead-biz-meta">
                      {l.category ? <span className="klead-cat">{l.category}</span> : null}
                      {placeOf(l) ? <span className="klead-place">· {placeOf(l)}</span> : null}
                      {l.website ? (
                        <a
                          href={l.website.startsWith("http") ? l.website : `https://${l.website}`}
                          target="_blank"
                          rel="noreferrer"
                          className="klead-online-link"
                          onClick={(e) => e.stopPropagation()}
                          title={l.website}
                          aria-label="Website"
                        >
                          <Globe size={13.5} strokeWidth={1.8} />
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Contact: Email & Phone Number */}
                <div className="klead-contact-section">
                  <div className="klead-contact-item klead-email">
                    <Line name="mail" />
                    <span className="klead-email-txt" title={l.email || undefined}>
                      {l.email || <em className="klead-missing">No email yet</em>}
                    </span>
                    {blocked(l) ? (
                      <em className="kpill no">Do not contact</em>
                    ) : mailState[l.id] ? (
                      <em className={`kpill ${mailState[l.id] === "queued" ? "mute" : "blue"}`}>
                        {mailState[l.id] === "queued" ? "Waiting" : mailState[l.id] === "replied" ? "Replied" : "Emailed"}
                      </em>
                    ) : null}
                  </div>
                  <div className="klead-contact-item klead-phone">
                    <Line name="phone" />
                    <span className="klead-phone-txt">
                      {l.phone || <em className="klead-missing">No phone</em>}
                    </span>
                  </div>
                </div>

                {/* Social Media Links */}
                <div className="klead-social-section" onClick={(e) => e.stopPropagation()}>
                  {l.socials && Object.keys(l.socials).length > 0 ? (
                    <Socials socials={l.socials} max={4} />
                  ) : (
                    <span className="klead-no-social">—</span>
                  )}
                </div>

                {/* Fit / Evaluation / Review */}
                <div className="klead-fit-section">
                  {isGood ? (
                    <span className="klead-verdict good">
                      <span className="klead-verdict-dot" />
                      <span>Good fit</span>
                    </span>
                  ) : isMaybe ? (
                    <span className="klead-verdict maybe">
                      <span className="klead-verdict-dot" />
                      <span>Maybe</span>
                    </span>
                  ) : isNo ? (
                    <span className="klead-verdict no">
                      <span className="klead-verdict-dot" />
                      <span>Bad fit</span>
                    </span>
                  ) : (
                    <span className="klead-verdict to-review">
                      <span className="klead-verdict-dot" />
                      <span>To review</span>
                    </span>
                  )}
                </div>

                {/* Actions: Review button + More */}
                <div className="klead-actions-section" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="klead-review-btn"
                    onClick={() => setOpenLead(l.id)}
                    title={`Review ${l.name}`}
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    className="klead-more-btn"
                    aria-label={`Open ${l.name}`}
                    onClick={() => setOpenLead(l.id)}
                  >
                    <Line name="more" />
                  </button>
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
