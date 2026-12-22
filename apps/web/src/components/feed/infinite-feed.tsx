"use client";

import { Loader2 } from "@/components/icons";
import { useEffect, useRef, useState } from "react";
import { loadMoreFeed } from "@/app/feed-actions";
import { AdGrid } from "@/components/feed/ad-grid";
import type { FeedAd, FeedParams } from "@/lib/server/ads";
import { uniqueAdRows } from "@/lib/ad-dedupe";
import { interleaveCreativeVariety } from "@/lib/creative-variety";

/**
 * Endless feed: starts with the server-rendered page, then loads the next page as you near the bottom.
 * Interleaves every batch across brands, visual styles, and video/image formats so scrolling stays richly varied.
 */
export function InfiniteFeed({ initial, params, total }: { initial: FeedAd[]; params: Omit<FeedParams, "limit" | "offset">; total: number }) {
  const isFresh = !params.sort || params.sort === "fresh";
  const multiBrand = !params.brandId;
  const [ads, setAds] = useState(() => {
    const clean = uniqueAdRows(initial);
    return isFresh ? interleaveCreativeVariety(clean, { multiBrand }) : clean;
  });
  const [offset, setOffset] = useState(initial.length);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(initial.length >= total);
  const sentinel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || done) return;
    const io = new IntersectionObserver(
      async (entries) => {
        if (!entries.some((e) => e.isIntersecting) || busy.current) return;
        busy.current = true;
        setLoading(true);
        const r = await loadMoreFeed(params, offset);
        busy.current = false;
        setLoading(false);
        if (!r.ok || !r.ads.length) return setDone(true);
        setOffset((n) => n + r.ads.length);
        if (offset + r.ads.length >= total) setDone(true);
        setAds((cur) => {
          const seen = new Set(cur.map((a) => a.id));
          const incoming = r.ads.filter((a) => {
            if (seen.has(a.id)) return false;
            seen.add(a.id);
            return true;
          });
          const variedIncoming = isFresh ? interleaveCreativeVariety(incoming, { multiBrand }) : incoming;
          const next = uniqueAdRows([...cur, ...variedIncoming]);
          if (next.length >= total) setDone(true);
          return next;
        });
      },
      { rootMargin: "1200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [offset, done, params, total, isFresh, multiBrand]);

  const brandCount = new Set(ads.map((a) => a.brand_id).filter(Boolean)).size;

  return (
    <>
      <AdGrid ads={ads} />
      <div ref={sentinel} className="flex h-20 items-center justify-center text-sm text-muted-foreground">
        {loading ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Loading more ads…
          </span>
        ) : done ? (
          <span>
            {params.brandId
              ? `${ads.length.toLocaleString()} creatives shown.`
              : `${ads.length.toLocaleString()} creatives across ${brandCount.toLocaleString()} ${brandCount === 1 ? "brand" : "brands"} shown. Press New batch or Discover new brands to explore more.`}
          </span>
        ) : null}
      </div>
    </>
  );
}
