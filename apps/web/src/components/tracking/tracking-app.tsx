"use client";

import { CATEGORIES } from "@signal/shared/catalog";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  Globe2,
  Layers,
  Lightbulb,
  Link2,
  ListFilter,
  Loader2,
  MoreVertical,
  Play,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { setBrandStatus } from "@/app/actions";
import type { StrategyBrief } from "@/app/api/tracking/brief/route";
import {
  addBrandFromMeta,
  searchAll,
  searchMetaPages,
  syncBrand,
  type MetaBrandResult,
  type SearchResults,
} from "@/app/search-actions";
import { useAdPanel } from "@/components/ad/ad-panel";
import { BrandAvatar } from "@/components/brand-avatar";
import { AutoBrandSync } from "@/components/brands/auto-brand-sync";
import { TrackButton } from "@/components/brands/track-button";
import { AdGrid } from "@/components/feed/ad-grid";
import { DossierView } from "@/components/tracking/brand-dossier";
import { MomentumPulse } from "@/components/tracking/momentum-pulse";
import { styleById } from "@/lib/ad-styles";
import type { FeedAd } from "@/lib/server/ads";
import type { BrandMomentum, CompetitorMove, StyleCount, TrackingWindow, WatchData } from "@/lib/server/tracking";
import { Hero } from "@/components/shell/hero";
import { Button } from "@/components/ui/button";
import { PickMenu, SearchField } from "@/components/ui/controls";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;
const DAY = 864e5;

const WINDOW_TABS: { id: TrackingWindow; label: string; phrase: string }[] = [
  { id: "24h", label: "24h", phrase: "last 24 hours" },
  { id: "7d", label: "7D", phrase: "last 7 days" },
  { id: "14d", label: "14D", phrase: "last 14 days" },
  { id: "30d", label: "30D", phrase: "last 30 days" },
];

type SortKey = "recent" | "active" | "velocity" | "growth" | "az";

const SORT_OPTIONS: { id: SortKey; label: string; phrase: string }[] = [
  { id: "recent", label: "Recently followed", phrase: "recently followed" },
  { id: "active", label: "Most active ads", phrase: "most active ads" },
  { id: "velocity", label: "Highest velocity", phrase: "highest creative velocity" },
  { id: "growth", label: "Fastest growth", phrase: "fastest active growth" },
  { id: "az", label: "A–Z", phrase: "alphabetical" },
];

type ActivityFilter = "all" | "active" | "launching" | "scaling" | "quiet";

const ACTIVITY_FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All activity levels" },
  { id: "active", label: "Has active ads" },
  { id: "launching", label: "New creatives in window" },
  { id: "scaling", label: "Scaling (3+ ad versions)" },
  { id: "quiet", label: "No active ads (0)" },
];

// ------------------------------------------------------------------ helpers

const compactNum = (n: number) =>
  Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

const ago = (iso: string | null, now: number) => {
  if (!iso) return "never";
  const d = Math.round((now - new Date(iso).getTime()) / DAY);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
const fmtDate = (d: Date) =>
  `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCDate()}`;
const weekStarts = (now: number) => Array.from({ length: 8 }, (_, i) => new Date(now - ((7 - i) * 7 + 6) * DAY));
const weekName = (i: number, starts: Date[]) => (i === 7 ? "Last 7 days" : `Week of ${fmtDate(starts[i]!)}`);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function categoryLabel(id: string | null): string | null {
  if (!id) return null;
  return CATEGORIES.find((c) => c.id === id)?.label ?? id.replace(/^\w/, (ch) => ch.toUpperCase());
}

function mixBrands(ads: FeedAd[]): FeedAd[] {
  const queues = new Map<string, FeedAd[]>();
  for (const a of ads) {
    const k = a.brand_id ?? a.brand_name ?? a.id;
    queues.set(k, [...(queues.get(k) ?? []), a]);
  }
  const lists = [...queues.values()];
  const out: FeedAd[] = [];
  for (let round = 0; out.length < ads.length; round++) {
    for (const l of lists) if (l[round]) out.push(l[round]!);
  }
  return out;
}

const FORMATS = [
  { key: "video", label: "Video" },
  { key: "image", label: "Image" },
  { key: "carousel", label: "Carousel" },
  { key: "dynamic", label: "Dynamic" },
] as const;
const mixTotal = (m: CompetitorMove) => FORMATS.reduce((n, f) => n + (m.mix?.[f.key] ?? 0), 0);

// ------------------------------------------------------------------ tooltip

function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; content: ReactNode } | null>(null);
  const bind = (content: ReactNode) => ({
    onMouseEnter: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, content }),
    onMouseMove: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, content }),
    onMouseLeave: () => setTip(null),
    onFocus: (e: React.FocusEvent) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setTip({ x: r.left + r.width / 2, y: r.top, content });
    },
    onBlur: () => setTip(null),
  });
  const node = tip ? (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[90] -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-lg bg-foreground px-3 py-1.5 text-xs whitespace-nowrap text-background shadow-lg"
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.content}
    </div>
  ) : null;
  return { bind, node };
}

// ------------------------------------------------------------------ Interactive Blue Vertical Velocity Bar Chart

function VelocityBarChart({ values, label, now }: { values: number[]; label: string; now: number }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const bars = values.length > 0 ? values.slice(-7) : [0, 0, 0, 0, 0, 0, 0];
  const maxVal = Math.max(1, ...bars);
  const hoveredVal = hoverIdx !== null ? (bars[hoverIdx] ?? 0) : null;
  const hoveredDate = hoverIdx !== null ? fmtDate(new Date(now - (bars.length - 1 - hoverIdx) * DAY)) : null;

  return (
    <div
      className="relative mt-2 flex h-[32px] w-full max-w-[168px] items-end gap-[5px]"
      role="img"
      aria-label={label}
      onMouseLeave={() => setHoverIdx(null)}
    >
      {hoverIdx !== null && hoveredVal !== null && hoveredDate && (
        <div
          className="pointer-events-none absolute -top-8 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-0.5 text-[11px] font-medium text-background shadow-md tabular-nums"
          style={{ left: `${Math.min(90, Math.max(10, ((hoverIdx + 0.5) / bars.length) * 100))}%` }}
        >
          {hoveredDate} · +{hoveredVal}
        </div>
      )}
      {bars.map((v, i) => {
        const pctH = v > 0 ? Math.max(18, Math.round((v / maxVal) * 100)) : 8;
        const active = hoverIdx === i;
        return (
          <div
            key={i}
            onMouseEnter={() => setHoverIdx(i)}
            className="flex h-full flex-1 items-end"
          >
            <span
              className={cn(
                "w-full rounded-t-sm transition-all duration-150",
                v > 0
                  ? active
                    ? "bg-pink"
                    : "bg-[var(--c-blue)]"
                  : active
                    ? "bg-muted-foreground/50 dark:bg-white/25"
                    : "bg-foreground/[0.07] dark:bg-white/[0.08]",
                hoverIdx !== null && !active && "opacity-45",
              )}
              style={{ height: `${pctH}%` }}
            />
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ Interactive Smooth Area Sparkline (100% real data)

function TrendSparkline({
  values,
  tone,
  label,
  now,
}: {
  values: number[];
  tone: "up" | "down" | "flat";
  label: string;
  now: number;
}) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 168;
  const h = 32;
  const padTop = 4;
  const padBot = 3;
  const baseY = h - padBot;

  const pts = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const minVal = Math.min(...pts);
  const maxVal = Math.max(...pts);
  const isFlat = maxVal === minVal;

  const stroke =
    tone === "up"
      ? "var(--c-green)"
      : tone === "down"
        ? "var(--c-red)"
        : "var(--input)";
  const darkStroke =
    tone === "up"
      ? ""
      : tone === "down"
        ? ""
        : "";

  const spread = Math.max(maxVal - minVal, Math.max(1, maxVal * 0.14));
  const floor = Math.max(0, minVal - spread * 0.12);
  const ceiling = maxVal + spread * 0.08;
  const denom = Math.max(1e-6, ceiling - floor);
  const usableH = baseY - padTop;

  const coords = pts.map((v, i) => ({
    x: (i / (pts.length - 1)) * w,
    y: isFlat ? baseY : Math.min(baseY, Math.max(padTop, baseY - ((v - floor) / denom) * usableH)),
  }));

  let linePath = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(baseY, Math.max(padTop, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(baseY, Math.max(padTop, p2.y - (p3.y - p1.y) / 6));
    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${w} ${baseY} L 0 ${baseY} Z`;
  const hovered = hoverIdx !== null ? coords[hoverIdx] : null;
  const hoveredVal = hoverIdx !== null ? pts[hoverIdx] : null;
  const hoveredDate = hoverIdx !== null ? fmtDate(new Date(now - (pts.length - 1 - hoverIdx) * DAY)) : null;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHoverIdx(Math.round(ratio * (pts.length - 1)));
  };

  return (
    <div className="relative mt-2 w-full max-w-[172px]">
      {hoverIdx !== null && hovered && hoveredVal !== null && hoveredDate && (
        <div
          className="pointer-events-none absolute -top-8 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-0.5 text-[11px] font-medium text-background shadow-md tabular-nums"
          style={{ left: `${Math.min(90, Math.max(10, (hovered.x / w) * 100))}%` }}
        >
          {hoveredDate} · {hoveredVal.toLocaleString()}
        </div>
      )}
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
        className="block w-full overflow-visible"
        aria-label={label}
        role="img"
      >
        <defs>
          <linearGradient id={`spk-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
            <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        {!isFlat && <path d={areaPath} fill={`url(#spk-${uid})`} />}
        <path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth={1.65}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={darkStroke}
        />
        {hovered && (
          <>
            <line
              x1={hovered.x}
              y1={0}
              x2={hovered.x}
              y2={baseY}
              stroke="currentColor"
              strokeOpacity={0.22}
              strokeWidth={1}
            />
            <circle cx={hovered.x} cy={hovered.y} r={3.2} fill={stroke} stroke="#ffffff" strokeWidth={1.5} />
          </>
        )}
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ Add Brand Modal

function AddBrandModal({
  open,
  onClose,
  followedIds,
}: {
  open: boolean;
  onClose: () => void;
  followedIds: Set<string>;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<SearchResults | null>(null);
  const [meta, setMeta] = useState<MetaBrandResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [metaLoading, setMetaLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const reqId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const runSearch = useCallback((value: string) => {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    const term = value.trim();
    const id = ++reqId.current;
    if (!term) {
      setRes(null);
      setMeta([]);
      setLoading(false);
      setMetaLoading(false);
      return;
    }
    setLoading(true);
    timer.current = setTimeout(async () => {
      try {
        const local = await searchAll(term);
        if (id !== reqId.current) return;
        setRes(local);
        setLoading(false);
        if (term.length >= 2) {
          setMetaLoading(true);
          const m = await searchMetaPages(term);
          if (id !== reqId.current) return;
          setMeta(m.ok ? m.brands : []);
          setMetaLoading(false);
        }
      } catch {
        if (id !== reqId.current) return;
        setLoading(false);
        setMetaLoading(false);
      }
    }, 180);
  }, []);

  async function followExisting(id: string, name: string) {
    if (busyKey) return;
    setBusyKey(`local:${id}`);
    try {
      const r = await setBrandStatus(id, "tracked");
      if (!r.ok) throw new Error(r.error);
      setAddedIds((prev) => ({ ...prev, [id]: true }));
      toast.success(`Now following ${name}`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Could not follow ${name}`);
    } finally {
      setBusyKey(null);
    }
  }

  async function followMeta(b: MetaBrandResult) {
    if (busyKey) return;
    setBusyKey(`meta:${b.name}`);
    const t = toast.loading(`Following ${b.name} and fetching ads…`);
    try {
      const r = await addBrandFromMeta({ pages: b.pages, name: b.name, niche: null });
      if (!r.ok) {
        toast.error(r.error, { id: t });
        return;
      }
      setAddedIds((prev) => ({ ...prev, [b.name]: true, [r.brandId]: true }));
      toast.success(
        `Now following ${b.name}${r.initialAds ? ` · ${r.initialAds} ads ready` : ""}`,
        { id: t },
      );
      router.refresh();
    } catch {
      toast.error(`Could not add ${b.name}`, { id: t });
    } finally {
      setBusyKey(null);
    }
  }

  if (!open) return null;

  const localIds = new Set((res?.brands ?? []).map((b) => b.id));
  const filteredMeta = meta.filter((m) => !m.known_brand_id || !localIds.has(m.known_brand_id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-[10vh] backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Add brand to Following"
    >
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.16, ease: EASE }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-border/80 bg-popover shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
          <div>
            <h2 className="text-base font-medium tracking-[-0.02em] text-foreground">Add brand to follow</h2>
            <p className="text-xs text-muted-foreground">Search your library or pull any brand live from Meta Ad Library</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => runSearch(e.target.value)}
              placeholder="Search brand name or domain (e.g. Altra Running, HOKA, Vuori)…"
              className="h-10 w-full rounded-lg border border-border/80 bg-surface/80 pr-9 pl-10 text-sm text-foreground outline-none transition-colors focus:border-foreground/30 focus:bg-background"
            />
            {(loading || metaLoading) && (
              <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            )}
          </div>

          <div className="mt-3 max-h-[360px] overflow-y-auto">
            {!q.trim() && (
              <div className="flex flex-col gap-2 py-4 text-center">
                <p className="text-xs text-muted-foreground">Start typing to find brands to track in real time.</p>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  {["Altra Running", "Vivobarefoot", "On Running", "Gymshark", "Glossier", "Oura"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => runSearch(preset)}
                      className="rounded-lg border border-border/75 bg-surface/70 px-3 py-1 text-xs font-medium text-foreground/85 transition-colors hover:border-foreground/30 hover:bg-surface"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {res && res.brands.length > 0 && (
              <div className="mb-3">
                <p className="px-2 pb-1.5 tabular-nums text-xs font-semibold text-muted-foreground">
                  In library
                </p>
                <ul className="flex flex-col gap-1">
                  {res.brands.slice(0, 8).map((b) => {
                    const isFollowing = followedIds.has(b.id) || b.status === "tracked" || !!addedIds[b.id];
                    const isBusy = busyKey === `local:${b.id}`;
                    return (
                      <li key={b.id} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-surface/75">
                        <BrandAvatar name={b.name} src={b.logo} fallbackSrc={b.logo_small} domain={b.domain} className="size-8 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{b.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {[categoryLabel(b.category), `${b.ads.toLocaleString()} ads`, b.domain].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isFollowing || !!busyKey}
                          onClick={() => void followExisting(b.id, b.name)}
                          className={cn(
                            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors",
                            isFollowing
                              ? "bg-muted text-muted-foreground"
                              : "bg-pink text-white hover:bg-pink disabled:opacity-50",
                          )}
                        >
                          {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : isFollowing ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                          {isFollowing ? "Following" : "Follow"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {(metaLoading || filteredMeta.length > 0) && (
              <div>
                <p className="flex items-center gap-1.5 px-2 pb-1.5 tabular-nums text-xs font-semibold text-muted-foreground">
                  <Globe2 className="size-3" /> Live on Meta Ad Library
                </p>
                {metaLoading && filteredMeta.length === 0 && (
                  <p className="px-2 py-2 text-xs text-muted-foreground">Searching Meta Ad Library for &ldquo;{q.trim()}&rdquo;…</p>
                )}
                <ul className="flex flex-col gap-1">
                  {filteredMeta.slice(0, 6).map((b) => {
                    const isFollowing =
                      (!!b.known_brand_id && (followedIds.has(b.known_brand_id) || b.known_brand_status === "tracked")) ||
                      !!addedIds[b.name];
                    const isBusy = busyKey === `meta:${b.name}`;
                    const avatarSrc = b.pages[0]?.page_id
                      ? `https://graph.facebook.com/${b.pages[0].page_id}/picture?type=large&width=200&height=200`
                      : b.image;
                    return (
                      <li key={b.name} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-surface/75">
                        <BrandAvatar name={b.name} src={avatarSrc} fallbackSrc={b.image} className="size-8 shrink-0 border-0 bg-transparent" />
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1 truncate text-sm font-medium text-foreground">
                            {b.name}
                            {b.verified && <BadgeCheck className="size-3.5 shrink-0 text-pink-ink" />}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {[b.category, b.likes ? `${compactNum(b.likes)} followers` : null].filter(Boolean).join(" · ") || "Meta Ad Library"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isFollowing || !!busyKey}
                          onClick={() => void followMeta(b)}
                          className={cn(
                            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors",
                            isFollowing
                              ? "bg-muted text-muted-foreground"
                              : "bg-pink text-white hover:bg-pink disabled:opacity-50",
                          )}
                        >
                          {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : isFollowing ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                          {isFollowing ? "Following" : "Follow"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {q.trim().length >= 2 && !loading && !metaLoading && (res?.brands.length ?? 0) === 0 && filteredMeta.length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No brands matched &ldquo;{q.trim()}&rdquo;. Try the exact brand name or domain.
              </p>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// ------------------------------------------------------------------ AI Vision Brief Card

function AiBriefPanel({
  brief,
  usedVision,
}: {
  brief: StrategyBrief;
  usedVision: boolean;
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-surface/70 p-5 dark:bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-foreground" />
          <h3 className="font-display text-base font-medium tracking-[-0.02em] text-foreground">{brief.headline}</h3>
        </div>
        {usedVision && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-ok">
            <Eye className="size-3" />
            AI Vision
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {brief.howItsGoing && (
          <div className="flex flex-col gap-1">
            <span className="tabular-nums text-xs font-semibold text-muted-foreground">How it&apos;s going</span>
            <p className="text-[13px] leading-relaxed text-foreground/90">{brief.howItsGoing}</p>
          </div>
        )}
        {brief.dominantPlaybook && (
          <div className="flex flex-col gap-1">
            <span className="tabular-nums text-xs font-semibold text-muted-foreground">Dominant playbook</span>
            <p className="text-[13px] leading-relaxed text-foreground/90">{brief.dominantPlaybook}</p>
          </div>
        )}
        {brief.whatTheyAreBuilding && (
          <div className="flex flex-col gap-1">
            <span className="tabular-nums text-xs font-semibold text-muted-foreground">What they&apos;re building</span>
            <p className="text-[13px] leading-relaxed text-foreground/90">{brief.whatTheyAreBuilding}</p>
          </div>
        )}
        {brief.counterMove && (
          <div className="flex flex-col gap-1">
            <span className="tabular-nums text-xs font-semibold text-ok">Your counter-move</span>
            <p className="text-[13px] leading-relaxed font-medium text-foreground">{brief.counterMove}</p>
          </div>
        )}
      </div>

      {brief.keyIdeas.length > 0 && (
        <div className="mt-4 border-t border-border/70 pt-3">
          <span className="tabular-nums text-xs font-semibold text-muted-foreground">Key ideas they&apos;re testing</span>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {brief.keyIdeas.map((idea, idx) => (
              <li key={idx} className="flex items-start gap-2 text-[13px] text-foreground/90">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-foreground/60" />
                <span>{idea}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Main Tracking App

export function TrackingApp({
  data,
  extras,
  now,
}: {
  data: WatchData;
  brandName: string | null;
  extras: ReactNode;
  now: number;
}) {
  const parts = usePathname().split("/").filter(Boolean);
  const sp = useSearchParams();
  const urlBrand = data.moves.find((m) => m.id === parts[1]) ?? null;
  const urlStyle = sp.get("style");
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(urlBrand?.id ?? null);
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(
    !urlBrand && urlStyle && data.overviewStyleMix.some((s) => s.id === urlStyle) ? urlStyle : null,
  );
  const [briefs, setBriefs] = useState<Record<string, { brief: StrategyBrief; usedVision: boolean }>>({});
  const [briefLoading, setBriefLoading] = useState<string | null>(null);

  const activeBrand = selectedBrandId ? data.moves.find((m) => m.id === selectedBrandId) ?? null : null;
  const activeStyle = selectedStyleId ? data.overviewStyleMix.find((s) => s.id === selectedStyleId) ?? null : null;
  const starts = weekStarts(now);

  useEffect(() => {
    const onPop = () => {
      const segs = window.location.pathname.split("/").filter(Boolean);
      const nextBrand = data.moves.find((m) => m.id === segs[1])?.id ?? null;
      const nextStyle = new URLSearchParams(window.location.search).get("style");
      setSelectedBrandId(nextBrand);
      setSelectedStyleId(nextStyle && data.overviewStyleMix.some((s) => s.id === nextStyle) ? nextStyle : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [data.moves, data.overviewStyleMix]);

  const selectBrand = (id: string | null) => {
    setSelectedStyleId(null);
    setSelectedBrandId(id);
    const url = id ? `/tracking/${id}` : "/tracking";
    if (window.location.pathname + window.location.search !== url) window.history.pushState(null, "", url);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const selectStyle = (styleId: string) => {
    setSelectedBrandId(null);
    setSelectedStyleId(styleId);
    const url = `/tracking?style=${encodeURIComponent(styleId)}`;
    if (window.location.pathname + window.location.search !== url) window.history.pushState(null, "", url);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  async function generateBrief(brandId?: string) {
    const key = brandId ?? "overview";
    if (briefLoading) return;
    setBriefLoading(key);
    try {
      const res = await fetch("/api/tracking/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brandId ? { brandId } : {}),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; brief?: StrategyBrief; usedVision?: boolean };
      if (!res.ok || !json.ok || !json.brief) {
        throw new Error(json.error ?? "Could not generate strategy brief.");
      }
      setBriefs((prev) => ({ ...prev, [key]: { brief: json.brief!, usedVision: !!json.usedVision } }));
      toast.success(json.usedVision ? "AI Vision strategy brief ready." : "Strategy brief generated.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not generate AI brief.");
    } finally {
      setBriefLoading(null);
    }
  }

  const viewKey = activeStyle ? `style:${activeStyle.id}` : activeBrand ? `brand:${activeBrand.id}` : "following";

  return (
    <div className="min-w-0">
      <motion.div
        key={viewKey}
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: EASE }}
      >
        {activeStyle ? (
          <AdStylePlaybook
            style={activeStyle}
            ads={data.styleAds[activeStyle.id] ?? []}
            hooks={data.overviewHooks.filter((h) => h.styles.includes(activeStyle.id))}
            moves={data.moves}
            onBack={() => selectBrand(null)}
            onSelectBrand={selectBrand}
          />
        ) : activeBrand ? (
          <DossierView
            m={activeBrand}
            allBrandAds={data.brandAds[activeBrand.id] ?? []}
            now={data.generatedAt}
            onBack={() => selectBrand(null)}
          />
        ) : (
          <FollowingDashboard
            data={data}
            onSelectBrand={selectBrand}
            onSelectStyle={selectStyle}
            briefEntry={briefs.overview ?? null}
            briefLoading={briefLoading === "overview"}
            onGenerateBrief={() => generateBrief()}
            extras={extras}
          />
        )}
      </motion.div>
    </div>
  );
}

// ------------------------------------------------------------------ Following Dashboard (Reference-Matched UI + 100% Real Data)

function FollowingDashboard({
  data,
  onSelectBrand,
  onSelectStyle,
  briefEntry,
  briefLoading,
  onGenerateBrief,
  extras,
}: {
  data: WatchData;
  onSelectBrand: (id: string) => void;
  onSelectStyle: (styleId: string) => void;
  briefEntry: { brief: StrategyBrief; usedVision: boolean } | null;
  briefLoading: boolean;
  onGenerateBrief: () => void;
  extras: ReactNode;
}) {
  const router = useRouter();
  const panel = useAdPanel();
  const searchRef = useRef<HTMLInputElement>(null);

  const [windowKey, setWindowKey] = useState<TrackingWindow>("7d");
  const [sortKey, setSortKey] = useState<SortKey>("recent");
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [momentumFilter, setMomentumFilter] = useState<BrandMomentum | "all">("all");
  const [styleFilter, setStyleFilter] = useState<string>("all");
  const [unfollowedIds, setUnfollowedIds] = useState<Record<string, boolean>>({});
  const [openPopover, setOpenPopover] = useState<"scope" | "filter" | "sort" | null>(null);
  const [openRowMenu, setOpenRowMenu] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const autoSyncedRef = useRef(false);

  // Automatic background refresh: silently queue up to 2 stale (>24h unsynced) followed brands on mount
  const staleMoves = useMemo(() => {
    const cutoffMs = data.generatedAt - 24 * 3600_000;
    return data.moves.filter(
      (m) => !unfollowedIds[m.id] && (!m.synced_at || new Date(m.synced_at).getTime() < cutoffMs),
    );
  }, [data.generatedAt, data.moves, unfollowedIds]);

  useEffect(() => {
    if (autoSyncedRef.current || staleMoves.length === 0) return;
    autoSyncedRef.current = true;
    // Automatically refresh up to 2 stale brands quietly in the background
    const targets = staleMoves.slice(0, 2);
    void Promise.allSettled(targets.map((m) => syncBrand(m.id))).then(() => {
      router.refresh();
    });
  }, [staleMoves, router]);

  const controlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !addModalOpen) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "Escape") {
        setOpenPopover(null);
        setOpenRowMenu(null);
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (controlsRef.current && !controlsRef.current.contains(target)) {
        setOpenPopover(null);
      }
      if (!target?.closest("[data-row-menu]")) {
        setOpenRowMenu(null);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [addModalOpen]);

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of data.moves) {
      if (unfollowedIds[m.id] || !m.category) continue;
      counts.set(m.category, (counts.get(m.category) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, count]) => ({ id, label: categoryLabel(id) ?? id, count }));
  }, [data.moves, unfollowedIds]);

  const followedIds = useMemo(
    () => new Set(data.moves.filter((m) => !unfollowedIds[m.id]).map((m) => m.id)),
    [data.moves, unfollowedIds],
  );

  const activeWindowMeta = WINDOW_TABS.find((t) => t.id === windowKey)!;
  const activeSortMeta = SORT_OPTIONS.find((s) => s.id === sortKey)!;

  const visibleMoves = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.moves.filter((m) => {
      if (unfollowedIds[m.id]) return false;
      if (categoryFilter !== "all" && m.category !== categoryFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.domain ?? ""} ${categoryLabel(m.category) ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const wm = m.windows[windowKey];
      if (activityFilter === "active" && wm.activeNow <= 0) return false;
      if (activityFilter === "launching" && wm.velocityNew <= 0) return false;
      if (activityFilter === "scaling" && m.scaling <= 0) return false;
      if (activityFilter === "quiet" && wm.activeNow > 0) return false;
      if (momentumFilter !== "all" && m.momentum !== momentumFilter) return false;
      if (styleFilter !== "all" && !m.styleMix.some((s) => s.id === styleFilter)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      const wa = a.windows[windowKey];
      const wb = b.windows[windowKey];
      if (sortKey === "active") return wb.activeNow - wa.activeNow || wb.velocityNew - wa.velocityNew;
      if (sortKey === "velocity") return wb.velocityNew - wa.velocityNew || wb.activeNow - wa.activeNow;
      if (sortKey === "growth") {
        const ga = wa.activeDeltaPct ?? (wa.activeNow > 0 ? 999 : -999);
        const gb = wb.activeDeltaPct ?? (wb.activeNow > 0 ? 999 : -999);
        return gb - ga || wb.activeNow - wa.activeNow;
      }
      if (sortKey === "az") return a.name.localeCompare(b.name);
      // Recently followed (default)
      const ta = a.tracked_at ? new Date(a.tracked_at).getTime() : 0;
      const tb = b.tracked_at ? new Date(b.tracked_at).getTime() : 0;
      return tb - ta || wb.activeNow - wa.activeNow;
    });
  }, [data.moves, unfollowedIds, categoryFilter, query, windowKey, activityFilter, momentumFilter, styleFilter, sortKey]);

  const activeFilterCount =
    (categoryFilter !== "all" ? 1 : 0) +
    (activityFilter !== "all" ? 1 : 0) +
    (momentumFilter !== "all" ? 1 : 0) +
    (styleFilter !== "all" ? 1 : 0);

  async function handleUnfollow(m: CompetitorMove) {
    setOpenRowMenu(null);
    setUnfollowedIds((prev) => ({ ...prev, [m.id]: true }));
    const r = await setBrandStatus(m.id, "discovered");
    if (r.ok) {
      toast.success(`Unfollowed ${m.name}`);
      router.refresh();
    } else {
      setUnfollowedIds((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      toast.error(r.error);
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-8">
      <div ref={controlsRef} className="flex scroll-mt-4 flex-col gap-6">
        <Hero
          label="Tracking"
          tone="red"
          title={<>{followedIds.size} {followedIds.size === 1 ? "brand" : "brands"} under <em>watch</em>.</>}
          notes={["launched", "scaled", "stopped"]}
          art={[["binoculars", 20, 14, 136, -6], ["clapper", 62, 40, 104, 8], ["asterisk", 58, 8, 44], ["heart", 8, 68, 42, -10], ["cloud", 80, 6, 58]]}
          actions={
            <>
              <Button variant="primary" icon={<Plus />} onClick={() => setAddModalOpen(true)}>Add brand</Button>
              <SearchField ref={searchRef} value={query} onChange={setQuery} aria-label="Search followed brands" placeholder="Followed brand" />
            </>
          }
        />

        <MomentumPulse
          moves={data.moves.filter((m) => !unfollowedIds[m.id])}
          windowKey={windowKey}
          now={data.generatedAt}
          activeMomentum={momentumFilter}
          onFilterMomentum={setMomentumFilter}
          onSelectBrand={onSelectBrand}
        />

        <div className="flex flex-wrap items-center gap-1 border-y py-3">
          <Segmented label="Period" value={windowKey} onChange={setWindowKey} items={WINDOW_TABS.map((t) => ({ id: t.id, label: t.label }))} />
          <span className="ml-auto" />
          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              icon={<X />}
              onClick={() => {
                setCategoryFilter("all");
                setActivityFilter("all");
                setMomentumFilter("all");
                setStyleFilter("all");
              }}
            >
              Clear
            </Button>
          )}
          <PickMenu label="Category" value={categoryFilter} onChange={setCategoryFilter} options={[{ id: "all", label: "All categories", count: followedIds.size }, ...availableCategories]} />
          <PickMenu label="Activity" value={activityFilter} onChange={setActivityFilter} options={ACTIVITY_FILTERS} />
          {data.overviewStyleMix.length > 0 && (
            <PickMenu label="Ad style" value={styleFilter} onChange={setStyleFilter} options={[{ id: "all", label: "Any ad style" }, ...data.overviewStyleMix.slice(0, 8).map((s) => ({ id: s.id, label: s.label, count: s.brands.length }))]} />
          )}
          <PickMenu label="Sort" value={sortKey} onChange={setSortKey} options={SORT_OPTIONS} />
        </div>
      </div>

      {/* Clean Elevated Watchlist Table */}
      <div>
        <div className="caps hidden border-b pb-3 text-muted-foreground md:grid md:grid-cols-[minmax(210px,1.25fr)_minmax(170px,1fr)_minmax(170px,1fr)_minmax(185px,1.05fr)_minmax(196px,0.95fr)_32px] md:items-center md:gap-4">
          <span>Brand</span>
          <span className="flex items-center justify-between pr-2">
            <span>Live ads</span>
            <span className="tabular-nums text-xs opacity-75">{activeWindowMeta.label}</span>
          </span>
          <span className="flex items-center justify-between pr-2">
            <span>New ads</span>
            <span className="tabular-nums text-xs opacity-75">{activeWindowMeta.label}</span>
          </span>
          <span>What changed</span>
          <span>Latest ads</span>
          <span className="sr-only">Actions</span>
        </div>

        {/* Brand Rows */}
        {visibleMoves.length > 0 ? (
          <div>
            {visibleMoves.map((m) => {
              const wm = m.windows[windowKey];

              const activeTone: "up" | "down" | "flat" =
                wm.activeDelta > 0
                  ? "up"
                  : wm.activeDelta < 0
                    ? "down"
                    : wm.activeNow > 0
                      ? "up"
                      : "flat";

              const realBadge = m.domain
                ? m.domain
                : m.page_likes
                  ? `${compactNum(m.page_likes)} followers`
                  : `${m.total_ads.toLocaleString()} total ads`;

              const previewSlots = Array.from({ length: 3 }, (_, idx) => m.latestCreatives[idx] ?? null);
              const isMenuOpen = openRowMenu === m.id;

              const momentumBadge =
                m.momentum === "scaling"
                  ? { label: "Scaling", cls: "bg-ok-soft text-ok", dot: "bg-ok" }
                  : m.momentum === "diving"
                    ? { label: "Diving", cls: "bg-destructive/12 text-destructive", dot: "bg-destructive" }
                    : m.momentum === "testing"
                      ? { label: "Testing", cls: "bg-pink-soft text-pink-ink", dot: "bg-pink" }
                      : m.momentum === "steady"
                        ? { label: "Steady", cls: "bg-pink-soft text-pink-ink", dot: "bg-pink" }
                        : { label: "Quiet", cls: "bg-foreground/[0.07] text-muted-foreground", dot: "bg-muted-foreground/50" };

              return (
                <article
                  key={m.id}
                  onClick={() => onSelectBrand(m.id)}
                  className="atria-density-row group relative grid cursor-pointer grid-cols-1 gap-4 border-b py-5 transition-colors duration-150 hover:bg-card md:grid-cols-[minmax(210px,1.25fr)_minmax(170px,1fr)_minmax(170px,1fr)_minmax(185px,1.05fr)_minmax(196px,0.95fr)_32px] md:items-center md:gap-4"
                >
                  {/* Col 1: Brand Identity with Uncropped Logo */}
                  <div className="flex min-w-0 items-center gap-4">
                    <BrandAvatar
                      name={m.name}
                      src={m.logo_url}
                      fallbackSrc={m.logo_small}
                      domain={m.domain}
                      className="size-14 shrink-0"
                    />
                    <div className="flex min-w-0 flex-col gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-display text-base font-semibold tracking-[-0.02em]">
                          {m.name}
                        </span>
                        {m.verified && (
                          <BadgeCheck
                            className="size-4 shrink-0 text-[var(--brand-accent)]"
                            aria-label="Verified brand"
                          />
                        )}
                      </div>
                      <span
                        className="truncate text-[13px] text-muted-foreground"
                        title={m.domain ? `${m.domain} · ${m.total_ads.toLocaleString()} observed ads` : `${m.total_ads.toLocaleString()} observed ads`}
                      >
                        {realBadge}
                      </span>
                    </div>
                  </div>

                  {/* Col 2: Active ads (Image 2: green dot + exact count + numeric delta + smooth area sparkline) */}
                  <div className="flex min-w-0 flex-col pr-2">
                    <span className="text-xs font-medium text-muted-foreground md:hidden">Active ads</span>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm leading-tight font-semibold tracking-[-0.015em] text-foreground tabular-nums">
                        <span className={cn("size-2 rounded-full", wm.activeNow > 0 ? "bg-ok" : "bg-muted-foreground/50")} />
                        {wm.activeNow.toLocaleString()} {wm.activeNow === 1 ? "ad" : "ads"}
                      </span>
                      {wm.activeDelta !== 0 && (
                        <span
                          className={cn(
                            "text-xs font-semibold tabular-nums",
                            wm.activeDelta > 0 ? "text-ok" : "text-destructive",
                          )}
                        >
                          {wm.activeDelta > 0 ? `+${wm.activeDelta}` : wm.activeDelta}
                        </span>
                      )}
                    </div>
                    <TrendSparkline
                      values={wm.activeSeries}
                      tone={activeTone}
                      now={data.generatedAt}
                      label={`${m.name} active ads over ${activeWindowMeta.phrase}: ${wm.activeStart} to ${wm.activeNow}`}
                    />
                  </div>

                  {/* Col 3: Creative velocity (Image 2: +N creatives + blue vertical mini-bars) */}
                  <div className="flex min-w-0 flex-col pr-2">
                    <span className="text-xs font-medium text-muted-foreground md:hidden">Creative velocity</span>
                    <span className="text-sm leading-tight font-semibold tracking-[-0.015em] text-foreground tabular-nums">
                      +{wm.velocityNew.toLocaleString()} {wm.velocityNew === 1 ? "creative" : "creatives"}
                    </span>
                    <VelocityBarChart
                      values={wm.velocitySeries}
                      now={data.generatedAt}
                      label={`${m.name} new creatives over ${activeWindowMeta.phrase}: ${wm.velocityNew}`}
                    />
                  </div>

                  {/* Col 4: Colorful Signal & Why They're Moving */}
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground md:hidden">Signal &amp; why</span>
                    <div className="flex items-center gap-1.5">
                      <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold", momentumBadge.cls)}>
                        <span className={cn("size-1.5 rounded-full", momentumBadge.dot)} />
                        {momentumBadge.label}
                      </span>
                      {m.video_share > 0 && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {m.video_share}% video
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs leading-snug text-muted-foreground" title={m.whyMoving}>
                      {m.whyMoving}
                    </p>
                  </div>

                  {/* Col 5: Latest creatives (3 clickable square thumbnails opening Ad Pop-up!) */}
                  <div className="flex items-center gap-1.5">
                    {previewSlots.map((creative, idx) =>
                      creative ? (
                        <button
                          key={creative.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            panel.open(
                              creative.id,
                              m.latestCreatives.map((c) => ({ id: c.id, thumbnail_url: c.thumbnailUrl })),
                            );
                          }}
                          title={`Open ${m.name} creative`}
                          className="group/thumb relative size-[58px] shrink-0 overflow-hidden transition-transform hover:scale-[1.05] focus-visible:ring-2 focus-visible:ring-foreground/30 focus-visible:outline-none dark:bg-white/[0.06]"
                        >
                          {creative.thumbnailUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={creative.thumbnailUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="size-full object-contain"
                            />
                          ) : creative.videoUrl ? (
                            <video
                              src={`${creative.videoUrl}#t=0.3`}
                              muted
                              playsInline
                              preload="none"
                              className="size-full object-contain"
                            />
                          ) : null}
                          {creative.isVideo && (
                            <span className="pointer-events-none absolute bottom-1 left-1 grid size-4.5 place-items-center rounded-lg bg-black/65 text-white shadow-sm backdrop-blur-[2px]">
                              <Play className="ml-0.5 size-2.5 fill-current" />
                            </span>
                          )}
                        </button>
                      ) : null,
                    )}
                  </div>

                  {/* Col 5: Overflow Action Menu (⋮) */}
                  <div
                    data-row-menu
                    className="relative flex justify-end"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      aria-label={`Actions for ${m.name}`}
                      onClick={() => setOpenRowMenu((cur) => (cur === m.id ? null : m.id))}
                      className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <MoreVertical className="size-4" />
                    </button>

                    <AnimatePresence>
                      {isMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 4, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 4, scale: 0.96 }}
                          transition={{ duration: 0.12 }}
                          className="absolute top-full right-0 z-40 mt-1 w-48 rounded-xl border border-border/80 bg-popover p-1.5 shadow-xl"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenRowMenu(null);
                              onSelectBrand(m.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] font-medium text-foreground transition-colors hover:bg-surface"
                          >
                            <Layers className="size-3.5 text-muted-foreground" />
                            <span>Strategic dossier</span>
                          </button>
                          <Link
                            href={`/brands/${m.id}`}
                            onClick={() => setOpenRowMenu(null)}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] font-medium text-foreground transition-colors hover:bg-surface"
                          >
                            <ExternalLink className="size-3.5 text-muted-foreground" />
                            <span>Full brand page</span>
                          </Link>
                          <div className="my-1 border-t border-border/70" />
                          <button
                            type="button"
                            onClick={() => void handleUnfollow(m)}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] font-medium text-destructive transition-colors hover:bg-destructive/12"
                          >
                            <Trash2 className="size-3.5" />
                            <span>Unfollow</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border/80 py-14 text-center">
            <p className="text-sm font-medium text-foreground">No followed brands match your current filters.</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCategoryFilter("all");
                setActivityFilter("all");
                setStyleFilter("all");
              }}
              className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      <AddBrandModal open={addModalOpen} onClose={() => setAddModalOpen(false)} followedIds={followedIds} />
    </div>
  );
}

// ------------------------------------------------------------------ shared pieces for Dossier & Playbook

function Section({ title, hint, action, children, className }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("ui-tracking-section flex flex-col gap-5 border-t border-border/70 pt-8", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-display text-base font-medium tracking-[-0.02em]">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Stats({ items }: { items: { label: string; value: ReactNode; note?: string; onClick?: () => void }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ "--n": items.length } as React.CSSProperties}>
      {items.map((s) => {
        const isLongText = typeof s.value === "string" && s.value.length > 6;
        const inner = (
          <>
            <dt className="tabular-nums text-xs font-medium text-muted-foreground">{s.label}</dt>
            <dd
              className={cn(
                "min-w-0 truncate font-display leading-tight font-medium tracking-[-0.02em] tabular-nums",
                isLongText ? "text-xl" : "text-[28px]",
              )}
              title={typeof s.value === "string" ? s.value : undefined}
            >
              {s.value}
            </dd>
            {s.note && <span className="truncate text-xs text-muted-foreground">{s.note}</span>}
          </>
        );
        return s.onClick ? (
          <button
            key={s.label}
            type="button"
            onClick={s.onClick}
            className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-surface px-4 py-4 text-left transition-colors hover:bg-surface-2 dark:bg-card dark:hover:bg-surface-2"
          >
            {inner}
          </button>
        ) : (
          <div key={s.label} className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-surface px-4 py-4 dark:bg-card">
            {inner}
          </div>
        );
      })}
    </dl>
  );
}

function WeekChart({ values, starts, height = "h-40" }: { values: number[]; starts: Date[]; height?: string }) {
  const { bind, node } = useTip();
  const max = Math.max(1, ...values);
  return (
    <figure className="flex flex-col gap-2">
      <div className={cn("flex items-end gap-2 border-b border-border/70 pt-5", height)}>
        {values.map((v, i) => {
          const pctH = v > 0 ? Math.max(8, Math.round((v / max) * 100)) : 2;
          return (
            <button
              key={i}
              type="button"
              {...bind(`${weekName(i, starts)} · ${v} new`)}
              aria-label={`${weekName(i, starts)}: ${v} new ads`}
              className="group/c relative flex h-full flex-1 flex-col items-center justify-end gap-1 outline-none"
            >
              {i === 7 && <span className="text-xs leading-none font-semibold text-foreground tabular-nums">{v}</span>}
              <motion.span
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ duration: 0.55, delay: i * 0.035, ease: EASE }}
                style={{ transformOrigin: "bottom", height: `${pctH}%` }}
                className={cn(
                  "min-h-[6px] w-full rounded-t-sm transition-colors",
                  i === 7
                    ? "bg-foreground dark:bg-foreground"
                    : "bg-foreground/15 group-hover/c:bg-foreground/30 group-focus-visible/c:bg-foreground/30 dark:bg-white/[0.16] dark:group-hover/c:bg-white/[0.28]",
                )}
              />
            </button>
          );
        })}
      </div>
      <div className="flex gap-2 tabular-nums text-xs text-muted-foreground">
        {values.map((_, i) => (
          <span key={i} className={cn("flex-1 text-center", i === 7 && "font-semibold text-foreground")}>
            {i === 7 ? "Now" : fmtDate(starts[i]!)}
          </span>
        ))}
      </div>
      {node}
    </figure>
  );
}

// ------------------------------------------------------------------ Ad Style Playbook View

function AdStylePlaybook({
  style,
  ads,
  hooks,
  moves,
  onBack,
  onSelectBrand,
}: {
  style: StyleCount;
  ads: FeedAd[];
  hooks: WatchData["overviewHooks"];
  moves: CompetitorMove[];
  onBack: () => void;
  onSelectBrand: (id: string) => void;
}) {
  const videoCount = ads.filter((a) => a.format === "video" || !!a.video_url).length;
  const avgDays = ads.length ? Math.round(ads.reduce((n, a) => n + (a.days_running ?? 0), 0) / ads.length) : 0;
  const brandById = new Map(moves.map((m) => [m.id, m]));
  const maxBrandCount = Math.max(1, ...style.brands.map((b) => b.count));

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Back to Following
        </button>
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-[32px] leading-tight font-medium tracking-[-0.02em] text-foreground">
              {style.label} Playbook
            </h1>
            <span className="rounded-md bg-surface px-2 py-0.5 tabular-nums text-xs font-semibold text-foreground dark:bg-surface-2">
              {style.share}% of tracked ads
            </span>
          </div>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{style.description}</p>
        </div>
      </header>

      <Stats
        items={[
          { label: "Tracked creatives", value: style.count.toLocaleString(), note: "matching this style" },
          { label: "Brands using it", value: style.brands.length, note: `of ${moves.length} followed` },
          { label: "Video share", value: `${pct(videoCount, Math.max(1, ads.length))}%`, note: `${videoCount} video creatives` },
          { label: "Avg longevity", value: `${avgDays}d`, note: "average days live" },
        ]}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Section title="Brands leaning hardest into this style" hint="Click a brand to open its full Strategic Dossier" className="border-t-0 pt-0">
          <ol className="flex flex-col gap-1">
            {style.brands.slice(0, 8).map((b, i) => {
              const m = brandById.get(b.id);
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => onSelectBrand(b.id)}
                    className="group/r grid w-full grid-cols-[24px_minmax(0,9.5rem)_minmax(0,1fr)_52px] items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-surface dark:hover:bg-surface-2"
                  >
                    <BrandAvatar name={b.name} src={m?.logo_url ?? null} fallbackSrc={m?.logo_small ?? null} className="size-6 border-0 bg-transparent" />
                    <span className="truncate font-medium group-hover/r:underline">{b.name}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                      <motion.span
                        initial={{ width: 0 }}
                        animate={{ width: `${(b.count / maxBrandCount) * 100}%` }}
                        transition={{ duration: 0.6, delay: i * 0.04, ease: EASE }}
                        className="block h-full rounded-lg bg-foreground/75"
                      />
                    </span>
                    <span className="text-right text-xs font-semibold tabular-nums">{b.count} ads</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </Section>

        <Section title="Winning hooks in this style" hint="Real opening lines from tracked brands" className="border-t-0 pt-0">
          {hooks.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {hooks.slice(0, 6).map((h) => (
                <li key={h.adId} className="rounded-xl border border-border/75 bg-card px-3 py-2">
                  <p className="text-[13px] font-medium text-foreground">&ldquo;{h.text}&rdquo;</p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <button type="button" onClick={() => onSelectBrand(h.brandId)} className="font-medium text-foreground/85 hover:underline">
                      {h.brandName}
                    </button>
                    <span>·</span>
                    <span className="tabular-nums">{h.days}d running</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-sm text-muted-foreground">Inspect the matching visual creatives below for this style&apos;s execution patterns.</p>
          )}
        </Section>
      </div>

      <Section title={`${style.label} creatives from your followed brands`} hint={`${ads.length} matching ads`}>
        {ads.length > 0 ? (
          <AdGrid ads={mixBrands(ads)} />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">No cached creative previews for this style yet.</p>
        )}
      </Section>
    </div>
  );
}

// ------------------------------------------------------------------ Comprehensive Brand Dossier

function BrandDossier({
  m,
  launches,
  allBrandAds,
  winners,
  starts,
  now,
  briefEntry,
  briefLoading,
  onGenerateBrief,
  onSelectStyle,
  onBack,
}: {
  m: CompetitorMove;
  launches: FeedAd[];
  allBrandAds: FeedAd[];
  winners: FeedAd[];
  starts: Date[];
  now: number;
  briefEntry: { brief: StrategyBrief; usedVision: boolean } | null;
  briefLoading: boolean;
  onGenerateBrief: () => void;
  onSelectStyle: (styleId: string) => void;
  onBack: () => void;
}) {
  const total = mixTotal(m);
  const fresh = [...launches].sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? ""));
  const [creativeTab, setCreativeTab] = useState<"launches" | "all">(() => (fresh.length > 0 ? "launches" : "all"));
  const displayedAds = creativeTab === "launches" ? fresh : allBrandAds;

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Back to Following
        </button>

        <div className="flex flex-wrap items-start gap-4">
          <BrandAvatar name={m.name} src={m.logo_url} fallbackSrc={m.logo_small} className="size-14 shrink-0 border-0 bg-transparent" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[32px] leading-tight font-medium tracking-[-0.02em] text-foreground">{m.name}</h1>
              {m.verified && <BadgeCheck className="size-5 shrink-0 text-[var(--brand-accent)]" />}
              {m.category && (
                <span className="rounded-md bg-surface px-2 py-0.5 text-xs font-medium capitalize text-muted-foreground dark:bg-surface-2">
                  {categoryLabel(m.category)}
                </span>
              )}
              {m.domain && (
                <a
                  href={`https://${m.domain}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                >
                  {m.domain}
                  <ArrowUpRight className="size-3" />
                </a>
              )}
            </div>
            <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
              {m.executiveSummary} Last launch {ago(m.last_launch, now)}.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onGenerateBrief}
              disabled={briefLoading}
              data-variant="primary" className="atria-btn"
            >
              {briefLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              <span>{briefLoading ? "Analyzing…" : briefEntry ? "Refresh Deep Dive" : "AI Deep Dive"}</span>
            </button>
            <TrackButton brandId={m.id} status="tracked" size="sm" />
          </div>
        </div>

        {briefEntry && <AiBriefPanel brief={briefEntry.brief} usedVision={briefEntry.usedVision} />}
      </header>

      <Stats
        items={[
          { label: "New this week", value: m.new7.toLocaleString() },
          { label: "New in 30 days", value: m.new30.toLocaleString() },
          { label: "Being scaled", value: m.scaling.toLocaleString(), note: "3+ versions" },
          { label: "Live right now", value: m.live.toLocaleString(), note: `${m.video_share}% video` },
          { label: "Peak runtime", value: `${m.longest_live ?? 0}d`, note: m.top_cta ? `CTA: ${m.top_cta}` : "longest ad" },
        ]}
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Section
          title={`Most common ad types for ${m.name}`}
          hint="Click any style to explore the cross-brand Playbook"
          className="border-t-0 pt-0"
        >
          {m.styleMix.length > 0 ? (
            <div className="flex flex-col gap-2">
              {m.styleMix.slice(0, 6).map((st, i) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStyle(st.id)}
                  className="group flex flex-col gap-1.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-surface dark:hover:bg-surface-2"
                >
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-foreground group-hover:underline">{st.label}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      <strong className="font-semibold text-foreground">{st.share}%</strong> · {st.count} ads
                    </span>
                  </div>
                  <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                    <motion.span
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(5, st.share)}%` }}
                      transition={{ duration: 0.65, delay: i * 0.04, ease: EASE }}
                      className="block h-full rounded-lg bg-foreground/75"
                    />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="py-4 text-sm text-muted-foreground">Not enough classified creatives yet — run AI Deep Dive or sync ads in Advanced.</p>
          )}
        </Section>

        <div className="flex flex-col gap-8">
          <Section title="Weekly launch cadence" hint="New creatives launched per week (last 8 weeks)" className="border-t-0 pt-0">
            <WeekChart values={m.spark} starts={starts} height="h-32" />
          </Section>
          <Section
            title="Format mix"
            hint={`${total} live ads${m.top_cta ? ` · top CTA “${m.top_cta}”` : ""}`}
            className="border-t border-border/60 pt-6"
          >
            <ul className="flex flex-col gap-3">
              {FORMATS.map((f, i) => {
                const v = m.mix?.[f.key] ?? 0;
                return (
                  <li key={f.key} className="grid grid-cols-[72px_minmax(0,1fr)_72px] items-center gap-3 text-sm">
                    <span>{f.label}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                      <motion.span
                        initial={{ width: 0 }}
                        animate={{ width: `${pct(v, total)}%` }}
                        transition={{ duration: 0.7, delay: 0.08 + i * 0.05, ease: EASE }}
                        className="block h-full rounded-lg bg-foreground/70"
                      />
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="font-medium">{pct(v, total)}%</span> <span className="text-xs text-muted-foreground">{v}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>
      </div>

      {(m.topHooks.length > 0 || m.offers.length > 0 || m.topLandings.length > 0) && (
        <Section title="Messaging ideas, offers & funnels" hint={`What ${m.name} is pitching and where they send clicks`}>
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Lightbulb className="size-3.5" />
                <span>Recurring hooks & ad angles</span>
              </div>
              {m.topHooks.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {m.topHooks.map((h) => (
                    <li key={h.adId} className="rounded-xl border border-border/75 bg-card px-3 py-2">
                      <p className="text-[13px] leading-snug font-medium text-foreground">&ldquo;{h.text}&rdquo;</p>
                      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                        <span>{h.days > 0 ? `${h.days} days running` : "Fresh launch"} · {h.isVideo ? "Video" : "Static / Carousel"}</span>
                        {h.styles[0] && (
                          <button
                            type="button"
                            onClick={() => onSelectStyle(h.styles[0]!)}
                            className="rounded-md bg-surface px-2 py-0.5 font-sans text-[11px] font-medium text-foreground hover:bg-surface-2 dark:bg-surface-2"
                          >
                            {styleById(h.styles[0])?.label ?? h.styles[0]}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Visual-led creatives with minimal text copy.</p>
              )}
            </div>

            <div className="flex flex-col gap-5">
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Tag className="size-3.5" />
                  <span>Offer mechanics</span>
                </div>
                {m.offers.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {m.offers.map((o) => (
                      <span key={o.label} className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1 text-xs font-medium text-foreground dark:bg-card">
                        {o.label}
                        <span className="tabular-nums text-xs text-muted-foreground">{o.count}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No explicit promotional discounts detected — brand/benefit driven.</p>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Link2 className="size-3.5" />
                  <span>Top funnel destinations</span>
                </div>
                {m.topLandings.length > 0 ? (
                  <ul className="flex flex-col gap-1.5 rounded-xl bg-surface p-4 dark:bg-card">
                    {m.topLandings.map((l) => (
                      <li key={l.path} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate tabular-nums text-foreground/90">{l.path}</span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{l.count} ads</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">Traffic routed primarily to main homepage or dynamic product pages.</p>
                )}
              </div>
            </div>
          </div>
        </Section>
      )}

      <Section
        title={creativeTab === "launches" ? "New in the last 14 days" : "Active & recent creatives"}
        hint={`${displayedAds.length} creatives shown`}
        action={
          <div className="inline-flex items-center rounded-lg bg-surface p-0.5 text-xs dark:bg-card">
            <button
              type="button"
              onClick={() => setCreativeTab("launches")}
              className={cn(
                "h-7 rounded-md px-2 font-medium transition-colors",
                creativeTab === "launches" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Last 14 days ({fresh.length})
            </button>
            <button
              type="button"
              onClick={() => setCreativeTab("all")}
              className={cn(
                "h-7 rounded-md px-2 font-medium transition-colors",
                creativeTab === "all" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              All tracked ({allBrandAds.length})
            </button>
          </div>
        }
      >
        {displayedAds.length ? (
          <AdGrid ads={displayedAds.slice(0, 60)} />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Nothing launched in the last 14 days. Switch to All tracked to browse older creatives.
          </p>
        )}
      </Section>

      {winners.length > 0 && (
        <Section title="Proven long-running winners" hint="Still active after 30+ days">
          <AdGrid ads={winners} layout="row" />
        </Section>
      )}

      <details className="group/adv rounded-xl border border-border/80 bg-surface/60 px-5 py-4 dark:bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold tracking-tight text-foreground">Advanced</span>
            <span className="text-xs text-muted-foreground">Open the full brand directory page or inspect sync metadata</span>
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open/adv:rotate-180" />
        </summary>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/brands/${m.id}`}
              data-variant="outline" className="atria-btn"
            >
              <ExternalLink className="size-3.5" />
              <span>Open full brand page</span>
            </Link>
            <AutoBrandSync brandId={m.id} syncedAt={m.synced_at} loadableCount={allBrandAds.length} />
          </div>
          <span className="tabular-nums text-xs text-muted-foreground">
            Last synced: {ago(m.synced_at, now)} · ID: {m.id.slice(0, 8)}
          </span>
        </div>
      </details>
    </div>
  );
}
