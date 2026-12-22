import { HttpError, fetchJson } from "../retry.ts";
import type { AdQuery, MetaAdsProvider } from "./providers.ts";

/** One creative from Adspo (api.adspo.co). Media lives on Adspo's own CDN, so URLs don't expire. */
export interface AdspoCreative {
  creative_id: string;
  brand_id?: string | null;
  brand_name?: string | null;
  format?: string | null;
  hd_url?: string | null;
  sd_url?: string | null;
  is_active?: boolean | null;
  start_date?: string | null;
  end_date?: string | null;
  ad_count?: number | null;
  landing_pages?: string[] | null;
  countries?: string[] | null;
  languages?: string[] | null;
  impression_order?: number | null;
  hook?: string | null;
  visual_formats?: string[];
  ads?: { ad_archive_id?: string; body_text?: string | null; title_text?: string | null; cta_text?: string | null; link_text?: string | null; link_url?: string | null }[];
}

/**
 * Adspo returns creatives, not Meta ad archive ids. A stable numeric id is derived from the creative id
 * (prefixed "7" + 17 digits so it can't collide with real ~15–16 digit archive ids).
 */
export function adspoId(creativeId: string): string {
  const n = BigInt(`0x${creativeId.replace(/[^0-9a-f]/gi, "").slice(0, 14) || "0"}`) % 10n ** 17n;
  return `7${n.toString().padStart(17, "0")}`;
}

/** Adspo creative → the raw Meta Ad Library shape our normalizer reads. */
export function fromAdspo(c: AdspoCreative): Record<string, unknown> {
  const video = (c.format ?? "").toUpperCase() === "VIDEO";
  const copy = c.ads?.find((a) => a.body_text) ?? c.ads?.[0];
  return {
    adspo_creative_id: c.creative_id,
    library_ad_id: copy?.ad_archive_id,
    visual_formats: c.visual_formats ?? [],
    languages: c.languages ?? [],
    impression_order: c.impression_order ?? null,
    ad_archive_id: copy?.ad_archive_id && /^\d+$/.test(copy.ad_archive_id) ? copy.ad_archive_id : adspoId(c.creative_id),
    page_id: c.brand_id ?? null,
    page_name: c.brand_name ?? null,
    is_active: c.is_active ?? true,
    start_date: c.start_date?.slice(0, 10) ?? null,
    end_date: c.end_date?.slice(0, 10) ?? null,
    collation_count: c.ad_count ?? null,
    publisher_platform: ["FACEBOOK", "INSTAGRAM"],
    targeted_or_reached_countries: (c.countries ?? []).filter((x) => /^[A-Z]{2}$/.test(x)),
    snapshot: {
      body: { text: copy?.body_text ?? c.hook ?? null },
      title: copy?.title_text ?? null,
      cta_text: copy?.cta_text ?? null,
      caption: copy?.link_text ?? null,
      link_url: copy?.link_url ?? c.landing_pages?.[0] ?? null,
      display_format: video ? "VIDEO" : "IMAGE",
      page_name: c.brand_name ?? null,
      images: !video && (c.hd_url || c.sd_url) ? [{ original_image_url: c.hd_url ?? c.sd_url, resized_image_url: c.sd_url ?? c.hd_url }] : [],
      videos: video && (c.hd_url || c.sd_url) ? [{ video_hd_url: c.hd_url ?? null, video_sd_url: c.sd_url ?? null, video_preview_image_url: null }] : [],
      cards: [],
    },
  };
}

const API = "https://api.adspo.co/v1";

export const ADSPO_CATEGORIES: Record<string, string> = {
  footwear: "Fashion & Apparel", apparel: "Fashion & Apparel", skincare: "Beauty & Cosmetics",
  makeup: "Beauty & Cosmetics", haircare: "Self Care & Hygiene", fragrance: "Beauty & Cosmetics",
  supplements: "Health & Wellness", wellness: "Health & Wellness", fitness: "Active & Sports",
  accessories: "Jewelry & Accessories", home: "Home & Living", food: "Food & Beverages",
  pets: "Pet Supplies", tech: "Software & Tech",
};

const balances = new Map<string, { remaining: number; until: number }>();
export async function adspoBalance(key: string): Promise<number> {
  const hit = balances.get(key);
  if (hit && hit.until > Date.now()) return hit.remaining;
  const usage = await fetchJson<{ credits_remaining: number }>(`${API}/usage`, { headers: { "x-api-key": key }, timeoutMs: 10_000 });
  if (!Number.isFinite(usage.credits_remaining)) throw new Error("Adspo returned an invalid balance");
  balances.set(key, { remaining: usage.credits_remaining, until: Date.now() + 15_000 });
  return usage.credits_remaining;
}

/**
 * Adspo: paginated library and brand search, including full ad copy in each response.
 */
export const adspoProvider: MetaAdsProvider = {
  paginated: true,
  keywords: true,
  id: "adspo",
  label: "Adspo",
  envKey: "ADSPO_API_KEY",
  free: { units: 10_000, period: "month" },
  creditBalance: adspoBalance,
  requestUnits: q => (q.singlePage ? (q.pageId ? Math.min(6, Math.max(1, Math.ceil(q.limit / 16))) : 1) : Math.min(6, Math.ceil(q.limit / 16))) + (q.pageId && q.brandName && !q.cursor ? 1 : 0),
  async fetchAds(apiKey: string, q: AdQuery) {
    const items: unknown[] = [];
    let units = 0;
    let cursor = q.cursor ?? "";
    let keyword: string | undefined;
    if (cursor.startsWith("adspo-keyword:")) {
      const saved = JSON.parse(cursor.slice("adspo-keyword:".length)) as { pageId: string; query: string; cursor: string };
      if (saved.pageId !== q.pageId || !saved.query || !saved.cursor) throw new Error("This Adspo cursor belongs to another advertiser");
      keyword = saved.query; cursor = saved.cursor;
    }
    const maxCalls = q.singlePage ? (q.pageId ? Math.min(6, Math.max(1, Math.ceil(q.limit / 16))) : 1) : Math.min(6, Math.ceil(q.limit / 16));
    for (let call = 0; call < maxCalls; call++) {
      const p = new URLSearchParams({ order_by: "latest", include_ads: "true" });
      if (keyword || q.q) p.set("q", keyword ?? q.q!);
      if (q.category && ADSPO_CATEGORIES[q.category] && !q.pageId) p.set("category", ADSPO_CATEGORIES[q.category]!);
      if (q.visualFormat) p.set("visual_format", q.visualFormat);
      if (q.country && q.country !== "ALL") p.set("country", q.country);
      if (cursor) p.set("cursor", cursor);
      const load = async (path: string) => {
        const timeoutMs = Math.min(q.singlePage ? 9_000 : 18_000, (q.deadline ?? Infinity) - Date.now());
        if (timeoutMs < 100) throw new Error("Adspo request budget timeout.");
        const result = await fetchJson<{ error?: string; next_cursor?: string | null; creatives?: AdspoCreative[] }>(`${API}/${path}?${p}`, {
          headers: { "x-api-key": apiKey },
          timeoutMs,
        });
        units++;
        const balance = balances.get(apiKey);
        if (balance) balance.remaining = Math.max(0, balance.remaining - 1);
        if (result.error) throw new HttpError(404, `adspo: ${result.error}`);
        return result;
      };
      let res;
      try {
        res = await load(q.pageId && !keyword ? `brands/${encodeURIComponent(q.pageId)}/creatives` : "creatives");
        if (q.pageId && !keyword && !cursor && !res.creatives?.length) throw new HttpError(404, "adspo: page not tracked");
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 404 || !q.pageId || !q.brandName || cursor || keyword) throw error;
        keyword = q.brandName; p.set("q", keyword); p.delete("category");
        res = await load("creatives");
      }
      // Adspo doesn't know this page: let the next provider answer.
      if (res.error) throw new HttpError(404, `adspo: ${res.error}`);
      items.push(...(res.creatives ?? []).filter((c) => c.creative_id && (c.hd_url || c.sd_url) && (!keyword || c.brand_id === q.pageId)
        && (q.activeStatus !== "active" || c.is_active !== false) && (q.activeStatus !== "inactive" || c.is_active === false)).map(fromAdspo));
      // Adspo doesn't track this page yet (or keyword fallback returned 0 matching creatives): let the next source answer instead of reporting "no ads".
      if (q.pageId && call === 0 && !q.cursor && !items.length) throw new HttpError(404, "adspo: page not tracked");
      cursor = res.next_cursor ?? "";
      if (!cursor || items.length >= q.limit) break;
    }
    return { items: q.singlePage ? items : items.slice(0, q.limit), units,
      nextCursor: cursor && keyword ? `adspo-keyword:${JSON.stringify({ pageId: q.pageId, query: keyword, cursor })}` : cursor || null };
  },
};
