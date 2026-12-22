"use client";

import { ArrowUpRight, Check, Loader2, Plus, Sparkles } from "@/components/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setBrandStatus } from "@/app/actions";
import { addBrandFromMeta, searchMetaPages } from "@/app/search-actions";
import { BrandAvatar } from "@/components/brand-avatar";

export interface WatchSuggestion {
  key: string;
  id: string | null;
  name: string;
  domain: string | null;
  logoUrl: string | null;
  logoSmall: string | null;
  categoryLabel: string;
  categoryId: string;
  reason: string;
  liveAds: number;
  new14d: number;
}

/**
 * Niche-matched brand suggestions for Tracking ("Worth watching").
 * Supports 1-click Follow for both already-indexed library brands and curated niche competitors
 * (resolved live on Meta Ad Library and synced on click).
 */
export function SuggestedWatchBrands({
  suggestions,
  followedNiches,
}: {
  suggestions: WatchSuggestion[];
  followedNiches: string[];
}) {
  const router = useRouter();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [followed, setFollowed] = useState<Record<string, boolean>>({});

  if (!suggestions.length) return null;

  async function follow(item: WatchSuggestion) {
    if (busyKey) return;
    setBusyKey(item.key);
    try {
      if (item.id) {
        const res = await setBrandStatus(item.id, "tracked");
        if (!res.ok) throw new Error(res.error);
        setFollowed((prev) => ({ ...prev, [item.key]: true }));
        toast.success(`Now following ${item.name}`);
        router.refresh();
        return;
      }
      const loadingToast = toast.loading(`Finding ${item.name} on Meta Ad Library…`);
      const found = await searchMetaPages(item.name);
      if (!found.ok || !found.brands.length) {
        toast.error(found.ok ? `Could not find ${item.name} on Meta Ad Library.` : found.error, { id: loadingToast });
        return;
      }
      const best = found.brands[0]!;
      const added = await addBrandFromMeta({
        pages: best.pages,
        name: best.name || item.name,
        niche: item.categoryId,
      });
      if (!added.ok) {
        toast.error(added.error, { id: loadingToast });
        return;
      }
      setFollowed((prev) => ({ ...prev, [item.key]: true }));
      toast.success(
        `Now following ${best.name || item.name}${added.initialAds ? ` · ${added.initialAds} ads ready` : ""}`,
        { id: loadingToast },
      );
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Could not follow ${item.name}`);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="flex flex-col gap-5 border-t border-border/70 pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="inline-flex items-center gap-2 font-display text-base font-medium tracking-[-0.02em]">
            <Sparkles className="size-4 text-muted-foreground" />
            Brands in your lane
          </h2>
          <p className="text-xs text-muted-foreground">
            {followedNiches.length
              ? `Picked from ${followedNiches.slice(0, 3).join(", ")} based on who you track`
              : "Relevant competitors worth keeping an eye on"}
          </p>
        </div>
        <Link href="/brands" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
          Explore all brands <ArrowUpRight className="size-3.5" />
        </Link>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {suggestions.map((item) => {
          const isBusy = busyKey === item.key;
          const isFollowed = !!followed[item.key];
          return (
            <li
              key={item.key}
              className="flex items-center gap-3 rounded-xl border border-border/75 bg-card/60 px-3 py-3 transition-colors hover:border-foreground/25"
            >
              <BrandAvatar name={item.name} src={item.logoUrl} fallbackSrc={item.logoSmall} className="size-8" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {item.id ? (
                  <Link href={`/brands/${item.id}`} className="truncate text-sm font-semibold text-foreground hover:underline">
                    {item.name}
                  </Link>
                ) : (
                  <span className="truncate text-sm font-semibold text-foreground">{item.name}</span>
                )}
                <span className="truncate text-xs text-muted-foreground">
                  {item.reason}
                  {item.liveAds > 0 ? ` · ${item.liveAds.toLocaleString()} live` : item.domain ? ` · ${item.domain}` : ""}
                </span>
              </div>
              <button
                type="button"
                disabled={isBusy || isFollowed}
                onClick={() => void follow(item)}
                className={
                  isFollowed
                    ? "inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-foreground px-3 text-xs font-semibold text-background"
                    : "inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-border/90 bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground hover:bg-surface disabled:opacity-50"
                }
              >
                {isBusy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : isFollowed ? (
                  <Check className="size-3.5" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                {isFollowed ? "Following" : "Follow"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
