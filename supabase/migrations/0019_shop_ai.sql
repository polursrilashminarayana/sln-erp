-- Website AI (assistant chat, smart search, photo search, complete the look) runs in the shop-ai Edge Function
-- with the owner's Gemini key. These tables are only used by that function (no policies = no access from the browser).
create table public.ai_hit (
  id   bigint generated always as identity primary key,
  ip   text not null,
  kind text not null,
  at   timestamptz not null default now()
);
create index ai_hit_ip_idx on public.ai_hit (ip, at);
create index ai_hit_at_idx on public.ai_hit (at);
alter table public.ai_hit enable row level security;

create table public.ai_cache (
  key   text primary key,
  value jsonb not null,
  at    timestamptz not null default now()
);
alter table public.ai_cache enable row level security;

update public.setting set value = value || '{"shop_on": true}'::jsonb where key = 'ai' and not (value ? 'shop_on');

-- the website asks whether to show the AI parts (never the key)
create or replace function public.shop_ai_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((value->>'shop_on')::boolean, true) and coalesce(value->>'gemini_key', '') <> '' from setting where key = 'ai'
$$;
grant execute on function public.shop_ai_on() to anon, authenticated;
