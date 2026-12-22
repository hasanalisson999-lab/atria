import type { Queryable } from "../db/client.ts";
import type { NormalizedAd } from "../types.ts";
import { CATEGORIES } from "./catalog.ts";
import { isProductAdvertiser, NON_PRODUCT_PAGE_CATEGORY } from "./advertisers.ts";
import { normalizeAdLibraryItem } from "../sources/normalize/adLibrary.ts";

const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
export const APPROVED_BRAND_NAMES = [...new Set(CATEGORIES.flatMap(category => category.brands.map(brand => normalized(brand.name))))];
const catalogNames = new Set(APPROVED_BRAND_NAMES);

/** Known brands span all sizes. Unknown shops require a deliberate Track action. */
export async function approvedAdvertiserIds(db: Queryable, category?: string): Promise<Set<string>> {
  const rows = await db.query<{ platform_page_id: string }>(`select platform_page_id from public.brands
    where platform='meta' and status<>'ignored' and merged_into is null
    and (status='tracked' or (quality='brand' and regexp_replace(lower(name),'[^a-z0-9]','','g')=any($1::text[])))
    and ($2::text is null or category=$2 or $2=any(categories))`, [APPROVED_BRAND_NAMES, category ?? null]);
  return new Set(rows.map(row => row.platform_page_id));
}

export function approvedProductAd(ad: NormalizedAd, ids: Set<string>, category?: string): boolean {
  if (!ad.brand || NON_PRODUCT_PAGE_CATEGORY.test(ad.brand.category ?? "")) return false;
  // Exact verified identities work for every language, including ads without a landing page.
  if (ids.has(ad.brand.platformPageId)) return true;
  if (!isProductAdvertiser(ad)) return false;
  const name = normalized(ad.brand.name);
  if (!catalogNames.has(name)) return false;
  if (category && !CATEGORIES.find(c => c.id === category)?.brands.some(b => normalized(b.name) === name)) return false;
  // A matching catalog name must also link to its own branded domain.
  // Exact saved page identities can link to retailers or a parent company's site.
  const labels = ad.landingDomain!.toLowerCase().split(".");
  const countrySuffix = labels.at(-1)?.length === 2 && /^(co|com|net|org)$/.test(labels.at(-2) ?? "");
  const stem = normalized(labels.at(countrySuffix ? -3 : -2) ?? "");
  return stem === name || stem.startsWith(name) && /^(run|running|shoes|footwear|sport|sports|beauty|skin|skincare|usa|us|eu|uk|official|store|shop|global|co|hq)$/.test(stem.slice(name.length));
}

/** Verify existing native ads locally; never wait for a supplier to rediscover saved brands. */
export async function promoteSavedCategoryBrands(db: Queryable, category: string, country = "ALL", limit = 100): Promise<{id: string; name: string}[]> {
  const names = CATEGORIES.find(c => c.id === category)?.brands.map(b => normalized(b.name)) ?? [];
  if (!names.length || limit < 1) return [];
  const rows = await db.query<{ id: string; name: string; platform_page_id: string; raw: unknown; trusted: boolean }>(`
    select b.id,b.name,b.platform_page_id,e.raw,(b.status='tracked' or b.quality='brand') as trusted
    from public.brands b cross join lateral (
      select distinct on (a.landing_domain) a.raw,a.landing_domain,a.last_seen_at
      from public.ads a where a.brand_id=b.id and a.source='meta_ad_library' and a.library_ad_id is not null
        and ($3::text='ALL' or $3=any(a.countries) or $3=any(a.library_countries))
      order by a.landing_domain,a.last_seen_at desc limit 12
    ) e
    where b.platform='meta' and b.platform_page_id ~ '^[0-9]+$' and b.merged_into is null and b.status<>'ignored'
      and regexp_replace(lower(b.name),'[^a-z0-9]','','g')=any($1::text[])
      and (b.quality<>'brand' or (b.category is distinct from $2 and not $2=any(b.categories)))
      -- Legacy name merges can attach another advertiser's ads. Those rows need identity repair,
      -- not promotion merely because one of their ads has a branded landing page.
      and not exists (select 1 from public.ads a where a.brand_id=b.id and a.source='meta_ad_library'
        and coalesce(a.raw->>'page_id',a.raw->>'pageID',a.raw->>'pageId',a.raw->'snapshot'->>'page_id',a.raw->'snapshot'->>'pageId') is distinct from b.platform_page_id)
    order by b.id`, [names, category, country]);
  const ids = new Set<string>();
  for (const row of rows) {
    const ad = normalizeAdLibraryItem(row.raw, { source: "meta_ad_library" });
    if (ad?.brand?.platformPageId !== row.platform_page_id || normalized(ad.brand.name) !== normalized(row.name)
      || !approvedProductAd(ad, row.trusted ? new Set([row.platform_page_id]) : new Set(), category)) continue;
    if (ids.size < limit) ids.add(row.id);
  }
  if (!ids.size) return [];
  return db.query<{ id: string; name: string }>(`update public.brands set quality='brand',is_curated=true,
    tier=coalesce(tier,'challenger'),category=coalesce(category,$2),categories=array(select distinct unnest(categories || array[$2::text]))
    where id=any($1::uuid[]) and merged_into is null and status<>'ignored'
      and (quality<>'brand' or (category is distinct from $2 and not $2=any(categories))) returning id,name`, [[...ids], category]);
}

export async function discoverSavedCategoryBrands(db: Queryable, category: string, country = "ALL", limit = 100): Promise<string[]> {
  return (await promoteSavedCategoryBrands(db, category, country, limit)).map(brand => brand.name);
}
