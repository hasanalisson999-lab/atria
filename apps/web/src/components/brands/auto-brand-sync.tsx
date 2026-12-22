"use client";

import { Loader2, Sparkles } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { syncBrand } from "@/app/search-actions";
import { useAdPanel } from "@/components/ad/ad-panel";
import { fetchSyncStatus } from "@/lib/api-client";
import type { JobProgress } from "@/lib/server/ingestion";

const AUTO_SYNC_COOLDOWN_MS = 60_000; // 60s guard against strict-mode double-triggers; otherwise every brand visit immediately checks for new ads!

function hasActiveInlinePlayback(): boolean {
  if (typeof document === "undefined") return false;
  const videos = document.querySelectorAll("video");
  for (const v of videos) {
    if (!v.paused && !v.ended && v.readyState >= 2) return true;
  }
  return false;
}

/**
 * Automatic zero-button background sync manager for every Brand & Tracking page.
 * - Immediately reveals Wave 1 (in ~4-6s) whenever a brand opens sparse (<24 ads) so the page fills up fast.
 * - Never mutates or jumps the grid while a user is watching a video or inspecting an ad popup.
 * - Streams remaining waves in the background and offers a subtle one-click "Load +N new" pill (or auto-applies
 *   cleanly once finished and idle).
 */
export function AutoBrandSync({
  brandId,
  loadableCount = 0,
  onSynced,
}: {
  brandId: string;
  syncedAt?: string | null;
  loadableCount?: number;
  onSynced?: () => void;
}) {
  const router = useRouter();
  const panel = useAdPanel();
  const onSyncedRef = useRef(onSynced);
  useEffect(() => {
    onSyncedRef.current = onSynced;
  }, [onSynced]);

  const [status, setStatus] = useState<JobProgress | null>(null);
  const [deployedCount, setDeployedCount] = useState(loadableCount);
  const deployedCountRef = useRef(loadableCount);
  const effectiveDeployed = Math.max(deployedCount, loadableCount);
  const appliedDoneJobRef = useRef<string | null>(null);
  const pendingDoneRef = useRef<JobProgress | null>(null);

  useEffect(() => {
    if (loadableCount > deployedCountRef.current) {
      deployedCountRef.current = loadableCount;
    }
  }, [loadableCount]);

  const applyLatest = useCallback(
    (nextCount: number, completedJobId?: string) => {
      if (completedJobId) {
        if (appliedDoneJobRef.current === completedJobId) return;
        appliedDoneJobRef.current = completedJobId;
        pendingDoneRef.current = null;
      }
      if (nextCount > deployedCountRef.current) {
        deployedCountRef.current = nextCount;
        setDeployedCount(nextCount);
      }
      router.refresh();
      onSyncedRef.current?.();
    },
    [router],
  );

  // If the final sync batch finished while user was watching a video or popup, deploy seamlessly once idle.
  useEffect(() => {
    const check = window.setInterval(() => {
      const pending = pendingDoneRef.current;
      if (!pending) return;
      if (!panel.openId && !hasActiveInlinePlayback()) {
        applyLatest(pending.brandTotal ?? deployedCountRef.current, pending.id);
      }
    }, 800);
    return () => window.clearInterval(check);
  }, [panel.openId, applyLatest]);

  useEffect(() => {
    let live = true;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;

    const schedulePoll = (delayMs: number) => {
      if (!live) return;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = setTimeout(() => void poll(), delayMs);
    };

    const handleProgress = (s: JobProgress) => {
      setStatus(s);
      const liveTotal = s.brandTotal ?? 0;

      // Fast first-wave reveal: if the page opened sparse (<24 ads) and Wave 1 just landed in DB,
      // immediately deploy those ads so the user never sits staring at 1-2 ads!
      if (
        liveTotal > deployedCountRef.current &&
        deployedCountRef.current < 24 &&
        !panel.openId &&
        !hasActiveInlinePlayback()
      ) {
        applyLatest(liveTotal);
      }

      if (s.state === "running") {
        const waitMs = s.retryAt && s.retryAt - Date.now() > 10_000 ? 6_000 : 1_200;
        schedulePoll(waitMs);
        return;
      }

      if (s.state === "done" && s.finishedAt && Date.now() - s.finishedAt < 180_000) {
        if (appliedDoneJobRef.current !== s.id && liveTotal > deployedCountRef.current) {
          if (panel.openId || hasActiveInlinePlayback()) {
            pendingDoneRef.current = s;
          } else {
            applyLatest(liveTotal, s.id);
          }
        }
      }
    };

    const poll = async () => {
      const s = await fetchSyncStatus(brandId);
      if (!live) return;

      if (s?.state === "running") {
        handleProgress(s);
        return;
      }

      if (s && s.state === "done" && s.finishedAt && Date.now() - s.finishedAt < 180_000) {
        handleProgress(s);
        return;
      }

      // The moment the user enters any brand page, immediately check Facebook Ad Library for any newly uploaded or updated ads!
      const cooldownKey = `atria:auto-sync:${brandId}`;
      try {
        const lastAttempt = Number(window.sessionStorage.getItem(cooldownKey) ?? "0");
        if (lastAttempt && Date.now() - lastAttempt < AUTO_SYNC_COOLDOWN_MS) return;
        window.sessionStorage.setItem(cooldownKey, String(Date.now()));
      } catch {
        // Ignore sessionStorage restrictions
      }

      const started = await syncBrand(brandId);
      if (!live || !started.ok) return;
      handleProgress(started.job);
    };

    schedulePoll(50);

    return () => {
      live = false;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [brandId, panel.openId, applyLatest]);

  const liveTotal = status?.brandTotal ?? effectiveDeployed;
  const readyDelta = Math.max(0, liveTotal - effectiveDeployed);
  const running = status?.state === "running";

  if (!running && readyDelta === 0) return null;

  if (readyDelta > 0) {
    return (
      <button
        type="button"
        onClick={() => applyLatest(liveTotal, status?.state === "done" ? status.id : undefined)}
        data-variant="outline" data-tone="success" className="atria-btn"
      >
        <Sparkles className="size-3.5" />
        <span>
          +{readyDelta.toLocaleString()} new ready · Show {liveTotal.toLocaleString()}
        </span>
      </button>
    );
  }

  return (
    <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-surface px-3 text-xs font-medium text-muted-foreground dark:bg-white/[0.06]">
      <Loader2 className="size-3.5 animate-spin text-pink-ink" />
      <span>Syncing creatives…</span>
    </span>
  );
}
