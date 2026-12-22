import { z } from "zod";
import { CATEGORIES } from "@signal/shared";
import { AD_STYLES } from "@/lib/ad-styles";
import { readPersonalizationProfile, runAiVisionPersonalization, savePersonalizationProfile } from "@/lib/server/ai-personalization";

export const maxDuration = 60;

const catIds = new Set(CATEGORIES.map((c) => c.id));
const styleIds = new Set(AD_STYLES.map((s) => s.id));

const updateSchema = z.object({
  action: z.enum(["scan", "update"]),
  enabled: z.boolean().optional(),
  preferredCategories: z.array(z.string().refine((c) => catIds.has(c))).max(6).optional(),
  preferredStyles: z.array(z.string().refine((s) => styleIds.has(s))).max(8).optional(),
}).strict();

export async function GET() {
  const profile = await readPersonalizationProfile();
  return Response.json({ ok: true, profile }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Invalid personalization payload." }, { status: 400 });
  }
  try {
    if (parsed.data.action === "update") {
      const profile = await savePersonalizationProfile({
        ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
        ...(parsed.data.preferredCategories !== undefined ? { preferredCategories: parsed.data.preferredCategories } : {}),
        ...(parsed.data.preferredStyles !== undefined ? { preferredStyles: parsed.data.preferredStyles } : {}),
      });
      return Response.json({ ok: true, profile });
    }
    const result = await runAiVisionPersonalization();
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not personalize feed right now.";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
