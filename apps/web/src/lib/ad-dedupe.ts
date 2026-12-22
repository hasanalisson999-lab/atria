type AdIdentity = { id: string; source_ad_id?: string; platforms?: string[]; dedupe_key?: string };
export function adIdentityKey(ad: AdIdentity): string {
  return ad.dedupe_key ?? (ad.source_ad_id ? `${ad.platforms?.includes("tiktok") ? "tiktok" : "meta"}:${ad.source_ad_id}` : ad.id);
}
/** Preserve order when pages overlap or an ad is returned through two providers. */
export function uniqueAdRows<T extends AdIdentity>(rows: readonly T[]): T[] {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const nativeIds = new Set<string>();
  return rows.filter((ad) => {
    const key = adIdentityKey(ad);
    const native = ad.source_ad_id ? `${ad.platforms?.includes("tiktok") ? "tiktok" : "meta"}:${ad.source_ad_id}` : null;
    const duplicate = ids.has(ad.id) || keys.has(key) || (!!native && nativeIds.has(native));
    ids.add(ad.id); keys.add(key);
    if (native) nativeIds.add(native);
    return !duplicate;
  });
}
