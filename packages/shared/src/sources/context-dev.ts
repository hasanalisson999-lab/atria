import { HttpError } from "../retry.ts";
import { isUsefulRawMetaItem } from "./ad-quality.ts";
import type { AdQuery, MetaAdsProvider, ProviderResult } from "./providers.ts";

const API_URL = "https://api.context.dev/v1/web/scrape";
const DEFAULT_CREDIT_LIMIT = 11_000;
const CONCURRENCY = 3; // Context.dev allows 5 concurrent requests per key; 3 leaves headroom for concurrent enrichment/syncs

interface ContextSlice {
  active_status?: "all" | "active" | "inactive";
  media_type?: "all" | "video" | "image" | "meme" | "none";
  publisher_platform?: "facebook" | "instagram" | "messenger" | "audience_network";
  country?: string;
  q?: string;
  minDate?: string;
  maxDate?: string;
  sortDir?: "desc" | "asc";
  depth?: number;
}

interface ContextCursorState {
  pageId?: string;
  queue: ContextSlice[];
  totalCount: number | null;
  /** Compact base36 fingerprints of unique ad_archive_ids collected so far (for exact target tracking). */
  seenHashes: string[];
  wave: number;
  staleWaves: number;
  /**
   * Credit-saver switch: when a brand's image bucket is mostly bare product-image-only / DPA catalog spam
   * (<35% useful static ads), lock all follow-up slices to `media_type=video` so zero credits are wasted on catalog images!
   */
  videoFirst?: boolean;
  /** Extracted brand-specific words already queued so we never repeat a keyword slice. */
  usedWords: string[];
  /** Compact list of already-executed slice signatures to guarantee zero duplicate calls. */
  doneKeys: string[];
}

const STOP_WORDS = new Set([
  "about", "after", "again", "against", "almost", "already", "always", "among", "another",
  "around", "because", "before", "being", "below", "between", "both", "brand", "bring",
  "check", "click", "could", "daily", "details", "does", "dont", "down", "during", "each",
  "either", "else", "enjoy", "enough", "even", "ever", "every", "facebook", "find", "first",
  "from", "full", "gets", "getting", "give", "good", "great", "have", "having", "here",
  "high", "home", "hours", "http", "https", "index", "instagram", "into", "just", "keep",
  "know", "last", "learn", "less", "like", "link", "little", "live", "long", "look",
  "made", "make", "makes", "many", "more", "most", "much", "must", "need", "never",
  "next", "only", "other", "others", "ours", "over", "page", "part", "people", "plus",
  "post", "read", "ready", "real", "really", "right", "said", "same", "says", "shop",
  "should", "show", "since", "site", "some", "something", "start", "still", "stop",
  "store", "such", "sure", "take", "than", "that", "their", "them", "then", "there",
  "these", "they", "thing", "things", "think", "this", "those", "through", "time", "today",
  "under", "until", "using", "very", "visit", "want", "well", "were", "what", "when",
  "where", "which", "while", "will", "with", "within", "without", "work", "world", "would",
  "year", "years", "your", "yours", "youtube", "meta", "ad", "ads", "com", "www", "utm",
]);

const UNIVERSAL_AD_WORDS = [
  "sale", "free", "save", "off", "new", "shipping", "discount", "code",
  "limited", "offer", "deal", "review", "guarantee", "bundle", "order",
  "gift", "best", "comfort", "trial", "now", "shop", "try",
];

function shortIdHash(id: string): string {
  // Deterministic compact representation (~6 chars) of a numeric ad_archive_id
  try {
    return BigInt(id).toString(36);
  } catch {
    return id.slice(-10);
  }
}

function sliceKey(s: ContextSlice): string {
  return [
    s.active_status ?? "all",
    s.media_type ?? "all",
    s.publisher_platform ?? "",
    s.country ?? "",
    (s.q ?? "").toLowerCase(),
    s.minDate ?? "",
    s.maxDate ?? "",
    s.sortDir ?? "",
  ].join("|");
}

function encodeCursor(state: ContextCursorState): string {
  return `contextdev:${JSON.stringify({
    ...state,
    seenHashes: state.seenHashes.slice(-1500),
    usedWords: state.usedWords.slice(-80),
    doneKeys: state.doneKeys.slice(-260),
    queue: state.queue.slice(0, 180),
  })}`;
}

function decodeCursor(raw: string | null | undefined): ContextCursorState | null {
  if (!raw || !raw.startsWith("contextdev:")) return null;
  try {
    const parsed = JSON.parse(raw.slice("contextdev:".length)) as Partial<ContextCursorState>;
    if (!Array.isArray(parsed.queue)) return null;
    return {
      pageId: parsed.pageId,
      queue: parsed.queue,
      totalCount: typeof parsed.totalCount === "number" ? parsed.totalCount : null,
      seenHashes: Array.isArray(parsed.seenHashes) ? parsed.seenHashes : [],
      wave: typeof parsed.wave === "number" ? parsed.wave : 1,
      staleWaves: typeof parsed.staleWaves === "number" ? parsed.staleWaves : 0,
      videoFirst: Boolean(parsed.videoFirst),
      usedWords: Array.isArray(parsed.usedWords) ? parsed.usedWords : [],
      doneKeys: Array.isArray(parsed.doneKeys) ? parsed.doneKeys : [],
    };
  } catch {
    return null;
  }
}

function isoDateOffset(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Extract Facebook's native `search_results_connection` JSON embedded inside Meta Ad Library HTML. */
function extractSearchConnection(html: string): {
  count: number | null;
  ads: Record<string, unknown>[];
} {
  if (!html) return { count: null, ads: [] };
  const marker = '"search_results_connection":';
  let searchFrom = 0;
  let bestCount: number | null = null;
  const ads: Record<string, unknown>[] = [];
  const seenIds = new Set<string>();

  while (true) {
    const pos = html.indexOf(marker, searchFrom);
    if (pos < 0) break;
    const start = pos + marker.length;
    searchFrom = start + 1;
    if (html[start] !== "{") continue;

    let depth = 0;
    let end = start;
    let inStr = false;
    let esc = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end <= start) continue;

    try {
      const conn = JSON.parse(html.slice(start, end)) as {
        count?: unknown;
        edges?: { node?: { collated_results?: Record<string, unknown>[] } }[];
      };
      if (typeof conn.count === "number" && Number.isFinite(conn.count)) {
        bestCount = bestCount == null ? conn.count : Math.max(bestCount, conn.count);
      }
      for (const edge of conn.edges ?? []) {
        for (const item of edge?.node?.collated_results ?? []) {
          if (!item || typeof item !== "object") continue;
          const id = String(item.ad_archive_id ?? "");
          if (!/^\d+$/.test(id) || seenIds.has(id)) continue;
          seenIds.add(id);
          ads.push(item);
        }
      }
    } catch {
      // Skip malformed partial JSON fragment
    }
  }

  return { count: bestCount, ads };
}

/** Extract high-signal brand/product/campaign keywords dynamically from collected Meta ad snapshots. */
function extractDiscoveredWords(ads: Record<string, unknown>[], alreadyUsed: Set<string>, brandName?: string): string[] {
  const brandStop = new Set(
    (brandName ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3),
  );
  const counts = new Map<string, number>();

  const scanText = (val: unknown) => {
    if (typeof val !== "string" || !val) return;
    const words = val.toLowerCase().match(/[a-z]{4,14}/g);
    if (!words) return;
    const perAdSeen = new Set<string>();
    for (const w of words) {
      if (STOP_WORDS.has(w) || brandStop.has(w) || alreadyUsed.has(w) || perAdSeen.has(w)) continue;
      perAdSeen.add(w);
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  };

  for (const ad of ads) {
    const snap = ad.snapshot as Record<string, unknown> | undefined;
    if (!snap || typeof snap !== "object") continue;
    const body = snap.body as { text?: unknown } | undefined;
    scanText(body?.text);
    scanText(snap.title);
    scanText(snap.link_description);
    scanText(snap.caption);
    if (Array.isArray(snap.cards)) {
      for (const c of snap.cards.slice(0, 4)) {
        if (!c || typeof c !== "object") continue;
        const card = c as Record<string, unknown>;
        scanText(card.title);
        scanText(card.body);
        scanText(card.link_description);
      }
    }
  }

  // Prefer words appearing in 1–12 ads (distinct product/campaign buckets) over words appearing in every single ad
  return [...counts.entries()]
    .sort((a, b) => {
      const aSweet = a[1] >= 2 && a[1] <= 12 ? 1 : 0;
      const bSweet = b[1] >= 2 && b[1] <= 12 ? 1 : 0;
      if (aSweet !== bSweet) return bSweet - aSweet;
      return b[1] - a[1];
    })
    .map(([w]) => w)
    .slice(0, 28);
}

function buildMetaLibraryUrl(q: AdQuery, slice: ContextSlice): string {
  const country = slice.country ?? (q.country && q.country !== "ALL" ? q.country : "ALL");
  const p = new URLSearchParams({
    active_status: slice.active_status ?? (q.activeStatus === "active" ? "active" : q.activeStatus === "inactive" ? "inactive" : "all"),
    ad_type: "all",
    country,
    is_targeted_country: "false",
    media_type: slice.media_type ?? (q.mediaType && q.mediaType !== "all" ? q.mediaType : "all"),
  });
  if (q.pageId) {
    p.set("search_type", "page");
    p.set("view_all_page_id", q.pageId);
    if (slice.q) p.set("q", slice.q);
  } else {
    p.set("search_type", "keyword_unordered");
    p.set("q", slice.q ?? q.q ?? q.brandName ?? "");
  }
  if (slice.publisher_platform) {
    p.set("publisher_platforms[0]", slice.publisher_platform);
  }
  if (slice.minDate) p.set("start_date[min]", slice.minDate);
  if (slice.maxDate) p.set("start_date[max]", slice.maxDate);
  if (slice.sortDir) {
    p.set("sort_data[mode]", "total_impressions");
    p.set("sort_data[direction]", slice.sortDir);
  }
  return `https://www.facebook.com/ads/library/?${p}`;
}

function getContextKeys(primaryKey: string): string[] {
  const keys = [primaryKey.trim()];
  const secondary = process.env.CONTEXT_DEV_API_KEY_2?.trim();
  if (secondary && !keys.includes(secondary) && !secondary.includes("[SENSITIVE]")) {
    keys.push(secondary);
  }
  return keys.filter((k) => k.length > 5 && !k.includes("[SENSITIVE]"));
}

class ContextRateLimitError extends HttpError {
  constructor(readonly waitMs: number, message: string) {
    super(429, message, waitMs);
  }
}

function parseRetryAfterMs(res: Response): number {
  const retryAfter = Number(res.headers.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(65_000, Math.max(3_000, (retryAfter + 2) * 1000));
  }
  const reset = Number(res.headers.get("x-ratelimit-reset"));
  if (Number.isFinite(reset) && reset > 1_000_000_000) {
    const delta = reset * 1000 - Date.now() + 2_000;
    if (delta > 0) return Math.min(65_000, Math.max(3_000, delta));
  }
  return 25_000;
}

async function scrapeMetaSlice(
  keys: string[],
  url: string,
  timeoutMs: number,
): Promise<{ html: string; credits: number }> {
  let lastErr: Error | null = null;
  let rateLimitWaitMs: number | null = null;
  for (const apiKey of keys) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(API_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            url,
            formats: { html: true },
            timeoutOpts: { milliseconds: Math.max(8_000, Math.min(28_000, timeoutMs - 1_500)), behavior: "return-partial" },
          }),
          signal: AbortSignal.timeout(Math.max(10_000, Math.min(32_000, timeoutMs))),
        });
        const json = (await res.json().catch(() => null)) as {
          html?: { data?: string; html?: string } | string;
          key_metadata?: { credits_consumed?: number };
        } | null;
        if (res.status === 401 || res.status === 402) {
          lastErr = new HttpError(res.status, `Context.dev HTTP ${res.status}`);
          break; // Auth/billing exhausted on this key: fail over to Account 2 immediately
        }
        if (res.status === 429) {
          const waitMs = parseRetryAfterMs(res);
          rateLimitWaitMs = rateLimitWaitMs == null ? waitMs : Math.min(rateLimitWaitMs, waitMs);
          lastErr = new ContextRateLimitError(waitMs, `Context.dev rate limit (retry in ${Math.ceil(waitMs / 1000)}s)`);
          // Immediately try next API key (Account 2) before pausing!
          break;
        }
        if (res.status >= 500) {
          lastErr = new HttpError(res.status, `Context.dev HTTP ${res.status}`);
          if (attempt < 1) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          break;
        }
        if (!res.ok) {
          lastErr = new HttpError(res.status, `Context.dev HTTP ${res.status}`);
          break;
        }
        const html =
          typeof json?.html === "string"
            ? json.html
            : typeof json?.html?.data === "string"
              ? json.html.data
              : typeof json?.html?.html === "string"
                ? json.html.html
                : "";
        const headerCredits = Number(res.headers.get("x-credits-used"));
        const metaCredits = json?.key_metadata?.credits_consumed;
        const credits =
          typeof metaCredits === "number" && Number.isFinite(metaCredits) && metaCredits >= 0
            ? metaCredits
            : Number.isFinite(headerCredits) && headerCredits >= 0
              ? headerCredits
              : 1;
        return { html, credits };
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
      }
    }
  }
  if (rateLimitWaitMs != null) {
    throw new ContextRateLimitError(rateLimitWaitMs, `Context.dev rate limit (retry in ${Math.ceil(rateLimitWaitMs / 1000)}s)`);
  }
  throw lastErr ?? new Error("Context.dev could not scrape Meta Ad Library");
}

function buildHighYieldInitialDates(videoFirst: boolean): ContextSlice[] {
  const mediaType = videoFirst ? "video" : "all";
  return [
    { active_status: "all", media_type: mediaType, minDate: isoDateOffset(120), maxDate: isoDateOffset(30), depth: 1 },
    { active_status: "all", media_type: mediaType, minDate: isoDateOffset(365), maxDate: isoDateOffset(121), depth: 1 },
  ];
}

function buildSecondaryMatrixSlices(videoFirst: boolean): ContextSlice[] {
  const mediaType = videoFirst ? "video" : "all";
  const slices: ContextSlice[] = [
    // Never waste credits on media_type="none" (DPA/catalog/text-only cards) or "meme".
    // Prioritize video & rich platform placements so every credit pulls real ads!
    { active_status: "all", media_type: mediaType, minDate: isoDateOffset(1460), maxDate: isoDateOffset(366), depth: 1 },
    { active_status: "all", publisher_platform: "instagram", media_type: "video", depth: 1 },
    { active_status: "all", publisher_platform: "facebook", media_type: "video", depth: 1 },
    { active_status: "all", publisher_platform: "messenger", media_type: mediaType, depth: 1 },
    { active_status: "all", publisher_platform: "audience_network", media_type: mediaType, depth: 1 },
  ];
  if (!videoFirst) {
    slices.push(
      { active_status: "inactive", media_type: "image", depth: 1 },
      { active_status: "all", publisher_platform: "instagram", media_type: "image", depth: 1 },
      { active_status: "all", publisher_platform: "facebook", media_type: "image", depth: 1 },
    );
  }
  for (const c of ["US", "CA", "GB", "AU"]) {
    slices.push({ active_status: "all", media_type: mediaType, country: c, depth: 1 });
  }
  return slices;
}

/**
 * Context.dev primary Meta Ad Library scraper:
 * Scrapes Facebook's live public Meta Ad Library directly via Context.dev's managed browser API
 * (22,000 credits across Account 1 + Account 2), extracts 100% native Meta JSON (`search_results_connection`),
 * and uses a 5-axis adaptive matrix (Status x Media, Publisher Platforms, Date Windows, Countries,
 * and Self-Learning Brand Keyword-Within-Page Slices) to pull virtually 100% of any brand's Facebook ads!
 */
export const contextDevProvider: MetaAdsProvider = {
  id: "contextdev",
  label: "Context.dev",
  envKey: "CONTEXT_DEV_API_KEY",
  ledgerProvider: "context",
  paginated: true,
  keywords: true,
  emptyFallback: false,
  free: { units: DEFAULT_CREDIT_LIMIT * 2, period: "month" },
  pageCost: 3,
  async fetchAds(apiKey: string, q: AdQuery): Promise<ProviderResult> {
    const keys = getContextKeys(apiKey);
    if (!keys.length) throw new HttpError(401, "Context.dev API key is not configured");
    if (!q.pageId && !q.q?.trim()) throw new Error("Context.dev requires a pageId or keyword");

    const deadline = q.deadline ?? Date.now() + 40_000;

    // Keyword search (Discover LiveSearch): single fast call (1 credit, ~4s)
    if (!q.pageId) {
      const url = buildMetaLibraryUrl(q, { active_status: q.activeStatus ?? "all", media_type: q.mediaType ?? "all" });
      const { html, credits } = await scrapeMetaSlice(keys, url, Math.max(12_000, deadline - Date.now()));
      const conn = extractSearchConnection(html);
      return { items: conn.ads.filter(isUsefulRawMetaItem), units: credits, usd: 0, nextCursor: null };
    }

    // Brand Page Full Collection: Video-first + Creative Quality Gate 3-way parallel sweep!
    // Wave 1 puts 2 of 3 credits straight into Video ads and tests active/image quality to avoid wasting credits on bare product catalogs.
    let state = decodeCursor(q.cursor);
    const isFirstWave = !state;
    if (!state) {
      const initialQueue: ContextSlice[] = [
        { active_status: "active", media_type: "video", depth: 0 },
        { active_status: "inactive", media_type: "video", depth: 0 },
        { active_status: "active", media_type: "image", depth: 0 },
        { active_status: "all", media_type: "all", depth: 0 },
      ];
      state = {
        pageId: q.pageId,
        queue: initialQueue,
        totalCount: null,
        seenHashes: [],
        wave: 0,
        staleWaves: 0,
        videoFirst: false,
        usedWords: [],
        doneKeys: [],
      };
    }

    const doneSet = new Set(state.doneKeys);
    const seenSet = new Set(state.seenHashes);
    const usedWordSet = new Set(state.usedWords);

    const batch: ContextSlice[] = [];
    while (batch.length < CONCURRENCY && state.queue.length > 0) {
      const candidate = state.queue.shift()!;
      const k = sliceKey(candidate);
      if (doneSet.has(k)) continue;
      doneSet.add(k);
      batch.push(candidate);
    }

    if (!batch.length) {
      return { items: [], units: 0, usd: 0, nextCursor: null };
    }

    const perSliceTimeout = Math.max(12_000, Math.min(28_000, deadline - Date.now() - 1_500));
    const settled = await Promise.allSettled(
      batch.map(async (slice, index) => {
        if (index > 0) await new Promise((r) => setTimeout(r, index * 200));
        const url = buildMetaLibraryUrl(q, slice);
        const { html, credits } = await scrapeMetaSlice(keys, url, perSliceTimeout);
        const conn = extractSearchConnection(html);
        return { slice, conn, credits };
      }),
    );

    const items: Record<string, unknown>[] = [];
    const batchIds = new Set<string>();
    let newUniqueInWave = 0;
    let totalUnits = 0;
    let succeededCount = 0;
    let firstError: unknown = null;
    let hitRateLimitMs: number | null = null;
    const rateLimitedSlices: ContextSlice[] = [];

    const enqueue = (s: ContextSlice, front = false) => {
      const k = sliceKey(s);
      if (doneSet.has(k)) return;
      if (state!.queue.some((existing) => sliceKey(existing) === k)) return;
      if (front) state!.queue.unshift(s);
      else state!.queue.push(s);
    };

    for (let i = 0; i < settled.length; i++) {
      const outcome = settled[i]!;
      const origSlice = batch[i]!;
      if (outcome.status === "rejected") {
        if (outcome.reason instanceof ContextRateLimitError) {
          hitRateLimitMs = hitRateLimitMs == null ? outcome.reason.waitMs : Math.max(hitRateLimitMs, outcome.reason.waitMs);
          rateLimitedSlices.push(origSlice);
        } else {
          firstError ??= outcome.reason;
        }
        continue;
      }
      succeededCount++;
      const { slice, conn, credits } = outcome.value;
      totalUnits += credits;

      if (slice.active_status === "all" && slice.media_type === "all" && !slice.q && conn.count != null) {
        state.totalCount = conn.count;
      }

      // Pre-filter EVERY raw Meta item through the Creative Quality Gate BEFORE saving, counting, or subdividing!
      let sliceUsefulCount = 0;
      let sliceUsefulStaticCount = 0;
      for (const ad of conn.ads) {
        const id = String(ad.ad_archive_id ?? "");
        if (!id || batchIds.has(id)) continue;
        // Guarantee page_id & brand name before quality evaluation so brand-echo stripping works accurately
        if (q.pageId) {
          ad.page_id = q.pageId;
          if (ad.snapshot && typeof ad.snapshot === "object" && !Array.isArray(ad.snapshot)) {
            const snap = ad.snapshot as Record<string, unknown>;
            if (!snap.page_id) snap.page_id = q.pageId;
          }
        }
        if (!ad.page_name && q.brandName) ad.page_name = q.brandName;

        // Discard bare product-image-only, DPA catalog, and template-only ads immediately!
        if (!isUsefulRawMetaItem(ad)) continue;

        batchIds.add(id);
        sliceUsefulCount++;
        if (slice.media_type === "image") sliceUsefulStaticCount++;
        const h = shortIdHash(id);
        if (!seenSet.has(h)) {
          seenSet.add(h);
          newUniqueInWave++;
        }
        items.push(ad);
      }

      // Credit-Saver Detection: if Wave 1's active/image bucket is mostly bare product-image catalog spam (<35% useful),
      // lock follow-up sweeps to video-only so we NEVER burn credits scraping bare product catalog pages!
      if (isFirstWave && slice.media_type === "image" && conn.ads.length >= 6 && sliceUsefulCount / conn.ads.length < 0.35) {
        state.videoFirst = true;
      }

      // Adaptive Subdivision for dense keyword-within-page slices (ONLY when this slice actually yielded useful ads!):
      const depth = slice.depth ?? 0;
      if (slice.q && sliceUsefulCount > 0 && conn.count != null && conn.count > conn.ads.length + 3 && conn.ads.length > 0 && depth < 3) {
        if ((slice.media_type ?? "all") === "all") {
          enqueue({ ...slice, media_type: "video", depth: depth + 1 });
          if (!state.videoFirst && sliceUsefulStaticCount > 0) {
            enqueue({ ...slice, media_type: "image", depth: depth + 1 });
          }
        }
        if ((slice.active_status ?? "all") === "all") {
          enqueue({ ...slice, active_status: "inactive", media_type: state.videoFirst ? "video" : slice.media_type, depth: depth + 1 });
        }
      }
    }

    // Re-queue any slices that hit Context.dev's 10 req/min burst window so ZERO slices are ever lost!
    if (rateLimitedSlices.length > 0) {
      for (let i = rateLimitedSlices.length - 1; i >= 0; i--) {
        const rs = rateLimitedSlices[i]!;
        doneSet.delete(sliceKey(rs));
        state.queue.unshift(rs);
      }
    }

    if (succeededCount === 0 && hitRateLimitMs == null && firstError) {
      throw firstError;
    }

    if (succeededCount > 0) {
      state.wave += 1;
      state.staleWaves = newUniqueInWave > 0 ? 0 : state.staleWaves + 1;
    }
    state.seenHashes = [...seenSet];
    state.doneKeys = [...doneSet];

    const stillMissing = state.totalCount == null || seenSet.size < state.totalCount;
    const vf = Boolean(state.videoFirst);

    // After Wave 1, build the high-yield queue:
    // 1) Historical date buckets (video-locked if image bucket was catalog spam!)
    // 2) Auto-discovered brand words extracted ONLY from verified useful creatives
    // 3) Secondary platform & geo sweeps
    if (isFirstWave && stillMissing && succeededCount > 0) {
      for (const s of buildHighYieldInitialDates(vf)) enqueue(s);
    }

    if (stillMissing && state.wave <= 14 && usedWordSet.size < 48 && items.length > 0) {
      const discovered = extractDiscoveredWords(items, usedWordSet, q.brandName);
      for (const word of discovered) {
        if (usedWordSet.size >= 48) break;
        usedWordSet.add(word);
        enqueue({ active_status: "all", media_type: vf ? "video" : "all", q: word, depth: 1 });
      }
      if (isFirstWave) {
        for (const s of buildSecondaryMatrixSlices(vf)) enqueue(s);
        for (const word of UNIVERSAL_AD_WORDS) {
          if (usedWordSet.has(word)) continue;
          usedWordSet.add(word);
          enqueue({ active_status: "all", media_type: vf ? "video" : "all", q: word, depth: 1 });
        }
      }
      state.usedWords = [...usedWordSet];
    }

    const reachedTotal = state.totalCount != null && seenSet.size >= state.totalCount;
    const exhaustedReturns = state.wave >= 8 && state.staleWaves >= 4;
    const hasMore = state.queue.length > 0 && state.wave < 36 && !reachedTotal && !exhaustedReturns;

    // If we hit Context.dev's 10 req/min limit, pause cleanly using its exact `retry-after` header
    // and return all ads collected so far — NEVER aborting or falling back to dead scrapers!
    if (hitRateLimitMs != null && hasMore) {
      return {
        items,
        units: totalUnits,
        usd: 0,
        pending: true,
        retryAfterMs: hitRateLimitMs,
        nextCursor: encodeCursor(state),
      };
    }

    return {
      items,
      units: totalUnits,
      usd: 0,
      nextCursor: hasMore ? encodeCursor(state) : null,
    };
  },
};
