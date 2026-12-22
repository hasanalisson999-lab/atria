import { generate, keysFromEnv, type Provider, type ThinkingEffort } from "@signal/shared/ai";
import { fromPostgresJs } from "@signal/shared/db";
import { VOICE_GUIDE, WRITING_GUIDE } from "@/lib/slop";
import { getSql, isUnavailable } from "@/lib/server/db";
import { brandBrief, getMyBrand } from "@/lib/server/my-brand";

export const maxDuration = 90;

const PROVIDERS = new Set<Provider>(["gemini", "groq", "openrouter"]);
const EFFORTS = new Set<ThinkingEffort>(["low", "medium", "high"]);

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    messages?: ChatMessage[];
    model?: { provider?: string; id?: string } | null;
    effort?: string;
  };
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const messages = raw
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 2000) }));

  if (!messages.length || messages.at(-1)?.role !== "user") {
    return Response.json({ ok: false, error: "Ask a question first." }, { status: 400 });
  }

  const preferredModel =
    body.model && PROVIDERS.has(body.model.provider as Provider) && typeof body.model.id === "string" && body.model.id.trim()
      ? { provider: body.model.provider as Provider, id: body.model.id.trim() }
      : undefined;
  const effort = EFFORTS.has(body.effort as ThinkingEffort) ? (body.effort as ThinkingEffort) : "medium";

  try {
    const sql = getSql();
    if (isUnavailable(sql)) return Response.json({ ok: false, error: "Database unavailable" }, { status: 503 });
    const me = await getMyBrand();
    const brief = me ? brandBrief(me) : "";
    const db = fromPostgresJs(sql);

    const depthInstruction =
      effort === "high"
        ? "Think deeply before answering. Give sharp, concrete, tactical creative strategy with specific hook examples or shot ideas."
        : effort === "low"
          ? "Keep the answer short, crisp, and direct — 3 to 5 lines max."
          : "Be clear, direct, and actionable — concise paragraphs or tight bullet points.";

    const system = `You are the founder's creative director inside Atria Brand Lab.
Answer questions about video hooks, ad scripts, content angles, positioning, and creative strategy grounded in the founder's brand below.
Never invent product specs, fake stats, or corporate fluff. Sound like a sharp human strategist.

STRUCTURE RULES (follow strictly):
- Start with a crisp 1-sentence direct answer (never ramble).
- When giving multiple ideas, hooks, or steps, ALWAYS use a clean numbered list (1., 2., 3.) with a short **bold title** followed by 1-2 crisp sentences.
- Keep paragraphs short (max 2-3 lines) with blank lines between sections so it scans effortlessly.
${depthInstruction}

${VOICE_GUIDE}
${WRITING_GUIDE}`;

    const transcript = messages
      .map((m) => `${m.role === "user" ? "FOUNDER" : "DIRECTOR"}: ${m.content}`)
      .join("\n\n");

    const prompt = `${brief ? `BRAND BRIEF\n${brief}\n\n` : ""}CONVERSATION\n${transcript}\n\nDIRECTOR:`;

    const res = await generate(keysFromEnv(), db, {
      system,
      prompt,
      temperature: effort === "high" ? 0.78 : effort === "low" ? 0.55 : 0.7,
      maxTokens: effort === "high" ? 1800 : effort === "low" ? 500 : 1100,
      operation: "lab-chat",
      preferredModel,
      effort,
      maxAttempts: 4,
    });

    return Response.json({
      ok: true,
      reply: res.text.trim(),
      model: res.model,
      provider: res.provider,
    });
  } catch (e) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message.slice(0, 260) : "Could not answer right now." },
      { status: 500 },
    );
  }
}
