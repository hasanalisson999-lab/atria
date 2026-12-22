import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSql, type Sql } from "../src/db/client.ts";
import { loadRootEnv } from "../src/env-file.ts";
import { adspoProvider, fromAdspo } from "../src/sources/adspo.ts";
import { normalizeAdLibraryItem } from "../src/sources/normalize/adLibrary.ts";
import { FALLBACK_PROVIDERS } from "../src/sources/providers.ts";
import { apifyProvider } from "../src/sources/providers.ts";
import { HttpError } from "../src/retry.ts";

vi.mock("server-only", () => ({}));
vi.mock("../src/media/phash.ts", () => ({ dedupeCreatives: async () => ({ hashed: 0, failed: 0, groups: 0, ads: 0 }) }));

import { getBrandList, getFeed } from "../../../apps/web/src/lib/server/ads.ts";
import { beginIngestion, jobKey, readIngestion, runIngestionStep } from "../../../apps/web/src/lib/server/ingestion.ts";
import { refreshStale } from "../../../apps/web/src/lib/server/brand-sync.ts";

loadRootEnv();
const globals = globalThis as unknown as { __signalSql?: Sql; __signalBgSql?: Sql };
class Rollback extends Error {}

async function isolated(fn: (sql: Sql) => Promise<void>) {
  const sql = createSql(process.env.DATABASE_URL!, { max: 1, appName: "discovery-regression" });
  const main = globals.__signalSql;
  const bg = globals.__signalBgSql;
  try {
    await sql.begin(async (tx) => {
      globals.__signalSql = globals.__signalBgSql = tx as unknown as Sql;
      await tx.unsafe(readFileSync(join(import.meta.dirname, "../../../supabase/migrations/0016_discovery_categories.sql"), "utf8"));
      // A live collection lease must not make mocked regression work return early. This deletion,
      // like every fixture below, is rolled back and never changes production's saved lease.
      await tx`delete from public.app_settings where key = 'ingest-lock' or key like 'ingest:%' or key like 'discovery:%'`;
      await fn(tx as unknown as Sql);
      throw new Rollback();
    }).catch((e) => { if (!(e instanceof Rollback)) throw e; });
  } finally {
    globals.__signalSql = main;
    globals.__signalBgSql = bg;
    await sql.end({ timeout: 5 });
  }
}

const creative = (page: string, name: string, id: string) => fromAdspo({ creative_id: id, brand_id: page, brand_name: name, format: "IMAGE", hd_url: "https://example.com/ad.jpg", landing_pages: ["https://example.com/product"], hook: "Wireless headphones" });

describe.skipIf(!process.env.DATABASE_URL)("Discover regressions on postgres.js (rolled back)", () => {
  beforeEach(() => {
    // Never call real scraper accounts from a database regression test.
    for (const p of FALLBACK_PROVIDERS) vi.stubEnv(p.envKey, "");
    vi.stubEnv(adspoProvider.envKey, "test");
    vi.spyOn(adspoProvider, "creditBalance").mockResolvedValue(10000);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
  it("deals different brands, preserves unseen priority after repeats, keeps pagination stable, and includes multiple categories", async () => {
    await isolated(async (sql) => {
      const token = `zzregression${randomUUID().replaceAll("-", "")}`;
      await sql.unsafe(`
        with brands as (
          insert into public.brands (platform, platform_page_id, name, quality, category, categories)
          select 'meta', $1 || i::text, $1 || ' Brand ' || i::text, 'brand', 'tech', case when i = 1 then array['tech','apparel'] else array['tech'] end
          from generate_series(1,60) i returning id, name
        )
        insert into public.ads (source, source_ad_id, brand_id, format, body_text, is_active, start_date)
        select 'meta_ad_library', b.name || j::text, b.id, 'image', $1, true, current_date from brands b cross join generate_series(1,2) j`, [token]);
      const seed = Date.now().toString(36);
      const first = await getFeed({ niche: "tech", q: token, seed, limit: 12 });
      expect(first.ok).toBe(true);
      if (!first.ok) throw new Error(first.reason);
      expect(first.data.total).toBe(60);
      expect(new Set(first.data.ads.map((a) => a.brand_id)).size).toBe(12);
      const page2 = await getFeed({ niche: "tech", q: token, seed, limit: 12, offset: 12 });
      expect(page2.ok).toBe(true);
      if (!page2.ok) throw new Error(page2.reason);
      expect(page2.data.ads.every((ad) => !first.data.ads.some((a) => a.id === ad.id))).toBe(true);
      await new Promise((r) => setTimeout(r, 5));
      const nextSeed = Date.now().toString(36);
      const next = await getFeed({ niche: "tech", q: token, seed: nextSeed, limit: 120 });
      if (!next.ok) throw new Error(next.reason);
      const oldBrands = new Set([...first.data.ads, ...page2.data.ads].map((a) => a.brand_id));
      expect(next.data.ads.slice(0,12).every((a) => !oldBrands.has(a.brand_id))).toBe(true);
      const oldAds = new Set([...first.data.ads, ...page2.data.ads].map((a) => a.id));
      expect(next.data.ads.every((a) => !oldAds.has(a.id))).toBe(true);
      expect(new Set(next.data.ads.map((a) => a.brand_id)).size).toBe(next.data.ads.length);
      const sameBatch = await getFeed({ niche: "tech", q: token, seed: nextSeed, limit: 120 });
      if (!sameBatch.ok) throw new Error(sameBatch.reason);
      expect(sameBatch.data.ads.map((a) => a.id)).toEqual(next.data.ads.map((a) => a.id));
      const apparel = await getFeed({ niche: "apparel", q: token, seed: nextSeed });
      if (!apparel.ok) throw new Error(apparel.reason);
      expect(apparel.data.total).toBe(1);
    });
  }, 60_000);

  it("resumes brand pagination and accepts a 1,000-brand job beyond the catalog", async () => {
    const fetch = vi.spyOn(adspoProvider, "fetchAds");
    try {
      await isolated(async (sql) => {
        const pid = `997${Date.now()}`;
        const [brand] = await sql<{ id: string }[]>`insert into public.brands (platform, platform_page_id, name, quality, category) values ('meta', ${pid}, 'Regression brand', 'brand', 'tech') returning id`;
        const brandId = brand!.id;
        await beginIngestion(sql, "brand", brandId);
        const initial = (await readIngestion(sql, "brand", brandId))!;
        initial.work.lookup = true;
        await sql`update public.app_settings set value = ${JSON.stringify(initial)}::text::jsonb where key = ${jobKey("brand",brandId)}`;
        fetch.mockResolvedValueOnce({ items: [creative(pid, "Regression brand", "abcdef001")], units: 1, nextCursor: "page-two" });
        fetch.mockResolvedValueOnce({ items: [creative(pid, "Regression brand", "abcdef002")], units: 1, nextCursor: null });
        expect(await runIngestionStep(jobKey("brand",brandId))).toBe(true);
        const saved = (await readIngestion(sql, "brand",brandId))!;
        expect(saved.work.pages[0]?.cursor).toBe("page-two");
        expect(saved.newAds).toBe(1);
        expect(await runIngestionStep(jobKey("brand",brandId))).toBe(true);
        expect(fetch.mock.calls[1]?.[1]).toMatchObject({ cursor: "page-two", singlePage: true });
        expect(await runIngestionStep(jobKey("brand",brandId))).toBe(true);
        expect(await readIngestion(sql, "brand",brandId)).toMatchObject({ state: "done", newAds: 2 });
        await beginIngestion(sql, "category", "tech",1000);
        const category = (await readIngestion(sql, "category","tech"))!;
        expect(category.total).toBe(1000);
        category.work.catalog = [];
        category.work.pending = [normalizeAdLibraryItem(creative(pid + "9", "New technology brand", "abcdef003"), { source: "meta_ad_library" })!];
        await sql`update public.app_settings set value = ${JSON.stringify(category)}::text::jsonb where key = ${jobKey("category","tech")}`;
        expect(await runIngestionStep(jobKey("category","tech"))).toBe(true);
        expect(await readIngestion(sql, "category","tech")).toMatchObject({ total: 1000, added: ["New technology brand"], state: "running" });
        const more = (await readIngestion(sql, "category","tech"))!;
        more.work.pending = [normalizeAdLibraryItem(creative(pid + "8", "New technology brand", "abcdef004"), { source: "meta_ad_library" })!];
        await sql`update public.app_settings set value = ${JSON.stringify(more)}::text::jsonb where key = ${jobKey("category","tech")}`;
        expect(await runIngestionStep(jobKey("category","tech"))).toBe(true);
        expect((await readIngestion(sql,"category","tech"))?.added).toHaveLength(1);
        const [regional] = await sql<{ merged_into: string | null }[]>`select merged_into from public.brands where platform_page_id = ${pid + "8"}`;
        expect(regional?.merged_into).toBeTruthy();
      });
    } finally { fetch.mockRestore(); }
  }, 60_000);

  it("gives every brand a turn when one brand has many unseen ads", async () => {
    await isolated(async (sql) => {
      const token = `zzvariety${randomUUID().replaceAll("-", "")}`;
      await sql.unsafe(`
        with brands as (
          insert into public.brands (platform, platform_page_id, name, quality, category)
          select 'meta', $1 || i::text, $1 || ' Brand ' || i::text, 'brand', 'tech'
          from generate_series(1,5) i returning id, name
        )
        insert into public.ads (source, source_ad_id, brand_id, format, body_text, is_active, start_date)
        select 'meta_ad_library', b.name || j::text, b.id, 'image', $1, true, current_date
        from brands b cross join generate_series(1,20) j
        where b.name = $1 || ' Brand 1' or j = 1`, [token]);
      await sql`insert into public.feed_history (seed, grp, brand_id, shown_at)
        select 'previous', a.id::text, a.brand_id, now() - interval '10 minutes' from public.ads a join public.brands b on b.id = a.brand_id
        where a.body_text = ${token} and b.name <> ${token + ' Brand 1'}`;
      const first = await getFeed({ niche: "tech", q: token, seed: Date.now().toString(36), limit: 5 });
      if (!first.ok) throw new Error(first.reason);
      expect(first.data.total).toBe(5);
      expect(new Set(first.data.ads.map((a) => a.brand_id)).size).toBe(5);
      expect(first.data.ads[0]?.brand_name).toBe(token + " Brand 1");
    });
  }, 60_000);

  it("refreshes the selected category including secondary memberships and imports previously missing older ads", async () => {
    const fetch = vi.spyOn(adspoProvider, "fetchAds");
    try {
      await isolated(async (sql) => {
        const pid = `996${Date.now()}`;
        const category = `zz${randomUUID()}`;
        const [brand] = await sql<{ id: string }[]>`insert into public.brands (platform, platform_page_id, name, quality, category, categories) values ('meta', ${pid}, 'Refresh regression', 'brand', 'footwear', ${[category]}) returning id`;
        const old = creative(pid,"Refresh regression","abcde777");
        old.start_date = "2000-01-01";
        fetch.mockResolvedValueOnce({ items:[old],units:1 });
        expect(await refreshStale(sql,{category,max:4})).toBe(1);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0]?.[1].pageId).toBe(pid);
        const [ad] = await sql<{ start_date: string }[]>`select start_date::text as start_date from public.ads where brand_id = ${brand!.id}`;
        expect(ad?.start_date).toBe("2000-01-01");
        expect(await refreshStale(sql,{category,max:4})).toBe(0);
        expect(fetch).toHaveBeenCalledTimes(1);
      });
    } finally { fetch.mockRestore(); }
  }, 60_000);

  it("saves timeout progress, delays its retry, and resumes the same provider cursor", async () => {
    const fetch = vi.spyOn(adspoProvider, "fetchAds");
    await isolated(async (sql) => {
      const pid = `995${Date.now()}`;
      const [brand] = await sql<{ id: string }[]>`insert into public.brands (platform, platform_page_id, name, quality, category) values ('meta', ${pid}, 'Retry regression', 'brand', 'tech') returning id`;
      const id = brand!.id;
      await beginIngestion(sql, "brand", id);
      const initial = (await readIngestion(sql, "brand", id))!;
      initial.work.lookup = true;
      initial.work.pages[0]!.provider = "adspo";
      initial.work.pages[0]!.cursor = "saved-page";
      await sql`update public.app_settings set value = ${JSON.stringify(initial)}::text::jsonb where key = ${jobKey("brand", id)}`;
      fetch.mockRejectedValueOnce(new DOMException("The operation timed out", "TimeoutError"));
      fetch.mockResolvedValueOnce({ items: [creative(pid, "Retry regression", "abcdef005")], units: 1, nextCursor: null });
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      const retry = (await readIngestion(sql, "brand", id))!;
      expect(retry).toMatchObject({ state: "running", retries: 1, newAds: 0 });
      expect(retry.retryAt).toBeGreaterThan(Date.now());
      expect(retry.work.pages[0]).toMatchObject({ provider: "adspo", cursor: "saved-page" });
      expect(await runIngestionStep(jobKey("brand", id))).toBe(false);
      expect(fetch).toHaveBeenCalledTimes(1);
      retry.retryAt = 0;
      await sql`update public.app_settings set value = ${JSON.stringify(retry)}::text::jsonb where key = ${jobKey("brand", id)}`;
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      expect(fetch.mock.calls[1]?.[1]).toMatchObject({ cursor: "saved-page", singlePage: true });
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      expect(await readIngestion(sql, "brand", id)).toMatchObject({ state: "done", retries: 0, newAds: 1 });
    });
  }, 60_000);

  it("switches an exhausted scraper to a fresh cursor and upserts overlapping ads", async () => {
    const primary = vi.spyOn(adspoProvider, "fetchAds");
    const fallback = vi.spyOn(apifyProvider, "fetchAds");
    vi.stubEnv(apifyProvider.envKey, "test");
    vi.spyOn(apifyProvider, "available").mockResolvedValue(true);
    await isolated(async (sql) => {
      const pid = `994${Date.now()}`;
      const [brand] = await sql<{ id: string }[]>`insert into public.brands (platform, platform_page_id, name, quality, category) values ('meta', ${pid}, 'Fallback regression', 'brand', 'tech') returning id`;
      const id = brand!.id;
      await beginIngestion(sql, "brand", id);
      const initial = (await readIngestion(sql, "brand", id))!;
      initial.work.lookup = true;
      await sql`update public.app_settings set value = ${JSON.stringify(initial)}::text::jsonb where key = ${jobKey("brand", id)}`;
      const first = creative(pid, "Fallback regression", "abcdef006");
      primary.mockResolvedValueOnce({ items: [first], units: 1, nextCursor: "primary-page" });
      primary.mockRejectedValueOnce(new HttpError(429, "No credits left"));
      fallback.mockResolvedValueOnce({ items: [first, creative(pid, "Fallback regression", "abcdef007")], units: 1, nextCursor: "vault-page" });
      fallback.mockResolvedValueOnce({ items: [], units: 1, nextCursor: null });
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      expect(fallback.mock.calls[0]?.[1].cursor).toBeUndefined();
      const switched = (await readIngestion(sql, "brand", id))!;
      expect(switched.work.pages[0]).toMatchObject({ provider: "apify", cursor: "vault-page", exhaustedProviders: ["adspo"], cursors: ["vault-page"] });
      expect(switched.newAds).toBe(2);
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      expect(fallback.mock.calls[1]?.[1].cursor).toBe("vault-page");
      expect(await runIngestionStep(jobKey("brand", id))).toBe(true);
      expect(await readIngestion(sql, "brand", id)).toMatchObject({ state: "done", newAds: 2, providers: ["adspo", "apify"] });
      const [count] = await sql<{ n: number }[]>`select count(*)::int as n from public.ads where brand_id = ${id}`;
      expect(count?.n).toBe(2);
    });
  }, 60_000);

  it("imports many brands in one step and reuses unused results for the next request", async () => {
    const fetch = vi.spyOn(adspoProvider, "fetchAds");
    await isolated(async (sql) => {
      await beginIngestion(sql, "category", "skincare", 10);
      const job = (await readIngestion(sql, "category", "skincare"))!;
      job.work.pending = Array.from({length:20},(_,i)=>normalizeAdLibraryItem(creative(`991${Date.now()}${i}`,`Batch skincare brand ${i}`,`abc010${i.toString(16)}`),{source:"meta_ad_library"})!);
      await sql`update public.app_settings set value=${JSON.stringify(job)}::text::jsonb where key=${jobKey("category","skincare")}`;
      expect(await runIngestionStep(jobKey("category","skincare"))).toBe(true);
      expect(await readIngestion(sql,"category","skincare")).toMatchObject({state:"done",newAds:10});
      expect((await readIngestion(sql,"category","skincare"))!.added).toHaveLength(10);
      await beginIngestion(sql,"category","skincare",10);
      expect(await runIngestionStep(jobKey("category","skincare"))).toBe(true);
      expect((await readIngestion(sql,"category","skincare"))!.added).toHaveLength(10);
      expect(fetch).not.toHaveBeenCalled();
    });
  },60_000);

  it("makes every one of 1,000 brands browsable and keeps feed pages free of repeated brands",async()=>{
    await isolated(async(sql)=>{
      const token=`zzthousand${randomUUID().replaceAll('-','')}`;
      await sql.unsafe(`with b as (
        insert into public.brands(platform,platform_page_id,name,quality,category)
        select 'meta',$1 || i::text,$1 || ' Brand ' || i::text,'brand','skincare' from generate_series(1,1000) i returning id,name
      ) insert into public.ads(source,source_ad_id,brand_id,format,body_text)
        select 'meta_ad_library',name,id,'image',$1 from b`,[token]);
      const all=[];
      for(const offset of [0,300,600,900]){
        const page=await getBrandList('skincare',{offset,limit:300,q:token});
        if(!page.ok)throw new Error(page.reason);
        all.push(...page.data);
      }
      expect(all).toHaveLength(1000);
      expect(new Set(all.map(b=>b.id)).size).toBe(1000);
      const seed=Date.now().toString(36);
      const first=await getFeed({niche:'skincare',q:token,seed,limit:48});
      const second=await getFeed({niche:'skincare',q:token,seed,limit:48,offset:48});
      if(!first.ok||!second.ok)throw new Error('Feed unavailable');
      expect(first.data.total).toBe(1000);
      expect(new Set([...first.data.ads,...second.data.ads].map(a=>a.brand_id)).size).toBe(96);
    });
  },60_000);

  it("keeps Discover limited to Facebook, Instagram and TikTok ad libraries", async () => {
    await isolated(async sql => {
      const token = `zzplatform${randomUUID().replaceAll('-','')}`;
      for (const [platform, source, placement] of [['meta','meta_ad_library','facebook'],['meta','meta_ad_library','instagram'],['tiktok','tiktok_ad_library','tiktok'],['meta','organic_posts','facebook'],['meta','meta_ad_library','messenger']] as const) {
        const [brand] = await sql<{id:string}[]>`insert into public.brands(platform,platform_page_id,name,quality,category) values(${platform},${token+source+placement},${token+source+placement},'brand','tech') returning id`;
        await sql`insert into public.ads(source,source_ad_id,brand_id,format,body_text,platforms) values(${source},${token+source+placement},${brand!.id},'image',${token},${[placement]})`;
      }
      const all = await getFeed({niche:'tech',q:token});
      const meta = await getFeed({niche:'tech',q:token,platform:'meta'});
      const tiktok = await getFeed({niche:'tech',q:token,platform:'tiktok'});
      expect(all.ok && all.data.total).toBe(3);
      expect(meta.ok && meta.data.total).toBe(2);
      expect(tiktok.ok && tiktok.data.total).toBe(1);
    });
  },60_000);

  it("moves brand discovery to a fallback after two pages contain only known brands", async () => {
    const primary = vi.spyOn(adspoProvider,'fetchAds');
    const fallback = vi.spyOn(apifyProvider,'fetchAds');
    vi.stubEnv(apifyProvider.envKey,'test');
    vi.spyOn(apifyProvider,'available').mockResolvedValue(true);
    await isolated(async sql => {
      const pid = `990${Date.now()}`;
      await sql`insert into public.brands(platform,platform_page_id,name,quality,category) values('meta',${pid},'Known headphones brand','brand','tech')`;
      primary.mockResolvedValueOnce({items:[creative(pid,'Known headphones brand','abcd2001')],units:1,nextCursor:null});
      primary.mockResolvedValueOnce({items:[creative(pid,'Known headphones brand','abcd2002')],units:1,nextCursor:null});
      fallback.mockResolvedValueOnce({items:[creative(pid+'9','New headphones brand','abcd2003')],units:1,nextCursor:null});
      await beginIngestion(sql,'category','tech',1);
      for(let i=0;i<3;i++) expect(await runIngestionStep(jobKey('category','tech'))).toBe(true);
      expect(primary).toHaveBeenCalledTimes(2);
      expect(fallback).toHaveBeenCalledTimes(1);
      expect(await readIngestion(sql,'category','tech')).toMatchObject({state:'done',added:['New headphones brand']});
    });
  },60_000);
});
