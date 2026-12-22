"use server";
import { getFeed, type FeedSort } from "@/lib/server/ads";
export async function recentCreatives(
  id: string,
  offset: number,
  sort: FeedSort,
  seed: string,
  platform: string,
  format: string,
  q: string,
) {
  if (
    !/^[a-f0-9-]{36}$/i.test(id) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !["fresh", "newest", "longest"].includes(sort) ||
    typeof q !== "string" ||
    q.length > 500 ||
    typeof seed !== "string" ||
    seed.length > 128
  )
    throw new Error("Invalid creative filters");
  return getFeed({
    niche: "everything",
    brandId: id,
    limit: 100,
    offset,
    sort,
    seed,
    q,
    sinceDate: new Date(Date.now() - 27 * 86400000).toISOString().slice(0, 10),
    format: format === "video" || format === "image" ? format : undefined,
    platform: platform === "meta" || platform === "tiktok" ? platform : undefined,
  });
}
