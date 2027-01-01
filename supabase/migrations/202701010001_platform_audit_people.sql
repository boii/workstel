begin;
-- The platform audit log names people and shows every access change (docs/decisions/approved.md,
-- "Audit log names people and shows access changes").
--
-- 1. Access changes are recorded by triggers as staff.access.* and staff.module-access.*. They are
--    platform-owned (SEC-15), but the reader listed platform.* only, so a developer never saw them.
-- 2. Each event carries the current name and email of the actor and of the affected user. Developers
--    already read both through workstel_admin_list_users. In these namespaces a resource_id is a
--    user ID or empty; on a denied attempt it is whatever ID the caller sent, so it may match nobody.
--    Session, Vault and other module events stay out.
-- Roll back with infra/rollback-platform-audit-people.sql.
create or replace function public.workstel_admin_list_audit(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,action,outcome) values(auth.uid(),'platform.audit.read','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_limit is null or p_limit<1 or p_limit>100 then return jsonb_build_object('error','INVALID_INPUT');end if;
 select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.occurred_at desc,row_data.id desc),'[]'::jsonb) into result from (
  select e.id,e.actor_id,e.actor_database_role,e.hotel_id,e.department_id,e.resource_id,e.action,e.outcome,e.occurred_at,e.correlation_id,
   h.name as hotel_name,d.name as department_name,
   nullif(workstel_private.staff_display_name(e.actor_id),'') as actor_name,a.email as actor_email,
   nullif(workstel_private.staff_display_name(e.resource_id),'') as target_name,t.email as target_email
  from workstel_private.audit_events e
  left join public.workstel_hotels h on h.id=e.hotel_id
  left join public.workstel_departments d on d.id=e.department_id
  left join auth.users a on a.id=e.actor_id
  left join auth.users t on t.id=e.resource_id
  where e.action like 'platform.%' or e.action like 'staff.access.%' or e.action like 'staff.module-access.%'
  order by e.occurred_at desc,e.id desc limit p_limit
 ) row_data;
 -- Audit readers record their own access.
 insert into workstel_private.audit_events(actor_id,action,outcome) values(auth.uid(),'platform.audit.read','success');
 return jsonb_build_object('data',result);
end$$;

-- The workstel-users function reports a user's own password change as 'change-password'. The list
-- here said 'password-change', so that event was dropped without an error.
create or replace function public.workstel_user_admin_record(p_actor uuid,p_target uuid,p_action text,p_outcome text)
returns void language sql security definer set search_path='' as $$
 insert into workstel_private.audit_events(actor_id,resource_id,action,outcome)
 select p_actor,p_target,'platform.user.'||p_action,p_outcome
 where p_action in ('create','reset-password','block','unblock','change-password') and p_outcome in ('success','denied') $$;

insert into workstel_private.schema_migrations(version) values ('202701010001') on conflict do nothing;
notify pgrst,'reload schema';
commit;
