-- Kolom token untuk fitur Share (link read-only per request).
-- Sudah dijalankan di project Supabase "it-waiting-list" pada 10 Des 2026.
-- Simpan file ini sebagai catatan; aman dijalankan ulang.

alter table public.requests add column if not exists "shareToken" text;

-- Beri token ke request lama yang belum punya.
update public.requests
  set "shareToken" = replace(replace(rtrim(encode(gen_random_bytes(16), 'base64'), '='), '+', '-'), '/', '_')
  where "shareToken" is null;

create unique index if not exists requests_share_token_key on public.requests ("shareToken");

-- Muat ulang cache skema PostgREST agar kolom baru langsung dikenali API.
notify pgrst, 'reload schema';
