const PROTECTED_KEYS = new Set([
  "ADSPO_API_KEY",
  "FOREPLAY_API_KEY",
  "CONTEXT_DEV_API_KEY",
  "CONTEXT_DEV_API_KEY_2",
]);

/** Explicitly removed integrations stay disabled even if an old deployment has a stored key. Core providers are never removed. */
export function isScraperRemoved(key: string, env: Record<string, string | undefined> = process.env): boolean {
  if (PROTECTED_KEYS.has(key)) return false;
  return (env.REMOVED_SCRAPER_KEYS ?? "").split(",").map(value => value.trim()).includes(key);
}
