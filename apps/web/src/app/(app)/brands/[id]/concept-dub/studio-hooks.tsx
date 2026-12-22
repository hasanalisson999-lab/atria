"use client";

import {
  Send,
  ArrowUpRight,
  Copy,
  Loader2,
  Sparkles,
  Play,
  Search,
  Wand2,
  ArrowDownWideNarrow,
  ChevronDown,
  TextQuote,
} from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { compareHook, exploreHook, type HookExploration } from "./studio-hook-actions";
import { studioAsk, type Citation } from "@/app/studio-actions";
import { useAdPanel } from "@/components/ad/ad-panel";
import { Answer } from "@/components/ai/answer";
import { BrandAvatar } from "@/components/brand-avatar";
import type { FeedAd } from "@/lib/server/ads";
import type { Hook } from "@/lib/server/brand-profile";
import { AdTile } from "@/components/feed/ad-tile";
import { Picture } from "./catalog";
import { SearchField } from "./controls";
import { daysText } from "@/lib/format";
import { cn } from "@/lib/utils";

type Sort = "longest" | "used" | "active";

const QUICK = (brand: string) => [
  {
    label: "Analyze this hook",
    q: "What makes this opening distinctive? Separate observations from hypotheses about its appeal.",
  },
  {
    label: "5 variations for us",
    q: "Write 5 variations of this hook for our brand, same mechanism, different words. One line each.",
  },
  {
    label: "Best opening visual",
    q: "Describe the best first 3 seconds of video to pair with this hook for our brand (shot list, max 5 lines).",
  },
  {
    label: `Who else does this?`,
    q: `Which other brands in the library use a similar angle to this ${brand} hook, and how do they differ?`,
  },
];

function MiniAd({
  ad,
  onOpen,
  caption,
  className,
}: {
  ad: FeedAd;
  onOpen: () => void;
  caption?: string | null;
  className?: string;
}) {
  return (
    <button onClick={onOpen} className={cn("group/mini flex min-w-0 flex-col gap-2 text-left", className)}>
      <span className="relative block w-full overflow-hidden rounded-xl transition-transform duration-300 ease-[var(--ease-out-quart)] group-hover/mini:-translate-y-0.5">
        {ad.thumbnail_url || ad.saved_preview_url ? (
          <Picture urls={[ad.thumbnail_url, ad.saved_preview_url]} alt={ad.headline ?? "Open creative"} />
        ) : (
          <span className="grid aspect-[4/5] place-items-center bg-transparent p-3 text-center text-xs text-muted-foreground">
            {ad.headline ?? ad.body_text?.slice(0, 80) ?? "Text ad"}
          </span>
        )}
        <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition-[opacity,background-color] duration-200 group-hover/mini:bg-black/25 group-hover/mini:opacity-100">
          <span className="grid size-9 place-items-center rounded-lg bg-card text-black shadow-lg">
            <Play className="size-3.5 fill-current" />
          </span>
        </span>
        {(ad.days_running ?? 0) > 0 && (
          <span className="absolute top-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 tabular-nums text-[11px] text-white backdrop-blur">
            {daysText(ad.days_running)}
          </span>
        )}
      </span>
      {caption !== undefined && (
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-1.5">
            <BrandAvatar
              name={ad.brand_name}
              src={ad.brand_logo}
              fallbackSrc={ad.brand_logo_small}
              className="size-5"
            />
            <span className="truncate text-xs font-semibold">{ad.brand_name}</span>
          </span>
          {caption && (
            <span className="line-clamp-2 text-xs leading-snug text-muted-foreground">&ldquo;{caption}&rdquo;</span>
          )}
        </span>
      )}
    </button>
  );
}

function openingLine(text: string) {
  const first = text.trim().split(/\n|(?<=[.!?])\s+/)[0] ?? "";
  return first.length > 220 ? first.slice(0, 218).replace(/\s+\S*$/, "") + "…" : first;
}
function normalized(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}
function AskHook({ hook, brandName, examples }: { hook: Hook; brandName: string; examples: string[] }) {
  const [answers, setAnswers] = useState<{ q: string; text: string; citations: Citation[]; model?: string }[]>([]);
  const [input, setInput] = useState("");
  const [pending, start] = useTransition();
  const ask = (q: string) => {
    const question = q.trim();
    if (!question || pending) return;
    setInput("");
    start(async () => {
      const prompt = `${question}\n\nThe hook: "${hook.text}" — from ${brandName}, ran up to ${hook.maxDays} days across ${hook.ads} ad${hook.ads === 1 ? "" : "s"}. Related openings from the library, for comparison only: ${JSON.stringify(examples.slice(0, 3))}. Do not assume ad performance from runtime. Keep the answer tight.`;
      const r = await studioAsk([{ role: "user", text: prompt }], null);
      if (r.ok) setAnswers((a) => [...a, { q: question, text: r.text, citations: r.citations, model: r.model }]);
      else {
        setInput(question);
        toast.error(r.error);
      }
    });
  };
  return (
    <div className="studio-hook-ai flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg text-pink-ink">
          <Sparkles className="size-4" />
        </span>
        <span className="text-sm font-semibold">Ask AI about this hook</span>
        <Link
          href="/lab/ideas"
          className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          Open in Studio <ArrowUpRight className="size-3" />
        </Link>
      </div>
      {!!examples.length && (
        <details className="dub-context">
          <summary>
            Compare with {Math.min(3, examples.length)} similar {examples.length === 1 ? "opening" : "openings"} from{" "}
            {brandName}
          </summary>
          {examples.slice(0, 3).map((line) => (
            <p key={line}>“{line}”</p>
          ))}
          <button
            className="dub-more"
            disabled={pending}
            onClick={() =>
              setInput(
                "Compare this hook with the other" +
                  brandName +
                  " openings. How do the promises and language differ? Suggest one fresh angle.",
              )
            }
          >
            Use comparison prompt <ArrowUpRight size={14} />
          </button>
        </details>
      )}
      <div className="flex flex-wrap gap-1.5">
        {QUICK(brandName).map((s) => (
          <button
            key={s.label}
            disabled={pending}
            onClick={() => setInput(s.q)}
            className="bp-secondary disabled:opacity-50"
          >
            <Wand2 className="size-3 text-pink-ink" />
            {s.label}
          </button>
        ))}
      </div>
      <AnimatePresence initial={false}>
        {answers.map((a, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col gap-2 rounded-xl bg-transparent p-4"
          >
            <span className="text-xs font-medium text-muted-foreground">{a.q}</span>
            <Answer text={a.text} citations={a.citations} compact />
            {a.model && <span className="tabular-nums text-[11px] text-muted-foreground/70">by {a.model}</span>}
          </motion.div>
        ))}
        {pending && (
          <motion.div
            key="pending"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-2 rounded-xl bg-transparent p-4"
          >
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Thinking with real ads from your library…
            </span>
            <div className="skeleton-shimmer h-3 w-11/12 rounded" />
            <div className="skeleton-shimmer h-3 w-9/12 rounded" />
            <div className="skeleton-shimmer h-3 w-10/12 rounded" />
          </motion.div>
        )}
      </AnimatePresence>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="dub-prompt"
      >
        <textarea
          disabled={pending}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Ask about this hook"
          placeholder="Compare the opening lines, suggest a visual, or write your own question…"
        />
        <div className="dub-between">
          <small>
            Uses this hook
            {examples.length
              ? " and " +
                Math.min(3, examples.length) +
                (examples.length === 1 ? " similar opening" : " similar openings")
              : ""}
            . Sends only on submit.
          </small>
          <button disabled={!input.trim() || pending} className="bp-primary">
            <Send size={14} />
            Ask AI
          </button>
        </div>
      </form>
    </div>
  );
}

/** Other brands are opt-in, so the hooks tab stays about this brand. */
function CompareOthers({
  hook,
  brandId,
  onOpen,
}: {
  hook: Hook;
  brandId: string;
  onOpen: (ads: FeedAd[], id: string) => void;
}) {
  const [state, setState] = useState<"idle" | "loading" | (FeedAd & { opening: string | null })[]>("idle");
  if (state === "idle")
    return (
      <button
        onClick={() => {
          setState("loading");
          void compareHook(hook.text, brandId).then((r) => setState(r.ok ? r.data : []));
        }}
        className="bp-secondary self-start"
      >
        <Search className="size-3.5" /> Compare with other brands using this angle
      </button>
    );
  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-4">
      <h4 className="text-xs font-medium tracking-[-0.02em] text-muted-foreground uppercase">
        Other brands, same angle
      </h4>
      {state === "loading" ? (
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton-shimmer aspect-[4/5] rounded-xl" />
          ))}
        </div>
      ) : state.length ? (
        <div className="stagger grid grid-cols-2 items-start gap-x-3 gap-y-4 sm:grid-cols-3">
          {state.map((a) => (
            <MiniAd key={a.id} ad={a} caption={a.opening} onOpen={() => onOpen(state, a.id)} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No close matches from other brands.</p>
      )}
    </section>
  );
}

export function HookExplorer({ hooks, brandId, brandName }: { hooks: Hook[]; brandId: string; brandName: string }) {
  const panel = useAdPanel();
  const [sel, setSel] = useState(0);
  const [view, setView] = useState("creatives");
  const [sort, setSort] = useState<Sort>("longest");
  const [source, setSource] = useState("all");
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<Record<string, HookExploration | "error">>({});
  const detailRef = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const base = hooks.filter(
      (h) => (!f || h.text.toLowerCase().includes(f)) && (source === "all" || h.source === source),
    );
    return [...base].sort((a, b) =>
      sort === "active"
        ? b.active - a.active || b.ads - a.ads
        : sort === "used"
          ? b.ads - a.ads || b.maxDays - a.maxDays
          : b.maxDays - a.maxDays || b.ads - a.ads,
    );
  }, [hooks, sort, filter, source]);
  const hook = list[Math.min(sel, Math.max(0, list.length - 1))];
  const key = hook ? `${hook.source}|${hook.text}|${hook.exampleId}` : "";
  const ex = data[key];

  useEffect(() => {
    if (!hook || data[key]) return;
    let live = true;
    void exploreHook(hook.text, brandId, hook.adIds.length ? hook.adIds : [hook.exampleId])
      .then((r) => {
        if (live) setData((d) => ({ ...d, [key]: r.ok ? r.data : "error" }));
      })
      .catch(() => {
        if (live) setData((d) => ({ ...d, [key]: "error" }));
      });
    return () => {
      live = false;
    };
  }, [key, hook, brandId, data]);

  const seen = new Set([normalized(openingLine(hook?.text ?? ""))]);
  const similar = (ex && ex !== "error" ? ex.related : []).flatMap((ad) => {
    const opening = openingLine(ad.opening || ad.body_text || ad.headline || "");
    const key = normalized(opening);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ ...ad, opening }];
  });
  const openings = similar.map((a) => a.opening);
  const pick = (i: number) => {
    setSel(i);
    setView("creatives");
    const top = detailRef.current?.getBoundingClientRect().top;
    if (top != null && (top < 115 || window.innerWidth < 1024)) window.scrollBy(0, top - 125);
  };
  const open = (ads: FeedAd[], id: string) =>
    panel.open(
      id,
      ads.map((a) => ({ id: a.id, thumbnail_url: a.thumbnail_url })),
    );

  return (
    <div className="dub-stack">
      <div className="dub-tools">
        <SearchField
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setSel(0);
          }}
          placeholder="Search opening lines"
        />
        <label className="dub-filter">
          <TextQuote size={15} />
          <select
            aria-label="Hook source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setSel(0);
            }}
          >
            <option value="all">All sources</option>
            <option value="copy">Ad copy</option>
            <option value="ai">AI-detected</option>
          </select>
          <ChevronDown size={14} />
        </label>
        <label className="dub-filter">
          <ArrowDownWideNarrow size={15} />
          <select
            aria-label="Sort hooks"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as Sort);
              setSel(0);
            }}
          >
            <option value="longest">Longest running</option>
            <option value="used">Most used</option>
            <option value="active">Most active</option>
          </select>
          <ChevronDown size={14} />
        </label>
      </div>
      {!hook ? (
        <p className="dub-empty">No hooks match. Try a different phrase or source.</p>
      ) : (
        <div className="dub-split dub-hooks">
          <aside className="dub-scroll" key={sort + source + filter}>
            <div className="dub-between">
              <h3>Hooks · {list.length}</h3>
              <p>Longest run</p>
            </div>
            {list.map((h, i) => (
              <button
                key={h.source + h.text + h.exampleId}
                className="dub-hook-row"
                aria-pressed={hook === h}
                onClick={() => pick(i)}
              >
                <span className="line-clamp-2">{h.text}</span>
                <b>{h.maxDays}d</b>
                <small>
                  <span data-ai={h.source === "ai"}>{h.source === "ai" ? "AI-detected" : "Ad copy"}</span> · {h.ads} ad
                  {h.ads === 1 ? "" : "s"}{" "}
                  <span className="dub-live" data-live={h.active > 0}>
                    {h.active} active
                  </span>
                </small>
              </button>
            ))}
          </aside>
          <div className="dub-panel dub-enter dub-hook-detail" ref={detailRef} key={key}>
            <div className="dub-between">
              <p>{hook.source === "ai" ? "AI-detected hook · Saved analysis" : "Opening line · Ad copy"}</p>
              <button
                className="bp-secondary"
                onClick={() =>
                  navigator.clipboard
                    .writeText(hook.text)
                    .then(() => toast.success("Hook copied"))
                    .catch(() => toast.error("Copy unavailable"))
                }
              >
                <Copy size={14} />
                Copy
              </button>
            </div>
            <blockquote>“{hook.text}”</blockquote>
            <div className="dub-between">
              <p>
                <span className="dub-live" data-live={hook.active > 0}>
                  {hook.active} active
                </span>{" "}
                · {hook.ads} ad{hook.ads === 1 ? "" : "s"} · Up to {hook.maxDays} days
              </p>
              <button className="bp-secondary" onClick={() => panel.open(hook.exampleId, [{ id: hook.exampleId }])}>
                Open ad <ArrowUpRight size={14} />
              </button>
            </div>
            <div className="dub-subnav" role="group" aria-label="Hook research">
              {["creatives", "similar", "assistant"].map((id, i) => (
                <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>
                  {i === 2 && <Sparkles size={14} />}
                  {["Creatives", "Similar copy", "Ask AI"][i]}
                  {i !== 2 && ex && ex !== "error" && <small>{i ? similar.length : ex.same.length}</small>}
                </button>
              ))}
            </div>
            <div hidden={view !== "assistant"}>
              <AskHook hook={hook} brandName={brandName} examples={openings} />
            </div>
            {view !== "assistant" &&
              (!ex ? (
                <p role="status">Loading saved creatives…</p>
              ) : ex === "error" ? (
                <p>Couldn’t load the saved creatives.</p>
              ) : view === "creatives" ? (
                <>
                  <div className="dub-hook-gallery dub-enter">
                    {ex.same.map((a, i) => (
                      <div key={a.id}>
                        <AdTile ad={a} index={i} onOpen={(id) => open(ex.same, id)} selected={panel.openId === a.id} />
                      </div>
                    ))}
                  </div>
                  {!ex.same.length && <p>No saved creatives available.</p>}
                </>
              ) : (
                <>
                  <h3>Similar copy from {brandName}</h3>
                  <div className="dub-related dub-enter">
                    {similar.map((a) => (
                      <button key={a.id} onClick={() => open(similar, a.id)}>
                        <span>
                          <Picture urls={[a.thumbnail_url, a.saved_preview_url]} />
                        </span>
                        <span>
                          {a.opening}
                          <small>
                            {a.is_active ? "Active" : "Inactive"}
                            {a.days_running != null && " · " + a.days_running + " days"} · {a.format}
                          </small>
                        </span>
                        <ArrowUpRight size={16} />
                      </button>
                    ))}
                  </div>
                  {!similar.length && <p>No other saved ads use similar wording.</p>}
                  <CompareOthers hook={hook} brandId={brandId} onOpen={open} />
                </>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
