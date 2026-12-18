-- Nobody signed-out may call any function; trigger-only functions are not callable at all.
revoke execute on function public.my_role(), public.is_owner(), public.is_active_user(),
  public.is_date_locked(date), public.export_backup(), public.next_doc_number(uuid, text),
  public.handle_new_user(), public.keep_one_owner(), public.write_audit(), public.touch_updated_at()
  from public, anon;
revoke execute on function public.handle_new_user(), public.keep_one_owner(), public.write_audit(),
  public.touch_updated_at() from authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
