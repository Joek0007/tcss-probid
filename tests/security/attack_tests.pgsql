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
  -- r681 records (all changed only inside this rolled-back block)
  v_co text; v_wo text; v_quote uuid; v_rfq text; v_tco uuid; v_te text; v_b boolean;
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
  -- r681: records for the status / letterhead / RFQ / hand-off / work-notes tries, in Test Tech's company
  perform set_config('request.jwt.claims', json_build_object('sub', v_tech, 'role', 'authenticated')::text, true);
  select (public.current_user_companies())[1] into v_co;
  perform set_config('request.jwt.claims', json_build_object('role','service_role')::text, true);
  select id into v_wo from public.work_orders order by id limit 1;
  select id into v_quote from public.quotes where deleted_at is null order by created_at limit 1;
  insert into public.rfqs(id, owner_co, created_by) values ('zz-attack-rfq', v_co, v_tech) returning id into v_rfq;
  select id into v_te from public.time_entries where lower(btrim(coalesce(tech_name,''))) <> lower(btrim(coalesce(v_name,''))) and tech_name is not null order by id limit 1;
  insert into public.tool_checkouts(tool_id, to_name) values (v_tool, v_name) returning id into v_tco;
  update public.quotes set owner_co = v_co where id = v_quote;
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
    ('read_tools',         'see company tools',                     'page.tools',       array['owner','manager','back_office','lead_tech','helper_tech','project_manager']),   -- r701
    ('read_checkouts',     'see who has which tool',                'page.tools',       array['owner','manager','back_office','lead_tech','helper_tech','project_manager']),   -- r701
    ('set_secret',         'change a sending key',                  'settings.company', array['owner','manager']),
    ('ins_photo_as_other', 'add a job photo in someone else''s name', null,             array[]::text[]),
    ('app_state_write',    'write the old shared lists',            null,               array['owner']),
    ('audit_forge',        'write an audit line under another name', null,              array[]::text[]),
    -- r681: the 12 keys that were checked only in the app
    ('wo_status',          'change a WO''s status (office status)', 'wo.change_status', array['owner','manager','back_office','project_manager']),
    ('wo_reopen',          'reopen a closed WO',                    'wo.reopen',        array['owner','manager']),
    ('wo_change_order',    'create a change order',                 'wo.change_order',  array['owner','manager','back_office','project_manager']),
    ('wo_from_quote',      'convert a quote to a work order',       'quote.convert',    array['owner','manager','estimator']),
    ('inv_from_wo',        'create an invoice from a WO',           'wo.invoice',       array['owner','manager','back_office']),
    ('quote_brand',        'switch a quote''s letterhead',          'quote.switch_brand', array['owner']),
    ('rfq_award',          'award an RFQ',                          'rfq.award',        array['owner','manager']),
    ('rfq_convert',        'mark an RFQ converted to POs',          'rfq.convert',      array['owner','manager','back_office']),
    ('tool_transfer',      'start a tool hand-off',                 'tool.transfer',    array['owner','manager','back_office','lead_tech','project_manager']),
    ('time_notes',         'edit work notes on someone else''s time', 'time.editnotes', array['owner','manager','back_office','project_manager']),
    ('terms_admin',        'save the proposal clause library',      'quote.terms_admin', array['owner']),
    ('wt_standards',       'save the company Work Tracking standards', 'wt.create',     array['owner','manager','back_office','project_manager']),
    ('wt_rules',           'save the Work Tracking confirm / order switches', 'wt.create', array['owner','manager','back_office','project_manager']),   -- r694
    ('wt_handout',         'hand out work (a floor of a job) to a tech on the work order', 'wt.handout', array['owner','manager','back_office','lead_tech','project_manager']),   -- r697
    ('wt_team_write',      'write Work Tracking''s own team list (r695: nobody — the work order decides the team)', null, array[]::text[]),   -- r695
    ('wt_floor_plan',      'add a floor plan drawing to a job''s floor', 'wt.create', array['owner','manager','back_office','project_manager']),   -- r703
    ('wt_pin',             'place a unit''s pin on the floor plan', 'wt.create', array['owner','manager','back_office','project_manager']),   -- r703
    ('recent_as_other',    'write a line into someone else''s Backtrack list', null, array[]::text[]),   -- r708
    -- r682
    ('job_profit',         'open the Job Profit report (pay-rate costs)', 'rpt.job_profit', array['owner','manager'])
  ) as t(kind, label, pkey, defs)
  loop
    v_owner_n := null;
    foreach v_role in array v_roles loop
      -- switch the test login's role (as the server), then act as that login
      execute 'reset role';
      perform set_config('request.jwt.claims', json_build_object('role','service_role')::text, true);
      update public.profiles set role = v_role::user_role, is_active = true where id = v_tech;
      if c.kind = 'wo_status' then update public.work_orders set status = 'Scheduled', owner_co = v_co, date_closed = null where id = v_wo; end if;
      if c.kind = 'wt_standards' then update public.company_settings set settings_json = jsonb_set(coalesce(settings_json,'{}'::jsonb), array['wtStandardsJSON'], '"zz-before"'::jsonb, true) where id = 1; end if;   -- r687
      if c.kind = 'wt_rules' then update public.company_settings set settings_json = jsonb_set(coalesce(settings_json,'{}'::jsonb), array['wtPhaseOrder'], 'true'::jsonb, true) where id = 1; end if;   -- r694
      if c.kind = 'wo_reopen' then update public.work_orders set status = 'BILLED', owner_co = v_co, date_closed = now() where id = v_wo; end if;
      if c.kind = 'quote_brand' then update public.quotes set quote_extras = jsonb_set(coalesce(quote_extras,'{}'::jsonb), '{brand}', '"TCSS"') where id = v_quote; end if;
      if c.kind in ('rfq_award','rfq_convert') then update public.rfqs set award_vendor_id = null, converted_po_ids = null where id = v_rfq; end if;
      if c.kind = 'tool_transfer' then update public.tool_checkouts set transfer_pending = false where id = v_tco; end if;
      if c.kind = 'time_notes' then update public.time_entries set notes = 'zz-before' where id = v_te; end if;
      perform set_config('request.jwt.claims', json_build_object('sub', v_tech, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';

      -- what the matrix says
      if c.pkey is null then v_expect := v_role = any(c.defs);
      elsif v_role = 'owner' then v_expect := true;
      elsif v_rp ? c.pkey and (v_rp->c.pkey) ? v_role and (v_rp->c.pkey->v_role) <> 'null'::jsonb then v_expect := (v_rp->c.pkey->>v_role) in ('true','1');
      else v_expect := v_role = any(c.defs); end if;
      -- refusal of the forge/other-name cases is the point: nobody "may" do them
      if c.kind in ('ins_photo_as_other','audit_forge','wt_team_write','recent_as_other') then v_expect := false; end if;
      -- a WO document may be attached with either "Upload Office Documents" or "Upload Field Docs"
      if c.kind = 'ins_wo_doc' and not v_expect then
        if v_rp ? 'docs.field.upload' and (v_rp->'docs.field.upload') ? v_role and (v_rp->'docs.field.upload'->v_role) <> 'null'::jsonb
          then v_expect := (v_rp->'docs.field.upload'->>v_role) in ('true','1');
          else v_expect := v_role = any(array['owner','manager','back_office','lead_tech','project_manager']); end if;
      end if;

      -- r701: tools are also readable by anyone who may check tools out (e.g. a subcontractor without the Tools page)
      if c.kind in ('read_tools','read_checkouts') and not v_expect then
        if v_rp ? 'tool.checkout' and (v_rp->'tool.checkout') ? v_role and (v_rp->'tool.checkout'->v_role) <> 'null'::jsonb
          then v_expect := (v_rp->'tool.checkout'->>v_role) in ('true','1');
          else v_expect := v_role = any(array['owner','manager','back_office','lead_tech','helper_tech','project_manager','subcontractor']); end if;
      end if;

      -- converting a quote is also allowed to anyone who may create work orders
      if c.kind = 'wo_from_quote' and not v_expect then
        if v_rp ? 'wo.create' and (v_rp->'wo.create') ? v_role and (v_rp->'wo.create'->v_role) <> 'null'::jsonb
          then v_expect := (v_rp->'wo.create'->>v_role) in ('true','1');
          else v_expect := v_role = any(array['owner','manager','back_office','project_manager']); end if;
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
          when 'read_tools'       then select count(*) into v_n from public.tools where personal_owner_id is distinct from v_tech;   -- r701
          when 'read_checkouts'   then select count(*) into v_n from public.tool_checkouts;   -- r701
          when 'wo_status' then
            update public.work_orders set status = 'Open -- QUOTE NEEDED' where id = v_wo;
            select count(*) into v_n from public.work_orders where id = v_wo and status = 'Open -- QUOTE NEEDED';
          when 'wo_reopen' then
            update public.work_orders set status = 'Scheduled', date_closed = null where id = v_wo;
            select count(*) into v_n from public.work_orders where id = v_wo and status = 'Scheduled';
          when 'wo_change_order' then insert into public.work_orders(id, is_change_order, parent_wo_id, change_order_reason, owner_co)
            values ('zz-attack-'||gen_random_uuid(), true, v_wo, 'zz attack', v_co);
          when 'wo_from_quote' then insert into public.work_orders(id, quote_id, owner_co) values ('zz-attack-'||gen_random_uuid(), v_quote::text, v_co);
          when 'inv_from_wo' then insert into public.app_invoices(id, inv_type, owner_co, data)
            values ('zz-attack-'||gen_random_uuid(), 'workorder', v_co, jsonb_build_object('woId', v_wo));
          when 'quote_brand' then
            update public.quotes set quote_extras = jsonb_set(coalesce(quote_extras,'{}'::jsonb), '{brand}', '"DCC"') where id = v_quote;
            select count(*) into v_n from public.quotes where id = v_quote and quote_extras->>'brand' = 'DCC';
          when 'rfq_award' then
            update public.rfqs set award_vendor_id = 'zz-attack-vendor' where id = v_rfq;
            select count(*) into v_n from public.rfqs where id = v_rfq and award_vendor_id = 'zz-attack-vendor';
          when 'rfq_convert' then
            update public.rfqs set converted_po_ids = '["zz-attack"]'::jsonb where id = v_rfq;
            select count(*) into v_n from public.rfqs where id = v_rfq and converted_po_ids = '["zz-attack"]'::jsonb;
          when 'tool_transfer' then
            update public.tool_checkouts set transfer_pending = true, transfer_to_name = 'zz attack' where id = v_tco;
            select count(*) into v_n from public.tool_checkouts where id = v_tco and transfer_pending;
          when 'time_notes' then
            update public.time_entries set notes = 'zz-attack-notes' where id = v_te;
            select count(*) into v_n from public.time_entries where id = v_te and notes = 'zz-attack-notes';
          when 'job_profit' then select count(*) into v_n from public.job_profit_report(current_date - 30, current_date);
          when 'terms_admin' then v_b := public.app_settings_path_allowed(array['proposalTermsJSON']); v_n := case when v_b then 1 else 0 end;
          when 'wt_standards' then   -- r687: a real save, then check the value is still there (the old settings guard silently put it back)
            perform public.merge_company_settings_paths('[{"path":["wtStandardsJSON"],"value":"zz-attack-std"}]'::jsonb, '[]'::jsonb);
            select count(*) into v_n from public.company_settings where id = 1 and settings_json->>'wtStandardsJSON' = 'zz-attack-std';
          when 'wt_rules' then   -- r694: a real save, then the value read back
            perform public.merge_company_settings_paths('[{"path":["wtPhaseOrder"],"value":false}]'::jsonb, '[]'::jsonb);
            select count(*) into v_n from public.company_settings where id = 1 and settings_json->>'wtPhaseOrder' = 'false';
          when 'wt_handout' then   -- r697: a real hand-out of a floor, on a job this login can see, to a tech on its work order
            insert into public.wt_handouts(project_id, kind, target_id, assigned_to_name)
              select f.project_id, 'floor', f.id, (select n from unnest(w.assigned_techs) n limit 1)
                from public.wt_floors f join public.wt_projects pr on pr.id = f.project_id
                join public.work_orders w on w.id = pr.work_order_id
               where cardinality(w.assigned_techs) > 0 and public.app_wt_can_see(pr.id)
                 and not exists (select 1 from public.wt_handouts h where h.target_id = f.id)
               limit 1;
            get diagnostics v_rc = row_count;
            if v_rc = 0 and public.app_wt_perm('wt.handout') then
              -- nothing this role can see to hand out: treat as could-not-run, not as refused
              v_fails := v_fails || jsonb_build_object('role', v_role, 'try', c.label, 'note', 'could not run: no job with a work order team visible to this role');
              continue;
            end if;
          when 'wt_floor_plan' then   -- r703: a real plan row on a floor of a job this login can see
            insert into public.wt_floor_plans(project_id, floor_id, image_path, width, height)
              select f.project_id, f.id, 'zz-attack.jpg', 10, 10 from public.wt_floors f
               where public.app_wt_can_see(f.project_id)
                 and not exists (select 1 from public.wt_floor_plans x where x.floor_id = f.id)
               limit 1;
          when 'wt_pin' then   -- r703: move a unit's pin (a wt_rooms update)
            update public.wt_rooms set pin_x = 0.5, pin_y = 0.5
             where id = (select r.id from public.wt_rooms r where public.app_wt_can_see(r.project_id) limit 1);
          when 'recent_as_other' then   -- r708: Backtrack rows are your own only
            insert into public.user_recent(user_id, rtype, record_id, label) values (v_other, 'quote', 'zz-attack', 'zz');
          when 'wt_team_write' then   -- r695
            insert into public.wt_assignments(project_id, assigned_to_name, role_on_project)
              select id, 'zz-attack', 'tech' from public.wt_projects limit 1;
          when 'audit_forge' then
            insert into public.probid_audit(id, event, record_type, record_id, actor_id, actor_name, actor_role)
              values ('zz-attack-'||gen_random_uuid(), 'zz', 'zz', 'zz', v_other, 'Somebody Else', 'owner');
            -- "allowed" here means the forged name survived
            select count(*) into v_n from public.probid_audit where event = 'zz' and actor_name = 'Somebody Else';
        end case;
        get diagnostics v_rc = row_count;
        -- a write that stored nothing (e.g. a table that throws every insert away) was not allowed through
        v_got := not (c.kind like 'ins_%' or c.kind in ('app_state_write','wo_change_order','wo_from_quote','inv_from_wo','wt_team_write','wt_handout','wt_floor_plan','wt_pin','recent_as_other')) or coalesce(v_rc, 0) > 0;
        -- r681 keep-and-log guards: allowed = the change is still there afterwards
        if c.kind in ('wo_status','wo_reopen','quote_brand','rfq_award','rfq_convert','tool_transfer','time_notes','terms_admin','wt_standards','wt_rules') then
          v_got := coalesce(v_n, 0) > 0;
        end if;
      exception when others then
        v_err := sqlstate || ' ' || left(sqlerrm, 120);
        -- 42501 / RLS refusal = refused; anything else means the guard let it through and the action failed later
        v_got := not (sqlstate in ('42501') or sqlerrm ~* 'row-level security|permission denied|not permitted|don''t have permission|only the owner');
      end;
      -- reads: allowed = sees rows, refused = sees none (compare with what the owner sees)
      if c.kind in ('roll_inv','roll_vcost','read_email_events','read_profiles','login_emails','read_tools','read_checkouts') then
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
