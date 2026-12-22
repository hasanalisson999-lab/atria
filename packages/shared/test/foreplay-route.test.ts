import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "../../../apps/web/src/app/api/brands/[id]/foreplay/route.ts";
import { getSql } from "../../../apps/web/src/lib/server/db.ts";
import { fetchWithFallback } from "../src/sources/providers.ts";
import type { Sql } from "../src/db/client.ts";

vi.mock("@signal/shared", async () => ({
  fetchWithFallback: (await import("../src/sources/providers.ts")).fetchWithFallback,
  foreplayProvider: { id: "foreplay" },
  storeAtriaAds: vi.fn(), foreplayBalance: vi.fn(),
}));
vi.mock("../src/sources/providers.ts", () => ({ fetchWithFallback: vi.fn() }));
vi.mock("@/lib/server/db", () => ({ getSql: vi.fn(), isUnavailable: () => false }));
vi.mock("@/lib/server/request-access", () => ({ scraperAccess: () => true }));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/lib/server/brand-metrics",()=>({refreshBrandMetrics:vi.fn(async()=>{})}));

const id = "11111111-1111-4111-8111-111111111111";
const call = () => POST(new Request(`https://example.com/api/brands/${id}/foreplay`, { method: "POST" }), { params: Promise.resolve({ id }) });
let database: PGlite;
beforeAll(async () => {
  database = new PGlite();
  await database.exec(`create table brands(id uuid, name text, platform text, platform_page_id text);
    create table search_cache(key text primary key, provider text, result jsonb, created_at timestamptz default now());
    insert into brands values ('${id}', 'Oatly', 'meta', '42');`);
  const sql = async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const statement = parts.reduce((out, part, index) => out + (index ? "$" + index : "") + part, "");
    return (await database.query(statement, values)).rows;
  };
  vi.mocked(getSql).mockReturnValue(sql as unknown as Sql);
});
afterAll(async () => database.close());

describe("Foreplay collection", () => {
  it("prevents concurrent calls, reuses a successful empty page, and releases failed claims", async () => {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const released = new Promise<void>(resolve => { release = resolve; });
    const collect = vi.mocked(fetchWithFallback);
    collect.mockImplementationOnce(async () => {
      enter();
      await released;
      return { provider: "foreplay", ads: [], tried: [] };
    });
    const first = call();
    await entered;
    expect((await call()).status).toBe(409);
    release();
    expect(await (await first).json()).toEqual({ found: 0, added: 0 });
    expect(await (await call()).json()).toEqual({ found: 0, added: 0, cached: true });
    expect(collect).toHaveBeenCalledTimes(1);

    await database.exec("update search_cache set created_at = now() - interval '7 hours'");
    collect.mockResolvedValueOnce({ provider: null, ads: [], tried: [{ provider: "foreplay", outcome: "HTTP 401" }] });
    expect((await call()).status).toBe(503);
    collect.mockResolvedValueOnce({ provider: "foreplay", ads: [], tried: [] });
    expect((await call()).status).toBe(200);
    expect(collect).toHaveBeenCalledTimes(3);
  });
});
