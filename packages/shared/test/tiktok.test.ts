import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTikTokLibraryPage, normalizeTikTokAd, tiktokAdvertiserMatches } from "../src/sources/tiktok.ts";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("tiktok", () => {
  it("matches only the brand's own advertiser accounts", () => {
    expect(tiktokAdvertiserMatches("Skechers", "Skechers")).toBe(true);
    expect(tiktokAdvertiserMatches("HOKA EU", "HOKA")).toBe(true);
    expect(tiktokAdvertiserMatches("NIKE Retail B.V.", "Nike")).toBe(true);
    expect(tiktokAdvertiserMatches("SKECHERS DO BRASIL CALCADOS LTDA.", "Skechers")).toBe(true);
    expect(tiktokAdvertiserMatches("Skechers Official", "Skechers")).toBe(true);
    expect(tiktokAdvertiserMatches("SKECHERS S.À R.L.", "Skechers")).toBe(true);
    expect(tiktokAdvertiserMatches("Deckers Europe B.V.", "HOKA")).toBe(false);
    expect(tiktokAdvertiserMatches("crocsfan99", "Crocs")).toBe(false);
    expect(tiktokAdvertiserMatches("livvinwithjoy", "HOKA")).toBe(false);
  });
  it("normalizes a video ad", () => {
    const a = normalizeTikTokAd({ id: "1", name: "Skechers", title: "Skechers AERO", first_shown_date: Date.UTC(2026, 10, 1), last_shown_date: Date.now(), videos: [{ video_url: "https://v/1.mp4", cover_img: "https://c/1.jpg" }] })!;
    expect(a.format).toBe("video");
    expect(a.platforms).toEqual(["tiktok"]);
    expect(a.startDate).toBe("2026-11-01");
    expect(a.isActive).toBe(true);
    expect(a.media[0]).toEqual({ type: "video", url: "https://v/1.mp4", previewUrl: "https://c/1.jpg" });
  });
  it("keeps advertiser identity, status and the saved cursor in the paid library", async () => {
    vi.stubEnv("APISH_API_KEY", "fixture");
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      ads: [
        { id: "123", advertiser: "HOKA EU", status: "inactive", videos: [{ url: "https://example.com/ad.mp4" }] },
        { id: "456", advertiser: "creator_mentions_hoka" },
      ],
      next_cursor: "second", credits_used: 2,
    })));
    const result = await fetchTikTokLibraryPage({ query: vi.fn().mockResolvedValue([]) }, "HOKA", "first", Date.UTC(2026,10,17));
    const params = new URL(String(fetch.mock.calls[0]?.[0])).searchParams;
    expect(Object.fromEntries(params)).toMatchObject({ q: "HOKA", cursor: "first", type: "advertiser", start_date: "2025-11-17", end_date: "2026-11-17" });
    expect(result).toMatchObject({ available: true, nextCursor: "second", ads: [{ sourceAdId: "123", isActive: false }] });
  });
});
