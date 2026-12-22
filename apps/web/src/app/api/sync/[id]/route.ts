import { after } from "next/server";
import { fromPostgresJs } from "@signal/shared/db";
import { wakeCollection } from "@/lib/server/collection-wake";
import { getSql, isUnavailable } from "@/lib/server/db";
import { jobKey, progress, readIngestion, runIngestionQueue } from "@/lib/server/ingestion";

export const maxDuration = 300;

/** Progress of a background brand sync, polled by the UI. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Invalid brand" }, { status: 400 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  const job = await readIngestion(sql, "brand", id);
  const page = job?.work.pages[0];
  if (job?.state === "running" && (!job.retryAt || job.retryAt <= Date.now() || (page?.provider === "atria" && !page.fastSource))) {
    const key = jobKey("brand", id);
    after(async () => {
      const hasFullLocalProviders = Boolean(
        process.env.CONTEXT_DEV_API_KEY ||
          process.env.CONTEXT_DEV_API_KEY_2 ||
          process.env.FOREPLAY_API_KEY ||
          process.env.APISH_API_KEY,
      );
      if (!hasFullLocalProviders && process.env.CRON_SECRET) {
        await wakeCollection(fromPostgresJs(sql), { ingestionKey: key }).catch(() => undefined);
      }
      try {
        await runIngestionQueue(55_000, key);
      } catch (err) {
        console.error("sync-poll after", id, err instanceof Error ? err.message : String(err));
      }
    });
  }
  return Response.json(progress(job), { headers: { "Cache-Control": "no-store" } });
}
