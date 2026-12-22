"use client";

import { Art } from "@/components/art/objects";
import { RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const message = error instanceof Error ? error.message : "Unexpected error.";
  return (
    <div className="flex min-h-[60vh] flex-col items-start justify-center gap-5">
      <Art name="mug" className="size-28" />
      <h1 className="headline text-[32px] leading-[1.02] sm:text-[44px]">
        This page <em>broke</em>.
      </h1>
      <p className="max-w-md text-base text-muted-foreground">{message}</p>
      <Button variant="primary" onClick={() => retry()} icon={<RotateCcw />}>
        Try again
      </Button>
    </div>
  );
}
