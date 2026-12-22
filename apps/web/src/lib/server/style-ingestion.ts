import "server-only";
import { adspoBalance, adspoProvider, brandCategory, normalizeAdLibraryItem, type NormalizedAd } from "@signal/shared";
import { fromPostgresJs, upsertAds } from "@signal/shared/db";
import { AD_STYLES } from "@/lib/ad-styles";
import { getSql, isUnavailable } from "./db";
import { getFollowedContext } from "./ai-personalization";

/**
 * Daily & on-demand Visual Style ingestion from Adspo:
 * Pulls fresh, real creatives across ALL canonical visual styles (Us vs Them, Offer / Discount,
 * Lifestyle, Native, Animation, Expert / Authority, Reaction / Taste Test, etc.), scoped toward
 * the user's followed niches while preserving healthy Adspo credit reserves.
 */
export async function refreshVisualStyleLibrary(opts: {
  styleIds?: string[];
  pagesPerStyle?: number;
  maxCredits?: number;
} = {}): Promise<{ ok: boolean; inserted: number; updated: number; creditsUsed: number; byStyle: Record<string, number> }> {
  const apiKey = process.env.ADSPO_API_KEY?.trim();
  if (!apiKey) return { ok: false, inserted: 0, updated: 0, creditsUsed: 0, byStyle: {} };
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, inserted: 0, updated: 0, creditsUsed: 0, byStyle: {} };

  const remaining = await adspoBalance(apiKey).catch(() => 0);
  if (remaining < 10) return { ok: false, inserted: 0, updated: 0, creditsUsed: 0, byStyle: {} };

  const db = fromPostgresJs(sql);
  const ctx = await getFollowedContext().catch(() => null);
  const targetCategories = ctx?.followedCategories?.length ? ctx.followedCategories.slice(0, 3) : [];
  const styles = opts.styleIds?.length
    ? AD_STYLES.filter((s) => opts.styleIds!.includes(s.id))
    : AD_STYLES;
  const pagesPerStyle = Math.max(1, Math.min(opts.pagesPerStyle ?? 2, 10));
  const maxCredits = Math.min(opts.maxCredits ?? 36, Math.max(0, remaining - 50));

  let creditsUsed = 0;
  let inserted = 0;
  let updated = 0;
  const byStyle: Record<string, number> = {};

  for (const style of styles) {
    if (creditsUsed >= maxCredits) break;
    const focusCategory = targetCategories.length
      ? targetCategories[styles.indexOf(style) % targetCategories.length]
      : undefined;
    let cursor: string | null = null;
    let styleAds = 0;

    for (let page = 0; page < pagesPerStyle; page++) {
      if (creditsUsed >= maxCredits) break;
      try {
        const res = await adspoProvider.fetchAds(apiKey, {
          visualFormat: style.adspoFormat,
          category: page === 0 ? focusCategory : undefined,
          activeStatus: "all",
          limit: 12,
          singlePage: true,
          cursor,
          deadline: Date.now() + 12_000,
        });
        creditsUsed += res.units;
        if (res.units > 0) {
          await db.query(
            "insert into public.cost_ledger (provider, operation, units, usd, meta) values ('adspo', 'style-refresh', $1, 0, $2::text::jsonb)",
            [res.units, JSON.stringify({ style: style.id, adspoFormat: style.adspoFormat, category: page === 0 ? focusCategory ?? null : null })],
          );
        }
        const normalized: NormalizedAd[] = res.items
          .map((item) => normalizeAdLibraryItem(item, { source: "meta_ad_library" }))
          .filter((a): a is NormalizedAd => a !== null && !!a.brand?.platformPageId && !!a.brand?.name);

        if (normalized.length) {
          const stats = await upsertAds(db, normalized);
          inserted += stats.inserted;
          updated += stats.updated;
          styleAds += normalized.length;

          const byPage = new Map<string, NormalizedAd>();
          for (const a of normalized) {
            if (a.brand?.platformPageId && !byPage.has(a.brand.platformPageId)) {
              byPage.set(a.brand.platformPageId, a);
            }
          }
          for (const [pid, sample] of byPage) {
            const inferred =
              focusCategory ??
              brandCategory(sample.brand!.name, sample.brand!.category ?? null) ??
              null;
            await sql`
              update public.brands
              set quality = 'brand',
                  category = coalesce(category, ${inferred}),
                  categories = case when ${inferred}::text is null then categories else array(select distinct unnest(coalesce(categories, '{}') || array[${inferred}::text])) end
              where platform = 'meta' and platform_page_id = ${pid} and status <> 'ignored'
            `;
          }
        }
        cursor = res.nextCursor ?? null;
        if (!cursor) break;
      } catch {
        break;
      }
    }
    byStyle[style.id] = styleAds;
  }

  return { ok: true, inserted, updated, creditsUsed, byStyle };
}
