export interface CollectionScope { country?: string; brandId?: string }
export function collectionScope(scope: CollectionScope = {}): CollectionScope {
  const country = scope.country?.toUpperCase() ?? "ALL";
  if (!/^(ALL|[A-Z]{2})$/.test(country)) throw new Error("Choose a valid country");
  if (scope.brandId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scope.brandId)) throw new Error("Invalid brand");
  return { country, brandId: scope.brandId?.toLowerCase() };
}
export function collectionKey(kind: "brand" | "category" | "creatives", resource: string, input: CollectionScope = {}): string {
  const scope = collectionScope(input);
  return `ingest:${kind}:${resource}${scope.country !== "ALL" || scope.brandId ? `:${scope.country}:${scope.brandId ?? "all"}` : ""}`;
}

/** Keep pending cursors in round-robin order and add only newly approved pages. */
export function resumeCreativePages<T extends { id: string }>(available: T[], checkpoint?: { pages?: T[]; completedPages?: string[] }): T[] {
  if (!checkpoint) return available;
  const approved = new Set(available.map(page => page.id));
  const completed = new Set(checkpoint.completedPages ?? []);
  const pending = (checkpoint.pages ?? []).filter(page => approved.has(page.id) && !completed.has(page.id));
  const seen = new Set(pending.map(page => page.id));
  return [...pending, ...available.filter(page => !seen.has(page.id) && !completed.has(page.id))];
}
