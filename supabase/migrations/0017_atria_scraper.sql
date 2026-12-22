-- Original creative URLs and posters are kept separately from optional archived assets.
alter table public.ad_media add column if not exists preview_url text;
alter table public.ad_media add column if not exists source_updated_at timestamptz not null default now();

-- Exact observations keep a long, resumable scrape's totals idempotent across retries.
create table if not exists public.scraper_job_ads (
  job_id uuid not null,
  ad_id uuid not null references public.ads(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  primary key (job_id, ad_id)
);
create index if not exists scraper_job_ads_ad_idx on public.scraper_job_ads(ad_id);
alter table public.scraper_job_ads enable row level security;
