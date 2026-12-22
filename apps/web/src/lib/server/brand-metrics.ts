import "server-only";
import { revalidateTag } from "next/cache";
import { getBackgroundSql,isUnavailable } from "./db";

/** Refresh derived summaries after collection; concurrent refresh leaves readers unblocked. */
export async function refreshBrandMetrics(force = false) {
  const sql=getBackgroundSql();
  if(isUnavailable(sql))return;
  await sql`select atria_performance_cache.refresh_brand_directory_metrics(${force})`;
  revalidateTag("brand-directory", { expire: 0 });
  revalidateTag("ad-library", { expire: 0 });
}
