begin;
-- Daily Checklist: a tick stays. A colleague cannot take it back; they say that they checked the work,
-- or that it has to be done again. Every change is kept in a history. See
-- src/modules/checklist/README.md and docs/decisions/approved.md, "Daily Checklist".
--
-- checklist_events    what happened to an item, by whom and when. Rows are only added: no function
--                     changes or removes one. It starts with what is recorded now.
-- checklist_entries   keeps who did the work, who checked it and who asked for it again.
--
-- New: checklist_check_item and checklist_item_history. Replaced, with the same arguments and grants:
-- checklist_day_items      adds who checked an item and who asked for it again;
-- checklist_set_item       refuses to take back work of a colleague or work that was checked;
-- checklist_solve_problem  also writes the history.
-- An item to do again is an open item with redo_at, so an older frontend shows it as not done.
-- An older frontend ignores the additions, so this runs before the new one.
-- Roll back with infra/rollback-checklist-checks.sql.
create table public.checklist_events(
 id bigint generated always as identity primary key,
 run_id uuid not null references public.checklist_runs(id),item_id uuid not null,
 action text not null check(action in ('done','undone','issue','issue_removed','redo','checked','unchecked','solved','reopened')),
 note text not null default '' check(length(note)<=500),
 actor uuid not null references auth.users(id),
 at timestamptz not null default clock_timestamp()
);
create index checklist_events_item_idx on public.checklist_events(run_id,item_id,id);
alter table public.checklist_events enable row level security;
revoke all on public.checklist_events from public,anon,authenticated;

alter table public.checklist_entries
 add column done_by uuid references auth.users(id),add column done_at timestamptz,
 add column checked_by uuid references auth.users(id),add column checked_at timestamptz,
 add column redo_by uuid references auth.users(id),add column redo_at timestamptz,
 add column redo_note text not null default '' check(length(redo_note)<=500);
update public.checklist_entries set done_by=updated_by,done_at=updated_at where state='done';
alter table public.checklist_entries
 add constraint checklist_entries_done_check check((done_at is null)=(done_by is null) and (state<>'done' or done_at is not null)),
 add constraint checklist_entries_checked_check check((checked_at is null)=(checked_by is null) and (checked_at is null or state='done')),
 add constraint checklist_entries_redo_check check((redo_at is null)=(redo_by is null));

insert into public.checklist_events(run_id,item_id,action,note,actor,at)
 select x.run_id,x.item_id,x.action,x.note,x.actor,x.at from (
  select run_id,item_id,state as action,case when state='issue' then note else '' end as note,updated_by as actor,updated_at as at
  from public.checklist_entries where state<>'open'
  union all select run_id,item_id,'solved','',solved_by,solved_at from public.checklist_entries where solved_at is not null
 ) x order by x.at,x.run_id,x.item_id;

-- The items of a list or run with what was recorded for them. `listed` is false for an item that
-- left the list after someone had already filled it in that day. A request to do the work again
-- counts only while the item is open.
create or replace function workstel_private.checklist_day_items(p_items jsonb,p_run uuid,p_listed jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',i.value->>'id','text',i.value->>'text',
   'listed',exists(select 1 from jsonb_array_elements(p_listed) l where l->>'id'=i.value->>'id'),
   'state',coalesce(e.state,'open'),'note',coalesce(e.note,''),'version',coalesce(e.version,0),
   'by_name',case when e.state<>'open' then workstel_private.staff_display_name(e.updated_by) else '' end,
   'mine',coalesce(e.state<>'open' and e.updated_by=auth.uid(),false),
   'at',case when e.state<>'open' then e.updated_at end,
   'solved_by_name',case when e.solved_at is not null then workstel_private.staff_display_name(e.solved_by) else '' end,'solved_at',e.solved_at,
   'checked_by_name',case when e.checked_at is not null then workstel_private.staff_display_name(e.checked_by) else '' end,'checked_at',e.checked_at,
   'checked_by_me',coalesce(e.checked_by=auth.uid(),false),
   'redo_by_name',case when e.state='open' and e.redo_at is not null then workstel_private.staff_display_name(e.redo_by) else '' end,
   'redo_at',case when e.state='open' then e.redo_at end,'redo_note',case when e.state='open' then e.redo_note else '' end) order by i.ordinality),'[]'::jsonb)
 from jsonb_array_elements(p_items) with ordinality i
 left join public.checklist_entries e on e.run_id=p_run and e.item_id=(i.value->>'id')::uuid $$;

-- Ticks an item, reports a problem with it, or takes back what is recorded (`open`) (Staff). A note
-- is optional. Ticking a done item and repeating a report change nothing, so a retry and a second
-- colleague are safe. What `open` does depends on what is recorded:
-- a tick      only by the person who did the work, and not after a check. A tick with the note of a
--             problem becomes that problem again.
-- a problem   the tick from before it comes back, with the name and time of the person who did the
--             work, so that a problem cannot be used to remove a tick.
create or replace function public.checklist_set_item(p_hotel_id uuid,p_list_id uuid,p_day date,p_item_id uuid,p_state text,p_note text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare list public.checklist_lists; run public.checklist_runs; entry public.checklist_entries; today date:=workstel_private.checklist_today(); new_note text:=trim(coalesce(p_note,'')); was text; event text;
begin
 -- Shared, so that a change of the list waits for the ticks and the other way round.
 select * into list from public.checklist_lists where id=p_list_id and hotel_id=p_hotel_id for share;
 if not found or not workstel_private.module_allowed('checklist',list.hotel_id,list.department_id,'write') then
  perform workstel_private.checklist_audit(p_hotel_id,list.department_id,p_list_id,'checklist.item.write','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_day is null or p_item_id is null or p_expected_version is null or p_state is null or p_state not in ('open','done','issue')
  or length(new_note)>500 or (p_state='open' and new_note<>'') then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_day not in (today,today-1) then return jsonb_build_object('error','DAY_CLOSED');end if;
 if list.status<>'active' then return jsonb_build_object('error','LIST_ARCHIVED');end if;
 -- The list changed after this page was loaded. Checked first, so that a refused tick starts no day.
 if not exists(select 1 from jsonb_array_elements(coalesce((select r.items from public.checklist_runs r where r.list_id=list.id and r.work_date=p_day),list.items)) i
  where i->>'id'=p_item_id::text) then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 insert into public.checklist_runs(list_id,hotel_id,department_id,work_date,name,items)
 values(list.id,list.hotel_id,list.department_id,p_day,list.name,list.items) on conflict(list_id,work_date) do nothing;
 select * into run from public.checklist_runs where list_id=list.id and work_date=p_day for update;
 select * into entry from public.checklist_entries where run_id=run.id and item_id=p_item_id;
 was:=coalesce(entry.state,'open');
 if was<>p_state or (p_state='issue' and entry.note<>new_note) then
  if coalesce(entry.version,0)<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
  event:=p_state;
  if p_state='open' and was='done' then
   if entry.done_by<>auth.uid() or entry.checked_at is not null then return jsonb_build_object('error','ITEM_LOCKED');end if;
   event:='undone';
   update public.checklist_entries set state=case when note='' then 'open' else 'issue' end,done_by=null,done_at=null,
    version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid() where run_id=run.id and item_id=p_item_id;
  elsif p_state='open' then
   event:='issue_removed';
   update public.checklist_entries set state=case when done_at is null then 'open' else 'done' end,note='',solved_at=null,solved_by=null,
    version=version+1,updated_at=coalesce(done_at,clock_timestamp()),updated_by=coalesce(done_by,auth.uid()) where run_id=run.id and item_id=p_item_id;
  else
   insert into public.checklist_entries(run_id,item_id,state,note,updated_by,done_by,done_at)
   values(run.id,p_item_id,p_state,new_note,auth.uid(),case when p_state='done' then auth.uid() end,case when p_state='done' then clock_timestamp() end)
   on conflict(run_id,item_id) do update set state=excluded.state,note=excluded.note,version=public.checklist_entries.version+1,
    updated_at=clock_timestamp(),updated_by=auth.uid(),solved_at=null,solved_by=null,checked_at=null,checked_by=null,
    done_by=coalesce(excluded.done_by,public.checklist_entries.done_by),done_at=coalesce(excluded.done_at,public.checklist_entries.done_at);
  end if;
  insert into public.checklist_events(run_id,item_id,action,note,actor) values(run.id,p_item_id,event,case when p_state='issue' then new_note else '' end,auth.uid());
 end if;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,'checklist.item.'||p_state,'success');
 return jsonb_build_object('data',(select i from jsonb_array_elements(workstel_private.checklist_day_items(run.items,run.id,list.items)) i where i->>'id'=p_item_id::text));
end$$;

-- What a colleague says about done work (Staff): `checked`, or `redo` with an optional note, which
-- opens the item again. Nobody judges their own work. The first check stays, so a second one changes
-- nothing; the person who made it can take it back (`unchecked`).
create function public.checklist_check_item(p_hotel_id uuid,p_list_id uuid,p_day date,p_item_id uuid,p_action text,p_note text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare list public.checklist_lists; run public.checklist_runs; entry public.checklist_entries; today date:=workstel_private.checklist_today(); new_note text:=trim(coalesce(p_note,''));
begin
 select * into list from public.checklist_lists where id=p_list_id and hotel_id=p_hotel_id for share;
 if not found or not workstel_private.module_allowed('checklist',list.hotel_id,list.department_id,'write') then
  perform workstel_private.checklist_audit(p_hotel_id,list.department_id,p_list_id,'checklist.item.write','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_day is null or p_item_id is null or p_expected_version is null or p_action is null or p_action not in ('checked','unchecked','redo')
  or length(new_note)>500 or (p_action<>'redo' and new_note<>'') then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_day not in (today,today-1) then return jsonb_build_object('error','DAY_CLOSED');end if;
 if list.status<>'active' then return jsonb_build_object('error','LIST_ARCHIVED');end if;
 select * into run from public.checklist_runs where list_id=list.id and work_date=p_day for update;
 select * into entry from public.checklist_entries where run_id=run.id and item_id=p_item_id;
 -- Somebody took the tick back, reported a problem or asked for it again meanwhile.
 if entry.state is distinct from 'done' then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 if p_action='redo' or (entry.checked_at is null)=(p_action='checked') then
  if entry.version<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
  if (p_action='unchecked' and entry.checked_by<>auth.uid()) or (p_action<>'unchecked' and entry.done_by=auth.uid()) then
   return jsonb_build_object('error','ITEM_LOCKED');end if;
  if p_action='redo' then
   update public.checklist_entries set state='open',note='',done_by=null,done_at=null,checked_by=null,checked_at=null,
    redo_by=auth.uid(),redo_at=clock_timestamp(),redo_note=new_note,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
   where run_id=run.id and item_id=p_item_id;
  else
   -- The tick keeps its name and time.
   update public.checklist_entries set checked_by=case when p_action='checked' then auth.uid() end,checked_at=case when p_action='checked' then clock_timestamp() end,version=version+1
   where run_id=run.id and item_id=p_item_id;
  end if;
  insert into public.checklist_events(run_id,item_id,action,note,actor) values(run.id,p_item_id,p_action,new_note,auth.uid());
 end if;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,'checklist.item.'||p_action,'success');
 return jsonb_build_object('data',(select i from jsonb_array_elements(workstel_private.checklist_day_items(run.items,run.id,list.items)) i where i->>'id'=p_item_id::text));
end$$;

-- What happened to an item on one day, newest first: the last 100 changes, for everyone who may read
-- the list, on any day.
create function public.checklist_item_history(p_hotel_id uuid,p_list_id uuid,p_day date,p_item_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare list public.checklist_lists; result jsonb;
begin
 select * into list from public.checklist_lists where id=p_list_id and hotel_id=p_hotel_id;
 if not found or not workstel_private.module_allowed('checklist',list.hotel_id,list.department_id,'read') then
  perform workstel_private.checklist_audit(p_hotel_id,list.department_id,p_list_id,'checklist.history.read','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_day is null or p_item_id is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'action',x.action,'note',x.note,'by_name',workstel_private.staff_display_name(x.actor),'at',x.at) order by x.id desc),'[]'::jsonb) into result
 from (select e.* from public.checklist_events e join public.checklist_runs r on r.id=e.run_id
  where r.list_id=list.id and r.work_date=p_day and e.item_id=p_item_id order by e.id desc limit 100) x;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,'checklist.history.read','success');
 return jsonb_build_object('data',result);
end$$;

-- Marks a problem as solved, or opens it again (Staff), on any day and also in an archived list. The
-- report itself stays as it was, with the name of the person who made it. Repeating what is already
-- recorded changes nothing.
create or replace function public.checklist_solve_problem(p_hotel_id uuid,p_list_id uuid,p_day date,p_item_id uuid,p_solved boolean,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare list public.checklist_lists; run public.checklist_runs; entry public.checklist_entries;
begin
 select * into list from public.checklist_lists where id=p_list_id and hotel_id=p_hotel_id for share;
 if not found or not workstel_private.module_allowed('checklist',list.hotel_id,list.department_id,'write') then
  perform workstel_private.checklist_audit(p_hotel_id,list.department_id,p_list_id,'checklist.problem.write','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_day is null or p_item_id is null or p_solved is null or p_expected_version is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 select * into run from public.checklist_runs where list_id=list.id and work_date=p_day for update;
 select * into entry from public.checklist_entries where run_id=run.id and item_id=p_item_id;
 -- Somebody ticked the item or took the problem back meanwhile.
 if entry.state is distinct from 'issue' then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 if (entry.solved_at is not null)<>p_solved then
  if entry.version<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
  update public.checklist_entries set version=version+1,solved_at=case when p_solved then clock_timestamp() end,solved_by=case when p_solved then auth.uid() end
  where run_id=run.id and item_id=p_item_id;
  insert into public.checklist_events(run_id,item_id,action,actor) values(run.id,p_item_id,case when p_solved then 'solved' else 'reopened' end,auth.uid());
 end if;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,case when p_solved then 'checklist.problem.solved' else 'checklist.problem.reopened' end,'success');
 return jsonb_build_object('data',(select i from jsonb_array_elements(workstel_private.checklist_day_items(run.items,run.id,list.items)) i where i->>'id'=p_item_id::text));
end$$;

revoke all on function public.checklist_check_item(uuid,uuid,date,uuid,text,text,integer) from public,anon;
revoke all on function public.checklist_item_history(uuid,uuid,date,uuid) from public,anon;
grant execute on function public.checklist_check_item(uuid,uuid,date,uuid,text,text,integer) to authenticated;
grant execute on function public.checklist_item_history(uuid,uuid,date,uuid) to authenticated;

insert into workstel_private.schema_migrations(version) values ('202701020006') on conflict do nothing;
notify pgrst,'reload schema';
commit;
