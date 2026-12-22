import { loadRootEnv } from "@signal/shared/env-file";
import { createSql, fromPostgresJs } from "@signal/shared/db";
import { FALLBACK_PROVIDERS, providerUsage } from "../../packages/shared/src/sources/providers.ts";

loadRootEnv();
const sql = createSql(process.env.DATABASE_URL!, { max: 1, appName: "discovery-audit" });
try {
  const categories = await sql`select b.category, count(distinct b.id)::int as brands, count(distinct coalesce(a.creative_group,a.id::text))::int as creatives from public.brands b left join public.ads a on a.brand_id=b.id where b.quality='brand' and b.merged_into is null and b.status <> 'ignored' group by 1 order by 1`;
  console.log("Categories:", JSON.stringify(categories));
  const usage = [];
  for (const p of FALLBACK_PROVIDERS.filter((p) => p.paginated)) usage.push({ provider:p.id, configured:!!process.env[p.envKey], used:await providerUsage(fromPostgresJs(sql),p), allowance:p.free.units });
  console.log("Source usage:",JSON.stringify(usage));
  const jobs = await sql`select key, value->>'state' as state, value->>'total' as target, value->>'ads' as ads, value->>'error' as error from public.app_settings where key like 'ingest:%'`;
  console.log("Collection jobs:", JSON.stringify(jobs));
} finally { await sql.end({timeout:5}); }

