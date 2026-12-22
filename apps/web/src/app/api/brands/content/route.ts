import { getSql, isUnavailable } from "@/lib/server/db";
import { LOGO_SQL, type FeedAd } from "@/lib/server/ads";
import { normalizeAdLibraryItem } from "@signal/shared";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Returns a rich, diverse multi-brand content showcase (prioritizing fresh videos + varied creatives)
 * for the exact brands currently shown on a Brands directory page.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const rawIds = (sp.get("ids") ?? "").split(",").map((s) => s.trim()).filter((id) => UUID.test(id)).slice(0, 16);
  const filter = sp.get("filter") === "video" ? "video" : sp.get("filter") === "newest" ? "newest" : "all";
  if (!rawIds.length) return Response.json({ ads: [] });

  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });

  const liveUrl = (col: string) =>
    `(nullif(${col}, '') is not null and coalesce(lower(substring(${col} from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint))`;

  // Pick up to 3 varied creatives per brand (prioritizing fresh videos first, then diverse formats).
  const rows = await sql<(Omit<FeedAd, "gallery"> & { raw: unknown; br: number })[]>`
    with ranked as (
      select
        a.id, a.source_ad_id, a.format::text as format, a.body_text, a.headline, a.cta, a.landing_url, a.landing_domain,
        a.start_date::text as start_date, a.is_active, a.days_running, a.variations_count, a.platforms,
        array(select distinct x from unnest(coalesce(a.countries,'{}') || coalesce(a.library_countries,'{}')) x where x ~ '^[A-Z]{2}$') as countries,
        coalesce(case when ${sql.unsafe(liveUrl("a.thumbnail_url"))} then a.thumbnail_url end,
          (select case when ${sql.unsafe(liveUrl("m.preview_url"))} then m.preview_url else m.source_url end from public.ad_media m where m.ad_id=a.id and
            (${sql.unsafe(liveUrl("m.preview_url"))} or (m.type='image' and ${sql.unsafe(liveUrl("m.source_url"))})) order by m.position limit 1)) as thumbnail_url,
        coalesce((select '/api/ads/' || m.ad_id || '/media/' || m.position from public.ad_media m where m.ad_id=a.id and m.type='video' and m.r2_key is not null order by m.position limit 1),
          case when ${sql.unsafe(liveUrl("a.video_url"))} then a.video_url end,
          (select m.source_url from public.ad_media m where m.ad_id=a.id and m.type='video' and ${sql.unsafe(liveUrl("m.source_url"))} order by m.position limit 1)) as video_url,
        (select '/api/ads/' || m.ad_id || '/media/' || m.position || case when m.thumbnail_r2_key is not null then '?poster=1' else '' end
         from public.ad_media m where m.ad_id = a.id and (m.thumbnail_r2_key is not null or (m.type = 'image' and m.r2_key is not null))
         order by m.position limit 1) as saved_preview_url,
        b.id as brand_id, b.name as brand_name, ${sql.unsafe(LOGO_SQL)} as brand_logo, b.logo_url as brand_logo_small, b.status::text as brand_status,
        false as has_analysis,
        1 as variants,
        case when a.format in ('carousel','dco') then a.raw end as raw,
        row_number() over (
          partition by a.brand_id
          order by
            ${filter === "newest"
              ? sql`a.start_date desc nulls last, (a.format = 'video') desc, a.is_active desc`
              : sql`(a.format = 'video') desc, a.is_active desc, a.start_date desc nulls last, a.days_running desc nulls last`},
            a.id
        ) as br
      from public.ads a
      join public.brands b on b.id = a.brand_id
      where a.brand_id = any(${rawIds}::uuid[])
        and a.source in ('meta_ad_library', 'tiktok_ad_library')
        and (${sql.unsafe(liveUrl("a.thumbnail_url"))} or ${sql.unsafe(liveUrl("a.video_url"))})
        ${filter === "video" ? sql`and a.format = 'video'` : sql``}
    )
    select * from ranked
    where br <= 3
    order by br asc, start_date desc nulls last
    limit 36
  `;

  const ads: FeedAd[] = rows.map(({ raw, br: _br, ...rest }) => {
    void _br;
    const media = raw ? (normalizeAdLibraryItem(raw, { source: "meta_ad_library" })?.media ?? []) : [];
    const gallery = media.filter((m) => m.type === "image").map((m) => m.url).slice(0, 8);
    return { ...rest, gallery: gallery.length > 1 ? gallery : [] };
  });

  return Response.json({ ads }, { headers: { "Cache-Control": "private, max-age=60" } });
}
