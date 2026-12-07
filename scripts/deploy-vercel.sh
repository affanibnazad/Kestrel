#!/bin/bash
# Kestrel: publish main to production (rewritten 7 Dec 2026).
# The old version copied NEXT_PUBLIC_SUPABASE_URL/KEY from .env.local into Vercel production. On Affan's Mac .env.local
# points to STAGING, so it would have connected the live site to the staging database. This version never touches
# Vercel's settings: production keeps the variables already saved in the Vercel project.
# What it does: clones origin/main into a temp folder (never deploys uncommitted work), deploys it, checks the live site.
# Run from the repo folder: bash scripts/deploy-vercel.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REPO_DIR="$PWD"
V="npx --yes vercel@65.4.0"

[ -f .vercel/project.json ] || { echo "No .vercel/project.json here: this folder is not linked to the Vercel project 'kestrel'."; exit 1; }
# Optional token file; without it the Vercel CLI uses its saved login.
if [ -s .vercel-token ]; then VERCEL_TOKEN="$(tr -d '[:space:]' < .vercel-token)"; export VERCEL_TOKEN; fi

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
echo "1/4  Cloning main..."
gh repo clone affanibnazad/Kestrel "$TMP/k" -- --branch main --single-branch --quiet
SHA="$(git -C "$TMP/k" rev-parse --short HEAD)"
echo "     main is at $SHA: $(git -C "$TMP/k" log -1 --format=%s)"
mkdir -p "$TMP/k/.vercel" && cp .vercel/project.json "$TMP/k/.vercel/"

echo "2/4  Migration check (every migration in main recorded as run on live)..."
(cd "$TMP/k" && node scripts/check-migrations.mjs) || { echo "Stopped: run the missing migrations on live first."; exit 1; }

echo "3/4  Deploying $SHA to production (Vercel settings are not changed)..."
(cd "$TMP/k" && $V deploy --prod --yes --archive=tgz)

echo "4/4  Checking the live site..."
(cd "$TMP/k" && node scripts/check-live.mjs)
echo "Done: $SHA is live."
