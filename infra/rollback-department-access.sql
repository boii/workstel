-- Rolls back migration 202701020002_department_access.sql. Go back to the older frontend FIRST:
-- the newer one cannot change a role without this function. It changes no access.
begin;
drop function public.workstel_admin_set_department_access(uuid,uuid,jsonb,jsonb);
delete from workstel_private.schema_migrations where version='202701020002';
notify pgrst,'reload schema';
commit;
