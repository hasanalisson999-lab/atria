import { SkeletonBlock } from "@/components/states";
import { cn } from "@/lib/utils";

export default function DiscoverLoading() {
  return (
    <div className="flex flex-col gap-4" aria-label="Loading Discover">
      <SkeletonBlock className="h-9 w-96 max-w-full" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-64 w-56 shrink-0" />
        ))}
      </div>
      <div className="columns-2 gap-4 md:columns-3 lg:columns-4">
        {Array.from({ length: 12 }).map((_, i) => (
          <SkeletonBlock
            key={i}
            className={cn("mb-4 rounded-2xl", ["aspect-[9/16]", "aspect-square", "aspect-[4/5]"][i % 3])}
          />
        ))}
      </div>
    </div>
  );
}
