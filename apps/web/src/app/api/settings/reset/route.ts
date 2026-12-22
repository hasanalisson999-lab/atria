import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { pruneOrphanedCloudMedia } from "@signal/shared";
import { fromPostgresJs } from "@signal/shared/db";
import { AD_FORMAT_COOKIE } from "@/lib/ad-format";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { getSql, isUnavailable } from "@/lib/server/db";

export const maxDuration = 60;

const WIPE_TABLES = [
  "public.board_items",
  "public.boards",
  "public.scraper_job_ads",
  "public.ad_media",
  "public.ad_analysis",
  "public.ad_embeddings",
  "public.ads",
  "public.brand_snapshots",
  "public.brand_embeddings",
  "public.user_brands",
  "public.brands",
  "public.keywords",
  "public.feed_history",
  "public.feed_impressions",
  "public.search_cache",
  "public.job_runs",
] as const;

/**
 * Full content & workspace reset (instant TRUNCATE CASCADE).
 * Wipes all brands, ads, media, analyses, boards, keywords, Brand Lab docs, discovery checkpoints,
 * and feed history. Keeps all .env API keys, provider budgets, cost ledger, and scraper mode intact.
 */
export async function POST() {
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ ok: false, error: sql.reason }, { status: 500 });

  try {
    const existing = await sql<{ name: string }[]>`
      select t as name
      from unnest(${[...WIPE_TABLES]}::text[]) as t
      where to_regclass(t) is not null
    `;
    const names = existing.map((r) => r.name);
    if (names.length) {
      await sql.unsafe(`truncate table ${names.join(", ")} cascade`);
    }
    await sql`
      delete from public.app_settings
      where key in (
        'my_brands', 'brand_profile',
        'atria-source-cooldown', 'atria-archive-cooldown', 'atria-browser-lease',
        'ingest-lock', 'brand-metrics-refreshed'
      )
         or key like 'lab:%'
         or key like 'ingest:%'
         or key like 'discovery:%'
         or key like 'atria-job:%'
         or key like 'atria-verification:%'
         or key like 'atria-fallback-check:%'
         or key like 'atria-start:%'
         or key like 'collection-wake:%'
         or key like 'atria:job:%'
         or key like 'atria:scraper:%'
    `;
    await pruneOrphanedCloudMedia(fromPostgresJs(sql), { force: true }).catch(() => undefined);
    await refreshBrandMetrics(true).catch(() => undefined);

    const cookieStore = await cookies();
    cookieStore.set(AD_FORMAT_COOKIE, "all", { path: "/", maxAge: 60 * 60 * 24 * 365 });
    for (const tag of ["brand-profile", "brands", "brand-directory", "ads", "ad-library", "boards", "lab", "tracking"]) {
      revalidateTag(tag, { expire: 0 });
    }
    revalidatePath("/", "layout");
    revalidatePath("/discover");
    revalidatePath("/brands", "layout");
    revalidatePath("/tracking");
    revalidatePath("/boards");
    revalidatePath("/lab");
    return Response.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not reset workspace";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
