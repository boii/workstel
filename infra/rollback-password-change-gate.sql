-- Rolls back migration 202612050001_password_change_gate.sql.
-- Temporary passwords then close only the Vue shell again, as before 5 December 2026: anyone
-- holding one can use the account's grants through the API. The flags in user_flags are kept.
-- Restores the helper definitions from 202611040006, 202611010001 and 202611040008, removes the
-- PostgREST pre-request check and asks PostgREST to reload its configuration.
begin;
create or replace function workstel_private.module_allowed(p_module text,p_hotel uuid,p_department uuid,p_permission text)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from workstel_private.module_access m
 join workstel_private.staff_access s on s.user_id=m.user_id and s.hotel_id=m.hotel_id and s.department_id=m.department_id and s.enabled
 join workstel_private.installed_modules i on i.module_id=m.module_id and i.enabled
 where m.user_id=auth.uid() and m.enabled and m.module_id=p_module and m.hotel_id=p_hotel and m.department_id=p_department
 and case p_permission when 'read' then m.can_read when 'write' then m.can_write when 'manage' then m.can_manage else false end) $$;
create or replace function workstel_private.is_platform_admin()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from workstel_private.platform_admins a where a.user_id=auth.uid()) $$;
create or replace function workstel_private.allowed(p_hotel uuid,p_department uuid,p_permission text)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from workstel_private.staff_access a
 where a.user_id=auth.uid() and a.enabled and a.hotel_id=p_hotel and a.department_id=p_department
 and case p_permission when 'read' then a.can_read when 'write' then a.can_write when 'archive' then a.can_archive when 'audit' then a.can_audit else false end) $$;
create or replace function workstel_private.account_allowed_for(p_actor uuid,p_account uuid,p_permission text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.vault_accounts v where v.id=p_account and
 case p_permission
 when 'read' then exists(select 1 from workstel_private.staff_access a where a.user_id=p_actor and a.enabled and a.can_read and a.hotel_id=v.hotel_id)
 and (v.owner_id=p_actor
  or exists(select 1 from workstel_private.vault_shares s where s.account_id=v.id and s.recipient_id=p_actor)
  or exists(select 1 from workstel_private.vault_department_shares ds
   join workstel_private.staff_access a on a.user_id=p_actor and a.enabled and a.can_read and a.hotel_id=v.hotel_id and a.department_id=ds.department_id
   where ds.account_id=v.id))
 when 'write' then v.owner_id=p_actor and exists(select 1 from workstel_private.staff_access a where a.user_id=p_actor and a.enabled and a.can_write and a.hotel_id=v.hotel_id and a.department_id=v.department_id)
 when 'archive' then v.owner_id=p_actor and exists(select 1 from workstel_private.staff_access a where a.user_id=p_actor and a.enabled and a.can_archive and a.hotel_id=v.hotel_id and a.department_id=v.department_id)
 else false end)
$$;
revoke all on function workstel_private.account_allowed_for(uuid,uuid,text) from public,anon,authenticated,service_role;
do $$ begin
 if exists(select 1 from pg_roles where rolname='authenticator') then
  alter role authenticator reset pgrst.db_pre_request;
 end if;
end $$;
drop function public.workstel_pre_request();
drop function workstel_private.password_change_pending(uuid);
delete from workstel_private.schema_migrations where version='202612050001';
notify pgrst,'reload schema';
notify pgrst,'reload config';
commit;
