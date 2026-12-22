import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { AD_STYLES, classifyAdStyles } from "@/lib/ad-styles";
import { type FeedAd, getFeed, LOGO_SQL } from "./ads";
import { query, type Result } from "./db";

export interface StylePreview {
  id: string;
  thumbnailUrl: string | null;
  videoUrl: string | null;
  isVideo: boolean;
}

export interface StyleCount {
  id: string;
  label: string;
  description: string;
  count: number;
  share: number;
  brands: { id: string; name: string; count: number }[];
  /** Exact matched creative media belonging to THIS visual format (never random). */
  previews: StylePreview[];
}

export interface IdeaHook {
  text: string;
  brandId: string;
  brandName: string;
  days: number;
  adId: string;
  isVideo: boolean;
  styles: string[];
}

export interface OfferTag {
  label: string;
  count: number;
}

export interface LandingFocus {
  path: string;
  count: number;
}

export type TrackingWindow = "24h" | "7d" | "14d" | "30d";

export interface LatestCreative {
  id: string;
  thumbnailUrl: string | null;
  videoUrl: string | null;
  isVideo: boolean;
}

export interface WindowMetric {
  days: 1 | 7 | 14 | 30;
  activeStart: number;
  activeNow: number;
  activeDelta: number;
  activeDeltaPct: number | null;
  velocityNew: number;
  velocityPrev: number;
  velocityDeltaPct: number | null;
  activeSeries: number[];
  velocitySeries: number[];
}

export type BrandMomentum = "scaling" | "testing" | "steady" | "diving" | "quiet";

/** One competitor's strategic intelligence: velocity, creative mix, dominant ad styles, hooks, offers, and landing pages. */
export interface CompetitorMove {
  id: string;
  name: string;
  domain: string | null;
  logo_url: string | null;
  logo_small: string | null;
  category: string | null;
  tracked_at: string | null;
  page_likes: number | null;
  verified: boolean;
  total_ads: number;
  live: number;
  new7: number;
  new30: number;
  stopped7: number;
  scaling: number;
  video_share: number;
  top_cta: string | null;
  last_launch: string | null;
  longest_live: number | null;
  /** New creatives per week, oldest first; the last bucket is the 7 days up to and including today. */
  spark: number[];
  synced_at: string | null;
  /** Live creatives by format. */
  mix: { video: number; image: number; carousel: number; dynamic: number };
  /** Exact real-time window metrics & daily sparklines computed directly from public.ads. */
  windows: Record<TrackingWindow, WindowMetric>;
  /** Up to 4 newest visual creatives with live media URLs. */
  latestCreatives: LatestCreative[];
  /** Most common visual ad styles this brand runs. */
  styleMix: StyleCount[];
  /** Recurring creative hooks & opening lines. */
  topHooks: IdeaHook[];
  /** Offer mechanics detected across their ads. */
  offers: OfferTag[];
  /** Top landing page paths / funnels they drive traffic to. */
  topLandings: LandingFocus[];
  /** Auto-synthesized executive strategic summary. */
  executiveSummary: string;
  /** Real momentum classification for the 7D window. */
  momentum: BrandMomentum;
  /** Data-backed explanation of WHY this brand is scaling, testing, steady, or diving. */
  whyMoving: string;
}

export interface WatchData {
  generatedAt: number;
  moves: CompetitorMove[];
  /** New creatives from tracked brands in the last 14 days, grouped per brand. */
  launches: Record<string, FeedAd[]>;
  /** Top active/recent creatives per tracked brand (up to 36 each) for comprehensive Brand Dossiers. */
  brandAds: Record<string, FeedAd[]>;
  /** Creatives from tracked brands grouped by canonical visual style ID for the Ad Style Playbook. */
  styleAds: Record<string, FeedAd[]>;
  /** Proven creatives (live 30+ days) from tracked brands. */
  winners: FeedAd[];
  /** Most common ad styles across all tracked brands. */
  overviewStyleMix: StyleCount[];
  /** Top hooks & creative ideas across all tracked brands. */
  overviewHooks: IdeaHook[];
  /** Most common promotional offers across all tracked brands. */
  overviewOffers: OfferTag[];
  totals: { tracked: number; new7: number; stopped7: number; scaling: number; live: number };
}

const OFFER_RULES: { label: string; re: RegExp }[] = [
  { label: "% Off / Discount", re: /\b(\d{1,2}%\s*off|save\s+\$?\d+|discount|promo code|use code)\b/i },
  { label: "Bundle & Save", re: /\b(bundle|kit|pack of|starter set|duo|trio|set of)\b/i },
  { label: "Free Shipping", re: /\b(free shipping|free delivery|ships free)\b/i },
  { label: "Free Gift / Bonus", re: /\b(free gift|bonus gift|buy \d+ get|bogo|complimentary)\b/i },
  { label: "Money-Back Guarantee", re: /\b(\d+-day (?:trial|guarantee)|money[- ]back|risk[- ]free|free returns)\b/i },
  { label: "Limited Drop / Scarcity", re: /\b(limited (?:edition|time|stock)|back in stock|selling fast|almost gone|drop)\b/i },
  { label: "Subscribe & Save", re: /\b(subscribe|subscription|auto-deliver|monthly)\b/i },
];

function extractHook(headline: string | null, body: string | null): string | null {
  const cleanLine = (raw: string | null) => {
    if (!raw) return "";
    const first = raw
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[\r\n]+/g, " · ")
      .replace(/\s+/g, " ")
      .trim();
    if (!first) return "";
    const sentence = first.split(/(?<=[.!?])\s+/)[0] ?? first;
    return sentence.length > 118 ? `${sentence.slice(0, 115).trimEnd()}…` : sentence;
  };
  const h = cleanLine(headline);
  const b = cleanLine(body);
  if (h.length >= 16 && !/^shop now|learn more|order now$/i.test(h)) return h;
  if (b.length >= 16) return b;
  return h.length >= 8 ? h : b.length >= 8 ? b : null;
}

function landingPath(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith("http") ? url : `https://${url}`);
    const p = u.pathname.replace(/\/+$/, "") || "/";
    if (p.length > 52) return `${p.slice(0, 49)}…`;
    return p;
  } catch {
    return null;
  }
}

function buildStyleMix(
  entries: { brandId: string; brandName: string; styles: string[]; preview?: StylePreview | null }[],
): StyleCount[] {
  const totalAds = Math.max(1, entries.length);
  const counts = new Map<
    string,
    {
      count: number;
      byBrand: Map<string, { id: string; name: string; count: number }>;
      previews: StylePreview[];
      seenMedia: Set<string>;
    }
  >();
  for (const e of entries) {
    for (const sid of e.styles) {
      let bucket = counts.get(sid);
      if (!bucket) {
        bucket = { count: 0, byBrand: new Map(), previews: [], seenMedia: new Set() };
        counts.set(sid, bucket);
      }
      bucket.count += 1;
      const bEntry = bucket.byBrand.get(e.brandId) ?? { id: e.brandId, name: e.brandName, count: 0 };
      bEntry.count += 1;
      bucket.byBrand.set(e.brandId, bEntry);
      if (e.preview && bucket.previews.length < 3) {
        const key = e.preview.thumbnailUrl ?? e.preview.videoUrl ?? e.preview.id;
        if (!bucket.seenMedia.has(key)) {
          bucket.seenMedia.add(key);
          bucket.previews.push(e.preview);
        }
      }
    }
  }
  const out: StyleCount[] = [];
  for (const def of AD_STYLES) {
    const b = counts.get(def.id);
    if (!b || b.count === 0) continue;
    out.push({
      id: def.id,
      label: def.label,
      description: def.description,
      count: b.count,
      share: Math.min(100, Math.round((b.count / totalAds) * 100)),
      brands: [...b.byBrand.values()].sort((a, z) => z.count - a.count),
      previews: b.previews,
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

function synthesizeBrandSummary(
  m: Pick<CompetitorMove, "name" | "live" | "new7" | "new30" | "scaling" | "stopped7" | "video_share" | "top_cta">,
  styles: StyleCount[],
  offers: OfferTag[],
): string {
  const pace =
    m.new7 >= 10
      ? `aggressively testing (${m.new7} new creatives this week)`
      : m.new7 > 0
        ? `actively testing (${m.new7} new ads this week, ${m.new30} in 30d)`
        : m.new30 > 0
          ? `running steadily (${m.new30} launches in the last 30 days)`
          : `holding a steady evergreen rotation (${m.live} live ads)`;
  const formatLead =
    m.video_share >= 65
      ? `heavily video-first (${m.video_share}% video)`
      : m.video_share <= 35 && m.live > 0
        ? `leaning static/carousel (${100 - m.video_share}% non-video)`
        : `balancing video and static formats (${m.video_share}% video)`;
  const topStyles = styles.slice(0, 2).map((s) => s.label).join(" and ");
  const stylePart = topStyles ? `, anchored around ${topStyles} creatives` : "";
  const offerPart = offers[0] ? ` with ${offers[0].label.toLowerCase()} offers` : "";
  const scalePart = m.scaling > 0 ? ` Currently scaling ${m.scaling} multi-variation winner${m.scaling === 1 ? "" : "s"}.` : "";
  return `${m.name} is ${pace}, ${formatLead}${stylePart}${offerPart}.${scalePart}`;
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous > 0) return Math.round(((current - previous) / previous) * 100);
  if (current === 0) return 0;
  return null;
}

function classifyMomentum(
  liveNow: number,
  w7: WindowMetric,
  stopped7: number,
  scaling: number,
  videoShare: number,
  topStyle: string | null,
): { momentum: BrandMomentum; whyMoving: string } {
  if (liveNow === 0) {
    return {
      momentum: "quiet",
      whyMoving: stopped7 > 0 ? `Paused all ads (${stopped7} turned off in 7d)` : "No active ads running right now",
    };
  }
  const dropRatio = w7.activeStart > 0 ? w7.activeDelta / w7.activeStart : 0;
  if (w7.activeDelta <= -3 || (dropRatio <= -0.15 && stopped7 > 0)) {
    const parts = [`${w7.activeDelta} active ads (${w7.activeDeltaPct ?? Math.round(dropRatio * 100)}%)`];
    if (stopped7 > 0) parts.push(`${stopped7} switched off`);
    if (w7.velocityNew === 0) parts.push("0 new launches in 7d");
    else parts.push(`only +${w7.velocityNew} new`);
    return { momentum: "diving", whyMoving: `Pulling back: ${parts.join(" · ")}` };
  }
  if (w7.activeDelta >= 5 || (w7.velocityNew >= 8 && w7.activeDelta >= 0) || scaling >= 4) {
    const parts = [w7.activeDelta > 0 ? `+${w7.activeDelta} active ads` : `${liveNow} active`];
    if (w7.velocityNew > 0) parts.push(`+${w7.velocityNew} launched in 7d`);
    if (scaling > 0) parts.push(`${scaling} scaling winners`);
    if (topStyle) parts.push(`${topStyle} lead`);
    return { momentum: "scaling", whyMoving: `Scaling up: ${parts.join(" · ")}` };
  }
  if (w7.velocityNew > 0) {
    const fmt = videoShare >= 60 ? `${videoShare}% video` : videoShare <= 30 ? `${100 - videoShare}% static` : `${videoShare}% video`;
    return {
      momentum: "testing",
      whyMoving: `Testing +${w7.velocityNew} new creative${w7.velocityNew === 1 ? "" : "s"} in 7d (${fmt}${topStyle ? ` · ${topStyle}` : ""})`,
    };
  }
  return {
    momentum: "steady",
    whyMoving: `Steady evergreen rotation (${liveNow} live${topStyle ? ` · ${topStyle}` : ""})`,
  };
}

export async function getWatchData(): Promise<Result<WatchData>> {
  "use cache: remote";
  cacheTag("ad-library");
  cacheLife({ stale: 60, revalidate: 120, expire: 900 });
  return query(async (sql) => {
    const movesP = sql<
      (Omit<
        CompetitorMove,
        "styleMix" | "topHooks" | "offers" | "topLandings" | "executiveSummary" | "windows" | "latestCreatives" | "total_ads" | "verified" | "momentum" | "whyMoving"
      > & { is_curated: boolean; quality: string | null })[]
    >`
      select b.id,b.name,coalesce(nullif(b.website_domain, ''), m.domain) as domain,
        ${sql.unsafe(LOGO_SQL)} as logo_url,b.logo_url as logo_small,b.category,b.ads_synced_at::text as synced_at,
        coalesce(b.tracked_at, b.first_seen_at)::text as tracked_at,
        b.page_likes, b.is_curated, b.quality,
        coalesce(m.active_ads,0) as live,coalesce(m.new_7d,0) as new7,coalesce(m.new_30d,0) as new30,
        coalesce(m.stopped_7d,0) as stopped7,coalesce(m.scaling,0) as scaling,coalesce(m.video_share,0) as video_share,
        m.top_cta,m.last_launch::text as last_launch,m.longest_live as longest_live,
        coalesce(m.spark,array[0,0,0,0,0,0,0,0]) as spark,
        json_build_object('video',coalesce(m.videos,0),'image',coalesce(m.images,0),
          'carousel',coalesce(m.carousels,0),'dynamic',coalesce(m.dynamic,0)) as mix
      from public.brands b left join atria_performance_cache.brand_directory_metrics m on m.brand_id=b.id
      where b.status='tracked' and b.merged_into is null
      order by coalesce(b.tracked_at, b.first_seen_at) desc, coalesce(m.active_ads,0) desc`;

    const dailyMetricsP = sql<{
      brand_id: string;
      total_ads: number;
      live_now: number;
      videos_all: number;
      images_all: number;
      carousels_all: number;
      dynamic_all: number;
      active_1d_ago: number;
      active_7d_ago: number;
      active_14d_ago: number;
      active_30d_ago: number;
      new_1d: number;
      prev_1d: number;
      new_7d: number;
      prev_7d: number;
      new_14d: number;
      prev_14d: number;
      new_30d: number;
      prev_30d: number;
      stopped_7d: number;
      daily_active: number[];
      daily_new: number[];
    }[]>`
      with tracked as (
        select id from public.brands where status = 'tracked' and merged_into is null
      ),
      creatives as (
        select
          a.brand_id,
          coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id) as grp,
          coalesce(min(a.start_date), min((a.first_seen_at at time zone 'UTC')::date)) as launch_date,
          bool_or(a.is_active) as still_active,
          bool_or(a.format = 'video' or nullif(a.video_url, '') is not null) as is_video,
          bool_or(a.format = 'carousel') as is_carousel,
          bool_or(a.format = 'dco') as is_dynamic,
          case
            when bool_or(a.is_active) then current_date
            else coalesce(max(a.end_date), max((a.last_seen_at at time zone 'UTC')::date), min(a.start_date), current_date)
          end as stop_date
        from public.ads a
        join tracked t on t.id = a.brand_id
        where a.source in ('meta_ad_library', 'tiktok_ad_library')
        group by 1, 2
      ),
      days as (
        select generate_series(current_date - 29, current_date, interval '1 day')::date as d
      ),
      daily as (
        select
          t.id as brand_id,
          d.d,
          count(c.grp) filter (
            where c.launch_date <= d.d
              and ((d.d = current_date and c.still_active) or (d.d < current_date and (c.still_active or c.stop_date >= d.d)))
          )::int as active_on_day,
          count(c.grp) filter (where c.launch_date = d.d)::int as new_on_day
        from tracked t
        cross join days d
        left join creatives c on c.brand_id = t.id
        group by t.id, d.d
      ),
      agg_daily as (
        select
          brand_id,
          array_agg(active_on_day order by d asc) as daily_active,
          array_agg(new_on_day order by d asc) as daily_new
        from daily
        group by brand_id
      ),
      agg_totals as (
        select
          t.id as brand_id,
          count(c.grp)::int as total_ads,
          count(c.grp) filter (where c.still_active)::int as live_now,
          count(c.grp) filter (where c.is_video)::int as videos_all,
          count(c.grp) filter (where not c.is_video and not c.is_carousel and not c.is_dynamic)::int as images_all,
          count(c.grp) filter (where not c.is_video and c.is_carousel)::int as carousels_all,
          count(c.grp) filter (where not c.is_video and not c.is_carousel and c.is_dynamic)::int as dynamic_all,
          count(c.grp) filter (where c.launch_date <= current_date - 1 and (c.still_active or c.stop_date >= current_date - 1))::int as active_1d_ago,
          count(c.grp) filter (where c.launch_date <= current_date - 7 and (c.still_active or c.stop_date >= current_date - 7))::int as active_7d_ago,
          count(c.grp) filter (where c.launch_date <= current_date - 14 and (c.still_active or c.stop_date >= current_date - 14))::int as active_14d_ago,
          count(c.grp) filter (where c.launch_date <= current_date - 30 and (c.still_active or c.stop_date >= current_date - 30))::int as active_30d_ago,
          count(c.grp) filter (where c.launch_date = current_date)::int as new_1d,
          count(c.grp) filter (where c.launch_date = current_date - 1)::int as prev_1d,
          count(c.grp) filter (where c.launch_date > current_date - 7 and c.launch_date <= current_date)::int as new_7d,
          count(c.grp) filter (where c.launch_date > current_date - 14 and c.launch_date <= current_date - 7)::int as prev_7d,
          count(c.grp) filter (where c.launch_date > current_date - 14 and c.launch_date <= current_date)::int as new_14d,
          count(c.grp) filter (where c.launch_date > current_date - 28 and c.launch_date <= current_date - 14)::int as prev_14d,
          count(c.grp) filter (where c.launch_date > current_date - 30 and c.launch_date <= current_date)::int as new_30d,
          count(c.grp) filter (where c.launch_date > current_date - 60 and c.launch_date <= current_date - 30)::int as prev_30d,
          count(c.grp) filter (where not c.still_active and c.stop_date >= current_date - 7)::int as stopped_7d
        from tracked t
        left join creatives c on c.brand_id = t.id
        group by t.id
      )
      select a.*, d.daily_active, d.daily_new
      from agg_totals a
      join agg_daily d on d.brand_id = a.brand_id
    `;

    const latestCreativesP = sql<{
      brand_id: string;
      id: string;
      thumbnail_url: string | null;
      video_url: string | null;
      format: string;
    }[]>`
      select b.id as brand_id, c.id, c.thumbnail_url, c.video_url, c.format::text as format
      from public.brands b
      cross join lateral (
        select id, thumbnail_url, video_url, format
        from (
          select distinct on (grp) id, thumbnail_url, video_url, format, is_active, start_date, days_running
          from (
            select
              a.id,
              case when nullif(a.thumbnail_url, '') is not null and coalesce(lower(substring(a.thumbnail_url from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint) then a.thumbnail_url end as thumbnail_url,
              case when nullif(a.video_url, '') is not null and coalesce(lower(substring(a.video_url from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint) then a.video_url end as video_url,
              a.format, a.is_active, a.start_date, a.days_running,
              coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id) as grp
            from public.ads a
            where a.brand_id = b.id
              and a.source in ('meta_ad_library', 'tiktok_ad_library')
          ) raw_sub
          where thumbnail_url is not null or video_url is not null
          order by grp, is_active desc, start_date desc nulls last, days_running desc nulls last, id
        ) dedup_sub
        order by is_active desc, start_date desc nulls last, days_running desc nulls last, id
        limit 4
      ) c
      where b.status = 'tracked' and b.merged_into is null
    `;

    const cutoff = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
    const [rawMoves, dailyRows, latestCreativeRows, recent, allActiveRes, winners, intelRows] = await Promise.all([
      movesP,
      dailyMetricsP,
      latestCreativesP,
      getFeed({ niche: "everything", trackedOnly: true, sort: "newest", sinceDate: cutoff, limit: 480, diverse: false, pageOnly: true }),
      getFeed({ niche: "everything", trackedOnly: true, sort: "newest", limit: 360, diverse: false, pageOnly: true }),
      getFeed({ niche: "everything", trackedOnly: true, sort: "longest", active: true, minDays: 30, limit: 18, pageOnly: true }),
      sql<{
        id: string;
        brand_id: string;
        brand_name: string;
        format: string;
        headline: string | null;
        body_text: string | null;
        landing_url: string | null;
        days_running: number | null;
        thumbnail_url: string | null;
        video_url: string | null;
        saved_preview_url: string | null;
        visual_formats: string[] | null;
        format_tags: string[] | null;
      }[]>`
        select s.id, b.id as brand_id, b.name as brand_name, s.format,
          s.headline, s.body_text, s.landing_url, s.days_running,
          s.thumbnail_url, s.video_url, s.saved_preview_url,
          s.visual_formats, s.format_tags
        from public.brands b
        cross join lateral (
          select a.id, a.format::text as format,
            a.headline, left(a.body_text, 420) as body_text, a.landing_url, a.days_running,
            case when nullif(a.thumbnail_url, '') is not null and coalesce(lower(substring(a.thumbnail_url from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint) then a.thumbnail_url end as thumbnail_url,
            case when nullif(a.video_url, '') is not null and coalesce(lower(substring(a.video_url from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint) then a.video_url end as video_url,
            (select '/api/ads/' || m.ad_id || '/media/' || m.position || case when m.thumbnail_r2_key is not null then '?poster=1' else '' end
             from public.ad_media m where m.ad_id = a.id and (m.thumbnail_r2_key is not null or (m.type = 'image' and m.r2_key is not null))
             order by m.position limit 1) as saved_preview_url,
            '{}'::text[] as visual_formats,
            coalesce(an.format_tags, '{}') as format_tags
          from public.ads a
          left join public.ad_analysis an on an.ad_id = a.id
          where a.brand_id = b.id
            and a.source in ('meta_ad_library', 'tiktok_ad_library')
          order by a.is_active desc, a.start_date desc nulls last, a.days_running desc nulls last
          limit 240
        ) s
        where b.status = 'tracked' and b.merged_into is null
      `,
    ]);

    const dailyByBrand = new Map(dailyRows.map((r) => [r.brand_id, r]));
    const latestByBrand = new Map<string, LatestCreative[]>();
    for (const r of latestCreativeRows) {
      const list = latestByBrand.get(r.brand_id) ?? [];
      list.push({
        id: r.id,
        thumbnailUrl: r.thumbnail_url,
        videoUrl: r.video_url,
        isVideo: r.format === "video" || !!r.video_url,
      });
      latestByBrand.set(r.brand_id, list);
    }

    const launches: Record<string, FeedAd[]> = {};
    const seenLaunch = new Set<string>();
    for (const ad of recent.ok ? recent.data.ads : []) {
      if (seenLaunch.has(ad.id)) continue;
      seenLaunch.add(ad.id);
      if (!ad.brand_id || !ad.start_date || ad.start_date.slice(0, 10) < cutoff) continue;
      (launches[ad.brand_id] ??= []).push(ad);
    }

    // Build lookup map of FeedAd by ID across all fetched tracked ads
    const adById = new Map<string, FeedAd>();
    const brandAds: Record<string, FeedAd[]> = {};
    for (const list of [recent.ok ? recent.data.ads : [], allActiveRes.ok ? allActiveRes.data.ads : [], winners.ok ? winners.data.ads : []]) {
      for (const ad of list) {
        if (!adById.has(ad.id)) {
          adById.set(ad.id, ad);
          if (ad.brand_id) {
            const arr = (brandAds[ad.brand_id] ??= []);
            if (arr.length < 36) arr.push(ad);
          }
        }
      }
    }

    // Classify every tracked ad into canonical styles, hooks, offers, and landing funnels
    const styleAds: Record<string, FeedAd[]> = {};
    const styleSeen = new Map<string, Set<string>>();
    const allStyleEntries: { brandId: string; brandName: string; styles: string[]; preview?: StylePreview | null }[] = [];
    const byBrandEntries = new Map<string, { brandId: string; brandName: string; styles: string[]; preview?: StylePreview | null }[]>();
    const byBrandHooks = new Map<string, IdeaHook[]>();
    const byBrandOffers = new Map<string, Map<string, number>>();
    const byBrandLandings = new Map<string, Map<string, number>>();
    const overviewOfferCounts = new Map<string, number>();
    const overviewHooks: IdeaHook[] = [];
    const seenHooks = new Set<string>();

    for (const row of intelRows) {
      const styles = classifyAdStyles({
        visualFormats: row.visual_formats,
        formatTags: row.format_tags,
        headline: row.headline,
        bodyText: row.body_text,
      });
      const thumb = row.saved_preview_url ?? row.thumbnail_url ?? null;
      const vid = row.video_url ?? null;
      const preview: StylePreview | null = thumb || vid
        ? { id: row.id, thumbnailUrl: thumb, videoUrl: vid, isVideo: row.format === "video" || !!vid }
        : null;
      const entry = { brandId: row.brand_id, brandName: row.brand_name, styles, preview };
      allStyleEntries.push(entry);
      const bEntries = byBrandEntries.get(row.brand_id) ?? [];
      bEntries.push(entry);
      byBrandEntries.set(row.brand_id, bEntries);

      const feedAd = adById.get(row.id);
      if (feedAd) {
        for (const sid of styles) {
          let set = styleSeen.get(sid);
          if (!set) {
            set = new Set();
            styleSeen.set(sid, set);
          }
          if (!set.has(feedAd.id) && (styleAds[sid]?.length ?? 0) < 48) {
            set.add(feedAd.id);
            (styleAds[sid] ??= []).push(feedAd);
          }
        }
      }

      const hookText = extractHook(row.headline, row.body_text);
      if (hookText) {
        const key = hookText.toLowerCase().slice(0, 64);
        if (!seenHooks.has(key)) {
          seenHooks.add(key);
          const item: IdeaHook = {
            text: hookText,
            brandId: row.brand_id,
            brandName: row.brand_name,
            days: row.days_running ?? 0,
            adId: row.id,
            isVideo: row.format === "video",
            styles,
          };
          const bh = byBrandHooks.get(row.brand_id) ?? [];
          if (bh.length < 8) {
            bh.push(item);
            byBrandHooks.set(row.brand_id, bh);
          }
          if (overviewHooks.length < 18) overviewHooks.push(item);
        }
      }

      const fullCopy = `${row.headline ?? ""} ${row.body_text ?? ""}`;
      if (fullCopy.trim()) {
        let bo = byBrandOffers.get(row.brand_id);
        if (!bo) {
          bo = new Map();
          byBrandOffers.set(row.brand_id, bo);
        }
        for (const rule of OFFER_RULES) {
          if (rule.re.test(fullCopy)) {
            bo.set(rule.label, (bo.get(rule.label) ?? 0) + 1);
            overviewOfferCounts.set(rule.label, (overviewOfferCounts.get(rule.label) ?? 0) + 1);
          }
        }
      }

      const path = landingPath(row.landing_url);
      if (path && path !== "/") {
        let bl = byBrandLandings.get(row.brand_id);
        if (!bl) {
          bl = new Map();
          byBrandLandings.set(row.brand_id, bl);
        }
        bl.set(path, (bl.get(path) ?? 0) + 1);
      }
    }

    const moves: CompetitorMove[] = rawMoves.map((rawMove) => {
      const { is_curated, quality, ...m } = rawMove;
      const dm = dailyByBrand.get(m.id);
      const liveNow = dm ? dm.live_now : m.live;
      const new7 = dm ? dm.new_7d : m.new7;
      const new30 = dm ? dm.new_30d : m.new30;
      const stopped7 = dm ? dm.stopped_7d : m.stopped7;
      const totalAds = dm ? dm.total_ads : liveNow;
      const dailyActive = dm?.daily_active?.length === 30 ? dm.daily_active : Array.from({ length: 30 }, () => liveNow);
      const dailyNew = dm?.daily_new?.length === 30 ? dm.daily_new : Array.from({ length: 30 }, () => 0);

      const windows: Record<TrackingWindow, WindowMetric> = {
        "24h": {
          days: 1,
          activeStart: dm?.active_1d_ago ?? liveNow,
          activeNow: liveNow,
          activeDelta: liveNow - (dm?.active_1d_ago ?? liveNow),
          activeDeltaPct: computeDeltaPct(liveNow, dm?.active_1d_ago ?? liveNow),
          velocityNew: dm?.new_1d ?? 0,
          velocityPrev: dm?.prev_1d ?? 0,
          velocityDeltaPct: computeDeltaPct(dm?.new_1d ?? 0, dm?.prev_1d ?? 0),
          activeSeries: dailyActive.slice(-3),
          velocitySeries: dailyNew.slice(-3),
        },
        "7d": {
          days: 7,
          activeStart: dm?.active_7d_ago ?? liveNow,
          activeNow: liveNow,
          activeDelta: liveNow - (dm?.active_7d_ago ?? liveNow),
          activeDeltaPct: computeDeltaPct(liveNow, dm?.active_7d_ago ?? liveNow),
          velocityNew: dm?.new_7d ?? new7,
          velocityPrev: dm?.prev_7d ?? 0,
          velocityDeltaPct: computeDeltaPct(dm?.new_7d ?? new7, dm?.prev_7d ?? 0),
          activeSeries: dailyActive.slice(-7),
          velocitySeries: dailyNew.slice(-7),
        },
        "14d": {
          days: 14,
          activeStart: dm?.active_14d_ago ?? liveNow,
          activeNow: liveNow,
          activeDelta: liveNow - (dm?.active_14d_ago ?? liveNow),
          activeDeltaPct: computeDeltaPct(liveNow, dm?.active_14d_ago ?? liveNow),
          velocityNew: dm?.new_14d ?? 0,
          velocityPrev: dm?.prev_14d ?? 0,
          velocityDeltaPct: computeDeltaPct(dm?.new_14d ?? 0, dm?.prev_14d ?? 0),
          activeSeries: dailyActive.slice(-14),
          velocitySeries: dailyNew.slice(-14),
        },
        "30d": {
          days: 30,
          activeStart: dm?.active_30d_ago ?? liveNow,
          activeNow: liveNow,
          activeDelta: liveNow - (dm?.active_30d_ago ?? liveNow),
          activeDeltaPct: computeDeltaPct(liveNow, dm?.active_30d_ago ?? liveNow),
          velocityNew: dm?.new_30d ?? new30,
          velocityPrev: dm?.prev_30d ?? 0,
          velocityDeltaPct: computeDeltaPct(dm?.new_30d ?? new30, dm?.prev_30d ?? 0),
          activeSeries: dailyActive,
          velocitySeries: dailyNew,
        },
      };

      const bAds = brandAds[m.id] ?? [];
      const fallbackLatest: LatestCreative[] = bAds
        .filter((a) => !!(a.thumbnail_url || a.video_url || a.saved_preview_url))
        .slice(0, 4)
        .map((a) => ({
          id: a.id,
          thumbnailUrl: a.saved_preview_url ?? a.thumbnail_url,
          videoUrl: a.video_url,
          isVideo: a.format === "video" || !!a.video_url,
        }));
      const latestCreatives = (latestByBrand.get(m.id) ?? fallbackLatest).slice(0, 4);

      const styleMix = buildStyleMix(byBrandEntries.get(m.id) ?? []);
      const offers = [...(byBrandOffers.get(m.id)?.entries() ?? [])]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([label, count]) => ({ label, count }));
      const topLandings = [...(byBrandLandings.get(m.id)?.entries() ?? [])]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([path, count]) => ({ path, count }));
      const topHooks = (byBrandHooks.get(m.id) ?? [])
        .sort((a, b) => b.days - a.days)
        .slice(0, 6);
      const liveMix = dm
        ? {
            video: dm.videos_all,
            image: dm.images_all,
            carousel: dm.carousels_all,
            dynamic: dm.dynamic_all,
          }
        : m.mix;
      const mixTotalAll = liveMix.video + liveMix.image + liveMix.carousel + liveMix.dynamic;
      const computedVideoShare = mixTotalAll > 0 ? Math.round((liveMix.video / mixTotalAll) * 100) : m.video_share;
      const updated = {
        ...m,
        mix: liveMix,
        video_share: computedVideoShare,
        live: liveNow,
        new7,
        new30,
        stopped7,
        total_ads: totalAds,
        verified: quality === "brand" && (is_curated || (m.page_likes ?? 0) >= 10000),
      };
      const { momentum, whyMoving } = classifyMomentum(
        liveNow,
        windows["7d"],
        stopped7,
        m.scaling,
        m.video_share,
        styleMix[0]?.label ?? null,
      );
      return {
        ...updated,
        windows,
        latestCreatives,
        styleMix,
        topHooks,
        offers,
        topLandings,
        executiveSummary: synthesizeBrandSummary(updated, styleMix, offers),
        momentum,
        whyMoving,
      };
    });

    const overviewStyleMix = buildStyleMix(allStyleEntries);
    const overviewOffers = [...overviewOfferCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
      .map(([label, count]) => ({ label, count }));
    overviewHooks.sort((a, b) => b.days - a.days);

    const sum = (k: "new7" | "stopped7" | "scaling" | "live") => moves.reduce((n, m) => n + (Number(m[k]) || 0), 0);
    return {
      generatedAt: Date.now(),
      moves,
      launches,
      brandAds,
      styleAds,
      winners: winners.ok ? winners.data.ads : [],
      overviewStyleMix,
      overviewHooks: overviewHooks.slice(0, 12),
      overviewOffers,
      totals: { tracked: moves.length, new7: sum("new7"), stopped7: sum("stopped7"), scaling: sum("scaling"), live: sum("live") },
    };
  });
}
