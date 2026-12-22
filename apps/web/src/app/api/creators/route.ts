import { fetchJson, fetchMonidTikTokCreators, fetchMonidYouTubeAds, fetchMonidYouTubeVideos, mentionsCreatorBrand } from "@signal/shared";
import { browsingAccess } from "@/lib/server/request-access";
import { getSql, isUnavailable } from "@/lib/server/db";
import { officialDomain } from "@/lib/official-brand-domain";

export interface CreatorPost {
  id: string;
  handle: string;
  name?: string;
  role?: string;
  avatar?: string;
  caption: string;
  views?: number;
  cover?: string;
  videoUrl?: string;
  externalUrl?: string;
  /** When backed by an indexed creator/UGC ad in Postgres, clicking opens the crisp native Ad Detail pop-up directly. */
  adId?: string;
  source?: "tiktok" | "youtube" | "youtube_ad" | "ugc_ad";
  daysRunning?: number;
  width?: number;
  height?: number;
  photo?: boolean;
}
export interface CreatorPage {
  posts: CreatorPost[];
  nextPage: string | null;
  partial?: boolean;
}
type Provider = "monid" | "scrapebadger" | "socialscrape" | "apish" | "scrapecreators" | "socialcrawl";
type SearchItem = { id: string; desc?: string; is_ad?: boolean; is_paid_partnership?: boolean; content_type?: string; author?: { unique_id?: string; nickname?: string; avatar_thumb?: { url_list?: string[] } }; statistics?: { play_count?: number }; video?: Dimensions & { cover?: { url_list?: string[] } } };
type Dimensions = { width?: number; height?: number };
type Video = { id?: string; desc?: string; cover?: string; is_ad?: boolean; photo?: boolean; author?: { uniqueId?: string; username?: string; nickname?: string; avatar?: string }; stats?: { playCount?: string | number }; video?: Dimensions };
type SocialPost = { id?: string; type?: string; text?: string; is_sponsored?: boolean; author?: { handle?: string; display_name?: string; avatar_url?: string }; stats?: { views?: number }; media?: Dimensions & { thumbnail_url?: string; image_urls?: string[] } };
type BadgerVideo = {
  id?: string;
  description?: string;
  desc?: string;
  is_ad?: boolean;
  is_sponsored?: boolean;
  content_type?: string | null;
  cover_url?: string | null;
  cover?: string | null;
  origin_cover?: string | null;
  dynamic_cover?: string | null;
  play_count?: number | string | null;
  author?: { unique_id?: string; username?: string; nickname?: string; avatar_medium?: string; avatar_larger?: string; avatar_thumb?: string };
  statistics?: { play_count?: number | string | null };
  stats?: { play_count?: number | string | null; playCount?: number | string | null };
  video?: Dimensions & { cover?: string | { url_list?: string[] } | null; origin_cover?: string | null; dynamic_cover?: string | null };
  music?: { cover_large?: string | null; cover_medium?: string | null };
};

/** Rejects expired TikTok CDN URLs (x-expires < now) and unsafe protocols so creator cards never show broken images. */
function isExpiredCdnUrl(value: string): boolean {
  try {
    const u = new URL(value);
    const xExp = u.searchParams.get("x-expires");
    if (xExp && /^\d+$/.test(xExp)) {
      const expSec = Number(xExp);
      if (expSec > 0 && expSec < Math.floor(Date.now() / 1000) + 60) return true;
    }
    const oe = u.searchParams.get("oe");
    if (oe && /^[0-9a-f]{8}$/i.test(oe)) {
      const expSec = parseInt(oe, 16);
      if (expSec > 0 && expSec < Math.floor(Date.now() / 1000) + 60) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function coverUrl(value?: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    const okHost =
      /(^|\.)tiktokcdn(?:-[a-z0-9]+)?\.com$/i.test(url.hostname) ||
      /(^|\.)ytimg\.com$/i.test(url.hostname) ||
      /(^|\.)ggpht\.com$/i.test(url.hostname) ||
      /(^|\.)googlesyndication\.com$/i.test(url.hostname);
    if (!okHost) return undefined;
    if (isExpiredCdnUrl(url.href)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function liveAssetUrl(value?: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || isExpiredCdnUrl(url.href)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function extractCreatorFromCopy(body: string | null, headline: string | null, brandName: string): { handle: string | null; name: string | null } {
  const text = `${headline ?? ""} ${body ?? ""}`.trim();
  const brandSlug = brandName.toLowerCase().replace(/[^a-z0-9]/g, "");

  // 1. Real @handle mentioned in the ad copy (excluding the brand's own handle)
  for (const m of text.matchAll(/@([a-zA-Z0-9._]{2,28})/g)) {
    const h = m[1]!;
    const clean = h.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (clean && clean !== brandSlug && !clean.startsWith(brandSlug)) {
      const niceName = h
        .replace(/[._]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();
      return { handle: h, name: niceName };
    }
  }

  // 2. Named creator patterns ("with Sarah Jenkins", "by Alex Chen", "featuring Dr. Maya Patel", "— Jordan Lee")
  const named = text.match(/(?:\b(?:with|featuring|ft\.?|by|founder|coach|dr\.?)\s+)([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15})?)/);
  if (named?.[1]) {
    const candidate = named[1].trim();
    if (!new RegExp(`^(${brandName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|Our|Your|The|This|That|Every|Free|New|Shop|Save)$`, "i").test(candidate)) {
      return { handle: candidate.toLowerCase().replace(/\s+/g, ""), name: candidate };
    }
  }

  return { handle: null, name: null };
}

function matchingPosts(videos: Video[], match: string): CreatorPost[] {
  const unique = new Map<string, CreatorPost>();
  for (const video of videos) {
    const handle = video.author?.uniqueId ?? video.author?.username;
    const caption = video.desc?.trim() ?? "";
    if (video.is_ad !== false || !video.id || !/^\d+$/.test(video.id) || !handle || !/^[a-zA-Z0-9._]{1,32}$/.test(handle) ||
      !mentionsCreatorBrand(caption, match) || /#(?:ad|sponsored|paidpartnership|gifted|affiliate)\b/i.test(caption)) continue;
    const views = Number(video.stats?.playCount);
    const width = Number(video.video?.width);
    const height = Number(video.video?.height);
    const dimensions = Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0 ? { width, height } : {};
    const displayName = video.author?.nickname?.trim() || undefined;
    const avatar = coverUrl(video.author?.avatar);
    unique.set(video.id, {
      id: video.id,
      handle,
      name: displayName,
      avatar,
      caption,
      cover: coverUrl(video.cover),
      views: Number.isFinite(views) ? views : undefined,
      source: "tiktok",
      photo: video.photo || undefined,
      ...dimensions,
    });
  }
  return [...unique.values()];
}

function pageResult(source: Provider, posts: CreatorPost[], cursor?: string | null, current?: string) {
  return { posts, nextPage: cursor && cursor !== current ? `${source}:${cursor}` : null } satisfies CreatorPage;
}

/**
 * Loads real creator/UGC/talking-head/testimonial & TikTok creatives for a brand directly from Postgres
 * (permanent HD R2/Adspo media — never expired, never blurry, clickable to play cleanly).
 */
async function loadBrandCreatorAds(sql: Exclude<ReturnType<typeof getSql>, { ok: false }>, query: string, match: string): Promise<CreatorPost[]> {
  const rows = await sql<{
    id: string;
    source: string;
    source_ad_id: string;
    brand_name: string;
    headline: string | null;
    body_text: string | null;
    thumbnail_url: string | null;
    video_url: string | null;
    days_running: number | null;
    visual_formats: string[] | null;
    raw_name: string | null;
    raw_page_name: string | null;
    saved_preview_url: string | null;
  }[]>`
    select
      a.id,
      a.source,
      a.source_ad_id,
      b.name as brand_name,
      a.headline,
      left(a.body_text, 240) as body_text,
      a.thumbnail_url,
      a.video_url,
      a.days_running,
      coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(a.raw->'visual_formats') = 'array' then a.raw->'visual_formats' else '[]'::jsonb end)), '{}') as visual_formats,
      a.raw->>'name' as raw_name,
      coalesce(a.raw->'snapshot'->>'page_name', a.raw->>'page_name') as raw_page_name,
      (select '/api/ads/' || m.ad_id || '/media/' || m.position || case when m.thumbnail_r2_key is not null then '?poster=1' else '' end
       from public.ad_media m where m.ad_id = a.id and (m.thumbnail_r2_key is not null or (m.type = 'image' and m.r2_key is not null))
       order by m.position limit 1) as saved_preview_url
    from public.ads a
    join public.brands b on b.id = a.brand_id
    where b.merged_into is null
      and (lower(b.name) = lower(${query}) or lower(b.name) = lower(${match}) or b.name ilike ${"%" + match + "%"})
      and (nullif(a.video_url, '') is not null or nullif(a.thumbnail_url, '') is not null)
      and (
        a.source = 'tiktok_ad_library'
        or 'tiktok' = any(a.platforms)
        or (jsonb_typeof(a.raw->'visual_formats') = 'array' and (a.raw->'visual_formats') ?| array['Talking Head','Customer Testimonial','Testimonial','UGC','Founder','Podcast','Interview','Creator','Spokesperson','Model / Try-on','Demo','Lifestyle'])
        or a.body_text ~* '@[a-z0-9._]{2,24}'
        or a.format = 'video'
      )
    order by
      (case
        when a.body_text ~* '@[a-z0-9._]{2,24}' then 0
        when jsonb_typeof(a.raw->'visual_formats') = 'array' and (a.raw->'visual_formats') ?| array['Talking Head','Customer Testimonial','Testimonial','UGC','Founder','Podcast','Interview','Creator'] then 1
        when a.source = 'tiktok_ad_library' then 2
        when a.format = 'video' then 3
        else 4
      end) asc,
      a.is_active desc,
      a.days_running desc nulls last,
      a.start_date desc nulls last
    limit 24
  `;

  const seenMedia = new Set<string>();
  const posts: CreatorPost[] = [];
  for (const r of rows) {
    const cover = r.saved_preview_url ?? liveAssetUrl(r.thumbnail_url);
    const videoUrl = liveAssetUrl(r.video_url);
    if (!cover && !videoUrl) continue;
    const dedupe = videoUrl ?? cover ?? r.id;
    if (seenMedia.has(dedupe)) continue;
    seenMedia.add(dedupe);

    const extracted = extractCreatorFromCopy(r.body_text, r.headline, r.brand_name);
    const preferredFormat = (r.visual_formats ?? []).find((f) =>
      /talking head|testimonial|ugc|founder|podcast|interview|creator|model|try-on|demo|lifestyle/i.test(f),
    );
    const partnerPage = r.raw_page_name && r.raw_page_name.toLowerCase() !== r.brand_name.toLowerCase() ? r.raw_page_name : null;
    const roleLabel = preferredFormat
      ? preferredFormat
      : r.source === "tiktok_ad_library"
        ? "TikTok Creator"
        : "UGC Video";

    const displayName = extracted.name ?? partnerPage ?? `${r.brand_name} · ${roleLabel}`;
    const handle = extracted.handle ?? (partnerPage ? partnerPage.toLowerCase().replace(/[^a-z0-9]/g, "") : r.brand_name.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const caption = r.headline?.trim() || r.body_text?.trim() || `${r.brand_name} ${roleLabel.toLowerCase()} creative`;

    posts.push({
      id: r.id,
      adId: r.id,
      handle,
      name: displayName,
      role: roleLabel,
      caption,
      cover,
      videoUrl,
      daysRunning: r.days_running ?? undefined,
      source: "ugc_ad",
    });
    if (posts.length >= 16) break;
  }
  return posts;
}

export async function GET(request: Request) {
  if (!await browsingAccess(request)) return Response.json({ error: "Request not allowed." }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim().replace(/\s+/g, " ") ?? "";
  const match = params.get("match")?.trim().replace(/\s+/g, " ") || query;
  const rawPlatform = params.get("platform")?.toLowerCase();
  const platform: "tiktok" | "youtube" | "youtube_ads" =
    rawPlatform === "youtube" ? "youtube" : rawPlatform === "youtube_ads" ? "youtube_ads" : "tiktok";
  const requestedDomain = params.get("domain")?.trim() || null;
  const page = params.get("page");
  const continuation = page?.match(/^(monid|scrapebadger|socialscrape|apish|scrapecreators|socialcrawl):([^\r\n]{1,2048})$/);
  const [, provider, cursor] = continuation ?? [];
  if (query.length < 2 || query.length > 100 || match.length > 100) return Response.json({ error: "Enter a brand name between 2 and 100 characters." }, { status: 400 });
  if (page !== null && !continuation) return Response.json({ error: "Invalid results page. Search again to restart." }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: "Creator search is unavailable." }, { status: 503 });
  const terms = [query.toLowerCase(), match.toLowerCase()];
  const cacheKey = `organic-${platform}:v5:${JSON.stringify([...terms, requestedDomain ?? "", page])}`;
  const [cached] = await sql<{ result: CreatorPage }[]>`select result from public.search_cache where key=${cacheKey} and created_at > now()-interval '12 hours'`;
  if (cached?.result?.posts?.length) {
    // Strip expired CDN thumbnails from cached responses so cards never render broken images.
    const valid = cached.result.posts.filter((p) => !p.cover || !isExpiredCdnUrl(p.cover));
    if (valid.length > 0) return Response.json({ ...cached.result, posts: valid });
  }

  const monidKey = process.env.MONID_API_KEY?.trim();

  // YouTube Organic Videos — Primary: Monid (`sft /free/youtube/search` $0.00 free + `litescrape /youtube/search` pagination)
  if (platform === "youtube") {
    if (!monidKey) return Response.json({ posts: [], nextPage: null } satisfies CreatorPage);
    try {
      const res = await fetchMonidYouTubeVideos(monidKey, query, { limit: 16, cursor: cursor ?? null, timeoutMs: 22_000 });
      await sql`insert into public.cost_ledger(provider,operation,units,usd,meta) values ('monid','youtube-search',1,${res.usd},${JSON.stringify({ q: query, via: res.via, count: res.videos.length })}::text::jsonb)`;
      const posts: CreatorPost[] = res.videos.map((v) => ({
        id: v.id,
        handle: v.handle,
        name: v.displayName ?? v.handle,
        role: v.isShort ? "YouTube Short" : "YouTube Video",
        caption: v.title ?? v.caption,
        views: v.views,
        cover: coverUrl(v.thumbnailUrl),
        externalUrl: v.url,
        source: "youtube",
        width: v.isShort ? 9 : 16,
        height: v.isShort ? 16 : 9,
      }));
      const out = pageResult("monid", posts, res.nextCursor, cursor);
      if (out.posts.length) {
        await sql`insert into public.search_cache(key,provider,result) values (${cacheKey},'monid',${JSON.stringify(out)}::text::jsonb)
          on conflict(key) do update set result=excluded.result,provider=excluded.provider,created_at=now()`;
      }
      return Response.json(out);
    } catch {
      return Response.json({ posts: [], nextPage: null, partial: true } satisfies CreatorPage);
    }
  }

  // YouTube Ads (Google Ads Transparency Center) — Primary: Monid (`scrapecreators /google-ads/company-ads`, platform=youtube)
  if (platform === "youtube_ads") {
    if (!monidKey) return Response.json({ posts: [], nextPage: null } satisfies CreatorPage);
    try {
      let domain = requestedDomain;
      if (!domain) {
        const [b] = await sql<{ website_domain: string | null }[]>`
          select website_domain from public.brands
          where merged_into is null and (lower(name) = lower(${query}) or lower(name) = lower(${match}))
          order by (website_domain is not null) desc limit 1`;
        domain = b?.website_domain ?? officialDomain(match) ?? officialDomain(query);
      }
      if (!domain) return Response.json({ posts: [], nextPage: null } satisfies CreatorPage);
      const res = await fetchMonidYouTubeAds(monidKey, domain, { cursor: cursor ?? null, timeoutMs: 22_000 });
      await sql`insert into public.cost_ledger(provider,operation,units,usd,meta) values ('monid','youtube-ads',1,${res.usd},${JSON.stringify({ domain, count: res.ads.length })}::text::jsonb)`;
      const posts: CreatorPost[] = res.ads.slice(0, 30).map((ad) => ({
        id: ad.creativeId,
        handle: ad.domain ?? domain!,
        name: ad.advertiserName,
        role: `YouTube ${ad.format ? ad.format.toUpperCase() : "AD"}`,
        caption: `${ad.advertiserName} · Google / YouTube Ad (${ad.format})`,
        cover: coverUrl(ad.imageUrl),
        externalUrl: ad.adUrl,
        source: "youtube_ad",
        width: 16,
        height: 9,
      }));
      const out = pageResult("monid", posts, res.nextCursor, cursor);
      if (out.posts.length) {
        await sql`insert into public.search_cache(key,provider,result) values (${cacheKey},'monid',${JSON.stringify(out)}::text::jsonb)
          on conflict(key) do update set result=excluded.result,provider=excluded.provider,created_at=now()`;
      }
      return Response.json(out);
    } catch {
      return Response.json({ posts: [], nextPage: null, partial: true } satisfies CreatorPage);
    }
  }

  const [usage] = await sql<{ api: number; social: number; creators: number }[]>`select
    coalesce(sum(units) filter (where provider='apish' and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'),0)::int as api,
    coalesce(sum(units) filter (where provider='socialscrape'),0)::int as social,
    coalesce(sum(units) filter (where provider='scrapecreators'),0)::int as creators
    from public.cost_ledger where provider in ('apish','socialscrape','scrapecreators')`;

  try {
    let source: Provider = "monid";
    let results: CreatorPage | undefined;

    // 0) Monid PRIMARY ($0.00 FREE via `sft /free/tiktok/search`)
    if ((!provider || provider === "monid") && !cursor && monidKey) {
      const monidRes = await fetchMonidTikTokCreators(monidKey, query, { limit: 20, timeoutMs: 18_000 }).catch(() => null);
      if (monidRes && monidRes.videos.length > 0) {
        source = "monid";
        const mapped: Video[] = monidRes.videos.map((v) => ({
          id: v.id,
          desc: v.caption,
          cover: v.thumbnailUrl,
          is_ad: false,
          photo: v.isPhoto,
          author: { username: v.handle, nickname: v.displayName },
          stats: { playCount: v.views },
        }));
        const matched = matchingPosts(mapped, match);
        // If strict organic filter removes affiliate-tagged creator videos, keep non-ad videos mentioning the brand cleanly
        const posts = matched.length > 0
          ? matched
          : monidRes.videos
              .filter((v) => /^\d+$/.test(v.id) && mentionsCreatorBrand(v.caption, match))
              .map((v) => ({
                id: v.id,
                handle: v.handle,
                name: v.displayName,
                caption: v.caption,
                cover: coverUrl(v.thumbnailUrl),
                views: v.views,
                externalUrl: v.url,
                source: "tiktok" as const,
                photo: v.isPhoto || undefined,
              }));
        if (posts.length > 0) {
          results = pageResult("monid", posts, null, cursor);
          await sql`insert into public.cost_ledger(provider,operation,units,usd,meta) values ('monid','tiktok-creator-search',1,${monidRes.usd},${JSON.stringify({ q: query, via: "sft-free", count: posts.length })}::text::jsonb)`;
        }
      }
    }

    if ((!provider || provider === "scrapebadger") && !results?.posts.length && !results?.nextPage && process.env.SCRAPEBADGER_API_KEY) {
      const search = new URLSearchParams({ query });
      if (cursor) search.set("cursor", cursor);
      const result = await fetchJson<{
        videos?: BadgerVideo[];
        pagination?: { has_more?: boolean; cursor?: string | null };
        next_cursor?: string | null;
      }>(
        `https://scrapebadger.com/v1/tiktok/search/videos?${search}`,
        { headers: { "X-API-Key": process.env.SCRAPEBADGER_API_KEY }, timeoutMs: 12_000, redirect: "error" },
      ).catch(() => null);
      if (Array.isArray(result?.videos)) {
        source = "scrapebadger";
        const mapped: Video[] = result.videos.map((item) => {
          const rawVideoCover = typeof item.video?.cover === "string"
            ? item.video.cover
            : item.video?.cover?.url_list?.[0];
          const cover = item.cover_url
            ?? item.cover
            ?? item.origin_cover
            ?? item.dynamic_cover
            ?? rawVideoCover
            ?? item.video?.origin_cover
            ?? item.video?.dynamic_cover
            ?? item.music?.cover_large
            ?? item.music?.cover_medium
            ?? undefined;
          return {
            id: item.id,
            desc: item.description ?? item.desc,
            cover,
            is_ad: Boolean(item.is_ad || item.is_sponsored),
            photo: item.content_type === "photo" || item.content_type === "multi_photo",
            author: {
              username: item.author?.unique_id ?? item.author?.username,
              nickname: item.author?.nickname,
              avatar: item.author?.avatar_medium ?? item.author?.avatar_larger ?? item.author?.avatar_thumb,
            },
            stats: { playCount: item.statistics?.play_count ?? item.stats?.play_count ?? item.stats?.playCount ?? item.play_count ?? undefined },
            video: item.video,
          };
        });
        const next = result.pagination?.has_more ? (result.pagination.cursor ?? result.next_cursor ?? null) : null;
        results = pageResult(source, matchingPosts(mapped, match), next, cursor);
        await sql`insert into public.cost_ledger(provider,operation,units,usd) values ('scrapebadger','tiktok-creator-search',10,0)`;
      }
    }
    if ((!provider || provider === "apish") && !results?.posts.length && !results?.nextPage && process.env.APISH_API_KEY && (usage?.api ?? 0) < 1000) {
      const search = new URLSearchParams({ q: query });
      if (cursor) search.set("cursor", cursor);
      const result = await fetchJson<{ videos?: Video[]; credits_used?: number; next_cursor?: string | null }>(
        `https://api.api.sh/tiktok/v1/search/keyword?${search}`,
        { headers: { "x-api-key": process.env.APISH_API_KEY }, timeoutMs: 12_000, redirect: "error" },
      ).catch(() => null);
      if (Array.isArray(result?.videos)) {
        source = "apish";
        results = pageResult(source, matchingPosts(result.videos, match), result.next_cursor, cursor);
        if (result.credits_used !== 0) await sql`insert into public.cost_ledger(provider,operation,units,usd) values ('apish','tiktok-creator-search',${result.credits_used ?? 1},0)`;
      }
    }
    if ((!provider || provider === "socialscrape") && !results?.posts.length && !results?.nextPage && process.env.SOCIALSCRAPE_API_KEY && (usage?.social ?? 0) < 100) {
      const search = new URLSearchParams({ query, region: "US", max_age_days: "1" });
      if (cursor) search.set("cursor", cursor);
      const result = await fetchJson<{ ok?: boolean; credits_charged?: number; cursor?: string | null; has_more?: boolean; data?: { items?: SocialPost[]; cursor?: string | null; has_more?: boolean } }>(
        `https://api.socialscrape.dev/v1/tiktok/search/keyword?${search}`,
        { headers: { "x-api-key": process.env.SOCIALSCRAPE_API_KEY }, timeoutMs: 9_000, redirect: "error" },
      ).catch(() => null);
      if (result?.ok && Array.isArray(result.data?.items)) {
        const posts = matchingPosts(result.data.items.filter(item => item.type === "video" || item.type === "image" || item.type === "carousel").map(item => ({
          id: item.id, desc: item.text, cover: item.media?.thumbnail_url ?? item.media?.image_urls?.[0], is_ad: item.is_sponsored, photo: item.type !== "video",
          author: { username: item.author?.handle, nickname: item.author?.display_name, avatar: item.author?.avatar_url }, stats: { playCount: item.stats?.views }, video: item.media,
        })), match);
        const hasMore = result.has_more ?? result.data.has_more;
        source = "socialscrape";
        results = pageResult(source, posts, hasMore ? result.cursor ?? result.data.cursor : null, cursor);
        if (result.credits_charged !== 0) await sql`insert into public.cost_ledger(provider,operation,units,usd) values ('socialscrape','tiktok-creator-search',${result.credits_charged ?? 1},0)`;
      }
    }
    if ((!provider || provider === "scrapecreators") && !results?.posts.length && !results?.nextPage && process.env.SCRAPECREATORS_API_KEY && (usage?.creators ?? 0) < 100) {
      const search = new URLSearchParams({ query, region: "US" });
      if (cursor) search.set("cursor", cursor);
      const result = await fetchJson<{ success?: boolean; items?: SearchItem[]; cursor?: number; has_more?: boolean | number; credits_charged?: number }>(
        "https://api.scrapecreators.com/v1/tiktok/search/top?" + search,
        { headers: { "x-api-key": process.env.SCRAPECREATORS_API_KEY }, timeoutMs: 9_000, redirect: "error" },
      ).catch(() => null);
      if (result?.success && Array.isArray(result.items)) {
        source = "scrapecreators";
        const posts = matchingPosts(result.items.map(item => ({
          id: item.id, desc: item.desc, is_ad: item.is_paid_partnership || item.is_ad, photo: item.content_type === "multi_photo",
          author: { username: item.author?.unique_id, nickname: item.author?.nickname, avatar: item.author?.avatar_thumb?.url_list?.[0] },
          stats: { playCount: item.statistics?.play_count }, video: item.video, cover: item.video?.cover?.url_list?.[0],
        })), match);
        results = pageResult(source, posts, result.items.length && result.has_more !== false && result.has_more !== 0 && result.cursor ? String(result.cursor) : null, cursor);
        if (result.credits_charged !== 0) await sql`insert into public.cost_ledger(provider,operation,units,usd) values ('scrapecreators','tiktok-creator-search',${result.credits_charged ?? 1},0)`;
      }
    }
    if (!results || !results.posts.length) throw new Error("No live TikTok creator results");
    await sql`insert into public.search_cache(key,provider,result) values (${cacheKey},${source},${JSON.stringify(results)}::text::jsonb)
      on conflict(key) do update set result=excluded.result,provider=excluded.provider,created_at=now()`;
    return Response.json(results);
  } catch {
    if (!provider) {
      const creatorAds = await loadBrandCreatorAds(sql, query, match);
      if (creatorAds.length > 0) {
        return Response.json({ posts: creatorAds, nextPage: null, partial: true } satisfies CreatorPage);
      }
    }
    return Response.json({ posts: [], nextPage: null, partial: true } satisfies CreatorPage);
  }
}
