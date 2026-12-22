-- User-selected production behavior: preserve primary providers and enable the owned cloud fallback.
insert into public.app_settings(key,value) values ('atria-scraper-mode','{"enabled":true,"exclusive":false}'::jsonb)
on conflict(key) do update set value=excluded.value,updated_at=now();

-- Supplier-owned CDN assets stay on their original source; only Meta originals enter Atria's archive.
create or replace function public.atria_cloud_media_url(url text) returns boolean
language sql immutable parallel safe as $$
  select coalesce(url ~* '^https://([[:alnum:]-]+[.])*(fbcdn[.]net|fbsbx[.]com|facebook[.]com)(:443)?/',false)
$$;
