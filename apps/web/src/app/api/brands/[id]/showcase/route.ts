import { revalidateTag } from "next/cache";
import { scraperAccess } from "@/lib/server/request-access";
import { collectBrandShowcase } from "@/lib/server/brand-showcase";

export const maxDuration = 120;
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!await scraperAccess(request)) return Response.json({ error: "Access denied." }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return Response.json({ error: "Invalid brand." }, { status: 400 });
  const account = new URL(request.url).searchParams.get('account');
  if (account && account!=='1' && account!=='2') return Response.json({ error: "Unknown account." }, { status: 400 });
  try {
    const showcase = await collectBrandShowcase(id, account ? Number(account) as 1|2 : undefined);
    revalidateTag('brand-directory', { expire: 0 });
    return Response.json({ showcase });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Products are unavailable.';
    return Response.json({ error: message }, { status: /allowance|already/.test(message) ? 429 : /verified website/.test(message) ? 422 : 502 });
  }
}
