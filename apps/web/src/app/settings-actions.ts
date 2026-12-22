"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { additionalMetaProviders, FALLBACK_PROVIDERS, isScraperRemoved, pruneOrphanedCloudMedia } from "@signal/shared";
import { fromPostgresJs } from "@signal/shared/db";
import type { EnvKeyStatus } from "@signal/shared/env";
import type { BrandEdit } from "@/app/brand-actions";
import { AD_FORMAT_COOKIE, isAdFormatPreference, type AdFormatPreference } from "@/lib/ad-format";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { contextCreditLimit } from "@/lib/server/context-accounts";
import { getEnvStatus, getJobRuns, getOverview, getSourceUsage, getSpend, type JobRunRow, type SpendRow } from "@/lib/server/data";
import { getSql, isUnavailable } from "@/lib/server/db";
import { getMyBrandDraft } from "@/lib/server/my-brand";

export interface SourceAllowance {
  name: string;
  detail: string;
  ok: boolean;
  used: number;
  total: number;
  unit: string;
  money?: boolean;
  tier?: "primary" | "fallback";
}

export interface SettingsPayload {
  format: AdFormatPreference;
  brand: BrandEdit | null;
  sources: {
    adLibrary: SourceAllowance[];
    aiModels: SourceAllowance[];
  };
  workspace: {
    brands: number;
    trackedBrands: number;
    ads: number;
    activeAds: number;
  };
  keys: EnvKeyStatus[];
  spend: SpendRow[];
  jobs: JobRunRow[];
  migrations: string[];
}

export async function loadSettingsData(): Promise<SettingsPayload> {
  const cookieStore = await cookies();
  const rawFormat = cookieStore.get(AD_FORMAT_COOKIE)?.value;
  const format: AdFormatPreference = isAdFormatPreference(rawFormat) ? rawFormat : "all";

  const sql = getSql();
  const dbReady = !isUnavailable(sql);

  const [brandDraft, spendRes, jobsRes, overviewRes, usageRes, counts] = await Promise.all([
    getMyBrandDraft().catch(() => null),
    getSpend().catch(() => ({ ok: false as const, reason: "" })),
    getJobRuns(12).catch(() => ({ ok: false as const, reason: "" })),
    getOverview().catch(() => ({ ok: false as const, reason: "" })),
    getSourceUsage().catch(() => ({ ok: false as const, reason: "" })),
    dbReady
      ? sql<{ brands: number; tracked_brands: number; ads: number; active_ads: number }[]>`
          select
            (select count(*)::int from public.brands where merged_into is null and status <> 'ignored' and quality = 'brand') as brands,
            (select count(*)::int from public.brands where merged_into is null and status = 'tracked') as tracked_brands,
            (select count(*)::int from public.ads) as ads,
            (select count(*)::int from public.ads where is_active) as active_ads
        `
          .then((r) => r[0] ?? null)
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const x = usageRes.ok ? usageRes.data : null;
  const removed = new Set(FALLBACK_PROVIDERS.filter((provider) => isScraperRemoved(provider.envKey)).map((provider) => provider.label));
  const rawSources: SourceAllowance[] = [
    { name: "Context.dev · account 1", detail: "Primary · Meta Ad Library full scraper + website extraction", ok: !!process.env.CONTEXT_DEV_API_KEY, used: x?.contextMonth ?? 0, total: contextCreditLimit(1), unit: "credits", tier: "primary" },
    { name: "Context.dev · account 2", detail: "Primary · Secondary Meta Ad Library & website pool", ok: !!process.env.CONTEXT_DEV_API_KEY_2, used: x?.contextSecondMonth ?? 0, total: contextCreditLimit(2), unit: "credits", tier: "primary" },
    { name: "Monid", detail: "Primary · TikTok & YouTube ($0 free search + TikTok/YT/Meta Ads)", ok: !!process.env.MONID_API_KEY, used: x?.monidUsd ?? 0, total: 1.0, unit: "USD", money: true, tier: "primary" },
    { name: "Foreplay", detail: "Primary · worldwide Meta ads by advertiser page", ok: !!process.env.FOREPLAY_API_KEY, used: x?.additional.foreplay ?? 0, total: 1000, unit: "credits", tier: "primary" },
    { name: "Adspo", detail: "Fallback · category, brand & visual-style discovery", ok: !!process.env.ADSPO_API_KEY, used: x?.adspoTotal ?? 0, total: 10000, unit: "credits", tier: "fallback" },
    { name: "Apify (3 actors)", detail: "Fallback · monthly actor budget", ok: !!process.env.APIFY_TOKEN, used: x?.apifyUsd ?? 0, total: x?.apifyBudget || 4.5, unit: "USD", money: true, tier: "fallback" },
    ...additionalMetaProviders
      .filter((p) => p.id !== "foreplay")
      .map((provider) => ({
        name: provider.label,
        detail: provider.free.period === "month" ? "Fallback · monthly credits" : "Fallback · starter credits",
        ok: !!process.env[provider.envKey],
        used: x?.additional[provider.id] ?? 0,
        total: provider.free.units,
        unit: "credits",
        tier: "fallback" as const,
      })),
    { name: "ScrapeBadger", detail: "Fallback · Facebook Ad Library", ok: !!process.env.SCRAPEBADGER_API_KEY, used: x?.scrapebadgerTotal ?? 0, total: 1000, unit: "credits", tier: "fallback" },
    { name: "Metapi", detail: "Fallback · 3,000 ads / month", ok: !!process.env.METAPI_API_KEY, used: x?.metapiMonth ?? 0, total: 3000, unit: "ads", tier: "fallback" },
    { name: "ScrapeCreators", detail: "Fallback · Facebook + TikTok", ok: !!process.env.SCRAPECREATORS_API_KEY, used: x?.scrapecreatorsTotal ?? 0, total: 100, unit: "credits", tier: "fallback" },
    { name: "SocialCrawl", detail: "Fallback · Facebook + TikTok", ok: !!process.env.SOCIALCRAWL_API_KEY, used: x?.socialcrawlTotal ?? 0, total: 100, unit: "credits", tier: "fallback" },
    { name: "Adyntel", detail: "Fallback · domain-to-brand lookup", ok: !!process.env.ADYNTEL_API_KEY && !!process.env.ADYNTEL_EMAIL, used: x?.adyntelTotal ?? 0, total: 50, unit: "credits", tier: "fallback" },
    { name: "SerpApi", detail: "Fallback · 250 searches / month", ok: !!process.env.SERPAPI_API_KEY, used: x?.serpapiMonth ?? 0, total: 250, unit: "searches", tier: "fallback" },
    { name: "SearchAPI.io", detail: "Fallback · 100 searches", ok: !!process.env.SEARCHAPI_API_KEY, used: x?.searchapiTotal ?? 0, total: 100, unit: "searches", tier: "fallback" },
    { name: "Social Fetch", detail: "Fallback · Facebook + TikTok", ok: !!process.env.SOCIALFETCH_API_KEY, used: x?.socialfetchTotal ?? 0, total: 100, unit: "credits", tier: "fallback" },
    { name: "SociaVault", detail: "Fallback · 50 trial credits", ok: !!process.env.SOCIAVAULT_API_KEY, used: x?.sociavaultTotal ?? 0, total: 50, unit: "credits", tier: "fallback" },
    { name: "Parse", detail: "Fallback · 200 credits", ok: !!process.env.PARSE_API_KEY, used: x?.parseTotal ?? 0, total: 200, unit: "credits", tier: "fallback" },
    { name: "Bright Data", detail: "Fallback · background collection", ok: !!process.env.BRIGHTDATA_API_TOKEN, used: x?.brightdataTotal ?? 0, total: 3000, unit: "records", tier: "fallback" },
  ];

  const primary = ["Context.dev · account 1", "Context.dev · account 2", "Monid", "Foreplay", "Adspo", "Apify (3 actors)"];
  const alwaysVisible = new Set(["Context.dev · account 1", "Context.dev · account 2", "Monid", "Foreplay", "Adspo"]);
  const adLibrary = rawSources
    .filter((s) => (s.ok || alwaysVisible.has(s.name)) && !removed.has(s.name))
    .sort((a, b) => (primary.indexOf(a.name) < 0 ? 99 : primary.indexOf(a.name)) - (primary.indexOf(b.name) < 0 ? 99 : primary.indexOf(b.name)));

  const aiModels: SourceAllowance[] = [
    { name: "Gemini", detail: "Video scripts, AI Vision & ad analysis", ok: !!process.env.GEMINI_API_KEY, used: x?.geminiToday ?? 0, total: 920, unit: "today", tier: "primary" },
    { name: "Groq", detail: "Fast fallback LLM", ok: !!process.env.GROQ_API_KEY, used: x?.groqToday ?? 0, total: 1000, unit: "today", tier: "fallback" },
    { name: "OpenRouter", detail: "Free model fallback", ok: !!process.env.OPENROUTER_API_KEY, used: x?.openrouterToday ?? 0, total: 50, unit: "today", tier: "fallback" },
    { name: "Voyage", detail: "Vector embeddings for similar ads", ok: !!process.env.VOYAGE_API_KEY, used: x?.voyageTokens ?? 0, total: 200_000_000, unit: "tokens", tier: "primary" },
  ];

  const brand: BrandEdit | null = brandDraft
    ? {
        name: brandDraft.name,
        url: brandDraft.url,
        products: brandDraft.products,
        priceMin: brandDraft.priceMin,
        priceMax: brandDraft.priceMax,
        audience: brandDraft.audience,
        voice: brandDraft.voice,
        offers: brandDraft.offers,
        competitors: brandDraft.competitors,
        keywords: brandDraft.keywords,
      }
    : null;

  return {
    format,
    brand,
    sources: { adLibrary, aiModels },
    workspace: {
      brands: counts?.brands ?? 0,
      trackedBrands: counts?.tracked_brands ?? 0,
      ads: counts?.ads ?? 0,
      activeAds: counts?.active_ads ?? 0,
    },
    keys: getEnvStatus(),
    spend: spendRes.ok ? spendRes.data : [],
    jobs: jobsRes.ok ? jobsRes.data : [],
    migrations: overviewRes.ok ? overviewRes.data.migrations : [],
  };
}

/**
 * Full workspace & content reset: removes all brands, ads, media, analyses, boards, keywords,
 * Brand Lab drafts, discovery checkpoints, and history while keeping third-party API keys intact.
 */
export async function resetWorkspace(): Promise<{ ok: true } | { ok: false; error: string }> {
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  const wipeTables = [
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
  ];
  try {
    await sql.begin(async (tx) => {
      for (const table of wipeTables) {
        await tx.unsafe(`do $$ begin if to_regclass('${table}') is not null then execute 'delete from ${table}'; end if; end $$;`);
      }
      await tx`
        delete from public.app_settings
        where key in ('my_brands', 'brand_profile', 'ingest-lock', 'brand-metrics-refreshed')
           or key like 'lab:%'
           or key like 'ingest:%'
           or key like 'discovery:%'
           or key like 'collection-wake:%'
      `;
    });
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
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not reset workspace" };
  }
}
