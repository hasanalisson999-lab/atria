import { describe, expect, it, vi } from "vitest";
import { isScraperRemoved } from "../src/sources/source-config.ts";
import { envStatus } from "../src/env.ts";
import { fetchWithFallback } from "../src/sources/providers.ts";

describe("Removed scraper integrations", () => {
  it("does not expose removed keys in Settings and includes Context.dev status without its value", () => {
    const env = { REMOVED_SCRAPER_KEYS: " SEARCHAPI_API_KEY, SOCIAVAULT_API_KEY ", SEARCHAPI_API_KEY: "old-secret", CONTEXT_DEV_API_KEY: "new-secret" };
    expect(isScraperRemoved("SEARCHAPI_API_KEY", env)).toBe(true);
    const status = envStatus(env);
    expect(status.some(item => item.key === "SEARCHAPI_API_KEY")).toBe(false);
    expect(status.find(item => item.key === "CONTEXT_DEV_API_KEY")).toMatchObject({ state: "configured", group: "webscrapers" });
    expect(JSON.stringify(status)).not.toContain("new-secret");
  });
  it("never queries a removed provider even if an old key is still configured", async () => {
    const fetchAds = vi.fn();
    const db = { query: vi.fn() };
    const result = await fetchWithFallback(db, { q: "shoes", limit: 10 }, {
      env: { REMOVED_SCRAPER_KEYS: "OLD_KEY", OLD_KEY: "old-secret" },
      providers: [{ id: "old", label: "Old", envKey: "OLD_KEY", free: { units: 100, period: "lifetime" }, fetchAds }],
    });
    expect(result).toEqual({ ads: [], provider: null, tried: [] });
    expect(fetchAds).not.toHaveBeenCalled();
    expect(db.query).not.toHaveBeenCalled();
  });
});
