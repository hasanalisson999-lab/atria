import { CATEGORIES } from "@signal/shared";
import { getBrandList, type BrandSort, type BrandTab } from "@/lib/server/ads";

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const tab = params.get("tab") ?? "brands";
  if (!["brands", "tracked", "ignored", "unvetted", ...CATEGORIES.map((c) => c.id)].includes(tab)) return Response.json({ error: "Unknown category" }, { status: 400 });
  const offset = Number(params.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ error: "Invalid offset" }, { status: 400 });
  const sort = params.get("sort");
  const result = await getBrandList(tab as BrandTab, { offset, limit: 60, sort: ["launching", "live", "proven", "az"].includes(sort ?? "") ? sort as BrandSort : "launching", q: params.get("q")?.trim().slice(0, 100) });
  return Response.json(result.ok ? { rows: result.data } : { error: result.reason }, { status: result.ok ? 200 : 503 });
}
