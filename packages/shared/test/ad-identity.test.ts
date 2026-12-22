import { join } from "node:path";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { vector } from "@electric-sql/pglite-pgvector";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fromPglite, type Queryable } from "../src/db/client.ts";
import { loadMigrations, migratePglite } from "../src/db/migrate.ts";
import { upsertAds } from "../src/db/repo.ts";
import { fromAdspo } from "../src/sources/adspo.ts";
import { normalizeAdLibraryItem } from "../src/sources/normalize/adLibrary.ts";
import { storeAtriaAds } from "../src/sources/store-ads.ts";
import { uniqueAdRows } from "../../../apps/web/src/lib/ad-dedupe.ts";

let pg: PGlite;
let db: Queryable;
beforeAll(async () => {
  pg = new PGlite({ extensions: { vector, pg_trgm } });
  await pg.exec("create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select null::uuid$$; create role anon; create role authenticated;");
  await migratePglite(pg, loadMigrations(join(import.meta.dirname, "../../../supabase/migrations")).filter(m => m.name < "0021_"));
  db = fromPglite(pg);
}, 60_000);
afterAll(async () => { await pg?.close(); });
const original = (id: string) => ({ ad_archive_id: id, page_id: "424255", page_name: "Real shoe brand", snapshot: { body: { text: "The original running shoe ad" }, images: [{ original_image_url: "https://scontent.xx.fbcdn.net/original.jpg" }] } });
const normalize = (raw: unknown) => normalizeAdLibraryItem(raw, { source: "meta_ad_library" })!;

describe("native ad identity", () => {
  it("reconciles legacy supplier duplicates while preserving boards, media, analysis, observations, and old links", async () => {
    const [brand] = await db.query<{ id: string }>("insert into public.brands(platform,platform_page_id,name) values ('meta','424255','Real shoe brand') returning id");
    const [keep] = await db.query<{ id: string }>("insert into public.ads(source,source_ad_id,brand_id,raw) values ('meta_ad_library','918200',$1,$2::jsonb) returning id", [brand!.id, JSON.stringify(original("918200"))]);
    const [old] = await db.query<{ id: string }>("insert into public.ads(source,source_ad_id,brand_id,raw) values ('meta_ad_library','7000000000000098200',$1,$2::jsonb) returning id", [brand!.id, JSON.stringify({ adspo_creative_id: "fixture", library_ad_id: "918200", ad_archive_id: "7000000000000098200" })]);
    const [board] = await db.query<{ id: string }>("insert into public.boards(name) values ('Saved before migration') returning id");
    await db.query("insert into public.board_items(board_id,ad_id,note) values ($1,$2,'Original note'),($1,$3,'Supplier note')", [board!.id, keep!.id, old!.id]);
    await db.query("insert into public.ad_media(ad_id,type,position,source_url) values ($1,'image',0,'https://scontent.xx.fbcdn.net/original.jpg')", [old!.id]);
    await db.query("insert into public.ad_analysis(ad_id,transcript) values ($1,'Saved analysis')", [old!.id]);
    await db.query("insert into public.ad_embeddings(ad_id,embedding,model) values ($1,$2::extensions.vector,'fixture')", [old!.id, JSON.stringify(Array(1024).fill(0))]);
    await db.query("insert into public.scraper_job_ads(job_id,ad_id) values ('11111111-1111-4111-8111-111111111111',$1),('11111111-1111-4111-8111-111111111111',$2)", [keep!.id, old!.id]);
    await pg.exec(readFileSync(join(import.meta.dirname, "../../../supabase/migrations/0021_native_ad_identity.sql"), "utf8"));
    await migratePglite(pg, loadMigrations(join(import.meta.dirname, "../../../supabase/migrations")).filter(m => m.name >= "0022_"));
    expect(await db.query("select source_ad_id from public.ads")).toEqual([{ source_ad_id: "918200" }]);
    const [saved] = await db.query<{ ad_id: string; note: string }>("select ad_id,note from public.board_items");
    expect(saved).toEqual({ ad_id: keep!.id, note: "Original note\nSupplier note" });
    expect((await db.query("select ad_id from public.ad_media"))[0]).toEqual({ ad_id: keep!.id });
    expect((await db.query("select transcript from public.ad_analysis"))[0]).toEqual({ transcript: "Saved analysis" });
    expect((await db.query("select ad_id from public.ad_embeddings"))[0]).toEqual({ ad_id: keep!.id });
    expect((await db.query("select ad_id from public.scraper_job_ads"))).toEqual([{ ad_id: keep!.id }]);
    expect((await db.query("select canonical_ad_id from public.ad_aliases where old_ad_id=$1", [old!.id]))[0]).toEqual({ canonical_ad_id: keep!.id });
  });
  it("upserts the same real ad from Adspo and Atria into one row, including simultaneous imports", async () => {
    const supplierRaw = fromAdspo({ creative_id: "abcdef001", brand_id: "424255", brand_name: "Real shoe brand", hd_url: "https://cdn.adspo.co/creative.jpg", format: "IMAGE", ads: [{ ad_archive_id: "918201", body_text: "Running shoes" }] });
    expect(supplierRaw.ad_archive_id).toBe("918201");
    const supplier = normalize(supplierRaw);
    const direct = normalize(original("918201"));
    await Promise.all([storeAtriaAds(db, [supplier]), storeAtriaAds(db, [direct])]);
    await storeAtriaAds(db, [direct]);
    await storeAtriaAds(db, [supplier]);
    const rows = await db.query<{ source_ad_id: string; raw: { adspo_creative_id?: string } }>("select source_ad_id,raw from public.ads where library_ad_id='918201'");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source_ad_id).toBe("918201");
    expect(rows[0]?.raw.adspo_creative_id).toBeUndefined();
    const [media] = await db.query<{ source_url: string }>("select m.source_url from public.ad_media m join public.ads a on a.id=m.ad_id where a.source_ad_id='918201'");
    expect(media?.source_url).toBe("https://scontent.xx.fbcdn.net/original.jpg");
    await expect(db.query("insert into public.ads(source,source_ad_id,raw) values ('meta_ad_library','different',$1::jsonb)", [JSON.stringify(supplierRaw)])).rejects.toThrow(/duplicate key/);
  });
  it("normalizes a legacy synthetic supplier ID to its supplied native Meta ID", () => {
    expect(normalize({ ...original("7000000000000000001"), adspo_creative_id: "legacy", library_ad_id: "918202" }).sourceAdId).toBe("918202");
  });
  it("groups identical complete creatives without deleting distinct native ad records", async () => {
    const one = normalize(original("918203"));
    const two = { ...normalize(original("918204")), creativeHash: one.creativeHash };
    await upsertAds(db, [one, two]);
    const rows = await db.query<{ creative_group: string }>("select creative_group from public.ads where source_ad_id in ('918203','918204')");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.creative_group).toBeTruthy();
    expect(rows[0]?.creative_group).toBe(rows[1]?.creative_group);
  });
  it("retains the actual advertiser even when its directory entry was merged by a legacy name match", async () => {
    const [parent] = await db.query<{ id: string }>("insert into public.brands(platform,platform_page_id,name,quality) values ('meta','424260','Official shoes','brand') returning id");
    const [actual] = await db.query<{ id: string }>("insert into public.brands(platform,platform_page_id,name,merged_into) values ('meta','424261','Official shoes',$1) returning id", [parent!.id]);
    const ad=normalize({ ...original("918209"),page_id:"424261",page_name:"Official shoes" });
    await upsertAds(db,[ad]);
    await upsertAds(db,[ad]);
    const [stored]=await db.query<{brand_id:string;page_id:string}>("select brand_id,raw->>'page_id' as page_id from public.ads where source_ad_id='918209'");
    expect(stored).toEqual({brand_id:actual!.id,page_id:"424261"});
    expect(await db.query("select id from public.ads where brand_id=$1",[parent!.id])).toEqual([]);
  });
});

describe("ad grids", () => {
  it("filters duplicate row IDs, native IDs and creative groups while preserving pagination order", () => {
    const first = { id: "a", source_ad_id: "10", platforms: ["facebook"] };
    const rows = [first, first, { ...first, id: "supplier-alias" }, { id: "b", source_ad_id: "11", dedupe_key: "same-creative" }, { id: "c", source_ad_id: "12", dedupe_key: "same-creative" }, { id: "d", source_ad_id: "13" }];
    expect(uniqueAdRows(rows).map(a => a.id)).toEqual(["a", "b", "d"]);
    expect(uniqueAdRows([...uniqueAdRows(rows), ...rows]).map(a => a.id)).toEqual(["a", "b", "d"]);
  });
  it("keeps Meta and TikTok native identities distinct", () => {
    expect(uniqueAdRows([{ id: "meta", source_ad_id: "10", platforms: ["facebook"] }, { id: "tiktok", source_ad_id: "10", platforms: ["tiktok"] }])).toHaveLength(2);
  });
  it("rejects the same native ad even when providers return different creative keys", () => {
    expect(uniqueAdRows([{ id: "a", source_ad_id: "10", dedupe_key: "old" }, { id: "alias", source_ad_id: "10", dedupe_key: "new" }, { id: "b", source_ad_id: "11", dedupe_key: "new" }]).map(a => a.id)).toEqual(["a"]);
  });
});
