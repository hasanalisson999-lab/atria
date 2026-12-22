"use server";

import { cookies } from "next/headers";
import { type FeedAd, type FeedParams, getFeed, newFeedSeed } from "@/lib/server/ads";
import { SEED_COOKIE, SEED_TTL_S } from "@/lib/session";

/** "New batch": a new seed for the next hour. Already-seen ads sink, so the batch is genuinely new. */
export async function newFeedBatch(): Promise<string> {
  const jar = await cookies();
  const previous = parseInt(jar.get(SEED_COOKIE)?.value ?? "", 36) || 0;
  const seed = Math.max(Date.now(), previous + 1).toString(36);
  jar.set(SEED_COOKIE, seed, { maxAge: SEED_TTL_S, path: "/", sameSite: "lax" });
  return seed;
}

/** Infinite scroll: the next page of the same feed (same filters, same seed). */
export async function loadMoreFeed(params: Omit<FeedParams, "limit" | "offset">, offset: number): Promise<{ ok: true; ads: FeedAd[] } | { ok: false; error: string }> {
  const seed = params.seed ?? (await cookies()).get(SEED_COOKIE)?.value ?? newFeedSeed();
  const r = await getFeed({ ...params, seed, offset: Math.max(0, offset), limit: 48, pageOnly: true });
  return r.ok ? { ok: true, ads: r.data.ads } : { ok: false, error: r.reason };
}
