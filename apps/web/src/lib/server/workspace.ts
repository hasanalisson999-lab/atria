import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { LOGO_SQL } from "./ads";
import { query } from "./db";

export interface WorkspaceBrand {
  id: string;
  name: string;
  domain: string | null;
  logo_url: string | null;
  logo_small: string | null;
  new7: number;
}
export interface Workspace {
  brands: WorkspaceBrand[];
}

/** Followed brands for the sidebar, the ones with the most new ads this week first. */
async function followedBrands() {
  "use cache: remote";
  cacheTag("ad-library");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  return query(
    (sql) => sql<WorkspaceBrand[]>`
      select b.id, b.name, coalesce(nullif(b.website_domain, ''), m.domain) as domain,
             ${sql.unsafe(LOGO_SQL)} as logo_url, b.logo_url as logo_small, coalesce(m.new_7d, 0)::int as new7
      from public.brands b left join atria_performance_cache.brand_directory_metrics m on m.brand_id = b.id
      where b.status = 'tracked' and b.merged_into is null
      order by coalesce(m.new_7d, 0) desc, b.name`,
  );
}

/** What the sidebar needs. A failed read leaves it empty; the pages report the error themselves. */
export async function getWorkspace(): Promise<Workspace> {
  const brands = await followedBrands();
  return { brands: brands.ok ? brands.data : [] };
}
