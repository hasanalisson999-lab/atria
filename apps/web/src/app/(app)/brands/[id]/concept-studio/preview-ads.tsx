"use client";


import { DisplayNumber } from "./display-number";
import { useEffect, useMemo, useRef, useState } from "react";
import { Shuffle, Loader2, Film, Image as ImageIcon, Layers3, ArrowDownWideNarrow, Clock3, Sparkles } from "lucide-react";
import { FacebookLogo, InstagramLogo, TikTokLogo } from "@/components/icons/brand-marks";
import { toast } from "sonner";
import { nextFeedBatch } from "@/lib/feed-batch";
import { useUrlState } from "@/lib/url-state";
import { AdGrid } from "@/components/feed/ad-grid";
import type { FeedAd } from "@/lib/server/ads";
import { cn } from "@/lib/utils";
import { uniqueAdRows } from "@/lib/ad-dedupe";
import { interleaveCreativeVariety } from "@/lib/creative-variety";

type Platform = "all" | "meta" | "tiktok";
type FormatFilter = "all" | "video" | "image";
type Sort = "fresh" | "newest" | "longest";
type BrandCounts = { all: number; meta: number; tiktok: number; video?: number; image?: number };

const isTikTok = (a: FeedAd) => a.platforms.includes("tiktok");

function Segmented<T extends string>({ id, value, options, onChange }: { id: string; value: T; options: { v: T; label: string; n?: number }[]; onChange: (v: T) => void }) {
  const icon = (v: string) => {
    if (v === "meta") return <span className="flex items-center gap-0.5"><FacebookLogo className="size-4" /><InstagramLogo className="size-4" /></span>;
    if (v === "tiktok") return <TikTokLogo className="size-4" />;
    if (v === "all" && id === "brand-platform") return <Layers3 className="size-4" />;
    if (v === "video") return <Film className="size-4" />;
    if (v === "image") return <ImageIcon className="size-4" />;
    if (v === "fresh") return <Sparkles className="size-4" />;
    if (v === "newest") return <ArrowDownWideNarrow className="size-4" />;
    if (v === "longest") return <Clock3 className="size-4" />;
    return null;
  };
  return <div className="bp-filtergroup" role="group" aria-label={id === "brand-platform" ? "Platform" : id === "brand-format" ? "Format" : "Sort"}>
    <span className="bp-control-label">{id === "brand-platform" ? "Platform" : id === "brand-format" ? "Format" : "Sort by"}</span>
    <div className="bp-filter-options">
      {options.map(o => <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)} className={cn("bp-filter", value === o.v && "bp-filter-active")}>
        {icon(o.v)} <span>{o.label}</span>{o.n != null && <span className="bp-filter-count"><DisplayNumber value={o.n} size="mini" compact/></span>}
      </button>)}
    </div>
  </div>;
}

/** Every ad of a brand, across Facebook/Instagram and TikTok, filtered and sorted instantly. */
export function BrandAds({ ads, brandId, total, counts: initialCounts }: { ads: FeedAd[]; brandId?: string; total?: number; counts?: BrandCounts }) {
  const [pool, setPool] = useState(() => uniqueAdRows(ads));
  const [poolDirty, setPoolDirty] = useState(false);
  const pageOffset = useRef(ads.length);
  const [seed, setSeed] = useState("initial");
  const [firstId, setFirstId] = useState<string | null>(null);
  const [visible, setVisible] = useState(100);
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(total ?? ads.length);
  const [fetchedCounts, setFetchedCounts] = useState<BrandCounts | undefined>(initialCounts);
  const counts = fetchedCounts ?? initialCounts;
  const [exhausted, setExhausted] = useState(false);
  const [platform, setPlatform] = useUrlState<Platform>("platform", "all", ["all", "meta", "tiktok"]);
  const [format, setFormat] = useUrlState<FormatFilter>("format", "all", ["all", "video", "image"]);
  const [sort, setSort] = useUrlState<Sort>("sort", "fresh", ["fresh", "newest", "longest"]);
  const version = useRef(0);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const skipInitialFetchRef = useRef(ads.length > 0);
  const isDefaultView = platform === "all" && format === "all" && sort === "fresh" && seed === "initial";
  const effectivePool = useMemo(() => {
    if (!poolDirty && isDefaultView && ads.length >= pool.length) return uniqueAdRows(ads);
    return pool;
  }, [poolDirty, isDefaultView, ads, pool]);
  const effectiveAvailable = Math.max(available, total ?? 0, effectivePool.length);

  const fetchPage = async (offset: number, nextSeed = seed, nextSort = sort, signal?: AbortSignal) => {
    const formatParam = format !== "all" ? `&format=${format}` : "";
    const response = await fetch(`/api/brands/${brandId}/ads?limit=100&offset=${offset}&seed=${nextSeed}&sort=${nextSort}&platform=${platform}${formatParam}`, { signal });
    const result = await response.json() as { ads?: FeedAd[]; total?: number; counts?: BrandCounts; error?: string };
    if (!response.ok || !result.ads) throw new Error(result.error ?? "Could not load creatives");
    return { ads: result.ads, total: result.total ?? 0, counts: result.counts };
  };

  useEffect(() => {
    if (!brandId) return;
    // Skip redundant client-side refetch on initial mount when SSR already delivered live ads!
    if (skipInitialFetchRef.current && isDefaultView) {
      skipInitialFetchRef.current = false;
      return;
    }
    skipInitialFetchRef.current = false;
    const controller = new AbortController();
    const request = ++version.current;
    const t = setTimeout(() => {
      setBusy(true);
      void fetchPage(0, seed, sort, controller.signal).then(r => {
        if (request !== version.current || controller.signal.aborted) return;
        pageOffset.current = r.ads.length;
        setExhausted(r.ads.length === 0 || r.ads.length >= r.total);
        setPoolDirty(true);
        setPool(uniqueAdRows(r.ads)); setAvailable(r.total); if (r.counts) setFetchedCounts(r.counts); setVisible(100);
      }).catch(e => {
        if (controller.signal.aborted || (e instanceof Error && e.name === "AbortError")) return;
        toast.error(e instanceof Error ? e.message : "Could not load creatives");
      }).finally(() => { if (request === version.current) setBusy(false); });
    }, 0);
    return () => { clearTimeout(t); controller.abort(); };
    // The current sort, platform, format, and seed define the server query (do not reset on parent re-renders).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, sort, platform, format, seed]);
  const list = useMemo(() => {
    const f = effectivePool.filter((a) => {
      const okPlatform = platform === "all" || (platform === "tiktok" ? isTikTok(a) : !isTikTok(a));
      const okFormat = format === "all" || (format === "video" ? a.format === "video" : a.format !== "video");
      return okPlatform && okFormat;
    });
    if (sort === "fresh") {
      const rank = (id: string) => { let h = 2166136261; for (const c of id + seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
      const ranked = [...f].sort((a, b) => (a.id === firstId ? -1 : b.id === firstId ? 1 : rank(a.id) - rank(b.id)));
      return interleaveCreativeVariety(ranked, { multiBrand: false });
    }
    return [...f].sort((a, b) => sort === "longest" ? (b.days_running ?? 0) - (a.days_running ?? 0) : (b.start_date ?? "").localeCompare(a.start_date ?? ""));
  }, [effectivePool, platform, format, sort, seed, firstId]);
  const shuffle = () => {
    setBusy(true);
    try {
      const next = nextFeedBatch(seed);
      setFirstId(list[1]?.id ?? null);
      setSeed(next); setSort("fresh"); setVisible(100);
    }
    catch { toast.error("Could not load a new batch"); }
    finally { setBusy(false); }
  };
  const hasMore = visible < list.length || (!exhausted && effectivePool.length < effectiveAvailable);
  const more = async () => {
    if (busy) return;
    if (visible < effectivePool.length) { setVisible((n) => n + 100); return; }
    if (!brandId) return;
    if (exhausted) return;
    setBusy(true);
    const request = version.current;
    try {
      const nextOffset = Math.max(pageOffset.current, effectivePool.length);
      const result = await fetchPage(nextOffset);
      if (request !== version.current) return;
      pageOffset.current = nextOffset + result.ads.length;
      setExhausted(result.ads.length === 0 || pageOffset.current >= result.total);
      setPoolDirty(true);
      setPool(uniqueAdRows([...effectivePool, ...result.ads])); setAvailable(result.total); setVisible((n) => n + 100);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not load more creatives"); }
    finally { if (request === version.current) setBusy(false); }
  };

  // Auto-load next batch seamlessly as the user scrolls toward the end of the brand's creative library.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || busy) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void more();
      },
      { rootMargin: "500px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, busy, pool.length, visible]);

  return (
    <div className="flex flex-col gap-5">
      <div className="bp-library-heading"><div><span className="studio-index">SECTION 01</span><h2>The creative library.</h2><p>Explore the brand’s ads, in their original format.</p></div><span className="bp-library-count"><DisplayNumber value={counts?.all ?? total ?? ads.length} size="small"/> creatives</span></div>
      <div className="bp-toolbar">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <Segmented
            id="brand-platform"
            value={platform}
            onChange={setPlatform}
            options={[
              { v: "all", label: "All", n: counts?.all },
              { v: "meta", label: "Facebook & Instagram", n: counts?.meta },
              { v: "tiktok", label: "TikTok", n: counts?.tiktok },
            ]}
          />
          <Segmented
            id="brand-format"
            value={format}
            onChange={setFormat}
            options={[
              { v: "all", label: "All formats" },
              { v: "video", label: "Videos", n: counts?.video },
              { v: "image", label: "Images", n: counts?.image },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Segmented
            id="brand-sort"
            value={sort}
            onChange={setSort}
            options={[
              { v: "fresh", label: "Fresh mix" },
              { v: "newest", label: "Newest first" },
              { v: "longest", label: "Longest running" },
            ]}
          />
          <button type="button" onClick={() => void shuffle()} disabled={busy} className="bp-primary">{busy ? <Loader2 className="size-4 animate-spin" /> : <Shuffle className="size-4" />} New batch</button>
        </div>
      </div>
      {list.length ? (
        <AdGrid key={`${platform}-${format}-${sort}-${seed}`} ads={list.slice(0, visible)} />
      ) : (
        <p className="rounded-2xl border p-8 text-center text-sm text-muted-foreground">
          {format === "video"
            ? "No video ads found for this filter."
            : platform === "tiktok"
              ? "No TikTok ads found for this brand."
              : "No creatives match this filter yet — new Facebook ads sync automatically in the background."}
        </p>
      )}
      {hasMore && (
        <div ref={sentinelRef} className="flex flex-col items-center gap-2 py-4">
          <button
            type="button"
            disabled={busy}
            onClick={() => void more()}
            className="bp-secondary"
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {busy
              ? "Loading more creatives…"
              : `Load more creatives (${Math.min(visible, list.length).toLocaleString()} of ${Math.max(effectiveAvailable, list.length).toLocaleString()})`}
          </button>
        </div>
      )}
    </div>
  );
}
