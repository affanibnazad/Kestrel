import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { DOWNLOAD_FILES } from "@/lib/downloads";

// Downloads for signed-in team members only: the Kestrel extension, Claude Code kit, and MCP connector.
// Served strictly from the private Supabase Storage bucket "downloads" using the authenticated user's session.
// No fallback to local disk. Demo mode is never allowed.

// File names and hashes come from src/lib/downloads.ts (extension: src/lib/extension-release.json), never typed here.

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  // Security rule: strictly require an authenticated Supabase user session.
  // Demo mode (?demo / ?preview) never allows downloading paid files.
  const user = await currentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", _req.url));
  }

  const { file } = await params;
  const entry = Object.hasOwn(DOWNLOAD_FILES, file) ? DOWNLOAD_FILES[file] : null;
  if (!entry) return new NextResponse("Not found", { status: 404 });

  // Read ONLY from the private Supabase Storage bucket "downloads"
  try {
    const supabase = await supabaseServer();
    const name = entry.name;
    const { data, error } = await supabase.storage.from("downloads").download(name);
    if (error || !data) {
      return new NextResponse("Not available yet", { status: 404 });
    }

    const buffer = await data.arrayBuffer();
    // The stored file must be the release that was recorded. A mismatch means the bucket and the release data drifted.
    if (entry.sha256 && createHash("sha256").update(new Uint8Array(buffer)).digest("hex") !== entry.sha256) {
      console.error(`download ${name}: SHA-256 does not match src/lib/extension-release.json`);
      return new NextResponse("This download is being updated. Try again in a few minutes.", { status: 503 });
    }
    return new NextResponse(new Uint8Array(buffer) as unknown as BodyInit, {
      headers: {
        "content-type": name.endsWith(".mjs")
          ? "text/javascript; charset=utf-8"
          : "application/zip",
        "content-disposition": `attachment; filename="${name}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return new NextResponse("Not available yet", { status: 404 });
  }
}
