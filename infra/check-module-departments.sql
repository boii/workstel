-- Reads which access and records exist outside the departments that use a module (MOD-33).
-- Read-only, and shows counts only: no names, emails or IDs of people. Run it before migration
-- 202701020001_module_departments.sql, so it holds the same list as that migration:
--   docker exec -i -u postgres workstel-db psql -X --set=ON_ERROR_STOP=1 --dbname=postgres \
--     < check-module-departments.sql
-- kind = 'missing department': the hotel has no department with this code, so nobody there can
--   newly get the module in it. Stop and check the code first.
-- kind = 'access': active grants in a department that does not use the module. They keep working;
--   the owner decides whether they should end. Someone whose membership of that department is off
--   counts too: the access is asleep, and works again when the membership is turned on.
-- kind = 'records': records, archived ones included, of such a department. They are not moved.
-- No rows means that nothing exists outside the list.
begin transaction read only;
with used(module_id,code) as (values
 ('ac-care','engineering'),
 ('room-turnaround','housekeeping'),
 ('sales-crm','sales'),
 ('vehicle','front-office'),
 ('vehicle','engineering')
), records(module_id,hotel_id,department_id) as (
 select 'ac-care',hotel_id,department_id from public.ac_care_units
 union all select 'room-turnaround',hotel_id,department_id from public.room_turnaround_rooms
 union all select 'sales-crm',hotel_id,department_id from public.sales_accounts
 union all select 'vehicle',hotel_id,department_id from public.vehicle_units
), found(kind,module_id,hotel_id,department) as (
 select 'missing department',u.module_id,h.id,u.code
 from used u cross join public.workstel_hotels h
 where not exists(select 1 from public.workstel_departments d where d.hotel_id=h.id and d.code=u.code)
 union all
 select 'access',m.module_id,m.hotel_id,d.code
 from workstel_private.module_access m
 join public.workstel_departments d on d.id=m.department_id and d.hotel_id=m.hotel_id
 where m.enabled and m.can_read
 union all
 select 'records',r.module_id,r.hotel_id,d.code
 from records r join public.workstel_departments d on d.id=r.department_id and d.hotel_id=r.hotel_id
)
select f.kind,h.name as hotel,f.module_id as module,f.department,count(*) as total
from found f join public.workstel_hotels h on h.id=f.hotel_id
where f.kind='missing department'
 or (exists(select 1 from used u where u.module_id=f.module_id)
  and not exists(select 1 from used u where u.module_id=f.module_id and u.code=f.department))
group by 1,2,3,4 order by 1,2,3,4;
rollback;
