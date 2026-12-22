-- Library availability is separate from countries explicitly reported as targeting.
alter table public.ads add column if not exists library_countries text[] not null default '{}';
create index if not exists ads_library_countries_idx on public.ads using gin(library_countries);
