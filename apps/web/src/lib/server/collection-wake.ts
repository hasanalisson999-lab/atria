import "server-only";
import { randomUUID } from "node:crypto";
import type { Queryable } from "@signal/shared/db";

/** Request handlers stay small; durable ingestion runs in protected cloud workers. */
export async function wakeCollection(db: Queryable, task: { ingestionKey: string }): Promise<void> {
  if (!process.env.CRON_SECRET) return;
  const key = `collection-wake:${task.ingestionKey}`;
  const owner = randomUUID();
  const rows = await db.query(`insert into public.app_settings(key,value) values ($1,jsonb_build_object('owner',$2::text,'until',now()+interval '90 seconds'))
    on conflict(key) do update set value=excluded.value where (public.app_settings.value->>'until')::timestamptz<now() returning key`, [key, owner]);
  if (!rows.length) return;
  try {
    const base = process.env.ATRIA_CLOUD_URL ?? "https://atria-ads.vercel.app";
    const url = new URL("/api/cron/refresh", base);
    url.searchParams.set("resourceKey", task.ingestionKey);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${process.env.CRON_SECRET}`,
      "Content-Type": "application/json",
    };
    if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
      headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    }
    const response = await fetch(url, { method: "GET", cache: "no-store", headers, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) console.error("collection-wake", response.status);
    await response.body?.cancel();
  } catch {
    console.error("collection-wake", "Cloud worker will be resumed by the scheduler");
  } finally {
    await db.query("delete from public.app_settings where key=$1 and value->>'owner'=$2", [key, owner]);
  }
}
