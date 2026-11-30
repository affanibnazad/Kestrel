import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import {
  buildTeamExportPayload,
  canExportTeamData,
  DEFAULT_EXPORT_BUDGET_MS,
  EXPORT_COLUMNS,
  EXPORT_PAGE_SIZE,
  EXPORT_TABLES,
  readAllPages,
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
    const result = await readAllPages(
      (from, to) => {
        let query = sb.from(spec.table).select(columns).eq(spec.teamColumn, teamId);
        for (const orderCol of spec.orderBy) query = query.order(orderCol, { ascending: true });
        return query.range(from, to) as unknown as PromiseLike<{ data: ExportRow[] | null; error: { message: string } | null }>;
      },
      { pageSize: EXPORT_PAGE_SIZE, single: spec.single, outOfTime: () => Date.now() - startedAt >= DEFAULT_EXPORT_BUDGET_MS }
    );
    rowsExportedSoFar += result.rows;

    if (result.timedOut) {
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
    if (result.error) {
      return NextResponse.json({ error: `Failed reading "${spec.table}": ${result.error}` }, { status: 500 });
    }

    pagesByTable[spec.key] = result.pages;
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
