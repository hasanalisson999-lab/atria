import { createHash, randomUUID } from "node:crypto";
import type { Queryable } from "../db/client.ts";
import { groupExactCreatives } from "../db/repo.ts";
import { r2FromEnv } from "../storage/r2.ts";
import { fetchAtriaMedia, isCreativeBytes } from "./atria-media.ts";

export const ATRIA_ARCHIVE_MAX_BYTES = 1024 * 1024 * 1024;
export const ATRIA_ARCHIVE_MONTHLY_PUTS = 50_000;
export const ATRIA_CREATIVE_MAX_BYTES = 100 * 1024 * 1024;
const positive = (v: string | undefined, fallback: number) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? Math.min(n, fallback) : fallback; };
export function archiveLimits() {
  return { bytes: positive(process.env.ATRIA_MEDIA_MAX_BYTES, ATRIA_ARCHIVE_MAX_BYTES), puts: positive(process.env.ATRIA_MEDIA_MONTHLY_PUTS, ATRIA_ARCHIVE_MONTHLY_PUTS) };
}
export function cloudMediaConfigured(): boolean { return ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"].every((k) => !!process.env[k]?.trim()); }

/** A bounded RAM buffer: no temporary media files, filesystem cache, or local archive. */
export async function readCreativeBytes(response: Response, type: "image" | "video", limit = ATRIA_CREATIVE_MAX_BYTES): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length") ?? 0) > limit) { await response.body?.cancel(); throw new Error("Creative exceeds the cloud file size limit"); }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Creative has no bytes");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) throw new Error("Creative exceeds the cloud file size limit");
      chunks.push(next.value);
    }
  } finally { await reader.cancel(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  if (!isCreativeBytes(bytes, type)) throw new Error("The source did not return verified image/video bytes");
  return bytes;
}
interface ObjectWriter {
  put(key: string, bytes: Uint8Array, contentType: string, signal?: AbortSignal): Promise<void>;
  deleteObjects?(keys: string[], signal?: AbortSignal): Promise<number>;
}
export class ArchiveAllowanceReachedError extends Error {
  constructor() { super("Atria's cloud archive allowance is reached. Original source links are retained."); }
}

/** Delete R2 objects and metadata rows that are no longer referenced by any ad_media row. */
export async function pruneOrphanedCloudMedia(
  db: Queryable,
  opts: { storage?: ObjectWriter; force?: boolean; limit?: number } = {},
): Promise<{ deletedObjects: number; freedBytes: number }> {
  const maxRows = Math.min(2000, Math.max(1, opts.limit ?? 1000));
  const orphans = await db.query<{ object_key: string; byte_size: string | number }>(
    `select o.object_key, o.byte_size
     from public.cloud_media_objects o
     where not exists (
       select 1 from public.ad_media m where m.r2_key = o.object_key or m.thumbnail_r2_key = o.object_key
     )
       and ($1::boolean or o.updated_at < now() - interval '2 minutes')
     order by o.updated_at asc
     limit $2`,
    [opts.force ?? false, maxRows],
  );
  if (!orphans.length) return { deletedObjects: 0, freedBytes: 0 };
  const keys = orphans.map((o) => o.object_key);
  const freedBytes = orphans.reduce((sum, o) => sum + Number(o.byte_size ?? 0), 0);
  const storage = opts.storage ?? (cloudMediaConfigured() ? r2FromEnv() : null);
  if (storage?.deleteObjects) {
    await storage.deleteObjects(keys, AbortSignal.timeout(25_000));
  }
  await db.query("delete from public.cloud_media_objects where object_key = any($1::text[])", [keys]);
  await db.query("delete from public.app_settings where key = 'atria-archive-cooldown'");
  return { deletedObjects: keys.length, freedBytes };
}

/** Reserve capacity and count every upload attempt before touching R2; repeated content is reused. */
export async function storeCloudCreative(db: Queryable, storage: ObjectWriter, bytes: Uint8Array, contentType: string): Promise<string> {
  const digest = createHash("sha256").update(bytes).digest("hex");
  const key = `atria/creatives/${digest}`;
  const [existing] = await db.query<{ status: string }>("select status from public.cloud_media_objects where object_key=$1", [key]);
  if (existing?.status === "ready") return key;
  const limits = archiveLimits();
  const [reserved] = await db.query<{ status: string }>("select public.reserve_atria_cloud_object($1,$2,$3,$4,$5) as status", [key, bytes.byteLength, contentType, limits.bytes, limits.puts]);
  if (reserved?.status === "ready") return key;
  if (reserved?.status !== "reserved") throw new ArchiveAllowanceReachedError();
  try {
    await storage.put(key, bytes, contentType, AbortSignal.timeout(30_000));
    await db.query("update public.cloud_media_objects set status='ready',updated_at=now() where object_key=$1", [key]);
  } catch (error) {
    await db.query("update public.cloud_media_objects set status='failed',updated_at=now() where object_key=$1", [key]);
    throw error;
  }
  return key;
}

export async function cloudArchiveStatus(db: Queryable) {
  const [usage] = await db.query<{ bytes: string | number; objects: number; orphaned_objects: number; orphaned_bytes: string | number; pending: number; archived: number; failed: number; puts: string | number; paused_until: string | number | null }>(`select
    (select coalesce(sum(byte_size),0) from public.cloud_media_objects)::text as bytes,
    (select count(*)::int from public.cloud_media_objects where status='ready') as objects,
    (select count(*)::int from public.cloud_media_objects o where not exists(select 1 from public.ad_media m where m.r2_key=o.object_key or m.thumbnail_r2_key=o.object_key)) as orphaned_objects,
    (select coalesce(sum(o.byte_size),0) from public.cloud_media_objects o where not exists(select 1 from public.ad_media m where m.r2_key=o.object_key or m.thumbnail_r2_key=o.object_key))::text as orphaned_bytes,
    count(*) filter(where r2_key is null or (type='video' and preview_url is not null and thumbnail_r2_key is null))::int as pending,
    count(*) filter(where r2_key is not null)::int as archived,
    count(*) filter(where archive_error is not null)::int as failed,
    (select coalesce(sum(units),0) from public.cost_ledger where provider='atria_r2' and created_at>=date_trunc('month',now()))::text as puts,
    (select value->>'until' from public.app_settings where key='atria-archive-cooldown') as paused_until
    from public.ad_media where public.atria_cloud_media_url(source_url)`);
  return {
    configured: cloudMediaConfigured(),
    bytes: Number(usage?.bytes ?? 0),
    objects: usage?.objects ?? 0,
    orphanedObjects: usage?.orphaned_objects ?? 0,
    orphanedBytes: Number(usage?.orphaned_bytes ?? 0),
    pending: usage?.pending ?? 0,
    archived: usage?.archived ?? 0,
    failed: usage?.failed ?? 0,
    puts: Number(usage?.puts ?? 0),
    allowanceReached: Number(usage?.paused_until ?? 0) > Date.now(),
    limits: archiveLimits(),
  };
}

export async function archiveAtriaMedia(db: Queryable, opts: { budgetMs?: number; maxItems?: number; storage?: ObjectWriter; jobId?: string } = {}) {
  if (!opts.storage && (!process.env.VERCEL || process.platform !== "linux")) throw new Error("Media archival runs only in the deployed cloud service.");
  if (!opts.storage && !cloudMediaConfigured()) return { saved: 0, failed: 0, configured: false };
  const limits = archiveLimits();
  const [cooldown] = await db.query<{ value: { until: number; bytes: number; puts: number } }>("select value from public.app_settings where key='atria-archive-cooldown'");
  if (cooldown?.value.until && cooldown.value.until > Date.now() && cooldown.value.bytes === limits.bytes && cooldown.value.puts === limits.puts) return { saved: 0, failed: 0, allowanceReached: true, configured: true };
  const owner = randomUUID();
  const lock = await db.query(`insert into public.app_settings(key,value) values ('atria-archive-lease',jsonb_build_object('owner',$1::text,'until',now()+interval '120 seconds'))
    on conflict(key) do update set value=excluded.value where (public.app_settings.value->>'until')::timestamptz<now() returning key`, [owner]);
  if (!lock.length) return { saved: 0, failed: 0, busy: true };
  const storage = opts.storage ?? r2FromEnv();
  const started = Date.now();
  let saved = 0;
  let failed = 0;
  let allowanceReached = false;
  let prunedOnce = false;
  const savedAds = new Set<string>();
  // One archive lease spans this batch. Share identical upload work between its workers.
  const copies = new Map<string, Promise<string>>();
  try {
    const rows = await db.query<{ id: string; ad_id: string; position: number; type: "image" | "video"; source_url: string; preview_url: string | null; r2_key: string | null; thumbnail_r2_key: string | null; archive_attempts: number }>(`select m.* from public.ad_media m
      where public.atria_cloud_media_url(m.source_url) and (m.r2_key is null or (m.type='video' and m.preview_url is not null and m.thumbnail_r2_key is null))
      and m.archive_attempts<5 and coalesce(m.archive_retry_at,'-infinity')<=now()
      and ($1::uuid is null or exists(select 1 from public.scraper_job_ads s where s.job_id=$1::uuid and s.ad_id=m.ad_id))
      order by (m.type='image') desc,
        exists(select 1 from public.scraper_job_ads s where s.ad_id=m.ad_id and s.first_seen_at>now()-interval '1 hour') desc,
        m.created_at desc,m.position limit $2`, [opts.jobId ?? null, opts.maxItems ?? 24]);
    let index = 0;
    const archiveOne = async (media: typeof rows[number]) => {
      const copy = async (url: string, type: "image" | "video") => {
        const remaining = (opts.budgetMs ?? 40_000) - (Date.now() - started);
        if (remaining < 1000) throw new Error("Cloud archive batch time limit reached; resume later");
        const response = await fetchAtriaMedia(url, { signal: AbortSignal.timeout(Math.min(30_000, remaining)) });
        if (!(response.headers.get("content-type") ?? "").startsWith(`${type}/`)) { await response.body?.cancel(); throw new Error("Creative media type does not match the source record"); }
        const bytes = await readCreativeBytes(response, type);
        const digest = createHash("sha256").update(bytes).digest("hex");
        let copy = copies.get(digest);
        if (!copy) {
          copy = storeCloudCreative(db, storage, bytes, response.headers.get("content-type")!.split(";")[0]!).catch((err) => {
            copies.delete(digest);
            throw err;
          });
          copies.set(digest, copy);
        }
        return copy;
      };
      try {
        if (!media.r2_key) {
          media.r2_key = await copy(media.source_url, media.type);
          await db.query("update public.ad_media set r2_key=$2,archived_at=now() where id=$1::uuid", [media.id, media.r2_key]);
        }
        if (media.type === "video" && media.preview_url && !media.thumbnail_r2_key) {
          media.thumbnail_r2_key = await copy(media.preview_url, "image");
          await db.query("update public.ad_media set thumbnail_r2_key=$2 where id=$1::uuid", [media.id, media.thumbnail_r2_key]);
        }
        await db.query("update public.ad_media set archive_error=null,archive_retry_at=null where id=$1::uuid", [media.id]);
        // Only replace the matching source preview; unrelated carousel positions remain separate.
        const path = `/api/ads/${media.ad_id}/media/${media.position}`;
        if (media.type === "image") await db.query("update public.ads set thumbnail_url=$2 where id=$1::uuid and thumbnail_url=$3", [media.ad_id, path, media.source_url]);
        else {
          await db.query("update public.ads set video_url=$2 where id=$1::uuid and video_url=$3", [media.ad_id, path, media.source_url]);
          if (media.thumbnail_r2_key) await db.query("update public.ads set thumbnail_url=$2 where id=$1::uuid and thumbnail_url=$3", [media.ad_id, `${path}?poster=1`, media.preview_url]);
        }
        saved++;
        savedAds.add(media.ad_id);
      } catch (error) {
        if (error instanceof ArchiveAllowanceReachedError) {
          if (!prunedOnce) {
            prunedOnce = true;
            const reclaimed = await pruneOrphanedCloudMedia(db, { storage }).catch(() => ({ deletedObjects: 0, freedBytes: 0 }));
            if (reclaimed.freedBytes > 0) {
              // Retry once now that unreferenced objects were freed from R2.
              copies.clear();
              return archiveOne(media);
            }
          }
          allowanceReached = true;
          // Capacity is a pause, not a damaged creative. Avoid downloads and retry counters every minute.
          await db.query(`insert into public.app_settings(key,value) values ('atria-archive-cooldown',$1::text::jsonb)
            on conflict(key) do update set value=excluded.value,updated_at=now()`, [JSON.stringify({ until: Date.now() + 60 * 60_000, ...limits })]);
          return;
        }
        failed++;
        const message = error instanceof Error ? error.message.slice(0, 180) : "Cloud archival failed";
        await db.query("update public.ad_media set archive_attempts=archive_attempts+1,archive_error=$2,archive_retry_at=now()+interval '5 minutes' where id=$1::uuid", [media.id, message]);
      }
    };
    const worker = async () => {
      while (!allowanceReached && index < rows.length && Date.now() - started < (opts.budgetMs ?? 40_000) - 1000) {
        const media = rows[index++]!;
        await archiveOne(media);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, rows.length) }, worker));
    if (savedAds.size) {
      const manifests = await db.query<{ ad_id: string; manifest: string }>(`select ad_id,string_agg(type||':'||r2_key,',' order by position,type) as manifest
        from public.ad_media where ad_id=any($1::uuid[]) group by ad_id having bool_and(r2_key is not null)`, [[...savedAds]]);
      const fingerprints = manifests.map((m) => ({ id: m.ad_id, hash: createHash("sha256").update(m.manifest).digest("hex") }));
      if (fingerprints.length) await db.query(`update public.ads a set media_fingerprint=x.hash from jsonb_to_recordset($1::text::jsonb) as x(id uuid,hash text) where a.id=x.id`, [JSON.stringify(fingerprints)]);
      await groupExactCreatives(db, fingerprints.map((m) => m.hash), "media_fingerprint");
    }
    return { saved, failed, configured: true, ...(allowanceReached ? { allowanceReached: true } : {}) };
  } finally { await db.query("delete from public.app_settings where key='atria-archive-lease' and value->>'owner'=$1", [owner]); }
}
