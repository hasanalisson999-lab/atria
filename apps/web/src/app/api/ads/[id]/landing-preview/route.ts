import { revalidateTag } from "next/cache";
import { scraperAccess } from "@/lib/server/request-access";
import { readLandingPagePreview, scrapeLandingPageWithContext } from "@/lib/server/context-preview";
import { getSql, isUnavailable } from "@/lib/server/db";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Invalid ad." }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  const [ad] = await sql<{ landing_url: string | null }[]>`select landing_url from public.ads where id = ${id}`;
  if (!ad?.landing_url) return Response.json({ preview: null }, { headers: { "Cache-Control": "private, no-store" } });
  const preview = await readLandingPagePreview(ad.landing_url);
  return Response.json({ preview }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await scraperAccess(req))) return Response.json({ error: "Access denied." }, { status: 403 });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Invalid ad." }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  const [ad] = await sql<{ landing_url: string | null }[]>`select landing_url from public.ads where id = ${id}`;
  if (!ad?.landing_url) return Response.json({ error: "This ad has no landing URL." }, { status: 404 });
  try {
    const preview = await scrapeLandingPageWithContext(ad.landing_url, id);
    revalidateTag("ad-library", { expire: 0 });
    return Response.json({ preview }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Could not inspect this website.";
    const status = /not configured|unavailable/.test(error) ? 503 : /allowance|limit/.test(error) ? 429 : 502;
    return Response.json({ error }, { status });
  }
}
