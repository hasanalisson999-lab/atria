import { SkeletonBlock } from "@/components/states";
import { cn } from "@/lib/utils";

export default function BrandDetailLoading() {
  return (
    <div className="flex flex-col gap-6" aria-label="Loading brand">
      <SkeletonBlock className="h-4 w-24 rounded-md" />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <SkeletonBlock className="size-16 rounded-2xl" />
          <div className="flex flex-col gap-2">
            <SkeletonBlock className="h-9 w-56 rounded-xl" />
            <SkeletonBlock className="h-4 w-72 rounded-lg" />
          </div>
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-32 rounded-lg" />
          <SkeletonBlock className="h-9 w-24 rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <SkeletonBlock className="h-10 w-full max-w-2xl rounded-xl" />
      <div className="columns-2 gap-4 md:columns-3 lg:columns-4">
        {Array.from({ length: 12 }).map((_, i) => (
          <SkeletonBlock
            key={i}
            className={cn("mb-4 rounded-2xl", ["aspect-[4/5]", "aspect-square", "aspect-[9/16]"][i % 3])}
          />
        ))}
      </div>
    </div>
  );
}
