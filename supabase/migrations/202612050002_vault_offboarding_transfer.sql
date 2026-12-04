begin;
-- Developer Vault transfers are for offboarding only and need the recipient's consent.
-- 202611040008 let a developer move every account of any user, still active or not, to anyone
-- with edit access in the department, including the developer, who then owned and could read
-- formerly private accounts. Blocking the leaver is not enough on its own, because the same
-- developer can block. Now a developer only offers a blocked leaver's accounts to another,
-- unblocked person; nothing moves until that person accepts the offer in their own Vault.
-- Offers expire after 7 days. Every offer, refusal, acceptance, decline and cancellation is
-- audited in the Vault namespace.

create table workstel_private.vault_transfer_offers(
 id uuid primary key default gen_random_uuid(),
 from_user uuid not null references auth.users(id),
 to_user uuid not null references auth.users(id),
 requested_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '7 days',
 status text not null default 'pending' check(status in ('pending','accepted','declined','cancelled')),
 decided_at timestamptz,
 check(from_user<>to_user),
 check(to_user<>requested_by)
);
alter table workstel_private.vault_transfer_offers enable row level security;
revoke all on workstel_private.vault_transfer_offers from public,anon,authenticated;
-- A leaver has at most one open offer; a new offer replaces it.
create unique index vault_transfer_offers_open_idx on workstel_private.vault_transfer_offers(from_user) where status='pending';
create index vault_transfer_offers_recipient_idx on workstel_private.vault_transfer_offers(to_user) where status='pending';

-- Why an offer from p_requester of p_from's accounts to p_to is refused, or null.
create function workstel_private.vault_offer_refusal(p_requester uuid,p_from uuid,p_to uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
 if p_to=p_requester then return 'SELF_ACTION';end if;
 if not exists(select 1 from auth.users u where u.id=p_from and u.banned_until>now()) then return 'SOURCE_ACTIVE';end if;
 if exists(select 1 from auth.users u where u.id=p_to and u.banned_until>now()) then return 'RECIPIENT_UNAVAILABLE';end if;
 return null;
end$$;
revoke all on function workstel_private.vault_offer_refusal(uuid,uuid,uuid) from public,anon,authenticated;

-- The old one-step transfer is replaced by the offer below.
drop function public.vault_admin_transfer_accounts(uuid,uuid);

create function public.vault_admin_offer_transfer(p_from uuid,p_to uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare refusal text; offer workstel_private.vault_transfer_offers; total integer; movable integer;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.offer','denied',p_to);
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_from is null or p_to is null or p_from=p_to or not exists(select 1 from auth.users where id=p_to) then return jsonb_build_object('error','INVALID_INPUT');end if;
 refusal:=workstel_private.vault_offer_refusal(auth.uid(),p_from,p_to);
 if refusal is not null then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.offer','denied',p_to);
  return jsonb_build_object('error',refusal);
 end if;
 update workstel_private.vault_transfer_offers set status='cancelled',decided_at=clock_timestamp() where from_user=p_from and status='pending';
 insert into workstel_private.vault_transfer_offers(from_user,to_user,requested_by) values(p_from,p_to,auth.uid()) returning * into offer;
 select count(*),count(*) filter (where workstel_private.vault_can_own(p_to,v)) into total,movable from public.vault_accounts v where v.owner_id=p_from;
 insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),p_from,'vault.ownership.offer','success',p_to);
 return jsonb_build_object('data',jsonb_build_object('offerId',offer.id,'accounts',total,'movable',movable,'expiresAt',offer.expires_at));
end$$;

create function public.vault_admin_cancel_offer(p_from uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare cancelled integer;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome) values(auth.uid(),p_from,'vault.ownership.offer.cancel','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 update workstel_private.vault_transfer_offers set status='cancelled',decided_at=clock_timestamp() where from_user=p_from and status='pending';
 get diagnostics cancelled=row_count;
 if cancelled>0 then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome) values(auth.uid(),p_from,'vault.ownership.offer.cancel','success');
 end if;
 return jsonb_build_object('data',jsonb_build_object('cancelled',cancelled>0));
end$$;

-- Same as 202611040008 plus the open offer, so Manage user can show and cancel it.
create or replace function public.vault_admin_owned_accounts(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; offer jsonb;
begin
 if not workstel_private.is_platform_admin() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome) values(auth.uid(),p_user_id,'vault.ownership.list','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'status',v.status,'departmentName',d.name) order by lower(v.name)),'[]'::jsonb) into result
 from public.vault_accounts v join public.workstel_departments d on d.id=v.department_id and d.hotel_id=v.hotel_id where v.owner_id=p_user_id;
 select jsonb_build_object('toEmail',u.email,'expiresAt',o.expires_at) into offer
 from workstel_private.vault_transfer_offers o join auth.users u on u.id=o.to_user
 where o.from_user=p_user_id and o.status='pending' and o.expires_at>clock_timestamp();
 insert into workstel_private.audit_events(actor_id,action,outcome,target_user_id) values(auth.uid(),'vault.ownership.list','success',p_user_id);
 return jsonb_build_object('data',result,'meta',jsonb_build_object('pendingOffer',offer));
end$$;

-- Open offers to the signed-in user, with the accounts they would receive.
create function public.vault_transfer_offers()
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or workstel_private.password_change_pending(auth.uid()) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',o.id,'fromEmail',f.email,'requestedByEmail',r.email,'expiresAt',o.expires_at,
   'accounts',coalesce((select jsonb_agg(jsonb_build_object('name',v.name,'departmentName',d.name) order by lower(v.name))
     from public.vault_accounts v join public.workstel_departments d on d.id=v.department_id and d.hotel_id=v.hotel_id
     where v.owner_id=o.from_user and workstel_private.vault_can_own(auth.uid(),v)),'[]'::jsonb),
   'notMovable',(select count(*) from public.vault_accounts v where v.owner_id=o.from_user and not workstel_private.vault_can_own(auth.uid(),v))
  ) order by o.created_at),'[]'::jsonb) into result
 from workstel_private.vault_transfer_offers o join auth.users f on f.id=o.from_user join auth.users r on r.id=o.requested_by
 where o.to_user=auth.uid() and o.status='pending' and o.expires_at>clock_timestamp();
 return jsonb_build_object('data',result);
end$$;

-- The recipient accepts or declines. Acceptance re-checks the offer: the leaver must still be
-- blocked and the requester still a developer; only accounts the recipient can own move.
create function public.vault_transfer_offer_decide(p_offer_id uuid,p_accept boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare offer workstel_private.vault_transfer_offers; account public.vault_accounts; moved integer:=0; skipped integer:=0;
begin
 if auth.uid() is null or workstel_private.password_change_pending(auth.uid()) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_offer_id is null or p_accept is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 select * into offer from workstel_private.vault_transfer_offers where id=p_offer_id and to_user=auth.uid() and status='pending' for update;
 if not found or offer.expires_at<=clock_timestamp() then
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome) values(auth.uid(),p_offer_id,'vault.ownership.offer.decide','denied');
  return jsonb_build_object('error','OFFER_UNAVAILABLE');
 end if;
 if not p_accept then
  update workstel_private.vault_transfer_offers set status='declined',decided_at=clock_timestamp() where id=offer.id;
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),offer.from_user,'vault.ownership.offer.decline','success',offer.requested_by);
  return jsonb_build_object('data',jsonb_build_object('accepted',false));
 end if;
 if workstel_private.vault_offer_refusal(offer.requested_by,offer.from_user,offer.to_user) is not null
  or not exists(select 1 from workstel_private.platform_admins a where a.user_id=offer.requested_by) then
  update workstel_private.vault_transfer_offers set status='cancelled',decided_at=clock_timestamp() where id=offer.id;
  insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),offer.from_user,'vault.ownership.offer.accept','denied',offer.requested_by);
  return jsonb_build_object('error','OFFER_UNAVAILABLE');
 end if;
 for account in select * from public.vault_accounts where owner_id=offer.from_user order by id for update loop
  if workstel_private.vault_can_own(auth.uid(),account) then
   perform workstel_private.vault_move_owner(auth.uid(),account,auth.uid(),false);
   moved:=moved+1;
  else
   skipped:=skipped+1;
  end if;
 end loop;
 update workstel_private.vault_transfer_offers set status='accepted',decided_at=clock_timestamp() where id=offer.id;
 insert into workstel_private.audit_events(actor_id,resource_id,action,outcome,target_user_id) values(auth.uid(),offer.from_user,'vault.ownership.offer.accept','success',offer.requested_by);
 return jsonb_build_object('data',jsonb_build_object('accepted',true,'transferred',moved,'skipped',skipped));
end$$;

revoke all on function public.vault_admin_offer_transfer(uuid,uuid) from public,anon;
revoke all on function public.vault_admin_cancel_offer(uuid) from public,anon;
revoke all on function public.vault_transfer_offers() from public,anon;
revoke all on function public.vault_transfer_offer_decide(uuid,boolean) from public,anon;
grant execute on function public.vault_admin_offer_transfer(uuid,uuid) to authenticated;
grant execute on function public.vault_admin_cancel_offer(uuid) to authenticated;
grant execute on function public.vault_transfer_offers() to authenticated;
grant execute on function public.vault_transfer_offer_decide(uuid,boolean) to authenticated;

insert into workstel_private.schema_migrations(version) values ('202612050002') on conflict do nothing;
notify pgrst,'reload schema';
commit;
