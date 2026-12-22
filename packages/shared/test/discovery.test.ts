import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it, vi } from "vitest";
import { fromPglite } from "../src/db/client.ts";
import { claimJob, readJob, saveJob, startJob, type DurableJob } from "../src/db/jobs.ts";
import { CATEGORIES } from "../src/discovery/catalog.ts";
import { discoveryQuery } from "../src/discovery/queries.ts";
import { serpApiProvider } from "../src/sources/providers.ts";
import { fromAdspo } from "../src/sources/adspo.ts";
import { normalizeAdLibraryItem } from "../src/sources/normalize/adLibrary.ts";
vi.mock("server-only", () => ({}));
import { isProductAdvertiser } from "../../../apps/web/src/lib/server/category-seed.ts";

interface Job extends DurableJob { total: number; cursor?: string }

describe("durable collection jobs", () => {
  it("preserves an increased collection target when an earlier worker finishes", async () => {
    const pg = new PGlite();
    try {
      await pg.exec("create table public.app_settings (key text primary key, value jsonb not null, updated_at timestamptz default now())");
      const db = fromPglite(pg);
      const key = "ingest:category:skincare";
      const initial = { id: randomUUID(), kind: "category", state: "running" as const, startedAt: Date.now(), total: 10 };
      await startJob(db, key, initial);
      const worker = (await claimJob<typeof initial>(db, key))!;
      await pg.exec(`update public.app_settings set value = jsonb_set(value, '{total}', '1000'::jsonb)`);
      await saveJob(db, key, { ...worker, state: "done", finishedAt: Date.now() });
      expect(await readJob(db, key)).toMatchObject({ total: 1000, state: "running", finishedAt: null });
    } finally { await pg.close(); }
  });
  it("keeps a 1,000-brand request across instances and rejects stale workers after lease recovery", async () => {
    const pg = new PGlite();
    try {
      await pg.exec("create table public.app_settings (key text primary key, value jsonb not null, updated_at timestamptz default now())");
      const db = fromPglite(pg);
      const key = "ingest:category:apparel";
      const initial: Job = { id: randomUUID(), state: "running", startedAt: Date.now(), total: 1000 };
      expect(await startJob(db, key, initial)).toEqual(initial);
      expect(await startJob(db, key, { ...initial, id: randomUUID(), total: 8 })).toEqual(initial);
      const first = (await claimJob<Job>(db, key))!;
      expect(first.leaseOwner).toBeTruthy();
      expect(await claimJob(db, key)).toBeNull();
      await pg.exec("update public.app_settings set value = value || jsonb_build_object('leaseUntil', now() - interval '1 minute')");
      const recovered = (await claimJob<Job>(db, key))!;
      expect(recovered.leaseOwner).not.toBe(first.leaseOwner);
      expect(await saveJob(db, key, { ...first, cursor: "stale" })).toBe(false);
      expect(await saveJob(db, key, { ...recovered, cursor: "page-two" })).toBe(true);
      expect(await readJob(db, key)).toMatchObject({ id: initial.id, total: 1000, cursor: "page-two", leaseOwner: null });
      const resumed = (await claimJob<Job>(db, key))!;
      expect(await saveJob(db, key, { ...resumed, state: "done" })).toBe(true);
      const next = { ...initial, id: randomUUID(), total: 100 };
      expect(await startJob(db, key, next)).toEqual(next);
    } finally { await pg.close(); }
  });
});

it("keeps product advertisers while rejecting personal journals and marketplace ads", () => {
  const ad = (name: string, domain: string) => normalizeAdLibraryItem(fromAdspo({ creative_id: "abc123", brand_id: "123", brand_name: name, hd_url: "https://cdn.example.com/ad.jpg", landing_pages: [`https://${domain}/products`], hook: "Clear acne with our skincare treatment" }), { source: "meta_ad_library" })!;
  expect(isProductAdvertiser(ad("Dr. Dennis Gross Skincare", "drdennisgross.com"))).toBe(true);
  expect(isProductAdvertiser(ad("Qure Skincare", "qureskincare.com"))).toBe(true);
  expect(isProductAdvertiser(ad("Anne's Skincare Blog", "skincaretips.com"))).toBe(false);
  expect(isProductAdvertiser(ad("My Daughter's Acne Journey", "wellnessdaily.com"))).toBe(false);
  expect(isProductAdvertiser(ad("Amazon.com", "amazon.com"))).toBe(false);
  expect(isProductAdvertiser(ad("Alibaba.com", "redirect.example.com"))).toBe(false);
  expect(isProductAdvertiser(ad("Voghion_Fashion 3", "redirect.example.com"))).toBe(false);
  expect(isProductAdvertiser(ad("Qure Skincare", "qureskincare.com"), "skincare")).toBe(true);
  expect(isProductAdvertiser(ad("Qure Skincare", "qureskincare.com"), "fragrance")).toBe(false);
  expect(isProductAdvertiser(ad("Dein Hautpflege-Guide", "formelskin.de"), "skincare")).toBe(false);
  expect(isProductAdvertiser(ad("BeeMe Indo", "fb.com"), "skincare")).toBe(false);
  const unrelated = ad("Helen Larsen", "dermamuse.co");
  unrelated.brand!.category = "Maternity Clothing";
  expect(isProductAdvertiser(unrelated, "skincare")).toBe(false);
  const service = ad("somnovia", "somnovia.de");
  service.brand!.category = "Medical Service";
  expect(isProductAdvertiser(service, "skincare")).toBe(false);
});

describe("complete provider pages", () => {
  it("preserves every result and the continuation token rather than truncating the page", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const items = Array.from({ length: 30 }, (_, i) => ({ ad_archive_id: String(i) }));
    fetch.mockResolvedValueOnce(Response.json({ ads: items, serpapi_pagination: { next_page_token: "page-two" } }));
    fetch.mockResolvedValueOnce(Response.json({ ads: [{ ad_archive_id: "last" }] }));
    try {
      const first = await serpApiProvider.fetchAds("fake", { pageId: "123", limit: 5, singlePage: true });
      expect(first.items).toHaveLength(30);
      expect(first.nextCursor).toBe("page-two");
      const last = await serpApiProvider.fetchAds("fake", { pageId: "123", limit: 5, singlePage: true, cursor: first.nextCursor });
      expect(String(fetch.mock.calls[1]![0])).toContain("next_page_token=page-two");
      expect(last.nextCursor).toBeNull();
      expect(last.items).toHaveLength(1);
    } finally { fetch.mockRestore(); }
  });
});

it("supports product searches across markets for every Discover category", () => {
  for (const category of CATEGORIES) {
    expect(discoveryQuery(category.id, 0)?.q).toBeTruthy();
    expect(discoveryQuery(category.id, 0)?.country).toBe("US");
    let index = 0;
    while (discoveryQuery(category.id, index)?.country === "US") index++;
    expect(discoveryQuery(category.id, index)?.country).toBe("GB");
  }
});
