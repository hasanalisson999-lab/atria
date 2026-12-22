import { revalidateTag } from "next/cache";
import { scraperAccess } from "@/lib/server/request-access";
import { enrichBrandWebsite, readWebsiteReference } from "@/lib/server/context-preview";

export const maxDuration = 60;
const valid = (id: string) => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!valid(id)) return Response.json({ error: "Invalid brand." }, { status: 400 });
  return Response.json({ evidence: await readWebsiteReference(id) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!await scraperAccess(request)) return Response.json({ error: "Access denied." }, { status: 403 });
  const { id } = await ctx.params;
  if (!valid(id)) return Response.json({ error: "Invalid brand." }, { status: 400 });
  try {
    const account = new URL(request.url).searchParams.get("account");
    if (account && account !== "1" && account !== "2") return Response.json({ error: "Unknown Context.dev account." }, { status: 400 });
    const evidence = await enrichBrandWebsite(id, account ? Number(account) as 1 | 2 : undefined);
    revalidateTag("ad-library", { expire: 0 });
    revalidateTag("brand-directory", { expire: 0 });
    return Response.json({ evidence }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Could not read this website.";
    const status = /not configured|unavailable/.test(error) ? 503 : /limit|recently|allowance/.test(error) ? 429 : /verified website/.test(error) ? 422 : 502;
    return Response.json({ error }, { status });
  }
}
