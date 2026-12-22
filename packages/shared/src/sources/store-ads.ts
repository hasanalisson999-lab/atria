import type { Queryable } from "../db/client.ts";
import { canonicalAdIdentity, upsertAds } from "../db/repo.ts";
import { isProductAdvertiser } from "../discovery/advertisers.ts";
import { approvedAdvertiserIds, approvedProductAd } from "../discovery/approved.ts";
import { knownBrandCategory } from "../discovery/brand-category.ts";
import { isUsefulAd } from "./ad-quality.ts";
import type { NormalizedAd } from "../types.ts";

/** Persist verified Meta Ad Library creatives & media manifests collected from third-party providers. */
export async function storeAtriaAds(
  db: Queryable,
  ads: NormalizedAd[],
  opts: {
    pageId?: string;
    category?: string;
    jobId?: string;
    searchCountry?: string;
    approvedIds?: Set<string>;
    vettedDiscovery?: boolean;
    promoteProductBrands?: boolean;
  } = {},
) {
  const approved = opts.vettedDiscovery && !opts.pageId ? opts.approvedIds ?? await approvedAdvertiserIds(db, opts.category) : null;
  const verified = [
    ...new Map(
      ads
        .map(canonicalAdIdentity)
        .filter(
          (ad) =>
            ad.source === "meta_ad_library" &&
            /^\d+$/.test(ad.sourceAdId) &&
            ad.brand &&
            /^\d+$/.test(ad.brand.platformPageId) &&
            (!opts.pageId || ad.brand.platformPageId === opts.pageId) &&
            (!approved || approvedProductAd(ad, approved, opts.category)) &&
            isUsefulAd(ad),
        )
        .map((ad) => [ad.sourceAdId, ad]),
    ).values(),
  ];
  const result = await upsertAds(db, verified);
  if (verified.length && opts.searchCountry && /^[A-Z]{2}$/.test(opts.searchCountry)) {
    await db.query(
      `update public.ads set library_countries=array(select distinct unnest(library_countries || array[$2::text]))
      where source='meta_ad_library' and source_ad_id=any($1::text[]) and not($2=any(library_countries))`,
      [verified.map((ad) => ad.sourceAdId), opts.searchCountry],
    );
  }
  const media = verified.flatMap((ad) =>
    ad.media.map((m, position) => ({
      source_ad_id: ad.sourceAdId,
      type: m.type,
      position,
      source_url: m.url,
      preview_url: m.previewUrl ?? null,
    })),
  );
  if (media.length) {
    await db.query(
      `insert into public.ad_media as m (ad_id,type,position,source_url,preview_url)
      select a.id,x.type,x.position,x.source_url,x.preview_url
      from jsonb_to_recordset($1::text::jsonb) as x(source_ad_id text,type text,position int,source_url text,preview_url text)
      join public.ads a on a.source='meta_ad_library' and a.source_ad_id=x.source_ad_id
      on conflict(ad_id,type,position) do update set
        r2_key=case when split_part(m.source_url,'?',1) is distinct from split_part(excluded.source_url,'?',1) then null else m.r2_key end,
        thumbnail_r2_key=case when split_part(m.preview_url,'?',1) is distinct from split_part(excluded.preview_url,'?',1) then null else m.thumbnail_r2_key end,
        archive_attempts=case when m.source_url is distinct from excluded.source_url or m.preview_url is distinct from excluded.preview_url then 0 else m.archive_attempts end,
        archive_error=case when m.source_url is distinct from excluded.source_url or m.preview_url is distinct from excluded.preview_url then null else m.archive_error end,
        archive_retry_at=case when m.source_url is distinct from excluded.source_url or m.preview_url is distinct from excluded.preview_url then null else m.archive_retry_at end,
        source_url=excluded.source_url,preview_url=excluded.preview_url,source_updated_at=now()
      where not(public.atria_cloud_media_url(m.source_url) and not(public.atria_cloud_media_url(excluded.source_url)))`,
      [JSON.stringify(media)],
    );
  }
  if (verified.length) {
    await db.query(
      `update public.ads a set media_fingerprint=null,creative_group=null,thumb_hash=null where media_fingerprint is not null and source='meta_ad_library' and source_ad_id=any($1::text[])
      and exists(select 1 from public.ad_media m where m.ad_id=a.id and m.r2_key is null)`,
      [verified.map((a) => a.sourceAdId)],
    );
    await db.query(
      `update public.ads a set video_url='/api/ads/'||a.id||'/media/'||m.position
      from public.ad_media m where m.ad_id=a.id and m.type='video' and m.r2_key is not null and a.video_url=m.source_url
      and a.source_ad_id=any($1::text[])`,
      [verified.map((a) => a.sourceAdId)],
    );
    await db.query(
      `update public.ads a set thumbnail_url='/api/ads/'||a.id||'/media/'||m.position||case when m.type='video' then '?poster=1' else '' end
      from public.ad_media m where m.ad_id=a.id
      and ((m.type='image' and m.r2_key is not null and a.thumbnail_url=m.source_url) or (m.type='video' and m.thumbnail_r2_key is not null and a.thumbnail_url=m.preview_url))
      and a.source_ad_id=any($1::text[])`,
      [verified.map((a) => a.sourceAdId)],
    );
  }
  const approvedPages = approved ?? await approvedAdvertiserIds(db, opts.category);
  const brands = [
    ...new Set(
      verified
        .filter((a) => approvedProductAd(a, approvedPages, opts.category) || (opts.promoteProductBrands && isProductAdvertiser(a, opts.category)))
        .map((a) => a.brand!.platformPageId),
    ),
  ];
  if (brands.length) {
    await db.query(
      `update public.brands set quality='brand',category=coalesce(category,$2),
      categories=case when $2::text is null then categories else array(select distinct unnest(categories || array[$2::text])) end
      where platform='meta' and platform_page_id=any($1::text[]) and merged_into is null and status<>'ignored'`,
      [brands, opts.category ?? null],
    );
  }
  const inferredByPage = new Map<string, string>();
  for (const ad of verified) {
    if (!ad.brand?.platformPageId || inferredByPage.has(ad.brand.platformPageId)) continue;
    const cat = knownBrandCategory(ad.brand.name);
    if (cat) inferredByPage.set(ad.brand.platformPageId, cat);
  }
  if (inferredByPage.size) {
    const entries = [...inferredByPage.entries()].map(([pid, cat]) => ({ pid, cat }));
    await db.query(
      `update public.brands b set category=coalesce(b.category, x.cat),
      categories=array(select distinct unnest(coalesce(b.categories, '{}') || array[x.cat]))
      from jsonb_to_recordset($1::text::jsonb) as x(pid text, cat text)
      where b.platform='meta' and b.platform_page_id=x.pid and b.merged_into is null and b.status<>'ignored'
        and (b.category is null or not (x.cat = any(coalesce(b.categories, '{}'))))`,
      [JSON.stringify(entries)],
    );
  }
  if (opts.jobId && verified.length) {
    await db.query(
      `insert into public.scraper_job_ads(job_id,ad_id)
      select $1::uuid,id from public.ads where source='meta_ad_library' and source_ad_id=any($2::text[]) on conflict do nothing`,
      [opts.jobId, verified.map((a) => a.sourceAdId)],
    );
  }
  return result;
}
