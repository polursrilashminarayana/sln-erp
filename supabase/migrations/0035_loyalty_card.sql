-- SLN ERP · Loyalty card the customer can open on the phone, with a stamp for each visit.
-- A stamp = one day with a final bill of at least card.min_bill (points used do not count towards it).
-- Every card.visits stamps give card.reward_points bonus points, used like all other points at billing.
-- Cancelling a bill takes back its stamp, and the bonus if that bill gave it.

alter table public.customer add column if not exists card_key uuid not null default gen_random_uuid();
create unique index if not exists customer_card_key_idx on public.customer (card_key);

alter table public.points_ledger drop constraint points_ledger_kind_check;
alter table public.points_ledger add constraint points_ledger_kind_check check (kind in ('EARN','REDEEM','REVERSE','ADJUST','CARD'));

update public.setting set value = value || jsonb_build_object('card', jsonb_build_object(
  'enabled', true, 'visits', 4, 'reward_points', 100, 'min_bill', 50000,
  'start', to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')))
 where key = 'loyalty' and not value ? 'card';

-- Stamps on the current card; null when the card is switched off
create or replace function public.card_state(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb := public.loyalty_cfg(); c jsonb := cfg->'card'; n integer; v_start date; days integer; last_day date; given integer; last_given date;
begin
  if not coalesce((cfg->>'enabled')::boolean, false) or not coalesce((c->>'enabled')::boolean, false) then return null; end if;
  n := greatest(coalesce((c->>'visits')::integer, 4), 2);
  v_start := coalesce(nullif(c->>'start', '')::date, '2026-01-01');
  select count(distinct b.bill_date), max(b.bill_date) into days, last_day from sale_bill b
   where b.customer_id = p_customer and b.status = 'final' and b.bill_no not like 'PENDING-%' and b.bill_date >= v_start and b.net_total > 0
     and b.net_total - coalesce((select sum(sp.amount) from sale_payment sp where sp.bill_id = b.id and sp.mode = 'points'), 0)
         >= greatest(coalesce((c->>'min_bill')::bigint, 0), 1);
  select count(*), max(b.bill_date) into given, last_given from points_ledger pl join sale_bill b on b.id = pl.bill_id
   where pl.customer_id = p_customer and pl.kind = 'CARD' and b.status = 'final' and b.bill_date >= v_start;
  return jsonb_build_object('visits', n, 'reward_points', coalesce((c->>'reward_points')::integer, 0), 'min_bill', coalesce((c->>'min_bill')::bigint, 0),
    'stamps', least(greatest(days - given * n, 0), n), 'due', days / n > given,
    'just_won', coalesce(last_given = last_day and days = given * n, false));
end $$;

create or replace function public.bill_points() returns trigger
language plpgsql security definer set search_path = public as $$
declare cfg jsonb := public.loyalty_cfg(); base bigint; pts integer; tier jsonb; v_rev integer; card jsonb;
begin
  if new.customer_id is null then return new; end if;
  if old.bill_no like 'PENDING-%' and new.bill_no not like 'PENDING-%' and new.status = 'final'
     and coalesce((cfg->>'enabled')::boolean, false) and new.net_total > 0 then
    base := new.net_total - coalesce((select sum(amount) from sale_payment where bill_id = new.id and mode = 'points'), 0);
    tier := public.customer_tier(new.customer_id, new.id);
    pts := floor(greatest(base, 0)::numeric / 10000 * coalesce((cfg->>'points_per_100')::numeric, 0) * coalesce((tier->>'mult')::numeric, 1));
    if pts > 0 then
      insert into points_ledger (customer_id, bill_id, kind, points, note) values (new.customer_id, new.id, 'EARN', pts, new.bill_no);
    end if;
    perform 1 from customer where id = new.customer_id for update;   -- two counters billing the same customer
    card := public.card_state(new.customer_id);
    if coalesce((card->>'due')::boolean, false) and (card->>'reward_points')::integer > 0 then
      insert into points_ledger (customer_id, bill_id, kind, points, note)
      values (new.customer_id, new.id, 'CARD', (card->>'reward_points')::integer, 'Card full · ' || new.bill_no);
    end if;
  end if;
  if old.status = 'final' and new.status = 'void' then
    select -coalesce(sum(points), 0) into v_rev from points_ledger where bill_id = new.id;
    if v_rev <> 0 then
      insert into points_ledger (customer_id, bill_id, kind, points, note) values (new.customer_id, new.id, 'REVERSE', v_rev, 'Void ' || new.bill_no);
    end if;
  end if;
  return new;
end $$;

-- The card page. The key is random: the customer's own card key, or the key of one of their bills (the link in the WhatsApp bill).
-- Shows only first name, points, tier and stamps: no mobile number, no bills.
create or replace function public.loyalty_card(p_key uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c customer; cfg jsonb := public.loyalty_cfg(); pts integer;
begin
  if not coalesce((cfg->>'enabled')::boolean, false) then return null; end if;
  select * into c from customer where card_key = p_key;
  if c.id is null then
    select cu.* into c from sale_bill b join customer cu on cu.id = b.customer_id where b.client_uuid = p_key and b.status = 'final';
  end if;
  if c.id is null then return null; end if;
  pts := public.points_balance(c.id);
  return jsonb_build_object('name', split_part(trim(coalesce(c.name, '')), ' ', 1), 'points', pts,
    'value_paise', greatest(pts, 0) * coalesce((cfg->>'point_value_paise')::numeric, 100), 'point_value_paise', coalesce((cfg->>'point_value_paise')::numeric, 100),
    'min_redeem', coalesce((cfg->>'min_redeem')::integer, 0), 'points_per_100', coalesce((cfg->>'points_per_100')::numeric, 0),
    'tier', public.customer_tier(c.id)->>'name', 'card', public.card_state(c.id));
end $$;

create or replace function public.customer_lookup(p_mobile text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c customer; tier jsonb;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  select * into c from customer where mobile = regexp_replace(coalesce(p_mobile,''), '\D', '', 'g');
  if c.id is null then return null; end if;
  tier := public.customer_tier(c.id);
  return jsonb_build_object('id', c.id, 'name', c.name, 'birthday', c.birthday, 'anniversary', c.anniversary, 'area', c.area,
    'points', public.points_balance(c.id), 'tier', tier->>'name', 'card', public.card_state(c.id),
    'visits', (select count(*) from sale_bill where customer_id = c.id and status = 'final' and net_total > 0),
    'last_visit', (select max(bill_date) from sale_bill where customer_id = c.id and status = 'final'));
end $$;

revoke execute on function public.card_state(uuid), public.bill_points() from public, anon, authenticated;
revoke execute on function public.loyalty_card(uuid) from public;
grant execute on function public.loyalty_card(uuid) to anon, authenticated;
revoke execute on function public.customer_lookup(text) from public, anon;
grant execute on function public.customer_lookup(text) to authenticated;
