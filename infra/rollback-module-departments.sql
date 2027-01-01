-- Rolls back migration 202701020001_module_departments.sql: every module can be given in every
-- department again. It changes no access and no record. The newer frontend also works without the
-- list. Never drop the public functions instead: a new function can get default execute rights,
-- while create or replace keeps the current ones.
-- grant-module-access.sql reads the removed column; use its version from before this migration.
begin;
-- The functions as they were in 202611040007 and 202701010002.
create or replace function public.workstel_admin_list_users()
returns jsonb language plpgsql security definer set search_path='' as $$
declare users jsonb; departments jsonb; modules jsonb;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,action,outcome) values(auth.uid(),'platform.user.list','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',u.id,'email',u.email,'createdAt',u.created_at,'lastSignInAt',u.last_sign_in_at,
   'blocked',coalesce(u.banned_until>now(),false),
   'developer',exists(select 1 from workstel_private.platform_admins a where a.user_id=u.id),
   'mustChangePassword',coalesce((select f.must_change_password from workstel_private.user_flags f where f.user_id=u.id),false),
   'memberships',coalesce((select jsonb_agg(jsonb_build_object('departmentId',s.department_id,'enabled',s.enabled,'canRead',s.can_read,'canWrite',s.can_write,'canArchive',s.can_archive,'canAudit',s.can_audit)) from workstel_private.staff_access s where s.user_id=u.id),'[]'::jsonb),
   'moduleGrants',coalesce((select jsonb_agg(jsonb_build_object('moduleId',m.module_id,'departmentId',m.department_id,'level',case when not m.enabled or not m.can_read then 'none' when m.can_manage then 'manage' when m.can_write then 'write' else 'read' end)) from workstel_private.module_access m where m.user_id=u.id),'[]'::jsonb)
  ) order by lower(u.email)),'[]'::jsonb)
 into users from (select * from auth.users order by lower(email) limit 500) u;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'hotelId',d.hotel_id,'hotelName',h.name,'code',d.code,'name',d.name) order by h.name,d.name),'[]'::jsonb)
 into departments from public.workstel_departments d join public.workstel_hotels h on h.id=d.hotel_id;
 select coalesce(jsonb_agg(i.module_id order by i.module_id),'[]'::jsonb) into modules from workstel_private.installed_modules i;
 -- Reading staff identities is sensitive, so successful reads are audited too.
 insert into workstel_private.audit_events(actor_id,action,outcome) values(auth.uid(),'platform.user.list','success');
 return jsonb_build_object('data',users,'meta',jsonb_build_object('departments',departments,'modules',modules));
end$$;

create or replace function public.workstel_admin_set_module_level(p_user_id uuid,p_department_id uuid,p_module_id text,p_level text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare department public.workstel_departments;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,department_id,resource_id,action,outcome) values(auth.uid(),p_department_id,p_user_id,'platform.user.module-level','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_level is null or p_level not in ('none','read','write','manage') then return jsonb_build_object('error','INVALID_INPUT');end if;
 select * into department from public.workstel_departments where id=p_department_id;
 if not found or not exists(select 1 from auth.users where id=p_user_id)
  or not exists(select 1 from workstel_private.installed_modules where module_id=p_module_id) then return jsonb_build_object('error','NOT_FOUND');end if;
 if p_level='none' then
  delete from workstel_private.module_access where user_id=p_user_id and department_id=p_department_id and hotel_id=department.hotel_id and module_id=p_module_id;
 else
  insert into workstel_private.module_access(user_id,hotel_id,department_id,module_id,can_read,can_write,can_manage)
  values(p_user_id,department.hotel_id,department.id,p_module_id,true,p_level in ('write','manage'),p_level='manage')
  on conflict (user_id,hotel_id,department_id,module_id) do update set can_read=true,can_write=excluded.can_write,can_manage=excluded.can_manage,enabled=true
  where (workstel_private.module_access.can_read,workstel_private.module_access.can_write,workstel_private.module_access.can_manage,workstel_private.module_access.enabled)
   is distinct from (true,excluded.can_write,excluded.can_manage,true);
 end if;
 return jsonb_build_object('data',jsonb_build_object('userId',p_user_id,'level',p_level));
end$$;

alter table workstel_private.installed_modules drop column department_codes;
delete from workstel_private.schema_migrations where version='202701020001';
notify pgrst,'reload schema';
commit;
