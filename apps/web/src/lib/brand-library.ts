import type { BrandListRow, BrandSort } from "./server/ads";
import type { WebsiteReference, BrandShowcase } from "./brand-reference";
import { normName } from "./norm";

export type DirectoryBrand = Pick<BrandListRow, "id" | "name" | "category" | "status" | "quality" | "domain" | "ads" | "active_ads" | "new_14d" | "longest_days" | "is_curated" | "logo_url"> & { showcase?: BrandShowcase | null };
export type BrandEvidence = { thumbs: string[]; headline: string | null; logo_small: string | null; website_reference: WebsiteReference | null };
export type LibraryCategory = { id: string; label: string };
export const libraryTabs = [
  { id: "brands", label: "All brands" },
  { id: "tracked", label: "Tracking" },
  { id: "unvetted", label: "Unvetted" },
  { id: "ignored", label: "Hidden" },
];

export function matchesBrandTab(b: DirectoryBrand, tab: string) {
  if (tab === "tracked" || tab === "ignored") return b.status === tab;
  if (b.status === "ignored") return false;
  if (tab === "unvetted") return b.quality !== "brand";
  return b.quality === "brand" && (tab === "brands" || b.category === tab);
}

export function sortBrands(rows: DirectoryBrand[], sort: BrandSort) {
  return [...rows].sort((a, b) => {
    if (sort === "az") return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    const rank = sort === "proven" ? (b.longest_days ?? -1) - (a.longest_days ?? -1)
      : sort === "live" ? b.active_ads - a.active_ads
      : b.new_14d - a.new_14d || b.active_ads - a.active_ads || b.ads - a.ads;
    return rank || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

export function brandCounts(rows: Pick<DirectoryBrand, "category" | "status" | "quality">[]) {
  const totals = { brands: 0, tracked: 0, unvetted: 0, ignored: 0 };
  const counts: Record<string, number> = {};
  for (const b of rows) {
    if (b.status === "ignored") { totals.ignored++; continue; }
    if (b.status === "tracked") totals.tracked++;
    if (b.quality !== "brand") { totals.unvetted++; continue; }
    totals.brands++;
    if (b.category) counts[b.category] = (counts[b.category] ?? 0) + 1;
  }
  return { ...counts, ...totals } as Record<string, number>;
}

export function profileCompetitors(rows: DirectoryBrand[], names: string[], ownName: string | null) {
  const ranked = sortBrands(rows.filter(b => b.status !== "ignored" && b.quality === "brand"), "live");
  const selected = [...new Set(names.map(normName))].filter(name => name !== normName(ownName ?? ""));
  return selected.flatMap(name => ranked.find(b => normName(b.name) === name) ?? []);
}
