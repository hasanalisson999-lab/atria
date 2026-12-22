import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchMonidTikTokAdsPage,
  fetchMonidTikTokCreators,
  fetchMonidYouTubeAds,
  fetchMonidYouTubeVideos,
  fromMonidMetaAd,
  monidMetaProvider,
  normalizeAdLibraryItem,
  runMonidEndpoint,
  tiktokAdvertiserMatches,
} from "../src/index.ts";

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Monid integration", () => {
  it("handles sync 200 and async 202 polling with exact billing", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonRes({ runId: "run_async_1", status: "RUNNING", price: { amount: { value: 0.0008, currency: "USD" } } }, 202),
      )
      .mockResolvedValueOnce(
        jsonRes({
          runId: "run_async_1",
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          billing: { reportedCost: { value: 800, unit: "MICRO_DOLLAR", currency: "USD" } },
          billedUnits: 1,
          output: { ok: true },
        }),
      );

    const res = await runMonidEndpoint<{ ok: boolean }>("monid_live_test_async", "anyapi", "/tiktok.ad_library_search", { advertiserName: "Gymshark" });
    expect(res.output).toEqual({ ok: true });
    expect(res.usd).toBeCloseTo(0.0008, 6);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("scrapes TikTok organic creators for $0 via sft /free/tiktok/search", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonRes({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        price: { amount: { value: 0, currency: "USD" } },
        billing: { reportedCost: { value: 0, unit: "MICRO_DOLLAR", currency: "USD" } },
        output: {
          query: "Gymshark",
          videos: [
            {
              id: "7714783900882455839",
              url: "https://www.tiktok.com/@creator1/video/7714783900882455839",
              author: { handle: "creator1", displayName: "Creator One" },
              text: "Trying the new Gymshark leggings",
              views: 25186,
              durationSeconds: 32,
              thumbnailUrl: "https://p16-common-sign.tiktokcdn-us.com/cover.jpg",
            },
          ],
        },
      }),
    );

    const res = await fetchMonidTikTokCreators("monid_live_test_tt_free", "Gymshark");
    expect(res.usd).toBe(0);
    expect(res.videos).toHaveLength(1);
    expect(res.videos[0]).toMatchObject({
      id: "7714783900882455839",
      platform: "tiktok",
      handle: "creator1",
      views: 25186,
      isPhoto: false,
    });
  });

  it("scrapes YouTube videos for $0 via sft /free/youtube/search", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonRes({
        status: "COMPLETED",
        providerResponse: { httpStatus: 200 },
        price: { amount: { value: 0, currency: "USD" } },
        output: {
          query: "Gymshark",
          videos: [
            {
              id: "iMxd6ndzWEA",
              url: "https://www.youtube.com/watch?v=iMxd6ndzWEA",
              author: { handle: "MiaSSinclair", displayName: "Mia Sinclair" },
              channel: { id: "UC59PXWUixLoN9UNCqKR8IXQ", name: "Mia Sinclair" },
              title: "Apex X Analis: New Gymshark Drop",
              views: 3380,
              durationSeconds: 558,
              thumbnailUrl: "https://i.ytimg.com/vi/iMxd6ndzWEA/hq720.jpg",
            },
          ],
        },
      }),
    );

    const res = await fetchMonidYouTubeVideos("monid_live_test_yt_free", "Gymshark");
    expect(res.usd).toBe(0);
    expect(res.via).toBe("sft");
    expect(res.videos[0]).toMatchObject({
      id: "iMxd6ndzWEA",
      platform: "youtube",
      handle: "MiaSSinclair",
      views: 3380,
    });
  });

  it("scrapes TikTok Ad Library ads via anyapi /tiktok.ad_library_search and filters non-matching/empty ads", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonRes({ balance: { value: 1, currency: "USD" } }))
      .mockResolvedValueOnce(
        jsonRes({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          price: { amount: { value: 0.0008, currency: "USD" } },
          output: {
            data: {
              nextCursor: "cur_next_123",
              ads: [
                {
                  adId: "1883870609848402",
                  adTitle: "Take this as your sign to elevate your workout wardrobe",
                  brandName: "GYMSHARK LTD",
                  coverUrl: "https://p16-common-sign.tiktokcdn.com/cover.jpeg",
                  videoUrl: "https://library.tiktok.com/api/v1/cdn/video.mp4",
                  firstShownUtc: 1796515200,
                  lastShownUtc: 1796515200,
                  status: "1",
                  url: "https://library.tiktok.com/ads/detail/?ad_id=1883870609848402",
                },
                {
                  adId: "9999",
                  adTitle: "No media should be skipped",
                  brandName: "GYMSHARK LTD",
                  coverUrl: "",
                  videoUrl: "",
                },
                {
                  adId: "8888",
                  adTitle: "Different brand should be skipped",
                  brandName: "UNRELATED STORE",
                  coverUrl: "https://p16-common-sign.tiktokcdn.com/other.jpeg",
                  videoUrl: "https://library.tiktok.com/api/v1/cdn/other.mp4",
                },
              ],
            },
          },
        }),
      );

    const res = await fetchMonidTikTokAdsPage("monid_live_test_tt_ads", "Gymshark", {
      matchAdvertiser: tiktokAdvertiserMatches,
    });
    expect(res.ads).toHaveLength(1);
    expect(res.ads[0]).toMatchObject({
      source: "tiktok_ad_library",
      sourceAdId: "1883870609848402",
      format: "video",
      platforms: ["tiktok"],
    });
    expect(res.nextCursor).toBe("anyapi:GB:cur_next_123");
  });

  it("scrapes YouTube ads from Google Ads Transparency via scrapecreators /google-ads/company-ads", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonRes({ balance: { value: 1, currency: "USD" } }))
      .mockResolvedValueOnce(
        jsonRes({
          status: "COMPLETED",
          providerResponse: { httpStatus: 200 },
          price: { amount: { value: 0.00188, currency: "USD" } },
          output: {
            success: true,
            cursor: "next_yt_cursor",
            number_of_ads_estimate: 120,
            ads: [
              {
                advertiserId: "AR05501100765344694273",
                creativeId: "CR02544398051317907457",
                format: "video",
                adUrl: "https://adstransparency.google.com/advertiser/AR05501100765344694273/creative/CR02544398051317907457",
                advertiserName: "Gymshark Ltd",
                domain: "gymshark.com",
                imageUrl: null,
                firstShown: "2025-05-09T15:19:14.000Z",
                lastShown: "2026-12-07T17:21:53.000Z",
              },
            ],
          },
        }),
      );

    const res = await fetchMonidYouTubeAds("monid_live_test_yt_ads", "https://www.gymshark.com/collections");
    expect(res.ads).toHaveLength(1);
    expect(res.ads[0]?.creativeId).toBe("CR02544398051317907457");
    expect(res.nextCursor).toBe("next_yt_cursor");
  });

  it("converts AnyAPI Facebook company ads into normalized Meta Ad Library creatives", async () => {
    const raw = fromMonidMetaAd({
      id: "1372280910935969",
      pageId: "593362580723328",
      pageName: "Linjer",
      active: true,
      adCount: 5,
      startDate: 1785999600,
      endDate: 1796630400,
      platforms: ["FACEBOOK", "INSTAGRAM"],
      text: "I've been wearing the Fleur petal chain necklace for 3 weeks now.",
      title: "Shop with Daniella",
      caption: "linjer.co",
      ctaText: "Shop now",
      ctaType: "SHOP_NOW",
      linkUrl: "https://linjer.co/shop-with-Danstuh",
      displayFormat: "VIDEO",
      media: [{ type: "video", url: "https://scontent.fbcdn.net/thumb.jpg", videoUrl: "https://video.fbcdn.net/ad.mp4" }],
    });

    const normalized = normalizeAdLibraryItem(raw, { source: "meta_ad_library" });
    expect(normalized).not.toBeNull();
    expect(normalized).toMatchObject({
      sourceAdId: "1372280910935969",
      format: "video",
      cta: "Shop now",
      landingDomain: "linjer.co",
    });
    expect(normalized?.brand?.platformPageId).toBe("593362580723328");
    expect(monidMetaProvider.id).toBe("monid");
  });
});
