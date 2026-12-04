begin;
-- A temporary password must be replaced before the account can use any of its grants.
-- Until now user_flags.must_change_password (202611040007) only closed the Vue shell; the server
-- kept honouring the old grants. Two layers enforce it here:
--  1. the shared permission helpers deny while the change is pending, which also covers the
--     service-role Vault path (vault_secret_prepare checks the actor through account_allowed_for);
--  2. a PostgREST pre-request check refuses every other user-token request except the few the
--     sign-in shell needs to show the change-password screen.
-- Changing the password through the workstel-users function clears the flag and restores access.

create function workstel_private.password_change_pending(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select coalesce((select f.must_change_password from workstel_private.user_flags f where f.user_id=p_user),false) $$;
revoke all on function workstel_private.password_change_pending(uuid) from public,anon,authenticated;

-- Same as 202611040006 plus the pending-password check.
create or replace function workstel_private.module_allowed(p_module text,p_hotel uuid,p_department uuid,p_permission text)
returns boolean language sql stable security definer set search_path=''
as $$ select not workstel_private.password_change_pending(auth.uid()) and exists(select 1 from workstel_private.module_access m
 join workstel_private.staff_access s on s.user_id=m.user_id and s.hotel_id=m.hotel_id and s.department_id=m.department_id and s.enabled
 join workstel_private.installed_modules i on i.module_id=m.module_id and i.enabled
 where m.user_id=auth.uid() and m.enabled and m.module_id=p_module and m.hotel_id=p_hotel and m.department_id=p_department
 and case p_permission when 'read' then m.can_read when 'write' then m.can_write when 'manage' then m.can_manage else false end) $$;

-- Same as 202611040006 plus the pending-password check. The workstel-users function reads this
-- through workstel_module_access, so user administration is closed as well.
create or replace function workstel_private.is_platform_admin()
returns boolean language sql stable security definer set search_path=''
as $$ select not workstel_private.password_change_pending(auth.uid())
 and exists(select 1 from workstel_private.platform_admins a where a.user_id=auth.uid()) $$;

-- Same as 202611010001 plus the pending-password check (Vault department permissions).
create or replace function workstel_private.allowed(p_hotel uuid,p_department uuid,p_permission text)
returns boolean language sql stable security definer set search_path=''
as $$ select not workstel_private.password_change_pending(auth.uid()) and exists(select 1 from workstel_private.staff_access a
 where a.user_id=auth.uid() and a.enabled and a.hotel_id=p_hotel and a.department_id=p_department
 and case p_permission when 'read' then a.can_read when 'write' then a.can_write when 'archive' then a.can_archive when 'audit' then a.can_audit else false end) $$;

-- Same as 202611040008 plus the pending-password check for the acting user. account_allowed and
-- the service-role secret functions both decide through this function.
create or replace function workstel_private.account_allowed_for(p_actor uuid,p_account uuid,p_permission text)
returns boolean language sql stable security definer set search_path='' as $$
 select not workstel_private.password_change_pending(p_actor) and exists(select 1 from public.vault_accounts v where v.id=p_account and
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

-- PostgREST calls this before every request, after switching to the request's role. A signed-in
-- user with a pending password change may only load their own session, grants and profile, and
-- learn whether they are a linked casual worker; the password itself changes through the
-- workstel-users function, outside PostgREST. Unknown paths fail closed. Service-role and
-- anonymous requests have no user and pass through.
create function public.workstel_pre_request()
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not workstel_private.password_change_pending(auth.uid()) then return;end if;
 if coalesce(current_setting('request.path',true),'') in (
  '/rpc/workstel_session','/rpc/workstel_module_access','/rpc/workstel_profile_get','/rpc/casual_attendance_self_status'
 ) then return;end if;
 raise exception using errcode='42501',message='PASSWORD_CHANGE_REQUIRED',
  hint='Replace the temporary password before using Workstel.';
end$$;
revoke all on function public.workstel_pre_request() from public;
grant execute on function public.workstel_pre_request() to anon,authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='service_role') then
  grant execute on function public.workstel_pre_request() to service_role;
 end if;
end $$;

-- Register the check with PostgREST. Another pre-request function is never replaced silently:
-- the migration stops so an operator can combine both first.
do $$
declare existing text;
begin
 if not exists(select 1 from pg_roles where rolname='authenticator') then return;end if;
 select substr(c,length('pgrst.db_pre_request=')+1) into existing
 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole, unnest(s.setconfig) c
 where r.rolname='authenticator' and c like 'pgrst.db_pre_request=%' limit 1;
 if existing is not null and existing<>'public.workstel_pre_request' then
  raise exception 'authenticator already uses pgrst.db_pre_request=%; combine it with public.workstel_pre_request before applying',existing;
 end if;
 alter role authenticator set pgrst.db_pre_request to 'public.workstel_pre_request';
end $$;

insert into workstel_private.schema_migrations(version) values ('202612050001') on conflict do nothing;
notify pgrst,'reload schema';
notify pgrst,'reload config';
commit;
