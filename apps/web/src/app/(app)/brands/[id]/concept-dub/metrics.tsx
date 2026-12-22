"use client";
import { useId } from "react";
import { ArrowUpRight, Check } from "@/components/icons";
import { useUrlState } from "@/lib/url-state";

function MetricIcon({ index }: { index: number }) {
  const id = useId();
  const colors = [
    ["#92caff", "#2362e3"],
    ["#69e7c2", "#00a272"],
    ["#ffbe74", "#fc6328"],
    ["#c1a8ff", "#7744df"],
  ][index]!;
  return (
    <svg className="dub-symbol" viewBox="0 0 48 48" aria-hidden="true" fill={"url(#" + id + ")"}>
      <defs>
        <linearGradient id={id} x1="0" x2=".7" y1="0" y2="1">
          <stop stopColor={colors[0]} />
          <stop offset="1" stopColor={colors[1]} />
        </linearGradient>
      </defs>
      {index === 0 &&
        [10, 5, 0].map((dy, i) => (
          <g key={dy} transform={"translate(0 " + dy + ")"} opacity={0.45 + i * 0.275}>
            <path
              d="M5 18Q5 16 8 14.5L21 8Q24 6.5 27 8L40 14.5Q46 18 40 21.5L27 28Q24 29.5 21 28L8 21.5Q5 20 5 18Z"
              stroke="white"
              strokeWidth="1.25"
            />
          </g>
        ))}
      {index === 1 && (
        <>
          <circle cx="24" cy="24" r="18" opacity=".22" />
          <circle cx="24" cy="24" r="15.5" />
          <path d="M20 17.5Q20 16 21.5 16.8L32 23Q33.5 24 32 25L21.5 31.2Q20 32 20 30.5Z" fill="white" />
        </>
      )}
      {index === 2 && (
        <g transform="rotate(-8 24 24)">
          <rect x="7" y="9" width="33" height="31" rx="8" />
          <path stroke="white" strokeWidth="2" opacity=".85" d="M7 18H40" />
          <path d="M16 7V13M31 7V13" stroke={colors[1]} strokeWidth="3" strokeLinecap="round" />
          <path d="M24 23V34M18.5 28.5H29.5" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      )}
      {index === 3 && (
        <>
          <path d="M20 5H28M24 5V11M36 15L39 12" stroke={colors[1]} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="24" cy="26" r="17" />
          <path d="M24 14A12 12 0 0 1 36 26H24" fill="white" opacity=".32" />
          <path d="M24 16V26L31 30" strokeWidth="2.7" fill="none" stroke="white" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function Metrics({
  all,
  active,
  recent,
  longest,
  previous,
  video,
  longestStart,
}: {
  longestStart: string | null;
  previous: number;
  video: number;
  all: number;
  active: number;
  recent: number | null;
  longest: number | null;
}) {
  const [tab, setTab] = useUrlState<string>("tab", "ads");
  const [status, setStatus] = useUrlState<string>("status", "all");
  const [sort, setSort] = useUrlState<string>("sort", "fresh");
  const [platform, setPlatform] = useUrlState<string>("platform", "all");
  const [format, setFormat] = useUrlState<string>("format", "all");
  const [query, setQuery] = useUrlState<string>("q", "");
  const current =
    tab !== "ads" || platform !== "all" || format !== "all" || query
      ? -1
      : status === "active"
        ? 1
        : status === "recent"
          ? 2
          : sort === "longest"
            ? 3
            : sort === "fresh"
              ? 0
              : -1;
  function show(i: number) {
    setQuery("");
    setPlatform("all");
    setFormat("all");
    setStatus(i === 1 ? "active" : i === 2 ? "recent" : "all");
    setSort(i === 3 ? "longest" : i === 2 ? "newest" : "fresh");
    setTab("ads");
  }
  return (
    <div className="dub-metric-strip" role="group" aria-label="Explore the creative library">
      {["Unique creatives", "Active now", "New creatives", "Longest running"].map((label, i) => {
        const value = [all, active, recent, longest][i];
        const selected = i === current;
        return (
          <button
            type="button"
            className="dub-metric"
            aria-pressed={selected}
            key={label}
            onClick={() => show(selected ? 0 : i)}
            disabled={value == null}
            title={
              selected && i !== 0
                ? "Show all creatives"
                : [
                    "Show all creatives",
                    "Show active creatives",
                    "Show launches from the last 28 days",
                    "Sort creatives by longest runtime",
                  ][i]
            }
          >
            <span className="dub-stat-title">
              <MetricIcon index={i} />
              {label}
              {i === 2 && " · 4w"}
            </span>
            <span className="dub-stat-value">
              <strong>
                {value?.toLocaleString("en") ?? "—"}
                {i === 3 && value != null && <small>{value === 1 ? "day" : "days"}</small>}
              </strong>
              <small>
                {
                  [
                    video + " video" + (video === 1 ? "" : "s"),
                    all ? Math.round((active / all) * 100) + "% of library" : "",
                    recent === null ? "" : (recent > previous ? "+" : "") + (recent - previous) + " vs prior 4w",
                    longestStart
                      ? "Started " +
                        new Date(longestStart + "T00:00:00Z").toLocaleDateString("en-US", {
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        })
                      : "",
                  ][i]
                }
              </small>
            </span>
            {selected && i !== 0 ? <Check size={16} /> : <ArrowUpRight size={15} />}
          </button>
        );
      })}
    </div>
  );
}
