# Kestrel Chrome extension (source)

Imported on 7 Dec 2026 **verbatim from the shipped `Kestrel-extension-2.9.4.zip`**
(sha256 `78cb327aa674edf13ca5fae31ee4cb4c51edfe93a1ed55c2175f9b4ae5f3d501`, 431,801 bytes, built 19 Nov 2026),
the file the site serves at `/app/download/extension`. Before this, the source lived only outside the repo.

| Known gap | Where it was |
|---|---|
| Tests (`core/test.js`) and build scripts (`build_quarry_release.py`, `tools/build_downloads.py`) | Affan's original source folder (Quarry / Outreach Engine), not in the shipped zip |
| 2.9.5 changes (`writer.js` `trustedFirst`, per old progress notes) | Same folder; never shipped to the site |
| "store" / "safe" editions | Built from the same source by the old build script with different `core/license-config.js` |

**Changed since the import (same version 2.9.4, not yet shipped):** `core/sources.js` careers-page titles decode `&amp;` last (no double unescaping), and `core/lib.js` host checks for google.com / youtube.com redirect links now require the real domain or a subdomain (CodeQL: `evilgoogle.com/url?q=…` was unwrapped), and the social-host regex escapes every special character. Raise the manifest version before releasing.

If the original folder turns up, commit its newer files on top of this import so the history shows what changed since 2.9.4.

## Release
1. Change code here, raise `version` in `manifest.json`, commit.
2. `node scripts/pack-extension.mjs` builds `Kestrel-extension-<version>.zip` from this folder.
3. `node scripts/release-extension.mjs --staging <zip> --source affanibnazad/Kestrel@<commit>`, check it, then the same without `--staging`.
4. Commit the updated `src/lib/extension-release.json` in a PR, deploy.
