import { extractJson, generate, keysFromEnv } from "@signal/shared/ai";
import { fromPostgresJs } from "@signal/shared/db";
import { getSql, isUnavailable } from "@/lib/server/db";
import { getWatchData } from "@/lib/server/tracking";

const UUID = /^[0-9a-f-]{36}$/i;

export interface StrategyBrief {
  headline: string;
  howItsGoing: string;
  dominantPlaybook: string;
  keyIdeas: string[];
  whatTheyAreBuilding: string;
  counterMove: string;
}

async function fetchThumbBase64(url: string): Promise<{ mimeType: string; data: string } | null> {
  try {
    if (!url.startsWith("https://")) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(2800), referrerPolicy: "no-referrer" });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0]!;
    if (!ct.startsWith("image/")) {
      await res.body?.cancel();
      return null;
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 500 || buf.byteLength > 2 * 1024 * 1024) return null;
    return { mimeType: ct, data: Buffer.from(buf).toString("base64") };
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { brandId?: string };
    const brandId = typeof body.brandId === "string" && UUID.test(body.brandId) ? body.brandId : undefined;

    const sql = getSql();
    if (isUnavailable(sql)) return Response.json({ ok: false, error: sql.reason }, { status: 503 });
    const keys = keysFromEnv();
    if (!keys.gemini && !keys.groq && !keys.openrouter) {
      return Response.json({ ok: false, error: "Configure GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY to generate AI strategy briefs." }, { status: 400 });
    }

    const watch = await getWatchData();
    if (!watch.ok) return Response.json({ ok: false, error: watch.reason }, { status: 500 });

    const data = watch.data;
    const target = brandId ? data.moves.find((m) => m.id === brandId) : null;
    if (brandId && !target) return Response.json({ ok: false, error: "Tracked brand not found." }, { status: 404 });

    const sampleAds = target
      ? [...(data.launches[target.id] ?? []), ...(data.brandAds[target.id] ?? [])].slice(0, 6)
      : [...Object.values(data.launches).flat(), ...data.winners].slice(0, 6);

    const uniqueThumbs = [...new Set(sampleAds.map((a) => a.thumbnail_url).filter((u): u is string => !!u))].slice(0, 4);
    const images = (await Promise.all(uniqueThumbs.map(fetchThumbBase64))).filter((x): x is { mimeType: string; data: string } => !!x);

    const contextBlock = target
      ? [
          `Brand: ${target.name} (${target.category ?? "DTC"}, ${target.domain ?? "no domain"})`,
          `Telemetry: ${target.live} live ads | +${target.new7} new this week | +${target.new30} in 30d | ${target.scaling} scaling (3+ versions) | ${target.stopped7} turned off | ${target.video_share}% video | peak runtime ${target.longest_live ?? 0}d | top CTA "${target.top_cta ?? "none"}"`,
          `Top visual ad types: ${target.styleMix.slice(0, 5).map((s) => `${s.label} (${s.share}%, ${s.count} ads)`).join(", ") || "Mixed"}`,
          `Offers detected: ${target.offers.map((o) => `${o.label} (${o.count})`).join(", ") || "None explicit"}`,
          `Top landing pages: ${target.topLandings.map((l) => `${l.path} (${l.count})`).join(", ") || "Homepage"}`,
          `Sample hooks:\n${target.topHooks.slice(0, 5).map((h) => `- "${h.text}" (${h.days}d running)`).join("\n") || "- None"}`,
        ].join("\n")
      : [
          `Portfolio of ${data.totals.tracked} tracked brands: ${data.moves.slice(0, 10).map((m) => `${m.name} (${m.live} live, +${m.new7} 7d)`).join(", ")}`,
          `Totals: ${data.totals.live} live | +${data.totals.new7} new this week | ${data.totals.scaling} scaling | ${data.totals.stopped7} stopped`,
          `Most common ad types across tracked brands: ${data.overviewStyleMix.slice(0, 6).map((s) => `${s.label} (${s.share}%, ${s.count} ads)`).join(", ") || "Mixed"}`,
          `Recurring offers: ${data.overviewOffers.map((o) => `${o.label} (${o.count})`).join(", ") || "None explicit"}`,
          `Top hooks & ideas:\n${data.overviewHooks.slice(0, 6).map((h) => `- [${h.brandName}] "${h.text}" (${h.days}d)`).join("\n") || "- None"}`,
        ].join("\n");

    const prompt = [
      "You are a sharp Head of Performance Creative & Competitive Strategist with vision.",
      images.length ? "Inspect the attached real ad creative images alongside the live tracking telemetry below." : "Analyze the live tracking telemetry below.",
      "",
      contextBlock,
      "",
      "Return ONLY one valid JSON object with crisp, specific, actionable insights (no generic fluff, cite actual patterns & styles):",
      "{",
      '  "headline": "Sharp 8-14 word executive takeaway",',
      '  "howItsGoing": "2 concise sentences on current velocity, creative momentum, and what is working.",',
      '  "dominantPlaybook": "1-2 sentences explaining the #1 ad type, visual style, and offer structure they rely on.",',
      '  "keyIdeas": ["3 to 4 crisp bullet points of concrete creative angles, hooks, or concepts they are building/testing"],',
      '  "whatTheyAreBuilding": "1-2 sentences on the bigger funnel, product push, or positioning direction.",',
      '  "counterMove": "1-2 concrete sentences on the sharpest creative angle or format you should test next to outperform them."',
      "}",
    ].join("\n");

    const db = fromPostgresJs(sql);
    const res = await generate(keys, db, {
      operation: "tracking-brief",
      prompt,
      images,
      json: true,
      temperature: 0.3,
      maxTokens: 900,
      timeoutMs: 12_000,
      maxAttempts: 3,
    });

    const raw = extractJson(res.text) as Partial<StrategyBrief>;
    const brief: StrategyBrief = {
      headline: typeof raw.headline === "string" && raw.headline.trim() ? raw.headline.trim() : "Competitive creative momentum snapshot",
      howItsGoing: typeof raw.howItsGoing === "string" && raw.howItsGoing.trim() ? raw.howItsGoing.trim() : "",
      dominantPlaybook: typeof raw.dominantPlaybook === "string" && raw.dominantPlaybook.trim() ? raw.dominantPlaybook.trim() : "",
      keyIdeas: Array.isArray(raw.keyIdeas) ? raw.keyIdeas.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 5) : [],
      whatTheyAreBuilding: typeof raw.whatTheyAreBuilding === "string" && raw.whatTheyAreBuilding.trim() ? raw.whatTheyAreBuilding.trim() : "",
      counterMove: typeof raw.counterMove === "string" && raw.counterMove.trim() ? raw.counterMove.trim() : "",
    };

    return Response.json({ ok: true, brief, usedVision: !!res.usedVision, model: res.model });
  } catch (e) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : "Could not generate strategy brief." },
      { status: 500 },
    );
  }
}
