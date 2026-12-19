-- Colour cards: a brand's shade-card number → one of your colours; and a fixed SKU rule (size prefix + card number).
create table if not exists public.colour_card (
  id uuid primary key default gen_random_uuid(),
  brand text not null default '',            -- '' = any brand
  card_no text not null,
  colour_id uuid not null references public.colour(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists colour_card_uq on public.colour_card (lower(brand), upper(card_no));
alter table public.colour_card enable row level security;
create policy colour_card_read on public.colour_card for select to authenticated using (public.is_active_user());
create policy colour_card_write on public.colour_card for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- sizes → prefix, e.g. {"L":"0","XL":"00","XXL":"000"}; on = use it in bulk add and Add product
insert into public.setting (key, value, owner_only)
values ('sku_rule', '{"on": false, "prefixes": {}}'::jsonb, false)
on conflict (key) do nothing;
