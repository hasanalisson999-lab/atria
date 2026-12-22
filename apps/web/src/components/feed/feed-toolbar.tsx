"use client";

import { CATEGORIES } from "@signal/shared/catalog";
import { Check, Shuffle, X } from "@/components/icons";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { syncBrand } from "@/app/search-actions";
import { AddFilterPopover } from "@/components/feed/add-filter-popover";
import {
  COUNTRIES,
  LANGUAGES,
  LAUNCHED_OPTIONS,
  PRICE_LABEL,
  RANK_OPTIONS,
  feedHref,
  type FeedQuery,
} from "@/components/feed/feed-filters";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { styleById } from "@/lib/ad-styles";
import { fetchCategoryStatus, fetchSyncStatus } from "@/lib/api-client";
import { nextFeedBatch } from "@/lib/feed-batch";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

const FORMAT_LABEL: Record<string, string> = { video: "Video", image: "Image", carousel: "Carousel", dco: "Catalog" };
const SORTS = [
  { id: "fresh", label: "For you", title: "Ranked for your niche and taste" },
  { id: "newest", label: "Just launched", title: "Brand-new ads first" },
  { id: "longest", label: "Longest live", title: "Proven ads still spending" },
  { id: "variations", label: "Most scaled", title: "Creatives duplicated most" },
];

/** Sticky feed bar: Adspo-style Add filter + removable chips on the left, sliding sort switch and "New batch" on the right. */
export function FeedToolbar({
  query,
  activeNiche,
  homeNiche,
  total,
  brandCount,
  category,
}: {
  query: FeedQuery;
  activeNiche: string;
  homeNiche: string;
  total: number;
  brandCount?: number;
  category: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [spin, setSpin] = useState(0);
  const collectionRunning = useRef(false);
  const go = (patch: Partial<Record<keyof FeedQuery, string | undefined>>) =>
    start(() => router.push(feedHref(query, patch), { scroll: false }));
  const sort = query.sort ?? "fresh";

  const chips: { label: string; clear: Partial<Record<keyof FeedQuery, string | undefined>> }[] = [];
  const activeCat = CATEGORIES.find((c) => c.id === activeNiche);
  if (activeCat) {
    chips.push({
      label: `Industry: ${activeCat.label}`,
      clear: { niche: homeNiche === "brands" ? undefined : "brands", brand: undefined },
    });
  }
  if (query.style) {
    const st = styleById(query.style);
    chips.push({ label: st ? st.label : query.style, clear: { style: undefined } });
  }
  if (query.format && query.format !== "all") {
    chips.push({ label: FORMAT_LABEL[query.format] ?? query.format, clear: { format: "all" } });
  }
  if (query.status === "active" || query.active === "1") {
    chips.push({ label: "Active", clear: { status: undefined, active: undefined } });
  } else if (query.status === "inactive") {
    chips.push({ label: "Inactive", clear: { status: undefined, active: undefined } });
  }
  if (query.launched) {
    chips.push({
      label: LAUNCHED_OPTIONS.find((o) => o[0] === query.launched)?.[1] ?? query.launched,
      clear: { launched: undefined },
    });
  }
  if (query.days) chips.push({ label: `${query.days}+ days`, clear: { days: undefined } });
  if (query.minAds) chips.push({ label: `${query.minAds}+ ads`, clear: { minAds: undefined } });
  if (query.rank) {
    chips.push({
      label: RANK_OPTIONS.find((o) => o[0] === query.rank)?.[1]?.split(" (")[0] ?? query.rank,
      clear: { rank: undefined },
    });
  }
  if (query.country) {
    chips.push({
      label: COUNTRIES.find((c) => c[0] === query.country)?.[1] ?? query.country,
      clear: { country: undefined },
    });
  }
  if (query.lang) {
    chips.push({
      label: LANGUAGES.find((l) => l[0] === query.lang)?.[1] ?? query.lang,
      clear: { lang: undefined },
    });
  }
  if (query.price) chips.push({ label: `Price ${PRICE_LABEL[query.price] ?? query.price}`, clear: { price: undefined } });
  if (query.new) chips.push({ label: "Challenger brands", clear: { new: undefined } });

  const clearAll = () =>
    go({
      niche: homeNiche === "brands" ? undefined : "brands",
      style: undefined,
      format: "all",
      status: undefined,
      active: undefined,
      launched: undefined,
      days: undefined,
      minAds: undefined,
      rank: undefined,
      country: undefined,
      lang: undefined,
      price: undefined,
      new: undefined,
      brand: undefined,
    });

  const newBatch = () => {
    setSpin((s) => s + 1);
    start(() => {
      try {
        const seed = nextFeedBatch(query.seed);
        window.scrollTo({ top: 0, behavior: "smooth" });
        router.replace(feedHref(query, { seed, sort: undefined }), { scroll: false });
        // Only pull external sources if this niche/brand is actually thin; otherwise one-shot instant shuffle across our 395+ brands.
        if (query.brand || total < 48) {
          void collectBatch();
        }
      } catch {
        toast.error("Could not load a new batch. Please try again.");
      }
    });
  };

  async function collectBatch() {
    if (collectionRunning.current) return;
    collectionRunning.current = true;
    try {
      if (query.brand) {
        const result = await syncBrand(query.brand);
        if (!result.ok) throw new Error(result.error);
        toast.info("Fetching Meta and TikTok ads for this brand.");
        let seen = result.job.newAds;
        if (seen) router.refresh();
        for (let attempt = 0; result.job.state === "running" && attempt < 16; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 2600));
          const status = await fetchSyncStatus(query.brand);
          if (!status || status.id !== result.job.id) break;
          if (status.newAds > seen) {
            seen = status.newAds;
            router.refresh();
          }
          if (status.state !== "running") break;
        }
        return;
      }
      if (!query.brand && (brandCount ?? 0) < 6) {
        const freshRes = await fetch("/api/discover/fresh-brands", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ category: activeCat ? activeCat.id : undefined, count: 4 }),
          signal: AbortSignal.timeout(20_000),
        });
        if (freshRes.ok) {
          const freshData = (await freshRes.json().catch(() => ({}))) as { added?: { name: string }[] };
          if (freshData.added?.length) {
            toast.success(`Refreshed Discover with ${freshData.added.length} new brands`);
            router.refresh();
            return;
          }
        }
      }
      const country = query.country ?? "US";
      const response = await fetch(`/api/categories/${category}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "creatives", target: 10, country }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Collection could not start.");
      const initial = (await response.json()) as Awaited<ReturnType<typeof fetchCategoryStatus>>;
      let seen = initial?.newAds ?? 0;
      if (seen > 0) router.refresh();
      for (let attempt = 0; initial?.state === "running" && attempt < 16; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2600));
        const status = await fetchCategoryStatus(category, "creatives", country);
        if (!status || status.id !== initial.id) break;
        if (status.newAds > seen) {
          seen = status.newAds;
          router.refresh();
        }
        if (status.state !== "running") break;
      }
    } catch {
      toast.info("Saved ads are available. The fresh collection could not start.");
    } finally {
      collectionRunning.current = false;
    }
  }

  return (
    <div className="ui-toolbar sticky top-(--sticky-top) z-20 -mx-4 flex items-center gap-3 border-b bg-background px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <AddFilterPopover
        query={query}
        activeNiche={activeNiche}
        homeNiche={homeNiche}
        activeCount={chips.length}
        onChange={go}
      />

      <Segmented
        label="Format"
        className="hidden xl:inline-flex"
        value={query.format ?? "all"}
        onChange={(id) => go({ format: id })}
        items={[
          { id: "all", label: "All" },
          { id: "video", label: "Video" },
          { id: "image", label: "Image" },
          { id: "carousel", label: "Carousel" },
        ]}
      />

      <div className={cn("no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto transition-opacity", pending && "opacity-60")}>
        {chips.length > 0 && (
          <span className="hidden shrink-0 pl-2 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums md:inline">
            {total.toLocaleString("en-US")} {total === 1 ? "ad" : "ads"}
          </span>
        )}
        {chips.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => go(c.clear)}
            className="inline-flex h-7 shrink-0 animate-enter items-center gap-1 rounded-full border border-border/80 bg-surface pr-1.5 pl-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/25 dark:bg-card"
          >
            {c.label} <X className="size-3 text-muted-foreground" />
          </button>
        ))}
        {chips.length >= 2 && (
          <button
            type="button"
            onClick={clearAll}
            className="shrink-0 px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Clear all
          </button>
        )}
      </div>

      <Segmented label="Sort" className="hidden lg:inline-flex" value={sort} onChange={(id) => go({ sort: id === "fresh" ? undefined : id })} items={SORTS.map((s) => ({ id: s.id, label: s.label, title: s.title }))} />
      <DropdownMenu>
        <DropdownMenuTrigger data-variant="outline" className="atria-btn lg:hidden">
          {SORTS.find((s) => s.id === sort)?.label}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {SORTS.map((s) => (
            <DropdownMenuItem key={s.id} onSelect={() => go({ sort: s.id === "fresh" ? undefined : s.id })} className="justify-between">
              {s.label} {sort === s.id && <Check className="size-3.5" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        type="button"
        onClick={newBatch}
        aria-label={pending ? "Shuffling" : "New batch"}
        disabled={pending}
        data-variant="primary"
        title="Deal a completely new batch of ads you haven't seen"
        className="atria-btn group/nb"
      >
        <motion.span
          animate={{ rotate: spin * 180 }}
          transition={{ type: "spring", stiffness: 200, damping: 14 }}
          className="grid place-items-center"
        >
          <Shuffle className="size-3.5" />
        </motion.span>
        <span className="hidden sm:inline">{pending ? "Shuffling…" : "New batch"}</span>
      </button>
    </div>
  );
}
