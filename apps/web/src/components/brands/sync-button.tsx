"use client";

import { Check, DownloadCloud, Loader2, Sparkles } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { syncBrand } from "@/app/search-actions";
import { useAdPanel } from "@/components/ad/ad-panel";
import { fetchSyncStatus } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type Progress = Awaited<ReturnType<typeof fetchSyncStatus>>;

/** Returns true if any inline video in the page is actively playing so we never cut off an ad being watched/listened to. */
function hasActiveInlinePlayback(): boolean {
  if (typeof document === "undefined") return false;
  const videos = document.querySelectorAll("video");
  for (const v of videos) {
    if (!v.paused && !v.ended && v.readyState >= 2) return true;
  }
  return false;
}

/**
 * "Fetch all ads": fetches newest Meta & TikTok ads rapidly in the background WITHOUT mutating or shuffling
 * the visible grid mid-fetch. Once ALL ads have been fetched, deploys them all at once cleanly (and waits
 * until the user finishes watching/listening to any active video or closes an open ad pop-up).
 */
export function SyncButton({
  brandId,
  name,
  autoStart = false,
  onSynced,
}: {
  brandId: string;
  name: string;
  autoStart?: boolean;
  onSynced?: () => void;
}) {
  const router = useRouter();
  const panel = useAdPanel();
  const [p, setP] = useState<Progress>(null);
  const [starting, setStarting] = useState(false);
  const [checkedAt, setCheckedAt] = useState(0);
  const [pendingApply, setPendingApply] = useState<Progress | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collecting = useRef(false);
  const notified = useRef<string | null>(null);
  const requestActive = useRef(false);
  const epoch = useRef(0);
  const onSyncedRef = useRef(onSynced);
  useEffect(() => {
    onSyncedRef.current = onSynced;
  }, [onSynced]);

  const [tick, setTick] = useState(0);

  const deployBatch = useCallback(
    (completed: NonNullable<Progress>) => {
      setPendingApply(null);
      router.refresh();
      onSyncedRef.current?.();
      if (completed.finishedAt && Date.now() - completed.finishedAt < 120_000) {
        if (completed.state === "done") {
          const addedVisible =
            completed.brandTotal != null && completed.initialBrandTotal != null
              ? Math.max(0, completed.brandTotal - completed.initialBrandTotal)
              : completed.newAds;
          const breakdown =
            completed.brandTotal != null
              ? ` (${(completed.brandMetaTotal ?? completed.brandTotal).toLocaleString()} Facebook ads)`
              : "";
          toast.success(
            addedVisible > 0
              ? `${name}: +${addedVisible.toLocaleString()} new ads loaded${breakdown}`
              : `${name} is up to date${breakdown}`,
            { id: `sync-${brandId}` },
          );
        } else {
          toast.error(completed.error ?? "Sync failed", { id: `sync-${brandId}`, duration: 10_000 });
        }
      }
    },
    [brandId, name, router],
  );

  // If a batch finished while the user was watching an ad (pop-up open or inline video playing),
  // wait seamlessly until they close the pop-up / pause the video, then deploy all at once!
  useEffect(() => {
    if (!pendingApply) return;
    if (!panel.openId && !hasActiveInlinePlayback()) {
      const id = window.setTimeout(() => deployBatch(pendingApply), 120);
      return () => window.clearTimeout(id);
    }
    const check = window.setInterval(() => {
      if (!panel.openId && !hasActiveInlinePlayback()) {
        window.clearInterval(check);
        deployBatch(pendingApply);
      }
    }, 600);
    return () => window.clearInterval(check);
  }, [pendingApply, panel.openId, deployBatch]);

  // Poll the background sync rapidly while running; NEVER mutate/refresh the feed mid-fetch!
  useEffect(() => {
    let live = true;
    const request = epoch.current;
    void fetchSyncStatus(brandId).then((s) => {
      if (!live || request !== epoch.current) return;
      setCheckedAt(Date.now());
      if (s) setP(s);
      if (s?.state === "running") {
        collecting.current = true;
        // Progress updates ONLY on the button — never calls router.refresh() or onSynced() mid-fetch.
        timer.current = setTimeout(
          () => setTick((t) => t + 1),
          s.retryAt && s.retryAt - Date.now() > 10_000 ? 8_000 : 450,
        );
      } else if (!s && collecting.current) {
        timer.current = setTimeout(() => setTick((t) => t + 1), 900);
      } else if (s && s.finishedAt && notified.current !== s.id) {
        collecting.current = false;
        notified.current = s.id;
        // Deploy ALL fetched ads together in a single batch once finished (deferring only if user is actively watching/listening).
        if (panel.openId || hasActiveInlinePlayback()) {
          setPendingApply(s);
          const addedVisible =
            s.brandTotal != null && s.initialBrandTotal != null
              ? Math.max(0, s.brandTotal - s.initialBrandTotal)
              : s.newAds;
          if (s.state === "done" && Date.now() - s.finishedAt < 60_000) {
            toast.message(
              addedVisible > 0
                ? `${name}: +${addedVisible.toLocaleString()} new ads ready`
                : `${name} sync finished`,
              {
                id: `sync-ready-${brandId}`,
                description: "Will load automatically when you finish watching, or apply now.",
                action: {
                  label: "Load now",
                  onClick: () => deployBatch(s),
                },
              },
            );
          }
        } else {
          deployBatch(s);
        }
      }
    });
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [tick, brandId, name, panel.openId, deployBatch]);

  const start = async () => {
    if (requestActive.current) return;
    requestActive.current = true;
    epoch.current++;
    setStarting(true);
    setPendingApply(null);
    try {
      const r = await syncBrand(brandId);
      if (!r.ok) return toast.error(r.error, { duration: 10_000 });
      setP(r.job);
      setCheckedAt(Date.now());
      if (r.job.state === "done" && r.job.finishedAt) {
        collecting.current = false;
        notified.current = r.job.id;
        if (panel.openId || hasActiveInlinePlayback()) {
          setPendingApply(r.job);
        } else {
          deployBatch(r.job);
        }
      } else {
        collecting.current = true;
      }
    } catch {
      toast.error("Could not start fetching ads. Please try again.");
    } finally {
      requestActive.current = false;
      setStarting(false);
      setTick((t) => t + 1);
    }
  };

  // Brands with very few ads collect the rest automatically, once per session.
  useEffect(() => {
    if (!autoStart) return;
    const key = `atria.autosync.${brandId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, autoStart]);

  const running = starting || p?.state === "running";
  const stale =
    !starting && p?.state === "running" && checkedAt > 0 && checkedAt - (p.startedAt ?? checkedAt) > 90_000;
  const waiting = (!starting && p?.state === "running" && !!p.retryAt && p.retryAt > checkedAt + 10_000) || stale;
  const pct = p?.stepsTotal
    ? Math.round(((p.stepsDone ?? 0) / p.stepsTotal) * 100)
    : p && p.pagesTotal
      ? Math.round((p.pagesDone / p.pagesTotal) * 100)
      : 0;
  const addedVisible =
    p?.brandTotal != null && p?.initialBrandTotal != null
      ? Math.max(0, p.brandTotal - p.initialBrandTotal)
      : (p?.newAds ?? 0);

  if (pendingApply) {
    return (
      <button
        type="button"
        onClick={() => deployBatch(pendingApply)}
        data-variant="primary" className="atria-btn"
      >
        <Sparkles className="size-3.5" />
        <span className="whitespace-nowrap">
          {addedVisible > 0 ? `Load +${addedVisible.toLocaleString()} new ads` : "Refresh ads"}
        </span>
      </button>
    );
  }

  const liveLabel = waiting
    ? "Check for new ads"
    : running
      ? addedVisible > 0
        ? `Fetching… +${addedVisible.toLocaleString()} new`
        : "Fetching latest ads…"
      : "Fetch all ads";

  return (
    <button
      title={p?.message}
      onClick={() => void start()}
      disabled={starting || (running && !waiting)}
      className={cn(
        "relative inline-flex h-9 items-center gap-1.5 overflow-hidden rounded-full border border-border/80 bg-card px-3 text-[13px] font-medium text-foreground shadow-xs transition-all hover:bg-surface-2 disabled:cursor-progress dark:bg-card dark:hover:bg-surface-2",
        running && "border-pink",
      )}
    >
      {running && (
        <span
          className="absolute inset-y-0 left-0 bg-pink-soft transition-[width] duration-400 ease-out"
          style={{ width: `${Math.max(18, pct)}%` }}
        />
      )}
      <span className="relative inline-flex items-center gap-1.5 whitespace-nowrap">
        {running ? (
          <Loader2 className="size-3.5 animate-spin text-pink-ink" />
        ) : p?.state === "done" ? (
          <Check className="size-3.5 text-ok" />
        ) : (
          <DownloadCloud className="size-3.5 text-muted-foreground" />
        )}
        {liveLabel}
      </span>
    </button>
  );
}
