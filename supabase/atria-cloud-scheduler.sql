-- Run after pg_cron, pg_net and Supabase Vault are enabled by the cloud setup controller.
-- Credentials are read from Vault inside Postgres; they never appear in cron command text.
create or replace function public.atria_cloud_tick() returns bigint
language plpgsql security definer set search_path=pg_catalog as $$
declare
  bearer text;
  request_id bigint;
  endpoint text;
  fast_sources boolean;
begin
  select not coalesce((select (value->>'exclusive')::boolean from public.app_settings where key='atria-scraper-mode'),false) into fast_sources;
  if not exists(select 1 from public.app_settings where key like 'atria-job:%' and value->>'state'='running'
       and (coalesce((value->>'retryAt')::bigint,0)<=extract(epoch from now())*1000 or (fast_sources and not(value ? 'fastSource'))))
     and not exists(select 1 from public.app_settings where key like 'ingest:%' and value->>'state'='running'
       and (coalesce((value->>'retryAt')::bigint,0)<=extract(epoch from now())*1000
         or (fast_sources and value->>'kind'='brand' and value->'work'->'pages'->0->>'provider'='atria' and not(value->'work'->'pages'->0 ? 'fastSource'))
         or (fast_sources and value->>'kind'='creatives' and value->'work'->'pages'->0->>'provider'='atria' and not(value->'work'->'pages'->0 ? 'fastChecked'))))
     and not exists(select 1 from public.ad_media where public.atria_cloud_media_url(source_url)
       and (r2_key is null or (type='video' and preview_url is not null and thumbnail_r2_key is null))
       and archive_attempts<5 and coalesce(archive_retry_at,'-infinity')<=now()
       and (select coalesce(sum(byte_size),0) from public.cloud_media_objects)<coalesce((select (value->'archiveLimits'->>'bytes')::bigint from public.app_settings where key='atria-cloud-scheduler'),1073741824)
       and (select coalesce(sum(units),0) from public.cost_ledger where provider='atria_r2' and created_at>=date_trunc('month',now()))<coalesce((select (value->'archiveLimits'->>'puts')::bigint from public.app_settings where key='atria-cloud-scheduler'),50000)) then
    return null;
  end if;
  select decrypted_secret into bearer from vault.decrypted_secrets where name='atria-cron-secret' limit 1;
  select value->>'endpoint' into endpoint from public.app_settings where key='atria-cloud-scheduler';
  if bearer is null or endpoint is null or endpoint !~ '^https://[a-zA-Z0-9-]+\.vercel\.app/api/cron/atria-scraper$' then
    raise exception 'Atria cloud scheduler is not configured';
  end if;
  select net.http_get(url:=endpoint,headers:=jsonb_build_object('Authorization','Bearer '||bearer),timeout_milliseconds:=170000) into request_id;
  return request_id;
end;
$$;
revoke all on function public.atria_cloud_tick() from public,anon,authenticated;
grant execute on function public.atria_cloud_tick() to postgres;
