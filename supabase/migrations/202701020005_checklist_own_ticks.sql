begin;
-- Daily Checklist: tells the page whether a tick is the person's own, so that it can ask before it
-- takes back the tick of a colleague. See src/modules/checklist/README.md.
--
-- Replaces checklist_day_items, which now adds `mine` to each item; its grants stay. A name cannot
-- tell this, because two people can have the same one. No stored record and no access changes.
-- An older frontend ignores the addition, so this runs before the new one.
-- Roll back with infra/rollback-checklist-problems.sql, only when that one is needed too.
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

insert into workstel_private.schema_migrations(version) values ('202701020005') on conflict do nothing;
notify pgrst,'reload schema';
commit;
