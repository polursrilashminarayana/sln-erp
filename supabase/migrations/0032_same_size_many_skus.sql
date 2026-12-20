-- One product may have several items of the same size (and colour), told apart by SKU — e.g. size L: SKU 335 and SKU 445.
-- SKU stays unique (variant_sku_uq), so no two items can share an SKU.
drop index if exists public.variant_combo_uq;
