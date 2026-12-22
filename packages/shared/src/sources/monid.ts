import { HttpError } from "../retry.ts";
import type { NormalizedAd } from "../types.ts";
import { isUsefulAd } from "./ad-quality.ts";
import type { AdQuery, MetaAdsProvider } from "./providers.ts";

/**
 * Monid.ai unified scraper gateway (https://api.monid.ai):
 * - Primary for TikTok organic/creator search (`sft /free/tiktok/search`, $0.00 free) & profile videos (`sft /free/tiktok/videos`, $0.00 free)
 * - Primary for TikTok Ad Library (`anyapi /tiktok.ad_library_search`, $0.0008/call + `scrapecreators /tiktok-ads/search` fallback)
 * - Primary for YouTube organic search, channels & transcripts (`sft /free/youtube/*`, $0.00 free + `litescrape /youtube/*` fallback)
 * - Primary for YouTube / Google Ads Transparency (`scrapecreators /google-ads/company-ads` with `platform=youtube`)
 * - High-reliability fallback for Meta / Facebook Ad Library (`anyapi /facebook.company_ads` & `scrapecreators /facebook-ads/search`)
 */

const MONID_BASE = "https://api.monid.ai";

interface MonidBillingAmount {
  value?: number;
  unit?: string;
  currency?: string;
}

interface MonidRunResponse<T = unknown> {
  runId?: string;
  provider?: string;
  endpoint?: string;
  status?: "READY" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "BLOCKED" | "STOPPED" | "TIMED_OUT" | string;
  output?: T | null;
  providerResponse?: {
    httpStatus?: number;
    error?: unknown;
  };
  price?: {
    type?: string;
    amount?: { value?: number; currency?: string };
  };
  billing?: {
    actualCost?: MonidBillingAmount;
    reportedCost?: MonidBillingAmount;
    calculatedCost?: MonidBillingAmount;
  };
  billedUnits?: number;
  code?: number;
  message?: string;
}

export interface MonidRunResult<T> {
  output: T | null;
  usd: number;
  billedUnits: number;
  runId: string | null;
  httpStatus: number;
}

export interface MonidSocialVideo {
  id: string;
  url: string;
  platform: "tiktok" | "youtube";
  handle: string;
  displayName?: string;
  channelId?: string;
  title?: string;
  caption: string;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  durationSeconds?: number;
  postedAt?: string;
  thumbnailUrl?: string;
  isPhoto?: boolean;
  isShort?: boolean;
}

export interface MonidYouTubeAd {
  advertiserId: string;
  creativeId: string;
  format: "video" | "image" | "text" | string;
  adUrl: string;
  advertiserName: string;
  domain: string | null;
  imageUrl: string | null;
  firstShown: string | null;
  lastShown: string | null;
}

const balanceCache = new Map<string, { value: number; expiresAt: number }>();

function toUsd(cost?: MonidBillingAmount): number | null {
  if (!cost || typeof cost.value !== "number" || !Number.isFinite(cost.value)) return null;
  if (cost.unit === "MICRO_DOLLAR") return Math.round(cost.value) / 1e6;
  return cost.value;
}

function extractUsd(run: MonidRunResponse): number {
  const reported = toUsd(run.billing?.reportedCost);
  const actual = toUsd(run.billing?.actualCost);
  const calc = toUsd(run.billing?.calculatedCost);
  if (reported != null && reported > 0) return reported;
  if (actual != null && actual > 0) return actual;
  if (calc != null && calc > 0) return calc;
  const listed = typeof run.price?.amount?.value === "number" ? run.price.amount.value : null;
  if (listed === 0 || listed == null) return 0;
  if (typeof run.billedUnits === "number" && run.billedUnits > 0) return Math.round(run.billedUnits * listed * 1e6) / 1e6;
  return run.providerResponse?.httpStatus && run.providerResponse.httpStatus >= 200 && run.providerResponse.httpStatus < 300 ? listed : 0;
}

/** Current Monid wallet balance in USD (cached 60s; $0 free `sft` endpoints do not need a positive balance). */
export async function monidBalance(apiKey: string, opts: { fresh?: boolean } = {}): Promise<number> {
  const key = apiKey.trim();
  if (!key) return 0;
  const cached = balanceCache.get(key);
  if (!opts.fresh && cached && cached.expiresAt > Date.now()) return cached.value;
  const res = await fetch(`${MONID_BASE}/v1/wallet/balance`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new HttpError(res.status, `Monid balance HTTP ${res.status}`);
  const data = (await res.json()) as { balance?: { value?: number } };
  const value = typeof data.balance?.value === "number" && Number.isFinite(data.balance.value) ? data.balance.value : 0;
  balanceCache.set(key, { value, expiresAt: Date.now() + 60_000 });
  return value;
}

/** Execute any Monid endpoint, transparently handling both sync (200) and async (202 + polling) runs. */
export async function runMonidEndpoint<T = unknown>(
  apiKey: string,
  provider: string,
  endpoint: string,
  input: Record<string, unknown>,
  opts: { timeoutMs?: number } = {},
): Promise<MonidRunResult<T>> {
  const key = apiKey.trim();
  if (!key) throw new HttpError(401, "Missing MONID_API_KEY");
  const timeoutMs = opts.timeoutMs ?? 28_000;
  const deadline = Date.now() + timeoutMs;

  const initialRes = await fetch(`${MONID_BASE}/v1/run`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ provider, endpoint, input }),
    signal: AbortSignal.timeout(Math.min(timeoutMs, 25_000)),
  });

  const text = await initialRes.text();
  let run: MonidRunResponse<T>;
  try {
    run = JSON.parse(text) as MonidRunResponse<T>;
  } catch {
    throw new HttpError(initialRes.status || 502, `Monid returned non-JSON (${initialRes.status}): ${text.slice(0, 120)}`);
  }

  // Hard Monid gateway errors (401/402/403/429/5xx) when no provider run completed
  if (!initialRes.ok && initialRes.status !== 202 && !run.providerResponse) {
    throw new HttpError(initialRes.status, run.message ?? `Monid HTTP ${initialRes.status}`);
  }

  // Poll async runs (`202 Accepted` or READY/QUEUED/RUNNING status) until terminal state
  const terminal = new Set(["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"]);
  let pollDelay = 650;
  while (run.runId && (!run.status || !terminal.has(run.status))) {
    const remaining = deadline - Date.now();
    if (remaining <= 400) {
      throw new HttpError(408, `Monid async run ${run.runId} timed out`);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollDelay, Math.max(250, remaining - 300))));
    pollDelay = Math.min(1800, Math.round(pollDelay * 1.35));
    const pollRes = await fetch(`${MONID_BASE}/v1/runs/${encodeURIComponent(run.runId)}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(Math.min(10_000, Math.max(1500, deadline - Date.now()))),
    });
    if (!pollRes.ok) {
      if (pollRes.status === 401 || pollRes.status === 402 || pollRes.status === 403) {
        throw new HttpError(pollRes.status, `Monid poll HTTP ${pollRes.status}`);
      }
      continue;
    }
    run = (await pollRes.json()) as MonidRunResponse<T>;
  }

  if (run.status && run.status !== "COMPLETED") {
    const code = run.status === "TIMED_OUT" ? 408 : run.status === "BLOCKED" ? 403 : 502;
    throw new HttpError(code, `Monid run ${run.status}: ${run.message ?? `${provider}${endpoint}`}`);
  }

  const providerStatus = run.providerResponse?.httpStatus ?? initialRes.status;
  const usd = extractUsd(run);
  if (usd > 0) {
    const cached = balanceCache.get(key);
    if (cached) balanceCache.set(key, { value: Math.max(0, cached.value - usd), expiresAt: cached.expiresAt });
  }

  if (providerStatus === 404 || providerStatus === 204) {
    return { output: null, usd, billedUnits: run.billedUnits ?? 0, runId: run.runId ?? null, httpStatus: providerStatus };
  }
  if (providerStatus >= 400) {
    const errMsg =
      typeof run.providerResponse?.error === "object" && run.providerResponse.error && "message" in run.providerResponse.error
        ? String((run.providerResponse.error as { message?: unknown }).message)
        : `Monid provider ${provider}${endpoint} HTTP ${providerStatus}`;
    throw new HttpError(providerStatus, errMsg);
  }

  return {
    output: (run.output ?? null) as T | null,
    usd,
    billedUnits: run.billedUnits ?? 0,
    runId: run.runId ?? null,
    httpStatus: providerStatus,
  };
}

// ---------------------------------------------------------------------------
// 1. FREE TikTok Organic / Creator Scraping (`sft /free/tiktok/*`, $0.00/call)
// ---------------------------------------------------------------------------

interface SftVideoItem {
  id?: string | number;
  url?: string;
  author?: { handle?: string; displayName?: string };
  channel?: { id?: string; name?: string };
  title?: string;
  text?: string;
  likes?: number;
  comments?: number;
  shares?: number;
  views?: number;
  durationSeconds?: number;
  postedAt?: string;
  thumbnailUrl?: string;
}

interface ScrapeCreatorsTikTokSearchItem {
  aweme_info?: {
    aweme_id?: string | number;
    desc?: string;
    create_time?: number;
    is_ads?: boolean;
    content_type?: string;
    author?: { unique_id?: string; nickname?: string };
    statistics?: { play_count?: number; digg_count?: number; comment_count?: number; share_count?: number };
    video?: {
      duration?: number;
      cover?: { url_list?: string[] };
      origin_cover?: { url_list?: string[] };
    };
  };
}

export async function fetchMonidTikTokCreators(
  apiKey: string,
  query: string,
  opts: { limit?: number; timeoutMs?: number } = {},
): Promise<{ videos: MonidSocialVideo[]; usd: number; via: "sft" | "scrapecreators" }> {
  const limit = Math.min(20, Math.max(1, opts.limit ?? 20));

  // Primary: $0.00 FREE sft /free/tiktok/search (retry once on transient 5xx)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await runMonidEndpoint<{ query?: string; videos?: SftVideoItem[] }>(
        apiKey,
        "sft",
        "/free/tiktok/search",
        { query: query.trim(), limit },
        { timeoutMs: opts.timeoutMs ?? 20_000 },
      );
      const videos: MonidSocialVideo[] = [];
      for (const v of res.output?.videos ?? []) {
        const id = v.id != null ? String(v.id).trim() : "";
        const handle = v.author?.handle?.replace(/^@/, "").trim() ?? "";
        if (!id || !handle) continue;
        const url = v.url?.trim() || `https://www.tiktok.com/@${handle}/video/${id}`;
        videos.push({
          id,
          url,
          platform: "tiktok",
          handle,
          displayName: v.author?.displayName?.trim() || undefined,
          caption: v.text?.trim() || "",
          views: typeof v.views === "number" ? v.views : undefined,
          likes: typeof v.likes === "number" ? v.likes : undefined,
          comments: typeof v.comments === "number" ? v.comments : undefined,
          shares: typeof v.shares === "number" ? v.shares : undefined,
          durationSeconds: typeof v.durationSeconds === "number" ? v.durationSeconds : undefined,
          postedAt: v.postedAt,
          thumbnailUrl: v.thumbnailUrl?.trim() || undefined,
          isPhoto: /\/photo\//.test(url) || v.durationSeconds === 0,
        });
      }
      if (videos.length > 0) return { videos, usd: res.usd, via: "sft" };
      break;
    } catch (err) {
      const transient = err instanceof HttpError && err.status >= 500;
      if (!transient || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  // Fallback inside Monid: scrapecreators /tiktok/search-keyword ($0.00188/call, stable)
  const bal = await monidBalance(apiKey).catch(() => 0);
  if (bal < 0.002) return { videos: [], usd: 0, via: "sft" };
  const sc = await runMonidEndpoint<{ search_item_list?: ScrapeCreatorsTikTokSearchItem[] }>(
    apiKey,
    "scrapecreators",
    "/tiktok/search-keyword",
    { queryParams: { query: query.trim(), sort_by: "relevance", trim: true } },
    { timeoutMs: opts.timeoutMs ?? 24_000 },
  );
  const videos: MonidSocialVideo[] = [];
  for (const row of sc.output?.search_item_list ?? []) {
    const info = row.aweme_info;
    const id = info?.aweme_id != null ? String(info.aweme_id).trim() : "";
    const handle = info?.author?.unique_id?.replace(/^@/, "").trim() ?? "";
    if (!id || !handle || info?.is_ads) continue;
    const isPhoto = info?.content_type === "multi_photo" || info?.content_type === "photo";
    const cover = info?.video?.cover?.url_list?.[0] ?? info?.video?.origin_cover?.url_list?.[0];
    videos.push({
      id,
      url: `https://www.tiktok.com/@${handle}/${isPhoto ? "photo" : "video"}/${id}`,
      platform: "tiktok",
      handle,
      displayName: info?.author?.nickname?.trim() || undefined,
      caption: info?.desc?.trim() || "",
      views: typeof info?.statistics?.play_count === "number" ? info.statistics.play_count : undefined,
      likes: typeof info?.statistics?.digg_count === "number" ? info.statistics.digg_count : undefined,
      comments: typeof info?.statistics?.comment_count === "number" ? info.statistics.comment_count : undefined,
      shares: typeof info?.statistics?.share_count === "number" ? info.statistics.share_count : undefined,
      durationSeconds: typeof info?.video?.duration === "number" ? Math.round(info.video.duration / 1000) : undefined,
      postedAt: typeof info?.create_time === "number" ? new Date(info.create_time * 1000).toISOString() : undefined,
      thumbnailUrl: cover,
      isPhoto,
    });
  }
  return { videos: videos.slice(0, limit), usd: sc.usd, via: "scrapecreators" };
}

export async function fetchMonidTikTokProfileVideos(
  apiKey: string,
  handle: string,
  opts: { limit?: number; timeoutMs?: number } = {},
): Promise<{ videos: MonidSocialVideo[]; usd: number }> {
  const limit = Math.min(10, Math.max(1, opts.limit ?? 10));
  const res = await runMonidEndpoint<{ videos?: SftVideoItem[] }>(
    apiKey,
    "sft",
    "/free/tiktok/videos",
    { handle: handle.trim(), limit },
    { timeoutMs: opts.timeoutMs ?? 20_000 },
  );
  const cleanHandle = handle.trim().replace(/^@/, "");
  const videos: MonidSocialVideo[] = [];
  for (const v of res.output?.videos ?? []) {
    const id = v.id != null ? String(v.id).trim() : "";
    if (!id) continue;
    const h = v.author?.handle?.replace(/^@/, "").trim() || cleanHandle;
    const url = v.url?.trim() || `https://www.tiktok.com/@${h}/video/${id}`;
    videos.push({
      id,
      url,
      platform: "tiktok",
      handle: h,
      displayName: v.author?.displayName?.trim() || undefined,
      caption: v.text?.trim() || "",
      views: typeof v.views === "number" ? v.views : undefined,
      likes: typeof v.likes === "number" ? v.likes : undefined,
      comments: typeof v.comments === "number" ? v.comments : undefined,
      shares: typeof v.shares === "number" ? v.shares : undefined,
      durationSeconds: typeof v.durationSeconds === "number" ? v.durationSeconds : undefined,
      postedAt: v.postedAt,
      thumbnailUrl: v.thumbnailUrl?.trim() || undefined,
      isPhoto: /\/photo\//.test(url) || v.durationSeconds === 0,
    });
  }
  return { videos, usd: res.usd };
}

// ---------------------------------------------------------------------------
// 2. Primary YouTube Scraping (`sft /free/youtube/*` $0.00 + `litescrape` + YT Ads)
// ---------------------------------------------------------------------------

function parseCompactCount(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val !== "string") return undefined;
  const cleaned = val.replace(/views?|,/gi, "").trim();
  const m = cleaned.match(/^([\d.]+)\s*([kmb])?$/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const mult = m[2]?.toLowerCase() === "b" ? 1e9 : m[2]?.toLowerCase() === "m" ? 1e6 : m[2]?.toLowerCase() === "k" ? 1e3 : 1;
  return Math.round(n * mult);
}

interface LitescrapeYtVideo {
  video_id?: string;
  id?: string;
  title?: string;
  link?: string;
  url?: string;
  description?: string;
  snippet?: string;
  views?: number | string;
  view_count?: number | string;
  published_date?: string;
  thumbnail?: string | { static?: string; url?: string };
  thumbnails?: { url?: string }[];
  channel?: { name?: string; handle?: string; id?: string; link?: string };
  is_short?: boolean;
}

export async function fetchMonidYouTubeVideos(
  apiKey: string,
  query: string,
  opts: { limit?: number; cursor?: string | null; type?: "video" | "shorts"; timeoutMs?: number } = {},
): Promise<{ videos: MonidSocialVideo[]; nextCursor: string | null; usd: number; via: "sft" | "litescrape" }> {
  const limit = Math.min(20, Math.max(1, opts.limit ?? 10));

  // Primary: $0.00 FREE sft /free/youtube/search on page 1 when not explicitly filtering Shorts only
  if (!opts.cursor && opts.type !== "shorts") {
    try {
      const res = await runMonidEndpoint<{ query?: string; videos?: SftVideoItem[] }>(
        apiKey,
        "sft",
        "/free/youtube/search",
        { query: query.trim(), limit: Math.min(10, limit) },
        { timeoutMs: opts.timeoutMs ?? 20_000 },
      );
      const videos: MonidSocialVideo[] = [];
      for (const v of res.output?.videos ?? []) {
        const id = v.id != null ? String(v.id).trim() : "";
        if (!id) continue;
        const handle = v.author?.handle?.replace(/^@/, "").trim() || v.channel?.name?.trim() || "youtube";
        const url = v.url?.trim() || `https://www.youtube.com/watch?v=${id}`;
        videos.push({
          id,
          url,
          platform: "youtube",
          handle,
          displayName: v.channel?.name?.trim() || v.author?.displayName?.trim() || handle,
          channelId: v.channel?.id?.trim() || undefined,
          title: v.title?.trim() || undefined,
          caption: v.title?.trim() || v.text?.trim() || "",
          views: typeof v.views === "number" ? v.views : undefined,
          likes: typeof v.likes === "number" ? v.likes : undefined,
          comments: typeof v.comments === "number" ? v.comments : undefined,
          durationSeconds: typeof v.durationSeconds === "number" ? v.durationSeconds : undefined,
          postedAt: v.postedAt,
          thumbnailUrl: v.thumbnailUrl?.trim() || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          isShort: /\/shorts\//.test(url) || (typeof v.durationSeconds === "number" && v.durationSeconds > 0 && v.durationSeconds <= 61),
        });
      }
      if (videos.length > 0) {
        return { videos, nextCursor: null, usd: res.usd, via: "sft" };
      }
    } catch {
      // Fall through to Litescrape ($0.00015/call)
    }
  }

  // Fallback or paginated search: litescrape /youtube/search ($0.00015/call)
  const bal = await monidBalance(apiKey).catch(() => 0);
  if (bal < 0.0002) return { videos: [], nextCursor: null, usd: 0, via: "litescrape" };
  const queryParams: Record<string, unknown> = opts.cursor
    ? { page_token: opts.cursor }
    : { q: query.trim(), ...(opts.type ? { type: opts.type } : {}) };
  const res = await runMonidEndpoint<{
    video_results?: LitescrapeYtVideo[];
    shorts_results?: LitescrapeYtVideo[];
    next_page_token?: string | null;
    pagination?: { next_page_token?: string | null };
  }>(apiKey, "litescrape", "/youtube/search", { queryParams }, { timeoutMs: opts.timeoutMs ?? 25_000 });

  const rawList = [...(res.output?.video_results ?? []), ...(res.output?.shorts_results ?? [])];
  const videos: MonidSocialVideo[] = [];
  for (const v of rawList) {
    const id = (v.video_id ?? v.id ?? "").trim();
    if (!id) continue;
    const handle = v.channel?.handle?.replace(/^@/, "").trim() || v.channel?.name?.trim() || "youtube";
    const thumb =
      typeof v.thumbnail === "string"
        ? v.thumbnail
        : v.thumbnail?.static ?? v.thumbnail?.url ?? v.thumbnails?.[0]?.url ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    const url = v.link ?? v.url ?? `https://www.youtube.com/watch?v=${id}`;
    videos.push({
      id,
      url,
      platform: "youtube",
      handle,
      displayName: v.channel?.name?.trim() || handle,
      channelId: v.channel?.id?.trim() || undefined,
      title: v.title?.trim() || undefined,
      caption: v.title?.trim() || v.description?.trim() || v.snippet?.trim() || "",
      views: parseCompactCount(v.views ?? v.view_count),
      postedAt: v.published_date,
      thumbnailUrl: thumb,
      isShort: Boolean(v.is_short || /\/shorts\//.test(url)),
    });
  }
  const nextCursor = res.output?.next_page_token ?? res.output?.pagination?.next_page_token ?? null;
  return { videos: videos.slice(0, limit), nextCursor, usd: res.usd, via: "litescrape" };
}

export async function fetchMonidYouTubeChannelVideos(
  apiKey: string,
  channel: string,
  opts: { limit?: number; timeoutMs?: number } = {},
): Promise<{ videos: MonidSocialVideo[]; usd: number }> {
  const limit = Math.min(10, Math.max(1, opts.limit ?? 10));
  const res = await runMonidEndpoint<{ videos?: SftVideoItem[] }>(
    apiKey,
    "sft",
    "/free/youtube/channel-videos",
    { channel: channel.trim(), limit },
    { timeoutMs: opts.timeoutMs ?? 20_000 },
  );
  const videos: MonidSocialVideo[] = [];
  for (const v of res.output?.videos ?? []) {
    const id = v.id != null ? String(v.id).trim() : "";
    if (!id) continue;
    const handle = v.author?.handle?.replace(/^@/, "").trim() || v.channel?.name?.trim() || channel.replace(/^@/, "");
    const url = v.url?.trim() || `https://www.youtube.com/watch?v=${id}`;
    videos.push({
      id,
      url,
      platform: "youtube",
      handle,
      displayName: v.channel?.name?.trim() || v.author?.displayName?.trim() || handle,
      channelId: v.channel?.id?.trim() || undefined,
      title: v.title?.trim() || undefined,
      caption: v.title?.trim() || v.text?.trim() || "",
      views: typeof v.views === "number" ? v.views : undefined,
      likes: typeof v.likes === "number" ? v.likes : undefined,
      comments: typeof v.comments === "number" ? v.comments : undefined,
      durationSeconds: typeof v.durationSeconds === "number" ? v.durationSeconds : undefined,
      postedAt: v.postedAt,
      thumbnailUrl: v.thumbnailUrl?.trim() || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      isShort: /\/shorts\//.test(url) || (typeof v.durationSeconds === "number" && v.durationSeconds > 0 && v.durationSeconds <= 61),
    });
  }
  return { videos, usd: res.usd };
}

export async function fetchMonidYouTubeTranscript(
  apiKey: string,
  video: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ text: string; usd: number }> {
  const res = await runMonidEndpoint<{ transcript?: string | { text?: string }[]; text?: string }>(
    apiKey,
    "sft",
    "/free/youtube/transcript",
    { video: video.trim() },
    { timeoutMs: opts.timeoutMs ?? 20_000 },
  );
  const raw = res.output;
  if (!raw) return { text: "", usd: res.usd };
  if (typeof raw.text === "string") return { text: raw.text, usd: res.usd };
  if (typeof raw.transcript === "string") return { text: raw.transcript, usd: res.usd };
  if (Array.isArray(raw.transcript)) {
    return { text: raw.transcript.map((seg) => seg?.text ?? "").filter(Boolean).join(" ").trim(), usd: res.usd };
  }
  return { text: "", usd: res.usd };
}

/** YouTube ads via Google Ads Transparency Center (`scrapecreators /google-ads/company-ads`, $0.00188/call). */
export async function fetchMonidYouTubeAds(
  apiKey: string,
  domain: string,
  opts: { format?: "video" | "image" | "text"; cursor?: string | null; region?: string; timeoutMs?: number } = {},
): Promise<{ ads: MonidYouTubeAd[]; nextCursor: string | null; estimate: number | null; usd: number }> {
  const cleanDomain = domain.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0]?.toLowerCase() ?? "";
  if (!cleanDomain) return { ads: [], nextCursor: null, estimate: null, usd: 0 };
  const bal = await monidBalance(apiKey).catch(() => 0);
  if (bal < 0.002) return { ads: [], nextCursor: null, estimate: null, usd: 0 };

  const queryParams: Record<string, unknown> = {
    domain: cleanDomain,
    platform: "youtube",
    ...(opts.format ? { format: opts.format } : {}),
    ...(opts.region ? { region: opts.region } : {}),
    ...(opts.cursor ? { cursor: opts.cursor } : {}),
  };
  const res = await runMonidEndpoint<{
    success?: boolean;
    ads?: MonidYouTubeAd[];
    cursor?: string | null;
    number_of_ads_estimate?: number | null;
  }>(apiKey, "scrapecreators", "/google-ads/company-ads", { queryParams }, { timeoutMs: opts.timeoutMs ?? 22_000 });

  return {
    ads: Array.isArray(res.output?.ads) ? res.output.ads : [],
    nextCursor: typeof res.output?.cursor === "string" && res.output.cursor ? res.output.cursor : null,
    estimate: typeof res.output?.number_of_ads_estimate === "number" ? res.output.number_of_ads_estimate : null,
    usd: res.usd,
  };
}

// ---------------------------------------------------------------------------
// 3. Primary TikTok Ad Library Scraper (`anyapi /tiktok.ad_library_search` + `scrapecreators`)
// ---------------------------------------------------------------------------

interface AnyApiTikTokAd {
  adId?: string | number | null;
  adTitle?: string | null;
  brandName?: string | null;
  coverUrl?: string | null;
  estimatedAudience?: string | null;
  firstShownUtc?: number | null;
  lastShownUtc?: number | null;
  format?: string | null;
  status?: string | null;
  url?: string | null;
  videoUrl?: string | null;
}

interface ScrapeCreatorsTikTokAd {
  id?: string | number | null;
  name?: string | null;
  advertiser_name?: string | null;
  title?: string | null;
  first_shown_date?: number | string | null;
  last_shown_date?: number | string | null;
  is_active?: boolean;
  url?: string | null;
  videos?: { video_url?: string | null; cover_img?: string | null }[] | null;
  image_urls?: string[] | null;
}

const isoDay = (ms: number | null | undefined) => (ms && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : null);

function toMs(ts: number | string | null | undefined): number | null {
  if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) return ts > 1e12 ? ts : ts * 1000;
  if (typeof ts === "string" && ts.trim()) {
    const n = Number(ts);
    if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeMonidTikTokAd(item: AnyApiTikTokAd): NormalizedAd | null {
  const id = item.adId != null ? String(item.adId).trim() : "";
  if (!id) return null;
  const videoUrl = item.videoUrl?.trim() || null;
  const coverUrl = item.coverUrl?.trim() || null;
  const media = videoUrl
    ? [{ type: "video" as const, url: videoUrl, previewUrl: coverUrl }]
    : coverUrl
      ? [{ type: "image" as const, url: coverUrl, previewUrl: coverUrl }]
      : [];
  if (!media.length) return null;
  const firstMs = toMs(item.firstShownUtc);
  const lastMs = toMs(item.lastShownUtc);
  const isActive = item.status === "1" ? true : item.status === "2" ? false : lastMs ? Date.now() - lastMs < 14 * 864e5 : true;
  return {
    source: "tiktok_ad_library",
    sourceAdId: id,
    brand: null,
    platforms: ["tiktok"],
    format: videoUrl ? "video" : "image",
    bodyText: item.adTitle?.trim() || null,
    headline: item.brandName?.trim() || null,
    description: null,
    cta: null,
    landingUrl: item.url?.trim() || null,
    landingDomain: null,
    countries: [],
    startDate: isoDay(firstMs),
    endDate: isoDay(lastMs),
    isActive,
    collationId: null,
    variationsCount: 1,
    creativeHash: `tiktok:${id}`,
    media,
    raw: item,
  };
}

export async function fetchMonidTikTokAdsPage(
  apiKey: string,
  brand: string,
  opts: {
    cursor?: string | null;
    matchAdvertiser: (advertiser: string | null | undefined, brand: string) => boolean;
    timeoutMs?: number;
  },
): Promise<{ ads: NormalizedAd[]; nextCursor: string | null; usd: number; route: string }> {
  const bal = await monidBalance(apiKey).catch(() => 0);
  if (bal < 0.001) throw new HttpError(402, "Monid wallet balance exhausted");

  const cursor = opts.cursor ?? null;
  let totalUsd = 0;

  // Parse namespaced cursor (`anyapi:GB:<tok>` or `sc:<tok>`)
  if (cursor?.startsWith("sc:")) {
    const rawCursor = cursor.slice(3);
    const res = await runMonidEndpoint<{ ads?: ScrapeCreatorsTikTokAd[]; cursor?: string | null; has_more?: boolean }>(
      apiKey,
      "scrapecreators",
      "/tiktok-ads/search",
      { queryParams: { advertiser_name: brand, region: "all", ad_status: "active", cursor: rawCursor } },
      { timeoutMs: opts.timeoutMs ?? 20_000 },
    );
    totalUsd += res.usd;
    const ads = mapScrapeCreatorsTikTokAds(res.output?.ads ?? [], brand, opts.matchAdvertiser);
    const next = res.output?.has_more && res.output.cursor && res.output.cursor !== rawCursor ? `sc:${res.output.cursor}` : null;
    return { ads, nextCursor: next, usd: totalUsd, route: "scrapecreators" };
  }

  const anyMatch = cursor?.match(/^anyapi:([A-Z]{2}):(.+)$/);
  const region = anyMatch?.[1] ?? "GB";
  const rawAnyCursor = anyMatch?.[2] ?? undefined;

  // 1) Primary TikTok Ad Library route: anyapi /tiktok.ad_library_search ($0.0008/call)
  try {
    const body: Record<string, unknown> = {
      advertiserName: brand,
      region,
      days: 365,
      ...(rawAnyCursor ? { cursor: rawAnyCursor } : {}),
    };
    const res = await runMonidEndpoint<{
      data?: { ads?: AnyApiTikTokAd[]; nextCursor?: string | null; hasMore?: boolean };
    }>(apiKey, "anyapi", "/tiktok.ad_library_search", body, { timeoutMs: opts.timeoutMs ?? 22_000 });
    totalUsd += res.usd;
    const rawAds = res.output?.data?.ads ?? [];
    const ads = rawAds
      .filter((a) => opts.matchAdvertiser(a.brandName, brand))
      .map(normalizeMonidTikTokAd)
      .filter((a): a is NormalizedAd => a !== null)
      .filter(isUsefulAd);
    const nextTok = res.output?.data?.nextCursor?.trim() || null;
    const nextCursor = nextTok && nextTok !== rawAnyCursor ? `anyapi:${region}:${nextTok}` : null;
    if (ads.length > 0 || rawAnyCursor) {
      return { ads, nextCursor, usd: totalUsd, route: `anyapi:${region}` };
    }
  } catch (err) {
    if (rawAnyCursor) throw err;
    // On page 1 failure, fall through to ScrapeCreators via Monid
  }

  // 2) Secondary Monid TikTok Ad Library route: scrapecreators /tiktok-ads/search (region=all, $0.00188/call)
  if ((await monidBalance(apiKey).catch(() => 0)) >= 0.002) {
    const res = await runMonidEndpoint<{ ads?: ScrapeCreatorsTikTokAd[]; cursor?: string | null; has_more?: boolean }>(
      apiKey,
      "scrapecreators",
      "/tiktok-ads/search",
      { queryParams: { advertiser_name: brand, region: "all", ad_status: "active" } },
      { timeoutMs: opts.timeoutMs ?? 20_000 },
    );
    totalUsd += res.usd;
    const ads = mapScrapeCreatorsTikTokAds(res.output?.ads ?? [], brand, opts.matchAdvertiser);
    const next = res.output?.has_more && res.output.cursor ? `sc:${res.output.cursor}` : null;
    return { ads, nextCursor: next, usd: totalUsd, route: "scrapecreators" };
  }

  return { ads: [], nextCursor: null, usd: totalUsd, route: `anyapi:${region}` };
}

function mapScrapeCreatorsTikTokAds(
  items: ScrapeCreatorsTikTokAd[],
  brand: string,
  matchAdvertiser: (advertiser: string | null | undefined, brand: string) => boolean,
): NormalizedAd[] {
  const out: NormalizedAd[] = [];
  for (const it of items) {
    const id = it?.id != null ? String(it.id).trim() : "";
    const advertiser = it?.name ?? it?.advertiser_name ?? null;
    if (!id || !matchAdvertiser(advertiser, brand)) continue;
    const video = it.videos?.find((v) => v?.video_url) ?? null;
    const images = (it.image_urls ?? []).filter((u): u is string => typeof u === "string" && u.trim().length > 0);
    const media = video?.video_url
      ? [{ type: "video" as const, url: video.video_url, previewUrl: video.cover_img ?? null }]
      : images.map((url) => ({ type: "image" as const, url }));
    if (!media.length) continue;
    const firstMs = toMs(it.first_shown_date);
    const lastMs = toMs(it.last_shown_date);
    const ad: NormalizedAd = {
      source: "tiktok_ad_library",
      sourceAdId: id,
      brand: null,
      platforms: ["tiktok"],
      format: video ? "video" : images.length > 1 ? "carousel" : "image",
      bodyText: it.title?.trim() || null,
      headline: advertiser?.trim() || null,
      description: null,
      cta: null,
      landingUrl: it.url?.trim() || null,
      landingDomain: null,
      countries: [],
      startDate: isoDay(firstMs),
      endDate: isoDay(lastMs),
      isActive: it.is_active ?? (lastMs ? Date.now() - lastMs < 14 * 864e5 : true),
      collationId: null,
      variationsCount: 1,
      creativeHash: `tiktok:${id}`,
      media,
      raw: it,
    };
    if (isUsefulAd(ad)) out.push(ad);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 4. Meta / Facebook Ad Library Provider (`anyapi /facebook.company_ads` + `scrapecreators`)
// ---------------------------------------------------------------------------

interface AnyApiFacebookAd {
  id?: string | number;
  pageId?: string | number;
  pageName?: string;
  pageProfilePicture?: string;
  pageUrl?: string;
  pageLikes?: number;
  pageCategories?: string[];
  active?: boolean;
  adCount?: number;
  startDate?: number;
  endDate?: number;
  platforms?: string[];
  text?: string;
  title?: string;
  caption?: string;
  linkDescription?: string;
  ctaText?: string;
  ctaType?: string;
  linkUrl?: string;
  displayFormat?: string;
  media?: { type?: string; url?: string; videoUrl?: string }[];
  creatives?: {
    title?: string;
    body?: string;
    caption?: string;
    ctaText?: string;
    ctaType?: string;
    linkUrl?: string;
    imageUrl?: string;
    videoUrl?: string;
  }[];
}

/** Converts AnyAPI's `/facebook.company_ads` item into Meta's raw Ad Library shape for `normalizeAdLibraryItem`. */
export function fromMonidMetaAd(ad: AnyApiFacebookAd): Record<string, unknown> {
  const videos = (ad.media ?? [])
    .filter((m) => m?.videoUrl || m?.type === "video")
    .filter((m) => m.videoUrl)
    .map((m) => ({
      video_hd_url: m.videoUrl,
      video_sd_url: m.videoUrl,
      video_preview_image_url: m.url ?? null,
    }));
  const images = (ad.media ?? [])
    .filter((m) => m?.url && !m.videoUrl && m.type !== "video")
    .map((m) => ({
      original_image_url: m.url,
      resized_image_url: m.url,
    }));
  const cards = (ad.creatives ?? []).map((c) => ({
    title: c.title ?? null,
    body: c.body ?? null,
    caption: c.caption ?? null,
    cta_text: c.ctaText ?? null,
    cta_type: c.ctaType ?? null,
    link_url: c.linkUrl ?? null,
    original_image_url: c.imageUrl ?? null,
    resized_image_url: c.imageUrl ?? null,
    video_hd_url: c.videoUrl ?? null,
    video_sd_url: c.videoUrl ?? null,
    video_preview_image_url: c.imageUrl ?? null,
  }));

  return {
    ad_archive_id: ad.id != null ? String(ad.id) : undefined,
    page_id: ad.pageId != null ? String(ad.pageId) : undefined,
    page_name: ad.pageName ?? null,
    is_active: ad.active ?? true,
    collation_count: ad.adCount ?? 1,
    start_date: ad.startDate ?? null,
    end_date: ad.endDate ?? null,
    publisher_platform: ad.platforms ?? ["FACEBOOK", "INSTAGRAM"],
    snapshot: {
      body: { text: ad.text ?? null },
      title: ad.title ?? null,
      caption: ad.caption ?? null,
      link_description: ad.linkDescription ?? null,
      cta_text: ad.ctaText ?? null,
      cta_type: ad.ctaType ?? null,
      link_url: ad.linkUrl ?? null,
      display_format: ad.displayFormat ?? (videos.length ? "VIDEO" : cards.length > 1 ? "CAROUSEL" : "IMAGE"),
      page_name: ad.pageName ?? null,
      page_profile_picture_url: ad.pageProfilePicture ?? null,
      page_profile_uri: ad.pageUrl ?? null,
      page_like_count: ad.pageLikes ?? null,
      page_categories: ad.pageCategories ?? [],
      images,
      videos,
      cards,
    },
  };
}

export const monidMetaProvider: MetaAdsProvider = {
  id: "monid",
  label: "Monid",
  envKey: "MONID_API_KEY",
  paginated: true,
  keywords: true,
  free: { units: 1_000, period: "lifetime" },
  async available() {
    const key = process.env.MONID_API_KEY?.trim();
    if (!key) return false;
    try {
      return (await monidBalance(key)) >= 0.002;
    } catch {
      return false;
    }
  },
  async fetchAds(apiKey: string, q: AdQuery) {
    const timeoutMs = Math.min(q.singlePage ? 22_000 : 45_000, Math.max(4_000, (q.deadline ?? Date.now() + 45_000) - Date.now()));

    // 1) Brand page sync via anyapi /facebook.company_ads ($0.001/call, 30 ads/page, cursor pagination)
    if (q.pageId) {
      const items: unknown[] = [];
      let units = 0;
      let usd = 0;
      let cursor: string | null = q.cursor ?? null;
      const maxCalls = q.singlePage ? 1 : Math.min(8, Math.ceil(q.limit / 25) + 1);
      do {
        const body: Record<string, unknown> = {
          pageId: q.pageId,
          sortBy: "recent",
          ...(q.country && q.country !== "ALL" ? { country: q.country } : {}),
          ...(q.mediaType === "video" ? { mediaType: "VIDEO" } : q.mediaType === "image" ? { mediaType: "IMAGE" } : {}),
          ...(cursor ? { cursor } : {}),
        };
        const res = await runMonidEndpoint<{ data?: { ads?: AnyApiFacebookAd[]; nextCursor?: string | null } }>(
          apiKey,
          "anyapi",
          "/facebook.company_ads",
          body,
          { timeoutMs },
        );
        units++;
        usd += res.usd;
        const pageAds = res.output?.data?.ads ?? [];
        for (const ad of pageAds) items.push(fromMonidMetaAd(ad));
        const next = res.output?.data?.nextCursor?.trim() || null;
        cursor = next && next !== cursor ? next : null;
      } while (!q.singlePage && cursor && items.length < q.limit && units < maxCalls);

      return {
        items: q.singlePage ? items : items.slice(0, q.limit),
        units,
        usd: Math.round(usd * 1e6) / 1e6,
        nextCursor: cursor,
      };
    }

    // 2) Keyword search via scrapecreators /facebook-ads/search ($0.00188/call)
    const queryParams: Record<string, unknown> = {
      query: q.q ?? q.brandName ?? "",
      country: q.country ?? "ALL",
      status: q.activeStatus === "inactive" ? "INACTIVE" : q.activeStatus === "all" ? "ALL" : "ACTIVE",
      ...(q.mediaType === "video" ? { media_type: "VIDEO" } : q.mediaType === "image" ? { media_type: "IMAGE" } : {}),
      ...(q.cursor ? { cursor: q.cursor } : {}),
    };
    const res = await runMonidEndpoint<{ searchResults?: unknown[]; results?: unknown[]; ads?: unknown[]; cursor?: string | null }>(
      apiKey,
      "scrapecreators",
      "/facebook-ads/search",
      { queryParams },
      { timeoutMs },
    );
    const rawItems = res.output?.searchResults ?? res.output?.results ?? res.output?.ads ?? [];
    const nextCursor = typeof res.output?.cursor === "string" && res.output.cursor && res.output.cursor !== q.cursor ? res.output.cursor : null;
    return {
      items: q.singlePage ? rawItems : rawItems.slice(0, q.limit),
      units: 1,
      usd: Math.round(res.usd * 1e6) / 1e6,
      nextCursor,
    };
  },
};
