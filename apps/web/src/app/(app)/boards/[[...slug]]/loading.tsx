import { HeroSkeleton } from "@/components/shell/hero";
import { SkeletonBlock } from "@/components/states";

export default function BoardsLoading() {
  return (
    <div className="flex flex-col gap-8" aria-label="Loading boards">
      <HeroSkeleton />
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-72" />
        ))}
      </div>
    </div>
  );
}
