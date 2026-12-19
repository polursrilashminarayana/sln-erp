-- Big-textile-site features: product details (fabric, weave, length, blouse, care…), video-call / store-visit bookings.

alter table public.product add column if not exists web_attrs jsonb not null default '{}'::jsonb;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.shop_catalogue()'::regprocedure);
  n := replace(d, '''description'', pr.web_description,', '''description'', pr.web_description, ''attrs'', pr.web_attrs,');
  if n = d then raise exception 'shop_catalogue patch text not found'; end if;
  execute n;
end $$;

create table if not exists public.shop_appointment (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('video', 'visit')),
  name text not null,
  mobile text not null,
  day date not null,
  slot text not null,
  looking_for text,
  product_id uuid references public.product(id) on delete set null,
  lang text not null default 'en',
  status text not null default 'new' check (status in ('new', 'confirmed', 'done', 'cancelled')),
  owner_note text,
  created_at timestamptz not null default now()
);
alter table public.shop_appointment enable row level security;
create policy appt_staff_read on public.shop_appointment for select to authenticated using (public.is_active_user());
create policy appt_owner_write on public.shop_appointment for all to authenticated using (public.is_owner()) with check (public.is_owner());

create or replace function public.book_appointment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_mobile text := regexp_replace(coalesce(p->>'mobile',''), '\D', '', 'g'); v_day date; v_id uuid;
begin
  if v_mobile ~ '^91[6-9][0-9]{9}$' then v_mobile := substr(v_mobile, 3); end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a 10-digit mobile number'; end if;
  if coalesce(p->>'kind','') not in ('video', 'visit') then raise exception 'Choose video call or store visit'; end if;
  if length(trim(coalesce(p->>'name',''))) < 2 then raise exception 'Please enter your name'; end if;
  begin v_day := (p->>'day')::date; exception when others then raise exception 'Choose a date'; end;
  if v_day < (now() at time zone 'Asia/Kolkata')::date or v_day > (now() at time zone 'Asia/Kolkata')::date + 30 then raise exception 'Choose a date within the next 30 days'; end if;
  if coalesce(p->>'slot','') = '' then raise exception 'Choose a time'; end if;
  if (select count(*) from shop_appointment where mobile = v_mobile and created_at > now() - interval '1 day') >= 3 then raise exception 'You already booked — we will call you. For changes please WhatsApp us.'; end if;
  if (select count(*) from shop_appointment where created_at > now() - interval '1 day') >= 200 then raise exception 'Please WhatsApp us to book today'; end if;
  insert into shop_appointment (kind, name, mobile, day, slot, looking_for, product_id, lang)
  values (p->>'kind', left(trim(p->>'name'), 60), v_mobile, v_day, left(p->>'slot', 30), nullif(left(trim(coalesce(p->>'looking_for','')), 400), ''),
          (select id from product where id = nullif(p->>'product_id','')::uuid), case when p->>'lang' = 'ta' then 'ta' else 'en' end)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke execute on function public.book_appointment(jsonb) from public;
grant execute on function public.book_appointment(jsonb) to anon, authenticated;
