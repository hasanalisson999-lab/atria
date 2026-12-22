import { keysFromEnv, listAvailableModels } from "@signal/shared/ai";

export async function GET() {
  try {
    const models = await listAvailableModels(keysFromEnv(), { timeoutMs: 8_000 });
    return Response.json({ ok: true, models });
  } catch (e) {
    return Response.json(
      { ok: false, models: [], error: e instanceof Error ? e.message.slice(0, 200) : "Could not load models" },
      { status: 500 },
    );
  }
}
