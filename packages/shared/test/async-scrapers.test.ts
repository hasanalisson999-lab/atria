import { afterEach, expect, it, vi } from "vitest";
import { apifyChargeCap, apifyPage, brightDataPage } from "../src/sources/async-scrapers.ts";
import { adspoProvider, fromAdspo } from "../src/sources/adspo.ts";
import { socialFetchProvider } from "../src/sources/socialfetch.ts";
import { normalizeAdLibraryItem } from "../src/sources/normalize/adLibrary.ts";
afterEach(() => vi.restoreAllMocks());

it("passes country, active status and video filters to Social Fetch on every page", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({data:{ads:[],page:{hasMore:false}},meta:{creditsCharged:1}}));
  await socialFetchProvider.fetchAds("test",{pageId:"123",country:"DE",activeStatus:"active",mediaType:"video",cursor:"same-query-next",singlePage:true,limit:60});
  const url=new URL(String(fetch.mock.calls[0]![0]));
  expect(Object.fromEntries(url.searchParams)).toMatchObject({pageId:"123",country:"DE",status:"active",mediaType:"video",sortBy:"most-recent",cursor:"same-query-next"});
});

it("finds an unindexed advertiser by name, rejects other advertisers and resumes its keyword cursor", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const creative = (page: string) => ({ creative_id: "123abcdef", brand_id: page, hd_url: "https://example.com/ad.jpg", ads: [{ad_archive_id:"424290"}] });
  fetch.mockResolvedValueOnce(new Response('{}', {status:404}));
  fetch.mockResolvedValueOnce(Response.json({creatives:[creative("123"),creative("999")],next_cursor:"keyword-next"}));
  fetch.mockResolvedValueOnce(Response.json({creatives:[creative("123")]}));
  const query={pageId:"123",brandName:"Mount to Coast",country:"DE",singlePage:true,limit:60};
  const first=await adspoProvider.fetchAds("test",query);
  expect(first.items).toHaveLength(1);
  expect(new URL(String(fetch.mock.calls[1]![0])).searchParams.get("q")).toBe("Mount to Coast");
  const last=await adspoProvider.fetchAds("test",{...query,cursor:first.nextCursor});
  const nextUrl=new URL(String(fetch.mock.calls[2]![0]));
  expect(nextUrl.pathname).toBe("/v1/creatives");
  expect(nextUrl.searchParams.get("country")).toBe("DE");
  expect(nextUrl.searchParams.get("cursor")).toBe("keyword-next");
  expect(last.nextCursor).toBeNull();
});

it("starts Apify once, resumes its persisted handle, streams results and reconciles the reserved charge", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  fetch.mockResolvedValueOnce(Response.json({ data: { id: "run-1" } }));
  fetch.mockResolvedValueOnce(Response.json({ data: { id: "run-1", status: "RUNNING", defaultDatasetId: "data-1" } }));
  fetch.mockResolvedValueOnce(Response.json([{ ad_archive_id: "111" }]));
  fetch.mockResolvedValueOnce(Response.json({ data: { id: "run-1", status: "SUCCEEDED", defaultDatasetId: "data-1", usageTotalUsd: 0.01 } }));
  fetch.mockResolvedValueOnce(Response.json([{ ad_archive_id: "222" }]));
  const q = { q: "acne", limit: 100, singlePage: true };
  const first = await apifyPage("test", "curious_coder/facebook-ads-library-scraper", q);
  expect(first).toMatchObject({ pending: true, units: 0, usd: apifyChargeCap("curious_coder/facebook-ads-library-scraper", 100) });
  const second = await apifyPage("test", "curious_coder/facebook-ads-library-scraper", { ...q, cursor: first.nextCursor });
  expect(second).toMatchObject({ pending: true, units: 1 });
  const last = await apifyPage("test", "curious_coder/facebook-ads-library-scraper", { ...q, cursor: second.nextCursor });
  expect(String(fetch.mock.calls[4]![0])).toContain("offset=1");
  expect(last).toMatchObject({ pending: false, nextCursor: null, units: 1, usd: 0.01 - first.usd! });
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("polls Bright Data without restarting collection or throwing on an unchanged waiting cursor", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  fetch.mockResolvedValueOnce(Response.json({ snapshot_id: "snapshot-1" }));
  fetch.mockResolvedValueOnce(Response.json({ status: "running" }));
  fetch.mockResolvedValueOnce(Response.json({ status: "ready" }));
  fetch.mockResolvedValueOnce(Response.json([{ library_id: "111", advertiser_name: "Real brand", image_url: "https://example.com/ad.jpg", advertiser_social_accounts: [{ platform: "facebook", id: "123" }] }]));
  const q = { q: "acne", limit: 100, singlePage: true };
  const first = await brightDataPage("test", q);
  const waiting = await brightDataPage("test", { ...q, cursor: first.nextCursor });
  expect(waiting).toMatchObject({ pending: true, nextCursor: first.nextCursor, units: 0 });
  const last = await brightDataPage("test", { ...q, cursor: waiting.nextCursor });
  expect(last.nextCursor).toBeNull();
  expect(last.items).toHaveLength(1);
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("uses Adspo's category library, correct pagination parameters and full copy", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const raw = { creative_id: "123abcdef", brand_id: "123", brand_name: "Real brand", format: "IMAGE", hd_url: "https://example.com/ad.jpg", hook: "Opening line", ads: [{ ad_archive_id: "111", body_text: "Acne treatment that works", title_text: "Clear skin", cta_text: "Shop now", link_url: "https://example.com/skin" }] };
  fetch.mockResolvedValueOnce(Response.json({ creatives: [raw], next_cursor: "next" }));
  const result = await adspoProvider.fetchAds("test", { q: "acne", category: "skincare", singlePage: true, limit: 100 });
  const url = new URL(String(fetch.mock.calls[0]![0]));
  expect(url.pathname).toBe("/v1/creatives");
  expect(url.searchParams.get("category")).toBe("Beauty & Cosmetics");
  expect(url.searchParams.get("include_ads")).toBe("true");
  expect(url.searchParams.get("order_by")).toBe("latest");
  expect(result.nextCursor).toBe("next");
  expect(normalizeAdLibraryItem(fromAdspo(raw), { source: "meta_ad_library" })).toMatchObject({ bodyText: "Acne treatment that works", headline: "Clear skin", cta: "Shop now", landingDomain: "example.com" });
});
