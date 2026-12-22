import { HttpError } from "../retry.ts";
import { normalizeAdLibraryItem } from "./normalize/adLibrary.ts";
import { arr, isObj, str } from "./normalize/util.ts";
import type { AdQuery, MetaAdsProvider, ProviderResult } from "./providers.ts";

type RecordData = Record<string, unknown>;
const object = (value: unknown): RecordData => isObj(value) ? value : {};
const rows = (value: unknown): RecordData[] => arr(value).filter(isObj);

function image(value: unknown) {
  const node = object(value);
  return { original_image_url: typeof value === "string" ? value : node.original_image_url ?? node.original_url ?? node.resized_url ?? node.url };
}

function video(value: unknown) {
  const node = object(value);
  return {
    video_hd_url: typeof value === "string" ? value : node.hd_url ?? node.video_hd_url ?? node.url,
    video_sd_url: node.sd_url ?? node.video_sd_url,
    video_preview_image_url: node.thumbnail_url ?? node.preview_image_url ?? node.preview_url ?? node.video_preview_image_url,
  };
}

function cards(value: unknown) {
  return rows(value).map(card => ({
    title: card.title, body: card.body, caption: card.caption, link_url: card.link_url ?? card.link,
    link_description: card.link_description, ...image(card.image), ...video(card.video),
  }));
}

function scrappaAd(ad: RecordData) {
  return {
    ...ad, start_date: ad.ad_delivery_start_time, end_date: ad.ad_delivery_stop_time,
    publisher_platform: ad.publisher_platforms,
    snapshot: {
      ...ad, body: ad.text, images: arr(ad.images).map(image), videos: arr(ad.videos).map(video), cards: cards(ad.cards),
    },
  };
}

function apiShAd(ad: RecordData) {
  const page = object(ad.page);
  return {
    ...ad, ad_archive_id: ad.id, page_id: page.id, page_name: page.name, is_active: ad.active,
    publisher_platform: ad.platforms,
    snapshot: {
      ...ad, page_profile_uri: page.url, page_profile_picture_url: page.picture, page_categories: page.categories,
      cta_text: object(ad.cta).text, display_format: ad.format,
      images: arr(ad.images).map(image), videos: arr(ad.videos).map(video), cards: cards(ad.cards),
    },
  };
}

function socialScrapeAd(ad: RecordData) {
  const advertiser = object(ad.advertiser);
  const media = object(ad.media);
  const extra = object(ad.extra);
  const advertiserExtra = object(advertiser.extra);
  return {
    ad_archive_id: ad.id, page_id: advertiser.page_id, page_name: advertiser.name,
    is_active: ad.status === "active" ? true : ad.status === "inactive" ? false : undefined,
    start_date: ad.started_at, end_date: ad.ended_at, publisher_platform: ad.publisher_platforms ?? extra.publisher_platforms,
    targeted_or_reached_countries: extra.targeted_or_reached_countries,
    snapshot: {
      ...ad, link_url: ad.landing_url, display_format: ad.format,
      page_profile_uri: advertiser.url, page_profile_picture_url: advertiserExtra.image_url, page_categories: advertiserExtra.categories,
      images: arr(media.image_urls).map(image), videos: (arr(media.video_urls).length ? arr(media.video_urls) : [media.video_url]).map(entry => ({ ...video(entry), video_preview_image_url: media.thumbnail_url })),
    },
  };
}

function taplineAd(ad: RecordData) {
  const page = object(ad.page), delivery = object(ad.delivery), creative = object(ad.creative), copy = object(ad.text);
  return {
    ad_archive_id: ad.ad_archive_id, page_id: page.page_id, page_name: page.name,
    is_active: delivery.is_active, start_date: delivery.start_at, end_date: delivery.end_at,
    publisher_platform: rows(delivery.publisher_platforms).map(platform => platform.code),
    targeted_or_reached_countries: delivery.targeted_or_reached_countries,
    collation_id: object(ad.collation).id, collation_count: object(ad.collation).count,
    snapshot: {
      ...copy, link_url: creative.link_url, page_profile_uri: page.url, page_profile_picture_url: page.profile_picture_url,
      page_categories: [page.category], cta_text: object(creative.cta_type).label,
      display_format: object(creative.display_format).code,
      images: arr(creative.images).map(image), videos: arr(creative.videos).map(video), cards: cards(creative.cards),
    },
  };
}

function adLibAd(ad: RecordData) {
  const advertiser = object(ad.advertiser), creative = rows(ad.creatives)[0] ?? {};
  const media = rows(ad.creatives).flatMap(entry => rows(entry.media));
  return {
    ad_archive_id: ad.platform_ad_id, page_id: advertiser.platform_advertiser_id, page_name: advertiser.name,
    is_active: ad.status === "active" ? true : ad.status === "inactive" ? false : undefined,
    start_date: ad.first_shown, end_date: ad.status === "inactive" ? ad.last_shown : undefined,
    publisher_platform: ad.placements, targeted_or_reached_countries: ad.countries,
    snapshot: {
      body: creative.text, title: creative.headline, link_url: creative.landing_url, cta_text: creative.cta, display_format: creative.type,
      images: media.filter(entry => entry.kind === "image").map(image), videos: media.filter(entry => entry.kind === "video").map(video),
    },
  };
}

type Endpoint = {
  provider: Pick<MetaAdsProvider, "id" | "label" | "envKey" | "free" | "pageCost">;
  url(q: AdQuery, country: string): URL;
  page(result: RecordData): { ads: unknown; cursor?: unknown; units?: unknown };
  map(ad: RecordData, query: AdQuery): RecordData;
  authHeader?: string;
  creditHeader?: string;
};

function endpoint({ provider, url, page, map, authHeader = "x-api-key", creditHeader }: Endpoint): MetaAdsProvider {
  return {
    ...provider, paginated: true, emptyFallback: true,
    async fetchAds(key, query): Promise<ProviderResult> {
      if (!query.pageId && !query.q?.trim()) throw new Error(`${provider.label} requires an advertiser or keyword.`);
      const address = url(query, query.country ?? "ALL");
      if (query.cursor) address.searchParams.set("cursor", query.cursor);
      const timeoutMs = Math.min(15_000, (query.deadline ?? Infinity) - Date.now());
      if (timeoutMs < 250) throw new Error(`${provider.label} request budget timeout.`);
      const response = await fetch(address.toString(), { headers: { [authHeader]: key }, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
      if (!response.ok) throw new HttpError(response.status, `${provider.label} returned HTTP ${response.status}.`);
      const result = page(object(await response.json()));
      if (!Array.isArray(result.ads)) throw new HttpError(502, `${provider.label} did not return a valid ad page.`);
      const items = rows(result.ads).map(ad => map(ad, query));
      const ads = items.flatMap(item => {
        const resolvedPageId = str(item.page_id) ?? query.pageId ?? "";
        const resolvedPageName = str(item.page_name) ?? query.brandName ?? "";
        if (!/^\d+$/.test(resolvedPageId) || !resolvedPageName || (query.pageId && resolvedPageId !== query.pageId)) return [];
        const hydrated: RecordData = {
          ...item,
          page_id: resolvedPageId,
          page_name: resolvedPageName,
          snapshot: isObj(item.snapshot) ? { ...item.snapshot, page_name: str(item.snapshot.page_name) ?? resolvedPageName } : item.snapshot,
        };
        if (query.activeStatus && query.activeStatus !== "all" && hydrated.is_active !== (query.activeStatus === "active")) return [];
        const ad = normalizeAdLibraryItem(hydrated, { source: "meta_ad_library" });
        if (!ad || (query.mediaType && query.mediaType !== "all" && !ad.media.some(media => media.type === query.mediaType))) return [];
        return [ad];
      });
      const cursor = str(result.cursor);
      const header = creditHeader ? response.headers.get(creditHeader) : null;
      const billed: unknown = header === null ? result.units : Number(header);
      const units = typeof billed === "number" && Number.isSafeInteger(billed) && billed >= 0 ? billed : provider.pageCost ?? 1;
      return { items: ads.map(ad => ad.raw), ads, units, usd: 0, nextCursor: cursor && cursor !== query.cursor ? cursor : null };
    },
  };
}

function searchUrl(base: string, query: AdQuery, keyword: string, country: string, pageId = "page_id") {
  const url = new URL(base);
  url.searchParams.set(query.pageId ? pageId : keyword, query.pageId ?? query.q!.trim());
  if (country !== "ALL") url.searchParams.set("country", country);
  return url;
}

export const foreplayProvider: MetaAdsProvider = {
  ...endpoint({
    provider: { id: "foreplay", label: "Foreplay", envKey: "FOREPLAY_API_KEY", free: { units: 10_000, period: "month" }, pageCost: 10 },
    authHeader: "Authorization",
    creditHeader: "X-Credit-Cost",
    url(query, country) {
      if (!query.pageId || country !== "ALL") throw new Error("Foreplay requires an advertiser page and worldwide coverage.");
      const url = new URL("https://public.api.foreplay.co/api/brand/getAdsByPageId");
      url.searchParams.set("page_id", query.pageId);
      url.searchParams.set("limit", String(Math.max(1, Math.min(query.limit, 100))));
      if (query.cursor) url.searchParams.set("cursor", query.cursor);
      if (query.activeStatus && query.activeStatus !== "all") url.searchParams.set("live", String(query.activeStatus === "active"));
      return url;
    },
    page(result) {
      return { ads: result.data, cursor: object(result.metadata).cursor, units: arr(result.data).length };
    },
    map(ad, query) {
      return {
        ad_archive_id: ad.ad_id, page_id: query.pageId, page_name: query.brandName || ad.name, is_active: ad.live,
        start_date: ad.started_running, publisher_platform: ad.publisher_platform,
        snapshot: {
          body: ad.description, title: ad.headline, cta_text: ad.cta_title, link_url: ad.link_url,
          display_format: ad.display_format, page_profile_picture_url: ad.avatar,
          images: ad.image || (!ad.video && ad.thumbnail) ? [image(ad.image || ad.thumbnail)] : [],
          videos: ad.video ? [video({ url: ad.video, thumbnail_url: ad.thumbnail })] : [], cards: cards(ad.cards),
        },
      };
    },
  }),
  supports: q => !!q.pageId && (q.country ?? "ALL") === "ALL",
  keywords: false,
  emptyFallback: true,
  creditBalance: foreplayBalance,
};

/** The authenticated usage endpoint is credit-free. Never return its account details. */
export async function foreplayBalance(key: string): Promise<number> {
  const response = await fetch("https://public.api.foreplay.co/api/usage", { headers: { Authorization: key.trim() }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new HttpError(response.status, "Foreplay usage lookup failed.");
  const header = response.headers.get("X-Credits-Remaining");
  if (header && /^\d+$/.test(header) && Number.isSafeInteger(Number(header))) return Number(header);
  const { data } = object(await response.json());
  const balance = object(Array.isArray(data) ? data[0] : data).remaining_credits;
  if (typeof balance !== "number" || !Number.isSafeInteger(balance) || balance < 0) throw new Error("Foreplay returned an unreadable credit balance.");
  return balance;
}

export const additionalMetaProviders = [
  endpoint({
    provider: { id: "scrappa", label: "Scrappa", envKey: "SCRAPPA_API_KEY", free: { units: 500, period: "month" } },
    url(query, country) {
      const url = searchUrl("https://scrappa.co/api/facebook-ad-library/search", query, "query", country);
      url.searchParams.set("ad_type", "ALL");
      url.searchParams.set("active_status", (query.activeStatus ?? "all").toUpperCase());
      if (query.mediaType) url.searchParams.set("media_type", query.mediaType.toUpperCase());
      return url;
    },
    page: result => ({ ads: result.ads, cursor: object(result.pagination).has_more === false ? null : object(result.pagination).next_cursor }),
    map: scrappaAd,
  }),
  endpoint({
    provider: { id: "apish", label: "API.SH", envKey: "APISH_API_KEY", free: { units: 1000, period: "month" } },
    url(query, country) {
      const path = query.pageId ? "company/ads" : "search/ads";
      const url = searchUrl(`https://api.api.sh/facebook/v1/adLibrary/${path}`, query, "q", country);
      url.searchParams.set("status", query.activeStatus ?? "all");
      url.searchParams.set("limit", String(Math.max(1, Math.min(50, query.limit))));
      if (query.mediaType) url.searchParams.set("media_type", query.mediaType);
      return url;
    },
    page: result => ({ ads: result.ads, cursor: result.next_cursor, units: result.credits_used }),
    map: apiShAd,
  }),
  endpoint({
    provider: { id: "socialscrape", label: "SocialScrape", envKey: "SOCIALSCRAPE_API_KEY", free: { units: 100, period: "lifetime" } },
    url(query, country) {
      const path = query.pageId ? "company/ads" : "search";
      const url = searchUrl(`https://api.socialscrape.dev/v1/facebook/ad-library/${path}`, query, "query", "ALL", "id");
      url.searchParams.set("region", country);
      url.searchParams.set("status", query.activeStatus ?? "all");
      if (query.mediaType) url.searchParams.set("media_type", query.mediaType);
      return url;
    },
    page(result) {
      const data = object(result.data);
      return { ads: result.ok === true ? data.items : undefined, cursor: data.has_more === false ? null : data.cursor, units: result.credits_charged };
    },
    map: socialScrapeAd,
  }),
  endpoint({
    provider: { id: "tapline", label: "Tapline", envKey: "TAPLINE_API_KEY", free: { units: 100, period: "lifetime" }, pageCost: 3 },
    url(query, country) {
      const url = searchUrl("https://api.tapline.sh/v1/facebook/ad-library/ads", query, "query", country);
      url.searchParams.set("status", query.activeStatus ?? "all");
      if (query.mediaType) url.searchParams.set("media_type", query.mediaType);
      return url;
    },
    page: result => ({ ads: result.ads, cursor: object(result.pagination).has_more === false ? null : object(result.pagination).next_cursor }),
    map: taplineAd,
  }),
  endpoint({
    // Billing pages disagree about refill terms. Count only the smaller advertised sign-up grant.
    provider: { id: "adlib", label: "AdLib", envKey: "ADLIB_API_KEY", free: { units: 1000, period: "lifetime" }, pageCost: 5 },
    creditHeader: "X-Billing-Credits",
    url(query, country) {
      const url = searchUrl("https://api.adlibapi.com/v1/search", query, "q", country, "advertiser");
      if (query.pageId) url.searchParams.set("advertiser", `meta:${query.pageId}`);
      url.searchParams.set("platform", "meta");
      url.searchParams.set("source", "live");
      url.searchParams.set("status", query.activeStatus ?? "all");
      if (query.mediaType && query.mediaType !== "all") url.searchParams.set("format", query.mediaType);
      return url;
    },
    page: result => ({ ads: result.data, cursor: result.next_cursor }),
    map: adLibAd,
  }),
  foreplayProvider,
];
