import { randomUUID } from "node:crypto";
import type { Queryable } from "./client.ts";

/** Stored in the existing settings table so jobs survive deployments and work across instances. */
export interface DurableJob {
  id: string;
  state: "running" | "done" | "error";
  leaseOwner?: string | null;
  leaseUntil?: string | null;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

export async function readJob<T extends DurableJob>(db: Queryable, key: string): Promise<T | null> {
  const [row] = await db.query<{ value: T }>("select value from public.app_settings where key = $1", [key]);
  return row?.value ?? null;
}

export async function startJob<T extends DurableJob>(db: Queryable, key: string, value: T): Promise<T> {
  await db.query(`insert into public.app_settings (key, value) values ($1, $2::text::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()
    where public.app_settings.value->>'state' <> 'running'`, [key, JSON.stringify(value)]);
  return (await readJob<T>(db, key))!;
}

/** A lease prevents two browsers/instances from processing the same page. Expired leases resume. */
export async function claimJob<T extends DurableJob>(db: Queryable, key: string): Promise<T | null> {
  const [row] = await db.query<{ value: T }>(`update public.app_settings
    set value = value || jsonb_build_object('leaseOwner', $2::text, 'leaseUntil', now() + interval '4 minutes'), updated_at = now()
    where key = $1 and value->>'state' = 'running'
      and coalesce((value->>'leaseUntil')::timestamptz, '-infinity') < now()
    returning value`, [key, randomUUID()]);
  return row?.value ?? null;
}

export async function saveJob<T extends DurableJob>(db: Queryable, key: string, job: T): Promise<boolean> {
  const rows = await db.query(`update public.app_settings set value = $3::text::jsonb ||
    case when value->>'kind' in ('category','creatives') then
      jsonb_build_object('total', greatest((value->>'total')::bigint, ($3::text::jsonb->>'total')::bigint)) ||
      case when $3::text::jsonb->>'state' = 'done' and (value->>'total')::bigint > ($3::text::jsonb->>'total')::bigint and not ($3::text::jsonb ? 'message')
        then jsonb_build_object('state','running','finishedAt',null) else '{}'::jsonb end
    when value->>'kind'='brand' and value->>'fullCollection'='true' then '{"fullCollection":true}'::jsonb ||
      case when $3::text::jsonb->>'fullCollection' is distinct from 'true' and $3::text::jsonb->>'state'='done'
        then jsonb_build_object('state','running','finishedAt',null) ||
          case when jsonb_array_length($3::text::jsonb->'work'->'pages') > 0 then '{"done":0,"pagesDone":0}'::jsonb else '{}'::jsonb end
        else '{}'::jsonb end
    else '{}'::jsonb end, updated_at = now()
    where key = $1 and value->>'id' = $2 and value->>'leaseOwner' = $4 returning key`,
    [key, job.id, JSON.stringify({ ...job, leaseUntil: null, leaseOwner: null }), job.leaseOwner]);
  return rows.length > 0;
}
