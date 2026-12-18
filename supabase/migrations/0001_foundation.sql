-- SLN ERP · Phase 1 · Foundation
-- Shop, branches, counters, financial years, bill numbering, users/roles, settings, audit log.

create extension if not exists pgcrypto;

-- ---------- Shop (single row) ----------
create table public.company (
  id          smallint primary key default 1 check (id = 1),
  name        text not null,
  tagline     text,
  gstin       text,
  state_code  text not null default '33',          -- Tamil Nadu
  address     text,
  district    text,
  pincode     text,
  phone       text,
  whatsapp    text,
  email       text,
  logo_url    text,
  bill_terms  text,
  updated_at  timestamptz not null default now()
);

-- ---------- Branches ----------
create table public.branch (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,                 -- e.g. POL
  name        text not null,
  address     text,
  phone       text,
  gstin       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Billing counters (each has its own bill series) ----------
create table public.counter (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branch(id),
  code        text not null,                        -- A, B, C ...
  name        text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (branch_id, code)
);

-- ---------- Financial years (April to March) ----------
create table public.financial_year (
  id               uuid primary key default gen_random_uuid(),
  label            text not null unique,            -- 26-27
  start_date       date not null,
  end_date         date not null,
  is_current       boolean not null default false,
  books_locked_upto date,
  created_at       timestamptz not null default now(),
  check (end_date > start_date)
);
create unique index one_current_fy on public.financial_year (is_current) where is_current;

-- ---------- Document number series (per counter, per year, per document type) ----------
create table public.number_series (
  id          uuid primary key default gen_random_uuid(),
  counter_id  uuid not null references public.counter(id),
  fy_id       uuid not null references public.financial_year(id),
  doc_type    text not null check (doc_type in ('SALE','EXCHANGE','CREDIT_NOTE','RECEIPT','PAYMENT','PURCHASE','ORDER')),
  prefix      text not null,                        -- SLN/A/26-27/
  next_no     integer not null default 1 check (next_no > 0),
  pad         smallint not null default 4,
  unique (counter_id, fy_id, doc_type)
);

-- ---------- Users (profile on top of Supabase Auth) ----------
create table public.app_user (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text,
  role        text not null default 'cashier' check (role in ('owner','cashier')),
  branch_id   uuid references public.branch(id),
  counter_id  uuid references public.counter(id),
  language    text not null default 'en' check (language in ('en','ta')),
  is_active   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Settings (key -> JSON value) ----------
create table public.setting (
  key         text primary key,
  value       jsonb not null,
  owner_only  boolean not null default false,
  updated_at  timestamptz not null default now()
);

-- ---------- Audit log (append only) ----------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  table_name  text not null,
  row_id      text,
  action      text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_data    jsonb,
  new_data    jsonb
);
create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_table_idx on public.audit_log (table_name, row_id);

-- =========================================================
-- Helper functions
-- =========================================================
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.app_user where id = auth.uid() and is_active
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'owner', false)
$$;

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_user where id = auth.uid() and is_active)
$$;

-- updated_at trigger
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

create trigger t_company_touch  before update on public.company  for each row execute function public.touch_updated_at();
create trigger t_branch_touch   before update on public.branch   for each row execute function public.touch_updated_at();
create trigger t_counter_touch  before update on public.counter  for each row execute function public.touch_updated_at();
create trigger t_app_user_touch before update on public.app_user for each row execute function public.touch_updated_at();
create trigger t_setting_touch  before update on public.setting  for each row execute function public.touch_updated_at();

-- audit trigger
create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare rid text;
begin
  if tg_op = 'DELETE' then rid := coalesce(to_jsonb(old)->>'id', to_jsonb(old)->>'key');
  else rid := coalesce(to_jsonb(new)->>'id', to_jsonb(new)->>'key'); end if;
  insert into public.audit_log (user_id, table_name, row_id, action, old_data, new_data)
  values (auth.uid(), tg_table_name, rid, tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return null;
end $$;

create trigger a_company        after insert or update or delete on public.company        for each row execute function public.write_audit();
create trigger a_branch         after insert or update or delete on public.branch         for each row execute function public.write_audit();
create trigger a_counter        after insert or update or delete on public.counter        for each row execute function public.write_audit();
create trigger a_financial_year after insert or update or delete on public.financial_year for each row execute function public.write_audit();
create trigger a_number_series  after insert or update or delete on public.number_series  for each row execute function public.write_audit();
create trigger a_app_user       after insert or update or delete on public.app_user       for each row execute function public.write_audit();
create trigger a_setting        after insert or update or delete on public.setting        for each row execute function public.write_audit();

-- New sign-up -> profile. The very first user becomes the active Owner;
-- everyone after that is an inactive Cashier until the Owner switches them on.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  perform pg_advisory_xact_lock(4242);
  select not exists (select 1 from public.app_user) into first_user;
  insert into public.app_user (id, full_name, phone, role, is_active)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          new.phone,
          case when first_user then 'owner' else 'cashier' end,
          first_user);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Owner cannot remove the last active owner (safety)
create or replace function public.keep_one_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.role = 'owner' and old.is_active) and (new.role <> 'owner' or not new.is_active) then
    if not exists (select 1 from public.app_user where id <> old.id and role = 'owner' and is_active) then
      raise exception 'At least one active Owner is required';
    end if;
  end if;
  return new;
end $$;
create trigger t_keep_one_owner before update on public.app_user for each row execute function public.keep_one_owner();

-- Atomic next document number: returns e.g. SLN/A/26-27/0001
create or replace function public.next_doc_number(p_counter uuid, p_doc_type text)
returns text language plpgsql security definer set search_path = public as $$
declare s public.number_series; fy uuid;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select id into fy from public.financial_year where is_current;
  if fy is null then raise exception 'No current financial year'; end if;
  update public.number_series set next_no = next_no + 1
   where counter_id = p_counter and fy_id = fy and doc_type = p_doc_type
   returning * into s;
  if not found then raise exception 'No number series for this counter/year/type'; end if;
  return s.prefix || lpad((s.next_no - 1)::text, s.pad, '0');
end $$;

-- Is a date inside locked books?
create or replace function public.is_date_locked(p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.financial_year
                  where p_date between start_date and end_date
                    and books_locked_upto is not null and p_date <= books_locked_upto)
$$;

-- Owner backup: every Phase-1 table as one JSON document
create or replace function public.export_backup() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'version', 1,
    'company',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.company t),
    'branch',         (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.branch t),
    'counter',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.counter t),
    'financial_year', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.financial_year t),
    'number_series',  (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.number_series t),
    'app_user',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.app_user t),
    'setting',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.setting t)
  );
end $$;

-- =========================================================
-- Row Level Security
-- =========================================================
alter table public.company        enable row level security;
alter table public.branch         enable row level security;
alter table public.counter        enable row level security;
alter table public.financial_year enable row level security;
alter table public.number_series  enable row level security;
alter table public.app_user       enable row level security;
alter table public.setting        enable row level security;
alter table public.audit_log      enable row level security;

-- read for any active user, write for owner
create policy company_read  on public.company for select to authenticated using (public.is_active_user());
create policy company_write on public.company for all    to authenticated using (public.is_owner()) with check (public.is_owner());

create policy branch_read  on public.branch for select to authenticated using (public.is_active_user());
create policy branch_write on public.branch for all    to authenticated using (public.is_owner()) with check (public.is_owner());

create policy counter_read  on public.counter for select to authenticated using (public.is_active_user());
create policy counter_write on public.counter for all    to authenticated using (public.is_owner()) with check (public.is_owner());

create policy fy_read  on public.financial_year for select to authenticated using (public.is_active_user());
create policy fy_write on public.financial_year for all    to authenticated using (public.is_owner()) with check (public.is_owner());

create policy ns_read  on public.number_series for select to authenticated using (public.is_active_user());
create policy ns_write on public.number_series for all    to authenticated using (public.is_owner()) with check (public.is_owner());

-- users: everyone sees own row; owner sees and edits all
create policy user_self_read  on public.app_user for select to authenticated using (id = auth.uid() or public.is_owner());
create policy user_owner_write on public.app_user for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy user_owner_delete on public.app_user for delete to authenticated using (public.is_owner() and id <> auth.uid());

-- settings: owner-only rows hidden from cashiers
create policy setting_read  on public.setting for select to authenticated
  using (public.is_owner() or (public.is_active_user() and not owner_only));
create policy setting_write on public.setting for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- audit log: owner reads; nobody writes directly (trigger only)
create policy audit_read on public.audit_log for select to authenticated using (public.is_owner());

revoke all on function public.export_backup() from public, anon;
revoke all on function public.next_doc_number(uuid, text) from public, anon;
grant execute on function public.export_backup() to authenticated;
grant execute on function public.next_doc_number(uuid, text) to authenticated;

-- =========================================================
-- Seed data (from the owner's decisions, 18 Dec 2026)
-- =========================================================
insert into public.company (name, tagline, address, district, pincode, phone, whatsapp, bill_terms)
values ('Sri Lashmi Narayana', 'Silks & Readymades',
        'No 41 A, Chindhatharipettai St, Polur', 'Tiruvannamalai District', '606803',
        '8072558985, 9943048759', '7598201999',
        'Exchange only. No cash refund. Prices include GST.');

insert into public.branch (code, name, address)
values ('POL', 'Polur (Main)', 'No 41 A, Chindhatharipettai St, Polur, Tamil Nadu 606803');

insert into public.counter (branch_id, code, name)
select id, 'A', 'Counter A' from public.branch where code = 'POL'
union all
select id, 'B', 'Counter B' from public.branch where code = 'POL';

insert into public.financial_year (label, start_date, end_date, is_current)
values ('26-27', '2026-04-01', '2027-03-31', true);

insert into public.number_series (counter_id, fy_id, doc_type, prefix)
select c.id, f.id, d.doc_type,
       case d.doc_type when 'SALE' then 'SLN/' when 'EXCHANGE' then 'EX/' when 'CREDIT_NOTE' then 'CN/'
                       when 'RECEIPT' then 'RC/' when 'PAYMENT' then 'PY/' when 'PURCHASE' then 'PU/' else 'OR/' end
       || c.code || '/' || f.label || '/'
from public.counter c
cross join public.financial_year f
cross join (values ('SALE'),('EXCHANGE'),('CREDIT_NOTE'),('RECEIPT'),('PAYMENT'),('PURCHASE'),('ORDER')) d(doc_type)
where f.is_current;

insert into public.setting (key, value, owner_only) values
  ('costing_method', '"average"', true),
  ('bill_format',    '"short"',   false),
  ('printer',        '{"mode":"a4","thermal_width_mm":null}', false),
  ('default_language','"en"',     false),
  ('return_policy',  '"exchange_only"', false),
  ('prices_include_gst', 'true',  false),
  ('currency',       '"INR"',     false),
  ('timezone',       '"Asia/Kolkata"', false);
