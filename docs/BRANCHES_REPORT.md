# Old Branches Report (Read-Only vs `origin/main` @ `aa3a3ff`)

> **Date:** 30 November 2026  
> **Method:** Read-only `git log origin/main..<branch>`, `git diff --stat origin/main...<branch>`, `git merge-base --is-ancestor`, and `git grep` checks. No branches were deleted or altered.

## Summary

- **8 branches already merged** (`0` commits ahead of `origin/main`): `chore/design-lock-baselines`, `feat/admin-portal`, `feat/chat-confirm-actions`, `ag/admin-2fa`, `ag/admin-audit`, `ag/greeting-rule`, `ag/preflight`, `ag/team-export`.
- **1 branch functionally merged via ancestor parents (`MERGED`)**: `claude/project-thread-lmntt7`.
- **2 branches replaced (`REPLACED BY`)**: `chore/about-ui-polish` (replaced by `ag/about-ui-polish-v2` / `35a7780`), `ui/responsive-shell` (replaced by `2a1cfe2` hotfix U1c + `capture-all-responsive-proof.mjs`).
- **1 branch still partially needed (`STILL NEEDED` / partially replaced by PR 33)**: `feat/research-contact-names` — PR #33 (`4e582b3`) replaced the greeting rule (`trustedFirstName`), but `src/lib/site-read.ts` own-domain `/about`/`/team` subpage crawling (`findTeamUrl`, `fetchHtml`), `research.contacts` extraction in `ai.ts`/`lead-steps.ts`, and `1fd302d` other-company quote rejection are **not** in `main`.

## Branch Comparison Table

| Branch | Commits not in `main` | Files changed (`origin/main...branch`) | Verdict | Details |
|---|---|---|---|---|
| `feat/research-contact-names` | `2` (`57fcc0f`, `1fd302d`) | `5` (`src/lib/ai.ts`, `src/lib/email-check.ts`, `src/lib/lead-steps.ts`, `src/lib/site-read.ts`, `tests/ai-router.test.mjs`; `+316/-21`) | **STILL NEEDED (partial) / Greeting part REPLACED BY PR 33 (`4e582b3`)** | `email-check.ts` greeting logic was superseded by PR #33 (`4e582b3`), but `site-read.ts` own-domain `/about` & `/team` subpage crawling (`findTeamUrl`, `fetchHtml`), `research.contacts` wiring (`lead-steps.ts`, `ai.ts`), and `1fd302d` quote domain checks are **not** on `origin/main`. |
| `ui/responsive-shell` | `1` (`f42f677`) | `5` (`scripts/generate-responsive-proof.mjs`, `scripts/verify-design-lock.mjs`, `src/app/app/shell.tsx`, `src/app/globals.css`, `src/components/ui/app-nav.tsx`; `+892/-70`) | **REPLACED BY `2a1cfe2` (hotfix U1c)** | Mobile drawer (`u-side-close`, `u-mobile-bar`, tablet/mobile CSS) landed in `main` via `2a1cfe2` ("hotfix U1c - responsive shell"); `main` uses `scripts/capture-all-responsive-proof.mjs` instead of `scripts/generate-responsive-proof.mjs`. |
| `claude/project-thread-lmntt7` | `1` (`8edd145` Merge PR #4) | `0` unmerged vs its parents; `8edd145` itself merged PR #4 (`c8b3211`) | **MERGED** | PR #3 (`7c5b415`) merged `claude/project-thread-lmntt7`, and both parents of `8edd145` (`2e95bbe` and `c8b3211`) are already ancestors of `origin/main` (`merge-base --is-ancestor` = true). |
| `chore/about-ui-polish` | `1` (`2ecaddf`) | `1` (`src/app/globals.css`; `+13/-6`) | **REPLACED BY `ag/about-ui-polish-v2` (`35a7780`)** | 26 Nov CSS-only Service Catalog polish; superseded cleanly on `origin/main` by Job 3 (`ag/about-ui-polish-v2` commit `35a7780`). |
| `chore/design-lock-baselines` | `0` (`9faf777`) | `0` | **MERGED** | Merged in `2978d3c` (PR #16). |
| `feat/admin-portal` | `0` (`5938389`) | `0` | **MERGED** | Merged in `443f47d` (PR #23). |
| `feat/chat-confirm-actions` | `0` (`54514b4`) | `0` | **MERGED** | Merged in `ba855ba` (PR #21). |
| `ag/admin-2fa` | `0` (`08999dd`) | `0` | **MERGED** | Included in `aa3a3ff` (PR #40 via `claude/fix-admin-2fa`). |
| `ag/admin-audit` | `0` (`534b5ad`) | `0` | **MERGED** | Included in `4927ab9` (PR #35 via `claude/fix-admin-audit`). |
| `ag/greeting-rule` | `0` (`ec1dc2d`) | `0` | **MERGED** | Merged in `e91e47f` / `4e582b3` (PR #33). |
| `ag/preflight` | `0` (`97da178`) | `0` | **MERGED** | Merged in `e076b3b` (PR #32). |
| `ag/team-export` | `0` (`47e4622`) | `0` | **MERGED** | Included in `2537d36` (PR #39 via `claude/fix-team-export`). |
