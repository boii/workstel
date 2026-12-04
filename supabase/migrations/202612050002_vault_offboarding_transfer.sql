begin;
-- Developer Vault transfers are for offboarding only. 202611040008 let a developer move the
-- accounts of any user, still active or not, to any user with edit access in the department,
-- including the developer, who then owned and could read formerly private accounts.
-- Now the source must already be blocked (the leaver), the recipient must be another person
-- who is not blocked, and every refusal is audited with both users.
create or replace function public.vault_admin_transfer_accounts(p_from uuid,p_to uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.vault_accounts; moved integer:=0; skipped jsonb:='[]'::jsonb; department_name text; refusal text;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.transfer','denied',p_to);
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_from is null or p_to is null or p_from=p_to or not exists(select 1 from auth.users where id=p_to) then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_to=auth.uid() then refusal:='SELF_ACTION';
 elsif not exists(select 1 from auth.users u where u.id=p_from and u.banned_until>now()) then refusal:='SOURCE_ACTIVE';
 elsif exists(select 1 from auth.users u where u.id=p_to and u.banned_until>now()) then refusal:='RECIPIENT_UNAVAILABLE';
 end if;
 if refusal is not null then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.transfer','denied',p_to);
  return jsonb_build_object('error',refusal);
 end if;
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

insert into workstel_private.schema_migrations(version) values ('202612050002') on conflict do nothing;
notify pgrst,'reload schema';
commit;
