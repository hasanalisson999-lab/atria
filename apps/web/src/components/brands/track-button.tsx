"use client";

import { Check, EyeOff, Plus, Undo2 } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { setBrandStatus } from "@/app/actions";
import { cn } from "@/lib/utils";

type Status = "tracked" | "discovered" | "ignored";

/** Track / Untrack toggle with optimistic state and an animated check. */
export function TrackButton({ brandId, status, className, size = "md" }: { brandId: string; status: Status; className?: string; size?: "sm" | "md" }) {
  const router = useRouter();
  const [optimistic, setOptimistic] = useOptimistic(status);
  const [pending, start] = useTransition();
  const tracked = optimistic === "tracked";

  const toggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const next: Status = tracked ? "discovered" : "tracked";
    start(async () => {
      setOptimistic(next);
      const r = await setBrandStatus(brandId, next);
      if (r.ok) {
        toast.success(r.message ?? "Saved");
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-label={tracked ? "Following. Press to stop" : "Follow"}
      data-size={size}
      data-variant={tracked ? "primary" : "outline"}
      className={cn("atria-btn z-[2]", className)}
    >
      <span className="relative grid size-3.5 place-items-center">
        <Plus className={cn("absolute size-3.5 transition-all duration-300", tracked ? "scale-0 rotate-90 opacity-0" : "scale-100 opacity-100")} />
        <Check className={cn("absolute size-3.5 transition-all duration-300", tracked ? "scale-100 opacity-100" : "scale-0 -rotate-90 opacity-0")} />
      </span>
      {tracked ? "Following" : "Follow"}
    </button>
  );
}

export function IgnoreButton({ brandId, status, className }: { brandId: string; status: Status; className?: string }) {
  const router = useRouter();
  const [optimistic, setOptimistic] = useOptimistic(status);
  const [pending, start] = useTransition();
  const ignored = optimistic === "ignored";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        start(async () => {
          const next: Status = ignored ? "discovered" : "ignored";
          setOptimistic(next);
          const r = await setBrandStatus(brandId, next);
          if (r.ok) {
            toast.success(r.message ?? "Saved");
            router.refresh();
          } else {
            toast.error(r.error);
          }
        });
      }}
      disabled={pending}
      title={ignored ? "Restore brand" : "Hide this brand everywhere"}
      className={cn("relative z-[2] grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground", className)}
    >
      {ignored ? <Undo2 className="size-3.5" /> : <EyeOff className="size-3.5" />}
    </button>
  );
}
