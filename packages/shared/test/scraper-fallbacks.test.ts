import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../src/retry.ts";
import { normalizeAdLibraryItem } from "../src/sources/normalize/adLibrary.ts";
import { scrapeBadgerBalance, scrapeBadgerProvider } from "../src/sources/scrapebadger.ts";
import { decodeIndexedArrays, sociaVaultBalance, sociaVaultProvider } from "../src/sources/sociavault.ts";

afterEach(() => vi.restoreAllMocks());

describe("SociaVault", () => {
  it("decodes nested indexed lists into usable ads and continues with the GET cursor", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    fetch.mockResolvedValueOnce(Response.json({ success: true, credits_used: 1, data: { results: {
      "0": { ad_archive_id: "123456789", page_id: "42", page_name: "Test brand", snapshot: {
        body: { text: "New collection" }, link_url: "https://example.com/product", display_format: "CAROUSEL",
        images: { "1": { original_image_url: "https://example.com/b.jpg" }, "0": { original_image_url: "https://example.com/a.jpg" } },
      } },
    }, cursor: "next-vault" } }));
    fetch.mockResolvedValueOnce(Response.json({ success: true, data: { results: [], cursor: null } }));
    const first = await sociaVaultProvider.fetchAds("test", { q: "shoes", country: "GB", limit: 1, singlePage: true });
    const ad = normalizeAdLibraryItem(first.items[0], { source: "meta_ad_library" })!;
    expect(ad).toMatchObject({ brand: { name: "Test brand" }, bodyText: "New collection", landingDomain: "example.com", format: "carousel" });
    expect(ad.media.map((m) => m.url)).toEqual(["https://example.com/a.jpg", "https://example.com/b.jpg"]);
    expect(first).toMatchObject({ units: 1, nextCursor: "next-vault" });
    expect(String(fetch.mock.calls[0]![0])).toContain("/search?country=GB");
    expect(fetch.mock.calls[0]![1]?.method ?? "GET").toBe("GET");
    const last = await sociaVaultProvider.fetchAds("test", { pageId: "42", limit: 30, singlePage: true, cursor: first.nextCursor });
    const url = new URL(String(fetch.mock.calls[1]![0]));
    expect(url.pathname).toMatch(/\/company-ads$/);
    expect(url.searchParams.get("pageId")).toBe("42");
    expect(url.searchParams.get("cursor")).toBe("next-vault");
    expect(last).toMatchObject({ units: 1, nextCursor: null, items: [] });
    expect(decodeIndexedArrays({ body: { text: "Keep object fields" }, cards: {} })).toEqual({ body: { text: "Keep object fields" }, cards: {} });
  });
});

describe("ScrapeBadger", () => {
  it("maps flat copy, image and video media, filters the advertiser, and translates pagination", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    fetch.mockResolvedValueOnce(Response.json({ ads: [
      { ad_archive_id: "123456789", page_id: "42", page_name: "Test brand", ad_creative_body: "Wear it", ad_creative_link_title: "New collection", ad_creative_link_description: "Comfort", cta_text: "Shop Now", link_url: "https://example.com/product", start_date_utc: 1773730800, publisher_platforms: ["FACEBOOK", "INSTAGRAM"], videos: ["https://example.com/a.mp4"], images: ["https://example.com/poster.jpg"] },
      { ad_archive_id: "123456790", page_id: "99", page_name: "Unrelated brand" },
    ], has_next_page: true, end_cursor: "next-badger" }));
    fetch.mockResolvedValueOnce(Response.json({ ads: [{ ad_archive_id: "123456791", page_id: "42", images: ["https://example.com/a.jpg", "https://example.com/b.jpg"] }], has_next_page: false, end_cursor: "ignored" }));
    const first = await scrapeBadgerProvider.fetchAds("test", { pageId: "42", brandName: "Test brand", country: "GB", limit: 1, singlePage: true });
    expect(first).toMatchObject({ units: 10, nextCursor: "next-badger" });
    expect(first.items).toHaveLength(1);
    const ad = normalizeAdLibraryItem(first.items[0], { source: "meta_ad_library" })!;
    expect(ad).toMatchObject({ bodyText: "Wear it", headline: "New collection", description: "Comfort", cta: "Shop Now", landingDomain: "example.com", format: "video", startDate: "2026-03-17", platforms: ["facebook", "instagram"] });
    expect(ad.media).toContainEqual(expect.objectContaining({ type: "video", url: "https://example.com/a.mp4" }));
    const last = await scrapeBadgerProvider.fetchAds("test", { q: "shoes", limit: 1, singlePage: true, cursor: first.nextCursor });
    const url = new URL(String(fetch.mock.calls[1]![0]));
    expect(url.searchParams.get("after")).toBe("next-badger");
    expect(url.searchParams.get("country")).toBe("US");
    expect(last).toMatchObject({ units: 10, nextCursor: null });
    expect(normalizeAdLibraryItem(last.items[0], { source: "meta_ad_library" })!.format).toBe("carousel");
  });

  it("does not charge a keyword search when a brand query lacks its name", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    await expect(scrapeBadgerProvider.fetchAds("test", { pageId: "42", limit: 1 })).rejects.toBeInstanceOf(HttpError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

it("reads zero balances and rejects invalid account responses", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  fetch.mockResolvedValueOnce(Response.json({ credits: 0 }));
  fetch.mockResolvedValueOnce(Response.json({ total_credits_balance: 0 }));
  fetch.mockResolvedValueOnce(Response.json({ credits: -1 }));
  expect(await sociaVaultBalance("test")).toBe(0);
  expect(await scrapeBadgerBalance("test")).toBe(0);
  await expect(sociaVaultBalance("test")).rejects.toThrow("invalid credit balance");
});

it("caps multi-page requests at the number of pages reserved by the credit check", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  fetch.mockImplementation(async (url) => String(url).includes("sociavault")
    ? Response.json({ data: { results: [], cursor: "more" }, credits_used: 1 })
    : Response.json({ ads: [], has_next_page: true, end_cursor: "more" }));
  expect(await sociaVaultProvider.fetchAds("test", { q: "shoes", limit: 1000 })).toMatchObject({ units: 15, nextCursor: "more" });
  expect(fetch).toHaveBeenCalledTimes(15);
  expect(await scrapeBadgerProvider.fetchAds("test", { q: "shoes", limit: 1000 })).toMatchObject({ units: 150, nextCursor: "more" });
  expect(fetch).toHaveBeenCalledTimes(30);
});
