import { CATEGORIES } from "@signal/shared";
import { Suspense } from "react";
import { BrandDirectory } from "@/components/brands/brand-directory";
import { ErrorState, SkeletonBlock } from "@/components/states";
import { getBrandLibrary } from "@/lib/server/ads";
import { getMyBrand } from "@/lib/server/my-brand";

export const metadata = { title: "Brands" };

export default function BrandsPage() {
  return (
    <Suspense fallback={<div className="flex flex-col gap-7" aria-label="Loading brands">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2"><SkeletonBlock className="h-10 w-56 rounded-xl" /><SkeletonBlock className="h-4 w-80 rounded-lg" /></div>
        <SkeletonBlock className="h-10 w-80 rounded-xl" />
      </div>
      <SkeletonBlock className="h-10 w-full rounded-xl" />
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
        {Array.from({ length: 6 }).map((_, i) => <SkeletonBlock key={i} className="h-[340px] rounded-xl" />)}
      </div>
    </div>}>
      <BrandsBody />
    </Suspense>
  );
}

async function BrandsBody() {
  const [library, me] = await Promise.all([getBrandLibrary(), getMyBrand()]);
  if (!library.ok) return <ErrorState reason={library.reason} />;
  return <BrandDirectory rows={library.data} myName={me?.name ?? null} competitorNames={me?.competitors ?? []}
    preferredCategory={me?.category ?? null} categories={CATEGORIES.map(({ id, label }) => ({ id, label }))} />;
}
