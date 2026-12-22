import type { Queryable } from "../db/client.ts";
import { normName } from "../discovery/brands-seed.ts";
import { HttpError, fetchJson } from "../retry.ts";
import type { NormalizedAd } from "../types.ts";
import { scrapeBadgerBalance } from "./scrapebadger.ts";
import { fetchMonidTikTokAdsPage } from "./monid.ts";

/**
 * TikTok ads from the public TikTok Ad Library (EU Commercial Content Library), via free-credit APIs:
 * ScrapeCreators first, SocialCrawl as the fallback. Keyword search also returns creators who merely
 * mention a brand, so only ads whose advertiser name matches the brand are kept.
 */

export const TIKTOK_SOURCE = "tiktok_ad_library";

interface TikTokItem {
  id: string;
  name?: string | null;
  title?: string | null;
  first_shown_date?: number | null;
  last_shown_date?: number | null;
  videos?: { video_url?: string | null; cover_img?: string | null }[] | null;
  image_urls?: string[] | null;
  subject?: string | null;
  url?: string | null;
  is_active?: boolean;
}

const day = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : null);

export function normalizeTikTokAd(it: TikTokItem): NormalizedAd | null {
  if (!it?.id) return null;
  const video = it.videos?.find((v) => v?.video_url) ?? null;
  const images = (it.image_urls ?? []).filter(Boolean);
  const last = it.last_shown_date ?? null;
  return {
    source: TIKTOK_SOURCE,
    sourceAdId: String(it.id),
    brand: null,
    platforms: ["tiktok"],
    format: video ? "video" : images.length > 1 ? "carousel" : images.length ? "image" : "unknown",
    bodyText: it.title?.trim() || null,
    headline: null,
    description: null,
    cta: null,
    landingUrl: null,
    landingDomain: null,
    countries: [],
    startDate: day(it.first_shown_date),
    endDate: day(last),
    // Shown within the last week = still running.
    isActive: it.is_active ?? (last ? Date.now() - last < 8 * 864e5 : true),
    collationId: null,
    variationsCount: 1,
    creativeHash: `tiktok:${it.id}`,
    media: video ? [{ type: "video", url: video.video_url!, previewUrl: video.cover_img ?? null }] : images.map((url) => ({ type: "image" as const, url })),
    raw: it,
  };
}

/** Does this TikTok advertiser name belong to the brand? */
export function tiktokAdvertiserMatches(advertiser: string | null | undefined, brand: string): boolean {
  // Accents off ("S.À R.L." → "sarl"), then letters and digits only.
  const flat = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const a = flat(normName(advertiser ?? ""));
  const b = flat(normName(brand));
  if (a.length < 2 || b.length < 2) return false;
  if (a === b) return true;
  if (b === "skechers" && a === "skechersdobrasilcalcadosltda") return true;
  // Official regional / store / legal-entity accounts only ("HOKA EU", "SKECHERS S.À R.L."), never fans like "crocsfan99".
  const SUFFIX =
    "(official|officiel|global|europe|international|eu|us|usa|uk|de|fr|it|es|nl|nordics|store|retail|shop|running|footwear|shoes|brand|group|holdings?|inc|ltd|llc|gmbh|sarl|sas|sa|srl|spa|bv|nv|ag|ab|oy|aps|plc|corp|co)";
  return new RegExp(`^(the)?${b.replace(/[^a-z0-9]/g, "")}${SUFFIX}{1,3}$`).test(a);
}

async function used(db: Queryable, provider: string): Promise<number> {
  const [r] = await db.query<{ n: string | number }>("select coalesce(sum(units), 0) as n from public.cost_ledger where provider = $1", [provider]);
  return Number(r?.n ?? 0);
}

async function log(db: Queryable, provider: string, units: number, meta: Record<string, unknown>, usd = 0) {
  await db.query("insert into public.cost_ledger (provider, operation, units, usd, meta) values ($1, 'tiktok-ads', $2, $3, $4::text::jsonb)", [provider, units, usd, JSON.stringify({ free_tier: usd === 0, ...meta })]);
}

export interface TikTokResult {
  ads: NormalizedAd[];
  provider: string | null;
  tried: string[];
}

interface AdyntelTikTokAd {
  aweme_id?: string | number | null;
  url?: string | null;
  thumbnail_url?: string | null;
  video_url?: string | null;
  posted_at?: number | null;
  desc?: string | null;
  is_ad?: boolean | null;
  shop_product_url?: string | null;
  region?: string | null;
}

function normalizeAdyntelTikTokAd(item: AdyntelTikTokAd, handle?: string | null): NormalizedAd | null {
  const id = item.aweme_id != null ? String(item.aweme_id).trim() : "";
  if (!id) return null;
  const postedMs = typeof item.posted_at === "number" && item.posted_at > 0
    ? (item.posted_at > 1e12 ? item.posted_at : item.posted_at * 1000)
    : null;
  const thumb = item.thumbnail_url?.trim() || null;
  const video = item.video_url?.trim() || null;
  const media = video
    ? [{ type: "video" as const, url: video, previewUrl: thumb }]
    : thumb
      ? [{ type: "image" as const, url: thumb, previewUrl: thumb }]
      : [];
  if (!media.length) return null;
  const region = item.region?.trim().toUpperCase();
  const landingUrl = item.shop_product_url?.trim() || item.url?.trim() || null;
  let landingDomain: string | null = null;
  if (landingUrl) {
    try { landingDomain = new URL(landingUrl).hostname.replace(/^www\./i, "").toLowerCase(); } catch { landingDomain = null; }
  }
  return {
    source: TIKTOK_SOURCE,
    sourceAdId: id,
    brand: null,
    platforms: ["tiktok"],
    format: video ? "video" : "image",
    bodyText: item.desc?.trim() || null,
    headline: handle ? `@${handle.replace(/^@/, "")}` : null,
    description: null,
    cta: null,
    landingUrl,
    landingDomain,
    countries: region && /^[A-Z]{2}$/.test(region) ? [region] : [],
    startDate: day(postedMs),
    endDate: null,
    isActive: item.is_ad !== false,
    collationId: null,
    variationsCount: 1,
    creativeHash: `tiktok:${id}`,
    media,
    raw: item,
  };
}

const MULTI_PART_TLDS = new Set(["co.uk", "org.uk", "ac.uk", "com.au", "net.au", "co.nz", "co.jp", "com.br", "com.mx", "co.kr", "co.in", "com.sg", "com.hk", "co.za"]);

function extractRootDomain(d: string | null | undefined): string | null {
  if (!d) return null;
  const host = d.trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0]?.toLowerCase().replace(/\.$/, "") ?? "";
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) return parts.slice(-3).join(".");
  return lastTwo;
}

/** Resume the public commercial library one page at a time using its opaque cursor. */
export async function fetchTikTokLibraryPage(
  db: Queryable,
  brand: string,
  cursor?: string | null,
  startedAt = Date.now(),
  pinned?: string,
  domain?: string | null,
): Promise<TikTokResult & { nextCursor?: string | null; available: boolean }> {
  const dateRange = { start_date: day(startedAt - 365 * 864e5)!, end_date: day(startedAt)! };
  const tried: string[] = [];

  // 0) Monid PRIMARY: TikTok Ad Library (`anyapi /tiktok.ad_library_search` $0.0008/call + `scrapecreators` fallback).
  const monidKey = process.env.MONID_API_KEY?.trim();
  if ((!pinned || pinned === "monid") && monidKey) {
    try {
      const res = await fetchMonidTikTokAdsPage(monidKey, brand, {
        cursor,
        matchAdvertiser: tiktokAdvertiserMatches,
        timeoutMs: 22_000,
      });
      await log(db, "monid", 1, { brand, route: res.route, ads: res.ads.length }, res.usd);
      if (res.ads.length || res.nextCursor || pinned === "monid") {
        return { ads: res.ads, provider: "monid", tried, available: true, nextCursor: res.nextCursor };
      }
      tried.push(`monid(${res.route}): 0 exact advertiser matches`);
    } catch (error) {
      tried.push(`monid: ${error instanceof HttpError ? `HTTP ${error.status}` : "request failed"}`);
    }
  }

  // 1) Adyntel TikTok: fast domain-matched brand ads (~2-3s per page of 10, supports continuation_token).
  const adyntelKey = process.env.ADYNTEL_API_KEY;
  const adyntelEmail = process.env.ADYNTEL_EMAIL;
  const cleanDomain = extractRootDomain(domain);
  if ((!pinned || pinned === "adyntel") && adyntelKey && adyntelEmail && cleanDomain && (await used(db, "adyntel")) < 50) {
    try {
      const res = await fetch("https://api.adyntel.com/tiktok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: adyntelKey,
          email: adyntelEmail,
          company_domain: cleanDomain,
          ...(cursor ? { continuation_token: cursor } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 204) {
        tried.push("adyntel: no tiktok ads");
      } else if (!res.ok) {
        throw new HttpError(res.status, `adyntel tiktok ${res.status}`);
      } else {
        const json = await res.json() as {
          handle?: string | null;
          brand_ads?: AdyntelTikTokAd[];
          continuation_tokens?: { brand_ads?: string | null } | null;
        };
        await log(db, "adyntel", 1, { brand, domain: cleanDomain });
        const ads = (json.brand_ads ?? [])
          .map((item) => normalizeAdyntelTikTokAd(item, json.handle))
          .filter((a): a is NormalizedAd => a !== null);
        const rawNext = json.continuation_tokens?.brand_ads?.trim() || null;
        const nextCursor = rawNext && rawNext !== cursor ? rawNext : null;
        if (ads.length || nextCursor || pinned === "adyntel") {
          return { ads, provider: "adyntel", tried, available: true, nextCursor };
        }
        tried.push("adyntel: 0 tiktok ads");
      }
    } catch (error) {
      tried.push(`adyntel: ${error instanceof HttpError ? `HTTP ${error.status}` : "request failed"}`);
    }
  }

  // 2) ScrapeBadger TikTok Ad Library search (~2-3s per page, 10 credits/page, filters to exact advertiser match).
  const badgerKey = process.env.SCRAPEBADGER_API_KEY;
  if ((!pinned || pinned === "scrapebadger") && badgerKey) {
    try {
      const balance = await scrapeBadgerBalance(badgerKey);
      if (balance >= 10) {
        const ads: NormalizedAd[] = [];
        let nextCursor: string | null = cursor ?? null;
        const maxScanPages = balance >= 20 && !cursor ? 2 : 1;
        for (let page = 0; page < maxScanPages; page++) {
          const params = new URLSearchParams({ query: brand });
          if (nextCursor) params.set("search_id", nextCursor);
          const res = await fetchJson<{
            ads?: TikTokItem[];
            pagination?: { has_more?: boolean; search_id?: string | null };
          }>(`https://scrapebadger.com/v1/tiktok/ads/search?${params}`, {
            headers: { "X-API-Key": badgerKey },
            timeoutMs: 10_000,
          });
          await log(db, "scrapebadger", 10, { brand, page: page + 1 });
          const matched = (res.ads ?? [])
            .filter((ad) => ad?.id && tiktokAdvertiserMatches(ad.name, brand))
            .map((ad) => normalizeTikTokAd(ad))
            .filter((a): a is NormalizedAd => a !== null);
          ads.push(...matched);
          const rawNext = res.pagination?.has_more && res.pagination.search_id ? res.pagination.search_id : null;
          nextCursor = rawNext && rawNext !== nextCursor ? rawNext : null;
          if (ads.length > 0 || !nextCursor) break;
        }
        if (ads.length || pinned === "scrapebadger") {
          return { ads, provider: "scrapebadger", tried, available: true, nextCursor };
        }
        tried.push("scrapebadger: 0 exact advertiser matches");
      } else {
        tried.push("scrapebadger: credits exhausted");
      }
    } catch (error) {
      tried.push(`scrapebadger: ${error instanceof HttpError ? `HTTP ${error.status}` : "request failed"}`);
    }
  }

  const socialKey = process.env.SOCIALSCRAPE_API_KEY;
  if ((!pinned || pinned === "socialscrape") && socialKey && (await used(db, "socialscrape")) < 100) {
    try {
      const params = new URLSearchParams({ advertiser_name: brand, ...dateRange, max_age_days: "1" });
      if (cursor) params.set("cursor", cursor);
      const response = await fetchJson<{
        ok?: boolean; credits_charged?: number; data?: { has_more?: boolean; cursor?: string; items?: {
          id: string; advertiser?: { name?: string }; url?: string; status?: string; started_at?: string; ended_at?: string; body?: string;
          media?: { video_url?: string; thumbnail_url?: string; image_urls?: string[] };
        }[] };
      }>(`https://api.socialscrape.dev/v1/tiktok/ad-library/search?${params}`, {
        headers: { "x-api-key": socialKey }, timeoutMs: 10_000, redirect: "error",
      });
      if (!response.ok || !Array.isArray(response.data?.items)) throw new Error("Invalid TikTok library page");
      await log(db, "socialscrape", response.credits_charged ?? 1, { brand });
      const ads = response.data.items.filter(ad => /^\d+$/.test(ad.id) && tiktokAdvertiserMatches(ad.advertiser?.name, brand)).map(ad => normalizeTikTokAd({
        id: ad.id, name: ad.advertiser?.name, url: ad.url, title: ad.body,
        first_shown_date: Date.parse(ad.started_at ?? "") || null, last_shown_date: Date.parse(ad.ended_at ?? "") || null,
        is_active: ad.status === "active" ? true : ad.status === "inactive" ? false : undefined,
        videos: ad.media?.video_url ? [{ video_url: ad.media.video_url, cover_img: ad.media.thumbnail_url }] : [],
        image_urls: ad.media?.image_urls,
      })!);
      const nextCursor = response.data.has_more ? response.data.cursor : undefined;
      if (nextCursor && nextCursor === cursor) throw new Error("TikTok repeated its continuation");
      if (ads.length || nextCursor || pinned) return { ads, provider: "socialscrape", tried, available: true, nextCursor };
    } catch (error) {
      tried.push(`socialscrape: ${error instanceof HttpError ? `HTTP ${error.status}` : "request failed"}`);
    }
  }
  const key = process.env.APISH_API_KEY;
  if ((!pinned || pinned === "apish") && key) {
    const [usage] = await db.query<{ n: number }>("select coalesce(sum(units),0)::int as n from public.cost_ledger where provider='apish' and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'");
    if ((usage?.n ?? 0) <= 998) {
      try {
        const params = new URLSearchParams({ q: brand, region: "all", type: "advertiser", ...dateRange });
        if (cursor) params.set("cursor", cursor);
        const result = await fetchJson<{ ads?: { id: string; advertiser?: string; first_shown?: string; last_shown?: string; url?: string; status?: string; videos?: { url?: string; cover?: string }[]; images?: string[] }[]; next_cursor?: string; credits_used?: number }>(
          `https://api.api.sh/tiktok/v1/ad-library/search?${params}`, { headers: { "x-api-key": key }, timeoutMs: 12_000, redirect: "error" });
        await log(db, "apish", result.credits_used ?? 2, { brand });
        if (!Array.isArray(result.ads)) throw new Error("Invalid TikTok library page");
        const ads = result.ads.filter(ad => /^\d+$/.test(ad.id) && tiktokAdvertiserMatches(ad.advertiser, brand)).map(ad => normalizeTikTokAd({
          id: ad.id, name: ad.advertiser, url: ad.url, first_shown_date: Date.parse(ad.first_shown ?? "") || null,
          is_active: ad.status === "active" ? true : ad.status === "inactive" ? false : undefined,
          last_shown_date: Date.parse(ad.last_shown ?? "") || null, videos: ad.videos?.map(video => ({ video_url: video.url, cover_img: video.cover })),
          image_urls: ad.images?.filter(url => typeof url === "string"),
        })!);
        if (result.next_cursor && result.next_cursor === cursor) throw new Error("TikTok repeated its continuation");
        return { ads, provider: "apish", tried, available: true, nextCursor: result.next_cursor };
      } catch (error) {
        tried.push(`apish: ${error instanceof HttpError ? `HTTP ${error.status}` : "request failed"}`);
      }
    }
  }
  // Supplier continuations are never interchangeable.
  if (cursor || pinned) return { ads: [], provider: null, tried, available: false };
  const fallback = await fetchTikTokAds(db, brand, { limit: 12 });
  return { ...fallback, tried: [...tried, ...fallback.tried], available: !!fallback.provider };
}

/** A brand's TikTok ads (up to `limit`), from the first free source that answers. */
export async function fetchTikTokAds(db: Queryable, brand: string, opts: { limit?: number; env?: Record<string, string | undefined> } = {}): Promise<TikTokResult> {
  const env = opts.env ?? process.env;
  const limit = opts.limit ?? 36;
  const tried: string[] = [];

  // 0) Monid PRIMARY: TikTok Ad Library (up to 3 paginated calls until `limit`).
  const monidKey = env.MONID_API_KEY?.trim();
  if (monidKey) {
    try {
      const out: NormalizedAd[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res = await fetchMonidTikTokAdsPage(monidKey, brand, {
          cursor,
          matchAdvertiser: tiktokAdvertiserMatches,
          timeoutMs: 22_000,
        });
        pages++;
        await log(db, "monid", 1, { brand, route: res.route, page: pages, ads: res.ads.length }, res.usd);
        let added = 0;
        for (const ad of res.ads) {
          if (!seen.has(ad.sourceAdId)) {
            seen.add(ad.sourceAdId);
            out.push(ad);
            added++;
          }
        }
        cursor = added > 0 && res.nextCursor && res.nextCursor !== cursor ? res.nextCursor : null;
      } while (cursor && out.length < limit && pages < 3);
      tried.push(`monid: ${out.length} ads`);
      if (out.length) return { ads: out.slice(0, limit), provider: "monid", tried };
    } catch (e) {
      tried.push(`monid: ${e instanceof HttpError ? `HTTP ${e.status}` : "error"}`);
    }
  } else tried.push("monid: not configured");

  // 1) ScrapeCreators: keyword search, 12 per page, filter to the brand's own advertiser account.
  const sc = env.SCRAPECREATORS_API_KEY;
  if (sc && (await used(db, "scrapecreators")) < 96) {
    try {
      const out: NormalizedAd[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const p = new URLSearchParams({ query: brand });
        if (cursor) p.set("cursor", cursor);
        const res = await fetchJson<{ ads?: TikTokItem[]; cursor?: string; has_more?: boolean; credits_charged?: number }>(`https://api.scrapecreators.com/v1/tiktok/ad-library/search?${p}`, {
          headers: { "x-api-key": sc },
          timeoutMs: 8_000,
        });
        pages++;
        await log(db, "scrapecreators", res.credits_charged ?? 1, { brand, page: pages });
        for (const it of res.ads ?? []) if (tiktokAdvertiserMatches(it.name, brand)) out.push(normalizeTikTokAd(it)!);
        cursor = res.has_more && res.cursor ? res.cursor : undefined;
      } while (cursor && out.length < limit && pages < 3);
      tried.push(`scrapecreators: ${out.length} ads`);
      if (out.length) return { ads: out.slice(0, limit), provider: "scrapecreators", tried };
    } catch (e) {
      tried.push(`scrapecreators: ${e instanceof HttpError ? `HTTP ${e.status}` : "error"}`);
    }
  } else tried.push("scrapecreators: not available");

  // 2) SocialCrawl: searches by advertiser name directly (5 credits per page of 12).
  const scr = env.SOCIALCRAWL_API_KEY;
  if (scr && (await used(db, "socialcrawl")) < 90) {
    try {
      const res = await fetchJson<{ data?: { items?: { post?: Record<string, unknown> }[] }; credits_used?: number }>(
        `https://www.socialcrawl.dev/v1/tiktok/adlibrary/search?${new URLSearchParams({ advertiser_name: brand })}`,
        { headers: { "x-api-key": scr }, timeoutMs: 8_000 },
      );
      await log(db, "socialcrawl", res.credits_used ?? 5, { brand });
      const ads = (res.data?.items ?? [])
        .map((x) => x.post ?? {})
        .filter((p) => tiktokAdvertiserMatches(((p.author as Record<string, unknown> | undefined)?.display_name as string) ?? null, brand))
        .map((p) => {
          const content = (p.content ?? {}) as { text?: string; media_urls?: string[]; thumbnail_url?: string };
          return normalizeTikTokAd({
            id: String(p.id),
            name: ((p.author as Record<string, unknown> | undefined)?.display_name as string) ?? null,
            title: content.text ?? null,
            first_shown_date: p.published_at ? Date.parse(String(p.published_at)) : null,
            videos: content.media_urls?.[0] ? [{ video_url: content.media_urls[0], cover_img: content.thumbnail_url ?? null }] : [],
          });
        })
        .filter((a): a is NormalizedAd => !!a);
      tried.push(`socialcrawl: ${ads.length} ads`);
      if (ads.length) return { ads: ads.slice(0, limit), provider: "socialcrawl", tried };
    } catch (e) {
      tried.push(`socialcrawl: ${e instanceof HttpError ? `HTTP ${e.status}` : "error"}`);
    }
  } else tried.push("socialcrawl: not available");

  return { ads: [], provider: null, tried };
}
