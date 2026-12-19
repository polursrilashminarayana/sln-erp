-- 360° spin frames: product photos of kind 'spin' (ordered frames), kept apart from normal photos.
alter table public.product_photo add column if not exists kind text not null default 'photo';
do $$ begin
  alter table public.product_photo add constraint product_photo_kind_ck check (kind in ('photo','spin'));
exception when duplicate_object then null; end $$;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.shop_catalogue()'::regprocedure);
  n := replace(d, 'where ph.product_id = pr.id and ph.colour_id is null)', 'where ph.product_id = pr.id and ph.colour_id is null and ph.kind = ''photo'')');
  n := replace(n, 'and ph.colour_id is not distinct from v.colour_id and ph.colour_id is not null), ''[]''),',
    'and ph.colour_id is not distinct from v.colour_id and ph.colour_id is not null and ph.kind = ''photo''), ''[]''),'
    || ' ''spin'', coalesce((select jsonb_agg(ph.path order by ph.sort_order, ph.created_at) from product_photo ph where ph.product_id = pr.id and ph.colour_id is not distinct from v.colour_id and ph.kind = ''spin''), ''[]''),');
  if n = d or position('''spin''' in n) = 0 or position('ph.colour_id is null and ph.kind' in n) = 0 then raise exception 'shop_catalogue patch text not found'; end if;
  execute n;
end $$;
