"use client";

import { ArrowRight, ArrowUpRight, Search } from "@/components/icons";
import { motion } from "motion/react";
import Link from "next/link";
import { DiscoverFreshButton } from "./discover-fresh-button";

const RISING_BRANDS = [
  { name: "Flux Footwear", category: "Footwear", domain: "fluxfootwear.com" },
  { name: "Allbirds", category: "Footwear", domain: "allbirds.com" },
  { name: "On Running", category: "Footwear", domain: "on.com" },
  { name: "HOKA", category: "Footwear", domain: "hoka.com" },
  { name: "Altra Running", category: "Footwear", domain: "altrarunning.com" },
  { name: "Mount to Coast", category: "Footwear", domain: "mounttocoast.com" },
  { name: "Vuori", category: "Apparel", domain: "vuoriclothing.com" },
  { name: "Glossier", category: "Beauty", domain: "glossier.com" },
  { name: "Brooklinen", category: "Home", domain: "brooklinen.com" },
  { name: "Oura", category: "Wellness", domain: "ouraring.com" },
] as const;

function focusGlobalSearch(query?: string) {
  window.dispatchEvent(new CustomEvent("atria:focus-search", query ? { detail: { query } } : undefined));
}

/** Calm editorial onboarding canvas shown on Discover when the workspace library is completely empty. */
export function FreshWorkspace() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-8 rounded-lg border border-border/75 bg-surface/55 p-8 sm:p-10"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <p className="eyebrow">Workspace ready</p>
          <h2 className="font-display max-w-2xl text-[28px] leading-[1.08] font-medium tracking-[-0.02em] text-foreground sm:text-[32px]">
            Start with the brands you want to learn from.
          </h2>
          <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
            Search any brand by name or website domain to pull its live Meta Ad Library creatives straight into your library.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => focusGlobalSearch()}
            className="group flex h-10 w-full max-w-md items-center gap-3 rounded-lg border border-border/80 bg-card px-3 text-left text-sm text-muted-foreground shadow-xs transition-[border-color,box-shadow,color] duration-200 hover:border-foreground/25 hover:text-foreground hover:shadow-[0_10px_28px_-14px_rgb(0_0_0/0.16)]"
          >
            <Search className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            <span className="flex-1 truncate">Search any brand or domain…</span>
            <kbd className="grid h-6 min-w-6 place-items-center rounded-md border border-border/80 bg-surface px-1.5 tabular-nums text-[11px] text-muted-foreground">
              /
            </kbd>
          </button>

          <DiscoverFreshButton variant="fresh" />

          <Link
            href="/brands"
            className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground hover:underline hover:underline-offset-4"
          >
            Browse directory <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-4 border-t border-border/70 pt-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="eyebrow">Rising brands to explore</p>
          <span className="text-xs text-muted-foreground">Select a brand to search live</span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {RISING_BRANDS.map((item) => (
            <button
              key={item.name}
              type="button"
              title={`${item.name} (${item.domain})`}
              onClick={() => focusGlobalSearch(item.name)}
              className="group flex flex-col gap-1 rounded-lg border border-border/75 bg-card/85 px-3 py-3 text-left transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-foreground/25 hover:bg-card"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold tracking-[-0.015em] text-foreground">{item.name}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground opacity-50 transition-[transform,opacity,color] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground group-hover:opacity-100" />
              </span>
              <span className="truncate tabular-nums text-xs text-muted-foreground">{item.category}</span>
            </button>
          ))}
        </div>
      </div>
    </motion.section>
  );
}
