"use client";

import type { AdDetail } from "@/lib/server/ads";
import type { JobProgress } from "@/lib/server/ingestion";

type Fail = { ok: false; error: string };

async function json<T>(url: string, init?: RequestInit): Promise<T | Fail> {
  try {
    const res = await fetch(url, init);
    return (await res.json()) as T;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error" };
  }
}

type DetailResult = { ok: true; ad: AdDetail } | Fail;
const detailCache = new Map<string, { at: number; result: Promise<DetailResult> }>();
/** Share hover/click requests; force a fresh read after analysis or a mutation. */
export function fetchAd(id: string, fresh = false): Promise<DetailResult> {
  const hit = detailCache.get(id);
  if (!fresh && hit && Date.now() - hit.at < 5 * 60_000) return hit.result;
  const result = json<{ ok: true; ad: AdDetail } | Fail>(`/api/ads/${id}`, { cache: "no-store" }).then(r => {
    if (!r.ok) detailCache.delete(id);
    return r;
  });
  if (detailCache.size >= 100) detailCache.delete(detailCache.keys().next().value!);
  detailCache.set(id, { at: Date.now(), result });
  return result;
}
/** Run (or re-run) the AI breakdown for an ad. */
export const fetchAnalysis = (id: string) => json<{ ok: true; message?: string } | Fail>(`/api/ads/${id}/analyze`, { method: "POST" });
/** Background brand-sync progress. */
export const fetchSyncStatus = async (id: string): Promise<JobProgress | null> => {
  const r = await json<JobProgress | null>(`/api/sync/${id}`, { cache: "no-store" });
  return r && "state" in r ? r : null;
};

export const fetchCategoryStatus = async (id: string, mode = "brands", country = "ALL", brandId?: string): Promise<JobProgress | null> => {
  const params = new URLSearchParams({ mode, country });
  if (brandId) params.set("brandId", brandId);
  const r = await json<JobProgress | null>(`/api/categories/${id}?${params}`, { cache: "no-store" });
  return r && "state" in r ? r : null;
};
