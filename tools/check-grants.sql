-- Who may touch TMS's tables, views and sequences (`tms_*` in public, and its migration ledger
-- `__drizzle_migrations_tms` with its id sequence): their owner, the plugin's role, alone. Core
-- reads only the views TMS grants to erxes_core_reader, for SELECT; core's roles hold nothing
-- else on a plugin's objects (core migration 0075). Lists each other privilege, and each object
-- another role owns. Run with -v owner=<the role that owns TMS's objects>.
with objects as (
  select c.oid, c.relname, c.relkind, c.relacl, c.relowner
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
  where (c.relname like 'tms\_%' or c.relname in ('__drizzle_migrations_tms', '__drizzle_migrations_tms_id_seq'))
    and c.relkind in ('r', 'p', 'v', 'm', 'S')
),
granted as (
  select o.relname, o.relkind, o.relowner, a.grantee, a.privilege_type
  from objects o
  cross join lateral aclexplode(o.relacl) a
)
select format('%s holds %s on %s', coalesce(r.rolname, 'PUBLIC'), g.privilege_type, g.relname)
from granted g
left join pg_roles r on r.oid = g.grantee
where g.grantee <> g.relowner
  and not (r.rolname = 'erxes_core_reader' and g.relkind = 'v' and g.privilege_type = 'SELECT')
union all
select format('%s is owned by %s, not %s', o.relname, pg_get_userbyid(o.relowner), :'owner')
from objects o
where pg_get_userbyid(o.relowner) <> :'owner'
order by 1;
