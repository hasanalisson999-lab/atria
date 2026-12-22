"use client";

import { ArrowUpRight, Loader2, Play, Search, UsersRound, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import type { creatorSearchScope } from "@signal/shared";
import type { CreatorPage, CreatorPost } from "@/app/api/creators/route";
import { MediaMasonry } from "@/components/feed/ad-grid";
import { cn } from "@/lib/utils";

type CreatorPlatform = "tiktok" | "youtube" | "youtube_ads";

const PLATFORMS: { id: CreatorPlatform; label: string }[] = [
  { id: "tiktok", label: "TikTok" },
  { id: "youtube", label: "YouTube" },
  { id: "youtube_ads", label: "YouTube Ads" },
];

export function CreatorSearch({
  brand,
  scope,
  domain,
  directLinks = false,
}: {
  directLinks?: boolean;
  brand: string;
  scope: ReturnType<typeof creatorSearchScope>;
  domain?: string | null;
}) {
  const [platform, setPlatform] = useState<CreatorPlatform>("tiktok");
  const [query, setQuery] = useState(scope.query);
  const [searched, setSearched] = useState(scope.query);
  const [match, setMatch] = useState(scope.match);
  const [posts, setPosts] = useState<CreatorPost[] | null>(null);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<CreatorPost | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const visited = useRef(new Set<string>());
  const reqVersion = useRef(0);

  const load = useCallback(async (term: string, brandMatch: string, nextPlatform: CreatorPlatform, page?: string) => {
    const version = ++reqVersion.current;
    setPending(true);
    setError("");
    if (!page) {
      visited.current.clear();
      setPosts(null);
      setNextPage(null);
      setPartial(false);
    }
    try {
      const searchParams = new URLSearchParams({ q: term, platform: nextPlatform });
      if (brandMatch !== term) searchParams.set("match", brandMatch);
      if (domain) searchParams.set("domain", domain);
      if (page) searchParams.set("page", page);
      const response = await fetch(`/api/creators?${searchParams}`, { signal: AbortSignal.timeout(55_000) });
      const result = await response.json() as CreatorPage & { error?: string };
      if (version !== reqVersion.current) return;
      if (!response.ok) throw new Error(result.error ?? "Creator search failed.");
      if (page) visited.current.add(page);
      setNextPage(result.nextPage && !visited.current.has(result.nextPage) ? result.nextPage : null);
      setPartial(!!result.partial);
      setPosts(current => {
        const unique = new Map((page ? current ?? [] : []).map(post => [post.id, post]));
        for (const post of result.posts) if (!unique.has(post.id)) unique.set(post.id, post);
        return [...unique.values()];
      });
    } catch (error) {
      if (version !== reqVersion.current) return;
      setError(error instanceof Error ? error.message : "Creator search failed.");
    } finally {
      if (version === reqVersion.current) setPending(false);
    }
  }, [domain]);

  useEffect(() => {
    if (!directLinks) return;
    const start = window.setTimeout(() => void load(scope.query, scope.match, platform), 0);
    return () => window.clearTimeout(start);
  }, [directLinks, load, platform, scope.match, scope.query]);

  function search(nextPlatform = platform) {
    const input = query.trim().replace(/\s+/g, " ");
    const scoped = [brand, scope.query].some(name => name.toLowerCase() === input.toLowerCase());
    const term = scoped ? scope.query : input;
    if (term.length < 2) return;
    const brandMatch = scoped ? scope.match : term;
    setQuery(term);
    setSearched(term);
    setMatch(brandMatch);
    void load(term, brandMatch, nextPlatform);
  }

  function switchPlatform(next: CreatorPlatform) {
    if (next === platform) return;
    setPlatform(next);
    setSelected(null);
    reqVersion.current += 1;
    setPending(false);
    setError("");
    setSearched(query);
    setPosts(null);
    setNextPage(null);
  }

  const ratio = selected?.width && selected.height ? selected.width / selected.height : selected?.source === "youtube" ? 16 / 9 : 9 / 16;

  const heading =
    platform === "youtube"
      ? "YouTube creator videos"
      : platform === "youtube_ads"
        ? "YouTube Ads Transparency"
        : "Organic TikTok videos";

  const externalSearchHref =
    platform === "youtube"
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(searched)}`
      : platform === "youtube_ads"
        ? `https://adstransparency.google.com/?domain=${encodeURIComponent(domain ?? searched)}`
        : `https://www.tiktok.com/search?q=${encodeURIComponent(searched)}`;

  const externalSearchLabel =
    platform === "youtube"
      ? "Search on YouTube"
      : platform === "youtube_ads"
        ? "Open Google Ads Transparency"
        : "Search on TikTok";

  const postUrl = (post: CreatorPost) => {
    if (post.externalUrl) return post.externalUrl;
    if (post.source === "youtube") return `https://www.youtube.com/watch?v=${post.id}`;
    return `https://www.tiktok.com/@${post.handle}/${post.photo ? "photo" : "video"}/${post.id}`;
  };

  return (
    <section className="gl-creator-search" aria-label={heading}>
      <div className="gl-creator-banner"><div><p className="gl-kicker">Creator discovery</p><h3>{heading}</h3><p>Search verified public content for this brand and related products.</p></div><UsersRound className="size-10 shrink-0" strokeWidth={1.3}/></div>
      <div className="gl-panel"><div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="gl-creator-platforms" role="tablist" aria-label="Creator platform">
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={platform === p.id}
                onClick={() => switchPlatform(p.id)}
                className={cn(
                  "rounded-full px-3 py-1 font-medium transition-colors",
                  platform === p.id ? "bg-card text-foreground shadow-[var(--shadow-card)]" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <a className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" href={externalSearchHref} target="_blank" rel="noreferrer">{externalSearchLabel} <ArrowUpRight className="size-4" /></a>
      </div>
      <form className="gl-creator-controls" onSubmit={event => { event.preventDefault(); search(); }}>
        <input className="gl-creator-input" aria-label="Brand or product name" minLength={2} maxLength={100} value={query} onChange={event => setQuery(event.target.value)} required />
        <button type="submit" disabled={pending} className="gl-primary">{pending ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} {directLinks ? "Search" : "Find creators"}</button>
      </form></div>
      {posts === null && !pending && !error && <div className="gl-creator-idle"><Search className="size-8"/><h3>Discover creators on your terms</h3><p>Choose TikTok, YouTube or YouTube Ads, enter a relevant brand or product, and search when ready.</p></div>}
      {pending && posts === null && <p role="status" className="text-sm text-muted-foreground">Searching {platform === "tiktok" ? "TikTok" : platform === "youtube" ? "YouTube" : "YouTube Ads"}…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {posts !== null && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          {posts.length > 0 ? `${posts.length.toLocaleString()} ${platform === "youtube_ads" ? "ads" : "posts"}` : nextPage ? "No matches on this page. Load more to keep looking." : "No matching results found."}
          {partial && " from cache. More results are temporarily unavailable."}
        </p>
      )}
      {!!posts?.length && <MediaMasonry>{posts.map(post => {
        const openExternal = directLinks || post.source === "youtube_ad";
        const TileIcon = openExternal ? ArrowUpRight : Play;
        const tileClass = "gl-creator-tile group flex w-full cursor-pointer flex-col gap-2 rounded-[20px] text-left focus-visible:outline-2 focus-visible:outline-offset-4";
        const content = (<>
            {post.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="h-auto w-full rounded-[20px]" width={post.width} height={post.height} loading="lazy" referrerPolicy="no-referrer" src={post.cover} alt="" />
            )}
            <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold group-hover:underline">
              <span className="truncate">{post.source === "youtube_ad" ? (post.name ?? post.handle) : `@${post.handle}`}</span>
              <TileIcon className="size-4 shrink-0" aria-hidden />
            </span>
            <span className="line-clamp-2 text-sm text-muted-foreground">{post.caption}</span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {post.role && <span>{post.role}</span>}
              {post.views !== undefined && <span>{post.views.toLocaleString()} views</span>}
            </span>
        </>);
        return <article key={post.id}>{openExternal ? (
          <a className={tileClass} href={postUrl(post)} target="_blank" rel="noreferrer">{content}</a>
        ) : (
          <button type="button" aria-haspopup="dialog" className={tileClass} onClick={event => { opener.current = event.currentTarget; setSelected(post); }}>{content}</button>
        )}</article>;
      })}</MediaMasonry>}
      {nextPage && (
        <button type="button" disabled={pending} onClick={() => void load(searched, match, platform, nextPage)} className="inline-flex h-10 items-center gap-2 self-center rounded-xl border px-4 text-sm font-medium hover:bg-secondary disabled:opacity-60">
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {pending ? "Loading more…" : "Load more"}
        </button>
      )}
      <Dialog.Root open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }}>
        {selected && (
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm" />
            <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-[81] flex max-h-[92dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-3xl border bg-card p-4 shadow-xl sm:p-5" style={{ maxWidth: `clamp(20rem, calc(67dvh * ${ratio} + 2.5rem), 56rem)` }} onCloseAutoFocus={event => {
              event.preventDefault();
              opener.current?.focus();
            }}>
              <div className="flex items-center justify-between gap-3">
                <Dialog.Title className="min-w-0 truncate font-semibold">@{selected.handle}</Dialog.Title>
                <Dialog.Close aria-label="Close player" className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-secondary"><X className="size-5" /></Dialog.Close>
              </div>
              <iframe
                className="w-full shrink-0 rounded-xl"
                style={{ aspectRatio: ratio }}
                title={`${selected.source === "youtube" ? "YouTube" : "TikTok"} video by @${selected.handle}`}
                src={selected.source === "youtube" ? `https://www.youtube.com/embed/${selected.id}` : `https://www.tiktok.com/player/v1/${selected.id}?rel=0`}
                allow="fullscreen"
                allowFullScreen
              />
              <a className="inline-flex items-center gap-1.5 self-start text-sm font-medium hover:underline" href={postUrl(selected)} target="_blank" rel="noreferrer">Open on {selected.source === "youtube" ? "YouTube" : "TikTok"} <ArrowUpRight className="size-4" /></a>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </section>
  );
}
