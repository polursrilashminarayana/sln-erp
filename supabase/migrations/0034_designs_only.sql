-- Choice for each price: show only the designs with a photo, or show everything (designs + one common item).
-- Kept on the items, like the photos, so it stays right when the owner changes a price.
-- Photos of the common item: design below 0 (never shown as a number); designs the customer picks are above 0.
alter table public.product_variant add column if not exists web_designs_only boolean not null default false;
alter table public.product_photo drop constraint if exists product_photo_design_ck;
alter table public.product_photo add constraint product_photo_design_ck check ((variant_ids is null) = (design is null) and (design is null or design <> 0));

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.shop_catalogue()'::regprocedure);
  n := replace(d, '''size'', v.size, ''sku'', v.sku,', '''size'', v.size, ''sku'', v.sku, ''only'', v.web_designs_only,');
  if n = d then raise exception 'shop_catalogue patch not found'; end if;
  execute n;
end $$;
