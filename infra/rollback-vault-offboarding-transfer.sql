-- Rolls back migration 202612050002_vault_offboarding_transfer.sql.
-- Restores the 202611040008 developer transfer: it again moves an active owner's accounts at
-- once, without the recipient's consent, to any user with edit access in the department,
-- including the developer. Deploy a frontend without transfer offers first. Transfers already
-- accepted are not reversed; open offers are kept in
-- workstel_private.vault_transfer_offers_backup until that table is dropped by hand.
begin;
create table workstel_private.vault_transfer_offers_backup as select *,clock_timestamp() as backed_up_at from workstel_private.vault_transfer_offers;
alter table workstel_private.vault_transfer_offers_backup enable row level security;
revoke all on workstel_private.vault_transfer_offers_backup from public,anon,authenticated;
drop function public.vault_admin_offer_transfer(uuid,uuid);
drop function public.vault_admin_cancel_offer(uuid);
drop function public.vault_transfer_offers();
drop function public.vault_transfer_offer_decide(uuid,boolean);
drop function workstel_private.vault_offer_refusal(uuid,uuid,uuid);
drop table workstel_private.vault_transfer_offers;
create or replace function public.vault_admin_owned_accounts(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome) values(auth.uid(),p_user_id,'vault.ownership.list','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'status',v.status,'departmentName',d.name) order by lower(v.name)),'[]'::jsonb) into result
 from public.vault_accounts v join public.workstel_departments d on d.id=v.department_id and d.hotel_id=v.hotel_id where v.owner_id=p_user_id;
 insert into workstel_private.audit_events(actor_id,action,outcome,target_user_id) values(auth.uid(),'vault.ownership.list','success',p_user_id);
 return jsonb_build_object('data',result);
end$$;
create function public.vault_admin_transfer_accounts(p_from uuid,p_to uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.vault_accounts; moved integer:=0; skipped jsonb:='[]'::jsonb; department_name text;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.transfer','denied',p_to);
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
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
revoke all on function public.vault_admin_transfer_accounts(uuid,uuid) from public,anon;
grant execute on function public.vault_admin_transfer_accounts(uuid,uuid) to authenticated;
delete from workstel_private.schema_migrations where version='202612050002';
notify pgrst,'reload schema';
commit;
