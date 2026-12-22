
import { loadRootEnv } from "@signal/shared/env-file";
import { createSql, fromPostgresJs, upsertAds } from "@signal/shared/db";
import { FALLBACK_PROVIDERS, fetchWithFallback } from "../../packages/shared/src/sources/providers.ts";

loadRootEnv();
const sql = createSql(process.env.DATABASE_URL!, { max:1, appName:"scraper-connection-check" });
const db = fromPostgresJs(sql);
let failed = false;
try {
 for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ["sociavault","scrapebadger"]) {
  const provider = FALLBACK_PROVIDERS.find((p) => p.id === id)!;
  try {
   const balance = await provider.creditBalance!(process.env[provider.envKey]!);
   console.log(`${provider.label}: authenticated, ${balance} credits available`);
   const result = await fetchWithFallback(db,{ q:"running shoes",country:"US",limit:1,singlePage:true },{providers:[provider],jobId:"connection-check"});
   if (!result.provider || !result.ads.length) throw new Error(result.tried.map((p)=>p.outcome).join("; ") || "No usable ads returned");
   const stored = await upsertAds(db,result.ads);
   const status = {ok:true,checkedAt:new Date().toISOString(),ads:result.ads.length,newAds:stored.inserted,balanceBefore:balance,balanceAfter:await provider.creditBalance!(process.env[provider.envKey]!)};
   await sql`insert into public.search_cache(key,provider,result) values (${`connection:${id}`},${id},${JSON.stringify(status)}::text::jsonb) on conflict(key) do update set result=excluded.result,created_at=now()`;

   console.log(`${provider.label}: verified ${status.ads} real ads, ${status.newAds} new stored, ${status.balanceAfter} credits remaining`);
  } catch (e) {
   failed = true;
   console.error(`${provider.label}: ${e instanceof Error ? e.message : "Connection failed"}`);
  }
 }
} finally {await sql.end({timeout:5});}
if (failed) process.exitCode=1;

