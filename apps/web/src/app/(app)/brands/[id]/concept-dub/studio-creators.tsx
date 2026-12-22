"use client";

import { DisplayNumber } from "./display-number";
import {
  ArrowUpRight,
  Loader2,
  Play,
  Search,
  X,
  Eye,
  ChevronDown,
  ArrowDownWideNarrow,
  Radio,
  UsersRound,
} from "@/components/icons";
import { TikTokLogo } from "@/components/icons/brand-marks";
import { Picture } from "./catalog";
import { SearchField } from "./controls";
import { Dialog } from "radix-ui";
import { useRef, useState } from "react";
import type { creatorSearchScope } from "@signal/shared";
import type { CreatorPage, CreatorPost } from "@/app/api/creators/route";
import { useAdPanel } from "@/components/ad/ad-panel";
import type { SavedSearches } from "./saved-creators";

type CreatorPlatform = "tiktok" | "youtube" | "youtube_ads";

const PLATFORMS: { id: CreatorPlatform; label: string }[] = [
  { id: "tiktok", label: "TikTok" },
  { id: "youtube", label: "YouTube" },
  { id: "youtube_ads", label: "YouTube Ads" },
];

type SearchState = CreatorPage & { term: string; match: string; savedAt?: string; visited: string[] };
const running = new Map<string, Promise<CreatorPage>>();
const pages = new Map<string, { time: number; result: CreatorPage }>();
async function searchPage(params: URLSearchParams) {
  const key = params.toString(),
    cached = pages.get(key);
  if (cached && Date.now() - cached.time < (cached.result.posts.length ? 10 * 60_000 : 30_000)) return cached.result;
  const pending = running.get(key);
  if (pending) return pending;
  const request = fetch("/api/creators?" + key, { signal: AbortSignal.timeout(55000) })
    .then(async (response) => {
      const result = (await response.json()) as CreatorPage & { error?: string };
      if (!response.ok) throw new Error(result.error || "Search failed");
      if (!result.partial) {
        if (pages.size >= 50) pages.delete(pages.keys().next().value!);
        pages.set(key, { time: Date.now(), result });
      }
      return result;
    })
    .finally(() => running.delete(key));
  running.set(key, request);
  return request;
}

export function CreatorSearch({
  brand,
  scope,
  domain,
  saved,
  suggestions,
}: {
  brand: string;
  scope: ReturnType<typeof creatorSearchScope>;
  domain?: string | null;
  saved: SavedSearches;
  suggestions: string[];
}) {
  const [platform, setPlatform] = useState<CreatorPlatform>("tiktok");
  const [results, setResults] = useState<Partial<Record<CreatorPlatform, SearchState>>>(() =>
    Object.fromEntries(
      PLATFORMS.flatMap(({ id }) =>
        saved[id] ? [[id, { ...saved[id], term: scope.query, match: scope.match, visited: [] }]] : [],
      ),
    ),
  );
  const [queries, setQueries] = useState<Partial<Record<CreatorPlatform, string>>>({});
  const [loading, setLoading] = useState<Partial<Record<CreatorPlatform, boolean>>>({});
  const [errors, setErrors] = useState<Partial<Record<CreatorPlatform, string>>>({});
  const [sorts, setSorts] = useState<Partial<Record<CreatorPlatform, string>>>({});
  const [filters, setFilters] = useState<Partial<Record<CreatorPlatform, string>>>({});
  const sort = sorts[platform] ?? "relevance",
    filter = filters[platform] ?? "";
  function setSort(value: string) {
    setSorts((s) => ({ ...s, [platform]: value }));
  }
  function setFilter(value: string) {
    setFilters((f) => ({ ...f, [platform]: value }));
  }
  const [selected, setSelected] = useState<CreatorPost | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useAdPanel();
  const isAds = platform === "youtube_ads";
  const query = queries[platform] ?? (isAds && domain ? domain : scope.query);
  function setQuery(value: string) {
    setQueries((q) => ({ ...q, [platform]: value }));
  }
  const data = results[platform],
    pending = loading[platform],
    error = errors[platform];
  const localFilter = filter.trim().toLowerCase();
  const posts = (data?.posts ?? []).filter((p) =>
    [p.handle, p.name, p.caption, p.role].join(" ").toLowerCase().includes(localFilter),
  );
  if (sort === "views") posts.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  if (sort === "name") posts.sort((a, b) => (a.name || a.handle).localeCompare(b.name || b.handle));
  const channels = new Set(posts.map((p) => p.handle).filter(Boolean));
  const views = posts.filter((p) => p.views != null);
  const name = PLATFORMS.find((p) => p.id === platform)!.label;
  const heading = isAds ? "YouTube ads" : name + " creators";
  const external =
    platform === "youtube"
      ? "https://www.youtube.com/results?search_query=" + encodeURIComponent(query)
      : isAds
        ? "https://adstransparency.google.com/?domain=" + encodeURIComponent(query)
        : "https://www.tiktok.com/search?q=" + encodeURIComponent(query);
  const postUrl = (p: CreatorPost) =>
    p.externalUrl ||
    (p.source === "youtube"
      ? "https://www.youtube.com/watch?v=" + p.id
      : p.source === "youtube_ad"
        ? external
        : "https://www.tiktok.com/@" + p.handle + "/" + (p.photo ? "photo" : "video") + "/" + p.id);
  const ratio =
    selected?.width && selected.height
      ? selected.width / selected.height
      : selected?.source === "youtube"
        ? 16 / 9
        : 9 / 16;
  async function search(page?: string) {
    const input = query.trim().replace(/\s+/g, " ");
    if (pending || (!page && (input.length < 2 || input.length > 100))) return;
    const scoped = [brand, scope.query, ...(isAds && domain ? [domain] : [])].some(
      (item) => item.toLowerCase() === input.toLowerCase(),
    );
    const term = page && data ? data.term : scoped ? scope.query : input;
    const match = page && data ? data.match : scoped ? scope.match : term;
    const params = new URLSearchParams({ q: term, platform });
    if (term !== match) params.set("match", match);
    const target = isAds && term !== scope.query ? term : domain;
    if (target) params.set("domain", target);
    if (page) params.set("page", page);
    setLoading((s) => ({ ...s, [platform]: true }));
    setErrors((s) => ({ ...s, [platform]: "" }));
    if (!page) {
      setFilter("");
      setSort("relevance");
    }
    try {
      const result = await searchPage(params);
      if (result.partial && !result.posts.length)
        throw Error("The provider is unavailable. Try again or open the source.");
      const unique = new Map((page ? (data?.posts ?? []) : []).map((post) => [post.id, post]));
      for (const post of result.posts) unique.set(post.id, post);
      const visited = page ? [...(data?.visited ?? []), page] : [];
      const nextPage = result.nextPage && !visited.includes(result.nextPage) ? result.nextPage : null;
      setResults((s) => ({
        ...s,
        [platform]: { term, match, posts: [...unique.values()], nextPage, visited, partial: result.partial },
      }));
    } catch (e) {
      setErrors((s) => ({ ...s, [platform]: e instanceof Error ? e.message : "Could not search this platform." }));
    } finally {
      setLoading((s) => ({ ...s, [platform]: false }));
    }
  }
  return (
    <section className="dub-stack dub-creators" aria-label="Creator discovery">
      <div className="dub-between">
        <div className="dub-platforms" role="group" aria-label="Creator platform">
          {PLATFORMS.map((p) => (
            <button
              type="button"
              key={p.id}
              aria-pressed={p.id === platform}
              onClick={() => {
                setPlatform(p.id);
              }}
            >
              <PlatformMark platform={p.id} />
              {p.label}
              {loading[p.id] ? (
                <Loader2 size={14} className="animate-spin" />
              ) : results[p.id]?.posts.length ? (
                <small>{results[p.id]?.posts.length}</small>
              ) : null}
            </button>
          ))}
        </div>
        <a className="dub-source" href={external} target="_blank" rel="noreferrer">
          Open {isAds ? "Ads Transparency" : name}
          <ArrowUpRight size={14} />
        </a>
      </div>
      <div className="dub-creator-search">
        <div>
          <h2>{heading}</h2>
          <p>{isAds ? "Look up an advertiser by website domain." : "Search by brand, product or topic."}</p>
        </div>
        <form
          className="dub-tools dub-creator-query"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={isAds ? "Advertiser domain" : "Brand or product name"}
          />
          <button
            className="bp-primary"
            disabled={pending || query.trim().length < 2 || query.length > 100}
            type="submit"
          >
            {pending ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            {isAds ? "Find ads" : "Find creators"}
          </button>
        </form>
      </div>
      {pending && (
        <div className="dub-load" role="status">
          Searching {name}… You can switch platforms while results load.
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!data && !pending && (
        <div className="dub-starter dub-enter" key={platform}>
          <PlatformMark platform={platform} />
          <h2>{isAds ? "Explore ads from " + (domain ?? brand) : "Who’s talking about " + brand + "?"}</h2>
          <p>
            {isAds
              ? "Select Find ads to check this domain on YouTube."
              : "Try a topic from this brand’s ad copy, then select Find creators."}
          </p>
          {!isAds && (
            <div className="dub-tools">
              {suggestions.map((word) => (
                <button key={word} className="bp-secondary" onClick={() => setQuery(brand + " " + word)}>
                  {brand} {word}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {data && (
        <>
          <div className="dub-between">
            <div className="dub-result-summary">
              <h3>{isAds && data.term === scope.query ? (domain ?? brand) : data.term}</h3>
              <span>
                <Radio size={14} />
                {posts.length} {isAds ? "ads" : "posts"}
              </span>
              {!!channels.size && !isAds && (
                <span>
                  <UsersRound size={14} />
                  {channels.size} channels
                </span>
              )}
              {!!views.length && (
                <span>
                  <Eye size={14} />
                  <DisplayNumber value={views.reduce((a, p) => a + (p.views ?? 0), 0)} compact /> reported views
                </span>
              )}
              {data.savedAt && (
                <small>
                  Saved {new Date(data.savedAt).toLocaleDateString("en", { month: "short", day: "numeric" })}
                </small>
              )}
              {data.partial && <small>Library matches</small>}
            </div>
            {!!data.posts.length && (
              <div className="dub-tools">
                <SearchField placeholder="Filter results" value={filter} onChange={setFilter} />
                <label className="dub-filter">
                  <ArrowDownWideNarrow size={16} />
                  <select aria-label="Sort results" value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="relevance">Relevance</option>
                    {!!data.posts.some((p) => p.views != null) && <option value="views">Most views</option>}
                    <option value="name">Name</option>
                  </select>
                  <ChevronDown size={14} />
                </label>
              </div>
            )}
          </div>
          {!posts.length && (
            <p className="dub-empty">
              {filter ? "No matches in these results." : "No results found. Try a different search."}
            </p>
          )}
          <div className="dub-reels">
            {posts.map((post) => {
              const content = (
                <>
                  {post.cover || post.source === "youtube" ? (
                    <span className="dub-cover">
                      <Picture
                        urls={[
                          post.cover,
                          post.source === "youtube" ? "https://i.ytimg.com/vi/" + post.id + "/hqdefault.jpg" : null,
                        ]}
                      />
                    </span>
                  ) : (
                    <span className="dub-cover-missing">
                      <PlatformMark platform={platform} />
                      Preview unavailable
                    </span>
                  )}
                  <span className="dub-channel">
                    <PlatformMark platform={platform} />
                    <strong>{post.name || post.handle}</strong>
                    {isAds ? <ArrowUpRight size={15} /> : <Play size={14} />}
                  </span>
                  {post.handle && post.source !== "youtube_ad" && post.name !== post.handle && (
                    <small>@{post.handle.replace(/^@/, "")}</small>
                  )}
                  <span className="line-clamp-2">{post.caption}</span>
                  <small>
                    {post.role}
                    {post.daysRunning != null && " · " + post.daysRunning + " days"}
                    {post.views != null && " · " + post.views.toLocaleString("en") + " views"}
                  </small>
                </>
              );
              return (
                <article key={post.id}>
                  {isAds ? (
                    <a href={postUrl(post)} target="_blank" rel="noreferrer">
                      {content}
                    </a>
                  ) : (
                    <button
                      aria-haspopup="dialog"
                      type="button"
                      onClick={(e) => {
                        if (post.adId) {
                          panel.open(post.adId, [{ id: post.adId }]);
                          return;
                        }
                        opener.current = e.currentTarget;
                        setSelected(post);
                      }}
                    >
                      {content}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          {data.nextPage && (
            <button className="bp-secondary self-center" disabled={pending} onClick={() => void search(data.nextPage!)}>
              Load more
            </button>
          )}
        </>
      )}
      <Dialog.Root
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        {selected && (
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed top-1/2 left-1/2 z-[81] flex max-h-[92dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl border bg-card p-4 shadow-xl sm:p-5"
              style={{ maxWidth: `clamp(20rem, calc(67dvh * ${ratio} + 2.5rem), 56rem)` }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                opener.current?.focus();
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <Dialog.Title className="min-w-0 truncate font-semibold">@{selected.handle}</Dialog.Title>
                <Dialog.Close
                  aria-label="Close player"
                  className="grid size-8 shrink-0 place-items-center rounded-full hover:text-pink-ink"
                >
                  <X className="size-5" />
                </Dialog.Close>
              </div>
              <iframe
                className="w-full shrink-0 rounded-xl"
                style={{ aspectRatio: ratio }}
                title={`${selected.source === "youtube" ? "YouTube" : "TikTok"} video by @${selected.handle}`}
                src={
                  selected.source === "youtube"
                    ? `https://www.youtube.com/embed/${selected.id}`
                    : `https://www.tiktok.com/player/v1/${selected.id}?rel=0`
                }
                allow="fullscreen"
                allowFullScreen
              />
              <a
                className="inline-flex items-center gap-1.5 self-start text-sm font-medium hover:underline"
                href={postUrl(selected)}
                target="_blank"
                rel="noreferrer"
              >
                Open on {selected.source === "youtube" ? "YouTube" : "TikTok"} <ArrowUpRight className="size-4" />
              </a>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </section>
  );
}
function PlatformMark({ platform }: { platform: CreatorPlatform }) {
  if (platform === "tiktok") return <TikTokLogo />;
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" role="img" aria-label="YouTube">
      <path
        fill="#f00"
        d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8Z"
      />
      <path d="M9.6 15.6 15.84 12 9.6 8.4Z" fill="#fff" />
    </svg>
  );
}
