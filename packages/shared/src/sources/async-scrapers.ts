import { HttpError, fetchJson } from "../retry.ts";
import { ApifyClient, type ApifyRun } from "./apify/client.ts";
import { APIFY_ACTORS } from "./apify/actors.ts";
import type { AdQuery, ProviderResult } from "./providers.ts";
import { fromBrightData, type BrightDataAd } from "./brightdata.ts";

interface Task { id: string; offset: number; started: number; reserved: number }
const encode = (provider: string, task: Task) => `${provider}:${JSON.stringify(task)}`;
function decode(provider: string, cursor: string): Task {
  if (!cursor.startsWith(`${provider}:`)) throw new HttpError(400, "This cursor belongs to another source");
  return JSON.parse(cursor.slice(provider.length + 1)) as Task;
}

export function apifyChargeCap(actor: string, limit: number) {
  const spec = APIFY_ACTORS[actor]!;
  return Math.max(0.05, Math.ceil((limit * spec.pricePerAdUsd * 1.3 + spec.startFeeUsd) * 100) / 100);
}

/** Each invocation starts or polls a provider job once. Its handle survives Vercel restarts. */
export async function apifyPage(token: string, actor: string, q: AdQuery): Promise<ProviderResult> {
  const client = new ApifyClient(token, { retries: 0 });
  if (!q.cursor) {
    const limit = Math.max(30, Math.min(q.limit, 60));
    const spec = APIFY_ACTORS[actor]!;
    const query = { pageId: q.pageId ?? "", term: q.q ?? q.brandName ?? "", country: q.country ?? "US", limit };
    const reserved = apifyChargeCap(actor, limit);
    const run = await client.startRun(actor, q.pageId ? spec.pageInput(query) : spec.keywordInput(query), { maxTotalChargeUsd: reserved, timeoutSecs: 600 });
    return { items: [], units: 0, usd: reserved, pending: true, nextCursor: encode("apify", { id: run.id, offset: 0, started: Date.now(), reserved }) };
  }
  const task = decode("apify", q.cursor);
  const run = await fetchJson<{ data: ApifyRun }>(`https://api.apify.com/v2/actor-runs/${task.id}`, { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 }).then((r) => r.data);
  if (["FAILED", "TIMED-OUT", "ABORTED"].includes(run.status)) throw new HttpError(410, `Apify run ${run.status}`);
  if (Date.now() - task.started > 15 * 60_000 && run.status !== "SUCCEEDED") {
    await client.abortRun(task.id);
    throw new HttpError(410, "Apify collection did not finish");
  }
  const finished = run.status === "SUCCEEDED";
  const items = run.defaultDatasetId ? await fetchJson<unknown[]>(`https://api.apify.com/v2/datasets/${run.defaultDatasetId}/items?clean=true&format=json&offset=${task.offset}&limit=250`, { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 15_000 }) : [];
  const done = finished && items.length < 250;
  return { items, units: items.length, usd: done ? client.runCostUsd(run) - task.reserved : 0,
    pending: !finished, nextCursor: done ? null : encode("apify", { ...task, offset: task.offset + items.length }) };
}

export async function brightDataPage(token: string, q: AdQuery): Promise<ProviderResult> {
  const api = "https://api.brightdata.com/datasets/v3";
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (!q.cursor) {
    const limit = Math.max(30, Math.min(q.limit, 60));
    const result = await fetchJson<{ snapshot_id: string }>(`${api}/trigger?dataset_id=gd_mtveskb62h7q65ftgz&type=discover_new&discover_by=keyword&include_errors=true&limit_per_input=${limit}`, {
      method: "POST", headers, timeoutMs: 15_000,
      body: JSON.stringify([{ keyword: q.q ?? q.brandName ?? "", country: q.country === "ALL" ? "US" : q.country ?? "US", ad_type: "All ads" }]),
    });
    if (!result.snapshot_id) throw new HttpError(502, "Bright Data did not return a collection handle");
    return { items: [], units: limit, pending: true, nextCursor: encode("brightdata", { id: result.snapshot_id, offset: 0, started: Date.now(), reserved: limit }) };
  }
  const task = decode("brightdata", q.cursor);
  const { status } = await fetchJson<{ status: string }>(`${api}/progress/${task.id}`, { headers, timeoutMs: 15_000 });
  if (status === "failed" || Date.now() - task.started > 20 * 60_000) throw new HttpError(410, "Bright Data collection failed");
  if (status !== "ready") return { items: [], units: 0, pending: true, nextCursor: q.cursor };
  const rows = await fetchJson<BrightDataAd[]>(`${api}/snapshot/${task.id}?format=json`, { headers, timeoutMs: 30_000 });
  const good = rows.filter((r) => !r.error).map(fromBrightData).filter((r): r is Record<string, unknown> => !!r);
  return { items: good, units: Math.max(0, rows.length - task.reserved), nextCursor: null };
}
