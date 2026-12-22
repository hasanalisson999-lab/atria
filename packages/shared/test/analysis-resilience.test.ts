import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeCreative, analyzeCreativeAny, type CreativeInput } from "../src/ai/gemini.ts";
import { generate } from "../src/ai/llm.ts";
const db = { query: async <T>() => [] as T[] };
const input: CreativeInput = { brand: "Example", headline: "A product", body: "Original copy", cta: "Shop now", landingDomain: "example.com", format: "video", media: [{ mimeType: "video/mp4", bytes: new Uint8Array([1]) }], still: { mimeType: "image/jpeg", bytes: new Uint8Array([2]) } };
afterEach(() => vi.unstubAllGlobals());

describe("Fast analysis fallbacks", () => {
  it("does not repeat a timed-out video payload on another Gemini model", async () => {
    const fetch = vi.fn(async () => { throw new Error("Request timeout"); });
    vi.stubGlobal("fetch", fetch);
    await expect(analyzeCreative("test", db, input)).rejects.toThrow("timeout");
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("does not start model discovery or generation after the shared deadline", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(generate({ gemini: "test", groq: "test" }, db, { operation: "analyze", prompt: "Copy", deadline: Date.now() - 1 })).rejects.toThrow("deadline");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("honors a one-model attempt budget without extra model lookups", async () => {
    const fetch = vi.fn(async () => new Response("quota", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    await expect(generate({ gemini: "test", groq: "test" }, db, { operation: "analyze", prompt: "Copy", maxAttempts: 1 })).rejects.toThrow("busy");
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("describes the poster as an image and removes fabricated video speech and timing", async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/models")) return Response.json({ data: [{ id: "llama-4-maverick", active: true, context_window: 128000 }] });
      const body = JSON.parse(String(init?.body));
      const content = body.messages[0].content;
      expect(content[0].text).toContain("Only a still image is attached");
      expect(content[0].text).not.toContain("Study the attached video");
      return Response.json({ choices: [{ message: { content: JSON.stringify({ hook_text: "A product", angle: "Product benefit", transcript: "Unobserved speech", script_breakdown: [{ start_s: 12, end_s: 15, visual: "Invented shot", voiceover: "Unobserved speech" }], visual_observations: [{ role: "Focal subject", visual: "A product", on_screen_text: "" }], why_it_works: ["Shows the product"] }) } }] });
    });
    vi.stubGlobal("fetch", fetch);
    const result = await analyzeCreativeAny({ groq: "test" }, db, input);
    expect(result).toMatchObject({ basis: "image", breakdown: { transcript: "", script_breakdown: [{ start_s: 0, end_s: 0, voiceover: "", visual: "A product", role: "Focal subject" }] } });
  });
});
