"use server";

import { CATEGORIES, CATEGORY_IDS, FALLBACK_PROVIDERS, fetchWithFallback, knownBrandCategory, normName, storeAtriaAds } from "@signal/shared";
import { brandSearchQuery, officialDomain } from "@/lib/official-brand-domain";
import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { fromPostgresJs } from "@signal/shared/db";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { collectBrandShowcase } from "@/lib/server/brand-showcase";
import { wakeCollection } from "@/lib/server/collection-wake";
import { attachPages, findPages, sameBrandPages, type MetaPage } from "@/lib/server/brand-sync";
import { enrichBrandWebsite } from "@/lib/server/context-preview";
import { getSql, isUnavailable } from "@/lib/server/db";
import { beginIngestion, jobKey, progress, readIngestion, runIngestionQueue, runIngestionStep, type JobProgress } from "@/lib/server/ingestion";

const LOGO = (alias: string) =>
  `case when ${alias}.platform = 'meta' then 'https://graph.facebook.com/' || ${alias}.platform_page_id || '/picture?type=large&width=200&height=200' else ${alias}.logo_url end`;

export interface SearchBrand {
  id: string;
  name: string;
  logo: string | null;
  logo_small: string | null;
  category: string | null;
  ads: number;
  status: string;
  domain: string | null;
}
export interface SearchAd {
  id: string;
  brand: string | null;
  headline: string | null;
  body: string | null;
  thumbnail_url: string | null;
  format: string;
  days_running: number | null;
}
export interface SearchResults {
  brands: SearchBrand[];
  ads: SearchAd[];
  keywords: string[];
  totalAds: number;
}

/** Resolves a brand UUID into a compact summary for rendering a Brand chip inside the search bar. */
export async function getSearchBrandSummary(brandId: string): Promise<SearchBrand | null> {
  if (!/^[0-9a-f-]{36}$/i.test(brandId)) return null;
  const sql = getSql();
  if (isUnavailable(sql)) return null;
  const [b] = await sql<SearchBrand[]>`
    select b.id, b.name, ${sql.unsafe(LOGO("b"))} as logo, b.logo_url as logo_small, b.category, b.status::text as status,
           (select count(distinct coalesce(a.creative_group, a.id::text)) from public.ads a where a.brand_id = b.id)::int as ads,
           coalesce(b.website_domain, (select a.landing_domain from public.ads a where a.brand_id = b.id and a.landing_domain is not null limit 1)) as domain
    from public.brands b
    where b.id = ${brandId} and b.merged_into is null
    limit 1`;
  return b ?? null;
}

/** Returns 4 real active/tracked brands for the Search Palette's "Recent" section. */
export async function getRecentSearchBrands(): Promise<SearchBrand[]> {
  const sql = getSql();
  if (isUnavailable(sql)) return [];
  return sql<SearchBrand[]>`
    select b.id, b.name, ${sql.unsafe(LOGO("b"))} as logo, b.logo_url as logo_small, b.category, b.status::text as status,
           (select count(distinct coalesce(a.creative_group, a.id::text)) from public.ads a where a.brand_id = b.id)::int as ads,
           coalesce(b.website_domain, (select a.landing_domain from public.ads a where a.brand_id = b.id and a.landing_domain is not null limit 1)) as domain
    from public.brands b
    where b.status <> 'ignored' and b.merged_into is null
      and exists (select 1 from public.ads a where a.brand_id = b.id)
    order by (b.status = 'tracked') desc, b.ads_synced_at desc nulls last, b.page_likes desc nulls last
    limit 4`;
}

/** Live typeahead over the library: brands (name, aliases, domain), ad copy, keywords — optionally scoped by active niche or brand chips. */
export async function searchAll(raw: string, scope?: { niche?: string; brandId?: string }): Promise<SearchResults> {
  const q = raw.trim().slice(0, 80);
  const empty: SearchResults = { brands: [], ads: [], keywords: [], totalAds: 0 };
  if (q.length < 1) return empty;
  const sql = getSql();
  if (isUnavailable(sql)) return empty;
  const like = `%${q}%`;
  const parsed = brandSearchQuery(q);
  const domainLike = parsed.domain ? `%${parsed.domain}%` : null;
  const norm = normName(q);
  const scopeNiche = scope?.niche && CATEGORY_IDS.includes(scope.niche) ? scope.niche : null;
  const scopeBrand = scope?.brandId && /^[0-9a-f-]{36}$/i.test(scope.brandId) ? scope.brandId : null;
  const [brands, ads, keywords, total] = await Promise.all([
    sql<SearchBrand[]>`
      select b.id, b.name, ${sql.unsafe(LOGO("b"))} as logo, b.logo_url as logo_small, b.category, b.status::text as status,
             (select count(distinct coalesce(a.creative_group, a.id::text)) from public.ads a where a.brand_id = b.id)::int as ads,
             coalesce(b.website_domain, (select a.landing_domain from public.ads a where a.brand_id = b.id and a.landing_domain is not null limit 1)) as domain
      from public.brands b
      where b.status <> 'ignored' and b.merged_into is null and (
        b.name ilike ${like}
        or regexp_replace(lower(b.name), '[^a-z0-9]', '', 'g') like ${"%" + norm + "%"}
        or b.website_domain ilike ${like}
        or (${domainLike}::text is not null and b.website_domain ilike ${domainLike})
        or exists (select 1 from unnest(b.aliases) al where al ilike ${like})
        or exists (select 1 from public.ads a where a.brand_id = b.id and a.landing_domain ilike ${like})
      )
      order by
        (${scopeNiche}::text is not null and (b.category = ${scopeNiche} or ${scopeNiche} = any(b.categories))) desc,
        (lower(b.name) = lower(${q})) desc,
        (b.name ilike ${q + "%"}) desc,
        b.is_curated desc,
        b.page_likes desc nulls last
      limit 6`,
    sql<SearchAd[]>`
      select * from (
        select distinct on (coalesce(a.creative_group, a.id::text)) a.id, b.name as brand, a.headline, left(a.body_text, 160) as body, a.thumbnail_url,
               a.format::text as format, a.days_running,
               ts_rank(a.search_tsv, websearch_to_tsquery('simple', ${q})) + (case when a.headline ilike ${like} then 1 else 0 end) as score
        from public.ads a left join public.brands b on b.id = a.brand_id
        where coalesce(b.status::text, '') <> 'ignored'
          ${scopeNiche ? sql`and (b.category = ${scopeNiche} or ${scopeNiche} = any(b.categories))` : sql``}
          ${scopeBrand ? sql`and a.brand_id = ${scopeBrand}` : sql``}
          and (a.search_tsv @@ websearch_to_tsquery('simple', ${q}) or a.headline ilike ${like} or a.body_text ilike ${like})
        order by coalesce(a.creative_group, a.id::text), a.is_active desc
      ) x order by x.score desc, x.days_running desc nulls last limit 6`,
    sql<{ term: string }[]>`select distinct term from public.keywords where term ilike ${like} order by term limit 4`,
    sql<{ n: number }[]>`
      select count(distinct coalesce(a.creative_group, a.id::text))::int as n from public.ads a
      left join public.brands b on b.id = a.brand_id
      where coalesce(b.status::text, '') <> 'ignored'
        ${scopeNiche ? sql`and (b.category = ${scopeNiche} or ${scopeNiche} = any(b.categories))` : sql``}
        ${scopeBrand ? sql`and a.brand_id = ${scopeBrand}` : sql``}
        and (a.search_tsv @@ websearch_to_tsquery('simple', ${q}) or a.headline ilike ${like} or a.body_text ilike ${like})`,
  ]);
  return { brands, ads, keywords: keywords.map((k) => k.term), totalAds: total[0]?.n ?? 0 };
}

export interface MetaBrandResult {
  name: string;
  pages: MetaPage[];
  likes: number | null;
  verified: boolean;
  image: string | null;
  category: string | null;
  domain: string | null;
  ads_count: number | null;
  known_brand_id: string | null;
  known_brand_status: string | null;
}

/**
 * Finds brands on Meta by name or official website domain and reuses cached results.
 * Regional pages with the same name are grouped into one brand result.
 */
export async function searchMetaPages(raw: string): Promise<{ ok: true; brands: MetaBrandResult[]; cached: boolean } | { ok: false; error: string }> {
  const parsed = brandSearchQuery(raw);
  const q = parsed.text;
  if (q.length < 2) return { ok: false, error: "Type at least 2 characters" };
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  try {
    const { pages, cached } = await findPages(sql, q, { domain: parsed.domain });
    const groups = new Map<string, MetaPage[]>();
    for (const p of pages) groups.set(normName(p.name), [...(groups.get(normName(p.name)) ?? []), p]);
    const ids = pages.map((p) => p.page_id);
    const known = ids.length
      ? await sql<{ id: string; platform_page_id: string; merged_into: string | null; status: string }[]>`
          select b.id, b.platform_page_id, b.merged_into, coalesce(p.status::text, b.status::text) as status
          from public.brands b left join public.brands p on p.id = b.merged_into
          where b.platform = 'meta' and b.platform_page_id in ${sql(ids)}`
      : [];
    const targetDomain = parsed.domain ?? officialDomain(q);
    const queryName = normName(q);
    const normDomain = (d: string | null | undefined) => d?.trim().replace(/^www\./i, "").toLowerCase() || null;
    const ranked = [...groups.values()].map((list) => {
      const hasTargetDomain = (p: MetaPage) => !!targetDomain && normDomain(p.domain) === targetDomain;
      const top = [...list].sort(
        (a, b) =>
          Number(hasTargetDomain(b)) - Number(hasTargetDomain(a)) ||
          Number(b.verified) - Number(a.verified) ||
          (b.ads_count ?? 0) - (a.ads_count ?? 0) ||
          (b.likes ?? 0) - (a.likes ?? 0),
      )[0]!;
      const groupKnown = known.filter((x) => list.some((p) => p.page_id === x.platform_page_id));
      const k = groupKnown.find((x) => x.status === "tracked") ?? groupKnown.find((x) => x.platform_page_id === top.page_id) ?? groupKnown[0];
      const ownDomain = normDomain(top.domain) ?? normDomain(list.find((p) => p.domain)?.domain) ?? officialDomain(top.name);
      const topNorm = normName(top.name);
      const domain = ownDomain ?? (parsed.domain && (groups.size === 1 || topNorm === queryName || topNorm.includes(queryName)) ? parsed.domain : null);
      const ads_count = Math.max(0, ...list.map((p) => p.ads_count ?? 0)) || null;
      const brand: MetaBrandResult = {
        name: top.name,
        pages: list,
        likes: top.likes,
        verified: list.some((p) => p.verified),
        image: top.image,
        category: top.category,
        domain,
        ads_count,
        known_brand_id: k ? (k.merged_into ?? k.id) : null,
        known_brand_status: k ? k.status : null,
      };
      const relevance =
        (targetDomain && ownDomain === targetDomain) || topNorm === queryName
          ? 0
          : topNorm.startsWith(queryName)
            ? 1
            : topNorm.includes(queryName)
              ? 2
              : 3;
      return { brand, relevance };
    });
    ranked.sort(
      (a, b) =>
        a.relevance - b.relevance ||
        (b.brand.ads_count ?? 0) - (a.brand.ads_count ?? 0) ||
        Number(b.brand.verified) - Number(a.brand.verified) ||
        (b.brand.likes ?? 0) - (a.brand.likes ?? 0),
    );
    return { ok: true, brands: ranked.slice(0, 8).map((r) => r.brand), cached };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Maps a Facebook page category ("Apparel & Clothing", "Health/Beauty"…) to an Atria category. */
function categoryFromPage(cat: string | null): string | null {
  const c = (cat ?? "").toLowerCase();
  const rules: [RegExp, string][] = [
    [/shoe|footwear|sneaker/, "footwear"],
    [/cloth|apparel|fashion|sportswear|lingerie|swimwear/, "apparel"],
    [/supplement|vitamin|nutrition/, "supplements"],
    [/skin ?care|skin care/, "skincare"],
    [/cosmetic|make ?up|beauty/, "makeup"],
    [/hair/, "haircare"],
    [/fragrance|perfume/, "fragrance"],
    [/jewel|accessor|eyewear|watch|bags/, "accessories"],
    [/fitness|gym|sports equipment|exercise/, "fitness"],
    [/home|furniture|kitchen|bedding|household/, "home"],
    [/food|beverage|drink|grocery/, "food"],
    [/pet/, "pets"],
    [/electronic|computer|software|tech|mobile phone/, "tech"],
    [/health|wellness|medical/, "wellness"],
  ];
  return rules.find(([re]) => re.test(c))?.[1] ?? null;
}

/**
 * Adds a brand with ALL its regional pages, immediately pulls a fast first batch of real ads so the
 * brand page renders populated right away, and queues full background collection.
 */
export async function addBrandFromMeta(input: { pages: MetaPage[]; name: string; niche: string | null }): Promise<{ ok: true; brandId: string; initialAds: number } | { ok: false; error: string }> {
  const pages = input.pages.filter((p) => /^\d{3,25}$/.test(p.page_id)).slice(0, 12);
  if (!pages.length) return { ok: false, error: "No page selected" };
  const main = [...pages].sort(
    (a, b) =>
      Number(b.verified) - Number(a.verified) ||
      (b.ads_count ?? 0) - (a.ads_count ?? 0) ||
      (b.likes ?? 0) - (a.likes ?? 0),
  )[0]!;
  // The brand's own Facebook page category decides where it lives; the caller's guess is only a fallback.
  const niche = knownBrandCategory(input.name || main.name) ?? categoryFromPage(main.category) ?? (CATEGORY_IDS.includes(input.niche ?? "") ? input.niche : null);
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  const name = input.name.trim().slice(0, 80) || main.name;
  const domain = main.domain?.trim().replace(/^www\./i, "").toLowerCase() || officialDomain(name);
  const nameNorm = normName(name);
  const mainNorm = normName(main.name);
  const isMajor = CATEGORIES.some((cat) =>
    cat.brands.some((cb) => cb.tier === "major" && (normName(cb.name) === nameNorm || normName(cb.name) === mainNorm)),
  );
  const tier: "major" | "challenger" = isMajor ? "major" : "challenger";
  const [b] = await sql<{ id: string }[]>`
    insert into public.brands (platform, platform_page_id, name, logo_url, page_likes, page_category, quality, is_curated, status, tracked_at, category, aliases, website_domain, tier)
    values ('meta', ${main.page_id}, ${name}, ${main.image}, ${main.likes}, ${main.category}, 'brand', true, 'tracked', now(), ${niche}, ${[name]}, ${domain}, ${tier})
    on conflict (platform, platform_page_id) do update set
      name = excluded.name,
      logo_url = coalesce(excluded.logo_url, public.brands.logo_url),
      quality = 'brand',
      is_curated = true,
      status = 'tracked',
      merged_into = null,
      tracked_at = coalesce(public.brands.tracked_at, now()),
      category = coalesce(${niche}, public.brands.category),
      website_domain = coalesce(excluded.website_domain, public.brands.website_domain),
      tier = coalesce(excluded.tier, public.brands.tier)
    returning id`;
  await attachPages(sql, b!.id, pages.filter((p) => p.page_id !== main.page_id));

  // Immediate first batch so the brand page has real ads ready on first render.
  let initialAds = 0;
  try {
    const db = fromPostgresJs(sql);
    const fastOrder = ["contextdev", "adspo", "foreplay", "adyntel", "apish", "scrappa", "scrapebadger", "socialscrape", "tapline"];
    const fastProviders = FALLBACK_PROVIDERS
      .filter((p) => fastOrder.includes(p.id))
      .sort((a, b) => fastOrder.indexOf(a.id) - fastOrder.indexOf(b.id));
    const first = await fetchWithFallback(
      db,
      { pageId: main.page_id, limit: 36, domain, singlePage: true, brandName: name, deadline: Date.now() + 18_000 },
      { jobId: `add:${b!.id}`, providers: fastProviders },
    );
    if (first.ads.length) {
      const stored = await storeAtriaAds(db, first.ads, { pageId: main.page_id });
      const count = stored.inserted + stored.updated;
      if (count > 0) {
        initialAds = count;
        await sql`update public.brands set ads_synced_at = now() where id = ${b!.id}`;
        await refreshBrandMetrics(true);
      }
    }
  } catch {
    // Fast batch failure must never block creating and returning the brand.
  }

  // Queue full background collection + automatic Context.dev website/product enrichment in parallel.
  await syncBrand(b!.id);
  after(async () => {
    try {
      await collectBrandShowcase(b!.id);
    } catch {
      await enrichBrandWebsite(b!.id).catch(() => undefined);
    }
  });
  updateTag("brand-directory");
  updateTag("ad-library");
  updateTag("boards");
  revalidatePath("/discover");
  revalidatePath("/brands", "layout");
  revalidatePath("/tracking");
  revalidatePath("/boards");
  return { ok: true, brandId: b!.id, initialAds };
}

/** "Fetch all ads" for an existing brand: runs the first newest-ads burst immediately, then streams any remaining pages in the background. */
export async function syncBrand(brandId: string): Promise<{ ok: true; started: boolean; job: JobProgress } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(brandId)) return { ok: false, error: "Invalid brand" };
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  try {
    const previous = await readIngestion(sql, "brand", brandId);
    let job = await beginIngestion(sql, "brand", brandId, 100, {}, undefined, "full");
    const key = jobKey("brand", brandId);

    const hasFullLocalProviders = Boolean(
      process.env.CONTEXT_DEV_API_KEY ||
        process.env.CONTEXT_DEV_API_KEY_2 ||
        process.env.FOREPLAY_API_KEY ||
        process.env.APISH_API_KEY,
    );
    if (hasFullLocalProviders) {
      // Run fast newest-first steps immediately (bounded to 12s) so API.SH/Foreplay/Metapi return newest ads right away!
      const startedAt = Date.now();
      try {
        while (job.state === "running" && Date.now() - startedAt < 12_000) {
          const ran = await runIngestionStep(key);
          if (!ran) break;
          const latest = progress(await readIngestion(sql, "brand", brandId));
          if (latest) job = latest;
          if (job.state !== "running") break;
        }
      } catch (err) {
        console.error("syncBrand immediate", brandId, err instanceof Error ? err.message : String(err));
      }
    }

    if (job.state === "running") {
      after(async () => {
        if (!hasFullLocalProviders && process.env.CRON_SECRET) {
          await wakeCollection(fromPostgresJs(sql), { ingestionKey: key }).catch(() => undefined);
        }
        try {
          await runIngestionQueue(55_000, key);
        } catch (err) {
          console.error("syncBrand after", brandId, err instanceof Error ? err.message : String(err));
        }
      });
    } else {
      await refreshBrandMetrics(true).catch(() => undefined);
    }

    return { ok: true, started: previous?.state !== "running", job };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not start fetching ads" };
  }
}

/** Progress is shared by every deployment instance and survives restarts. */
export async function syncStatus(brandId: string): Promise<JobProgress | null> {
  const sql = getSql();
  if (isUnavailable(sql)) return null;
  return progress(await readIngestion(sql, "brand", brandId));
}

/** Pages of the same name, used to auto-attach regional pages when adding from search. */
export async function regionalPages(name: string): Promise<MetaPage[]> {
  const sql = getSql();
  if (isUnavailable(sql)) return [];
  const { pages } = await findPages(sql, name);
  return sameBrandPages(pages, name);
}
