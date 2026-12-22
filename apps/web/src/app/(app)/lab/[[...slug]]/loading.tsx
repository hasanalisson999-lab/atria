import { HeroSkeleton } from "@/components/shell/hero";
import { SkeletonBlock } from "@/components/states";

export default function LabLoading() {
  return (
    <div className="flex flex-col gap-8" aria-label="Loading Brand Lab">
      <HeroSkeleton />
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-44" />
        ))}
      </div>
    </div>
  );
}
