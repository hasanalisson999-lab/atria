-- Permanent creative copies are stored in R2, never on the user's PC or function disk.
create table if not exists public.cloud_media_objects (
  object_key text primary key,
  byte_size bigint not null check(byte_size >= 0),
  content_type text not null,
  status text not null check(status in ('reserved','ready','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.cloud_media_objects enable row level security;

alter table public.ad_media add column if not exists archive_error text;
alter table public.ad_media add column if not exists archive_attempts integer not null default 0;
alter table public.ad_media add column if not exists archive_retry_at timestamptz;
alter table public.ad_media add column if not exists archived_at timestamptz;
