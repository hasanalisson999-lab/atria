"use server";

import { categoryById } from "@signal/shared";
import { after } from "next/server";
import { fromPostgresJs } from "@signal/shared/db";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { wakeCollection } from "@/lib/server/collection-wake";
import { missingBrands } from "@/lib/server/category-seed";
import { getSql, isUnavailable } from "@/lib/server/db";
import { beginIngestion, jobKey, progress, readIngestion, runIngestionQueue, type JobProgress } from "@/lib/server/ingestion";

async function runCategoryActionNow(sql: ReturnType<typeof getSql>, key: string) {
  if (isUnavailable(sql)) return;
  let steps = 0;
  try {
    steps = await runIngestionQueue(45_000, key);
    if (steps > 0) await refreshBrandMetrics(true);
  } catch (err) {
    console.error("category-action after", key, err instanceof Error ? err.message : String(err));
  }
  if (steps === 0) {
    await wakeCollection(fromPostgresJs(sql), { ingestionKey: key }).catch(() => undefined);
  }
}

/** Accept any positive integer target; collection continues beyond the curated catalog. */
export async function seedCategory(categoryId: string, target = 100): Promise<{ ok: true; started: boolean; job: JobProgress } | { ok: false; error: string }> {
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  try {
    const previous = await readIngestion(sql, "category", categoryId);
    const job = await beginIngestion(sql, "category", categoryId, target);
    const key = jobKey("category", categoryId);
    after(async () => { await runCategoryActionNow(sql, key); });
    return { ok: true, started: previous?.state !== "running", job };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not start brand discovery" };
  }
}

export async function addCategoryCreatives(categoryId: string, target = 60): Promise<{ ok: true; job: JobProgress } | { ok: false; error: string }> {
  const sql = getSql();
  if (isUnavailable(sql)) return { ok: false, error: sql.reason };
  try {
    const job = await beginIngestion(sql, "creatives", categoryId, target);
    const key = jobKey("creatives", categoryId);
    after(async () => { await runCategoryActionNow(sql, key); });
    return { ok: true, job };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Could not start creative collection" }; }
}

export async function categoryStatus(categoryId: string): Promise<JobProgress | null> {
  if (!categoryById(categoryId)) return null;
  const sql = getSql();
  if (isUnavailable(sql)) return null;
  return progress(await readIngestion(sql, "category", categoryId));
}

/** This is the curated head start, not a limit on how many brands can be discovered. */
export async function categoryRemaining(categoryId: string): Promise<number> {
  const sql = getSql();
  if (isUnavailable(sql)) return 0;
  return (await missingBrands(sql, categoryId)).length;
}
