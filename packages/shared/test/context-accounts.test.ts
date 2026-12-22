import { afterEach, describe, expect, it, vi } from "vitest";
import { contextAccounts, contextCreditLimit, scrapeContextAccounts } from "../../../apps/web/src/lib/server/context-accounts.ts";

vi.mock("server-only", () => ({}));
afterEach(() => vi.restoreAllMocks());
const accounts = contextAccounts({ CONTEXT_DEV_API_KEY: "first", CONTEXT_DEV_API_KEY_2: "second" });
const callbacks = () => ({ reserve: vi.fn(async () => true), billed: vi.fn(async () => {}), exhausted: vi.fn(async () => {}) });

describe("Separate Context.dev accounts", () => {
  it("uses separate configured 11,000-credit allowances", () => {
    expect(contextCreditLimit(1, {})).toBe(11000);
    expect(contextCreditLimit(2, {})).toBe(11000);
    expect(contextCreditLimit(1, { CONTEXT_DEV_CREDIT_LIMIT: "10500", CONTEXT_DEV_CREDIT_LIMIT_2: "11000" })).toBe(10500);
    expect(contextCreditLimit(2, { CONTEXT_DEV_CREDIT_LIMIT: "10500", CONTEXT_DEV_CREDIT_LIMIT_2: "11000" })).toBe(11000);
  });
  it("preserves distinct credentials and supports using just the second account", () => {
    expect(accounts).toEqual([{ id: 1, provider: "context", apiKey: "first" }, { id: 2, provider: "context_2", apiKey: "second" }]);
    expect(contextAccounts({ CONTEXT_DEV_API_KEY: "first", CONTEXT_DEV_API_KEY_2: "second" }, 2)).toEqual([accounts[1]]);
  });
  it("switches accounts on exhausted credits and bills only the account that supplied the page", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ error_code: "USAGE_EXCEEDED" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ metadata: { title: "Brand" }, key_metadata: { credits_consumed: 1 } }));
    const cb = callbacks();
    expect((await scrapeContextAccounts(accounts, { url: "https://example.com" }, cb)).account.id).toBe(2);
    expect(cb.exhausted).toHaveBeenCalledWith(accounts[0]);
    expect(cb.billed).toHaveBeenCalledExactlyOnceWith(accounts[1], 1);
    expect(fetch.mock.calls.map(([, init]) => (init?.headers as Record<string, string>).Authorization)).toEqual(["Bearer first", "Bearer second"]);
  });
  it("skips a reserved or exhausted allowance without calling that account", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ metadata: { title: "Brand" } }));
    const cb = callbacks();
    cb.reserve.mockResolvedValueOnce(false);
    expect((await scrapeContextAccounts(accounts, { url: "https://example.com" }, cb)).account.id).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("does not spend the second account's credits on a website request rejected by the API", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ error: "Invalid request" }, { status: 400 }));
    await expect(scrapeContextAccounts(accounts, {}, callbacks())).rejects.toThrow("HTTP 400");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('retries a temporary rate limit without billing the rejected attempt',async()=>{
    const fetch=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({error:'Too many requests'},{status:429,headers:{'Retry-After':'0'}}))
      .mockResolvedValueOnce(Response.json({metadata:{title:'Product'},key_metadata:{credits_consumed:1}}));
    const cb=callbacks();
    expect((await scrapeContextAccounts([accounts[0]!],{},cb)).account.id).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);expect(cb.billed).toHaveBeenCalledExactlyOnceWith(accounts[0],1);
  });
});
