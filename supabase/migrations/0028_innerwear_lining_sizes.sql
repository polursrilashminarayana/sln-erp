-- Size sets for innerwear (50 to 110, in steps of 5) and blouse lining / blouse bits (80 cm and 1 m).
insert into public.size_set (name, sizes) values
  ('Innerwear 50–110', array['50','55','60','65','70','75','80','85','90','95','100','105','110']),
  ('Blouse lining 80cm / 1m', array['80CM','1M'])
on conflict (name) do nothing;
