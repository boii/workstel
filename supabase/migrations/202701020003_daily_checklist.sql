begin;
-- Daily Checklist: lists that a department works through every day. See
-- src/modules/checklist/README.md and docs/decisions/approved.md, "Daily Checklist".
--
-- checklist_lists    what has to be done; a Supervisor edits it.
-- checklist_runs     one list on one hotel day, with its own copy of the items, so a later change of
--                    the list never changes an earlier day. Made by the first tick of the day.
-- checklist_entries  what was ticked or reported in a run, by whom and when.
--
-- Housekeeping starts. To open the module for another department, add its code to
-- installed_modules.department_codes in a new migration.
-- Roll back with infra/rollback-daily-checklist.sql.
alter table workstel_private.installed_modules drop constraint installed_modules_module_id_check;
alter table workstel_private.module_access drop constraint module_access_module_id_check;
alter table workstel_private.installed_modules add constraint installed_modules_module_id_check
 check(module_id in ('vehicle','bin-card','documents','sales-crm','room-turnaround','casual-attendance','ac-care','checklist'));
alter table workstel_private.module_access add constraint module_access_module_id_check
 check(module_id in ('vehicle','bin-card','documents','sales-crm','room-turnaround','casual-attendance','ac-care','checklist'));

create table public.checklist_lists(
 id uuid primary key default gen_random_uuid(),hotel_id uuid not null,department_id uuid not null,
 name text not null check(length(trim(name)) between 1 and 100),
 -- [{id,text}] in the order of the list. An item keeps its id while its text stays the same.
 items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 100),
 status text not null default 'active' check(status in ('active','archived')),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 created_by uuid not null references auth.users(id),updated_by uuid not null references auth.users(id),
 foreign key(hotel_id,department_id) references public.workstel_departments(hotel_id,id)
);
create index checklist_lists_department_idx on public.checklist_lists(hotel_id,department_id,status,created_at);

create table public.checklist_runs(
 id uuid primary key default gen_random_uuid(),
 list_id uuid not null references public.checklist_lists(id),
 hotel_id uuid not null,department_id uuid not null,
 work_date date not null,
 name text not null,items jsonb not null check(jsonb_typeof(items)='array'),
 created_at timestamptz not null default clock_timestamp(),
 unique(list_id,work_date),
 foreign key(hotel_id,department_id) references public.workstel_departments(hotel_id,id)
);
create index checklist_runs_day_idx on public.checklist_runs(hotel_id,department_id,work_date);

create table public.checklist_entries(
 run_id uuid not null references public.checklist_runs(id),item_id uuid not null,
 state text not null check(state in ('open','done','issue')),
 note text not null default '' check(length(note)<=500),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references auth.users(id),
 primary key(run_id,item_id)
);

alter table public.checklist_lists enable row level security;
alter table public.checklist_runs enable row level security;
alter table public.checklist_entries enable row level security;
revoke all on public.checklist_lists,public.checklist_runs,public.checklist_entries from public,anon,authenticated;

create function workstel_private.checklist_audit(p_hotel uuid,p_department uuid,p_resource uuid,p_action text,p_outcome text)
returns void language sql security definer set search_path='' as $$
 insert into workstel_private.audit_events(actor_id,hotel_id,department_id,resource_id,action,outcome)
 values(auth.uid(),p_hotel,p_department,p_resource,p_action,p_outcome) $$;

-- The current day at the hotel. Staff may fill in this day and the one before, which covers a night
-- shift that works past midnight; older days are a record.
create function workstel_private.checklist_today()
returns date language sql stable set search_path='' as $$ select (now() at time zone 'Asia/Jakarta')::date $$;

-- The items to store for a list, or null when the input is not valid. An item that the
-- list already has keeps its id when it is sent with that id and the same text. An id with another
-- text is refused, because earlier ticks would then belong to work they were not meant for. An item
-- without an id gets a new one.
create function workstel_private.checklist_items(p_items jsonb,p_current jsonb)
returns jsonb language plpgsql volatile set search_path='' as $$
declare item jsonb; result jsonb:='[]'; used uuid[]:='{}'; item_id uuid;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then return null;end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(item)<>'object' or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','text'))
   or jsonb_typeof(item->'text') is distinct from 'string' or length(trim(item->>'text')) not between 1 and 200
   or item->>'text' ~ '[[:cntrl:]]' then return null;end if;
  if item ? 'id' then
   select (c->>'id')::uuid into item_id from jsonb_array_elements(p_current) c where c->>'id'=item->>'id' and c->>'text'=trim(item->>'text');
   if not found or item_id=any(used) then return null;end if;
  else item_id:=gen_random_uuid();
  end if;
  used:=used||item_id;
  result:=result||jsonb_build_object('id',item_id,'text',trim(item->>'text'));
 end loop;
 return result;
end$$;

-- The items of a list or run with what was recorded for them. `listed` is false for an item that
-- left the list after someone had already filled it in that day.
create function workstel_private.checklist_day_items(p_items jsonb,p_run uuid,p_listed jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',i.value->>'id','text',i.value->>'text',
   'listed',exists(select 1 from jsonb_array_elements(p_listed) l where l->>'id'=i.value->>'id'),
   'state',coalesce(e.state,'open'),'note',coalesce(e.note,''),'version',coalesce(e.version,0),
   'by_name',case when e.state<>'open' then workstel_private.staff_display_name(e.updated_by) else '' end,
   'at',case when e.state<>'open' then e.updated_at end) order by i.ordinality),'[]'::jsonb)
 from jsonb_array_elements(p_items) with ordinality i
 left join public.checklist_entries e on e.run_id=p_run and e.item_id=(i.value->>'id')::uuid $$;

revoke all on function workstel_private.checklist_audit(uuid,uuid,uuid,text,text),workstel_private.checklist_today(),
 workstel_private.checklist_items(jsonb,jsonb),workstel_private.checklist_day_items(jsonb,uuid,jsonb) from public,anon,authenticated;

-- One hotel day; null means today. Today shows the active lists, and on request the archived ones.
-- An earlier day shows what was recorded, plus active lists that existed then and were not filled in.
create function public.checklist_get_day(p_hotel_id uuid,p_department_id uuid default null,p_day date default null,p_include_archived boolean default false)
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

-- Adds, changes, archives or restores a list (Supervisor). Today's run follows a change at once.
create function public.checklist_save_list(p_hotel_id uuid,p_department_id uuid,p_input jsonb,p_list_id uuid default null,p_expected_version integer default null,p_action text default 'save')
returns jsonb language plpgsql security definer set search_path='' as $$
declare list public.checklist_lists; existing public.checklist_lists; new_items jsonb;
begin
 if not workstel_private.module_allowed('checklist',p_hotel_id,p_department_id,'manage') then
  perform workstel_private.checklist_audit(p_hotel_id,p_department_id,p_list_id,'checklist.list.write','denied');
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 if p_action is null or p_action not in ('save','archive','restore') or (p_action<>'save' and p_list_id is null) then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_list_id is not null then
  -- A list stays in its department, because its earlier days belong to that department.
  select * into existing from public.checklist_lists where id=p_list_id and hotel_id=p_hotel_id and department_id=p_department_id for update;
  if not found then
   perform workstel_private.checklist_audit(p_hotel_id,p_department_id,p_list_id,'checklist.list.write','denied');
   return jsonb_build_object('error','ACCESS_DENIED');
  end if;
  if p_expected_version is null or existing.version<>p_expected_version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
 end if;
 if p_list_id is null or (p_action='restore' and existing.status='archived') then
  -- One at a time per department, so that two people adding together cannot pass the limit.
  perform 1 from public.workstel_departments d where d.hotel_id=p_hotel_id and d.id=p_department_id for no key update;
  if (select count(*) from public.checklist_lists l where l.hotel_id=p_hotel_id and l.department_id=p_department_id and l.status='active')>=50
   then return jsonb_build_object('error','LIST_LIMIT');end if;
 end if;
 if p_action='save' then
  if p_input is null or jsonb_typeof(p_input)<>'object'
   or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('name','items'))
   or jsonb_typeof(p_input->'name') is distinct from 'string' or length(trim(p_input->>'name')) not between 1 and 100
   or p_input->>'name' ~ '[[:cntrl:]]' then return jsonb_build_object('error','INVALID_INPUT');end if;
  new_items:=workstel_private.checklist_items(p_input->'items',coalesce(existing.items,'[]'::jsonb));
  if new_items is null then return jsonb_build_object('error','INVALID_INPUT');end if;
  if p_list_id is null then
   insert into public.checklist_lists(hotel_id,department_id,name,items,created_by,updated_by)
   values(p_hotel_id,p_department_id,trim(p_input->>'name'),new_items,auth.uid(),auth.uid()) returning * into list;
  else
   update public.checklist_lists set name=trim(p_input->>'name'),items=new_items,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
   where id=p_list_id returning * into list;
   -- What was already filled in today stays, also when its item left the list.
   update public.checklist_runs r set name=list.name,items=list.items||coalesce((
     select jsonb_agg(i.value order by i.ordinality) from jsonb_array_elements(r.items) with ordinality i
     join public.checklist_entries e on e.run_id=r.id and e.item_id=(i.value->>'id')::uuid and e.state<>'open'
     where not exists(select 1 from jsonb_array_elements(list.items) l where l->>'id'=i.value->>'id')),'[]'::jsonb)
   where r.list_id=list.id and r.work_date=workstel_private.checklist_today();
  end if;
 else
  update public.checklist_lists set status=case when p_action='archive' then 'archived' else 'active' end,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
  where id=p_list_id returning * into list;
 end if;
 perform workstel_private.checklist_audit(p_hotel_id,p_department_id,list.id,'checklist.list.'||p_action,'success');
 return jsonb_build_object('data',jsonb_build_object('id',list.id,'version',list.version));
end$$;

-- Ticks an item, reports a problem with it, or opens it again (Staff). A note is optional.
-- Repeating what is already recorded changes nothing, so a retry and a second colleague are safe.
create function public.checklist_set_item(p_hotel_id uuid,p_list_id uuid,p_day date,p_item_id uuid,p_state text,p_note text,p_expected_version integer)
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

revoke all on function public.checklist_get_day(uuid,uuid,date,boolean) from public,anon;
revoke all on function public.checklist_save_list(uuid,uuid,jsonb,uuid,integer,text) from public,anon;
revoke all on function public.checklist_set_item(uuid,uuid,date,uuid,text,text,integer) from public,anon;
grant execute on function public.checklist_get_day(uuid,uuid,date,boolean) to authenticated;
grant execute on function public.checklist_save_list(uuid,uuid,jsonb,uuid,integer,text) to authenticated;
grant execute on function public.checklist_set_item(uuid,uuid,date,uuid,text,text,integer) to authenticated;

insert into workstel_private.installed_modules(module_id,schema_version,department_codes) values ('checklist',1,array['housekeeping']) on conflict do nothing;
insert into workstel_private.schema_migrations(version) values ('202701020003') on conflict do nothing;
notify pgrst,'reload schema';
commit;
