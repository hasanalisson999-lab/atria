import { afterEach, describe, expect, it, vi } from "vitest";
import { additionalMetaProviders, foreplayBalance, foreplayProvider } from "../src/sources/additional-meta.ts";
import { FAST_PROVIDERS, FALLBACK_PROVIDERS, fetchWithFallback } from "../src/sources/providers.ts";

afterEach(() => vi.restoreAllMocks());

const picture = "https://example.com/creative.jpg";
const advertiser = { id: "42", name: "Running Gear" };
const next = "opaque+next/=";
const page = { next_cursor: next, has_more: true };
const fixtures = [
  {
    id: "scrappa", countryKey: "country", advertiserKey: "page_id", advertiserValue: "42", units: 1,
    body: { ads: [{ ad_archive_id: "123", page_id: "42", page_name: advertiser.name, is_active: true, text: "Shoes", images: [picture] }], pagination: page },
  },
  {
    id: "apish", countryKey: "country", advertiserKey: "page_id", advertiserValue: "42", units: 1,
    body: { ads: [{ id: "123", page: advertiser, active: true, body: "Shoes", cards: [{ image: picture }] }], next_cursor: next, credits_used: 1 },
  },
  {
    id: "socialscrape", countryKey: "region", advertiserKey: "id", advertiserValue: "42", units: 1,
    body: { ok: true, credits_charged: 1, data: { items: [{ id: "123", advertiser: { ...advertiser, page_id: "42" }, status: "active", body: "Shoes", media: { image_urls: [picture] } }], cursor: next, has_more: true } },
  },
  {
    id: "tapline", countryKey: "country", advertiserKey: "page_id", advertiserValue: "42", units: 3,
    body: { ads: [{ ad_archive_id: "123", page: { page_id: "42", name: advertiser.name }, delivery: { is_active: true }, text: { body: "Shoes" }, creative: { cards: [{ image: { original_url: picture } }] } }], pagination: page },
  },
  {
    id: "adlib", countryKey: "country", advertiserKey: "advertiser", advertiserValue: "meta:42", units: 5,
    body: { data: [{ platform_ad_id: "123", advertiser: { platform_advertiser_id: "42", name: advertiser.name }, status: "active", creatives: [{ text: "Shoes", media: [{ kind: "image", url: picture }] }] }], next_cursor: next },
  },
];

describe("Additional Meta Ad Library fallbacks", () => {
  it("validates the deployed Foreplay key through its credit-free usage response", async () => {
    const request = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [{ remaining_credits: 17 }] }))
      .mockResolvedValueOnce(Response.json({ data: {} }, { headers: { "X-Credits-Remaining": "0" } }))
      .mockResolvedValueOnce(Response.json({ data: [{}] }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(foreplayBalance("fixture")).resolves.toBe(17);
    await expect(foreplayBalance("fixture")).resolves.toBe(0);
    await expect(foreplayBalance("fixture")).rejects.toThrow("unreadable credit balance");
    await expect(foreplayBalance("fixture")).rejects.toMatchObject({ status: 401 });
    for (const [url, init] of request.mock.calls) {
      expect(url).toBe("https://public.api.foreplay.co/api/usage");
      expect(init?.headers).toEqual({ Authorization: "fixture" });
    }
  });

  it("keeps the advertiser identity, creative preview, cursor and billed Foreplay credits", async () => {
    const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      data: [{ ad_id: "123", name: "Headline, not advertiser", thumbnail: picture, live: true }],
      metadata: { cursor: next },
    }, { headers: { "X-Credit-Cost": "2" } }));
    const result = await foreplayProvider.fetchAds("fixture", { pageId: "42", brandName: advertiser.name, limit: 80 });
    expect(result).toMatchObject({ units: 2, nextCursor: next, ads: [{ sourceAdId: "123", brand: { name: advertiser.name }, media: [{ url: picture }] }] });
    const [address, init] = request.mock.calls[0]!;
    expect(new URL(String(address)).searchParams.toString()).toBe("page_id=42&limit=10");
    expect(init?.headers).toEqual({ Authorization: "fixture" });
    request.mockResolvedValueOnce(Response.json({ data: [] }));
    await foreplayProvider.fetchAds("fixture", { pageId: "42", limit: 10, cursor: next });
    expect(new URL(String(request.mock.calls[1]![0])).searchParams.get("cursor")).toBe(next);
  });

  it("lists Foreplay once and skips regional queries before checking credits", async () => {
    const provider = additionalMetaProviders.find(p => p.id === "foreplay")!;
    expect(FALLBACK_PROVIDERS.filter(p => p.id === "foreplay")).toEqual([provider]);
    expect(FAST_PROVIDERS.filter(id => id === "foreplay")).toHaveLength(1);
    expect(provider.supports?.({ pageId: "42", limit: 1 })).toBe(true);
    const fetch = vi.spyOn(globalThis, "fetch");
    const db = { query: vi.fn() };
    const result = await fetchWithFallback(db, { pageId: "42", country: "US", limit: 1 }, {
      providers: [provider], env: { FOREPLAY_API_KEY: "fixture" },
    });
    expect(result.tried).toEqual([{ provider: "foreplay", outcome: "unsupported query" }]);
    expect(db.query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(fixtures)("$id requests the U.S. advertiser and preserves native ad IDs and media", async fixture => {
    const provider = additionalMetaProviders.find(candidate => candidate.id === fixture.id)!;
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(fixture.body)));
    const result = await provider.fetchAds("fixture", { pageId: "42", country: "US", activeStatus: "active", cursor: "previous", limit: 20, singlePage: true });
    const [address, request] = fetch.mock.calls[0]!;
    const params = new URL(String(address)).searchParams;
    expect(params.get(fixture.countryKey)).toBe("US");
    expect(params.get(fixture.advertiserKey)).toBe(fixture.advertiserValue);
    expect(params.get("cursor")).toBe("previous");
    expect(request?.headers).toEqual({ "x-api-key": "fixture" });
    expect(result).toMatchObject({
      nextCursor: next, units: fixture.units, usd: 0, ads: [{
        sourceAdId: "123", brand: { platformPageId: "42", name: advertiser.name },
        bodyText: "Shoes", countries: [], media: [{ type: "image", url: picture }],
      }],
    });
  });

  it("filters out a different advertiser and does not call unconfigured providers", async () => {
    const provider = additionalMetaProviders[0]!;
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(fixtures[0]!.body)));
    expect((await provider.fetchAds("fixture", { pageId: "999", country: "US", limit: 20 })).ads).toEqual([]);
    const result = await fetchWithFallback({ query: vi.fn() }, { q: "shoes", limit: 20 }, { providers: additionalMetaProviders, env: {} });
    expect(result.provider).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    for (const option of additionalMetaProviders) {
      expect(FAST_PROVIDERS).toContain(option.id);
      expect(FALLBACK_PROVIDERS).toContain(option);
    }
  });
});
