"use client";

import { CATEGORIES } from "@signal/shared/catalog";
import { ChevronDown, Compass, Loader2, Plus, Sparkles } from "@/components/icons";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/**
 * Category-selecting discovery trigger: lets the user pick ANY category (or All categories mix)
 * to discover & import fresh rising brands + live ads right into Discover.
 */
export function DiscoverFreshButton({
  category,
  count = 8,
  variant = "header",
  className,
}: {
  category?: string;
  count?: number;
  variant?: "header" | "rail" | "fresh";
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const run = async (chosenCategory?: string) => {
    if (loading) return;
    setOpen(false);
    setLoading(true);
    const catLabel = chosenCategory ? CATEGORIES.find((c) => c.id === chosenCategory)?.label ?? chosenCategory : null;
    const toastId = toast.loading(catLabel ? `Discovering fresh ${catLabel} brands & live ads…` : "Discovering fresh brands across categories…");
    try {
      const res = await fetch("/api/discover/fresh-brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: chosenCategory, count }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        added?: { name: string; ads: number }[];
        totalAds?: number;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Could not discover fresh brands right now.");
      const names = (data.added ?? []).map((b) => b.name);
      if (names.length) {
        toast.success(
          `Added ${names.length} ${catLabel ? `${catLabel} ` : ""}${names.length === 1 ? "brand" : "brands"}: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3} more` : ""} (${(data.totalAds ?? 0).toLocaleString()} ads)`,
          { id: toastId },
        );
        if (pathname === "/discover") {
          const next = new URLSearchParams(searchParams.toString());
          next.set("seed", Date.now().toString(36));
          if (chosenCategory) next.set("niche", chosenCategory);
          router.replace(`/discover?${next.toString()}`, { scroll: false });
        }
        router.refresh();
      } else {
        toast.info(data.message ?? `All curated ${catLabel ?? ""} brands are already in your library.`, { id: toastId });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not discover fresh brands right now.", { id: toastId });
    } finally {
      setLoading(false);
    }
  };

  if (variant === "rail") {
    return (
      <button
        type="button"
        onClick={() => void run(category)}
        disabled={loading}
        className={cn(
          "group flex min-h-[58px] shrink-0 snap-start items-center gap-3 rounded-lg border border-border/90 bg-surface/45 px-3 py-2 text-left transition-all hover:border-foreground/30 hover:bg-surface/90 disabled:opacity-60",
          className,
        )}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-muted-foreground shadow-xs transition-colors group-hover:text-foreground">
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        </span>
        <span className="flex flex-col">
          <span className="text-[13px] font-semibold tracking-tight text-foreground">{loading ? "Discovering…" : "New brands"}</span>
          <span className="text-xs text-muted-foreground">Pull 5 rising brands</span>
        </span>
      </button>
    );
  }

  if (variant === "fresh") {
    return (
      <button
        type="button"
        onClick={() => void run(category)}
        disabled={loading}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-full border border-border/80 bg-card px-4 text-sm font-medium text-foreground shadow-xs transition-all hover:border-foreground/25 hover:bg-surface disabled:opacity-60",
          className,
        )}
      >
        {loading ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <Sparkles className="size-4 text-muted-foreground" />}
        <span>{loading ? "Finding rising brands…" : "Explore 5 rising brands now"}</span>
      </button>
    );
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        disabled={loading}
        className={cn(
          "atria-btn",
          className,
        )}
      >
        {loading ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : <Compass className="size-3.5 text-muted-foreground" />}
        <span>{loading ? "Finding…" : "New brands"}</span>
        <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Choose category for new brands"
          className="absolute top-[calc(100%+8px)] right-0 z-40 w-[236px] overflow-hidden rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-[var(--shadow-pop)]"
        >
          <div className="px-3 py-1.5 tabular-nums text-xs font-semibold text-muted-foreground">
            Pull fresh brands
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => void run(undefined)}
            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-foreground transition-colors hover:bg-surface dark:hover:bg-white/[0.06]"
          >
            <span>All industries (Mix)</span>
            <Sparkles className="size-3.5 text-muted-foreground" />
          </button>
          <div className="my-1 border-t border-border/70" />
          <div className="max-h-[260px] overflow-y-auto">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="menuitem"
                onClick={() => void run(c.id)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-surface dark:hover:bg-white/[0.06]",
                  category === c.id ? "font-semibold text-foreground" : "text-foreground/85",
                )}
              >
                <span>{c.label}</span>
                {category === c.id && <span className="size-1.5 rounded-full bg-foreground" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
