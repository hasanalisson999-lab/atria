"use client";

import { AlertCircle, ChevronsLeft, ChevronsRight, Clapperboard, Images, Lightbulb, Loader2, MessageSquare, Palette, RefreshCw, RotateCcw, ScanText, Shuffle, Settings2, Target, WandSparkles, type LucideIcon } from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AdGrid } from "@/components/feed/ad-grid";
import { CreatorSearch } from "@/components/brands/creator-search";
import { useSettingsModal } from "@/components/settings/settings-modal";
import type { FeedAd } from "@/lib/server/ads";
import type { Branding, Ideas, LabEntry, LabSection, Positioning, Remix, Scripts } from "@/lib/server/lab";
import { useFold } from "@/lib/fold";
import { setPath } from "@/lib/slop";
import { Hero } from "@/components/shell/hero";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HumanCheck } from "./human-check";
import { ago, card, EASE, HumanBadge, useSlop, Writing } from "./lab-ui";
import { LabChatView, type BringToScriptPayload, type LabChatMessage } from "./script-chat-composer";
import { ScriptsView } from "./scripts-view";
import { BrandingView, IdeasView, PositioningView, RemixView } from "./strategy-views";

export type LabTab = "scripts" | "chat" | "check" | "positioning" | "branding" | "ideas" | "inspiration" | "organic" | "remix";

interface NavEntry {
  id: LabTab;
  label: string;
  icon: LucideIcon;
  title: string;
  blurb: string;
}

const GROUPS: { label: string; items: NavEntry[] }[] = [
  {
    label: "Create",
    items: [
      { id: "scripts", label: "Video scripts", icon: Clapperboard, title: "Video scripts", blurb: "Scripts you film yourself for TikTok, Reels and YouTube. Each one is checked for AI-sounding lines before you see it." },
      { id: "check", label: "Human check", icon: ScanText, title: "Human check", blurb: "Paste any script, caption or copy. It flags every AI pattern and rewrites it in your voice." },
    ],
  },
  {
    label: "Strategy",
    items: [
      { id: "positioning", label: "Positioning", icon: Target, title: "Positioning", blurb: "What the shoe is, who it's for, and the words that sell it." },
      { id: "branding", label: "Branding", icon: Palette, title: "Branding", blurb: "Personality, voice, colours, type, logo concepts and names for the first shoe." },
      { id: "ideas", label: "Ad ideas", icon: Lightbulb, title: "Ad ideas", blurb: "Eight concepts to shoot, each built on a competitor ad that's still running." },
    ],
  },
  {
    label: "Assistant",
    items: [
      { id: "chat", label: "Chat", icon: MessageSquare, title: "Chat", blurb: "Ask anything about hooks, angles, or scripts — then bring any idea straight into Scripts." },
    ],
  },
];
/** Kept reachable by direct URL (/lab/inspiration, /lab/organic) while hidden from the sidebar UI. */
const HIDDEN_NAV: NavEntry[] = [
  { id: "inspiration", label: "Inspiration", icon: Images, title: "Inspiration", blurb: "Your competitors' ads that have run the longest. Open one and press Remix to make your own version." },
  { id: "organic", label: "Organic content", icon: Clapperboard, title: "Organic content", blurb: "Find TikTok creators talking about a brand or product." },
];
const REMIX: NavEntry = { id: "remix", label: "Remix", icon: Shuffle, title: "Remix", blurb: "Three versions of a proven ad, rewritten for your brand." };

const TABS = new Set<LabTab>(["scripts", "chat", "check", "positioning", "branding", "ideas", "inspiration", "organic", "remix"]);
const AI_TABS: Partial<Record<LabTab, LabSection>> = { scripts: "scripts", positioning: "positioning", branding: "branding", ideas: "ideas", remix: "remix" };

/** The Brand Lab: organic scripts, a human-writing check, positioning, branding, ad ideas and real-ad inspiration. */
export function LabApp({
  brand,
  creatorScope,
  entries: initialEntries,
  profile,
  inspiration,
  remix,
}: {
  brand: { name: string; logo: string | null; products: string; price: string | null; category: string };
  creatorScope: React.ComponentProps<typeof CreatorSearch>["scope"];
  entries: Partial<Record<LabSection, LabEntry>>;
  profile: string;
  inspiration: FeedAd[];
  remix: { adId: string; entry: LabEntry | null } | null;
}) {
  // The URL is the source of truth: /lab/<section>[/<scriptId or adId>].
  const router = useRouter();
    const parts = usePathname().split("/").filter(Boolean);
  const tab: LabTab = TABS.has(parts[1] as LabTab) && (parts[1] !== "remix" || remix) ? (parts[1] as LabTab) : "scripts";
  const scriptId = tab === "scripts" ? (parts[2] ?? null) : null;
  // The chapter of a document section: /lab/positioning/taglines, /lab/ideas/3, /lab/remix/<adId>/v2.
  const chapter = (tab === "remix" ? parts[3] : parts[2]) ?? null;
  const [entries, setEntries] = useState<Partial<Record<LabSection, LabEntry>>>({ ...initialEntries, ...(remix?.entry ? { remix: remix.entry } : {}) });
  const [busy, setBusy] = useState<Partial<Record<LabSection, boolean>>>({});
  const [errors, setErrors] = useState<Partial<Record<LabSection, string>>>({});
  const [chatMessages, setChatMessages] = useState<LabChatMessage[]>([]);
  const [bringingId, setBringingId] = useState<string | null>(null);
  const started = useRef(new Set<string>());

  // Switching sections is instant (no server round trip) but still a real history entry, so Back works.
  const setTab = (t: LabTab) => {
    if (t === tab) return;
    if (t === "inspiration") { router.push("/lab/inspiration"); return; }
    window.history.pushState(null, "", t === "remix" && remix ? `/lab/remix/${remix.adId}` : `/lab/${t}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // Picking a script or a chapter is a real history entry, so Back returns to the previous one.
  const selectScript = useCallback((id: string | null) => {
    const url = id ? `/lab/scripts/${id}` : "/lab/scripts";
    if (window.location.pathname !== url) window.history.pushState(null, "", url + window.location.search);
  }, []);

  const selectChapter = useCallback(
    (id: string) => {
      const base = tab === "remix" && remix ? `/lab/remix/${remix.adId}` : `/lab/${tab}`;
      if (window.location.pathname !== `${base}/${id}`) window.history.pushState(null, "", `${base}/${id}`);
    },
    [tab, remix],
  );

  /** Click-to-edit in Positioning, Branding, Ideas and Remix: shown at once, saved in the background. */
  const edit = useCallback(
    (section: LabSection) => (path: string, value: string) => {
      setEntries((x) => {
        const e = x[section];
        if (!e) return x;
        const data = structuredClone(e.data) as Record<string, unknown>;
        setPath(data, path, value);
        return { ...x, [section]: { ...e, data } };
      });
      void fetch(`/api/lab/${section}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, value, adId: remix?.adId }) })
        .then((r) => r.json() as Promise<{ ok: boolean; error?: string }>)
        .then((j) => !j.ok && setErrors((er) => ({ ...er, [section]: j.error ?? "Couldn't save that edit" })))
        .catch(() => setErrors((er) => ({ ...er, [section]: "Couldn't save that edit. Check your connection." })));
    },
    [remix?.adId],
  );

  const run = useCallback(
    async (section: LabSection, opts: { fix?: boolean } = {}) => {
      setBusy((b) => ({ ...b, [section]: true }));
      setErrors((e) => ({ ...e, [section]: undefined }));
      try {
        const res = await fetch(`/api/lab/${section}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adId: remix?.adId, fix: opts.fix }) });
        const j = (await res.json()) as { ok: true; entry: LabEntry } | { ok: false; error: string };
        if (j.ok) setEntries((x) => ({ ...x, [section]: j.entry }));
        else setErrors((e) => ({ ...e, [section]: j.error }));
      } catch (err) {
        setErrors((e) => ({ ...e, [section]: err instanceof Error ? err.message : "Network error" }));
      } finally {
        setBusy((b) => ({ ...b, [section]: false }));
      }
    },
    [remix?.adId],
  );

  const bringToScripts = useCallback(
    async (messageId: string, payload: BringToScriptPayload) => {
      setBringingId(messageId);
      try {
        const res = await fetch("/api/lab/scripts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: payload.topic,
            platform: payload.platform,
            length: payload.length,
            format: payload.format === "Any format" ? undefined : payload.format,
            model: payload.model,
            effort: payload.effort,
          }),
        });
        const j = (await res.json()) as { ok: true; entry: LabEntry } | { ok: false; error: string };
        if (!j.ok) {
          toast.error(j.error);
          return;
        }
        setEntries((x) => ({ ...x, scripts: j.entry }));
        const first = ((j.entry.data as Scripts | undefined)?.scripts ?? [])[0];
        const target = first ? `/lab/scripts/${first.id}` : "/lab/scripts";
        window.history.pushState(null, "", target);
        window.scrollTo({ top: 0, behavior: "smooth" });
        toast.success("Brought idea into Video scripts");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not turn idea into a script.");
      } finally {
        setBringingId(null);
      }
    },
    [],
  );

  // A section that was never generated is written the first time it's opened.
  useEffect(() => {
    const section = AI_TABS[tab];
    if (!section || entries[section] || started.current.has(section)) return;
    started.current.add(section);
    void run(section);
  }, [tab, entries, run]);

  const all = [...GROUPS.flatMap((g) => g.items), ...HIDDEN_NAV, REMIX];
  const current = all.find((n) => n.id === tab) ?? all[0]!;
  const section = AI_TABS[tab] ?? null;
  const entry = section ? entries[section] : undefined;
  const scriptCount = ((entries.scripts?.data as Scripts | undefined)?.scripts ?? []).length;
  const counts: Partial<Record<LabTab, number>> = { scripts: scriptCount || undefined, chat: chatMessages.length ? Math.ceil(chatMessages.length / 2) : undefined };
  // Scripts and chat are places to work in: they start at the top, without an opening.
  const workspace = tab === "scripts" || tab === "chat";

  return (
    <div className="flex flex-col gap-8">
      {workspace ? (
        <h1 className="sr-only">{current.title}</h1>
      ) : (
        <LabHero current={current} section={section} entry={entry} profile={profile} busy={!!(section && busy[section])} onRegenerate={section ? () => void run(section) : undefined} onFix={section ? () => void run(section, { fix: true }) : undefined} />
      )}
      <LabNav items={all.filter((n) => n.id !== "remix" || remix)} tab={tab} counts={counts} busy={busy} onPick={setTab} flush={workspace} />

      <div className="min-w-0">
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.28, ease: EASE }}>
            {tab === "scripts" ? (
              <ScriptsView selectedId={scriptId} onSelect={selectScript} entry={entries.scripts} busySet={!!busy.scripts} error={errors.scripts} onNewSet={() => void run("scripts")} onOpenChat={() => setTab("chat")} onEntry={(e) => setEntries((x) => ({ ...x, scripts: e }))} />
            ) : tab === "chat" ? (
              <LabChatView messages={chatMessages} setMessages={setChatMessages} bringingId={bringingId} onBringToScripts={bringToScripts} />
            ) : tab === "check" ? (
              <HumanCheck />
            ) : tab === "organic" ? (
              <CreatorSearch brand={brand.name} scope={creatorScope} />
            ) : tab === "inspiration" ? (
              inspiration.length ? (
                <AdGrid ads={inspiration} />
              ) : (
                <div className={cn(card, "p-8 text-sm text-muted-foreground")}>
                  No competitor ads yet. Track competitors in{" "}
                  <Link href="/brands" className="font-medium text-foreground underline-offset-4 hover:underline">
                    Brands
                  </Link>{" "}
                  and they&apos;ll show up here.
                </div>
              )
            ) : section && errors[section] && !entry ? (
              <div className={cn(card, "flex flex-col items-start gap-3 p-6")}>
                <p className="text-sm">{errors[section]}</p>
                <button onClick={() => void run(section)} data-variant="primary" className="atria-btn">
                  <RotateCcw className="size-3.5" /> Try again
                </button>
              </div>
            ) : !entry ? (
              <Writing />
            ) : (
              <div className={cn("transition-opacity", section && busy[section] && "pointer-events-none opacity-50")}>
                {tab === "positioning" ? (
                  <PositioningView d={entry.data as Positioning} chapter={chapter} onChapter={selectChapter} onEdit={edit("positioning")} />
                ) : tab === "branding" ? (
                  <BrandingView d={entry.data as Branding} brand={brand.name} chapter={chapter} onChapter={selectChapter} onEdit={edit("branding")} />
                ) : tab === "ideas" ? (
                  <IdeasView d={entry.data as Ideas} sources={entry.sources} chapter={chapter} onChapter={selectChapter} onEdit={edit("ideas")} />
                ) : (
                  <RemixView d={entry.data as Remix} sources={entry.sources} adId={remix?.adId ?? ""} chapter={chapter} onChapter={selectChapter} onEdit={edit("remix")} />
                )}
              </div>
            )}
            {section && section !== "scripts" && errors[section] && entry && <p className="mt-4 text-sm text-destructive">{errors[section]}</p>}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** All of the Lab in one line. It sticks to the top so another page is always one press away. */
function LabNav({ items, tab, counts, busy, onPick, flush }: { items: NavEntry[]; tab: LabTab; counts: Partial<Record<LabTab, number>>; busy: Partial<Record<LabSection, boolean>>; onPick: (tab: LabTab) => void; flush: boolean }) {
  const { openSettings, prefetchSettings } = useSettingsModal();
  return (
    <div className={cn("sticky top-(--sticky-top) z-20 -mx-4 flex items-center gap-2 border-b bg-background px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8", flush ? "-mt-6 lg:-mt-8" : "-mt-8")}>
      <nav aria-label="Brand Lab" className="no-scrollbar -ml-3 flex min-w-0 flex-1 overflow-x-auto">
        {items.map((n) => {
          const on = n.id === tab;
          const loading = AI_TABS[n.id] && busy[AI_TABS[n.id]!];
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => onPick(n.id)}
              aria-current={on ? "page" : undefined}
              className={cn("relative flex h-14 shrink-0 items-center gap-2 px-3 font-display text-sm font-medium tracking-[-0.01em] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {n.label}
              {loading ? <Loader2 className="size-3.5 animate-spin" /> : counts[n.id] ? <span className="text-xs opacity-60 tabular-nums">{counts[n.id]}</span> : null}
              {on && <motion.span layoutId="lab-nav" className="absolute inset-x-3 bottom-0 h-1 bg-[var(--c-green)]" transition={{ type: "spring", stiffness: 480, damping: 40 }} />}
            </button>
          );
        })}
      </nav>
      <Button variant="ghost" onMouseEnter={prefetchSettings} onClick={() => openSettings("brand")} icon={<Settings2 />} aria-label="Brand settings" title="Brand settings" />
    </div>
  );
}

const LAB_ART: Partial<Record<LabTab, React.ComponentProps<typeof Hero>["art"]>> = {
  check: [["lens", 22, 12, 132, -8], ["mug", 62, 44, 100, 6], ["asterisk", 60, 8, 44], ["heart", 8, 68, 40, -10]],
  positioning: [["flask", 24, 10, 136, -5], ["megaphone", 62, 42, 104, 6], ["asterisk", 60, 6, 44], ["gem", 6, 64, 52, -10]],
  branding: [["cube", 22, 14, 124, -6], ["heart", 64, 48, 84, 10], ["asterisk", 58, 8, 48], ["cloud", 80, 6, 58]],
  ideas: [["flask", 22, 10, 136, 6], ["clapper", 62, 42, 104, 8], ["asterisk", 58, 6, 44], ["gem", 6, 66, 50, -8]],
  inspiration: [["crate", 22, 12, 132, -4], ["shoe", 62, 44, 108, -10], ["heart", 60, 8, 42, 8], ["asterisk", 8, 68, 42]],
  organic: [["clapper", 22, 14, 128, -6], ["mug", 64, 46, 96, 6], ["heart", 60, 8, 44, 10], ["cloud", 80, 4, 58]],
  remix: [["cube", 24, 12, 128, 6], ["clapper", 62, 46, 100, -6], ["asterisk", 58, 6, 44], ["heart", 8, 68, 42, -10]],
};

function LabHero({ current, section, entry, profile, busy, onRegenerate, onFix }: { current: NavEntry; section: LabSection | null; entry?: LabEntry; profile: string; busy: boolean; onRegenerate?: () => void; onFix?: () => void }) {
  const hits = useSlop(section && section !== "scripts" ? entry?.data : null);
  const written = section && section !== "scripts" && entry;
  return (
    <Hero
      label="Brand Lab"
      tone="green"
      title={current.title}
      blurb={current.blurb}
      art={LAB_ART[current.id] ?? LAB_ART.ideas!}
      actions={
        written && (
          <>
            {onRegenerate && (
              <Button variant="primary" onClick={onRegenerate} loading={busy} icon={<RefreshCw />}>
                {busy ? "Rewriting" : "Rewrite all"}
              </Button>
            )}
            {onFix && hits.length > 0 && (
              <Button onClick={onFix} disabled={busy} icon={<WandSparkles />} title="Rewrite only the flagged lines">
                Fix {hits.length} AI {hits.length === 1 ? "pattern" : "patterns"}
              </Button>
            )}
            <span className="flex flex-wrap items-center gap-2 pl-2 text-[13px] text-muted-foreground">
              <HumanBadge hits={hits} fixed={entry.fixed} />
              Written {ago(entry.createdAt)}
              {entry.profile !== profile && section !== "remix" && <span className="text-warn">Your brand details changed since. Rewrite to update.</span>}
            </span>
          </>
        )
      }
    />
  );
}
