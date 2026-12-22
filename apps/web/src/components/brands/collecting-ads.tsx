"use client";

import { Megaphone } from "@/components/icons";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { syncBrand } from "@/app/search-actions";
import { fetchSyncStatus } from "@/lib/api-client";
import type { JobProgress } from "@/lib/server/ingestion";

const SHAPES = ["aspect-[4/5]", "aspect-square", "aspect-[9/16]", "aspect-[4/5]", "aspect-square", "aspect-[9/16]", "aspect-[4/5]", "aspect-square"];

/**
 * Shown on a brand's creatives tab while it has no ads yet: automatically triggers full background collection
 * (zero manual button required) and refreshes cleanly as soon as ads arrive.
 */
export function CollectingAds({ brandId, name, expecting }: { brandId: string; name: string; expecting: boolean }) {
  const router = useRouter();
  const [p, setP] = useState<JobProgress | null>(null);
  const [waited, setWaited] = useState(0);
  const seen = useRef(0);
  const triggered = useRef(false);

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let s = await fetchSyncStatus(brandId);
      if (!live) return;
      if (!s && !triggered.current) {
        triggered.current = true;
        const started = await syncBrand(brandId);
        if (!live) return;
        if (started.ok) s = started.job;
      }
      setP(s);
      setWaited((w) => w + 1);
      const liveTotal = s?.brandTotal ?? s?.newAds ?? 0;
      if (s && liveTotal > seen.current) {
        seen.current = liveTotal;
        router.refresh();
      }
      if (!s || s.state === "running") t = setTimeout(poll, 1200);
      else router.refresh();
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [brandId, router]);

  const loading = p?.state === "running" || (!p && expecting && waited < 6);
  if (!loading)
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card px-6 py-14 text-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-secondary">
          <Megaphone className="size-5" strokeWidth={1.75} />
        </span>
        <p className="font-display text-xl font-medium tracking-[-0.02em]">No active Facebook ads right now</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          {name} doesn&apos;t have active high-signal Facebook creatives available at the moment. Track it to catch the next launch automatically.
        </p>
      </div>
    );

  const pct = p?.stepsTotal ? Math.round(((p.stepsDone ?? 0) / p.stepsTotal) * 100) : p?.pagesTotal ? Math.round((p.pagesDone / p.pagesTotal) * 100) : 0;
  const savedCount = p?.brandTotal ?? p?.newAds ?? 0;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card px-5 py-4">
        <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-pink">
          <Megaphone className="size-4.5" />
          <span className="absolute inset-0 animate-ping rounded-xl bg-pink/25" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-sm font-semibold">Collecting {name}&apos;s Facebook ads automatically</span>
          <span className="text-xs text-muted-foreground">
            {savedCount > 0 ? `${savedCount.toLocaleString()} ads saved so far…` : "Pulling live Facebook creatives automatically…"}
          </span>
          <span className="h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-secondary">
            <motion.span className="block h-full rounded-lg bg-pink" initial={{ width: "6%" }} animate={{ width: `${Math.max(8, pct)}%` }} transition={{ duration: 0.6 }} />
          </span>
        </div>
      </div>
      <div className="columns-2 gap-4 lg:columns-3 2xl:columns-4">
        {SHAPES.map((s, i) => (
          <motion.div key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.06 }} className={`skeleton-shimmer mb-4 break-inside-avoid rounded-[20px] ${s}`} />
        ))}
      </div>
    </div>
  );
}
