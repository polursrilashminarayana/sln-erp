-- SLN ERP · Phase 2 · Catalogue: GST rules, brands, categories, sizes, colours, products, variants, opening stock

-- ---------- GST rules ----------
-- Apparel: rate_low while the per-piece value BEFORE GST is <= threshold, else rate_high.
-- Fabric / sarees: one fixed rate (rate_high and threshold null).
create table public.tax_rule (
  id              uuid primary key default gen_random_uuid(),
  name            text not null unique,
  rate_low        numeric(5,2) not null check (rate_low >= 0),
  rate_high       numeric(5,2) check (rate_high >= 0),
  threshold_paise bigint check (threshold_paise > 0),
  note            text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((rate_high is null) = (threshold_paise is null))
);

create table public.brand (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index brand_name_uq on public.brand (lower(name));

create table public.size_set (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  sizes       text[] not null check (cardinality(sizes) > 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.colour (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  hex         text check (hex ~ '^#[0-9a-fA-F]{6}$'),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index colour_name_uq on public.colour (lower(name));

create table public.category (
  id           uuid primary key default gen_random_uuid(),
  parent_id    uuid references public.category(id),
  name         text not null,
  hsn_code     text check (hsn_code ~ '^[0-9]{4,8}$'),
  tax_rule_id  uuid references public.tax_rule(id),
  size_set_id  uuid references public.size_set(id),
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index category_name_uq on public.category (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- ---------- Products (style) and variants (size + colour + SKU) ----------
create table public.product (
  id           uuid primary key default gen_random_uuid(),
  brand_id     uuid references public.brand(id),
  category_id  uuid not null references public.category(id),
  name         text not null,
  description  text,
  size_set_id  uuid references public.size_set(id),
  mrp_paise    bigint not null check (mrp_paise >= 0),
  price_paise  bigint not null check (price_paise >= 0),
  tax_rule_id  uuid references public.tax_rule(id),   -- null = use the category's rule
  hsn_code     text check (hsn_code ~ '^[0-9]{4,8}$'), -- null = use the category's HSN
  is_active    boolean not null default true,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (price_paise <= mrp_paise)
);
create index product_name_idx on public.product (lower(name));
create index product_cat_idx on public.product (category_id);

create table public.product_variant (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.product(id) on delete cascade,
  size          text not null default '',
  colour_id     uuid references public.colour(id),
  sku           text not null check (sku ~ '^[0-9A-Za-z/_-]{1,32}$'),
  barcode       text,
  mrp_paise     bigint check (mrp_paise >= 0),         -- null = product's MRP
  price_paise   bigint check (price_paise >= 0),       -- null = product's price
  reorder_level integer not null default 0 check (reorder_level >= 0),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index variant_sku_uq on public.product_variant (sku);
create unique index variant_barcode_uq on public.product_variant (barcode) where barcode is not null;
create unique index variant_combo_uq on public.product_variant
  (product_id, size, coalesce(colour_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index variant_product_idx on public.product_variant (product_id);

-- Cost is owner-only, so it lives in its own table
create table public.variant_cost (
  variant_id  uuid primary key references public.product_variant(id) on delete cascade,
  cost_paise  bigint not null check (cost_paise >= 0),
  updated_at  timestamptz not null default now()
);

-- ---------- Stock movements (opening stock now; purchases and sales add rows later) ----------
create table public.stock_ledger (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  variant_id  uuid not null references public.product_variant(id),
  branch_id   uuid not null references public.branch(id),
  qty         integer not null check (qty <> 0),
  kind        text not null check (kind in ('OPENING','ADJUST','PURCHASE','PURCHASE_RETURN','SALE','EXCHANGE_IN','EXCHANGE_OUT','TRANSFER_IN','TRANSFER_OUT','ONLINE_SALE')),
  ref_type    text,
  ref_id      text,
  note        text,
  user_id     uuid default auth.uid()
);
create index stock_ledger_variant_idx on public.stock_ledger (variant_id, branch_id);

create view public.stock_balance with (security_invoker = true) as
  select variant_id, branch_id, sum(qty)::integer as qty
    from public.stock_ledger group by variant_id, branch_id;

-- Product catalogue view for lists and price tags (no cost)
create view public.catalogue with (security_invoker = true) as
select v.id as variant_id, v.sku, coalesce(v.barcode, v.sku) as barcode, v.size,
       c.name as colour, c.hex as colour_hex, v.colour_id,
       p.id as product_id, p.name as product_name, b.name as brand,
       p.category_id, cat.name as category,
       coalesce(v.mrp_paise, p.mrp_paise) as mrp_paise,
       coalesce(v.price_paise, p.price_paise) as price_paise,
       coalesce(p.hsn_code, cat.hsn_code) as hsn_code,
       coalesce(p.tax_rule_id, cat.tax_rule_id) as tax_rule_id,
       v.reorder_level, v.is_active and p.is_active as is_active,
       coalesce((select sum(s.qty) from public.stock_ledger s where s.variant_id = v.id), 0)::integer as stock_qty
  from public.product_variant v
  join public.product p on p.id = v.product_id
  left join public.brand b on b.id = p.brand_id
  left join public.colour c on c.id = v.colour_id
  join public.category cat on cat.id = p.category_id;

-- ---------- Triggers ----------
create trigger t_tax_rule_touch before update on public.tax_rule for each row execute function public.touch_updated_at();
create trigger t_brand_touch    before update on public.brand    for each row execute function public.touch_updated_at();
create trigger t_size_set_touch before update on public.size_set for each row execute function public.touch_updated_at();
create trigger t_colour_touch   before update on public.colour   for each row execute function public.touch_updated_at();
create trigger t_category_touch before update on public.category for each row execute function public.touch_updated_at();
create trigger t_product_touch  before update on public.product  for each row execute function public.touch_updated_at();
create trigger t_variant_touch  before update on public.product_variant for each row execute function public.touch_updated_at();
create trigger t_vcost_touch    before update on public.variant_cost for each row execute function public.touch_updated_at();

create trigger a_tax_rule after insert or update or delete on public.tax_rule for each row execute function public.write_audit();
create trigger a_brand    after insert or update or delete on public.brand    for each row execute function public.write_audit();
create trigger a_size_set after insert or update or delete on public.size_set for each row execute function public.write_audit();
create trigger a_colour   after insert or update or delete on public.colour   for each row execute function public.write_audit();
create trigger a_category after insert or update or delete on public.category for each row execute function public.write_audit();
create trigger a_product  after insert or update or delete on public.product  for each row execute function public.write_audit();
create trigger a_variant  after insert or update or delete on public.product_variant for each row execute function public.write_audit();
create trigger a_vcost    after insert or update or delete on public.variant_cost for each row execute function public.write_audit();

-- Stock movements are never edited or deleted; corrections are new ADJUST rows.
create or replace function public.stock_ledger_append_only() returns trigger
language plpgsql set search_path = public as $$
begin raise exception 'Stock movements cannot be changed or deleted. Add an adjustment instead.'; end $$;
create trigger t_stock_ledger_lock before update or delete on public.stock_ledger
  for each row execute function public.stock_ledger_append_only();
revoke execute on function public.stock_ledger_append_only() from public, anon, authenticated;

-- ---------- Row level security ----------
alter table public.tax_rule        enable row level security;
alter table public.brand           enable row level security;
alter table public.size_set        enable row level security;
alter table public.colour          enable row level security;
alter table public.category        enable row level security;
alter table public.product         enable row level security;
alter table public.product_variant enable row level security;
alter table public.variant_cost    enable row level security;
alter table public.stock_ledger    enable row level security;

do $$ declare t text; begin
  foreach t in array array['tax_rule','brand','size_set','colour','category','product','product_variant'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_active_user())', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t || '_write', t);
  end loop;
end $$;

create policy variant_cost_owner on public.variant_cost for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy stock_read on public.stock_ledger for select to authenticated using (public.is_active_user());
create policy stock_owner_insert on public.stock_ledger for insert to authenticated
  with check (public.is_owner() and kind in ('OPENING','ADJUST'));

-- ---------- Starter data (owner can edit everything) ----------
insert into public.tax_rule (name, rate_low, rate_high, threshold_paise, note) values
  ('Garments: 5% up to ₹2,500, 18% above', 5, 18, 250000,
   'Readymade garments and made-ups, per piece, value before GST (from 22 Sep 2025).'),
  ('Fabric & sarees: 5%', 5, null, null, 'Woven fabrics, sarees, dress materials.'),
  ('Accessories: 18%', 18, null, null, 'Check with your auditor.');

insert into public.size_set (name, sizes) values
  ('Adult S–XXXL', array['S','M','L','XL','XXL','XXXL']),
  ('Leggings L–XXL', array['L','XL','XXL']),
  ('Kids by age', array['0-1','1-2','2-3','3-4','4-5','5-6','6-7','7-8','8-9','9-10','10-11','11-12','12-13','13-14']),
  ('Waist 28–44', array['28','30','32','34','36','38','40','42','44']),
  ('Free size', array['Free']);

insert into public.colour (name, hex) values
  ('Black','#111111'),('White','#ffffff'),('Red','#c8102e'),('Maroon','#7a1f2b'),('Pink','#e75480'),
  ('Rose','#f4a6b6'),('Orange','#f28c28'),('Yellow','#f2c80f'),('Mustard','#d4a017'),('Green','#2e9e4f'),
  ('Bottle Green','#0b4d2c'),('Parrot Green','#7ac142'),('Blue','#1e5bb8'),('Navy Blue','#1b2a4a'),('Sky Blue','#87ceeb'),
  ('Peacock Blue','#006e7f'),('Purple','#6a2c91'),('Lavender','#b497d6'),('Brown','#6b3e26'),('Beige','#e8d8b8'),
  ('Cream','#f6efd9'),('Grey','#8a8a8a'),('Gold','#c9a227'),('Silver','#c0c0c0'),('Multi','#999999');

insert into public.brand (name) values ('Fly Feel');

with g as (select id from public.tax_rule where rate_high is not null limit 1),
     f as (select id from public.tax_rule where name like 'Fabric%'),
     adult as (select id from public.size_set where name = 'Adult S–XXXL'),
     leg as (select id from public.size_set where name = 'Leggings L–XXL'),
     kids as (select id from public.size_set where name = 'Kids by age'),
     waist as (select id from public.size_set where name = 'Waist 28–44'),
     free as (select id from public.size_set where name = 'Free size'),
     top as (
       insert into public.category (name, sort_order) values
         ('Sarees',1),('Women Readymades',2),('Men',3),('Kids',4),('Dress Materials',5)
       returning id, name)
insert into public.category (parent_id, name, hsn_code, tax_rule_id, size_set_id, sort_order)
select t.id, x.name, x.hsn,
       case x.rule when 'g' then (select id from g) else (select id from f) end,
       case x.sizes when 'adult' then (select id from adult) when 'leg' then (select id from leg)
                    when 'kids' then (select id from kids) when 'waist' then (select id from waist)
                    else (select id from free) end,
       x.ord
from top t
join (values
  ('Sarees','Silk Sarees','5007','f','free',1),
  ('Sarees','Cotton Sarees','5208','f','free',2),
  ('Sarees','Fancy Sarees','5407','f','free',3),
  ('Women Readymades','Leggings','6104','g','leg',1),
  ('Women Readymades','Nighties','6108','g','adult',2),
  ('Women Readymades','Kurtis & Tops','6204','g','adult',3),
  ('Women Readymades','Churidar Sets','6204','g','adult',4),
  ('Women Readymades','Innerwear','6108','g','adult',5),
  ('Men','Shirts','6205','g','adult',1),
  ('Men','Pants','6203','g','waist',2),
  ('Men','Dhotis','5208','f','free',3),
  ('Men','T-Shirts','6109','g','adult',4),
  ('Kids','Girls Dresses','6209','g','kids',1),
  ('Kids','Boys Sets','6209','g','kids',2),
  ('Dress Materials','Unstitched Sets','5208','f','free',1)
) as x(parent, name, hsn, rule, sizes, ord) on x.parent = t.name;
