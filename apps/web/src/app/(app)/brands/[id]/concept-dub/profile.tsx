import { ChevronRight, Film, Megaphone, Quote, UsersRound } from "@/components/icons";
import { creatorSearchScope } from "@signal/shared";
import Link from "next/link";
import { connection } from "next/server";
import { AutoBrandSync } from "@/components/brands/auto-brand-sync";
import { CollectingAds } from "@/components/brands/collecting-ads";
import { IgnoreButton, TrackButton } from "@/components/brands/track-button";
import { Suspense } from "react";
import { BrandAvatar } from "@/components/brand-avatar";

import { EmptyState, ErrorState, SkeletonBlock } from "@/components/states";
import { WebsiteAddress } from "@/components/website-address";
import { getBrand, getBrandAdCounts, getFeed } from "@/lib/server/ads";
import { getBrandProfile } from "@/lib/server/brand-profile";
import { PreviewActions } from "./preview-actions";
import { BrandAds } from "./preview-ads";
import { ProfileTabs } from "./preview-tabs";
import { HookExplorer } from "./studio-hooks";
import { savedCreators } from "./saved-creators";
import { CreatorSearch } from "./studio-creators";
import { DisplayNumber } from "./display-number";
import { BrandSurface } from "./brand-surface";
import { Metrics } from "./metrics";
import { getResearch } from "./research";
import { Insights, Messaging, Offers } from "./analysis";
import { Landing, Products } from "./catalog";
import "./preview.css";
import "./workspace.css";

type ProfileProps = { params: Promise<{ id: string }>; preview?: boolean };
async function Body({ params, preview }: ProfileProps) {
  await connection();
  const { id } = await params;
  const brand = await getBrand(id);
  if (!brand.ok) return <ErrorState reason={brand.reason} />;
  if (!brand.data) return <ErrorState title="Brand not found" reason="It may have been removed." />;
  const b = brand.data;
  const scope = creatorSearchScope(b.name, b.category);
  const [profileR, feed, winnerR, counts, research, saved] = await Promise.all([
    getBrandProfile(b.id, b.name),
    getFeed({ niche: "everything", brandId: id, sort: "fresh", seed: "initial", limit: 60 }),
    getFeed({ niche: "everything", brandId: id, sort: "longest", active: true, limit: 16 }),
    getBrandAdCounts(b.id),
    getResearch(b.id, b.name),
    savedCreators(scope, b.domain),
  ]);
  const p = profileR.ok ? profileR.data : null;
  const winners = winnerR.ok ? winnerR.data.ads : [];
  if (!research.ok) return <ErrorState reason={research.reason} />;
  const r = research.data;
  const { all, active, formats, runtime, dated, cadence, recent, previous } = r;
  return (
    <BrandSurface key={id} name={b.name} category={b.category}>
      <div className="studio-topline">
        <Link href="/brands">Brands</Link>
        <ChevronRight className="size-3.5" />
        <span>Brand profile</span>
        {preview && <span className="studio-preview-tag">Local preview</span>}
      </div>
      <div className="dub-summary">
        <header className="dub-brand-header">
          <div className="dub-brand-identity">
            <BrandAvatar
              preferFullSize
              name={b.name}
              src={b.logo_url}
              fallbackSrc={b.logo_small}
              domain={b.domain}
              className="dub-avatar size-14 sm:size-16"
            />
            <div className="min-w-0">
              <div className="dub-brand-title">
                <h1>{b.name}</h1>
              </div>
              <div className="studio-profile-meta">
                {b.category && <span className="capitalize">{b.category}</span>}
                {b.domain && <WebsiteAddress domain={b.domain} variant="inline" />}
                {!!b.page_likes && (
                  <span>
                    <UsersRound className="size-3.5" />
                    <DisplayNumber value={b.page_likes} size="mini" compact /> followers
                  </span>
                )}
                {b.pages > 1 && <span>{b.pages} regional pages</span>}
              </div>
            </div>
          </div>
          <div className="dub-brand-actions">
            {preview ? (
              <PreviewActions status={b.status} />
            ) : (
              <div className="flex items-center gap-2">
                <AutoBrandSync
                  brandId={b.id}
                  syncedAt={b.ads_synced_at}
                  loadableCount={feed.ok ? feed.data.total : 0}
                />
                <TrackButton className="bp-primary" brandId={b.id} status={b.status} />
                <IgnoreButton className="bp-secondary" brandId={b.id} status={b.status} />
              </div>
            )}
            {b.ads_synced_at && (
              <span>
                Updated {new Date(b.ads_synced_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </span>
            )}
          </div>
        </header>
        <Metrics
          all={all}
          active={active}
          recent={dated ? recent : null}
          longest={r.longest}
          longestStart={r.longestStart}
          previous={previous}
          video={formats.find((f) => f.label === "Video")?.n ?? 0}
        />
      </div>
      {!p ? (
        <ErrorState reason={profileR.ok ? "" : profileR.reason} />
      ) : (
        <ProfileTabs
          tabs={[
            {
              id: "ads",
              label: "Creatives",
              count: all,
              content:
                feed.ok && feed.data.ads.length ? (
                  <BrandAds key={b.id} ads={feed.data.ads} brandId={b.id} total={feed.data.total} counts={counts} />
                ) : !feed.ok ? (
                  <ErrorState reason={feed.reason} />
                ) : !preview ? (
                  <CollectingAds brandId={b.id} name={b.name} expecting />
                ) : (
                  <EmptyState
                    icon={Megaphone}
                    title="No cached creatives"
                    description="This preview does not start ad collection."
                  />
                ),
            },
            {
              id: "overview",
              label: "Creative insights",
              content: (
                <div className="dub-stack">
                  <Insights
                    r={{ index: r.index, all, formats, runtime, dated, cadence, recent, previous }}
                    name={b.name}
                    brandId={id}
                    winners={winners}
                  />
                </div>
              ),
            },
            {
              id: "hooks",
              label: "Hooks",
              count: p.hooks.length,
              content: (
                <div className="dub-stack">
                  <div className="dub-between">
                    <div>
                      <h2>Opening lines</h2>
                      <p>
                        {p.hooks.length} hooks across {p.ads} sampled ads · {p.analyzed} ads with saved AI hooks
                      </p>
                    </div>
                    {counts.video > 0 && (
                      <Link
                        href={"/brands/" + b.id + (preview ? "/concept-dub" : "") + "?tab=ads&format=video"}
                        className="bp-secondary"
                      >
                        <Film size={15} />
                        Videos only
                      </Link>
                    )}
                  </div>
                  {p.hooks.length ? (
                    <HookExplorer hooks={p.hooks} brandId={b.id} brandName={b.name} />
                  ) : (
                    <EmptyState icon={Quote} title="No hooks yet" description="No opening lines found in saved ads." />
                  )}
                </div>
              ),
            },
            {
              id: "messaging",
              label: "Messaging",
              content: (
                <Messaging
                  p={{
                    ads: p.ads,
                    creatives: p.creatives,
                    headlines: p.headlines,
                    keywords: p.keywords,
                    phrases: p.phrases,
                    ctas: p.ctas,
                    copy: p.copy,
                    aiAngles: p.aiAngles,
                    aiAudiences: p.aiAudiences,
                    analyzed: p.analyzed,
                  }}
                />
              ),
            },
            {
              id: "offers",
              label: "Offers & pricing",
              count: r.offers.length,
              content: (
                <Offers
                  r={{
                    offers: r.offers,
                    discounts: r.discounts,
                    prices: r.prices,
                    all,
                    listings: r.products.flatMap((item) =>
                      item.ads.length && item.listing && item.observed && item.url
                        ? [{ ...item.listing, date: item.observed, url: item.url, title: item.title }]
                        : [],
                    ),
                  }}
                />
              ),
            },
            {
              id: "products",
              label: "Products",
              count: r.products.length,
              content: <Products brandId={id} items={r.products} />,
            },
            {
              id: "landing",
              label: "Landing pages",
              count: r.pages.length,
              content: <Landing brandId={id} items={r.products} pages={r.pages} />,
            },
            {
              id: "creators",
              label: "Creators",
              content: (
                <CreatorSearch
                  brand={b.name}
                  domain={b.domain}
                  scope={scope}
                  saved={saved}
                  suggestions={p.keywords.slice(0, 3).map((k) => k.label)}
                />
              ),
            },
          ]}
        />
      )}
    </BrandSurface>
  );
}
export function BrandProfilePage({ params, preview = false }: ProfileProps) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-5">
          <SkeletonBlock className="h-52 rounded-2xl" />
          <SkeletonBlock className="h-14 rounded-xl" />
          <SkeletonBlock className="h-96 rounded-2xl" />
        </div>
      }
    >
      <Body params={params} preview={preview} />
    </Suspense>
  );
}
