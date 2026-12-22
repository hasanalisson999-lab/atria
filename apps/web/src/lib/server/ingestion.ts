import "server-only";
import { revalidateTag } from "next/cache";
import { randomUUID } from "node:crypto";
import { approvedAdvertiserIds, approvedProductAd, categoryById, collectionKey, collectionScope, fetchTikTokLibraryPage, promoteSavedCategoryBrands, resumeCreativePages, FALLBACK_PROVIDERS, FAST_PROVIDERS, PRIMARY_PROVIDERS, TIKTOK_SOURCE, fetchWithFallback, normalizeAdLibraryItem, normName, storeAtriaAds, type CatalogBrand, type CollectionScope, type NormalizedAd } from "@signal/shared";
import { claimJob, fromPostgresJs, readJob, saveJob, startJob, upsertAds, type DurableJob, type Sql } from "@signal/shared/db";
import { getBrandAdCounts } from "./ads";
import { brandDomain, findPages, type MetaPage } from "./brand-sync";
import { refreshBrandMetrics } from "./brand-metrics";
import { getBackgroundSql, isUnavailable } from "./db";
import { officialDomain } from "../official-brand-domain";

interface SourceCursor { pageId?: string; cursor?: string | null; provider?: string; cursors?: string[]; exhaustedProviders?: string[]; done?: boolean; checkedAt?: number; retryAt?: number; fastChecked?: boolean; nativeSource?: Pick<SourceCursor, "provider" | "cursor" | "cursors"> }
interface Page extends SourceCursor { id: string; fastSource?: SourceCursor; nativeRetryAt?: number }
class AdSourceUnavailable extends Error {
  constructor(message: string, readonly transient: boolean, readonly cooldown = false) { super(message); }
}
export interface IngestionJob extends DurableJob {
  kind: "brand" | "category" | "creatives";
  resource: string;
  country?: string;
  brandId?: string;
  total: number;
  done: number;
  added: string[];
  foundBrands?: { id: string; name: string }[];
  fullCollection?: boolean;
  newestPageOnly?: boolean;
  tiktok?: { cursor?: string | null; provider?: string; pages: number; ads: number; done?: boolean; unavailable?: boolean; failures?: number };
  deadlineAt?: number;
  skipped: string[];
  ads: number;
  newAds: number;
  metaAds?: number;
  tiktokAds?: number;
  initialBrandTotal?: number;
  brandTotal?: number;
  brandMetaTotal?: number;
  brandTiktokTotal?: number;
  stepsDone?: number;
  stepsTotal?: number;
  pagesTotal: number;
  pagesDone: number;
  providers: string[];
  message?: string;
  retryAt?: number;
  retries?: number;
  perAdvertiserRetry?: boolean;
  work: SourceCursor & { savedChecked?: boolean; savedCatalogKey?: string; brandQueries?: CatalogBrand[]; brandMarkets?: string[]; brandSearch?: number; pendingProvider?: string; noNewBrandPages?: number; skippedProviders?: string[]; searches?: Record<string, SourceCursor>; pages: Page[]; nativeSources?: Record<string, SourceCursor>; completedPages?: string[]; candidatePages?: MetaPage[]; catalog: CatalogBrand[]; lookup: boolean; search: number; pending: NormalizedAd[]; seenIds?: string[]; metaSteps?: number; emptyMetaPages?: number };
}
export type JobProgress = Omit<IngestionJob, "work" | "leaseOwner" | "leaseUntil">;
export type IngestionScope = CollectionScope;
export const ingestionScope = collectionScope;
export const jobKey = collectionKey;
const checkpointKey = (job: Pick<IngestionJob, "kind" | "resource" | "country" | "brandId">) => jobKey(job.kind, job.resource, job).replace(/^ingest:/, "discovery:");
export const progress = (job: IngestionJob | null): JobProgress | null => {
  if (!job) return null;
  const { work: _work, leaseOwner: _owner, leaseUntil: _until, ...value } = job;
  void _work; void _owner; void _until;
  if (value.state === "running" && value.deadlineAt && value.deadlineAt <= Date.now()) {
    return { ...value, state: "done", finishedAt: value.deadlineAt, message: value.added.length || value.newAds
      ? "Saved results from this search." : "No new verified matches within this search window." };
  }
  return value;
};
export async function readIngestion(sql: Sql, kind: IngestionJob["kind"], resource: string, scope: IngestionScope = {}) {
  return readJob<IngestionJob>(fromPostgresJs(sql), jobKey(kind, resource, scope));
}

const catalogKey = (resource: string) => categoryById(resource)?.brands.map(b => normName(b.name)).join(",");
async function addSavedBrands(sql: Sql, job: IngestionJob) {
  if (job.work.savedChecked && job.work.savedCatalogKey === catalogKey(job.resource)) return;
  if (job.work.savedChecked) { job.work.brandQueries = undefined; job.work.brandMarkets = undefined; job.work.brandSearch = 0; }
  const added = await promoteSavedCategoryBrands(fromPostgresJs(sql), job.resource, job.country ?? "ALL", job.total - job.added.length);
  if (added.length) (job.foundBrands ??= []).push(...added);
  job.added.push(...added.map(brand => brand.name));
  job.done = job.added.length;
  job.work.savedChecked = true;
  job.work.savedCatalogKey = catalogKey(job.resource);
  if (job.added.length) {
    revalidateTag("ad-library", { expire: 0 });
    job.message = `Added ${job.added.length.toLocaleString()} verified saved brands. Finding more in the background.`;
  }
  // The old heuristic permanently disabled the fastest provider. Named searches have their own
  // checkpoints, so removing that flag never hands another provider an incompatible cursor.
  if (job.work.skippedProviders?.includes("adspo")) {
    job.work.skippedProviders = job.work.skippedProviders.filter(p => p !== "adspo");
    job.retryAt = undefined;
  }
  if (job.added.length >= job.total) {
    job.state = "done"; job.finishedAt = Date.now();
    job.message = `Added ${job.added.length.toLocaleString()} verified brands.`;
  }
}

/** The response includes local results; supplier work starts only after it is sent. */
async function immediateProgress(sql: Sql, key: string, value: IngestionJob): Promise<JobProgress> {
  if (value.kind !== "category" || value.work.savedChecked && value.work.savedCatalogKey === catalogKey(value.resource)) return progress(value)!;
  const db = fromPostgresJs(sql);
  const job = await claimJob<IngestionJob>(db, key);
  if (!job) return progress((await readJob<IngestionJob>(db, key)) ?? value)!;
  try { await addSavedBrands(sql, job); }
  finally { await saveJob(db, key, job); }
  return progress((await readJob<IngestionJob>(db, key)) ?? job)!;
}

const MEGA_BRAND_AD_CAP = 300;

export async function beginIngestion(sql: Sql, kind: IngestionJob["kind"], resource: string, target = 100, inputScope: IngestionScope = {}, deadlineAt?: number, brandMode?: "full" | "latest"): Promise<JobProgress> {
  const fullCollection = brandMode === "full";
  if (kind === "brand" && !/^[0-9a-f-]{36}$/i.test(resource)) throw new Error("Invalid brand");
  if (kind !== "brand" && !categoryById(resource)) throw new Error("Unknown category");
  if (!Number.isSafeInteger(target) || target < 1) throw new Error("Enter a positive whole number of brands");
  const db = fromPostgresJs(sql);
  const scope = ingestionScope(inputScope);
  const key = jobKey(kind, resource, scope);
  let previous = await readJob<IngestionJob>(db, key);
  if (deadlineAt && previous?.state === "running") {
    if (previous.deadlineAt && previous.deadlineAt <= Date.now()) {
      await db.query(`update public.app_settings set value=value || jsonb_build_object('state','done','finishedAt',$2::bigint)
        where key=$1 and value->>'id'=$3 and value->>'state'='running'
          and coalesce((value->>'leaseUntil')::timestamptz,'-infinity') < now()`, [key, previous.deadlineAt, previous.id]);
    } else if (!previous.deadlineAt) {
      await db.query(`update public.app_settings set value=value || jsonb_build_object('deadlineAt',$2::bigint)
        where key=$1 and value->>'id'=$3 and value->>'state'='running'
          and coalesce((value->>'leaseUntil')::timestamptz,'-infinity') < now()`, [key, deadlineAt, previous.id]);
    }
    previous = await readJob<IngestionJob>(db, key);
  }
  const isStaleBrandJob = kind === "brand" && previous?.state === "running" && Date.now() - (previous.startedAt ?? 0) > 90_000;
  if (previous?.state === "running" && !isStaleBrandJob) {
    if (fullCollection && !previous.fullCollection) {
      await db.query("update public.app_settings set value=jsonb_set(value,'{fullCollection}','true'::jsonb) where key=$1 and value->>'id'=$2", [key, previous.id]);
      previous.fullCollection = true;
    }
    if (kind !== "brand" && target > previous.total) {
      const [updated] = await sql<{ value: IngestionJob }[]>`update public.app_settings set value = jsonb_set(value, '{total}', to_jsonb(greatest((value->>'total')::bigint, ${target}::bigint))) where key = ${key} returning value`;
      previous.total = updated?.value.total ?? target;
    }
    return immediateProgress(sql, key, previous);
  }
  // Category / creative jobs resume from their last cursor on error.
  // Explicit brand syncs ALWAYS restart cleanly from page 1 ("latest") so the newest ads are captured immediately!
  if (previous?.state === "error" && kind !== "brand") {
    return immediateProgress(sql, key, await startJob(db, key, { ...previous, id: randomUUID(), state: "running", error: undefined, finishedAt: undefined,
      retries: 0, retryAt: undefined, message: undefined, deadlineAt, fullCollection: fullCollection || previous.fullCollection,
      newestPageOnly: brandMode === "latest" || previous.newestPageOnly,
      work: { ...previous.work, savedChecked: false, catalog: [] },
      leaseOwner: null, leaseUntil: null, total: Math.max(target, previous.total) }));
  }
  const approved = kind === "creatives" ? [...await approvedAdvertiserIds(db, resource)] : [];
  const rows = kind === "brand" ? await sql<Page[]>`select platform_page_id as id from public.brands where platform = 'meta' and id = ${resource}`
    : kind === "creatives" ? await sql<Page[]>`select b.platform_page_id as id from public.brands b where b.platform='meta' and b.merged_into is null and b.status<>'ignored' and b.platform_page_id ~ '^[0-9]+$'
      and b.platform_page_id=any(${approved}::text[]) and (${scope.brandId ?? null}::uuid is null or b.id=${scope.brandId ?? null}::uuid)
      and (b.category=${resource} or ${resource}=any(b.categories))
      and not (b.tier = 'major' and (select count(*) from public.ads a where a.brand_id = b.id) >= ${MEGA_BRAND_AD_CAP})
      order by (b.tier = 'challenger') desc, b.ads_synced_at nulls first, b.id` : [];
  if (kind === "brand" && !rows.length) {
    const [known] = fullCollection ? await sql<{ id: string }[]>`select id from public.brands where id=${resource} and merged_into is null` : [];
    if (!known) throw new Error("This brand has no Meta Ad Library page");
  }
  if (kind === "creatives" && !rows.length) throw new Error("No verified brands in this selection yet. Find or track brands first.");
  const catalog: CatalogBrand[] = [];
  const [search] = kind !== "brand" ? await sql<{ value: IngestionJob["work"] }[]>`select value from public.app_settings where key = ${checkpointKey({ kind, resource, ...scope })}` : [];
  // A new click can refresh completed named lookups. Unfinished provider cursors and legacy
  // keyword checkpoints remain intact, so retries never repeat a partially collected page.
  const namedCheckpoint = kind === "category" ? previous?.work.searches ?? search?.value.searches : undefined;
  const searches = namedCheckpoint
    ? Object.fromEntries(Object.entries(namedCheckpoint).filter(([key, value]) =>
      !/^brand(?:-fast)?:/.test(key) || !value.done || (deadlineAt && Date.now() - (value.checkedAt ?? 0) < 60 * 60_000)))
    : search?.value.searches;
  const exhausted = searches && Object.values(searches).length > 0 && Object.values(searches).every((s) => s.done);
  const pendingPages = kind === "creatives" ? resumeCreativePages(rows, search?.value) : rows;
  const refreshCreatives = kind === "creatives" && !pendingPages.length;
  const liveBrandCounts = kind === "brand" ? await readBrandLiveCounts(sql, resource) : null;
  const job: IngestionJob = {
    id: randomUUID(), kind, resource, ...scope, state: "running", startedAt: Date.now(), deadlineAt, fullCollection, newestPageOnly: brandMode === "latest", total: kind !== "brand" ? target : rows.length,
    done: 0, added: [], skipped: [], ads: 0, newAds: 0, metaAds: 0, tiktokAds: 0,
    ...(liveBrandCounts ? { ...liveBrandCounts, initialBrandTotal: liveBrandCounts.brandTotal } : {}),
    stepsDone: 0,
    stepsTotal: kind === "brand" ? (fullCollection ? FULL_SYNC_MAX_META_STEPS : 1) : undefined,
    pagesDone: 0, pagesTotal: rows.length, providers: [],
    work: { pages: refreshCreatives ? rows : pendingPages, nativeSources: search?.value.nativeSources, completedPages: refreshCreatives ? [] : search?.value.completedPages, catalog, lookup: false,
      search: search?.value.search ?? 0, cursor: search?.value.cursor, provider: search?.value.provider, cursors: search?.value.cursors,
      searches: exhausted && !deadlineAt ? {} : searches, exhaustedProviders: search?.value.exhaustedProviders, pending: search?.value.pending ?? [], pendingProvider: search?.value.pendingProvider,
      seenIds: [], metaSteps: 0, emptyMetaPages: 0 },
  };
  return immediateProgress(sql, key, await startJob(db, key, job));
}

async function readBrandLiveCounts(_sql: Sql, brandId: string): Promise<{ brandTotal: number; brandMetaTotal: number; brandTiktokTotal: number }> {
  const counts = await getBrandAdCounts(brandId);
  return {
    brandTotal: counts.all,
    brandMetaTotal: counts.meta,
    brandTiktokTotal: counts.tiktok,
  };
}

/** Only cursor-capable sources (plus Adyntel on page one) are used here: each request is bounded and resumes the next page. */
async function fetchPage(sql: Sql, input: { pageId?: string; brandName?: string; domain?: string | null; q?: string; country?: string; category?: string; expectedName?: string; deadline?: number }, page: SourceCursor, fastOnly = false) {
  // Third-party structured APIs answer first; async supplier actors act as fallback.
  const order = fastOnly || input.expectedName
    ? FAST_PROVIDERS
    : [...FAST_PROVIDERS, ...PRIMARY_PROVIDERS.filter(p => !FAST_PROVIDERS.includes(p))];
  if (page.provider && !order.includes(page.provider)) { page.provider = undefined; page.cursor = undefined; page.cursors = []; }
  const eligible = FALLBACK_PROVIDERS.filter((p) => (p.paginated || (p.id === "adyntel" && !!input.pageId)) && order.includes(p.id) && (input.pageId || p.keywords !== false) && !page.exhaustedProviders?.includes(p.id)
      && (!fastOnly || !p.async) && (!input.expectedName || (!p.async && p.id !== "meta_archive")))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const [brand] = input.pageId
    ? await sql<{ id: string; name: string; website_domain: string | null }[]>`
        select id, name, website_domain from public.brands where platform = 'meta' and platform_page_id = ${input.pageId}
        order by (merged_into is null) desc, (status = 'tracked') desc limit 1`
    : [];
  const resolvedBrandName = input.brandName ?? brand?.name ?? input.expectedName;
  const resolvedDomain = input.domain
    ?? brand?.website_domain
    ?? (brand?.id ? await brandDomain(sql, brand.id) : null)
    ?? (resolvedBrandName ? officialDomain(resolvedBrandName) : null);
  const query = { ...input, brandName: resolvedBrandName, domain: resolvedDomain,
    category: input.expectedName ? undefined : input.category, singlePage: true, cursor: page.cursor,
    limit: input.pageId ? 120 : 100, deadline: Math.min(input.deadline ?? Infinity, Date.now() + 55_000) };
  const db = fromPostgresJs(sql);
  const approved = !input.pageId ? await approvedAdvertiserIds(db, input.category) : null;
  const acceptAd = input.pageId ? (ad: NormalizedAd) => !!ad.brand && ad.brand.platformPageId === input.pageId
    && (!input.expectedName || normName(ad.brand.name) === normName(input.expectedName)) : approved ? (ad: NormalizedAd) => approvedProductAd(ad, approved, input.category)
    && (!input.expectedName || normName(ad.brand!.name) === normName(input.expectedName)) : undefined;
  const candidates = eligible.filter((p) => (!page.provider || p.id === page.provider) && (p.paginated || !page.cursor));
  let result = await fetchWithFallback(db, query, { providers: candidates, jobId: "ingestion", acceptAd });
  // Provider cursors are incompatible. On exhaustion, start the next source at page one; upserts
  // preserve already collected ads and the new source's cursor continues from that point.
  const noMatches = acceptAd && result.provider && !result.pending && !result.nextCursor && !result.ads.some(acceptAd);
  if (page.provider && ((!input.pageId && noMatches) || !result.provider)) {
    const exhausted = page.provider;
    const next = await fetchWithFallback(db, { ...query, cursor: undefined }, { providers: eligible.filter((p) => p.id !== exhausted), jobId: "ingestion", acceptAd });
    if (!next.provider && noMatches) next.provider = exhausted;
    // Commit the source change only after another source answers; failed fallbacks retain the checkpoint.
    if (next.provider && next.provider !== exhausted) {
      page.provider = undefined;
      page.cursor = undefined;
      page.cursors = [];
      page.exhaustedProviders = [...new Set([...(page.exhaustedProviders ?? []), exhausted])];
    }
    result = { ...next, tried: [...result.tried, ...next.tried] };
  }
  if (!result.provider) {
    if (fastOnly) return { ...result, provider: "fast-sources", nextCursor: null };
    const transient = result.tried.some((p) => /timeout|timed out|abort|closed|already collecting|limited|cooldown|HTTP (408|425|429|5\d\d)|fetch failed|ECONN|network/i.test(p.outcome));
    throw new AdSourceUnavailable(`No ad source answered. ${result.tried.map((p) => `${p.provider}: ${p.outcome}`).join("; ")}`, transient, false);
  }
  if (!result.pending && result.nextCursor && result.nextCursor === page.cursor) throw new Error("The source repeated its pagination cursor. Progress is saved; retry later.");
  return result;
}

function recordUniqueSeen(job: IngestionJob, prefix: "meta" | "tiktok", ids: string[]): number {
  const seen = new Set(job.work.seenIds ?? []);
  let added = 0;
  for (const id of ids) {
    const key = `${prefix}:${id}`;
    if (!seen.has(key)) {
      seen.add(key);
      added++;
    }
  }
  job.work.seenIds = [...seen].slice(-2000);
  if (prefix === "meta") job.metaAds = (job.metaAds ?? 0) + added;
  else job.tiktokAds = (job.tiktokAds ?? 0) + added;
  job.ads = (job.metaAds ?? 0) + (job.tiktokAds ?? 0);
  return added;
}

async function storeAds(sql: Sql, job: IngestionJob, ads: NormalizedAd[], brandId?: string): Promise<number> {
  const db = fromPostgresJs(sql);
  const deduped = [...new Map(ads.map((ad) => [ad.sourceAdId, ad])).values()];
  const normalized = deduped.map(ad => ({ ...ad, countries: normalizeAdLibraryItem(ad.raw, { source: ad.source })?.countries ?? ad.countries }));
  const result = await storeAtriaAds(db, normalized, { pageId: brandId ? normalized[0]?.brand?.platformPageId : undefined, category: job.kind === "brand" ? undefined : job.resource, searchCountry: job.country, vettedDiscovery: job.kind === "category" });
  if (brandId && normalized.length) await sql`update public.ads set brand_id = ${brandId} where source = 'meta_ad_library' and source_ad_id = any(${normalized.map((a) => a.sourceAdId)})`;
  recordUniqueSeen(job, "meta", normalized.map((a) => a.sourceAdId));
  job.newAds += result.inserted;
  if (result.inserted) {
    revalidateTag("ad-library", { expire: 0 });
    revalidateTag("brand-directory", { expire: 0 });
  }
  return result.inserted;
}

const FULL_SYNC_MAX_META_STEPS = 45;
const FULL_SYNC_MAX_EMPTY_META_PAGES = 10;
const FULL_SYNC_MAX_TIKTOK_PAGES = 2;

async function syncTikTokStep(sql: Sql, job: IngestionJob) {
  const tiktok = job.tiktok ??= { pages: 0, ads: 0, done: false };
  if (tiktok.done || tiktok.pages >= FULL_SYNC_MAX_TIKTOK_PAGES) {
    tiktok.done = true;
    return;
  }
  const [brand] = await sql<{ name: string; website_domain: string | null }[]>`
    select name, website_domain from public.brands where id = ${job.resource} limit 1`;
  if (!brand?.name) {
    tiktok.done = true;
    return;
  }
  const domain = brand.website_domain ?? (await brandDomain(sql, job.resource));
  const db = fromPostgresJs(sql);
  const res = await fetchTikTokLibraryPage(db, brand.name, tiktok.cursor, job.startedAt, tiktok.provider, domain);
  tiktok.pages += 1;
  if (res.provider) {
    tiktok.provider = res.provider;
    job.providers = [...new Set([...job.providers, `tiktok:${res.provider}`])];
  }
  if (res.ads.length > 0) {
    const up = await upsertAds(db, res.ads);
    await sql`update public.ads set brand_id = ${job.resource} where source = ${TIKTOK_SOURCE} and source_ad_id = any(${res.ads.map((a) => a.sourceAdId)})`;
    recordUniqueSeen(job, "tiktok", res.ads.map((a) => a.sourceAdId));
    tiktok.ads += res.ads.length;
    job.newAds += up.inserted;
    if (up.inserted > 0) {
      revalidateTag("ad-library", { expire: 0 });
      revalidateTag("brand-directory", { expire: 0 });
    }
  }
  const nextCursor = res.nextCursor && res.nextCursor !== tiktok.cursor ? res.nextCursor : null;
  tiktok.cursor = nextCursor;
  if (!nextCursor || !res.available || tiktok.pages >= FULL_SYNC_MAX_TIKTOK_PAGES) {
    tiktok.done = true;
  }
}

async function syncStep(sql: Sql, job: IngestionJob) {
  if (!job.fullCollection) {
    await syncMetaStep(sql, job);
    Object.assign(job, await readBrandLiveCounts(sql, job.resource));
    job.stepsDone = job.state === "done" ? 1 : 0;
    job.stepsTotal = 1;
    return;
  }

  const tiktok = job.tiktok ??= { pages: 0, ads: 0, done: false };
  const runMeta = job.work.pages.length > 0 && (job.work.metaSteps ?? 0) < FULL_SYNC_MAX_META_STEPS;
  // Pull up to 2 fast TikTok Ad Library pages via Monid (primary) alongside Meta sync without ever blocking Meta.
  const runTikTok = !tiktok.done && tiktok.pages < FULL_SYNC_MAX_TIKTOK_PAGES;

  let metaErrorMsg: string | null = null;
  let metaErr: unknown = null;
  const tasks: Promise<void>[] = [];
  if (runMeta) {
    tasks.push(
      syncMetaStep(sql, job).catch((err) => {
        metaErr = err;
        metaErrorMsg = err instanceof Error ? err.message : String(err);
        console.error("syncMetaStep", job.resource, metaErrorMsg);
        job.work.pages = [];
      }),
    );
  }
  if (runTikTok) {
    tasks.push(
      syncTikTokStep(sql, job).catch((err) => {
        console.error("syncTikTokStep", job.resource, err instanceof Error ? err.message : String(err));
        tiktok.failures = (tiktok.failures ?? 0) + 1;
        tiktok.done = true;
      }),
    );
  }
  await Promise.all(tasks);

  if ((job.work.metaSteps ?? 0) >= FULL_SYNC_MAX_META_STEPS) {
    job.work.pages = [];
  }

  // Always refresh exact real database counts so the UI counter is 100% truthful.
  Object.assign(job, await readBrandLiveCounts(sql, job.resource));

  // Never silently claim "up to date" when Meta failed on step 0 and 0 new ads were collected.
  if (metaErrorMsg && job.newAds === 0 && (job.work.metaSteps ?? 0) === 0) {
    throw metaErr instanceof Error ? metaErr : new Error(metaErrorMsg);
  }

  const metaDone = job.work.pages.length === 0;
  const allDone = metaDone && !!tiktok.done;
  job.stepsTotal = FULL_SYNC_MAX_META_STEPS;
  job.stepsDone = allDone
    ? FULL_SYNC_MAX_META_STEPS
    : Math.min(FULL_SYNC_MAX_META_STEPS - 1, Math.max(1, job.work.metaSteps ?? 0));

  const ttSuffix = (job.brandTiktokTotal ?? 0) > 0 ? ` · TikTok: ${(job.brandTiktokTotal ?? 0).toLocaleString()}` : "";
  if (!allDone) {
    job.state = "running";
    job.finishedAt = undefined;
    if (!job.retryAt || job.retryAt <= Date.now()) {
      job.message = `Facebook Ads: ${(job.brandMetaTotal ?? 0).toLocaleString()}${ttSuffix} · +${job.newAds.toLocaleString()} new`;
    }
  } else {
    job.state = "done";
    job.finishedAt = Date.now();
    job.pagesDone = job.pagesTotal;
    job.done = job.total;
    await sql`update public.brands set ads_synced_at = now() where id = ${job.resource}`;
    // Refresh materialized brand metrics & clear caches so newly fetched creatives immediately deploy to active/total views.
    await refreshBrandMetrics(true).catch(() => undefined);
    revalidateTag("ad-library", { expire: 0 });
    revalidateTag("brand-directory", { expire: 0 });
    job.message = `Facebook Ads: ${(job.brandMetaTotal ?? 0).toLocaleString()}${ttSuffix} · +${job.newAds.toLocaleString()} new saved.`;
  }
}

async function syncMetaStep(sql: Sql, job: IngestionJob) {
  const [canonical] = await sql<{ id: string; tier: string | null; ad_count: number }[]>`
    select b.platform_page_id as id, b.tier, (select count(*)::int from public.ads a where a.brand_id = b.id and a.source = 'meta_ad_library') as ad_count
    from public.brands b where b.id=${job.resource} and b.platform='meta'`;
  // Cap mega-brands (e.g. Nike, adidas) during automated background refreshes, but NEVER when the user explicitly requests "Fetch all ads" (fullCollection).
  if (!job.fullCollection && canonical?.tier === "major" && (canonical.ad_count >= MEGA_BRAND_AD_CAP || job.ads >= MEGA_BRAND_AD_CAP)) {
    job.work.pages = [];
    job.state = "done";
    job.finishedAt = Date.now();
    job.done = job.pagesDone = 1;
    job.message = `Mega-brand cap reached (${canonical.ad_count.toLocaleString()} ads saved). Saving scrape budget for emerging brands.`;
    await sql`update public.brands set ads_synced_at = now() where id = ${job.resource}`;
    return;
  }
  // Legacy jobs may contain pages guessed from similar names. Never fetch those as this brand.
  job.work.pages = job.work.pages.filter(p => p.id === canonical?.id);
  const page = job.work.pages[0];
  if (!page) {
    if (!job.fullCollection) {
      job.state = "done";
      job.finishedAt = Date.now();
      job.message = job.ads ? `Fetched ${job.ads} ads; ${job.newAds} new.` : "The source returned no active ads for this brand.";
      await sql`update public.brands set ads_synced_at = now() where id = ${job.resource}`;
    }
    return;
  }
  const domain = await brandDomain(sql, job.resource);
  // Allow full fallback chain (including Metapi & Apify) on step 1 for any brand, and keep fast cursor pagination afterwards
  // once a fast synchronous provider is actively streaming pages.
  const fastOnly = !!job.fullCollection && (canonical?.ad_count ?? 0) >= 30 && (job.work.metaSteps ?? 0) > 0 && !!page.provider && !["apify", "apify-automly", "apify-official"].includes(page.provider);
  const stepDeadline = job.fullCollection ? Date.now() + (fastOnly ? 30_000 : 35_000) : undefined;

  if (page.fastSource && !page.fastSource.done) {
    const fast = page.fastSource;
    fast.checkedAt = Date.now();
    const r = await fetchPage(sql, { pageId: page.id, country: job.country, domain, deadline: stepDeadline }, fast, true);
    job.work.metaSteps = (job.work.metaSteps ?? 0) + 1;
    if (r.provider !== "fast-sources") {
      if (r.nextCursor && fast.cursors?.includes(r.nextCursor)) throw new Error("The source repeated a previously fetched page. Progress is saved.");
      const inserted = await storeAds(sql, job, r.ads.filter(ad => ad.brand?.platformPageId === page.id), job.resource);
      job.work.emptyMetaPages = inserted > 0 ? 0 : (job.work.emptyMetaPages ?? 0) + 1;
      job.providers = [...new Set([...job.providers, r.provider!])];
      fast.provider = r.provider!; fast.cursor = r.nextCursor;
      if (r.nextCursor) fast.cursors = [...(fast.cursors ?? []), r.nextCursor].slice(-200);
      const reachedEnd = !r.nextCursor || (!!job.newestPageOnly && !job.fullCollection) || (!!job.fullCollection && (job.work.emptyMetaPages ?? 0) >= FULL_SYNC_MAX_EMPTY_META_PAGES);
      fast.done = reachedEnd;
      job.retryAt = job.fullCollection ? undefined : Date.now() + 1500;
      if (fast.done && (!page.provider || page.provider === fast.provider)) {
        job.work.pages.shift(); job.pagesDone++; job.done++;
      } else if (fast.done && page.nativeRetryAt && page.nativeRetryAt > Date.now()) job.retryAt = page.nativeRetryAt;
      return;
    }
    fast.done = true;
    if (page.nativeRetryAt && page.nativeRetryAt > Date.now()) { job.retryAt = page.nativeRetryAt; return; }
  }
  const r = await fetchPage(sql, { pageId: page.id, country: job.country, domain, deadline: stepDeadline }, page, fastOnly);
  if (!r.pending) {
    job.work.metaSteps = (job.work.metaSteps ?? 0) + 1;
  }
  if (r.provider === "fast-sources") {
    job.work.pages.shift();
    job.pagesDone++;
    job.done++;
    return;
  }
  const repeatedCursor = !r.pending && !!r.nextCursor && !!page.cursors?.includes(r.nextCursor);
  const inserted = await storeAds(sql, job, r.ads.filter((ad) => !ad.brand?.platformPageId || ad.brand.platformPageId === page.id), job.resource);
  if (!r.pending) {
    // For Context.dev's finite adaptive date/media queue, keep sweeping as long as Meta returns ads
    // (earlier slices may overlap with already-saved ads while deeper bisected slices uncover remaining ads).
    const emptyWave = r.provider === "contextdev" ? r.ads.length === 0 : inserted === 0;
    job.work.emptyMetaPages = emptyWave ? (job.work.emptyMetaPages ?? 0) + 1 : 0;
  }
  job.providers = [...new Set([...job.providers, r.provider!])];
  const stopEarly = !!job.fullCollection && !r.pending && (job.work.emptyMetaPages ?? 0) >= FULL_SYNC_MAX_EMPTY_META_PAGES;
  if (r.nextCursor && !repeatedCursor && !stopEarly && (!job.fullCollection || (job.work.metaSteps ?? 0) < FULL_SYNC_MAX_META_STEPS)) {
    page.provider = r.provider!;
    page.cursor = r.nextCursor;
    if (!r.pending) {
      page.cursors = r.provider === "contextdev" ? [r.nextCursor] : [...(page.cursors ?? []), r.nextCursor].slice(-40);
    }
    if (r.pending) {
      const waitMs = r.retryAfterMs && r.retryAfterMs > 0 ? r.retryAfterMs : 2000;
      job.retryAt = Date.now() + waitMs;
      const sourceLabel = r.provider === "contextdev" ? "Context.dev" : r.provider === "brightdata" ? "Bright Data" : r.provider === "metapi" ? "Metapi" : "Apify";
      job.message = r.provider === "contextdev"
        ? `Facebook Ads: ${(job.brandMetaTotal ?? 0).toLocaleString()} · Continuing next Context.dev window in ${Math.max(1, Math.ceil(waitMs / 1000))}s…`
        : `${sourceLabel} is collecting live ads…`;
    }
  } else if (
    job.fullCollection &&
    r.provider &&
    (job.work.metaSteps ?? 0) < FULL_SYNC_MAX_META_STEPS &&
    (page.exhaustedProviders?.length ?? 0) < 2 &&
    ((canonical?.ad_count ?? 0) + job.newAds) < 250
  ) {
    // Current provider finished or ran out of new pages while brand still has <250 ads:
    // seamlessly roll over to the next live provider (e.g. API.SH -> Foreplay -> Metapi) for full coverage!
    page.exhaustedProviders = [...new Set([...(page.exhaustedProviders ?? []), r.provider])];
    page.provider = undefined;
    page.cursor = undefined;
    page.cursors = [];
    job.work.emptyMetaPages = 0;
  } else {
    job.work.pages.shift();
    job.work.completedPages = [...(job.work.completedPages ?? []), page.id];
    job.pagesDone++;
    job.done++;
  }
  if (!r.pending && job.newestPageOnly && !job.fullCollection) {
    // Keep the supplier cursor in case a full sync joined this refresh during the request.
    job.state = "done";
    job.finishedAt = Date.now();
    job.done = job.pagesDone = 1;
    await sql`update public.brands set ads_synced_at = now() where id = ${job.resource}`;
  }
}

/** A single upsert imports the whole provider page; thumbnail downloads never delay discovery. */
async function importCategoryBatch(sql: Sql, job: IngestionJob) {
  const approved = await approvedAdvertiserIds(fromPostgresJs(sql), job.resource);
  const pending = job.work.pending.filter((ad) => approvedProductAd(ad, approved, job.resource));
  if (!pending.length) { job.work.pending = []; return; }
  const brands = new Map(pending.filter((a) => a.brand).map((a) => [a.brand!.platformPageId, a.brand!]));
  const existing = await sql<{ id: string; pid: string; source_pid: string; name: string; quality: string; category: string | null; categories: string[]; status: string }[]>`
    select b.id,b.platform_page_id as pid,b.platform_page_id as source_pid,b.name,b.quality,b.category,b.categories,b.status
    from public.brands b where b.platform='meta' and b.platform_page_id=any(${[...brands.keys()]})`;
  const byPage = new Map(existing.map((b) => [b.source_pid, b]));
  const targets = new Map<string, { name: string; pid: string; added: boolean }>();
  const included = new Set<string>();
  const ignored = new Set<string>();
  let capacity = job.kind === "category" ? job.total - job.added.length : Number.MAX_SAFE_INTEGER;
  for (const b of brands.values()) {
    const normalized = b.platformPageId;
    const prior = byPage.get(b.platformPageId);
    if (prior?.status === 'ignored') { ignored.add(b.platformPageId); continue; }
    let target = targets.get(normalized);
    if (!target) {
      const added = !prior || prior.quality !== "brand" || (prior.category !== job.resource && !prior.categories.includes(job.resource));
      if (added && capacity <= 0) continue;
      if (added) capacity--;
      target = { name: prior?.name ?? b.name, pid: prior?.pid ?? b.platformPageId, added };
      targets.set(normalized, target);
    }
    included.add(b.platformPageId);
  }
  const ads = pending.filter((a) => a.brand && included.has(a.brand.platformPageId));
  await storeAds(sql, job, ads);
  if (targets.size) {
    const pages = [...targets.values()].map((t) => t.pid);
    const saved = await sql<{id: string; name: string; page_id: string}[]>`update public.brands b set quality = 'brand', is_curated = true, tier = coalesce(tier, 'challenger'),
      category = coalesce(category, ${job.resource}), categories = array(select distinct unnest(categories || array[${job.resource}])), ads_synced_at = now()
      where platform = 'meta' and platform_page_id = any(${pages}) and merged_into is null and status <> 'ignored'
        and exists (select 1 from public.ads a where a.brand_id=b.id and a.source='meta_ad_library'
          and (${job.country ?? "ALL"} = 'ALL' or ${job.country ?? "ALL"} = any(a.library_countries) or ${job.country ?? "ALL"} = any(a.countries)))
      returning id,name,platform_page_id as page_id`;
    const added = saved.filter(row => targets.get(row.page_id)?.added).map(({ id, name }) => ({ id, name }));
    if (added.length) {
      (job.foundBrands ??= []).push(...added);
      job.added.push(...added.map(brand => brand.name));
      revalidateTag("ad-library", { expire: 0 });
    }
  }
  job.work.pending = pending.filter((a) => a.brand && !included.has(a.brand.platformPageId) && !ignored.has(a.brand.platformPageId));
  job.done += targets.size;
}

async function bulkCategoryStep(sql: Sql, job: IngestionJob) {
  if (!job.perAdvertiserRetry && job.message?.startsWith("The public source is temporarily limited.")) job.retryAt = undefined;
  job.perAdvertiserRetry = true;
  job.work.catalog = [];
  await addSavedBrands(sql, job);
  const complete = () => job.added.length >= job.total;
  if (complete()) { job.state = "done"; job.finishedAt = Date.now(); return; }
  if (!job.work.pending.length) {
    const known = await sql<{ name: string }[]>`select name from public.brands where platform='meta' and quality='brand'
      and merged_into is null and status<>'ignored' and (category=${job.resource} or ${job.resource}=any(categories))`;
    const have = new Set(known.map(b => normName(b.name)));
    if (!job.work.brandMarkets) {
      // ALL is one global supplier search. Repeating the same missing brand across ten countries
      // was multiplying lookup time without adding a new brand.
      job.work.brandMarkets = [job.country ?? "ALL"];
      job.work.brandSearch = 0;
      job.work.brandQueries = undefined;
    }
    job.work.brandQueries ??= categoryById(job.resource)!.brands.filter(b => !have.has(normName(b.name)));
    const markets = job.work.brandMarkets;
    const count = job.work.brandQueries.length * markets.length;
    job.work.searches ??= {};
    job.work.brandSearch ??= 0;
    const now = Date.now();
    let selected: { brand: CatalogBrand; country: string; key: string } | undefined;
    while (job.work.brandSearch < count) {
      const index: number = job.work.brandSearch;
      const brand: CatalogBrand = job.work.brandQueries[index % job.work.brandQueries.length]!;
      const country: string = markets[Math.floor(index / job.work.brandQueries.length)]!;
      const key = `brand-fast:${normName(brand.name)}:${country}`;
      const checkpoint = job.work.searches[key];
      if (have.has(normName(brand.name)) || checkpoint?.done || (checkpoint?.retryAt ?? 0) > now) { job.work.brandSearch++; continue; }
      selected = { brand, country, key }; break;
    }
    if (!selected) {
      const deferred = job.work.brandQueries.filter(brand => !have.has(normName(brand.name))).flatMap(brand =>
        markets.flatMap(country => {
          const source = job.work.searches![`brand-fast:${normName(brand.name)}:${country}`];
          return !source?.done && source?.retryAt ? [source.retryAt] : [];
        }));
      if (deferred.length) {
        job.work.brandSearch = 0;
        job.retryAt = Math.max(now + 1500, Math.min(...deferred));
        job.message = "Waiting to retry advertiser searches that are temporarily unavailable.";
        return;
      }
      job.state = "done"; job.finishedAt = Date.now();
      job.message = `Added ${job.added.length.toLocaleString()} verified brands and ${job.newAds.toLocaleString()} new creatives.`;
      return;
    }
    // Named queries use independent checkpoints; legacy keyword cursors remain saved untouched.
    const source = job.work.searches[selected.key] ??= {};
    if (!source.pageId && !source.cursor) {
      const lookup = await findPages(sql, selected.brand.name, { fastOnly: true });
      source.pageId = lookup.pages.find(page => /^\d+$/.test(page.page_id) && normName(page.name) === normName(selected.brand.name))?.page_id;
    }
    let r;
    try {
      r = await fetchPage(sql, { pageId: source.pageId, q: source.pageId ? undefined : selected.brand.name, expectedName: selected.brand.name, country: selected.country, category: job.resource, deadline: job.deadlineAt }, source);
    } catch (error) {
      if (!(error instanceof AdSourceUnavailable) || !error.cooldown) throw error;
      source.retryAt = Date.now() + 5 * 60_000;
      job.work.brandSearch++;
      return;
    }
    source.retryAt = undefined;
    source.checkedAt = Date.now();
    if (!r.pending && r.nextCursor && source.cursors?.includes(r.nextCursor)) throw new Error("The source repeated a previously fetched page. Progress is saved.");
    job.providers = [...new Set([...job.providers, r.provider!])];
    source.cursor = r.nextCursor;
    source.provider = r.nextCursor ? r.provider! : undefined;
    source.done = !r.nextCursor;
    if (r.nextCursor && !r.pending) source.cursors = [...(source.cursors ?? []), r.nextCursor];
    const approved = await approvedAdvertiserIds(fromPostgresJs(sql), job.resource);
    job.work.pending = r.ads.filter((ad) => approvedProductAd(ad, approved, job.resource) && normName(ad.brand!.name) === normName(selected.brand.name));
    job.work.pendingProvider = r.provider!;
    if (r.pending) {
      job.retryAt = Date.now() + 3000;
      job.message = `${r.provider === "brightdata" ? "Bright Data" : "Apify"} is collecting. New brands and creatives appear as results arrive.`;
    }
    if (!r.nextCursor || job.work.pending.length || (source.cursors?.length ?? 0) >= 3) job.work.brandSearch++;
  }
  await importCategoryBatch(sql, job);
  await sql`insert into public.app_settings (key, value) values (${checkpointKey(job)}, ${JSON.stringify({ search: job.work.search, searches: job.work.searches, pending: job.work.pending, pendingProvider: job.work.pendingProvider })}::text::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
  if (complete()) { job.state = "done"; job.finishedAt = Date.now(); }
}

/** Round-robin exact advertisers; each saved cursor survives another click or deployment. */
async function creativesStep(sql: Sql, job: IngestionJob) {
  // Migrate legacy keyword jobs onto verified advertiser pages once.
  if (!job.country) {
    job.country = "ALL";
    const ids = [...await approvedAdvertiserIds(fromPostgresJs(sql))];
    job.work.pages = await sql<Page[]>`select platform_page_id as id from public.brands where merged_into is null
      and platform_page_id=any(${ids}::text[]) and (category=${job.resource} or ${job.resource}=any(categories)) order by ads_synced_at nulls first`;
    job.pagesTotal = job.work.pages.length;
    job.work.pending = [];
  }
  if (!job.work.pages.length || job.newAds >= job.total) {
    job.state = "done";
    job.finishedAt = Date.now();
    job.message = `Added ${job.newAds.toLocaleString()} new creatives from verified brands${job.country === "ALL" ? "" : ` in ${job.country}`}.`;
    return;
  }
  const now = Date.now();
  const pageIndex = job.work.pages.findIndex(page => (page.retryAt ?? 0) <= now);
  if (pageIndex < 0) {
    job.retryAt = Math.min(...job.work.pages.map(page => page.retryAt!));
    job.message = "Waiting for the ad source to become available again.";
    return;
  }
  const page = job.work.pages[pageIndex]!;
  page.fastChecked = true;
  let result;
  try {
    result = await fetchPage(sql, { pageId: page.id, country: job.country, deadline: job.deadlineAt }, page);
  } catch (error) {
    if (!(error instanceof AdSourceUnavailable) || !error.cooldown || job.work.pages.length === 1) throw error;
    page.retryAt = Date.now() + 5 * 60_000;
    return;
  }
  if (page.nativeSource) (job.work.nativeSources ??= {})[page.id] = page.nativeSource;
  if (!result.pending && result.nextCursor && page.cursors?.includes(result.nextCursor)) throw new Error("Repeated source cursor");
  // Exact page identity is mandatory regardless of which supplier answers.
  await storeAds(sql, job, result.ads.filter(ad => ad.brand?.platformPageId === page.id));
  job.providers = [...new Set([...job.providers, result.provider!])];
  job.work.pages.splice(pageIndex, 1);
  page.retryAt = undefined;
  if (result.nextCursor) {
    page.cursor = result.nextCursor;
    page.provider = result.provider!;
    if (!result.pending) page.cursors = [...(page.cursors ?? []), result.nextCursor];
    job.work.pages.push(page);
  } else {
    job.pagesDone++;
    job.work.completedPages = [...(job.work.completedPages ?? []), page.id];
  }
  job.done = job.newAds;
  job.retryAt = result.pending ? Date.now() + 3000 : undefined;
  await sql`insert into public.app_settings(key,value) values (${checkpointKey(job)},${JSON.stringify({ pages: job.work.pages, nativeSources: job.work.nativeSources, completedPages: job.work.completedPages })}::text::jsonb)
    on conflict(key) do update set value=excluded.value,updated_at=now()`;
  if (job.newAds >= job.total || !job.work.pages.length) {
    job.state = "done";
    job.finishedAt = Date.now();
    job.message = `Added ${job.newAds.toLocaleString()} new creatives from verified brands${job.country === "ALL" ? "" : ` in ${job.country}`}.${!job.work.pages.length ? " Reached the end of available ads for this selection." : ""}`;
  }
}

/** One bounded step per invocation; the UI and cron can both resume the durable queue. */
export async function runIngestionStep(resourceKey?: string): Promise<boolean> {
  const sql = getBackgroundSql();
  if (isUnavailable(sql)) return false;
  const db = fromPostgresJs(sql);
  // Use a per-brand lock for interactive brand syncs so one brand never blocks another for minutes.
  const lockKey = resourceKey?.startsWith("ingest:brand:") ? `ingest-lock:${resourceKey}` : "ingest-lock";
  const owner = randomUUID();
  const lock = await db.query(`insert into public.app_settings (key, value) values ($2::text, jsonb_build_object('owner', $1::text, 'until', now() + interval '2 minutes'))
    on conflict (key) do update set value = excluded.value where (public.app_settings.value->>'until')::timestamptz < now() returning key`, [owner, lockKey]);
  if (!lock.length) return false;
  try {
    const [row] = await sql<{ key: string }[]>`select key from public.app_settings where key like 'ingest:%' and value->>'state' = 'running'
      and (${resourceKey ?? null}::text is null or key = ${resourceKey ?? null})
      and (coalesce((value->>'retryAt')::bigint, 0) <= ${Date.now()}
        or (value->>'deadlineAt')::bigint <= ${Date.now()}
        or (value->>'kind'='category' and not(value ? 'perAdvertiserRetry') and value->>'message' like 'The public source is temporarily limited.%'))
      and coalesce((value->>'leaseUntil')::timestamptz, '-infinity') < now() order by updated_at limit 1`;
    if (!row) return false;
    const job = await claimJob<IngestionJob>(db, row.key);
    if (!job) return false;
    try {
      if (job.deadlineAt && job.deadlineAt <= Date.now()) {
        job.state = "done";
        job.finishedAt = Date.now();
        job.message = job.added.length || job.newAds ? "Saved results from this search." : "No new verified matches within this search window.";
      } else if (job.kind === "brand") await syncStep(sql, job);
      else if (job.kind === "creatives") await creativesStep(sql, job);
      else await bulkCategoryStep(sql, job);
      job.retries = 0;
      if (!job.retryAt || job.retryAt <= Date.now()) {
        job.retryAt = undefined;
        if (job.state === "running") job.message = undefined;
      }
    } catch (e) {
      if (e instanceof AdSourceUnavailable && e.cooldown) {
        job.retryAt = Date.now() + 5 * 60_000;
        job.message = "The public source is temporarily limited. Collection will resume automatically after its cooldown.";
      } else if ((e instanceof AdSourceUnavailable && e.transient || e instanceof Error && /timeout|timed out|closed|ECONN|network/i.test(e.message)) && (job.retries ?? 0) < 3) {
        job.retries = (job.retries ?? 0) + 1;
        job.retryAt = Date.now() + 15_000 * 2 ** (job.retries - 1);
        job.message = "The source is temporarily unavailable. Retrying automatically; progress is saved.";
      } else {
        job.state = "error";
        console.error("ingestion-step", job.id, e instanceof Error ? e.message.slice(0, 700) : "Collection failed");
        job.error = "The ad source could not finish this page. Your collected ads are saved. Click again to resume.";
        job.finishedAt = Date.now();
      }
    }
    await saveJob(db, row.key, job);
    return true;
  } finally {
    await db.query("delete from public.app_settings where key = $2 and value->>'owner' = $1", [owner, lockKey]);
  }
}

/** Cron resumes the same queue even when the browser has been closed. */
export async function runIngestionQueue(budgetMs = 40_000, resourceKey?: string): Promise<number> {
  const started = Date.now();
  let steps = 0;
  // Drain the clicked job's steps back-to-back without stalling on metrics refreshes between pages.
  if (resourceKey) {
    while (Date.now() - started < budgetMs && await runIngestionStep(resourceKey)) {
      steps++;
    }
    if (steps > 0) await refreshBrandMetrics(true).catch(() => undefined);
    // For interactive brand syncs, return immediately once the clicked brand finishes so nothing blocks it.
    if (resourceKey.startsWith("ingest:brand:")) return steps;
  }
  while (Date.now() - started < budgetMs && await runIngestionStep()) {
    steps++;
    if (steps % 4 === 0) await refreshBrandMetrics(true).catch(() => undefined);
  }
  if (steps > 0) await refreshBrandMetrics(true).catch(() => undefined);
  return steps;
}
