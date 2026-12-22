import { HttpError, fetchJson } from "../retry.ts";
import type { MetaAdsProvider } from "./providers.ts";

const API = "https://scrapebadger.com/v1";
interface BadgerAd {
  ad_archive_id: string; page_id?: string; page_name?: string;
  ad_creative_body?: string; ad_creative_link_title?: string; ad_creative_link_caption?: string; ad_creative_link_description?: string;
  start_date?: string; start_date_utc?: number; end_date?: string; is_active?: boolean;
  publisher_platforms?: string[]; images?: (string | Record<string, unknown>)[]; videos?: (string | Record<string, unknown>)[];
  cta_text?: string; cta_type?: string; link_url?: string;
}

export function fromScrapeBadger(ad: BadgerAd): Record<string, unknown> {
  return {
    ad_archive_id: ad.ad_archive_id, page_id: ad.page_id, page_name: ad.page_name, is_active: ad.is_active ?? true,
    start_date: ad.start_date ?? ad.start_date_utc, end_date: ad.end_date, publisher_platform: ad.publisher_platforms ?? [],
    snapshot: {
      page_name: ad.page_name, body: { text: ad.ad_creative_body }, title: ad.ad_creative_link_title,
      caption: ad.ad_creative_link_caption, link_description: ad.ad_creative_link_description, link_url: ad.link_url,
      cta_text: ad.cta_text, cta_type: ad.cta_type,
      display_format: ad.videos?.length ? "VIDEO" : (ad.images?.length ?? 0) > 1 ? "CAROUSEL" : "IMAGE",
      images: (ad.images ?? []).map((item) => typeof item === "string" ? { original_image_url: item } : item),
      videos: (ad.videos ?? []).map((item) => typeof item === "string" ? { video_hd_url: item } : item),
    },
  };
}

export async function scrapeBadgerBalance(key: string): Promise<number> {
  const result = await fetchJson<{ total_credits_balance?: number }>(`${API}/account/me`, { headers: { "X-API-Key": key }, timeoutMs: 15_000 });
  if (typeof result.total_credits_balance !== "number" || result.total_credits_balance < 0) throw new Error("ScrapeBadger returned an invalid credit balance");
  return result.total_credits_balance;
}

export const scrapeBadgerProvider: MetaAdsProvider = {
  id: "scrapebadger", label: "ScrapeBadger", envKey: "SCRAPEBADGER_API_KEY",
  free: { units: 1000, period: "lifetime" }, paginated: true, pageCost: 10, creditBalance: scrapeBadgerBalance,
  async fetchAds(key, q) {
    if (q.pageId && !q.brandName) throw new HttpError(400, "ScrapeBadger requires the advertiser name for brand searches");
    const items: unknown[] = [];
    let cursor = q.cursor ?? null;
    let units = 0;
    let pages = 0;
    do {
      const params = new URLSearchParams({ query: q.q ?? q.brandName ?? "", country: q.country && q.country !== "ALL" ? q.country : "US", active_status: "active", ad_type: "all" });
      if (cursor) params.set("after", cursor);
      const result = await fetchJson<{ ads?: BadgerAd[]; end_cursor?: string | null; has_next_page?: boolean }>(`${API}/facebook/ads/search?${params}`, { headers: { "X-API-Key": key }, timeoutMs: 45_000 });
      if (!Array.isArray(result.ads)) throw new HttpError(502, "ScrapeBadger returned an unsupported ad response");
      items.push(...result.ads.filter((ad) => !q.pageId || ad.page_id === q.pageId).map(fromScrapeBadger));
      units += 10;
      pages++;
      cursor = result.has_next_page ? result.end_cursor || null : null;
    } while (!q.singlePage && cursor && items.length < q.limit && pages < Math.min(15, Math.ceil(q.limit / 25) + 1));
    return { items: q.singlePage ? items : items.slice(0, q.limit), units, nextCursor: cursor };
  },
};
