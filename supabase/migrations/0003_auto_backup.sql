-- SLN ERP · Automatic backups
-- 1) Nightly snapshot inside the database (kept 14 days), via pg_cron.
-- 2) Off-site copy: a GitHub Action fetches the backup with a secret backup key
--    (only its bcrypt hash is stored here) and keeps it encrypted for 90 days.

create extension if not exists pg_cron;

create table public.backup_snapshot (
  id          bigint generated always as identity primary key,
  taken_at    timestamptz not null default now(),
  kind        text not null default 'nightly' check (kind in ('nightly','manual')),
  size_bytes  integer not null,
  data        jsonb not null
);
create index backup_snapshot_taken_idx on public.backup_snapshot (taken_at desc);

create table public.backup_key (
  id          smallint primary key default 1 check (id = 1),
  key_hash    text not null,
  set_at      timestamptz not null default now(),
  last_used_at timestamptz
);

alter table public.backup_snapshot enable row level security;
alter table public.backup_key      enable row level security;
create policy snapshot_owner_read on public.backup_snapshot for select to authenticated using (public.is_owner());
-- backup_key: no policies -> nobody reads it through the API

-- Every table in public (except the backup tables themselves), so later phases are included automatically.
create or replace function public.backup_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; out jsonb := jsonb_build_object('exported_at', now(), 'version', 2); rows jsonb;
begin
  for r in select table_name from information_schema.tables
            where table_schema = 'public' and table_type = 'BASE TABLE'
              and table_name not in ('backup_snapshot','backup_key')
            order by table_name loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', r.table_name) into rows;
    out := out || jsonb_build_object(r.table_name, rows);
  end loop;
  return out;
end $$;

-- Owner download (replaces the Phase 1 version)
create or replace function public.export_backup() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  return public.backup_data();
end $$;

-- Nightly job
create or replace function public.take_snapshot(p_kind text default 'nightly') returns bigint
language plpgsql security definer set search_path = public as $$
declare d jsonb := public.backup_data(); new_id bigint;
begin
  insert into public.backup_snapshot (kind, size_bytes, data)
  values (p_kind, octet_length(d::text), d) returning id into new_id;
  delete from public.backup_snapshot where taken_at < now() - interval '14 days';
  return new_id;
end $$;

-- Owner: take one now
create or replace function public.snapshot_now() returns bigint
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  return public.take_snapshot('manual');
end $$;

-- Owner: download one stored snapshot
create or replace function public.get_snapshot(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  select data into d from public.backup_snapshot where id = p_id;
  return d;
end $$;

-- Owner: set or change the off-site backup key (stored only as a bcrypt hash)
create or replace function public.set_backup_key(p_key text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if length(coalesce(p_key, '')) < 20 then raise exception 'Backup key must be at least 20 characters'; end if;
  insert into public.backup_key (id, key_hash, set_at) values (1, crypt(p_key, gen_salt('bf', 10)), now())
  on conflict (id) do update set key_hash = excluded.key_hash, set_at = now(), last_used_at = null;
end $$;

-- Owner: is a key set, and when did GitHub last collect a backup?
create or replace function public.backup_key_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  return coalesce((select jsonb_build_object('set', true, 'set_at', set_at, 'last_used_at', last_used_at)
                     from public.backup_key where id = 1), '{"set": false}'::jsonb);
end $$;

-- GitHub Action: full backup when the correct key is given
create or replace function public.export_backup_for_robot(p_key text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  select key_hash into h from public.backup_key where id = 1;
  if h is null or p_key is null or crypt(p_key, h) <> h then
    perform pg_sleep(1);
    raise exception 'Not allowed';
  end if;
  update public.backup_key set last_used_at = now() where id = 1;
  return public.backup_data();
end $$;

-- Permissions
revoke execute on function public.backup_data(), public.take_snapshot(text), public.export_backup(),
  public.snapshot_now(), public.get_snapshot(bigint), public.set_backup_key(text),
  public.backup_key_status(), public.export_backup_for_robot(text) from public, anon, authenticated;
grant execute on function public.export_backup(), public.snapshot_now(), public.get_snapshot(bigint),
  public.set_backup_key(text), public.backup_key_status() to authenticated;
grant execute on function public.export_backup_for_robot(text) to anon, authenticated;

-- Every night at 22:45 IST (17:15 UTC), after the shop closes at 10 PM
select cron.schedule('sln-nightly-backup', '15 17 * * *', $$select public.take_snapshot('nightly')$$);

-- First snapshot right away
select public.take_snapshot('manual');
