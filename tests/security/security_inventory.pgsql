-- Security inventory (foundation fix, 2026-12-26). READ-ONLY.
-- Lists every table rule, server function and storage rule that does not go through the ONE permission check.
-- "Approved guard" = app_perm_or_default itself, or any function whose body calls it (worked out here, up to five levels deep),
-- or owner-only, or "your own row" (auth.uid() compared to the row) for table rules.
-- One row per finding: kind | obj | flag | detail. tests/security/allowlist.tsv lists accepted findings, each with a reason.
with recursive
fdef as (
  select p.oid, p.proname, pg_get_functiondef(p.oid) def, p.prosecdef, p.prokind,
         pg_get_function_result(p.oid) ret
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
),
approved(name, lvl) as (
  select r::text collate "C", 0 from unnest(array['app_perm_core','app_perm_or_default']) r
  union
  select f.proname::text collate "C", a.lvl + 1 from fdef f join approved a
    on f.def ~ ('\m' || a.name || '\(') and f.proname::text <> a.name
  where a.lvl < 5
),
ap as (select array_agg(distinct name) names from approved),
tbl as (
  select c.relname, c.relrowsecurity rls from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
),
pol as (
  select p.schemaname, p.tablename, p.policyname, p.cmd, p.permissive, p.roles::text roles,
         coalesce(p.qual,'') q, coalesce(p.with_check,'') w
  from pg_policies p where p.schemaname in ('public','storage')
),
polx as (
  select pol.*,
    exists (select 1 from unnest((select names from ap)) n where (q||' '||w) ~ ('\m'||n||'\(')) guarded,
    ((q||' '||w) ~ 'auth\.uid\(\)') own_row,
    ((q||' '||w) ~ '(get_my_role|current_app_role)\(\)( AS [a-z_]+)?\)? = ''owner''' or (q||' '||w) ~ '_caller_is_owner') owner_only,
    -- a RESTRICTIVE rule on the same table + action that calls the matrix guards every permissive rule under it
    -- (for a permissive ALL rule, every write action must have one)
    (select bool_and(exists (select 1 from pol r where r.permissive = 'RESTRICTIVE' and r.schemaname = pol.schemaname
              and r.tablename = pol.tablename and (r.cmd = c or r.cmd = 'ALL')
              and exists (select 1 from unnest((select names from ap)) n where (r.q||' '||r.w) ~ ('\m'||n||'\('))))
       from unnest(case when pol.cmd = 'ALL' then array['INSERT','UPDATE','DELETE'] else array[pol.cmd] end) c) rguard,
    -- reading a child row only when its parent row is visible (the parent's own rules apply inside the EXISTS)
    (q ~ 'EXISTS \( SELECT 1\s+FROM (public\.)?[a-z_]+ [a-z]+\s+WHERE \(+[a-z]+\.id\)?(::text)? = ') parent_scoped
  from pol where permissive = 'PERMISSIVE' and roles not in ('{anon}','{service_role}')
    -- a table no login may touch at all (no grants to authenticated/anon) is server-only whatever its rules say
    and (schemaname = 'storage' or exists (select 1 from unnest(array['authenticated','anon']) g, unnest(array['SELECT','INSERT','UPDATE','DELETE']) pr
           where has_table_privilege(g, format('%I.%I', schemaname, tablename), pr)))
),
f_tables as (
  select 'table'::text kind, relname::text obj, 'NO_RLS'::text flag, 'row level security is off'::text detail from tbl where not rls
  union all
  select 'table', t.relname, 'NO_POLICY', 'RLS on, no rules: only the server itself can use it'
  from tbl t where t.rls and not exists (select 1 from pol where pol.schemaname='public' and pol.tablename=t.relname)
    and exists (select 1 from unnest(array['authenticated','anon']) g, unnest(array['SELECT','INSERT','UPDATE','DELETE']) pr
                where has_table_privilege(g, format('public.%I', t.relname), pr))
),
f_pol as (
  select 'policy' kind, schemaname||'.'||tablename||' :: '||policyname obj,
    case
      when rguard then null
      when q = 'true' and cmd <> 'SELECT' then 'WRITE_TRUE'
      when cmd = 'INSERT' and w = 'true' then 'WRITE_TRUE'
      when cmd = 'SELECT' and (q = 'true' or q ~ '^\(?auth\.role\(\) = ''authenticated''::text\)?$') then 'READ_ALL'
      when guarded or owner_only then null
      when (q||w) ~ 'user_role' or (q||w) ~ 'ARRAY\[''owner''' then 'HARDCODED_ROLES'
      when own_row then null
      when cmd = 'SELECT' and parent_scoped then null
      when cmd = 'SELECT' then 'READ_NO_MATRIX'
      else 'WRITE_NO_MATRIX'
    end flag,
    cmd||' '||left(q,160)||case when w<>'' then ' | check '||left(w,100) else '' end detail
  from polx
),
fn as (
  select f.oid, f.oid::regprocedure::text sig, f.proname, f.def,
    has_function_privilege('authenticated', f.oid, 'execute') auth_x,
    has_function_privilege('anon', f.oid, 'execute') anon_x,
    exists (select 1 from unnest((select names from ap)) n where n <> f.proname::text and f.def ~ ('\m'||n||'\(')) guarded
  from fdef f where f.prosecdef and f.ret <> 'trigger' and f.ret <> 'event_trigger'
),
f_fn as (
  select 'function' kind, sig obj, 'ANON_CALLABLE' flag, 'a signed-out visitor can run it' detail from fn where anon_x
  union all
  select 'function', sig, 'NO_MATRIX_CHECK', 'any login can run it (runs as owner); no matrix or owner check inside'
  from fn where auth_x and not guarded and proname not in ('app_perm_or_default','app_perm_core')
    and not (def ~ '(current_app_role|get_my_role)\(\)[^;]{0,40}(<>|=|is distinct from) *''owner''' or def ~ '_caller_is_owner\(\)'
             or (def ~ 'v_actor := public\.current_app_role\(\)' and def ~ 'v_actor is distinct from ''owner''\s+then\s+raise'))
  union all
  select 'function', sig, 'DUPLICATE_MATRIX', 'reads rolePermissions itself instead of calling the one core check (app_perm_core)'
  from fn where def ~ 'rolePermissions' and proname not in ('app_perm_core') and not (proname = 'app_perm_or_default' and def ~ 'app_perm_core') and not guarded
)
select * from f_tables
union all select * from f_pol where flag is not null
union all select * from f_fn
order by 1,3,2;
