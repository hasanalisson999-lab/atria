import { CATEGORIES } from "@signal/shared";
import { SearchX, X } from "@/components/icons";
import { cookies } from "next/headers";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BrandAvatar } from "@/components/brand-avatar";
import { AiPersonalizeBar } from "@/components/feed/ai-personalize-bar";
import {
  AD_COUNT_OPTIONS,
  LANGUAGES,
  LAUNCHED_OPTIONS,
  PRICE_RANGES,
  RANK_OPTIONS,
  RUNTIME_OPTIONS,
  feedHref,
  type FeedQuery,
} from "@/components/feed/feed-filters";
import { FeedToolbar } from "@/components/feed/feed-toolbar";
import { FreshWorkspace } from "@/components/feed/fresh-workspace";
import { InfiniteFeed } from "@/components/feed/infinite-feed";
import { LiveSearch } from "@/components/feed/live-search";
import { VisualStyleRail } from "@/components/feed/visual-style-rail";
import { EmptyState, ErrorState, SkeletonBlock } from "@/components/states";
import { AD_FORMAT_COOKIE, isAdFormatPreference } from "@/lib/ad-format";
import { AD_STYLE_BY_ID } from "@/lib/ad-styles";
import {
  KEYWORD_DELIMITER,
  TOKEN_COLORS,
  keywordToken,
  nicheTokenById,
  parseKeywordParam,
  styleTokenById,
} from "@/lib/search-tokens";
import {
  FEED_FORMATS,
  getBrand,
  getBrandCounts,
  getFeed,
  getInitialFeed,
  getNicheCounts,
  getVisualStyleDecks,
  newFeedSeed,
  type FeedParams,
  type FeedSort,
} from "@/lib/server/ads";
import { buildPersonalizedFit, getFollowedContext } from "@/lib/server/ai-personalization";
import { feedFitFor, getMyBrand } from "@/lib/server/my-brand";
import { cn } from "@/lib/utils";

export const metadata = { title: "Discover" };

type SP = Awaited<PageProps<"/discover">["searchParams"]>;
const one = (v: SP[string]) => (typeof v === "string" ? v.trim() || undefined : undefined);

const VALID_NICHES = new Set(["brands", ...CATEGORIES.map((c) => c.id)]);
const VALID_LAUNCHED = new Set(LAUNCHED_OPTIONS.map((o) => o[0]));
const VALID_RUNTIME = new Set(RUNTIME_OPTIONS.map((o) => o[0]));
const VALID_MIN_ADS = new Set(AD_COUNT_OPTIONS.map((o) => o[0]));
const VALID_RANKS = new Set(RANK_OPTIONS.map((o) => o[0]));
const VALID_LANGS = new Set(LANGUAGES.map((l) => l[0]));

export default function DiscoverPage({ searchParams }: PageProps<"/discover">) {
  return (
    <Suspense fallback={<DiscoverSkeleton />}>
      <Discover searchParams={searchParams} />
    </Suspense>
  );
}

function DiscoverSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <SkeletonBlock className="h-9 w-96 max-w-full" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-64 w-56 shrink-0" />
        ))}
      </div>
      <div className="columns-2 gap-4 md:columns-3 lg:columns-4">
        {Array.from({ length: 12 }).map((_, i) => (
          <SkeletonBlock key={i} className={cn("mb-4 rounded-2xl", ["aspect-[9/16]", "aspect-square", "aspect-[4/5]"][i % 3])} />
        ))}
      </div>
    </div>
  );
}

async function Discover({ searchParams }: { searchParams: PageProps<"/discover">["searchParams"] }) {
  await connection();
  const brandContext = Promise.all([searchParams, getMyBrand()]).then(async ([sp, me]) => ({ me, baseFit: me && !one(sp.q) ? await feedFitFor(me) : undefined }));
  const [sp, { me, baseFit }, followedCtx, countResult, cookieStore] = await Promise.all([
    searchParams,
    brandContext,
    getFollowedContext(),
    getNicheCounts(),
    cookies(),
  ]);

  const nicheRaw = one(sp.niche);
  const q = one(sp.q);
  const countsMap = countResult.ok ? countResult.data : null;
  // Default Discover shows All brands ranked by followed brands + AI Vision preferred categories/styles,
  // and the user can explicitly pick any Industry from Add filter -> Industry.
  const home = "brands";
  const niche = nicheRaw && VALID_NICHES.has(nicheRaw) ? nicheRaw : home;
  const fit = !q ? buildPersonalizedFit(followedCtx, baseFit) : undefined;

  const sort = one(sp.sort);
  const format = one(sp.format);
  const savedFormat = cookieStore.get(AD_FORMAT_COOKIE)?.value;
  const statusRaw = one(sp.status);
  const styleRaw = one(sp.style);
  const launchedRaw = one(sp.launched);
  const daysRaw = one(sp.days);
  const minAdsRaw = one(sp.minAds);
  const rankRaw = one(sp.rank);
  const country = one(sp.country);
  const langRaw = one(sp.lang);
  const price = one(sp.price);

  const query: FeedQuery = {
    niche: niche === home ? undefined : niche,
    brand: one(sp.brand),
    q,
    sort: sort === "longest" || sort === "variations" || sort === "newest" ? sort : undefined,
    format:
      format === "all" || FEED_FORMATS.includes(format as (typeof FEED_FORMATS)[number])
        ? format
        : isAdFormatPreference(savedFormat) && savedFormat !== "all"
          ? savedFormat
          : undefined,
    active: one(sp.active) === "1" ? "1" : undefined,
    status: statusRaw === "active" || statusRaw === "inactive" ? statusRaw : undefined,
    style: styleRaw && AD_STYLE_BY_ID.has(styleRaw) ? styleRaw : undefined,
    launched: launchedRaw && VALID_LAUNCHED.has(launchedRaw) ? launchedRaw : undefined,
    days: daysRaw && VALID_RUNTIME.has(daysRaw) ? daysRaw : undefined,
    minAds: minAdsRaw && VALID_MIN_ADS.has(minAdsRaw) ? minAdsRaw : undefined,
    rank: rankRaw && VALID_RANKS.has(rankRaw) ? rankRaw : undefined,
    country: country && /^[A-Z]{2}$/.test(country) ? country : undefined,
    lang: langRaw && VALID_LANGS.has(langRaw) ? langRaw : undefined,
    price: price && price in PRICE_RANGES ? price : undefined,
    new: one(sp.new) === "1" ? "1" : undefined,
    seed: one(sp.seed) && /^[0-9a-z]{4,12}$/.test(one(sp.seed)!) ? one(sp.seed) : newFeedSeed(),
  };

  const [pMin, pMax] = query.price ? PRICE_RANGES[query.price]! : [undefined, undefined];
  const feedParams: Omit<FeedParams, "seed" | "limit" | "offset"> = {
    niche,
    brandId: query.brand,
    q: query.q,
    sort: (query.sort as FeedSort | undefined) ?? "fresh",
    format: FEED_FORMATS.includes(query.format as (typeof FEED_FORMATS)[number]) ? (query.format as (typeof FEED_FORMATS)[number]) : undefined,
    active: !!query.active,
    status: query.status as FeedParams["status"],
    style: query.style,
    launched: query.launched as FeedParams["launched"],
    minDays: query.days ? Number(query.days) : undefined,
    minAds: query.minAds ? Number(query.minAds) : undefined,
    rank: query.rank as FeedParams["rank"],
    country: query.country,
    lang: query.lang,
    priceMin: pMin,
    priceMax: pMax,
    challengers: !!query.new,
    fit,
  };

  const activeCategoryObj = CATEGORIES.find((c) => c.id === niche);
  const isCategory = !!activeCategoryObj;
  const hasFilter = !!(
    query.brand ||
    query.q ||
    query.format ||
    query.active ||
    query.status ||
    query.style ||
    query.launched ||
    query.days ||
    query.minAds ||
    query.rank ||
    query.country ||
    query.lang ||
    query.price ||
    query.new
  );
  const cachedNicheTotal = !hasFilter && countsMap && typeof countsMap[niche] === "number" && countsMap[niche] > 0 ? countsMap[niche] : null;
  const explicitSeed = Boolean(one(sp.seed));
  // Use warm cached getInitialFeed() on default Discover landings so page opens in <200ms; explicit "New batch" (?seed=) runs live.
  const feed =
    !explicitSeed && !hasFilter && !query.sort
      ? getInitialFeed({ ...feedParams, limit: 24, pageOnly: cachedNicheTotal !== null })
      : getFeed({ ...feedParams, seed: query.seed, limit: 48, pageOnly: cachedNicheTotal !== null });
  const styleDecks = !q ? getVisualStyleDecks(niche) : null;

  const brandCounts = getBrandCounts();
  const toolbarCategory =
    isCategory
      ? niche
      : followedCtx.followedCategories[0] ?? me?.category ?? CATEGORIES.find((c) => (countsMap?.[c.id] ?? 0) > 0)?.id ?? "footwear";
  const totalWorkspaceAds = countResult.ok
    ? Math.max(countResult.data["brands"] ?? 0, countResult.data["everything"] ?? 0, ...Object.values(countResult.data))
    : -1;

  async function stylesSection() {
    if (!styleDecks || totalWorkspaceAds === 0) return null;
    const deckResult = await styleDecks;
    if (!deckResult.ok || !deckResult.data.length) return null;
    return <VisualStyleRail decks={deckResult.data} query={query} />;
  }

  async function results() {
    const [result, brandCountResult] = await Promise.all([feed, brandCounts]);
    if (!result.ok) return <ErrorState title="Feed unavailable" reason={result.reason} />;
    const effectiveTotal = cachedNicheTotal ?? result.data.total;
    const isWorkspaceEmpty = totalWorkspaceAds === 0 && !query.q && !query.brand;
    if (isWorkspaceEmpty && !result.data.ads.length) {
      return <FreshWorkspace />;
    }
    const seed = "seed" in result.data && typeof result.data.seed === "string" ? result.data.seed : query.seed;
    const batchQuery = { ...query, seed };
    let selectedBrand: { id: string; name: string; logo_url: string | null; logo_small: string | null } | undefined;
    if (query.brand) {
      const exact = await getBrand(query.brand);
      if (exact.ok && exact.data) {
        selectedBrand = {
          id: exact.data.id,
          name: exact.data.name,
          logo_url: exact.data.logo_url,
          logo_small: exact.data.logo_small,
        };
      }
    }
    const activeBrandTotal = brandCountResult.ok ? brandCountResult.data[niche] ?? 0 : 0;
    const activeKeywordParts = parseKeywordParam(query.q);
    const activeNicheToken = nicheTokenById(query.niche);
    const activeStyleToken = styleTokenById(query.style);
    const hasCustomScene = activeKeywordParts.length > 0 || !!selectedBrand || !!activeNicheToken;
    const liveSearchTerm = activeKeywordParts.join(" ").trim();

    return (
      <section className="flex flex-col gap-4">
        {(totalWorkspaceAds !== 0 || result.data.ads.length > 0) && (
          <FeedToolbar
            query={batchQuery}
            activeNiche={niche}
            homeNiche={home}
            total={effectiveTotal}
            brandCount={activeBrandTotal}
            category={toolbarCategory}
          />
        )}
        {hasCustomScene && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface px-3 py-2 text-sm dark:bg-card">
            <span className="tabular-nums text-xs font-semibold text-muted-foreground">
              Active scene
            </span>
            {activeKeywordParts.map((part) => {
              const tok = keywordToken(part);
              const c = TOKEN_COLORS[tok.color];
              const remaining = activeKeywordParts.filter((k) => k !== part);
              return (
                <Link
                  key={`kw-${part}`}
                  href={feedHref(query, { q: remaining.length ? remaining.join(KEYWORD_DELIMITER) : undefined })}
                  scroll={false}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-semibold transition-opacity hover:opacity-85",
                    c.pill,
                  )}
                >
                  <span className={cn("size-1.5 rounded-full", c.dot)} />
                  <span>{tok.label}</span>
                  <X className="size-3" />
                </Link>
              );
            })}
            {activeNicheToken && (
              <Link
                href={feedHref(query, { niche: undefined })}
                scroll={false}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-semibold transition-opacity hover:opacity-85",
                  TOKEN_COLORS[activeNicheToken.color].pill,
                )}
              >
                <span className={cn("size-1.5 rounded-full", TOKEN_COLORS[activeNicheToken.color].dot)} />
                <span className="text-[11px] font-medium uppercase opacity-75">Niche:</span>
                <span>{activeNicheToken.label}</span>
                <X className="size-3" />
              </Link>
            )}
            {selectedBrand && (
              <Link
                href={feedHref(query, { brand: undefined })}
                scroll={false}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full py-0.5 pr-2 pl-1 text-xs font-semibold transition-opacity hover:opacity-85",
                  TOKEN_COLORS.emerald.pill,
                )}
              >
                <BrandAvatar name={selectedBrand.name} src={selectedBrand.logo_url} fallbackSrc={selectedBrand.logo_small} className="size-5" />
                <span>{selectedBrand.name}</span>
                <X className="size-3" />
              </Link>
            )}
            {activeStyleToken && (
              <Link
                href={feedHref(query, { style: undefined })}
                scroll={false}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-semibold transition-opacity hover:opacity-85",
                  TOKEN_COLORS[activeStyleToken.color].pill,
                )}
              >
                <span className={cn("size-1.5 rounded-full", TOKEN_COLORS[activeStyleToken.color].dot)} />
                <span>{activeStyleToken.label}</span>
                <X className="size-3" />
              </Link>
            )}
            <span className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
              <span className="tabular-nums">
                <strong className="font-semibold text-foreground">{effectiveTotal.toLocaleString()}</strong>{" "}
                {effectiveTotal === 1 ? "ad" : "ads"}
              </span>
              {selectedBrand && (
                <Link
                  href={`/brands/${selectedBrand.id}`}
                  className="font-medium text-foreground underline-offset-2 hover:underline"
                >
                  Open brand page →
                </Link>
              )}
              <Link
                href="/discover"
                scroll={false}
                className="font-medium text-muted-foreground hover:text-foreground"
              >
                Reset
              </Link>
            </span>
          </div>
        )}
        {liveSearchTerm && <LiveSearch q={liveSearchTerm} found={effectiveTotal} autoSearch={effectiveTotal === 0 && !selectedBrand && !activeNicheToken} />}
        {result.data.ads.length ? (
          <InfiniteFeed
            key={JSON.stringify([batchQuery, result.data.ads.map((ad) => ad.id)])}
            initial={result.data.ads}
            total={effectiveTotal}
            params={{ ...feedParams, seed }}
          />
        ) : (
          !query.q && (
            <EmptyState
              icon={SearchX}
              title="Nothing matches that combo"
              description={
                query.country
                  ? "Few ads disclose target countries — switch back to All countries."
                  : "Drop a filter or switch styles to widen the feed."
              }
            />
          )
        )}
      </section>
    );
  }

  return (
    <>
      {!q && (
        <AiPersonalizeBar
          profile={followedCtx.profile}
          followedNames={followedCtx.followedNames}
          activeCategory={isCategory ? niche : followedCtx.followedCategories[0]}
          activeCategoryLabel={activeCategoryObj?.label}
          isEmpty={totalWorkspaceAds === 0}
        />
      )}
      {!q && (
        <Suspense fallback={<div className="flex gap-2 overflow-hidden">{Array.from({ length: 6 }).map((_, i) => <SkeletonBlock key={i} className="h-64 w-56 shrink-0" />)}</div>}>
          {stylesSection()}
        </Suspense>
      )}
      <Suspense fallback={<div className="columns-2 gap-4 md:columns-3 lg:columns-4">{Array.from({ length: 12 }).map((_, i) => <SkeletonBlock key={i} className={cn("mb-4 rounded-2xl", ["aspect-[9/16]", "aspect-square", "aspect-[4/5]"][i % 3])} />)}</div>}>{results()}</Suspense>
    </>
  );
}
