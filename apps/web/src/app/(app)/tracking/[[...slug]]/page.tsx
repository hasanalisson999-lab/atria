import { CATEGORIES } from "@signal/shared";
import { ChevronDown } from "@/components/icons";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ErrorState, SkeletonBlock } from "@/components/states";
import { KeywordManager, type KeywordGroup } from "@/components/tracking/keyword-manager";
import { SuggestedWatchBrands, type WatchSuggestion } from "@/components/tracking/suggested-watch-brands";
import { TrackingApp } from "@/components/tracking/tracking-app";
import { normName } from "@/lib/norm";
import { getBrandList } from "@/lib/server/ads";
import { getKeywords } from "@/lib/server/data";
import { getMyBrand } from "@/lib/server/my-brand";
import { getWatchData, type CompetitorMove } from "@/lib/server/tracking";

const RELATED_NICHES: Record<string, string[]> = {
  apparel: ["footwear", "fitness", "accessories"],
  footwear: ["apparel", "fitness"],
  fitness: ["apparel", "footwear", "wellness", "supplements"],
  skincare: ["makeup", "haircare", "fragrance", "wellness"],
  makeup: ["skincare", "fragrance", "haircare"],
  haircare: ["skincare", "makeup", "wellness"],
  fragrance: ["skincare", "makeup", "accessories"],
  supplements: ["wellness", "fitness", "food"],
  wellness: ["supplements", "fitness", "skincare", "home"],
  accessories: ["apparel", "fragrance"],
  home: ["wellness", "tech"],
  food: ["supplements", "wellness"],
  pets: ["home", "wellness"],
  tech: ["fitness", "wellness", "home"],
};

export const metadata = { title: "Tracking" };
export function generateStaticParams() { return [{slug:[]}]; }

/** /tracking is the overview; /tracking/<brandId> opens one competitor (switching between them is client-side). */
export default function TrackingPage({ params }: PageProps<"/tracking/[[...slug]]">) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Tracking params={params} />
    </Suspense>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-4">
        <SkeletonBlock className="h-9 w-52 rounded-lg" />
        <SkeletonBlock className="h-9 w-80 rounded-lg" />
        <SkeletonBlock className="h-9 w-28 rounded-lg" />
      </div>
      <SkeletonBlock className="h-10 rounded-lg" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-[92px] rounded-xl" />
        ))}
      </div>
    </div>
  );
}

async function Tracking({ params }: { params: PageProps<"/tracking/[[...slug]]">["params"] }) {
  const [{ slug = [] }, data, me] = await Promise.all([params, getWatchData(), getMyBrand()]);
  if (!data.ok) return <ErrorState title="Tracking unavailable" reason={data.reason} />;
  if (slug.length > 1 || (slug[0] && !data.data.moves.some((m) => m.id === slug[0]))) redirect("/tracking");
  if (!data.data.moves.length) return <EmptyWatch />;
  const renderedAt = data.data.generatedAt;
  return (
    <TrackingApp
      data={data.data}
      now={renderedAt}
      brandName={me?.name ?? null}
      extras={
        <>
          <Suspense fallback={null}>
            <Suggested moves={data.data.moves} profileCategory={me?.category ?? null} />
          </Suspense>
          <details className="group/kw border-t pt-8">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
              <span className="flex flex-col gap-0.5">
                <span className="text-base font-semibold tracking-[-0.01em]">Discovery keywords</span>
                <span className="text-sm text-muted-foreground">Searched in the Ad Library to find brands you don&apos;t know yet</span>
              </span>
              <ChevronDown className="size-4 text-muted-foreground transition-transform group-open/kw:rotate-180" />
            </summary>
            <div className="pt-5">
              <Suspense fallback={<SkeletonBlock className="h-72 rounded-2xl" />}>
                <Keywords />
              </Suspense>
            </div>
          </details>
        </>
      }
    />
  );
}

function EmptyWatch() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-24 text-center">
      <h1 className="text-[32px] font-medium tracking-[-0.02em]">Watch your competitors</h1>
      <p className="text-base text-muted-foreground">
        Track a brand and Atria follows every ad it runs: new launches, ads it switches off and creatives it scales. Your weekly read on what to test next.
      </p>
      <div className="flex gap-2">
        <Link href="/brands" className="rounded-lg bg-foreground px-5 py-3 text-sm font-medium text-background">
          Pick competitors
        </Link>
        <Link href="/settings" className="rounded-lg border px-5 py-3 text-sm font-medium">
          Edit competitors
        </Link>
      </div>
    </div>
  );
}

/** Niche-matched brand suggestions based on the exact & adjacent niches of the brands the user follows. */
async function Suggested({ moves, profileCategory }: { moves: CompetitorMove[]; profileCategory: string | null }) {
  await connection();
  const followedIds = new Set(moves.map((m) => m.id));
  const followedNames = new Set(moves.map((m) => normName(m.name)));
  const nicheWeights = new Map<string, { count: number; sampleBrand: string }>();
  for (const m of moves) {
    if (!m.category) continue;
    const prev = nicheWeights.get(m.category);
    nicheWeights.set(m.category, { count: (prev?.count ?? 0) + 1, sampleBrand: prev?.sampleBrand ?? m.name });
  }
  if (profileCategory && !nicheWeights.has(profileCategory)) {
    nicheWeights.set(profileCategory, { count: 1, sampleBrand: "" });
  }
  const primaryNiches = [...nicheWeights.entries()].sort((a, b) => b[1].count - a[1].count).map(([id]) => id);
  const adjacentNiches = [...new Set(primaryNiches.flatMap((id) => RELATED_NICHES[id] ?? []).filter((id) => !nicheWeights.has(id)))];
  const targetNiches = primaryNiches.length ? [...primaryNiches, ...adjacentNiches] : ["apparel", "footwear", "skincare", "wellness"];
  const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

  const list = await getBrandList("brands");
  const suggestions: WatchSuggestion[] = [];
  const seenNames = new Set<string>(followedNames);

  if (list.ok) {
    const candidates = list.data
      .filter((b) => !followedIds.has(b.id) && b.status !== "tracked" && b.status !== "ignored" && !seenNames.has(normName(b.name)))
      .map((b) => {
        const isPrimary = !!b.category && primaryNiches.includes(b.category);
        const isAdjacent = !!b.category && adjacentNiches.includes(b.category);
        const relevance = isPrimary ? 2 : isAdjacent ? 1 : 0;
        return { b, relevance };
      })
      .filter(({ relevance }) => relevance > 0 || !primaryNiches.length)
      .sort((a, b) => b.relevance - a.relevance || b.b.new_14d - a.b.new_14d || b.b.active_ads - a.b.active_ads || b.b.ads - a.b.ads);

    for (const { b, relevance } of candidates) {
      if (suggestions.length >= 6) break;
      const catId = b.category ?? targetNiches[0] ?? "brands";
      const catLabel = categoryLabel(catId);
      const matchInfo = b.category ? nicheWeights.get(b.category) : null;
      seenNames.add(normName(b.name));
      suggestions.push({
        key: `db:${b.id}`,
        id: b.id,
        name: b.name,
        domain: b.domain,
        logoUrl: b.logo_url,
        logoSmall: b.logo_small,
        categoryId: catId,
        categoryLabel: catLabel,
        reason: relevance === 2 && matchInfo?.sampleBrand ? `Similar to ${matchInfo.sampleBrand} · ${catLabel}` : `${catLabel} niche`,
        liveAds: b.active_ads,
        new14d: b.new_14d,
      });
    }
  }

  // Fill up to 6 niche-matched brand suggestions from our curated category catalog so "Worth watching" is always rich & relevant.
  for (const catId of targetNiches) {
    if (suggestions.length >= 6) break;
    const cat = CATEGORIES.find((c) => c.id === catId);
    if (!cat) continue;
    const matchInfo = nicheWeights.get(catId);
    for (const brand of cat.brands) {
      if (suggestions.length >= 6) break;
      const n = normName(brand.name);
      if (seenNames.has(n)) continue;
      seenNames.add(n);
      suggestions.push({
        key: `cat:${catId}:${n}`,
        id: null,
        name: brand.name,
        domain: null,
        logoUrl: null,
        logoSmall: null,
        categoryId: catId,
        categoryLabel: cat.label,
        reason: matchInfo?.sampleBrand ? `Similar to ${matchInfo.sampleBrand} · ${cat.label}` : `${cat.label} niche`,
        liveAds: 0,
        new14d: 0,
      });
    }
  }

  return (
    <SuggestedWatchBrands
      suggestions={suggestions}
      followedNiches={primaryNiches.map(categoryLabel)}
    />
  );
}

async function Keywords() {
  await connection();
  const kw = await getKeywords();
  if (!kw.ok) return <ErrorState reason={kw.reason} />;
  const map = new Map<string, KeywordGroup>();
  for (const k of kw.data) {
    const g = map.get(k.term) ?? { term: k.term, countries: [], status: k.status as KeywordGroup["status"], source: k.source, ads: 0, brands: 0 };
    g.countries.push(k.country);
    g.ads += k.total_ads_found;
    g.brands += k.new_brands_found;
    if (k.status === "active") g.status = "active";
    map.set(k.term, g);
  }
  return <KeywordManager groups={[...map.values()].sort((a, b) => a.term.localeCompare(b.term))} />;
}
