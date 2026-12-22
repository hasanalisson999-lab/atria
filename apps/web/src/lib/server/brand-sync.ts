import "server-only";
import { adspoBalance, storeAtriaAds, FALLBACK_PROVIDERS, TIKTOK_SOURCE, fetchJson, fetchTikTokAds, fetchWithFallback, normName } from "@signal/shared";
import { fromPostgresJs, upsertAds, type Sql } from "@signal/shared/db";
import { dedupeCreatives } from "@signal/shared/media";
import { decodeIndexedArrays, sociaVaultBalance } from "../../../../../packages/shared/src/sources/sociavault";
import { scrapeBadgerBalance } from "../../../../../packages/shared/src/sources/scrapebadger";
import { officialDomain } from "../official-brand-domain";

export interface MetaPage {
  page_id: string;
  name: string;
  category: string | null;
  image: string | null;
  likes: number | null;
  verified: boolean;
  ig_username: string | null;
  ig_followers: number | null;
  domain?: string | null;
  ads_count?: number | null;
}

const CATEGORY_SUFFIX_RE = /\s+(running|footwear|shoes|apparel|clothing|skincare|beauty|cosmetics|supplements|fragrance|haircare|fitness|brand|official)$/i;

function normalizeDomain(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();
  return cleaned || null;
}

/**
 * Look up advertiser pages. Cache matches for 30 days and confirmed misses for two minutes.
 */
export async function findPages(sql: Sql, rawQ: string, opts: { fastOnly?: boolean; domain?: string | null } = {}): Promise<{ pages: MetaPage[]; source: string; cached: boolean }> {
  const q = rawQ.trim().toLowerCase().slice(0, 80);
  const explicitDomain = normalizeDomain(opts.domain);
  const key = explicitDomain ? `pages:${q}:${explicitDomain}` : `pages:${q}`;
  const [hit] = await sql<{ result: MetaPage[]; provider: string }[]>`select result, provider from public.search_cache where key = ${key}
    and created_at > now() - case when result = '[]'::jsonb then interval '2 minutes' else interval '30 days' end`;
  if (hit) return { pages: hit.result, source: hit.provider, cached: true };
  if (opts.fastOnly) {
    const [empty] = await sql<{ result: MetaPage[]; provider: string }[]>`select result,provider from public.search_cache
      where key=${`pages:fast:${q}`} and created_at>now()-interval '2 minutes'`;
    if (empty) return { pages: empty.result, source: empty.provider, cached: true };
  }

  let pages: MetaPage[] = [];
  let source = "none";
  const usedOf = async (provider: string) => {
    const [row] = await sql<{ used: number }[]>`select coalesce(sum(units), 0)::int as used from public.cost_ledger where provider = ${provider}`;
    return row?.used ?? 0;
  };
  const toPage = (p: Record<string, unknown>): MetaPage => ({
    page_id: String(p.page_id ?? p.pageId),
    name: String(p.name ?? p.page_name ?? ""),
    category: (p.category as string) ?? null,
    image: ((p.image_uri ?? p.imageUrl) as string) ?? null,
    likes: typeof p.likes === "number" ? p.likes : null,
    verified: /^VERIFIED|BLUE/.test(String(p.verification ?? "")),
    ig_username: ((p.ig_username ?? (p.instagram as { username?: string } | undefined)?.username) as string) ?? null,
    ig_followers: typeof p.ig_followers === "number" ? p.ig_followers : ((p.instagram as { followers?: number } | undefined)?.followers ?? null),
    domain: normalizeDomain(p.domain),
    ads_count: typeof p.ads_count === "number"
      ? p.ads_count
      : typeof p.ads === "number"
        ? p.ads
        : (Number(p.ads) > 0 ? Number(p.ads) : null),
  });

  const knownDomain = explicitDomain ?? officialDomain(q);
  const queryNorm = normName(q);

  const adspoKey = process.env.ADSPO_API_KEY;
  if (adspoKey) {
    try {
      const balance = await adspoBalance(adspoKey);
      if (balance > 0) {
        const queryAdspo = async (term: string): Promise<MetaPage[]> => {
          const result = await fetchJson<{ brands?: Record<string, unknown>[] }>(
            `https://api.adspo.co/v1/brands/search?${new URLSearchParams({ q: term })}`,
            { headers: { "x-api-key": adspoKey }, timeoutMs: 10_000 },
          );
          await sql`insert into public.cost_ledger(provider,operation,units,usd,meta) values ('adspo','page-search',1,0,${JSON.stringify({ q: term })}::text::jsonb)`;
          return (result.brands ?? []).map((b) =>
            toPage({
              ...b,
              page_id: b.brand_id,
              likes: Number(b.facebook_likes ?? 0),
              verification: b.verified ? "VERIFIED" : "",
              domain: typeof b.domain === "string" ? b.domain.replace(/^www\./, "").toLowerCase() : null,
              ads_count: typeof b.ads === "number" ? b.ads : (Number(b.ads) > 0 ? Number(b.ads) : null),
            }),
          );
        };
        pages = await queryAdspo(q);
        source = "adspo";
        if (!pages.length && balance > 1) {
          let altQ: string | null = null;
          const stripped = q.replace(CATEGORY_SUFFIX_RE, "").trim();
          if (stripped !== q && stripped.length >= 2) {
            altQ = stripped;
          } else if (knownDomain) {
            const stem = knownDomain.split(".")[0] ?? "";
            if (knownDomain !== q) altQ = knownDomain;
            else if (stem.length >= 2 && stem !== q) altQ = stem;
          }
          if (altQ) {
            pages = await queryAdspo(altQ);
          }
        }
      }
    } catch { /* An unavailable account cannot prevent another source from answering. */ }
  }

  // Discovery's local response has already been sent. Each lookup is bounded to the fast API,
  // rather than walking slow browser/supplier fallbacks before collecting this advertiser.
  if (opts.fastOnly) {
    if (pages.length) {
      await sql`insert into public.search_cache(key,provider,result) values (${key},${source},${JSON.stringify(pages)}::text::jsonb)
        on conflict(key) do update set result=excluded.result,provider=excluded.provider,created_at=now()`;
      return { pages, source, cached: false };
    }
    await sql`insert into public.search_cache(key,provider,result) values (${`pages:fast:${q}`},${source},'[]'::jsonb)
      on conflict(key) do update set result=excluded.result,provider=excluded.provider,created_at=now()`;
    return { pages: [], source, cached: false };
  }

  // Adyntel domain-lookup fallback: finds brands Adspo misses (e.g. Mount to Coast, On Running).
  const hasStrongMatch = pages.some((p) => {
    const pDomain = normalizeDomain(p.domain);
    return (knownDomain !== null && pDomain === knownDomain) || normName(p.name) === queryNorm;
  });
  const needsAdyntel = pages.length === 0 || (knownDomain !== null && !hasStrongMatch);
  if (needsAdyntel && process.env.ADYNTEL_API_KEY && process.env.ADYNTEL_EMAIL && (await usedOf("adyntel")) < 48) {
    const candidateDomain = knownDomain ?? (queryNorm.length >= 3 ? `${queryNorm}.com` : null);
    if (candidateDomain) {
      try {
        const res = await fetch("https://api.adyntel.com/facebook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: process.env.ADYNTEL_API_KEY,
            email: process.env.ADYNTEL_EMAIL,
            company_domain: candidateDomain,
          }),
          signal: AbortSignal.timeout(12_000),
        });
        if (res.ok && res.status !== 204) {
          await sql`insert into public.cost_ledger(provider,operation,units,usd,meta) values ('adyntel','page-search',1,0,${JSON.stringify({ q, domain: candidateDomain })}::text::jsonb)`;
          const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
          if (body && typeof body === "object") {
            const flatAds: Record<string, unknown>[] = [];
            const collectAds = (val: unknown, depth = 0) => {
              if (depth > 3 || val == null) return;
              if (Array.isArray(val)) {
                for (const item of val) collectAds(item, depth + 1);
              } else if (typeof val === "object") {
                flatAds.push(val as Record<string, unknown>);
              }
            };
            collectAds(body.results);
            const firstAd = flatAds.find((a) => a.snapshot && typeof a.snapshot === "object") ?? flatAds[0];
            const snapshot = firstAd && typeof firstAd.snapshot === "object" && firstAd.snapshot !== null
              ? (firstAd.snapshot as Record<string, unknown>)
              : null;
            const rawPageId = body.page_id ?? firstAd?.page_id ?? snapshot?.page_id ?? flatAds.find((a) => a.page_id != null)?.page_id;
            const pageId = rawPageId != null ? String(rawPageId).trim() : "";
            if (/^\d+$/.test(pageId)) {
              const titleCased = rawQ
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(" ");
              const existing = pages.find((p) => p.page_id === pageId);
              const rawName = (typeof snapshot?.page_name === "string" && snapshot.page_name.trim())
                || (typeof firstAd?.page_name === "string" && firstAd.page_name.trim())
                || existing?.name
                || titleCased
                || candidateDomain;
              const pageImage = typeof snapshot?.page_profile_picture_url === "string"
                ? snapshot.page_profile_picture_url
                : (existing?.image ?? null);
              const pageCategories = Array.isArray(snapshot?.page_categories) ? snapshot.page_categories : [];
              const pageCategory = typeof pageCategories[0] === "string"
                ? pageCategories[0]
                : (existing?.category ?? null);
              const pageLikes = typeof snapshot?.page_like_count === "number"
                ? snapshot.page_like_count
                : (typeof snapshot?.page_like_count === "string" && /^\d+$/.test(snapshot.page_like_count)
                  ? Number(snapshot.page_like_count)
                  : (existing?.likes ?? null));
              const adsCount = typeof body.number_of_ads === "number"
                ? body.number_of_ads
                : (Number(body.number_of_ads) > 0 ? Number(body.number_of_ads) : (existing?.ads_count ?? null));
              const adyntelPage: MetaPage = {
                page_id: pageId,
                name: rawName,
                category: pageCategory,
                image: pageImage,
                likes: pageLikes,
                verified: existing?.verified ?? false,
                ig_username: existing?.ig_username ?? null,
                ig_followers: existing?.ig_followers ?? null,
                domain: candidateDomain,
                ads_count: adsCount,
              };
              pages = [adyntelPage, ...pages.filter((p) => p.page_id !== pageId)];
              source = pages.length === 1 ? "adyntel" : source;
            }
          }
        }
      } catch { /* Adyntel unavailable; continue to remaining fallbacks. */ }
    }
  }

  if (pages.length) {
    await sql`insert into public.search_cache(key,provider,result) values (${key},${source},${JSON.stringify(pages)}::text::jsonb) on conflict(key) do update set result=excluded.result,provider=excluded.provider,created_at=now()`;
    return { pages, source, cached: false };
  }

  // 1. Social Fetch company search: ~1 second, 1 credit.
  const sfKey = process.env.SOCIALFETCH_API_KEY;
  if (!pages.length && sfKey && (await usedOf("socialfetch")) < 97) {
    const res = await fetch(`https://api.socialfetch.dev/v1/facebook/ad-library/companies/search?${new URLSearchParams({ query: q })}`, {
      headers: { "x-api-key": sfKey },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (res) {
      const j = res.ok ? ((await res.json().catch(() => null)) as { data?: { companies?: Record<string, unknown>[] }; meta?: { creditsCharged?: number } } | null) : null;
      await sql`insert into public.cost_ledger (provider, operation, units, usd, meta) values ('socialfetch', 'page-search', ${j?.meta?.creditsCharged ?? 1}, 0, ${JSON.stringify({ free_tier: true, q })}::text::jsonb)`;
      pages = (j?.data?.companies ?? []).filter((c) => c.platform !== "instagram" && !c.pageDeleted).map(toPage);
      if (pages.length) source = "socialfetch";
    }
  }
  // 2. SearchAPI page search.
  const searchApiKey = process.env.SEARCHAPI_API_KEY;
  if (!pages.length && searchApiKey && (await usedOf("searchapi")) < 95) {
    const res = await fetch(`https://www.searchapi.io/api/v1/search?${new URLSearchParams({ engine: "meta_ad_library_page_search", q })}`, {
      headers: { Authorization: `Bearer ${searchApiKey}` },
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    await sql`insert into public.cost_ledger (provider, operation, units, usd, meta) values ('searchapi', 'page-search', 1, 0, ${JSON.stringify({ free_tier: true, q })}::text::jsonb)`;
    if (res?.ok) {
      const j = (await res.json()) as { page_results?: Record<string, unknown>[] };
      pages = (j.page_results ?? []).map(toPage);
      source = "searchapi";
    }
  }
  // 3. ScrapeCreators company search.
  if (!pages.length && process.env.SCRAPECREATORS_API_KEY && (await usedOf("scrapecreators")) < 95) {
    const res = await fetch(`https://api.scrapecreators.com/v1/facebook/adLibrary/search/companies?${new URLSearchParams({ query: q })}`, {
      headers: { "x-api-key": process.env.SCRAPECREATORS_API_KEY },
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    await sql`insert into public.cost_ledger (provider, operation, units, usd, meta) values ('scrapecreators', 'page-search', 1, 0, ${JSON.stringify({ free_tier: true, q })}::text::jsonb)`;
    if (res?.ok) {
      const j = (await res.json()) as { searchResults?: Record<string, unknown>[] };
      pages = (j.searchResults ?? []).map(toPage);
      source = "scrapecreators";
    }
  }
  if (!pages.length) {
    const extraSources = [
      { id: "sociavault", key: process.env.SOCIAVAULT_API_KEY, limit: 50, cost: 1, balance: sociaVaultBalance, url: `https://api.sociavault.com/v1/scrape/facebook-ad-library/search-companies?${new URLSearchParams({ query: q })}` },
      { id: "scrapebadger", key: process.env.SCRAPEBADGER_API_KEY, limit: 1000, cost: 10, balance: scrapeBadgerBalance, url: `https://scrapebadger.com/v1/facebook/ads/pages/search?${new URLSearchParams({ query: q, country: "US" })}` },
    ];
    for (const provider of extraSources) {
      if (pages.length) break;
      if (!provider.key || await usedOf(provider.id) + provider.cost > provider.limit) continue;
      try {
        if (await provider.balance(provider.key) < provider.cost) continue;
        const res = await fetch(provider.url, { headers: { "X-API-Key": provider.key }, signal: AbortSignal.timeout(20_000) });
        if (!res.ok) continue;
        const body = await res.json() as { pages?: unknown; data?: { searchResults?: unknown } };
        await sql`insert into public.cost_ledger (provider, operation, units, usd, meta) values (${provider.id}, 'page-search', ${provider.cost}, 0, ${JSON.stringify({ free_tier: true, q })}::text::jsonb)`;
        const rows = decodeIndexedArrays(body.pages ?? body.data?.searchResults);
        if (Array.isArray(rows)) pages = rows.filter((p) => p && typeof p === "object" && !p.page_is_deleted && p.entity_type !== "PERSON_PROFILE").map(toPage).filter((p) => /^\d+$/.test(p.page_id));
        if (pages.length) source = provider.id;
      } catch { /* Try the next independent source. */ }
    }
  }
  if (!pages.length) {
    // 4. Advertisers of ads matching the name, fast providers only (seconds, not minutes).
    const order = ["apish", "scrappa", "scrapebadger", "socialscrape", "tapline", "metapi", "serpapi"];
    const fast = FALLBACK_PROVIDERS.filter((p) => order.includes(p.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const chain = await fetchWithFallback(fromPostgresJs(sql), { q, limit: 30, singlePage: true }, { jobId: "page-search", providers: fast.filter((p) => p.paginated) });
    const byPage = new Map<string, MetaPage>();
    for (const ad of chain.ads) {
      if (!ad.brand) continue;
      byPage.set(ad.brand.platformPageId, {
        page_id: ad.brand.platformPageId,
        name: ad.brand.name,
        category: ad.brand.category ?? null,
        image: ad.brand.logoUrl ?? null,
        likes: ad.brand.likes ?? null,
        verified: false,
        ig_username: null,
        ig_followers: null,
      });
    }
    pages = [...byPage.values()];
    source = chain.provider ?? source;
  }
  if (pages.length || source !== "none") {
    await sql`insert into public.search_cache (key, provider, result) values (${key}, ${source}, ${JSON.stringify(pages)}::text::jsonb)
              on conflict (key) do update set result = excluded.result, provider = excluded.provider, created_at = now()`;
  }
  return { pages, source, cached: false };
}

/** Pages of the same brand: exact (normalized) name match, e.g. all "Mizuno" regional pages. */
export function sameBrandPages(pages: MetaPage[], name: string): MetaPage[] {
  const n = normName(name);
  return pages.filter((p) => normName(p.name) === n);
}

/** Registers directory relationships while preserving each ad's original advertiser. */
export async function attachPages(sql: Sql, mainId: string, pages: MetaPage[]): Promise<void> {
  for (const p of pages) {
    await sql`
      insert into public.brands (platform, platform_page_id, name, logo_url, page_likes, page_category, quality, merged_into, is_curated)
      values ('meta', ${p.page_id}, ${p.name}, ${p.image}, ${p.likes}, ${p.category}, 'brand', ${mainId}, true)
      on conflict (platform, platform_page_id) do update set merged_into = case when public.brands.id = ${mainId} then null else ${mainId}::uuid end`;
  }
}

/** The brand's website: its known domain, or the most common landing domain of its ads (trackers ignored). */
export async function brandDomain(sql: Sql, brandId: string): Promise<string | null> {
  const [r] = await sql<{ name: string; d: string | null }[]>`
    select b.name, coalesce(b.website_domain, (
      select a.landing_domain from public.ads a
      where a.brand_id = b.id and a.landing_domain is not null
        and a.landing_domain !~ '(doubleclick|facebook|fb\.|instagram|bit\.ly|apple\.com|google|amazon|app\.link|onelink|linktr|shopify|tiktok|youtube|criteo|attn\.tv)'
      group by 1 order by count(*) desc limit 1)) as d
    from public.brands b where b.id = ${brandId}`;
  return r?.d ?? (r?.name ? officialDomain(r.name) : null);
}

export interface SyncResult {
  ads: number;
  newAds: number;
  pages: number;
  providers: string[];
  tried: string[];
}

export interface SyncProgress {
  state: "running" | "done" | "error";
  pagesDone: number;
  pagesTotal: number;
  ads: number;
  newAds: number;
  providers: string[];
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

/** In-process registry of running/finished brand syncs (polled by the UI). */
const g = globalThis as unknown as { __atriaSyncs?: Map<string, SyncProgress> };
export const syncRegistry: Map<string, SyncProgress> = (g.__atriaSyncs ??= new Map());

/**
 * Pulls every public active ad for a brand (all its pages) through the free fallback chain, then
 * collapses duplicates for that brand only. Pages are fetched in parallel; a brand synced in the last
 * two weeks gets a lighter refresh (new ads surface first), so repeat fetches are quick.
 */
export async function syncBrandAds(sql: Sql, brandId: string, opts: { limitPerPage?: number; onProgress?: (p: Partial<SyncProgress>) => void } = {}): Promise<SyncResult> {
  const db = fromPostgresJs(sql);
  const [meta] = await sql<{ recent: boolean; name: string }[]>`select (ads_synced_at > now() - interval '14 days') as recent, name from public.brands where id = ${brandId}`;
  const full = opts.limitPerPage ?? (meta?.recent ? 120 : 200);
  // Collect the exact advertiser; directory merges are navigation metadata, not source identity.
  const pages = await sql<{ platform_page_id: string; main: boolean }[]>`
    select platform_page_id, (id = ${brandId}) as main from public.brands
    where platform = 'meta' and id = ${brandId}
    order by (id = ${brandId}) desc, page_likes desc nulls last limit 5`;
  const domain = await brandDomain(sql, brandId);
  let total = 0;
  let inserted = 0;
  let done = 0;
  const providers = new Set<string>();
  const tried: string[] = [];
  opts.onProgress?.({ pagesTotal: pages.length });

  const store = async (ads: Awaited<ReturnType<typeof fetchWithFallback>>["ads"]) => {
    const r = await storeAtriaAds(db, ads);
    return r;
  };

  // Instant first batch from the fastest active sources on every fetch, while the full pull runs alongside.
  const main = pages.find((p) => p.main);
  const QUICK = domain
    ? ["adspo", "adyntel", "foreplay", "apish", "scrappa", "scrapebadger"]
    : ["adspo", "foreplay", "apish", "scrappa", "scrapebadger"];
  const quick = main
    ? (async () => {
        const fast = FALLBACK_PROVIDERS.filter((x) => QUICK.includes(x.id)).sort((x, y) => QUICK.indexOf(x.id) - QUICK.indexOf(y.id));
        const first = await fetchWithFallback(db, { pageId: main.platform_page_id, brandName: meta?.name, limit: 30, domain }, { jobId: `sync:${brandId}`, providers: fast }).catch(() => null);
        if (!first?.ads.length) return;
        providers.add(first.provider ?? "?");
        const r = await store(first.ads);
        total += first.ads.length;
        inserted += r.inserted;
        opts.onProgress?.({ ads: total, newAds: inserted, providers: [...providers] });
      })()
    : Promise.resolve();

  const queue = [...pages];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      // Regional pages mostly repeat the main page's creatives, so they get a lower cap.
      const limit = p.main ? full : Math.min(meta?.recent ? 40 : 80, full);
      const chain = await fetchWithFallback(db, { pageId: p.platform_page_id, brandName: meta?.name, limit, domain: p.main ? domain : null }, { jobId: `sync:${brandId}` });
      tried.push(...chain.tried.map((t) => `${t.provider}: ${t.outcome}`));
      if (chain.ads.length) {
        providers.add(chain.provider ?? "?");
        const r = await store(chain.ads);
        total += chain.ads.length;
        inserted += r.inserted;
      }
      done++;
      opts.onProgress?.({ pagesDone: done, ads: total, newAds: inserted, providers: [...providers] });
    }
  };
  // TikTok runs alongside the Facebook/Instagram pages.
  const tiktok = (async () => {
    const [b] = await sql<{ name: string }[]>`select name from public.brands where id = ${brandId}`;
    if (!b) return;
    const r = await fetchTikTokAds(db, b.name, { limit: meta?.recent ? 12 : 36 }).catch(() => null);
    if (!r?.ads.length) return;
    const up = await upsertAds(db, r.ads);
    await sql`update public.ads set brand_id = ${brandId} where source = ${TIKTOK_SOURCE} and source_ad_id = any(${r.ads.map((a) => a.sourceAdId)})`;
    total += r.ads.length;
    inserted += up.inserted;
    providers.add(`tiktok:${r.provider}`);
    opts.onProgress?.({ ads: total, newAds: inserted, providers: [...providers] });
  })();
  await Promise.all([...Array.from({ length: Math.min(4, pages.length || 1) }, worker), tiktok, quick]);

  await sql`update public.brands set ads_synced_at = now() where id = ${brandId}`;
  await dedupeCreatives(db, { concurrency: 8, brandId }).catch(() => undefined);
  return { ads: total, newAds: inserted, pages: pages.length, providers: [...providers], tried };
}

const g2 = globalThis as unknown as { __atriaFreshRunning?: boolean };

/**
 * Keeps the library fresh in the background: pulls the newest ads for a few brands that haven't been
 * refreshed in 6 hours, through Adspo (~1s, generous free allowance). Tracked competitors go
 * first, then the given category. Called after a page responds, so it never slows anything down.
 */
export async function refreshStale(sql: Sql, opts: { category?: string | null; max?: number } = {}): Promise<number> {
  if (g2.__atriaFreshRunning) return 0;
  g2.__atriaFreshRunning = true;
  try {
    const db = fromPostgresJs(sql);
    const stale = await sql<{ id: string; pid: string }[]>`
      select b.id, b.platform_page_id as pid from public.brands b
      where b.merged_into is null and b.platform = 'meta' and b.status <> 'ignored' and b.quality = 'brand'
        and (${opts.category ?? null}::text is null or b.category = ${opts.category ?? null} or ${opts.category ?? null} = any(b.categories))
        and not exists (select 1 from public.search_cache c where c.key = 'fresh:' || b.id::text and c.created_at > now() - interval '6 hours')
      order by (b.status = 'tracked') desc, b.ads_synced_at asc nulls first
      limit ${opts.max ?? 4}`;
    const fast = FALLBACK_PROVIDERS.filter((x) => ["adspo", "foreplay", "scrapebadger"].includes(x.id));
    let added = 0;
    for (const b of stale) {
        const claimed = await sql`insert into public.search_cache (key, provider, result) values (${`fresh:${b.id}`}, 'fresh', '{}'::jsonb)
                  on conflict (key) do update set created_at = now()
                  where public.search_cache.created_at < now() - interval '6 hours' returning key`;
        if (!claimed.length) continue;
        const r = await fetchWithFallback(db, { pageId: b.pid, limit: 24 }, { jobId: `fresh:${b.id}`, providers: fast }).catch(() => null);
        if (!r?.ads.length) continue;
        // A provider's first page can contain older creatives that have never been collected.
        const up = await storeAtriaAds(db, r.ads.filter((ad) => ad.brand?.platformPageId === b.pid), { pageId: b.pid });
        await sql`update public.brands set ads_synced_at = now() where id = ${b.id}`;
        if (up.inserted) await dedupeCreatives(db, { concurrency: 6, brandId: b.id, limit: 6 }).catch(() => undefined);
        added += up.inserted;
    }
    return added;
  } finally {
    g2.__atriaFreshRunning = false;
  }
}
