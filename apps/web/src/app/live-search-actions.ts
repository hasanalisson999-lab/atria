"use server";

import { approvedAdvertiserIds, approvedProductAd, fetchWithFallback, knownBrandCategory, storeAtriaAds } from "@signal/shared";
import { embedMissingAds } from "@signal/shared/ai";
import { fromPostgresJs } from "@signal/shared/db";
import { dedupeCreatives } from "@signal/shared/media";
import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { officialDomain } from "@/lib/official-brand-domain";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { getBackgroundSql, getSql, isUnavailable } from "@/lib/server/db";

/**
 * Searches the public Meta Ad Library live for a keyword (free fallback chain, results cached by the
 * providers' free allowances), keeps ads from established brands, stores them and returns how many.
 */
export async function liveSearchAds(q: string): Promise<{ ok: true; added: number; brands: string[]; provider: string | null } | { ok: false; error: string }> {
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return { ok: false, error: "Type at least 2 characters" };
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  const db = fromPostgresJs(sql);
  // Same keyword within 24h: don't spend free credits again.
  const key = `live:${term.toLowerCase()}`;
  const [recent] = await sql<{ result: { added: number; brands: string[] } }[]>`select result from public.search_cache where key = ${key} and created_at > now() - interval '24 hours'`;
  if (recent) return { ok: true, added: recent.result.added, brands: recent.result.brands, provider: "cache" };

  const chain = await fetchWithFallback(db, { q: term, limit: 90 }, { jobId: `live-search:${term}` });
  if (!chain.provider) return { ok: false, error: `No source could search right now (${chain.tried.map((t) => `${t.provider}: ${t.outcome}`).slice(0, 3).join(" · ")})` };
  const approved = await approvedAdvertiserIds(db);
  const branded = chain.ads.filter(ad => approvedProductAd(ad, approved));
  const r = branded.length ? await storeAtriaAds(db, branded, { vettedDiscovery: true, approvedIds: approved }) : { inserted: 0 };
  const brands = [...new Set(branded.map((a) => a.brand?.name).filter((n): n is string => !!n))].slice(0, 12);
  if (branded.length) {
    const pageIds = [...new Set(branded.map((a) => a.brand?.platformPageId).filter((id): id is string => !!id))];
    if (pageIds.length) {
      const missing = await sql<{ id: string; name: string; category: string | null; website_domain: string | null }[]>`
        select id, name, category, website_domain from public.brands
        where platform = 'meta' and platform_page_id = any(${pageIds}) and (category is null or website_domain is null)`;
      for (const b of missing) {
        const cat = b.category ?? knownBrandCategory(b.name);
        const domain = b.website_domain ?? officialDomain(b.name);
        if (cat !== b.category || domain !== b.website_domain) {
          await sql`
            update public.brands set
              category = coalesce(category, ${cat}),
              categories = case when ${cat}::text is null then categories else array(select distinct unnest(coalesce(categories, '{}') || array[${cat}::text])) end,
              website_domain = coalesce(website_domain, ${domain})
            where id = ${b.id}`;
        }
      }
    }
    try {
      await refreshBrandMetrics(true);
    } catch {
      // Metrics refresh failure must not block returning live search results.
    }
    updateTag("brand-directory");
    updateTag("ad-library");
    revalidatePath("/discover");
    revalidatePath("/brands", "layout");
  }
  await sql`insert into public.search_cache (key, provider, result) values (${key}, ${chain.provider}, ${JSON.stringify({ added: r.inserted, brands })}::text::jsonb)
            on conflict (key) do update set result = excluded.result, provider = excluded.provider, created_at = now()`;
  // Group duplicates and embed the new creatives after responding.
  after(async () => {
    // Own pool: dedupe and embedding take a while and must not slow pages down.
    const bg = getBackgroundSql();
    const bgDb = isUnavailable(bg) ? db : fromPostgresJs(bg);
    await dedupeCreatives(bgDb, { concurrency: 6 }).catch(() => undefined);
    await refreshBrandMetrics(true).catch(() => undefined);
    if (process.env.VOYAGE_API_KEY) await embedMissingAds(process.env.VOYAGE_API_KEY, bgDb, { limit: 300 }).catch(() => undefined);
  });
  return { ok: true, added: r.inserted, brands, provider: chain.provider };
}
