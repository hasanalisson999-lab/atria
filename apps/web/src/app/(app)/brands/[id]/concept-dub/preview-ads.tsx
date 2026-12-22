"use client";

import { recentCreatives } from "./recent";
import { SearchField } from "./controls";
import { useEffect, useMemo, useRef, useState } from "react";
import { Shuffle, Loader2, Film, Layers3, ArrowDownWideNarrow, ChevronDown } from "@/components/icons";
import { FacebookLogo, InstagramLogo, TikTokLogo } from "@/components/icons/brand-marks";
import { toast } from "sonner";
import { nextFeedBatch } from "@/lib/feed-batch";
import { useUrlState } from "@/lib/url-state";
import { AdGrid } from "@/components/feed/ad-grid";
import type { FeedAd } from "@/lib/server/ads";

import { uniqueAdRows } from "@/lib/ad-dedupe";
import { interleaveCreativeVariety } from "@/lib/creative-variety";

type Platform = "all" | "meta" | "tiktok";
type FormatFilter = "all" | "video" | "image";
type Sort = "fresh" | "newest" | "longest";
type BrandCounts = { all: number; meta: number; tiktok: number; video?: number; image?: number };

const isTikTok = (a: FeedAd) => a.platforms.includes("tiktok");

function FilterSelect<T extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: T;
  options: { v: T; label: string; n?: number }[];
  onChange: (v: T) => void;
}) {
  const label = id === "brand-platform" ? "Platform" : id === "brand-format" ? "Format" : "Sort";
  return (
    <label className="dub-filter">
      {id === "brand-platform" ? (
        value === "meta" ? (
          <span className="flex items-center gap-0.5">
            <FacebookLogo />
            <InstagramLogo />
          </span>
        ) : value === "tiktok" ? (
          <TikTokLogo />
        ) : (
          <Layers3 className="size-4" />
        )
      ) : id === "brand-format" ? (
        <Film className="size-4" />
      ) : (
        <ArrowDownWideNarrow className="size-4" />
      )}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.v} value={o.v}>
            {o.label}
            {o.n != null ? " (" + o.n.toLocaleString() + ")" : ""}
          </option>
        ))}
      </select>
      <ChevronDown className="size-3.5" />
    </label>
  );
}
/** Every ad of a brand, across Facebook/Instagram and TikTok, filtered and sorted instantly. */
export function BrandAds({
  ads,
  brandId,
  total,
  counts: initialCounts,
}: {
  ads: FeedAd[];
  brandId?: string;
  total?: number;
  counts?: BrandCounts;
}) {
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
  const [query, setQuery] = useUrlState<string>("q", "");
  const [status, setStatus] = useUrlState<string>("status", "all", ["all", "active", "recent"]);
  const filterKey = JSON.stringify([platform, format, sort, seed, query, status]);
  const [loadedKey, setLoadedKey] = useState(JSON.stringify(["all", "all", "fresh", "initial", "", "all"]));
  const pendingFilter = loadedKey !== filterKey;
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const version = useRef(0);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const skipInitialFetchRef = useRef(ads.length > 0);
  const isDefaultView =
    status === "all" && !query && platform === "all" && format === "all" && sort === "fresh" && seed === "initial";
  const effectivePool = useMemo(() => {
    if (!poolDirty && isDefaultView && ads.length >= pool.length) return uniqueAdRows(ads);
    return pool;
  }, [poolDirty, isDefaultView, ads, pool]);
  const effectiveAvailable = Math.max(available, effectivePool.length);

  const fetchPage = async (offset: number, nextSeed = seed, nextSort = sort, signal?: AbortSignal) => {
    if (brandId && status === "recent") {
      const result = await recentCreatives(brandId, offset, nextSort, nextSeed, platform, format, query);
      if (!result.ok) throw new Error(result.reason);
      return { ...result.data, counts: undefined };
    }
    const formatParam = format !== "all" ? `&format=${format}` : "";
    const response = await fetch(
      `/api/brands/${brandId}/ads?limit=100&offset=${offset}&seed=${nextSeed}&sort=${nextSort}&platform=${platform}${formatParam}&status=${status}&q=${encodeURIComponent(query.trim())}`,
      { signal },
    );
    const result = (await response.json()) as { ads?: FeedAd[]; total?: number; counts?: BrandCounts; error?: string };
    if (!response.ok || !result.ads) throw new Error(result.error ?? "Could not load creatives");
    return { ads: result.ads, total: result.total ?? 0, counts: result.counts };
  };

  useEffect(() => {
    if (!brandId) return;
    // Skip redundant client-side refetch on initial mount when SSR already delivered live ads!
    if (skipInitialFetchRef.current && isDefaultView) {
      return;
    }
    skipInitialFetchRef.current = false;
    const controller = new AbortController();
    const request = ++version.current;
    const t = setTimeout(
      () => {
        setBusy(true);
        setFailed(false);
        void fetchPage(0, seed, sort, controller.signal)
          .then((r) => {
            if (request !== version.current || controller.signal.aborted) return;
            setLoadedKey(filterKey);
            pageOffset.current = r.ads.length;
            setExhausted(r.ads.length === 0 || r.ads.length >= r.total);
            setPoolDirty(true);
            setPool(uniqueAdRows(r.ads));
            setAvailable(r.total);
            if (r.counts) setFetchedCounts(r.counts);
            setVisible(100);
          })
          .catch((e) => {
            if (controller.signal.aborted || (e instanceof Error && e.name === "AbortError")) return;
            setFailed(true);
            toast.error(e instanceof Error ? e.message : "Could not load creatives");
          })
          .finally(() => {
            if (request === version.current) setBusy(false);
          });
      },
      query ? 250 : 0,
    );
    return () => {
      clearTimeout(t);
      controller.abort();
    };
    // The current sort, platform, format, and seed define the server query (do not reset on parent re-renders).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, sort, platform, format, seed, query, status, filterKey, retry]);
  const list = useMemo(() => {
    const f = effectivePool.filter((a) => {
      const okPlatform = platform === "all" || (platform === "tiktok" ? isTikTok(a) : !isTikTok(a));
      const okFormat = format === "all" || (format === "video" ? a.format === "video" : a.format !== "video");
      return okPlatform && okFormat && (status !== "active" || a.is_active);
    });
    if (sort === "fresh") {
      const rank = (id: string) => {
        let h = 2166136261;
        for (const c of id + seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
        return h >>> 0;
      };
      const ranked = [...f].sort((a, b) => (a.id === firstId ? -1 : b.id === firstId ? 1 : rank(a.id) - rank(b.id)));
      return interleaveCreativeVariety(ranked, { multiBrand: false });
    }
    return [...f].sort((a, b) =>
      sort === "longest"
        ? (b.days_running ?? 0) - (a.days_running ?? 0)
        : (b.start_date ?? "").localeCompare(a.start_date ?? ""),
    );
  }, [effectivePool, platform, format, sort, seed, firstId, status]);
  const shuffle = () => {
    setBusy(true);
    try {
      const next = nextFeedBatch(seed);
      setFirstId(list[1]?.id ?? null);
      setSeed(next);
      setSort("fresh");
      setVisible(100);
    } catch {
      toast.error("Could not load a new batch");
    } finally {
      setBusy(false);
    }
  };
  const hasMore =
    !pendingFilter && (visible < list.length || (!exhausted && effectivePool.length < effectiveAvailable));
  const more = async () => {
    if (busy) return;
    if (visible < list.length) {
      setVisible((n) => n + 100);
      return;
    }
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
      setPool(uniqueAdRows([...effectivePool, ...result.ads]));
      setAvailable(result.total);
      setVisible((n) => n + 100);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load more creatives");
    } finally {
      if (request === version.current) setBusy(false);
    }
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
      <div className="bp-toolbar">
        <SearchField value={query} onChange={setQuery} placeholder="Search creatives" />
        <FilterSelect
          id="brand-platform"
          value={platform}
          onChange={setPlatform}
          options={[
            { v: "all", label: "All platforms", n: counts?.all },
            { v: "meta", label: "Facebook & Instagram", n: counts?.meta },
            { v: "tiktok", label: "TikTok", n: counts?.tiktok },
          ]}
        />
        <FilterSelect
          id="brand-format"
          value={format}
          onChange={setFormat}
          options={[
            { v: "all", label: "All formats" },
            { v: "video", label: "Videos" },
            { v: "image", label: "Images" },
          ]}
        />

        <FilterSelect
          id="brand-sort"
          value={sort}
          onChange={setSort}
          options={[
            { v: "fresh", label: "Fresh mix" },
            { v: "newest", label: "Newest first" },
            { v: "longest", label: "Longest running" },
          ]}
        />
        <button type="button" onClick={() => void shuffle()} disabled={busy || pendingFilter} className="bp-primary">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Shuffle className="size-4" />} New batch
        </button>
      </div>
      {status !== "all" && (
        <div className="dub-tools">
          <button className="bp-secondary" onClick={() => setStatus("all")}>
            {status === "active" ? "Active now" : "Last 28 days"} ×
          </button>
          <p role="status">{busy || pendingFilter ? "Updating…" : available + " matching creatives"}</p>
        </div>
      )}
      {pendingFilter ? (
        failed && !busy ? (
          <button className="bp-secondary self-start" onClick={() => setRetry(retry + 1)}>
            Retry loading creatives
          </button>
        ) : (
          <p className="dub-empty" role="status">
            Loading creatives…
          </p>
        )
      ) : list.length ? (
        <AdGrid key={filterKey} ads={list.slice(0, visible)} />
      ) : (
        <p className="rounded-2xl border p-8 text-center text-sm text-muted-foreground">
          {busy
            ? "Loading creatives…"
            : query
              ? "No creatives match this search."
              : format === "video"
                ? "No video ads found for this filter."
                : platform === "tiktok"
                  ? "No TikTok ads found for this brand."
                  : "No creatives match these filters."}
        </p>
      )}
      {hasMore && (
        <div ref={sentinelRef} className="flex flex-col items-center gap-2 py-4">
          <button type="button" disabled={busy} onClick={() => void more()} className="bp-secondary">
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
