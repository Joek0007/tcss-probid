-- r679 ATTACK TESTS (staging only, self-undoing). For every role, a real login (Test Tech, whose role is switched only
-- inside this block) tries each action through the real table rules and server functions. Expected = what the
-- Roles & Permissions matrix says (company setting for that role, else the PERM_DEFS default). Every forbidden try must
-- be refused; every allowed try must get past the guard. Everything is rolled back by the final RAISE.
-- Result: the error text "ATTACK_RESULT <json>" — {pass, fail, failures:[...]}.
do $$
declare
  v_tech uuid := '12158df3-a88f-422d-a649-8322154f7c8d';     -- staging Test Tech
  v_other uuid := '55edd319-8bd1-463d-baf7-d5d771c7c684';    -- staging Test Owner (someone else)
  v_roles text[] := array['owner','manager','back_office','estimator','lead_tech','helper_tech','project_manager','subcontractor'];
  v_rp jsonb;
  v_role text; c record; v_expect boolean; v_got boolean; v_err text; v_n bigint; v_owner_n bigint;
  v_pass int := 0; v_fail int := 0; v_fails jsonb := '[]'::jsonb;
  v_tool uuid; v_cust text; v_asset text; v_name text; v_csuser text; v_rc bigint;
begin
  if current_database() is null or (select count(*) from public.profiles where id in (v_tech, v_other)) < 2 then
    raise exception 'ATTACK_SETUP staging test logins not found — refusing to run';
  end if;
  select coalesce(settings_json->'rolePermissions','{}'::jsonb) into v_rp from public.company_settings order by id limit 1;
  select id into v_tool from public.tools where coalesce(is_active,true) limit 1;
  select id::text into v_cust from public.customers limit 1;
  select id into v_asset from public.assets limit 1;
  select full_name into v_name from public.profiles where id = v_tech;
  select coalesce((select value from public.company_secrets where name='csUser'), 'zz') into v_csuser;
  -- the test login must not carry personal overrides while being tested
  perform set_config('request.jwt.claims', json_build_object('role','service_role')::text, true);
  update public.profiles set perm_overrides = '{}'::jsonb where id = v_tech;
  -- one delivery event so the "read email events" check has something to see (rolled back with the rest)
  insert into public.email_events(event) select 'zz-attack' where not exists (select 1 from public.email_events);

  for c in select * from (values
    -- kind, label, permission key, PERM_DEFS default roles
    ('restore_customer',   'restore a deleted customer',            'cust.delete',      array['owner','manager']),
    ('restore_quote',      'restore a deleted quote',               'quote.delete',     array['owner','manager']),
    ('restore_job',        'restore a deleted job',                 'job.delete',       array['owner','manager']),
    ('restore_contact',    'restore a deleted contact',             'cust.delete',      array['owner','manager']),
    ('restore_time',       'restore a deleted time entry',          'time.correct',     array['owner','manager','back_office','project_manager']),
    ('del_customer',       'delete a customer',                     'cust.delete',      array['owner','manager']),
    ('del_quote',          'delete a quote',                        'quote.delete',     array['owner','manager']),
    ('del_job',            'delete a job',                          'job.delete',       array['owner','manager']),
    ('del_team',           'remove a team member',                  'settings.team',    array['owner','manager','back_office']),
    ('roll_inv',           'see customer invoice totals',           'cust.view',        array['owner','manager','back_office','estimator','project_manager']),
    ('roll_vcost',         'see vehicle cost totals',               'vehicles.manage',  array['owner','manager','back_office','project_manager']),
    ('eq_ledger',          'add to the equipment ledger',           'page.recurring',   array['owner','manager','back_office']),
    ('ins_wo_doc',         'attach a document to a WO',             'docs.upload',      array['owner','manager','back_office','project_manager']),
    ('ins_comms',          'log a customer call',                   'cust.view',        array['owner','manager','back_office','estimator','project_manager']),
    ('ins_asset',          'add a vehicle',                         'vehicles.manage',  array['owner','manager','back_office','project_manager']),
    ('ins_issue',          'report a vehicle issue (as self)',      'vehicles.report_issue', array['owner','manager','back_office','lead_tech','project_manager','helper_tech','subcontractor']),
    ('ins_wq_item',        'add a company price item',              'page.catalog',     array['owner','manager','back_office','estimator']),
    ('ins_site',           'add a job site',                        'cust.edit',        array['owner','manager','back_office','estimator','project_manager']),
    ('ins_checkout',       'check out a tool',                      'tool.checkout',    array['owner','manager','back_office','lead_tech','helper_tech','project_manager','subcontractor']),
    ('ins_job',            'change a job',                          'job.create',       array['owner','manager','back_office','project_manager']),
    ('ins_floor',          'set a margin floor',                    'settings.margin',  array['owner','manager']),
    ('ins_tool',           'add a company tool',                    'tool.edit',        array['owner','manager','back_office','project_manager']),
    ('ins_holiday',        'add a company holiday',                 'settings.payroll', array['owner','back_office']),
    ('ins_template',       'add a quote template',                  'page.templates',   array['owner','manager','back_office','estimator']),
    ('ins_journal',        'log a tech journal entry',              'page.dispatch',    array['owner','manager','back_office','lead_tech','project_manager']),
    ('read_email_events',  'read email delivery events',            'quote.view',       array['owner','manager','back_office','estimator']),
    ('read_profiles',      'read other people''s profiles',          'settings.team',    array['owner','manager','back_office']),
    ('login_emails',       'list every login email',                'settings.team',    array['owner','manager','back_office']),
    ('set_secret',         'change a sending key',                  'settings.company', array['owner','manager']),
    ('ins_photo_as_other', 'add a job photo in someone else''s name', null,             array[]::text[]),
    ('app_state_write',    'write the old shared lists',            null,               array['owner']),
    ('audit_forge',        'write an audit line under another name', null,              array[]::text[])
  ) as t(kind, label, pkey, defs)
  loop
    v_owner_n := null;
    foreach v_role in array v_roles loop
      -- switch the test login's role (as the server), then act as that login
      execute 'reset role';
      perform set_config('request.jwt.claims', json_build_object('role','service_role')::text, true);
      update public.profiles set role = v_role::user_role, is_active = true where id = v_tech;
      perform set_config('request.jwt.claims', json_build_object('sub', v_tech, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';

      -- what the matrix says
      if c.pkey is null then v_expect := v_role = any(c.defs);
      elsif v_role = 'owner' then v_expect := true;
      elsif v_rp ? c.pkey and (v_rp->c.pkey) ? v_role and (v_rp->c.pkey->v_role) <> 'null'::jsonb then v_expect := (v_rp->c.pkey->>v_role) in ('true','1');
      else v_expect := v_role = any(c.defs); end if;
      -- refusal of the forge/other-name cases is the point: nobody "may" do them
      if c.kind in ('ins_photo_as_other','audit_forge') then v_expect := false; end if;
      -- a WO document may be attached with either "Upload Office Documents" or "Upload Field Docs"
      if c.kind = 'ins_wo_doc' and not v_expect then
        if v_rp ? 'docs.field.upload' and (v_rp->'docs.field.upload') ? v_role and (v_rp->'docs.field.upload'->v_role) <> 'null'::jsonb
          then v_expect := (v_rp->'docs.field.upload'->>v_role) in ('true','1');
          else v_expect := v_role = any(array['owner','manager','back_office','lead_tech','project_manager']); end if;
      end if;

      v_err := null; v_got := null;
      begin
        case c.kind
          when 'restore_customer' then perform public.restore_customer(gen_random_uuid());
          when 'restore_quote'    then perform public.restore_quote(gen_random_uuid());
          when 'restore_job'      then perform public.restore_job(gen_random_uuid());
          when 'restore_contact'  then perform public.restore_contact(gen_random_uuid());
          when 'restore_time'     then perform public.restore_time_entry('zz-attack-none');
          when 'del_customer'     then perform public.soft_delete_customer(gen_random_uuid());
          when 'del_quote'        then perform public.soft_delete_quote(gen_random_uuid());
          when 'del_job'          then perform public.soft_delete_job(gen_random_uuid());
          when 'del_team'         then perform public.soft_delete_team('zz-attack-none');
          when 'eq_ledger'        then perform public.equipment_ledger_add('{}'::jsonb);
          when 'ins_wo_doc'       then insert into public.wo_documents(id, name, uploaded_by) values ('zz-attack-'||gen_random_uuid(), 'zz', 'zz attack');
          when 'ins_comms'        then insert into public.comms_log(id, comm_type, notes, logged_by) values ('zz-attack-'||gen_random_uuid(), 'call', 'zz', v_tech);
          when 'ins_asset'        then insert into public.assets(id) values ('zz-attack-'||gen_random_uuid());
          when 'ins_issue'        then insert into public.asset_issues(id, asset_id, reported_by) values ('zz-attack-'||gen_random_uuid(), coalesce(v_asset,'zz'), v_tech);
          when 'ins_wq_item'      then insert into public.wq_company_items(id, display) values ('zz-attack-'||gen_random_uuid(), 'zz');
          when 'ins_site'         then insert into public.customer_sites(customer_id, name) values (coalesce(v_cust,'zz'), 'zz attack');
          when 'ins_checkout'     then insert into public.tool_checkouts(tool_id) values (v_tool);
          when 'ins_job'          then update public.jobs set updated_at = updated_at where id = (select id from public.jobs order by id limit 1);   -- new jobs are retired (insert trigger), so a change is the test
          when 'ins_floor'        then insert into public.margin_floors(job_type) values ('zz-attack-'||gen_random_uuid());
          when 'ins_tool'         then insert into public.tools(name, category) values ('zz attack', 'zz');
          when 'ins_holiday'      then insert into public.holidays(year, name, date) values (2099, 'zz attack', '2099-01-02');
          when 'ins_template'     then insert into public.templates(name) values ('zz attack');
          when 'ins_journal'      then insert into public.tech_journal(tech_name, entry_type, category, description, entered_by_name) values ('zz', 'positive', 'zz', 'zz', 'zz');
          when 'ins_photo_as_other' then insert into public.job_photos(id, job_id, file_path, uploaded_by) values ('zz-attack-'||gen_random_uuid(), 'zz', 'zz', v_other);
          when 'app_state_write'  then insert into public.app_state(key, data) values ('zz-attack', '[]'::jsonb) on conflict (key) do update set data = excluded.data;
          when 'set_secret'       then perform public.set_company_secret('csUser', v_csuser);
          when 'roll_inv'         then select count(*) into v_n from public.customer_invoice_rollup();
          when 'roll_vcost'       then select count(*) into v_n from public.vehicle_cost_rollup();
          when 'read_email_events' then select count(*) into v_n from public.email_events;
          when 'read_profiles'    then select count(*) into v_n from public.profiles where id <> v_tech;
          when 'login_emails'     then select count(*) into v_n from public.login_account_emails();
          when 'audit_forge' then
            insert into public.probid_audit(id, event, record_type, record_id, actor_id, actor_name, actor_role)
              values ('zz-attack-'||gen_random_uuid(), 'zz', 'zz', 'zz', v_other, 'Somebody Else', 'owner');
            -- "allowed" here means the forged name survived
            select count(*) into v_n from public.probid_audit where event = 'zz' and actor_name = 'Somebody Else';
        end case;
        get diagnostics v_rc = row_count;
        -- a write that stored nothing (e.g. a table that throws every insert away) was not allowed through
        v_got := not (c.kind like 'ins_%' or c.kind = 'app_state_write') or coalesce(v_rc, 0) > 0;
      exception when others then
        v_err := sqlstate || ' ' || left(sqlerrm, 120);
        -- 42501 / RLS refusal = refused; anything else means the guard let it through and the action failed later
        v_got := not (sqlstate in ('42501') or sqlerrm ~* 'row-level security|permission denied|not permitted|don''t have permission|only the owner');
      end;
      -- reads: allowed = sees rows, refused = sees none (compare with what the owner sees)
      if c.kind in ('roll_inv','roll_vcost','read_email_events','read_profiles','login_emails') then
        if v_role = 'owner' then v_owner_n := coalesce(v_n, 0); end if;
        if coalesce(v_owner_n, 0) = 0 then
          -- nothing on staging to see, so this read can't tell allowed from refused: report it, don't count it
          v_fails := v_fails || jsonb_build_object('role', v_role, 'try', c.label, 'note', 'could not run: no rows on staging');
          v_n := null; continue;
        end if;
        if v_got then v_got := coalesce(v_n, 0) > 0; end if;
      end if;
      if c.kind = 'audit_forge' and v_got then v_got := coalesce(v_n,0) > 0; end if;
      -- a table that stores nothing even for the owner (e.g. jobs: inserts retired by a trigger) can't be tested by writing
      if c.kind like 'ins_%' and c.kind <> 'ins_photo_as_other' then
        if v_role = 'owner' then v_owner_n := case when v_got then 1 else 0 end; end if;
        if coalesce(v_owner_n, 0) = 0 then
          v_fails := v_fails || jsonb_build_object('role', v_role, 'try', c.label, 'note', 'could not run: even the owner''s write is not stored', 'err', v_err);
          v_rc := null; continue;
        end if;
      end if;
      v_rc := null;

      if v_got is not distinct from v_expect then v_pass := v_pass + 1;
      else
        v_fail := v_fail + 1;
        v_fails := v_fails || jsonb_build_object('role', v_role, 'try', c.label, 'key', c.pkey,
          'expected', case when v_expect then 'ALLOWED' else 'REFUSED' end,
          'server', case when v_got then 'ALLOWED' else 'REFUSED' end, 'err', v_err, 'rows', v_n);
      end if;
      v_n := null;
    end loop;
  end loop;
  execute 'reset role';
  raise exception 'ATTACK_RESULT %', jsonb_build_object('pass', v_pass, 'fail', v_fail, 'failures', v_fails)::text;
end $$;
