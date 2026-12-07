// Public metadata for Kestrel downloads (extension, AI kit, connector).
// Binary downloads are served from private Supabase Storage (/app/download/[file]).
//
// The extension's release data lives in extension-release.json, written by scripts/release-extension.mjs
// (Affan runs it with the new zip: it checks the zip's manifest version, records size + SHA-256 + the source commit,
// and uploads the zip to the "downloads" bucket). Never edit the file name or size here by hand (7 Dec 2026).
// sha256 / source are null for 2.9.4: it was uploaded before this process, so its hash and source commit are unknown.
import release from "./extension-release.json";

export type ExtensionRelease = { version: string; built: string; size: number; sha256: string | null; source: string | null };
export const EXTENSION: ExtensionRelease = release;
export const extensionFile = (version: string) => `Kestrel-extension-${version}.zip`;

const EXTENSION_FILE = extensionFile(EXTENSION.version);
const KIT_FILE = "Kestrel-AI-Kit.zip";

export const DOWNLOADS = {
  version: EXTENSION.version,
  built: EXTENSION.built,
  extension: EXTENSION_FILE,
  kit: KIT_FILE,
  sizes: {
    [EXTENSION_FILE]: EXTENSION.size,
    [KIT_FILE]: 12738,
  } as Record<string, number>,
} as const;

// Files in the private "downloads" bucket, by the key in /app/download/<key>. sha256 = checked before serving, when known.
export const DOWNLOAD_FILES: Record<string, { name: string; sha256: string | null }> = {
  extension: { name: EXTENSION_FILE, sha256: EXTENSION.sha256 },
  kit: { name: KIT_FILE, sha256: null },
  mcp: { name: "kestrel-mcp.mjs", sha256: null },
};

export const CONNECT_UPDATE = {
  version: "1.0.2",
  sha256: "f7b3617fa0b8701ad243fc2a353ffec9f24345050f588e148a34bbfd7049b5b5",
  sig: "FnH1JkJH1KcbE9d7Dgi/lhxcbFTb/HS0gDNmqU0PzNELnAXcg1RRfViqD9PIoLVjBtT8wdnCJRUTAk0eaea6CA==",
} as const;

export default DOWNLOADS;
