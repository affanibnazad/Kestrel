# Publish the Kestrel extension on the Chrome Web Store (7 Dec 2026)

Why: today customers must unzip a file, turn on Developer mode and click "Load unpacked", and every update means doing it
again. A store copy installs with one click and updates by itself. The extension already supports store copies
(`chrome.runtime.onUpdateAvailable` → "Update Now" in the side panel; the App already tries `EXTENSION.storeId` first).

## Steps

| # | Who | What |
|---|---|---|
| 1 | Affan | Register at https://chrome.google.com/webstore/devconsole with the Norven Studio Google account. One-time fee: $5. Verify the contact email. Use 2-step sign-in on that account. |
| 2 | Claude / Affan | `node scripts/pack-extension.mjs --store` makes `Kestrel-extension-<version>-store.zip` (no `key`, manifest at the top, no localhost, no INSTALL.txt). |
| 3 | Affan | Dashboard → **New item** → upload the store zip. The item gets its **ID** right away, before review. |
| 4 | Affan | Fill in the tabs with the texts below (Store listing, Privacy, Distribution). Add the screenshots and the 440×280 promo tile. |
| 5 | Affan | **Distribution: Unlisted** for the first release. Only people with the link can install it, and you can test the store copy with the App first. Switch it to Public later. |
| 6 | Affan | Submit for review. Broad host permissions usually mean a longer review (days, sometimes weeks). |
| 7 | Claude | Put the ID in `src/lib/site.ts` → `EXTENSION.storeId`, open a PR. The App then links to the store and talks to the store copy. Keep `devId` so Developer-mode copies keep working. |
| 8 | Claude | After approval: install from the store on a clean profile, Connect it in the App, run one small Maps search, check the leads arrive. |
| 9 | Affan | Later updates: raise `version` in `extension/manifest.json`, run step 2, Dashboard → Package → **Upload new package**, submit. Users update by themselves. |

Note: the store copy has a **different ID** from the Developer-mode copy (`miifajapklleeecglnooafedaafodafi`). They are two
separate installs with separate local data. A user moving from the zip to the store copy must connect the new one in the App.
Leads already sent to the App are safe. Leads that only sit in the old copy's browser storage should be sent first
(the side panel sends everything when it is connected).

## Store listing

| Field | Text |
|---|---|
| Name | Kestrel: Lead Finder for Outreach |
| Short description (≤132) | Find business leads on Google Maps, Search, YouTube, OpenStreetMap and company registers, and send them to your Kestrel App. |
| Category | Productivity → Tools (or Workflow & Planning) |
| Language | English |
| Website | https://kestrelleads.com |
| Support | https://kestrelleads.com/contact |

**Detailed description**

> Kestrel finds businesses you could work with and sends them to your team in the Kestrel App (kestrelleads.com).
>
> • Search Google Maps, Google Search, YouTube channels, OpenStreetMap, UK Companies House, job boards and podcasts.
> • For each business, Kestrel reads its public website to find a contact email, phone and social profiles.
> • Duplicates are merged, and anyone on your Do-not-contact list is never collected or sent.
> • Built-in safety: pauses between searches, daily limits, and an automatic stop if a site shows a check.
> • Your leads go to your own team workspace in the Kestrel App, where you research them and write outreach.
>
> Kestrel needs a Kestrel account (7-day free trial). It does not read your email, your browsing history or pages you
> visit yourself. It only works on the searches you start.

## Privacy tab

**Single purpose**

> Collect publicly listed business contact details from search results and business websites that the user chooses to
> search, and send them to the user's own Kestrel App workspace.

**Permission reasons**

| Permission | Why Kestrel needs it |
|---|---|
| `sidePanel` | Kestrel's whole interface is a side panel. |
| `storage`, `unlimitedStorage` | Keeps the collected leads, settings and search progress in the browser until they are sent to the App. Lists can hold tens of thousands of leads. |
| `tabs` | Opens and moves one working tab to the search the user started (for example a Google Maps results page), and finds an open Kestrel App tab. |
| `scripting` | Reads the results on the search page the user started (business names, addresses, ratings, website links). Nothing is injected into other pages. |
| `declarativeNetRequest` | Sets an honest "Kestrel" User-Agent only for requests to the OpenStreetMap Overpass servers, as their usage policy asks. No other requests are changed. |
| Host permission `http://*/*`, `https://*/*` | Each business has its own website, on any domain. Kestrel reads the home page and up to 3 contact or about pages of the businesses found, to get the public contact email and phone. It does not read pages the user browses. |
| `externally_connectable` (kestrelleads.com) | Lets the Kestrel App connect the extension to the user's team with one click. |

**Remote code:** No. All JavaScript is in the package. The extension fetches page rules from
`https://kestrelleads.com/ext/rules`, which are data only: CSS selectors and text patterns, checked and never run as code
(`core/rules.js`).

**Data usage** (tick these; leave the rest unticked)

| Category | Ticked | Why |
|---|---|---|
| Authentication information | Yes | The connection key that links the extension to the user's Kestrel team. |
| Website content | Yes | Public business details read from search results and business websites, sent to the user's Kestrel workspace. |
| Personally identifiable information | Yes | Business contact details can include a person's name or work email shown on a business website. |
| User activity, web history, location, health, financial, personal communications | No | Not collected. |

Certify all three: not sold to third parties; not used for purposes unrelated to the single purpose; not used for
creditworthiness or lending.

**Privacy policy URL:** https://kestrelleads.com/privacy (already describes the extension).

## Images

| Item | Size | Content |
|---|---|---|
| Icon | 128×128 | `extension/assets/icon128.png` |
| Screenshots (1 to 5) | 1280×800 | Side panel during a Maps search; leads list in the panel; the App's Leads page with collected leads; Connect step in the App. Real staging data only. |
| Small promo tile | 440×280 | Kestrel logo and one line: "Find leads. Send them to your team." |

## Risks to know before submitting

| Risk | What it means |
|---|---|
| Review may refuse automation of Google pages | Kestrel reads Google Maps, Search and YouTube result pages, which Google's own terms do not allow. The store has many similar lead tools, but Google can refuse or later remove the listing. Keep the zip download in the App as a backup. |
| Longer review | Access to all sites (`http://*/*`, `https://*/*`) triggers a deeper manual review. |
| Store copy and zip copy are separate | Different IDs, separate local data (see the note above). |
