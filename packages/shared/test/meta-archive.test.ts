import { afterEach, expect, it, vi } from "vitest";
import { metaArchiveProvider } from "../src/sources/meta-archive.ts";

afterEach(() => vi.restoreAllMocks());

it("uses Meta's authenticated endpoint and retains only exact advertiser IDs", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
    data: [
      { id: "777", page_id: "42", page_name: "Example", ad_creative_bodies: ["Running shoes"] },
      { id: "888", page_id: "43", page_name: "Another advertiser" },
    ],
    paging: { next: "https://example.com", cursors: { after: "next" } },
  })));
  const result = await metaArchiveProvider.fetchAds("fixture", { pageId: "42", country: "DE", activeStatus: "active", limit: 20 });
  const [url, init] = request.mock.calls[0]!;
  expect(new URL(String(url)).searchParams.get("ad_reached_countries")).toBe('["DE"]');
  expect(init?.headers).toEqual({ Authorization: "Bearer fixture" });
  expect(result).toMatchObject({ nextCursor: "next", usd: 0, ads: [{ sourceAdId: "777", countries: [], bodyText: "Running shoes", isActive: true }] });
  expect(result.ads).toHaveLength(1);
});
