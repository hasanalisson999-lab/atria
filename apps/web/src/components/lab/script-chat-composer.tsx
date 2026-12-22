"use client";

import type { AvailableModel, Provider, ThinkingEffort } from "@signal/shared/ai";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Cpu,
  Lightbulb,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  X,
} from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { CopyBtn, EASE } from "./lab-ui";

const PLATFORMS = [
  { id: "TikTok", short: "TikTok" },
  { id: "Instagram Reels", short: "Reels" },
  { id: "YouTube Shorts", short: "Shorts" },
  { id: "YouTube", short: "YouTube" },
] as const;

const LENGTHS = ["15s", "30s", "60s", "3-5 min"] as const;

const FORMATS = [
  "Any format",
  "Founder story",
  "Build in public",
  "How it works",
  "Day in the life",
  "Behind the scenes",
  "Reply to a comment",
  "Problem and fix",
  "Myth vs fact",
];

const EFFORT_STEPS: { id: ThinkingEffort; label: string; hint: string }[] = [
  { id: "low", label: "Low", hint: "Fast & concise" },
  { id: "medium", label: "Medium", hint: "Balanced depth" },
  { id: "high", label: "High", hint: "Deepest creative thinking" },
];

export interface LabChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string;
  effort?: ThinkingEffort;
}

export interface BringToScriptPayload {
  topic: string;
  platform: string;
  length: string;
  format: string;
  model: { provider: Provider; id: string } | null;
  effort: ThinkingEffort;
}

/** Renders inline **bold**, *italic*, and `code` cleanly without raw markdown symbols. */
function InlineMarkdown({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (/^\*\*[^*\n]+\*\*$/.test(part)) {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (/^`[^`\n]+`$/.test(part)) {
          return (
            <code key={i} className="rounded bg-secondary px-1.5 py-0.5 tabular-nums text-[13px] text-foreground">
              {part.slice(1, -1)}
            </code>
          );
        }
        if (/^\*[^*\n]+\*$/.test(part)) {
          return (
            <em key={i} className="italic">
              {part.slice(1, -1)}
            </em>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

/** Structured block renderer for AI chat replies: headings, numbered cards, clean bullets, quotes, paragraphs. */
function StructuredReply({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <h4 key={`h-${i}`} className="pt-1 font-display text-base font-medium tracking-[-0.02em] text-foreground">
          <InlineMarkdown text={headingMatch[1]!} />
        </h4>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("> ")) {
        quoteLines.push(lines[i]!.trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="rounded-r-xl border-l-2 border-foreground/30 bg-surface/65 px-3 py-2 text-sm leading-relaxed text-foreground/90 dark:bg-white/[0.03]"
        >
          <InlineMarkdown text={quoteLines.join(" ")} />
        </blockquote>,
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: { num: string; text: string }[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i]!.trim())) {
        const m = lines[i]!.trim().match(/^(\d+)[.)]\s+(.+)$/)!;
        items.push({ num: m[1]!, text: m[2]! });
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="flex flex-col gap-2">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-3 rounded-xl border border-border/65 bg-surface/45 px-3 py-2 text-sm leading-[1.62] text-foreground/90 dark:bg-white/[0.025]"
            >
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-background text-xs font-semibold text-muted-foreground shadow-2xs ring-1 ring-border/70 tabular-nums">
                {item.num.padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <InlineMarkdown text={item.text} />
              </span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-*•]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="flex flex-col gap-1.5 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-3 text-sm leading-[1.62] text-foreground/90">
              <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-foreground/45" />
              <span className="min-w-0 flex-1">
                <InlineMarkdown text={item} />
              </span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^#{1,4}\s+/.test(lines[i]!.trim()) &&
      !lines[i]!.trim().startsWith("> ") &&
      !/^\d+[.)]\s+/.test(lines[i]!.trim()) &&
      !/^[-*•]\s+/.test(lines[i]!.trim())
    ) {
      para.push(lines[i]!.trim());
      i++;
    }
    blocks.push(
      <p key={`p-${i}`} className="text-sm leading-[1.7] text-foreground/90">
        <InlineMarkdown text={para.join(" ")} />
      </p>,
    );
  }

  return <div className="flex flex-col gap-3">{blocks}</div>;
}

/** Dedicated Brand Lab Chatbot page: ChatGPT-style pill, live model picker, thinking slider, and 1-click "Bring to scripts". */
export function LabChatView({
  messages,
  setMessages,
  bringingId,
  onBringToScripts,
}: {
  messages: LabChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<LabChatMessage[]>>;
  bringingId: string | null;
  onBringToScripts: (messageId: string, payload: BringToScriptPayload) => Promise<void>;
}) {
  const [input, setInput] = useState("");
  const [platform, setPlatform] = useState<string>("TikTok");
  const [length, setLength] = useState<string>("30s");
  const [format, setFormat] = useState<string>(FORMATS[0]!);
  const [effort, setEffort] = useState<ThinkingEffort>("high");
  const [models, setModels] = useState<AvailableModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [selectedModel, setSelectedModel] = useState<{ provider: Provider; id: string } | null>(null);

  const [openMenu, setOpenMenu] = useState<"plus" | "model" | "effort" | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/lab/models")
      .then((r) => r.json() as Promise<{ ok?: boolean; models?: AvailableModel[] }>)
      .then((d) => {
        if (alive && d.ok && Array.isArray(d.models)) setModels(d.models);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setModelsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  useEffect(() => {
    if (messages.length > 0 || chatBusy) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [messages.length, chatBusy]);

  const activeModelObj = useMemo(
    () => (selectedModel ? models.find((m) => m.provider === selectedModel.provider && m.id === selectedModel.id) ?? null : null),
    [models, selectedModel],
  );

  const groupedModels = useMemo(() => {
    const groups: { badge: string; provider: Provider; items: AvailableModel[] }[] = [];
    for (const provider of ["gemini", "groq", "openrouter"] as const) {
      const items = models.filter((m) => m.provider === provider);
      if (items.length) {
        groups.push({
          provider,
          badge: provider === "gemini" ? "Gemini" : provider === "groq" ? "Groq · Fast" : "OpenRouter",
          items,
        });
      }
    }
    return groups;
  }, [models]);

  const effortIndex = EFFORT_STEPS.findIndex((e) => e.id === effort);
  const effortObj = EFFORT_STEPS[effortIndex] ?? EFFORT_STEPS[2]!;
  const hasChat = messages.length > 0 || chatBusy;

  const pickPlatform = (p: string) => {
    setPlatform(p);
    if (p === "YouTube") setLength("3-5 min");
    else if (length === "3-5 min") setLength("30s");
  };

  const sendChat = async (question?: string) => {
    const text = (question ?? input).trim();
    if (!text || chatBusy) return;
    setOpenMenu(null);
    const nextUser: LabChatMessage = { id: `u-${Date.now()}`, role: "user", content: text };
    const nextHistory = [...messages, nextUser];
    setMessages(nextHistory);
    setInput("");
    setChatBusy(true);
    setChatError(null);
    try {
      const res = await fetch("/api/lab/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          model: selectedModel,
          effort,
        }),
      });
      const data = (await res.json()) as { ok: true; reply: string; model: string; provider: string } | { ok: false; error: string };
      if (!data.ok) {
        setChatError(data.error);
      } else {
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", content: data.reply, model: data.model, effort },
        ]);
      }
    } catch (e) {
      setChatError(e instanceof Error ? e.message : "Network error");
    } finally {
      setChatBusy(false);
    }
  };

  const pillBar = (
    <div className="relative w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendChat();
        }}
        className={cn(
          "relative flex items-center gap-2 rounded-2xl border border-black/[0.08] bg-card px-3 py-2 transition-[border-color,box-shadow] focus-within:border-black/[0.16] dark:border-white/[0.1] dark:bg-card dark:focus-within:border-white/[0.2]",
          hasChat
            ? "shadow-[0_6px_24px_-8px_rgba(0,0,0,0.12)]"
            : "shadow-[0_8px_30px_-10px_rgba(0,0,0,0.09),0_1px_3px_rgba(0,0,0,0.04)] focus-within:shadow-[0_12px_36px_-10px_rgba(0,0,0,0.13)]",
        )}
      >
        {/* Left "+" Button (target script defaults when bringing ideas to Scripts) */}
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === "plus" ? null : "plus"))}
          aria-expanded={openMenu === "plus"}
          aria-label="Script output defaults"
          title="Script platform, length & format"
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-full text-foreground/80 transition-colors hover:bg-black/[0.05] hover:text-foreground dark:hover:bg-white/[0.08]",
            openMenu === "plus" && "bg-black/[0.06] text-foreground dark:bg-white/[0.1]",
          )}
        >
          <Plus className={cn("size-[19px] transition-transform duration-200", openMenu === "plus" && "rotate-45")} />
        </button>

        {/* Auto-growing borderless input */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendChat();
            }
          }}
          maxLength={1200}
          placeholder={hasChat ? "Ask a follow-up or refine this idea…" : "Ask anything about hooks, angles, or scripts"}
          className="field-sizing-content max-h-36 min-h-[24px] min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base leading-snug text-foreground outline-none placeholder:text-muted-foreground/75"
        />

        {/* Right Controls Inside Pill */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Live Model Picker Pill */}
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === "model" ? null : "model"))}
            aria-expanded={openMenu === "model"}
            title="Choose AI model"
            className={cn(
              "inline-flex h-9 max-w-[175px] items-center gap-1.5 rounded-full bg-black/[0.045] px-3 text-[13px] font-medium text-foreground/85 transition-colors hover:bg-black/[0.08] hover:text-foreground dark:bg-white/[0.07] dark:hover:bg-white/[0.12]",
              openMenu === "model" && "bg-black/[0.09] text-foreground dark:bg-white/[0.14]",
            )}
          >
            <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{activeModelObj ? activeModelObj.label : "Auto"}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>

          {/* Thinking Effort Pill */}
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === "effort" ? null : "effort"))}
            aria-expanded={openMenu === "effort"}
            title="Adjust thinking effort"
            className={cn(
              "hidden h-9 items-center gap-1 rounded-full bg-black/[0.045] px-3 text-[13px] font-medium text-foreground/85 transition-colors hover:bg-black/[0.08] hover:text-foreground sm:inline-flex dark:bg-white/[0.07] dark:hover:bg-white/[0.12]",
              openMenu === "effort" && "bg-black/[0.09] text-foreground dark:bg-white/[0.14]",
            )}
          >
            <span>{effort === "high" ? "Thinking · High" : effort === "medium" ? "Thinking · Med" : "Thinking · Low"}</span>
            <ChevronDown className="size-3.5 text-muted-foreground" />
          </button>

          {/* Circular Cobalt Blue Send Button */}
          <button
            type="submit"
            disabled={!input.trim() || chatBusy}
            aria-label="Send message"
            title="Send (Enter)"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-pink text-white transition-all hover:bg-pink active:scale-95 disabled:opacity-40"
          >
            {chatBusy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-[18px] stroke-[2.2]" />}
          </button>
        </div>
      </form>

      {/* POPOVER 1: "+" Script Target Defaults */}
      <AnimatePresence>
        {openMenu === "plus" && (
          <motion.div
            initial={{ opacity: 0, y: hasChat ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: hasChat ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE }}
            className={cn(
              "absolute left-0 z-40 w-[min(340px,calc(100vw-2rem))] rounded-2xl border border-black/[0.08] bg-popover p-4 text-popover-foreground shadow-[var(--shadow-pop)] dark:border-white/[0.1]",
              hasChat ? "bottom-[calc(100%+10px)]" : "top-[calc(100%+10px)]",
            )}
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">When sending ideas to Scripts</span>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Platform</span>
                <div className="flex flex-wrap gap-1">
                  {PLATFORMS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => pickPlatform(p.id)}
                      className={cn(
                        "h-7 rounded-lg px-2 text-xs font-medium transition-colors",
                        platform === p.id ? "bg-foreground text-background" : "bg-secondary text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {p.short}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Length</span>
                <div className="flex flex-wrap gap-1">
                  {LENGTHS.map((l) => {
                    const disabled = platform === "YouTube" ? l === "15s" || l === "30s" : l === "3-5 min";
                    return (
                      <button
                        key={l}
                        type="button"
                        disabled={disabled}
                        onClick={() => setLength(l)}
                        className={cn(
                          "h-7 rounded-lg px-2 text-xs font-medium transition-colors disabled:opacity-35",
                          length === l ? "bg-foreground text-background" : "bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {l}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Format</span>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs font-medium outline-none focus:border-foreground/30"
                >
                  {FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* POPOVER 2: Live Model Picker */}
      <AnimatePresence>
        {openMenu === "model" && (
          <motion.div
            initial={{ opacity: 0, y: hasChat ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: hasChat ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE }}
            className={cn(
              "absolute right-12 z-40 w-[min(320px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-black/[0.08] bg-popover text-popover-foreground shadow-[var(--shadow-pop)] dark:border-white/[0.1]",
              hasChat ? "bottom-[calc(100%+10px)]" : "top-[calc(100%+10px)]",
            )}
          >
            <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
              <span className="text-xs font-semibold">Available models</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {modelsLoading ? "Loading…" : `${models.length} live`}
              </span>
            </div>

            <div className="max-h-[300px] overflow-y-auto p-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedModel(null);
                  setOpenMenu(null);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors",
                  !selectedModel ? "bg-foreground/[0.06] font-semibold" : "hover:bg-secondary/70",
                )}
              >
                <div>
                  <p className="text-[13px] font-medium text-foreground">Auto (Best available)</p>
                  <p className="text-xs text-muted-foreground">Automatically routes across Gemini, Groq &amp; OpenRouter</p>
                </div>
                {!selectedModel && <Check className="size-4 shrink-0 text-pink" />}
              </button>

              {groupedModels.map((g) => (
                <div key={g.provider} className="mt-2">
                  <span className="block px-3 py-1 tabular-nums text-xs font-semibold text-muted-foreground">
                    {g.badge}
                  </span>
                  {g.items.map((m) => {
                    const on = selectedModel?.provider === m.provider && selectedModel?.id === m.id;
                    return (
                      <button
                        key={`${m.provider}:${m.id}`}
                        type="button"
                        onClick={() => {
                          setSelectedModel({ provider: m.provider, id: m.id });
                          setOpenMenu(null);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left transition-colors",
                          on ? "bg-foreground/[0.06]" : "hover:bg-secondary/70",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-foreground">{m.label}</p>
                          <p className="truncate tabular-nums text-xs text-muted-foreground">{m.id}</p>
                        </div>
                        {on && <Check className="size-3.5 shrink-0 text-pink" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* POPOVER 3: Thinking Effort Slider Card */}
      <AnimatePresence>
        {openMenu === "effort" && (
          <motion.div
            initial={{ opacity: 0, y: hasChat ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: hasChat ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE }}
            className={cn(
              "absolute right-6 z-40 w-[256px] rounded-2xl border border-black/[0.08] bg-card p-4 text-foreground shadow-[var(--shadow-pop)] dark:border-white/[0.1] dark:bg-card",
              hasChat ? "bottom-[calc(100%+10px)]" : "top-[calc(100%+10px)]",
            )}
          >
            <div className="mb-3 flex items-center justify-center gap-1">
              <span className="text-sm font-semibold tracking-[-0.01em]">{effortObj.label}</span>
              <ChevronRight className="size-3.5 text-muted-foreground" />
            </div>

            <div className="relative flex h-9 items-center rounded-lg bg-black/[0.06] p-1 dark:bg-white/[0.08]">
              <motion.div
                aria-hidden
                animate={{
                  width: effortIndex === 0 ? "32px" : effortIndex === 1 ? "55%" : "100%",
                }}
                transition={{ type: "spring", stiffness: 460, damping: 36 }}
                className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg bg-pink"
              />
              <div className="relative z-10 grid w-full grid-cols-3 items-center">
                {EFFORT_STEPS.map((step, i) => {
                  const active = step.id === effort;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setEffort(step.id)}
                      aria-label={`Set thinking effort to ${step.label}`}
                      className={cn(
                        "flex h-7 items-center",
                        i === 0 ? "justify-start pl-1.5" : i === 1 ? "justify-center" : "justify-end pr-0.5",
                      )}
                    >
                      {active ? (
                        <motion.span
                          layoutId="effort-slider-thumb"
                          transition={{ type: "spring", stiffness: 520, damping: 36 }}
                          className="size-7 rounded-lg border-2 border-pink bg-card shadow-sm"
                        />
                      ) : (
                        <span className={cn("size-1.5 rounded-full", i < effortIndex ? "bg-white/60" : "bg-black/25 dark:bg-white/30")} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="mt-2.5 text-center text-xs text-muted-foreground">{effortObj.hint}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  // IDLE DEDICATED CHAT PAGE: Calm, spacious centered ChatGPT welcome
  if (!hasChat) {
    return (
      <div
        ref={rootRef}
        className="mx-auto flex min-h-[calc(100dvh-13rem)] w-full max-w-[760px] flex-col items-center justify-center gap-6 py-8"
      >
        <h2 className="text-center font-display text-[28px] leading-tight font-medium tracking-[-0.02em] text-foreground sm:text-[32px]">
          Ready when you are.
        </h2>

        {pillBar}

        <div className="flex w-full flex-col gap-1 px-2">
          {[
            { icon: Lightbulb, label: "Brainstorm 3 scroll-stopping hooks for my next video" },
            { icon: Pencil, label: "Write a 30-second founder story angle I can film today" },
            { icon: Target, label: "What buyer objection should I answer in my next ad?" },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => void sendChat(item.label)}
              className="flex w-fit items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.05]"
            >
              <item.icon className="size-[17px] opacity-75" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {chatError && <p className="w-full px-3 text-xs text-destructive">{chatError}</p>}
      </div>
    );
  }

  // ACTIVE DEDICATED CHAT PAGE: Full-height structured thread + sticky bottom pill
  return (
    <div ref={rootRef} className="mx-auto flex min-h-[calc(100dvh-9.5rem)] w-full max-w-[820px] flex-col">
      {/* Clean Top Bar */}
      <header className="mb-4 flex items-center justify-between gap-3 border-b border-border/70 pb-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="grid size-6 place-items-center rounded-md bg-pink/10 text-pink">
            <Sparkles className="size-3.5" />
          </span>
          <span className="font-semibold text-foreground">Brand Lab Chat</span>
          <span className="text-muted-foreground">·</span>
          <span className="tabular-nums text-xs text-muted-foreground">
            {activeModelObj ? activeModelObj.label : "Auto"} · {effortObj.label}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setMessages([]);
            setChatError(null);
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-background px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <RotateCcw className="size-3" /> New chat
        </button>
      </header>

      {/* Spacious Structured Message Feed */}
      <div className="flex flex-1 flex-col gap-6 pb-8">
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[78%] rounded-2xl rounded-br-md bg-surface px-4 py-3 text-sm leading-relaxed text-foreground dark:bg-white/[0.09]">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex items-start gap-4">
              <span className="mt-0.5 grid size-7.5 shrink-0 place-items-center rounded-lg border border-border/80 bg-background text-foreground shadow-2xs">
                <Sparkles className="size-3.5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <StructuredReply content={m.content} />
                <div className="flex flex-wrap items-center gap-2 border-t border-border/55 pt-2.5">
                  <button
                    type="button"
                    disabled={!!bringingId || chatBusy}
                    onClick={() =>
                      void onBringToScripts(m.id, {
                        topic: m.content.slice(0, 580),
                        platform,
                        length,
                        format,
                        model: selectedModel,
                        effort,
                      })
                    }
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-foreground px-3 text-xs font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {bringingId === m.id ? <Loader2 className="size-3.5 animate-spin" /> : <Clapperboard className="size-3.5" />}
                    {bringingId === m.id ? "Sending to scripts…" : "Bring to scripts"}
                  </button>
                  <CopyBtn text={m.content} label="Copy" className="h-7 rounded-lg border border-border/75 bg-background px-2 text-xs" />
                  {m.model && (
                    <span className="ml-auto tabular-nums text-xs text-muted-foreground">
                      {m.model}
                      {m.effort ? ` · ${m.effort}` : ""}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ),
        )}

        {chatBusy && (
          <div className="flex items-center gap-4">
            <span className="grid size-7.5 shrink-0 place-items-center rounded-lg border border-border/80 bg-background">
              <Loader2 className="size-3.5 animate-spin text-pink" />
            </span>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Thinking ({effortObj.label})…</span>
              <div className="flex gap-2">
                <span className="skeleton-shimmer h-2.5 w-48 rounded-full" />
                <span className="skeleton-shimmer h-2.5 w-28 rounded-full" />
              </div>
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Sticky Bottom Pill Bar */}
      <div className="sticky bottom-4 z-20 mt-auto pt-2">
        {pillBar}
        {chatError && <p className="mt-2 px-3 text-xs text-destructive">{chatError}</p>}
      </div>
    </div>
  );
}
