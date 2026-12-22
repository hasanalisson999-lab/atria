import "server-only";
import { brandCategory, CATEGORY_IDS, normalizeAdLibraryItem } from "@signal/shared";
import { EMBED_MODEL, toVector, voyageEmbed } from "@signal/shared/ai";
import { fromPostgresJs } from "@signal/shared/db";
import { cacheLife, cacheTag } from "next/cache";
import { AD_STYLES, styleById } from "../ad-styles";
import { expandKeywordPatterns, parseKeywordParam } from "../search-tokens";
import { brandCounts, matchesBrandTab, sortBrands, type BrandEvidence, type DirectoryBrand } from "../brand-library";
import { query, type Result } from "./db";
import { officialDomain } from "../official-brand-domain";
import showcases from "../brand-showcases.json";
import type { BrandShowcase } from "../brand-reference";
import { normName } from "../../../../../packages/shared/src/discovery/brands-seed";

/** Every category (see packages/shared/src/discovery/catalog.ts). */
export const NICHES: readonly string[] = CATEGORY_IDS;
export type Niche = string;
/** "brands" = every vetted real brand; "everything" also includes unvetted advertisers. */
export type NicheTab = string;
export const FEED_FORMATS = ["video", "image", "carousel", "dco"] as const;
export type FeedSort = "fresh" | "newest" | "longest" | "variations";

/** A new feed seed: base36 timestamp, so "seen before this visit" can be told apart from "seen during it". */
export const newFeedSeed = () => Date.now().toString(36);

export interface FeedParams {
  niche: NicheTab;
  q?: string;
  sort?: FeedSort;
  format?: (typeof FEED_FORMATS)[number];
  active?: boolean;
  /** "active" | "inactive" */
  status?: "active" | "inactive";
  /** Visual ad style ID from AD_STYLES. */
  style?: string;
  /** Launched window: "1d" | "7d" | "14d" | "30d" | "90d" */
  launched?: string;
  minDays?: number;
  /** Minimum variation / ad count. */
  minAds?: number;
  /** Performance / impressions rank tier. */
  rank?: "winners" | "scaling" | "breakout" | "evergreen";
  /** Language code (en, de, fr, es, nl, it). */
  lang?: string;
  brandId?: string;
  platform?: "meta" | "tiktok";
  /** Only brands the user tracks. */
  trackedOnly?: boolean;
  sinceDate?: string;
  pageOnly?: boolean;
  limit?: number;
  offset?: number;
  /** Mix brands round-robin so one brand can't flood the feed (default on unless filtering to one brand). */
  diverse?: boolean;
  /** Two-letter country the ad was shown in (where the Ad Library discloses it). */
  country?: string;
  /** Price range from the ad copy, in the ad's currency. */
  priceMin?: number;
  priceMax?: number;
  /** Only newer / less mainstream brands. */
  challengers?: boolean;
  /** "fresh" sort: per-visit seed. Same seed = same order (so "Load more" continues the same batch). */
  seed?: string;
  /** Personalization from your brand profile + followed brands + AI Vision taste. */
  fit?: FeedFit;
}

export interface FeedFit {
  brandIds: string[];
  priceMin: number;
  priceMax: number;
  /** websearch_to_tsquery text, e.g. "running OR cushioning". */
  terms: string | null;
  /** Preferred categories inferred from followed brands & AI Vision personalization. */
  preferredCategories?: string[];
  /** Preferred ad style IDs detected by AI Vision personalization. */
  preferredStyles?: string[];
}

export interface FeedAd {
  id: string;
  source_ad_id: string;
  dedupe_key?: string;
  format: string;
  body_text: string | null;
  headline: string | null;
  cta: string | null;
  landing_url: string | null;
  landing_domain: string | null;
  start_date: string | null;
  is_active: boolean;
  days_running: number | null;
  variations_count: number;
  platforms: string[];
  countries?: string[];
  thumbnail_url: string | null;
  video_url: string | null;
  brand_id: string | null;
  brand_name: string | null;
  brand_logo: string | null;
  brand_logo_small: string | null;
  brand_status: string | null;
  has_analysis: boolean;
  /** Extra images for carousel / dynamic ads (first is the thumbnail). */
  gallery: string[];
  saved_preview_url?: string | null;
  /** Primary visual format label (e.g. "Lifestyle", "Talking Head", "Product Shot") for variety mixing. */
  visual_format?: string | null;
  /** How many ads share this exact creative (visual duplicates collapsed into this tile). */
  variants: number;
}

/** 400px page picture (public Graph endpoint, no token) instead of the 60px thumbnail from the Ad Library. */
export const LOGO_SQL = `case when b.platform = 'meta' then 'https://graph.facebook.com/' || b.platform_page_id || '/picture?type=large&width=400&height=400' else b.logo_url end`;
export const hiResLogo = (pageId: string | null, fallback: string | null) => (pageId ? `https://graph.facebook.com/${pageId}/picture?type=large&width=400&height=400` : fallback);

// Meta CDN links carry their expiry in the hexadecimal oe query parameter.
function liveMediaUrl(column: string) {
  return `(nullif(${column}, '') is not null and coalesce(lower(substring(${column} from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint))`;
}
const visualAd = `${liveMediaUrl("a.thumbnail_url")} or ${liveMediaUrl("a.video_url")} or exists (
  select 1 from public.ad_media m where m.ad_id=a.id and (m.r2_key is not null or m.thumbnail_r2_key is not null))`;

/** Creative Quality Gate (SQL read guard, zero TOAST reads): keep all videos + informative static/carousel ads; hide bare product-only cards. */
const usefulAdSql = `(
  a.format = 'video'
  or nullif(trim(a.video_url), '') is not null
  or length(trim(coalesce(a.body_text, ''))) >= 30
  or (length(trim(coalesce(a.headline, ''))) >= 12 and concat_ws(' ', a.headline, a.body_text) ~* '(%\\s*off|save|free|sale|bundle|black\\s+friday|cyber\\s+monday|guarantee|trial|review|stars?|clinically|doctor|proven|results|before|after|vs\\.?|why|how\\s+to|limited|code|bogo|discount|deal|gift|relief|bestseller|compare|upgrade|pick\\s+[0-9]|buy\\s+[0-9]|⭐|★)')
  or length(trim(concat_ws(' ', a.headline, a.body_text))) >= 55
)`;

const AD_COLUMNS = `a.id, a.source_ad_id, coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id) as dedupe_key, a.format::text as format, a.body_text, a.headline, a.cta, a.landing_url, a.landing_domain,
  a.start_date::text as start_date, a.is_active, a.days_running, a.variations_count, a.platforms,
  array(select distinct x from unnest(coalesce(a.countries,'{}') || coalesce(a.library_countries,'{}')) x where x ~ '^[A-Z]{2}$') as countries,
  coalesce(case when ${liveMediaUrl("a.thumbnail_url")} then a.thumbnail_url end,
    (select case when ${liveMediaUrl("m.preview_url")} then m.preview_url else m.source_url end from public.ad_media m where m.ad_id=a.id and
      (${liveMediaUrl("m.preview_url")} or (m.type='image' and ${liveMediaUrl("m.source_url")})) order by m.position limit 1)) as thumbnail_url,
  coalesce((select '/api/ads/' || m.ad_id || '/media/' || m.position from public.ad_media m where m.ad_id=a.id and m.type='video' and m.r2_key is not null order by m.position limit 1),
    case when ${liveMediaUrl("a.video_url")} then a.video_url end,
    (select m.source_url from public.ad_media m where m.ad_id=a.id and m.type='video' and ${liveMediaUrl("m.source_url")} order by m.position limit 1)) as video_url,
  (select '/api/ads/' || m.ad_id || '/media/' || m.position || case when m.thumbnail_r2_key is not null then '?poster=1' else '' end
   from public.ad_media m where m.ad_id = a.id and (m.thumbnail_r2_key is not null or (m.type = 'image' and m.r2_key is not null))
   order by m.position limit 1) as saved_preview_url,
  null::text as visual_format,
  b.id as brand_id, b.name as brand_name, ${LOGO_SQL} as brand_logo, b.logo_url as brand_logo_small, b.status::text as brand_status,
  (exists(select 1 from public.ad_analysis x where x.ad_id=a.id)
   or (a.creative_group is not null and exists(select 1 from public.ads s join public.ad_analysis x on x.ad_id=s.id where s.creative_group=a.creative_group))) as has_analysis`;

/** Same as AD_COLUMNS minus the analysis lookup, which getFeed does only for the rows it returns. */
const AD_COLUMNS_LITE = AD_COLUMNS.slice(0, AD_COLUMNS.indexOf(",\n  (exists("));

/** One tile per creative in Discover: visual duplicates share a group. */
const GROUP = "coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)";
/** Full brand view: show every unique stored ad record (never silently hide 30–130 ads behind grouping). */
const BRAND_GROUP = "a.source || ':' || a.source_ad_id";

const LAUNCHED_DAYS: Record<string, number> = { "1d": 1, "7d": 7, "14d": 14, "30d": 30, "90d": 90 };
const LANG_REGEX: Record<string, string> = {
  de: "\\b(und|der|die|das|mit|für|jetzt|deine|ihre|kostenlos|versand|rabatt|entdecke)\\b",
  fr: "\\b(et|les|des|pour|avec|votre|notre|découvrez|livraison|gratuit|maintenant|offre)\\b",
  es: "\\b(para|con|los|las|tu|ahora|descubre|envío|gratis|oferta|descuento|nuevo)\\b",
  nl: "\\b(en|voor|met|jouw|ontdek|gratis|verzending|korting|nu|bestel|nieuwe)\\b",
  it: "\\b(per|con|gli|della|scopri|spedizione|gratis|sconto|ora|nuovo|offerta)\\b",
};

export function getFeed(p: FeedParams): Promise<Result<{ ads: FeedAd[]; total: number }>> {
  return query(async (sql) => {
    const qTerms = parseKeywordParam(p.q).slice(0, 6);
    const activeStyle = styleById(p.style);
    const launchedDays = p.launched ? LAUNCHED_DAYS[p.launched] : undefined;
    const statusFilter = p.status ?? (p.active ? "active" : undefined);
    const langPattern = p.lang && p.lang !== "en" ? LANG_REGEX[p.lang] : undefined;
    const termMatchesSql = (term: string) => {
      const variants = expandKeywordPatterns(term);
      const regexAlt = variants
        .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("|");
      return sql`(
        a.search_tsv @@ websearch_to_tsquery('simple', ${term})
        or concat_ws(' ', a.headline, a.body_text, b.name, a.landing_domain, a.landing_url) ~* ${regexAlt}
      )`;
    };
    const qWhereSql = qTerms.length
      ? qTerms.reduce(
          (acc, term, idx) => (idx === 0 ? termMatchesSql(term) : sql`${acc} and ${termMatchesSql(term)}`),
          sql`true`,
        )
      : null;
    const where = sql`
      where coalesce(b.status::text, '') <> 'ignored'
      and (${sql.unsafe(visualAd)})
      and (${sql.unsafe(usefulAdSql)})
      and a.source in ('meta_ad_library', 'tiktok_ad_library')
      and (cardinality(a.platforms) = 0 or a.platforms && array['facebook','instagram','tiktok']::text[])
      and b.merged_into is null
      ${p.niche === "everything" ? sql`` : sql`and b.quality = 'brand'`}
      ${NICHES.includes(p.niche) ? sql`and (b.category = ${p.niche} or ${p.niche} = any(b.categories))` : sql``}
      ${p.brandId ? sql`and a.brand_id = ${p.brandId}` : sql``}
      ${p.platform === "tiktok" ? sql`and 'tiktok' = any(a.platforms)` : p.platform === "meta" ? sql`and a.source = 'meta_ad_library'` : sql``}
      ${p.sinceDate ? sql`and a.start_date >= ${p.sinceDate}::date` : sql``}
      ${launchedDays ? sql`and a.start_date >= current_date - ${launchedDays}::int` : sql``}
      ${p.trackedOnly ? sql`and b.status = 'tracked'` : sql``}
      ${p.format ? sql`and a.format = ${p.format}::ad_format` : sql``}
      ${statusFilter === "active" ? sql`and a.is_active` : statusFilter === "inactive" ? sql`and not a.is_active` : sql``}
      ${p.minDays ? sql`and a.days_running >= ${p.minDays}` : sql``}
      ${p.minAds && p.minAds > 1 ? sql`and coalesce(a.variations_count, 1) >= ${p.minAds}` : sql``}
      ${p.rank === "winners" ? sql`and a.is_active and (a.days_running >= 30 or coalesce(a.variations_count, 1) >= 3)` : sql``}
      ${p.rank === "scaling" ? sql`and coalesce(a.variations_count, 1) >= 3` : sql``}
      ${p.rank === "breakout" ? sql`and a.start_date >= current_date - 14 and coalesce(a.variations_count, 1) >= 2` : sql``}
      ${p.rank === "evergreen" ? sql`and a.is_active and a.days_running >= 60` : sql``}
      ${activeStyle ? sql`and concat_ws(' ', a.headline, a.body_text) ~* ${activeStyle.copyPattern}` : sql``}
      ${p.lang === "en"
        ? sql`and not (concat_ws(' ', a.headline, a.body_text) ~* ${`${LANG_REGEX.de}|${LANG_REGEX.fr}|${LANG_REGEX.es}|${LANG_REGEX.nl}|${LANG_REGEX.it}`})`
        : langPattern
          ? sql`and concat_ws(' ', a.headline, a.body_text) ~* ${langPattern}`
          : sql``}
      ${p.country && /^[A-Z]{2}$/.test(p.country) ? sql`and (${p.country} = any(a.countries) or ${p.country} = any(a.library_countries))` : sql``}
      ${p.priceMin != null ? sql`and a.price >= ${p.priceMin}` : sql``}
      ${p.priceMax != null ? sql`and a.price < ${p.priceMax}` : sql``}
      ${p.challengers ? sql`and b.tier = 'challenger'` : sql``}
      ${qWhereSql ? sql`and (${qWhereSql})` : sql``}`;
    const seed = p.seed && /^[0-9a-z]{4,12}$/.test(p.seed) ? p.seed : newFeedSeed();
    const fit = p.fit;
    const fitCats = (fit?.preferredCategories ?? []).filter((c) => NICHES.includes(c)).slice(0, 8);
    const fitSql = fit
      ? sql`* (case when a.price is null then 1 when a.price between ${fit.priceMin} and ${fit.priceMax} then 0.86 else 1.08 end)
           ${fitCats.length ? sql`* (case when b.category = any(${fitCats}::text[]) or coalesce(b.categories, '{}') && ${fitCats}::text[] then 0.82 else 1 end)` : sql``}
           ${fit.terms ? sql`* (case when a.search_tsv @@ websearch_to_tsquery('simple', ${fit.terms}) then 0.84 else 1 end)` : sql``}`
      : sql``;
    const fresh = !p.sort || p.sort === "fresh";
    const orderText = fresh
      ? "x.style_rank, x.seen, x.last_shown, x.weak, x.rnd, x.id"
      : p.sort === "longest"
        ? "x.style_rank, x.days_running desc nulls last, x.id"
        : p.sort === "variations"
          ? "x.style_rank, x.variants desc, x.variations_count desc, x.days_running desc nulls last, x.id"
          : "x.style_rank, x.start_date desc nulls last, x.id";
    const order = sql.unsafe(orderText);
    const limit = Math.min(Math.max(p.limit ?? 48, 1), p.pageOnly ? 480 : 240);
    const activeGroup = p.brandId ? BRAND_GROUP : GROUP;
    const diverse = (p.diverse ?? true) && !p.brandId;
    const nonFreshOrder = sql.unsafe(diverse ? `x.style_rank, x.br, ${orderText}` : orderText);
    const freshInnerOrder = diverse
      ? sql`x.style_rank, x.br, x.brand_freshness, x.cat_round, x.brand_shown, x.seen, x.weak, x.rnd, x.id`
      : p.brandId
        ? sql`x.style_rank, x.style_round, x.rnd, x.id`
        : sql`x.style_rank, x.seen, x.last_shown, x.weak, x.rnd, x.id`;
    const freshOuterOrder = diverse
      ? sql`y.style_rank, y.br, y.brand_freshness, y.cat_round, y.brand_shown, y.seen, y.weak, y.rnd, y.id`
      : p.brandId
        ? sql`y.style_rank, y.style_round, y.rnd, y.id`
        : sql`y.style_rank, y.seen, y.last_shown, y.weak, y.rnd, y.id`;
    const styleRankSql = sql`0`;
    const countP = p.pageOnly
      ? null
      : sql<{ n: number }[]>`select count(distinct ${sql.unsafe(activeGroup)})::int as n from public.ads a left join public.brands b on b.id = a.brand_id ${where}`;
    type FeedRow = Omit<FeedAd, "gallery"> & { raw: unknown; rn: number; br: number };
    const rows = !fresh ? await sql<FeedRow[]>`
      with grouped as (
        select a.id,a.brand_id,a.start_date,a.days_running,a.variations_count,${sql.unsafe(activeGroup)} as grp,
          ${styleRankSql} as style_rank,
          count(*) over (partition by ${sql.unsafe(activeGroup)})::int as variants,
          row_number() over (partition by ${sql.unsafe(activeGroup)} order by a.is_active desc,a.start_date desc nulls last,a.days_running desc nulls last,a.id) as rn
        from public.ads a left join public.brands b on b.id=a.brand_id ${where}
      ), ranked as (
        select x.*,
          row_number() over (partition by coalesce(x.brand_id::text,x.id::text) order by ${order}) as br
        from grouped x where rn=1
      ), page as materialized (
        select * from ranked x order by ${nonFreshOrder} limit ${limit} offset ${Math.max(0,p.offset ?? 0)}
      )
      select ${sql.unsafe(AD_COLUMNS)},x.grp as dedupe_key,x.grp,x.variants,x.rn,x.br,x.style_rank,case when a.format in ('carousel','dco') then a.raw end as raw
      from page x join public.ads a on a.id=x.id left join public.brands b on b.id=a.brand_id order by ${nonFreshOrder}` : await sql<FeedRow[]>`
      with history_groups as materialized (
        select grp, max(shown_at) as last_shown from public.feed_history where seed <> ${seed} group by grp
      ), history_brands as materialized (
        select brand_id, max(shown_at) as brand_shown,
               row_number() over (order by max(shown_at) desc, brand_id) as recent_rank
        from public.feed_history
        where seed <> ${seed}
        group by brand_id
      ), deduped as (
        select a.id, a.brand_id, coalesce(b.category, 'other') as brand_cat, a.format::text as fmt_bucket,
               a.format::text || ':' || coalesce(left(a.headline, 24), a.start_date::text, 'other') as style_bucket,
               a.days_running, a.start_date, a.variations_count,
               ${sql.unsafe(activeGroup)} as grp,
               ${styleRankSql} as style_rank,
               (count(*) over (partition by ${sql.unsafe(activeGroup)}))::int as variants,
               row_number() over (partition by ${sql.unsafe(activeGroup)} order by a.is_active desc, a.start_date desc nulls last, a.days_running desc nulls last, a.id) as rn,
               (case when hg.grp is not null then 1 else 0 end) as seen,
               coalesce(hg.last_shown, '-infinity'::timestamptz) as last_shown,
               (case
                 when hb.brand_id is null then 0
                 when hb.recent_rank > 144 then 1
                 when hb.recent_rank > 96 then 2
                 when hb.recent_rank > 48 then 3
                 else 4
               end) as brand_freshness,
               coalesce(hb.brand_shown, '-infinity'::timestamptz) as brand_shown,
               (abs(hashtext(a.id::text || ${seed})::bigint) % 1000)::float
                 ${fitSql}
                 * (case when b.tier = 'challenger' then 0.65 when b.tier = 'major' then 1.35 else 0.9 end)
                 * (case when a.days_running >= 30 then 0.75 else 1 end)
                 * (case when a.start_date >= current_date - 14 then 0.8 else 1 end) as rnd,
               (case when (a.thumbnail_url is null and a.video_url is null) or a.format = 'dco' then 2
                     when a.days_running >= 30 or a.start_date >= current_date - 7 or count(*) over (partition by ${sql.unsafe(activeGroup)}) >= 3 then 0 else 1 end) as weak
        from public.ads a left join public.brands b on b.id = a.brand_id
        left join history_groups hg on hg.grp = ${sql.unsafe(activeGroup)}
        left join history_brands hb on hb.brand_id = b.id
        ${where}
      ), per_brand as (
        select x.*,
          row_number() over (partition by coalesce(x.brand_id::text, x.id::text) order by ${order}) as br,
          row_number() over (partition by x.style_bucket order by x.rnd, x.id) as style_round
        from deduped x where x.rn = 1
      ), diversified as (
        select x.*,
          row_number() over (partition by x.br, x.brand_freshness, x.brand_cat, x.fmt_bucket order by x.brand_shown, x.rnd, x.id) as cat_round
        from per_brand x
      ), page as materialized (
        select * from diversified x
        order by ${freshInnerOrder}
        limit ${limit} offset ${Math.max(0, p.offset ?? 0)}
      )
      select ${sql.unsafe(AD_COLUMNS_LITE)}, y.grp as dedupe_key, y.grp, y.variants, y.rn, y.br, y.style_rank, y.style_round,
             case when a.format in ('carousel', 'dco') then a.raw end as raw,
             (exists(select 1 from public.ad_analysis an where an.ad_id=y.id)
              or exists(select 1 from public.ads s join public.ad_analysis an on an.ad_id=s.id where s.creative_group=y.grp)) as has_analysis
      from page y
      join public.ads a on a.id = y.id left join public.brands b on b.id = a.brand_id
      order by ${freshOuterOrder}`;
    if (fresh && rows.length && !p.brandId) {
      const grps = rows.map((r) => (r as unknown as { grp: string }).grp);
      const brandIds = rows.map((r) => r.brand_id);
      // Record shown history asynchronously so initial Discover rendering never blocks on a DB write.
      void sql`insert into public.feed_history (seed, grp, brand_id)
        select ${seed}, grp, brand_id from unnest(${grps}::text[], ${brandIds}::uuid[]) as shown(grp, brand_id)
        on conflict (seed, grp) do nothing`.catch(() => undefined);
    }
    const ads: FeedAd[] = rows.map(({ raw, rn: _rn, br: _br, ...rest }) => {
      void _rn;
      void _br;
      const { grp: _g, seen: _s, rnd: _r, weak: _w, brand_freshness: _bf, cat_round: _cr, brand_cat: _bc, brand_shown: _bs, last_shown: _ls, style_rank: _sr, style_round: _srd, fmt_bucket: _fb, style_bucket: _sb, ...ad } = rest as typeof rest & { grp?: string; seen?: number; rnd?: number; weak?: number; brand_freshness?: number; cat_round?: number; brand_cat?: string; brand_shown?: unknown; last_shown?: unknown; style_rank?: number; style_round?: number; fmt_bucket?: string; style_bucket?: string };
      void _bf; void _cr; void _bc; void _bs; void _ls; void _sr; void _srd; void _fb; void _sb;
      void _w;
      void _g;
      void _s;
      void _r;
      const media = raw ? (normalizeAdLibraryItem(raw, { source: "meta_ad_library" })?.media ?? []) : [];
      const gallery = media.filter((m) => m.type === "image").map((m) => m.url).slice(0, 8);
      return { ...ad, gallery: gallery.length > 1 ? gallery : [] };
    });
    const [c] = countP ? await countP : [{ n: ads.length }];
    return { ads, total: c?.n ?? 0 };
  });
}

/** Exact visible unique creative counts for a brand, matching getFeed()'s visual + dedupe rules 1:1. */
export async function getBrandAdCounts(brandId: string): Promise<{ all: number; meta: number; tiktok: number; video: number; image: number }> {
  const r = await query(async (sql) => {
    const [row] = await sql<{ all: number; meta: number; tiktok: number; video: number; image: number }[]>`
      select
        count(distinct ${sql.unsafe(BRAND_GROUP)})::int as all,
        count(distinct ${sql.unsafe(BRAND_GROUP)}) filter (where a.source = 'meta_ad_library')::int as meta,
        count(distinct ${sql.unsafe(BRAND_GROUP)}) filter (where 'tiktok' = any(a.platforms))::int as tiktok,
        count(distinct ${sql.unsafe(BRAND_GROUP)}) filter (where a.format = 'video' or nullif(a.video_url, '') is not null)::int as video,
        count(distinct ${sql.unsafe(BRAND_GROUP)}) filter (where a.format <> 'video' and nullif(a.video_url, '') is null)::int as image
      from public.ads a
      left join public.brands b on b.id = a.brand_id
      where a.brand_id = ${brandId}
        and coalesce(b.status::text, '') <> 'ignored'
        and b.merged_into is null
        and (${sql.unsafe(visualAd)})
        and (${sql.unsafe(usefulAdSql)})
        and a.source in ('meta_ad_library', 'tiktok_ad_library')
        and (cardinality(a.platforms) = 0 or a.platforms && array['facebook','instagram','tiktok']::text[])`;
    return row ?? { all: 0, meta: 0, tiktok: 0, video: 0, image: 0 };
  });
  return r.ok ? r.data : { all: 0, meta: 0, tiktok: 0, video: 0, image: 0 };
}

/** Opening the app uses a warm saved-library batch; explicit New batch requests remain fresh. */
export async function getInitialFeed(p: Omit<FeedParams, "seed" | "offset">): Promise<Result<{ ads: FeedAd[]; total: number; seed: string }>> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 300, expire: 604800 });
  cacheTag("ad-library");
  const seed = newFeedSeed();
  const result = await getFeed({ ...p, seed, offset: 0 });
  return result.ok ? { ok: true, data: { ...result.data, seed } } : result;
}

export async function getNicheCounts(): Promise<Result<Record<NicheTab, number>>> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 300, expire: 604800 });
  cacheTag("ad-library", "brand-directory");
  return query(async (sql) => {
    const rows = await sql<{ category: string; n: number }[]>`
      with brand_creatives as materialized (
        select b.id,b.quality,b.category,b.categories,coalesce(m.ads,0) as n
        from public.brands b left join atria_performance_cache.brand_directory_metrics m on m.brand_id=b.id
        where b.status<>'ignored' and b.merged_into is null
      )
      select cats.category, coalesce(sum(b.n), 0)::int as n
      from brand_creatives b
      cross join lateral unnest(array(select distinct unnest(
        array['everything'] || case when b.quality = 'brand' then array['brands'] || coalesce(b.categories, '{}') || array[b.category] else '{}'::text[] end
      ))) cats(category)
      where cats.category is not null group by 1`;
    const out: Record<NicheTab, number> = { brands: 0, everything: 0, ...Object.fromEntries(NICHES.map((n) => [n, 0])) };
    for (const r of rows) {
      if (r.category in out) out[r.category] = r.n ?? 0;
    }
    return out;
  });
}

export interface BrandChip {
  id: string;
  name: string;
  logo_url: string | null;
  logo_small: string | null;
  domain: string | null;
  category?: string | null;
  status?: string | null;
  ads: number;
  active_ads: number;
  relevant?: boolean;
}

export async function getTopBrands(
  niche: NicheTab,
  limit = 60,
  opts: { challengers?: boolean; preferredCategories?: string[]; seed?: string } = {},
): Promise<Result<BrandChip[]>> {
  const prefCats = (opts.preferredCategories ?? []).filter((c) => NICHES.includes(c)).slice(0, 8);
  const seed = opts.seed && /^[0-9a-z]{4,12}$/.test(opts.seed) ? opts.seed : "default";
  return query(
    (sql) => sql<BrandChip[]>`
      with history_brands as materialized (
        select brand_id, max(shown_at) as brand_shown,
               row_number() over (order by max(shown_at) desc, brand_id) as recent_rank
        from public.feed_history
        where seed <> ${seed}
        group by brand_id
      ),
      candidates as (
        select b.id, b.name, ${sql.unsafe(LOGO_SQL)} as logo_url, b.logo_url as logo_small,
          coalesce(b.website_domain, m.domain) as domain,
          b.category, b.status::text as status,
          coalesce(m.ads, 0)::int as ads, coalesce(m.active_ads, 0)::int as active_ads,
          ${prefCats.length
            ? sql`(b.status = 'tracked' or b.category = any(${prefCats}::text[]) or coalesce(b.categories, '{}') && ${prefCats}::text[])`
            : sql`(b.status = 'tracked')`} as relevant,
          (case
            when hb.brand_id is null then 0
            when hb.recent_rank > 144 then 1
            when hb.recent_rank > 96 then 2
            when hb.recent_rank > 48 then 3
            else 4
          end) as freshness,
          coalesce(hb.brand_shown, '-infinity'::timestamptz) as brand_shown,
          abs(hashtext(b.id::text || ${seed})::bigint) as rnd
        from public.brands b
        left join atria_performance_cache.brand_directory_metrics m on m.brand_id = b.id
        left join history_brands hb on hb.brand_id = b.id
        where b.status <> 'ignored' and b.merged_into is null
          and coalesce(m.ads, 0) > 0
          ${niche === "everything" ? sql`` : sql`and b.quality = 'brand'`}
          ${NICHES.includes(niche) ? sql`and (b.category = ${niche} or ${niche} = any(b.categories))` : sql``}
          ${opts.challengers ? sql`and b.tier = 'challenger'` : sql``}
      ),
      diversified as (
        select c.*,
          row_number() over (partition by c.freshness, coalesce(c.category, 'other') order by c.brand_shown, c.rnd, c.id) as cat_round
        from candidates c
      )
      select id, name, logo_url, logo_small, domain, category, status, ads, active_ads, relevant
      from diversified
      order by freshness asc, cat_round asc, brand_shown asc, rnd asc
      limit ${limit}`,
  );
}

export interface VisualStyleThumb {
  adId: string;
  /** Still picture of the ad; null when the ad only has footage. */
  url: string | null;
  /** The ad's own footage, when it is a video. */
  video: string | null;
}

export interface VisualStyleDeck {
  id: string;
  label: string;
  description: string;
  count: number;
  thumbs: VisualStyleThumb[];
}

/**
 * Real ads + counts for every ad style on Discover, in one query. The pictures come from ads whose verified visual tags
 * say they are that style; matching ad copy only fills the gaps. No ad stands for two styles, no brand twice in one.
 */
export async function getVisualStyleDecks(niche: NicheTab = "brands"): Promise<Result<VisualStyleDeck[]>> {
  "use cache: remote";
  cacheLife({ stale: 600, revalidate: 600, expire: 7200 });
  cacheTag("ad-library");
  return query(async (sql) => {
    const sample = await sql<{ id: string; brand_id: string | null; headline: string | null; body: string | null; formats: unknown; img_thumb: string | null; vid_thumb: string | null }[]>`
      select a.id, a.brand_id, a.headline, a.raw->'visual_formats' as formats, left(a.body_text, 240) as body,
        case when ${sql.unsafe(liveMediaUrl("a.thumbnail_url"))} then a.thumbnail_url end as img_thumb,
        case when ${sql.unsafe(liveMediaUrl("a.video_url"))} then a.video_url end as vid_thumb
      from public.ads a
      join public.brands b on b.id = a.brand_id
      where b.merged_into is null and b.status <> 'ignored'
        and (${sql.unsafe(liveMediaUrl("a.thumbnail_url"))} or ${sql.unsafe(liveMediaUrl("a.video_url"))})
        ${niche === "everything" ? sql`` : sql`and b.quality = 'brand'`}
        ${NICHES.includes(niche) ? sql`and (b.category = ${niche} or ${niche} = any(b.categories))` : sql``}
      order by a.is_active desc, a.days_running desc nulls last, a.start_date desc nulls last
      limit 900
    `;
    const compiled = AD_STYLES.map((style) => ({
      style,
      re: new RegExp(style.copyPattern, "i"),
      tags: new Set(style.rawFormats.map((t) => t.toLowerCase())),
      count: 0,
      tagged: [] as typeof sample[number][],
      worded: [] as typeof sample[number][],
      thumbs: [] as VisualStyleThumb[],
    }));
    for (const row of sample) {
      const text = `${row.headline ?? ""} ${row.body ?? ""}`;
      const formats = Array.isArray(row.formats) ? row.formats.filter((t): t is string => typeof t === "string").map((t) => t.toLowerCase()) : [];
      for (const bucket of compiled) {
        const worded = bucket.re.test(text);
        if (worded) bucket.count++;
        if (formats.some((t) => bucket.tags.has(t))) bucket.tagged.push(row);
        // An ad that is tagged as something else doesn't stand in for this style because of a word in its copy.
        else if (worded && (!formats.length || bucket.style.id === "offer")) bucket.worded.push(row);
      }
    }
    // Rare styles pick first, so a common one never takes their only example.
    const used = new Set<string>();
    for (const bucket of [...compiled].sort((a, b) => a.tagged.length - b.tagged.length)) {
      const brands = new Set<string>();
      for (const row of [...bucket.tagged, ...bucket.worded]) {
        if (bucket.thumbs.length === 4) break;
        if (used.has(row.id) || (row.brand_id && brands.has(row.brand_id))) continue;
        used.add(row.id);
        if (row.brand_id) brands.add(row.brand_id);
        bucket.thumbs.push({ adId: row.id, url: row.img_thumb, video: row.vid_thumb });
      }
    }
    return compiled.map(({ style, count, thumbs }) => ({
      id: style.id,
      label: style.label,
      description: style.description,
      count,
      thumbs,
    }));
  });
}

// ---------------------------------------------------------------- ad detail

export interface AdMediaItem {
  fallbackUrl?: string | null;
  type: "image" | "video";
  url: string;
  previewUrl?: string | null;
}

export interface AdAnalysis {
  media_basis: "video" | "image" | "copy" | null;
  transcript: string | null;
  hook_text: string | null;
  hook_type: string | null;
  angle: string | null;
  awareness_level: string | null;
  format_tags: string[];
  emotions: string[];
  offer: string | null;
  target_audience: string | null;
  script_breakdown: { start_s: number; end_s: number; role?: string; visual: string; voiceover?: string; on_screen_text?: string }[] | null;
  why_it_works: string | null;
  takeaway: string | null;
  version: number;
  model: string | null;
  created_at: string;
}

export interface AdVariant {
  id: string;
  headline: string | null;
  body_text: string | null;
  start_date: string | null;
  is_active: boolean;
  countries: string[];
  landing_url: string | null;
  cta: string | null;
}

export interface AdDetail extends FeedAd {
  library_countries: string[];
  variant_list: AdVariant[];
  description: string | null;
  countries: string[];
  end_date: string | null;
  first_seen_at: string;
  creative_hash: string | null;
  media: AdMediaItem[];
  analysis: AdAnalysis | null;
  brand_category: string | null;
  brand_likes: number | null;
  /** The brand's own website (e.g. "oneletic.com"): the fallback destination when an ad has no landing page. */
  brand_website: string | null;
  /** "meta" or "tiktok": which public ad library the ad can be opened in. */
  brand_platform: string | null;
  /** Real archive ID for provider creatives that use a synthetic storage ID. */
  library_ad_id: string | null;
  siblings: number;
}

export function getAd(id: string): Promise<Result<AdDetail | null>> {
  return query(async (sql) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [alias] = await sql<{ canonical_ad_id: string }[]>`select canonical_ad_id from public.ad_aliases where old_ad_id=${id}`;
    if (alias) id = alias.canonical_ad_id;
    const [row] = await sql<(FeedAd & { description: string | null; countries: string[]; library_countries: string[]; end_date: string | null; first_seen_at: string; creative_hash: string | null; creative_group: string | null; raw: unknown; brand_category: string | null; brand_likes: number | null; brand_website: string | null; brand_platform: string | null })[]>`
      select ${sql.unsafe(AD_COLUMNS)}, a.description, a.countries, a.library_countries, a.end_date::text as end_date, a.first_seen_at, a.creative_hash, a.creative_group, a.raw,
             b.category as brand_category, b.page_likes as brand_likes, b.website_domain as brand_website, b.platform::text as brand_platform
      from public.ads a left join public.brands b on b.id = a.brand_id where a.id = ${id}`;
    if (!row) return null;
    // Analyses must correspond to this exact creative, not a sibling with potentially different media or copy.
    const [analysis] = await sql<AdAnalysis[]>`
      select x.transcript, x.hook_text, x.hook_type, x.angle, x.awareness_level, x.format_tags, x.emotions, x.offer, x.target_audience,
             x.script_breakdown, x.why_it_works, x.takeaway, x.version, x.model, x.created_at, x.media_basis
      from public.ad_analysis x join public.ads s on s.id = x.ad_id
      where s.id = ${id}
      order by x.created_at desc limit 1`;
    const variantList = row.creative_group
      ? await sql<(AdVariant & { total: number })[]>`
          select count(*) over ()::int as total, id, headline, body_text, start_date::text as start_date, is_active, countries, landing_url, cta
          from public.ads where creative_group = ${row.creative_group} and id <> ${id}
          order by is_active desc, start_date desc nulls last limit 50`
      : [];
    const siblings = variantList[0]?.total ?? 0;
    const normalized = normalizeAdLibraryItem(row.raw, { source: "meta_ad_library" });
    const manifest = await sql<{ type: "image" | "video"; position: number; source_url: string; preview_url: string | null; r2_key: string | null; thumbnail_r2_key: string | null }[]>`select type,position,source_url,preview_url,r2_key,thumbnail_r2_key from public.ad_media where ad_id=${id} and (source_url is not null or r2_key is not null) order by position`;
    const { raw: _raw, ...rest } = row;
    const raw = _raw && typeof _raw === "object" ? _raw as Record<string, unknown> : {};
    const libraryId = typeof raw.library_ad_id === "string" && /^\d+$/.test(raw.library_ad_id) ? raw.library_ad_id : raw.adspo_creative_id ? null : row.source_ad_id;
    const media: AdMediaItem[] = manifest.length ? manifest.map((m) => ({ type: m.type, url: m.r2_key ? `/api/ads/${id}/media/${m.position}` : m.source_url, fallbackUrl: m.r2_key ? m.source_url : undefined, previewUrl: m.thumbnail_r2_key ? `/api/ads/${id}/media/${m.position}?poster=1` : m.preview_url })) : normalized?.media ?? [];
    return { ...rest, library_ad_id: libraryId, gallery: [], variants: siblings + 1, variant_list: variantList, media, analysis: analysis ?? null, siblings };
  });
}

// ---------------------------------------------------------------- brands

export interface BrandListRow {
  id: string;
  name: string;
  logo_url: string | null;
  logo_small: string | null;
  category: string | null;
  status: "discovered" | "tracked" | "ignored";
  quality: string;
  page_likes: number | null;
  is_curated: boolean;
  ads: number;
  active_ads: number;
  longest_days: number | null;
  domain: string | null;
  first_seen_at: string;
  /** Latest creative thumbnails (for the card strip). */
  thumbs: string[];
  /** New unique creatives started in the last 14 days. */
  new_14d: number;
  /** New creatives per week, oldest → newest (8 weeks). */
  spark: number[];
}

export type BrandTab = "tracked" | Niche | "brands" | "unvetted" | "ignored";
export type BrandSort = "launching" | "live" | "proven" | "az";

/** A single shared metrics snapshot across tabs. Keep large creative URLs out of navigation data. */
export async function getBrandLibrary(): Promise<Result<DirectoryBrand[]>> {
  "use cache: remote";
  cacheTag("ad-library", "brand-directory");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  return query(async sql => {
    const rows = await sql<(DirectoryBrand & { categories: string[] })[]>`
      select b.id,b.name,b.category,b.categories,b.status::text,b.quality,b.is_curated,
        ${sql.unsafe(LOGO_SQL)} as logo_url,coalesce(nullif(b.website_domain,''),m.domain) as domain,c.result as showcase,
        coalesce(m.ads,0)::int as ads,coalesce(m.active_ads,0)::int as active_ads,coalesce(m.new_14d,0)::int as new_14d,m.longest_days
      from public.brands b left join atria_performance_cache.brand_directory_metrics m on m.brand_id=b.id left join public.search_cache c on c.key='brand-showcase:' || b.id where b.merged_into is null`;
    return rows.map(({ categories, ...b }) => ({ ...b, showcase: b.quality==='brand'?((showcases as Record<string,BrandShowcase>)[normName(b.name)] ?? b.showcase):null,
      domain: officialDomain(b.name, b.domain) ?? b.domain, category: brandCategory(b.name, b.category, categories) }));
  });
}

export async function getBrandEvidence(ids: string[]): Promise<Result<Record<string, BrandEvidence>>> {
  "use cache: remote";
  cacheTag("ad-library", "brand-directory");
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  return query(async sql => {
    if (!ids.length) return {};
    const rows = await sql<(BrandEvidence & { id: string })[]>`
      select b.id, b.logo_url as logo_small, c.result->'evidence' as website_reference, null::text as headline,
        coalesce((
          select array_agg(img order by prio asc, is_active desc, days_running desc nulls last, start_date desc nulls last, id)
          from (
            select img, prio, is_active, days_running, start_date, id
            from (
              select distinct on (sub.img) sub.img, sub.prio, sub.is_active, sub.days_running, sub.start_date, sub.id
              from (
                select a.id, a.is_active, a.days_running, a.start_date,
                  coalesce(
                    case when ${sql.unsafe(liveMediaUrl("a.thumbnail_url"))} then a.thumbnail_url end,
                    (select case when ${sql.unsafe(liveMediaUrl("m.preview_url"))} then m.preview_url else m.source_url end
                     from public.ad_media m
                     where m.ad_id = a.id and (${sql.unsafe(liveMediaUrl("m.preview_url"))} or (m.type = 'image' and ${sql.unsafe(liveMediaUrl("m.source_url"))}))
                     order by m.position limit 1),
                    case when ${sql.unsafe(liveMediaUrl("a.video_url"))} then a.video_url end
                  ) as img,
                  case
                    when not (${sql.unsafe(liveMediaUrl("a.thumbnail_url"))}) and ${sql.unsafe(liveMediaUrl("a.video_url"))} then 3
                    when jsonb_typeof(a.raw->'visual_formats') = 'array' and (a.raw->'visual_formats') ?| array['Product Shot', 'Flatlay'] then 0
                    when a.format = 'image' then 1
                    else 2
                  end as prio
                from public.ads a
                where a.brand_id = b.id
              ) sub
              where sub.img is not null and sub.img <> ''
              order by sub.img, sub.prio asc, sub.is_active desc, sub.days_running desc nulls last, sub.start_date desc nulls last, sub.id
            ) dedup
            order by prio asc, is_active desc, days_running desc nulls last, start_date desc nulls last, id
            limit 3
          ) top_imgs
        ), '{}'::text[]) as thumbs
      from public.brands b
      left join public.search_cache c on c.key = 'context-preview:' || b.id
      where b.id = any(${ids}::uuid[])`;
    return Object.fromEntries(rows.map(({ id, ...media }) => [id, media]));
  });
}

export async function getBrandList(tab: BrandTab, options: { limit?: number; offset?: number; q?: string; sort?: BrandSort } = {}) {
  const library = await getBrandLibrary();
  if (!library.ok) return library;
  const q = options.q?.trim().toLowerCase();
  const offset = Math.max(0, options.offset ?? 0);
  const rows = sortBrands(library.data.filter(b => matchesBrandTab(b, tab) && (!q || b.name.toLowerCase().includes(q) || b.domain?.includes(q))), options.sort ?? "launching")
    .slice(offset, offset + Math.min(300, options.limit ?? 60));
  const evidence = await getBrandEvidence(rows.map(b => b.id));
  if (!evidence.ok) return evidence;
  const emptyEvidence: BrandEvidence = { thumbs: [], headline: null, logo_small: null, website_reference: null };
  return { ok: true as const, data: rows.map(b => ({ ...b, ...(evidence.data[b.id] ?? emptyEvidence) })) };
}

export async function getBrandCounts(): Promise<Result<Record<BrandTab, number>>> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  cacheTag("ad-library", "brand-directory");
  return query(async sql => {
    const rows = await sql<{name:string; category:string|null; categories:string[]; quality:string; status:DirectoryBrand["status"]}[]>`
      select name,category,categories,quality,status from public.brands where merged_into is null`;
    return brandCounts(rows.map(b => ({ ...b, category: brandCategory(b.name,b.category,b.categories) })));
  });
}

export interface BrandDetail extends BrandListRow {
  platform: string;
  pages: number;
  collage: string[];
  countries: string[];
  page_category: string | null;
  tracked_at: string | null;
  ads_synced_at: string | null;
  formats: Record<string, number>;
}

export async function getBrand(id: string): Promise<Result<BrandDetail | null>> {
  "use cache: remote";
  cacheTag("ad-library", "brand-directory");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  return query(async (sql) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [b] = await sql<(BrandDetail & { categories: string[] })[]>`
      select b.id, b.name, ${sql.unsafe(LOGO_SQL)} as logo_url, b.logo_url as logo_small, b.category, b.status::text as status, b.quality, b.page_likes, b.is_curated, b.first_seen_at,
             b.categories, b.platform, b.countries, b.page_category, b.tracked_at, b.ads_synced_at,
             ((select count(*) from public.brands m where m.merged_into = b.id) + 1)::int as pages,
             coalesce((select array_agg(t) from (select a2.thumbnail_url as t from public.ads a2 where a2.brand_id = b.id and a2.thumbnail_url is not null order by a2.is_active desc, a2.days_running desc nulls last limit 8) c), '{}') as collage,
             count(a.id)::int as ads, (count(a.id) filter (where a.is_active))::int as active_ads, max(a.days_running) as longest_days,
             coalesce(b.website_domain, mode() within group (order by a.landing_domain) filter (where a.landing_domain !~ '(doubleclick|bit\.ly|linksynergy|adjust\.com|onelink|apps\.apple|itunes\.apple|play\.google|app\.link|smart\.link|go\.skimresources|l\.facebook|fb\.me)')) as domain,
             coalesce(jsonb_object_agg(a.format, 1) filter (where a.id is not null), '{}'::jsonb) as formats
      from public.brands b left join public.ads a on a.brand_id = b.id where b.id = ${id} group by b.id`;
    if (!b) return null;
    const f = await sql<{ format: string; n: number }[]>`select format::text, count(*)::int as n from public.ads where brand_id = ${id} group by 1 order by 2 desc`;
    return { ...b, category: brandCategory(b.name, b.category, b.categories), formats: Object.fromEntries(f.map((x) => [x.format, x.n])) };
  });
}

/** Specific ads by id (boards), keeping the given order. */
export async function getAdsByIds(ids: string[]): Promise<Result<FeedAd[]>> {
  "use cache: remote";
  cacheTag("ad-library", "boards");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  return query(async (sql) => {
    const clean = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
    if (!clean.length) return [];
    const rows = await sql<(Omit<FeedAd, "gallery" | "variants"> & { raw: unknown; variants: number })[]>`
      select ${sql.unsafe(AD_COLUMNS)}, case when a.format in ('carousel', 'dco') then a.raw end as raw,
             (select count(*)::int from public.ads s where s.creative_group = a.creative_group) as variants
      from public.ads a left join public.brands b on b.id = a.brand_id where a.id in ${sql(clean)}`;
    const byId = new Map(
      rows.map(({ raw, ...ad }) => {
        const media = raw ? (normalizeAdLibraryItem(raw, { source: "meta_ad_library" })?.media ?? []) : [];
        const gallery = media.filter((m) => m.type === "image").map((m) => m.url).slice(0, 8);
        return [ad.id, { ...ad, variants: Math.max(1, ad.variants), gallery: gallery.length > 1 ? gallery : [] } as FeedAd];
      }),
    );
    return clean.map((id) => byId.get(id)).filter((a): a is FeedAd => !!a);
  });
}

const SIM_STOP = new Set(
  "the and for you your with our from this that are was were will just into out off all new now get got its it's not but can has have more most best than then them they their what when who how why yes too very only also one two any".split(" "),
);

/**
 * Ads whose copy is closest to a piece of text (a hook): full-text match on the meaningful words plus trigram
 * similarity of the opening line, nudged towards long-running winners. At most 2 ads per brand for variety.
 */
export function getSimilarToText(text: string, opts: { excludeBrandId?: string | null; onlyBrandId?: string | null; excludeIds?: string[]; limit?: number } = {}): Promise<Result<(FeedAd & { opening: string | null })[]>> {
  return query(async (sql) => {
    const words = [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !SIM_STOP.has(w)))].slice(0, 10);
    const tsq = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, "") + ":*").filter((w) => w.length > 2).join(" | ");
    const limit = Math.min(Math.max(opts.limit ?? 12, 1), 48);
    const rows = await sql<(Omit<FeedAd, "gallery"> & { raw: unknown; opening: string | null })[]>`
      select * from (
        select x.*, row_number() over (partition by x.brand_id order by x.score desc) as per_brand from (
          select ${sql.unsafe(AD_COLUMNS)}, case when a.format in ('carousel', 'dco') then a.raw end as raw,
                 1 as variants,
                 coalesce(an.hook_text, split_part(coalesce(a.body_text, a.headline, ''), E'
', 1)) as opening,
                 row_number() over (partition by ${sql.unsafe(GROUP)} order by a.is_active desc, a.days_running desc nulls last) as rn,
                 (case when ${tsq.length > 0} then ts_rank(a.search_tsv, to_tsquery('simple', ${tsq || "x"})) * 2 else 0 end)
                 + extensions.similarity(lower(left(coalesce(an.hook_text, split_part(coalesce(a.body_text, a.headline, ''), E'
', 1)), 200)), lower(${text}))
                 + least(coalesce(a.days_running, 0), 180) / 900.0 as score
          from public.ads a
          join public.brands b on b.id = a.brand_id
          left join public.ad_analysis an on an.ad_id = a.id
          where b.quality = 'brand' and b.status <> 'ignored'
            and (${opts.excludeBrandId ?? null}::uuid is null or a.brand_id <> ${opts.excludeBrandId ?? null}::uuid)
            and (${opts.onlyBrandId ?? null}::uuid is null or a.brand_id = ${opts.onlyBrandId ?? null}::uuid)
            and not (a.id = any(${opts.excludeIds ?? []}::uuid[]))
            and (
              (${tsq.length > 0} and a.search_tsv @@ to_tsquery('simple', ${tsq || "x"}))
              or extensions.similarity(lower(left(coalesce(an.hook_text, split_part(coalesce(a.body_text, a.headline, ''), E'
', 1)), 200)), lower(${text})) > 0.2
            )
        ) x where x.rn = 1
      ) y where y.per_brand <= ${opts.onlyBrandId ? 1000 : 2}
      order by y.score desc limit ${limit}`;
    return rows.map(({ raw, ...ad }) => {
      const r = ad as typeof ad & { rn?: number; per_brand?: number; score?: number };
      delete r.rn;
      delete r.per_brand;
      delete r.score;
      const media = raw ? (normalizeAdLibraryItem(raw, { source: "meta_ad_library" })?.media ?? []) : [];
      const gallery = media.filter((m) => m.type === "image").map((m) => m.url).slice(0, 8);
      return { ...r, gallery: gallery.length > 1 ? gallery : [] };
    });
  });
}

/**
 * Semantic version of getSimilarToText: embeds the text (Voyage free tier, cached) and finds the nearest ad
 * creatives by cosine distance. Falls back to the word-based match when embeddings aren't available.
 */
export async function getSimilarAds(text: string, opts: { excludeBrandId?: string | null; onlyBrandId?: string | null; excludeIds?: string[]; limit?: number } = {}): Promise<Result<(FeedAd & { opening: string | null })[]>> {
  const key = process.env.VOYAGE_API_KEY;
  if (!key) return getSimilarToText(text, opts);
  const semantic = await query(async (sql) => {
    const [count] = await sql<{ n: number }[]>`select count(*)::int as n from public.ad_embeddings`;
    if ((count?.n ?? 0) < 50) return null;
    const cacheKey = `emb:${EMBED_MODEL}:${text.trim().toLowerCase().slice(0, 300)}`;
    const [hit] = await sql<{ result: number[] }[]>`select result from public.search_cache where key = ${cacheKey}`;
    let vec = hit?.result ?? null;
    if (!vec) {
      vec = (await voyageEmbed(key, [text], "query", fromPostgresJs(sql)))[0] ?? null;
      if (!vec) return null;
      await sql`insert into public.search_cache (key, provider, result) values (${cacheKey}, 'voyage', ${JSON.stringify(vec)}::text::jsonb) on conflict (key) do nothing`;
    }
    const limit = Math.min(Math.max(opts.limit ?? 12, 1), 48);
    const rows = await sql<(Omit<FeedAd, "gallery"> & { raw: unknown; opening: string | null; dist: number })[]>`
      select * from (
        select x.*, row_number() over (partition by x.brand_id order by x.dist) as per_brand from (
          select ${sql.unsafe(AD_COLUMNS)}, case when a.format in ('carousel', 'dco') then a.raw end as raw, 1 as variants,
                 coalesce(an.hook_text, split_part(coalesce(a.body_text, a.headline, ''), E'\n', 1)) as opening,
                 (e.embedding operator(extensions.<=>) ${toVector(vec!)}::extensions.vector) as dist
          from public.ad_embeddings e
          join public.ads a on a.id = e.ad_id
          join public.brands b on b.id = a.brand_id
          left join public.ad_analysis an on an.ad_id = a.id
          where b.quality = 'brand' and b.status <> 'ignored'
            and (${opts.excludeBrandId ?? null}::uuid is null or a.brand_id <> ${opts.excludeBrandId ?? null}::uuid)
            and (${opts.onlyBrandId ?? null}::uuid is null or a.brand_id = ${opts.onlyBrandId ?? null}::uuid)
            and not (a.id = any(${opts.excludeIds ?? []}::uuid[]))
          order by e.embedding operator(extensions.<=>) ${toVector(vec!)}::extensions.vector
          limit 200
        ) x
      ) y where y.per_brand <= ${opts.onlyBrandId ? 1000 : 2} order by y.dist limit ${limit}`;
    return rows.map(({ raw, dist: _d, ...ad }) => {
      void _d;
      const { per_brand: _p, ...r } = ad as typeof ad & { per_brand?: number };
      void _p;
      const media = raw ? (normalizeAdLibraryItem(raw, { source: "meta_ad_library" })?.media ?? []) : [];
      const gallery = media.filter((m) => m.type === "image").map((m) => m.url).slice(0, 8);
      return { ...r, gallery: gallery.length > 1 ? gallery : [] };
    });
  });
  if (semantic.ok && semantic.data) return { ok: true, data: semantic.data };
  return getSimilarToText(text, opts);
}
