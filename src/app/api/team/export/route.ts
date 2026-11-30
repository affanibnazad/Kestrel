import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import {
  buildTeamExportPayload,
  canExportTeamData,
  DEFAULT_EXPORT_BUDGET_MS,
  EXPORT_COLUMNS,
  EXPORT_PAGE_SIZE,
  EXPORT_TABLES,
  type ExportKey,
  type ExportRow,
} from "@/lib/team-export";

export const maxDuration = 60;

export async function GET() {
  const startedAt = Date.now();

  const user = await currentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const sb = await supabaseServer();
  const { data: account, error: accErr } = await sb.rpc("my_account");
  if (accErr) {
    return NextResponse.json({ error: "Could not load your team account." }, { status: 500 });
  }

  const acct = account as { team_id?: string; role?: string } | null;
  if (!canExportTeamData(acct, false) || !acct?.team_id) {
    return NextResponse.json(
      { error: "Only team owners can export all workspace data." },
      { status: 403 }
    );
  }

  const teamId = acct.team_id;
  // Double-check membership role directly via RLS-scoped members query as well.
  const { data: memberRow, error: memberErr } = await sb
    .from("members")
    .select("role")
    .eq("team_id", teamId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (memberErr || !memberRow || memberRow.role !== "owner") {
    return NextResponse.json(
      { error: "Only team owners can export all workspace data." },
      { status: 403 }
    );
  }

  const pagesByTable: Partial<Record<ExportKey, ExportRow[][]>> = {};
  const completedTables: ExportKey[] = [];
  let rowsExportedSoFar = 0;

  for (const spec of EXPORT_TABLES) {
    const columns = EXPORT_COLUMNS[spec.key].join(",");
    const tablePages: ExportRow[][] = [];
    let from = 0;

    while (true) {
      if (Date.now() - startedAt >= DEFAULT_EXPORT_BUDGET_MS) {
        return NextResponse.json(
          {
            error: `Export stopped before the 60s limit while reading "${spec.table}". Completed ${completedTables.length} of ${EXPORT_TABLES.length} tables (${rowsExportedSoFar} rows fetched so far).`,
            completedTables,
            currentTable: spec.table,
            rowsExportedSoFar,
          },
          { status: 504 }
        );
      }

      let query = sb
        .from(spec.table)
        .select(columns)
        .eq(spec.teamColumn, teamId);

      for (const orderCol of spec.orderBy) {
        query = query.order(orderCol, { ascending: true });
      }

      const { data, error } = await query.range(from, from + EXPORT_PAGE_SIZE - 1);
      if (error) {
        return NextResponse.json(
          { error: `Failed reading "${spec.table}": ${error.message}` },
          { status: 500 }
        );
      }

      const batch = (Array.isArray(data) ? data : []) as unknown as ExportRow[];
      if (batch.length > 0) {
        tablePages.push(batch);
        rowsExportedSoFar += batch.length;
      }

      if (spec.single || batch.length < EXPORT_PAGE_SIZE) {
        break;
      }
      from += EXPORT_PAGE_SIZE;
    }

    pagesByTable[spec.key] = tablePages;
    completedTables.push(spec.key);
  }

  const now = new Date();
  const payload = buildTeamExportPayload({
    teamId,
    exportedAt: now.toISOString(),
    pagesByTable,
  });

  const dateStamp = now.toISOString().slice(0, 10);
  const body = JSON.stringify(payload, null, 2);

  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="kestrel-export-${dateStamp}.json"`,
      "cache-control": "no-store",
    },
  });
}
