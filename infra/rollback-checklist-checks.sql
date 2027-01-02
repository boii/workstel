-- Rolls back migration 202701020006_checklist_checks.sql. Go back to the older frontend FIRST; it
-- works with the newer functions, so this file is only needed to remove them as well. It stops when
-- work was checked or had to be done again, because that record would be lost. The rest of the history
-- is removed; the audit log still has it. Run it before infra/rollback-checklist-problems.sql. The
-- functions below are those of 202701020004 and 202701020005.
begin;
do $$begin
 if exists(select 1 from public.checklist_events where action in ('checked','unchecked','redo')) then raise exception 'Daily Checklist has checked work; nothing was removed';end if;
end$$;
drop function public.checklist_check_item(uuid,uuid,date,uuid,text,text,integer);
drop function public.checklist_item_history(uuid,uuid,date,uuid);

create or replace function workstel_private.checklist_day_items(p_items jsonb,p_run uuid,p_listed jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',i.value->>'id','text',i.value->>'text',
   'listed',exists(select 1 from jsonb_array_elements(p_listed) l where l->>'id'=i.value->>'id'),
   'state',coalesce(e.state,'open'),'note',coalesce(e.note,''),'version',coalesce(e.version,0),
   'by_name',case when e.state<>'open' then workstel_private.staff_display_name(e.updated_by) else '' end,
   'mine',coalesce(e.state<>'open' and e.updated_by=auth.uid(),false),
   'at',case when e.state<>'open' then e.updated_at end,
   'solved_by_name',case when e.solved_at is not null then workstel_private.staff_display_name(e.solved_by) else '' end,'solved_at',e.solved_at) order by i.ordinality),'[]'::jsonb)
 from jsonb_array_elements(p_items) with ordinality i
 left join public.checklist_entries e on e.run_id=p_run and e.item_id=(i.value->>'id')::uuid $$;

create or replace function public.checklist_set_item(p_hotel_id uuid,p_list_id uuid,p_day date,p_item_id uuid,p_state text,p_note text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare list public.checklist_lists; run public.checklist_runs; entry public.checklist_entries; today date:=workstel_private.checklist_today(); new_note text:=trim(coalesce(p_note,''));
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
 if coalesce(entry.state,'open')<>p_state or coalesce(entry.note,'')<>new_note then
  if coalesce(entry.version,0)<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
  insert into public.checklist_entries(run_id,item_id,state,note,updated_by) values(run.id,p_item_id,p_state,new_note,auth.uid())
  on conflict(run_id,item_id) do update set state=excluded.state,note=excluded.note,version=public.checklist_entries.version+1,updated_at=clock_timestamp(),updated_by=auth.uid(),solved_at=null,solved_by=null;
 end if;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,'checklist.item.'||p_state,'success');
 return jsonb_build_object('data',(select i from jsonb_array_elements(workstel_private.checklist_day_items(run.items,run.id,list.items)) i where i->>'id'=p_item_id::text));
end$$;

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
 end if;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,case when p_solved then 'checklist.problem.solved' else 'checklist.problem.reopened' end,'success');
 return jsonb_build_object('data',(select i from jsonb_array_elements(workstel_private.checklist_day_items(run.items,run.id,list.items)) i where i->>'id'=p_item_id::text));
end$$;

alter table public.checklist_entries drop column done_by,drop column done_at,drop column checked_by,drop column checked_at,
 drop column redo_by,drop column redo_at,drop column redo_note;
drop table public.checklist_events;
delete from workstel_private.schema_migrations where version='202701020006';
notify pgrst,'reload schema';
commit;
