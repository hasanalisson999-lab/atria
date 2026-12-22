import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadRootEnv } from "@signal/shared/env-file";
import { createSql } from "@signal/shared/db";
import { archiveLimits } from "@signal/shared";

// Cloud infrastructure setup only. No ad collection, browser, media bytes or exports on this PC.
const envPath = loadRootEnv();
if (!process.env.DATABASE_URL || !process.env.CRON_SECRET) throw new Error("DATABASE_URL and CRON_SECRET are required for hosted scheduler setup.");
const origin = new URL(process.env.ATRIA_CLOUD_URL ?? "https://atria-ads.vercel.app");
if (origin.protocol !== "https:" || !/^[a-zA-Z0-9-]+\.vercel\.app$/.test(origin.hostname)) throw new Error("Use the canonical deployed Vercel origin.");
const sql = createSql(process.env.DATABASE_URL, { max: 1, appName: "atria-cloud-setup" });
try {
  const readyUrl = new URL("/api/cron/atria-scraper?action=status", origin);
  const readyResponse = await fetch(readyUrl, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(30_000) });
  const ready = await readyResponse.json().catch(() => null);
  if (!readyResponse.ok || !ready?.cloud || ready.runtime !== "vercel" || !ready.archive?.configured) throw new Error("Deploy the Atria cloud scraper with R2 configuration before activating its scheduler.");
  const available = await sql<{ name: string }[]>`select name from pg_available_extensions where name in ('pg_cron','pg_net','supabase_vault')`;
  for (const required of ["pg_cron", "pg_net", "supabase_vault"]) if (!available.some((e) => e.name === required)) throw new Error(`Hosted database does not support ${required}; cloud scheduler setup cannot continue.`);
  await sql.unsafe("create extension if not exists pg_cron with schema pg_catalog");
  await sql.unsafe("create extension if not exists pg_net with schema extensions");
  await sql.unsafe("create extension if not exists supabase_vault with schema vault");
  const [existing] = await sql<{ id: string }[]>`select id from vault.secrets where name='atria-cron-secret' limit 1`;
  if (existing) await sql`select vault.update_secret(${existing.id}::uuid,${process.env.CRON_SECRET},'atria-cron-secret','Protected Atria cloud scheduler credential')`;
  else await sql`select vault.create_secret(${process.env.CRON_SECRET},'atria-cron-secret','Protected Atria cloud scheduler credential')`;
  const endpoint = new URL("/api/cron/atria-scraper", origin).toString();
  await sql`insert into public.app_settings(key,value) values ('atria-cloud-scheduler',${JSON.stringify({ endpoint, interval: "every minute", archiveLimits: archiveLimits() })}::text::jsonb)
    on conflict(key) do update set value=excluded.value,updated_at=now()`;
  const root = envPath ? dirname(envPath) : join(import.meta.dirname, "../..");
  await sql.unsafe(readFileSync(join(root, "supabase/atria-cloud-scheduler.sql"), "utf8"));
  await sql`select cron.schedule('atria-scraper','* * * * *','select public.atria_cloud_tick()')`;
  const [job] = await sql<{ active: boolean; schedule: string }[]>`select active,schedule from cron.job where jobname='atria-scraper'`;
  console.log(JSON.stringify({ ok: !!job?.active, cloudScheduler: "Supabase Cron", schedule: job?.schedule, target: origin.origin, credentialStorage: "Supabase Vault" }));
} catch (error) {
  let message = error instanceof Error ? error.message : "Cloud scheduler setup failed";
  for (const value of [process.env.CRON_SECRET, process.env.DATABASE_URL]) if (value) message = message.replaceAll(value, "[redacted]");
  console.error(message);
  process.exitCode = 1;
} finally { await sql.end({ timeout: 5 }); }
