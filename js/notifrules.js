// ============================================================
// notifrules.js — Notification Rules engine (Phase 1B UI, bell-safe)
// ------------------------------------------------------------
// Settings → Notification Rules. One engine for every alert: a rule fires when
// something happens in a module → notifies chosen people (team, role, the person
// on the record, a customer contact, or an outside address) → by email / text /
// in-app → with an editable message. Instant by default; texts after 9pm hold to
// 6:30am (Phase 3); Urgent bypasses; digest is a noisy-rule opt-in.
//
// SAFETY (same discipline as perdiem.js / expenses.js): this module keeps its OWN
// snapshot of the notification_rules table and writes PER-ROW directly via _sb. It
// NEVER touches DB.* record arrays or calls saveDB()/pushAllToCloud(), so it can't
// clobber the synced blob. The rules list is rebuilt fresh from the cloud on open.
//
// PHASE 1B is authoring only — nothing fires yet (no triggers, no sends). Access is
// gated by the central permission notifications.manage (owner always allowed).
// ============================================================
(function(){
  'use strict';

  // ---------- reference data ----------
  var MODULES = [
    {key:'wo',   label:'Work Order',     emoji:'🔧', statuses:['New','Scheduled','In Progress','Ready for Review','On Hold','Closed']},
    {key:'po',   label:'Purchase Order', emoji:'📦', statuses:['Draft','Pending Approval','Ordered','Partially Received','Received','Ready to Pay','Packing Slip Received','Closed']},
    {key:'rfq',  label:'Request for Quote', emoji:'📝', statuses:['Draft','Sent','Quoting','Quoted','Awarded','Converted','Closed']},
    // r278: these MUST be the RAW stored app_invoices.status values (lowercase) so a rule matches what
    // fn_notif_inv_status emits (NEW.status). 'overdue' is DERIVED (not stored) → it's a date event, not a status.
    {key:'inv',  label:'Invoice',        emoji:'🧾', statuses:['draft','sent','unpaid','partial','paid','void']},
    {key:'quote',label:'Quote',          emoji:'📄', statuses:['Draft','Sent','Approved','Changes Requested','Won','Lost']},
    {key:'job',  label:'Job / Project',  emoji:'🏗️', statuses:['Open','In Progress','On Hold','Complete']},
    // r279: 'Contract' = Managed Services (recurring_contracts). RAW stored status values (lowercase)
    // so a rule matches what fn_notif_ct_status emits. ('expiring' is derived → a date event, not a status.)
    {key:'ct',   label:'Contract (Managed Svc)', emoji:'📜', statuses:['active','cancelled','expired']},
    // 'tool' statuses are the RAW stored enum values (tool_status) so a rule's status
    // matches NEW.status::text in the fn_notif_tool_status trigger. Do NOT prettify
    // these strings here or matching breaks (same discipline as the WO status ids).
    {key:'tool', label:'Tool',           emoji:'🧰', statuses:['checked_out','pending_verification','closed_verified','closed_with_discrepancy','damaged','lost','available','disputed','forced_to','forced_from']},   // r643: + the 3 hand-off events the r532 tool trigger sends (disputed / office move to / from) — the dead-rule check flagged their rules falsely
    // r382: leads. Stages are per-company config (no fixed list here); leads fire 'date' reminders from fn_notif_lead_sweep.
    {key:'lead', label:'Lead',           emoji:'🎯', statuses:[]},
    {key:'loan', label:'Tool loan',      emoji:'🤝', statuses:[]},   // r394: tool loans / needs ("right now" call-outs)
    {key:'absence', label:'Absence (can\'t make it in)', emoji:'🚨', statuses:[]},   // r426: "can't make it into work" reports (trg_notif_absence)
    {key:'clock', label:'Time clock — the person', emoji:'⏰', statuses:['approved','denied']},   // r453: not-clocked-in reminder (fn_clock_sweep), forgot-to-clock decided
    {key:'clockoffice', label:'Time clock — the office', emoji:'🕘', statuses:[]},              // r453: morning exceptions (fn_clock_sweep), new forgot-to-clock request
    {key:'clocklate', label:'Time clock — not clocked in (office)', emoji:'⏰', statuses:[]},   // r499: per person at the reminder time (fn_clock_sweep); cleared when a punch arrives
    {key:'clockout', label:'Time clock — still clocked in (evening)', emoji:'⏱', statuses:[]},   // r502: fn_clock_sweep at Settings → Time & Payroll → Still clocked in alert
    {key:'overnight', label:'Tech staying overnight (no hotel expense yet)', emoji:'🏨', statuses:[]},   // r628: fn_notif_overnight on the "Staying overnight" leave-site punch
    {key:'timeoff', label:'Time off request', emoji:'🏖', statuses:['approved','denied','cancelled']},   // r499: new request (trg_notif_timeoff); r506: decided (trg_notif_timeoff_decided)
    {key:'qapproval', label:'Quote approval', emoji:'✅', statuses:['pending','approved','returned']},   // r464: internal approval (quote_request_approval / quote_decide_approval)
    {key:'any',  label:'Anything',       emoji:'✨', statuses:[]}
  ];
  var EVENTS = [
    {key:'status',  label:'is set to a status…',       needsStatus:true},
    {key:'created', label:'is created'},
    {key:'updated', label:'is edited (a field changes)'},
    {key:'comment', label:'gets an internal comment'},
    {key:'assigned',label:'is assigned to someone'},
    {key:'date',    label:'hits a date / goes overdue'},
    {key:'urgent',  label:'is marked Urgent'},            // r426: work orders (trg_notif_wo_urgent)
    {key:'stage',   label:'moves to another stage'}       // r613: leads (trg_lead_notify_stage) — Won and Lost are stages too
  ];
  var VARS = ['{number}','{module}','{status}','{old_status}','{customer}','{contact}','{address}','{phone}',
    '{assigned}','{rep}','{author}','{comment}','{amount}','{balance}','{due_date}','{date}','{job_name}','{priority}','{link}'];
  var CATMETA = {team:'Team',role:'Role',ctx:'Contextual',cust:'Customer',ext:'Outside',perm:'Access'};   // r394: perm = everyone with a permission

  // ---------- state ----------
  var _rules=[], _loaded=false, _loading=false;
  var _search='', _group='module', _filter='all', _collapsed={};
  var editing=null, pickSel={}, _cssInjected=false;

  // ---------- helpers ----------
  function _sb(){ return window._sb; }
  function esc(s){ return (typeof escHtml==='function') ? escHtml(s==null?'':String(s)) : String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function attr(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
  function toast(m,t,d){ if(typeof showToast==='function') showToast(m,t||'info',d||2500); }
  function _me(){ return (window._currentUser && (_currentUser.full_name||_currentUser.name||_currentUser.email)) || 'Office'; }
  function hasAccess(){
    if (window._currentUser && _currentUser.role==='owner') return true;
    return (typeof hasPermission==='function') ? hasPermission('notifications.manage') : false;
  }
  function mod(k){ for(var i=0;i<MODULES.length;i++){ if(MODULES[i].key===k) return MODULES[i]; } return MODULES[0]; }
  // Status options a rule can match. For Work Orders these must be the REAL configured
  // statuses (the exact string stored in work_orders.status, which the server-side dispatch
  // trigger compares against) — never the mockup guesses — or a rule would never fire.
  // Source of truth mirrors workorders.js: DB.woSettings.statuses (objects keyed by .id),
  // falling back to the built-in WO_STATUSES. Other modules keep their placeholder list until
  // their own trigger is wired (Phase 2), at which point each is pinned to its stored value.
  function modStatuses(k){
    if(k==='wo'){
      try{
        var list=(typeof DB!=='undefined'&&DB.woSettings&&DB.woSettings.statuses&&DB.woSettings.statuses.length)   // r291: DB is lexical, not window.DB — honor custom woSettings statuses (fallback to WO_STATUSES unchanged)
          ? DB.woSettings.statuses
          : (typeof WO_STATUSES!=='undefined'?WO_STATUSES:[]);
        var out=[];
        for(var i=0;i<list.length;i++){
          var id=list[i]&&(list[i].id!=null?list[i].id:list[i]);
          if(id!=null&&out.indexOf(id)<0) out.push(id);
        }
        if(out.length) return out;
      }catch(e){}
    }
    return mod(k).statuses||[];
  }
  function evt(k){ for(var i=0;i<EVENTS.length;i++){ if(EVENTS[i].key===k) return EVENTS[i]; } return EVENTS[0]; }
  function initials(s){ var w=(s||'?').replace(/[^A-Za-z ]/g,'').split(' ').filter(Boolean).slice(0,2).map(function(x){return x[0];}).join('').toUpperCase(); return w||'•'; }
  // r674: DB is a LEXICAL global (window.DB is undefined) — the old window.DB guard made these do nothing since they were
  // written: the master kill switch never switched, the overnight text-hold times and the alert email budget never saved.
  function _db(){ return (typeof DB !== 'undefined' && DB) ? DB : null; }
  function sVal(k,d){ var D=_db(); return (D && D.settings && D.settings[k]!=null) ? D.settings[k] : d; }
  function sSet(k,v){ var D=_db(); if(!D) return; if(!D.settings) D.settings={}; D.settings[k]=v; try{ if(typeof saveDB==='function') saveDB(); }catch(e){} try{ if(typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase(); }catch(e){} }

  // recipient catalog — team + roles pulled LIVE from the app
  function catalog(){
    var team = ((typeof DB!=='undefined'&&DB.team)||[])   // r290: DB is a lexical global, NOT window.DB — the old window.DB guard made this ALWAYS empty (no individuals in the picker)
      .filter(function(t){ return t.active!==false && t.is_active!==false && t.status!=='inactive' && t.status!=='terminated'; })
      .map(function(t){ return {id:String(t.id||t.name||''), label:t.name||t.full_name||''}; })
      .filter(function(x){ return x.label; });
    var roleIds = (typeof getRoles==='function') ? getRoles()
      : ['owner','manager','back_office','estimator','lead_tech','helper_tech','project_manager','subcontractor'];
    var roles = roleIds.map(function(r){ return {id:r, label:(typeof getRoleLabel==='function')?getRoleLabel(r):r}; });
    return [
      {group:'Your team — everyone on the roster', cat:'team', items:team},
      {group:'Roles — your configured roles',       cat:'role', items:roles},
      {group:'Contextual — whoever it is on THIS record', cat:'ctx', items:[
        {id:'assigned',label:'Assigned tech'},{id:'owner_rec',label:'Record owner / creator'},
        {id:'rep',label:'Quote rep'},{id:'editor',label:'Last person who edited it'}]},
      // r394: everyone who has access to a page (same rule as the app: role default + company setting + person's Allow/Deny),
      // minus the person the record is about. Resolved by fn_notif_resolve 'perm'.
      {group:'Everyone with access to…', cat:'perm', items:_permItems()},
      {group:'Customer side', cat:'cust', items:[
        {id:'customer',label:'Customer (primary)'},{id:'default_contact',label:'Default contact'},
        {id:'invoice_contact',label:'Invoicing contact'}]},
      {group:'Outside the system', cat:'ext', items:[
        {id:'ext_email',label:'Type an email address…',ext:'email'},
        {id:'ext_sms',label:'Type a phone number…',ext:'sms'}]}
    ];
  }
  function _permItems(){
    var defs = (typeof PERM_DEFS !== 'undefined' && PERM_DEFS) || [];
    return defs.filter(function(d){ return /^page\./.test(d.key); }).map(function(d){ return { id: d.key, label: 'Everyone with ' + d.label }; });
  }
  // The default roles for a permission, written into the recipient so the database uses the same defaults as the matrix (rule 70).
  function _permDefaults(key){
    var d = ((typeof PERM_DEFS !== 'undefined' && PERM_DEFS) || []).find(function(x){ return x.key === key; });
    return d ? Object.keys(d.defaults || {}).filter(function(r){ return d.defaults[r]; }).join(',') : '';
  }
  function rcp(id,label,cat,ch,extval){ return {id:id,label:label,cat:cat,ch:Object.assign({email:0,sms:0,bell:0},ch||{}),extval:extval||''}; }

  // ---------- data layer (per-row, own snapshot) ----------
  function _fromRow(r){
    return { id:r.id, name:r.name||'', enabled:r.enabled!==false, module:r.module||'wo', event:r.event||'status',
      status:r.status||'', conditions:r.conditions||[], recipients:r.recipients||[], subject:r.subject||'', body:r.body||'',
      simple:r.simple!==false, urgent:!!r.urgent, digest:!!r.digest, sortOrder:r.sort_order||0 };
  }
  function _toRow(ru){
    return { name:ru.name||'', enabled:!!ru.enabled, module:ru.module, event:ru.event, status:ru.status||'',
      conditions:ru.conditions||[], recipients:ru.recipients||[], subject:ru.subject||'', body:ru.body||'',
      simple:!!ru.simple, urgent:!!ru.urgent, digest:!!ru.digest, updated_at:new Date().toISOString() };
  }
  function _replace(ru){ for(var i=0;i<_rules.length;i++){ if(_rules[i].id===ru.id){ _rules[i]=ru; return; } } _rules.push(ru); }

  async function nrLoad(){
    var sb=_sb(); if(!sb){ _loaded=true; return; }
    _loading=true;
    try{
      var r=await sb.from('notification_rules').select('*').order('sort_order',{ascending:true}).order('created_at',{ascending:true});
      if(r.error) throw r.error;
      _rules=(r.data||[]).map(_fromRow);
    }catch(e){ console.warn('[notifrules load]',(e&&e.message)||e); }
    _loaded=true; _loading=false;
  }
  async function nrSaveRule(ru){
    var sb=_sb(); if(!sb){ toast('No cloud connection','error'); return false; }
    var row=_toRow(ru);
    try{
      if(ru.id){
        var up=await sb.from('notification_rules').update(row).eq('id',ru.id).select().single();
        if(up.error) throw up.error; _replace(_fromRow(up.data));
      } else {
        row.created_by=_me();
        var ins=await sb.from('notification_rules').insert(row).select().single();
        if(ins.error) throw ins.error; _rules.push(_fromRow(ins.data));
      }
      return true;
    }catch(e){ console.warn('[notifrules save]',e); toast('Save failed: '+((e&&e.message)||e),'error',4500); return false; }
  }
  async function nrDeleteRule(id){
    var sb=_sb(); if(!sb) return;
    try{ var r=await sb.from('notification_rules').delete().eq('id',id); if(r.error) throw r.error; _rules=_rules.filter(function(x){return x.id!==id;}); }
    catch(e){ console.warn('[notifrules delete]',e); toast('Delete failed','error',4000); }
  }
  async function nrSetEnabled(id,on){
    var sb=_sb(); if(!sb) return;
    try{ var r=await sb.from('notification_rules').update({enabled:on,updated_at:new Date().toISOString()}).eq('id',id); if(r.error) throw r.error; }
    catch(e){ console.warn('[notifrules toggle]',e); }
  }

  // ============================================================
  // (r175) DEFAULT NOTIFICATION RULES — so a brand-new company isn't SILENT on critical events.
  // WHY THIS EXISTS: who-gets-notified is 100% rule-driven (fn_notif_dispatch matches notification_rules;
  // there is NO hardcoded fallback recipient). A fresh tenant with zero rules → a tech uploads a slip,
  // a PO needs approval, a PO is ready to pay → the trigger fires but matches nothing → NOBODY is told.
  // This seeds sensible, ROLE-BASED (portable, no per-person setup) in-app-bell defaults ONCE per tenant.
  //
  // IMPORTANT for whoever extends this: only seed (module,event,status) tuples that ACTUALLY FIRE and
  // whose status string EXACTLY matches what the trigger emits. Verified firing triggers today:
  // fn_notif_po_status (po/status/<stored status>), fn_notif_po_packing_slip (po/status/'Packing Slip
  // Received' literal), fn_notif_wo_status, fn_notif_wo_comment, fn_notif_rfq_status, fn_notif_tool_status.
  // WO/RFQ statuses are TENANT-CUSTOM strings (DB.woSettings etc.) — do NOT seed them with placeholder
  // strings or you create a dead rule that never fires. PO 'Pending Approval'/'Ready to Pay' are set by
  // the app (purchaseorders.js) so those are safe literals. See the WORKFLOW-RULE project doc.
  function _R(id,label){ return { cat:'role', id:id, label:label, ch:{bell:1} }; }
  // r274: bell+email role recipient (SMS stays opt-in — a person turns on their own text
  // by enabling SMS on their Team profile; an admin ticks SMS on the rule). Keeps a fresh
  // tenant from surprise-texting out of the box, while still emailing + belling the office.
  function _RE(id,label){ return { cat:'role', id:id, label:label, ch:{bell:1, email:1} }; }
  var NR_DEFAULTS = [
    { name:'PO needs approval → approvers', module:'po', event:'status', status:'Pending Approval',
      subject:'PO {number} needs approval', body:'Purchase order {number} is waiting for approval.',
      recipients:[ _R('owner','Owner'), _R('manager','Manager') ] },
    { name:'Packing slip submitted → office', module:'po', event:'status', status:'Packing Slip Received',
      subject:'Packing slip received — PO {number}', body:'A packing slip was submitted for PO {number}.',
      recipients:[ _R('owner','Owner'), _R('manager','Manager'), _R('back_office','Back Office') ] },
    { name:'PO ready to pay → office', module:'po', event:'status', status:'Ready to Pay',
      subject:'PO {number} ready to pay', body:'Purchase order {number} is ready to pay.',
      recipients:[ _R('owner','Owner'), _R('back_office','Back Office') ] },
    // r274 — Quote proposal response (folded out of the old hardwired triggers into the engine).
    // Status strings MUST equal what fn_notif_quote_approval dispatches: 'Changes Requested' / 'Approved'.
    { name:'Quote — changes requested → office', module:'quote', event:'status', status:'Changes Requested',
      subject:'✏️ Changes requested — {number}',
      body:'{customer} requested changes on {number}. {comment}',
      // r539 (Story 6): the person who made the quote hears about the customer's answer too
      recipients:[ _RE('owner','Owner'), _RE('manager','Manager'), _RE('back_office','Back Office'), { cat:'ctx', id:'owner_rec', label:'The quote\'s creator', ch:{bell:1, email:1} } ] },
    { name:'Quote — approved → office', module:'quote', event:'status', status:'Approved',
      subject:'✅ Proposal {number} approved',
      body:'{author} approved {number}.',
      recipients:[ _RE('owner','Owner'), _RE('manager','Manager'), _RE('back_office','Back Office'), { cat:'ctx', id:'owner_rec', label:'The quote\'s creator', ch:{bell:1, email:1} } ] },   // r539
    // r281 — "created" events (fn_notif_<m>_created triggers). These fire on EVERY new record
    // (quotes especially are frequent), so defaults are BELL-ONLY (_R) to avoid inbox spam on a
    // fresh tenant; an admin adds email/SMS per rule. event='created' matches regardless of status.
    { name:'New quote created → office', module:'quote', event:'created', status:'',
      subject:'🆕 Quote {number} created', body:'{author} created quote {number} for {customer}.',
      recipients:[ _R('owner','Owner'), _R('manager','Manager') ] },
    { name:'New work order created → office', module:'wo', event:'created', status:'',
      subject:'🆕 Work order {number} created', body:'{author} created work order {number} for {customer}.',
      recipients:[ _R('manager','Manager'), _R('back_office','Back Office') ] },
    { name:'New purchase order created → office', module:'po', event:'created', status:'',
      subject:'🆕 PO {number} created', body:'{author} created purchase order {number} ({customer}).',
      recipients:[ _R('owner','Owner'), _R('back_office','Back Office') ] },
    { name:'New RFQ created → office', module:'rfq', event:'created', status:'',
      subject:'🆕 RFQ {number} created', body:'{author} created RFQ {number}.',
      recipients:[ _R('owner','Owner'), _R('back_office','Back Office') ] },
    // r284 — WO assigned → the assigned tech. Folds the client dispatch SMS into the engine.
    // Recipient = the tech just assigned (ctx/assigned, resolved server-side by team id).
    // body='{dispatch}' = the exact dispatch text built by fn_build_dispatch_sms in the trigger.
    // urgent:true → bypasses quiet-hours (sends immediately, matching the old client behavior;
    // an admin can turn urgent off per-rule to make dispatch texts respect quiet hours).
    { name:'WO assigned → tech', module:'wo', event:'assigned', status:'', urgent:true,
      subject:'You were assigned {number}', body:'{dispatch}',
      recipients:[ { cat:'ctx', id:'assigned', label:'Assigned tech', ch:{ sms:1, bell:1 } } ] },
    // r286 — date / overdue reminders. Fired by the daily sweep `fn_notif_date_sweep()` (pg_cron)
    // as event='date'. urgent:false → these RESPECT quiet hours (not time-critical like a dispatch).
    // {due_date}/{date} come from the sweep's p_ctx. Admin can add SMS or change recipients per rule.
    { name:'Invoice overdue → office', module:'inv', event:'date', status:'',
      subject:'⏰ Invoice {number} is overdue', body:'Invoice {number} ({customer}) is past due (was due {due_date}). {comment}',
      recipients:[ _RE('owner','Owner'), _RE('back_office','Back Office') ] },
    { name:'Quote follow-up due → rep/office', module:'quote', event:'date', status:'',
      subject:'⏰ Follow up on {number}', body:'Time to follow up on quote {number} ({customer}).',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'Record owner / creator', ch:{ bell:1 } }, _R('manager','Manager') ] },
    { name:'RFQ need-by approaching → office', module:'rfq', event:'date', status:'',
      subject:'⏰ RFQ {number} need-by', body:'RFQ {number} is due by {due_date}.',
      recipients:[ _R('owner','Owner'), _R('back_office','Back Office') ] },
    { name:'Contract expiring → office', module:'ct', event:'date', status:'',
      subject:'⏰ Contract {number} — {status}', body:'Managed-services contract {number} ({customer}) — {status} (end date {due_date}).',
      recipients:[ _RE('owner','Owner'), _RE('back_office','Back Office') ] },
    // r300 — legal Contracts register (MSA/Sub/Owner/T&M/NDA/CO): renewal approaching + expiring.
    // Fired by fn_notif_date_sweep's `contract` block; module 'contract' (NOT 'ct' = Managed Services).
    { name:'Contract renewal / expiry → office', module:'contract', event:'date', status:'',
      subject:'⏰ Agreement {number} — {status}', body:'Agreement {number} ({customer}) — {status} ({due_date}).',
      recipients:[ _RE('owner','Owner'), _RE('back_office','Back Office') ] },
    { name:'Tool overdue → office', module:'tool', event:'date', status:'',
      subject:'⏰ Tool overdue', body:'A tool is overdue ({customer}) — was due {due_date}.',
      recipients:[ _R('owner','Owner'), _R('back_office','Back Office') ] },
    // r287 — the last two event types. 'updated' is wired ONLY as the useful, unambiguous case:
    // a WO gets RESCHEDULED → the assigned tech needs the new time (trg_notif_wo_reschedule on
    // scheduled_date/time; reuses the dispatch infra). Blanket "notify on any field edit" is a
    // noise trap and is intentionally NOT wired. 'comment' = a WO internal/field-log comment
    // (trg_notif_wo_comment already live on both DBs) → office.
    { name:'WO rescheduled → tech', module:'wo', event:'updated', status:'', urgent:true,
      subject:'🔄 {number} rescheduled', body:'🔄 Schedule change — {dispatch}',
      recipients:[ { cat:'ctx', id:'assigned', label:'Assigned tech', ch:{ sms:1, bell:1 } } ] },
    // r382 — Leads (fn_notif_lead_sweep, every 15 min): next action due (company reminder hour or the lead's own time) and
    // 'untouched for N days'. Recipient = the lead's ASSIGNED person only ('Record owner'), so one company's leads never alert
    // the other company's people. {status} says which reminder it is; {comment} carries the full sentence.
    { name:'Lead reminder → assigned person', module:'lead', event:'date', status:'',
      subject:'⏰ Lead {number} — {status}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'Assigned salesperson', ch:{ bell:1, email:1 } } ] },
    // r391 — a website contact form made a lead (lead_inbound_create via the lead-inbound function). Goes to the person set in
    // Settings → Leads → Website form for THAT company (passed as the record owner), never a fixed name.
    { name:'New website lead → assigned person', module:'lead', event:'created', status:'',
      subject:'🌐 New website lead: {number}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'Assigned salesperson', ch:{ bell:1, email:1 } } ] },
    // r398 — a tech sent a lead from 💡 My Leads (lead_submit_tech). Goes to the person set in Settings → Leads → Tech
    // referrals for THAT company (passed as the record owner). Event 'assigned' so it never collides with website leads.
    { name:'New tech lead → assigned person', module:'lead', event:'assigned', status:'',
      subject:'💡 New tech lead: {number}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'Assigned salesperson', ch:{ bell:1, email:1 } } ] },
    // r398 — the referring tech hears how it went: quoted / won / lost (kindly worded, no reason) and bonus earned / taken
    // back. The tech is passed as the record owner; {comment} carries the full sentence. Bell only.
    // r609 (Joe 12/20) — a manager hands a lead to someone (assigns, reassigns, or creates it for them): trg_lead_notify_handed.
    // Event 'updated' so the tech-lead rule ('assigned', any status) never fires on it. The new person is the record owner.
    { name:'Lead assigned to you → assigned person', module:'lead', event:'updated', status:'',
      subject:'🎯 Lead assigned to you: {number}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'Assigned salesperson', ch:{ bell:1, email:1 } } ] },
    // r613 (Joe 12/20) — a lead moves stage (Won / Lost included): trg_lead_notify_stage. Seeded OFF; turn it on and tick whose leads.
    { name:'Lead moved to a new stage → owners & managers', module:'lead', event:'stage', status:'', enabled:false,
      subject:'🎯 {number} → {status}', body:'{comment}',
      recipients:[ { cat:'role', id:'owner', label:'Owner', ch:{ bell:1 } }, { cat:'role', id:'manager', label:'Manager', ch:{ bell:1 } } ] },
    { name:'Lead update → referring tech', module:'lead', event:'status', status:'',
      subject:'💡 {number}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'Referring tech', ch:{ bell:1 } } ] },
    // r394 — a tool need posted as "Right now" (trg_notif_tool_need_now). Everyone with Tools access except the person who
    // needs it; bell + text, urgent (texts are not held for quiet hours). Joe 2026-12-05.
    { name:'Tool needed right now → everyone with Tools', module:'loan', event:'created', status:'', urgent:true,
      subject:'🚨 Tool needed now: {number}', body:'{comment}',
      recipients:[ { cat:'perm', id:'page.tools', label:'Everyone with Tools Page', ch:{ bell:1, sms:1 }, extval:'@perm' } ] },
    // r426 — a work order saved as Urgent (trg_notif_wo_urgent; new or changed to Urgent, never on a plain re-save). Everyone
    // with the Dispatch Board except whoever marked it; bell + text, urgent. Replaces the phone-side text to a typed list —
    // that list is carried into this rule when it is seeded (_legacySms).
    { name:'Work order marked Urgent → everyone with the Dispatch Board', module:'wo', event:'urgent', status:'', urgent:true,
      subject:'🚨 URGENT {number} · {customer}', body:'{comment}',
      recipients:[ { cat:'perm', id:'page.dispatch', label:'Everyone with Dispatch Board', ch:{ bell:1, sms:1 }, extval:'@perm' } ] },
    // r426 — someone reported they can't make it into work (trg_notif_absence on app_collections). Everyone with
    // "See Who's Out" except the person who is out; bell + text, urgent (call-outs come early, before quiet hours end).
    // The old Settings → Notifications phone list is carried into this rule when it is seeded (_absenceLegacySms).
    { name:'Someone can\'t make it in → everyone with See Who\'s Out', module:'absence', event:'created', status:'', urgent:true,
      subject:'🚨 {number} can\'t make it in', body:'{comment}',
      recipients:[ { cat:'perm', id:'absence.view', label:'Everyone with See Who\'s Out', ch:{ bell:1, sms:1 }, extval:'@perm' } ] },
    // r453 — clock safeguards (fn_clock_sweep every 15 min; trg_notif_clock_request on app_collections clockRequests).
    // Two modules because 'date' rules are not told apart by status: clock = the person, clockoffice = Edit Time Corrections.
    // r628 — a tech chose "Staying overnight" on Leave site and no hotel / per diem covers tonight (fn_notif_overnight).
    { name:'Tech staying overnight, no hotel expense yet → office', module:'overnight', event:'created', status:'',
      subject:'🏨 Staying overnight — {number}', body:'{comment}',
      recipients:[ { cat:'role', id:'manager', label:'Manager', ch:{ bell:1, email:1 } }, { cat:'role', id:'back_office', label:'Back Office', ch:{ bell:1, email:1 } } ] },
    { name:'Not clocked in yet → the person', module:'clock', event:'date', status:'',
      subject:'⏰ You haven\'t clocked in yet', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The person', ch:{ bell:1, sms:1 } } ] },
    { name:'Clock exceptions → Edit Time Corrections', module:'clockoffice', event:'date', status:'',
      subject:'⚠ Clock exceptions', body:'{comment}',
      recipients:[ { cat:'perm', id:'time.correct', label:'Everyone with Edit Time Corrections', ch:{ bell:1 }, extval:'@perm' } ] },
    { name:'Forgot-to-clock request → Edit Time Corrections', module:'clockoffice', event:'created', status:'',
      subject:'🕘 {number} — clock request to approve', body:'{comment}',
      recipients:[ { cat:'perm', id:'time.correct', label:'Everyone with Edit Time Corrections', ch:{ bell:1 }, extval:'@perm' } ] },
    { name:'Forgot-to-clock decided → the person', module:'clock', event:'status', status:'',
      subject:'🕘 Your clock request was {status}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The person', ch:{ bell:1 } } ] },
    // r464 — internal quote approval. "The record's person" here = the approver (for pending) or the rep (for the decision);
    // the database passes the right person and decides whether the backup gets it too (company rule).
    { name:'Quote waiting for approval → the approver', module:'qapproval', event:'status', status:'pending',
      subject:'✅ {number} is waiting for your approval', body:'{author} asks you to approve {number} for {customer}. {comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The approver', ch:{ bell:1, email:1 } } ] },
    { name:'Quote approved → the rep', module:'qapproval', event:'status', status:'approved',
      subject:'✅ {number} was approved', body:'{author} approved {number} for {customer} — you can send it. {comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The rep', ch:{ bell:1, email:1 } } ] },
    { name:'Quote sent back → the rep', module:'qapproval', event:'status', status:'returned',
      subject:'↩ {number} was sent back', body:'{author} sent {number} back: {comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The rep', ch:{ bell:1, email:1 } } ] },
    // r499 — the office is told per person at the reminder time (no grace; Joe 12/16), bell only — add texts per person here.
    { name:'Not clocked in → everyone with View All Timesheets', module:'clocklate', event:'date', status:'',
      subject:'⏰ {number} hasn\'t clocked in', body:'{comment}',
      recipients:[ { cat:'perm', id:'time.viewall', label:'Everyone with View All Timesheets', ch:{ bell:1 }, extval:'@perm' } ] },
    // r502 — evening "you're still clocked in" (fn_clock_sweep) to the person; an open crew-clock shift goes to whoever clocked them in.
    { name:'Still clocked in → the person', module:'clockout', event:'date', status:'',
      subject:'⏱ You\'re still clocked in', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The person', ch:{ bell:1, sms:1 } } ] },
    // r499 — a new time-off request (trg_notif_timeoff). Never the person asking.
    { name:'Time off requested → everyone with Approve Time Off', module:'timeoff', event:'created', status:'',
      subject:'🏖 {number} asked for time off', body:'{comment}',
      recipients:[ { cat:'perm', id:'leave.approve', label:'Everyone with Approve Time Off', ch:{ bell:1 }, extval:'@perm' } ] },
    // r506 — the person hears when their time off is approved / denied / cancelled, or the office records a day off for them
    { name:'Time off decided → the person', module:'timeoff', event:'status', status:'',
      subject:'🏖 Your time off was {status}', body:'{comment}',
      recipients:[ { cat:'ctx', id:'owner_rec', label:'The person', ch:{ bell:1 } } ] },
    { name:'WO comment → office', module:'wo', event:'comment', status:'',
      subject:'💬 Comment on {number}', body:'{author} commented on {number}: {comment}',
      recipients:[ _R('owner','Owner'), _R('manager','Manager'), _R('back_office','Back Office') ] }
  ];
  // Seeds missing defaults ONCE. Fully idempotent: per-rule it skips any (module,event,status) that
  // already exists, so a company that configured its own rules is never duplicated or overwritten.
  // NOTE: notifrules' own sVal/sSet gate on `window.DB`, but this app's DB global is NOT a window
  // property (it's a lexical global), so those helpers silently no-op for settings. We therefore
  // read/write the seeded flag directly on the global DB.settings and persist it with the SAME proven
  // path the working toggles use (_settingsMergePush), not sSet. (r176)
  // r274: bumped 1→2 so already-seeded tenants pick up the new Quote rules. The per-rule
  // (module,event,status) exists-check below still guards against duplicating anything.
  // r281: bumped 2→3 so seeded tenants pick up the new "created" rules.
  // r284: bumped 3→4 so seeded tenants pick up the new "WO assigned → tech" rule (engine fold-in).
  // r286: bumped 4→5 so seeded tenants pick up the 5 date/overdue reminder rules.
  // r287: bumped 5→6 so seeded tenants pick up WO rescheduled ('updated') + WO comment rules.
  // r300: bumped 6→7 so seeded tenants pick up the Contract renewal/expiry reminder rule.
  // r382: bumped 7→8 so seeded tenants pick up the Lead reminder rule.
  // r391: bumped 8→9 so seeded tenants pick up the New website lead rule.
  // r394: bumped 9→10 so seeded tenants pick up the Tool needed right now rule.
  // r398: bumped 10→11 so seeded tenants pick up the two tech-lead rules.
  // r426: bumped 11→12 so seeded tenants pick up the absence rule (+ the old absence phone list carried into it).
  // r453: bumped 12→13 so seeded tenants pick up the four clock rules.
  // r464: bumped 13→14 so seeded tenants pick up the three quote-approval rules.
  // r499: bumped 14→15 so seeded tenants pick up the time-off + not-clocked-in office rules (also seeded by the r499 SQL).
  // r502: bumped 15→16 so seeded tenants pick up the still-clocked-in rule (also seeded by the r502 SQL).
  function _seedFlagGet(){ try{ return (typeof DB!=='undefined' && DB.settings && Number(DB.settings.notifDefaultsSeededV)>=20); }catch(e){ return false; } }
  async function _seedFlagSet(){
    try{
      if(typeof DB==='undefined') return;
      if(!DB.settings) DB.settings={};
      DB.settings.notifDefaultsSeededV = 20;   // r613: + Lead moved to a new stage (off); r628: + Tech staying overnight
      try{ if(typeof saveDB==='function') saveDB(); }catch(e){}
      if(typeof _settingsMergePush==='function') await _settingsMergePush();
      else if(typeof _pushSettingsToCloud==='function') await _pushSettingsToCloud();
    }catch(e){ console.warn('[notifrules seedFlagSet]',(e&&e.message)||e); }
  }
  // r426: phone numbers typed in the old Settings → Notifications boxes (absence alerts, urgent work-order alerts — only if
  // that alert was switched on) become extra "text this number" recipients of the matching seeded rule, so nobody who got
  // those texts stops getting them.
  function _legacySms(onKey, listKey){
    try{
      var st=(typeof DB!=='undefined' && DB.settings) || {};
      if(!st[onKey]) return [];
      return String(st[listKey]||'').split(/[,;]+/).map(function(x){ return x.trim(); }).filter(function(x){ return x.replace(/\D/g,'').length>=10; })
        .map(function(ph){ return rcp('ext_sms','','ext',{sms:1},ph); });
    }catch(e){ return []; }
  }
  function _legacyFor(d){
    if(d.module==='absence') return _legacySms('absenceAlertEnabled','absenceAlertSmsTo');
    if(d.module==='wo' && d.event==='urgent') return _legacySms('urgentWOAlertEnabled','urgentWOAlertSmsTo');
    return [];
  }
  async function nrEnsureDefaults(){
    var sb=_sb(); if(!sb) return;
    if(!hasAccess()) return;                          // only owner / notifications.manage seeds
    if(_seedFlagGet()) return;                        // one-time per tenant (idempotent check still guards)
    try{
      await nrLoad();                                 // fresh cloud snapshot of existing rules
      var added=0;
      // r285: build the missing-default rows, then UPSERT once on seed_key with
      // ignoreDuplicates — concurrency-safe. Two tabs seeding at the same moment both
      // target the same stable seed_key ('d:<module>:<event>:<status>'), and the DB's
      // UNIQUE(seed_key) index collapses them to one row (no more seed-race duplicates).
      // The (module,event,status) exists-check still runs first, so a default the user
      // deliberately deleted/replaced is never re-added.
      var _seedRows=[];
      for(var i=0;i<NR_DEFAULTS.length;i++){
        var d=NR_DEFAULTS[i];
        var exists=_rules.some(function(r){ return r.module===d.module && r.event===d.event && (r.status||'')===(d.status||''); });
        if(exists) continue;
        _seedRows.push({ name:d.name, enabled:d.enabled!==false, module:d.module, event:d.event, status:d.status||'',
          conditions:[], recipients:(d.recipients||[]).map(function(x){ return x.extval==='@perm' ? Object.assign({}, x, { extval:_permDefaults(x.id) }) : x; }).concat(_legacyFor(d)), subject:d.subject, body:d.body, simple:true, urgent:!!d.urgent, digest:false,
          seed_key:'d:'+d.module+':'+d.event+':'+(d.status||''), created_by:_me(), updated_at:new Date().toISOString() });
      }
      if(_seedRows.length){
        var up=await sb.from('notification_rules').upsert(_seedRows,{onConflict:'seed_key',ignoreDuplicates:true}).select();
        if(up.error) throw up.error;
        (up.data||[]).forEach(function(r){ _rules.push(_fromRow(r)); });
        added=(up.data||[]).length;
      }
      await _seedFlagSet();                            // mark seeded (persists to cloud settings_json)
      if(added>0) console.log('[notifrules] seeded '+added+' default rule(s)');
    }catch(e){ console.warn('[notifrules ensureDefaults]',(e&&e.message)||e); }
  }
  window.nrEnsureDefaults = nrEnsureDefaults;

  // ---------- derived ----------
  function whenText(ru){
    var m=mod(ru.module), e=evt(ru.event), subj=(m.key==='any'?'anything':'a '+m.label);
    if(e.key==='status')  return subj+' is set to <b>'+esc(ru.status||'any status')+'</b>';
    if(e.key==='comment') return subj+' <b>gets an internal comment</b>';
    if(e.key==='created') return subj+' <b>is created</b>';
    if(e.key==='updated') return subj+' <b>is edited</b>';
    if(e.key==='assigned')return subj+' <b>is assigned</b>';
    if(e.key==='date')    return subj+' <b>hits a date / goes overdue</b>';
    if(e.key==='stage')   return subj+' <b>moves to another stage</b>'+ownersText(ru);
    return subj+ownersText(ru);
  }
  // r613: a rule can be limited to records owned by / assigned to certain people (conditions.owners = login ids; empty = everyone).
  // fn_notif_dispatch checks it against the record owner it is given (for leads: the assigned person).
  function ruleOwners(ru){ var c=ru&&ru.conditions; return (c && !Array.isArray(c) && Array.isArray(c.owners)) ? c.owners : []; }
  function _peopleList(){ var p=(typeof _CO_PEOPLE!=='undefined'&&_CO_PEOPLE)||[]; return p.filter(function(x){ return x&&x.id&&x.full_name; }).slice().sort(function(a,b){ return a.full_name.localeCompare(b.full_name); }); }
  function _personName(id){ var p=_peopleList().filter(function(x){ return x.id===id; })[0]; return p?p.full_name:'(someone not loaded)'; }
  function ownersText(ru){ var o=ruleOwners(ru); return o.length ? ' — only leads assigned to <b>'+esc(o.map(_personName).join(', '))+'</b>' : ''; }
  window.nrToggleOwner=function(id,on){
    var o=ruleOwners(editing).slice(), i=o.indexOf(id);
    if(on&&i<0) o.push(id); if(!on&&i>=0) o.splice(i,1);
    var c=(editing.conditions&&!Array.isArray(editing.conditions))?Object.assign({},editing.conditions):{};
    if(o.length) c.owners=o; else delete c.owners;
    editing.conditions=Object.keys(c).length?c:[];
    updateSummary();
  };
  function ownersStep(ru){
    if(ru.module!=='lead') return '';
    var ppl=_peopleList(), o=ruleOwners(ru);
    if(!ppl.length && typeof coLoadPeople==='function'){ try{ coLoadPeople().then(function(){ if(editing===ru) renderBuilder(); }); }catch(e){} }
    return '<div class="nr-fld" style="margin-top:10px"><label>Only for leads assigned to <span style="font-weight:400;color:#90a4ae">(none ticked = everyone\'s leads)</span></label>'+
      '<div id="nr-b-owners" style="display:flex;flex-wrap:wrap;gap:6px 14px;max-height:140px;overflow:auto;font-size:13px">'+
      (ppl.length ? ppl.map(function(p){ return '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" data-owner="'+attr(p.id)+'"'+(o.indexOf(p.id)>=0?' checked':'')+' onchange="nrToggleOwner(this.getAttribute(\'data-owner\'),this.checked)" style="width:16px;height:16px;margin:0">'+esc(p.full_name)+'</label>'; }).join('')
        : '<span style="color:#90a4ae">Loading people…</span>')+'</div></div>';
  }
  function channelsOf(ru){ var s={email:0,sms:0,bell:0}; (ru.recipients||[]).forEach(function(x){ if(x.ch.email)s.email=1; if(x.ch.sms)s.sms=1; if(x.ch.bell)s.bell=1; }); return s; }

  // ============================================================
  // RENDER — page
  // ============================================================
  function renderNotifRulesPage(){
    ensureCss();
    var root=document.getElementById('nr-root'); if(!root) return;
    if(!hasAccess()){
      root.innerHTML='<div class="nr-noaccess">🔒 You don’t have access to Notification Rules.<div>Ask an owner to grant the “Manage Notification Rules” permission (Settings → Roles &amp; Permissions).</div></div>';
      return;
    }
    root.innerHTML = shellHTML();
    if(!_loaded){ root.querySelector('#nr-list').innerHTML='<div class="nr-empty">Loading rules…</div>'; nrLoad().then(renderList); }
    else renderList();
  }

  function shellHTML(){
    var masterOn = sVal('notifMasterOn', true)!==false;
    var holdAfter = sVal('notifHoldAfter','9:00 PM'), holdRelease = sVal('notifHoldRelease','6:30 AM');
    var emailCap = Number(sVal('notifEmailDailyCap', 40)), maxAge = Number(sVal('notifMaxAgeHours', 24));   // r673 (same defaults as the server)
    function opt(v,cur){ return '<option'+(v===cur?' selected':'')+'>'+v+'</option>'; }
    return ''+
    '<div class="nr-head">'+
      '<div class="nr-h-t"><h2>🔔 Notification Rules</h2><p>One engine for every alert. Each rule fires when something happens, notifies the people you choose — on your team or outside it — by email, text, or in-app, with a message you control.</p></div>'+
      '<div class="nr-h-btns">'+
        '<button class="nr-btn" onclick="nrOpenAccess()">🔒 Who can edit</button>'+
        '<button class="nr-btn pri" onclick="nrOpenBuilder(null)">+ New rule</button>'+
      '</div>'+
    '</div>'+
    '<div class="nr-master '+(masterOn?'':'off')+'" id="nr-master">'+
      '<div class="nr-mi">'+(masterOn?'🔔':'🔕')+'</div>'+
      '<div class="nr-mt"><b>'+(masterOn?'Notifications are ON':'Notifications are OFF (nothing will send)')+'</b><div>'+(masterOn?'The master switch — turn everything off instantly if a rule ever misfires (the safety kill-switch).':'Every rule is paused. Flip this back on to resume all alerts.')+'</div></div>'+
      '<button class="nr-switch '+(masterOn?'':'off')+'" onclick="nrToggleMaster()" aria-label="Master switch"></button>'+
    '</div>'+
    '<div class="nr-sched">'+
      '<div class="nr-sb"><span class="nr-sbic">⚡</span><div><b>Alerts fire instantly</b><br>the moment the event happens</div></div>'+
      '<div class="nr-sb"><span class="nr-sbic">🌙</span><div><b>Overnight text hold</b><br>after '+
        '<select class="nr-time" onchange="nrSetSched(\'notifHoldAfter\',this.value)">'+['8:00 PM','9:00 PM','10:00 PM'].map(function(v){return opt(v,holdAfter);}).join('')+'</select> → release '+
        '<select class="nr-time" onchange="nrSetSched(\'notifHoldRelease\',this.value)">'+['6:00 AM','6:30 AM','7:00 AM','7:30 AM'].map(function(v){return opt(v,holdRelease);}).join('')+'</select></div></div>'+
      '<div class="nr-sb"><span class="nr-sbic">🌎</span><div><b>Time zone</b><br>Eastern — your local time</div></div>'+
      // r673: alert emails share the company's daily sending limit with invoices and proposals — keep room for those
      '<div class="nr-sb"><span class="nr-sbic">📨</span><div><b>Alert email budget</b><br>at most '+
        '<select class="nr-time" id="nr-email-cap" aria-label="Most alert emails a day" onchange="nrSetSched(\'notifEmailDailyCap\',Number(this.value))">'+[10,20,40,60,80].map(function(v){return '<option value="'+v+'"'+(v===emailCap?' selected':'')+'>'+v+'</option>';}).join('')+'</select> a day · skip alerts older than '+
        '<select class="nr-time" id="nr-email-age" aria-label="Skip alerts older than" onchange="nrSetSched(\'notifMaxAgeHours\',Number(this.value))">'+[6,12,24,48].map(function(v){return '<option value="'+v+'"'+(v===maxAge?' selected':'')+'>'+v+' h</option>';}).join('')+'</select></div></div>'+
    '</div>'+
    '<div class="nr-note"><b>Everything fires the moment it happens.</b> Email and the in-app bell always deliver instantly, day or night. Only <b>texts</b> are held when they’d fire after 9:00 PM — those wait until 6:30 AM. A rule can mark itself <b>Urgent</b> to override even that. <i>(Phase 1: authoring only — live sending turns on in the next build, with guardrails.)</i></div>'+
    '<div class="nr-toolbar">'+
      '<input class="nr-in" id="nr-search" placeholder="🔍  Search rules — name, module, recipient…" oninput="nrSetSearch(this.value)">'+
      '<label class="nr-gb">Group by <select onchange="nrSetGroup(this.value)">'+
        ['module|Module','status|On / Off','channel|Channel','recipient|Recipient','none|Nothing (A–Z)'].map(function(p){var a=p.split('|');return '<option value="'+a[0]+'"'+(a[0]===_group?' selected':'')+'>'+a[1]+'</option>';}).join('')+
      '</select></label>'+
    '</div>'+
    '<div class="nr-chips" id="nr-chips">'+
      ['all|All','on|On','off|Off','|','email|✉️ Email','sms|💬 Text','bell|🔔 In-app','ext|↗ Reaches outside'].map(function(p){
        if(p==='|') return '<span class="nr-cdiv"></span>';
        var a=p.split('|'); return '<button class="nr-chip'+(a[0]===_filter?' on':'')+'" data-f="'+a[0]+'" onclick="nrSetFilter(\''+a[0]+'\')">'+a[1]+(a[0]==='all'?' <span id="nr-all-n"></span>':'')+'</button>';
      }).join('')+
    '</div>'+
    '<div id="nr-list"></div>';
  }

  // r285 — DEAD-RULE LINTER. An ENABLED status-event rule whose status isn't a real
  // status for its module can NEVER fire (the trigger emits the stored vocab) — exactly
  // the invoice "Paid" vs stored "paid" bug (fixed r278) and contract (r279). We only lint
  // modules whose status vocab is CONFIRMED correct, to keep this high-precision (no false
  // alarms): inv/ct (pinned r278/r279), quote (quote_status enum), po (app-set literals),
  // tool (raw enum). wo + rfq are EXCLUDED until the Phase-3 status-vocab audit confirms them.
  var _VOCAB_AUTHORITATIVE = {inv:1, ct:1, quote:1, po:1, tool:1};
  function _deadRules(){
    return _rules.filter(function(ru){
      if(!ru.enabled || ru.event!=='status' || ru.module==='any') return false;
      if(!_VOCAB_AUTHORITATIVE[ru.module]) return false;
      var st=(ru.status||''); if(!st) return false;            // blank = any status, always matchable
      return (modStatuses(ru.module)||[]).indexOf(st)<0;
    });
  }
  function _healthBannerHTML(){
    var dead=_deadRules(); if(!dead.length) return '';
    var items=dead.map(function(ru){
      return '<button class="nr-dead-item" onclick="nrOpenBuilder(\''+ru.id+'\')">'+esc(ru.name||'(unnamed rule)')+
        ' <span>— '+esc(mod(ru.module).label)+' has no status “'+esc(ru.status)+'”</span></button>';
    }).join('');
    return '<div class="nr-health">'+
      '<div class="nr-health-h">⚠ '+dead.length+' rule'+(dead.length>1?'s':'')+' may never fire</div>'+
      '<div class="nr-health-b">These are turned ON, but their status isn’t one the module actually uses — so the trigger can never match them. Click to fix the status:</div>'+
      '<div class="nr-health-list">'+items+'</div></div>';
  }

  function renderList(){
    var host=document.getElementById('nr-list'); if(!host) return;
    var an=document.getElementById('nr-all-n'); if(an) an.textContent=_rules.length;
    var bn=_healthBannerHTML();   // r285 dead-rule health check (shown above the list)
    if(!_rules.length){ host.innerHTML=bn+'<div class="nr-empty">No rules yet. Click <b>+ New rule</b> to create your first alert.</div>'; return; }
    var list=_rules.filter(function(ru){ return matchSearch(ru)&&matchFilter(ru); });
    if(!list.length){ host.innerHTML=bn+'<div class="nr-empty">No rules match your search or filter.</div>'; return; }
    if(_group==='none'){ host.innerHTML=bn+list.slice().sort(function(a,b){return (a.name||'').localeCompare(b.name||'');}).map(ruleCardHTML).join(''); return; }
    var groups=[], idx={};
    function gpush(key,label,icon,ru){ var g=idx[key]; if(!g){g={key:key,label:label,icon:icon,rules:[]};idx[key]=g;groups.push(g);} g.rules.push(ru); }
    var chMeta={email:['Email','✉️'],sms:['Text','💬'],bell:['In-app','🔔'],none:['No channel yet','—']};
    var recIcon={team:'👤',role:'🏷️',ctx:'🎯',cust:'🧑',ext:'↗'};
    list.forEach(function(ru){
      if(_group==='module'){ var m=mod(ru.module); gpush(m.key,(m.key==='any'?'Anything':m.label+'s'),m.emoji,ru); }
      else if(_group==='status'){ ru.enabled?gpush('on','On','🟢',ru):gpush('off','Off','⚪',ru); }
      else if(_group==='channel'){ var c=channelsOf(ru),parts=[]; if(c.email)parts.push('email'); if(c.sms)parts.push('sms'); if(c.bell)parts.push('bell'); (parts.length?parts:['none']).forEach(function(k){ gpush(k,chMeta[k][0],chMeta[k][1],ru); }); }
      else if(_group==='recipient'){ (ru.recipients||[]).forEach(function(x){ var key=x.cat+':'+x.id; var lab=x.cat==='ext'?(x.extval||'Outside'):x.label; gpush(key,lab,recIcon[x.cat]||'•',ru); }); }
    });
    if(_group==='module'){ var ord=MODULES.map(function(m){return m.key;}); groups.sort(function(a,b){return ord.indexOf(a.key)-ord.indexOf(b.key);}); }
    else if(_group==='recipient'){ groups.sort(function(a,b){return b.rules.length-a.rules.length;}); }
    host.innerHTML=bn+groups.map(function(g){
      var col=!!_collapsed[g.key];
      return '<div class="nr-grp'+(col?' collapsed':'')+'">'+
        '<div class="nr-gh" onclick="nrToggleGroup(\''+String(g.key).replace(/\\/g,'').replace(/'/g,'')+'\')"><span class="nr-ghic">'+g.icon+'</span><span class="nr-ght">'+esc(g.label)+'</span><span class="nr-ghn">'+g.rules.length+'</span><span class="nr-ghc">▾</span></div>'+
        '<div class="nr-gb-body">'+g.rules.map(ruleCardHTML).join('')+'</div></div>';
    }).join('');
  }
  function matchSearch(ru){ if(!_search) return true; var hay=((ru.name||'')+' '+mod(ru.module).label+' '+(ru.status||'')+' '+(ru.recipients||[]).map(function(x){return x.cat==='ext'?x.extval:x.label;}).join(' ')).toLowerCase(); return hay.indexOf(_search)>=0; }
  function matchFilter(ru){ if(_filter==='all') return true; if(_filter==='on') return ru.enabled; if(_filter==='off') return !ru.enabled;
    if(_filter==='ext') return (ru.recipients||[]).some(function(x){return x.cat==='ext'||x.cat==='cust';});
    return (ru.recipients||[]).some(function(x){return x.ch[_filter];}); }
  function ruleCardHTML(ru){
    var m=mod(ru.module), ch=channelsOf(ru);
    var chips=(ru.recipients||[]).map(function(x){ var lab=(x.cat==='ext')?(x.extval||'outside…'):x.label; return '<span class="nr-chipr '+x.cat+'"><span class="nr-cdot"></span>'+esc(lab)+'</span>'; }).join('');
    function _chp(on,ic,lb){ return on?'<span class="nr-chpill"><span class="i">'+ic+'</span>'+lb+'</span>':''; }
    var chIc=_chp(ch.email,'✉️','Email')+_chp(ch.sms,'💬','Text')+_chp(ch.bell,'🔔','In-app');
    return '<div class="nr-rule'+(ru.enabled?'':' off')+'" onclick="nrOpenBuilder(\''+ru.id+'\')" title="Click to edit this rule">'+
      '<button class="nr-edit" onclick="event.stopPropagation();nrOpenBuilder(\''+ru.id+'\')" title="Edit">✏️</button>'+
      '<button class="nr-switch sm '+(ru.enabled?'':'off')+'" onclick="event.stopPropagation();nrToggleRule(\''+ru.id+'\')" aria-label="Enable"></button>'+
      '<div class="nr-rtop"><span class="nr-ric">'+m.emoji+'</span><span class="nr-rname">'+esc(ru.name||'(unnamed rule)')+'</span>'+(ru.enabled?'':'<span class="nr-offbadge">● Off</span>')+'</div>'+
      '<div class="nr-rwhen">When '+whenText(ru)+'</div>'+
      '<div class="nr-rmeta"><div class="nr-chipwrap">'+chips+'</div><span class="nr-chic">'+chIc+'</span></div>'+
    '</div>';
  }

  // list controls
  window.nrSetSearch=function(v){ _search=(v||'').toLowerCase(); renderList(); };
  window.nrSetGroup=function(v){ _group=v; _collapsed={}; renderList(); };
  window.nrSetFilter=function(f){ _filter=f; (document.querySelectorAll('.nr-chip')||[]).forEach(function(c){ c.classList.toggle('on',c.getAttribute('data-f')===f); }); renderList(); };
  window.nrToggleGroup=function(k){ _collapsed[k]=!_collapsed[k]; renderList(); };
  window.nrToggleRule=function(id){ var ru=_rules.filter(function(x){return x.id===id;})[0]; if(!ru) return; ru.enabled=!ru.enabled; nrSetEnabled(id,ru.enabled); renderList(); };
  window.nrToggleMaster=function(){ var on=sVal('notifMasterOn',true)!==false; sSet('notifMasterOn',!on); renderNotifRulesPage(); };
  window.nrSetSched=function(k,v){ sSet(k,v); };

  // ============================================================
  // BUILDER
  // ============================================================
  function overlay(){ var o=document.getElementById('nr-overlay'); if(!o){ o=document.createElement('div'); o.id='nr-overlay'; o.className='nr-overlay'; o.onclick=function(e){ if(e.target===o) nrCloseBuilder(); }; o.innerHTML='<div class="nr-builder" id="nr-builder"></div>'; document.body.appendChild(o); } return o; }
  window.nrOpenBuilder=function(id){
    var src = (id==null||id==='null') ? {id:null,name:'',enabled:true,module:'wo',event:'status',status:'Ready for Review',recipients:[],conditions:[],subject:'',body:'',simple:true,urgent:false,digest:false}
      : JSON.parse(JSON.stringify(_rules.filter(function(x){return x.id===id;})[0]||{}));
    if(src.simple===undefined) src.simple=false;
    if(!src.recipients) src.recipients=[];
    editing=src;
    overlay().classList.add('show');   // create/show the overlay first (it builds #nr-builder)
    renderBuilder();                   // now #nr-builder exists to render into
    document.body.style.overflow='hidden';
  };
  window.nrCloseBuilder=function(){ var o=document.getElementById('nr-overlay'); if(o) o.classList.remove('show'); document.body.style.overflow=''; editing=null; };
  window.nrSetMode=function(simple){ editing.simple=simple; renderBuilder(); };

  function renderBuilder(){
    var b=document.getElementById('nr-builder'); if(!b) return;
    var ru=editing, m=mod(ru.module), e=evt(ru.event);
    var modOpts=MODULES.map(function(x){return '<option value="'+x.key+'"'+(x.key===ru.module?' selected':'')+'>'+x.emoji+' '+x.label+'</option>';}).join('');
    var evOpts=EVENTS.map(function(x){return '<option value="'+x.key+'"'+(x.key===ru.event?' selected':'')+'>'+x.label+'</option>';}).join('');
    var mstat = modStatuses(ru.module);
    var statusSel = e.needsStatus&&mstat.length ? '<select id="nr-b-status">'+['<option value="">any status</option>'].concat(mstat.map(function(s){return '<option'+(s===ru.status?' selected':'')+'>'+esc(s)+'</option>';})).join('')+'</select>' : '';
    b.innerHTML=''+
      '<div class="nr-bhead"><input class="nr-bname" id="nr-b-name" placeholder="Name this rule…" value="'+attr(ru.name)+'"><button class="nr-x" onclick="nrCloseBuilder()">×</button></div>'+
      '<div class="nr-bbody">'+
        '<div class="nr-modetog"><button class="nr-mt'+(ru.simple?' on':'')+'" onclick="nrSetMode(true)">⚡ Simple</button><button class="nr-mt'+(ru.simple?'':' on')+'" onclick="nrSetMode(false)">⚙️ Advanced</button></div>'+
        '<div class="nr-step"><div class="nr-slbl"><span class="nr-n">1</span>When this happens</div>'+
          '<div class="nr-row"><select id="nr-b-module">'+modOpts+'</select><select id="nr-b-event">'+evOpts+'</select>'+statusSel+'</div>'+ownersStep(ru)+'</div>'+
        '<div class="nr-step"><div class="nr-slbl"><span class="nr-n">2</span>Notify these people</div>'+
          '<div id="nr-b-recips">'+(ru.recipients||[]).map(recipRow).join('')+'</div>'+
          '<button class="nr-addr" onclick="nrOpenPicker()">+ Add recipient</button></div>'+
        (ru.simple
          ? '<div class="nr-step"><div class="nr-simplenote">⚡ <b>Simple mode</b> — this rule uses a smart default message and sends instantly. Switch to <b>Advanced</b> any time to write your own wording, add a condition, urgent, or digest.</div></div>'
          : ('<div class="nr-step"><div class="nr-slbl"><span class="nr-n">3</span>With this message</div>'+
              '<div class="nr-fld"><label>Subject (email)</label><input class="nr-in" id="nr-b-subject" value="'+attr(ru.subject)+'" placeholder="e.g. WO {number} is ready for review"></div>'+
              '<div class="nr-fld"><label>Message</label><textarea id="nr-b-body" placeholder="Write the default message…">'+esc(ru.body)+'</textarea>'+
                '<div class="nr-vars">'+VARS.map(function(v){return '<button class="nr-varc" onclick="nrInsertVar(\''+v+'\')">'+v+'</button>';}).join('')+'</div>'+
                '<div class="nr-hint">Click a tag to drop it in — ProBid fills it with the real value when the alert sends.</div></div></div>'+
            '<div class="nr-step"><div class="nr-slbl"><span class="nr-n">4</span>Options</div>'+
              '<div class="nr-opt"><div class="nr-ot">⚡ Urgent — ignore the overnight text hold<div>This rule’s texts go out immediately even after 9pm. Use only for things that truly can’t wait.</div></div><button class="nr-switch sm'+(ru.urgent?'':' off')+'" onclick="nrFlag(\'urgent\',this)"></button></div>'+
              '<div class="nr-opt"><div class="nr-ot">Batch into a digest (noisy rules only)<div>For a high-volume, low-urgency rule: hold alerts and send one summary. Off by default — most rules fire instantly.</div></div><button class="nr-switch sm'+(ru.digest?'':' off')+'" onclick="nrFlag(\'digest\',this)"></button></div></div>'))+
        '<div class="nr-step"><div class="nr-summary" id="nr-b-summary"></div></div>'+
      '</div>'+
      '<div class="nr-bfoot">'+
        '<button class="nr-test" onclick="nrTest()">✈️ Send a test to me</button>'+
        (ru.id?'<button class="nr-btn danger" onclick="nrDeleteFromBuilder()">Delete</button>':'')+
        '<button class="nr-btn" onclick="nrCloseBuilder()">Cancel</button>'+
        '<button data-save-main class="nr-btn pri" id="nr-save-btn" onclick="nrSaveFromBuilder()">Save rule</button>'+
      '</div>';
    document.getElementById('nr-b-module').addEventListener('change',function(){ editing.module=this.value; if(modStatuses(this.value).indexOf(editing.status)<0) editing.status=''; renderBuilder(); });
    document.getElementById('nr-b-event').addEventListener('change',function(){ editing.event=this.value; renderBuilder(); });
    var st=document.getElementById('nr-b-status'); if(st) st.addEventListener('change',function(){ editing.status=this.value; updateSummary(); });
    document.getElementById('nr-b-name').addEventListener('input',function(){ editing.name=this.value; });
    var bs=document.getElementById('nr-b-subject'); if(bs) bs.addEventListener('input',function(){ editing.subject=this.value; });
    var bb=document.getElementById('nr-b-body'); if(bb) bb.addEventListener('input',function(){ editing.body=this.value; });
    updateSummary();
  }
  function recipRow(x,i){
    var isExt=x.cat==='ext';
    var ext = x.id==='ext_sms' ? 'name@outside.com or (555) 555-1234' : 'name@outside.com';
    var who = isExt
      ? '<span class="nr-who"><span class="nr-av ext">↗</span><input class="nr-extin" placeholder="'+ext+'" value="'+attr(x.extval)+'" oninput="nrSetExt('+i+',this.value)"></span>'
      : '<span class="nr-who"><span class="nr-av '+x.cat+'">'+esc(initials(x.label))+'</span>'+esc(x.label)+' <span class="nr-kind '+x.cat+'">'+CATMETA[x.cat]+'</span></span>';
    var bellDis = (x.cat==='cust'||x.cat==='ext');
    function tog(c,icon,lab){ var dis=(c==='bell'&&bellDis); return '<button class="nr-ctog'+(x.ch[c]?' on':'')+(dis?' dis':'')+'" '+(dis?'':'onclick="nrToggleCh('+i+',\''+c+'\')"')+'><span class="g">'+icon+'</span>'+lab+'<span class="mk">✓</span></button>'; }
    return '<div class="nr-recip">'+who+'<div class="nr-ctoggles">'+tog('email','✉️','Email')+tog('sms','💬','Text')+tog('bell','🔔','In-app')+'</div><button class="nr-rm" onclick="nrRmRecip('+i+')">✕</button></div>';
  }
  window.nrToggleCh=function(i,c){ editing.recipients[i].ch[c]=editing.recipients[i].ch[c]?0:1; document.getElementById('nr-b-recips').innerHTML=editing.recipients.map(recipRow).join(''); updateSummary(); };
  window.nrRmRecip=function(i){ editing.recipients.splice(i,1); document.getElementById('nr-b-recips').innerHTML=editing.recipients.map(recipRow).join(''); updateSummary(); };
  window.nrSetExt=function(i,v){ editing.recipients[i].extval=v; updateSummary(); };
  window.nrInsertVar=function(v){ var t=document.getElementById('nr-b-body'); if(!t) return; var s=t.selectionStart||t.value.length; t.value=t.value.slice(0,s)+v+t.value.slice(s); editing.body=t.value; t.focus(); };
  window.nrFlag=function(k,el){ editing[k]=!editing[k]; el.classList.toggle('off',!editing[k]); };
  function updateSummary(){
    var el=document.getElementById('nr-b-summary'); if(!el) return; var ru=editing;
    var names=(ru.recipients||[]).map(function(x){return x.cat==='ext'?(x.extval||'someone outside'):x.label;});
    var ch=channelsOf(ru),chs=[]; if(ch.email)chs.push('email'); if(ch.sms)chs.push('text'); if(ch.bell)chs.push('in-app');
    el.innerHTML='<span class="nr-sk">When</span> '+whenText(ru)+', <span class="nr-sk">notify</span> <b>'+esc(names.length?names.join(', '):'…')+'</b> <span class="nr-sk">by</span> <b>'+esc(chs.length?chs.join(' + '):'no channel yet')+'</b>.';
  }
  window.nrSaveFromBuilder=async function(){
    var ru=editing; if(!ru) return;
    if(!(ru.name||'').trim()) ru.name=mod(ru.module).label+' alert';
    var btn=document.getElementById('nr-save-btn'); if(btn){ btn.disabled=true; btn.textContent='Saving…'; }
    var ok=await nrSaveRule(ru);
    if(ok){ toast('Rule saved','success',2000); nrCloseBuilder(); renderList(); }
    else if(btn){ btn.disabled=false; btn.textContent='Save rule'; }
  };
  window.nrDeleteFromBuilder=async function(){
    var ru=editing; if(!ru||!ru.id) return;
    if (!(await showConfirm('Delete this notification rule?', { title:'Delete rule', okLabel:'Delete', danger:true }))) return;   // r370
    await nrDeleteRule(ru.id); toast('Rule deleted','info',2000); nrCloseBuilder(); renderList();
  };
  window.nrTest=function(){ toast('(Phase 1) A test of this alert will go to you — the logged-in user — once live sending is on in the next build.','info',4500); };

  // ---------- recipient picker ----------
  function picker(){ var p=document.getElementById('nr-picker'); if(!p){ p=document.createElement('div'); p.id='nr-picker'; p.className='nr-picker'; p.onclick=function(e){ if(e.target===p) nrClosePicker(); }; p.innerHTML='<div class="nr-pk" id="nr-pk"></div>'; document.body.appendChild(p); } return p; }
  function has(cat,id){ return (editing.recipients||[]).some(function(x){return x.cat===cat&&x.id===id;}); }
  window.nrOpenPicker=function(){
    pickSel={}; var pk=picker().querySelector('#nr-pk');
    pk.innerHTML='<div class="nr-pkh">Add recipients <span id="nr-pkcount"></span></div>'+
      '<input class="nr-in" id="nr-pksearch" placeholder="🔍  Search people, roles…" oninput="nrPkFilter(this.value)">'+
      catalog().map(function(grp){
        if(grp.cat==='ext'){
          return '<div class="nr-pkgrp"><div class="nr-pkg"><span class="nr-cdot2 '+grp.cat+'"></span>'+esc(grp.group)+'</div>'+
            grp.items.map(function(it){ return '<button class="nr-pki" data-lbl="'+attr((it.label||'').toLowerCase())+'" onclick="nrAddExt(\''+it.ext+'\')"><span class="nr-av ext">↗</span>'+esc(it.label)+'<span class="nr-pkd">Outside</span></button>'; }).join('')+'</div>';
        }
        return '<div class="nr-pkgrp"><div class="nr-pkg"><span class="nr-cdot2 '+grp.cat+'"></span>'+esc(grp.group)+'</div>'+
          grp.items.map(function(it){ var already=has(grp.cat,it.id);
            return '<label class="nr-pki chk" data-lbl="'+attr((it.label||'').toLowerCase())+'"><input type="checkbox"'+(already?' checked disabled':'')+' onchange="nrPkToggle(\''+grp.cat+'\',\''+attr(it.id)+'\',\''+attr(it.label).replace(/'/g,"\\'")+'\',this.checked)"><span class="nr-av '+grp.cat+'">'+esc(initials(it.label))+'</span>'+esc(it.label)+'<span class="nr-pkd">'+(already?'added':CATMETA[grp.cat])+'</span></label>'; }).join('')+'</div>';
      }).join('')+
      '<div class="nr-pkfoot"><button class="nr-btn pri" id="nr-pkadd" style="width:100%" onclick="nrApplyPicked()">Add selected</button></div>';
    picker().classList.add('show'); nrPkCount();
  };
  window.nrClosePicker=function(){ var p=document.getElementById('nr-picker'); if(p) p.classList.remove('show'); };
  window.nrPkToggle=function(cat,id,label,on){ var k=cat+':'+id; if(on) pickSel[k]={cat:cat,id:id,label:label}; else delete pickSel[k]; nrPkCount(); };
  function nrPkCount(){ var n=Object.keys(pickSel).length; var c=document.getElementById('nr-pkcount'); if(c) c.textContent=n?('· '+n+' selected'):''; var b=document.getElementById('nr-pkadd'); if(b) b.textContent=n?('Add '+n+' recipient'+(n>1?'s':'')):'Add selected'; }
  window.nrPkFilter=function(q){ q=(q||'').toLowerCase(); (document.querySelectorAll('#nr-pk .nr-pki')||[]).forEach(function(it){ it.style.display=(!q||(it.getAttribute('data-lbl')||'').indexOf(q)>=0)?'':'none'; }); (document.querySelectorAll('#nr-pk .nr-pkgrp')||[]).forEach(function(g){ var any=[].some.call(g.querySelectorAll('.nr-pki'),function(i){return i.style.display!=='none';}); g.style.display=any?'':'none'; }); };
  window.nrApplyPicked=function(){ Object.keys(pickSel).forEach(function(k){ var s=pickSel[k]; if(!has(s.cat,s.id)) editing.recipients.push(rcp(s.id,s.label,s.cat,{email:1},s.cat==='perm'?_permDefaults(s.id):'')); }); document.getElementById('nr-b-recips').innerHTML=editing.recipients.map(recipRow).join(''); updateSummary(); nrClosePicker(); };
  window.nrAddExt=function(kind){ editing.recipients.push(rcp(kind==='sms'?'ext_sms':'ext_email','','ext',kind==='sms'?{sms:1}:{email:1},'')); document.getElementById('nr-b-recips').innerHTML=editing.recipients.map(recipRow).join(''); updateSummary(); nrClosePicker(); };

  // ---------- access (points at the central permission) ----------
  window.nrOpenAccess=function(){
    var o=document.getElementById('nr-overlay2'); if(!o){ o=document.createElement('div'); o.id='nr-overlay2'; o.className='nr-overlay'; o.onclick=function(e){ if(e.target===o) o.classList.remove('show'); }; document.body.appendChild(o); }
    var roleIds=(typeof getRoles==='function')?getRoles():['owner','manager','back_office','estimator','lead_tech','helper_tech','project_manager','subcontractor'];
    o.innerHTML='<div class="nr-builder" style="max-width:480px"><div class="nr-bhead"><div style="flex:1;font-weight:700;font-size:16px">🔒 Who can manage notification rules</div><button class="nr-x" onclick="document.getElementById(\'nr-overlay2\').classList.remove(\'show\')">×</button></div>'+
      '<div class="nr-bbody"><p class="nr-hint" style="margin:10px 0 8px">This is <b>one permission</b> — <code>notifications.manage</code> — that lives in your central <b>Roles &amp; Permissions</b> matrix, right next to every other permission. Set it there, next to everything else — access is governed in one place, never per-feature. Owner always has it.</p>'+
      '<div class="nr-permkey">Permission · <code>notifications.manage</code> · across your configured roles</div>'+
      roleIds.map(function(r){ var lbl=(typeof getRoleLabel==='function')?getRoleLabel(r):r; var on=(r==='owner')||(typeof roleHasPermission==='function'&&roleHasPermission(r,'notifications.manage')); return '<div class="nr-accrow"><span class="nr-av role">◆</span><div class="nr-at"><b>'+esc(lbl)+'</b></div>'+(r==='owner'?'<span class="nr-locked">🔒 Always</span>':'<span class="nr-accstate">'+(on?'✓ can manage':'—')+'</span>')+'</div>'; }).join('')+
      '<button class="nr-addr" style="margin-top:12px" onclick="goPage&&goPage(\'settings\');document.getElementById(\'nr-overlay2\').classList.remove(\'show\')">Open Roles &amp; Permissions →</button></div></div>';
    o.classList.add('show');
  };

  // ---------- CSS (injected once) ----------
  function ensureCss(){
    if(_cssInjected) return; _cssInjected=true;
    var s=document.createElement('style'); s.id='nr-css';
    s.textContent = [
      '#page-notifrules,.nr-overlay,.nr-picker{--nra:#1565c0;--nrline:#e4ebf2;--nrink:#15314e;--nrink2:#5a7085;--nrbg:#f5f8fc;--nrcard:#fff}',
      '#nr-root{max-width:900px;margin:0 auto}',
      '.nr-health{background:#fff8e1;border:1px solid #ffe0a3;border-left:4px solid #f0a500;border-radius:10px;padding:12px 14px;margin:0 0 14px}',
      '.nr-health-h{font-weight:800;color:#8a5a00;font-size:14px;margin-bottom:3px}',
      '.nr-health-b{font-size:12.5px;color:#7a6020;margin-bottom:9px;max-width:680px}',
      '.nr-health-list{display:flex;flex-direction:column;gap:6px}',
      '.nr-dead-item{text-align:left;background:#fff;border:1px solid #ffe0a3;border-radius:8px;padding:7px 11px;cursor:pointer;font-size:13px;font-weight:700;color:#8a5a00}',
      '.nr-dead-item:hover{border-color:#f0a500;background:#fffdf7}',
      '.nr-dead-item span{font-weight:500;color:#9a7b3a}',
      '.nr-head{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start;margin-bottom:14px}',
      '.nr-h-t{flex:1;min-width:240px}.nr-h-t h2{margin:0 0 3px;font-size:22px;color:var(--nrink)}.nr-h-t p{margin:0;font-size:13px;color:var(--nrink2);max-width:620px}',
      '.nr-h-btns{display:flex;gap:8px;flex-wrap:wrap}',
      '.nr-btn{font-size:13px;font-weight:600;border-radius:9px;padding:9px 14px;cursor:pointer;border:1px solid var(--nrline);background:#fff;color:var(--nrink)}',
      '.nr-btn:hover{border-color:var(--nra)}.nr-btn.pri{background:var(--nra);border-color:var(--nra);color:#fff}.nr-btn.danger{color:#c62828;border-color:#f3c0c0;margin-right:auto}',
      '.nr-master{display:flex;align-items:center;gap:12px;background:#fff;border:1px solid var(--nrline);border-radius:12px;padding:13px 16px;margin-bottom:10px}',
      '.nr-mi{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:#e6f4ec;color:#15924e;font-size:17px}.nr-master.off .nr-mi{background:#fdf1e3;color:#b45309}',
      '.nr-mt{flex:1;min-width:0}.nr-mt b{font-size:14px;color:var(--nrink)}.nr-mt div{font-size:12px;color:var(--nrink2)}',
      '.nr-switch{width:44px;height:26px;border-radius:999px;background:#15924e;position:relative;flex:none;cursor:pointer;border:none;padding:0;transition:background .15s}.nr-switch.off{background:#9fb0bd}',
      '.nr-switch::after{content:"✓";position:absolute;top:3px;left:21px;width:20px;height:20px;border-radius:50%;background:#fff;transition:left .15s;box-shadow:0 1px 2px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#15924e}.nr-switch.off::after{left:3px;content:"✕";color:#8697a4}',
      '.nr-switch.sm{width:38px;height:22px}.nr-switch.sm::after{width:16px;height:16px;top:3px;left:19px;font-size:9px}.nr-switch.sm.off::after{left:3px}',
      '.nr-sched{display:flex;gap:10px;flex-wrap:wrap;background:#fff;border:1px solid var(--nrline);border-radius:12px;padding:12px 14px;margin-bottom:7px}',
      '.nr-sb{display:flex;align-items:center;gap:9px;font-size:12.5px;color:var(--nrink2);flex:1;min-width:190px}.nr-sb b{color:var(--nrink)}',
      '.nr-sbic{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;background:#f1f5f9;font-size:14px;flex:none}',
      '.nr-time{font-size:12.5px;padding:4px 7px;border:1px solid var(--nrline);border-radius:7px;background:#f1f5f9}',
      '.nr-note{font-size:11.5px;color:var(--nrink2);margin:0 2px 16px;line-height:1.55}',
      '.nr-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:11px}',
      '.nr-in{font-size:13px;color:var(--nrink);background:#f1f5f9;border:1px solid var(--nrline);border-radius:9px;padding:9px 11px}',
      '#nr-search{flex:1;min-width:200px}.nr-gb{font-size:12px;color:var(--nrink2);font-weight:600;display:inline-flex;align-items:center;gap:6px}.nr-gb select{font-size:12.5px;padding:7px 9px;border:1px solid var(--nrline);border-radius:8px;background:#fff}',
      '.nr-chips{display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin-bottom:14px}',
      '.nr-chip{font-size:12px;font-weight:600;border:1px solid var(--nrline);background:#fff;color:var(--nrink2);border-radius:20px;padding:5px 12px;cursor:pointer}.nr-chip:hover{border-color:var(--nra);color:var(--nra)}.nr-chip.on{background:var(--nra);border-color:var(--nra);color:#fff}',
      '.nr-cdiv{width:1px;height:18px;background:var(--nrline);margin:0 3px}',
      '.nr-grp .nr-gh{display:flex;align-items:center;gap:9px;margin:18px 2px 10px;cursor:pointer;user-select:none}.nr-ghic{font-size:15px}.nr-ght{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:var(--nrink2)}',
      '.nr-ghn{font-size:11px;font-weight:700;color:#8aa0b2;background:#f1f5f9;border-radius:10px;padding:1px 8px}.nr-ghc{margin-left:auto;color:#8aa0b2;transition:transform .2s}.nr-grp.collapsed .nr-ghc{transform:rotate(-90deg)}.nr-grp.collapsed .nr-gb-body{display:none}',
      '.nr-gb-body{display:flex;flex-direction:column;gap:11px}',
      '.nr-rule{position:relative;overflow:hidden;background:#fff;border:1px solid var(--nrline);border-radius:12px;padding:15px 16px;margin-bottom:11px;cursor:pointer;box-shadow:0 1px 2px rgba(15,30,46,.05)}.nr-rule:hover{border-color:var(--nra)}',
      '.nr-rule.off{background:#fbfcfd}.nr-rule.off::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:#cbd5df}',
      '.nr-offbadge{display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;background:#eef2f6;color:#7a8aa0;border:1px solid #dde5ec;border-radius:999px;padding:3px 9px}',
      '.nr-edit{position:absolute;top:14px;right:50px;border:none;background:#f1f5f9;color:var(--nrink2);width:28px;height:28px;border-radius:7px;cursor:pointer;font-size:13px}.nr-edit:hover{background:#e8f0fe;color:var(--nra)}',
      '.nr-rule .nr-switch.sm{position:absolute;top:15px;right:15px}',
      '.nr-rtop{display:flex;align-items:center;gap:11px}.nr-ric{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-size:16px;background:#f1f5f9}.nr-rname{font-weight:700;font-size:15px;color:var(--nrink)}',
      '.nr-rwhen{font-size:12.5px;color:var(--nrink2);margin:9px 0 0;padding-left:45px}.nr-rwhen b{color:var(--nrink)}',
      '.nr-rmeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:11px 0 0;padding-left:45px}.nr-chipwrap{display:flex;gap:6px;flex-wrap:wrap}.nr-chic{margin-left:auto;display:inline-flex;gap:5px;flex-wrap:wrap}',
      '.nr-chpill{display:inline-flex;align-items:center;gap:4px;font-size:10px;font-weight:700;background:#e8f0fe;color:var(--nra);border:1px solid #d3e2fb;border-radius:999px;padding:2px 8px 2px 6px}.nr-chpill .i{font-size:11px;line-height:1}',
      '.nr-chipr{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;border-radius:7px;padding:3px 8px}.nr-chipr .nr-cdot{width:7px;height:7px;border-radius:2px}',
      '.nr-chipr.team{color:#1565c0;background:#e8f0fe}.nr-chipr.team .nr-cdot{background:#1565c0}.nr-chipr.role{color:#7c3aed;background:#f0e9fe}.nr-chipr.role .nr-cdot{background:#7c3aed}',
      '.nr-chipr.ctx{color:#0e8aa6;background:#e2f4f8}.nr-chipr.ctx .nr-cdot{background:#0e8aa6}.nr-chipr.cust{color:#c2710c;background:#fbeedb}.nr-chipr.cust .nr-cdot{background:#c2710c}.nr-chipr.ext{color:#d6332b;background:#fde9e8}.nr-chipr.ext .nr-cdot{background:#d6332b}',
      '.nr-empty,.nr-noaccess{text-align:center;color:var(--nrink2);font-size:13px;padding:28px 16px;border:1.5px dashed var(--nrline);border-radius:12px;background:#fff}.nr-noaccess div{font-size:12px;margin-top:6px}',
      // overlays
      '.nr-overlay,.nr-picker{position:fixed;inset:0;background:rgba(12,19,27,.5);z-index:9000;display:none;align-items:flex-start;justify-content:center;padding:24px 14px;overflow:auto}',
      '.nr-overlay.show,.nr-picker.show{display:flex}.nr-picker{align-items:flex-end}@media(min-width:620px){.nr-picker{align-items:center}}',
      '.nr-builder{background:#fff;border-radius:16px;box-shadow:0 14px 44px rgba(0,0,0,.3);width:100%;max-width:620px;margin:auto}',
      '.nr-bhead{display:flex;align-items:center;gap:10px;padding:16px 18px;border-bottom:1px solid var(--nrline)}.nr-bname{flex:1;min-width:0;font-size:16px;font-weight:700;border:none;padding:4px 2px;color:var(--nrink)}.nr-bname:focus{outline:none;border-bottom:2px solid var(--nra)}',
      '.nr-x{border:none;background:#f1f5f9;color:var(--nrink2);width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:17px}',
      '.nr-bbody{padding:6px 18px 2px}.nr-step{padding:16px 0;border-bottom:1px solid #eef3f8}.nr-step:last-child{border-bottom:none}',
      '.nr-slbl{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:var(--nra);margin-bottom:11px}.nr-n{width:19px;height:19px;border-radius:5px;background:#e8f0fe;display:grid;place-items:center;font-size:11px}',
      '.nr-row{display:flex;gap:9px;flex-wrap:wrap}.nr-row select{flex:1;min-width:120px;font-size:13.5px;padding:9px 11px;border:1px solid var(--nrline);border-radius:9px;background:#f1f5f9;cursor:pointer}',
      '.nr-modetog{display:inline-flex;background:#f1f5f9;border-radius:9px;padding:3px;gap:3px;margin:12px 0 2px}.nr-mt{font-size:12.5px;font-weight:600;border:none;background:none;color:var(--nrink2);padding:6px 13px;border-radius:7px;cursor:pointer}.nr-mt.on{background:#fff;color:var(--nrink);box-shadow:0 1px 2px rgba(0,0,0,.08)}',
      '.nr-simplenote{font-size:12.5px;color:var(--nrink2);background:#f1f5f9;border-radius:9px;padding:11px 13px;line-height:1.5}',
      '.nr-recip{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:10px 11px;border:1px solid var(--nrline);border-radius:10px;margin-bottom:8px}',
      '.nr-who{display:inline-flex;align-items:center;gap:7px;font-weight:600;font-size:13px}.nr-av{width:24px;height:24px;border-radius:6px;display:grid;place-items:center;font-size:11px;font-weight:700;flex:none;color:#fff}',
      '.nr-av.team{background:#1565c0}.nr-av.role{background:#7c3aed}.nr-av.ctx{background:#0e8aa6}.nr-av.cust{background:#c2710c}.nr-av.ext{background:#d6332b}',
      '.nr-kind{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:5px;color:#fff;opacity:.9}.nr-kind.team{background:#1565c0}.nr-kind.role{background:#7c3aed}.nr-kind.ctx{background:#0e8aa6}.nr-kind.cust{background:#c2710c}.nr-kind.ext{background:#d6332b}',
      '.nr-extin{flex:1;min-width:120px;font-size:12.5px;padding:6px 9px;border:1px solid var(--nrline);border-radius:7px}',
      '.nr-ctoggles{display:flex;gap:5px;margin-left:auto;flex-wrap:wrap}',
      '.nr-ctog{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;border:1.5px solid var(--nrline);background:#fff;color:#9aabbb;border-radius:999px;padding:5px 11px 5px 9px;cursor:pointer;user-select:none;transition:.12s}',
      '.nr-ctog .g{filter:grayscale(1) opacity(.4);font-size:12px;line-height:1}.nr-ctog .mk{font-size:10px;opacity:0}',
      '.nr-ctog.on{background:var(--nra);border-color:var(--nra);color:#fff}.nr-ctog.on .g{filter:none}.nr-ctog.on .mk{opacity:1}.nr-ctog.dis{opacity:.4;cursor:not-allowed}',
      '.nr-rm{border:none;background:none;color:#8aa0b2;cursor:pointer;font-size:14px}.nr-rm:hover{color:#c62828}',
      '.nr-addr{font-size:13px;font-weight:600;color:var(--nra);background:#e8f0fe;border:none;border-radius:9px;padding:9px 13px;cursor:pointer;margin-top:2px}',
      '.nr-fld{margin-bottom:10px}.nr-fld label{display:block;font-size:11.5px;font-weight:600;color:var(--nrink2);margin-bottom:5px}.nr-fld .nr-in,.nr-fld textarea{width:100%}.nr-fld textarea{min-height:66px;resize:vertical;font-family:inherit;font-size:13.5px;border:1px solid var(--nrline);border-radius:9px;padding:9px 11px;background:#f1f5f9;line-height:1.5}',
      '.nr-vars{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}.nr-varc{font-size:11px;font-weight:600;font-family:ui-monospace,monospace;color:#0e8aa6;background:#e2f4f8;border:none;border-radius:6px;padding:4px 8px;cursor:pointer}',
      '.nr-hint{font-size:11.5px;color:#8aa0b2;margin-top:6px}.nr-opt{display:flex;align-items:center;gap:10px;padding:8px 0}.nr-ot{flex:1;min-width:0;font-size:13px;color:var(--nrink)}.nr-ot div{font-size:11.5px;color:var(--nrink2)}',
      '.nr-summary{background:#e8f0fe;border-radius:10px;padding:12px 14px;font-size:13.5px;color:var(--nrink);line-height:1.55}.nr-summary .nr-sk{color:#8aa0b2;font-weight:600}.nr-summary b{color:var(--nra)}',
      '.nr-bfoot{display:flex;gap:9px;align-items:center;padding:14px 18px;border-top:1px solid var(--nrline);position:sticky;bottom:0;background:#fff;border-radius:0 0 16px 16px}.nr-test{margin-right:auto;font-size:12.5px;color:var(--nrink2);background:none;border:none;cursor:pointer}.nr-test:hover{color:var(--nra)}',
      '.nr-pk{background:#fff;border-radius:16px 16px 0 0;box-shadow:0 14px 44px rgba(0,0,0,.3);width:100%;max-width:620px;max-height:78vh;overflow:auto;padding:14px 0 16px}@media(min-width:620px){.nr-pk{border-radius:16px;max-height:84vh}}',
      '.nr-pkh{font-size:14px;font-weight:700;padding:4px 18px 4px}#nr-pkcount{color:#8aa0b2;font-weight:500;font-size:12px}#nr-pksearch{width:calc(100% - 36px);margin:6px 18px 8px}',
      '.nr-pkgrp{padding:10px 18px 2px}.nr-pkg{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#8aa0b2;margin-bottom:7px;display:flex;align-items:center;gap:6px}.nr-cdot2{width:9px;height:9px;border-radius:3px}.nr-cdot2.team{background:#1565c0}.nr-cdot2.role{background:#7c3aed}.nr-cdot2.ctx{background:#0e8aa6}.nr-cdot2.cust{background:#c2710c}.nr-cdot2.ext{background:#d6332b}',
      '.nr-pki{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:none;background:none;cursor:pointer;padding:9px 8px;border-radius:9px;font-size:13.5px;color:var(--nrink)}.nr-pki:hover{background:#f1f5f9}.nr-pki.chk{cursor:pointer}.nr-pki input{width:18px;height:18px;flex:none;margin:0 2px 0 4px}.nr-pki input:disabled{opacity:.5}.nr-pkd{font-size:11.5px;color:var(--nrink2);margin-left:auto}',
      '.nr-pkfoot{padding:12px 18px 2px}',
      '.nr-permkey{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#8aa0b2;margin:2px 0 8px}.nr-overlay code,#nr-root code{font-family:ui-monospace,monospace;font-size:11.5px;background:#f1f5f9;border:1px solid var(--nrline);border-radius:5px;padding:1px 6px;color:var(--nrink2);text-transform:none;letter-spacing:0}',
      '.nr-accrow{display:flex;align-items:center;gap:11px;padding:11px 0;border-bottom:1px solid #eef3f8}.nr-accrow:last-of-type{border-bottom:none}.nr-at{flex:1}.nr-at b{font-size:13.5px}.nr-locked{font-size:11px;color:#8aa0b2}.nr-accstate{font-size:12px;color:var(--nrink2)}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // expose entry point
  window.renderNotifRulesPage = renderNotifRulesPage;
})();
