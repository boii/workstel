begin;
-- Which departments use a module (MOD-33; see docs/decisions/approved.md, "Departments that use a
-- module"). Until now every module could be given in every department.
--
-- This decides only what can be newly given. Access and records that already exist outside the
-- list stay as they are and keep working.
-- Roll back with infra/rollback-module-departments.sql.

alter table workstel_private.installed_modules
 add column department_codes text[] check(cardinality(department_codes)>0);
comment on column workstel_private.installed_modules.department_codes is
 'Codes of the departments that use the module, for every hotel; null means every department.';

update workstel_private.installed_modules m set department_codes=used.codes
from (values
 ('ac-care',array['engineering']),
 ('room-turnaround',array['housekeeping']),
 ('sales-crm',array['sales']),
 ('vehicle',array['front-office','engineering'])
) as used(module_id,codes)
where m.module_id=used.module_id;

-- The earlier function with moduleDepartments added: {module: [department codes]}, only for modules
-- that not every department uses.
create or replace function public.workstel_admin_list_users()
returns jsonb language plpgsql security definer set search_path='' as $$
declare users jsonb; departments jsonb; modules jsonb; module_departments jsonb;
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
 select coalesce(jsonb_agg(i.module_id order by i.module_id),'[]'::jsonb),
  coalesce(jsonb_object_agg(i.module_id,to_jsonb(i.department_codes)) filter(where i.department_codes is not null),'{}'::jsonb)
 into modules,module_departments from workstel_private.installed_modules i;
 -- Reading staff identities is sensitive, so successful reads are audited too.
 insert into workstel_private.audit_events(actor_id,action,outcome) values(auth.uid(),'platform.user.list','success');
 return jsonb_build_object('data',users,'meta',jsonb_build_object('departments',departments,'modules',modules,'moduleDepartments',module_departments));
end$$;

-- The earlier function with one check added: a module is newly given only in a department that uses
-- it. A level that someone already has elsewhere can still be changed or removed.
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
 if p_level<>'none'
  and exists(select 1 from workstel_private.installed_modules i where i.module_id=p_module_id and department.code<>all(i.department_codes))
  and not exists(select 1 from workstel_private.module_access m where m.user_id=p_user_id and m.hotel_id=department.hotel_id and m.department_id=department.id and m.module_id=p_module_id and m.enabled and m.can_read)
  then return jsonb_build_object('error','MODULE_NOT_IN_DEPARTMENT');end if;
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

insert into workstel_private.schema_migrations(version) values ('202701020001') on conflict do nothing;
notify pgrst,'reload schema';
commit;
