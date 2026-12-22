import { normalizeAdLibraryItem } from "./normalize/adLibrary.ts";
import type { MetaAdsProvider } from "./providers.ts";

const europeanMarkets = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));

export const metaArchiveProvider: MetaAdsProvider = {
  id: "meta_archive",
  label: "Meta Ad Library API",
  envKey: "META_ACCESS_TOKEN",
  paginated: true,
  emptyFallback: true,
  free: { units: Infinity, period: "lifetime" },
  async available(_db, query) {
    return europeanMarkets.has(query.country ?? "") && query.mediaType !== "video" && query.mediaType !== "image";
  },
  async fetchAds(token, query) {
    const country = query.country ?? "";
    if (!europeanMarkets.has(country)) throw new Error("Meta Archive commercial searches require a supported EU market.");
    const params = new URLSearchParams({
      ad_type: "ALL",
      ad_active_status: (query.activeStatus ?? "all").toUpperCase(),
      ad_reached_countries: JSON.stringify([country]),
      fields: "id,page_id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_creative_link_descriptions,ad_delivery_start_time,ad_delivery_stop_time,publisher_platforms",
      limit: String(Math.min(50, query.limit)),
    });
    if (query.pageId) params.set("search_page_ids", JSON.stringify([query.pageId]));
    else if (query.q) params.set("search_terms", query.q);
    else throw new Error("Choose an advertiser or a search term.");
    if (query.cursor) params.set("after", query.cursor);
    const remaining = Math.min(9_000, (query.deadline ?? Date.now() + 9_000) - Date.now());
    if (remaining < 100) throw new Error("Meta Archive request budget expired.");
    const response = await fetch(`https://graph.facebook.com/v27.0/ads_archive?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(remaining),
    });
    if (!response.ok) throw new Error(`Meta Archive returned HTTP ${response.status}.`);
    const result = await response.json() as { data?: Record<string, unknown>[]; paging?: { next?: string; cursors?: { after?: string } } };
    if (!Array.isArray(result.data)) throw new Error("Meta Archive returned an invalid page.");
    const text = (value: unknown) => Array.isArray(value) ? value.find(field => typeof field === "string") : undefined;
    const ads = result.data.flatMap(row => {
      if (typeof row.page_id !== "string" || !/^\d+$/.test(row.page_id) || typeof row.page_name !== "string" || !row.page_name.trim() ||
        (query.pageId && row.page_id !== query.pageId)) return [];
      const ad = normalizeAdLibraryItem({
        ad_archive_id: row.id, page_id: row.page_id, page_name: row.page_name, meta_archive_metadata: true,
        start_date: row.ad_delivery_start_time, end_date: row.ad_delivery_stop_time,
        is_active: query.activeStatus === "active" ? true : query.activeStatus === "inactive" ? false : undefined,
        publisher_platform: row.publisher_platforms,
        snapshot: { body: text(row.ad_creative_bodies), title: text(row.ad_creative_link_titles), link_description: text(row.ad_creative_link_descriptions) },
      }, { source: "meta_ad_library" });
      return ad ? [ad] : [];
    });
    return { ads, items: ads.map(ad => ad.raw), units: 1, usd: 0, nextCursor: result.paging?.next ? result.paging.cursors?.after : undefined };
  },
};
