import { HttpError, fetchJson } from "../retry.ts";
import type { MetaAdsProvider } from "./providers.ts";

const API = "https://api.sociavault.com/v1";

/** SociaVault encodes some lists as objects with numeric keys, including nested media. */
export function decodeIndexedArrays(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeIndexedArrays);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value);
  if (entries.length && entries.every(([key]) => /^\d+$/.test(key))) {
    return entries.sort(([a], [b]) => Number(a) - Number(b)).map(([, item]) => decodeIndexedArrays(item));
  }
  return Object.fromEntries(entries.map(([key, item]) => [key, decodeIndexedArrays(item)]));
}

export async function sociaVaultBalance(key: string): Promise<number> {
  const result = await fetchJson<{ credits?: number }>(`${API}/credits`, { headers: { "X-API-Key": key }, timeoutMs: 15_000 });
  if (typeof result.credits !== "number" || result.credits < 0) throw new Error("SociaVault returned an invalid credit balance");
  return result.credits;
}

export const sociaVaultProvider: MetaAdsProvider = {
  id: "sociavault", label: "SociaVault", envKey: "SOCIAVAULT_API_KEY",
  free: { units: 50, period: "lifetime" }, paginated: true, creditBalance: sociaVaultBalance,
  async fetchAds(key, q) {
    const items: unknown[] = [];
    let cursor = q.cursor ?? null;
    let units = 0;
    let pages = 0;
    do {
      const params: Record<string, string> = { country: q.country ?? "ALL", status: "ACTIVE", trim: "false" };
      if (q.pageId) params.pageId = q.pageId;
      else params.query = q.q ?? "";
      if (cursor) params.cursor = cursor;
      const result = await fetchJson<{ success?: boolean; credits_used?: number; data?: { success?: boolean; results?: unknown; searchResults?: unknown; cursor?: string | null } }>(
        `${API}/scrape/facebook-ad-library/${q.pageId ? "company-ads" : "search"}?${new URLSearchParams(params)}`,
        { headers: { "X-API-Key": key }, timeoutMs: 45_000 },
      );
      if (result.success === false || result.data?.success === false) throw new HttpError(502, "SociaVault could not retrieve ads");
      const rows = decodeIndexedArrays(result.data?.results ?? result.data?.searchResults);
      if (!Array.isArray(rows)) throw new HttpError(502, "SociaVault returned an unsupported ad response");
      items.push(...rows);
      units += result.credits_used ?? 1;
      pages++;
      cursor = result.data?.cursor || null;
    } while (!q.singlePage && cursor && items.length < q.limit && pages < Math.min(15, Math.ceil(q.limit / 25) + 1));
    return { items: q.singlePage ? items : items.slice(0, q.limit), units, nextCursor: cursor };
  },
};
