begin;
-- Saves one person's role and modules in a department in one call: everything or nothing (SEC-22,
-- SEC-23; see docs/decisions/approved.md, "Fewer steps to give access"). Users called one function
-- per module before, so a lost connection could leave part of the access behind.
--
-- p_input holds the five membership flags; p_levels is {module: level} and leaves out the modules
-- that do not change. Both existing functions do the work, so their checks and audit events apply
-- here too.
-- Roll back with infra/rollback-department-access.sql.
create function public.workstel_admin_set_department_access(p_user_id uuid,p_department_id uuid,p_input jsonb,p_levels jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare change record; result jsonb;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,department_id,resource_id,action,outcome) values(auth.uid(),p_department_id,p_user_id,'platform.user.membership','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_levels is null or jsonb_typeof(p_levels)<>'object' then return jsonb_build_object('error','INVALID_INPUT');end if;
 -- This block is a savepoint: raising inside it undoes every change before it. The result with
 -- the first error survives, because variables are not rolled back.
 begin
  for change in select l.key as module_id,l.value as level from jsonb_each_text(p_levels) l order by l.key loop
   result:=public.workstel_admin_set_module_level(p_user_id,p_department_id,change.module_id,change.level);
   if result ? 'error' then raise exception 'refused' using errcode='WS001';end if;
  end loop;
  result:=public.workstel_admin_set_membership(p_user_id,p_department_id,p_input);
  if result ? 'error' then raise exception 'refused' using errcode='WS001';end if;
 exception when sqlstate 'WS001' then return result;
 end;
 return result;
end$$;
revoke all on function public.workstel_admin_set_department_access(uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.workstel_admin_set_department_access(uuid,uuid,jsonb,jsonb) to authenticated;

insert into workstel_private.schema_migrations(version) values ('202701020002') on conflict do nothing;
notify pgrst,'reload schema';
commit;
