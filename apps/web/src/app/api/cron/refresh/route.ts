import { CATEGORY_IDS } from "@signal/shared";
import { embedMissingAds } from "@signal/shared/ai";
import { fromPostgresJs } from "@signal/shared/db";
import { dedupeCreatives } from "@signal/shared/media";
import { after } from "next/server";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { collectBrandShowcase } from "@/lib/server/brand-showcase";
import { enrichBrandWebsite } from "@/lib/server/context-preview";
import { getSql, isUnavailable } from "@/lib/server/db";
import { beginIngestion, readIngestion, runIngestionQueue } from "@/lib/server/ingestion";
import { refreshVisualStyleLibrary } from "@/lib/server/style-ingestion";

export const maxDuration = 300;
const MEGA_BRAND_AD_CAP = 60;

/**
 * Daily multi-category content & brand discovery refresh (Vercel Cron at 07:00 UTC).
 * 1) Discovers new innovative brands across rotating categories (footwear, apparel, supplements,
 *    skincare, makeup, haircare, fragrance, wellness, fitness, accessories, home, food, pets, tech).
 * 2) Collects fresh creatives across distinct categories, prioritizing challenger/rising brands
 *    and skipping mega-brands (Nike, adidas, etc.) that already reached the ad cap.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 500 });
  const db = fromPostgresJs(sql);
  const url = new URL(req.url);
  const resourceKey = url.searchParams.get("resourceKey");
  if (resourceKey) {
    if (!/^ingest:(category|creatives|brand):[a-zA-Z0-9:_-]{1,180}$/.test(resourceKey)) return Response.json({ error: "Invalid collection" }, { status: 400 });
    const ingestionSteps = await runIngestionQueue(40_000, resourceKey);
    after(async () => {
      await refreshBrandMetrics(true);
    });
    return Response.json({ ok: true, ingestionSteps });
  }

  const started = Date.now();
  // Respect a freshly reset workspace: never auto-seed brands until the user has followed/added at least one brand.
  const [{ n: activeBrandCount }] = await sql<{ n: number }[]>`select count(*)::int as n from public.brands where status <> 'ignored'`;
  if (!activeBrandCount) {
    return Response.json({ ok: true, skipped: "empty_workspace" });
  }
  const perRun = Math.min(Number(url.searchParams.get("brands") ?? 8) || 8, CATEGORY_IDS.length);
  const categoriesPerDay = Math.min(Number(url.searchParams.get("categories") ?? 4) || 4, CATEGORY_IDS.length);

  // Rotate cleanly through every category day by day so ALL categories receive new brands regularly.
  const dayIndex = Math.floor(Date.now() / 86_400_000);
  const rotatedCategories = Array.from({ length: categoriesPerDay }, (_, i) => CATEGORY_IDS[(dayIndex * categoriesPerDay + i) % CATEGORY_IDS.length]!);

  const [run] = await sql<{ id: string }[]>`insert into public.job_runs (job_name, status, started_at) values ('cron-refresh', 'running', now()) returning id`;

  // Pick 1 rising / under-covered brand per distinct category, skipping mega-brands already at cap.
  const brands = await sql<{ id: string; name: string; category: string | null; platform_page_id: string }[]>`
    select id, name, category, platform_page_id from (
      select distinct on (coalesce(b.category, 'other'))
        b.id, b.name, b.category, b.platform_page_id, b.status, b.tier, b.ads_synced_at
      from public.brands b
      where b.quality = 'brand' and b.status <> 'ignored' and b.merged_into is null and b.platform = 'meta'
        and (b.ads_synced_at is null or b.ads_synced_at <= now() - interval '24 hours')
        and not (b.tier = 'major' and (select count(*) from public.ads a where a.brand_id = b.id) >= ${MEGA_BRAND_AD_CAP})
      order by coalesce(b.category, 'other'), (b.tier = 'challenger') desc, (b.status = 'tracked') desc, b.ads_synced_at asc nulls first
    ) picked
    order by (tier = 'challenger') desc, ads_synced_at asc nulls first
    limit ${perRun}`;

  const done: { brand: string; category: string | null; ads: number; added: number; provider: string | null }[] = [];
  const discoveredCategories: { category: string; addedBrands: number }[] = [];
  try {
    // 1) Enqueue new brand discovery across today's rotating categories
    const discoveryDeadline = Date.now() + 90_000;
    for (const cat of rotatedCategories) {
      await beginIngestion(sql, "category", cat, 2, { country: "ALL" }, discoveryDeadline).catch(() => undefined);
    }

    // 2) Enqueue fresh creative updates across distinct categories (challenger-first, mega-brand capped)
    for (const b of brands) {
      await beginIngestion(sql, "brand", b.id, 1, {}, undefined, "latest");
    }

    const ingestionSteps = await runIngestionQueue(150_000);

    // 3) Daily Visual Ad-Style refresh (Us vs Them, Offer / Discount, Lifestyle, Native, etc.)
    const styleRefresh = Date.now() - started < 210_000
      ? await refreshVisualStyleLibrary({ pagesPerStyle: 2, maxCredits: 30 }).catch(() => null)
      : null;

    for (const cat of rotatedCategories) {
      const catJob = await readIngestion(sql, "category", cat, { country: "ALL" });
      discoveredCategories.push({ category: cat, addedBrands: catJob?.added.length ?? 0 });
    }
    for (const b of brands) {
      const job = await readIngestion(sql, "brand", b.id);
      done.push({ brand: b.name, category: b.category, ads: job?.ads ?? 0, added: job?.newAds ?? 0, provider: job?.providers.at(-1) ?? null });
      if (Date.now() - started < 220_000) await dedupeCreatives(db, { brandId: b.id, concurrency: 4, limit: 6 }).catch(() => undefined);
    }
    if (process.env.VOYAGE_API_KEY && Date.now() - started < 260_000) await embedMissingAds(process.env.VOYAGE_API_KEY, db, { limit: 200 }).catch(() => undefined);
    // Proactively enrich up to 4 brands lacking Context.dev product/website showcases.
    if (Date.now() - started < 275_000) {
      const unenriched = await sql<{ id: string }[]>`
        select b.id from public.brands b
        where b.quality = 'brand' and b.status <> 'ignored' and b.merged_into is null and b.website_domain is not null
          and not exists (select 1 from public.search_cache c where c.key = 'brand-showcase:' || b.id::text)
        order by (b.status = 'tracked') desc, b.created_at desc
        limit 4`;
      await Promise.allSettled(
        unenriched.map(async ({ id }) => {
          try {
            await collectBrandShowcase(id);
          } catch {
            await enrichBrandWebsite(id).catch(() => undefined);
          }
        }),
      );
    }
    await sql`update public.job_runs set status = 'succeeded', finished_at = now(), stats = ${JSON.stringify({ categories: discoveredCategories, brands: done, styleRefresh, ms: Date.now() - started })}::text::jsonb where id = ${run!.id}`;
    after(async () => {
      await refreshBrandMetrics();
    });
    return Response.json({ ok: true, ingestionSteps, categories: discoveredCategories, brands: done, styleRefresh });
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : String(e);
    await sql`update public.job_runs set status = 'failed', finished_at = now(), error = ${msg} where id = ${run!.id}`.catch(() => undefined);
    return Response.json({ ok: false, error: msg, categories: discoveredCategories, brands: done }, { status: 500 });
  }
}
