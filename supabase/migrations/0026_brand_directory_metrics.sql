-- Backend-only summaries. Browser/database API roles retain no access to this cache.
create schema if not exists atria_performance_cache;
revoke all on schema atria_performance_cache from public,anon,authenticated;
-- Derived brand summaries keep page navigation independent of scans over the ad library.
create materialized view if not exists atria_performance_cache.brand_directory_metrics as
with scaling as (
 select brand_id,count(*)::int as scaling from (
  select brand_id,coalesce(creative_group,id::text) from public.ads where is_active
  group by brand_id,coalesce(creative_group,id::text) having count(*)>=3
 ) groups group by brand_id
)
select a.brand_id,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id))::int as ads,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active)::int as active_ads,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>=current_date-14)::int as new_14d,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-7)::int as new_7d,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-30)::int as new_30d,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where not a.is_active and a.end_date>=current_date-7)::int as stopped_7d,
 max(a.days_running) as longest_days,max(a.days_running) filter(where a.is_active) as longest_live,
 max(a.start_date) as last_launch,coalesce(max(s.scaling),0)::int as scaling,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active and a.format='video')::int as videos,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active and a.format='image')::int as images,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active and a.format='carousel')::int as carousels,
 count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active and a.format='dco')::int as dynamic,
 coalesce(round(100.0 * count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active and a.format='video')::int / nullif(count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.is_active)::int,0))::int,0) as video_share,
 mode() within group(order by a.cta) filter(where a.is_active and a.cta is not null) as top_cta,
 mode() within group(order by a.landing_domain) filter(where a.landing_domain !~ '(doubleclick|bit[.]ly|linksynergy|adjust[.]com|onelink|apps[.]apple|itunes[.]apple|play[.]google|app[.]link|smart[.]link|go[.]skimresources|l[.]facebook|fb[.]me)') as domain,
 array[count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-56 and a.start_date<=current_date-49)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-49 and a.start_date<=current_date-42)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-42 and a.start_date<=current_date-35)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-35 and a.start_date<=current_date-28)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-28 and a.start_date<=current_date-21)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-21 and a.start_date<=current_date-14)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-14 and a.start_date<=current_date-7)::int,count(distinct coalesce(a.creative_group, 'media:' || a.brand_id::text || ':' || a.media_fingerprint, 'creative:' || a.brand_id::text || ':' || a.creative_hash, a.source || ':' || a.source_ad_id)) filter(where a.start_date>current_date-7 and a.start_date<=current_date-0)::int] as spark,now() as refreshed_at
from public.ads a left join scaling s on s.brand_id=a.brand_id where a.brand_id is not null group by a.brand_id;
create unique index if not exists brand_directory_metrics_brand_idx on atria_performance_cache.brand_directory_metrics(brand_id);

create or replace function atria_performance_cache.refresh_brand_directory_metrics(force_refresh boolean default false)
returns void language plpgsql set search_path=pg_catalog,public as $$
begin
 if not force_refresh and exists(select 1 from public.app_settings where key='brand-metrics-refreshed' and updated_at>now()-interval '60 seconds') then return; end if;
 if not pg_try_advisory_lock(hashtext('brand-directory-metrics-refresh')) then return; end if;
 begin
  refresh materialized view concurrently atria_performance_cache.brand_directory_metrics;
  insert into public.app_settings(key,value) values ('brand-metrics-refreshed','{}')
   on conflict(key) do update set updated_at=now();
 exception when others then
  perform pg_advisory_unlock(hashtext('brand-directory-metrics-refresh'));
  raise;
 end;
 perform pg_advisory_unlock(hashtext('brand-directory-metrics-refresh'));
end $$;


revoke all on atria_performance_cache.brand_directory_metrics from public,anon,authenticated;
revoke all on function atria_performance_cache.refresh_brand_directory_metrics(boolean) from public,anon,authenticated;
