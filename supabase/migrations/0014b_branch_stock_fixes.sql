-- Stock counts compare with the stock of the branch being counted; adjustments can name the branch.
do $$ declare d text; begin
  select pg_get_functiondef('public.post_stock_count(jsonb)'::regprocedure) into d;
  d := replace(d, 'from stock_ledger where variant_id = (l->>''variant_id'')::uuid;', 'from stock_ledger where variant_id = (l->>''variant_id'')::uuid and branch_id = v_br;');
  if position('and branch_id = v_br' in d) = 0 then raise exception 'Could not patch post_stock_count'; end if;
  execute d;
end $$;

drop function public.adjust_stock(uuid, integer, text);
create function public.adjust_stock(p_variant uuid, p_qty integer, p_reason text, p_branch uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_no text; v_br uuid;
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  if p_qty is null or p_qty = 0 then raise exception 'Quantity cannot be 0'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'Give a reason'; end if;
  v_br := coalesce((select id from branch where id = p_branch and is_active), public.work_branch());
  v_no := public.next_series_no('ADJUSTMENT');
  insert into stock_ledger (variant_id, branch_id, qty, kind, ref_type, ref_id, note)
  values (p_variant, v_br, p_qty, 'ADJUST', 'adjustment', v_no, trim(p_reason));
  return v_no;
end $$;
revoke execute on function public.adjust_stock(uuid, integer, text, uuid) from public, anon;
grant execute on function public.adjust_stock(uuid, integer, text, uuid) to authenticated;
