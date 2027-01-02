-- Rolls back migration 202701020003_daily_checklist.sql. Go back to the older frontend FIRST; that
-- alone hides the module, and the tables can then stay. Run this file only to remove them as well.
-- It stops when there are lists, because their records would be lost: make a backup and empty the
-- three checklist tables on purpose first. Run infra/rollback-checklist-checks.sql and then
-- infra/rollback-checklist-problems.sql before it. Access to the module is removed; no other module changes.
begin;
do $$begin
 if exists(select 1 from workstel_private.schema_migrations where version='202701020004') then raise exception 'Run infra/rollback-checklist-problems.sql first; nothing was removed';end if;
 if exists(select 1 from public.checklist_lists) then raise exception 'Daily Checklist still has lists; nothing was removed';end if;
end$$;
drop function public.checklist_get_day(uuid,uuid,date,boolean);
drop function public.checklist_save_list(uuid,uuid,jsonb,uuid,integer,text);
drop function public.checklist_set_item(uuid,uuid,date,uuid,text,text,integer);
drop function workstel_private.checklist_day_items(jsonb,uuid,jsonb);
drop function workstel_private.checklist_items(jsonb,jsonb);
drop function workstel_private.checklist_today();
drop function workstel_private.checklist_audit(uuid,uuid,uuid,text,text);
drop table public.checklist_entries;
drop table public.checklist_runs;
drop table public.checklist_lists;
delete from workstel_private.module_access where module_id='checklist';
delete from workstel_private.installed_modules where module_id='checklist';
alter table workstel_private.installed_modules drop constraint installed_modules_module_id_check;
alter table workstel_private.module_access drop constraint module_access_module_id_check;
alter table workstel_private.installed_modules add constraint installed_modules_module_id_check
 check(module_id in ('vehicle','bin-card','documents','sales-crm','room-turnaround','casual-attendance','ac-care'));
alter table workstel_private.module_access add constraint module_access_module_id_check
 check(module_id in ('vehicle','bin-card','documents','sales-crm','room-turnaround','casual-attendance','ac-care'));
delete from workstel_private.schema_migrations where version='202701020003';
notify pgrst,'reload schema';
commit;
