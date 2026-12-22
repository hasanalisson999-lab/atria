import Link from "next/link";
import { Art } from "@/components/art/objects";
import { ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="stagger flex min-h-dvh flex-col items-start justify-center gap-6 px-6 sm:px-[12vw]">
      <Art name="binoculars" className="size-32" />
      <h1 className="headline text-[44px] leading-[1.02] sm:text-[72px]">
        Nothing <em>here</em>.
      </h1>
      <p className="text-base text-muted-foreground">That page doesn&apos;t exist, or it moved.</p>
      <Button asChild variant="primary" iconEnd={<ArrowRight />}>
        <Link href="/discover">Back to Discover</Link>
      </Button>
    </main>
  );
}
