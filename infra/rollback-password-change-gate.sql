-- Rolls back migration 202612050001_password_change_gate.sql.
-- Roll back 202612050002 first: its offer functions call password_change_pending.
-- Temporary passwords then close only the Vue shell again, as before 5 December 2026: anyone
-- holding one can use the account's grants through the API, and tokens issued before a password
-- change work again until they expire. The flags in user_flags are kept; the change times are not.
-- Restores the helper definitions from 202611040006, 202611010001, 202611040008, 202611100002
-- and 202611050002, removes the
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
-- 202611100002 and 202611050002.
create or replace function workstel_private.casual_attendance_module_on()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from workstel_private.installed_modules where module_id='casual-attendance' and enabled) $$;
create or replace function public.workstel_profile_save(p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 old_row workstel_private.user_profiles;
 new_row workstel_private.user_profiles;
 key text;
 item jsonb;
 clean text;
begin
 if auth.uid() is null then return jsonb_build_object('error','ACCESS_DENIED');end if;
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
revoke all on function workstel_private.account_allowed_for(uuid,uuid,text) from public,anon,authenticated,service_role;
do $$ begin
 if exists(select 1 from pg_roles where rolname='authenticator') then
  alter role authenticator reset pgrst.db_pre_request;
 end if;
end $$;
drop function public.workstel_pre_request();
create or replace function public.workstel_user_admin_flag(p_user_id uuid,p_must_change boolean)
returns void language sql security definer set search_path='' as $$
 insert into workstel_private.user_flags(user_id,must_change_password) values(p_user_id,p_must_change)
 on conflict (user_id) do update set must_change_password=excluded.must_change_password,updated_at=clock_timestamp() $$;
drop function workstel_private.session_replaced();
alter table workstel_private.user_flags drop column password_changed_at;
drop function workstel_private.password_change_pending(uuid);
delete from workstel_private.schema_migrations where version='202612050001';
notify pgrst,'reload schema';
notify pgrst,'reload config';
commit;
