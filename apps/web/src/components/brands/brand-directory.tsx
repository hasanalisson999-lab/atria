"use client";

import { ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  Globe2,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog } from "radix-ui";
import { addBrandFromMeta, searchMetaPages, type MetaBrandResult } from "@/app/search-actions";
import { BrandAvatar } from "@/components/brand-avatar";
import { BrandContentShowcase } from "@/components/brands/brand-content-showcase";
import { BrandPreview } from "@/components/brands/brand-preview";
import { IgnoreButton, TrackButton } from "@/components/brands/track-button";
import { WebsiteButton } from "@/components/brands/website-button";
import { useSettingsModal } from "@/components/settings/settings-modal";
import {
  brandCounts,
  libraryTabs,
  matchesBrandTab,
  profileCompetitors,
  sortBrands,
  type BrandEvidence,
  type DirectoryBrand,
  type LibraryCategory,
} from "@/lib/brand-library";
import { availableImage, savedProduct, type BrandShowcase } from "@/lib/brand-reference";
import { normName } from "@/lib/norm";
import { brandSearchQuery } from "@/lib/official-brand-domain";
import { DiscoverRail } from "@/components/feed/discover-rail";
import { Hero } from "@/components/shell/hero";
import { Button } from "@/components/ui/button";
import { PickMenu, SearchField } from "@/components/ui/controls";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import "./brands-workspace.css";

const SORTS = [
  { id: "live", label: "Most live ads" },
  { id: "launching", label: "Newest launches" },
  { id: "proven", label: "Longest running" },
  { id: "az", label: "Alphabetical (A–Z)" },
] as const;
type Sort = (typeof SORTS)[number]["id"];

const compact = (n: number | null) =>
  n == null ? null : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

const PAGE = 15;

const SUGGESTED_BRANDS = [
  { name: "Flux Footwear", domain: "fluxfootwear.com", category: "Footwear" },
  { name: "Allbirds", domain: "allbirds.com", category: "Footwear" },
  { name: "On Running", domain: "on.com", category: "Footwear" },
  { name: "HOKA", domain: "hoka.com", category: "Footwear" },
  { name: "Altra Running", domain: "altrarunning.com", category: "Footwear" },
  { name: "Mount to Coast", domain: "mounttocoast.com", category: "Footwear" },
  { name: "Vuori", domain: "vuoriclothing.com", category: "Apparel" },
  { name: "Glossier", domain: "glossier.com", category: "Skincare" },
] as const;

/** Collect up to 3 real preview images for a brand row (creative thumbnails or product packshots). */
function brandRowThumbs(b: DirectoryBrand, media?: BrandEvidence): string[] {
  const out: string[] = [];
  const push = (url?: string | null) => {
    if (!url || out.includes(url)) return;
    out.push(url);
  };
  for (const t of media?.thumbs ?? []) {
    push(t);
    if (out.length >= 3) return out;
  }
  for (const p of b.showcase?.products ?? []) {
    if (availableImage(p.image)) push(p.image);
    if (out.length >= 3) return out;
  }
  const saved = b.quality === "brand" ? savedProduct(b.name) : null;
  if (saved?.image && availableImage(saved.image)) push(saved.image);
  if (media?.website_reference?.image && availableImage(media.website_reference.image)) {
    push(media.website_reference.image);
  }
  return out.slice(0, 3);
}

export function BrandDirectory({
  rows,
  myName,
  competitorNames,
  categories,
  preferredCategory,
}: {
  rows: DirectoryBrand[];
  myName: string | null;
  competitorNames: string[];
  categories: LibraryCategory[];
  preferredCategory: string | null;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const { openSettings, prefetchSettings } = useSettingsModal();
  const prefetchBrand = useCallback((id: string) => router.prefetch(`/brands/${id}`), [router]);
  const counts = useMemo(() => brandCounts(rows), [rows]);

  const cats = useMemo(
    () =>
      [...categories]
        .filter((c) => (counts[c.id] ?? 0) > 0)
        .sort(
          (a, b) =>
            Number(b.id === preferredCategory) - Number(a.id === preferredCategory) ||
            (counts[b.id] ?? 0) - (counts[a.id] ?? 0),
        ),
    [categories, counts, preferredCategory],
  );
  const tabs = useMemo(() => [...libraryTabs, ...cats], [cats]);

  // Instant optimistic local state synced with URL
  const urlTab = params.get("tab");
  const urlSort = params.get("sort");
  const urlPage = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const [tabId, setTabId] = useState<string>(() => tabs.find((t) => t.id === urlTab)?.id ?? libraryTabs[0]!.id);
  const [sort, setSort] = useState<Sort>(() => SORTS.find((s) => s.id === urlSort)?.id ?? "live");
  const [pageNum, setPageNum] = useState<number>(urlPage);

  useEffect(() => {
    const syncFromUrl = () => {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get("tab");
      const s = sp.get("sort");
      const p = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
      setTabId(tabs.find((item) => item.id === t)?.id ?? libraryTabs[0]!.id);
      setSort(SORTS.find((item) => item.id === s)?.id ?? "live");
      setPageNum(p);
    };
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [tabs]);

  const active = tabs.find((t) => t.id === tabId) ?? libraryTabs[0]!;
  const activeIsCategory = cats.some((c) => c.id === active.id);
  const [activeOnly, setActiveOnly] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);

  const competitors = useMemo(() => profileCompetitors(rows, competitorNames, myName), [rows, competitorNames, myName]);
  const sorted = useMemo(
    () => sortBrands(rows.filter((b) => matchesBrandTab(b, active.id) && (!activeOnly || b.active_ads > 0)), sort),
    [rows, active.id, sort, activeOnly],
  );
  const index = useMemo(() => rows.filter((b) => b.status !== "ignored"), [rows]);

  // Real executive library metrics (zero fake data)
  const libraryStats = useMemo(() => {
    const vetted = rows.filter((b) => b.status !== "ignored" && b.quality === "brand");
    let activeBrands = 0;
    let totalLiveAds = 0;
    let totalNew14d = 0;
    let tracked = 0;
    for (const b of vetted) {
      if (b.active_ads > 0) activeBrands++;
      totalLiveAds += b.active_ads;
      totalNew14d += b.new_14d;
    }
    for (const b of rows) {
      if (b.status === "tracked") tracked++;
    }
    return {
      vettedCount: vetted.length,
      activeBrands,
      activePct: vetted.length ? Math.round((activeBrands / vetted.length) * 100) : 0,
      totalLiveAds,
      totalNew14d,
      tracked,
    };
  }, [rows]);

  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [allCompetitors, setAllCompetitors] = useState(false);
  // Default to elevated Tracking-style rows, with instant toggle to elevated Grid cards
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [showcases, setShowcases] = useState<Record<string, BrandShowcase>>({});
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const currentPage = Math.min(Math.max(1, pageNum), totalPages);
  const pageStart = (currentPage - 1) * PAGE;
  const [media, setMedia] = useState<Record<string, BrandEvidence>>({});
  const [failed, setFailed] = useState("");
  const [attempt, setAttempt] = useState(0);
  const directoryHeadRef = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const [shelfNav, setShelfNav] = useState({ prev: false, next: false });

  const featured = active.id === "brands" ? competitors : [];
  const saveShowcase = (id: string, showcase: BrandShowcase) =>
    setShowcases((previous) => ({ ...previous, [id]: showcase }));
  const withShowcase = (b: DirectoryBrand) => (showcases[b.id] ? { ...b, showcase: showcases[b.id] } : b);
  const cards = sorted.slice(pageStart, pageStart + PAGE);

  const missing = q.trim()
    ? ""
    : [...new Set([...featured.map((b) => b.id), ...cards.map((b) => b.id)])]
        .filter((id) => !media[id])
        .slice(0, 40)
        .sort()
        .join(",");

  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    fetch("/api/brands/previews?ids=" + missing, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error("Preview request failed");
        const data: Record<string, BrandEvidence> = await r.json();
        if (!controller.signal.aborted) {
          setMedia((previous) => ({ ...previous, ...data }));
          setFailed("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(missing);
      });
    return () => controller.abort();
  }, [missing, attempt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === "/" &&
        !(
          event.target instanceof HTMLElement &&
          (event.target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName))
        )
      ) {
        event.preventDefault();
        input.current?.focus();
      }
      if (event.key === "Escape") {
        setSortOpen(false);
      }
    };
    const onDown = (event: PointerEvent) => {
      if (sortRef.current && !sortRef.current.contains(event.target as Node)) {
        setSortOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, []);

  const updateShelfNav = useCallback(() => {
    const el = shelfRef.current;
    if (!el) return;
    setShelfNav({
      prev: el.scrollLeft > 8,
      next: el.scrollLeft + el.clientWidth < el.scrollWidth - 8,
    });
  }, []);

  useEffect(() => {
    updateShelfNav();
    window.addEventListener("resize", updateShelfNav);
    return () => window.removeEventListener("resize", updateShelfNav);
  }, [updateShelfNav, cats.length]);

  const scrollShelf = (dir: -1 | 1) => {
    const el = shelfRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.6), behavior: "smooth" });
  };

  const href = (tab: string, order: Sort, page = 1) => {
    const sp = new URLSearchParams({ tab, sort: order });
    if (page > 1) sp.set("page", String(page));
    return "/brands?" + sp;
  };

  const selectView = (nextTab: string, nextSort: Sort) => {
    setTabId(nextTab);
    setSort(nextSort);
    setPageNum(1);
    setQ("");
    setAdding(false);
    const url = href(nextTab, nextSort, 1);
    if (url !== location.pathname + location.search) window.history.pushState(null, "", url);
  };

  const goToPage = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    setPageNum(clamped);
    const url = href(active.id, sort, clamped);
    if (url !== location.pathname + location.search) window.history.pushState(null, "", url);
    directoryHeadRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const paginationSlots = useMemo(() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const out: (number | "...")[] = [1];
    if (currentPage > 3) out.push("...");
    for (let p = Math.max(2, currentPage - 1); p <= Math.min(totalPages - 1, currentPage + 1); p++) out.push(p);
    if (currentPage < totalPages - 2) out.push("...");
    out.push(totalPages);
    return out;
  }, [currentPage, totalPages]);

  const categoryLabel = (b: DirectoryBrand) => cats.find((c) => c.id === b.category)?.label;
  const shownCompetitors = allCompetitors ? featured : featured.slice(0, 6);
  const activeSortMeta = SORTS.find((s) => s.id === sort) ?? SORTS[0];
  const maxActiveOnPage = useMemo(() => Math.max(1, ...cards.map((c) => c.active_ads)), [cards]);

  return (
    <div className="flex flex-col gap-6 pb-10">
      <Hero
        label="Brands"
        tone="pink"
        title={<>{libraryStats.vettedCount.toLocaleString("en-US")} brands, {libraryStats.totalLiveAds.toLocaleString("en-US")} ads <em>live</em> now.</>}
        notes={["who", "what", "how long"]}
        art={[["shop", 18, 14, 128, -4], ["gem", 62, 12, 56, 10], ["mug", 66, 46, 96, 6], ["asterisk", 48, 72, 40], ["heart", 6, 66, 44, -10], ["cloud", 82, 4, 56]]}
        actions={
          <>
            <Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add brand</Button>
            <SearchField
              ref={input}
              value={q}
              onChange={setQ}
              onClear={() => {
                setQ("");
                input.current?.focus();
              }}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                setQ("");
                setAdding(false);
              }}
              aria-label="Search brands by name or domain"
              placeholder="Brand or domain"
            />
          </>
        }
      />

      {!q.trim() && (
        <div ref={directoryHeadRef} className="flex scroll-mt-4 flex-col gap-4">
          {cats.length > 0 && (
            <DiscoverRail label="Categories">
              {[{ id: "brands", label: "All" }, ...cats].map((c) => {
                const on = active.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-current={on ? "page" : undefined}
                    onClick={() => selectView(on ? "brands" : c.id, sort)}
                    className="atria-btn data-on:border-transparent data-on:bg-[var(--c-pink)] data-on:text-[#1f1e1c]"
                    data-on={on || undefined}
                  >
                    {c.label}
                    <span className="atria-count">{(counts[c.id] ?? 0).toLocaleString("en-US")}</span>
                  </button>
                );
              })}
            </DiscoverRail>
          )}
          <div className="flex flex-wrap items-center gap-2 border-y py-3">
            <Segmented label="Brand lists" value={active.id} onChange={(id) => selectView(id, sort)} items={libraryTabs.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] || undefined }))} />
            <Button
              variant="ghost"
              aria-pressed={activeOnly}
              icon={<span className={cn("size-2 rounded-full", activeOnly ? "bg-ok" : "bg-foreground/25")} />}
              onClick={() => {
                setActiveOnly((v) => !v);
                setPageNum(1);
              }}
            >
              Live only
            </Button>
            <span className="ml-auto" />
            <PickMenu label="Sort" value={sort} options={SORTS} onChange={(id) => selectView(active.id, id)} />
            <Segmented label="Layout" value={layout} onChange={setLayout} items={[{ id: "list", label: "Rows", icon: <List /> }, { id: "grid", label: "Grid", icon: <LayoutGrid /> }]} />
          </div>
        </div>
      )}

      {/* Main Content Area: Live Search vs Brand Directory */}
      {q.trim() ? (
        <FindResults q={q.trim()} index={index} category={activeIsCategory ? active.id : null} />
      ) : (
        <>
          {/* Optional Competitor Callout (when configured in brand settings) */}
          {featured.length > 0 && currentPage === 1 && !activeIsCategory && active.id === "brands" && (
            <section className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <h2 className="mr-auto font-display text-lg font-semibold tracking-[-0.02em]">Your competitors</h2>
                {featured.length > 6 && (
                  <Button size="sm" variant="ghost" onClick={() => setAllCompetitors((v) => !v)}>
                    {allCompetitors ? "Show 6" : `Show all ${featured.length}`}
                  </Button>
                )}
                <Button size="sm" onClick={() => openSettings("brand")} onMouseEnter={prefetchSettings}>
                  Edit
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {shownCompetitors.map((b) => (
                  <Link key={b.id} href={`/brands/${b.id}`} onMouseEnter={() => prefetchBrand(b.id)} className="group flex items-center gap-4 border bg-card p-4 outline-none transition-colors duration-150 hover:border-foreground focus-visible:border-foreground">
                    <BrandAvatar name={b.name} src={withShowcase(b).showcase?.logo ?? b.logo_url} fallbackSrc={media[b.id]?.logo_small} domain={b.domain} className="size-12 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate font-display text-base font-semibold tracking-[-0.02em]">{b.name}</span>
                      <span className="truncate text-[13px] text-muted-foreground tabular-nums">
                        {b.active_ads.toLocaleString("en-US")} live{b.new_14d > 0 && `, ${b.new_14d.toLocaleString("en-US")} new`}
                      </span>
                    </span>
                    <ArrowRight className="size-5 shrink-0 transition-transform duration-300 ease-[var(--ease-out-quart)] group-hover:translate-x-1" />
                  </Link>
                ))}
              </div>
            </section>
          )}

          {failed && failed === missing && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 text-sm text-muted-foreground dark:bg-card"
            >
              <span>Some brand creative previews could not load.</span>
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                data-variant="outline" className="atria-btn"
              >
                <RotateCw className="size-3.5" />
                Retry previews
              </button>
            </div>
          )}

          {/* Brand Directory List (Tracking-style Elevated Rows) or Elevated Grid */}
          {cards.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-16 text-center dark:bg-card">
              <h3 className="font-display text-lg font-medium text-foreground">
                {active.id === "tracked"
                  ? "No brands followed yet"
                  : active.id === "ignored"
                    ? "No hidden brands"
                    : activeOnly
                      ? "No active brands in this view"
                      : "Nothing here yet"}
              </h3>
              <p className="max-w-md text-sm text-muted-foreground">
                {active.id === "tracked"
                  ? "Follow any brand in the directory to monitor its live ad volume and creative shifts."
                  : activeOnly
                    ? "Turn off Active only or switch categories to browse the full library."
                    : "Search any brand or website domain above to pull it live from Meta Ad Library."}
              </p>
              <div className="mt-1 flex items-center gap-2">
                {activeOnly && (
                  <button
                    type="button"
                    onClick={() => setActiveOnly(false)}
                    data-variant="outline" className="atria-btn"
                  >
                    Show all brands
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  data-variant="primary" className="atria-btn"
                >
                  <Plus className="size-4" />
                  Add brand
                </button>
              </div>
            </div>
          ) : layout === "list" ? (
            <div>
              <div className="caps hidden border-b pb-3 text-muted-foreground md:grid md:grid-cols-[minmax(230px,1.5fr)_minmax(150px,1fr)_minmax(110px,0.7fr)_minmax(110px,0.7fr)_188px_116px] md:gap-6">
                <span>Brand</span>
                <span>Live ads</span>
                <span>New in 14 days</span>
                <span>Longest run</span>
                <span>Latest ads</span>
                <span />
              </div>
              {cards.map((b) => {
                const hydrated = withShowcase(b);
                const m = media[b.id];
                const thumbs = brandRowThumbs(hydrated, m).slice(0, 3);
                return (
                  <article
                    key={b.id}
                    onMouseEnter={() => prefetchBrand(b.id)}
                    onClick={() => router.push(`/brands/${b.id}`)}
                    className="atria-density-row group relative grid cursor-pointer grid-cols-1 gap-4 border-b py-4 transition-colors duration-150 hover:bg-card md:grid-cols-[minmax(230px,1.5fr)_minmax(150px,1fr)_minmax(110px,0.7fr)_minmax(110px,0.7fr)_188px_116px] md:items-center md:gap-6"
                  >
                    <div className="flex min-w-0 items-center gap-4">
                      <BrandAvatar name={b.name} src={hydrated.showcase?.logo ?? b.logo_url} fallbackSrc={m?.logo_small} domain={b.domain} className="size-14 shrink-0" />
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="flex items-center gap-1.5">
                          <Link href={`/brands/${b.id}`} onClick={(e) => e.stopPropagation()} className="truncate font-display text-base font-semibold tracking-[-0.02em]">
                            {b.name}
                          </Link>
                          {b.quality === "brand" && <BadgeCheck className="size-4 shrink-0 text-[var(--brand-accent)]" aria-label="Verified brand" />}
                        </span>
                        <span className="truncate text-[13px] text-muted-foreground">{categoryLabel(b) ?? b.domain}</span>
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-col gap-2">
                      <span className="font-display text-lg leading-6 font-medium tabular-nums">
                        {b.active_ads.toLocaleString("en-US")}
                        <span className="text-[13px] text-muted-foreground md:hidden"> live ads</span>
                      </span>
                      <span aria-hidden className="ticks h-2.5 w-full max-w-36" style={{ "--v": Math.min(1, b.active_ads / maxActiveOnPage), "--tick-color": "var(--c-pink)" } as React.CSSProperties} />
                    </div>
                    <span className="text-[15px] tabular-nums">
                      {b.new_14d > 0 ? `+${b.new_14d.toLocaleString("en-US")}` : <span className="text-muted-foreground">None</span>}
                      <span className="text-[13px] text-muted-foreground md:hidden"> new in 14 days</span>
                    </span>
                    <span className="text-[15px] tabular-nums">
                      {b.longest_days != null ? `${b.longest_days} days` : <span className="text-muted-foreground">Unknown</span>}
                      <span className="text-[13px] text-muted-foreground md:hidden"> longest run</span>
                    </span>
                    <div className="flex h-14 items-center gap-2.5">
                      {thumbs.map((src, idx) =>
                        /\.(mp4|webm|mov)(?:[?#]|$)/i.test(src) ? (
                          <video key={idx} src={`${src}#t=0.3`} muted playsInline preload="none" className="h-14 w-auto max-w-14 object-contain" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img key={idx} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-14 w-auto max-w-14 object-contain" />
                        ),
                      )}
                    </div>
                    <div className="flex items-center gap-1 md:justify-end" onClick={(e) => e.stopPropagation()}>
                      <span className="opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <IgnoreButton brandId={b.id} status={b.status} />
                      </span>
                      <TrackButton brandId={b.id} status={b.status} size="sm" />
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* Elevated Grid View matching Tracking Bento Card Design */
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((b) => {
                const hydrated = withShowcase(b);
                const m = media[b.id];
                const catName = categoryLabel(b);
                return (
                  <li
                    key={b.id}
                    data-brand-name={b.name}
                    onMouseEnter={() => prefetchBrand(b.id)}
                    onClick={() => router.push(`/brands/${b.id}`)}
                    className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl bg-card ring-1 ring-border transition-all duration-150 hover:-translate-y-0.5 dark:bg-card dark:hover:bg-surface-2"
                  >
                    <div className="relative h-[184px] overflow-hidden bg-surface p-3 dark:bg-background">
                      <BrandPreview
                        name={b.name}
                        domain={b.domain}
                        verified={b.quality === "brand"}
                        reference={m?.website_reference}
                        thumbs={m?.thumbs}
                        showcase={hydrated.showcase}
                        className="h-full"
                      />
                      <span
                        className={cn(
                          "absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 tabular-nums text-xs font-semibold backdrop-blur-md",
                          b.active_ads > 0
                            ? "bg-card text-foreground shadow-xs dark:bg-card/90"
                            : "bg-white/75 text-muted-foreground dark:bg-card/75",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            b.active_ads > 0 ? "bg-ok" : "bg-muted-foreground/50",
                          )}
                        />
                        {b.active_ads > 0 ? `${b.active_ads.toLocaleString()} live` : "Quiet"}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <BrandAvatar
                            name={b.name}
                            src={hydrated.showcase?.logo ?? b.logo_url}
                            fallbackSrc={m?.logo_small}
                            domain={b.domain}
                            className="size-9.5 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/brands/${b.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="truncate text-sm font-semibold text-foreground group-hover:underline"
                              >
                                {b.name}
                              </Link>
                              {b.quality === "brand" && (
                                <BadgeCheck className="size-3.5 shrink-0 text-[var(--brand-accent)]" />
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {[catName, b.domain].filter(Boolean).join(" · ") || "Brand"}
                            </p>
                          </div>
                        </div>

                        <div
                          className="flex shrink-0 items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {b.domain && b.quality === "brand" && (
                            <span className="hidden opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex">
                              <WebsiteButton brandId={b.id} onShowcase={(s) => saveShowcase(b.id, s)} compact />
                            </span>
                          )}
                          <TrackButton brandId={b.id} status={b.status} size="sm" />
                        </div>
                      </div>

                      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                        <span className="rounded-md bg-surface px-2 py-0.5 font-medium text-foreground tabular-nums dark:bg-white/[0.06]">
                          {b.ads.toLocaleString()} total
                        </span>
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 font-semibold tabular-nums",
                            b.new_14d > 0
                              ? "bg-pink-soft text-pink-ink"
                              : "bg-surface text-muted-foreground dark:bg-white/[0.06]",
                          )}
                        >
                          {b.new_14d > 0 ? `+${b.new_14d.toLocaleString()} new (14d)` : "0 new (14d)"}
                        </span>
                        {b.longest_days != null && (
                          <span className="rounded-md bg-surface px-2 py-0.5 text-muted-foreground tabular-nums dark:bg-white/[0.06]">
                            {b.longest_days}d longest
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Crisp Pill Pagination Bar */}
          {totalPages > 1 && (
            <nav
              aria-label="Brands pagination"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 dark:bg-card"
            >
              <span className="text-xs text-muted-foreground tabular-nums">
                Showing{" "}
                <strong className="font-semibold text-foreground">
                  {pageStart + 1}–{Math.min(pageStart + PAGE, sorted.length)}
                </strong>{" "}
                of <strong className="font-semibold text-foreground">{sorted.length.toLocaleString()}</strong>
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage <= 1}
                  data-variant="outline" className="atria-btn"
                >
                  <ChevronLeft className="size-3.5" />
                  Prev
                </button>

                {paginationSlots.map((slot, idx) =>
                  slot === "..." ? (
                    <span key={`gap-${idx}`} className="px-1.5 text-xs text-muted-foreground">
                      …
                    </span>
                  ) : (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => goToPage(slot)}
                      aria-current={slot === currentPage ? "page" : undefined}
                      className={cn(
                        "grid size-8 place-items-center rounded-lg text-xs font-semibold transition-all tabular-nums",
                        slot === currentPage
                          ? "bg-foreground text-background shadow-2xs"
                          : "bg-card text-foreground/80 shadow-2xs hover:text-foreground dark:bg-card",
                      )}
                    >
                      {slot}
                    </button>
                  ),
                )}

                <button
                  type="button"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage >= totalPages}
                  data-variant="outline" className="atria-btn"
                >
                  Next
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            </nav>
          )}

          {/* Curated Brand Content Showcase below the directory */}
          {cards.length > 0 && (
            <div className="pt-2">
              <BrandContentShowcase
                brands={cards.map((b) => ({ id: b.id, name: b.name }))}
                page={currentPage}
              />
            </div>
          )}
        </>
      )}

      <AddBrandDialog open={adding} onOpenChange={setAdding} index={index} />
    </div>
  );
}

/* ------------------------------------------------------------------ Add Brand Modal (Tracking-Matched) */

function AddBrandDialog({
  open,
  onOpenChange,
  index,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  index: DirectoryBrand[];
}) {
  const [query, setQuery] = useState("");
  const libraryPicks = useMemo(
    () =>
      sortBrands(
        index.filter((b) => b.quality === "brand"),
        "live",
      ).slice(0, 6),
    [index],
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) setQuery("");
        onOpenChange(value);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed top-[10vh] left-1/2 z-50 w-[min(92vw,560px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-border/80 bg-popover shadow-2xl outline-none">
          <Dialog.Title className="sr-only">Add a brand</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search by brand name or official website to add a brand.
          </Dialog.Description>

          <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
            <div>
              <h2 className="text-base font-medium tracking-[-0.02em] text-foreground">Add a brand</h2>
              <p className="text-xs text-muted-foreground">
                Search your library or pull any brand live from Meta Ad Library
              </p>
            </div>
            <Dialog.Close
              aria-label="Close"
              className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
            >
              <X className="size-4" />
            </Dialog.Close>
          </div>

          <div className="p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="add-brand-search"
                aria-label="Find a brand to add"
                placeholder="Brand name or website (e.g. fluxfootwear.com, mounttocoast.com)…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                autoFocus
                className="h-10 w-full rounded-lg border border-border/80 bg-surface pr-9 pl-10 text-sm text-foreground outline-none transition-colors focus:border-pink focus:bg-background dark:bg-card"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-3 grid size-5 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-black/[0.06] hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="mt-4 max-h-[380px] overflow-y-auto">
              {query.trim() ? (
                <FindResults q={query.trim()} index={index} category={null} onAdded={() => onOpenChange(false)} />
              ) : libraryPicks.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <h3 className="tabular-nums text-xs font-medium text-muted-foreground">
                    Popular in your library
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {libraryPicks.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setQuery(b.domain ?? b.name)}
                        className="flex items-center gap-3 rounded-xl bg-surface p-3 text-left transition-colors hover:bg-surface-2 dark:bg-card dark:hover:bg-surface-2"
                      >
                        <BrandAvatar
                          name={b.name}
                          src={b.showcase?.logo ?? b.logo_url}
                          domain={b.domain}
                          className="size-8 shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-[13px] font-semibold text-foreground">{b.name}</strong>
                          <small className="block truncate text-xs text-muted-foreground">
                            {b.domain ?? "Explore brand"}
                          </small>
                        </span>
                        <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Tip: pasting the official domain gives the most accurate Meta match.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <h3 className="tabular-nums text-xs font-medium text-muted-foreground">
                    Suggested rising brands
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {SUGGESTED_BRANDS.map((s) => (
                      <button
                        key={s.domain}
                        type="button"
                        onClick={() => setQuery(s.name)}
                        className="flex items-center gap-3 rounded-xl bg-surface p-3 text-left transition-colors hover:bg-surface-2 dark:bg-card dark:hover:bg-surface-2"
                      >
                        <BrandAvatar name={s.name} src={null} domain={s.domain} className="size-8 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-[13px] font-semibold text-foreground">{s.name}</strong>
                          <small className="block truncate text-xs text-muted-foreground">
                            {s.category} · {s.domain}
                          </small>
                        </span>
                        <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------------ Live Local + Meta Search Results */

function FindResults({
  q,
  index,
  category,
  onAdded,
}: {
  q: string;
  index: DirectoryBrand[];
  category: string | null;
  onAdded?: () => void;
}) {
  const router = useRouter();
  const query = brandSearchQuery(q);
  const n = normName(query.text);
  const lib = useMemo(() => {
    const ql = brandSearchQuery(q).domain ?? q.toLowerCase();
    const score = (b: DirectoryBrand) => {
      const bn = normName(b.name);
      return bn === n ? 0 : bn.startsWith(n) ? 1 : bn.includes(n) ? 2 : (b.domain ?? "").includes(ql) ? 3 : 9;
    };
    return index
      .map((b) => ({ b, s: score(b) }))
      .filter((x) => x.s < 9)
      .sort(
        (a, z) =>
          a.s - z.s ||
          Number(z.b.category === category && !!category) - Number(a.b.category === category && !!category) ||
          z.b.ads - a.b.ads,
      )
      .slice(0, 24)
      .map((x) => x.b);
  }, [index, n, q, category]);
  const libIds = useMemo(() => new Set(lib.map((b) => b.id)), [lib]);
  const exact = lib.some((b) => normName(b.name) === n || (!!query.domain && b.domain === query.domain));

  const [meta, setMeta] = useState<{ q: string; brands: MetaBrandResult[] } | null>(null);
  const [metaError, setMetaError] = useState<{ q: string; message: string } | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const lastRetryRef = useRef(0);

  const canSearchMeta = q.length >= 2 && !exact;
  const current = meta?.q === q ? meta : null;
  const currentError = metaError?.q === q ? metaError.message : "";
  const isSearching = canSearchMeta && !current && !currentError;

  useEffect(() => {
    if (!canSearchMeta) {
      reqIdRef.current += 1;
      return;
    }
    const isRetry = retryTick !== lastRetryRef.current;
    lastRetryRef.current = retryTick;
    const delay = isRetry ? 0 : 280;

    const timer = window.setTimeout(() => {
      const id = ++reqIdRef.current;
      setMetaError((prev) => (prev?.q === q ? null : prev));
      void (async () => {
        try {
          const r = await searchMetaPages(q);
          if (reqIdRef.current !== id) return;
          if (r.ok) {
            setMeta({ q, brands: r.brands });
            setMetaError(null);
          } else {
            setMetaError({ q, message: r.error });
          }
        } catch {
          if (reqIdRef.current !== id) return;
          setMetaError({ q, message: "Brand search is temporarily unavailable. Try again." });
        }
      })();
    }, delay);

    return () => {
      window.clearTimeout(timer);
      reqIdRef.current += 1;
    };
  }, [q, canSearchMeta, retryTick]);

  const metaBrands = current ? current.brands.filter((b) => !b.known_brand_id || !libIds.has(b.known_brand_id)) : [];

  const add = async (b: MetaBrandResult, itemKey: string) => {
    if (adding) return;
    setAdding(itemKey);
    const t = toast.loading(`Adding ${b.name}…`);
    try {
      const r = await addBrandFromMeta({ pages: b.pages, name: b.name, niche: category });
      if (r.ok) {
        toast.success(
          r.initialAds > 0 ? `${b.name} added · ${r.initialAds} ads ready now` : `${b.name} added · collecting ads now`,
          { id: t },
        );
        router.push("/brands/" + r.brandId);
        router.refresh();
        onAdded?.();
      } else {
        toast.error(r.error, { id: t, duration: 10000 });
      }
    } catch {
      toast.error("Could not add this brand. Try again.", { id: t });
    } finally {
      setAdding(null);
    }
  };

  const retryMeta = () => {
    setMeta(null);
    setMetaError(null);
    setRetryTick((tick) => tick + 1);
  };

  return (
    <div className="flex flex-col gap-5">
      {index.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="tabular-nums text-xs font-medium text-muted-foreground">
            In your library · {lib.length}
          </h3>
          {lib.length ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {lib.map((b) => (
                <li
                  key={b.id}
                  className="flex items-center gap-3 rounded-xl bg-card p-3 ring-1 ring-border transition-shadow hover:shadow-md dark:bg-card"
                >
                  <Link
                    href={`/brands/${b.id}`}
                    onClick={() => onAdded?.()}
                    className="flex min-w-0 flex-1 items-center gap-3"
                  >
                    <BrandAvatar
                      name={b.name}
                      src={b.showcase?.logo ?? b.logo_url}
                      domain={b.domain}
                      className="size-9 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm font-semibold text-foreground">{b.name}</strong>
                      <small className="block truncate text-xs text-muted-foreground">
                        {[
                          b.category ? b.category.charAt(0).toUpperCase() + b.category.slice(1) : null,
                          b.domain,
                          `${b.ads.toLocaleString()} ads`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                  </Link>
                  <TrackButton brandId={b.id} status={b.status} size="sm" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No brand called &ldquo;{q}&rdquo; in your library yet.</p>
          )}
        </section>
      )}

      {!exact && (
        <section className="flex flex-col gap-3">
          <h3 className="inline-flex items-center gap-1.5 tabular-nums text-xs font-medium text-muted-foreground">
            <Globe2 className="size-3.5" aria-hidden />
            Meta Ad Library
          </h3>
          {q.length < 2 ? (
            <p className="text-sm text-muted-foreground">Type at least 2 characters to search Meta Ad Library.</p>
          ) : isSearching ? (
            <div className="flex items-center gap-2 rounded-xl bg-surface p-4 text-sm text-muted-foreground dark:bg-card">
              <Loader2 className="size-4 animate-spin" />
              <span>Searching Meta Ad Library for &ldquo;{q}&rdquo;…</span>
            </div>
          ) : currentError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface p-4 dark:bg-card">
              <p className="text-sm text-muted-foreground">{currentError}</p>
              <button
                type="button"
                onClick={retryMeta}
                data-variant="outline" className="atria-btn"
              >
                <RotateCw className="size-3.5" />
                Retry
              </button>
            </div>
          ) : metaBrands.length ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {metaBrands.map((b) => {
                const itemKey = b.pages[0]?.page_id ?? b.name;
                const metaLine = [
                  b.category,
                  b.domain,
                  b.ads_count ? `${b.ads_count.toLocaleString()} ads` : null,
                  b.likes ? `${compact(b.likes)} followers` : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li
                    key={itemKey}
                    className="flex items-center gap-3 rounded-xl bg-card p-3 ring-1 ring-border dark:bg-card"
                  >
                    <BrandAvatar
                      name={b.name}
                      src={
                        b.pages[0]
                          ? `https://graph.facebook.com/${b.pages[0].page_id}/picture?type=large&width=400&height=400`
                          : b.image
                      }
                      fallbackSrc={b.image}
                      domain={b.domain}
                      className="size-9 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <strong className="flex items-center gap-1 text-sm font-semibold text-foreground">
                        <span className="truncate">{b.name}</span>
                        {b.verified && <BadgeCheck className="size-3.5 shrink-0 text-[var(--brand-accent)]" />}
                      </strong>
                      <small className="block truncate text-xs text-muted-foreground">
                        {metaLine || "Meta Ad Library"}
                      </small>
                    </span>
                    {b.known_brand_id && b.known_brand_status === "tracked" ? (
                      <Link
                        href={`/brands/${b.known_brand_id}`}
                        onClick={() => onAdded?.()}
                        data-variant="outline" className="atria-btn"
                      >
                        Open <ArrowUpRight className="size-3.5" />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void add(b, itemKey)}
                        disabled={!!adding}
                        data-variant="primary" className="atria-btn"
                      >
                        {adding === itemKey ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            Adding…
                          </>
                        ) : (
                          <>
                            <Plus className="size-3.5" />
                            Track
                          </>
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : current && current.brands.length > 0 ? (
            <p className="text-sm text-muted-foreground">All matching Meta brands are already in your library above.</p>
          ) : current ? (
            <p className="text-sm text-muted-foreground">
              No brand matched &ldquo;{q}&rdquo; — try pasting their official website domain (e.g. mounttocoast.com).
            </p>
          ) : null}
        </section>
      )}
    </div>
  );
}
