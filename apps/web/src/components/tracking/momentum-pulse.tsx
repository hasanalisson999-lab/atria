"use client";

import { ArrowRight, X } from "@/components/icons";
import { useId, useMemo, useState } from "react";
import { BrandAvatar } from "@/components/brand-avatar";
import type { BrandMomentum, CompetitorMove, TrackingWindow } from "@/lib/server/tracking";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDay = (ts: number) => {
  const d = new Date(ts);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

const BUCKETS: {
  id: BrandMomentum;
  label: string;
  bar: string;
  dot: string;
  pill: string;
  ring: string;
  desc: string;
}[] = [
  { id: "scaling", label: "Scaling", bar: "bg-ok", dot: "bg-ok", pill: "bg-ok-soft text-ok", ring: "ring-ok", desc: "Growing volume" },
  { id: "testing", label: "Testing", bar: "bg-pink", dot: "bg-pink", pill: "bg-pink-soft text-pink-ink", ring: "ring-pink", desc: "New launches" },
  { id: "steady", label: "Steady", bar: "bg-pink", dot: "bg-pink", pill: "bg-pink-soft text-pink-ink", ring: "ring-pink", desc: "Evergreen mix" },
  { id: "diving", label: "Diving", bar: "bg-destructive", dot: "bg-destructive", pill: "bg-destructive/12 text-destructive", ring: "ring-destructive", desc: "Pulling back" },
  { id: "quiet", label: "Quiet", bar: "bg-muted-foreground/50", dot: "bg-muted-foreground/50", pill: "bg-foreground/[0.07] text-muted-foreground", ring: "ring-muted-foreground/50", desc: "0 live ads" },
];

function PortfolioAreaChart({
  values,
  color,
  now,
}: {
  values: number[];
  color: string;
  now: number;
}) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 640;
  const h = 136;
  const padTop = 18;
  const baseY = h;
  const pts = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const minVal = Math.min(...pts);
  const maxVal = Math.max(...pts);
  const spread = Math.max(maxVal - minVal, Math.max(1, maxVal * 0.14));
  const floor = Math.max(0, minVal - spread * 0.14);
  const denom = Math.max(1e-6, maxVal + spread * 0.08 - floor);

  const coords = pts.map((v, i) => ({
    x: (i / (pts.length - 1)) * w,
    y: maxVal === minVal ? baseY - 36 : Math.min(baseY - 6, Math.max(padTop, baseY - 8 - ((v - floor) / denom) * (baseY - padTop - 8))),
  }));

  let line = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)]!;
    const p1 = coords[i]!;
    const p2 = coords[i + 1]!;
    const p3 = coords[Math.min(coords.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.min(baseY - 6, Math.max(padTop, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.min(baseY - 6, Math.max(padTop, p2.y - (p3.y - p1.y) / 6));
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

  return (
    <div
      className="relative min-h-[180px] w-full flex-1 cursor-crosshair select-none"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        setHoverIdx(Math.round(ratio * (pts.length - 1)));
      }}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <div className="absolute inset-0 overflow-hidden">
        <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block size-full" aria-hidden>
          <defs>
            <linearGradient id={`pgrad-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.26" />
              <stop offset="65%" stopColor={color} stopOpacity="0.06" />
              <stop offset="100%" stopColor={color} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          {/* Subtle architectural guide lines */}
          <line x1={0} y1={h * 0.28} x2={w} y2={h * 0.28} stroke="currentColor" strokeOpacity={0.05} vectorEffect="non-scaling-stroke" />
          <line x1={0} y1={h * 0.62} x2={w} y2={h * 0.62} stroke="currentColor" strokeOpacity={0.05} vectorEffect="non-scaling-stroke" />
          <path d={area} fill={`url(#pgrad-${uid})`} />
          <path d={line} fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>

      {hovered && hoveredVal !== null && hoveredDate && (
        <>
          <div
            className="pointer-events-none absolute inset-y-0 w-px border-l border-foreground/30"
            style={{ left: `${xPct}%` }}
          />
          <span
            className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-white shadow-md dark:ring-border"
            style={{ left: `${xPct}%`, top: `${yPct}%`, backgroundColor: color }}
          />
          <div
            className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2 -translate-y-full rounded-xl bg-foreground px-3 py-1.5 text-xs font-medium whitespace-nowrap text-background shadow-xl tabular-nums"
            style={{ left: `${Math.min(86, Math.max(14, xPct))}%` }}
          >
            <span className="opacity-70">{hoveredDate}</span>
            <span className="mx-1.5 opacity-35">·</span>
            <span className="font-semibold">{hoveredVal.toLocaleString()} active</span>
            {delta !== null && delta !== 0 && (
              <span className={cn("ml-1.5 tabular-nums text-xs font-semibold", delta > 0 ? "text-ok" : "text-destructive")}>
                {delta > 0 ? `+${delta}` : delta}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MiniSpark({ values, color }: { values: number[]; color: string }) {
  const pts = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const minVal = Math.min(...pts);
  const maxVal = Math.max(...pts);
  const spread = Math.max(maxVal - minVal, 1);
  const w = 64;
  const h = 22;
  const d = pts
    .map((v, i) => {
      const x = (i / (pts.length - 1)) * w;
      const y = maxVal === minVal ? h / 2 : h - 3 - ((v - minVal) / spread) * (h - 6);
      return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible" aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Executive 12-column Bento Overview for Tracking:
 *   Left (7 cols): Active Ad Volume + KPI strip + Interactive Portfolio Chart + Momentum / Format Mix bar
 *   Right (5 cols): Live "Why brands are moving right now" signal radar with direct brand drilldown
 */
const BUCKET_TONE: Record<BrandMomentum, string> = { scaling: "green", testing: "blue", steady: "yellow", diving: "red", quiet: "stone" };
const FORMAT_COLOR: Record<string, string> = { video: "var(--c-blue)", image: "var(--c-yellow)", carousel: "var(--c-pink)", dynamic: "var(--c-green)" };

export function MomentumPulse({
  moves,
  windowKey,
  now,
  activeMomentum,
  onFilterMomentum,
  onSelectBrand,
}: {
  moves: CompetitorMove[];
  windowKey: TrackingWindow;
  now: number;
  activeMomentum: BrandMomentum | "all";
  onFilterMomentum: (m: BrandMomentum | "all") => void;
  onSelectBrand: (id: string) => void;
}) {
  const stats = useMemo(() => {
    const totalActive = moves.reduce((s, m) => s + m.windows[windowKey].activeNow, 0);
    const totalStart = moves.reduce((s, m) => s + m.windows[windowKey].activeStart, 0);
    const totalCreatives = moves.reduce((s, m) => s + m.total_ads, 0);
    const totalDelta = moves.reduce((s, m) => s + m.windows[windowKey].activeDelta, 0);
    const totalDeltaPct = totalStart > 0 ? Math.round((totalDelta / totalStart) * 100) : null;
    const totalNew = moves.reduce((s, m) => s + m.windows[windowKey].velocityNew, 0);
    const totalStopped = moves.reduce((s, m) => s + m.stopped7, 0);

    const seriesLen = moves[0]?.windows[windowKey].activeSeries.length ?? 7;
    const aggregateSeries = Array.from({ length: seriesLen }, (_, idx) =>
      moves.reduce((sum, m) => sum + (m.windows[windowKey].activeSeries[idx] ?? 0), 0),
    );

    const grouped: Record<BrandMomentum, CompetitorMove[]> = {
      scaling: [],
      testing: [],
      steady: [],
      diving: [],
      quiet: [],
    };
    for (const m of moves) grouped[m.momentum].push(m);

    const movers = [...moves]
      .filter((m) => m.momentum === "diving" || m.momentum === "scaling" || m.windows[windowKey].velocityNew > 0 || Math.abs(m.windows[windowKey].activeDelta) > 0)
      .sort((a, b) => {
        const score = (x: CompetitorMove) =>
          (x.momentum === "diving" ? 1000 : x.momentum === "scaling" ? 800 : 250) +
          Math.abs(x.windows[windowKey].activeDelta) * 5 +
          x.windows[windowKey].velocityNew * 2;
        return score(b) - score(a);
      })
      .slice(0, 5);

    const formatTotals = [
      { id: "video", label: "Video", count: moves.reduce((s, m) => s + (m.mix.video ?? 0), 0), color: "bg-pink", dot: "bg-pink" },
      { id: "image", label: "Image", count: moves.reduce((s, m) => s + (m.mix.image ?? 0), 0), color: "bg-pink", dot: "bg-pink" },
      { id: "carousel", label: "Carousel", count: moves.reduce((s, m) => s + (m.mix.carousel ?? 0), 0), color: "bg-ok", dot: "bg-ok" },
      { id: "dynamic", label: "Dynamic", count: moves.reduce((s, m) => s + (m.mix.dynamic ?? 0), 0), color: "bg-warn", dot: "bg-warn" },
    ];
    const formatSum = Math.max(1, formatTotals.reduce((a, b) => a + b.count, 0));

    return {
      totalActive,
      totalCreatives,
      totalDelta,
      totalDeltaPct,
      totalNew,
      totalStopped,
      aggregateSeries,
      grouped,
      movers,
      formatTotals,
      formatSum,
    };
  }, [moves, windowKey]);

  const chartColor = stats.totalDelta < 0 ? "#dd5632" : "#2f9259";

  return (
    <div className="flex flex-col gap-2">
      <div className="grid border bg-card xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section className="flex flex-col justify-between gap-6 pt-6">
          <div className="flex flex-wrap items-end justify-between gap-4 px-6">
            <div className="flex flex-col gap-1">
              <h2 className="text-[13px] text-muted-foreground">Live ads across the brands you follow</h2>
              <p className="flex items-baseline gap-3">
                <span className="font-display text-[44px] leading-none font-semibold tracking-[-0.04em] tabular-nums">{stats.totalActive.toLocaleString("en-US")}</span>
                {stats.totalDelta !== 0 && (
                  <span className={cn("text-[15px] font-medium tabular-nums", stats.totalDelta > 0 ? "text-ok" : "text-destructive")}>
                    {stats.totalDelta > 0 && "+"}
                    {stats.totalDelta.toLocaleString("en-US")}
                    {stats.totalDeltaPct !== null && ` (${stats.totalDeltaPct > 0 ? "+" : ""}${stats.totalDeltaPct}%)`}
                  </span>
                )}
              </p>
            </div>
            <dl className="flex gap-8">
              {[
                { label: "New", value: stats.totalNew },
                { label: "Stopped, 7 days", value: stats.totalStopped },
                { label: "Ever seen", value: stats.totalCreatives },
              ].map((s) => (
                <div key={s.label} className="flex flex-col-reverse gap-0.5">
                  <dt className="text-[13px] text-muted-foreground">{s.label}</dt>
                  <dd className="font-display text-lg leading-6 font-medium tabular-nums">{s.value.toLocaleString("en-US")}</dd>
                </div>
              ))}
            </dl>
          </div>
          <PortfolioAreaChart values={stats.aggregateSeries} color={chartColor} now={now} />
        </section>

        <section className="flex flex-col border-t xl:border-t-0 xl:border-l">
          <h2 className="px-6 pt-6 pb-2 font-display text-lg font-semibold tracking-[-0.02em]">Moving most</h2>
          {stats.movers.length > 0 ? (
            stats.movers.map((m) => {
              const wm = m.windows[windowKey];
              return (
                <button key={m.id} type="button" onClick={() => onSelectBrand(m.id)} className="group flex flex-1 items-center gap-4 border-b px-6 py-3 text-left outline-none transition-colors duration-150 last:border-b-0 hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06]">
                  <BrandAvatar name={m.name} src={m.logo_url} fallbackSrc={m.logo_small} domain={m.domain} className="size-10 shrink-0" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-display text-[15px] font-semibold tracking-[-0.01em]">{m.name}</span>
                    <span className="truncate text-[13px] text-muted-foreground" title={m.whyMoving}>{m.whyMoving}</span>
                  </span>
                  <span className={cn("shrink-0 font-display text-[15px] font-medium tabular-nums", wm.activeDelta > 0 ? "text-ok" : wm.activeDelta < 0 ? "text-destructive" : "text-muted-foreground")}>
                    {wm.activeDelta !== 0 ? `${wm.activeDelta > 0 ? "+" : ""}${wm.activeDelta}` : `${wm.velocityNew} new`}
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-6 py-8 text-sm text-muted-foreground">Nothing has moved in this period.</p>
          )}
        </section>
      </div>

      {/* The five states a brand can be in. Pressing one filters the list below. */}
      <div role="group" aria-label="Filter by momentum" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {BUCKETS.map((bucket) => {
          const list = stats.grouped[bucket.id];
          const live = list.reduce((s, m) => s + m.windows[windowKey].activeNow, 0);
          const selected = activeMomentum === bucket.id;
          return (
            <button
              key={bucket.id}
              type="button"
              data-tone={BUCKET_TONE[bucket.id]}
              aria-pressed={selected}
              disabled={list.length === 0 && !selected}
              onClick={() => onFilterMomentum(selected ? "all" : bucket.id)}
              className={cn(
                "group tone-fill flex h-32 flex-col justify-between p-4 text-left outline-none transition-opacity duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40",
                activeMomentum !== "all" && !selected && "opacity-45 hover:opacity-100",
              )}
            >
              <span className="flex items-baseline gap-2">
                <span className="font-display text-[40px] leading-9 font-semibold tracking-[-0.04em] tabular-nums">{list.length}</span>
                <span className="font-display text-base font-semibold tracking-[-0.01em]">{bucket.label}</span>
              </span>
              <span className="flex items-center justify-between text-[13px] tabular-nums">
                {live.toLocaleString("en-US")} live ads
                {selected ? <X className="size-5" /> : <ArrowRight className="size-5 transition-transform duration-300 ease-[var(--ease-out-quart)] group-hover:translate-x-1" />}
              </span>
            </button>
          );
        })}
      </div>

      {/* What they are made of */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 text-[13px]">
        <span aria-hidden className="flex h-2.5 min-w-40 flex-1">
          {stats.formatTotals.map((f) => (
            <span key={f.id} style={{ width: `${(f.count / stats.formatSum) * 100}%`, background: FORMAT_COLOR[f.id] }} />
          ))}
        </span>
        {stats.formatTotals.filter((f) => f.count / stats.formatSum >= 0.005).map((f) => (
          <span key={f.id} className="flex items-center gap-2 tabular-nums">
            <span aria-hidden className="size-2.5" style={{ background: FORMAT_COLOR[f.id] }} />
            {f.label} {Math.round((f.count / stats.formatSum) * 100)}%
          </span>
        ))}
      </div>
    </div>
  );
}
