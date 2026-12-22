"use client";

import { CATEGORIES } from "@signal/shared/catalog";
import {
  BarChart3,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Globe,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Languages,
  ListFilter,
  Loader,
  Search,
  Sparkles,
  Tag,
  Target,
} from "@/components/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { AD_STYLES } from "@/lib/ad-styles";
import {
  AD_COUNT_OPTIONS,
  COUNTRIES,
  LANGUAGES,
  LAUNCHED_OPTIONS,
  PRICE_LABEL,
  RANK_OPTIONS,
  RUNTIME_OPTIONS,
  type FeedQuery,
} from "@/components/feed/feed-filters";
import { cn } from "@/lib/utils";

type Patch = Partial<Record<keyof FeedQuery, string | undefined>>;

interface FilterOption {
  value: string;
  label: string;
  sublabel?: string;
  patch: Patch;
  active: boolean;
}

interface FilterGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeLabel?: string;
  options: FilterOption[];
}

const FORMAT_OPTIONS: [string, string][] = [
  ["all", "All media types"],
  ["video", "Video"],
  ["image", "Image"],
  ["carousel", "Carousel"],
  ["dco", "Catalog / Dynamic"],
];

export function AddFilterPopover({
  query,
  activeNiche,
  homeNiche,
  activeCount,
  onChange,
}: {
  query: FeedQuery;
  activeNiche: string;
  homeNiche: string;
  activeCount: number;
  onChange: (patch: Patch) => void;
}) {
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSubmenu(null);
        setSearch("");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (submenu) {
          setSubmenu(null);
        } else {
          setOpen(false);
          setSearch("");
        }
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, submenu]);

  const groups = useMemo<FilterGroup[]>(() => {
    const currentFormat = query.format ?? "all";
    const currentStatus = query.status ?? (query.active === "1" ? "active" : "all");
    const currentCategory = CATEGORIES.some((c) => c.id === activeNiche) ? activeNiche : "all";
    const activeStyle = AD_STYLES.find((s) => s.id === query.style);

    return [
      {
        id: "media",
        label: "Media type",
        icon: ImageIcon,
        activeLabel: currentFormat !== "all" ? FORMAT_OPTIONS.find((f) => f[0] === currentFormat)?.[1] : undefined,
        options: FORMAT_OPTIONS.map(([val, label]) => ({
          value: val,
          label,
          active: currentFormat === val,
          patch: { format: val === "all" ? "all" : val },
        })),
      },
      {
        id: "status",
        label: "Status",
        icon: Loader,
        activeLabel: currentStatus === "active" ? "Active" : currentStatus === "inactive" ? "Inactive" : undefined,
        options: [
          { value: "all", label: "All statuses", active: currentStatus === "all", patch: { status: undefined, active: undefined } },
          { value: "active", label: "Active", sublabel: "Currently delivering", active: currentStatus === "active", patch: { status: "active", active: undefined } },
          { value: "inactive", label: "Inactive", sublabel: "Paused or completed", active: currentStatus === "inactive", patch: { status: "inactive", active: undefined } },
        ],
      },
      {
        id: "industry",
        label: "Industry",
        icon: Target,
        activeLabel: currentCategory !== "all" ? CATEGORIES.find((c) => c.id === currentCategory)?.label : undefined,
        options: [
          {
            value: "all",
            label: "All industries",
            active: currentCategory === "all",
            patch: { niche: homeNiche === "brands" ? undefined : "brands", brand: undefined },
          },
          ...CATEGORIES.map((c) => ({
            value: c.id,
            label: c.label,
            active: currentCategory === c.id,
            patch: { niche: c.id === homeNiche ? undefined : c.id, brand: undefined },
          })),
        ],
      },
      {
        id: "visual_format",
        label: "Visual format",
        icon: Eye,
        activeLabel: activeStyle?.label,
        options: [
          { value: "all", label: "All visual formats", active: !query.style, patch: { style: undefined } },
          ...AD_STYLES.map((s) => ({
            value: s.id,
            label: s.label,
            sublabel: s.description,
            active: query.style === s.id,
            patch: { style: s.id },
          })),
        ],
      },
      {
        id: "launched",
        label: "Launched",
        icon: Calendar,
        activeLabel: LAUNCHED_OPTIONS.find((o) => o[0] === query.launched)?.[1],
        options: [
          { value: "any", label: "Any launch date", active: !query.launched, patch: { launched: undefined } },
          ...LAUNCHED_OPTIONS.map(([val, label]) => ({
            value: val,
            label,
            active: query.launched === val,
            patch: { launched: val },
          })),
        ],
      },
      {
        id: "runtime",
        label: "Runtime",
        icon: Clock,
        activeLabel: query.days ? `${query.days}+ days` : undefined,
        options: [
          { value: "any", label: "Any runtime", active: !query.days, patch: { days: undefined } },
          ...RUNTIME_OPTIONS.map(([val, label]) => ({
            value: val,
            label,
            active: query.days === val,
            patch: { days: val },
          })),
        ],
      },
      {
        id: "ad_count",
        label: "Ad count",
        icon: InfinityIcon,
        activeLabel: query.minAds ? `${query.minAds}+ ads` : undefined,
        options: [
          { value: "any", label: "Any ad count", active: !query.minAds, patch: { minAds: undefined } },
          ...AD_COUNT_OPTIONS.map(([val, label]) => ({
            value: val,
            label,
            active: query.minAds === val,
            patch: { minAds: val },
          })),
        ],
      },
      {
        id: "impressions_rank",
        label: "Impressions rank",
        icon: BarChart3,
        activeLabel: RANK_OPTIONS.find((o) => o[0] === query.rank)?.[1]?.split(" (")[0],
        options: [
          { value: "any", label: "All ranks", active: !query.rank, patch: { rank: undefined } },
          ...RANK_OPTIONS.map(([val, label]) => ({
            value: val,
            label,
            active: query.rank === val,
            patch: { rank: val },
          })),
        ],
      },
      {
        id: "country",
        label: "Target country",
        icon: Globe,
        activeLabel: COUNTRIES.find((c) => c[0] === query.country)?.[1],
        options: [
          { value: "all", label: "All countries", active: !query.country, patch: { country: undefined } },
          ...COUNTRIES.map(([val, label]) => ({
            value: val,
            label,
            active: query.country === val,
            patch: { country: val },
          })),
        ],
      },
      {
        id: "language",
        label: "Language",
        icon: Languages,
        activeLabel: LANGUAGES.find((l) => l[0] === query.lang)?.[1],
        options: [
          { value: "all", label: "All languages", active: !query.lang, patch: { lang: undefined } },
          ...LANGUAGES.map(([val, label]) => ({
            value: val,
            label,
            active: query.lang === val,
            patch: { lang: val },
          })),
        ],
      },
      {
        id: "price",
        label: "Price",
        icon: Tag,
        activeLabel: query.price ? PRICE_LABEL[query.price] : undefined,
        options: [
          { value: "any", label: "Any price", active: !query.price, patch: { price: undefined } },
          ...Object.entries(PRICE_LABEL).map(([val, label]) => ({
            value: val,
            label,
            active: query.price === val,
            patch: { price: val },
          })),
        ],
      },
    ];
  }, [query, activeNiche, homeNiche]);

  const activeGroup = useMemo(() => groups.find((g) => g.id === submenu) ?? null, [groups, submenu]);
  const needle = search.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!needle) return null;
    const matchedGroups = groups.filter((g) => g.label.toLowerCase().includes(needle));
    const matchedOptions: { group: FilterGroup; option: FilterOption }[] = [];
    for (const g of groups) {
      for (const o of g.options) {
        if (o.value === "all" || o.value === "any") continue;
        if (o.label.toLowerCase().includes(needle) || (o.sublabel && o.sublabel.toLowerCase().includes(needle))) {
          matchedOptions.push({ group: g, option: o });
        }
      }
    }
    return { matchedGroups, matchedOptions: matchedOptions.slice(0, 14) };
  }, [groups, needle]);

  function apply(patch: Patch) {
    onChange(patch);
    setOpen(false);
    setSubmenu(null);
    setSearch("");
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((v) => !v);
          setSubmenu(null);
          setSearch("");
        }}
        className="atria-btn"
      >
        <ListFilter />
        <span>Add filter</span>
        {activeCount > 0 && (
          <span className="ml-0.5 inline-flex size-4 items-center justify-center rounded-md bg-foreground text-xs font-semibold text-background tabular-nums">
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Add filter"
          className="absolute top-[calc(100%+6px)] left-0 z-40 w-[276px] overflow-hidden rounded-xl border border-border/90 bg-popover text-popover-foreground shadow-[0_14px_38px_-10px_rgba(0,0,0,0.18)]"
        >
          {/* Search bar at top (matching reference image 1) */}
          <div className="flex items-center gap-2 border-b border-border/80 px-3 py-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (e.target.value.trim()) setSubmenu(null);
              }}
              placeholder={activeGroup ? `Search ${activeGroup.label.toLowerCase()}…` : "Search filters"}
              className="w-full bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>

          <div className="max-h-[380px] overflow-y-auto p-1.5">
            {/* Search results across all filter groups & options */}
            {searchResults ? (
              searchResults.matchedGroups.length === 0 && searchResults.matchedOptions.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-muted-foreground">No filters matching &ldquo;{search}&rdquo;</p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {searchResults.matchedGroups.map((g) => {
                    const Icon = g.icon;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setSearch("");
                          setSubmenu(g.id);
                        }}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-foreground transition-colors hover:bg-muted/80"
                      >
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="flex-1 truncate">{g.label}</span>
                        <ChevronRight className="size-3.5 text-muted-foreground" />
                      </button>
                    );
                  })}
                  {searchResults.matchedOptions.map(({ group, option }) => {
                    const Icon = group.icon;
                    return (
                      <button
                        key={`${group.id}-${option.value}`}
                        type="button"
                        onClick={() => apply(option.patch)}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition-colors hover:bg-muted/80"
                      >
                        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-foreground">{option.label}</span>
                          <span className="block truncate text-xs text-muted-foreground">{group.label}</span>
                        </span>
                        {option.active && <Check className="size-3.5 shrink-0 text-foreground" />}
                      </button>
                    );
                  })}
                </div>
              )
            ) : activeGroup ? (
              /* Submenu view */
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => setSubmenu(null)}
                  className="mb-1 flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                >
                  <ChevronLeft className="size-3.5" />
                  <span>{activeGroup.label}</span>
                </button>
                {activeGroup.options.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => apply(opt.patch)}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors hover:bg-muted/80",
                      opt.active && "bg-muted/70 font-medium text-foreground",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block leading-tight">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="mt-0.5 block line-clamp-1 text-xs font-normal text-muted-foreground">
                          {opt.sublabel}
                        </span>
                      )}
                    </span>
                    {opt.active && <Check className="mt-0.5 size-3.5 shrink-0 text-foreground" />}
                  </button>
                ))}
              </div>
            ) : (
              /* Root filter dimensions list */
              <div className="flex flex-col gap-0.5">
                {groups.map((g) => {
                  const Icon = g.icon;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSubmenu(g.id)}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted/80"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1 truncate font-medium">{g.label}</span>
                      {g.activeLabel && (
                        <span className="max-w-[92px] truncate rounded-md bg-foreground/8 px-1.5 py-0.5 text-xs font-medium text-foreground">
                          {g.activeLabel}
                        </span>
                      )}
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/75" />
                    </button>
                  );
                })}
                <div className="my-1 border-t border-border/70" />
                <button
                  type="button"
                  onClick={() => apply({ new: query.new ? undefined : "1" })}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted/80"
                >
                  <Sparkles className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex-1 truncate font-medium">Challenger brands only</span>
                  {query.new === "1" && <Check className="size-3.5 shrink-0 text-foreground" />}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
