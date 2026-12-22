"use server";
import { getAdsByIds } from "@/lib/server/ads";
export async function loadInsightAds(brandId: string, ids: string[]) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 16 ||
    !/^[a-f0-9-]{36}$/i.test(brandId) ||
    !ids.every((id) => typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id))
  )
    return [];
  const result = await getAdsByIds(ids);
  if (!result.ok) throw new Error("Could not load creatives");
  return result.data.filter((a) => a.brand_id === brandId);
}
