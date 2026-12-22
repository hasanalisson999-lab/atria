import { HeroSkeleton } from "@/components/shell/hero";
import { SkeletonBlock } from "@/components/states";

export default function TrackingLoading() {
  return (
    <div className="flex flex-col gap-8" aria-label="Loading tracking">
      <HeroSkeleton />
      <SkeletonBlock className="h-80 w-full" />
      <div className="flex flex-col">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex h-20 items-center gap-4 border-b">
            <SkeletonBlock className="size-14 shrink-0" />
            <SkeletonBlock className="h-4 w-40" />
            <SkeletonBlock className="ml-auto h-4 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}
