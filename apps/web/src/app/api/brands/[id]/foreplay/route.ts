import { randomUUID } from "node:crypto";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { revalidateTag } from "next/cache";
import { fetchWithFallback, foreplayBalance, foreplayProvider, storeAtriaAds } from "@signal/shared";
import { fromPostgresJs } from "@signal/shared/db";
import { scraperAccess } from "@/lib/server/request-access";
import { getSql, isUnavailable } from "@/lib/server/db";

export const maxDuration = 60;

/** Verify the deployed key against Foreplay without buying an ad page. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return Response.json({ error: "Access denied." }, { status: 403 });
  }
  const key = process.env.FOREPLAY_API_KEY?.trim();
  if (!key) return Response.json({ error: "Foreplay is missing its production API key." }, { status: 503 });
  try {
    const remainingCredits = await foreplayBalance(key);
    return Response.json({ connected: true, remainingCredits }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof Error && "status" in err ? err.status : undefined;
    return Response.json({ error: "Foreplay usage check failed.", providerStatus: status }, { status: 502 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!await scraperAccess(req)) return Response.json({ error: "Access denied." }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Invalid brand." }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  const [brand] = await sql<{ platform_page_id: string; name: string }[]>`select platform_page_id,name from public.brands where id=${id} and platform='meta'`;
  if (!brand) return Response.json({ error: "Foreplay requires a Meta advertiser page." }, { status: 404 });
  const db = fromPostgresJs(sql);
  const pageId = brand.platform_page_id;
  const key = `foreplay:page:${pageId}`;
  const owner = randomUUID();
  const [existing] = await sql<{ result: { found?: number; cursor?: string | null; owner?: string }; created_at?: Date | string }[]>`
    select result, created_at from public.search_cache where key=${key}`;
  const savedCursor = !existing?.result?.owner && typeof existing?.result?.cursor === "string" && existing.result.cursor.trim()
    ? existing.result.cursor.trim()
    : null;
  // Claim once across tabs and instances. Allow immediate next-page fetches when a cursor remains; otherwise reuse for 6 hours.
  const claimed = await sql`insert into public.search_cache as c(key,provider,result)
    values (${key},'foreplay',jsonb_build_object('owner',${owner}::text))
    on conflict(key) do update set result=excluded.result,created_at=now()
    where (not (c.result ? 'owner') and nullif(c.result->>'cursor', '') is not null)
       or c.created_at < now() - case when c.result ? 'owner' then interval '2 minutes' else interval '6 hours' end
    returning key`;
  if (!claimed.length) {
    const [hit] = await sql<{ result: { found?: number } }[]>`select result from public.search_cache where key=${key}`;
    if (typeof hit?.result.found === "number") return Response.json({ found: hit.result.found, added: 0, cached: true });
    return Response.json({ error: "Foreplay is already checking this brand." }, { status: 409 });
  }
  try {
    const result = await fetchWithFallback(db, { pageId, brandName: brand.name, country: "ALL", limit: 10, singlePage: true, ...(savedCursor ? { cursor: savedCursor } : {}) }, {
      providers: [{ ...foreplayProvider, emptyFallback: false }], jobId: "foreplay-brand",
    });
    if (!result.provider) return Response.json({ error: "Foreplay: " + (result.tried.at(-1)?.outcome ?? "unavailable") }, { status: 503 });
    const added = result.ads.length ? (await storeAtriaAds(db, result.ads, { pageId })).inserted : 0;
    const nextCursor = result.nextCursor && result.nextCursor !== savedCursor ? result.nextCursor : null;
    await sql`update public.search_cache set result=jsonb_build_object('found',${result.ads.length}::integer,'cursor',${nextCursor}::text),created_at=now()
      where key=${key} and result->>'owner'=${owner}`;
    if (result.ads.length) {
      // Refresh metrics synchronously BEFORE responding so the UI immediately sees every new Foreplay ad & KPI count.
      await refreshBrandMetrics(true).catch(() => undefined);
      revalidateTag("ad-library", { expire: 0 });
      revalidateTag("brand-directory", { expire: 0 });
    }
    return Response.json({ found: result.ads.length, added, ...(nextCursor ? { hasMore: true } : {}) });
  } finally {
    await sql`delete from public.search_cache where key=${key} and result->>'owner'=${owner}`;
  }
}
