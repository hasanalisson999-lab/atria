import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wakeCollection } from "../../../apps/web/src/lib/server/collection-wake.ts";
vi.mock("server-only", () => ({}));
beforeEach(() => { vi.stubEnv("VERCEL", "1"); vi.stubEnv("CRON_SECRET", "fixture-worker-secret"); vi.stubEnv("ATRIA_CLOUD_URL", "https://atria-ads.vercel.app"); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("durable collection worker dispatch", () => {
  it("dispatches exact ingestion scopes to the protected worker and releases only its own wake lease", async () => {
    const query = vi.fn().mockResolvedValueOnce([{ key: "claimed" }]).mockResolvedValue([]);
    const fetch = vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response('{}'));
    const key = "ingest:creatives:footwear:DE:ab000000-0000-4000-8000-000000000001";
    await wakeCollection({query}, {ingestionKey:key});
    const [url,request] = fetch.mock.calls[0]!;
    expect(new URL(String(url)).searchParams.get("resourceKey")).toBe(key);
    expect(request).toMatchObject({method:"GET",headers:{Authorization:"Bearer fixture-worker-secret"}});
    expect(query.mock.calls[1]?.[0]).toContain("value->>'owner'=$2");
    expect(query.mock.calls[1]?.[1]?.[1]).toBe(query.mock.calls[0]?.[1]?.[1]);
  });
  it("polling does not launch another worker when the wake lease is held", async () => {
    const fetch = vi.spyOn(globalThis,"fetch");
    await wakeCollection({query:vi.fn().mockResolvedValue([])}, {ingestionKey:"ingest:brand:ab000000-0000-4000-8000-000000000001"});
    expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps local development from launching hosted collection", async () => {
    vi.stubEnv("VERCEL", "");
    const fetch = vi.spyOn(globalThis,"fetch");const query=vi.fn();
    await wakeCollection({query}, {ingestionKey:"ingest:brand:ab000000-0000-4000-8000-000000000001"});
    expect(fetch).not.toHaveBeenCalled();expect(query).not.toHaveBeenCalled();
  });
});
