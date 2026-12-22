create index if not exists ads_directory_metrics_idx on public.ads (brand_id)
  include (creative_group, media_fingerprint, creative_hash, source, source_ad_id, is_active, start_date, days_running);

create index if not exists ads_brand_newest_idx on public.ads (brand_id, start_date desc nulls last, id);
