import { categoryById } from "@signal/shared";
import { after } from "next/server";
import { fromPostgresJs } from "@signal/shared/db";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { getSql, isUnavailable } from "@/lib/server/db";
import { beginIngestion, ingestionScope, jobKey, progress, readIngestion, runIngestionQueue } from "@/lib/server/ingestion";
import { wakeCollection } from "@/lib/server/collection-wake";
import { scraperAccess } from "@/lib/server/request-access";

export const maxDuration = 300;

async function runCategoryStepNow(sql: ReturnType<typeof getSql>, key: string) {
  if (isUnavailable(sql)) return;
  let steps = 0;
  try {
    steps = await runIngestionQueue(45_000, key);
    if (steps > 0) await refreshBrandMetrics(true);
  } catch (err) {
    console.error("category-route after", key, err instanceof Error ? err.message : String(err));
  }
  if (steps === 0) {
    await wakeCollection(fromPostgresJs(sql), { ingestionKey: key }).catch(() => undefined);
  }
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!categoryById(id)) return Response.json({ error: "Unknown category" }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  const kind = new URL(req.url).searchParams.get("mode") === "creatives" ? "creatives" : "category";
  const params = new URL(req.url).searchParams;
  let scope;
  try { scope = ingestionScope({ country: params.get("country") ?? undefined, brandId: params.get("brandId") ?? undefined }); }
  catch { return Response.json({ error: "Invalid collection filters" }, { status: 400 }); }
  const job = await readIngestion(sql, kind, id, scope);
  if (job?.state === "running" && (!job.retryAt || job.retryAt <= Date.now()) && await scraperAccess(req)) {
    const key = jobKey(kind, id, scope);
    after(async () => { await runCategoryStepNow(sql, key); });
  }
  return Response.json(progress(job), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const deadlineAt = Date.now() + 45_000;
  if (!await scraperAccess(req)) return Response.json({ error: "Request not allowed" }, { status: 403 });
  const { id } = await ctx.params;
  if (!categoryById(id)) return Response.json({ error: "Unknown category" }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  try {
    const body = await req.json() as { target?: number; mode?: string; country?: string; brandId?: string };
    const kind = body.mode === "creatives" ? "creatives" : "category";
    const scope = ingestionScope(body);
    const job = await beginIngestion(sql, kind, id, body.target ?? (kind === "category" ? 1 : 10), scope, deadlineAt);
    const key = jobKey(kind, id, scope);
    after(async () => { await runCategoryStepNow(sql, key); });
    return Response.json(job, { status: 202 });
  } catch (e) { return Response.json({ error: e instanceof Error ? e.message : "Collection could not start" }, { status: 400 }); }
}
