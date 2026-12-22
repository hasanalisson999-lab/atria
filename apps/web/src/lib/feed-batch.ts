"use client";

import { SEED_COOKIE, SEED_TTL_S } from "@/lib/session";

/** The seed is a public sort preference. Persist it without re-rendering the old feed. */
export function nextFeedBatch(previous?: string): string {
  const seed = Math.max(Date.now(), (parseInt(previous ?? "", 36) || 0) + 1).toString(36);
  document.cookie = `${SEED_COOKIE}=${seed}; Max-Age=${SEED_TTL_S}; Path=/; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
  return seed;
}
