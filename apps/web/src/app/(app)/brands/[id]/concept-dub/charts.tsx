"use client";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChartSpline, ChartColumn } from "@/components/icons";
import type { Counted } from "@/lib/server/brand-profile";
import type { Week } from "./research";

const fmt = (n: number) => n.toLocaleString("en");
export function percent(n: number, total: number) {
  return Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 }).format(n / total);
}
function Tip({
  anchor,
  x,
  title,
  value,
  detail,
}: {
  anchor: HTMLElement;
  x?: number;
  title: string;
  value: string;
  detail?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    function position() {
      const el = ref.current;
      if (!el) return;
      const rect = anchor.getBoundingClientRect(),
        width = el.offsetWidth,
        height = el.offsetHeight;
      const at = rect.left + rect.width * (x ?? 0.6);
      const left = at + width + 16 < innerWidth ? at + 12 : at - width - 12;
      const top = x != null ? rect.top + 5 : rect.top - height - 8 > 112 ? rect.top - height - 8 : rect.bottom + 8;
      el.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + "px";
      el.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + "px";
      el.style.visibility = rect.bottom < 100 || rect.top > innerHeight ? "hidden" : "visible";
    }
    position();
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, [anchor, x, title, value, detail]);
  return createPortal(
    <div ref={ref} className="dub-tip" role="tooltip">
      <strong>{title}</strong>
      <span>{value}</span>
      {detail && <small>{detail}</small>}
    </div>,
    document.body,
  );
}
type RankProps = {
  items: Counted[];
  total?: number;
  unit?: string;
  tone?: string;
  limit?: number;
  selected?: string;
  onPick?: (s: string) => void;
  icon?: (s: string) => React.ReactNode;
  empty?: string;
};
export function Ranks({
  items,
  total,
  unit = "creatives",
  tone = "blue",
  limit = 6,
  selected,
  onPick,
  icon,
  empty = "No observations in this sample.",
}: RankProps) {
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState<{ el: HTMLButtonElement; label: string } | null>(null);
  const [pinned, setPinned] = useState("");
  const max = Math.max(0, ...items.map((d) => d.n));
  if (!max) return <p className="dub-empty">{empty}</p>;
  return (
    <div className="dub-ranks" data-tone={tone}>
      {items.slice(0, expanded ? items.length : limit).map(({ label, n }) => {
        const active = (selected ?? pinned) === label,
          hot = hover?.label === label;
        const value = fmt(n) + " " + (n === 1 ? unit.replace(/s$/, "") : unit);
        const detail = total ? percent(n, total) + " of " + fmt(total) + " " + unit : undefined;
        return (
          <button
            key={label}
            type="button"
            className="dub-rank"
            aria-pressed={active}
            aria-label={[label, value, detail].filter(Boolean).join(", ")}
            onPointerEnter={(e) => setHover({ el: e.currentTarget, label })}
            onPointerLeave={(e) => {
              if (e.pointerType !== "touch") setHover(null);
            }}
            onFocus={(e) => setHover({ el: e.currentTarget, label })}
            onBlur={() => setHover(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setHover(null);
                setPinned("");
              }
            }}
            onClick={(e) => {
              setHover({ el: e.currentTarget, label });
              if (onPick) onPick(label);
              else setPinned(active ? "" : label);
            }}
          >
            <span className="dub-fill" style={{ width: (n / (total ?? max)) * 100 + "%" }} />
            {icon?.(label)}
            <span className="dub-label">{label}</span>
            <b>{fmt(n)}</b>
            {!!total && <small>{percent(n, total)}</small>}
            {hot && <Tip anchor={hover.el} title={label} value={value} detail={detail} />}
          </button>
        );
      })}
      {items.length > limit && (
        <button className="dub-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show less" : "View all " + items.length}
          <ChevronDown size={14} />
        </button>
      )}
    </div>
  );
}
function date(iso: string, full = false) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: full ? "numeric" : undefined,
  });
}
function interval(w: Week) {
  return w.week === w.end
    ? date(w.week, true)
    : date(w.week, w.week.slice(0, 4) !== w.end.slice(0, 4)) + " – " + date(w.end, true);
}
export function Timeline({ data, dated }: { data: Week[]; dated: number }) {
  const [period, setPeriod] = useState(13),
    [bars, setBars] = useState(false);
  const [cursor, setCursor] = useState<{ i: number; el: HTMLDivElement } | null>(null);
  const [lock, setLock] = useState<number | null>(null);
  const uid = useId();
  const series = data.slice(-period),
    last = series.length - 1;
  const total = series.reduce((a, b) => a + b.n, 0);
  const max = Math.max(1, ...series.map((d) => d.n));
  const step = Math.max(1, Math.ceil(max / 4)),
    top = step * 4;
  const pos = (i: number) => (i + 0.5) / series.length;
  const path = series.map(({ n }, i) => (i ? "L" : "M") + pos(i) * 1000 + " " + (200 - (200 * n) / top)).join(" ");
  const point = cursor && series[cursor.i];
  function index(e: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(last, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * series.length)));
  }
  return (
    <section className="dub-panel dub-timeline">
      <header className="dub-between">
        <div>
          <h2>Launch cadence</h2>
          <p>
            <i />
            {fmt(total)} new creative{total === 1 ? "" : "s"} · weekly starts
          </p>
        </div>
        <div className="dub-tools">
          {[false, true].map((v, i) => {
            const Icon = i ? ChartColumn : ChartSpline;
            return (
              <button
                key={i}
                className="dub-view"
                aria-label={i ? "Bar chart" : "Line chart"}
                aria-pressed={v === bars}
                onClick={() => setBars(v)}
              >
                <Icon size={17} />
              </button>
            );
          })}
          <label className="dub-filter">
            <select
              aria-label="Timeline period"
              value={period}
              onChange={(e) => {
                setPeriod(Number(e.target.value));
                setCursor(null);
                setLock(null);
              }}
            >
              {[8, 13, 26].map((p) => (
                <option key={p} value={p}>
                  {p} weeks
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
        </div>
      </header>
      {!dated || !last ? (
        <p className="dub-empty">No dated launches available.</p>
      ) : (
        <>
          <div
            className="dub-plot"
            role="slider"
            aria-label="Weekly launches"
            tabIndex={0}
            aria-valuemin={1}
            aria-valuemax={last + 1}
            aria-valuenow={(cursor?.i ?? last) + 1}
            aria-valuetext={interval(point || series[last]!) + ", " + (point || series[last]!).n + " new creatives"}
            onPointerMove={(e) => {
              if (lock == null || e.pointerType === "touch") setCursor({ i: index(e), el: e.currentTarget });
            }}
            onPointerLeave={(e) => {
              if (lock == null && e.pointerType !== "touch") setCursor(null);
            }}
            onFocus={(e) => setCursor((c) => c ?? { el: e.target, i: last })}
            onBlur={() => {
              setCursor(null);
              setLock(null);
            }}
            onClick={(e) => {
              const i = index(e);
              setLock(lock === i ? null : i);
              setCursor({ i, el: e.currentTarget });
            }}
            onKeyDown={(e) => {
              const current = cursor?.i ?? last;
              if (e.key === "Escape") {
                setCursor(null);
                setLock(null);
                return;
              }
              const i = (
                {
                  ArrowLeft: current - 1,
                  ArrowRight: current + 1,
                  ArrowUp: current + 1,
                  ArrowDown: current - 1,
                  Home: 0,
                  End: last,
                } as Record<string, number>
              )[e.key];
              if (i != null) {
                e.preventDefault();
                setLock(null);
                setCursor({ el: e.currentTarget, i: Math.max(0, Math.min(last, i)) });
              }
            }}
          >
            {[0, 1, 2, 3, 4].map((t) => (
              <span className="dub-guide" key={t} style={{ bottom: t * 25 + "%" }}>
                <span>{fmt(t * step)}</span>
              </span>
            ))}
            <svg key={period + String(bars)} viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id={uid} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="#518ff7" stopOpacity=".26" />
                  <stop offset="1" stopColor="#518ff7" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {bars ? (
                series.map(({ n, week }, i) => (
                  <rect
                    key={week}
                    x={((i + 0.16) * 1000) / series.length}
                    y={200 - (200 * n) / top}
                    width={680 / series.length}
                    height={(200 * n) / top}
                    rx="3"
                    fill={i === cursor?.i ? "#3676e2" : "#95bcfc"}
                  />
                ))
              ) : (
                <>
                  <path
                    d={path + " L" + pos(last) * 1000 + " 200 L" + pos(0) * 1000 + " 200Z"}
                    fill={"url(#" + uid + ")"}
                  />
                  <path
                    d={path}
                    fill="none"
                    stroke="#528ff3"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
            </svg>
            {[0, 1, 2, 3, 4, 5, 6].map((t) => {
              const i = Math.round((last * t) / 6);
              return (
                <span key={t} className="dub-date" style={{ left: pos(i) * 100 + "%" }}>
                  {date(series[i]!.week)}
                </span>
              );
            })}
            {cursor && point && (
              <>
                <span className="dub-cross" style={{ left: pos(cursor.i) * 100 + "%" }}>
                  <i style={{ bottom: (point.n / top) * 100 + "%" }} />
                </span>
                <Tip
                  anchor={cursor.el}
                  x={pos(cursor.i)}
                  title={interval(point)}
                  value={fmt(point.n) + " new creative" + (point.n === 1 ? "" : "s")}
                  detail={point.active + " still active" + (lock != null ? " · Pinned" : "")}
                />
              </>
            )}
          </div>
          <footer>
            {total
              ? "Weeks start Monday · Current week through " + date(series[last]!.end, true)
              : "No recorded launches in this period."}
          </footer>
        </>
      )}
    </section>
  );
}
