"use client";

import {
  ArrowUpRight,
  BadgeCheck,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  Search,
  Shuffle,
  Sparkles,
  X,
} from "@/components/icons";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CreatorPage, CreatorPost } from "@/app/api/creators/route";
import { useAdPanel } from "@/components/ad/ad-panel";
import { BrandAvatar } from "@/components/brand-avatar";
import { AutoBrandSync } from "@/components/brands/auto-brand-sync";
import { TrackButton } from "@/components/brands/track-button";
import { AdGrid } from "@/components/feed/ad-grid";
import { uniqueAdRows } from "@/lib/ad-dedupe";
import { interleaveCreativeVariety } from "@/lib/creative-variety";
import type { FeedAd } from "@/lib/server/ads";
import type { CompetitorMove, TrackingWindow } from "@/lib/server/tracking";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDay = (ts: number) => {
  const d = new Date(ts);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

type BrandCounts = { all: number; meta: number; tiktok: number; video?: number; image?: number };

const COUNTRY_NAMES: Record<string, string> = {
  US: "United States", CA: "Canada", GB: "United Kingdom", AU: "Australia", DE: "Germany",
  FR: "France", NL: "Netherlands", ES: "Spain", IT: "Italy", SE: "Sweden", NO: "Norway",
  DK: "Denmark", FI: "Finland", IE: "Ireland", NZ: "New Zealand", CH: "Switzerland",
  AT: "Austria", BE: "Belgium", PL: "Poland", MX: "Mexico", BR: "Brazil", JP: "Japan",
};

function AreaChart({
  values,
  color = "var(--c-green)",
  now,
  unit = "active",
}: {
  values: number[];
  color?: string;
  now: number;
  unit?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 320;
  const h = 96;
  const padTop = 12;
  const baseY = h;
  const pts = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const minVal = Math.min(...pts);
  const maxVal = Math.max(...pts);
  const spread = Math.max(maxVal - minVal, Math.max(1, maxVal * 0.18));
  const floor = Math.max(0, minVal - spread * 0.12);
  const denom = Math.max(1e-6, maxVal + spread * 0.08 - floor);

  const coords = pts.map((v, i) => ({
    x: (i / (pts.length - 1)) * w,
    y: maxVal === minVal ? baseY - 24 : Math.min(baseY - 4, Math.max(padTop, baseY - 6 - ((v - floor) / denom) * (baseY - padTop - 6))),
  }));

  let line = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(baseY - 4, Math.max(padTop, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(baseY - 4, Math.max(padTop, p2.y - (p3.y - p1.y) / 6));
    line += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  const area = `${line} L ${w} ${baseY} L 0 ${baseY} Z`;

  const hovered = hoverIdx !== null ? coords[hoverIdx] : null;
  const hoveredVal = hoverIdx !== null ? pts[hoverIdx] : null;
  const prevVal = hoverIdx !== null && hoverIdx > 0 ? pts[hoverIdx - 1] : null;
  const delta = hoveredVal !== null && prevVal !== null ? hoveredVal - prevVal : null;
  const hoveredDate = hoverIdx !== null ? fmtDay(now - (pts.length - 1 - hoverIdx) * DAY_MS) : null;
  const xPct = hovered ? (hovered.x / w) * 100 : 0;
  const yPct = hovered ? (hovered.y / h) * 100 : 0;

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHoverIdx(Math.round(ratio * (pts.length - 1)));
  };

  return (
    <div
      className="relative mt-auto h-[96px] w-full cursor-crosshair select-none"
      onMouseMove={handleMove}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <div className="size-full overflow-hidden rounded-b-2xl">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          preserveAspectRatio="none"
          className="block size-full"
          aria-hidden
        >
          <defs>
            <linearGradient id={`grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#grad-${uid})`} />
          <path d={line} fill="none" stroke={color} strokeWidth={2.25} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>

      {hovered && hoveredVal !== null && hoveredDate && (
        <>
          <div
            className="pointer-events-none absolute inset-y-0 w-px border-l border-foreground/25"
            style={{ left: `${xPct}%` }}
          />
          <span
            className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white shadow-sm dark:ring-border"
            style={{ left: `${xPct}%`, top: `${yPct}%`, backgroundColor: color }}
          />
          <div
            className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2 -translate-y-full rounded-lg bg-foreground px-3 py-1 text-xs font-medium whitespace-nowrap text-background shadow-lg tabular-nums"
            style={{ left: `${Math.min(82, Math.max(18, xPct))}%` }}
          >
            <span className="opacity-75">{hoveredDate}</span>
            <span className="mx-1.5 opacity-40">·</span>
            <span className="font-semibold">{hoveredVal.toLocaleString()} {unit}</span>
            {delta !== null && delta !== 0 && (
              <span className={cn("ml-1.5 tabular-nums text-xs", delta > 0 ? "text-ok" : "text-destructive")}>
                {delta > 0 ? `+${delta}` : delta}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function BarSpark({ values, now }: { values: number[]; now: number }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const bars = values.length > 0 ? values.slice(-16) : Array.from({ length: 14 }, () => 0);
  const maxVal = Math.max(1, ...bars);
  const hoveredVal = hoverIdx !== null ? (bars[hoverIdx] ?? 0) : null;
  const hoveredDate = hoverIdx !== null ? fmtDay(now - (bars.length - 1 - hoverIdx) * DAY_MS) : null;
  const xPct = hoverIdx !== null ? ((hoverIdx + 0.5) / bars.length) * 100 : 50;

  return (
    <div
      className="relative mt-auto flex h-[96px] w-full items-end gap-1.5 px-5 pb-3 select-none"
      onMouseLeave={() => setHoverIdx(null)}
    >
      {hoverIdx !== null && hoveredVal !== null && hoveredDate && (
        <div
          className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2 -translate-y-full rounded-lg bg-foreground px-3 py-1 text-xs font-medium whitespace-nowrap text-background shadow-lg tabular-nums"
          style={{ left: `${Math.min(82, Math.max(18, xPct))}%` }}
        >
          <span className="opacity-75">{hoveredDate}</span>
          <span className="mx-1.5 opacity-40">·</span>
          <span className="font-semibold">
            {hoveredVal > 0 ? `+${hoveredVal}` : "0"} {hoveredVal === 1 ? "creative" : "creatives"}
          </span>
        </div>
      )}
      {bars.map((v, i) => {
        const active = hoverIdx === i;
        return (
          <div
            key={i}
            onMouseEnter={() => setHoverIdx(i)}
            className={cn(
              "flex h-full flex-1 cursor-pointer items-end rounded-t-md transition-colors",
              active && "bg-black/[0.04] dark:bg-white/[0.04]",
            )}
          >
            <span
              className={cn(
                "w-full rounded-t-md transition-all duration-150",
                v > 0
                  ? active
                    ? "bg-pink shadow-xs"
                    : "bg-[var(--c-blue)]"
                  : active
                    ? "bg-black/20 dark:bg-white/25"
                    : "bg-black/[0.06] dark:bg-white/[0.07]",
                hoverIdx !== null && !active && "opacity-45",
              )}
              style={{ height: `${v > 0 ? Math.max(16, Math.round((v / maxVal) * 100)) : 5}%` }}
            />
          </div>
        );
      })}
    </div>
  );
}

export function DossierView({
  m,
  allBrandAds,
  now,
  onBack,
}: {
  m: CompetitorMove;
  allBrandAds: FeedAd[];
  now: number;
  onBack: () => void;
}) {
  const panel = useAdPanel();
  const [win, setWin] = useState<TrackingWindow>("30d");
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<"creatives" | "hooks">("creatives");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [platformFilter, setPlatformFilter] = useState<"all" | "meta" | "tiktok">("all");
  const [formatFilter, setFormatFilter] = useState<"all" | "video" | "image">("all");
  const [styleFilter, setStyleFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<"fresh" | "latest" | "longest">("fresh");
  const [seed, setSeed] = useState<string>(() => `mix${m.id.slice(0, 6)}`);
  const [creators, setCreators] = useState<CreatorPost[] | null>(null);
  const [creatorsLoading, setCreatorsLoading] = useState(true);
  const [activeCreator, setActiveCreator] = useState<CreatorPost | null>(null);
  const [brokenCovers, setBrokenCovers] = useState<Record<string, boolean>>({});

  // Full server-backed creative library for this brand — starts immediately with SSR creatives (zero loading flash!)
  const [pool, setPool] = useState<FeedAd[]>(() => uniqueAdRows(allBrandAds));
  const [totalAvailable, setTotalAvailable] = useState<number>(Math.max(m.total_ads, allBrandAds.length));
  const [counts, setCounts] = useState<BrandCounts | null>(null);
  const [adsLoading, setAdsLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const offsetRef = useRef(allBrandAds.length);
  const reqVersionRef = useRef(0);
  const hydratedBrandRef = useRef<string | null>(allBrandAds.length > 0 ? m.id : null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadBrandPage = async (offset: number, replace: boolean, signal?: AbortSignal) => {
    const version = replace ? ++reqVersionRef.current : reqVersionRef.current;
    setAdsLoading(true);
    try {
      const params = new URLSearchParams({
        limit: "100",
        offset: String(offset),
        sort: sort === "longest" ? "longest" : sort === "latest" ? "newest" : "fresh",
        seed,
        platform: platformFilter,
      });
      if (formatFilter !== "all") params.set("format", formatFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (styleFilter) params.set("style", styleFilter);
      if (search.trim()) params.set("q", search.trim());
      const res = await fetch(`/api/brands/${m.id}/ads?${params.toString()}`, { signal });
      if (!res.ok) return;
      const json = (await res.json()) as { ads?: FeedAd[]; total?: number; counts?: BrandCounts };
      if (version !== reqVersionRef.current || signal?.aborted) return;
      const rawBatch = json.ads ?? [];
      const batch = sort === "fresh" ? interleaveCreativeVariety(rawBatch, { multiBrand: false }) : rawBatch;
      offsetRef.current = offset + rawBatch.length;
      const nextTotal = json.total ?? rawBatch.length;
      setTotalAvailable(nextTotal);
      if (json.counts) setCounts(json.counts);
      setExhausted(rawBatch.length === 0 || offsetRef.current >= nextTotal);
      setPool((prev) => (replace ? uniqueAdRows(batch) : uniqueAdRows([...prev, ...batch])));
    } catch {
      // Ignore abort / transient errors cleanly
    } finally {
      if (version === reqVersionRef.current) setAdsLoading(false);
    }
  };

  // Hydrate full brand creative pages whenever filters/sort/search change; initial default view renders SSR ads at 0ms!
  useEffect(() => {
    const isDefaultView =
      statusFilter === "all" &&
      platformFilter === "all" &&
      formatFilter === "all" &&
      !styleFilter &&
      !search.trim() &&
      sort === "fresh" &&
      seed === `mix${m.id.slice(0, 6)}`;
    if (isDefaultView && hydratedBrandRef.current === m.id && allBrandAds.length > 0) {
      hydratedBrandRef.current = "__done__";
      // Silently top up remaining ads beyond the initial SSR batch without flashing or clearing visible ads.
      if (m.total_ads > allBrandAds.length) {
        const controller = new AbortController();
        const t = setTimeout(() => {
          void loadBrandPage(allBrandAds.length, false, controller.signal);
        }, 0);
        return () => {
          clearTimeout(t);
          controller.abort();
        };
      }
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      offsetRef.current = 0;
      void loadBrandPage(0, true, controller.signal);
    }, search.trim() ? 220 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, statusFilter, platformFilter, formatFilter, styleFilter, sort, seed, search]);

  const hasMoreAds = !exhausted && pool.length < totalAvailable;

  // Seamless infinite scroll to show EVERY creative of the brand
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMoreAds || adsLoading || activeTab !== "creatives") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadBrandPage(offsetRef.current, false);
      },
      { rootMargin: "500px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMoreAds, adsLoading, activeTab, pool.length]);

  useEffect(() => {
    let live = true;
    fetch(`/api/creators?q=${encodeURIComponent(m.name)}`)
      .then((r) => (r.ok ? (r.json() as Promise<CreatorPage>) : null))
      .then((json) => {
        if (!live) return;
        setCreators(json?.posts ?? []);
      })
      .catch(() => {
        if (live) setCreators([]);
      })
      .finally(() => {
        if (live) setCreatorsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [m.name]);

  const wm = m.windows[win];

  // Media mix breakdown
  const mediaMix = useMemo(() => {
    const items = [
      { id: "video", label: "Video", count: m.mix.video ?? 0, icon: Film },
      { id: "image", label: "Image", count: (m.mix.image ?? 0) + (m.mix.carousel ?? 0) + (m.mix.dynamic ?? 0), icon: ImageIcon },
    ].filter((x) => x.count > 0);
    const total = Math.max(1, items.reduce((s, x) => s + x.count, 0));
    return items.map((x) => ({ ...x, pct: Math.round((x.count / total) * 100) }));
  }, [m.mix]);

  // Target countries from actual brand ads
  const countries = useMemo(() => {
    const map = new Map<string, number>();
    const sourceAds = pool.length ? pool : allBrandAds;
    for (const ad of sourceAds) {
      for (const c of ad.countries ?? []) {
        map.set(c, (map.get(c) ?? 0) + 1);
      }
    }
    const sorted = [...map.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 3);
    const rest = sorted.slice(3).reduce((s, [, n]) => s + n, 0);
    const total = Math.max(1, sourceAds.length);
    const rows = top.map(([code, count]) => ({
      code,
      label: COUNTRY_NAMES[code] ?? code,
      count,
      pct: Math.min(100, Math.round((count / total) * 100)),
    }));
    if (rest > 0) rows.push({ code: "OTHER", label: "Other", count: rest, pct: Math.min(100, Math.round((rest / total) * 100)) });
    return rows;
  }, [pool, allBrandAds]);

  // Landing pages
  const landingTotal = Math.max(1, m.topLandings.reduce((s, l) => s + l.count, 0));

  // Visual formats with exact matched real creative previews from tracking.ts (never random!)
  const visualFormats = useMemo(() => {
    return m.styleMix.filter((s) => s.count > 0 && s.previews.length > 0).slice(0, 10);
  }, [m.styleMix]);

  const filteredAds = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = pool.filter((a) => {
      if (statusFilter === "active" && !a.is_active) return false;
      if (statusFilter === "inactive" && a.is_active) return false;
      if (platformFilter === "tiktok" && !a.platforms.includes("tiktok")) return false;
      if (platformFilter === "meta" && a.platforms.includes("tiktok")) return false;
      if (formatFilter === "video" && a.format !== "video" && !a.video_url) return false;
      if (formatFilter === "image" && (a.format === "video" || !!a.video_url)) return false;
      if (q) {
        const hay = `${a.body_text ?? ""} ${a.headline ?? ""} ${a.landing_domain ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sort === "fresh") return list;
    return [...list].sort((a, b) =>
      sort === "longest"
        ? (b.days_running ?? 0) - (a.days_running ?? 0)
        : (b.start_date ?? "").localeCompare(a.start_date ?? ""),
    );
  }, [pool, statusFilter, platformFilter, formatFilter, search, sort]);

  const totalFetchedCreatives = Math.max(m.total_ads, counts?.all ?? 0);

  return (
    <div className="flex flex-col gap-6 pb-10">
      {/* Top Breadcrumb + Search + Following Bar (Image 1) */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <BrandAvatar name={m.name} src={m.logo_url} fallbackSrc={m.logo_small} domain={m.domain} className="size-9" />
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center gap-1.5 text-base">
              <button type="button" onClick={onBack} className="font-medium text-muted-foreground transition-colors hover:text-foreground">
                Following
              </button>
              <span className="text-muted-foreground/60">›</span>
              <h1 className="truncate font-medium tracking-[-0.02em] text-foreground">{m.name}</h1>
              {m.verified && <BadgeCheck className="size-4 shrink-0 text-[var(--brand-accent)]" />}
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {m.domain && (
                <a href={`https://${m.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                  <Globe className="size-3" />
                  {m.domain}
                </a>
              )}
              <Link href={`/brands/${m.id}`} className="inline-flex items-center gap-0.5 hover:text-foreground hover:underline">
                Full brand page <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </div>
        </div>

        <div className="relative w-full max-w-[320px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${m.name} creatives…`}
            className="h-9 w-full rounded-lg border border-border/75 bg-surface/80 pr-8 pl-9 text-[13px] text-foreground outline-none focus:border-foreground/30 focus:bg-card"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Clear" className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1 rounded-xl border border-border/75 bg-surface/60 p-1 text-xs sm:inline-flex">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-card px-3 py-1 font-semibold text-foreground shadow-2xs tabular-nums">
              <span className="size-1.5 rounded-full bg-ok" />
              {totalFetchedCreatives.toLocaleString()} Creatives
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 font-medium text-muted-foreground tabular-nums">
              {m.live.toLocaleString()} Live
            </span>
          </div>
          <AutoBrandSync
            brandId={m.id}
            syncedAt={m.synced_at}
            loadableCount={totalFetchedCreatives}
            onSynced={() => {
              offsetRef.current = 0;
              void loadBrandPage(0, true);
            }}
          />
          <TrackButton brandId={m.id} status="tracked" size="sm" />
        </div>
      </header>

      {/* Row 1: Borderless Interactive Analytics Panels — Creatives library | Creative velocity | Momentum & signal */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex min-h-[208px] flex-col rounded-2xl bg-surface dark:bg-card">
          <div className="flex items-start justify-between gap-2 px-5 pt-5 pb-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Creatives · {wm.activeNow.toLocaleString()} active right now
              </p>
              <div className="mt-1.5 flex items-baseline gap-3">
                <span className="inline-flex items-center gap-2 font-display text-2xl font-medium tracking-[-0.02em] text-foreground tabular-nums">
                  <span className="size-2 rounded-full bg-ok" />
                  {totalFetchedCreatives.toLocaleString()}
                </span>
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
                    wm.activeDelta > 0
                      ? "bg-ok-soft text-ok"
                      : wm.activeDelta < 0
                        ? "bg-destructive/12 text-destructive"
                        : "bg-black/[0.05] text-muted-foreground dark:bg-white/[0.08]",
                  )}
                >
                  {wm.activeDelta > 0 ? `+${wm.activeDelta}` : wm.activeDelta} active ({wm.days}d)
                </span>
              </div>
            </div>
            <div className="inline-flex rounded-lg bg-background/80 p-0.5 text-xs dark:bg-white/[0.06]">
              {(["7d", "14d", "30d"] as TrackingWindow[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWin(w)}
                  className={cn(
                    "rounded-md px-2 py-0.5 font-medium uppercase transition-colors",
                    win === w ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
          <AreaChart values={wm.activeSeries} color={wm.activeDelta < 0 ? "var(--c-red)" : "var(--c-green)"} now={now} />
        </div>

        <div className="flex min-h-[208px] flex-col rounded-2xl bg-surface dark:bg-card">
          <div className="flex items-start justify-between gap-2 px-5 pt-5 pb-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Creative velocity</p>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-display text-2xl font-medium tracking-[-0.02em] text-pink-ink tabular-nums">
                  +{wm.velocityNew.toLocaleString()}
                </span>
                <span className="text-xs text-muted-foreground">launched in {wm.days}d</span>
              </div>
            </div>
            <span className="rounded-md bg-background/80 px-2 py-0.5 tabular-nums text-xs font-medium text-muted-foreground dark:bg-white/[0.06]">
              {win}
            </span>
          </div>
          <BarSpark values={wm.velocitySeries} now={now} />
        </div>

        <div className="flex min-h-[208px] flex-col rounded-2xl bg-surface dark:bg-card">
          <div className="px-5 pt-5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">Momentum &amp; signal</p>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold capitalize",
                  m.momentum === "scaling"
                    ? "bg-ok-soft text-ok"
                    : m.momentum === "diving"
                      ? "bg-destructive/12 text-destructive"
                      : m.momentum === "testing"
                        ? "bg-pink-soft text-pink-ink"
                        : "bg-pink-soft text-pink-ink",
                )}
              >
                <Sparkles className="size-3" />
                {m.momentum}
              </span>
            </div>
            <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-foreground/85">{m.whyMoving}</p>
          </div>
          <AreaChart
            values={m.windows["30d"].activeSeries}
            color={m.momentum === "diving" ? "var(--c-red)" : m.momentum === "scaling" ? "var(--c-green)" : "var(--c-blue)"}
            now={now}
          />
        </div>
      </div>

      {/* Row 2: Borderless Breakdown Panels — Media mix | Target countries | Landing pages */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Media mix */}
        <div className="flex flex-col gap-4 rounded-2xl bg-surface p-5 dark:bg-card">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-medium text-foreground">Media mix</h2>
            {formatFilter !== "all" && (
              <button
                type="button"
                onClick={() => setFormatFilter("all")}
                className="text-xs font-medium text-pink-ink hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          {mediaMix.length > 0 ? (
            <div className="flex flex-col gap-3">
              {mediaMix.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => setFormatFilter((f) => (f === row.id ? "all" : (row.id as "video" | "image")))}
                  className={cn(
                    "group flex flex-col gap-1.5 rounded-xl p-2 text-left transition-colors",
                    formatFilter === row.id ? "bg-background shadow-xs dark:bg-white/[0.08]" : "hover:bg-background/60 dark:hover:bg-white/[0.04]",
                  )}
                >
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="inline-flex items-center gap-2 font-medium text-foreground">
                      <row.icon className="size-3.5 text-muted-foreground" />
                      {row.label}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      <strong className="font-semibold text-foreground">{row.count}</strong> · {row.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                    <div
                      className={cn("h-full rounded-lg transition-all", row.id === "video" ? "bg-pink" : "bg-pink")}
                      style={{ width: `${Math.max(4, row.pct)}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">No format data yet.</p>
          )}
        </div>

        {/* Target countries */}
        <div className="flex flex-col gap-4 rounded-2xl bg-surface p-5 dark:bg-card">
          <h2 className="text-[13px] font-medium text-foreground">Target countries</h2>
          {countries.length > 0 ? (
            <div className="flex flex-col gap-3">
              {countries.map((c) => (
                <div key={c.code} className="flex flex-col gap-1.5 px-1">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="inline-flex items-center gap-2 font-medium text-foreground">
                      <span className="rounded bg-background/85 px-1.5 py-0.5 tabular-nums text-xs font-semibold text-muted-foreground dark:bg-white/[0.08]">
                        {c.code === "OTHER" ? "ALL" : c.code}
                      </span>
                      {c.label}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      <strong className="font-semibold text-foreground">{c.count}</strong> · {c.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                    <div className="h-full rounded-lg bg-ok" style={{ width: `${Math.max(4, c.pct)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">Global / undisclosed markets.</p>
          )}
        </div>

        {/* Landing pages */}
        <div className="flex flex-col gap-4 rounded-2xl bg-surface p-5 dark:bg-card">
          <h2 className="text-[13px] font-medium text-foreground">Landing pages</h2>
          {m.topLandings.length > 0 ? (
            <div className="flex max-h-[172px] flex-col gap-3 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {m.topLandings.map((l) => {
                const share = Math.round((l.count / landingTotal) * 100);
                const fullUrl = m.domain ? `https://${m.domain}${l.path}` : undefined;
                return (
                  <div key={l.path} className="flex flex-col gap-1.5 rounded-xl px-1.5 py-1 transition-colors hover:bg-background/60 dark:hover:bg-white/[0.04]">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      {fullUrl ? (
                        <a
                          href={fullUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-foreground hover:text-pink-ink hover:underline"
                          title={fullUrl}
                        >
                          <span className="truncate">{m.domain}{l.path}</span>
                          <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                        </a>
                      ) : (
                        <span className="truncate font-medium text-foreground" title={l.path}>{l.path}</span>
                      )}
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        <strong className="font-semibold text-foreground">{l.count}</strong> · {share}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                      <div className="h-full rounded-lg bg-pink" style={{ width: `${Math.max(5, share)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">No landing paths recorded yet.</p>
          )}
        </div>
      </div>

      {/* Row 3: Visual Formats — Accurate Per-Style Bento Showcase Cards (bigger, clearer, real matched images/video frames) */}
      {visualFormats.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium text-foreground">Visual formats</h2>
            {styleFilter && (
              <button
                type="button"
                onClick={() => setStyleFilter(null)}
                className="inline-flex items-center gap-1 rounded-md bg-foreground px-2 py-0.5 text-xs font-medium text-background transition-opacity hover:opacity-85"
              >
                <span>Filtering: {visualFormats.find((v) => v.id === styleFilter)?.label ?? styleFilter}</span>
                <X className="size-3" />
              </button>
            )}
          </div>
          <div className="flex gap-4 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {visualFormats.map((vf) => {
              const active = styleFilter === vf.id;
              const hero = vf.previews[0] ?? null;
              const side1 = vf.previews[1] ?? null;
              const side2 = vf.previews[2] ?? null;
              const renderTile = (item: typeof hero, className: string) => {
                if (!item) return null;
                if (item.thumbnailUrl) {
                  return (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.thumbnailUrl}
                      alt={vf.label}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className={className}
                    />
                  );
                }
                if (item.videoUrl) {
                  return (
                    <video
                      src={`${item.videoUrl}#t=0.5`}
                      muted
                      playsInline
                      preload="metadata"
                      className={className}
                    />
                  );
                }
                return null;
              };
              return (
                <button
                  key={vf.id}
                  type="button"
                  onClick={() => setStyleFilter(active ? null : vf.id)}
                  className={cn(
                    "group flex w-[276px] shrink-0 flex-col gap-3 rounded-2xl p-3 text-left transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none",
                    active
                      ? "bg-surface ring-2 ring-pink dark:bg-surface-2"
                      : "bg-surface hover:bg-surface-2 dark:bg-card dark:hover:bg-surface-2",
                  )}
                >
                  {/* Uncropped Original-Aspect Preview Showcase (object-contain inside crisp neutral matte frames) */}
                  <div className={cn("grid h-[178px] w-full gap-2 overflow-hidden rounded-xl", side1 ? "grid-cols-2" : "grid-cols-1")}>
                    <div className="relative flex size-full items-center justify-center overflow-hidden rounded-lg bg-card p-1 ring-1 ring-border dark:bg-background">
                      {renderTile(hero, "max-h-full max-w-full rounded-md object-contain transition-transform duration-300 group-hover:scale-[1.02]")}
                      {hero?.isVideo && (
                        <span className="pointer-events-none absolute right-2 bottom-2 grid size-5 place-items-center rounded-md bg-black/65 text-white backdrop-blur-xs">
                          <Play className="ml-0.5 size-2.5 fill-current" />
                        </span>
                      )}
                    </div>
                    {side1 && (
                      <div className={cn("grid h-full gap-2", side2 ? "grid-rows-2" : "grid-rows-1")}>
                        <div className="relative flex size-full items-center justify-center overflow-hidden rounded-lg bg-card p-1 ring-1 ring-border dark:bg-background">
                          {renderTile(side1, "max-h-full max-w-full rounded-md object-contain transition-transform duration-300 group-hover:scale-[1.02]")}
                          {side1.isVideo && (
                            <span className="pointer-events-none absolute right-1.5 bottom-1.5 grid size-4 place-items-center rounded-md bg-black/65 text-white backdrop-blur-xs">
                              <Play className="ml-0.5 size-2 fill-current" />
                            </span>
                          )}
                        </div>
                        {side2 && (
                          <div className="relative flex size-full items-center justify-center overflow-hidden rounded-lg bg-card p-1 ring-1 ring-border dark:bg-background">
                            {renderTile(side2, "max-h-full max-w-full rounded-md object-contain transition-transform duration-300 group-hover:scale-[1.02]")}
                            {side2.isVideo && (
                              <span className="pointer-events-none absolute right-1.5 bottom-1.5 grid size-4 place-items-center rounded-md bg-black/65 text-white backdrop-blur-xs">
                                <Play className="ml-0.5 size-2 fill-current" />
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Clean Label + Accurate Share Pill */}
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-foreground">{vf.label}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {vf.count.toLocaleString()} {vf.count === 1 ? "creative" : "creatives"}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums",
                        active
                          ? "bg-pink text-white"
                          : "bg-card text-foreground shadow-2xs dark:bg-white/[0.08]",
                      )}
                    >
                      {vf.share}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Row 4: Inline Brand Creators — Clear HD Portrait Cards with Real Names, Roles & Instant Playback */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-medium text-foreground">Brand creators</h2>
          {creators && creators.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {creators.length} creator {creators.length === 1 ? "video" : "videos"}
            </span>
          )}
        </div>
        {creatorsLoading ? (
          <div className="flex items-center gap-3 overflow-hidden py-1">
            {Array.from({ length: 6 }).map((_, i) => (
              <span key={i} className="skeleton-shimmer h-[210px] w-[148px] shrink-0 rounded-2xl" />
            ))}
            <Loader2 className="ml-1 size-4 animate-spin text-muted-foreground" />
          </div>
        ) : creators && creators.length > 0 ? (
          <div className="flex items-stretch gap-3 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {creators.map((post) => {
              const displayName = post.name || post.handle.replace(/[._-]+/g, " ");
              const coverSrc = !brokenCovers[post.id] ? (post.cover || post.avatar) : undefined;
              const openCreator = () => {
                if (post.adId) {
                  const list = creators
                    .filter((c): c is CreatorPost & { adId: string } => !!c.adId)
                    .map((c) => ({ id: c.adId, thumbnail_url: c.cover ?? null }));
                  panel.open(post.adId, list);
                } else {
                  setActiveCreator(post);
                }
              };
              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={openCreator}
                  title={`${displayName} (@${post.handle}) — ${post.caption}`}
                  className="group flex w-[156px] shrink-0 flex-col gap-2 rounded-2xl bg-surface p-2 text-left transition-all duration-200 hover:-translate-y-0.5 hover:bg-surface-2 dark:bg-card dark:hover:bg-surface-2"
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-black/90">
                    {coverSrc ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverSrc}
                        alt={displayName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenCovers((prev) => ({ ...prev, [post.id]: true }))}
                        className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : post.videoUrl ? (
                      <video
                        src={`${post.videoUrl}#t=0.5`}
                        muted
                        playsInline
                        preload="metadata"
                        className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="grid size-full place-items-center bg-muted text-sm font-semibold text-muted-foreground">
                        {displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <span className="absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-black/65 text-white shadow-sm backdrop-blur-xs transition-transform group-hover:scale-110">
                      <Play className="ml-0.5 size-3 fill-current" />
                    </span>
                    {post.views !== undefined ? (
                      <span className="absolute bottom-2 left-2 rounded-md bg-black/65 px-2 py-0.5 tabular-nums text-xs font-medium text-white backdrop-blur-xs">
                        {Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(post.views)}
                      </span>
                    ) : post.daysRunning ? (
                      <span className="absolute bottom-2 left-2 rounded-md bg-black/65 px-2 py-0.5 tabular-nums text-xs font-medium text-white backdrop-blur-xs">
                        {post.daysRunning}d
                      </span>
                    ) : null}
                  </div>
                  <div className="flex min-w-0 flex-col px-0.5">
                    <span className="truncate text-[13px] font-semibold text-foreground">{displayName}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {post.role && post.source === "ugc_ad" ? post.role : `@${post.handle}`}
                    </span>
                  </div>
                </button>
              );
            })}
            <Link
              href={`/brands/${m.id}?tab=creators`}
              title="Explore more creators"
              className="flex w-[112px] shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-surface text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground dark:bg-card dark:hover:bg-surface-2"
            >
              <span className="grid size-10 place-items-center rounded-lg bg-background/80 dark:bg-white/[0.08]">
                <ArrowUpRight className="size-4" />
              </span>
              <span>See all</span>
            </Link>
          </div>
        ) : (
          <p className="rounded-2xl bg-surface px-4 py-3 text-xs text-muted-foreground dark:bg-card">
            No creator videos found for {m.name} yet — new creator &amp; UGC creatives sync automatically.
          </p>
        )}
      </section>

      {/* Inline Creator Video Modal */}
      {activeCreator && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setActiveCreator(null)}
        >
          <div
            className="flex w-full max-w-md flex-col gap-3 rounded-2xl border bg-card p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold">@{activeCreator.handle}</span>
              <button
                type="button"
                onClick={() => setActiveCreator(null)}
                aria-label="Close"
                className="grid size-8 place-items-center rounded-full hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>
            <iframe
              className="aspect-[9/16] max-h-[70dvh] w-full rounded-xl bg-black"
              title={`TikTok by @${activeCreator.handle}`}
              src={`https://www.tiktok.com/player/v1/${activeCreator.id}?rel=0`}
              allow="fullscreen"
              allowFullScreen
            />
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="line-clamp-1">{activeCreator.caption}</span>
              <a
                href={`https://www.tiktok.com/@${activeCreator.handle}/${activeCreator.photo ? "photo" : "video"}/${activeCreator.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground hover:underline"
              >
                Open on TikTok <ArrowUpRight className="size-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Row 5: Creatives | Hooks tabs + Full Scrollable Masonry Ad Grid (Image 3) */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-2">
          <div className="flex items-center gap-5 text-sm">
            <button
              type="button"
              onClick={() => setActiveTab("creatives")}
              className={cn(
                "relative pb-2 font-semibold transition-colors",
                activeTab === "creatives" ? "text-foreground after:absolute after:inset-x-0 after:-bottom-[9px] after:h-0.5 after:bg-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Creatives
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("hooks")}
              className={cn(
                "relative pb-2 font-semibold transition-colors",
                activeTab === "hooks" ? "text-foreground after:absolute after:inset-x-0 after:-bottom-[9px] after:h-0.5 after:bg-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Hooks ({m.topHooks.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg bg-muted/75 p-0.5">
              {(
                [
                  { id: "all", label: "All status" },
                  { id: "active", label: "Active" },
                  { id: "inactive", label: "Stopped" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={cn(
                    "rounded-md px-3 py-1 font-medium",
                    statusFilter === s.id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-lg bg-muted/75 p-0.5">
              {(
                [
                  { id: "all", label: "All", n: counts?.all },
                  { id: "meta", label: "Meta", n: counts?.meta },
                  { id: "tiktok", label: "TikTok", n: counts?.tiktok },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatformFilter(p.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium",
                    platformFilter === p.id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground",
                  )}
                >
                  <span>{p.label}</span>
                  {p.n != null && <span className="text-xs opacity-70 tabular-nums">{p.n.toLocaleString()}</span>}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-lg bg-muted/75 p-0.5">
              {(["all", "video", "image"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormatFilter(f)}
                  className={cn("rounded-md px-3 py-1 font-medium capitalize", formatFilter === f ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground")}
                >
                  {f === "all" ? "All formats" : `${f}s`}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSort((s) => (s === "fresh" ? "latest" : s === "latest" ? "longest" : "fresh"))}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border/80 bg-card px-2 font-medium text-foreground hover:bg-surface"
            >
              <Layers className="size-3 text-muted-foreground" />
              Sort: {sort === "fresh" ? "Fresh mix" : sort === "latest" ? "Latest" : "Longest running"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSort("fresh");
                setSeed(Date.now().toString(36));
              }}
              title="Shuffle creative variety"
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border/80 bg-card px-2 font-medium text-foreground hover:bg-surface"
            >
              <Shuffle className="size-3 text-muted-foreground" />
              Shuffle
            </button>
          </div>
        </div>

        {activeTab === "creatives" ? (
          filteredAds.length > 0 ? (
            <div className="flex flex-col gap-5">
              <AdGrid ads={filteredAds} />
              {hasMoreAds && (
                <div ref={sentinelRef} className="flex justify-center py-2">
                  <button
                    type="button"
                    disabled={adsLoading}
                    onClick={() => void loadBrandPage(offsetRef.current, false)}
                    className="inline-flex items-center gap-2 rounded-lg border border-border/80 bg-card px-5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-surface disabled:opacity-60"
                  >
                    {adsLoading && <Loader2 className="size-3.5 animate-spin" />}
                    {adsLoading
                      ? "Loading more creatives…"
                      : `Load more creatives (${filteredAds.length.toLocaleString()} of ${totalAvailable.toLocaleString()})`}
                  </button>
                </div>
              )}
            </div>
          ) : adsLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading creatives…
            </div>
          ) : (
            <p className="rounded-2xl border py-12 text-center text-sm text-muted-foreground">
              No creatives match this filter. Try clearing the search or switching filters above.
            </p>
          )
        ) : m.topHooks.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {m.topHooks.map((h) => (
              <div key={h.adId} className="rounded-xl border border-border/75 bg-card p-4">
                <p className="text-sm font-medium text-foreground">&ldquo;{h.text}&rdquo;</p>
                <p className="mt-1.5 tabular-nums text-xs text-muted-foreground">
                  {h.days}d running · {h.isVideo ? "Video" : "Image"}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border py-10 text-center text-sm text-muted-foreground">No hooks extracted yet.</p>
        )}
      </section>
    </div>
  );
}
