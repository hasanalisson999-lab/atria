import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { vector } from "@electric-sql/pglite-pgvector";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fromPglite, type Queryable, type Sql } from "../src/db/client.ts";
import { loadMigrations, migratePglite } from "../src/db/migrate.ts";
import { discoverSavedCategoryBrands } from "../src/discovery/approved.ts";
import { FALLBACK_PROVIDERS } from "../src/sources/providers.ts";
import { adspoProvider } from "../src/sources/adspo.ts";
import { HttpError } from "../src/retry.ts";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/lib/server/db", () => ({ getBackgroundSql: () => sql, isUnavailable: () => false }));
vi.mock("@/lib/server/brand-sync", () => ({ findPages: vi.fn() }));
import { beginIngestion, jobKey, readIngestion, runIngestionStep } from "../../../apps/web/src/lib/server/ingestion.ts";
import { findPages } from "../../../apps/web/src/lib/server/brand-sync.ts";

let pg: PGlite;
let db: Queryable;
let sql: Sql;
beforeAll(async () => {
  pg = new PGlite({ extensions: { vector, pg_trgm } });
  await pg.exec("create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select null::uuid$$; create role anon; create role authenticated;");
  await migratePglite(pg, loadMigrations(join(import.meta.dirname, "../../../supabase/migrations")));
  db = fromPglite(pg);
  const tagged = (parts: TemplateStringsArray, ...values: unknown[]) => db.query(parts.reduce((q, part, i) => q + (i ? `$${i}` : "") + part, ""), values);
  sql = Object.assign(tagged, { unsafe: db.query.bind(db) }) as unknown as Sql;
}, 60_000);
afterAll(async () => { await pg?.close(); });
beforeEach(async () => {
  await pg.exec("truncate public.brands cascade; truncate public.app_settings; truncate public.cost_ledger;");
  for (const p of FALLBACK_PROVIDERS) {
    vi.stubEnv(p.envKey, "");
    vi.spyOn(p, "fetchAds").mockRejectedValue(new Error("Unexpected slow source"));
  }
  vi.stubEnv(adspoProvider.envKey, "fixture");
  vi.spyOn(adspoProvider, "creditBalance").mockResolvedValue(10000);
  vi.mocked(findPages).mockReset().mockResolvedValue({ pages: [], source: "adspo", cached: false });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

let sequence = 980000;
async function saved(name: string, domain: string, country = "US", nativePage?: string) {
  const pid = String(++sequence);
  const raw = { ad_archive_id: String(++sequence), page_id: nativePage ?? pid, page_name: name, snapshot: { body: { text: "New running shoes" }, link_url: `https://${domain}/product`, images: [{ original_image_url: "https://example.com/original.jpg" }] } };
  const [brand] = await db.query<{ id: string }>("insert into public.brands(platform,platform_page_id,name,quality) values ('meta',$1,$2,'unknown') returning id", [pid, name]);
  await db.query("insert into public.ads(source,source_ad_id,brand_id,raw,landing_domain,library_countries) values ('meta_ad_library',$1,$2,$3::jsonb,$4,$5::text[])", [raw.ad_archive_id, brand!.id, JSON.stringify(raw), domain, [country]]);
  return brand!.id;
}

describe("fast verified brand discovery", () => {
  it.each([["latest", 1], ["full", 2]] as const)("uses %s brand collection without buying the same library from another supplier", async (mode, calls) => {
    const id = await saved("HOKA", "hoka.com");
    const [brand] = await db.query<{ platform_page_id: string }>("select platform_page_id from public.brands where id=$1", [id]);
    const raw = { ad_archive_id: "928019", page_id: brand!.platform_page_id, page_name: "HOKA", snapshot: { body: "Running shoes" } };
    vi.mocked(adspoProvider.fetchAds)
      .mockResolvedValueOnce({ units: 1, items: [raw], nextCursor: "older-ads" })
      .mockResolvedValueOnce({ units: 1, items: [] });
    const fallback = FALLBACK_PROVIDERS.find(p => p.id === "foreplay")!;
    vi.stubEnv(fallback.envKey, "fixture");
    vi.spyOn(fallback, "creditBalance").mockResolvedValue(1000);
    // Isolate the Meta credit ledger from the independent TikTok part of a full collection.
    await beginIngestion(sql, "brand", id, 1, {}, undefined, mode);
    const key = jobKey("brand", id);
    if (mode === "full") await db.query("update public.app_settings set value=jsonb_set(value,'{tiktok}', $2::jsonb) where key=$1", [key, JSON.stringify({ pages: 1, ads: 0, done: true })]);
    for (let step = 0; step < 4 && await runIngestionStep(key); step++) { /* Drain this job only. */ }
    expect(await readIngestion(sql, "brand", id)).toMatchObject({ state: "done", newAds: 1, providers: ["adspo"] });
    expect(adspoProvider.fetchAds).toHaveBeenCalledTimes(calls);
    expect(fallback.fetchAds).not.toHaveBeenCalled();
    expect(await db.query("select sum(units)::int as n from public.cost_ledger")).toEqual([{ n: calls }]);
  });
  it("resumes the supplier cursor when a full sync joins an in-flight scheduled refresh", async () => {
    const id = await saved("HOKA", "hoka.com");
    const key = jobKey("brand", id);
    const [brand] = await db.query<{ platform_page_id: string }>("select platform_page_id from public.brands where id=$1", [id]);
    const raw = { ad_archive_id: "928020", page_id: brand!.platform_page_id, page_name: "HOKA", snapshot: { body: "Running shoes" } };
    vi.mocked(adspoProvider.fetchAds).mockImplementationOnce(async () => {
      await beginIngestion(sql, "brand", id, 100, {}, undefined, "full");
      return { units: 1, items: [raw], nextCursor: "older-ads" };
    });
    await beginIngestion(sql, "brand", id, 1, {}, undefined, "latest");
    expect(await runIngestionStep(key)).toBe(true);
    expect(await readIngestion(sql, "brand", id)).toMatchObject({ state: "running", fullCollection: true, pagesDone: 0, work: { pages: [{ cursor: "older-ads" }] } });
    expect(adspoProvider.fetchAds).toHaveBeenCalledTimes(1);
  });
  it("collects Meta and TikTok ads for a brand without mixing their identities", async () => {
    const id = await saved("Mount to Coast", "mounttocoast.com");
    const [brand] = await db.query<{ platform_page_id: string }>("select platform_page_id from public.brands where id=$1", [id]);
    vi.stubEnv("APISH_API_KEY", "fixture");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      ads: [{ id: "928011", advertiser: "Mount to Coast", status: "active", videos: [{ url: "https://example.com/ad.mp4" }] }],
      credits_used: 2,
    })));
    vi.mocked(adspoProvider.fetchAds).mockResolvedValueOnce({ units: 1, items: [{
      ad_archive_id: "928010", page_id: brand!.platform_page_id, page_name: "Mount to Coast",
      snapshot: { images: [{ original_image_url: "https://example.com/ad.jpg" }] },
    }] });
    await beginIngestion(sql, "brand", id, 100, {}, undefined, "full");
    const key = jobKey("brand", id);
    expect(await runIngestionStep(key)).toBe(true);
    expect(await runIngestionStep(key)).toBe(false);
    expect(await readIngestion(sql, "brand", id)).toMatchObject({ state: "done", newAds: 2, tiktok: { ads: 1, pages: 1, done: true } });
    expect(await db.query("select source,brand_id from public.ads where source_ad_id in ('928010','928011') order by source")).toEqual([
      { source: "meta_ad_library", brand_id: id },
      { source: "tiktok_ad_library", brand_id: id },
    ]);
  });
  it("starts a fresh creative pass after exhausting an exact advertiser", async () => {
    const id = await saved("Mount to Coast", "mounttocoast.com");
    await db.query("update public.brands set quality='brand',status='tracked',category='footwear' where id=$1", [id]);
    const [brand] = await db.query<{ platform_page_id: string }>("select platform_page_id from public.brands where id=$1", [id]);
    const scope = { country: "DE", brandId: id };
    const key = jobKey("creatives", "footwear", scope);
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({ items: [], units: 1 });
    await beginIngestion(sql, "creatives", "footwear", 1, scope);
    expect(await runIngestionStep(key)).toBe(true);
    expect(await readIngestion(sql, "creatives", "footwear", scope)).toMatchObject({ state: "done", pagesDone: 1 });
    const ad = { ad_archive_id: "919396", page_id: brand!.platform_page_id, page_name: "Mount to Coast", snapshot: { link_url: "https://mounttocoast.com", body: { text: "Running shoes" } } };
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({ items: [ad], units: 1 });
    await beginIngestion(sql, "creatives", "footwear", 1, scope);
    expect(await runIngestionStep(key)).toBe(true);
    expect(await readIngestion(sql, "creatives", "footwear", scope)).toMatchObject({ state: "done", newAds: 1 });
  });
  it("resumes cooled-down creative collection through a fast source and saves its native checkpoint", async () => {
    const id = await saved("Mount to Coast", "mounttocoast.com");
    await db.query("update public.brands set quality='brand',status='tracked',category='footwear',categories='{footwear}' where id=$1",[id]);
    const [brand] = await db.query<{platform_page_id:string}>("select platform_page_id from public.brands where id=$1",[id]);
    const scope={country:"DE",brandId:id};
    await beginIngestion(sql,"creatives","footwear",1,scope);
    const key=jobKey("creatives","footwear",scope);
    await db.query(`update public.app_settings set value=jsonb_set(value,'{work,pages}', $2::jsonb)
      || jsonb_build_object('retryAt',$3::bigint) where key=$1`,[key,JSON.stringify([{id:brand!.platform_page_id,provider:"atria",cursor:"native-creative-original"}]),Date.now()+300000]);
    const raw={ad_archive_id:"919397",page_id:brand!.platform_page_id,page_name:"Mount to Coast",snapshot:{body:{text:"Running shoes"},link_url:"https://mounttocoast.com/product",images:[{original_image_url:"https://example.com/original.jpg"}]}};
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({items:[raw],units:1,nextCursor:"fast-creative-next"});
    expect(await runIngestionStep(key)).toBe(true);
    const collected=(await readIngestion(sql,"creatives","footwear",scope))!;
    expect(collected).toMatchObject({state:"done",newAds:1,providers:["adspo"]});
    expect(vi.mocked(adspoProvider.fetchAds).mock.calls[0]?.[1].cursor).toBeUndefined();
    expect(collected.work.nativeSources?.[brand!.platform_page_id]).toEqual({provider:"atria",cursor:"native-creative-original"});
    expect(collected.work.pages[0]).toMatchObject({provider:"adspo",cursor:"fast-creative-next"});
  });
  it("collects exact brand ads during a native cooldown without changing its native cursor", async () => {
    const id = await saved("Mount to Coast", "mounttocoast.com");
    const [brand] = await db.query<{platform_page_id:string}>("select platform_page_id from public.brands where id=$1",[id]);
    await beginIngestion(sql,"brand",id,100,{country:"DE"});
    const key=jobKey("brand",id,{country:"DE"});
    await db.query(`update public.app_settings set value=jsonb_set(value,'{work,pages}', $2::jsonb)
      || jsonb_build_object('retryAt',$3::bigint) where key=$1`,[key,JSON.stringify([{id:brand!.platform_page_id,provider:"atria",cursor:"native-original"}]),Date.now()+300000]);
    const raw=(pid:string,ad:string)=>({ad_archive_id:ad,page_id:pid,page_name:"Mount to Coast",snapshot:{body:{text:"Running shoes"},link_url:"https://mounttocoast.com/product",images:[{original_image_url:"https://example.com/original.jpg"}]}});
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({items:[raw(brand!.platform_page_id,"919399"),raw("999999","919398")],units:1,nextCursor:"fast-next"});
    expect(await runIngestionStep(key)).toBe(true);
    const first=(await readIngestion(sql,"brand",id,{country:"DE"}))!;
    expect(first).toMatchObject({state:"running",ads:1,newAds:1,providers:["adspo"]});
    expect(first.work.pages[0]).toMatchObject({provider:"atria",cursor:"native-original",fastSource:{provider:"adspo",cursor:"fast-next"}});
    expect(await db.query("select countries,library_countries from public.ads where source_ad_id='919399'")).toEqual([{countries:[],library_countries:["DE"]}]);
    expect(await db.query("select id from public.ads where source_ad_id='919398'")).toHaveLength(0);
  });
  it("returns saved verified brands before any supplier request and keeps country evidence intact", async () => {
    const id = await saved("ASICS", "asics.com", "DE");
    await saved("Saucony", "saucony.com", "US");
    const result = await beginIngestion(sql, "category", "footwear", 1, { country: "DE" });
    expect(result).toMatchObject({ state: "done", added: ["ASICS"], foundBrands: [{ id, name: "ASICS" }], newAds: 0 });
    expect(result).not.toHaveProperty("work");
    expect(adspoProvider.fetchAds).not.toHaveBeenCalled();
    expect(await db.query("select name,quality from public.brands order by name")).toEqual([{ name: "ASICS", quality: "brand" }, { name: "Saucony", quality: "unknown" }]);
    expect(await discoverSavedCategoryBrands(db, "footwear", "DE", 1)).toEqual([]);
    expect(await db.query("select library_countries from public.ads order by source_ad_id")).toEqual([{ library_countries: ["DE"] }, { library_countries: ["US"] }]);
  });
  it("closes an expired interactive search without contacting suppliers", async () => {
    const key = jobKey("category", "footwear");
    const deadlineAt = Date.now() - 1;
    expect(await beginIngestion(sql, "category", "footwear", 1, {}, deadlineAt)).toMatchObject({ state: "done", deadlineAt });
    expect(await runIngestionStep(key)).toBe(true);
    expect(await readIngestion(sql, "category", "footwear")).toMatchObject({ state: "done", added: [] });
    expect(adspoProvider.fetchAds).not.toHaveBeenCalled();
  });
  it("does not promote lookalikes, ignored brands or legacy advertiser mismatches", async () => {
    await saved("Nike", "nike.random-shop.com");
    await saved("Reebok", "reebok.com", "US", "123456");
    const ignored = await saved("PUMA", "puma.com");
    await db.query("update public.brands set status='ignored' where id=$1", [ignored]);
    expect(await discoverSavedCategoryBrands(db, "footwear")).toEqual([]);
  });
  it("resumes a legacy stalled job on named fast lookups, preserving its old cursor", async () => {
    const job = await beginIngestion(sql, "category", "footwear", 10);
    await db.query(`update public.app_settings set value=jsonb_set(jsonb_set(jsonb_set(value,'{work,savedChecked}','false'::jsonb),
      '{work,skippedProviders}','["adspo"]'::jsonb),'{work,searches}','{"0":{"provider":"atria","cursor":"native-checkpoint"}}'::jsonb)
      || jsonb_build_object('retryAt',$2::bigint) where key=$1`, [jobKey("category", "footwear"), Date.now() + 300000]);
    await saved("ASICS", "asics.com");
    const resumed = await beginIngestion(sql, "category", "footwear", 10);
    expect(resumed.id).toBe(job.id);
    expect(resumed.added).toEqual(["ASICS"]);
    expect(resumed.retryAt).toBeUndefined();
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({ items: [], units: 1 });
    expect(await runIngestionStep(jobKey("category", "footwear"))).toBe(true);
    expect(await runIngestionStep(jobKey("category", "footwear"))).toBe(true);
    expect(adspoProvider.fetchAds).toHaveBeenCalledTimes(2);
    expect(vi.mocked(adspoProvider.fetchAds).mock.calls.map(call => call[1].q)).toEqual(["Nike", "adidas"]);
    const stored = (await readIngestion(sql, "category", "footwear"))!;
    expect(stored.work.searches?.["0"]).toEqual({ provider: "atria", cursor: "native-checkpoint" });
    expect(stored.work.skippedProviders).not.toContain("adspo");
    expect(FALLBACK_PROVIDERS.filter(p => p.id !== "adspo").every(p => vi.mocked(p.fetchAds).mock.calls.length === 0)).toBe(true);
  });
  it("does not change a currently leased job when another browser starts discovery", async () => {
    const job = await beginIngestion(sql, "category", "footwear", 10);
    await saved("ASICS", "asics.com");
    await db.query(`update public.app_settings set value=jsonb_set(value,'{work,savedChecked}','false'::jsonb)
      || jsonb_build_object('leaseOwner','another-worker','leaseUntil',now()+interval '4 minutes') where key=$1`, [jobKey("category", "footwear")]);
    expect((await beginIngestion(sql, "category", "footwear", 10)).id).toBe(job.id);
    expect((await readIngestion(sql, "category", "footwear"))!.leaseOwner).toBe("another-worker");
    expect(await db.query("select quality from public.brands")).toEqual([{ quality: "unknown" }]);
  });
  it("collects the exact advertiser from fast page search instead of depending on brand words in ad copy", async () => {
    await beginIngestion(sql, "category", "footwear", 1, { country: "DE" });
    vi.mocked(findPages).mockResolvedValue({ pages: [{ page_id: "424298", name: "Nike", category: null, image: null, likes: 100, verified: true, ig_username: null, ig_followers: null }], source: "adspo", cached: false });
    const raw = { ad_archive_id: "919298", page_id: "424298", page_name: "Nike", snapshot: { body: { text: "Unsere neue Kollektion" }, link_url: "https://nike.com/product", images: [{ original_image_url: "https://example.com/original.jpg" }] } };
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({ items: [raw], units: 1 });
    expect(await runIngestionStep(jobKey("category", "footwear", { country: "DE" }))).toBe(true);
    expect(findPages).toHaveBeenCalledWith(sql, "Nike", { fastOnly: true });
    expect(vi.mocked(adspoProvider.fetchAds).mock.calls[0]?.[1]).toMatchObject({ pageId: "424298", country: "DE" });
    expect((await readIngestion(sql, "category", "footwear", { country: "DE" }))?.added).toEqual(["Nike"]);
    expect(await db.query("select library_countries from public.ads")).toEqual([{ library_countries: ["DE"] }]);
  });
  it("continues discovery when one advertiser is not covered instead of waiting on Meta's cooldown", async () => {
    await beginIngestion(sql, "category", "footwear", 10);
    vi.mocked(adspoProvider.fetchAds).mockRejectedValueOnce(new HttpError(404, "Advertiser not covered")).mockResolvedValue({ items: [], units: 1 });
    expect(await runIngestionStep(jobKey("category", "footwear"))).toBe(true);
    expect(await runIngestionStep(jobKey("category", "footwear"))).toBe(true);
    const job = (await readIngestion(sql, "category", "footwear"))!;
    expect(job.state).toBe("running");
    expect(job.retryAt).toBeUndefined();
    expect(job.work.brandSearch).toBe(2);
    expect(FALLBACK_PROVIDERS.filter(p => p.id === "atria").every(p => vi.mocked(p.fetchAds).mock.calls.length===0)).toBe(true);
  });
  it("finds a verified U.S. advertiser through another API after the first returns no matches", async () => {
    const fallback = FALLBACK_PROVIDERS.find(provider => provider.id === "scrappa")!;
    vi.stubEnv(fallback.envKey, "fixture");
    vi.mocked(adspoProvider.fetchAds).mockResolvedValue({ items: [], units: 1 });
    const raw = { ad_archive_id: "919299", page_id: "424299", page_name: "Nike", snapshot: { body: { text: "Road running shoes" }, link_url: "https://nike.com/product", images: [{ original_image_url: "https://example.com/original.jpg" }] } };
    vi.mocked(fallback.fetchAds).mockResolvedValue({ items: [raw], units: 1 });
    const scope = { country: "US" };
    await beginIngestion(sql, "category", "footwear", 1, scope);
    expect(await runIngestionStep(jobKey("category", "footwear", scope))).toBe(true);
    expect(await readIngestion(sql, "category", "footwear", scope)).toMatchObject({ added: ["Nike"], providers: ["scrappa"], state: "done" });
  });
  it("defers a rate-limited advertiser while probing the next catalog brand", async () => {
    vi.stubEnv("ATRIA_SCRAPER_ENABLED", "true");
    const native = FALLBACK_PROVIDERS.find(p => p.id === "atria")!;
    vi.mocked(native.fetchAds).mockRejectedValue(new Error("Meta temporarily limited public collection"));
    vi.mocked(adspoProvider.fetchAds).mockRejectedValueOnce(new HttpError(503, " temporarily unavailable"))
      .mockResolvedValue({ items: [], units: 1 });
    const key = jobKey("category", "footwear");
    await beginIngestion(sql, "category", "footwear", 1);
    expect(await runIngestionStep(key)).toBe(true);
    expect(await runIngestionStep(key)).toBe(true);
    const job = (await readIngestion(sql, "category", "footwear"))!;
    expect(job).toMatchObject({ state: "running", work: { brandSearch: 2 } });
    expect(job.retryAt).toBeUndefined();
    expect(Object.values(job.work.searches!).some(source => (source.retryAt ?? 0) > Date.now())).toBe(true);
  });
});
