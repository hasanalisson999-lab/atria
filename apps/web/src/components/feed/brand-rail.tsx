import { ArrowUpRight } from "@/components/icons";
import Link from "next/link";
import { BrandAvatar } from "@/components/brand-avatar";
import { DiscoverRail } from "./discover-rail";

export interface RailBrand {
  id: string;
  name: string;
  logo: string | null;
  small: string | null;
  domain?: string | null;
  ads: number;
  href: string;
  followed?: boolean;
  relevant?: boolean;
}

/** Pure logo-only brand strip: click any brand logo to open its brand page. */
export function BrandRail({
  brands,
  directoryHref,
}: {
  brands: RailBrand[];
  directoryHref: string;
  category?: string;
  title?: string;
}) {
  return (
    <DiscoverRail
      label="Relevant brands"
      action={
        <Link
          href={directoryHref}
          prefetch={false}
          className="inline-flex items-center gap-1 px-1 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          All <ArrowUpRight aria-hidden className="size-3.5" />
        </Link>
      }
    >
      {brands.map((brand) => (
        <Link
          key={brand.id}
          href={brand.href}
          prefetch={false}
          aria-label={brand.name}
          title={brand.name}
          className="group relative flex h-9 min-w-9 shrink-0 snap-start items-center justify-center rounded-lg px-1 transition-transform duration-200 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <BrandAvatar
            name={brand.name}
            src={brand.logo}
            fallbackSrc={brand.small}
            domain={brand.domain}
            className="h-7 w-auto min-w-7 max-w-14 text-xs"
          />
        </Link>
      ))}
    </DiscoverRail>
  );
}
