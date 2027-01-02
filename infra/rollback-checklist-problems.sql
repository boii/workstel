-- Rolls back migrations 202701020004_checklist_open_problems.sql and 202701020005_checklist_own_ticks.sql,
-- which both changed checklist_day_items. Go back to the older frontend FIRST;
-- it works with the newer functions, so this file is only needed to remove them as well. It stops when
-- problems were marked as solved, because that record would be lost. Run
-- infra/rollback-checklist-checks.sql before it, and infra/rollback-daily-checklist.sql after it. The
-- three functions below are those of 202701020003.
begin;
do $$begin
 if exists(select 1 from workstel_private.schema_migrations where version='202701020006') then raise exception 'Run infra/rollback-checklist-checks.sql first; nothing was removed';end if;
 if exists(select 1 from public.checklist_entries where solved_at is not null) then raise exception 'Daily Checklist has solved problems; nothing was removed';end if;
end$$;
drop function public.checklist_solve_problem(uuid,uuid,date,uuid,boolean,integer);

create or replace function workstel_private.checklist_day_items(p_items jsonb,p_run uuid,p_listed jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',i.value->>'id','text',i.value->>'text',
   'listed',exists(select 1 from jsonb_array_elements(p_listed) l where l->>'id'=i.value->>'id'),
   'state',coalesce(e.state,'open'),'note',coalesce(e.note,''),'version',coalesce(e.version,0),
   'by_name',case when e.state<>'open' then workstel_private.staff_display_name(e.updated_by) else '' end,
   'at',case when e.state<>'open' then e.updated_at end) order by i.ordinality),'[]'::jsonb)
 from jsonb_array_elements(p_items) with ordinality i
 left join public.checklist_entries e on e.run_id=p_run and e.item_id=(i.value->>'id')::uuid $$;

create or replace function public.checklist_get_day(p_hotel_id uuid,p_department_id uuid default null,p_day date default null,p_include_archived boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; archived integer; today date:=workstel_private.checklist_today(); work_day date:=coalesce(p_day,today);
begin
 if not exists(select 1 from public.workstel_departments d where d.hotel_id=p_hotel_id and (p_department_id is null or d.id=p_department_id) and workstel_private.module_allowed('checklist',p_hotel_id,d.id,'read')) then
  perform workstel_private.checklist_audit(p_hotel_id,p_department_id,null,'checklist.day.read','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if work_day>today or p_include_archived is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'hotel_id',x.hotel_id,'department_id',x.department_id,'department_name',x.department_name,
   'name',x.name,'status',x.status,'version',x.version,'started',x.run_id is not null,
   -- The list of today says nothing about what an older, empty day should have shown.
   'items',case when x.run_id is null and work_day<today-1 then '[]'::jsonb else workstel_private.checklist_day_items(x.items,x.run_id,x.listed) end)
   order by x.department_name,x.created_at,x.id),'[]'::jsonb) into result
 from (
  select l.id,l.hotel_id,l.department_id,d.name as department_name,coalesce(r.name,l.name) as name,l.status,l.version,l.created_at,
   r.id as run_id,coalesce(r.items,l.items) as items,l.items as listed
  from public.checklist_lists l
  join public.workstel_departments d on d.hotel_id=l.hotel_id and d.id=l.department_id
  left join public.checklist_runs r on r.list_id=l.id and r.work_date=work_day
  where l.hotel_id=p_hotel_id and (p_department_id is null or l.department_id=p_department_id)
   and workstel_private.module_allowed('checklist',l.hotel_id,l.department_id,'read')
   and case when work_day=today then l.status='active' or p_include_archived
    else r.id is not null or (l.status='active' and (l.created_at at time zone 'Asia/Jakarta')::date<=work_day) end
  order by (l.status='active') desc,l.created_at limit 200
 ) x;
 select count(*) into archived from public.checklist_lists l
 where l.hotel_id=p_hotel_id and l.status='archived' and (p_department_id is null or l.department_id=p_department_id)
  and workstel_private.module_allowed('checklist',l.hotel_id,l.department_id,'read');
 perform workstel_private.checklist_audit(p_hotel_id,p_department_id,null,'checklist.day.read','success');
 return jsonb_build_object('data',result,'meta',jsonb_build_object('today',today,'day',work_day,'archived',archived));
end$$;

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
  on conflict(run_id,item_id) do update set state=excluded.state,note=excluded.note,version=public.checklist_entries.version+1,updated_at=clock_timestamp(),updated_by=auth.uid();
 end if;
 perform workstel_private.checklist_audit(list.hotel_id,list.department_id,p_item_id,'checklist.item.'||p_state,'success');
 return jsonb_build_object('data',(select i from jsonb_array_elements(workstel_private.checklist_day_items(run.items,run.id,list.items)) i where i->>'id'=p_item_id::text));
end$$;

drop index public.checklist_entries_problems_idx;
alter table public.checklist_entries drop column solved_at,drop column solved_by;
delete from workstel_private.schema_migrations where version in ('202701020004','202701020005');
notify pgrst,'reload schema';
commit;
