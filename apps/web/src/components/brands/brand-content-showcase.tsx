"use client";

import { Film, Sparkles, Video } from "@/components/icons";
import { useEffect, useMemo, useState } from "react";
import { AdGrid } from "@/components/feed/ad-grid";
import { SkeletonBlock } from "@/components/states";
import type { FeedAd } from "@/lib/server/ads";
import { cn } from "@/lib/utils";

type ShowcaseFilter = "all" | "video" | "newest";

interface FetchState {
  key: string;
  ads: FeedAd[];
  error: boolean;
}

export function BrandContentShowcase({
  brands,
  page,
}: {
  brands: { id: string; name: string }[];
  page: number;
}) {
  const [filter, setFilter] = useState<ShowcaseFilter>("all");
  const ids = useMemo(() => brands.map((b) => b.id).slice(0, 12).join(","), [brands]);
  const fetchKey = `${ids}|${filter}`;
  const [state, setState] = useState<FetchState>({ key: "", ads: [], error: false });

  useEffect(() => {
    if (!ids) return;
    const controller = new AbortController();
    fetch(`/api/brands/content?ids=${encodeURIComponent(ids)}&filter=${filter}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed");
        const data = (await res.json()) as { ads?: FeedAd[] };
        if (!controller.signal.aborted) {
          setState({ key: fetchKey, ads: data.ads ?? [], error: false });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ key: fetchKey, ads: [], error: true });
        }
      });
    return () => controller.abort();
  }, [ids, filter, fetchKey]);

  if (!brands.length) return null;

  const loading = state.key !== fetchKey;
  const ads = state.key === fetchKey ? state.ads : [];
  const videoCount = ads.filter((a) => a.format === "video" || !!a.video_url).length;
  const representedBrands = new Set(ads.map((a) => a.brand_id).filter(Boolean)).size;

  return (
    <section className="mt-4 flex flex-col gap-5 border-t border-border/75 pt-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-medium tracking-[-0.02em] text-foreground">
              Fresh content from these brands
            </h2>
            <span className="rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums dark:bg-card">
              Page {page}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {loading
              ? `Loading fresh videos and diverse creatives across ${brands.length} brands on this page…`
              : ads.length > 0
                ? `${ads.length.toLocaleString()} diverse creatives (${videoCount} ${videoCount === 1 ? "video" : "videos"}) across ${representedBrands} ${representedBrands === 1 ? "brand" : "brands"} from this page.`
                : "No live creatives available for this filter on these brands yet — switch pages or try All content."}
          </p>
        </div>

        <div className="inline-flex items-center rounded-lg bg-surface p-0.5 dark:bg-card" role="group" aria-label="Content filter">
          {[
            { id: "all" as const, label: "All content", icon: Sparkles },
            { id: "video" as const, label: "Videos", icon: Video },
            { id: "newest" as const, label: "Newest", icon: Film },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="columns-2 gap-5 lg:columns-3 2xl:columns-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <SkeletonBlock
              key={i}
              className={cn("mb-5 rounded-xl", ["aspect-[9/16]", "aspect-[4/5]", "aspect-square"][i % 3])}
            />
          ))}
        </div>
      ) : ads.length > 0 ? (
        <AdGrid ads={ads} />
      ) : (
        <div className="rounded-xl border border-border/80 px-6 py-10 text-center text-sm text-muted-foreground">
          {filter === "video"
            ? "None of the brands on this page currently have active video creatives cached. Switch to All content or open Page 2."
            : "No creatives cached yet for this page of brands."}
        </div>
      )}
    </section>
  );
}
