import type { Queryable } from "../db/client.ts";
import { HttpError, fetchJson } from "../retry.ts";
import type { AdQuery, MetaAdsProvider } from "./providers.ts";

/** One ad as Metapi returns it (Meta's archive data, flattened into arrays). */
export interface MetapiAd {
  provider_id: string;
  provider_page_id?: string | null;
  provider_page_name?: string | null;
  page_profile_id?: string | null;
  status?: string | null;
  delivery_start_time?: string | null;
  delivery_stop_time?: string | null;
  cta_text?: string | null;
  collation_id?: string | null;
  data_sources?: string[] | null;
  countries?: string[] | null;
  bodies?: string[] | null;
  creative_link_titles?: string[] | null;
  creative_link_descriptions?: string[] | null;
  captions?: string[] | null;
  query_params?: string | null;
  original_image_url?: string[] | null;
  video_hd_url?: string[] | null;
  video_sd_url?: string[] | null;
  video_previews?: string[] | null;
}

const first = (a?: string[] | null) => (Array.isArray(a) ? (a.find((x) => typeof x === "string" && x.trim()) ?? null) : null);

/** Metapi's flattened ad → the raw Meta Ad Library shape our normalizer reads. */
export function fromMetapi(ad: MetapiAd, fallbackPageId?: string, fallbackBrandName?: string): Record<string, unknown> {
  const hd = ad.video_hd_url ?? [];
  const sd = ad.video_sd_url ?? [];
  const previews = ad.video_previews ?? [];
  const videos = Array.from({ length: Math.max(hd.length, sd.length) }, (_, i) => ({
    video_hd_url: hd[i] ?? null,
    video_sd_url: sd[i] ?? null,
    video_preview_image_url: previews[i] ?? null,
  })).filter((v) => v.video_hd_url || v.video_sd_url);
  const images = videos.length
    ? []
    : [...new Set(ad.original_image_url ?? [])].map((u) => ({ original_image_url: u, resized_image_url: u }));
  const link = ad.query_params && /^https?:\/\//.test(ad.query_params) ? ad.query_params : null;
  const pageId = ad.provider_page_id ?? fallbackPageId ?? null;
  const pageName = ad.provider_page_name ?? fallbackBrandName ?? null;
  return {
    ad_archive_id: ad.provider_id,
    page_id: pageId,
    page_name: pageName,
    is_active: (ad.status ?? "").toUpperCase() === "ACTIVE",
    start_date: ad.delivery_start_time ?? null,
    end_date: ad.delivery_stop_time ?? null,
    collation_id: ad.collation_id ?? null,
    publisher_platform: ad.data_sources ?? [],
    targeted_or_reached_countries: (ad.countries ?? []).filter((c) => c !== "ALL"),
    snapshot: {
      body: { text: first(ad.bodies) },
      title: first(ad.creative_link_titles),
      link_description: first(ad.creative_link_descriptions),
      caption: first(ad.captions),
      link_url: link,
      cta_text: ad.cta_text ?? null,
      page_name: pageName,
      display_format: videos.length ? "VIDEO" : images.length > 1 ? "CAROUSEL" : "IMAGE",
      images,
      videos,
    },
  };
}

const API = "https://api.metapi.io/v1";
const FREE_RECORDS = 3000;

interface MetapiCursor {
  taskId: string;
  targetCount: number;
  startedAt: number;
}

function encodeCursor(c: MetapiCursor): string {
  return `metapi:${JSON.stringify(c)}`;
}

function decodeCursor(raw: string | null | undefined): MetapiCursor | null {
  if (!raw || !raw.startsWith("metapi:")) return null;
  try {
    const parsed = JSON.parse(raw.slice("metapi:".length)) as Partial<MetapiCursor>;
    if (typeof parsed.taskId === "string" && parsed.taskId) {
      return {
        taskId: parsed.taskId,
        targetCount: typeof parsed.targetCount === "number" ? parsed.targetCount : 40,
        startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : Date.now(),
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function metapiRemaining(db?: Queryable): Promise<number> {
  if (!db) return FREE_RECORDS;
  const [row] = await db.query<{ used: string | number }>(
    "select coalesce(sum(units), 0) as used from public.cost_ledger where provider = 'metapi' and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'",
  );
  return Math.max(0, FREE_RECORDS - Number(row?.used ?? 0));
}

/**
 * Metapi: Meta Ad Library search as fast async tasks (~6-10s per brand page).
 * Supports durable cursor resumption so a slightly slower task never times out or loses results.
 */
export const metapiProvider: MetaAdsProvider = {
  paginated: true,
  emptyFallback: true,
  id: "metapi",
  label: "Metapi",
  envKey: "METAPI_API_KEY",
  free: { units: FREE_RECORDS, period: "month" },
  async available(db: Queryable, q: AdQuery) {
    if (decodeCursor(q.cursor)) return true;
    return (await metapiRemaining(db)) >= 10;
  },
  async fetchAds(apiKey: string, q: AdQuery, db?: Queryable) {
    const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
    const deadline = q.deadline ?? Date.now() + 30_000;
    let cursor = decodeCursor(q.cursor);

    if (!cursor) {
      const remaining = await metapiRemaining(db);
      if (remaining < 1) throw new HttpError(429, "metapi monthly free allowance reached");
      // Metapi completes a single Meta page (~14-30 ads) in ~6s when count is 12; higher counts can stall indefinitely on pages with <40 ads.
      const targetCount = Math.max(1, Math.min(12, q.limit, remaining));
      const activeStatus = q.activeStatus === "inactive" ? "inactive" : "active";
      const body = q.pageId
        ? { advertiser_id: q.pageId, count: targetCount, active_status: activeStatus, country: q.country ?? "ALL" }
        : { q: q.q ?? "", count: targetCount, active_status: activeStatus, country: q.country ?? "ALL" };
      const startTimeout = Math.min(12_000, Math.max(2_000, deadline - Date.now()));
      const task = await fetchJson<{ task_id?: string; status?: string }>(`${API}/tasks`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        timeoutMs: startTimeout,
      });
      if (!task.task_id) throw new HttpError(502, "metapi: no task id");
      cursor = { taskId: task.task_id, targetCount, startedAt: Date.now() };
    }

    // Poll inline for up to ~18s (or until deadline - 4s) so fast 6s tasks finish in a single step!
    const pollUntil = Math.min(deadline - 4_000, Date.now() + 18_000);
    let status = "running";
    while (true) {
      const st = await fetchJson<{ status?: string; error_message?: string | null }>(
        `${API}/tasks/${cursor.taskId}/status`,
        { headers, timeoutMs: 10_000 },
      );
      status = st.status ?? status;
      if (status === "succeeded" || status === "completed") break;
      if (status === "failed" || status === "error" || status === "cancelled") {
        throw new HttpError(502, `metapi task failed: ${st.error_message ?? status}`.slice(0, 200));
      }
      if (Date.now() - cursor.startedAt > 45_000) {
        throw new HttpError(504, "metapi task timed out");
      }
      if (Date.now() + 1_500 >= pollUntil) {
        return { items: [], units: 0, pending: true, nextCursor: encodeCursor(cursor) };
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }

    const items: unknown[] = [];
    for (let offset = 0; offset < 200; ) {
      const page = await fetchJson<{ data?: MetapiAd[]; pagination?: { has_more?: boolean } }>(
        `${API}/tasks/${cursor.taskId}/results?offset=${offset}&limit=100`,
        { headers, timeoutMs: 15_000 },
      );
      const data = page.data ?? [];
      items.push(...data.map((ad) => fromMetapi(ad, q.pageId, q.brandName)));
      offset += data.length;
      if (!data.length || !page.pagination?.has_more) break;
    }
    return { items, units: items.length, nextCursor: null };
  },
};
