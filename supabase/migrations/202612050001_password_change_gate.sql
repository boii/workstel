begin;
-- A temporary password must be replaced before the account can use any of its grants.
-- Until now user_flags.must_change_password (202611040007) only closed the Vue shell; the server
-- kept honouring the old grants. Two layers enforce it here:
--  1. the shared permission helpers deny while the change is pending, which also covers the
--     service-role Vault path (vault_secret_prepare checks the actor through account_allowed_for);
--  2. a PostgREST pre-request check refuses every other user-token request except the few the
--     sign-in shell needs to show the change-password screen.
-- Changing the password through the workstel-users function clears the flag and restores access.
-- Auth revokes every session when the password changes, but access tokens it already issued stay
-- valid until they expire. The change time is recorded, and any token issued before it counts as
-- replaced: it gets nothing, so a token from the temporary-password session cannot come back.

alter table workstel_private.user_flags add column password_changed_at timestamptz;

-- Same as 202611040007, and clearing the flag (a password change) records when it happened.
create or replace function public.workstel_user_admin_flag(p_user_id uuid,p_must_change boolean)
returns void language sql security definer set search_path='' as $$
 insert into workstel_private.user_flags(user_id,must_change_password,password_changed_at)
 values(p_user_id,p_must_change,case when not p_must_change then clock_timestamp() end)
 on conflict (user_id) do update set must_change_password=excluded.must_change_password,
  password_changed_at=case when excluded.must_change_password then workstel_private.user_flags.password_changed_at else clock_timestamp() end,
  updated_at=clock_timestamp() $$;

-- True when the request's access token was issued before the caller's last password change.
-- PostgREST sets request.jwt.claims; a token without iat counts as old.
create function workstel_private.session_replaced()
returns boolean language sql stable security definer set search_path=''
as $$ select coalesce((select f.password_changed_at is not null
  and coalesce((nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iat')::numeric,0)<extract(epoch from f.password_changed_at)
 from workstel_private.user_flags f where f.user_id=auth.uid()),false) $$;
revoke all on function workstel_private.session_replaced() from public,anon,authenticated;

-- A pending change, or for the caller, a token from before the last change.
create function workstel_private.password_change_pending(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select (p_user=auth.uid() and workstel_private.session_replaced())
 or coalesce((select f.must_change_password from workstel_private.user_flags f where f.user_id=p_user),false) $$;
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

-- Same as 202611100002 plus the pending-password check. Every self check-in RPC
-- (casual_attendance_self_status, _redeem_link_code and _self_mark) starts with this check, so a
-- casual worker with a temporary password only learns ACCESS_DENIED until it is replaced.
create or replace function workstel_private.casual_attendance_module_on()
returns boolean language sql stable security definer set search_path='' as $$
 select not workstel_private.password_change_pending(auth.uid())
 and exists(select 1 from workstel_private.installed_modules where module_id='casual-attendance' and enabled) $$;

-- Same as 202611050002 plus the pending-password check.
create or replace function public.workstel_profile_save(p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 old_row workstel_private.user_profiles;
 new_row workstel_private.user_profiles;
 key text;
 item jsonb;
 clean text;
begin
 if auth.uid() is null or workstel_private.password_change_pending(auth.uid()) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_input is null or jsonb_typeof(p_input)<>'object' or p_input='{}'::jsonb then
  return jsonb_build_object('error','INVALID_INPUT');
 end if;
 select * into old_row from workstel_private.user_profiles where user_id=auth.uid();
 if found then new_row:=old_row;
 else new_row:=row(auth.uid(),null,null,null,null,clock_timestamp())::workstel_private.user_profiles;
 end if;
 for key,item in select * from jsonb_each(p_input) loop
  if jsonb_typeof(item) not in ('string','null') then return jsonb_build_object('error','INVALID_INPUT');end if;
  clean:=nullif(btrim(item #>> '{}'),'');
  if clean ~ '[[:cntrl:]]' then return jsonb_build_object('error','INVALID_INPUT');end if;
  case key
   when 'displayName' then
    if char_length(clean)>80 then return jsonb_build_object('error','INVALID_INPUT');end if;
    new_row.display_name:=clean;
   when 'jobTitle' then
    if char_length(clean)>80 then return jsonb_build_object('error','INVALID_INPUT');end if;
    new_row.job_title:=clean;
   when 'extension' then
    if clean !~ '^[0-9+()# -]{1,20}$' then return jsonb_build_object('error','INVALID_INPUT');end if;
    new_row.extension:=clean;
   when 'locale' then
    if clean not in ('en','id') then return jsonb_build_object('error','INVALID_INPUT');end if;
    new_row.locale:=clean;
   else return jsonb_build_object('error','INVALID_INPUT');
  end case;
 end loop;
 insert into workstel_private.user_profiles(user_id,display_name,job_title,extension,locale,updated_at)
 values(auth.uid(),new_row.display_name,new_row.job_title,new_row.extension,new_row.locale,clock_timestamp())
 on conflict(user_id) do update set display_name=excluded.display_name,job_title=excluded.job_title,
  extension=excluded.extension,locale=excluded.locale,updated_at=excluded.updated_at;
 -- Language is a preference; identity fields are audited, without their values.
 if (old_row.display_name,old_row.job_title,old_row.extension)
    is distinct from (new_row.display_name,new_row.job_title,new_row.extension) then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome)
  values(auth.uid(),auth.uid(),'platform.profile.update','success');
 end if;
 return jsonb_build_object('data',workstel_private.profile_json(new_row));
end$$;

-- PostgREST calls this before every request, after switching to the request's role. A signed-in
-- user with a pending password change may only load their own session, grants and profile; the
-- password itself changes through the workstel-users function, outside PostgREST. Unknown paths fail closed. Service-role and
-- anonymous requests have no user and pass through.
create function public.workstel_pre_request()
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then return;end if;
 -- A token from before the last password change gets nothing; the user signs in again.
 if workstel_private.session_replaced() then
  raise exception using errcode='42501',message='SESSION_REPLACED',hint='Sign in again with the new password.';
 end if;
 if not workstel_private.password_change_pending(auth.uid()) then return;end if;
 if coalesce(current_setting('request.path',true),'') in (
  '/rpc/workstel_session','/rpc/workstel_module_access','/rpc/workstel_profile_get'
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
