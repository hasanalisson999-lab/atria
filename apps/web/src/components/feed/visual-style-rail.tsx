"use client";

import Link from "next/link";
import { useState } from "react";
import { DiscoverRail } from "@/components/feed/discover-rail";
import { feedHref, type FeedQuery } from "@/components/feed/feed-filters";
import { ArrowRight, X } from "@/components/icons";
import type { Tone } from "@/components/shell/hero";
import { sized } from "@/lib/media";
import type { VisualStyleDeck, VisualStyleThumb } from "@/lib/server/ads";
import { cn } from "@/lib/utils";

const TONES: Tone[] = ["pink", "yellow", "red", "blue", "stone", "green"];

/** Ad styles, each shown by two real ads of that style standing on its colour. Pressing one filters the feed; again clears it. */
export function VisualStyleRail({ decks, query }: { decks: VisualStyleDeck[]; query: FeedQuery }) {
  // A style with nothing in it leads nowhere, unless it is the one in use.
  const shown = decks.filter((d) => d.count > 0 || d.id === query.style);
  if (!shown.length) return null;
  return (
    <DiscoverRail label="Ad styles">
      {shown.map((deck, i) => (
        <StyleCard key={deck.id} deck={deck} tone={TONES[i % TONES.length]!} active={query.style === deck.id} dimmed={!!query.style && query.style !== deck.id} href={feedHref(query, { style: query.style === deck.id ? undefined : deck.id })} />
      ))}
    </DiscoverRail>
  );
}

function StyleCard({ deck, tone, active, dimmed, href }: { deck: VisualStyleDeck; tone: Tone; active: boolean; dimmed: boolean; href: string }) {
  const [broken, setBroken] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const ads = deck.thumbs.filter((t) => !broken.includes(t.adId)).slice(0, 2);
  return (
    <Link
      href={href}
      scroll={false}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      title={deck.description}
      onMouseEnter={() => setPlaying(true)}
      onMouseLeave={() => setPlaying(false)}
      onFocus={() => setPlaying(true)}
      onBlur={() => setPlaying(false)}
      className={cn("group flex w-56 shrink-0 snap-start flex-col outline-none transition-opacity duration-200", dimmed && "opacity-45 hover:opacity-100")}
    >
      <span className="flex h-48 items-end justify-center gap-2 px-2">
        {ads.map((ad) => (
          <Still key={ad.adId} ad={ad} playing={playing} onBroken={() => setBroken((ids) => [...ids, ad.adId])} />
        ))}
      </span>
      <span data-tone={tone} className="tone-fill flex items-center gap-3 p-3 group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-inset">
        <span className="min-w-0 flex-1 truncate font-display text-base leading-6 font-semibold tracking-[-0.02em]">{deck.label}</span>
        {active ? <X className="size-5 shrink-0" /> : <ArrowRight className="size-5 shrink-0 transition-transform duration-300 ease-[var(--ease-out-quart)] group-hover:translate-x-1" />}
      </span>
    </Link>
  );
}

/** One whole ad, never cropped. Footage plays, muted, while the card is pointed at. */
function Still({ ad, playing, onBroken }: { ad: VisualStyleThumb; playing: boolean; onBroken: () => void }) {
  const look = "block max-h-full w-auto min-w-0 max-w-[calc(50%-0.25rem)] object-contain object-bottom transition-transform duration-500 ease-[var(--ease-out-quart)] group-hover:-translate-y-1";
  if (ad.video && (playing || !ad.url))
    return <video src={playing ? ad.video : `${ad.video}#t=0.5`} poster={sized(ad.url, 320)} muted loop playsInline autoPlay={playing} preload="metadata" onError={onBroken} className={look} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={sized(ad.url, 320)}
      alt=""
      draggable={false}
      referrerPolicy="no-referrer"
      onError={(e) => {
        const img = e.currentTarget;
        if (!img.dataset.original && ad.url && img.src !== ad.url) {
          img.dataset.original = "1";
          img.src = ad.url;
        } else onBroken();
      }}
      className={look}
    />
  );
}
