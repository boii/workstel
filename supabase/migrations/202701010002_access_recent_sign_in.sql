begin;
-- Giving access and moving or sharing Vault accounts needs a recent sign-in (SEC-23; see
-- docs/decisions/approved.md, "Recent sign-in before access changes").
--
-- Each function below is the earlier one with one added line, right after its access check, so
-- someone without the right still gets ACCESS_DENIED and an audit event. Taking a Vault share away
-- needs no recent sign-in.
-- Roll back with infra/rollback-access-recent-sign-in.sql.

-- True when the caller's session token holds a password or Google sign-in from the last 10 minutes.
-- The same rule as requireRecentSignIn in backend/users/handler.ts. Renewing a session keeps the time
-- of its sign-in. A token without that time counts as an old sign-in.
create function workstel_private.signed_in_recently()
returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from jsonb_array_elements(case when jsonb_typeof(c.claims->'amr')='array' then c.claims->'amr' else '[]'::jsonb end) m
  where m->>'method' in ('password','oauth')
   and case when jsonb_typeof(m->'timestamp')='number' then (m->>'timestamp')::numeric between extract(epoch from now())-600 and extract(epoch from now())+30 else false end)
 from (select nullif(current_setting('request.jwt.claims',true),'')::jsonb as claims) c $$;
revoke all on function workstel_private.signed_in_recently() from public,anon,authenticated,service_role;

create or replace function public.workstel_admin_set_membership(p_user_id uuid,p_department_id uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare department public.workstel_departments;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,department_id,resource_id,action,outcome) values(auth.uid(),p_department_id,p_user_id,'platform.user.membership','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 select * into department from public.workstel_departments where id=p_department_id;
 if not found or not exists(select 1 from auth.users where id=p_user_id) then return jsonb_build_object('error','NOT_FOUND');end if;
 if p_input is null or jsonb_typeof(p_input)<>'object'
  or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('enabled','canRead','canWrite','canArchive','canAudit'))
  or exists(select 1 from jsonb_each(p_input) e where jsonb_typeof(e.value)<>'boolean')
  or (select count(*) from jsonb_object_keys(p_input))<>5
  then return jsonb_build_object('error','INVALID_INPUT');end if;
 insert into workstel_private.staff_access(user_id,hotel_id,department_id,can_read,can_write,can_archive,can_audit,enabled)
 values(p_user_id,department.hotel_id,department.id,(p_input->>'canRead')::boolean,(p_input->>'canWrite')::boolean,(p_input->>'canArchive')::boolean,(p_input->>'canAudit')::boolean,(p_input->>'enabled')::boolean)
 on conflict (user_id,hotel_id,department_id) do update set can_read=excluded.can_read,can_write=excluded.can_write,can_archive=excluded.can_archive,can_audit=excluded.can_audit,enabled=excluded.enabled
 where (workstel_private.staff_access.can_read,workstel_private.staff_access.can_write,workstel_private.staff_access.can_archive,workstel_private.staff_access.can_audit,workstel_private.staff_access.enabled)
  is distinct from (excluded.can_read,excluded.can_write,excluded.can_archive,excluded.can_audit,excluded.enabled);
 return jsonb_build_object('data',jsonb_build_object('userId',p_user_id,'departmentId',p_department_id));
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

create or replace function public.workstel_admin_set_developer(p_user_id uuid,p_developer boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome) values(auth.uid(),p_user_id,'platform.user.developer','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_developer is null or not exists(select 1 from auth.users where id=p_user_id) then return jsonb_build_object('error','NOT_FOUND');end if;
 -- A developer cannot remove their own role, so the platform always keeps someone in charge.
 if not p_developer and p_user_id=auth.uid() then return jsonb_build_object('error','SELF_LOCKOUT');end if;
 if p_developer then insert into workstel_private.platform_admins(user_id) values(p_user_id) on conflict do nothing;
 else delete from workstel_private.platform_admins where user_id=p_user_id;end if;
 return jsonb_build_object('data',jsonb_build_object('userId',p_user_id,'developer',p_developer));
end$$;

create or replace function public.vault_admin_transfer_accounts(p_from uuid,p_to uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.vault_accounts; moved integer:=0; skipped jsonb:='[]'::jsonb; department_name text;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.transfer','denied',p_to);
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_from is null or p_to is null or p_from=p_to or not exists(select 1 from auth.users where id=p_to) then return jsonb_build_object('error','INVALID_INPUT');end if;
 for account in select * from public.vault_accounts where owner_id=p_from order by id for update loop
  if workstel_private.vault_can_own(p_to,account) then
   perform workstel_private.vault_move_owner(auth.uid(),account,p_to,false);
   moved:=moved+1;
  else
   select d.name into department_name from public.workstel_departments d where d.id=account.department_id;
   skipped:=skipped||jsonb_build_object('id',account.id,'name',account.name,'departmentName',department_name);
  end if;
 end loop;
 return jsonb_build_object('data',jsonb_build_object('transferred',moved,'skipped',skipped));
end$$;

create or replace function public.vault_transfer_owner(p_hotel_id uuid,p_account_id uuid,p_email text,p_expected_version integer,p_keep_reader boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.vault_accounts; recipient uuid;
begin
 select * into account from public.vault_accounts where id=p_account_id and hotel_id=p_hotel_id for update;
 if not found or account.owner_id<>auth.uid() or not workstel_private.account_allowed(p_account_id,'write') then
  insert into workstel_private.audit_events(actor_id,hotel_id,resource_id,action,outcome) values(auth.uid(),p_hotel_id,p_account_id,'vault.ownership.transfer','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_email is null or length(trim(p_email)) not between 3 and 254 or p_keep_reader is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_expected_version is null or account.version<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 select u.id into recipient from auth.users u where lower(u.email)=lower(trim(p_email));
 if recipient is null or recipient=auth.uid() or not workstel_private.vault_can_own(recipient,account) then
  insert into workstel_private.audit_events(actor_id,hotel_id,department_id,resource_id,action,outcome) values(auth.uid(),p_hotel_id,account.department_id,p_account_id,'vault.ownership.transfer','denied');
  return jsonb_build_object('error','RECIPIENT_UNAVAILABLE');
 end if;
 perform workstel_private.vault_move_owner(auth.uid(),account,recipient,p_keep_reader);
 return jsonb_build_object('data',jsonb_build_object('version',account.version+1));
end$$;

create or replace function public.vault_set_department_share(p_hotel_id uuid,p_account_id uuid,p_department_id uuid,p_expected_version integer,p_action text default 'grant')
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.vault_accounts;
begin
 select * into account from public.vault_accounts where id=p_account_id and hotel_id=p_hotel_id for update;
 if not found or account.owner_id<>auth.uid() or not workstel_private.account_allowed(p_account_id,'write') then
  insert into workstel_private.audit_events(actor_id,hotel_id,resource_id,action,outcome) values(auth.uid(),p_hotel_id,p_account_id,'vault.share.department','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_action is distinct from 'revoke' and not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_action is null or p_action not in ('grant','revoke')
  or not exists(select 1 from public.workstel_departments d where d.id=p_department_id and d.hotel_id=p_hotel_id) then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_expected_version is null or account.version<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 if p_action='grant' then
  insert into workstel_private.vault_department_shares(account_id,department_id,granted_by) values(p_account_id,p_department_id,auth.uid()) on conflict do nothing;
 else
  delete from workstel_private.vault_department_shares where account_id=p_account_id and department_id=p_department_id;
 end if;
 update public.vault_accounts set version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid() where id=p_account_id;
 insert into workstel_private.audit_events(actor_id,hotel_id,department_id,resource_id,action,outcome)
 values(auth.uid(),p_hotel_id,p_department_id,p_account_id,'vault.share.department.'||p_action,'success');
 return jsonb_build_object('data',jsonb_build_object('version',account.version+1));
end$$;

create or replace function public.vault_set_share(p_hotel_id uuid,p_account_id uuid,p_email text,p_expected_version integer,p_action text default 'grant')
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.vault_accounts; recipient uuid;
begin
 select * into account from public.vault_accounts where id=p_account_id and hotel_id=p_hotel_id for update;
 if not found or account.owner_id<>auth.uid() or not workstel_private.account_allowed(p_account_id,'write') then
  insert into workstel_private.audit_events(actor_id,hotel_id,resource_id,action,outcome) values(auth.uid(),p_hotel_id,p_account_id,'vault.share','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_action is distinct from 'revoke' and not workstel_private.signed_in_recently() then return jsonb_build_object('error','REAUTH_REQUIRED');end if;
 if p_action is null or p_action not in ('grant','revoke') or p_email is null or length(trim(p_email)) not between 3 and 254 then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_expected_version is null or account.version<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 select u.id into recipient from auth.users u where lower(u.email)=lower(trim(p_email))
 and (p_action='revoke' or exists(select 1 from workstel_private.staff_access a where a.user_id=u.id and a.hotel_id=p_hotel_id and a.enabled and a.can_read));
 if recipient is null or recipient=auth.uid() then
  insert into workstel_private.audit_events(actor_id,hotel_id,department_id,resource_id,action,outcome) values(auth.uid(),p_hotel_id,account.department_id,p_account_id,'vault.share','denied');
  return jsonb_build_object('error','RECIPIENT_UNAVAILABLE');
 end if;
 if p_action='grant' then
  if not exists(select 1 from workstel_private.vault_shares where account_id=p_account_id and recipient_id=recipient) and (select count(*) from workstel_private.vault_shares where account_id=p_account_id)>=50 then return jsonb_build_object('error','INVALID_INPUT');end if;
  insert into workstel_private.vault_shares(account_id,recipient_id,granted_by) values(p_account_id,recipient,auth.uid()) on conflict do nothing;
 else
  delete from workstel_private.vault_shares where account_id=p_account_id and recipient_id=recipient;
 end if;
 update public.vault_accounts set version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid() where id=p_account_id;
 insert into workstel_private.audit_events(actor_id,hotel_id,department_id,resource_id,action,outcome,target_user_id)
 values(auth.uid(),p_hotel_id,account.department_id,p_account_id,'vault.share.'||p_action,'success',recipient);
 return jsonb_build_object('data',jsonb_build_object('version',account.version+1));
end$$;

insert into workstel_private.schema_migrations(version) values ('202701010002') on conflict do nothing;
notify pgrst,'reload schema';
commit;
