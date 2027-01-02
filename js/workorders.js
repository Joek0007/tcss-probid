// ============================================================
// TCSS ProBid V9 — Work Orders Module
// ============================================================

// ---- CONSTANTS ----
var WO_STATUSES = [
  {id:'NEW',                                         color:'#ddd8d8',open:true, mobile:true, notStarted:true },   // r397: nothing on it yet
  {id:'Scheduled',                                   color:'#2196f3',open:true, mobile:true, notStarted:true },
  {id:'OPEN',                                        color:'#4a86e8',open:true, mobile:true },
  {id:'Open- "In Progress"',                         color:'#4a86e8',open:true, mobile:true, workStarted:true },   // r397: first minute of time → here
  {id:'Open -- Waiting on Customer',                 color:'#928b8b',open:true, mobile:true },
  {id:'Open -- Action Needed',                       color:'#ffff00',open:true, mobile:true },
  {id:'On Hold',                                     color:'#ff9800',open:true, mobile:true },
  {id:'Open -- QUOTE NEEDED',                        color:'#980000',open:true, mobile:false},
  {id:'Open -- Part(s) Needed',                      color:'#f9d1ee',open:true, mobile:true },
  {id:'Open -- Part(s) Ordered',                     color:'#e57ec8',open:true, mobile:false},
  {id:'Open -- Part(s) Received -- Partial',         color:'#ffffff',open:true, mobile:false},
  {id:'Open -- Part(s) Received -- Complete',        color:'#a52fea',open:true, mobile:false},
  {id:'Open -- Ready For Review',                    color:'#f73e3e',open:true, mobile:false, techDone:true},
  {id:'Open -- Ready For Pricing',                   color:'#f6c636',open:true, mobile:false},
  {id:'Open -- Partial Invoice (Please Create One)', color:'#ee8b67',open:true, mobile:false},
  {id:'Open -- Partial Invoice Sent (MAILED)',       color:'#7bf363',open:true, mobile:false},
  {id:'Open -- Partial Invoice Sent (By E-MAIL)',    color:'#93c47d',open:true, mobile:false},
  {id:'*** RMA ***',                                 color:'#78c9f9',open:true, mobile:true },
  {id:'BILLED',                                      color:'#fd881a',open:false,mobile:false},
  {id:'Invoice Sent (MAILED)',                       color:'#0dbc0a',open:false,mobile:false},
  {id:'Invoice Sent (By E-MAIL)',                    color:'#0dbc0a',open:false,mobile:false},
  {id:'No Charge',                                   color:'#46f4af',open:false,mobile:false},
  {id:'No Charge -- (Rental System)',                color:'#46f4af',open:false,mobile:false},
  {id:'No Charge -- (Warranty)',                     color:'#e6b8af',open:false,mobile:false},
  {id:'Partial Invoice -- FINAL Invoice (MAILED)',   color:'#0dbc0a',open:false,mobile:false},
  {id:'Partial Invoice -- FINAL Invoice (BY E-MAIL)',color:'#0dbc0a',open:false,mobile:false},
  {id:'Void',                                        color:'#00ffff',open:false,mobile:false},
  {id:'Void (Q-Books Invoice Voided)',               color:'#00ffff',open:false,mobile:false},
];


// ── WO/Job Unification ────────────────────────────────────────────────────
// Work Orders ARE jobs. These helpers let existing code work with WOs
// wherever it previously used DB.jobs.

function _woToJob(wo) {
  if (!wo) return null;
  var techs = (wo.assignedTechs||[]).map(function(t){
    return typeof t==='string' ? t : (t.name||t.full_name||'');
  }).filter(Boolean);
  return {
    id:            wo.id,
    woId:          wo.id,
    woNumber:      wo.woNumber || '',
    name:          (typeof stripHtmlToText==='function' ? stripHtmlToText(wo.description) : (wo.description||'')) || wo.woNumber || 'Work Order',
    customer:      wo.customerName || '',
    customerName:  wo.customerName || '',
    address:       [wo.siteAddr, wo.siteCity, wo.siteState].filter(Boolean).join(', '),
    siteAddr:      wo.siteAddr || '',
    siteCity:      wo.siteCity || '',
    siteState:     wo.siteState || '',
    status:        wo.status || 'Open',
    scheduledDate: wo.scheduledDate || wo.dateRequested || '',
    scheduledTime: wo.scheduledTime || '',
    estLaborHours: wo.estLaborHours || wo.scheduledDuration || 4,
    assignedTechs: techs,
    assignedTo:    techs[0] || '',
    crew:          techs.map(function(n,i){ return {techName:n, role:i===0?'lead':'helper'}; }),
    gpsAnchor:     wo.gpsAnchor || null,
    siteId:        wo.siteId || '',              // GPS step 1: the job's stored location (jobSiteAnchor reads these)
    siteLat:       wo.siteLat, siteLng: wo.siteLng, siteRadiusFt: wo.siteRadiusFt, siteGeofence: wo.siteGeofence || '',
    priority:      wo.priority || 'Normal',
    _isWO:         true
  };
}

// Returns all active (non-closed) WOs as job-compatible objects
function _getActiveWOsAsJobs() {
  return (DB.workOrders||[])
    .filter(function(w){
      if (w.deleted) return false;
      // r14: use the AUTHORITATIVE status model (_getWOStatusDef), not a substring blacklist.
      // The old filter only screened billed/void/closed/complete, so legacy-import statuses that
      // don't contain those words — "Invoiced" (6,391 finished WOs) and "No Charge" (671) — were
      // counted as active and flooded Active Jobs / dispatch / calendar / dashboard. _getWOStatusDef
      // knows every finished status is closed (not in the open list => open:false), and an empty
      // status (brand-new WO) stays open, so nothing genuinely open is hidden.
      return _getWOStatusDef(w.status).open;
    })
    .map(_woToJob);
}

// Returns WOs assigned to a specific tech as job-compatible objects
function _getMyWOsAsJobs(techName) {
  var name = (techName||'').toLowerCase().trim();
  _ensureWOHandoffSeed();
  if (typeof _ensureWOStatusSeedExtras === 'function') _ensureWOStatusSeedExtras();
  _ensureWOAutoOpenSeed();   // r397
  _ensureWOBuiltInSeed();    // r443
  return (DB.workOrders||[])
    .filter(function(w){
      // r14: authoritative open check (was w.status==='Billed'||'Void', which missed Invoiced/No Charge/etc.)
      if (w.deleted || !_getWOStatusDef(w.status).open) return false;
      // r67: once handed off to the office (techDone status), it leaves the field clock's job list too.
      if (_woHiddenFromFieldByHandoff(w.status)) return false;
      return (w.assignedTechs||[]).some(function(t){
        var n=(typeof t==='string'?t:(t.name||t.full_name||'')).toLowerCase().trim();
        return n===name;
      });
    })
    .map(_woToJob);
}

// Find a job-compatible object by ID — checks both DB.jobs and DB.workOrders
function _findJobOrWO(id) {
  if (!id) return null;
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===id; });
  if (wo) return _woToJob(wo);
  return (DB.jobs||[]).find(function(j){ return j.id===id; }) || null;
}

// Always look up statuses from settings first, fall back to hardcoded
function _getWOStatuses() {
  return (DB.woSettings&&DB.woSettings.statuses&&DB.woSettings.statuses.length)
    ? DB.woSettings.statuses : WO_STATUSES;
}
// r68 — a handful of ACTIVE statuses come from the dispatch/jobs side (Scheduled, In Progress, On
// Hold, Paused) and were never added to the WO status list. Without this they fall through to the
// "unknown ⇒ closed" rule below and get HIDDEN from the assigned field tech (Lisa tagged the pretend
// tech on 6 "Scheduled" WOs; the text fired and the rows synced, but her app filed them as closed).
// Recognize this known-active set as open so techs see their assigned work and the orders count as
// active. Everything else unknown stays closed — legacy Invoiced/Completed/Closed imports must NOT
// resurface as open.
var _ACTIVE_UNLISTED_RE = /^(scheduled|in\s*progress|on\s*hold|paused)$/i;
function _getWOStatusDef(statusId) {
  // Empty status = a brand-new WO still being created → treat as open.
  if (!statusId) return {color:'#e0e0e0',open:true};
  var list = _getWOStatuses();
  // A status NOT in the configured list is treated as CLOSED (see note above) — except the known
  // active dispatch statuses, which are open. Every configured open status (Open/OPEN/NEW) IS in the
  // list (matched case-insensitively), so unknown→closed cannot hide a real configured-open WO.
  var found = list.find(function(s){
    return s.id===statusId || s.id.toLowerCase()===statusId.toLowerCase();
  });
  if (found) return found;
  if (_ACTIVE_UNLISTED_RE.test(String(statusId).trim())) return {color:'#1565c0',open:true};
  return {color:'#e0e0e0',open:false};
}

// ============================================================
// WS-1 (r73) — ONE status system. Every write to wo.status goes through setWOStatus(),
// which only ever stores a CONFIGURED status id. The legacy "jobs" Title-Case vocabulary
// (Scheduled/In Progress/On Hold/Paused/Complete/Closed/Invoiced/Parts Needed + New/Open case
// variants) that ~15 call sites used to write straight onto the work order is mapped here to its
// configured equivalent, so an off-list status can never be minted again. Scheduled + On Hold are
// now REAL configured statuses (Joe approved 2026-11-05), so they resolve to themselves.
// The _ACTIVE_UNLISTED_RE band-aid stays as a transition backstop: until every device is on r73+,
// an old client can still write a ghost literal, and the backstop keeps such a WO visible (open)
// instead of hidden-as-closed. It becomes inert once the fleet is updated + data is normalized.
var _WO_STATUS_ALIASES = {
  'new':'NEW',
  'open':'Open- "In Progress"',
  'in progress':'Open- "In Progress"',
  'in-progress':'Open- "In Progress"',
  'scheduled':'Scheduled',
  'paused':'On Hold',
  'on hold':'On Hold',
  'on-hold':'On Hold',
  'parts needed':'Open -- Part(s) Needed',
  'part(s) needed':'Open -- Part(s) Needed',
  'complete':'Open -- Ready For Office-Review',
  'completed':'Open -- Ready For Office-Review',
  'invoiced':'Invoice Sent (By E-MAIL)',
  'invoiced (mailed)':'Invoice Sent (MAILED)',   // r649: a printed invoice
  'closed':'BILLED'
};
// Resolve any raw status string to a canonical configured id. Configured match (exact or
// case-insensitive) wins first; then the alias map; unknown values are left untouched (the display
// backstop handles them) — we never invent a status that isn't configured.
function _normalizeWOStatusId(raw){
  if (raw == null || raw === '') return raw;
  var list = _getWOStatuses();
  var hit = list.find(function(s){ return s.id===raw || (s.id||'').toLowerCase()===String(raw).toLowerCase(); });
  if (hit) return hit.id;
  var alias = _WO_STATUS_ALIASES[String(raw).trim().toLowerCase()];
  if (alias) {
    var h2 = list.find(function(s){ return s.id===alias || (s.id||'').toLowerCase()===alias.toLowerCase(); });
    return h2 ? h2.id : alias;
  }
  return raw;
}
// THE chokepoint. Normalizes, assigns, audits, and (by default) saves + pushes. Callers that do
// their own combined cloud write (e.g. _saveJobToWO, createInvoiceFromWO) pass {noSave:true,noPush:true}
// and push the normalized wo.status themselves.
function setWOStatus(wo, raw, opts){
  opts = opts || {};
  if (!wo) return null;
  var id   = _normalizeWOStatusId(raw);
  var prev = wo.status;
  wo.status = id;
  // r446: closing a work order (to a status set Open:off) stamps its closed date if it has none — the status
  // dropdown / list badge used to close orders with no date (only the full Save stamped it).
  try { if (prev !== id && !wo.dateClosed && typeof _getWOStatusDef === 'function' && _getWOStatusDef(id).open === false && _getWOStatusDef(prev||'').open !== false)
          wo.dateClosed = (typeof getTodayISO === 'function') ? getTodayISO() : new Date().toISOString().slice(0,10); } catch(e){}
  if (prev !== id && typeof auditWOStatus === 'function') {
    try { auditWOStatus(wo.id, wo.woNumber || '', prev, id); } catch(e){}
  }
  if (!opts.noSave && typeof saveDB === 'function') { try { saveDB(); } catch(e){} }
  if (!opts.noPush && typeof _pushWOToCloud === 'function') { try { _pushWOToCloud(wo); } catch(e){} }
  return id;
}
// One-time seed so existing installs gain the two new configured statuses (Scheduled, On Hold) if
// their saved list predates r73. Idempotent (skips by id) and syncs via woSettings; the cloud copy
// is also updated directly at deploy so the whole fleet gets them immediately.
function _ensureWOStatusSeedExtras(){
  if (!DB.woSettings) return;
  var list = DB.woSettings.statuses;
  if (!Array.isArray(list) || !list.length) return;   // settings not loaded yet — retry later
  if (DB.woSettings._ws1StatusSeeded) return;
  function has(id){ return list.some(function(s){ return s && (s.id===id || (s.id||'').toLowerCase()===id.toLowerCase()); }); }
  function idx(re){ for (var i=0;i<list.length;i++){ if (list[i] && re.test(list[i].id||'')) return i; } return -1; }
  var changed = false;
  if (!has('Scheduled')) {
    var ni = idx(/^new$/i);
    var sched = {id:'Scheduled', color:'#2196f3', open:true, mobile:true};
    if (ni >= 0) list.splice(ni+1, 0, sched); else list.unshift(sched);
    changed = true;
  }
  if (!has('On Hold')) {
    var ai = idx(/action\s*needed/i);
    var hold = {id:'On Hold', color:'#ff9800', open:true, mobile:true};
    if (ai >= 0) list.splice(ai+1, 0, hold); else list.push(hold);
    changed = true;
  }
  DB.woSettings._ws1StatusSeeded = true;
  if (changed) {
    try { if (typeof saveDB==='function') saveDB(); } catch(e){}
    try { if (typeof _settingsMergePush==='function') _settingsMergePush(); } catch(e){}
  }
}

// ============================================================
// r54 — WO status workflow: field statuses, auto In-Progress, closed=locked + reopen
// ============================================================
// The statuses the current user may SET: full list with wo.change_status (office); only the mobile-flagged
// ones with wo.status_field (field tech); none otherwise.
function _statusesSettableByUser(){
  var all = _getWOStatuses();
  if (typeof hasPermission !== 'function') return all;
  if (hasPermission('wo.change_status')) return all;
  if (hasPermission('wo.status_field'))  return all.filter(function(s){ return !!s.mobile; });
  return [];
}
// A closed status locks the WO to view-only; reopening needs wo.reopen. r55: lock ONLY on a status that is
// EXPLICITLY configured open:false in settings — never on an orphan/legacy value that isn't in the list.
// (_getWOStatusDef treats any unknown status as closed for filtering; but ~473 legacy WOs carry orphan
// statuses like "Invoiced"/"Completed"/"OPEN" that aren't in the list — locking those would wrongly freeze
// active and historical orders. Lock is for the deliberately-configured closed statuses only.)
function _isWOLocked(wo){
  if (!wo || !wo.status) return false;
  var st = String(wo.status);
  var def = _getWOStatuses().find(function(s){ return s.id===st || (s.id||'').toLowerCase()===st.toLowerCase(); });
  return !!(def && def.open === false);
}
// r366 — a CLOSED (view-only) work order must not take changes to its money/labor/parts/checklist. Before r366 only status,
// Save and one edit path checked the lock: on staging 2026-12-04 a $1.23 expense was added to closed WO-970360 through the
// Expenses tab and reached the DB. Every child write calls this first; Re-open (wo.reopen) is the one way back in.
// Comments, field documents and Print stay allowed (notes/attachments after close are normal).
function _woChildWriteBlocked(woId, what){
  try {
    var wo = woId ? (DB.workOrders||[]).find(function(w){ return w.id===woId; }) : null;
    if (wo && _isWOLocked(wo)) {
      if (typeof showToast==='function') showToast('This work order is closed — reopen it to change '+(what||'it'), 'error', 4000);
      return true;
    }
  } catch(e){}
  return false;
}
// Grey out the action controls of the tab just drawn on a closed WO (the 360 ms open-time lock never saw tab content).
var _WO_LOCK_ACTIONS = /addWOExpense|editWOExpense|deleteWOExpense|addWOPart|deleteWOPart|useReservedPart|releaseReservedPart|addWOChecklistItem|deleteWOChecklistItem|toggleWOChecklistItem|addWOLaborEntry|deleteWOLabor|openEditTimeEntry|openManualTimeEntry|woRemoveTech|saveFieldLogEntry|openFieldLogEntry|openWOAddItem|woStartTimer|_woeAttach|woeReceipt/;
function _woLockTabActions(){
  try {
    var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
    var locked = !!(wo && _isWOLocked(wo));
    _woClockRender();   // r440: the one time clock, from the work order
    if (!locked) return;
    var content = document.getElementById('wo-tab-content'); if (!content) return;
    if (_woTab==='comments' || _woTab==='photos') return;          // notes + documents stay open
    content.querySelectorAll('input,select,textarea').forEach(function(el){ el.disabled = true; el.style.background='#f5f5f5'; });
    content.querySelectorAll('button,[onclick],[onchange]').forEach(function(el){
      var h = (el.getAttribute('onclick')||'') + (el.getAttribute('onchange')||'') + (el.getAttribute('data-action')||'');
      if (_WO_LOCK_ACTIONS.test(h)) { el.disabled = true; el.style.opacity='.45'; el.style.pointerEvents='none'; el.title='Closed — reopen to change'; }
    });
  } catch(e){}
}
// r56: is this status a FINISHED one (closed/voided/invoiced) that should drop off a field tech's active
// list? New / anything starting "Open" / RMA stay (active, even legacy orphans like "OPEN"); otherwise a
// configured-or-legacy closed status (Void, Invoiced, Completed, Closed, Billed, No Charge) counts finished.
function _woStatusIsFinished(status){
  var st = (status||'').trim(); if (!st) return false;
  var low = st.toLowerCase();
  if (low==='new' || (typeof _woIsNewStatus==='function'?_woIsNewStatus:function(x){return String(x||'').trim().toLowerCase()==='new';})(st) || low.indexOf('open')===0 || /rma/i.test(st)) return false;
  return _getWOStatusDef(st).open === false;
}

// ============================================================
// r67 — "Hand-off to office" visibility (Dawn's rule, owner-configurable).
// A status flagged `techDone:true` means a WO sitting in it has LEFT the field tech's hands (e.g.
// "Ready For Office-Review"). When the company setting woSettings.hideTechDone is on (the DEFAULT),
// such a WO drops off field techs' queues — the WO list AND the clock job dropdown — until the office
// moves it back to an active status (any open status), at which point it reappears. Turn the setting
// off and the whole behavior is gone (techs keep seeing everything, as before). Nothing is hardcoded
// to a status name: the owner flags which status(es) are the hand-off point in WO Status settings.
// ============================================================
function _woHideTechDoneOn(){ return !(DB.woSettings && DB.woSettings.hideTechDone === false); }  // default ON
// r234: current WO's brand from the Issue-under picker (set even when locked), fallback TCSS.
function _woBrand(){ var el=document.getElementById('wo-brand'); return (el && el.value==='DCC') ? 'DCC' : 'TCSS'; }
// r319: switching a work order TCSS↔DCC moves its labor rate to the new brand's Standard rate when the
// current rate is a standard one (or blank) — a custom rate is kept. Saves with the WO's normal Save.
function onWOBrandChange(){
  var el = document.getElementById('wo-labor-rate');
  if (!el || typeof companyLaborRate!=='function') return;
  var nr = companyLaborRate(_woBrand(),'Standard');
  var cur = el.value;
  if (cur==='' || (_isStdLaborRate(cur) && Math.abs(parseFloat(cur)-nr)>=0.005)) {
    el.value = nr;
    if (typeof showToast==='function') showToast('Labor rate set to $'+_fmtRate(nr)+'/hr ('+_woBrand()+' standard)','info',3000);
  }
}
window.onWOBrandChange=onWOBrandChange;
// r522 (Joe 12/17): where a work order's company ("Issue under") comes from — decided when it is made, fixed after.
//   change order → its parent's company · from a quote → the quote's company · otherwise → the customer's company.
// Returns null when nothing decides it yet (no customer picked). Moving a customer later changes only NEW work.
function _woCompanyFor(ctx){
  ctx = ctx || {};
  function ok(b){ return (b==='DCC'||b==='TCSS') ? b : null; }
  var par = ctx.parentWoId ? (DB.workOrders||[]).find(function(w){ return w.id===ctx.parentWoId; }) : null;
  if (par && ok(par.brand)) return par.brand;
  var q = ctx.quoteId ? (DB.quotes||[]).find(function(x){ return x.id===ctx.quoteId; }) : null;
  if (q) return ok(q.brand) || 'TCSS';   // a quote with no company was a TCSS quote
  var cu = ctx.customerId ? (DB.customers||[]).find(function(c){ return String(c.id)===String(ctx.customerId); }) : null;
  return cu ? (ok(cu.ownerCo) || 'TCSS') : null;
}
window._woCompanyFor=_woCompanyFor;
// Show the work order's company as a fixed label with the reason; re-price a standard labor rate when it changes.
function _woShowCompany(brand, why, reprice){
  var before = _woBrand();
  if (typeof _brandLockFor==='function') _brandLockFor('wo', brand, why);
  if (reprice && brand && brand!==before) onWOBrandChange();
}
function _woStatusIsHandoff(statusId){ var d = _getWOStatusDef(statusId); return !!(d && d.techDone); }
function _woHiddenFromFieldByHandoff(statusId){ return _woHideTechDoneOn() && _woStatusIsHandoff(statusId); }
// Is THIS user a field-scoped viewer who should lose handed-off WOs? Helper + lead techs (Joe's call,
// 2026-11-04), or any non-owner restricted to their assigned WOs. Office/manager/owner are unaffected.
// r443 (Joe 2026-12-08): field people open a work order straight on the Field Log tab; the office keeps Labor.
// Field = can set field statuses but not every status (the same line the status list uses) — by permission, not role name.
function _woOpensOnFieldLog(){
  if (typeof hasPermission !== 'function') return false;
  return hasPermission('wo.status_field') && !hasPermission('wo.change_status');
}
function _woUserIsFieldScoped(){
  if (!_currentUser) return false;
  var r = _currentUser.role;
  if (r === 'owner') return false;
  if (r === 'helper_tech' || r === 'lead_tech') return true;
  return (typeof hasPermission === 'function' && hasPermission('wo.view_assigned_only'));
}
// #4 (Dawn): should THIS status be hidden from a field-scoped user's filters (quick-filter chips +
// status dropdown)? Office-only statuses (mobile===false) — Ready For Review/Pricing, Invoice Sent,
// Void, etc. — are out of a tech's world. Shared by both filter builders so they never drift.
function _woStatusHiddenFromFieldFilter(s){ return _woUserIsFieldScoped() && !!s && s.mobile === false; }
// #4a (Dawn): the quick-filter CHIPS hide one more thing than the dropdown does — the hand-off status
// (techDone:true). A company's "Ready For Office-Review" is configured mobile:true (a tech MUST be able
// to SET it to hand a job back), yet once set the WO leaves the tech's list, so a chip to FILTER by it
// points at nothing and shouldn't appear for a field user. This is chips-only: the status DROPDOWN keeps
// techDone statuses so a tech can still set the hand-off. Keyed on techDone, not mobile, precisely because
// the configured hand-off status is mobile:true.
function _woStatusHiddenFromFieldChip(s){
  if (!s) return false;
  if (_woStatusHiddenFromFieldFilter(s)) return true;      // office-only (mobile:false) — hidden from both
  return _woUserIsFieldScoped() && s.techDone === true;    // hand-off status — hidden from field CHIPS only
}
// One-time seed for installs whose woSettings.statuses predate the techDone flag: best-effort flag the
// office-review status (matches "Ready For Review" and "Ready For Office-Review"). Owner can change it
// in WO Status settings. Only runs once a real status list is loaded; the result syncs via woSettings.
function _ensureWOHandoffSeed(){
  if (!DB.woSettings || DB.woSettings._handoffSeeded) return;
  var list = DB.woSettings.statuses;
  if (!Array.isArray(list) || !list.length) return;   // settings not loaded yet — retry on a later call
  var anyFlag = list.some(function(s){ return s && s.techDone != null; });
  if (!anyFlag) {
    list.forEach(function(s){ if (s && /ready\s*for\s*(office[-\s]*)?review/i.test(s.id || '')) s.techDone = true; });
  }
  DB.woSettings._handoffSeeded = true;
}
// r397 (Joe 2026-12-06): "from the minute time is put against it, show it as open — automatic". Two flags on the status
// list say which statuses mean "nothing on it yet" (notStarted) and which one it jumps to (workStarted). The DATABASE
// applies the rule however the time arrives (fn_wo_auto_open triggers); the app uses the same flags for the instant
// on-screen change. One-time seed for saved lists that predate the flags (never overrides a choice already made).
function _ensureWOAutoOpenSeed(){
  if (!DB.woSettings || DB.woSettings._autoOpenSeeded) return;
  var list = DB.woSettings.statuses;
  if (!Array.isArray(list) || !list.length) return;
  var any = list.some(function(s){ return s && (s.notStarted != null || s.workStarted != null); });
  if (!any) {
    var ip = _inProgressStatusId();
    list.forEach(function(s){
      if (!s) return;
      if (/^(new|scheduled)$/i.test(String(s.id || '').trim())) s.notStarted = true;
      if (ip && s.id === ip) s.workStarted = true;
    });
  }
  DB.woSettings._autoOpenSeeded = true;
}
// r443 (Joe 2026-12-08): New and Open – In Progress are BUILT IN — they can be renamed but never deleted. A hidden
// marker on the status row (builtIn:'new' / 'started') says which row is which, so the code never depends on the names.
// 'started' always carries workStarted (the database's fn_wo_auto_open reads that flag); 'new' always carries notStarted.
function _ensureWOBuiltInSeed(){
  if (!DB.woSettings) return;
  var list = DB.woSettings.statuses;
  if (!Array.isArray(list) || !list.length) return;
  var hasNew = list.some(function(s){ return s && s.builtIn === 'new'; });
  var hasStarted = list.some(function(s){ return s && s.builtIn === 'started'; });
  if (!hasNew) {
    var n = list.find(function(s){ return s && /^new$/i.test(String(s.id||'').trim()); }) || list.find(function(s){ return s && s.notStarted && s.open !== false; });
    if (n) n.builtIn = 'new';
  }
  if (!hasStarted) {
    var w = list.find(function(s){ return s && s.workStarted; }) || list.find(function(s){ return s && /in\s*progress/i.test(s.id||'') && s.open !== false; });
    if (w) w.builtIn = 'started';
  }
  list.forEach(function(s){
    if (!s) return;
    if (s.builtIn === 'new') { s.notStarted = true; s.open = true; }
    if (s.builtIn === 'started') { s.workStarted = true; s.open = true; s.notStarted = false; }
    else if (s.workStarted && list.some(function(x){ return x && x.builtIn === 'started'; })) s.workStarted = false;   // only one work-started status
  });
}
// The built-in "New" status id (whatever the company calls it) — the status a brand-new work order gets.
function _woNewStatusId(){
  var n = _getWOStatuses().find(function(s){ return s && s.builtIn === 'new'; });
  return n ? n.id : 'NEW';
}
function _woIsNewStatus(st){ return String(st||'').trim().toLowerCase() === String(_woNewStatusId()).trim().toLowerCase() || String(st||'').trim().toLowerCase() === 'new'; }
function _woNotStartedIds(){
  var ids = _getWOStatuses().filter(function(s){ return s && s.notStarted; }).map(function(s){ return String(s.id).trim().toLowerCase(); });
  return ids.length ? ids : ['new'];   // before any flag is set: today's behaviour (NEW only)
}
function _woWorkStartedId(){
  var w = _getWOStatuses().find(function(s){ return s && s.builtIn === 'started'; }) || _getWOStatuses().find(function(s){ return s && s.workStarted; });
  return w ? w.id : (_inProgressStatusId() || 'OPEN');
}

// The configured "In Progress" status id (mobile + still-open), for auto-advance. Matched by name so it
// follows the user's own settings; null if they have none.
function _inProgressStatusId(){
  var m = _getWOStatuses().find(function(s){ return /in\s*progress/i.test(s.id) && s.open !== false; });
  return m ? m.id : null;
}
// (Auto-advance NEW → In-Progress on a time log lives in autoPromoteWOStatus, already wired into the
//  clock + manual-time-entry paths; r54 points it at the configured In-Progress status.)
// Re-open a closed WO back into the active flow (In-Progress). Gated by wo.reopen; logged.
function reopenWorkOrder(id){
  if (typeof hasPermission==='function' && !hasPermission('wo.reopen')) { showToast('You do not have permission to reopen a closed work order','error'); return; }
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===id; });
  if (!wo) return;
  var prev = wo.status;
  var ip = _woWorkStartedId() || _inProgressStatusId() || (_getWOStatuses().find(function(s){ return s.open!==false; })||{}).id || (typeof _woNewStatusId==='function'?_woNewStatusId():'NEW');   // r443
  wo.status = ip; wo.dateClosed = null;
  if (typeof auditWOStatus==='function') { try { auditWOStatus(id, wo.woNumber, prev, ip+' (re-opened)'); } catch(e){} }
  if (typeof saveDB==='function') saveDB();
  if (typeof _pushWOToCloud==='function') _pushWOToCloud(wo);
  showToast('Work order re-opened → '+ip,'success');
  if (typeof openWorkOrder==='function') openWorkOrder(id);   // reload editable
}
// r343 (Dawn 2026-12-04): undo a previous closed WO's view-only lock before showing ANY work order. Dawn opened a
// closed order, then New Work Order: the red 'closed — view only' banner stayed, every field stayed greyed, and the
// previous order's Work Performed text stayed on screen (WO-904528 opened greyed the same way). Restores only what
// the lock itself changed (data-wo-lock marks), cancels a pending lock, removes the banner, shows Save again.
function _woClearLockUI(){
  if (window._woLockTimer){ clearTimeout(window._woLockTimer); window._woLockTimer = null; }
  var modal = document.getElementById('modal-work-order'); if (!modal) return;
  var old = document.getElementById('wo-lock-banner'); if (old) old.remove();
  modal.querySelectorAll('[data-wo-lock]').forEach(function(el){
    try { var st = JSON.parse(el.dataset.woLock); el.disabled = st.d; el.readOnly = st.r; el.style.background = st.bg; } catch(e){}
    delete el.dataset.woLock;
  });
  modal.querySelectorAll('[data-wo-lock-ce]').forEach(function(el){
    el.setAttribute('contenteditable','true'); el.style.background = el.dataset.woLockCe || ''; delete el.dataset.woLockCe;
  });
  modal.querySelectorAll('[onclick*="saveWorkOrder"]').forEach(function(b){ b.style.display=''; });
  if (modal.classList) modal.classList.remove('wo-closed');   // r445
  modal.querySelectorAll('[data-wo-lock-ph]').forEach(function(el){ if (el.dataset.woPh != null) { el.placeholder = el.dataset.woPh; delete el.dataset.woPh; } el.removeAttribute && el.removeAttribute('data-wo-lock-ph'); });
}
// r445 (Joe 2026-12-08): a closed work order must LOOK closed — a pinned dark banner with the status, close date and
// Re-open; locked fields read as plain text (no borders / grey fill / arrows); a click on a locked field says why.
function _woClosedCss(){
  if (document.getElementById('wo-closed-css')) return;
  var st = document.createElement('style'); st.id = 'wo-closed-css';
  st.textContent =
    '#wo-lock-banner{position:sticky;top:0;z-index:20;background:#263238;color:#fff;border-radius:10px;padding:12px 16px;margin:0 0 12px;font-size:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;box-shadow:0 4px 14px rgba(0,0,0,.18)}'+
    '#wo-lock-banner b{font-weight:800;letter-spacing:.5px}'+
    '#wo-lock-banner button{background:#fff;color:#263238;border:none;border-radius:8px;padding:8px 14px;font-weight:800;cursor:pointer;white-space:nowrap}'+
    '#modal-work-order.wo-closed input[data-wo-lock]:not([type=checkbox]):not([type=radio]),#modal-work-order.wo-closed select[data-wo-lock],#modal-work-order.wo-closed textarea[data-wo-lock]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-appearance:none;appearance:none;color:#1f3b57;cursor:default;opacity:1}'+
    '#modal-work-order.wo-closed [data-wo-lock-ce]{background:transparent!important;cursor:default}'+
    '#modal-work-order.wo-closed #wo-description-wrap,#modal-work-order.wo-closed #wo-work-performed-wrap{border-color:transparent!important}'+
    '#modal-work-order.wo-closed .wo-rtf-resize{resize:none!important}'+
    // r446: every locked rich box reads as text (its frame goes, its typing hint becomes a dash)
    '#modal-work-order.wo-closed div:has(> [data-wo-lock-ce]){border-color:transparent!important;background:transparent!important}'+
    '#modal-work-order.wo-closed [data-wo-lock-ce][data-empty="true"]:before{content:"—"!important}'+
    // r446: actions that can't run on a closed order (the database / r366 refuse them) are hidden, not just inert
    '#modal-work-order.wo-closed [onclick*="openTeamModal"],#modal-work-order.wo-closed [onclick*="woRemoveTech"],'+
    '#modal-work-order.wo-closed [onclick*="woSaveSiteFromWO"],#modal-work-order.wo-closed [onclick*="addWOLaborEntry"]{display:none!important}';
  document.head.appendChild(st);
}
function _woClosedNudge(e){
  var modal = document.getElementById('modal-work-order');
  if (!modal || !modal.classList.contains('wo-closed')) return;
  var t = e.target; if (!t || !t.closest) return;
  if (!t.closest('[data-wo-lock],[data-wo-lock-ce]')) return;
  var now = Date.now(); if (window._woClosedNudgeAt && now - window._woClosedNudgeAt < 3000) return;
  window._woClosedNudgeAt = now;
  var can = (typeof hasPermission==='function') && hasPermission('wo.reopen');
  showToast(can ? 'This work order is closed — tap ↻ Re-open at the top to edit' : 'This work order is closed — ask someone who can re-open it', 'info');
}
document.addEventListener('mousedown', _woClosedNudge, true);
document.addEventListener('touchstart', _woClosedNudge, {capture:true, passive:true});
// When a WO is locked (closed), make the open modal view-only and offer Re-open to credentialed users.
function _applyWOLockUI(wo){
  var modal = document.getElementById('modal-work-order'); if (!modal) return;
  var old = document.getElementById('wo-lock-banner'); if (old) old.remove();
  var saveBtns = modal.querySelectorAll('[onclick*="saveWorkOrder"]');
  if (!_isWOLocked(wo)) { _woClearLockUI(); return; }
  var canReopen = (typeof hasPermission==='function') ? hasPermission('wo.reopen') : false;
  var _lockFor = wo.id;
  window._woLockTimer = setTimeout(function(){
    window._woLockTimer = null;
    // r343: a different WO (or a New WO) opened during the delay — don't lock that one.
    if (_woCurrentId !== _lockFor) return;
    try {
      // r343: mark every element the lock changes so _woClearLockUI can undo exactly that (and nothing that
      // is read-only by design, e.g. Created/Closed). Before r343 nothing undid this: the next WO opened greyed.
      modal.querySelectorAll('input,select,textarea').forEach(function(el){
        if (el.dataset.woLock) return;
        if (el.closest && el.closest('#wo-internal-notes-section')) return;   // r447: the office can add notes to a closed WO
        el.dataset.woLock = JSON.stringify({d:!!el.disabled, r:!!el.readOnly, bg:el.style.background||''});
        try{el.disabled=true; el.readOnly=true;}catch(e){} el.style.background='#f5f5f5'; });
      modal.querySelectorAll('[contenteditable="true"]').forEach(function(el){
        if (el.closest && el.closest('#wo-internal-notes-section')) return;   // r447
        el.dataset.woLockCe = el.style.background||'';
        el.setAttribute('contenteditable','false'); el.style.background='#f5f5f5'; });
      // r445: read-only reads as text — empty boxes show a dash instead of a typing hint
      modal.querySelectorAll('[data-wo-lock]').forEach(function(el){
        if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return;
        if (el.dataset.woPh == null) el.dataset.woPh = el.placeholder || '';
        if (el.setAttribute) el.setAttribute('data-wo-lock-ph', '1');
        el.placeholder = '—';
      });
      if (typeof _woClosedCss==='function') _woClosedCss(); if (modal.classList) modal.classList.add('wo-closed');
      modal.querySelectorAll('[onclick*="saveWorkOrder"]').forEach(function(b){ b.style.display='none'; });
      // r56: a closed order can't be invoiced or get a change order either — hide those actions.
      ['wo-btn-invoice','wo-btn-invoice-top','wo-btn-co'].forEach(function(bid){ var b=document.getElementById(bid); if(b) b.style.display='none'; });
    } catch(e){}
  }, 360);
  if (typeof _woClosedCss==='function') _woClosedCss();
  var banner = document.createElement('div');
  banner.id = 'wo-lock-banner';
  var _cd = '';
  try { if (wo.dateClosed) { var _d = (typeof calDate==='function') ? calDate(wo.dateClosed) : new Date(wo.dateClosed); if (_d && !isNaN(_d)) _cd = ' · closed ' + _d.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'}); } } catch(e){}
  banner.innerHTML = '<span>🔒 <b>CLOSED</b> — '+escHtml(wo.status||'')+escHtml(_cd)+' · view only</span>'+
    (canReopen ? '<button type="button" onclick="reopenWorkOrder(\''+escHtml(wo.id)+'\')">↻ Re-open</button>'
               : '<span style="font-size:12px;color:#b0bec5;white-space:nowrap">Re-open needs permission</span>');
  var body = modal.querySelector('.modal-body') || modal;
  body.insertBefore(banner, body.firstChild);
}

var WO_SERVICE_TYPES = [
  'Onsite Service','Remote Support','Installation','Counter Sales',
  'New Contract','TCSS Account Change','Building Maintenance','Vehicle Maintenance'
];

var WO_EXPENSE_CATS = [
  'Storage Rental','Equipment Purchase','Fuel','Hotel/Lodging','Lift Rental',
  'Meals','Mileage','Miscellaneous','Parking','Per Diem / Overnight','Tolls','Air / Land Travel'
];

var WO_EXPENSE_PAY_TYPES = [
  'Company Credit Card','Employee Paid Cash','Company Gas Card','Billed to Company Account'
];

// ---- STATE ----
var _woCurrentId  = null;
var _woTab        = 'labor';
var _woTimerInterval = null;
var _woTimerStart    = null;
var _woTimerType     = null;
var _hotNotesCb      = null;
var _hotNotesQueue   = [];

// ---- INIT ----
function initWorkOrdersPage() {
  if (!DB.workOrders) DB.workOrders = [];
  if (!DB.woLabor)    DB.woLabor    = [];
  if (!DB.woExpenses) DB.woExpenses = [];
  if (!DB.woParts)    DB.woParts    = [];
  if (!DB.woChecklist)DB.woChecklist= [];
  if (!DB.woSettings) DB.woSettings = {
    serviceTypes: WO_SERVICE_TYPES.slice(),
    expenseCats:  WO_EXPENSE_CATS.slice(),
    expensePayTypes: WO_EXPENSE_PAY_TYPES.slice(),
    defaultLaborRate: 125,
    defaultTaxRate: 0
  };
  renderWorkOrders();
}

// ---- RENDER LIST ----
// Resolve the best phone number to show for a work order without opening it:
// prefer the WO's specific site contact, then fall back to the customer's primary/secondary phone.
function _woContactPhone(wo){
  if (!wo) return {phone:'', name:''};
  if (wo.contactId) {
    var ct = (DB.contacts||[]).find(function(c){ return c.id===wo.contactId; });
    if (ct && ct.phone) return {phone:ct.phone, name:ct.name||''};
  }
  if (wo.customerId) {
    var cu = (DB.customers||[]).find(function(c){ return c.id===wo.customerId; });
    if (cu && (cu.phone||cu.phone2)) return {phone:(cu.phone||cu.phone2), name:(cu.name||wo.customerName||'')};
  }
  return {phone:'', name:''};
}

function renderWorkOrders() {
  if (!DB.workOrders) DB.workOrders = [];
  _ensureWOHandoffSeed();   // r67: seed the hand-off flag on first run for pre-existing installs
  _ensureWOAutoOpenSeed();  // r397: seed the not-started / work-started flags
  _ensureWOBuiltInSeed();   // r443: New + In Progress are built in
  if (typeof _ensureWOStatusSeedExtras === 'function') _ensureWOStatusSeedExtras();   // r73: seed Scheduled + On Hold
  if (typeof _woEnsureTechDefault === 'function') _woEnsureTechDefault();   // r239b: default = ALL techs selected

  // Build status dropdown from WO_STATUSES so values always match
  var statusSel = document.getElementById('wo-filter-status');
  if (statusSel && statusSel.options.length <= 1) {
    // #4 (Dawn): field-scoped users (helper AND lead techs, or any assigned-only non-owner) only pick
    // from field statuses — not just helper_tech. Shares _woStatusHiddenFromFieldFilter with the chips.
    var statusList = (DB.woSettings&&DB.woSettings.statuses&&DB.woSettings.statuses.length)
      ? DB.woSettings.statuses : WO_STATUSES;
    statusList = statusList.filter(function(s){ return !(typeof _woStatusHiddenFromFieldFilter==='function' && _woStatusHiddenFromFieldFilter(s)); });
    statusList.forEach(function(s){
      var opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.id;
      statusSel.appendChild(opt);
    });
  }

  // Build service type dropdown dynamically to pick up custom types
  var typeSel = document.getElementById('wo-filter-type');
  if (typeSel && typeSel.options.length <= 1) {
    var typeList = (DB.woSettings&&DB.woSettings.serviceTypes&&DB.woSettings.serviceTypes.length)
      ? DB.woSettings.serviceTypes : WO_SERVICE_TYPES;
    typeList.forEach(function(t){
      var opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      typeSel.appendChild(opt);
    });
  }

  var search   = ((document.getElementById('wo-search')||{}).value||'').trim().toLowerCase();
  // r623 (Dawn 12/21 + Joe): several status tabs can be on at once; Unscheduled combines with them.
  var fStatuses = _woStatusSet();
  var fStatus  = fStatuses.length ? fStatuses.join('|') : '';
  var fPriority= (document.getElementById('wo-filter-priority')||{}).value||'';
  var fType    = (document.getElementById('wo-filter-type')||{}).value||'';

  var list = DB.workOrders.slice();
  // Merge in cloud search results (full-history matches) when a search term is active,
  // so historical/closed work orders outside the working set are findable.
  if (search && _woCloudRows.length) {
    var _haveWO = {}; list.forEach(function(w){ if(w.id) _haveWO[w.id]=1; });
    _woCloudRows.forEach(function(c){ if(c.id && !_haveWO[c.id]) list.push(c); });
  }

  // r243: HIDE imported / old-CRM work orders from the active list by DEFAULT. These 7.5k historical
  // records (marked with legacy_status on import) stay in the database — they're just kept out of the
  // day-to-day view so the list shows current work. Toggle with _woShowLegacy ("Show imported" in the
  // Filters popover). Suppressed while SEARCHING so any old order is still findable by search.
  if (!_woShowLegacy && !search) {
    list = list.filter(function(w){ return !w.legacyStatus; });
  }

  // Enforce "See Only Assigned WOs" (wo.view_assigned_only) — field roles (helper_tech,
  // subcontractor) must see only work orders they're assigned to, not every customer's jobs.
  if (typeof hasPermission === 'function' && hasPermission('wo.view_assigned_only')
      && _currentUser && _currentUser.role !== 'owner') {
    var _meName = String((_currentUser.full_name || _currentUser.name || '')).trim().toLowerCase();
    list = list.filter(function(w){
      var at = w.assignedTechs || [];
      if (!at.length) return false;
      return at.some(function(t){
        var nm = (typeof t === 'string' ? t : (t && (t.name || t.techName) || '')).trim().toLowerCase();
        return nm && _meName && nm === _meName;
      });
    });
  }

  // ---- ASSIGNMENT FILTER — role-based, owner always sees all ----
  var myName  = _currentUser ? _currentUser.full_name : '';
  var myRole  = _currentUser ? _currentUser.role : '';
  var isTech  = myRole === 'helper_tech';
  var assignedOnly = isTech;

  if (assignedOnly && myName) {
    list = list.filter(function(w){
      return _isTechAssignedToWO(myName, w);
    });
  }

  // r56: a field tech's list shows only ACTIVE orders — hide finished (voided/invoiced/completed/closed)
  // ones so their list isn't cluttered with work that's done. (Overridden when they pick a status filter.)
  var _techScoped = isTech || (typeof hasPermission==='function' && hasPermission('wo.view_assigned_only') && _currentUser && _currentUser.role!=='owner');
  if (_techScoped && !fStatus && !_woUnscheduledFilter) {
    list = list.filter(function(w){ return !_woStatusIsFinished(w.status); });
  }

  // r67 — hand-off: field-scoped users (helper + lead techs, or any assigned-only role) do NOT see a
  // work order once it's been handed to the office (a techDone status), until the office moves it back
  // to an active status. Applies even when they explicitly filter to that status — per Dawn's rule it's
  // out of their world while the company setting is on. Office/manager/owner are never affected.
  if (_woUserIsFieldScoped()) {
    list = list.filter(function(w){ return !_woHiddenFromFieldByHandoff(w.status); });
  }

  if (search) list = list.filter(function(w){
    return (w.woNumber||'').toLowerCase().includes(search) ||
           (w.customerName||'').toLowerCase().includes(search) ||
           (w.description||'').toLowerCase().includes(search) ||
           (w.siteAddr||'').toLowerCase().includes(search) ||
           (w.siteCity||'').toLowerCase().includes(search);
  });
  if (_woUnscheduledFilter) list = list.filter(function(w){ return !w.scheduledDate; });
  if (fStatuses.length) list = list.filter(function(w){ return fStatuses.indexOf(w.status) >= 0; });
  if (fPriority) list = list.filter(function(w){ return w.priority === fPriority; });
  if (fType)     list = list.filter(function(w){ return w.serviceType === fType; });
  // r235/r239b/r244: multi-select tech filter. The tech filter only NARROWS when a PROPER SUBSET of techs
  // is selected (you've deselected someone). ALL-selected (the default) and NONE-selected both mean "no tech
  // narrowing" → show EVERY work order, including unassigned ones — so status tabs like BILLED/Void show
  // their full count. A proper subset shows only WOs assigned to those techs (unassigned drop off).
  (function(){
    var _techTotal = (typeof _woUniqueTechNames==='function') ? _woUniqueTechNames().length : 0;
    var _techSel = (_woTechFilter && _woTechFilter.length) || 0;
    if (_techSel > 0 && _techSel < _techTotal) {
      list = list.filter(function(w){ return _woTechFilter.some(function(t){ return _isTechAssignedToWO(t, w); }); });
    }
  })();
  // r215: brand filter. Legacy/no-brand WOs count as TCSS. The control is revealed only when a DCC
  // profile is configured (otherwise there's nothing to filter between). r235: toggle the wrapper row
  // in the Filters popover, not the <select> itself.
  var _woDccOn = !!(DB.settings && DB.settings.dccBrand && DB.settings.dccBrand.cname);
  var _brandSel = document.getElementById('wo-filter-brand');
  var _brandWrap = document.getElementById('wo-filter-brand-wrap');
  if (_brandWrap) _brandWrap.style.display = _woDccOn ? '' : 'none';
  var fBrand = (_brandSel && _woDccOn) ? (_brandSel.value||'') : '';
  if (fBrand) list = list.filter(function(w){ return ((w.brand==='DCC')?'DCC':'TCSS') === fBrand; });
  // r235/r239b: Filters-button badge = active secondary filters (priority + type + brand + tech narrowing).
  // Techs count ONLY when the selection is an actual narrowing from the all-selected default: a proper
  // non-empty subset adds its count; the all-selected default and a fully-cleared (OFF) selection add 0.
  (function(){ var n=0; if(fPriority)n++; if(fType)n++; if(fBrand)n++; if(_woShowLegacy)n++;
    var total=(typeof _woUniqueTechNames==='function')?_woUniqueTechNames().length:0;
    var techSel=(_woTechFilter&&_woTechFilter.length)||0;
    if(techSel>0 && techSel<total) n+=techSel;
    var b=document.getElementById('wo-filters-badge'); if(b){ if(n>0){ b.textContent=n; b.style.display=''; } else { b.style.display='none'; } } })();

  // Sort by selected column
  // r523: Techs sorts by the names on it; Priority by urgency (Urgent → High → Normal → Low), not alphabetically
  function _woSortVal(w){
    if (_woSortField === 'techs') return (w.assignedTechs||[]).map(function(t){ return (t && (t.name||t)) || ''; }).join(', ') || '~';
    if (_woSortField === 'priority') return String({ Urgent:0, High:1, Normal:2, Low:3 }[w.priority] != null ? { Urgent:0, High:1, Normal:2, Low:3 }[w.priority] : 2);
    return (w[_woSortField]||'').toString();
  }
  list.sort(function(a,b){
    var av = _woSortVal(a);
    var bv = _woSortVal(b);
    var r = av.localeCompare(bv, undefined, {numeric:true, sensitivity:'base'});
    return _woSortAsc ? r : -r;
  });

  // Stats bar replaced by chips below

  // Hide/show action buttons based on permissions
  var newWoBtn = document.querySelector('#page-workorders .btn-primary');
  var woSetBtn = document.querySelector('#page-workorders .btn-outline[onclick*="wo-settings"]');
  if (newWoBtn) newWoBtn.style.display = (typeof hasPermission==='function' && !hasPermission('wo.create')) ? 'none' : '';
  if (woSetBtn) woSetBtn.style.display = (typeof hasPermission==='function' && !hasPermission('wo.settings')) ? 'none' : '';

  var body = document.getElementById('wo-list-body');
  if (!body) return;

  if (!list.length) {
    body.innerHTML = '<div style="text-align:center;padding:40px;color:#90a4ae"><div style="font-size:32px;margin-bottom:8px">🔨</div><div>No work orders found.</div></div>';
    return;
  }

  // r235: tech filter is applied above (multi-select _woTechFilter); the picker lives in the Filters popover.

  // Status tabs (r235: segmented strip)
  var chipsEl = document.getElementById('wo-status-chips');
  if (chipsEl) {
    var allU = isTech ? (DB.workOrders||[]).filter(function(w){ return _isTechAssignedToWO(myName, w); }) : (DB.workOrders||[]).slice();
    if (!_woShowLegacy && !search) allU = allU.filter(function(w){ return !w.legacyStatus; });   // r243: tab counts reflect the visible (non-legacy) set
    var sCounts = {};
    allU.forEach(function(w){ sCounts[w.status] = (sCounts[w.status]||0)+1; });
    var _chipSet = _woStatusSet();
    // r235 Option B: status TABS (segmented strip) instead of rounded pills. Same counts + woChipClick
    // logic + delegated-click wiring; only the styling changes (tab look, tinted count bubble, status dot).
    var tabBase = 'display:inline-flex;align-items:center;gap:7px;padding:9px 12px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;border:1px solid transparent;color:#546e7a;flex:0 0 auto';
    var tabOn   = ';background:#fff;color:#0d1b2a;border-color:#e0e7ef;box-shadow:0 1px 3px rgba(16,32,55,.1)';
    // #4b (Dawn): build each tab with a data-attribute, NOT an inline onclick string. A configured status
    // id can contain a double-quote (e.g. Open- "In Progress"), which would prematurely close the
    // onclick="woChipClick('…')" HTML attribute. A delegated click handler (wired once below) reads
    // data-status, so ANY id — quotes, apostrophes — works.
    function makeChip(status, active, label) {
      return '<span class="wo-chip" data-status="'+escHtml(status)+'" style="'+tabBase+(active?tabOn:'')+'">'+label+'</span>';
    }
    // Count bubble: on the active tab it takes the status color; otherwise a muted gray.
    function woCountBubble(cnt, col, active){
      var bg = active ? col : '#eceff3';
      var fg = active ? _smartTextColor(col) : '#607d8b';
      return '<span style="display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:17px;padding:0 5px;border-radius:9px;background:'+bg+';color:'+fg+';font-size:10px;font-weight:800;line-height:1">'+cnt+'</span>';
    }
    function woDot(col){ return '<span style="width:7px;height:7px;border-radius:50%;background:'+col+';flex:0 0 auto"></span>'; }
    var _allOn = !_chipSet.length && !_woUnscheduledFilter;
    var chipEls = makeChip('', _allOn, 'All'+woCountBubble(allU.length, '#1565c0', _allOn));
    // #4 (Dawn): on a field-scoped login (helper/lead tech, or any assigned-only non-owner) the quick
    // filters must NOT offer office-only statuses (Ready For Review/Pricing, Invoice Sent, Void, …) —
    // those are out of a tech's world. Gate by the SAME `mobile` flag the status dropdown uses.
    // r242: lead with the LIVE pipeline, then Unscheduled, then push TERMINAL states to the END. Terminal =
    // config `open:false` (BILLED, Invoice Sent, No Charge, Void, …) — driven by the status flag, never a
    // hardwired list of names. Order within each group stays as configured.
    var _stOpen = [], _stClosed = [];
    _getWOStatuses().forEach(function(s){ (s && s.open===false ? _stClosed : _stOpen).push(s); });
    function _emitStatusChip(s){
      if (typeof _woStatusHiddenFromFieldChip==='function' && _woStatusHiddenFromFieldChip(s)) return;   // office-only OR hand-off → no tech tab
      var cnt = sCounts[s.id]||0; if (!cnt) return;
      var col = s.color||'#546e7a';
      var active = _chipSet.indexOf(s.id) >= 0;
      chipEls += makeChip(s.id, active, woDot(col)+escHtml(s.id)+woCountBubble(cnt, col, active));
    }
    _stOpen.forEach(_emitStatusChip);                                     // live pipeline first
    var unschedCount = allU.filter(function(w){ return !w.scheduledDate; }).length;
    if (unschedCount) {
      var ua = _woUnscheduledFilter;
      chipEls += makeChip('__unscheduled__', ua, woDot('#c62828')+'&#9888; Unscheduled'+woCountBubble(unschedCount, '#c62828', ua));  // actionable → stays with the pipeline
    }
    _stClosed.forEach(_emitStatusChip);                                   // terminal/closed states pushed to the end
    chipsEl.innerHTML = chipEls + '<span style="flex:0 0 auto;align-self:center;font-size:11px;color:#90a4ae;padding:0 6px">'+(_chipSet.length>1 || (_chipSet.length && _woUnscheduledFilter) ? 'Showing the tabs you picked together · All clears' : 'Tip: click more than one status to see them together')+'</span>';   // r623
    // #4b: delegated click (wired once — chipsEl persists across re-renders) so every chip filters,
    // including status ids that contain a quote.
    if (!chipsEl.dataset.wired) {
      chipsEl.addEventListener('click', function(ev){
        var chip = ev.target.closest('.wo-chip'); if (!chip) return;
        woChipClick(chip.getAttribute('data-status') || '');
      });
      chipsEl.dataset.wired = '1';
    }
  }

  // Column layout — r241: rebalanced for the new soft status badges + cleaner priority.
  var cols = '88px 230px 1fr 104px 152px 104px 40px';   // r524 (Joe 12/17): Priority was 74px; r622 (Dawn): customer 172 → 230 px, name wraps to 2 lines
  // Row menu (Edit / Delete) is driven by the actual permissions so the toggles govern it
  // per company — not a hardcoded role list.
  var _canEditWO = (typeof hasPermission==='function') ? hasPermission('wo.edit')   : false;
  var _canDelWO  = (typeof hasPermission==='function') ? hasPermission('wo.delete') : false;
  var isRole = _canEditWO || _canDelWO;

  var header = '<div class="wo-list-header" style="display:grid;grid-template-columns:'+cols+';padding:10px 16px;background:#f5f7fa;border-bottom:2px solid #e0e7ef;font-size:11px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.4px">'
    + _woHdrCell('woNumber','WO #')
    + _woHdrCell('customerName','Customer')
    + _woHdrCell('scheduledDate','Description · Scheduled')
    + _woHdrCell('techs','Techs')        // r523 (Joe 12/17): every column sorts
    + _woHdrCell('status','Status')
    + _woHdrCell('priority','Priority')
    + '<span></span>'
    + '</div>';

  var avColors = ['#1565c0','#2e7d32','#6a1b9a','#e65100','#546e7a'];

  // Pagination — render one page of rows, not the whole (possibly large) match set.
  var _woTotal = list.length;
  var _woPages = Math.max(1, Math.ceil(_woTotal / WO_LIST_PAGE));
  if (_woPage > _woPages) _woPage = _woPages;
  if (_woPage < 1) _woPage = 1;
  var _woStart = (_woPage - 1) * WO_LIST_PAGE;
  var _woPageItems = list.slice(_woStart, _woStart + WO_LIST_PAGE);

  var rows = _woPageItems.map(function(wo) {
    var st = _getWOStatusDef(wo.status);
    var stColor = st.color||'#90a4ae';
    var stText  = _smartTextColor(stColor);

    // r241: Priority — Normal shows NOTHING (no more ever-present gray dot); only elevated priorities read.
    var prDot = wo.priority==='Urgent'
      ? '<span style="display:inline-flex;align-items:center;gap:5px;background:rgba(198,40,40,.12);color:#c62828;font-size:10.5px;font-weight:800;padding:3px 9px;border-radius:999px"><span style="width:7px;height:7px;border-radius:50%;background:#c62828"></span>Urgent</span>'
      : wo.priority==='High'
      ? '<span style="display:inline-flex;align-items:center;gap:5px;background:rgba(245,124,0,.13);color:#e65100;font-size:10.5px;font-weight:800;padding:3px 9px;border-radius:999px"><span style="width:7px;height:7px;border-radius:50%;background:#f57c00"></span>High</span>'
      : '';

    var schedHtml = wo.scheduledDate
      ? '<div style="font-size:10px;color:#90a4ae;margin-top:2px">&#128197; '+escHtml(wo.scheduledDate)+(wo.scheduledTime?' &middot; '+escHtml(wo.scheduledTime):'')+'</div>'
      : '<div style="font-size:10px;color:#c62828;margin-top:2px">&#9888; Not scheduled</div>';

    // Contact phone shown inline so it's reachable without opening the WO (tap-to-call on mobile).
    var _cp = _woContactPhone(wo);
    var phoneLine = _cp.phone
      ? '<a href="tel:'+escHtml(_cp.phone.replace(/[^0-9+]/g,''))+'" data-nostop="1" onclick="event.stopPropagation()" style="font-size:10px;color:#1565c0;text-decoration:none;white-space:nowrap" title="Call '+escHtml(_cp.name||wo.customerName||'')+'">&#128222; '+escHtml(_cp.phone)+'</a>'
      : '<span style="font-size:10px;color:#cfd8dc">no phone</span>';

    var techNames = (wo.assignedTechs||[]).map(function(t){ return typeof t==='string'?t:(t.name||''); }).filter(Boolean);
    var techHtml = techNames.length
      ? techNames.slice(0,3).map(function(n,i){
          var ini = n.split(' ').map(function(p){return p[0]||'';}).join('').substring(0,2).toUpperCase();
          return '<span title="'+escHtml(n)+'" style="width:24px;height:24px;border-radius:50%;background:'+avColors[i%avColors.length]+';display:inline-flex;align-items:center;justify-content:center;font-size:8px;font-weight:800;color:#fff;margin-right:2px">'+escHtml(ini)+'</span>';
        }).join('')+(techNames.length>3?'<span style="width:24px;height:24px;border-radius:50%;background:#90a4ae;display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-weight:800;color:#fff">+'+(techNames.length-3)+'</span>':'')
      : '<span style="font-size:10px;color:#bdbdbd">Unassigned</span>';

    var menuHtml = isRole
      ? '<div class="wo-menu-wrap" style="position:relative">'
          +'<div class="wo-menu-btn" data-woid="'+escHtml(wo.id)+'" style="width:28px;height:28px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;color:#90a4ae;border:1px solid #e0e7ef;background:#fff;cursor:pointer">&#8942;</div>'
          +'<div id="womenu-'+escHtml(wo.id)+'" style="display:none;position:absolute;right:0;top:32px;background:#fff;border:1px solid #e0e7ef;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,.12);z-index:100;min-width:140px">'
            +(_canEditWO ? '<div class="wo-menu-item" data-action="edit" data-woid="'+escHtml(wo.id)+'" style="padding:9px 14px;font-size:12px;cursor:pointer">&#9999;&#65039; Edit WO</div>' : '')
            +(_canDelWO ? '<div class="wo-menu-item" data-action="delete" data-woid="'+escHtml(wo.id)+'" style="padding:9px 14px;font-size:12px;cursor:pointer;color:#c62828">&#128465; Delete</div>' : '')
          +'</div>'
        +'</div>'
      : '';

    // r241: subtle left accent for elevated priority — triage at a glance, no layout shift (inset shadow).
    var _rowAccent = wo.priority==='Urgent' ? 'box-shadow:inset 3px 0 0 #c62828;' : (wo.priority==='High' ? 'box-shadow:inset 3px 0 0 #f9b24a;' : '');
    return '<div class="wo-list-row" data-woid="'+escHtml(wo.id)+'" style="display:grid;grid-template-columns:'+cols+';padding:11px 16px;border-bottom:1px solid #f0f4f8;align-items:center;cursor:pointer;'+_rowAccent+'">'
      +'<div class="wo-num-link" data-woid="'+escHtml(wo.id)+'" style="font-weight:700;color:#1565c0;font-size:13px;text-decoration:underline">'+escHtml(wo.woNumber||'')+'</div>'
      +'<div style="overflow:hidden"><div class="wo-cust-name" title="'+escHtml(wo.vehicleId?'':(wo.customerName||''))+'" style="font-weight:600;font-size:12px;line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word">'+(wo.brand==='DCC'?'<span style="background:#f3e5f5;color:#6a1b9a;border:1px solid #e1bee7;border-radius:4px;font-size:9px;font-weight:800;padding:1px 5px;margin-right:5px;vertical-align:middle">DCC</span>':'')+(wo.vehicleId?('🚚 '+escHtml(_woVehLabel(wo.vehicleId))):escHtml(wo.customerName||'—'))+'</div>'+(wo.vehicleId?'':phoneLine)+'</div>'
      +'<div style="overflow:hidden"><div style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml(stripHtmlToText(wo.description).substring(0,60))+'</div>'+schedHtml+'</div>'
      +'<div>'+techHtml+'</div>'
      +'<div style="min-width:0"><span class="wo-status-badge" data-woid="'+escHtml(wo.id)+'" title="'+escHtml(wo.status||'')+' — open the work order to change status'+'" style="display:inline-flex;align-items:center;gap:6px;max-width:100%;box-sizing:border-box;background:'+_woSoftBg(stColor)+';color:'+_woBadgeInk(stColor)+';padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;overflow:hidden"><span style="width:7px;height:7px;border-radius:50%;background:'+stColor+';flex:0 0 auto"></span><span style="overflow:hidden;text-overflow:ellipsis">'+escHtml(wo.status||'')+'</span></span></div>'
      +'<div style="display:flex;align-items:center;gap:4px">'+prDot+'</div>'
      +'<div>'+menuHtml+'</div>'
    +'</div>';
  }).join('');


  var _woPager = (typeof _listPager==='function') ? _listPager(_woPage, _woPages, _woTotal, _woStart, _woPageItems.length, '_woGoPage') : '';
  var _woNote = search
    ? '<div class="list-pager-info" style="padding:6px 14px;font-size:11px;color:#90a4ae">'+(_woCloudBusy?'Searching all work-order history…':('Searched all work-order history — '+_woTotal+' match'+(_woTotal===1?'':'es')))+'</div>'
    : '<div class="list-pager-info" style="padding:6px 14px;font-size:11px;color:#90a4ae">Showing recent &amp; open work orders — type in the search box to find any work order in your full history.</div>';
  body.innerHTML = header + rows + _woPager + _woNote;
  if (!body.dataset.eventsWired) { _wireWOListEvents(); body.dataset.eventsWired='1'; }
}



// Determine if text should be white or dark based on background color
function _smartTextColor(hexColor) {
  try {
    var h = hexColor.replace('#','');
    if (h.length===3) h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    var r=parseInt(h.substr(0,2),16);
    var g=parseInt(h.substr(2,2),16);
    var b=parseInt(h.substr(4,2),16);
    // Luminance formula
    var lum = (0.299*r + 0.587*g + 0.114*b) / 255;
    return lum > 0.55 ? '#0d1b2a' : '#ffffff';
  } catch(e) { return '#ffffff'; }
}

// ── r241: WO list visual-polish helpers ─────────────────────────────────────
function _woHexToRgb(hex){ var h=String(hex||'').replace('#',''); if(h.length===3)h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2]; return {r:parseInt(h.substr(0,2),16)||0,g:parseInt(h.substr(2,2),16)||0,b:parseInt(h.substr(4,2),16)||0}; }
// Pale tint of a status color → soft badge background.
function _woSoftBg(hex){ var c=_woHexToRgb(hex); return 'rgba('+c.r+','+c.g+','+c.b+',0.13)'; }
// Legible "ink" for text on that pale tint — darken light hues (yellow/amber) so they don't wash out.
function _woBadgeInk(hex){ var c=_woHexToRgb(hex); var lum=(0.299*c.r+0.587*c.g+0.114*c.b)/255; var f=lum>0.62?0.5:(lum>0.48?0.72:0.92); return 'rgb('+Math.round(c.r*f)+','+Math.round(c.g*f)+','+Math.round(c.b*f)+')'; }
// Discoverable, stateful sortable column header (↕ idle, ▲/▼ active). Wiring: _wireWOListEvents → woSort(field).
function _woHdrCell(field,label){
  var active=(_woSortField===field);
  var ind=active?(_woSortAsc?'▲':'▼'):'⇅';
  return '<span class="wo-sort-hdr'+(active?' active':'')+'" data-field="'+field+'" title="Sort by '+escHtml(String(label).replace(/\s*·.*$/,''))+(active?(_woSortAsc?' (A→Z)':' (Z→A)'):'')+'">'+escHtml(label)+'<span class="sort-ind">'+ind+'</span></span>';
}

// ── WO List event handlers ─────────────────────────────────────────────────
var _woSortField = 'woNumber';
var _woSortAsc = false;   // r523 (Joe 12/17): newest work order first by default (was oldest first)
var _woUnscheduledFilter = false;
var _woShowLegacy = false;   // r243: active list hides imported/old-CRM WOs (legacyStatus) by default
function woToggleLegacy(on){ _woShowLegacy = !!on; _woPage = 1; renderWorkOrders(); }
var _woTechFilter = [];    // r235: multi-select tech filter (array of names). r239b: DEFAULT is ALL techs selected.
var _woTechInit = false;   // r239b: one-time lazy init of _woTechFilter to the full roster (team loads async)
// r239b: the tech filter DEFAULTS to every tech selected (= all work orders that have a tech; unassigned
// hidden). Runs once, as soon as team data exists; a later user Clear/edit sticks because _woTechInit stays true.
function _woEnsureTechDefault(){
  if (_woTechInit) return;
  var all = (typeof _woUniqueTechNames==='function') ? _woUniqueTechNames() : [];
  if (!all.length) return;              // team not loaded yet — retry on the next render
  _woTechFilter = all; _woTechInit = true;
}
// Favorites 'reset' hook: return to the DEFAULT view — unscheduled off, ALL techs selected.
function woClearChipState(){ try { _woUnscheduledFilter = false; _woTechInit = true; _woTechFilter = (typeof _woUniqueTechNames==='function' ? _woUniqueTechNames() : []); } catch(e){} }
// 'Has state' = actually narrowing: unscheduled on, OR a PROPER SUBSET of techs selected (all-selected and
// none-selected both mean "no narrowing", so neither counts as state). r244.
function woHasChipState(){
  var total = (typeof _woUniqueTechNames==='function') ? _woUniqueTechNames().length : 0;
  var sel = (typeof _woTechFilter!=='undefined' && _woTechFilter.length) || 0;
  return !!_woUnscheduledFilter || (sel > 0 && sel < total);
}

// Load-on-demand search state: the WO list shows a bounded working set; typing in the
// search box also queries the FULL work-order history in the cloud and merges matches.
var _woCloudRows = [], _woCloudBusy = false, _woPage = 1, _woSearchTimer = null;
var WO_LIST_PAGE = 100;
function _woGoPage(n){ _woPage = n; renderWorkOrders(); var t=document.getElementById('wo-list-body'); if(t&&t.scrollIntoView) t.scrollIntoView({block:'start'}); }
function _woSearch(){
  var term = ((document.getElementById('wo-search')||{}).value||'').trim();
  _woPage = 1;
  if (_woSearchTimer) clearTimeout(_woSearchTimer);
  if (!term) { _woCloudRows = []; _woCloudBusy = false; renderWorkOrders(); return; }
  _woSearchTimer = setTimeout(function(){
    if (typeof fetchWorkOrdersCloud !== 'function') { renderWorkOrders(); return; }
    _woCloudBusy = true; try{ renderWorkOrders(); }catch(e){}
    fetchWorkOrdersCloud({ search: term, limit: 400 }).then(function(res){
      _woCloudBusy = false; _woCloudRows = (res && res.data) || [];
      try{ renderWorkOrders(); }catch(e){}
    }).catch(function(){ _woCloudBusy = false; try{ renderWorkOrders(); }catch(e){} });
  }, 300);
}

function woSort(field) {
  if (_woSortField === field) { _woSortAsc = !_woSortAsc; }
  else { _woSortField = field; _woSortAsc = true; }
  renderWorkOrders();
}

// r623: the status tabs this list shows together — the hidden JSON list (saved by Favorites), or an older single value.
function _woStatusSet(){
  var h = document.getElementById('wo-filter-statuses'), arr = [];
  try { arr = h && h.value ? JSON.parse(h.value) : []; } catch(e){ arr = []; }
  if (!Array.isArray(arr)) arr = [];
  var one = (document.getElementById('wo-filter-status')||{}).value || '';
  if (!arr.length && one) arr = [one];
  return arr.filter(function(x){ return typeof x === 'string' && x; });
}
function _woSetStatusSet(arr){
  var h = document.getElementById('wo-filter-statuses'); if (h) h.value = (arr && arr.length) ? JSON.stringify(arr) : '';
  var sf = document.getElementById('wo-filter-status'); if (sf) sf.value = '';
  try { if (h) h.dispatchEvent(new Event('change', { bubbles:true })); } catch(e){}
}
function woChipClick(status) {
  // r623: a tab turns ON or OFF — several can be on (Dawn 12/21: "sort by multiple … not just one"); All clears them all.
  if (status === '__unscheduled__') {
    _woUnscheduledFilter = !_woUnscheduledFilter;
  } else if (!status) {
    _woUnscheduledFilter = false; _woSetStatusSet([]);
  } else {
    var set = _woStatusSet(), i = set.indexOf(status);
    if (i >= 0) set.splice(i, 1); else set.push(status);
    _woSetStatusSet(set);
  }
  _woPage = 1;
  renderWorkOrders();
  if (typeof _favSyncTrigger==='function') { try{ _favSyncTrigger('workorders'); }catch(e){} }
}

function woQuickFilterStatus(status) {
  _woSetStatusSet(status ? [status] : []);   // r623
  renderWorkOrders();
}

// ── r235 Option B: Filters popover + multi-select Tech ─────────────────────
function toggleWOFilters(ev){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  var p = document.getElementById('wo-filters-panel'); if (!p) return;
  var show = (p.style.display === 'none' || !p.style.display);
  p.style.display = show ? 'block' : 'none';
  if (show){ renderWOTechChips(); setTimeout(function(){ document.addEventListener('click', _woFiltersOutside); }, 0); }
  else { document.removeEventListener('click', _woFiltersOutside); }
}
function _woFiltersOutside(e){
  // r237 FIX: a click on a tech chip re-renders the chip list (innerHTML replaced), which DETACHES the
  // clicked node before this bubbling handler runs. A detached target (isConnected===false) is therefore
  // NOT an outside click — ignore it, or the panel would wrongly close on every chip toggle.
  if (e.target && e.target.isConnected === false) return;
  var p = document.getElementById('wo-filters-panel'), b = document.getElementById('wo-filters-btn');
  if (p && !p.contains(e.target) && b && !b.contains(e.target)){ p.style.display='none'; document.removeEventListener('click', _woFiltersOutside); }
}
// r236/r238b: list each technician ONCE. DB.team can carry duplicate member rows (same name, different id —
// e.g. staging has "Dawn Brown" ×6). The filter matches by NAME, so collapse to unique names in first-seen
// order. Shared by the chip picker and "Select all" so they never diverge.
function _woUniqueTechNames(){
  var seen = {}, names = [];
  (DB.team||[]).forEach(function(m){ if(!m||!m.name) return; var k=String(m.name).trim().toLowerCase(); if(!k||seen[k]) return; seen[k]=1; names.push(m.name); });
  return names;
}
function renderWOTechChips(){
  var el = document.getElementById('wo-filter-tech-chips'); if (!el) return;
  _woEnsureTechDefault();   // r239b: default to all-selected before drawing the chips
  var names = _woUniqueTechNames();
  if (!names.length){ el.innerHTML = '<span style="font-size:12px;color:#90a4ae">No technicians</span>'; return; }
  el.innerHTML = names.map(function(nm){
    var on = _woTechFilter.indexOf(nm) >= 0;
    return '<span class="wo-techchip" data-tech="'+escHtml(nm)+'" style="display:block;width:100%;box-sizing:border-box;text-align:left;cursor:pointer;user-select:none;border-radius:8px;padding:8px 12px;font-size:12.5px;font-weight:600;border:1px solid '+(on?'#1565c0':'#e0e7ef')+';background:'+(on?'#1565c0':'#fff')+';color:'+(on?'#fff':'#546e7a')+'">'+(on?'✓ ':'')+escHtml(nm)+'</span>';
  }).join('');
  if (!el.dataset.wired){
    el.addEventListener('click', function(e){ var c = e.target.closest('.wo-techchip'); if (!c) return; e.stopPropagation(); woToggleTech(c.getAttribute('data-tech')||''); });  // r237: stop bubbling so the outside-click handler never sees a chip click
    el.dataset.wired = '1';
  }
}
function woToggleTech(name){
  if (!name) return;
  var i = _woTechFilter.indexOf(name);
  if (i >= 0) _woTechFilter.splice(i,1); else _woTechFilter.push(name);
  _woPage = 1; renderWOTechChips(); renderWorkOrders();
  if (typeof _favSyncTrigger==='function'){ try{ _favSyncTrigger('workorders'); }catch(e){} }
}
function woClearTechs(){
  _woTechFilter = []; _woPage = 1; renderWOTechChips(); renderWorkOrders();
  if (typeof _favSyncTrigger==='function'){ try{ _favSyncTrigger('workorders'); }catch(e){} }
}
// r238b: tick every technician at once (OR filter → all WOs that have any tech assigned).
function woSelectAllTechs(){
  _woTechFilter = _woUniqueTechNames(); _woPage = 1; renderWOTechChips(); renderWorkOrders();
  if (typeof _favSyncTrigger==='function'){ try{ _favSyncTrigger('workorders'); }catch(e){} }
}
// r238b/r239b: Reset — return the list to its DEFAULT view: clear search/status/priority/type/brand and
// unscheduled, and SELECT ALL techs (the default = every work order that has a tech). Not "empty techs" —
// all techs selected, exactly as the list opens.
function woResetAllFilters(){
  try {
    var s = document.getElementById('wo-search'); if (s) s.value = '';
    var st = document.getElementById('wo-filter-status'); if (st) st.value = '';
    var sts = document.getElementById('wo-filter-statuses'); if (sts) sts.value = '';   // r623
    var pr = document.getElementById('wo-filter-priority'); if (pr) pr.value = '';
    var ty = document.getElementById('wo-filter-type'); if (ty) ty.value = '';
    var br = document.getElementById('wo-filter-brand'); if (br) br.value = '';
    _woUnscheduledFilter = false; _woCloudRows = []; _woPage = 1;
    _woTechInit = true; _woTechFilter = _woUniqueTechNames();   // default = ALL techs selected
    if (_woSearchTimer) { clearTimeout(_woSearchTimer); _woSearchTimer = null; }
  } catch(e){}
  if (typeof renderWOTechChips === 'function') renderWOTechChips();
  renderWorkOrders();
  if (typeof _favSyncTrigger==='function'){ try{ _favSyncTrigger('workorders'); }catch(e){} }
}

function toggleWOMenu(woId) {
  var m = document.getElementById('womenu-'+woId);
  if (!m) return;
  var isOpen = m.style.display !== 'none';
  document.querySelectorAll('[id^="womenu-"]').forEach(function(el){ el.style.display='none'; });
  if (!isOpen) m.style.display = 'block';
}

// r431: the one-tap status cycle on the list's status pill is GONE (Dawn 12-7: a tech tapped it and put two
// unfinished WOs into "Ready For Office-Review" — which also emailed the office). A tap on the pill now just opens
// the work order; status is changed only inside the WO, from the status dropdown, where you can see what you pick.

// r432 — Status history on the work order: every status change as the DATABASE recorded it (trg_wo_status_history),
// newest first: when, who, from → to. Office only (audit.view — the database refuses the read for everyone else).
function _woHistVal(v){ if (v == null) return ''; try { var j = JSON.parse(v); return (typeof j === 'string') ? j : String(v); } catch(e){ return String(v); } }
async function _woLoadStatusHistory(woId){
  var box = document.getElementById('wo-status-history'), body = document.getElementById('wo-status-history-body'), cnt = document.getElementById('wo-status-history-count');
  if (!box || !body) return;
  box.style.display = 'none'; box.open = false; body.innerHTML = ''; if (cnt) cnt.textContent = '';
  box.setAttribute('data-woid', woId || '');
  if (!woId || !(typeof hasPermission === 'function' && hasPermission('audit.view'))) return;
  if (typeof _sb === 'undefined' || !_sb) return;
  box.style.display = '';
  body.innerHTML = '<div style="color:#90a4ae;padding:4px 0">Loading…</div>';
  var res;
  try { res = await _sb.from('probid_audit').select('created_at,actor_name,old_value,new_value,note').eq('record_type','work_order').eq('record_id', woId).eq('event','wo_status_changed').order('created_at', { ascending:false }).limit(100); }
  catch(e){ res = { error: e }; }
  if (box.getAttribute('data-woid') !== woId) return;   // another WO was opened meanwhile
  if (!res || res.error) { body.innerHTML = '<div style="color:#c62828;padding:4px 0">Couldn’t load the history (' + escHtml((res && res.error && res.error.message) || 'offline') + ').</div>'; return; }
  var rows = res.data || [];
  if (cnt) cnt.textContent = '(' + rows.length + ')';
  if (!rows.length) { body.innerHTML = '<div style="color:#90a4ae;padding:4px 0">No status changes recorded yet.</div>'; return; }
  body.innerHTML = rows.map(function(r){
    var when = r.created_at ? new Date(r.created_at).toLocaleString('en-US', { month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' }) : '';
    var from = _woHistVal(r.old_value), to = _woHistVal(r.new_value);
    return '<div style="display:flex;gap:10px;padding:5px 0;border-top:1px solid #eef2f7">'
      + '<span style="min-width:150px;color:#78909c">' + escHtml(when) + '</span>'
      + '<span style="min-width:120px;font-weight:600">' + escHtml(r.actor_name || '') + '</span>'
      + '<span>' + escHtml(from || '(none)') + ' → <b>' + escHtml(to || '(none)') + '</b></span></div>';
  }).join('');
}

// Wire up event delegation for the WO list
function _wireWOListEvents() {
  var body = document.getElementById('wo-list-body');
  if (!body) return;

  // Row click → open WO
  body.addEventListener('click', function(e) {
    // WO number link
    var numLink = e.target.closest('.wo-num-link');
    if (numLink) { e.stopPropagation(); openWorkOrder(numLink.dataset.woid); return; }

    // Status badge → open the WO (r431: no more tap-to-cycle)
    var badge = e.target.closest('.wo-status-badge');
    if (badge) { e.stopPropagation(); openWorkOrder(badge.dataset.woid); return; }

    // Menu button
    var menuBtn = e.target.closest('.wo-menu-btn');
    if (menuBtn) { e.stopPropagation(); toggleWOMenu(menuBtn.dataset.woid); return; }

    // Menu items
    var menuItem = e.target.closest('.wo-menu-item');
    if (menuItem) {
      e.stopPropagation();
      var action = menuItem.dataset.action;
      var woid = menuItem.dataset.woid;
      toggleWOMenu(woid);
      if (action==='edit') openWorkOrder(woid);
      if (action==='delete') deleteWorkOrder(woid);
      return;
    }

    // Sort headers
    var sortHdr = e.target.closest('.wo-sort-hdr');
    if (sortHdr) { woSort(sortHdr.dataset.field); return; }

    // Row click — but not if menu wrap
    if (e.target.closest('.wo-menu-wrap')) return;
    var row = e.target.closest('.wo-list-row');
    if (row) openWorkOrder(row.dataset.woid);
  });

  // Row hover: r581 — drawn by the shared list style (list-rows-css in index.html), not set here.

  // Close menus on outside click
  document.addEventListener('click', function(e) {
    if (!e.target.closest('.wo-menu-wrap')) {
      document.querySelectorAll('[id^="womenu-"]').forEach(function(el){ el.style.display='none'; });
    }
    // Close the customer / vehicle autocomplete dropdowns on any click outside them.
    // (They used to only close when you SELECTED something, which trapped the fleet toggle
    // behind the auto-opened list.)
    if (!e.target.closest('#wo-customer-name') && !e.target.closest('#wo-customer-dropdown')) {
      var _cd=document.getElementById('wo-customer-dropdown'); if(_cd) _cd.style.display='none';
    }
    if (!e.target.closest('#wo-vehicle-name') && !e.target.closest('#wo-vehicle-dropdown')) {
      var _vd=document.getElementById('wo-vehicle-dropdown'); if(_vd) _vd.style.display='none';
    }
  });
  // Esc closes those autocomplete dropdowns too.
  document.addEventListener('keydown', function(e) {
    if (e.key==='Escape' || e.keyCode===27) {
      var _cd=document.getElementById('wo-customer-dropdown'); if(_cd) _cd.style.display='none';
      var _vd=document.getElementById('wo-vehicle-dropdown'); if(_vd) _vd.style.display='none';
    }
  });
}

// ---- Internal-fleet toggle (Customer is the primary path; fleet is tucked away) ----
function _woShowFleet(show){
  var wrap=document.getElementById('wo-fleet-wrap');
  var tog=document.getElementById('wo-fleet-toggle');
  var cust=document.getElementById('wo-customer-wrap');
  var contact=document.getElementById('wo-contact-bar');
  if(wrap) wrap.style.display = show ? 'flex' : 'none';
  // Fleet work is always our own fleet (no customer), so hide the customer picker in fleet mode
  // and bring it back when this is customer work. Keeps the user from being asked "who's the customer".
  if(cust) cust.style.display = show ? 'none' : 'flex';
  // Contacts belong to a customer, so they're meaningless for fleet work — hide the Contact box too.
  if(contact) contact.style.display = show ? 'none' : 'flex';
  // Fleet work orders are internal: also hide job-site address, billing rates, the field-docs card,
  // and the Field Log / Phases / Field Docs tabs — everything tagged .wo-fleet-hide — by flagging the modal.
  var modal=document.getElementById('modal-work-order'); if(modal) modal.classList.toggle('wo-fleet', !!show);
  if(tog)  tog.style.display  = show ? 'none' : '';
  if(show){ var v=document.getElementById('wo-vehicle-name'); if(v){ try{ v.focus(); }catch(e){} } }
}

// ---- OPEN / NEW ----
// r436 — Bill To for ONE work order. Default (box unticked) = the customer's Bill To, shown on the line above the
// tick box; ticked = this job's own Bill To (wo.billTo), used by every invoice made from the WO (_woBillTo).
function _woBillDefaultText(){
  var cid = (document.getElementById('wo-customer-id')||{}).value || '';
  var cust = cid ? (DB.customers||[]).find(function(c){ return c.id===cid; }) : null;
  if (!cust) return 'Default: the customer’s Bill To (pick the customer first)';
  var b = (typeof _custBillTo==='function') ? _custBillTo(cust) : {};
  var line = [b.addr, [b.city, b.state].filter(Boolean).join(', '), b.zip].filter(Boolean).join(' ');
  return 'Default: ' + (b.name || cust.name || '') + (line ? ' — ' + line : '') + (b.fromBillTo ? ' (account Bill To)' : ' (customer address)');
}
function _woBillRefresh(){
  var d = document.getElementById('wo-bill-default'); if (d) d.textContent = _woBillDefaultText();
}
function woBillToggle(){
  var own = !!(document.getElementById('wo-bill-own')||{}).checked, f = document.getElementById('wo-bill-fields');
  if (f) f.style.display = own ? '' : 'none';
  if (own) { try { var n = document.getElementById('wo-bill-name'); if (n && !n.value) n.focus(); } catch(e){} }
  // (the tick box's change event marks the WO unsaved through the modal's own listener)
}
function _woBillLoad(wo){
  var b = (wo && typeof _woHasBillTo==='function' && _woHasBillTo(wo)) ? wo.billTo : null;
  var set = function(id,v){ var el=document.getElementById(id); if (el) el.value = v || ''; };
  set('wo-bill-name', b && b.name); set('wo-bill-street', b && b.street); set('wo-bill-city', b && b.city);
  set('wo-bill-state', b && b.state); set('wo-bill-zip', b && b.zip); set('wo-bill-email', b && b.email);
  var cb = document.getElementById('wo-bill-own'); if (cb) cb.checked = !!b;
  var f = document.getElementById('wo-bill-fields'); if (f) f.style.display = b ? '' : 'none';
  _woBillRefresh();
}
// The Bill To the form says to save: null = the customer's (unticked, or ticked with no address — same rule as r430).
function _woBillRead(){
  var cb = document.getElementById('wo-bill-own'); if (!cb || !cb.checked) return null;
  var g = function(id){ return String((document.getElementById(id)||{}).value||'').trim(); };
  var b = { name:g('wo-bill-name'), street:g('wo-bill-street'), city:g('wo-bill-city'), state:g('wo-bill-state').toUpperCase(), zip:g('wo-bill-zip'), email:g('wo-bill-email') };
  return (b.street || b.city || b.zip) ? b : null;
}
window.woBillToggle = woBillToggle; window._woBillLoad = _woBillLoad; window._woBillRead = _woBillRead; window._woBillRefresh = _woBillRefresh;

function openNewWorkOrder() {
  window._woPendingTeam = []; window._woOpenedStamp = '';   // r529: a new WO has no saved record to compare   // r528: techs picked before the first Save (kept until the WO is saved)
  if (window._woRtfFullId) woRtfCollapse();   // r443
  var _nl = document.getElementById('wo-notes-list'); if (_nl) _nl.innerHTML = '<div style="font-size:12px;color:#90a4ae">Notes can be added once the work order is saved (or type one now — it goes in with the first Save).</div>';   // r447
  _woCurrentId = null;
  window._newWOLeadId = null;   // r384: only Leads → Create work order sets this (after this reset)
  window._convertingIssueId = null; // clear any stale vehicle-issue conversion link
  _woClearLockUI();   // r343: never inherit a closed WO's view-only lock / banner
  if (typeof _woLoadStatusHistory==='function') _woLoadStatusHistory(null);   // r432: a new WO has no history (hide the last one's)
  // r343: same reset openWorkOrder has had since r56 — a locked rich-text box (contenteditable=false) was skipped by
  // the clear below, so the PREVIOUS order's Work Requested / Work Performed text showed on the new order.
  ['wo-description','wo-work-performed'].forEach(function(rid){
    var rel=document.getElementById(rid);
    if(rel){ rel.setAttribute('contenteditable','true'); rel.style.background=''; try{ rel.innerHTML=''; }catch(e){} }
  });
  var today = getTodayISO();
  // Clear fields
  ['wo-customer-name','wo-customer-id','wo-vehicle-name','wo-vehicle-id','wo-description','wo-work-performed',
   'wo-ref-num','wo-site-addr','wo-site-city','wo-site-state','wo-site-zip','wo-site-id',
   'wo-internal-notes','wo-date-followup','wo-scheduled-date','wo-scheduled-time',
   'wo-created-date','wo-closed-date','wo-requested-by'].forEach(function(id){   // r649: + Requested by
    var el=document.getElementById(id); if(!el) return;
    if(el.contentEditable==='true'){
      // Rich-text (contenteditable) fields ignore .value — clear via the RTF loader
      if(typeof woRtfLoad==='function') woRtfLoad(id,'',false);
      else { el.innerHTML=''; if(typeof _woRtfPlaceholder==='function') _woRtfPlaceholder(id); }
    } else {
      el.value='';
    }
  });
  if (typeof renderAssignedTechs==='function') renderAssignedTechs(null);   // r343: don't show the previous WO's team/hours
  // r575: the location box is drawn fresh for a new work order — before, it kept the LAST opened job's box (pin included), so a
  // new WO's first Save could take another job's pin (live check found it; prod checked: no job has another job's pin)
  try { if (typeof woGeoRender==='function') woGeoRender(null); } catch(e){}
  _woBillLoad(null);   // r436: a new WO bills to the customer until someone ticks 'Bill this job to someone else'
  var reqEl=document.getElementById('wo-date-requested'); if(reqEl) reqEl.value=today;
  document.getElementById('wo-modal-title').textContent='New Work Order';
  document.getElementById('wo-modal-num').textContent='';
  document.getElementById('wo-urgent-badge').style.display='none';
  document.getElementById('wo-btn-invoice').style.display='none';
  var printBtn=document.getElementById('wo-btn-print'); if(printBtn) printBtn.style.display='none';
  var printBtnTop=document.getElementById('wo-btn-print-top'); if(printBtnTop) printBtnTop.style.display='none';

  // Populate status dropdown
  _populateWOStatusSelect();
  // Set defaults
  var statusEl=document.getElementById('wo-status');
  if (statusEl) {
    // Find 'New' case-insensitively, or use first available status
    var newOpt = Array.from(statusEl.options).find(function(o){
      return (typeof _woIsNewStatus==='function'?_woIsNewStatus:function(x){return String(x||'').trim().toLowerCase()==='new';})(o.value);   // r443: the built-in New, whatever it is called
    });
    statusEl.value = newOpt ? newOpt.value : (statusEl.options[0] ? statusEl.options[0].value : 'New');
  }
  var priorityEl=document.getElementById('wo-priority'); if(priorityEl) priorityEl.value='Normal';
  _populateWOServiceTypeSelect();
  _populateWORepSelect(null);

  // Default labor/tax rates — r234: from the COMPANY source (brand×class labor table + company tax),
  // so WOs and quotes agree. woSettings stays as a fallback only.
  var settings = DB.woSettings || {};
  var _woDefBrand = (typeof _defaultBrandForUser==='function') ? _defaultBrandForUser() : 'TCSS';
  var lrEl=document.getElementById('wo-labor-rate'); if(lrEl) lrEl.value=(typeof companyLaborRate==='function')?companyLaborRate(_woDefBrand,'Standard'):(settings.defaultLaborRate||125);
  var txEl=document.getElementById('wo-tax-rate');   if(txEl) txEl.value=(DB.settings&&DB.settings.taxRate!=null)?DB.settings.taxRate:(settings.defaultTaxRate||0);

  // r522: a NEW WO has no company choice — a change order takes its parent's, otherwise the customer decides (set when
  // the customer is picked). Shown as a fixed label for everyone.
  (function(){
    var _pb = window._newWOParentId ? _woCompanyFor({ parentWoId: window._newWOParentId }) : null;
    _woShowCompany(_pb, _pb ? 'Same as the work order this changes.' : 'Follows the customer. Fixed once saved.', false);
  })();
  // r373 (rule 67): a new WO belongs to the installing company by default; people in more than one company can change it.
  if(typeof coMountPicker==='function') coMountPicker('wo-co-wrap','wo-co', coInstaller());

  // Reset contact field
  var ctNameEl=document.getElementById('wo-contact-name'); if(ctNameEl){ ctNameEl.value=''; ctNameEl.placeholder='— Select customer first —'; ctNameEl._woContacts=null; }
  var ctHiddenEl=document.getElementById('wo-contact'); if(ctHiddenEl) ctHiddenEl.value='';
  _updateWOContactBar(null);

  // Internal notes only for office/owner
  var intSection=document.getElementById('wo-internal-notes-section');
  if(intSection) intSection.style.display=(typeof hasPermission==='function'&&hasPermission('wo.internal_notes'))?'':'none';

  // Apply WO permission gating (shared with the existing-WO open path).
  _applyWOPermissions();
  switchWOTab(_woOpensOnFieldLog()?'fieldlog':'labor');   // r443: techs + lead techs land on the Field Log
  setTimeout(function(){var cp=document.getElementById('wo-change-orders-panel');if(cp){var woId=_woCurrentId;cp.innerHTML=renderWOChangeOrders(woId);var wo=(DB.workOrders||[]).find(function(w){return w.id===woId;});if(wo&&wo.parentWoId&&wo.isChangeOrder){var par=(DB.workOrders||[]).find(function(w){return w.id===wo.parentWoId;});if(par)_renderParentWOBanner(par);}}},200);
  // New WO: Customer is the path; internal-fleet is collapsed behind its toggle.
  _woShowFleet(false);
  openModal('modal-work-order');
  // Track unsaved edits for the close-guard; start clean (field clears above aren't "edits").
  _wireWODirty();
  _woDirty = false;
  // Put the cursor in the customer search so the user can type immediately.
  setTimeout(function(){ var c=document.getElementById('wo-customer-name'); if(c){ try{ c.focus(); }catch(e){} } }, 60);
}

// ── Work Order unsaved-changes guard (mirrors the quote's nav warning) ──────────
var _woDirty = false;
var _woNavTarget = null;
function _wireWODirty(){
  var m = document.getElementById('modal-work-order');
  if (!m || m._dirtyWired) return;
  // r314: on an EXISTING work order a status pick is saved instantly by onWOStatusChange (setWOStatus →
  // cloud), so it must NOT count as an unsaved edit — before this, any status change followed by × asked
  // "Unsaved changes — Discard & Close?" even though everything was already saved (Dawn, WO-904522).
  // A brand-new WO's status still counts (it only persists on the first Save).
  function _markWODirty(e){
    var t = e && e.target;
    if (t && t.id === 'wo-status' && typeof _woCurrentId !== 'undefined' && _woCurrentId) return;
    if (t && t.closest && t.closest('#wo-internal-notes-section')) return;   // r447: notes save on their own (Add note)
    _woDirty = true;
  }
  m.addEventListener('input',  _markWODirty);
  m.addEventListener('change', _markWODirty);
  m._dirtyWired = true;
}
// Close the work-order modal via the × button — but if the user has typed/changed
// anything that isn't saved, confirm first so a stray close can't wipe their work.
// A clean (untouched) work order closes immediately with no prompt.
async function woTryClose(){
  if (!_woDirty && typeof _woNoteComposerText==='function' && _woNoteComposerText()) {   // r447: a typed note not added yet
    var add = (typeof showConfirm === 'function') ? await showConfirm('You typed a note but did not add it.\n\nAdd it before closing?', { title:'Note not added', okLabel:'Add note', cancelLabel:'Discard note' }) : false;
    if (add) { await woNoteAdd(); if (_woNoteComposerText()) return; }
  }
  if (_woDirty){
    // r592 (Joe): the same two choices as every other unsaved prompt — Stay / Save and Close (+ small "Close without saving")
    var ans = (typeof window._unsavedAsk === 'function') ? await window._unsavedAsk()
      : ((typeof showConfirm === 'function' && await showConfirm('You have unsaved changes on this work order.\n\nClose without saving them?', { title:'Unsaved changes', okLabel:'Close without saving', cancelLabel:'Stay', danger:true })) ? 'leave' : 'stay');
    if (ans === 'stay') return;
    if (ans === 'save') {
      if (typeof saveWorkOrder === 'function') await saveWorkOrder();   // clears _woDirty on success
      if (_woDirty) return;                                              // not saved (the reason is on screen) — stay
    }
  }
  _woDirty = false;
  if (typeof closeModal === 'function') closeModal('modal-work-order');
}
function woNavWarnStay(){
  var mod = document.getElementById('modal-wo-nav-warn'); if (mod) mod.style.display='none';
  _woNavTarget = null;
}
function woNavWarnDiscard(){
  var mod = document.getElementById('modal-wo-nav-warn'); if (mod) mod.style.display='none';
  _woDirty = false;
  var t = _woNavTarget; _woNavTarget = null;
  if (t && typeof goPage==='function') goPage(t);
}
async function woNavWarnSave(){
  var mod = document.getElementById('modal-wo-nav-warn'); if (mod) mod.style.display='none';
  var t = _woNavTarget; _woNavTarget = null;
  if (typeof saveWorkOrder==='function') await saveWorkOrder();   // clears _woDirty on success; returns early (still dirty) on validation error
  if (typeof _woDirty==='undefined' || !_woDirty){
    if (t && typeof goPage==='function') goPage(t);
  }
  // If the save failed validation (_woDirty still true), stay on the WO — saveWorkOrder already showed the reason.
}

// Gate the open Work Order modal by role, for BOTH the new-WO and existing-WO open paths. This was
// previously inline in openNewWorkOrder only, so openWorkOrder (what a field tech uses for their
// assigned job) applied NO gating — a tech could edit the Description and Resolution. Those two are
// rich-text contenteditable divs, where readOnly does NOTHING, so we set contenteditable=false and
// hide their toolbars. Techs READ these; office/management EDIT (wo.edit). Also gates financials
// (wo.view_financial), invoice (wo.invoice), change orders (wo.change_order), status (wo.change_status).
function _applyWOPermissions(){
  if (typeof hasPermission!=='function') return;
  var canFin=hasPermission('wo.view_financial'), canEdit=hasPermission('wo.edit'),
      canInv=hasPermission('wo.invoice'), canCO=hasPermission('wo.change_order'),
      // r54: a field tech can set status too (mobile-only list), via wo.status_field — not just wo.change_status.
      canStatus=hasPermission('wo.change_status')||hasPermission('wo.status_field');
  setTimeout(function(){
    try {
      var lb=document.getElementById('wo-labor-rate'); if(lb&&lb.closest&&lb.closest('div')) lb.closest('div').style.display=canFin?'':'none';
      var tx=document.getElementById('wo-tax-rate');   if(tx&&tx.closest&&tx.closest('div')) tx.closest('div').style.display=canFin?'':'none';
      var bb=document.getElementById('wo-bill-box'); if(bb) bb.style.display=canFin?'':'none';   // r436: billing info
      var ib=document.getElementById('wo-btn-invoice');     if(ib)  ib.style.display=canInv?'':'none';
      var ib2=document.getElementById('wo-btn-invoice-top');if(ib2) ib2.style.display=canInv?'':'none';
      var cb=document.getElementById('wo-btn-co');          if(cb)  cb.style.display=canCO?'':'none';
      if(!canEdit){
        // Plain inputs → read-only + greyed.
        ['wo-site-addr','wo-site-city','wo-site-state','wo-site-zip','wo-ref-num','wo-po-number','wo-scheduled-date','wo-scheduled-time','wo-date-requested','wo-requested-by','wo-date-followup',
         'wo-bill-name','wo-bill-street','wo-bill-city','wo-bill-state','wo-bill-zip','wo-bill-email'].forEach(function(idv){   // r436: + Bill To
          var el=document.getElementById(idv); if(el){ try{el.readOnly=true;}catch(e){} el.style.background='#f5f5f5'; }
        });
        // Selects / customer+contact pickers → disabled.
        ['wo-service-type','wo-priority','wo-customer-name','wo-contact-name','wo-bill-own','wo-site-pick'].forEach(function(idv){   // r443: + Job Site picker
          var el=document.getElementById(idv); if(el){ try{el.disabled=true;}catch(e){} el.style.background='#f5f5f5'; }
        });
        // Rich-text Description + Resolution/Work-Performed: readOnly has NO effect on a contenteditable
        // div, so make them truly non-editable and hide the formatting toolbars. Techs can still read them.
        ['wo-description','wo-work-performed'].forEach(function(idv){
          var el=document.getElementById(idv); if(el){ el.setAttribute('contenteditable','false'); el.style.background='#f5f5f5'; }
          var tb=document.getElementById(idv+'-toolbar'); if(tb) tb.style.display='none';
        });
        // r416 (rule 92): the database keeps every detail change out for a person without "Edit WO Details" — so the
        // screen must not offer them: no Save, no company / site / team changes. Status (field statuses), field logs,
        // checklist, timers and comments stay — those are their field work.
        var _wm=document.getElementById('modal-work-order');
        if(_wm){
          _wm.querySelectorAll('[onclick*="saveWorkOrder"],[onclick*="woSaveSiteFromWO"],[onclick*="openTeamModal"],[onclick*="woRemoveTech"]').forEach(function(b){ b.style.display='none'; });
          var co=document.getElementById('wo-co'); if(co){ try{co.disabled=true;}catch(e){} co.style.background='#f5f5f5'; }
          if(!document.getElementById('wo-fieldonly-note')){
            var note=document.createElement('div'); note.id='wo-fieldonly-note';
            note.style.cssText='background:#e3f2fd;border:1px solid #bbdefb;border-radius:8px;padding:7px 12px;margin:0 0 10px;font-size:12.5px;color:#0d47a1';
            note.textContent='ℹ You can change the status, write your field log and check off the checklist. Those save on their own, no Save button needed. The job details are set by the office.';
            var body=_wm.querySelector('.modal-body')||_wm; body.insertBefore(note, body.firstChild);
          }
        }
      } else {
        var _n=document.getElementById('wo-fieldonly-note'); if(_n) _n.remove();
      }
      if(!canStatus){ var st=document.getElementById('wo-status'); if(st){ try{st.disabled=true;}catch(e){} st.style.background='#f5f5f5'; } }
    } catch(e){}
  }, 320);
}

// r528 (Story 3): a work order window opened from an alert showed the OLD date/status — the download landed a moment
// later and the open window was never redrawn. After every download, an open window whose record changed is redrawn,
// unless the person has typed something not saved yet (then they get a notice and keep their typing).
function _woRecStamp(wo){ return wo ? [wo.updatedAt||'', wo.status||'', wo.scheduledDate||'', (wo.assignedTechs||[]).join('|')].join('~') : ''; }
function woRefreshOpenAfterSync(){
  try {
    var id = _woCurrentId; if (!id) return;
    var m = document.getElementById('modal-work-order');
    if (!m || !(m.classList.contains('open') || m.style.display === 'flex' || m.style.display === 'block')) return;
    var wo = (DB.workOrders||[]).find(function(w){ return w.id === id; }); if (!wo) return;
    var st = _woRecStamp(wo); if (st === window._woOpenedStamp) return;
    var noteTyped = (typeof _woNoteComposerText === 'function') && !!_woNoteComposerText();
    if (_woDirty || noteTyped) {
      window._woOpenedStamp = st;
      if (typeof showToast === 'function') showToast('This work order was changed on another device — save or close to see the latest', 'warning', 6000);
      return;
    }
    openWorkOrder(id);
    if (typeof showToast === 'function') showToast('Updated — this work order changed on another device', 'info', 3500);
  } catch(e){ console.warn('[WO] refresh after sync', e); }
}
window.woRefreshOpenAfterSync = woRefreshOpenAfterSync;
// r530 (Story 3 re-run): opening a work order showed the copy this device downloaded earlier — office saw "Scheduled"
// minutes after the tech changed it. Opening now fetches that ONE work order fresh; if the database has a newer copy
// (and this device has no newer unsent edit) it is taken and the open window redraws (never over unsaved typing).
var _woFreshAt = {};
async function woFreshenOnOpen(id){
  try {
    if (!id || typeof _sb === 'undefined' || !_sb || typeof _mapWORow !== 'function') return;
    var now = Date.now(); if (_woFreshAt[id] && now - _woFreshAt[id] < 5000) return; _woFreshAt[id] = now;
    var r = await _sb.from('work_orders').select('*').eq('id', id).limit(1);
    if (r.error || !r.data || !r.data.length) return;
    var row = r.data[0], local = (DB.workOrders||[]).find(function(w){ return w.id === id; }); if (!local) return;
    var tms = function(t){ var n = Date.parse(t||''); return isNaN(n) ? 0 : n; };
    if (tms(row.updated_at) <= tms(local.updatedAt)) return;          // nothing newer (or this device has a newer unsent edit)
    var fresh = _mapWORow(row); fresh._synced = true;
    Object.keys(fresh).forEach(function(k){ local[k] = fresh[k]; });
    try { if (typeof _officeMarkSynced === 'function') _officeMarkSynced('work_orders', local); } catch(e){}
    try { if (typeof saveDB === 'function') saveDB(); } catch(e){}
    if (_woCurrentId === id) woRefreshOpenAfterSync();
    if (typeof renderWorkOrders === 'function') try { renderWorkOrders(); } catch(e){}
  } catch(e){ console.warn('[WO] freshen on open', e); }
}
window.woFreshenOnOpen = woFreshenOnOpen;
function openWorkOrder(id) {
  if (window._woRtfFullId) woRtfCollapse();   // r443
  window._convertingIssueId = null; // opening an existing WO is never a fresh issue-conversion
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===id; });
  if (!wo) {
    // Historical work order outside the working set — fetch it on demand, then retry.
    if (typeof fetchWorkOrderById==='function') {
      fetchWorkOrderById(id).then(function(f){
        if (f) { openWorkOrder(id); }
        else if (typeof showToast==='function') showToast('Work order not found','error');
      });
    }
    return;
  }
  _woCurrentId = id;
  if (typeof btRecord === 'function') btRecord('wo', id, [wo.woNumber||'Work order', wo.customerName].filter(Boolean).join(' · '), wo.jobName||'');   // r708 Backtrack
  if (typeof tlkWOButton === 'function') tlkWOButton(id);   // r398: 💡 Spotted more work
  _woClearLockUI();   // r343: start from an unlocked form; _applyWOLockUI re-locks below if THIS order is closed

  document.getElementById('wo-modal-title').textContent='Work Order';
  document.getElementById('wo-modal-num').textContent=wo.woNumber||'';
  var _pb=document.getElementById('wo-btn-print'); if(_pb) _pb.style.display='';
  var _pbt=document.getElementById('wo-btn-print-top'); if(_pbt) _pbt.style.display='';
  var urgBadge=document.getElementById('wo-urgent-badge');
  if(urgBadge) urgBadge.style.display=wo.priority==='Urgent'?'inline-block':'none';

  _populateWOStatusSelect(wo.status);
  _populateWOServiceTypeSelect();

  // r56: reset the rich-text editors to an editable, clean state BEFORE populating. Without this, opening a
  // WO that locked them (a tech view, or a closed order) left contenteditable='false', so the next WO's sv
  // fell through to el.value (a no-op on a div) and the PREVIOUS order's "Work Requested" text lingered.
  ['wo-description','wo-work-performed'].forEach(function(rid){
    var rel=document.getElementById(rid);
    if(rel){ rel.setAttribute('contenteditable','true'); rel.style.background=''; try{ rel.innerHTML=''; }catch(e){} }
  });
  function sv(id,val){
    var el=document.getElementById(id);
    if(!el) return;
    // Detect a rich-text editor by its contenteditable attribute (present whether editable or locked), not
    // by its CURRENT state — otherwise a locked field never refreshes and shows stale content.
    if(el.hasAttribute('contenteditable')) {
      var isHtml = val && (/<[a-z][\s\S]*>/i.test(val));
      if(typeof woRtfLoad==='function') woRtfLoad(id, val||'', isHtml); else el.innerHTML = val||'';
    } else {
      el.value=val||'';
    }
  }
  // Set status — fall back to NEW if stored value not in current list
  var statusSel = document.getElementById('wo-status');
  if (statusSel) {
    statusSel.value = wo.status || (typeof _woNewStatusId==='function'?_woNewStatusId():'NEW');   // r443: the built-in New, whatever it is called
    if (!statusSel.value || statusSel.selectedIndex < 0) statusSel.value = (typeof _woNewStatusId==='function'?_woNewStatusId():'NEW');
  }
  sv('wo-priority',       wo.priority||'Normal');
  sv('wo-service-type',   wo.serviceType||'');
  sv('wo-customer-name',  wo.customerName||'');
  sv('wo-customer-id',    wo.customerId||'');
  var _vv=(wo.vehicleId&&(DB.vehicles||[]).find(function(x){return x.id===wo.vehicleId;}))||null;
  sv('wo-vehicle-name',   _vv?(_vv.number||_vv.name||''):'');
  sv('wo-vehicle-id',     wo.vehicleId||'');
  // Reveal the fleet field only when this WO actually is fleet work.
  _woShowFleet(!!wo.vehicleId);
  sv('wo-description',    wo.description||'');
  sv('wo-work-performed', wo.workPerformed||'');
  sv('wo-ref-num',        wo.refNum||'');
  sv('wo-site-addr',      wo.siteAddr||'');
  sv('wo-site-city',      wo.siteCity||'');
  sv('wo-site-state',     wo.siteState||'');
  sv('wo-site-zip',       wo.siteZip||'');
  sv('wo-site-id',        wo.siteId||'');   // r341: saved job site link
  (function(){ var st=(typeof siteById==='function')?siteById(wo.siteId):null; var a=document.getElementById('wo-site-access'); if(a) a.textContent=(st&&st.accessNotes)?'🔑 '+st.accessNotes:''; })();
  if (typeof woSitesRefresh==='function') woSitesRefresh();
  woGeoRender(wo);   // GPS step 1: this job's location
  _woBillLoad(wo);   // r436
  sv('wo-date-requested', wo.dateRequested||'');
  sv('wo-requested-by',   wo.requestedBy||'');   // r649
  sv('wo-date-followup',  wo.dateFollowup||'');
  sv('wo-scheduled-date', wo.scheduledDate||'');
  sv('wo-scheduled-time', wo.scheduledTime||'');
  // Store WT project link
  var woFormEl = document.getElementById('wo-form-wrap');
  if (woFormEl) woFormEl.setAttribute('data-wt-project', wo.wtProjectId||'');
  // Created and closed — format for display
  var createdEl = document.getElementById('wo-created-date');
  if (createdEl) {
    var cDate = wo.createdAt ? new Date(wo.createdAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : '';
    createdEl.value = cDate;
  }
  var closedEl = document.getElementById('wo-closed-date');
  if (closedEl) closedEl.value = wo.dateClosed || '—';
  _woLoadStatusHistory(wo.id);   // r432
  sv('wo-labor-rate',     wo.laborRate||'');
  sv('wo-tax-rate',       wo.taxRate||'');
  sv('wo-internal-notes', '');   // r447: the box is now the 'add a note' composer; notes are a log below it
  if (typeof woNotesLoad==='function') woNotesLoad(wo);
  // r214: brand picker — show the WO's saved brand (or the user's default if never set), gated by permission.
  // r410: a WO with no saved brand shows its linked QUOTE's letterhead before the person's default (rule 67).
  // r522: fixed — the saved company, else (older WOs) where it came from. Read-only for everyone.
  (function(){
    var _b = (wo.brand==='DCC'||wo.brand==='TCSS') ? wo.brand : (_woCompanyFor({ parentWoId:wo.parentWoId, quoteId:wo.quoteId, customerId:wo.customerId }) || 'TCSS');
    var _lq = wo.quoteId ? (DB.quotes||[]).find(function(x){ return x.id===wo.quoteId; }) : null;
    var _why = wo.parentWoId ? 'Same as the work order this changes.' : (_lq ? ('From quote '+(_lq.num||'')+'.') : 'Set from the customer when made.');
    _woShowCompany(_b, _why + ' Can\'t be changed.', false);
  })();
  if(typeof coMountPicker==='function') coMountPicker('wo-co-wrap','wo-co', wo.ownerCo || coInstaller());   // r373
  woRenderQuoteLink(wo);   // r467

  // Populate contacts for this customer
  _populateWOContacts(wo.customerId, wo.contactId);

  // Show/hide invoice button
  var invBtn = document.getElementById('wo-btn-invoice');
  if(invBtn) invBtn.style.display=(wo.status==='Ready for Pricing'&&(typeof hasPermission==='function'&&hasPermission('wo.invoice')))?'':'none';

  // Internal notes visibility
  var intSection=document.getElementById('wo-internal-notes-section');
  if(intSection) intSection.style.display=(typeof hasPermission==='function'&&hasPermission('wo.internal_notes'))?'':'none';

  // r23: gate editable fields by role (description/resolution read-only for techs, etc.)
  _applyWOPermissions();
  // r54: a closed WO opens view-only (with a Re-open for wo.reopen holders).
  if (typeof _applyWOLockUI==='function') _applyWOLockUI(wo);

  window._woOpenedStamp = _woRecStamp(wo);   // r528/r529: what this window shows, to redraw it if a download changes the record
  setTimeout(function(){ woFreshenOnOpen(id); }, 0);   // r530: and check the database for a newer copy
  switchWOTab(_woOpensOnFieldLog()?'fieldlog':'labor');   // r443: techs + lead techs land on the Field Log
  setTimeout(function(){var cp=document.getElementById('wo-change-orders-panel');if(cp){var woId=_woCurrentId;cp.innerHTML=renderWOChangeOrders(woId);var wo=(DB.workOrders||[]).find(function(w){return w.id===woId;});if(wo&&wo.parentWoId&&wo.isChangeOrder){var par=(DB.workOrders||[]).find(function(w){return w.id===wo.parentWoId;});if(par)_renderParentWOBanner(par);}}},200);
  openModal('modal-work-order');

  // Expenses load lazily (switchWOTab 'expenses' + createWOInvoice), NOT synchronously on open —
  // fetching on every open made the prev/next arrows lag a network round-trip per step.
  // A short debounce refreshes the header expense total once you PAUSE on a WO: rapid arrow
  // stepping keeps clearing the timer, so stepping stays instant; landing updates the total.
  if (typeof ensureWOExpensesLoaded === 'function') {
    if (window._woExpHeaderTimer) clearTimeout(window._woExpHeaderTimer);
    window._woExpHeaderTimer = setTimeout(function(){
      ensureWOExpensesLoaded(id).then(function(){
        if (_woCurrentId !== id) return;
        if (typeof refreshWOQuickStats === 'function') refreshWOQuickStats(id);
        if (_woTab === 'expenses') { var c=document.getElementById('wo-tab-content'); if(c) c.innerHTML = renderWOExpensesTab(id); }
      });
    }, 500);
  }

  // Hot notes
  _checkHotNotes(wo.customerId, wo.id, false);

  // Prev/next arrows — step through work orders by number
  if (typeof showDocNav === 'function') showDocNav('wo', id, openWorkOrder, null, 'modal-work-order');

  // Track unsaved edits for the leave-without-saving guard; start clean after populating.
  _wireWODirty();
  _woDirty = false;
}

function _checkHotNotes(customerId, woId, isNew) {
  var cust = (DB.customers||[]).find(function(c){ return c.id===customerId; });
  if (!cust) return;
  var isOffice = _currentUser && ['owner','manager','back_office','estimator'].includes(_currentUser.role);
  var queue = [];

  // Tech hot note — anyone assigned to this WO sees it, every single time
  var wo = woId && woId !== 'new' ? (DB.workOrders||[]).find(function(w){ return w.id===woId; }) : null;
  var assignedNames = wo ? (wo.assignedTechs||[]).map(function(t){ return typeof t==='string'?t:(t.name||''); }) : [];
  var currentName = _currentUser ? (_currentUser.name||_currentUser.email||'') : '';
  var isAssigned = assignedNames.some(function(n){ return n && currentName && n.toLowerCase()===currentName.toLowerCase(); });
  if (isAssigned && cust.hotNoteTech) {
    queue.push({ title:'⚡ Tech Notice — '+escHtml(cust.name), body:cust.hotNoteTech, icon:'⚡' });
  }

  // Office alert — fires every time for office roles
  var officeMsg = (cust.moduleAlerts && cust.moduleAlerts.workorder) || (isNew ? cust.hotNoteOffice : null);
  if (isOffice && officeMsg) {
    queue.push({ title:'🏢 Office Alert — '+escHtml(cust.name), body:officeMsg, icon:'🏢' });
  }

  if (queue.length) _showHotNotesQueue(queue);
}

var _hotNotesQueueItems = [];
function _showHotNotesQueue(items) {
  _hotNotesQueueItems = items.slice();
  _showNextHotNote();
}
function _showNextHotNote() {
  if (!_hotNotesQueueItems.length) return;
  var item = _hotNotesQueueItems[0];
  var popup = document.getElementById('hot-notes-popup');
  document.getElementById('hot-notes-icon').textContent = item.icon||'⚡';
  document.getElementById('hot-notes-title').textContent = item.title||'Customer Notice';
  document.getElementById('hot-notes-body').textContent  = item.body||'';
  if(popup) popup.style.display='flex';
}
function dismissHotNotes() {
  _hotNotesQueueItems.shift();
  var popup = document.getElementById('hot-notes-popup');
  if (_hotNotesQueueItems.length) {
    _showNextHotNote();
  } else {
    if (popup) popup.style.display = 'none';
  }
}

// ---- SAVE ----
async function saveWorkOrder() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  var custName = (document.getElementById('wo-customer-name')||{}).value||'';
  var vehId    = (document.getElementById('wo-vehicle-id')||{}).value||'';
  var descEl   = document.getElementById('wo-description');
  var desc     = descEl ? (descEl.contentEditable==='true' ? (typeof woRtfRead==='function' ? woRtfRead('wo-description') : descEl.innerText) : descEl.value) : '';
  if (!custName.trim() && !vehId.trim()) { showToast('Pick a customer or a vehicle','error'); return; }
  if (!desc.trim())     { showToast('Work description is required','error'); return; }

  if (!DB.workOrders) DB.workOrders = [];
  var isNew = !_woCurrentId;
  var id    = _woCurrentId || ('wo-'+Date.now());
  var today = getTodayISO();
  // Capture existing record BEFORE building data — preserves fields not on the form
  var _existingWO = DB.workOrders.find(function(w){ return w.id===id; }) || {};

  // r54: a CLOSED work order is view-only — block the save unless the user can reopen it.
  if (!isNew && typeof _isWOLocked==='function' && _isWOLocked(_existingWO) &&
      !(typeof hasPermission==='function' && hasPermission('wo.reopen'))) {
    showToast('This work order is closed — view only. Ask someone with reopen rights to re-open it.','error');
    return;
  }

  function gv(eid){ 
    var el=document.getElementById(eid); 
    if(!el) return '';
    if(el.contentEditable==='true') return typeof woRtfRead==='function' ? woRtfRead(eid) : (el.innerHTML||'').trim();
    return el.value.trim(); 
  }

  var status   = _normalizeWOStatusId(gv('wo-status') || (typeof _woNewStatusId==='function'?_woNewStatusId():'NEW'));
  // Auto-advance to Scheduled only if status is New and a scheduled date is set
  var _newSchedDate = gv('wo-scheduled-date');
  if (_newSchedDate && (typeof _woIsNewStatus==='function'?_woIsNewStatus:function(x){return String(x||'').trim().toLowerCase()==='new';})(status)) {
    var _hasSchedStatus = _getWOStatuses()
      .find(function(s){ return s.id==='Scheduled'; });
    if (_hasSchedStatus) status = 'Scheduled';
  }
  // r539 (Story 6): the open window shows the status the save will store — it kept saying NEW after the save moved the
  // job to Scheduled, and a second Save from that window could put NEW back.
  try { var _stEl = document.getElementById('wo-status'); if (_stEl && _stEl.value !== status) _stEl.value = status; } catch(_e){}
  var priority = gv('wo-priority') || 'Normal';

  // Auto-generate WO number for new — server-authoritative atomic allocation
  // (migration _17), with the local max as the floor so it never dips below an
  // existing number even on a device that is behind on sync.
  var woNum;
  if (isNew) {
    var woFloor = _maxNum(DB.workOrders, function(w){ return w.woNumber; }, /WO-(\d+)/i);
    var woN = await allocNumber('wo', woFloor);
    woNum = 'WO-' + woN;
  } else {
    var existing = DB.workOrders.find(function(w){ return w.id===id; });
    woNum = existing ? existing.woNumber : 'WO-?';
    var _wasUrgent = !!(existing && existing.priority==='Urgent');   // r426: tell the saver only when it BECOMES urgent (the database alerts once)
  }

  // Auto-set dateOpened when time is logged
  var labor = (DB.woLabor||[]).filter(function(l){ return l.woId===id; });
  // r722: keep a date already on the work order — a save on a device that hasn't loaded the time entries wiped it
  // (seen in the r721 audit log on staging WO-292192: "Date opened 2026-12-31 → (blank)" from an unrelated edit).
  var dateOpened = (!isNew && typeof _existingWO !== 'undefined' && _existingWO && _existingWO.dateOpened) ? _existingWO.dateOpened : null;
  if (!dateOpened && labor.length) dateOpened = labor[0].clockIn ? labor[0].clockIn.substring(0,10) : today;
  // r734: moving the WO to the "work started" status by hand opens it today (Dawn set WO-904545 NEW → In Progress
  // 12/21 and it never got a Date opened). The database also fills it the first time time is logged.
  if (!dateOpened && typeof _woWorkStartedId === 'function' && status && status === _woWorkStartedId()) dateOpened = today;

  var data = {
    id:           id,
    woNumber:     woNum,
    customerId:   gv('wo-customer-id'),
    customerName: custName,
    vehicleId:    gv('wo-vehicle-id')||null,
    contactId:    gv('wo-contact'),
    description:  desc,
    descriptionIsHtml: (function(){ var el=document.getElementById('wo-description'); return !!(el&&el.contentEditable==='true'); })(),
    workPerformed:gv('wo-work-performed'),
    workPerformedIsHtml: (function(){ var el=document.getElementById('wo-work-performed'); return !!(el&&el.contentEditable==='true'&&gv('wo-work-performed')); })(),
    status:       status,
    priority:     priority,
    serviceType:  gv('wo-service-type'),
    refNum:       gv('wo-ref-num'),
    siteAddr:     gv('wo-site-addr'),
    siteCity:     gv('wo-site-city'),
    siteState:    gv('wo-site-state'),
    siteZip:      gv('wo-site-zip'),
    siteId:       gv('wo-site-id') || (function(){ try { var _st=(typeof siteForWO==='function') ? siteForWO({ customerId:gv('wo-customer-id'), siteAddr:gv('wo-site-addr'), siteCity:gv('wo-site-city'), siteState:gv('wo-site-state'), siteZip:gv('wo-site-zip') }) : null; return _st ? _st.id : ''; } catch(e){ return ''; } })(),   // r341; r571: no site picked → the customer's saved site at this address
    billTo:       _woBillRead(),      // r436: null = the customer's Bill To
    dateRequested:  gv('wo-date-requested'),
    requestedBy:    gv('wo-requested-by'),   // r649: who asked for the work (prints on the WO and the invoice)
    dateFollowup:   gv('wo-date-followup'),
    scheduledDate:  gv('wo-scheduled-date'),
    scheduledTime:  gv('wo-scheduled-time'),
    wtProjectId:    (function(){ var el=document.getElementById('wo-form-wrap'); return el?el.getAttribute('data-wt-project')||null:null; })(),
    dateOpened:   dateOpened,
    dateClosed:   (!_getWOStatusDef(status).open)?today:(isNew?null:(_existingWO.dateClosed||null)),
    laborRate:    parseFloat(gv('wo-labor-rate'))|| ((typeof companyLaborRate==='function')?companyLaborRate(_woBrand(),'Standard'):125),  // r234
    taxRate:      parseFloat(gv('wo-tax-rate'))||0,
    internalNotes:isNew ? '' : (_existingWO.internalNotes||''),   // r447: never written from the screen any more (notes are the wo_notes log)
    createdAt:    isNew ? new Date().toISOString() : (_existingWO.createdAt||new Date().toISOString()),
    updatedAt:    new Date().toISOString(),
    createdBy:    isNew ? ((_currentUser&&_currentUser.id)||null) : (_existingWO.createdBy||null),
    createdByName:isNew ? ((_currentUser&&_currentUser.full_name)||'Unknown') : (_existingWO.createdByName||'Unknown'),
    assignedTechs:   isNew ? (window._woPendingTeam||[]).slice() : (_existingWO.assignedTechs||[]),   // r528: picks made before the first Save
    parentWoId:      isNew ? (window._newWOParentId||null) : (_existingWO.parentWoId||null),
    isChangeOrder:   isNew ? !!(window._newWOParentId) : (_existingWO.isChangeOrder||false),
    changeOrderReason: isNew ? (window._newWOCOReason||null) : (_existingWO.changeOrderReason||null),
    // r490: the source quote link is not on the screen, so a rebuilt object dropped it and the push wrote
    // quote_id = null — every office save of a converted WO cut it from its quote (its invoice then had no
    // "copy lines from quote" and came out $0; the signed revision link went with it). Keep what the WO had.
    quoteId:      isNew ? null : (_existingWO.quoteId||null),
    quoteNumber:  isNew ? '' : (_existingWO.quoteNumber||''),
    quoteRev:     isNew ? null : (_existingWO.quoteRev!=null ? _existingWO.quoteRev : null),
    quoteRevId:   isNew ? null : (_existingWO.quoteRevId||null),
    jobId:        isNew ? null : (_existingWO.jobId||null),
    invoiceId:    isNew ? null : (_existingWO.invoiceId||null),
  };
  // Clear the CO context after consuming it
  if (isNew) { window._newWOParentId=null; window._newWOCOReason=null; }

  // r214: brand (DCC/TCSS) for this WO — its invoice inherits it. Gated by quote.switch_brand so a
  // user without that permission can't set an arbitrary brand: a NEW WO takes their default brand,
  // an edited WO keeps whatever brand it already had.
  // r522 (Joe 12/17): nobody picks it. New → parent / quote / customer. Existing → kept as made; only a customer change on a
  // work order that came from neither a quote nor another work order re-sets it from the new customer. The database
  // enforces the same rule (fn_wo_company_lock).
  (function(){
    var _ex = (!isNew && _existingWO && (_existingWO.brand==='DCC'||_existingWO.brand==='TCSS')) ? _existingWO.brand : null;
    var _custChanged = !isNew && _existingWO && String(_existingWO.customerId||'') !== String(data.customerId||'');
    if (_ex && !(_custChanged && !data.quoteId && !data.parentWoId)) { data.brand = _ex; return; }
    data.brand = _woCompanyFor({ parentWoId:data.parentWoId, quoteId:data.quoteId, customerId:data.customerId }) || _ex || 'TCSS';
  })();
  // r373: owning (installing) company — the Company choice (multi-company people), else the saved one. A new WO with
  // neither is stamped with the installer by coStamp when it is sent.
  data.ownerCo = ((typeof coPickerVal==='function') && coPickerVal('wo-co')) || (!isNew && _existingWO && _existingWO.ownerCo) || null;
  // r384: the lead this WO was made from (set by Leads → Create work order); an existing WO keeps its link
  data.leadId = isNew ? (window._newWOLeadId || null) : ((_existingWO && _existingWO.leadId) || null);
  if (isNew) window._newWOLeadId = null;
  if (!isNew && _existingWO && _existingWO._synced === true) data._coExisting = true;   // a cloud-confirmed WO is never re-stamped (the rebuilt object has no _synced)

  // r23 defense in depth: a user without wo.edit can READ the description / resolution / site fields
  // but never change them. The UI locks these on open; this also blocks a forced or scripted save by
  // preserving the existing values. (DB-level RLS remains the hard floor for a determined attacker.)
  // GPS step 1: the job's location from the job-site box (nothing on screen → nothing sent; the push omits absent keys)
  (function(){
    if (typeof geoLocRead!=='function') return;
    var gl = geoLocRead('wo-geo', _existingWO);
    if (gl._geoErr){ data._geoErr = gl._geoErr; return; }
    if ('lat' in gl){ data.siteLat=gl.lat; data.siteLng=gl.lng; data.siteRadiusFt=gl.radiusFt; data.siteGeofence=gl.geofence; data.siteGeoSource=gl.geoSource; data.siteGeoAt=gl.geoAt; }
    // r554: an empty box the person didn't touch never wipes a point found meanwhile (located on its own after an earlier save)
    var _boxSrc = (document.getElementById('wo-geo-src')||{}).value;
    if ('lat' in gl && gl.lat==null && _boxSrc!=='manual' && _existingWO && _existingWO.siteLat!=null && _existingWO.siteLat!==''){
      data.siteLat=_existingWO.siteLat; data.siteLng=_existingWO.siteLng; data.siteGeoSource=_existingWO.siteGeoSource; data.siteGeoAt=_existingWO.siteGeoAt;
    }
    // r554: the address changed and the point came from the OLD address → drop it, so the new address is located after the save
    if (_existingWO && data.siteGeoSource==='address' && _boxSrc!=='manual' && ['siteAddr','siteCity','siteZip'].some(function(k){ return String(data[k]||'').trim().toLowerCase() !== String(_existingWO[k]||'').trim().toLowerCase(); })){
      data.siteLat=null; data.siteLng=null; data.siteGeoSource=null; data.siteGeoAt=null;
    }
    // r564 (found live 12/19 testing r563's map pin): this "keep what it had" was the ELSE of the address check above, so it ran
    // on EVERY save where the address didn't change and threw away a point picked on the map, typed in, or taken at the site
    // (since r554). It is only for when the box isn't on the screen at all.
    if (!('lat' in gl)) ['siteLat','siteLng','siteRadiusFt','siteGeofence','siteGeoSource','siteGeoAt'].forEach(function(k){ if (_existingWO && (k in _existingWO)) data[k]=_existingWO[k]; });   // box not shown → keep what it had
  })();
  if (!isNew && _existingWO && typeof hasPermission==='function' && !hasPermission('wo.edit')) {
    data.description         = _existingWO.description;
    data.descriptionIsHtml   = _existingWO.descriptionIsHtml;
    data.workPerformed       = _existingWO.workPerformed;
    data.workPerformedIsHtml = _existingWO.workPerformedIsHtml;
    data.siteAddr   = _existingWO.siteAddr;   data.siteCity  = _existingWO.siteCity;
    data.siteState  = _existingWO.siteState;  data.siteZip   = _existingWO.siteZip;
    data.siteId     = _existingWO.siteId;   // r341
    ['siteLat','siteLng','siteRadiusFt','siteGeofence','siteGeoSource','siteGeoAt'].forEach(function(k){ if (k in _existingWO) data[k]=_existingWO[k]; else delete data[k]; });   // GPS step 1: only the office moves a job's location
    delete data._geoErr;
    data.serviceType= _existingWO.serviceType; data.refNum   = _existingWO.refNum;
    data.requestedBy = _existingWO.requestedBy || '';   // r649
    data.billTo     = _existingWO.billTo || null;   // r436
  }
  // r436: the Bill To is billing information — a person who can't see it (no wo.view_financial) never changes it.
  if (!isNew && _existingWO && typeof hasPermission==='function' && !hasPermission('wo.view_financial')) data.billTo = _existingWO.billTo || null;
  if (data._geoErr){ showToast(data._geoErr,'error'); return; }   // GPS step 1: a half-typed location never saves

  // r54: status defense-in-depth — a user can only save a status they're allowed to SET. A field tech
  // (mobile-only) or a no-permission user who somehow submits a disallowed status keeps the existing one.
  if (!isNew && _existingWO && typeof _statusesSettableByUser==='function' && status !== _existingWO.status) {
    var _settable = _statusesSettableByUser().map(function(s){ return s.id; });
    if (_settable.indexOf(status) < 0) { data.status = _existingWO.status; status = _existingWO.status; }
  }

  if (isNew) {
    DB.workOrders.push(data);
    _woCurrentId = id;
  } else {
    var idx = DB.workOrders.findIndex(function(w){ return w.id===id; });
    if (idx>=0) DB.workOrders[idx]=data; else DB.workOrders.push(data);
  }

  // Update invoice button visibility
  var invBtn=document.getElementById('wo-btn-invoice');
  if(invBtn) invBtn.style.display=(status==='Ready for Pricing'&&(typeof hasPermission==='function'&&hasPermission('wo.invoice')))?'':'none';

  // Urgent notification
  if (priority==='Urgent' && !(typeof _wasUrgent!=='undefined' && _wasUrgent)) _triggerUrgentAlert(data);

  // ---- AUDIT ----
  // r721: the database records the work order's creation and every changed box (who, when, before → after) — the app
  // no longer writes its own "saved" / "created" lines. Status changes are recorded by trg_wo_status_history (r432).

  // Push to Supabase
  _pushWOToCloud(data);
  saveDB();
  // F6: if this WO was started from a vehicle issue ("Convert to Work Order"), stamp the new
  // WO id back onto the originating issue so the vehicle profile shows the linked WO.
  if (isNew && window._convertingIssueId) {
    var _issId = window._convertingIssueId;
    window._convertingIssueId = null;
    try {
      if (_sb) _sb.from('asset_issues').update({ wo_id: id, status:'in_progress', updated_at:new Date().toISOString() }).eq('id', _issId).then(function(){});
      if (typeof _vpIssues !== 'undefined' && _vpIssues) { var _it=_vpIssues.find(function(x){ return x.id===_issId; }); if(_it){ _it.woId=id; _it.status='in_progress'; } }
    } catch(e) { console.warn('[Issue→WO link]', e && e.message); }
  }
  renderWorkOrders();
  showToast('Work Order '+woNum+' saved ✓','success');
  // r567: the location box shows what is now saved (it kept saying "pasted — save to keep it" after the save)
  try { var _gm=document.getElementById('wo-geo-geo-msg'); if (_gm && typeof geoLocStatusText==='function') _gm.innerHTML = geoLocStatusText({ lat:data.siteLat, lng:data.siteLng, geoSource:data.siteGeoSource, geoAt:data.siteGeoAt }); if (typeof geoBoxPaint==='function') geoBoxPaint('wo-geo'); if (typeof woPinnedSite==='function' && woPinnedSite(data) && typeof woGeoRender==='function') woGeoRender(data);
  // r574: first pin at an address this customer has no saved site for → the site is made from it (after the WO reached the cloud)
  try { if (typeof woAutoSiteFromPin==='function' && !data.siteId && data.siteLat!=null && data.siteLat!=='') setTimeout(function(){ woAutoSiteFromPin(Object.assign({}, data, { id:id })).then(function(st){
    if (!st) return;
    var cur=(DB.workOrders||[]).find(function(x){ return x.id===id; }); if (cur) cur.siteId = st.id;
    try { var hid=document.getElementById('wo-site-id'); if (hid && typeof _woCurrentId!=='undefined' && _woCurrentId===id) { hid.value=st.id; if (typeof woSitesRefresh==='function') woSitesRefresh(); if (typeof woGeoRender==='function') woGeoRender(cur||Object.assign({}, data, { siteId:st.id })); } } catch(e){}
    showToast('Saved as a job site for this customer: '+st.name+(st._linkedWOs>1 ? ' — '+st._linkedWOs+' open work orders there use it' : '')+'. Set a bigger range on the site if the property is large.', 'success', 7000);
  }); }, isNew ? 2500 : 300); } catch(e){} } catch(_g){}
  // r447: a note typed in the composer but not added yet goes in with the save (a new WO waits for its row to reach the cloud)
  try { if (typeof _woNoteComposerText==='function' && _woNoteComposerText()) setTimeout(function(){ woNoteAdd(id, { quiet: true }); }, isNew ? 2500 : 0); } catch(e){}
  document.getElementById('wo-modal-num').textContent=woNum;
  document.getElementById('wo-modal-title').textContent='Work Order';
  // Show created date immediately after first save
  var creEl = document.getElementById('wo-created-date');
  if (creEl && isNew) creEl.value = new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  // Show print button as soon as WO is saved — even on first save
  var pb = document.getElementById('wo-btn-print'); if (pb) pb.style.display='';
  var pbt2 = document.getElementById('wo-btn-print-top'); if (pbt2) pbt2.style.display='';
  // Refresh assigned techs section now that WO is saved
  setTimeout(function(){ renderAssignedTechs(id); }, 100);
  // Saved successfully — clear the unsaved-changes flag
  _woDirty = false;
}

// r426: the urgent alert goes out from the database through the one notification engine (trg_notif_wo_urgent →
// Notification Rules: everyone with the Dispatch Board by default) when the Urgent work order reaches the cloud. The phone
// no longer texts a typed list itself, and the bell count is the real one (no local fake bump).
function _triggerUrgentAlert(wo) {
  showToast('🚨 Marked Urgent — the dispatch team is being alerted', 'warning', 6000);
}

async function deleteWorkOrder(id) {
  if (typeof hasPermission==='function' && !hasPermission('wo.delete')) { showToast('You do not have permission to delete work orders','error'); return; }
  if (!(await showConfirm('Delete this work order? This cannot be undone.', { title:'Delete work order', okLabel:'Delete', danger:true }))) return;   // r367: in-app dialog
  DB.workOrders = (DB.workOrders||[]).filter(function(w){ return w.id!==id; });
  // Single-writer delete: only tombstone here, then hand off to pushAllToCloud, which
  // is the ONE place that performs the cloud delete and clears the tombstone on a
  // CONFIRMED delete (.select('id') returns the row). Doing the cloud delete here too
  // would leave pushAllToCloud's retry finding 0 rows — indistinguishable from an
  // RLS-blocked delete — so the tombstone could never clear and the list would grow.
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.workOrders)DB.deletedIds.workOrders=[];
  if(DB.deletedIds.workOrders.indexOf(id)<0)DB.deletedIds.workOrders.push(id);
  saveDB();
  if (_sb && _currentUser && typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
  renderWorkOrders();
  showToast('Work order deleted','info');
}

// ---- STATUS CHANGE ----
function onWOStatusChange(status) {
  var urgBadge=document.getElementById('wo-urgent-badge');
  var invBtn=document.getElementById('wo-btn-invoice');
  if(invBtn) invBtn.style.display=(status==='Ready for Pricing'&&(typeof hasPermission==='function'&&hasPermission('wo.invoice')))?'':'none';

  // #5/#3 (Dawn): persist a status change on the WO DETAIL immediately — exactly like the list-view badge
  // (cycleWOStatus). Before this, the detail dropdown only saved when the user clicked the modal Save
  // button, and was silently dropped if they closed the modal (the X) — so office users AND field techs
  // who expected the instant-save behavior the list trains them on lost the change ("I can change it on
  // List View" / "does not save any status change"). Now both views save the same way, through the ONE
  // write path setWOStatus (WS-1 invariant).
  try {
    var id = (typeof _woCurrentId!=='undefined') ? _woCurrentId : null;
    if (!id) return;   // brand-new WO not yet saved — status persists on the first Save
    var wo = (DB.workOrders||[]).find(function(w){ return w.id===id; });
    if (!wo || !status || status === wo.status) return;
    if (typeof _isWOLocked==='function' && _isWOLocked(wo)) return;   // closed WO is view-only (banner offers Re-open)
    // r562: an out-of-date build would change the status on this device only (the server write is held back) and say
    // "Status → …" — found live on r561. Put the box back and say nothing was saved.
    if (typeof _staleSaveStop==='function' && _staleSaveStop()) { var _sb0=document.getElementById('wo-status'); if(_sb0) _sb0.value=wo.status; return; }
    // Defense-in-depth: only a status THIS user may set. A field tech picking one they can't set reverts.
    if (typeof _statusesSettableByUser==='function') {
      var settable = _statusesSettableByUser().map(function(s){ return s.id; });
      if (settable.indexOf(status) < 0) {
        var sel=document.getElementById('wo-status'); if(sel) sel.value=wo.status;
        if (typeof showToast==='function') showToast('You don’t have permission to set that status','error');
        return;
      }
    }
    setWOStatus(wo, status);                 // normalizes + audits + saveDB + _pushWOToCloud (WS-1 single write path)
    // (Deliberately do NOT clear _woDirty — other fields may still have unsaved edits; the status itself is
    // already persisted, so even a "discard" on close leaves the saved status intact.)
    if (typeof renderWorkOrders==='function') renderWorkOrders();   // reflect it on the list (handed-off WO drops for techs)
    if (typeof showToast==='function') showToast('Status → '+wo.status,'success',1500);
    // r446: closed from the dropdown → show it closed now (banner + read-only), unless other edits are still unsaved
    if (typeof _isWOLocked==='function' && _isWOLocked(wo) && !(typeof _woDirty!=='undefined' && _woDirty) && typeof _applyWOLockUI==='function') _applyWOLockUI(wo);
  } catch(e){}
}
function onWOPriorityChange(val) {
  var badge=document.getElementById('wo-urgent-badge');
  if(badge) badge.style.display=val==='Urgent'?'inline-block':'none';
}

// ---- CUSTOMER AUTOCOMPLETE ----
function onWOCustomerInput(val) {
  var drop=document.getElementById('wo-customer-dropdown');
  if (!drop) return;
  var v = (val||'').trim().toLowerCase();
  var matches = v
    ? (DB.customers||[]).filter(function(c){ return (c.name||'').toLowerCase().includes(v); }).slice(0,10)
    : (DB.customers||[]).slice().sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); }).slice(0,15);
  if (!matches.length) { drop.style.display='none'; return; }
  drop.innerHTML=matches.map(function(c){
    // Row = clickable "select" area on the left + an ✏️ Edit cell on the right that opens
    // the customer editor (same pattern as the quote customer picker). Keeping the select
    // onmousedown byte-for-byte identical to the original preserves existing behavior; the
    // Edit cell only passes c.id so there is no string-escaping concern.
    return '<div style="display:flex;align-items:stretch;border-bottom:1px solid #f0f4f8">'+
      '<div onmousedown="selectWOCustomer(\''+c.id+'\',\''+escHtml(c.name)+'\')" style="flex:1;padding:10px 14px;cursor:pointer;font-size:13px" onmouseover="this.style.background=\'#f0f4f8\'" onmouseout="this.style.background=\'\'">'+
        '<div style="font-weight:600">'+escHtml(c.name)+'</div>'+
        (c.phone?'<div style="font-size:11px;color:#90a4ae">'+escHtml(c.phone)+'</div>':'')+
      '</div>'+
      '<div onmousedown="event.preventDefault();event.stopPropagation();editCustomerFromWO(\''+c.id+'\')" title="Edit customer" style="padding:0 12px;cursor:pointer;color:#1565c0;font-size:13px;font-weight:600;border-left:1px solid #e0e7ef;display:flex;align-items:center;white-space:nowrap;background:#f8fafc">✏️ Edit</div>'+
    '</div>';
  }).join('');
  drop.style.display='block';
}

function selectWOCustomer(id, name) {
  // r735: a work order may only point at a customer the cloud has (Lisa's WO-904537/8/9 pointed at customers that never saved)
  var _r735c = (DB.customers || []).find(function(x){ return x && x.id === id; });
  if (_r735c && _r735c._synced !== true && typeof _r735c._sh !== 'string') {
    var _dd = document.getElementById('wo-customer-dropdown'); if (_dd) _dd.style.display = 'none';
    // r736: put the box back to the customer the work order is really on, so the typed name never sits next to another customer's id
    (function(){ var _idEl = document.getElementById('wo-customer-id'), _nmEl = document.getElementById('wo-customer-name');
      var _cur = (_idEl && _idEl.value) ? (DB.customers || []).find(function(x){ return x && x.id === _idEl.value; }) : null;
      if (_nmEl) _nmEl.value = _cur ? (_cur.name || '') : ''; })();
    if (typeof showToast === 'function') showToast('"' + (name || _r735c.name || 'This customer') + '" isn\'t saved to the cloud yet, so a work order can\'t use it. Open the customer and save it again, or wait for it to finish saving.', 'error', 10000);
    return;
  }
  _woDirty = true; // picking from the dropdown counts as an edit (programmatic value set fires no input event)
  var nameEl=document.getElementById('wo-customer-name'); if(nameEl) nameEl.value=name;
  var idEl=document.getElementById('wo-customer-id');     if(idEl)   idEl.value=id;
  var drop=document.getElementById('wo-customer-dropdown'); if(drop) drop.style.display='none';

  // Fill contacts
  _populateWOContacts(id, null);

  // r522: a new work order (or one that came from neither a quote nor another work order) takes this customer's company.
  (function(){
    var _w = _woCurrentId ? (DB.workOrders||[]).find(function(x){ return x.id===_woCurrentId; }) : null;
    if (_w && (_w.quoteId || _w.parentWoId)) return;
    if (!_w && window._newWOParentId) return;
    var _b = _woCompanyFor({ customerId:id });
    _woShowCompany(_b, _w ? 'Follows the customer (changed with the customer).' : 'Follows the customer. Fixed once saved.', true);
  })();

  // Fill site address from customer
  var cust=(DB.customers||[]).find(function(c){ return c.id===id; });
  if (cust) {
    var settings = DB.woSettings||{};
    var lr = document.getElementById('wo-labor-rate');
    // r234: company source, brand-aware (phantom per-customer cust.laborRate removed — no UI ever set it).
    if (lr) lr.value = (typeof companyLaborRate==='function')?companyLaborRate(_woBrand(),'Standard'):(settings.defaultLaborRate||125);
    // r622: the tax box follows the customer by the ONE tax rule (r78: exempt → 0, else the customer's default, else the
    // company's). It used to stay at the company 7% — WO-904545's customer is tax exempt yet the WO read 7%.
    var tx = document.getElementById('wo-tax-rate');
    if (tx && typeof resolveTaxRate==='function') tx.value = resolveTaxRate({ customer: cust, fallbacks: [ (DB.settings&&DB.settings.taxRate!=null)?DB.settings.taxRate:(settings.defaultTaxRate||0) ] });
    var addrEl=document.getElementById('wo-site-addr');
    var cityEl=document.getElementById('wo-site-city');
    var stEl=document.getElementById('wo-site-state');
    var zipEl=document.getElementById('wo-site-zip');
    if(addrEl&&!addrEl.value) addrEl.value=cust.street||cust.address||'';
    if(cityEl&&!cityEl.value) cityEl.value=cust.city||'';
    if(stEl&&!stEl.value)     stEl.value=cust.state||'';
    if(zipEl&&!zipEl.value)   zipEl.value=cust.zip||'';
    // r341: a saved site belongs to one customer — drop a link to another customer's site, then list this customer's sites
    (function(){ var h=document.getElementById('wo-site-id'); var st=(h&&h.value&&typeof siteById==='function')?siteById(h.value):null; if (h && h.value && (!st || st.customerId!==cust.id)) h.value=''; })();
    if (typeof woSitesRefresh==='function') woSitesRefresh();
  }
  _woBillRefresh();   // r436: the default line follows the customer; a job's own Bill To stays as typed

  // Selecting a customer clears any vehicle link (a WO is for a customer OR a vehicle)
  var vN=document.getElementById('wo-vehicle-name'); if(vN) vN.value='';
  var vI=document.getElementById('wo-vehicle-id');   if(vI) vI.value='';

  // Check hot notes for new WO (isNew=true for customer selection)
  if (!_woCurrentId) _checkHotNotes(id, 'new', true);
}

// Launched from the WO's customer dropdown (✏️ Edit): opens the customer editor and
// remembers to refresh the open work order when it's saved. Uses a window-scoped flag so
// saveCustomer() (in quotes.js) can see it. refreshQuoteCustomerFields / refreshWOCustomerFields
// each guard on their own host being open, so a stale flag is harmless.
function editCustomerFromWO(id) {
  var drop=document.getElementById('wo-customer-dropdown'); if(drop) drop.style.display='none';
  // Attach this customer to the WO first (unless it is already the selected one), so after the
  // edit is saved the WO is guaranteed to be on this customer and refreshWOCustomerFields applies.
  // Without this, editing a customer you only searched for (never selected) saved the customer
  // record but left the WO unchanged — which read as "nothing happened".
  var idEl=document.getElementById('wo-customer-id');
  if ((!idEl || idEl.value !== id) && typeof selectWOCustomer==='function') {
    var c=(DB.customers||[]).find(function(x){ return x.id===id; });
    if (c) selectWOCustomer(id, c.name||'');
  }
  window._editCustReturnToWO = id;
  if (typeof editCustomer === 'function') editCustomer(id);
}
// After a customer is saved, pull the latest values back onto the work order open on it.
// The WO shows the customer NAME and (via the contact bar) the selected contact's live info.
// The Site Address / labor rate are intentionally per-WO (seeded by selectWOCustomer only when
// empty, so a WO can carry a different site than the customer's billing address) — we deliberately
// do NOT clobber them here. We refresh the customer name, re-populate the contacts list (names
// may have changed), and refresh the always-visible contact bar for the selected contact.
function refreshWOCustomerFields(custId) {
  var idEl=document.getElementById('wo-customer-id');
  if (!idEl || idEl.value !== custId) return;   // the open WO isn't on this customer
  var c=(DB.customers||[]).find(function(x){ return x.id===custId; });
  if (!c) return;
  var nameEl=document.getElementById('wo-customer-name'); if(nameEl) nameEl.value=c.name||'';
  var ctEl=document.getElementById('wo-contact');
  var selCt=ctEl ? ctEl.value : '';
  if (typeof _populateWOContacts==='function') _populateWOContacts(custId, selCt||null);
  if (selCt && typeof _updateWOContactBar==='function') _updateWOContactBar(selCt);
}

// ---- VEHICLE AUTOCOMPLETE (internal fleet work) ----
function _woVehLabel(id){ var v=(DB.vehicles||[]).find(function(x){return x.id===id;}); return v?(v.number||v.name||'Vehicle'):'Vehicle'; }
function onWOVehicleInput(val){
  var drop=document.getElementById('wo-vehicle-dropdown');
  if(!drop) return;
  var v=(val||'').trim().toLowerCase();
  var pool=(DB.vehicles||[]).filter(function(x){ return x && x.isActive!==false && !x.deleted; });
  var matches = v
    ? pool.filter(function(x){ return [x.number,x.name,x.plate,x.make,x.model].some(function(f){ return (f||'').toString().toLowerCase().includes(v); }); }).slice(0,10)
    : pool.slice().sort(function(a,b){ return (a.number||a.name||'').localeCompare(b.number||b.name||'',undefined,{numeric:true}); }).slice(0,200);
  if(!matches.length){ drop.style.display='none'; return; }
  drop.innerHTML=matches.map(function(x){
    var label=(x.number||x.name||'Vehicle');
    var sub=[x.year,x.make,x.model].filter(Boolean).join(' ');
    var lj=escHtml((label).replace(/\'/g,''));
    // Row = clickable select area + an ✏️ Edit cell that opens the vehicle editor
    // (same pattern as the WO customer picker). The Edit cell passes only x.id.
    return '<div style="display:flex;align-items:stretch;border-bottom:1px solid #f0f4f8">'+
      '<div onmousedown="selectWOVehicle(\''+x.id+'\',\''+lj+'\')" style="flex:1;padding:10px 14px;cursor:pointer;font-size:13px" onmouseover="this.style.background=\'#f0f4f8\'" onmouseout="this.style.background=\'\'">'+
        '<div style="font-weight:600">'+escHtml(label)+'</div>'+(sub?'<div style="font-size:11px;color:#90a4ae">'+escHtml(sub)+'</div>':'')+
      '</div>'+
      '<div onmousedown="event.preventDefault();event.stopPropagation();editVehicleFromWO(\''+x.id+'\')" title="Edit vehicle" style="padding:0 12px;cursor:pointer;color:#1565c0;font-size:13px;font-weight:600;border-left:1px solid #e0e7ef;display:flex;align-items:center;white-space:nowrap;background:#f8fafc">✏️ Edit</div>'+
    '</div>';
  }).join('');
  drop.style.display='block';
}
function selectWOVehicle(id, label){
  _woDirty = true; // picking from the dropdown counts as an edit
  _woShowFleet(true); // ensure the field is visible (e.g. when set from openNewWOForVehicle)
  var nameEl=document.getElementById('wo-vehicle-name'); if(nameEl) nameEl.value=label;
  var idEl=document.getElementById('wo-vehicle-id');     if(idEl)   idEl.value=id;
  var drop=document.getElementById('wo-vehicle-dropdown'); if(drop) drop.style.display='none';
  // Vehicle work has no customer — clear customer fields so the WO is vehicle-only.
  var cN=document.getElementById('wo-customer-name'); if(cN) cN.value='';
  var cI=document.getElementById('wo-customer-id');   if(cI) cI.value='';
  var ctN=document.getElementById('wo-contact-name'); if(ctN){ ctN.value=''; }
  var ctI=document.getElementById('wo-contact');      if(ctI) ctI.value='';
}
// Fleet/vehicle work is almost always maintenance — default the Service Type to "Vehicle Maintenance"
// when that option exists, so it doesn't have to be set on every vehicle work order.
function _woDefaultFleetServiceType(){
  var st=document.getElementById('wo-service-type'); if(!st) return;
  var hasVM=Array.prototype.some.call(st.options,function(o){ return o.value==='Vehicle Maintenance'; });
  if(hasVM) st.value='Vehicle Maintenance';
}
function openNewWOForVehicle(vehicleId, label){
  if (typeof openNewWorkOrder==='function') openNewWorkOrder();
  setTimeout(function(){ selectWOVehicle(vehicleId, label||''); _woDefaultFleetServiceType(); }, 60);
}

// Start a NEW work order for the fleet, no specific vehicle pre-picked: opens the WO straight into
// fleet mode (customer picker hidden — it's always our fleet) with the vehicle list dropdown open so
// you just click the vehicle. Used by the Vehicles nav "+" and the Vehicles page "+ New Work Order".
function openNewFleetWorkOrder(){
  if (typeof openNewWorkOrder==='function') openNewWorkOrder();
  // openNewWorkOrder focuses the customer field ~60ms in and opens its dropdown; flip to fleet after.
  setTimeout(function(){
    _woShowFleet(true); // shows vehicle field + hides customer picker + focuses the vehicle field
    var cd=document.getElementById('wo-customer-dropdown'); if(cd) cd.style.display='none';
    var vn=document.getElementById('wo-vehicle-name'); if(vn){ try{ vn.value=''; vn.focus(); }catch(e){} }
    if(typeof onWOVehicleInput==='function') onWOVehicleInput(''); // populate + open the full vehicle list
    _woDefaultFleetServiceType(); // default Service Type → Vehicle Maintenance
  }, 120);
}

// Launched from the WO vehicle dropdown (✏️ Edit): attach the vehicle to the WO first (so the
// refresh applies — matching the customer picker), remember to refresh the WO when the vehicle is
// saved, then open the vehicle editor. Uses a window-scoped flag so saveVehicle() (in vehicles.js)
// can see it; refreshWOVehicleFields guards on the WO being on this vehicle, so a stale flag is harmless.
function editVehicleFromWO(id){
  var drop=document.getElementById('wo-vehicle-dropdown'); if(drop) drop.style.display='none';
  var idEl=document.getElementById('wo-vehicle-id');
  if ((!idEl || idEl.value !== id) && typeof selectWOVehicle==='function'){
    var v=(DB.vehicles||[]).find(function(x){ return x.id===id; });
    if (v) selectWOVehicle(id, v.number||v.name||'Vehicle');
  }
  window._editVehReturnToWO = id;
  if (typeof editVehicle==='function') editVehicle(id);
}
// After a vehicle is saved, refresh the open WO's displayed vehicle label (its number or name may
// have changed). The WO stores the vehicle by id and shows number||name, so that's all we refresh.
function refreshWOVehicleFields(vehId){
  var idEl=document.getElementById('wo-vehicle-id');
  if (!idEl || idEl.value !== vehId) return;   // the open WO isn't on this vehicle
  var v=(DB.vehicles||[]).find(function(x){ return x.id===vehId; });
  if (!v) return;
  var nameEl=document.getElementById('wo-vehicle-name'); if(nameEl) nameEl.value=(v.number||v.name||'Vehicle');
}

function _populateWOContacts(customerId, selectedContactId) {
  var contacts=(DB.contacts||[]).filter(function(c){ return c.customerId===customerId; });
  // Set the hidden value and name field if a contact is pre-selected
  var hiddenEl = document.getElementById('wo-contact');
  var nameEl   = document.getElementById('wo-contact-name');
  if (hiddenEl) hiddenEl.value = selectedContactId || '';
  if (nameEl) {
    if (selectedContactId) {
      var sc = contacts.find(function(c){ return c.id===selectedContactId; });
      nameEl.value = sc ? sc.name||'' : '';
      _updateWOContactBar(selectedContactId);
    } else {
      nameEl.value = '';
      nameEl.placeholder = contacts.length ? '— Select contact —' : '— No contacts on file —';
      _updateWOContactBar(null);
    }
  }
  // Store contacts for this customer on the element for focus lookup
  if (nameEl) nameEl._woContacts = contacts;
}

function _buildWOContactDropdown(contacts, customerId) {
  var dd = document.getElementById('wo-contact-dropdown');
  if (!dd) return;
  if (!contacts || !contacts.length) { dd.style.display='none'; return; }
  var cust = customerId ? (DB.customers||[]).find(function(c){ return c.id===customerId; }) : null;
  dd.innerHTML = contacts.map(function(c){
    var phones = [
      c.phone ? (c.phoneType ? c.phone+' ('+c.phoneType+')' : c.phone) : '',
      c.phone2 ? (c.phone2Type ? c.phone2+' ('+c.phone2Type+')' : c.phone2) : ''
    ].filter(Boolean).join(' · ');
    var isDefault = cust && cust.defaultContactId === c.id;
    return '<div style="display:flex;align-items:center;gap:0">' +
      '<div onmousedown="woContactSelect(\''+c.id+'\',\''+escHtml(c.name||'').replace(/'/g,"\\'")+'\')" ' +
        'style="flex:1;padding:10px 12px;cursor:pointer;border-bottom:1px solid #f0f4f8" ' +
        'onmouseover="this.style.background=\'#f0f6ff\'" onmouseout="this.style.background=\'\'">' +
        '<div style="font-size:13px;font-weight:600;color:#1f3b57">'+escHtml(c.name||'')+(isDefault?' <span style="font-size:10px;color:#1565c0;font-weight:700">DEFAULT</span>':'')+'</div>' +
        '<div style="font-size:11px;color:#90a4ae;margin-top:2px">' +
          (c.role||c.title ? escHtml(c.role||c.title)+' &nbsp;·&nbsp; ' : '') +
          (phones ? escHtml(phones)+' &nbsp;·&nbsp; ' : '') +
          (c.email ? escHtml(c.email) : '') +
        '</div>' +
      '</div>' +
      '<div onmousedown="woContactEdit(\''+c.id+'\')" title="Edit contact" ' +
        'style="padding:0 12px;cursor:pointer;color:#1565c0;font-size:15px;border-left:1px solid #e0e7ef;display:flex;align-items:center;background:#f8fafc;min-height:48px">✏️</div>' +
    '</div>';
  }).join('') +
  '<div onmousedown="woContactAdd()" ' +
    'style="padding:10px 12px;cursor:pointer;color:#1565c0;font-size:13px;border-top:1px solid #e0e0e0" ' +
    'onmouseover="this.style.background=\'#f0f6ff\'" onmouseout="this.style.background=\'\'">' +
    '✚ Add new contact' +
  '</div>';
  dd.style.display = 'block';
}

function woContactFocus() {
  var nameEl = document.getElementById('wo-contact-name');
  var custIdEl = document.getElementById('wo-customer-id');
  if (!custIdEl || !custIdEl.value) return;
  var contacts = (nameEl && nameEl._woContacts) ||
    (DB.contacts||[]).filter(function(c){ return c.customerId===custIdEl.value; });
  if (nameEl) nameEl._woContacts = contacts;
  _buildWOContactDropdown(contacts, custIdEl.value);
  if (nameEl) nameEl.select();
}

function woContactInput(val) {
  var custIdEl = document.getElementById('wo-customer-id');
  if (!custIdEl || !custIdEl.value) return;
  var nameEl = document.getElementById('wo-contact-name');
  var contacts = (nameEl && nameEl._woContacts) ||
    (DB.contacts||[]).filter(function(c){ return c.customerId===custIdEl.value; });
  var sl = val.toLowerCase();
  var filtered = sl ? contacts.filter(function(c){ return (c.name||'').toLowerCase().includes(sl); }) : contacts;
  _buildWOContactDropdown(filtered, custIdEl.value);
}

function _updateWOContactBar(contactId) {
  var barInfo = document.getElementById('wo-contact-bar-info');
  if (!barInfo) return;
  var c = contactId ? (DB.contacts||[]).find(function(x){ return x.id===contactId; }) : null;
  if (c && (c.phone || c.email)) {
    var html = '';
    if (c.phone) html += '<a href="tel:'+escHtml(c.phone)+'" style="color:#1565c0;text-decoration:none;margin-right:12px" onclick="event.stopPropagation()">📞 '+escHtml(c.phone)+(c.phoneType?' <span style="font-size:10px;color:#90a4ae">('+escHtml(c.phoneType)+')</span>':'')+'</a>';
    if (c.phone2) html += '<a href="tel:'+escHtml(c.phone2)+'" style="color:#1565c0;text-decoration:none;margin-right:12px" onclick="event.stopPropagation()">📞 '+escHtml(c.phone2)+(c.phone2Type?' <span style="font-size:10px;color:#90a4ae">('+escHtml(c.phone2Type)+')</span>':'')+'</a>';
    if (c.email) html += '<a href="mailto:'+escHtml(c.email)+'" style="color:#1565c0;text-decoration:none" onclick="event.stopPropagation()">✉️ '+escHtml(c.email)+'</a>';
    barInfo.innerHTML = html;
  } else {
    barInfo.innerHTML = '';
  }
}

function woContactSelect(id, name) {
  var hiddenEl = document.getElementById('wo-contact');
  var nameEl   = document.getElementById('wo-contact-name');
  var dd       = document.getElementById('wo-contact-dropdown');
  if (hiddenEl) hiddenEl.value = id;
  if (nameEl)   nameEl.value  = name;
  if (dd)       dd.style.display = 'none';
  // Update the always-visible contact bar at the top of the WO
  _updateWOContactBar(id);
}

function woContactClose() {
  var dd = document.getElementById('wo-contact-dropdown');
  if (dd) dd.style.display = 'none';
}

function woContactEdit(contactId) {
  woContactClose();
  window._woEditingContactId = contactId;
  if (typeof editContact === 'function') editContact(contactId);
}

function woContactAdd() {
  woContactClose();
  var custIdEl = document.getElementById('wo-customer-id');
  var custNameEl = document.getElementById('wo-customer-name');
  // Open contact modal pre-linked to this customer
  if (typeof newContact === 'function') {
    newContact();
    setTimeout(function(){
      var custSel = document.getElementById('m-ct-custid');
      if (custSel && custIdEl && custIdEl.value) custSel.value = custIdEl.value;
      if (typeof populateDynamicSelects === 'function') populateDynamicSelects();
    }, 100);
  }
}

function _populateWOStatusSelect(currentStatus) {
  var sel=document.getElementById('wo-status');
  if (!sel) return;
  // r54: show only the statuses this user may SET (office = all; field tech = mobile-only). Always include
  // the WO's current status so it still displays correctly even if the user can't switch to it.
  var statuses = _statusesSettableByUser();
  if (!statuses.length) statuses = _getWOStatuses();   // can't set any → show full (dropdown is disabled elsewhere)
  var ids = statuses.map(function(s){ return s.id; });
  if (currentStatus && ids.indexOf(currentStatus) < 0) statuses = [{id:currentStatus}].concat(statuses);
  sel.innerHTML=statuses.map(function(s){
    return '<option value="'+escHtml(s.id||s)+'">'+escHtml(s.id||s)+'</option>';
  }).join('');
}

function _populateWOServiceTypeSelect() {
  var sel=document.getElementById('wo-service-type');
  if (!sel) return;
  var types = (DB.woSettings&&DB.woSettings.serviceTypes&&DB.woSettings.serviceTypes.length) ? DB.woSettings.serviceTypes : WO_SERVICE_TYPES;
  sel.innerHTML='<option value="">— Service Type —</option>'+
    types.map(function(t){ return '<option value="'+escHtml(t)+'">'+escHtml(t)+'</option>'; }).join('');
}

function _populateWORepSelect(currentRep) {
  var sel=document.getElementById('wo-service-rep');
  if (!sel) return;
  var fieldOnly = ['field','helper_tech','subcontractor'];
  sel.innerHTML='<option value="">— Assign Rep —</option>'+
    (DB.team||[]).filter(function(t){
      var role = t.access || t.systemRole || t.role || 'field';
      return t.active!==false && fieldOnly.indexOf(role) < 0;
    }).sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); })
    .map(function(t){
      return '<option value="'+escHtml(t.name||'')+'"'+(t.name===currentRep?' selected':'')+'>'+escHtml(t.name||'')+'</option>';
    }).join('');
}

// ---- TABS ----
function switchWOTab(tab) {
  _switchWOTabInner(tab);
  setTimeout(_woLockTabActions, 0);   // r366: closed WO → tab actions greyed
}
function _switchWOTabInner(tab) {
  _woTab = tab;
  document.querySelectorAll('.wo-tab').forEach(function(t){ t.classList.remove('active'); });
  var btn=document.getElementById('wotab-'+tab); if(btn) btn.classList.add('active');
  var content=document.getElementById('wo-tab-content');
  if (!content) return;
  var id = _woCurrentId;
  // A brand-new, unsaved WO has no id. Every tab below filters its records by woId,
  // and a null id matches orphaned/un-jobbed records — most dangerously every clock
  // entry with no jobId (thousands of hours showing on a blank WO). Until the WO is
  // saved and has a real id, show a save-first message instead of leaking that data.
  if (!id) {
    content.innerHTML = '<div style="color:#607d8b;font-size:14px;padding:28px 16px;text-align:center;line-height:1.7">'+
      '💾 <b>Save this work order first.</b><br>'+
      '<span style="font-size:13px;color:#90a4ae">Once it’s saved you can log labor, add parts and expenses, attach photos, and track phases.</span>'+
      '</div>';
    return;
  }
  if (tab==='labor')     {
    content.innerHTML = renderWOLaborTab(id);
    // r77 (WS-3b): lazy-load this WO's older parts/labor/checklist (outside the sync window), then re-render.
    if (typeof ensureWOChildrenLoaded === 'function') {
      ensureWOChildrenLoaded(id).then(function(){ if (_woTab==='labor' && _woCurrentId===id) { var c=document.getElementById('wo-tab-content'); if(c) c.innerHTML = renderWOLaborTab(id); } });
    }
  }
  if (tab==='expenses')  {
    content.innerHTML = renderWOExpensesTab(id);
    // Lazy-load older expenses (outside the sync window) only when the tab is actually
    // opened, then re-render + refresh the header total. Keeps opening/stepping WOs instant.
    if (typeof ensureWOExpensesLoaded === 'function') {
      ensureWOExpensesLoaded(id).then(function(){
        if (_woTab==='expenses' && _woCurrentId===id) {
          var c=document.getElementById('wo-tab-content'); if(c) c.innerHTML = renderWOExpensesTab(id);
          if (typeof refreshWOQuickStats==='function') refreshWOQuickStats(id);
        }
      });
    }
  }
  if (tab==='parts')     {
    content.innerHTML = renderWOPartsTab(id);
    if (typeof ensureWOChildrenLoaded === 'function') {
      ensureWOChildrenLoaded(id).then(function(){ if (_woTab==='parts' && _woCurrentId===id) { var c=document.getElementById('wo-tab-content'); if(c) c.innerHTML = renderWOPartsTab(id); } });
    }
  }
  if (tab==='checklist') {
    content.innerHTML = renderWOChecklistTab(id);
    if (typeof ensureWOChildrenLoaded === 'function') {
      ensureWOChildrenLoaded(id).then(function(){ if (_woTab==='checklist' && _woCurrentId===id) { var c=document.getElementById('wo-tab-content'); if(c) c.innerHTML = renderWOChecklistTab(id); } });
    }
  }
  if (tab==='comments')  content.innerHTML = (typeof renderCommsLog==='function') ? '<div style="margin-bottom:12px"><button class="btn btn-outline btn-sm" onclick="openCommsModal(\'\',\''+id+'\')">+ Log Communication</button></div>' + renderCommsLog(null, id) : '';
  if (tab==='photos')    { content.innerHTML = renderWODocsTab(id); }
  if (tab==='fieldlog')  { renderWOFieldLogTab(id); }
  if (tab==='tracking')  { content.innerHTML = renderWOTrackingTab(id); }
}



// ── WO Work Tracking Phase Tab ─────────────────────────────────────────────
// r699: the job's data lives in Work Tracking's own store (WT.data, filled by wtLoadProjectData). This read DB.wtData,
// which nothing fills, so the tab always said "0 items · 0%".
function wtGetProjData(projId) {
  if (!projId) return {};
  return (typeof WT !== 'undefined' && WT.data && WT.data[projId]) || {};
}
var _woWtLoading = {}, _woWtTried = {};
// Loads a job's Work Tracking data once when the WO's Phases tab needs it, then redraws the tab if it is still open.
// One try per opening of the tab: if the data still isn't there afterwards (offline, refused) the tab says so instead
// of loading again and again.
function _woWtEnsureLoaded(projId, woId) {
  if (!projId || _woWtLoading[projId] || _woWtTried[projId] || typeof wtLoadProjectData !== 'function') return false;
  _woWtLoading[projId] = true; _woWtTried[projId] = true;
  Promise.resolve(wtLoadProjectData(projId, { quiet:true })).catch(function(){}).then(function(){
    _woWtLoading[projId] = false;
    if (typeof _woTab !== 'undefined' && _woTab === 'tracking' && _woCurrentId === woId) {
      var c = document.getElementById('wo-tab-content'); if (c) c.innerHTML = renderWOTrackingTab(woId);
    }
  });
  return true;
}

function renderWOTrackingTab(woId) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return '<p>Work order not found.</p>';
  // r448: a closed work order's Phases are view-only (no link / create / unlink)
  var _phLocked = (typeof _isWOLocked==='function') && _isWOLocked(wo);

  var el = document.getElementById('wo-form-wrap');
  var projId = wo.wtProjectId || (el && el.getAttribute('data-wt-project')) || '';
  var proj = projId ? (DB.wtProjects||[]).find(function(p){ return p.id===projId; }) : null;
  // r660: a project made in Work Tracking for this work order carries work_order_id — the same link, seen from this side
  if (!proj) proj = (DB.wtProjects||[]).find(function(p){ return p.work_order_id === woId; }) || null;

  // No project linked
  if (!proj && _phLocked) {
    return '<div style="text-align:center;padding:24px 12px" data-wo-id="' + woId + '" data-wo-phases-locked="1">' +
      '<div style="font-size:32px;margin-bottom:8px">📊</div>' +
      '<div style="font-size:14px;font-weight:700;color:#0d1b2a;margin-bottom:6px">No Work Tracking project linked</div>' +
      '<div style="font-size:12px;color:#546e7a">This work order is closed — re-open it to link a project.</div>' +
    '</div>';
  }
  if (!proj) {
    var opts = (DB.wtProjects||[])
      .filter(function(p){ return !p.archived && p.status !== 'completed' && p.status !== 'archived'
        // r687: one project per work order — a project already tied to another WO isn't offered (linking it took it away
        // from that WO while the other WO still pointed at it)
        && (!p.work_order_id || p.work_order_id === woId)
        && !(DB.workOrders||[]).some(function(w){ return w.id !== woId && w.wtProjectId === p.id; }); })
      .map(function(p){
        var _cn = p.customer_name || p.customerName; var label = escHtml(p.name||'Unnamed') + (_cn ? ' — '+escHtml(_cn) : '');   // r687: the column is customer_name
        return '<option value="' + escHtml(p.id) + '">' + label + '</option>';
      }).join('');

    return '<div style="text-align:center;padding:24px 12px" data-wo-id="' + woId + '">' +
      '<div style="font-size:32px;margin-bottom:8px">📊</div>' +
      '<div style="font-size:14px;font-weight:700;color:#0d1b2a;margin-bottom:6px">No Work Tracking project linked</div>' +
      '<div style="font-size:12px;color:#546e7a;margin-bottom:16px">' +
        'Link an existing project or create a new one to track phase progress from this work order.' +
      '</div>' +
      (opts
        ? '<div style="margin-bottom:12px">' +
            '<select id="wo-wt-link-sel" style="width:100%;max-width:320px;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px">' +
              '<option value="">— Select project —</option>' + opts +
            '</select>' +
            '<button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="woLinkWTProject()">Link Selected Project</button>' +
          '</div>'
        : '') +
      '<div style="color:#90a4ae;font-size:11px;margin-bottom:8px">— or —</div>' +
      '<button class="btn btn-outline btn-sm" onclick="woCreateWTProject()">+ Create New WT Project</button>' +
    '</div>';
  }

  // Project linked — build phase progress
  projId = proj.id;
  var d = wtGetProjData(projId);
  // r699: not on this device yet → load it, show a loading line, redraw when it arrives (never a false "0 items")
  if (!Array.isArray(d.items)) {
    if (_woWtTried[projId] && !_woWtLoading[projId]) {
      _woWtTried[projId] = false;   // the next opening of the tab tries again
      return '<div data-wo-wt-failed="1" style="text-align:center;padding:24px 12px;color:#546e7a;font-size:13px">Couldn\'t load the Work Tracking progress for ' + escHtml(proj.name||'this project') + ' right now. ' +
        '<button class="btn btn-outline btn-sm" style="margin-left:6px" onclick="switchWOTab(\'tracking\')">Try again</button> <button class="btn btn-primary btn-sm" style="margin-left:4px" onclick="woOpenWTProject()">Open Project</button></div>';
    }
    _woWtEnsureLoaded(projId, woId);
    return '<div data-wo-wt-loading="1" style="text-align:center;padding:24px 12px;color:#546e7a;font-size:13px">Loading the Work Tracking progress for ' + escHtml(proj.name||'this project') + '…</div>';
  }
  var items = d.items || [];
  // r699: the job's own check-offs (DB.wtCheckoffs is an old empty list that used to win), latest row per item + step
  var _coMap = {};
  (d.checkoffs || []).forEach(function(c){ if (c) _coMap[c.item_id + '|' + c.phase] = c; });
  function getItemCO(itemId, phaseId) { return _coMap[itemId + '|' + phaseId]; }
  // One rule for "finished" (rule 237): confirmed, or Done on a job without a confirm step. It counted a status
  // ("submitted") that doesn't exist, so nothing ever counted.
  function _counts(co) {
    if (typeof wtCoCounts === 'function') return wtCoCounts(co, proj);
    return !!co && co.status === 'confirmed';
  }
  function _itemHas(it, phaseId) {
    if (typeof wtItemPhases === 'function') return wtItemPhases(it).indexOf(phaseId) >= 0;
    var pr = it.phases_required; return !pr || !pr.length || pr.indexOf(phaseId) >= 0;
  }

  function phaseStats(phaseId) {
    var phItems = items.filter(function(it){ return _itemHas(it, phaseId); });
    var total = phItems.length;
    if (!total) return {total:0,done:0,pct:0,color:'#90a4ae'};
    var done = phItems.filter(function(it){ return _counts(getItemCO(it.id, phaseId)); }).length;
    var pct = Math.round(done/total*100);
    return {total:total, done:done, pct:pct, color: pct>=100?'#2e7d32':pct>=50?'#1565c0':'#90a4ae'};
  }

  if (typeof wtApplyWords === 'function') wtApplyWords();   // r698: the company's own step names
  var phases = typeof WT_PHASES!=='undefined' ? WT_PHASES : [
    {id:'rough_in',        label:'Rough-In',        short:'RI',  color:'#e65100',bg:'#fff3e0'},
    {id:'rough_in_verify', label:'RI Verify',        short:'RIV', color:'#f57c00',bg:'#fff8e1'},
    {id:'devicing',        label:'Device & Term',    short:'D&T', color:'#1565c0',bg:'#e3f2fd'},
    {id:'testing',         label:'Test & Label',     short:'T&L', color:'#2e7d32',bg:'#e8f5e9'},
    {id:'final_verify',    label:'Final Verify',     short:'FV',  color:'#6a1b9a',bg:'#f3e5f5'},
  ];

  var phaseRows = phases.map(function(ph){
    var st = phaseStats(ph.id);
    if (st.total) st.color = ph.color || st.color;   // r699: each step's own colour — gray is for "can't tap" only (rule 236)
    return '<div style="margin-bottom:12px">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">' +
        '<div style="display:flex;align-items:center;gap:6px">' +
          '<span style="font-size:10px;font-weight:800;padding:2px 6px;border-radius:4px;background:'+ph.bg+';color:'+ph.color+'">' + ph.short + '</span>' +
          '<span style="font-size:13px;font-weight:600;color:#0d1b2a">' + ph.label + '</span>' +
        '</div>' +
        '<div style="font-size:12px;color:#546e7a">' + st.done + ' / ' + st.total +
          ' <span style="font-weight:700;color:'+st.color+'">' + st.pct + '%</span>' +
        '</div>' +
      '</div>' +
      '<div style="height:8px;background:#e0e7ef;border-radius:4px;overflow:hidden">' +
        '<div style="height:100%;width:'+st.pct+'%;background:'+st.color+';border-radius:4px;transition:width .4s"></div>' +
      '</div>' +
    '</div>';
  }).join('');

  // r699: overall = finished steps out of the steps the items actually have (items without a step don't count against it)
  var overallDone = phases.reduce(function(s,ph){ return s+phaseStats(ph.id).done; },0);
  var overallTotal = phases.reduce(function(s,ph){ return s+phaseStats(ph.id).total; },0);
  var overallPct   = overallTotal>0 ? Math.round(overallDone/overallTotal*100) : 0;
  var overallColor = overallPct>=100 ? '#2e7d32' : '#1565c0';

  return '<div>' +
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">' +
      '<div>' +
        '<div style="font-size:13px;font-weight:700;color:#0d1b2a">' + escHtml(proj.name||'') + '</div>' +
        '<div style="font-size:11px;color:#546e7a">' + items.length + ' items</div>' +
      '</div>' +
      '<div style="display:flex;gap:6px">' +
        '<button class="btn btn-primary btn-sm" onclick="woOpenWTProject()">Open Project</button>' +
        // r695 (Joe #3): a Work Tracking project always has a work order — no Unlink here; change it from the project's ✏ Edit

      '</div>' +
    '</div>' +
    (_phLocked ? '<div data-wo-phases-locked="1" style="font-size:12px;color:#546e7a;margin:-4px 0 12px">🔒 This work order is closed — the project link can\'t be changed. Re-open it to change it.</div>' : '') +
    '<div style="margin-bottom:16px;padding:10px 12px;background:#f5f7fa;border-radius:8px">' +
      '<div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#546e7a;margin-bottom:6px">' +
        '<span>OVERALL PROGRESS</span><span>' + overallPct + '%</span>' +
      '</div>' +
      '<div style="height:10px;background:#e0e7ef;border-radius:5px;overflow:hidden">' +
        '<div style="height:100%;width:'+overallPct+'%;background:'+overallColor+';border-radius:5px;transition:width .4s"></div>' +
      '</div>' +
    '</div>' +
    phaseRows +
  '</div>';
}

// Use _woCurrentId since that's always the open WO
function woLinkWTProject() {
  if (typeof _woChildWriteBlocked==='function' && _woChildWriteBlocked(_woCurrentId, 'its project link')) return;   // r448
  var sel = document.getElementById('wo-wt-link-sel');
  if (!sel || !sel.value) { showToast('Select a project first','warning',2000); return; }
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  if (!wo) return;
  var projId = sel.value;
  var _p = (DB.wtProjects||[]).find(function(p){ return p.id === projId; });
  var _other = (_p && _p.work_order_id && _p.work_order_id !== wo.id) || (DB.workOrders||[]).some(function(w){ return w.id !== wo.id && w.wtProjectId === projId; });
  if (_other) { showToast('That project is already linked to another work order — unlink it there first.','error',8000); return; }   // r687
  wo.wtProjectId = projId;
  var el = document.getElementById('wo-form-wrap');
  if (el) el.setAttribute('data-wt-project', projId);
  saveDB();
  // r660: the project points back at the work order too (one link, both ways) — the techs on this WO then see it
  if (typeof wtLinkWorkOrder === 'function') {
    wtLinkWorkOrder(wo.id, projId).then(function(){ showToast('Work Tracking project linked','success',2000); })
      .catch(function(e){ showToast('Link not saved: '+(e && e.message || e),'error',8000); });
  } else { showToast('Work Tracking project linked','success',2000); }
  switchWOTab('tracking');
}

// r695 (Joe #3): a Work Tracking project always has its work order. Unlinking is refused (the server refuses it too:
// trg_wt_project_needs_wo); the project's ✏ Edit window can move it to another work order.
function woUnlinkWTProject() {
  showToast('A Work Tracking project always has a work order. To move it, open the project and change the work order in ✏ Edit.', 'info', 8000);
}

function woOpenWTProject() {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  var projId = wo ? wo.wtProjectId : null;
  if (!projId) return;
  if (typeof goPage==='function') goPage('worktracking');
  setTimeout(function(){
    if (typeof wtOpenProject==='function') wtOpenProject(projId);
  }, 300);
}

function woCreateWTProject() {
  // Was calling wtShowNewProjectWizard() — a function that does not exist, so this
  // button silently did nothing. Use the real wizard + the same pre-fill pattern as
  // wtOpenFromWorkOrder().
  if (typeof _woChildWriteBlocked==='function' && _woChildWriteBlocked(_woCurrentId, 'its project link')) return;   // r448
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  if (!wo) return;
  // r684: the Job Builder starts from this work order itself (clean name — no description HTML — customer, budget)
  if (typeof goPage==='function') goPage('worktracking');
  setTimeout(function(){
    if (typeof wtOpenBuilder === 'function') { wtOpenBuilder(wo.id); return; }
    if (typeof openNewProjectWizard === 'function') openNewProjectWizard();
  }, 250);
}



// ── Work Order Print / Save as PDF ────────────────────────────────────────────
// r622 (Dawn 12/21, "Probid Rev 618 Work Order Issues" + her scanned WO-904545): ONE work-order document, used by Print AND
// ⬇ Save PDF. Before: the print had its own time-entry filter (jobId only — manual time never printed; r343 had made
// _woTimeEntries the one rule), no Bill To / PO # / tax, 10–12 px text, and a footer reading settings fields that don't
// exist ("Inc. |  |  | tcssbuild.com" — a hardwired site) and a company name typed into the signature line.
function _woDocCss(scope){
  var S = scope || '';   // '' = the print window (whole page); '.wo-doc ' = the off-screen copy drawn into a PDF
  var root = S ? S.trim() : 'body';
  // r626 (Joe 12/21, look A of the "Service order — 4 looks" canvas): white header, labels dark + bold and values regular,
  // outlined boxes, Work Requested / Performed stacked full width, striped tables, a quiet total, three signature lines.
  return (S ? S+'*' : '*')+'{box-sizing:border-box;margin:0;padding:0;font-family:Arial,sans-serif;}'+
    root+'{padding:'+(S?'0':'24px')+';font-size:13px;color:#17212b;background:#fff;}'+
    (S ? '' : '@media print{body{padding:0;}@page{margin:14mm;}}')+
    S+'.header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:3px solid #1d3f94;padding:0 0 10px;}'+
    S+'.company-name{font-size:22px;font-weight:700;color:#17212b;}'+
    S+'.company-info{font-size:12px;color:#4a5866;line-height:1.45;margin-top:5px;}'+
    S+'.wo-badge{text-align:right;flex-shrink:0}'+
    S+'.wo-kind{font-size:11px;font-weight:700;letter-spacing:.18em;color:#1d3f94;}'+
    S+'.wo-num{font-size:24px;font-weight:700;color:#17212b;margin-top:3px}'+
    S+'.wo-acct{font-size:12px;color:#4a5866;margin-top:3px}'+
    S+'.strip{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px;background:#f2f5f9;border-bottom:1px solid #dfe5ec;padding:9px 14px;margin:0 0 12px}'+
    S+'.lbl{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#17212b;margin-bottom:3px}'+
    S+'.val{font-size:13px;color:#3a4856;line-height:1.45}'+
    S+'.section{margin-bottom:10px;}'+
    S+'.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:16px;}'+
    S+'.box{border:1.5px solid #9aa7b4;border-radius:8px;padding:10px 14px;display:flex;flex-direction:column}'+
    S+'.box-sep{border-top:1px solid #e3e8ee;margin-top:auto;padding-top:6px;font-size:12.5px;color:#3a4856}'+S+'.box-sep-gap{height:7px;flex-shrink:0}'+
    S+'.note{font-size:12px;color:#5b6b7c;margin-top:4px}'+
    S+'h2{font-size:13px;font-weight:700;color:#1d3f94;margin:0 0 6px;}'+
    S+'h3{font-size:12px;font-weight:700;color:#17212b;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;}'+
    S+'table{width:100%;border-collapse:collapse;font-size:12.5px;}'+
    S+'th{padding:7px 9px;text-align:left;font-weight:700;font-size:11px;color:#17212b;text-transform:uppercase;letter-spacing:.05em;border-bottom:1.5px solid #17212b;}'+
    S+'td{padding:7px 9px;border-bottom:1px solid #e3e8ee;vertical-align:top;}'+
    S+'tbody tr:nth-child(even) td{background:#f3f6fa}'+   /* r626: every other row a light gray (Joe) */
    S+'.r{text-align:right;white-space:nowrap}'+
    S+'.sub{font-size:11px;color:#5b6b7c}'+
    S+'.total-row td{font-weight:700;border-top:1.5px solid #17212b;background:#fff}'+
    S+'.totals{margin-left:auto;width:290px;font-size:13px;margin-bottom:4px}'+
    S+'.totals .t-line{display:flex;justify-content:space-between;color:#3a4856;padding:2px 0}'+
    S+'.totals .t-grand{display:flex;justify-content:space-between;align-items:baseline;border-top:1.5px solid #17212b;margin-top:6px;padding-top:8px;font-weight:700}'+
    S+'.totals .t-grand span:last-child{font-size:16px}'+
    S+'.sig-section{margin-top:26px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:26px;}'+
    S+'.sig-line{border-top:1px solid #8a97a5;padding-top:6px;font-size:11.5px;color:#5b6b7c;display:flex;justify-content:space-between}'+
    S+'.footer{margin-top:12px;border-top:3px solid #1d3f94;padding-top:8px;font-size:11px;color:#5b6b7c;text-align:center;}'+
    S+'.desc-box{font-size:13px;line-height:1.55}'+
    S+'.desc-box h3{font-size:13px;font-weight:700;color:#1f3b57;margin:8px 0 3px;text-transform:none;letter-spacing:0}'+
    S+'.desc-box ul,'+S+'.desc-box ol{padding-left:18px;margin:3px 0}'+
    S+'.desc-box li{margin:1px 0}'+
    S+'.desc-box strong{font-weight:700}'+
    S+'.desc-box em{font-style:italic}'+
    S+'h2{break-after:avoid;page-break-after:avoid}'+S+'thead{display:table-header-group}'+S+'tr,'+S+'.box,'+S+'.totals,'+S+'.sig-section,'+S+'.close-block{break-inside:avoid;page-break-inside:avoid}';
}
function _woDocHTML(woId, pdRows){
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return '';
  var co = DB.settings || {};
  // r215: the Work Order prints under ITS letterhead (same identity source as the invoice).
  var _wob = (typeof _brandFor==='function') ? _brandFor(wo) : co;
  var _wobAddr  = _wob.caddr  || '';
  var _wobPhone = _wob.cphone || '';
  // Work orders show the Work Order / Dispatch email (Settings) for the default letterhead; another company keeps its own.
  var _wobEmail = _wob._isDCC ? (_wob.cemail || '') : ((DB.settings&&DB.settings.dispatchEmail) || _wob.cemail || (typeof mailCfg==='function' ? mailCfg().info : ''));   // r360
  var _wobWeb   = _wob.cweb || '';
  var _wobShort = _wob.cabbr || _wob.cname || '';
  var labor   = (DB.woLabor||[]).filter(function(l){ return l.woId===woId; });
  var parts   = (DB.woParts||[]).filter(function(p){ return p.woId===woId; });
  var expenses= (DB.woExpenses||[]).filter(function(e){ return e.woId===woId; });
  var checklist=(DB.woChecklist||[]).filter(function(c){ return c.woId===woId; });
  // r622: time on this job (clocked AND manual) — the ONE rule (r343), billable lines only (no running clock, no lunch).
  var timeLines = (typeof _woTimeEntries==='function') ? _woTimeEntries(woId).filter(function(t){ return t.billable; }) : [];
  var clockedHrs = timeLines.reduce(function(s,t){ return s+(parseFloat(t.hours)||0); },0);
  var canFin = (typeof hasPermission!=='function') || hasPermission('wo.view_financial');
  var techNames = (wo.assignedTechs||[]).map(function(t){ return typeof t==='string'?t:(t.name||''); }).filter(Boolean);
  var _cust = wo.vehicleId ? null : ((DB.customers||[]).find(function(x){ return x.id===wo.customerId; }) ||
              (DB.customers||[]).find(function(x){ return (x.name||'').toLowerCase()===(wo.customerName||'').toLowerCase(); }) || null);
  var _contact = wo.contactId ? (DB.contacts||[]).find(function(x){ return x.id===wo.contactId; }) : null;

  function esc(s){ return (s||'').toString().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  // r342: a plain YYYY-MM-DD is a calendar date — read it as LOCAL.
  function fmt(d){ if (!d) return ''; try { return calDate(d).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}); } catch(e){ return d; } }
  function fmtTime(t){ if (!t) return ''; var p=String(t).split(':'); var h=parseInt(p[0]); var m=p[1]; return (h>12?h-12:h||12)+':'+m+' '+(h>=12?'PM':'AM'); }
  function money(n){ return '$'+(parseFloat(n)||0).toFixed(2); }
  function rich(txt, isHtml){ return (isHtml || /<[a-z][\s\S]*>/i.test(txt||'')) ? (txt||'') : esc(txt||'').replace(/\n/g,'<br>'); }
  function field(label, value){ return '<div><div class="lbl">'+esc(label)+'</div><div class="val">'+esc(value)+'</div></div>'; }

  var laborRate = parseFloat(wo.laborRate) || ((typeof companyLaborRate==='function') ? companyLaborRate((wo&&wo.brand)||'TCSS','Standard') : (parseFloat(co.laborRate)||100));  // r234
  function laborRow(name, when, notes, hrs){
    return '<tr><td>'+esc(name)+'</td><td>'+(when?esc(when):'')+'</td><td>'+esc(notes)+'</td><td class="r">'+hrs.toFixed(2)+'</td>'+
      (canFin?'<td class="r">'+money(laborRate)+'</td><td class="r">'+money(hrs*laborRate)+'</td>':'')+'</tr>';
  }
  var laborRows = labor.map(function(e){
    return laborRow(e.techName||'', e.date?fmt(e.date):'', [e.entryType && e.entryType!=='work' ? e.entryType : '', e.notes||''].filter(Boolean).join(' · '), parseFloat(e.hours)||0);
  }).join('');
  var clockedRows = timeLines.map(function(t){
    var when = (t.date ? fmt(t.date).replace(/, \d{4}$/,'') : '') + ((t.startTime||t.endTime) ? ' · '+fmtTime(t.startTime)+'–'+fmtTime(t.endTime) : '');
    return laborRow(t.techName||'', when, t.notes||'', parseFloat(t.hours)||0);
  }).join('');
  var totalLaborHrs = labor.reduce(function(s,e){return s+(parseFloat(e.hours)||0);},0) + clockedHrs;
  var laborCost = totalLaborHrs * laborRate;

  var partsRows = parts.map(function(p){
    var q = parseFloat(p.qty||1);
    return '<tr><td>'+esc(p.name||p.partNum||'')+'</td><td>'+esc(p.partNum||'')+'</td><td class="r">'+q.toFixed(0)+'</td>'+
      (canFin?'<td class="r">'+money(p.unitCost)+'</td><td class="r">'+money(q*(parseFloat(p.unitCost)||0))+'</td>':'')+'</tr>';
  }).join('');
  var partsCost = parts.reduce(function(s,p){ return s+(parseFloat(p.qty||1)*parseFloat(p.unitCost||0)); },0);

  var expRows = expenses.map(function(e){
    return '<tr><td>'+esc(e.category||'')+'</td><td>'+esc(e.description||'')+'</td><td>'+esc(e.paymentType||'')+'</td>'+(canFin?'<td class="r">'+money(e.amount)+'</td>':'')+'</tr>';
  }).join('');
  var expCost = expenses.reduce(function(s,e){ return s+parseFloat(e.amount||0); },0);
  var totalCost = laborCost + partsCost + expCost;

  var checklistHtml = checklist.length
    ? '<div class="section"><h2>Checklist</h2><table><tbody>'+
        checklist.map(function(c){ return '<tr><td style="width:24px">'+(c.completed?'&#9745;':'&#9744;')+'</td><td>'+esc(c.item)+'</td></tr>'; }).join('')+
      '</tbody></table></div>'
    : '';

  // The strip — only fields that hold something (Joe: an empty "—" looks unfinished)
  var stripBits = [];
  if (wo.createdAt) stripBits.push(field('Received', fmt(wo.createdAt)));
  if (wo.dateRequested && fmt(wo.dateRequested)!==fmt(wo.createdAt)) stripBits.push(field('Requested', fmt(wo.dateRequested)));
  stripBits.push(field('Scheduled', wo.scheduledDate ? fmt(wo.scheduledDate)+(wo.scheduledTime?' at '+fmtTime(wo.scheduledTime):'') : 'Not scheduled'));
  if (wo.dateClosed) stripBits.push(field('Closed', fmt(wo.dateClosed)));
  if (wo.serviceType) stripBits.push(field('Type', wo.serviceType));
  if (wo.priority && wo.priority!=='Normal') stripBits.push(field('Priority', wo.priority));
  if (techNames.length) stripBits.push(field(techNames.length>1?'Assigned techs':'Assigned', techNames.join(', ')));
  if (wo.requestedBy) stripBits.push(field('Requested by', wo.requestedBy));   // r649
  if (wo.refNum) stripBits.push(field('PO / Ref #', wo.refNum));

  // Customer & job site box
  var site = (typeof siteById==='function') ? siteById(wo.siteId) : null;
  var addrLines = [wo.siteAddr||'', [wo.siteCity||'', [wo.siteState||'', wo.siteZip||''].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(function(x){ return String(x).trim(); });
  var custBox = '<div class="box">'+
    '<div class="lbl">'+(wo.vehicleId?'Vehicle':'Customer &amp; job site')+'</div>'+
    '<div class="val" style="color:#17212b">'+esc(wo.vehicleId?_woVehLabel(wo.vehicleId):(wo.customerName||'—'))+'</div>'+
    (site ? '<div class="val">'+esc(site.name)+'</div>'+(site.accessNotes?'<div class="val" style="background:#fff8e1;color:#6d4c41;border-radius:6px;padding:3px 7px;margin:3px 0">Access: '+esc(site.accessNotes)+'</div>':'') : '')+
    (addrLines.length ? '<div class="val" style="margin-top:2px">'+addrLines.map(esc).join('<br>')+'</div>' : '')+
    (_contact ? '<div class="box-sep-gap"></div><div class="box-sep"><b style="color:#17212b">Onsite contact:</b> '+esc([_contact.name, _contact.phone].filter(Boolean).join(' · '))+'</div>' : '')+
  '</div>';

  // r622: Bill To (the WO's own, else the customer's — r436 _woBillTo), PO / reference, tax — wo.view_financial only.
  var billBox = '';
  if (canFin && !wo.vehicleId) {
    var bt = (typeof _woBillTo==='function') ? _woBillTo(wo) : null;
    var btLines = bt ? [bt.name, bt.addr, [bt.city, [bt.state, bt.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(function(x){ return String(x||'').trim(); }) : [];
    var tax = (typeof docTaxRate==='function') ? docTaxRate(_cust, [wo.taxRate]) : parseFloat(wo.taxRate)||0;   // r648: one tax rule (WO → customer → company)
    // r627 (Joe): the tax setting on its own bold line, level with Onsite contact — the office checks how the job will be taxed
    var taxTxt = (_cust && _cust.taxExempt) ? 'Exempt' : (tax ? (Math.round(tax*1000)/1000)+'%' : 'None');
    billBox = '<div class="box bill-box">'+
      '<div class="lbl">Bill to</div>'+
      '<div class="val">'+(btLines.length?btLines.map(esc).join('<br>'):'—')+'</div>'+
      (_woBillDiffers(wo, _cust) ? '<div class="note">This job is billed to someone else</div>' : '')+
      '<div class="box-sep-gap"></div><div class="box-sep"><b style="color:#17212b">Tax rate:</b> '+esc(taxTxt)+'</div>'+   // r626: the PO prints once, in the strip ("PO / Ref #")
    '</div>';
  }

  var pdHtml = '';
  if (pdRows && pdRows.length) {
    var pdTotal = pdRows.reduce(function(s,x){ return s+(parseFloat(x.amount)||0); },0);
    pdHtml = '<div class="section"><h2>Per Diem (internal \u2014 not billed to customer)</h2>'+
      '<table><thead><tr><th>Technician</th><th class="r">Nights</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>'+
      pdRows.map(function(x){ return '<tr><td>'+esc(x.name||'\u2014')+'</td><td class="r">'+(x.nights||0)+'</td><td class="r">'+money(x.rate)+'</td><td class="r">'+money(x.amount)+'</td></tr>'; }).join('')+
      '</tbody><tfoot><tr class="total-row"><td colspan="3">Per Diem Total</td><td class="r">'+money(pdTotal)+'</td></tr></tfoot></table></div>';
  }

  var footBits = [_wob.cname, _wobPhone, _wobEmail, _wobWeb].map(function(x){ return String(x||'').trim(); }).filter(Boolean);
  var finTh = canFin;
  var anyLines = laborRows||clockedRows||partsRows||expRows;

  return ''+
    // Header — white, logo left, number top-right (r626)
    '<div class="header">'+
      '<div>'+
        (_wob.logoDataUrl?'<img src="'+esc(_wob.logoDataUrl)+'" style="height:52px;max-width:380px;display:block">':'<div class="company-name">'+esc(_wob.cname||'')+'</div>')+
        '<div class="company-info">'+
          esc(_wobAddr)+(_wobAddr?'<br>':'')+
          [_wobPhone,_wobEmail,_wobWeb].filter(Boolean).map(esc).join(' &middot; ')+
        '</div>'+
      '</div>'+
      '<div class="wo-badge">'+
        '<div class="wo-kind">SERVICE ORDER</div>'+
        '<div class="wo-num">'+esc(wo.woNumber||'WO')+'</div>'+
        // r625 (Joe 12/21): no status on paper — it means nothing to whoever reads the printout
        ((_cust&&_cust.accountNumber)?'<div class="wo-acct">Account '+esc(_cust.accountNumber)+'</div>':'')+
      '</div>'+
    '</div>'+
    '<div class="strip">'+stripBits.join('')+'</div>'+

    '<div class="section">'+(billBox ? '<div class="grid-2">'+custBox+billBox+'</div>' : custBox)+'</div>'+

    // Work requested / performed — full width, stacked, each grows with its text (Joe: requests can be long)
    '<div class="section"><div class="box desc-box"><div class="lbl">Work requested</div><div class="val" style="color:#17212b">'+(rich(wo.description, wo.descriptionIsHtml)||'—')+'</div></div></div>'+
    (wo.workPerformed ? '<div class="section"><div class="box desc-box"><div class="lbl">Work performed</div><div class="val" style="color:#17212b">'+rich(wo.workPerformed, wo.workPerformedIsHtml)+'</div></div></div>' : '')+

    ((laborRows||clockedRows) ?
    '<div class="section">'+
      '<h2>Labor</h2>'+
      '<table><thead><tr><th>Technician</th><th>Date &amp; time</th><th>Notes</th><th class="r">Hours</th>'+(finTh?'<th class="r">Rate</th><th class="r">Amount</th>':'')+'</tr></thead>'+
      '<tbody>'+laborRows+clockedRows+'</tbody>'+
      ((labor.length+timeLines.length)>1 ? '<tfoot><tr class="total-row"><td colspan="3">Total labor</td><td class="r">'+totalLaborHrs.toFixed(2)+'</td>'+(finTh?'<td></td><td class="r">'+money(laborCost)+'</td>':'')+'</tr></tfoot>' : '')+
      '</table>'+
    '</div>':'') +

    (partsRows ?
    '<div class="section">'+
      '<h2>Parts &amp; materials</h2>'+
      '<table><thead><tr><th>Description</th><th>Part #</th><th class="r">Qty</th>'+(finTh?'<th class="r">Unit cost</th><th class="r">Amount</th>':'')+'</tr></thead>'+
      '<tbody>'+partsRows+'</tbody>'+
      '</table>'+
    '</div>':'') +

    (expRows ?
    '<div class="section">'+
      '<h2>Expenses</h2>'+
      '<table><thead><tr><th>Category</th><th>Description</th><th>Payment</th>'+(finTh?'<th class="r">Amount</th>':'')+'</tr></thead>'+
      '<tbody>'+expRows+'</tbody>'+
      '</table>'+
    '</div>':'') +

    checklistHtml +

    // Notes
    ((typeof hasPermission==='function' && hasPermission('wo.internal_notes') && typeof _woNotesPrintHTML==='function') ? _woNotesPrintHTML(wo) : '') +   // r447

    pdHtml +

    // r627 (Joe): totals and signatures move as ONE block — signatures never sit alone on a page
    '<div class="close-block" data-pb-keep>'+
    // Totals — a plain bold line under a thin rule (Joe: the big total box was "loud")
    ((canFin && anyLines) ?
    '<div class="totals">'+
      ((laborRows||clockedRows)?'<div class="t-line"><span>Labor</span><span>'+money(laborCost)+'</span></div>':'')+
      (partsRows?'<div class="t-line"><span>Parts</span><span>'+money(partsCost)+'</span></div>':'')+
      (expRows?'<div class="t-line"><span>Expenses</span><span>'+money(expCost)+'</span></div>':'')+
      ((_cust&&_cust.taxExempt)?'<div class="t-line"><span>Tax</span><span>Exempt</span></div>':'')+
      '<div class="t-grand"><span>Estimated total</span><span>'+money(totalCost)+'</span></div>'+
    '</div>':'') +

    // Signature lines — customer, technician, and whoever authorizes for the letterhead's company
    // r629 (Joe): signatures + footer sit at the BOTTOM of the last page (.wo-bottom is pinned there in the PDF and the print)
    '<div class="wo-bottom"><div class="sig-section">'+
      '<div class="sig-line"><span>Customer signature</span><span>Date</span></div>'+
      '<div class="sig-line"><span>Technician signature</span><span>Date</span></div>'+
      '<div class="sig-line"><span>Authorized by'+(_wobShort?' ('+esc(_wobShort)+')':'')+'</span><span>Date</span></div>'+
    '</div>'+
    // Footer — only what the letterhead has (r622); r629: under the signatures, inside the bottom block
    (footBits.length ? '<div class="footer">'+footBits.map(esc).join(' &nbsp;|&nbsp; ')+'</div>' : '')+
    '</div>'+   // .wo-bottom
    '</div>';   // .close-block
}
// r625: the WO's own Bill To counts as "someone else" only when its address really differs from the customer's
// (WO-904545 had its own Bill To saved that equals the customer's PO Box 997 — the note was wrong there).
function _woBillDiffers(wo, cust){
  if (typeof _woHasBillTo !== 'function' || !_woHasBillTo(wo)) return false;
  var n = function(x){ return String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''); };
  var a = wo.billTo, b = (typeof _custBillTo === 'function') ? _custBillTo(cust) : {};
  return n(a.street) !== n(b.addr) || n(a.city) !== n(b.city) || n(a.state) !== n(b.state) || n(a.zip) !== n(b.zip);
}
function _woPdfName(wo){
  return String((wo.woNumber||'Work Order')+(wo.customerName?' - '+wo.customerName:'')).replace(/[\\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim();
}

function printWorkOrder(woId) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) { showToast('Work order not found','error',2000); return; }
  // Open the print window NOW (inside the click gesture) so the per-diem async fetch can't trigger a popup block.
  var win = window.open('','_blank','width=900,height=1100');
  if (win) { try { win.document.write('<!doctype html><title>Work Order</title><p style="font:14px Arial;padding:24px;color:#607d8b">Preparing work order\u2026</p>'); } catch(e){} }
  function esc(s){ return (s||'').toString().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  (async function(){
    var pdRows = [];
    try { if (typeof window._woPerDiemFetch==='function') pdRows = await window._woPerDiemFetch(woId); } catch(e){}
    var html = '<!DOCTYPE html><html><head><meta charset="UTF-8">'+
      '<title>'+esc(_woPdfName(wo))+'</title>'+
      '<style>'+_woDocCss('')+
        '.no-print-bar{display:flex;justify-content:flex-end;gap:8px;margin:-8px 0 14px}'+   /* r624: its own row — it covered the WO number */
        '.no-print-bar button{background:#1565c0;color:#fff;border:none;border-radius:8px;padding:10px 18px;font-size:14px;font-weight:700;cursor:pointer}'+
        '.no-print-bar button.pdf{background:#2e7d32}'+
        '@media print{.no-print-bar{display:none;}}'+
        /* r629: laid out at the printed width (letter, 14 mm margins = 710 px) so the signatures can be placed at the bottom of the last page */
        '.wo-print-page{width:710px;margin:0 auto}'+
        '@media print{.wo-print-page thead,.wo-print-page tfoot{display:table-row-group}}'+
      '</style></head><body>'+
      // r622: a real PDF file (Dawn: "can't save as PDF" — the print dialog is the browser's, and may offer no PDF choice)
      '<div class="no-print-bar"><button class="pdf" onclick="var b=this;if(!window.opener||!window.opener.woSavePdf){b.textContent=\'Use Save PDF in the ProBid work order\';return;}b.disabled=true;b.textContent=\'Making the PDF…\';window.opener.woSavePdf(\''+String(woId).replace(/[^A-Za-z0-9_-]/g,'')+'\',{showIn:window}).then(function(r){if(!r){b.disabled=false;b.textContent=\'⬇ Save PDF\';}});">⬇ Save PDF</button><button onclick="window.print()">🖨 Print</button></div>'+
      '<div class="wo-print-page">'+_woDocHTML(woId, pdRows)+'</div>'+
      // r629 (measured with a real browser print of a 30-line order): the browser breaks pages its own way, so a spacer worked out
      // from the unbroken height pushed totals + signatures to a 3rd page with a gap between them. The print page now runs the
      // SAME page breaker as the PDF (copied in from quotes.js — one source) at the printed page size (letter − 14 mm margins =
      // 710 × 950 px), then pins the signatures to the bottom of the last page. The browser's own title/total repeat is off in
      // print (the breaker repeats the titles itself).
      '<script>var _PB_BLOCKS="",_PB_HEADS="",_PB_SECTION_MAX=0.4;'+
      (typeof _pdfPaginate==='function' ? _pdfPaginate.toString()+_pdfRepeatHeads.toString()+_pdfPinBottom.toString() : '')+
      '(function(){var H=950,O={blocks:"tr,h2,.box,.totals,.sig-section,.strip,[data-pb-keep]",heads:"h2,thead tr",skipInside:"",repeatHeads:true};'+
      'function pin(){try{var pg=document.querySelector(".wo-print-page");if(!pg||typeof _pdfPaginate!=="function")return;'+
      'Array.prototype.slice.call(pg.querySelectorAll("[data-pb-spacer]")).forEach(function(n){n.parentNode&&n.parentNode.removeChild(n);});'+
      '_pdfPaginate(pg,H,O);_pdfRepeatHeads(pg,H,O);_pdfPinBottom(pg,H,".wo-bottom");}catch(e){}}'+
      'if(document.readyState==="complete")pin();else window.addEventListener("load",pin);var im=document.images;for(var i=0;i<im.length;i++)im[i].addEventListener("load",pin);})();<\/script>'+
      '</body></html>';
    if (win) { try { win.document.open(); win.document.write(html); win.document.close(); win.focus(); } catch(e){} }
  })();
}

// r622: the work order as a PDF file (same document as Print), saved straight to the computer.
async function woSavePdf(woId, sopts){
  sopts = sopts || {};
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) { showToast('Work order not found','error',2000); return null; }
  showToast('Making the PDF…','info',2500);
  try { if (typeof _invEnsurePdfLibs==='function') await _invEnsurePdfLibs(); } catch(e){ showToast('Could not load the PDF maker — check the connection and try again.','error',6000); return null; }
  if (typeof _pdfFromDiv!=='function') { showToast('The PDF maker is not available — reload ProBid and try again.','error',6000); return null; }
  var pdRows = [];
  try { if (typeof window._woPerDiemFetch==='function') pdRows = await window._woPerDiemFetch(woId); } catch(e){}
  var host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:816px;background:#fff';
  host.innerHTML = '<style>'+_woDocCss('.wo-doc ')+'</style><div class="wo-doc" style="width:816px;padding:0 48px 24px;box-sizing:border-box;background:#fff">'+_woDocHTML(woId, pdRows)+'</div>';
  document.body.appendChild(host);
  var el = host.querySelector('.wo-doc');
  try {
    await Promise.race([
      Promise.all(Array.prototype.map.call(el.querySelectorAll('img'), function(im){ return im.decode ? im.decode().catch(function(){}) : null; })),
      new Promise(function(r){ setTimeout(r, 4000); })
    ]);
    // r626: h2 must be a BLOCK too (the pager only checks heads among blocks — r625's heading rule never ran), and a table's
    // title row is a head (moves with its first row, so it isn't left behind AND repeated).
    // r625: keep rows, boxes and signature lines whole and move a heading with what follows — NOT whole sections (a section
    // that didn't fit moved entirely to page 2 and left a big gap on page 1 — Joe's WO-904545 PDF).
    var pdf = await _pdfFromDiv(el, { blocks:'tr,h2,.box,.totals,.sig-section,.strip,[data-pb-keep]', heads:'h2,thead tr', skipInside:'', repeatHeads:true, pinBottom:'.wo-bottom', format:'letter', mt:22, mb:24,   // r633: smaller page margins (measured on prod WO-904545: content filled the page; 22/24 gives ~57 px more room)
        // r624: NOT browserDraw — measured live: that path drew blank pages for this document (r622 file had only the footers); html2canvas draws it right
      footer: String((wo.woNumber||'')+(wo.customerName?' \u00b7 '+wo.customerName:'')) });
    // r634 (Joe 12/22: "I can't find a PDF"): the PDF is made seconds after the click, in the main window, so Chrome treats
    // pdf.save() as a download nobody clicked and can block it (measured on Joe's laptop: nothing reached Downloads, not even
    // a clicked test file, after a dozen PDFs). From the print window the finished PDF is SHOWN there instead, with a
    // Download button the person clicks and Chrome's own PDF viewer (its save button asks where to save) — no blocked download.
    if (sopts.showIn && !sopts.showIn.closed) { _woShowPdfIn(sopts.showIn, pdf, _woPdfName(wo)+'.pdf'); return pdf; }
    pdf.save(_woPdfName(wo)+'.pdf');
    return pdf;
  } catch(e) {
    showToast('Could not make the PDF: '+(e && e.message || e),'error',6000); return null;
  } finally { if (host.parentNode) host.parentNode.removeChild(host); }
}
window.woSavePdf = woSavePdf;

// r634: show a finished PDF in a window (the print window): Download link (a real click) + Chrome's PDF viewer below it.
function _woShowPdfIn(win, pdf, fname){
  var url = URL.createObjectURL(pdf.output('blob'));
  function esc(x){ return String(x||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  var d = win.document;
  d.open();
  d.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><title>'+esc(fname)+'</title><style>'+
    'html,body{margin:0;height:100%;font-family:Arial,Helvetica,sans-serif;background:#eef2f6}'+
    '.bar{display:flex;align-items:center;gap:12px;padding:10px 14px;background:#fff;border-bottom:1px solid #c5cfdb}'+
    '.bar a{background:#2e7d32;color:#fff;text-decoration:none;border-radius:8px;padding:10px 18px;font-size:14px;font-weight:700}'+
    '.bar span{font-size:13px;color:#455a64}'+
    'iframe{display:block;width:100%;height:calc(100% - 62px);border:0}'+
    '</style></head><body><div class="bar"><a id="wo-pdf-dl" href="'+url+'" download="'+esc(fname)+'">⬇ Download PDF</a>'+
    '<span>'+esc(fname)+' — click Download to save it to your computer.</span></div>'+
    '<iframe src="'+url+'" title="'+esc(fname)+'"></iframe></body></html>');
  d.close();
  try { win.focus(); } catch(_f){}
}
window._woShowPdfIn = _woShowPdfIn;



// ---- LABOR TAB ----
// r343 (Dawn 2026-12-04, WO-904526): ONE rule for "which time entries belong to this WO and how many hours each is",
// shared by the Labor tab, the Team panel and Create Invoice. Before r343 each had its own filter:
//   • a MANUAL entry (time-entry window: date + start/end, linked by woId, no clock-in) showed on the Labor tab as
//     "⏱ ACTIVE" under "Unknown Date" and in the Clocked column, its ✕ did nothing, and
//   • Create Invoice matched only jobId — so manual time NEVER reached the invoice; it also counted deleted/lunch lines.
function _woTimeEntries(woId){
  return (DB.timeEntries||[]).filter(function(t){
    return t && !t.deleted && (t.jobId===woId || t.job_id===woId || t.woId===woId || t.wo_id===woId);
  }).map(function(t){
    var ci = t.clockIn || t.clock_in || null, co = t.clockOut || t.clock_out || null;
    var manual = t.isManual===true || t.is_manual===true || (!ci && !!(t.startTime || t.start_time));
    var type = String(t.entryType || t.entry_type || 'work').toLowerCase();
    var member = (DB.team||[]).find(function(m){ return m.id===t.teamMemberId || m.id===t.team_member_id; });
    var hrs = 0, active = false;
    if (t.totalHours!=null && t.totalHours!=='') hrs = parseFloat(t.totalHours)||0;
    else if (ci && co) { hrs = Math.max(0, (new Date(co)-new Date(ci))/3600000 - ((t.breakMinutes||0)/60)); }
    else if (ci && !co && !manual) { active = true; hrs = Math.max(0, (Date.now()-new Date(ci))/3600000); }
    var day = t.date || t.work_date || (ci ? ((typeof dateStr==='function') ? dateStr(new Date(ci)) : String(ci).slice(0,10)) : '') || String(t.createdAt||t.created_at||'').slice(0,10);
    return { id:t.id, techName: member ? member.name : (t.techName||t.userName||t.user_name||'Unknown'),
      hours: Math.round(hrs*100)/100, kind: manual ? 'manual' : 'clock', entryType: type,
      date: day || '', clockIn: ci, clockOut: co, startTime: t.startTime||t.start_time||'', endTime: t.endTime||t.end_time||'',
      isActive: active, isManual: manual, notes: t.notes||'', _te: true,
      billable: !active && type!=='lunch' };   // a running clock and unpaid lunch never bill
  });
}

function renderWOLaborTab(woId) {
  var manualEntries = (DB.woLabor||[]).filter(function(l){ return l.woId===woId; });
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });

  // ---- Time entries for this WO (clocked AND manual) — r343: shared rule, see _woTimeEntries ----
  var teRows = _woTimeEntries(woId).filter(function(e){ return e.entryType!=='lunch'; }).map(function(e){
    return Object.assign({}, e, {
      woId: woId,
      // clocked sessions keep the 'clocked' column; manual entries go to Manual / Travel like a manual WO entry
      entryType: e.kind==='clock' ? 'clocked' : (e.entryType==='travel' ? 'travel' : 'work'),
      source: e.kind==='clock' ? 'clock' : 'timeentry',
      createdAt: e.clockIn || ''
    });
  });
  var clockedEntries = teRows.filter(function(e){ return e.source==='clock'; });
  var manualTE = teRows.filter(function(e){ return e.source==='timeentry'; });

  // Merge: all entries for the tab
  var entries = manualEntries.concat(manualTE, clockedEntries);

  // ---- SUMMARY: hours by tech ----
  var techMap = {};
  entries.forEach(function(e) {
    var t = e.techName||'Unknown';
    var type = (e.entryType||'work').toLowerCase();
    if (!techMap[t]) techMap[t] = { work:0, travel:0, clocked:0 };
    if (type==='travel') techMap[t].travel += parseFloat(e.hours)||0;
    else if (type==='clocked') techMap[t].clocked += parseFloat(e.hours)||0;
    else techMap[t].work += parseFloat(e.hours)||0;
  });
  var _manualAll   = manualEntries.concat(manualTE);   // r343: manual time-entry lines count as Manual / Travel
  var totalWork    = _manualAll.filter(function(e){return (e.entryType||'work')!=='travel';}).reduce(function(s,e){return s+(parseFloat(e.hours)||0);},0);
  var totalTravel  = _manualAll.filter(function(e){return (e.entryType||'work')==='travel';}).reduce(function(s,e){return s+(parseFloat(e.hours)||0);},0);
  var totalClocked = clockedEntries.reduce(function(s,e){return s+(parseFloat(e.hours)||0);},0);
  var totalAll     = totalWork + totalTravel + totalClocked;

  var html = '<div style="margin-bottom:16px">';

  if (!entries.length) {
    html += '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No labor logged yet. Time from the Time Clock shows here; the office can add a manual entry.</div>';
    html += '<button class="btn btn-outline btn-sm" onclick="addWOLaborEntry()">+ Add Manual Entry</button>';
    return html + '</div>';
  }

  // Summary totals bar
  html +=
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">'+
      '<div style="display:flex;gap:16px;align-items:center">'+
        '<span style="font-weight:700;font-size:14px">Total: '+totalAll.toFixed(1)+' hrs</span>'+
        (totalClocked>0?'<span style="font-size:12px;color:#1565c0;font-weight:600">⏱ '+totalClocked.toFixed(1)+' clocked</span>':'')+
        (totalWork>0?'<span style="font-size:12px;color:#546e7a">✏ '+totalWork.toFixed(1)+' manual</span>':'')+
        (totalTravel>0?'<span style="font-size:12px;color:#f57c00">🚗 '+totalTravel.toFixed(1)+' travel</span>':'')+
      '</div>'+
      '<button class="btn btn-outline btn-sm" onclick="addWOLaborEntry()">+ Add Manual Entry</button>'+
    '</div>'+
    '<table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:13px">'+
      '<thead><tr style="background:#f0f4f8">'+
        '<th style="padding:8px 10px;text-align:left;font-weight:700;color:#546e7a;font-size:11px;text-transform:uppercase">Technician</th>'+
        '<th style="padding:8px 10px;text-align:center;font-weight:700;color:#1565c0;font-size:11px;text-transform:uppercase">⏱ Clocked</th>'+
        '<th style="padding:8px 10px;text-align:center;font-weight:700;color:#546e7a;font-size:11px;text-transform:uppercase">✏ Manual</th>'+
        '<th style="padding:8px 10px;text-align:center;font-weight:700;color:#f57c00;font-size:11px;text-transform:uppercase">🚗 Travel</th>'+
        '<th style="padding:8px 10px;text-align:center;font-weight:700;color:#1565c0;font-size:11px;text-transform:uppercase">Total</th>'+
      '</tr></thead><tbody>';

  Object.keys(techMap).sort().forEach(function(name) {
    var t = techMap[name];
    var tot = (t.work||0) + (t.travel||0) + (t.clocked||0);
    html +=
      '<tr style="border-bottom:1px solid #f0f4f8">'+
        '<td style="padding:9px 10px;font-weight:600">'+escHtml(name)+'</td>'+
        '<td style="padding:9px 10px;text-align:center;color:#1565c0;font-weight:600">'+((t.clocked||0)>0?(t.clocked||0).toFixed(1):'—')+'</td>'+
        '<td style="padding:9px 10px;text-align:center">'+((t.work||0)>0?(t.work||0).toFixed(1):'\u2014')+'</td>'+
        '<td style="padding:9px 10px;text-align:center;color:#f57c00">'+((t.travel||0)>0?(t.travel||0).toFixed(1):'\u2014')+'</td>'+
        '<td style="padding:9px 10px;text-align:center;font-weight:700;color:#1565c0">'+tot.toFixed(1)+'</td>'+
      '</tr>';
  });

  // Totals row
  html +=
      '<tr style="background:#f8f9fa;border-top:2px solid #e0e7ef">'+
        '<td style="padding:9px 10px;font-weight:700">Total</td>'+
        '<td style="padding:9px 10px;text-align:center;font-weight:700;color:#1565c0">'+(totalClocked>0?totalClocked.toFixed(1):'\u2014')+'</td>'+
        '<td style="padding:9px 10px;text-align:center;font-weight:700">'+(totalWork>0?totalWork.toFixed(1):'\u2014')+'</td>'+
        '<td style="padding:9px 10px;text-align:center;font-weight:700;color:#f57c00">'+(totalTravel>0?totalTravel.toFixed(1):'\u2014')+'</td>'+
        '<td style="padding:9px 10px;text-align:center;font-weight:700;color:#1565c0">'+totalAll.toFixed(1)+'</td>'+
      '</tr>'+
    '</tbody></table>';

  // ---- DETAIL LOG — entries already merged (manual + clocked) ----
  var allEntries = entries.slice();

  var byDate = {};
  allEntries.forEach(function(e){
    var d = e.date || (e.clockIn||'').split('T')[0] || (e.createdAt||'').split('T')[0] || 'Unknown';   // r343: manual entries carry their date
    if (!byDate[d]) byDate[d]=[];
    byDate[d].push(e);
  });

  var dateKeys = Object.keys(byDate).sort(); // chronological order
  var isAdmin  = _currentUser && (_currentUser.role==='owner'||_currentUser.role==='back_office'||_currentUser.role==='manager'||_currentUser.role==='lead_tech');
  var myName   = _currentUser ? _currentUser.full_name : '';

  html += '<div style="border-top:2px solid #e0e7ef;padding-top:14px">'+
    '<div style="font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.5px;margin-bottom:12px">Detail Log</div>';

  if (!dateKeys.length) {
    html += '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No detail entries yet.</div>';
  }

  dateKeys.forEach(function(dateKey){
    var dayEntries = byDate[dateKey].sort(function(a,b){ return (a.clockIn||a.startTime||'').localeCompare(b.clockIn||b.startTime||''); });
    var dateLabel  = dateKey==='Unknown' ? 'Unknown Date' : new Date(dateKey+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',year:'numeric'});
    var dayTotal   = dayEntries.reduce(function(s,e){ return s+(parseFloat(e.hours)||0); },0);

    html += '<div style="margin-bottom:14px">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;background:#f0f4f8;padding:7px 12px;border-radius:8px;margin-bottom:6px">'+
        '<span style="font-weight:700;font-size:13px;color:#1565c0">'+escHtml(dateLabel)+'</span>'+
        '<span style="font-size:12px;font-weight:700;color:#546e7a">'+dayTotal.toFixed(1)+' hrs</span>'+
      '</div>';

    dayEntries.forEach(function(e){
      var hrs      = parseFloat(e.hours)||0;
      var type     = (e.entryType||'work').toLowerCase();
      var isClock  = (e.source==='clock'||type==='clocked');
      var isActive = isClock && e.isActive;
      var isTravel = type==='travel';
      var isLunch  = type==='lunch';
      var borderC  = isClock?(isActive?'#1565c0':'#90caf9'):isTravel?'#ff8f00':isLunch?'#9e9e9e':'#1565c0';
      var badgeBg  = isClock?'#e3f2fd':isTravel?'#fff3e0':isLunch?'#f5f5f5':'#e3f2fd';
      var badgeC   = isClock?'#1565c0':isTravel?'#e65100':isLunch?'#546e7a':'#1565c0';
      var typeLabel= isClock?(isActive?'⏱ Active':'⏱ Clocked'):type.charAt(0).toUpperCase()+type.slice(1);
      var timeIn   = e.clockIn  && e.clockIn.includes('T')  ? new Date(e.clockIn).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})  : '';
      var timeOut  = e.clockOut && e.clockOut.includes('T') ? new Date(e.clockOut).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}) : '';
      // r343: a manual entry has start/end clock times (HH:MM), not timestamps
      function _hm(v){ var m=/^(\d{1,2}):(\d{2})/.exec(v||''); if(!m) return ''; var h=+m[1]; return ((h%12)||12)+':'+m[2]+' '+(h<12?'AM':'PM'); }
      if (!timeIn && e.startTime) timeIn = _hm(e.startTime);
      if (!timeOut && e.endTime) timeOut = _hm(e.endTime);
      var canEdit  = isAdmin || e.techName===myName;

      html += '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-left:3px solid '+borderC+';margin-bottom:5px;background:#fff;border-radius:0 8px 8px 0;box-shadow:0 1px 3px rgba(0,0,0,.05)">'+
        '<div style="flex:1">'+
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:3px">'+
            '<span style="font-weight:700;font-size:13px">'+escHtml(e.techName||'Unknown')+'</span>'+
            '<span style="background:'+badgeBg+';color:'+badgeC+';padding:1px 8px;border-radius:8px;font-size:10px;font-weight:700;text-transform:uppercase">'+typeLabel+'</span>'+
            (e.isManual?'<span style="background:#f3e5f5;color:#6a1b9a;padding:1px 6px;border-radius:6px;font-size:9px;font-weight:700">MANUAL</span>':'')+
          '</div>'+
          (timeIn||timeOut?
            '<div style="font-size:11px;color:#546e7a;margin-bottom:3px">'+
              (timeIn?'<span style="background:#f8f9fa;border-radius:4px;padding:1px 5px">In: '+timeIn+'</span> ':'')+
              (timeOut?'<span style="background:#f8f9fa;border-radius:4px;padding:1px 5px">Out: '+timeOut+'</span>':'')+
            '</div>':'')+
          (e.notes?
            '<div style="font-size:12px;color:#37474f;background:#fafafa;border-left:2px solid #e0e7ef;padding:5px 8px;border-radius:0 4px 4px 0;margin-top:3px;line-height:1.4">'+
              escHtml(e.notes)+
            '</div>':'')+ 
        '</div>'+
        '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;min-width:64px">'+
          '<span style="font-weight:700;font-size:14px;color:'+borderC+'">'+hrs.toFixed(1)+' hrs</span>'+
          (e._te
            // r343: a time-entry line is edited/deleted in the time-entry window (permission-checked, audited, really
            // deletes). The ✕ below only knew WO labor lines, so on these it silently did nothing.
            ? ((typeof hasPermission!=='function' || hasPermission('time.correct')) ? '<button class="btn btn-outline btn-sm" style="font-size:10px;padding:2px 8px" onclick="openEditTimeEntry(\''+e.id+'\')">Edit</button>' : '')
            : (canEdit?'<button class="btn btn-danger btn-sm" style="font-size:10px;padding:2px 6px" onclick="deleteWOLabor(\''+e.id+'\')">✕</button>':''))+
        '</div>'+
      '</div>';
    });
    html += '</div>';
  });

  html += '</div></div>';
  return html;
}

function addWOLaborEntry() {
  if (_woChildWriteBlocked(_woCurrentId, 'labor')) return;   // r366
  var woId = _woCurrentId;
  if (!woId) { showToast('Save the work order first','error'); return; }
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });

  // Use the new time entry modal if available
  if (typeof openAddTimeEntry === 'function') {
    // Pre-fill date from WO
    var prefillDate = wo && wo.dateOpened ? wo.dateOpened : getTodayISO();
    openAddTimeEntry('', prefillDate, woId);
    return;
  }

  // r367: the old prompt() fallback is gone — the time entry form is part of the app; if it's missing, say so.
  showToast('The time entry form is not available — refresh the page','error'); return;
  var techName='', hours=0, notes='';
  if (!DB.woLabor) DB.woLabor=[];
  var newLabor = { id:'wol-'+Date.now(), woId:woId, techName:techName.trim(), entryType:'work', hours:hours, notes:notes, clockIn:new Date().toISOString(), createdAt:new Date().toISOString() };
  DB.woLabor.push(newLabor);
  var woRec=(DB.workOrders||[]).find(function(w){return w.id===woId;});
  autoPromoteWOStatus(woId);   // r397: one rule (flags) — the old inline NEW-only copy with a hard-coded status name is gone
  saveDB();
  // Push to Supabase so hours persist across reloads
  if (typeof _sb!=='undefined' && _sb) {
    _sb.from('wo_labor').insert({
      id:newLabor.id, wo_id:woId, tech_name:newLabor.techName,
      entry_type:'work', hours:hours, notes:notes, created_at:newLabor.createdAt
    }).then(function(){});
  }
  switchWOTab('labor');
  setTimeout(function(){var cp=document.getElementById('wo-change-orders-panel');if(cp)cp.innerHTML=renderWOChangeOrders(_woCurrentId);},300);
  showToast('Labor entry added','success');
}

async function deleteWOLabor(id) {
  if (_woChildWriteBlocked(_woCurrentId, 'labor')) return;   // r366
  if (!(await showConfirm('Remove this labor entry?', { title:'Remove labor entry', okLabel:'Remove', danger:true }))) return;   // r367: in-app dialog
  DB.woLabor=(DB.woLabor||[]).filter(function(l){return l.id!==id;});
  // Single-writer delete: tombstone so pushAllToCloud performs the cloud delete exactly
  // once (with the .select('id') RLS-block guard) and the pull filter suppresses the row
  // until confirmed. Previously this did NO cloud delete — a removed labor entry (which
  // feeds invoicing) resurrected on the next full-replace pull.
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.woLabor)DB.deletedIds.woLabor=[];
  if(DB.deletedIds.woLabor.indexOf(id)<0)DB.deletedIds.woLabor.push(id);
  saveDB(); switchWOTab('labor');
  if(_sb&&_currentUser&&typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
}

// ---- r440: CLOCK ONTO THIS JOB (Dawn 12/8: a timer started on a work order "ended up nowhere") ----
// The work order no longer has its own stopwatch. Its button drives the SAME time clock as the Time Clock page
// (field.js: doStartDay → _beginTravel → doArriveOnSite → doLeaveOnSite), so time started here lands in the same
// clock sessions, punches, My Hours, Timesheets and Payroll, survives a page refresh, and follows the same GPS rules.
function _woClockJobName(wo){
  try {
    var j = (typeof _getMyAssignedJobs==='function' ? _getMyAssignedJobs() : []).find(function(x){ return x.id===wo.id; });
    if (j && typeof _fieldJobLabel==='function') return _fieldJobLabel(j) + (j.customer ? ' — ' + j.customer : '');
  } catch(e){}
  var desc = String(wo.workRequested||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,40);
  return (wo.woNumber||'Work order') + (desc ? ' · ' + desc : '') + (wo.customerName ? ' — ' + wo.customerName : '');
}
function _woClockFmt(d){ try { d = (d instanceof Date) ? d : new Date(d); return d.toLocaleTimeString([], { hour:'numeric', minute:'2-digit' }); } catch(e){ return ''; } }
function _woClockRender(){
  var box = document.getElementById('wo-clock-box'); if (!box) return;
  var wo = _woCurrentId && (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  var canClock = (typeof hasPermission!=='function') || hasPermission('time.clock');
  if (!wo || (typeof _isWOLocked==='function' && _isWOLocked(wo)) || !canClock || typeof _clockState==='undefined') { box.innerHTML=''; return; }
  // r441 (Joe + Dawn): ONE place to clock — the Time Clock front screen.
  // r586 (Joe 12/19: "I can't see any use in it"): the "You: not clocked in / on site here since…" status is dropped —
  // it only ever showed the looker's own clock, and a status doesn't belong in the button row. Only the button stays.
  box.innerHTML = '<button class="btn btn-outline btn-sm" onclick="closeModal(\'modal-work-order\');goPage(\'field\')">⏱ Go to Time Clock</button>';
}
async function woClockGo(){
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; }); if (!wo) return;
  if (typeof hasPermission==='function' && !hasPermission('time.clock')) { showToast('You do not have permission to clock in','error'); return; }
  var job = { id: wo.id, name: _woClockJobName(wo) };
  if ((_clockState.status||'out') === 'out') { if (typeof doStartDay==='function') await doStartDay(job); }   // start the day, then travel here
  else if (typeof _beginTravel==='function') await _beginTravel(job.id, job.name);
  setTimeout(_woClockRender, 400);
}
async function woClockArrive(){ if (typeof doArriveOnSite==='function') await doArriveOnSite(); setTimeout(_woClockRender, 400); }
async function woClockLeave(){ if (typeof doLeaveOnSite==='function') await doLeaveOnSite(); setTimeout(_woClockRender, 400); }
window._woClockRender = _woClockRender; window.woClockGo = woClockGo; window.woClockArrive = woClockArrive; window.woClockLeave = woClockLeave;

// ---- TIMERS (r440: no longer on the screen — kept only so an old cached page that still calls them does nothing harmful) ----
async function woStartTimer(type) {
  if (_woChildWriteBlocked(_woCurrentId, 'labor')) return;   // r366
  if (_woTimerInterval) { woStopTimer(); return; }
  if (!_woCurrentId) { await saveWorkOrder(); }
  _woTimerType  = type;
  _woTimerStart = Date.now();
  if (_woCurrentId) autoPromoteWOStatus(_woCurrentId);   // r397: the first minute counts — open at START, not when stopped
  var workBtn=document.getElementById('wo-timer-work-btn');
  var travBtn=document.getElementById('wo-timer-travel-btn');
  if(workBtn) workBtn.textContent = type==='work' ? '⏹ Stop Work Timer' : '▶ Work Timer';
  if(travBtn) travBtn.textContent = type==='travel' ? '⏹ Stop Travel Timer' : '🚗 Travel Timer';
  _woTimerInterval = setInterval(function(){
    var elapsed = Math.floor((Date.now()-_woTimerStart)/1000);
    var h=Math.floor(elapsed/3600), m=Math.floor((elapsed%3600)/60), s=elapsed%60;
    var disp=document.getElementById('wo-timer-display');
    if(disp) disp.textContent=(type==='work'?'⏱ ':'🚗 ')+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
  },1000);
}

function woStopTimer() {
  if (!_woTimerInterval) return;
  clearInterval(_woTimerInterval); _woTimerInterval=null;
  var hours = (Date.now()-_woTimerStart)/3600000;
  var roundedHours = Math.round(hours*4)/4; // round to nearest 15 min
  if(!DB.woLabor) DB.woLabor=[];
  DB.woLabor.push({
    id: 'wol-'+Date.now(),
    woId: _woCurrentId,
    techName: (_currentUser&&_currentUser.full_name)||'Unknown',
    entryType: _woTimerType||'work',
    hours: roundedHours,
    clockIn: new Date(_woTimerStart).toISOString(),
    clockOut: new Date().toISOString(),
    createdAt: new Date().toISOString()
  });
  // Auto-set status to Open
  var wo=(DB.workOrders||[]).find(function(w){return w.id===_woCurrentId;});
  if (wo) autoPromoteWOStatus(wo.id);   // r397: flags-driven (already promoted at timer START; harmless if so)
  var disp=document.getElementById('wo-timer-display'); if(disp) disp.textContent='';
  var workBtn=document.getElementById('wo-timer-work-btn'); if(workBtn) workBtn.textContent='▶ Work Timer';
  var travBtn=document.getElementById('wo-timer-travel-btn'); if(travBtn) travBtn.textContent='🚗 Travel Timer';
  saveDB(); switchWOTab('labor');
  showToast(roundedHours.toFixed(2)+' hrs logged ('+_woTimerType+')','success');
}

// ---- EXPENSES TAB ----
function renderWOExpensesTab(woId) {
  // r24: expenses are financial, gated by "View Rates & Financials" (wo.view_financial). WITH it, the
  // user sees ALL expenses on the WO, the grand total, and the per-diem job-cost rollup. WITHOUT it
  // (field techs by default), they see only the expenses THEY logged — so a tech can still track and
  // attach their own receipts — with no all-in total and no office job-cost rollup. Flip the toggle
  // per role to let a company's techs see everything.
  var canFin = (typeof hasPermission==='function') ? hasPermission('wo.view_financial') : true;
  var myName = (_currentUser&&_currentUser.full_name)||'';
  var entries = (DB.woExpenses||[]).filter(function(e){ return e.woId===woId && (canFin || (e.loggedBy||'')===myName); });
  var total   = entries.reduce(function(s,e){ return s+parseFloat(e.amount||0); },0);
  var settings= DB.woSettings||{};
  var cats    = settings.expenseCats||WO_EXPENSE_CATS;
  var payTypes= settings.expensePayTypes||WO_EXPENSE_PAY_TYPES;

  var html = '<div style="margin-bottom:12px"><strong>'+(canFin?'Total Expenses':'My Expenses')+': $'+total.toFixed(2)+'</strong></div>';
  // Per-diem linked to this WO (internal job cost; fetched async). Office-only (financial access).
  if (canFin) {
    html += '<div id="wo-perdiem-rollup"></div>';
    if (typeof woPerDiemRollup==='function') setTimeout(function(){ woPerDiemRollup(woId, total); }, 0);
  }
  // r417 (Joe 2026-12-06): who may ADD an expense — the office (wo.edit) or someone ASSIGNED to this WO with
  // "Add Own Expenses on Assigned WOs" (wo.expense_own). The database enforces the same rule.
  var _woE = (DB.workOrders||[]).find(function(w){ return w.id===woId; }) || {};
  var _meId = (_currentUser&&_currentUser.id)||'';
  var _onIt = (_woE.assignedTechs||[]).indexOf(myName) >= 0 || (_woE.assignedTechIds||[]).indexOf(_meId) >= 0;
  var canAddExp = (typeof hasPermission!=='function') || hasPermission('wo.edit') || (hasPermission('wo.expense_own') && _onIt);
  var _expFormStart = html.length;
  html += '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:12px">'+
    '<div style="display:grid;grid-template-columns:1fr 1fr 0.7fr 1fr 0.7fr auto;gap:8px;align-items:end">'+
      '<div><label style="font-size:11px;font-weight:700;color:#546e7a;display:block;margin-bottom:3px">Category</label>'+
        '<select id="woe-cat" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
          cats.map(function(c){return '<option>'+escHtml(c)+'</option>';}).join('')+'</select></div>'+
      '<div><label style="font-size:11px;font-weight:700;color:#546e7a;display:block;margin-bottom:3px">Description</label>'+
        '<input id="woe-desc" placeholder="Details..." style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px"></div>'+
      '<div><label style="font-size:11px;font-weight:700;color:#546e7a;display:block;margin-bottom:3px">Amount ($)</label>'+
        '<div style="position:relative">'+
          '<span style="position:absolute;left:8px;top:50%;transform:translateY(-50%);font-size:12px;color:#546e7a;font-weight:700">$</span>'+
          '<input id="woe-amt" type="number" min="0" step="0.01" placeholder="0.00" '+
          'style="width:100%;padding:7px 7px 7px 18px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;font-weight:600;box-sizing:border-box" '+
          'onblur="this.value=parseFloat(this.value||0).toFixed(2)" '+
          'onfocus="if(this.value===\'0.00\')this.value=\'\'">'+
        '</div></div>'+
      '<div><label style="font-size:11px;font-weight:700;color:#546e7a;display:block;margin-bottom:3px">Paid By</label>'+
        '<select id="woe-pay" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
          payTypes.map(function(p){return '<option>'+escHtml(p)+'</option>';}).join('')+'</select></div>'+
      '<div><label style="font-size:11px;font-weight:700;color:#546e7a;display:block;margin-bottom:3px">Date</label>'+
        '<input id="woe-date" type="date" value="'+getTodayISO()+'" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px"></div>'+
      '<div><button class="btn btn-primary btn-sm" id="woe-add-btn" style="margin-top:18px" onclick="addWOExpense()">Add</button></div>'+
    '</div>'+
    '<div style="margin-top:10px;padding:10px;background:#fff;border:1px solid #e0e7ef;border-radius:6px">'+
      '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:6px">📎 Attach Receipt (optional)</div>'+
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'+
        '<label style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;background:#e3f2fd;border:1px solid #90caf9;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600;color:#1565c0">'+
          '📷 Take Photo'+
          '<input type="file" id="woe-receipt-cam" accept="image/*" capture="environment" style="display:none" onchange="woeReceiptSelected(this)">'+
        '</label>'+
        '<label style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;background:#f3e5f5;border:1px solid #ce93d8;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600;color:#6a1b9a">'+
          '📁 Choose File'+
          '<input type="file" id="woe-receipt-file" accept="image/*,application/pdf" style="display:none" onchange="woeReceiptSelected(this)">'+
        '</label>'+
        '<span id="woe-receipt-name" style="font-size:11px;color:#2e7d32;font-style:italic"></span>'+
      '</div>'+
    '</div>'+
  '</div>';
  if (!canAddExp) html = html.slice(0, _expFormStart) + '<div style="font-size:12px;color:#78909c;margin-bottom:10px">Expenses on this work order are added by the office or by the people working it.</div>';

  if (!entries.length) return html+'<div style="color:#90a4ae;font-size:13px">No expenses logged yet.</div>';

  html += entries.map(function(e){
    return '<div style="display:flex;align-items:center;gap:12px;padding:10px;border-bottom:1px solid #f0f4f8">'+
      '<div style="flex:1">'+
        '<div style="font-weight:600;font-size:13px">'+escHtml(e.category||'')+'</div>'+
        '<div style="font-size:11px;color:#546e7a">'+escHtml(e.description||'')+' · '+escHtml(e.paymentType||'')+' · '+escHtml(e.date||'')+' · '+escHtml(e.loggedBy||'')+'</div>'+
        ((e.receiptUrl||e.receiptDocId)?(function(){ var rd=(DB.woDocuments||[]).find(function(d){return d.id===e.receiptDocId;}); var p=(rd&&rd.path)?rd.path:''; return '<a '+(p?'data-sp="'+escHtml(p)+'" ':'')+'href="'+escHtml(e.receiptUrl||'#')+'" target="_blank" rel="noopener" style="font-size:11px;color:#1565c0;font-weight:600">📎 View Receipt</a>'; })():'')+
      '</div>'+
      '<div style="font-weight:700;color:#1565c0;min-width:60px;text-align:right">$'+parseFloat(e.amount||0).toFixed(2)+'</div>'+
      // r416 (Joe: techs add their own expenses on their jobs; only the office edits or deletes them — database enforced)
      ((typeof hasPermission !== 'function' || hasPermission('wo.edit')) ?
        '<button class="btn btn-outline btn-sm" onclick="editWOExpense(\''+e.id+'\')" title="Edit / add receipt">✎</button>'+
        '<button class="btn btn-danger btn-sm" onclick="deleteWOExpense(\''+e.id+'\')" title="Remove">✕</button>' : '')+
    '</div>';
  }).join('');
  return html;
}

function addWOExpense() {
  if (_woChildWriteBlocked(_woCurrentId, 'expenses')) return;   // r366
  var woId=_woCurrentId; if(!woId){showToast('Save the work order first','error');return;}
  var amt=parseFloat((document.getElementById('woe-amt')||{}).value)||0;
  if(!amt){showToast('Enter an amount','error');return;}
  if(!DB.woExpenses) DB.woExpenses=[];
  var _woeEditId = window._woeEditId || '';
  var _editing = _woeEditId && (DB.woExpenses||[]).some(function(x){return x.id===_woeEditId;});
  var expEntry;
  if (_editing) {
    expEntry = (DB.woExpenses||[]).find(function(x){return x.id===_woeEditId;});
    expEntry.category=(document.getElementById('woe-cat')||{}).value||'';
    expEntry.description=(document.getElementById('woe-desc')||{}).value||'';
    expEntry.amount=amt;
    expEntry.paymentType=(document.getElementById('woe-pay')||{}).value||'';
    expEntry.date=(document.getElementById('woe-date')||{}).value||getTodayISO();
  } else {
    expEntry = {
      id:'woe-'+Date.now(), woId:woId,
      category:(document.getElementById('woe-cat')||{}).value||'',
      description:(document.getElementById('woe-desc')||{}).value||'',
      amount:amt,
      paymentType:(document.getElementById('woe-pay')||{}).value||'',
      date:(document.getElementById('woe-date')||{}).value||getTodayISO(),
      loggedBy:(_currentUser&&_currentUser.full_name)||'Unknown',
      createdAt:new Date().toISOString(),
      receiptUrl:null,
      reviewStatus:'pending', reviewNote:'', reviewedBy:'', reviewedAt:'',
      reimbursed:false, reimbursedAt:''
    };
    DB.woExpenses.push(expEntry);
  }
  window._woeEditId='';
  var _woeAddBtn=document.getElementById('woe-add-btn'); if(_woeAddBtn) _woeAddBtn.textContent='Add';
  if (typeof _pushWOExpenseToCloud === 'function') _pushWOExpenseToCloud(expEntry);
  saveDB();
  // Upload receipt if attached
  // Check both camera and file inputs for receipt
  var receiptCam  = document.getElementById('woe-receipt-cam');
  var receiptFile = document.getElementById('woe-receipt-file');
  var receiptF = (receiptCam&&receiptCam.files&&receiptCam.files[0]) ? receiptCam :
                 (receiptFile&&receiptFile.files&&receiptFile.files[0]) ? receiptFile : null;
  if (receiptF && receiptF.files && receiptF.files[0]) {
    uploadWODocument(receiptF.files[0], woId, 'Receipt: '+expEntry.category+' $'+amt.toFixed(2)).then(function(doc){
      if (doc) {
        expEntry.receiptUrl = doc.url;
        expEntry.receiptDocId = doc.id;
        if (typeof _pushWOExpenseToCloud === 'function') _pushWOExpenseToCloud(expEntry);
        saveDB();
        refreshWOQuickStats(woId);
      }
    });
    receiptF.value = '';
    var nameEl = document.getElementById('woe-receipt-name');
    if (nameEl) nameEl.textContent = '';
  }
  switchWOTab('expenses');
  refreshWOQuickStats(woId);
  showToast(_editing?'Expense updated':'Expense added','success');

  // Expense alert — notify office if enabled (new expenses only)
  if (!_editing && DB.settings.notifExpenseEnabled !== false) {
    var isOffice = _currentUser && ['owner','manager','back_office'].includes(_currentUser.role);
    if (!isOffice) {
      // Field tech logged it — notify office
      var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
      var woNum = wo ? (wo.woNumber||'WO') : 'WO';
      var custName = wo ? (wo.customer||'') : '';
      var expMsg = expEntry.loggedBy+' logged $'+amt.toFixed(2)+' ('+expEntry.category+')' + (custName ? ' · '+custName : '');
      // Cloud feed → reaches the office (owner/manager/back_office) on their own devices.
      if (typeof notifyOfficeCloud === 'function') {
        notifyOfficeCloud('expense_logged', '💰 Expense Logged — '+woNum, expMsg, true);
      }
      // Local bell as well (harmless; the tech who logged it sees confirmation).
      if (typeof addNotification === 'function') {
        addNotification('expense_logged', '💰 Expense Logged — '+woNum, expMsg, 'wo');
      }
    }
  }
}

function editWOExpense(id){
  if (_woChildWriteBlocked(_woCurrentId, 'expenses')) return;   // r366
  var e=(DB.woExpenses||[]).find(function(x){return x.id===id;}); if(!e){showToast('Expense not found','error');return;}
  window._woeEditId=id;
  var g=function(f){return document.getElementById(f);};
  if(g('woe-cat'))  g('woe-cat').value=e.category||'';
  if(g('woe-desc')) g('woe-desc').value=e.description||'';
  if(g('woe-amt'))  g('woe-amt').value=parseFloat(e.amount||0).toFixed(2);
  if(g('woe-pay'))  g('woe-pay').value=e.paymentType||'';
  if(g('woe-date')) g('woe-date').value=e.date||getTodayISO();
  var ab=g('woe-add-btn'); if(ab) ab.textContent='Update';
  var nm=g('woe-receipt-name'); if(nm) nm.textContent=(e.receiptUrl||e.receiptDocId)?'receipt attached — choose a file to replace':'no receipt — choose a file to attach';
  if(g('woe-cat')&&g('woe-cat').scrollIntoView){ try{ g('woe-cat').scrollIntoView({block:'center'}); }catch(_){} }
  showToast('Editing expense — update fields or attach a receipt, then click Update','info',4500);
}

async function deleteWOExpense(id) {
  if (_woChildWriteBlocked(_woCurrentId, 'expenses')) return;   // r366
  if (!(await showConfirm('Remove this expense?', { title:'Remove expense', okLabel:'Remove', danger:true }))) return;   // r367: in-app dialog
  DB.woExpenses = (DB.woExpenses||[]).filter(function(e){ return e.id!==id; });
  // Single-writer delete via tombstone (replaces the old unguarded fire-and-forget delete,
  // which removed locally even when the cloud delete silently failed/was RLS-blocked →
  // resurrection on next pull). pushAllToCloud does the guarded cloud delete.
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.woExpenses)DB.deletedIds.woExpenses=[];
  if(DB.deletedIds.woExpenses.indexOf(id)<0)DB.deletedIds.woExpenses.push(id);
  saveDB();
  switchWOTab('expenses');
  refreshWOQuickStats(_woCurrentId);
  if(_sb&&_currentUser&&typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
}

// ---- PARTS TAB ----
function renderWOPartsTab(woId) {
  var parts    = (DB.woParts||[]).filter(function(p){ return p.woId===woId; });
  // Parts office toolset (Add Item, Unit $ edit, Create PO, status dropdown, delete) is gated by the
  // CENTRAL permission wo.parts_manage — NOT a hardcoded role list (which silently omitted 'manager').
  // Grant it per role in Roles & Permissions; field techs without it still get the simple "Request a
  // Part" form below. (Joe's standing rule: every gate is a key in the central matrix.)
  var isOffice = (typeof hasPermission==='function') ? hasPermission('wo.parts_manage') : true;
  // r24: part COSTS are governed by the "View Rates & Financials" toggle (wo.view_financial), separately
  // from isOffice (who can add/status/delete a part). A role without it (field techs by default) sees the
  // parts LIST — names, qty, status — but no Unit $ / Total $ / cost total. Flip the toggle per role to show.
  var canFin = (typeof hasPermission==='function') ? hasPermission('wo.view_financial') : true;

  // Counts by status
  var requested = parts.filter(function(p){ return p.status==='requested'; });
  var ordered   = parts.filter(function(p){ return p.status==='ordered'; });
  var received  = parts.filter(function(p){ return p.status==='received'; });
  var partial   = parts.filter(function(p){ return p.status==='partial'; });

  var html = '<div>';

  // (r196 Phase 3) Per-job materials billing rollup — one place for the office to see what bills to this
  // job: received (billable) at cost → sell (cost×markup), plus what's still on order. Financial-gated.
  if (canFin && parts.length) {
    var _woRec = (DB.workOrders||[]).find(function(w){ return w.id===woId; }) || {};
    var _mk = (typeof _partsMarkupFor==='function') ? _partsMarkupFor(_woRec.customerId) : 0;
    var _billable = parts.filter(function(p){ var s=(p.status||''); return s!=='requested' && s!=='ordered' && s!=='reserved'; });
    var _onOrder  = parts.filter(function(p){ return (p.status||'')==='ordered'; });
    var _sumP = function(arr, sell){ return arr.reduce(function(s,p){ var c=parseFloat(p.unitCost||0), q=parseFloat(p.qty||0); return s + (sell ? q*((typeof _sellUnit==='function')?_sellUnit(c,_mk):Math.round(c*(1+_mk/100)*100)/100) : q*c); },0); };
    var _recCost=_sumP(_billable,false), _recSell=_sumP(_billable,true), _ordCost=_sumP(_onOrder,false);
    var _moneyP = function(n){ return '$'+(Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); };
    html +=
      '<div style="background:#eef6ff;border:1px solid #bbdefb;border-radius:10px;padding:12px 14px;margin-bottom:14px">'+
        '<div style="font-size:11px;font-weight:800;color:#1565c0;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">📊 Materials Billing — this job</div>'+
        '<div style="display:flex;gap:22px;flex-wrap:wrap;align-items:flex-start">'+
          '<div><div style="font-size:10.5px;color:#607d8b;font-weight:700;text-transform:uppercase;letter-spacing:.4px">Received · billable</div>'+
            '<div style="font-size:14px;color:#0d47a1;font-weight:800;margin-top:2px">'+_billable.length+' item'+(_billable.length===1?'':'s')+' · cost '+_moneyP(_recCost)+' &rarr; bills '+_moneyP(_recSell)+'</div></div>'+
          (_onOrder.length?'<div><div style="font-size:10.5px;color:#607d8b;font-weight:700;text-transform:uppercase;letter-spacing:.4px">On order</div>'+
            '<div style="font-size:14px;color:#e65100;font-weight:800;margin-top:2px">'+_onOrder.length+' item'+(_onOrder.length===1?'':'s')+' · '+_moneyP(_ordCost)+' coming</div></div>':'')+
        '</div>'+
        '<div style="font-size:11px;color:#78909c;margin-top:8px">Received materials bill at cost &times; '+_mk+'% markup on this job’s invoice. On-order parts bill once received.</div>'+
      '</div>';
  }

  // (r197) Purchase Orders on this work order — surfaced UP TOP so POs are front-and-center (one click,
  // not hunting through the parts list). Office only; $ totals gated by wo.view_financial.
  if (isOffice) {
    var _woPOs = (DB.purchaseOrders||[]).filter(function(p){ return p.woId===woId; });
    if (_woPOs.length) {
      var _poSC = function(s){ s=(s||'').toLowerCase();
        if(s.indexOf('partial')>=0) return ['#fff3e0','#e65100'];
        if(s.indexOf('received')>=0) return ['#e8f5e9','#2e7d32'];
        if(s.indexOf('sent')>=0) return ['#e3f2fd','#1565c0'];
        if(s.indexOf('approval')>=0) return ['#fff8e1','#f57f17'];
        return ['#eceff1','#546e7a']; };
      var _poMoney = function(n){ return '$'+(Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); };
      html += '<div style="border:1px solid #e0e7ef;border-radius:10px;padding:12px 14px;margin-bottom:14px">'+
        '<div style="font-size:11px;font-weight:800;color:#37474f;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">📦 Purchase Orders ('+_woPOs.length+')</div>'+
        _woPOs.map(function(p){
          var sc=_poSC(p.status);
          var _its=(p.items||[]); var _rcvN=_its.filter(function(li){return parseFloat(li.qtyReceived||0)>=parseFloat(li.qtyOrdered||1) && parseFloat(li.qtyOrdered||0)>0;}).length;
          var _rcv=_its.length?(_rcvN+' of '+_its.length+' lines received'):'';
          return '<div onclick="openPO(\''+escHtml(p.id)+'\')" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid #eef2f6;border-radius:8px;margin-bottom:6px;cursor:pointer;background:#fafbfc" onmouseover="this.style.background=\'#f1f6fb\'" onmouseout="this.style.background=\'#fafbfc\'">'+
            '<div style="min-width:0">'+
              '<div style="font-weight:700;color:#1565c0;font-size:13px">'+escHtml(p.poNumber||'')+' <span style="color:#546e7a;font-weight:400">· '+escHtml(p.vendorName||'')+'</span></div>'+
              (_rcv?'<div style="font-size:11px;color:#90a4ae;margin-top:1px">'+_rcv+'</div>':'')+
            '</div>'+
            '<div style="display:flex;align-items:center;gap:10px;white-space:nowrap">'+
              '<span style="background:'+sc[0]+';color:'+sc[1]+';padding:2px 10px;border-radius:12px;font-size:11px;font-weight:700">'+escHtml(p.status||'Draft')+'</span>'+
              (canFin?'<span style="font-weight:800;color:#2e7d32;font-size:13px">'+_poMoney(p.total)+'</span>':'')+
            '</div>'+
          '</div>';
        }).join('')+
      '</div>';
    }
  }

  // (r143) Field packing-slip capture — any tech with po.attach_field can snap a delivery/pickup
  // packing slip; it attaches to this WO's open PO (pre-filled) and notifies the office through the
  // engine. openPackingSlipCapture lives in purchaseorders.js (global).
  if (typeof hasPermission==='function' && hasPermission('po.attach_field')) {
    var _woPO = (DB.purchaseOrders||[]).find(function(p){ return p.woId===woId && p.status!=='Void' && p.status!=='Closed'; });
    html += '<div style="margin-bottom:12px"><button class="btn btn-outline btn-sm" onclick="openPackingSlipCapture('+(_woPO?("'"+escHtml(_woPO.id)+"'"):"null")+')">📦 Packing Slip / Delivery Photo</button></div>';
  }
  // (r150) Get Quotes — start an RFQ from this WO's parts (office/RFQ managers). createRFQFromWOParts
  // lives in rfq.js (global); it prefills the item list from the WO's parts and links back to the WO.
  if (typeof hasPermission==='function' && hasPermission('rfq.manage')) {
    html += '<div style="margin-bottom:12px"><button class="btn btn-outline btn-sm" onclick="createRFQFromWOParts(\''+escHtml(woId)+'\')">📝 Get Quotes (RFQ) from these parts</button></div>';
  }

  // Add-Item picker (office/lead): from stock / order / non-stock / one-off (Wave 1b)
  if (isOffice) {
    html += '<div style="margin-bottom:12px"><button class="btn btn-primary btn-sm" onclick="openWOAddItem()">+ Add Item &nbsp;<span style="font-weight:400;opacity:.8">from stock · catalog · one-off</span></button></div>';
  }

  // Add part form (office/lead only)
  if (isOffice) {
    html +=
      '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:16px">'+
        '<div style="font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;margin-bottom:8px">Quick request a part (free text)</div>'+
        '<div style="display:grid;grid-template-columns:1fr 64px 96px 1fr auto;gap:8px;align-items:end">'+
          '<div><input id="wop-name" placeholder="Part name / search catalog..." list="wop-catalog-list" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box">'+
          '<datalist id="wop-catalog-list">'+
            (DB.catalog||[]).map(function(c){return '<option value="'+escHtml(c.desc||c.name||'')+'">'+escHtml(c.part||'')+'</option>';}).join('')+
          '</datalist></div>'+
          '<div><input id="wop-qty" type="number" min="1" value="1" placeholder="Qty" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box"></div>'+
          '<div><input id="wop-cost" type="number" min="0" step="0.01" placeholder="Unit $" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box"></div>'+
          '<div><input id="wop-notes" placeholder="Notes / part #..." style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box"></div>'+
          '<div><button class="btn btn-primary btn-sm" onclick="addWOPart()">+ Request</button></div>'+
        '</div>'+
      '</div>';
  } else if (typeof hasPermission === 'function' && !hasPermission('wo.parts_manage')) {
    // r416 (Joe 2026-12-06: "our guys don't manage parts"): no parts writes without wo.parts_manage — the database refuses
    // them. Say how to ask instead of offering a form that can't save.
    html += '<div style="background:#fff8e1;border:1px solid #ffe082;border-radius:8px;padding:10px 12px;margin-bottom:16px;font-size:12.5px;color:#6d4c00">'+
      '🔩 Need a part? Set the status to <b>Part(s) Needed</b> and add a comment saying what you need — the office orders it.</div>';
  } else {
    // Field tech — simple request form
    html +=
      '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:16px">'+
        '<div style="font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;margin-bottom:8px">Request a Part</div>'+
        '<div style="display:grid;grid-template-columns:1fr 80px auto;gap:8px;align-items:end">'+
          '<div><input id="wop-name" placeholder="Part name..." style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box"></div>'+
          '<div><input id="wop-qty" type="number" min="1" value="1" style="width:100%;padding:7px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box"></div>'+
          '<div><button class="btn btn-primary btn-sm" onclick="addWOPart()">Request</button></div>'+
        '</div>'+
      '</div>';
  }

  if (!parts.length) {
    return html + '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No parts on this work order yet.</div></div>';
  }

  // Parts cost total (qty × unit cost across all parts on this WO) — financial, gated by wo.view_financial.
  var _partsTotal = parts.reduce(function(s,p){ return s + (Number(p.unitCost)||0)*(Number(p.qty)||0); }, 0);
  if (canFin) html +=
    '<div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-bottom:12px">'+
      '<span style="font-size:12px;color:#546e7a;text-transform:uppercase;font-weight:700">Parts Total</span>'+
      '<span style="font-size:16px;font-weight:800;color:#2e7d32">$'+_partsTotal.toFixed(2)+'</span>'+
    '</div>';

  // Create PO button — show whenever ANY part still needs ordering (not just status 'requested'),
  // since the review dialog now lets you pick used/reserved parts too. Was gated on requested.length,
  // which hid the button entirely on a WO whose orderable parts were all marked 'used'.
  var _poCandidates = parts.filter(function(p){ return p.status!=='ordered' && p.status!=='received'; });
  if (isOffice && _poCandidates.length) {
    html +=
      '<div style="margin-bottom:12px">'+
        '<button class="btn btn-outline btn-sm" onclick="createPOFromWOParts(\''+woId+'\')">📦 Create PO ('+_poCandidates.length+' part'+(_poCandidates.length!==1?'s':'')+' need ordering)</button>'+
      '</div>';
  }

  function renderGroup(label, icon, groupParts, color, bgColor) {
    if (!groupParts.length) return '';
    var out = '<div style="margin-bottom:16px">'+
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">'+
        '<span style="font-size:15px">'+icon+'</span>'+
        '<span style="font-weight:700;font-size:13px;color:'+color+'">'+label+'</span>'+
        '<span style="background:'+bgColor+';color:'+color+';padding:1px 8px;border-radius:10px;font-size:11px;font-weight:700">'+groupParts.length+'</span>'+
      '</div>';

    out += '<table style="width:100%;border-collapse:collapse;font-size:13px">'+
      '<thead><tr style="background:#f8f9fa">'+
        '<th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Part</th>'+
        '<th style="padding:7px 10px;text-align:center;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Qty</th>'+
        (canFin ? '<th style="padding:7px 10px;text-align:right;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Unit $</th>'+
        '<th style="padding:7px 10px;text-align:right;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Total $</th>' : '')+
        '<th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">'+
          (label.includes('Received') ? 'Received By / Date' : 'Requested By')+
        '</th>'+
        (isOffice?'<th style="padding:7px 10px;text-align:center;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Status</th>':'')+
        (isOffice?'<th style="padding:7px 10px;width:32px"></th>':'')+
      '</tr></thead><tbody>';

    groupParts.forEach(function(p) {
      var receivedInfo = '';
      if (p.status==='received'||p.status==='partial') {
        receivedInfo = (p.receivedBy||p.requestedBy||'') + (p.receivedDate ? ' · '+p.receivedDate : '');
      } else {
        receivedInfo = p.requestedBy||'';
      }
      out += '<tr style="border-bottom:1px solid #f0f4f8">'+
        '<td style="padding:9px 10px">'+
          '<div style="font-weight:600">'+escHtml(p.name||'')+'</div>'+
          (p.partNum?'<div style="font-size:11px;color:#90a4ae">'+escHtml(p.partNum)+'</div>':'')+
          (p.notes?'<div style="font-size:11px;color:#546e7a;font-style:italic">'+escHtml(p.notes)+'</div>':'')+
          (function(){ var _pi=_woPartPOInfo(p); return _pi ? '<div style="font-size:11px;margin-top:2px"><a onclick="if(event&&event.stopPropagation)event.stopPropagation();openPO(\''+escHtml(_pi.poId)+'\')" style="color:#1565c0;cursor:pointer;font-weight:700">📦 '+escHtml(_pi.poNumber)+'</a></div>' : ''; })()+
        '</td>'+
        '<td style="padding:9px 10px;text-align:center;font-weight:700">'+
          (isOffice
            ? '<input type="number" min="0" step="1" value="'+(p.qty!=null?p.qty:1)+'" onchange="updateWOPartQty(\''+p.id+'\',this.value)" style="width:56px;padding:4px 6px;border:1px solid #e0e7ef;border-radius:4px;font-size:12px;text-align:center;font-weight:700">'
            : escHtml(String(p.qty||1)))+
        '</td>'+
        (canFin ? '<td style="padding:9px 10px;text-align:right">'+
          (isOffice
            ? '<input type="number" min="0" step="0.01" value="'+(p.unitCost!=null?p.unitCost:0)+'" onchange="updateWOPartCost(\''+p.id+'\',this.value)" style="width:74px;padding:4px 6px;border:1px solid #e0e7ef;border-radius:4px;font-size:12px;text-align:right">'
            : '<span style="font-size:12px;color:#546e7a">$'+(Number(p.unitCost)||0).toFixed(2)+'</span>')+
        '</td>'+
        '<td style="padding:9px 10px;text-align:right;font-weight:700">$'+(((Number(p.unitCost)||0)*(Number(p.qty)||0))).toFixed(2)+'</td>' : '')+
        '<td style="padding:9px 10px;font-size:12px;color:#546e7a">'+escHtml(receivedInfo)+'</td>'+
        (isOffice?
          '<td style="padding:9px 10px;text-align:center">'+
            '<select onchange="updateWOPartStatus(\''+p.id+'\',this.value)" style="padding:4px 6px;border:1px solid #e0e7ef;border-radius:4px;font-size:11px">'+
              // (fix hl) include the part's own status so e.g. 'used'/'reserved' parts don't fall back
              // to showing the first option ("Requested"), which misreported their real state.
              (function(){ var _st=['requested','ordered','received','partial']; if(p.status && _st.indexOf(p.status)<0) _st.push(p.status); return _st; })().map(function(s){
                return '<option value="'+s+'"'+(p.status===s?' selected':'')+'>'+s.charAt(0).toUpperCase()+s.slice(1)+'</option>';
              }).join('')+
            '</select>'+
          '</td>':'')+
        (isOffice?'<td style="padding:9px 10px;text-align:center"><button class="btn btn-danger btn-sm" onclick="deleteWOPart(\''+p.id+'\')">✕</button></td>':'')+
      '</tr>';
    });

    out += '</tbody></table></div>';
    return out;
  }

  html += renderGroup('Requested — Needs Ordering', '🔴', requested, '#c62828', '#ffebee');
  html += renderGroup('Ordered — In Transit',       '⏳', ordered,   '#1565c0', '#e3f2fd');
  html += renderGroup('Partially Received',          '🔶', partial,   '#e65100', '#fff3e0');
  html += renderGroup('Received — On Hand',          '✅', received,  '#2e7d32', '#e8f5e9');
  // Wave 2c: reserved/committed stock — held for this job, not yet consumed.
  var reserved = parts.filter(function(p){ return p.status==='reserved'; });
  html += renderReservedGroup(reserved, isOffice);
  // Wave 1b: items issued from stock / non-stock / one-off land as status 'used' and now have a home.
  var used = parts.filter(function(p){ return p.status==='used'; });
  html += renderGroup('Used / On This Job',           '🔧', used,     '#00695c', '#e0f2f1');

  return html + '</div>';
}

function addWOPart() {
  if (_woChildWriteBlocked(_woCurrentId, 'parts')) return;   // r366
  var woId=_woCurrentId; if(!woId){showToast('Save the work order first','error');return;}
  var name=(document.getElementById('wop-name')||{}).value||'';
  if(!name.trim()){showToast('Enter a part name','error');return;}
  if(!DB.woParts) DB.woParts=[];
  var _newPart={ id:'wop-'+Date.now(), woId:woId, name:name.trim(), qty:parseFloat((document.getElementById('wop-qty')||{}).value)||1, unitCost:parseFloat((document.getElementById('wop-cost')||{}).value)||0, notes:(document.getElementById('wop-notes')||{}).value||'', status:'requested', requestedBy:(_currentUser&&_currentUser.full_name)||'Unknown', createdAt:new Date().toISOString() };
  DB.woParts.push(_newPart);
  if (typeof _pushWOPartToCloud === 'function') _pushWOPartToCloud(_newPart);
  // Auto-update WO status to Part(s) Needed (only from an early open state)
  var wo=(DB.workOrders||[]).find(function(w){return w.id===woId;});
  if(wo){var _lc=String(wo.status||'').toLowerCase(); if(_lc==='new'||_lc==='open'||_lc.indexOf('in progress')>=0||_lc.indexOf('in-progress')>=0){setWOStatus(wo,'Open -- Part(s) Needed',{noPush:true});var sel=document.getElementById('wo-status');if(sel)sel.value=wo.status;}}
  saveDB(); switchWOTab('parts');
  showToast('Part requested','success');
}

function updateWOPartStatus(id,status) {
  var part=(DB.woParts||[]).find(function(p){return p.id===id;});
  if(part){part.status=status; if(typeof _pushWOPartToCloud==='function') _pushWOPartToCloud(part); saveDB(); switchWOTab('parts');}
}

function updateWOPartCost(id,val) {
  var part=(DB.woParts||[]).find(function(p){return p.id===id;});
  if(part){
    part.unitCost=parseFloat(val)||0;
    if(typeof _pushWOPartToCloud==='function') _pushWOPartToCloud(part);
    saveDB(); switchWOTab('parts');
    if(typeof refreshWOQuickStats==='function') refreshWOQuickStats(_woCurrentId);
  }
}
// (feat hl) editable part quantity inline — mirrors updateWOPartCost; re-renders so the row's
// Total $ and the Parts Total recompute.
function updateWOPartQty(id,val) {
  var part=(DB.woParts||[]).find(function(p){return p.id===id;});
  if(part){
    var q=parseFloat(val); part.qty=(isNaN(q)||q<0)?0:q;
    if(typeof _pushWOPartToCloud==='function') _pushWOPartToCloud(part);
    saveDB(); switchWOTab('parts');
    if(typeof refreshWOQuickStats==='function') refreshWOQuickStats(_woCurrentId);
  }
}

async function deleteWOPart(id) {
  if (_woChildWriteBlocked(_woCurrentId, 'parts')) return;   // r366
  if (!(await showConfirm('Remove this part request?', { title:'Remove part request', okLabel:'Remove', danger:true }))) return;   // r367: in-app dialog
  DB.woParts=(DB.woParts||[]).filter(function(p){return p.id!==id;});
  // SC-3b: single-writer delete. Record a tombstone so the cloud delete is performed
  // exactly once by pushAllToCloud (with the RLS-silent-block .select('id') guard) and
  // the pull filter keeps suppressing the row until that delete is confirmed. Without
  // this, the part would resurrect on the next full-replace pull from wo_parts.
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.woParts)DB.deletedIds.woParts=[];
  if(DB.deletedIds.woParts.indexOf(id)<0)DB.deletedIds.woParts.push(id);
  saveDB(); switchWOTab('parts');
  if(_sb&&_currentUser&&typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
}

// ---- Wave 2c: reserved/committed stock group + actions ----
function renderReservedGroup(groupParts, isOffice) {
  if (!groupParts.length) return '';
  var color='#6a1b9a', bg='#f3e5f5';
  var out = '<div style="margin-bottom:16px">'+
    '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'+
      '<span style="font-size:15px">◷</span>'+
      '<span style="font-weight:700;font-size:13px;color:'+color+'">Reserved — Committed to this job</span>'+
      '<span style="background:'+bg+';color:'+color+';padding:1px 8px;border-radius:10px;font-size:11px;font-weight:700">'+groupParts.length+'</span>'+
    '</div>'+
    '<div style="font-size:11px;color:#90a4ae;margin-bottom:6px">Held in stock (not consumed yet) — lowers Available but stays on hand. Mark <strong>Use</strong> when installed (decrements stock), or <strong>Release</strong> to free it.</div>'+
    '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="background:#f8f9fa">'+
      '<th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Part</th>'+
      '<th style="padding:7px 10px;text-align:center;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Qty</th>'+
      '<th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">From</th>'+
      '<th style="padding:7px 10px;text-align:right;font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase">Unit $</th>'+
      (isOffice?'<th style="padding:7px 10px;width:170px"></th>':'')+
    '</tr></thead><tbody>';
  groupParts.forEach(function(p){
    var locName = (typeof getLocationName==='function') ? getLocationName(p.fromLocation||'loc-shop') : (p.fromLocation||'');
    out += '<tr style="border-bottom:1px solid #f0f4f8">'+
      '<td style="padding:9px 10px"><div style="font-weight:600">'+escHtml(p.name||'')+'</div>'+(p.partNum?'<div style="font-size:11px;color:#90a4ae">'+escHtml(p.partNum)+'</div>':'')+'</td>'+
      '<td style="padding:9px 10px;text-align:center;font-weight:700">'+escHtml(String(p.qty||1))+'</td>'+
      '<td style="padding:9px 10px;font-size:12px;color:#546e7a">'+escHtml(locName)+'</td>'+
      '<td style="padding:9px 10px;text-align:right">$'+(Number(p.unitCost)||0).toFixed(2)+'</td>'+
      (isOffice?'<td style="padding:9px 10px;text-align:center;white-space:nowrap">'+
        '<button class="btn btn-primary btn-sm" onclick="useReservedPart(\''+p.id+'\')" title="Consume from stock now">✓ Use</button> '+
        '<button class="btn btn-ghost btn-sm" onclick="releaseReservedPart(\''+p.id+'\')" title="Free the reservation">✕ Release</button>'+
      '</td>':'')+
    '</tr>';
  });
  out += '</tbody></table></div>';
  return out;
}

function useReservedPart(id) {
  if (_woChildWriteBlocked(_woCurrentId, 'parts')) return;   // r366
  var p=(DB.woParts||[]).find(function(x){return x.id===id;});
  if(!p || p.status!=='reserved') return;
  // Consume the reserved stock now: decrement on-hand at the reserved location, flip to used.
  if(p.itemId && typeof adjustItemQty==='function') adjustItemQty(p.itemId, p.fromLocation||'loc-shop', -(parseFloat(p.qty)||0));
  p.status='used';
  if(typeof _pushWOPartToCloud==='function') _pushWOPartToCloud(p);
  saveDB(); switchWOTab('parts');
  if(typeof showToast==='function') showToast((parseFloat(p.qty)||0)+' × '+p.name+' used — stock decremented','success');
}

async function releaseReservedPart(id) {
  if (_woChildWriteBlocked(_woCurrentId, 'parts')) return;   // r366
  var p=(DB.woParts||[]).find(function(x){return x.id===id;});
  if(!p) return;
  if (!(await showConfirm('Release this reservation? The stock stays on hand and becomes available again.', { title:'Release reservation', okLabel:'Release' }))) return;   // r367
  DB.woParts=(DB.woParts||[]).filter(function(x){return x.id!==id;});
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.woParts)DB.deletedIds.woParts=[];
  if(DB.deletedIds.woParts.indexOf(id)<0)DB.deletedIds.woParts.push(id);
  saveDB(); switchWOTab('parts');
  if(typeof showToast==='function') showToast('Reservation released','success');
  if(_sb&&_currentUser&&typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
}

// ---- CHECKLIST TAB ----
function renderWOChecklistTab(woId) {
  var items=(DB.woChecklist||[]).filter(function(c){return c.woId===woId;});
  var done=items.filter(function(c){return c.completed;}).length;
  var html='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">'+
    '<div style="font-weight:700">'+done+' / '+items.length+' complete</div>'+
    '<div style="display:flex;gap:8px"><input id="wocl-new" placeholder="Add checklist item..." style="padding:7px 10px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;width:220px">'+
    '<button class="btn btn-outline btn-sm" onclick="addWOChecklistItem()">+ Add</button></div></div>';
  if(!items.length) return html+'<div style="color:#90a4ae;font-size:13px">No checklist items yet.</div>';
  html+=items.map(function(c){
    return '<div style="display:flex;align-items:center;gap:10px;padding:10px;border-bottom:1px solid #f0f4f8">'+
      '<input type="checkbox" '+(c.completed?'checked':'')+' onchange="toggleWOChecklistItem(\''+c.id+'\',this.checked)" style="width:16px;height:16px;cursor:pointer">'+
      '<span style="flex:1;font-size:13px;'+(c.completed?'text-decoration:line-through;color:#90a4ae;':'')+'">'+escHtml(c.item||'')+'</span>'+
      (c.completed&&c.completedBy?'<span style="font-size:10px;color:#90a4ae">'+escHtml(c.completedBy)+'</span>':'')+
      '<button class="btn btn-danger btn-sm" onclick="deleteWOChecklistItem(\''+c.id+'\')">✕</button>'+
    '</div>';
  }).join('');
  return html;
}

function addWOChecklistItem() {
  if (_woChildWriteBlocked(_woCurrentId, 'the checklist')) return;   // r366
  var woId=_woCurrentId; if(!woId){showToast('Save the work order first','error');return;}
  var item=(document.getElementById('wocl-new')||{}).value||'';
  if(!item.trim()){showToast('Enter item text','error');return;}
  if(!DB.woChecklist) DB.woChecklist=[];
  var newCl = {id:'wocl-'+Date.now(),woId:woId,item:item.trim(),completed:false,createdAt:new Date().toISOString()};
  DB.woChecklist.push(newCl);
  saveDB();
  if (typeof _pushWOChecklistToCloud==='function') _pushWOChecklistToCloud(newCl);
  switchWOTab('checklist');
}

function toggleWOChecklistItem(id,checked) {
  if (_woChildWriteBlocked(_woCurrentId, 'the checklist')) { try{ renderWOChecklistTab && switchWOTab(_woTab); }catch(e){} return; }   // r366
  var item=(DB.woChecklist||[]).find(function(c){return c.id===id;});
  if(item){
    item.completed=checked;item.completedBy=checked?((_currentUser&&_currentUser.full_name)||'Unknown'):null;item.completedAt=checked?new Date().toISOString():null;
    if(typeof _pushWOChecklistToCloud==='function') _pushWOChecklistToCloud(item);
  }
  saveDB(); switchWOTab('checklist');
}

function deleteWOChecklistItem(id) {
  if (_woChildWriteBlocked(_woCurrentId, 'the checklist')) return;   // r366
  DB.woChecklist=(DB.woChecklist||[]).filter(function(c){return c.id!==id;});
  // Single-writer delete via tombstone (replaces the old unguarded fire-and-forget delete).
  // pushAllToCloud performs the guarded cloud delete; the pull filter suppresses the row
  // until it's confirmed gone, so a blocked/offline delete can't resurrect it.
  if(!DB.deletedIds)DB.deletedIds={};
  if(!DB.deletedIds.woChecklist)DB.deletedIds.woChecklist=[];
  if(DB.deletedIds.woChecklist.indexOf(id)<0)DB.deletedIds.woChecklist.push(id);
  saveDB();
  switchWOTab('checklist');
  if(_sb&&_currentUser&&typeof pushAllToCloud==='function') setTimeout(pushAllToCloud,300);
}

// Wave 1c: per-unit sell price = cost + markup% (rounded to cents).
function _sellUnit(cost, pct) {
  return Math.round((parseFloat(cost || 0) * (1 + (parseFloat(pct || 0) / 100))) * 100) / 100;
}
// Resolve the parts markup % for a customer: customer override -> global default -> 0.
function _partsMarkupFor(customerId) {
  var c = (DB.customers || []).find(function(x){ return x.id === customerId; });
  if (c && c.partsMarkupPct != null && c.partsMarkupPct !== '') { var v = parseFloat(c.partsMarkupPct); if (!isNaN(v)) return v; }
  if (DB.settings && DB.settings.partsMarkupPct != null && DB.settings.partsMarkupPct !== '') { var g = parseFloat(DB.settings.partsMarkupPct); if (!isNaN(g)) return g; }
  return 0;
}

// r653: what a catalog item SELLS for on an invoice (counter sale, invoice editor) — the same rule work-order parts bill
// by: the MSRP when the item is priced by MSRP, otherwise cost + the parts markup (customer → Settings → 0).
// (The catalog's mc/cost is OUR cost — the invoice editor used to put it in as the price.)
function catalogSellUnit(item, customerId){
  if (!item) return 0;
  if (item.priceMode === 'msrp' && item.msrp != null && !isNaN(parseFloat(item.msrp))) return Math.round(parseFloat(item.msrp)*100)/100;
  var cost = parseFloat(item.cost != null ? item.cost : item.mc) || 0;
  return _sellUnit(cost, _partsMarkupFor(customerId));
}

// ---- CREATE INVOICE FROM WO ----
// r649: Requested by — the picks are the customer's contacts (the same list the Contact box uses); any typed name is fine.
function woReqByFill(){
  var dl=document.getElementById('wo-requested-by-list'); if(!dl) return;
  var ctEl=document.getElementById('wo-contact-name');
  var list=(ctEl && ctEl._woContacts) || [];
  if (!list.length) { var cid=(document.getElementById('wo-customer-id')||{}).value||''; list=cid ? (DB.contacts||[]).filter(function(c){ return c && !c.deleted && c.customerId===cid; }) : []; }
  var seen={};
  dl.innerHTML=list.map(function(c){ var n=String(c.name||[c.firstName,c.lastName].filter(Boolean).join(' ')||'').trim(); if(!n||seen[n.toLowerCase()]) return ''; seen[n.toLowerCase()]=1; return '<option value="'+escHtml(n)+'">'; }).join('');
}
// r649: the day the work was finished = the last day labor was logged on it (time entries or manual labor); else the WO's closed date.
function _woCompletedDate(wo){
  if (!wo) return '';
  var days=[];
  try { (typeof _woTimeEntries==='function' ? _woTimeEntries(wo.id) : []).forEach(function(e){ if(e && e.date && (parseFloat(e.hours)||0) > 0) days.push(String(e.date).slice(0,10)); }); } catch(e){}   // r650: a 0-hour entry isn't work
  (DB.woLabor||[]).forEach(function(l){ if(l && l.woId===wo.id && (l.date||l.workDate) && (parseFloat(l.hours)||0) > 0) days.push(String(l.date||l.workDate).slice(0,10)); });
  days=days.filter(function(d){ return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort();
  return days.length ? days[days.length-1] : (wo.dateClosed ? String(wo.dateClosed).slice(0,10) : '');
}
// r649: the job site as one line for the invoice's Job site box ("street, city, ST zip").
function _woSiteLine(wo){
  if (!wo) return '';
  var cityLine=[wo.siteCity, [wo.siteState, wo.siteZip].filter(Boolean).join(' ')].filter(function(x){ return String(x||'').trim(); }).join(', ');
  return [wo.siteAddr, cityLine].filter(function(x){ return String(x||'').trim(); }).join(', ');
}
// r648: the tax rate a work order's invoice charges — the shared rule in core.js (docTaxRate).
function _woInvTaxRate(wo){
  var _c=(DB.customers||[]).find(function(c){ return c.id===wo.customerId; })||null;
  return (typeof docTaxRate==='function') ? docTaxRate(_c, [wo.taxRate]) : (parseFloat(wo.taxRate)||0);
}

async function createWOInvoice() {
  var woId=_woCurrentId; if(!woId) return;
  var wo=(DB.workOrders||[]).find(function(w){return w.id===woId;}); if(!wo) return;
  // #8 / r343 (Dawn 2026-12-04): if this WO already has a live invoice, the ONLY choices are "open it" or "cancel".
  // Before r343 a browser confirm() asked "Open that invoice instead of creating another?" and CANCEL fell through
  // and created ANOTHER invoice — prod WO-904526 got INV-13014, INV-13015 (voided) and INV-13016 that way.
  // Also catches a live invoice that points at this WO even if wo.invoiceId was lost (not void / cancelled).
  var _liveInv = (DB.invoices||[]).find(function(i){ return i && !i.deleted && i.woId===woId && !/^(void|cancel)/i.test(i.status||''); });
  var _exId = _liveInv ? _liveInv.id : wo.invoiceId;
  if (_liveInv || wo.invoiceId) {
    var _exNum = (_liveInv && _liveInv.num) || wo.invoiceNum || '';
    var _goEx = (typeof showConfirm==='function')
      ? await showConfirm('This work order already has invoice '+_exNum+'.\n\nOpen that invoice to make changes? (A second invoice is not created — void the first one if you really need a new one.)',
          { title:'Invoice already exists', okLabel:'Open '+(_exNum||'the invoice'), cancelLabel:'Cancel — back to the work order' })
      : false;
    if (!_goEx) return;   // Cancel = nothing created, stay on the work order
    closeModal('modal-work-order'); goPage('invoices');
    var _ex=(DB.invoices||[]).find(function(i){return i.id===_exId;});
    if (_ex && typeof reprintInvoice==='function') reprintInvoice(_ex.id);
    else if (typeof fetchInvoiceById==='function') fetchInvoiceById(_exId).then(function(f){ if(f&&typeof reprintInvoice==='function') reprintInvoice(_exId); });
    return;
  }
  if (typeof ensureWOExpensesLoaded === 'function') { try { await ensureWOExpensesLoaded(woId); } catch(e){} }
  var labor=(DB.woLabor||[]).filter(function(l){return l.woId===woId;});
  var expenses=(DB.woExpenses||[]).filter(function(e){return e.woId===woId;});
  var parts=(DB.woParts||[]).filter(function(p){return p.woId===woId;});
  // Clocked time-clock hours (field techs) — mirror the WO "Labor" tab so the invoice equals what Joe sees there.
  // Without this the invoice missed all clocked time and totaled $0 when techs clocked instead of adding manual entries.
  // Prefer stored totalHours; fall back to clockIn/clockOut minus breaks for completed sessions.
  // A still-active session (no clock-out) is skipped — we don't invoice a running clock.
  // r343: clocked AND manual time entries, via the same rule the Labor tab shows (running clocks + lunch excluded).
  var clockedHrs=_woTimeEntries(woId).filter(function(e){ return e.billable; }).reduce(function(s,e){ return s+(e.hours||0); },0);
  var rate=parseFloat(wo.laborRate)||125;
  var manualHrs=labor.reduce(function(s,l){return s+parseFloat(l.hours||0);},0);
  var actualHrs=manualHrs+clockedHrs;
  // r314: bill the ROUNDED hours per Settings → Pricing Defaults → Billable labor rounding (off = exact).
  var totalHrs=(typeof _billableLaborHours==='function') ? _billableLaborHours(actualHrs) : actualHrs;
  var _r2w=function(n){ return Math.round((Number(n)||0)*100)/100; };
  var laborAmt=_r2w(totalHrs*rate);

  var expAmt=_r2w(expenses.reduce(function(s,e){return s+parseFloat(e.amount||0);},0));
  // Wave 1c: parts now bill. Issued/received parts (not still 'requested'/'ordered') bill at
  // cost + markup; markup = customer override else global default else 0.
  var _mkPct = _partsMarkupFor(wo.customerId);
  // Wave 2c: reserved parts are committed but not yet consumed — don't bill them until Used.
  var billableParts = parts.filter(function(p){ var s=(p.status||''); return s!=='requested' && s!=='ordered' && s!=='reserved'; });
  var partsCost = billableParts.reduce(function(s,p){ return s + (parseFloat(p.qty||0)*parseFloat(p.unitCost||0)); },0);
  var partsAmt  = _r2w(billableParts.reduce(function(s,p){ return s + (parseFloat(p.qty||0)*_sellUnit(p.unitCost,_mkPct)); },0));
  var subtotal=_r2w(laborAmt+expAmt+partsAmt);
  // r343 (Dawn 2026-12-04): "hit Create Invoice, then 'ah I forgot something' and Cancel — it still creates it".
  // Creating writes the invoice to the cloud AND marks the WO Invoiced (which locks it), so confirm FIRST, while
  // Cancel can still mean "nothing happened, back to the work order". The $0 case keeps its own stronger warning.
  if (subtotal > 0) {
    var _sumTax = _r2w(subtotal*(_woInvTaxRate(wo)/100));   // r648
    var _okCreate = (typeof showConfirm === 'function')
      ? await showConfirm('Create a draft invoice for this work order?\n\n'+
          'Labor: '+totalHrs.toFixed(2)+' hrs × $'+rate+'/hr = $'+laborAmt.toFixed(2)+'\n'+
          (expAmt>0 ? 'Expenses: $'+expAmt.toFixed(2)+'\n' : '')+
          (partsAmt>0 ? 'Parts: $'+partsAmt.toFixed(2)+'\n' : '')+
          'Total: $'+_r2w(subtotal+_sumTax).toFixed(2)+(_sumTax>0?' (incl. $'+_sumTax.toFixed(2)+' tax)':'')+'\n\n'+
          'The work order stays open until the invoice is printed or emailed; then it reads "Invoice Sent" and locks. Time, parts or notes added after this draft are not on it, so add them first if you can.',   // r540
          { title:'Create invoice?', okLabel:'Create Draft Invoice', cancelLabel:'Cancel — back to the work order' })
      : true;
    if (!_okCreate) return;
  }
  if (subtotal <= 0) {
    var partsNote = parts.length ? ' There are '+parts.length+' part(s) listed (requested/ordered parts do not bill until received/used).' : '';
    var _ok0 = (typeof showConfirm === 'function')
      ? await showConfirm('No labor hours or expenses are logged on this work order yet, so this invoice will total $0.00.'+partsNote+'\n\nCreate the $0 draft anyway?', { title:'Create a $0 invoice?', okLabel:'Create $0 Draft', cancelLabel:'Cancel' })
      : confirm('No labor hours or expenses are logged on this work order yet, so this invoice will total $0.00.'+partsNote+'\n\nCreate the $0 draft anyway?');
    if (!_ok0) return;
  }
  var taxRate=_woInvTaxRate(wo);   // r648: one tax rule (exempt → WO → customer → company) — was the WO box only, so blank = 0%
  var taxAmt=_r2w(subtotal*(taxRate/100));   // r314: snap to the cent (was storing e.g. 222.98799999999997)
  var total=_r2w(subtotal+taxAmt);
  // r314: bill-to comes from the CUSTOMER record (address + billing email) — previously only the name was set,
  // so WO invoices had no address and the emailed PDF fell back to the typed send-to address.
  // r436: the WO's own Bill To ("Bill this job to someone else") wins; else the customer's (one rule: _woBillTo).
  var _bt=(typeof _woBillTo==='function') ? _woBillTo(wo) : ((typeof _custBillTo==='function') ? _custBillTo((DB.customers||[]).find(function(c){return c.id===wo.customerId;})) : {});
  // Find or link job
  var job=(DB.jobs||[]).find(function(j){return j.customerId===wo.customerId;});
  if(!DB.invoices) DB.invoices=[];
  var _invFloor = _maxNum(DB.invoices, function(i){ return i.num; }, /INV-(?:MSC-)?(\d+)/);
  var _invN = await allocNumber('invoice', _invFloor);
  var inv={
    id:'inv-'+Date.now(),
    num:'INV-'+_invN,
    status:'draft',
    date:getTodayISO(),
    // r344: terms from the customer (same rule as invoices from quotes) → a real due date, never 'Net 30' + blank
    terms:(function(){ var c=(DB.customers||[]).find(function(x){return x.id===wo.customerId;}); return (c&&c.defaultTerms)||'Net 30'; })(),   // fallback = what the editor/print always showed
    due:'',
    jobId:job?job.id:null,
    woId:woId,
    // r410 (rule 67): carry the source quote + letterhead — without these the editor fell back to TCSS for a DCC quote's invoice.
    quoteId:wo.quoteId||null,
    brand:(typeof _resolveInvoiceBrand==='function') ? _resolveInvoiceBrand({ quoteId:wo.quoteId||'', woId:woId }) : (wo.brand||null),
    woNum:wo.woNumber||'',   // r343: printed on the invoice (Dawn: 'we don't know what WO it was')
    job:{ name:(typeof _invClean==='function'?_invClean(wo.description||''):(wo.description||'')), customer:wo.customerName||'', address:_woSiteLine(wo) },   // r649: + the job site (Dawn: 'no job site')
    po:wo.refNum||'',                       // r649: the WO's PO / Reference # (was never carried — Customer PO printed blank)
    requestedBy:wo.requestedBy||'',         // r649: who asked for the work
    completedDate:_woCompletedDate(wo),     // r649: last labor day, else the WO's closed date
    billEmail:(_bt.fromWO && _bt.email) || (function(){ var c=(DB.customers||[]).find(function(x){return x.id===wo.customerId;}); return c?(c.invoicingEmail||c.email||''):''; })(),   // r436: the job's billing email when set
    billName:(_bt.fromBillTo&&_bt.name)||wo.customerName||_bt.name||'',   // r430: the account's Bill To name when set
    billAddr:_bt.addr||'', billCity:_bt.city||'', billState:_bt.state||'', billZip:_bt.zip||'',
    customerId:wo.customerId||null,
    laborActualHrs:Math.round(actualHrs*100)/100,   // r314: internal only — the customer sees billed hours
    laborBilledHrs:totalHrs,
    total:total,
    subtotal:subtotal,
    laborAmt:laborAmt,
    expAmt:expAmt,
    partsAmt:partsAmt,
    partsCost:partsCost,
    partsMarkupPct:_mkPct,
    taxAmt:taxAmt,
    taxRate:taxRate,
    // r314: notes print on the invoice → show BILLED hours only (actual time is kept in laborActualHrs).
    // r515 (Dawn 12/17): no "Labor: … @ $…/hr" line on the customer's invoice — hours + rate are in the line items.
    // r521 (Dawn 12/17): no "Parts: …" list in the notes — it printed every part under Work Performed even when the
    // invoice bills materials as one line. The parts stay on the work order and as invoice lines.
    notes:(expAmt>0?'Expenses: $'+expAmt.toFixed(2)+'\n':'')+
          ((typeof htmlToPlain==='function') ? htmlToPlain(wo.workPerformed||'') : (wo.workPerformed||'')),   // r344: no '&nbsp;' in notes
    items:[]
  };
  // Add labor as invoice item
  if(totalHrs>0) inv.items.push({_id:'woi-l',desc:'Labor ('+totalHrs.toFixed(2)+' hrs)',cat:'Labor',qty:totalHrs,unit:'hr',mc:rate,lh:0});
  // Add expenses as items
  expenses.forEach(function(e){ inv.items.push({_id:'woi-e-'+e.id,desc:escHtml(e.category||'Expense')+(e.description?' — '+e.description:''),cat:'Expense',qty:1,unit:'EA',mc:e.amount,lh:0}); });
  // Wave 1c: add billable parts as line items priced cost + markup. Each carries cost + _part so the
  // invoice editor's gated "Parts markup %" control can re-price them later.
  billableParts.forEach(function(p){
    var sell=_sellUnit(p.unitCost,_mkPct);
    inv.items.push({ _id:'woi-p-'+p.id, desc:(p.name||'Part')+(p.partNum?' ('+p.partNum+')':''), cat:'Material',
      qty:parseFloat(p.qty||1), unit:p.unit||'ea', unitPrice:sell, mc:sell, cost:parseFloat(p.unitCost||0), _part:true });
  });
  // r521 (Joe 12/17: "ask as part of when you create it"): 2+ material lines → one "Materials" line or itemized?
  // Closing the question (Esc / ×) keeps them itemized — the switch in the invoice can change it later either way.
  if (billableParts.length >= 2 && typeof _invCombineMaterials === 'function' && typeof showConfirm === 'function') {
    var _oneLine = await showConfirm('This work order has '+billableParts.length+' parts.\n\nShow the materials on the invoice as one "Materials" line ($'+partsAmt.toFixed(2)+'), or list each part?\n\nYou can switch this later in the invoice.',
      { title:'Materials on the invoice', okLabel:'One "Materials" line', cancelLabel:'List each part' });
    if (_oneLine) inv.items = _invCombineMaterials(inv.items);
  }
  if (typeof invDueFromTerms==='function') inv.due = invDueFromTerms(inv.date, inv.terms);   // r344
  DB.invoices.push(inv);
  // Mark the WO Invoiced + link the invoice. Persist with an AWAITED targeted cloud write so a
  // concurrent pull can't clobber the status back to NEW (the old un-awaited push lost it).
  // r539 (Story 6): making the DRAFT no longer marks the job "Invoice Sent (By E-MAIL)" — nothing went out yet, and the
  // closed status hid a not-yet-worked job from its techs. The status moves when the invoice is printed or emailed.
  wo.invoiceId=inv.id;
  wo.invoiceNum=inv.num;
  if (typeof _pushInvoiceToCloud === 'function') { try { await _pushInvoiceToCloud(inv); } catch(e){} }
  if (typeof _sb!=='undefined' && _sb) {
    try { await _sb.from('work_orders').update({ status:wo.status, invoice_id:inv.id, updated_at:new Date().toISOString() }).eq('id', wo.id); } catch(e){}
  }
  if (typeof _pushWOToCloud === 'function') { try { _pushWOToCloud(wo); } catch(e){} }
  saveDB(); renderWorkOrders();
  closeModal('modal-work-order');
  goPage('invoices');
  // #9/#7: open the editable invoice so tax + item selection happen before Save & Print.
  if (typeof reprintInvoice === 'function') { try { reprintInvoice(inv.id); } catch(e){} }
  showToast('Draft invoice '+inv.num+' created — check it, then "Save draft" to keep working or "Print & mark sent" when it goes out','success',7000);   // r650: the buttons\' own words
}

// ---- SETTINGS ----
function renderWOSettingsPage() {
  var settings=DB.woSettings||{};
  var types=settings.serviceTypes||WO_SERVICE_TYPES;
  var cats=settings.expenseCats||WO_EXPENSE_CATS;
  var statuses=settings.statuses||WO_STATUSES;
  var lrEl=document.getElementById('wo-default-labor'); if(lrEl)lrEl.value=settings.defaultLaborRate||125;
  var txEl=document.getElementById('wo-default-tax');   if(txEl)txEl.value=settings.defaultTaxRate||0;
  var typesEl=document.getElementById('wo-svc-types-list');
  if(typesEl) typesEl.innerHTML=types.map(function(t,i){return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #f0f4f8"><span style="font-size:13px">'+escHtml(t)+'</span><button class="btn btn-danger btn-sm" onclick="removeWOServiceType('+i+')">✕</button></div>';}).join('');
  var catsEl=document.getElementById('wo-exp-cats-list');
  if(catsEl) catsEl.innerHTML=cats.map(function(c,i){return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid #f0f4f8"><span style="font-size:13px">'+escHtml(c)+'</span><button class="btn btn-danger btn-sm" onclick="removeWOExpenseCat('+i+')">✕</button></div>';}).join('');
  var statusEl=document.getElementById('wo-status-list');
  if(statusEl) statusEl.innerHTML=statuses.map(function(s){var id=s.id||s; return '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #f0f4f8"><div style="width:12px;height:12px;border-radius:3px;background:'+(s.color||'#e0e0e0')+'"></div><span style="font-size:12px">'+escHtml(id)+'</span></div>';}).join('');
}

function addWOServiceType() {
  var val=(document.getElementById('wo-new-svc-type')||{}).value||'';
  if(!val.trim())return;
  if(!DB.woSettings)DB.woSettings={};
  if(!DB.woSettings.serviceTypes)DB.woSettings.serviceTypes=WO_SERVICE_TYPES.slice();
  DB.woSettings.serviceTypes.push(val.trim());
  document.getElementById('wo-new-svc-type').value='';
  saveDB(); renderWOSettingsPage();
}

function removeWOServiceType(idx) {
  if(!DB.woSettings||!DB.woSettings.serviceTypes)return;
  DB.woSettings.serviceTypes.splice(idx,1);
  saveDB(); renderWOSettingsPage();
}

function addWOExpenseCat() {
  var val=(document.getElementById('wo-new-exp-cat')||{}).value||'';
  if(!val.trim())return;
  if(!DB.woSettings)DB.woSettings={};
  if(!DB.woSettings.expenseCats)DB.woSettings.expenseCats=WO_EXPENSE_CATS.slice();
  DB.woSettings.expenseCats.push(val.trim());
  document.getElementById('wo-new-exp-cat').value='';
  saveDB(); renderWOSettingsPage();
}

function removeWOExpenseCat(idx) {
  if(!DB.woSettings||!DB.woSettings.expenseCats)return;
  DB.woSettings.expenseCats.splice(idx,1);
  saveDB(); renderWOSettingsPage();
}

function saveWOSettings() {
  if(!DB.woSettings)DB.woSettings={};
  DB.woSettings.defaultLaborRate=parseFloat((document.getElementById('wo-default-labor')||{}).value)||125;
  DB.woSettings.defaultTaxRate  =parseFloat((document.getElementById('wo-default-tax')||{}).value)||0;
  saveDB();
  showToast('Work Order settings saved ✓','success');
}

// ---- SUPABASE PUSH ----
// r530 (Story 3 re-run): quick status changes sent three saves at once and the database applied them in the reverse
// order — the screen said Part(s) Needed, the database Waiting on Customer. Saves of the SAME work order now go one at a
// time; any that pile up while one is in flight collapse into ONE more save of the latest copy, so the database always
// ends on what the person last chose.
var _woPushQ = {};
function _pushWOToCloud(wo) {
  if (!wo || wo.id == null) return Promise.resolve(null);
  var k = String(wo.id), q = _woPushQ[k] || (_woPushQ[k] = { running: null, again: false, latest: null, waiters: [] });
  q.latest = wo;
  if (q.running) { q.again = true; return new Promise(function(res){ q.waiters.push(res); }); }
  var run = function(){
    var cur = q.latest; q.again = false;
    q.running = _pushWOToCloudNow(cur).then(function(r){
      if (q.again) return run();
      q.running = null; var w = q.waiters.splice(0); w.forEach(function(f){ f(r); }); delete _woPushQ[k];
      try { if (typeof geoAutoLocateWO==='function') geoAutoLocateWO(cur); } catch(e){}   // r554: a job with an address and no point is located on its own
      return r;
    }, function(e){
      q.running = null; var w = q.waiters.splice(0); w.forEach(function(f){ f(e); }); delete _woPushQ[k]; return e;
    });
    return q.running;
  };
  return run();
}
async function _pushWOToCloudNow(wo) {
  if(!_sb||!_currentUser) return null;
  try {
    if (typeof coStamp === 'function') coStamp('wo', wo);   // r373: a brand-new WO belongs to the installing company
    // r558: the local copy carries the same "changed at" stamp the cloud row gets. Before, a status change (e.g. Print →
    // Invoice Sent) left wo.updatedAt at its old value, so a download that had left BEFORE this push and landed AFTER it
    // replaced the job with its older cloud copy (last-write-wins saw "equal"), and the next sweep sent that old copy back
    // (WO-996849, staging 12/18 06:25:50 Invoice Sent → 06:26:12 Scheduled, no save in between).
    var _woStamp = new Date().toISOString();
    wo.updatedAt = _woStamp;
    var _woPayload = {
      id:            wo.id,
      wo_number:     wo.woNumber,
      customer_id:   wo.customerId||null,
      customer_name: wo.customerName||null,
      vehicle_id:    wo.vehicleId||null,
      contact_id:    wo.contactId||null,
      description:   wo.description||null,
      work_performed:wo.workPerformed||null,
      status:        wo.status||'New',
      service_type:  wo.serviceType||null,
      priority:      wo.priority||'Normal',
      service_rep:   wo.serviceRep||null,
      reference_num: wo.refNum||null,
      site_address:  wo.siteAddr||null,
      site_id:       wo.siteId||null,   // r341
      // GPS step 1: the job's location — omit-on-absent (a copy without these keys can't wipe them)
      ...(('siteLat' in wo) ? { site_lat: (wo.siteLat==null||wo.siteLat==='') ? null : Number(wo.siteLat),
                                site_lng: (wo.siteLng==null||wo.siteLng==='') ? null : Number(wo.siteLng) } : {}),
      ...(('siteRadiusFt' in wo) ? { site_radius_ft: (wo.siteRadiusFt==null||wo.siteRadiusFt==='') ? null : parseInt(wo.siteRadiusFt,10) } : {}),
      ...(('siteGeofence' in wo) ? { site_geofence: wo.siteGeofence || null } : {}),
      ...(('siteGeoSource' in wo) ? { site_geo_source: wo.siteGeoSource || null } : {}),
      ...(('siteGeoAt' in wo) ? { site_geo_at: wo.siteGeoAt || null } : {}),
      ...(('billTo' in wo) ? { bill_to: (wo.billTo && (wo.billTo.street||wo.billTo.city||wo.billTo.zip)) ? wo.billTo : null } : {}),   // r436: omit-on-absent — an old cached copy can't wipe it
      ...(wo.leadId ? { lead_id: wo.leadId } : {}),   // r384: the lead this WO was made from — omit-on-absent
      site_city:     wo.siteCity||null,
      site_state:    wo.siteState||null,
      site_zip:      wo.siteZip||null,
      labor_rate:    wo.laborRate||null,
      tax_rate:      (wo.taxRate!=null && wo.taxRate!=='' && !isNaN(Number(wo.taxRate))) ? Number(wo.taxRate) : null,   // r722: 0 stays 0 (was saved as blank)
      date_requested:   wo.dateRequested||null,
      ...(('requestedBy' in wo) ? { requested_by: wo.requestedBy || null } : {}),   // r649: omit-on-absent — an old copy can't wipe it
      scheduled_date:   wo.scheduledDate||null,
      scheduled_time:   wo.scheduledTime||null,
      ...(('scheduledDuration' in wo) ? { scheduled_duration: (wo.scheduledDuration!=null && wo.scheduledDuration!=='') ? wo.scheduledDuration : null } : {}),  /* stale client lacking the field must not null the duration */
      wt_project_id:    wo.wtProjectId||null,
      // SC-3a: job_id / quote_id columns exist on work_orders but were never written,
      // so a WO's link back to its originating job or quote was lost on every cloud
      // round-trip. Persist both (null when the WO isn't tied to one).
      ...(('jobId' in wo) ? { job_id: wo.jobId||null } : {}),       // r490: omit-on-absent — a copy without the key can't cut the link
      ...(('quoteId' in wo) ? { quote_id: wo.quoteId||null } : {}),
      date_followup: wo.dateFollowup||null,
      date_opened:   wo.dateOpened||null,
      date_closed:   wo.dateClosed||null,
      // r447: internal_notes is no longer sent — notes live in wo_notes (a stale copy can't refill the old column)
      ...(('invoiceId' in wo) ? { invoice_id: wo.invoiceId||null } : {}),   // r490: omit-on-absent
      assigned_techs:wo.assignedTechs||[],
      assigned_tech_ids:_woTechIds(wo.assignedTechs),
      created_by:    wo.createdBy||_currentUser.id,
      created_by_name:wo.createdByName||null,
      updated_at:     _woStamp,
      parent_wo_id:   wo.parentWoId||null,
      is_change_order:wo.isChangeOrder||false,
      change_order_reason: wo.changeOrderReason||null,
      brand:          wo.brand||null,   // r214: DCC/TCSS the invoice inherits (new work_orders.brand column)
      ...(wo.ownerCo ? { owner_co: wo.ownerCo } : {}),   // r373: owning (installing) company — omit-on-absent
    };
    var { error } = await _sb.from('work_orders').upsert(_woPayload);
    // r69: a WO whose created_by points at someone who never logged in (not in auth.users) fails the
    // created_by FK (23503) on EVERY sync and silently strands the row — the WO never reaches the cloud
    // or other devices. The display name lives separately (created_by_name), so retry once with the
    // current (always-valid) user as created_by: the row syncs and the name is preserved. Fires ONLY on
    // the actual FK rejection, so good rows are untouched and no valid cloud value is clobbered (the
    // failing rows aren't in the cloud to begin with — verified 0 orphans).
    if (error && error.code === '23503' && /created_by/.test(error.message||'')) {
      _woPayload.created_by = _currentUser.id;
      var _woR2 = await _sb.from('work_orders').upsert(_woPayload);
      error = _woR2.error;
      // r70: CONVERGE. On a successful retry, pin the valid id onto the LOCAL wo too, so the changed-only
      // snapshot below records the pushed state and the WO never re-attempts the bad created_by. The
      // original creator stays visible via created_by_name.
      if (!error) { try { wo.createdBy = _currentUser.id; if (typeof saveDB==='function') saveDB(); } catch(e){} }
    }
    if(error){ console.warn('[WO Push]',error.message); return error; }
    // r37: mark this WO clean in the changed-only snapshot ONLY on a real persisted write. If the
    // version gate suppressed the write (benign no-op result, error===null), do NOT mark it — the
    // edit isn't in the cloud and must stay dirty so it re-pushes after the stale tab reloads.
    try { if (typeof _writesBlocked!=='function' || !_writesBlocked()) { if (typeof _officeMarkSynced==='function') _officeMarkSynced('work_orders', wo); } } catch(e){}
    // r558: a download that landed while this push was in flight may have swapped in an OLDER copy of this job. The
    // version just saved is the newest one: put it back, so the list shows it and nothing re-sends the old copy.
    try {
      var _woList = DB.workOrders || [], _woAt = _woList.findIndex(function(x){ return x && String(x.id) === String(wo.id); });
      if (_woAt >= 0 && _woList[_woAt] !== wo && _tsMs(_woList[_woAt].updatedAt) < _tsMs(_woStamp)) { _woList[_woAt] = wo; if (typeof saveDB === 'function') saveDB(); }
    } catch(_wr){}
    // r565: this device's own save is not "changed on another device" — the open window takes the new stamp (since r558 a save
    // moves updatedAt, and the next download told the person their own save came from another device)
    try { if (typeof _woCurrentId !== 'undefined' && _woCurrentId === wo.id && typeof _woRecStamp === 'function') window._woOpenedStamp = _woRecStamp(wo); } catch(_os){}
    return null;
  } catch(e) { console.warn('[WO Push]',e.message); return e; }
}

// ---- HOT NOTES on customer edit ----
// Hooked into the customer modal save
function getCustomerHotNotes() {
  return {
    tech:   (document.getElementById('m-c-hotnote-tech')||{}).value||'',
    office: (document.getElementById('m-c-hotnote-office')||{}).value||''
  };
}

// (feat hl) Create-PO REVIEW DIALOG — the old one-click flow dumped you on a blank-vendor PO with
// only status==='requested' parts and $0 prices. Now a dialog opens over the WO: pick the vendor,
// see every part that still needs ordering (requested/used/reserved/etc.) as a checklist with
// editable qty + unit cost, uncheck any you don't want on THIS PO (so one WO can split across two
// vendors), then it builds the PO already filled in and linked to the WO. On save the chosen parts
// flip to "Ordered" and get stamped with the PO number (see savePO) so the WO reflects reality.
function _woPOStatusBadge(st) {
  var map = {
    requested:['Requested','#c62828','#ffebee'],
    used:     ['Used',     '#00695c','#e0f2f1'],
    reserved: ['Reserved', '#6a1b9a','#f3e5f5'],
    partial:  ['Partial',  '#e65100','#fff3e0'],
    ordered:  ['Ordered',  '#1565c0','#e3f2fd'],
    received: ['Received', '#2e7d32','#e8f5e9']
  };
  var m = map[st] || [st||'—','#546e7a','#eceff1'];
  return '<span style="background:'+m[2]+';color:'+m[1]+';padding:1px 7px;border-radius:9px;font-size:10px;font-weight:700;white-space:nowrap">'+escHtml(m[0])+'</span>';
}

// (feat hl r134) Which PO is this WO part on? Derived from the loaded PO list via the persisted
// po_line_items.wo_part_id link (see _mapPORow), so "ordered on PO-xxxx" survives reload without
// denormalizing onto the part row. Returns null if the part isn't on any loaded PO.
function _woPartPOInfo(part){
  if(!part||!part.id) return null;
  var pos=DB.purchaseOrders||[];
  for(var i=0;i<pos.length;i++){
    var po=pos[i]; if(!po||!po.items) continue;
    for(var j=0;j<po.items.length;j++){
      if(po.items[j] && po.items[j]._woPartId===part.id) return {poId:po.id, poNumber:po.poNumber};
    }
  }
  return null;
}

function createPOFromWOParts(woId) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;
  if (typeof openNewPO !== 'function') { showToast('Purchase Orders module not loaded','error'); return; }
  // Candidates = every part on the WO that isn't already ordered/received (those don't need a new PO).
  var candidates = (DB.woParts||[]).filter(function(p){
    return p.woId===woId && p.status!=='ordered' && p.status!=='received';
  });
  if (!candidates.length) { showToast('No parts on this work order still need ordering','info'); return; }

  var vendors = (DB.vendors||[]).filter(function(v){ return v.active!==false; });
  var modalId = 'modal-wo-po-review';
  var existing = document.getElementById(modalId); if (existing) existing.remove();

  var rowsHtml = candidates.map(function(p){
    var checked = (p.status==='requested') ? ' checked' : '';
    var cost = (p.unitCost!=null?p.unitCost:0);
    var qty  = (p.qty!=null?p.qty:1);
    return '<tr data-pid="'+escHtml(p.id)+'" style="border-bottom:1px solid #f0f4f8">'+
      '<td style="padding:8px 6px;text-align:center"><input type="checkbox" class="wopo-chk" onchange="_woPOReviewRecalc()"'+checked+' style="width:18px;height:18px;accent-color:#2e7d32"></td>'+
      '<td style="padding:8px 6px">'+
        '<div style="font-weight:600;font-size:13px">'+escHtml(p.name||'')+'</div>'+
        (p.partNum?'<div style="font-size:11px;color:#90a4ae">'+escHtml(p.partNum)+'</div>':'')+
      '</td>'+
      '<td style="padding:8px 6px;text-align:center">'+_woPOStatusBadge(p.status)+'</td>'+
      '<td style="padding:8px 6px;text-align:center"><input type="number" class="wopo-qty" min="0" step="1" value="'+qty+'" oninput="_woPOReviewRecalc()" style="width:56px;padding:4px 6px;border:1px solid #e0e7ef;border-radius:4px;font-size:12px;text-align:center"></td>'+
      '<td style="padding:8px 6px;text-align:right"><input type="number" class="wopo-cost" min="0" step="0.01" value="'+Number(cost).toFixed(2)+'" oninput="_woPOReviewRecalc()" style="width:84px;padding:4px 6px;border:1px solid #e0e7ef;border-radius:4px;font-size:12px;text-align:right"></td>'+
    '</tr>';
  }).join('');

  var vendorHtml = vendors.length
    ? '<select id="wopo-vendor" style="width:100%;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px">'+
        '<option value="">— Select Vendor —</option>'+
        vendors.map(function(v){ return '<option value="'+escHtml(v.id)+'">'+escHtml(v.name||'')+'</option>'; }).join('')+
      '</select>'
    : '<div style="font-size:12px;color:#c62828;padding:6px 0">No vendors yet — you can still create the PO and pick a vendor on the next screen.</div>';

  var div = document.createElement('div');
  div.className='modal-overlay'; div.id=modalId; div.style.display='flex';
  div.innerHTML =
    '<div class="modal-box" style="max-width:640px">'+
      '<div class="modal-head"><h3>📦 Create PO — '+escHtml(wo.woNumber||'Work Order')+'</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        '<div style="margin-bottom:12px"><label style="font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;display:block;margin-bottom:4px">Vendor</label>'+vendorHtml+'</div>'+
        '<div style="font-size:11px;font-weight:700;color:#546e7a;text-transform:uppercase;margin-bottom:6px">Parts to order — check the ones for THIS PO</div>'+
        '<table style="width:100%;border-collapse:collapse">'+
          '<thead><tr style="background:#f8f9fa">'+
            '<th style="padding:7px 6px;width:34px"></th>'+
            '<th style="padding:7px 6px;text-align:left;font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase">Part</th>'+
            '<th style="padding:7px 6px;text-align:center;font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase">On WO</th>'+
            '<th style="padding:7px 6px;text-align:center;font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase">Qty</th>'+
            '<th style="padding:7px 6px;text-align:right;font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase">Unit $</th>'+
          '</tr></thead><tbody>'+rowsHtml+'</tbody>'+
        '</table>'+
        '<div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:12px;padding-top:10px;border-top:2px solid #eceff1">'+
          '<span style="font-size:12px;color:#546e7a;text-transform:uppercase;font-weight:700">PO Total (<span id="wopo-count">0</span> parts)</span>'+
          '<span id="wopo-total" style="font-size:16px;font-weight:800;color:#2e7d32">$0.00</span>'+
        '</div>'+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\''+modalId+'\').remove()">Cancel</button>'+
        '<button class="btn btn-primary" onclick="_submitWOPOReview(\''+escHtml(woId)+'\',\''+modalId+'\')">Create Purchase Order →</button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(div);
  _woPOReviewRecalc();
}

// Live PO total + count as the office ticks parts / edits qty & cost in the review dialog.
function _woPOReviewRecalc() {
  var rows = document.querySelectorAll('#modal-wo-po-review tbody tr');
  var total = 0, count = 0;
  rows.forEach(function(tr){
    var chk = tr.querySelector('.wopo-chk');
    if (!chk || !chk.checked) return;
    count++;
    var q = parseFloat((tr.querySelector('.wopo-qty')||{}).value)||0;
    var c = parseFloat((tr.querySelector('.wopo-cost')||{}).value)||0;
    total += q*c;
  });
  var cEl=document.getElementById('wopo-count'); if(cEl) cEl.textContent=count;
  var tEl=document.getElementById('wopo-total'); if(tEl) tEl.textContent='$'+total.toFixed(2);
}

function _submitWOPOReview(woId, modalId) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;
  var vendorId = ((document.getElementById('wopo-vendor')||{}).value)||'';
  var rows = document.querySelectorAll('#'+modalId+' tbody tr');
  var selected = [];
  rows.forEach(function(tr){
    var chk = tr.querySelector('.wopo-chk');
    if (!chk || !chk.checked) return;
    var pid = tr.getAttribute('data-pid');
    var part = (DB.woParts||[]).find(function(p){ return p.id===pid; });
    if (!part) return;
    var qty  = parseFloat((tr.querySelector('.wopo-qty')||{}).value)||0;
    var cost = parseFloat((tr.querySelector('.wopo-cost')||{}).value)||0;
    selected.push({ part:part, qty:qty, cost:cost });
  });
  if (!selected.length) { showToast('Check at least one part to put on the PO','error'); return; }

  openNewPO();
  // Vendor
  if (vendorId) {
    var vSel=document.getElementById('po-vendor');
    if (vSel) { vSel.value=vendorId; if (typeof onPOVendorChange==='function') onPOVendorChange(vendorId); }
  }
  // Job link — prefer a real job tied to the WO, else the WO-as-job entry.
  var jobSel=document.getElementById('po-job');
  var realJob=(DB.jobs||[]).find(function(j){ return j.woId===woId || j.id===wo.jobId; });
  if (jobSel) {
    var linkId = realJob ? realJob.id : woId;
    jobSel.value = linkId;
    if (typeof onPOJobChange==='function') onPOJobChange(linkId);
  }
  // Ensure the WO link is set LAST (onPOJobChange may have cleared it when no job matched).
  var woHid=document.getElementById('po-wo-id-hidden'); if (woHid) woHid.value=woId;
  if (typeof _applyPOBrandGate==='function') _applyPOBrandGate();   // r374: company + letterhead follow this WO (link set above)
  var chainEl=document.getElementById('po-source-chain');
  if (chainEl) chainEl.innerHTML = '📎 From WO: '+escHtml(wo.woNumber||'');

  // Line items — carry _woPartId so savePO can flip these parts to "Ordered" + stamp the PO number.
  _poItems = selected.map(function(s,i){
    return { _eid:i, desc:s.part.name||'', partNum:s.part.partNum||s.part.partNumber||'',
             qtyOrdered:s.qty, qtyReceived:0, unitCost:s.cost, notes:s.part.notes||'',
             _woPartId:s.part.id };
  });
  renderPOItems();
  refreshPOTotals();

  var m=document.getElementById(modalId); if(m) m.remove();
  closeModal('modal-work-order');
  goPage('purchaseorders');
  showToast('Review the PO and hit Save — parts flip to "Ordered" once it’s saved','info',4500);
}

function openNewWOForCustomer(customerId, customerName, opts) {   // r384: opts {leadId, contactId, site, description} from Leads
  // Close customer panel + navigate to Work Orders FIRST, so the route change can't close the
  // just-opened modal (the old order opened the modal then navigated, leaving the WO list).
  if (typeof closeCustomerProfile === 'function') closeCustomerProfile();
  if (typeof goPage === 'function') goPage('workorders');
  setTimeout(function(){
    openNewWorkOrder();
    var nameEl = document.getElementById('wo-customer-name');
    var idEl   = document.getElementById('wo-customer-id');
    if (nameEl) nameEl.value = customerName;
    if (idEl)   idEl.value   = customerId;
    _populateWOContacts(customerId, null);
    _woShowCompany(_woCompanyFor({ customerId:customerId }), 'Follows the customer. Fixed once saved.', false);   // r522 (rate set just below)
    var cust = (DB.customers||[]).find(function(c){ return c.id===customerId; });
    if (cust) {
      var settings = DB.woSettings||{};
      var lr = document.getElementById('wo-labor-rate');
      if (lr) lr.value = (typeof companyLaborRate==='function')?companyLaborRate(_woBrand(),'Standard'):(settings.defaultLaborRate||125);  // r234
      var addrEl  = document.getElementById('wo-site-addr');
      var cityEl  = document.getElementById('wo-site-city');
      var stEl    = document.getElementById('wo-site-state');
      var zipEl   = document.getElementById('wo-site-zip');
      if (addrEl) addrEl.value = cust.street||cust.address||'';
      if (cityEl) cityEl.value = cust.city||'';
      if (stEl)   stEl.value   = cust.state||'';
      if (zipEl)  zipEl.value  = cust.zip||'';
    }
    if (typeof _checkHotNotes==='function') _checkHotNotes(customerId, 'new', true);
    if (opts) {   // r384: a work order started from a lead
      if (opts.contactId) _populateWOContacts(customerId, opts.contactId);
      if (opts.site) {
        [['wo-site-addr', opts.site.street], ['wo-site-city', opts.site.city], ['wo-site-state', opts.site.state], ['wo-site-zip', opts.site.zip]]
          .forEach(function(x){ var e=document.getElementById(x[0]); if (e) e.value = x[1]||''; });
      }
      if (opts.description) {
        var _dh = (typeof escHtml==='function') ? escHtml(opts.description) : String(opts.description);
        if (typeof woRtfLoad==='function') woRtfLoad('wo-description', _dh, true); else { var _de=document.getElementById('wo-description'); if (_de) _de.innerHTML=_dh; }
      }
      window._newWOLeadId = opts.leadId || null;   // links on SAVE (saveWorkOrder) — closing without saving leaves the lead alone
      if (opts.leadId && typeof showToast==='function') showToast('Work order started from the lead — it links to the lead when you save it.','info',4500);
    }
  }, 140);
}

// ============================================================
// ASSIGNED TECHS SYSTEM
// ============================================================

// ---- PERMISSION HELPER ----

function _isTechAssignedToWO(techName, wo) {
  if (!wo || !techName) return false;
  var techs = wo.assignedTechs || [];
  if (!techs.length) return false;
  var name = techName.toLowerCase().trim();
  return techs.some(function(t) {
    // Handle both plain strings and objects {name:'...', id:'...'}
    var tName = (typeof t === 'string' ? t : (t.name || t.full_name || '')).toLowerCase().trim();
    return tName === name;
  });
}

function _canViewWO(wo) {
  if (!_currentUser) return false;
  var role = _currentUser.role;
  if (role==='owner'||role==='manager'||role==='back_office') return true;
  var myProfile = (DB.team||[]).find(function(m){ return m.name===_currentUser.full_name; });
  var seeAll = myProfile && myProfile.woViewMode === 'all';
  if (seeAll) return true;
  return _isTechAssignedToWO(_currentUser.full_name, wo);
}

// ---- RENDER ASSIGNED TECHS ON WO ----

// ---- TEAM ASSIGNMENT ----

function renderAssignedTechs(woId) {
  var el = document.getElementById('wo-assigned-techs');
  if (!el) return;
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  var assigned = (wo && wo.assignedTechs) ? wo.assignedTechs : (!woId ? (window._woPendingTeam||[]) : []);   // r528: a new WO shows its picks

  if (!assigned.length) {
    el.innerHTML = '<span style="font-size:12px;color:#90a4ae;font-style:italic">No techs assigned yet</span>';
    return;
  }

  // r530: a new, unsaved work order has no time on it — before, woId null matched every entry with no job (showed 2.1 hrs)
  var labor    = woId ? (DB.woLabor||[]).filter(function(l){ return l.woId===woId; }) : [];
  var teEntries= woId ? _woTimeEntries(woId).filter(function(e){ return e.entryType!=='lunch'; }) : [];   // r343: same rule as Labor tab + invoice

  var grandHrs = 0;
  var rows = assigned.map(function(name, i) {
    var hrs = 0;
    labor.filter(function(l){return l.techName===name;}).forEach(function(l){hrs+=parseFloat(l.hours)||0;});
    teEntries.filter(function(e){return e.techName===name;}).forEach(function(e){hrs+=parseFloat(e.hours)||0;});
    grandHrs += hrs;
    return '<tr style="background:'+(i%2===0?'#e8edf4':'#f5f7fa')+';border-bottom:1px solid #d0d9e8">' +
      '<td style="padding:5px 8px;font-size:12px;font-weight:700;color:#1a2840">' +
        escHtml(name) +
        ((typeof hasPermission !== 'function' || hasPermission('wo.edit')) ?   // r416: only people who edit the job change its team
        '<button onclick="woRemoveTech(\''+escHtml(name)+'\')" title="Remove" '+
          'style="margin-left:8px;background:none;border:none;color:#c62828;cursor:pointer;font-size:11px;padding:0 2px">✕</button>' : '') +
      '</td>' +
      '<td style="padding:5px 8px;font-size:12px;font-weight:700;text-align:right;color:'+(hrs>0?'#0d47a1':'#78909c')+'">'+hrs.toFixed(1)+' hrs</td>' +
    '</tr>';
  }).join('');

  el.innerHTML = '<table style="width:100%;border-collapse:collapse;border-radius:6px;overflow:hidden">' +
    rows +
    '<tr style="background:#e3f2fd;border-top:2px solid #90caf9">' +
      '<td style="padding:5px 8px;font-size:12px;font-weight:700;color:#1a237e">Total</td>' +
      '<td style="padding:5px 8px;font-size:12px;font-weight:700;text-align:right;color:#1a237e">'+grandHrs.toFixed(1)+' hrs</td>' +
    '</tr>' +
  '</table>';
}

function woRemoveTech(techName) {
  if (_woChildWriteBlocked(_woCurrentId, 'the team')) return;   // r366 (a new WO has no id → never blocked)
  if (!_woCurrentId) {   // r528: a new, unsaved work order — take the name off the picks
    window._woPendingTeam = (window._woPendingTeam||[]).filter(function(t){ return String(t).toLowerCase() !== String(techName).toLowerCase(); });
    renderAssignedTechs(null); return;
  }
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  if (!wo) return;
  wo.assignedTechs = (wo.assignedTechs||[]).filter(function(t){
    return (typeof t==='string'?t:(t.name||'')).toLowerCase() !== techName.toLowerCase();
  });
  saveDB();
  renderAssignedTechs(_woCurrentId);
  try { wtSyncWOTechsToCalendar(wo, []); } catch(e) {}
  if (typeof renderWorkOrders==='function') renderWorkOrders();
  showToast(techName+' removed from WO','info',2000);
}

function openTeamModal() {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  _assigned = (wo && wo.assignedTechs) ? wo.assignedTechs.slice() : (!_woCurrentId ? (window._woPendingTeam||[]).slice() : []);   // r528
  var listEl = document.getElementById('team-modal-list');
  if (!listEl) return;
  var searchEl = document.getElementById('team-modal-search');
  var filterEl = document.getElementById('team-modal-filter');
  if (searchEl) searchEl.value = '';
  if (filterEl) filterEl.value = 'techs';
  _renderTeamModalList(_assigned, '');
  openModal('modal-wo-team');
}

function _renderTeamModalList(assigned, search) {
  var listEl = document.getElementById('team-modal-list');
  if (!listEl) return;
  var filterType = (document.getElementById('team-modal-filter')||{}).value || 'techs';
  var techRoles  = ['field','lead_tech','helper_tech','subcontractor','project_manager'];
  var members = (DB.team||[]).filter(function(m){
    if (!m.active && m.active!==undefined) return false;
    var role = m.access || m.systemRole || m.role || 'field';
    if (filterType==='techs' && techRoles.indexOf(role)<0) return false;
    if (search && !(m.name||'').toLowerCase().includes(search.toLowerCase()) &&
                  !(m.email||'').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }).sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); });

  listEl.innerHTML = members.map(function(m, i) {
    var isChecked = assigned.indexOf(m.name) >= 0;
    var role = m.access || m.systemRole || m.role || 'field';
    var bg = isChecked ? '#bbdefb' : (i%2===0?'#e8edf4':'#f5f7fa');
    var border = isChecked ? '1px solid #90caf9' : '1px solid #d0d9e8';
    return '<label style="display:flex;align-items:center;gap:10px;padding:7px 14px;cursor:pointer;background:'+bg+';border-bottom:'+border+'">'+
      '<input type="checkbox" data-name="'+escHtml(m.name)+'" '+(isChecked?'checked':'')+
      ' onchange="_teamModalCheck(this)" style="width:16px;height:16px;cursor:pointer;flex-shrink:0;accent-color:#1565c0">'+
      '<span style="font-size:13px;font-weight:'+(isChecked?'700':'600')+';flex:1;color:'+(isChecked?'#0d47a1':'#1a2840')+'">'+escHtml(m.name||'')+'</span>'+
      '<span style="font-size:11px;font-weight:600;color:'+(isChecked?'#1565c0':'#78909c')+'">'+escHtml(role)+'</span>'+
    '</label>';
  }).join('') || '<div style="padding:16px;text-align:center;color:#90a4ae;font-size:13px">No members found</div>';
}

var _assigned = [];
function _teamModalCheck(cb) {
  var name = cb.getAttribute('data-name');
  var row  = cb.closest('label');
  if (cb.checked) {
    if (_assigned.indexOf(name)<0) _assigned.push(name);
    if (row) row.style.background = '#e3f2fd';
  } else {
    _assigned = _assigned.filter(function(n){ return n!==name; });
    if (row) row.style.background = '';
  }
}

function filterTeamModal(val) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  _assigned = (wo && wo.assignedTechs) ? wo.assignedTechs.slice() : (!_woCurrentId ? (window._woPendingTeam||[]).slice() : []);   // r528
  // Preserve current checkboxes before filtering
  document.querySelectorAll('#team-modal-list input[type="checkbox"]').forEach(function(cb){
    var n = cb.getAttribute('data-name');
    if (cb.checked && _assigned.indexOf(n)<0) _assigned.push(n);
    if (!cb.checked) _assigned = _assigned.filter(function(x){ return x!==n; });
  });
  _renderTeamModalList(_assigned, val);
}

function selectAllTeamModal() {
  document.querySelectorAll('#team-modal-list input[type="checkbox"]').forEach(function(cb){
    cb.checked = true;
    var n = cb.getAttribute('data-name');
    if (_assigned.indexOf(n)<0) _assigned.push(n);
    var row = cb.closest('label');
    if (row) row.style.background = '#e3f2fd';
  });
}

function clearAllTeamModal() {
  _assigned = [];
  document.querySelectorAll('#team-modal-list input[type="checkbox"]').forEach(function(cb){
    cb.checked = false;
    var row = cb.closest('label');
    if (row) row.style.background = '';
  });
}

// r283 — assignment folds into the notification engine. The server `wo/assigned` trigger
// fires on work_orders.assigned_tech_ids; assignedTechs stores NAMES, so map name→team id at
// every work_orders push site. Tolerates string or {name} entries; unknown names are dropped.
function _woTechIds(names){
  return (names||[]).map(function(n){
    var nm = (typeof n==='string') ? n : (n && n.name) || '';
    var m = (DB.team||[]).find(function(t){ return t && t.name===nm; });
    return m ? m.id : null;
  }).filter(Boolean);
}

function saveTeamModal() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  // Capture final state of checkboxes
  document.querySelectorAll('#team-modal-list input[type="checkbox"]').forEach(function(cb){
    var n = cb.getAttribute('data-name');
    if (cb.checked && _assigned.indexOf(n)<0) _assigned.push(n);
    if (!cb.checked) _assigned = _assigned.filter(function(x){ return x!==n; });
  });

  var wo = (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; });
  if (!wo) {
    // r528: a new work order isn't saved yet — the picks used to be dropped silently. Keep them; the first Save
    // stores them with the work order (the database then alerts each assigned tech, same as later assignments).
    if (!_woCurrentId) {
      window._woPendingTeam = _assigned.slice();
      closeModal('modal-wo-team');
      renderAssignedTechs(null);
      showToast(_assigned.length ? 'Team set — it is saved with the work order' : 'Team cleared', 'success', 2500);
      return;
    }
    closeModal('modal-wo-team'); return;
  }

  var prev = (wo.assignedTechs||[]).slice();
  wo.assignedTechs = _assigned.slice();

  // Audit additions and removals
  _assigned.forEach(function(n){
    if (prev.indexOf(n)<0 && typeof auditWOTechAssigned==='function') auditWOTechAssigned(wo.id,wo.woNumber||'',n);
  });
  prev.forEach(function(n){
    if (_assigned.indexOf(n)<0 && typeof auditWOTechUnassigned==='function') auditWOTechUnassigned(wo.id,wo.woNumber||'',n);
  });

  saveDB();
  // Push to Supabase
  // r695: the work order's team is also its Work Tracking team (who sees the job), so a refused save must never look saved (rule 222)
  var _teamWoId = wo.id;
  if (_sb && _currentUser) {
    _sb.from('work_orders').update({assigned_techs:wo.assignedTechs, assigned_tech_ids:_woTechIds(wo.assignedTechs)}).eq('id',wo.id).select('id').then(function(r){
      if (r && (r.error || !(r.data||[]).length)) {
        wo.assignedTechs = prev; saveDB();
        if (_woCurrentId === _teamWoId) renderAssignedTechs(_teamWoId);
        showToast('Team NOT saved — ' + (r.error ? (r.error.message || r.error) : 'the server kept the old team'), 'error', 9000);
      } else if (typeof wtAfterWOTeamChange === 'function') wtAfterWOTeamChange(_teamWoId);
    });
  }

  // Sync newly added techs to calendar + send notifications
  var newlyAdded = _assigned.filter(function(n){ return prev.indexOf(n)<0; });

  // r284 — the assignment dispatch SMS now flows through the ONE notification engine
  // (work_orders.assigned_tech_ids → trg_notif_wo_assigned → fn_notif_dispatch →
  // notification_outbox → notify-dispatch). The client no longer sends it directly; the
  // "WO assigned → tech" rule owns recipients, channels and quiet-hours. The manual
  // "send dispatch SMS now" button (dispatch.js dispatchSendSMS) is a deliberate on-demand
  // action and STAYS client-side. (wo.smsNotified left intact for back-compat; not written here.)

  try { if (newlyAdded.length) wtSyncWOTechsToCalendar(wo, newlyAdded); } catch(e) { console.warn('[WO] calendar sync error:', e.message); }

  closeModal('modal-wo-team');
  renderAssignedTechs(_woCurrentId);
  showToast('Team updated ✓','success',2000);
}

// Sync WO tech assignments to the linked job's calendar entry
function wtSyncWOTechsToCalendar(wo, newTechs) {
  if (!wo || !newTechs.length) return;

  // Find the linked job (by jobId reference or matching WO number)
  var linkedJob = null;
  if (wo.jobId) {
    linkedJob = (DB.jobs||[]).find(function(j){ return j.id===wo.jobId; });
  }
  if (!linkedJob && wo.woNumber) {
    linkedJob = (DB.jobs||[]).find(function(j){
      return j.woNumber===wo.woNumber || j.name===wo.description;
    });
  }

  if (linkedJob) {
    // Update existing linked job — add techs to both crew and assignedTechs
    if (!linkedJob.assignedTechs) linkedJob.assignedTechs = [];
    if (!linkedJob.crew) linkedJob.crew = [];
    var changed = false;
    newTechs.forEach(function(name){
      if (linkedJob.assignedTechs.indexOf(name)<0) {
        linkedJob.assignedTechs.push(name);
        changed = true;
      }
      var inCrew = linkedJob.crew.some(function(c){ return c.techName===name; });
      if (!inCrew) {
        linkedJob.crew.push({techName:name, role: linkedJob.crew.length===0?'lead':'helper', addedDate:getTodayISO()});
        changed = true;
      }
    });
    if (!linkedJob.scheduledDate && (wo.dateRequested||wo.scheduledDate)) {
      linkedJob.scheduledDate = wo.scheduledDate || wo.dateRequested;
      changed = true;
    }
    if (changed) {
      saveDB();
      if (_sb) _sb.from('jobs').update({
        assigned_techs: linkedJob.assignedTechs,
        scheduled_date: linkedJob.scheduledDate,
      }).eq('id', linkedJob.id).then(function(){});
    }
  }
  // WOs are jobs — no separate job record needed

  // In-app bell notifications still belong here.
  if (typeof addWOAssignmentNotifications === 'function') {
    addWOAssignmentNotifications(wo, newTechs);
  }

  // NOTE: SMS notification is intentionally NOT sent from here. It's already
  // handled by the assignment-saving functions (saveTeamModal in this file,
  // and _saveJobToWO in dispatch.js), both of which check wo.smsNotified to
  // avoid duplicates. This function previously also called sendAssignmentSMS()
  // directly with no dedup check at all, which meant every tech assignment
  // could trigger three separate texts. Calendar sync should not also be a
  // notification trigger point.
}

function toggleAssignedTech(techName) {
  // Legacy — redirect to modal
  openTeamModal();
}


// ---- FILTER LABOR TAB BY ROLE ----
// Override to hide other techs' entries for field techs

var _origRenderWOLaborTab = renderWOLaborTab;
renderWOLaborTab = function(woId) {
  var myName = _currentUser ? _currentUser.full_name : '';
  var myRole = _currentUser ? _currentUser.role : '';
  var isAdmin = myRole==='owner'||myRole==='back_office'||myRole==='manager';
  var isLead  = myRole==='lead_tech';

  // Field techs see only their own entries
  if (!isAdmin && !isLead && myName) {
    var origLabor = DB.woLabor;
    DB.woLabor = (DB.woLabor||[]).filter(function(l){
      return l.woId !== woId || l.techName === myName;
    });
    var result = _origRenderWOLaborTab(woId);
    DB.woLabor = origLabor;
    return result;
  }
  return _origRenderWOLaborTab(woId);
};

// ---- FILTER EXPENSES TAB BY ROLE ----
var _origRenderWOExpensesTab = typeof renderWOExpensesTab !== 'undefined' ? renderWOExpensesTab : null;
if (_origRenderWOExpensesTab) {
  renderWOExpensesTab = function(woId) {
    // r24: expense visibility is now TOGGLE-driven (wo.view_financial), handled inside the base
    // renderWOExpensesTab — WITH it the viewer sees all expenses + the grand total + job-cost rollup;
    // WITHOUT it they see only the expenses they logged, with no all-in total. This replaces the old
    // role-hardcoded own-filter so a company can flip the toggle per role in Settings → Roles.
    return _origRenderWOExpensesTab(woId);
  };
}

// ---- GUARD openWorkOrder ----
var _origOpenWorkOrder = openWorkOrder;
openWorkOrder = function(woId) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (wo && !_canViewWO(wo)) {
    showToast('You are not assigned to this work order','error');
    return;
  }
  _origOpenWorkOrder(woId);
  // Render assigned techs and quick stats after modal renders
  setTimeout(function(){
    renderAssignedTechs(woId);
    refreshWOQuickStats(woId);
    _pullWODocuments();
  }, 200);
};

// ============================================================
// AUTO-PROMOTE: NEW → OPEN on first time entry
// ============================================================

function autoPromoteWOStatus(woId) {
  if (!woId) return;
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;
  var cur = (wo.status||'').trim();
  // r397: promote only from a "nothing on it yet" status (flag notStarted — NEW + Scheduled), never backward
  if (cur && _woNotStartedIds().indexOf(cur.toLowerCase()) < 0) return;
  var ip = _woWorkStartedId();   // r397: the flagged work-started status (was: the first status named "in progress")
  if (wo.status === ip) return;
  var prev = wo.status;
  wo.status = ip;
  // Reflect it in an open WO modal's dropdown (inject the option if the viewer's list lacks it).
  var sel = document.getElementById('wo-status');
  if (sel && (sel.value===cur || (typeof _woIsNewStatus==='function'?_woIsNewStatus:function(x){return String(x||'').trim().toLowerCase()==='new';})(sel.value) || !sel.value)) {
    if (!Array.prototype.some.call(sel.options, function(o){ return o.value===ip; })) { var o=document.createElement('option'); o.value=ip; o.textContent=ip; sel.appendChild(o); }
    sel.value = ip;
  }
  wo.dateOpened = wo.dateOpened || (typeof getTodayISO==='function' ? getTodayISO() : null);
  if (typeof auditWOStatus==='function') { try { auditWOStatus(wo.id, wo.woNumber, prev||'(new)', ip); } catch(e){} }
  saveDB();
  if (typeof _pushWOToCloud==='function') _pushWOToCloud(wo);
  else if (_sb && _currentUser) {
    _sb.from('work_orders').update({ status:ip }).eq('id', woId).then(function(r){ if (r.error) console.warn('[AutoPromote]', r.error.message); });
  }
  showToast('WO status: '+(prev||'New')+' → '+ip,'info',2500);
  if (typeof renderWorkOrders==='function') { try { renderWorkOrders(); } catch(e){} }
}

// ============================================================
// WO QUICK STATS — expense total + document count on main form
// ============================================================

function refreshWOQuickStats(woId) {
  if (!woId) return;
  // Expenses
  var expenses = (DB.woExpenses||[]).filter(function(e){ return e.woId===woId; });
  var total = expenses.reduce(function(s,e){ return s+parseFloat(e.amount||0); },0);
  var totEl   = document.getElementById('wo-expense-total');
  var cntEl   = document.getElementById('wo-expense-count');
  if (totEl) totEl.textContent = '$'+total.toFixed(2);
  if (cntEl) cntEl.textContent = expenses.length+' entr'+(expenses.length!==1?'ies':'y');
  // Fold any linked per-diem into this tile (internal job cost; async, safe no-op if none).
  if (typeof woPerDiemTile==='function') woPerDiemTile(woId, total, expenses.length);

  // Documents
  var docs = (DB.woDocuments||[]).filter(function(d){ return d.woId===woId && !d.deleted; });
  var docEl = document.getElementById('wo-docs-count');
  if (docEl) docEl.textContent = docs.length;
}

// ============================================================
// DOCUMENTS / FILE ATTACHMENTS
// ============================================================

async function uploadWODocument(file, woId, label, docType) {
  if (!file || !woId) return null;
  if (!_sb || !_currentUser) { showToast('Not logged in','error'); return null; }
  docType = docType || 'office';

  file = await compressImage(file);   // shrink photo uploads; PDFs/non-images pass through unchanged
  var ext  = file.name.split('.').pop().toLowerCase();
  var safe = file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
  var path = 'wo-docs/'+woId+'/'+Date.now()+'-'+safe;

  try {
    var { error: upErr } = await _sb.storage.from('job-photos').upload(path, file, { cacheControl:'3600', upsert:false });
    if (upErr) throw upErr;
    var { data: urlData } = _sb.storage.from('job-photos').getPublicUrl(path);
    var url = urlData.publicUrl;

    var doc = {
      id:        'wdoc-'+Date.now()+'-'+Math.random().toString(36).slice(2,5),
      woId:      woId,
      name:      label || file.name,
      fileName:  file.name,
      fileType:  file.type || 'application/octet-stream',
      fileSize:  file.size,
      path:      path,
      url:       url,
      docType:   docType,
      uploadedBy:_currentUser.full_name,
      uploadedAt:new Date().toISOString(),
      deleted:   false
    };
    if (!DB.woDocuments) DB.woDocuments = [];
    DB.woDocuments.push(doc);

    await _sb.from('wo_documents').insert({
      id: doc.id, wo_id: woId, name: doc.name, file_name: doc.fileName,
      file_type: doc.fileType, file_size: doc.fileSize, file_path: path,
      url: url, doc_type: docType, uploaded_by: _currentUser.full_name, uploaded_at: doc.uploadedAt
    });

    saveDB();
    auditLog('doc_uploaded','work_order',woId,{note:doc.name+' ('+docType+') uploaded by '+_currentUser.full_name});
    return doc;
  } catch(e) {
    console.error('[Doc upload]', e.message);
    showToast('Upload failed: '+e.message,'error');
    return null;
  }
}

function renderWODocsTab(woId) {
  if (typeof hasPermission==='function' && !hasPermission('docs.view')) {
    return '<div style="color:#90a4ae;padding:20px;text-align:center">You do not have permission to view documents.</div>';
  }
  var allDocs   = (DB.woDocuments||[]).filter(function(d){ return d.woId===woId && !d.deleted; });
  var fieldDocs = allDocs.filter(function(d){ return d.docType==='field'; });
  var officeDocs= allDocs.filter(function(d){ return d.docType!=='field'; });

  var canUploadField  = typeof hasPermission==='function' && hasPermission('docs.field.upload');
  var canDeleteField  = typeof hasPermission==='function' && hasPermission('docs.field.delete');
  var canUploadOffice = typeof hasPermission==='function' && hasPermission('docs.upload');
  var canDeleteOffice = typeof hasPermission==='function' && hasPermission('docs.upload'); // same as upload for office
  var canViewOffice   = canUploadOffice; // only office roles see office docs section

  function docCard(d, canDelete, deleteFn) {
    var ft    = (d.fileType||'');
    var kind  = ft.indexOf('image/')===0 ? 'image' : ((ft==='application/pdf'||/\.pdf$/i.test(d.fileName||'')) ? 'pdf' : 'file');
    var isImg = kind==='image';
    var icon  = isImg ? '🖼' : (kind==='pdf' ? '📄' : '📎');
    var isView= (kind==='image'||kind==='pdf');
    var kb    = d.fileSize ? (d.fileSize/1024).toFixed(0)+'KB' : '';
    return '<div style="background:#fff;border:1px solid #e0e7ef;border-radius:8px;overflow:hidden">'+
      (isImg && d.url
        ? '<img data-sp="'+escHtml(d.path||'')+'" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" style="width:100%;height:110px;object-fit:cover;display:block;background:#eef2f7">'
        : '<div style="height:80px;background:#f0f4f8;display:flex;align-items:center;justify-content:center;font-size:30px">'+icon+'</div>'
      )+
      '<div style="padding:8px 10px">'+
        '<div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="'+escHtml(d.name)+'">'+escHtml(d.name)+'</div>'+
        ((d.fileName&&d.fileName!==d.name)?'<div style="font-size:9px;color:#b0bcc6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="'+escHtml(d.fileName)+'">Original: '+escHtml(d.fileName)+'</div>':'')+
        '<div style="font-size:10px;color:#90a4ae;margin:2px 0 6px">'+escHtml(d.uploadedBy||'')+' · '+escHtml(kb)+'</div>'+
        '<div class="cpdoc-tray card">'+
          '<button class="dl" title="Download" onclick="downloadWODoc(\''+d.id+'\')">⬇</button>'+
          (isView?'<button class="vw" title="View" onclick="viewWODoc(\''+d.id+'\')">👁</button>':'<span class="slot"></span>')+
          (canDelete?'<button class="rn" title="Rename" onclick="renameWODoc(\''+d.id+'\')">✎</button>':'<span class="slot"></span>')+
          (canDelete?'<button class="dz" title="Remove" onclick="'+deleteFn+'(\''+d.id+'\')">🗑</button>':'<span class="slot"></span>')+
        '</div>'+
      '</div>'+
    '</div>';
  }

  function uploadBar(tabType, inputIdCam, inputIdFile, inputIdLabel, inputIdName, submitFn) {
    return '<div style="background:#f0f4f8;border-radius:8px;padding:12px 14px;margin-bottom:14px">'+
      '<div style="font-weight:700;font-size:13px;margin-bottom:8px">'+(tabType==='field'?'📐 Upload Drawing or Doc':'📎 Upload Office Document')+'</div>'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">'+
        '<div style="flex:1;min-width:160px">'+
          '<label style="font-size:11px;font-weight:700;color:#546e7a;display:block;margin-bottom:3px">Label (optional)</label>'+
          '<input id="'+inputIdLabel+'" placeholder="e.g. Floor Plan, Spec Sheet, Manual..." style="width:100%;padding:7px 10px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px;box-sizing:border-box">'+
        '</div>'+
        '<div style="display:flex;gap:6px;align-items:flex-end;flex-wrap:wrap">'+
          '<label style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;background:#e3f2fd;border:1px solid #90caf9;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600;color:#1565c0">'+
            '📷 Camera'+
            '<input type="file" id="'+inputIdCam+'" accept="image/*" capture="environment" style="display:none" onchange="wdocFileSelected(this,\''+inputIdName+'\',\''+inputIdFile+'\')">'+
          '</label>'+
          '<label style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;background:#f3e5f5;border:1px solid #ce93d8;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600;color:#6a1b9a">'+
            '📁 Browse'+
            '<input type="file" id="'+inputIdFile+'" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt,.dwg,.dxf" style="display:none" onchange="wdocFileSelected(this,\''+inputIdName+'\',\''+inputIdCam+'\')">'+
          '</label>'+
          '<span id="'+inputIdName+'" style="font-size:11px;color:#2e7d32;font-style:italic;align-self:center"></span>'+
        '</div>'+
        '<button class="btn btn-primary btn-sm" onclick="'+submitFn+'()" style="padding:7px 14px">⬆ Upload</button>'+
      '</div>'+
      '<div style="font-size:11px;color:#90a4ae;margin-top:6px">Accepts photos, PDF, Word, Excel, DWG. Tap Camera on mobile.</div>'+
    '</div>';
  }

  var html = '<div style="margin-bottom:16px">';

  // ── FIELD DOCS SECTION ──────────────────────────────────────────────────────
  html += '<div style="font-size:11px;font-weight:700;color:#1565c0;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">📐 Field Documents — Drawings & Specs</div>';
  html += '<div style="font-size:12px;color:#546e7a;margin-bottom:10px;padding:8px 10px;background:#e3f2fd;border-radius:7px;border-left:3px solid #1565c0">Drawings, specs and manuals for this job. Visible to all assigned team.</div>';

  if (canUploadField) {
    html += uploadBar('field','wdoc-f-cam','wdoc-f-file','wdoc-f-label','wdoc-f-name','submitFieldDoc');
  }

  if (fieldDocs.length) {
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin-bottom:16px">' +
      fieldDocs.sort(function(a,b){ return (b.uploadedAt||'').localeCompare(a.uploadedAt||''); })
        .map(function(d){ return docCard(d, canDeleteField, 'deleteWODoc'); }).join('') +
    '</div>';
  } else {
    html += '<div style="color:#90a4ae;font-size:13px;padding:8px 0 16px">No field documents attached yet.'+(canUploadField?' Use the upload above.':' Ask your office to upload drawings for this job.')+'</div>';
  }

  // ── OFFICE DOCS SECTION (office roles only) ─────────────────────────────────
  if (canViewOffice) {
    html += '<div style="border-top:1.5px solid #e0e7ef;margin-bottom:14px"></div>';
    html += '<div style="font-size:11px;font-weight:700;color:#6a1b9a;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">📎 Office Documents — Receipts & Internal Files</div>';

    if (canUploadOffice) {
      html += uploadBar('office','wdoc-o-cam','wdoc-o-file','wdoc-o-label','wdoc-o-name','submitOfficeDoc');
    }

    if (officeDocs.length) {
      html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">' +
        officeDocs.sort(function(a,b){ return (b.uploadedAt||'').localeCompare(a.uploadedAt||''); })
          .map(function(d){ return docCard(d, canDeleteOffice, 'deleteWODoc'); }).join('') +
      '</div>';
    } else {
      html += '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No office documents attached yet.</div>';
    }
  }

  html += '</div>';
  return html;
}

async function _submitWODocByType(camId, fileId, labelId, nameId, docType) {
  var woId = _woCurrentId;
  if (!woId) { showToast('Save the work order first','error'); return; }
  var fileCam = document.getElementById(camId);
  var fileEl  = document.getElementById(fileId);
  var fileEl2 = (fileCam&&fileCam.files&&fileCam.files[0]) ? fileCam :
                (fileEl&&fileEl.files&&fileEl.files[0])   ? fileEl : null;
  var label   = ((document.getElementById(labelId)||{}).value||'').trim();
  if (!fileEl2 || !fileEl2.files || !fileEl2.files[0]) { showToast('Select a file first','error'); return; }
  var file = fileEl2.files[0];
  showToast('Uploading...','info',10000);
  var doc = await uploadWODocument(file, woId, label||file.name, docType);
  if (doc) {
    showToast('Uploaded ✓','success');
    if (fileCam) fileCam.value = '';
    if (fileEl)  fileEl.value  = '';
    var labelEl = document.getElementById(labelId);
    var nameEl  = document.getElementById(nameId);
    if (labelEl) labelEl.value = '';
    if (nameEl)  nameEl.textContent = '';
    switchWOTab('photos');
    refreshWOQuickStats(woId);
  }
}

function submitFieldDoc()  { _submitWODocByType('wdoc-f-cam','wdoc-f-file','wdoc-f-label','wdoc-f-name','field'); }
function submitOfficeDoc() { _submitWODocByType('wdoc-o-cam','wdoc-o-file','wdoc-o-label','wdoc-o-name','office'); }
// Legacy alias - keep working for any calls from expenses receipt upload
function submitWODoc()     { _submitWODocByType('wdoc-cam','wdoc-file','wdoc-label','wdoc-selected-name','office'); }

function _woDocKind(d){ var ft=(d.fileType||''); return ft.indexOf('image/')===0?'image':((ft==='application/pdf'||/\.pdf$/i.test(d.fileName||''))?'pdf':'file'); }
async function viewWODoc(docId){
  var d=(DB.woDocuments||[]).find(function(x){ return x.id===docId; }); if(!d||!d.path||typeof _sb==='undefined'||!_sb) return;
  try{ var r=await _sb.storage.from('job-photos').createSignedUrl(d.path,3600); if(r.error) throw r.error;
    var u=r.data&&r.data.signedUrl; if(!u){ showToast('Could not open','error'); return; }
    if(_woDocKind(d)==='image'&&typeof viewPhoto==='function'){ viewPhoto(u, d.name||'Document'); return; }
    window.open(u,'_blank','noopener');
  }catch(e){ showToast('Could not open: '+(e.message||e),'error'); }
}
async function downloadWODoc(docId){
  var d=(DB.woDocuments||[]).find(function(x){ return x.id===docId; }); if(!d||!d.path||typeof _sb==='undefined'||!_sb) return;
  try{ var r=await _sb.storage.from('job-photos').createSignedUrl(d.path,3600,{ download: d.name||d.fileName||true }); if(r.error) throw r.error;
    var u=r.data&&r.data.signedUrl; if(!u){ showToast('Could not download','error'); return; }
    var a=document.createElement('a'); a.href=u; a.download=(d.name||d.fileName||''); a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove();
  }catch(e){ showToast('Could not download: '+(e.message||e),'error'); }
}
async function renameWODoc(docId){
  var d=(DB.woDocuments||[]).find(function(x){ return x.id===docId; }); if(!d) return;
  var ext=''; var m=(d.fileName||'').match(/\.[^.\/\\]+$/); if(m) ext=m[0];
  var base=(d.name||d.fileName||''); if(ext&&base.length>=ext.length&&base.slice(-ext.length).toLowerCase()===ext.toLowerCase()) base=base.slice(0,-ext.length);
  var entered=await showPrompt('Rename document', 'The file extension stays '+(ext||'the same')+'.', { value: base, okLabel:'Rename' }); if(entered===null) return;   // r367
  entered=entered.trim(); if(!entered) return;
  var finalName=(typeof _cpDocWithExt==='function')?_cpDocWithExt(entered, d.fileName):entered;
  d.name=finalName; saveDB();
  try{ if(_sb) await _sb.from('wo_documents').update({ name:finalName }).eq('id',docId); }catch(e){ showToast('Rename save failed: '+(e.message||e),'error'); }
  switchWOTab('photos');
  if(typeof showToast==='function') showToast('Renamed ✓','success');
}
async function deleteWODoc(docId) {
  if (!(await showConfirm('Remove this document?', { title:'Remove document', okLabel:'Remove', danger:true }))) return;   // r367: in-app dialog
  var doc = (DB.woDocuments||[]).find(function(d){ return d.id===docId; });
  if (doc) {
    doc.deleted = true;
    saveDB();
    if (_sb) _sb.from('wo_documents').update({deleted:true}).eq('id',docId).then(function(){});
    switchWOTab('photos');
    refreshWOQuickStats(_woCurrentId);
    showToast('Document removed','info');
  }
}

// Pull WO documents from Supabase on sync
async function _pullWODocuments() {
  if (!_sb || !_currentUser) return;
  try {
    var { data: rows, error: e } = await _sb.from('wo_documents').select('*').eq('deleted',false).order('uploaded_at',{ascending:false});
    if (e) { console.warn('[WO Docs pull]', e.message); return; }
    if (rows) {
      DB.woDocuments = rows.map(function(d){
        return { id:d.id, woId:d.wo_id, name:d.name, fileName:d.file_name, fileType:d.file_type, fileSize:d.file_size, path:d.file_path, url:d.url, docType:d.doc_type||'office', uploadedBy:d.uploaded_by, uploadedAt:d.uploaded_at, deleted:false };
      });
      saveDB();
    }
  } catch(e) { console.warn('[WO Docs pull]', e.message); }
}

// ---- FILE SELECTION DISPLAY HELPERS ----
function woeReceiptSelected(input) {
  var nameEl = document.getElementById('woe-receipt-name');
  if (!nameEl) return;
  if (input.files && input.files[0]) {
    nameEl.textContent = '✓ ' + input.files[0].name;
    // Clear the other input
    var other = input.id==='woe-receipt-cam' ? document.getElementById('woe-receipt-file') : document.getElementById('woe-receipt-cam');
    if (other) other.value = '';
  }
}

function wdocFileSelected(input, nameId, otherId) {
  var nameEl = document.getElementById(nameId || 'wdoc-selected-name');
  if (!nameEl) return;
  if (input.files && input.files[0]) {
    nameEl.textContent = '✓ ' + input.files[0].name;
    var other = document.getElementById(otherId || (input.id==='wdoc-cam' ? 'wdoc-file' : 'wdoc-cam'));
    if (other) other.value = '';
  }
}

// ─── CHANGE ORDERS ───────────────────────────────────────────────────────────

function createChangeOrder(parentWoId) {
  var parent = (DB.workOrders||[]).find(function(w){ return w.id===parentWoId; });
  if (!parent) { showToast('Save the work order first','warning'); return; }

  // Show a quick reason modal before creating
  var html = '<div class="modal-overlay open" id="co-reason-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box" style="max-width:480px">'+
      '<div class="modal-head">'+
        '<h3>📋 New Change Order</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(&quot;co-reason-modal&quot;).remove()">&#x2715;</button>'+
      '</div>'+
      '<div class="modal-body">'+
        '<div style="background:#f5f7fa;border-radius:10px;padding:12px;margin-bottom:16px">'+
          '<div style="font-size:12px;font-weight:700;color:#546e7a;margin-bottom:4px">PARENT WORK ORDER</div>'+
          '<div style="font-size:14px;font-weight:800;color:#0d1b2a">'+escHtml(parent.woNumber||'')+'</div>'+
          '<div style="font-size:13px;color:#546e7a">'+escHtml(parent.customerName||'')+(parent.description?' — '+escHtml(stripHtmlToText(parent.description).substring(0,50)):'')+'</div>'+
        '</div>'+
        '<div style="margin-bottom:16px">'+
          '<label class="wiz-label">REASON FOR CHANGE ORDER *</label>'+
          '<textarea id="co-reason" class="form-control" rows="3" '+
            'placeholder="What is the additional scope of work? Why is this change order needed?"></textarea>'+
        '</div>'+
        '<button class="btn btn-primary" style="width:100%" onclick="confirmCreateChangeOrder(\"'+parentWoId+'\")">'+
          '📋 Create Change Order</button>'+
      '</div>'+
    '</div>'+
  '</div>';

  var e = document.getElementById('co-reason-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  setTimeout(function(){ var el=document.getElementById('co-reason'); if(el) el.focus(); }, 100);
}

function confirmCreateChangeOrder(parentWoId) {
  var reason = ((document.getElementById('co-reason')||{}).value||'').trim();
  if (!reason) { showToast('Describe the reason for this change order','warning'); return; }

  var parent = (DB.workOrders||[]).find(function(w){ return w.id===parentWoId; });
  if (!parent) return;

  document.getElementById('co-reason-modal').remove();

  // Set context for the new WO
  window._newWOParentId = parentWoId;
  window._newWOCOReason = reason;

  // Open new WO pre-filled with parent data
  _woCurrentId = null;
  openNewWorkOrder();  // was newWorkOrder() — that function does not exist; threw ReferenceError and broke change-order creation

  // Pre-fill fields from parent after modal renders
  setTimeout(function(){
    function sv(id, val) { var el=document.getElementById(id); if(el&&val) el.value=val; }
    sv('wo-customer-id',   parent.customerId||'');
    sv('wo-site-addr',     parent.siteAddr||'');
    sv('wo-site-city',     parent.siteCity||'');
    sv('wo-site-state',    parent.siteState||'');
    sv('wo-site-zip',      parent.siteZip||'');
    sv('wo-site-id',       parent.siteId||'');   // r341: change order keeps the parent's saved site
    if (typeof woSitesRefresh==='function') woSitesRefresh();   // r342: build the picker for the parent's customer
    woGeoRender(parent);   // GPS step 1: a change order is at the parent's job site
    if (parent.billTo) _woBillLoad({ billTo: parent.billTo }); else _woBillRefresh();   // r436: a change order bills like its parent
    sv('wo-labor-rate',    parent.laborRate||125);
    sv('wo-tax-rate',      parent.taxRate||0);

    // Set customer name display
    var custNameEl = document.getElementById('wo-customer-name-display');
    if (custNameEl) custNameEl.textContent = parent.customerName||'';

    // Pre-fill description with CO context
    var descEl = document.getElementById('wo-desc');
    if (descEl) descEl.value = 'Change Order — '+(parent.woNumber||'')+(parent.description?' ('+stripHtmlToText(parent.description).substring(0,40)+')':'');

    // Show parent WO banner
    _renderParentWOBanner(parent);

    showToast('📋 Change Order started — linked to '+escHtml(parent.woNumber||''),'info', 4000);
  }, 400);
}

function _renderParentWOBanner(parent) {
  var existing = document.getElementById('co-parent-banner');
  if (existing) existing.remove();
  var headerArea = document.querySelector('#page-workorders .wo-header-area, #wo-form-top');
  if (!headerArea) return;
  var banner = document.createElement('div');
  banner.id = 'co-parent-banner';
  banner.style.cssText = 'background:#fff3e0;border:2px solid #ffb300;border-radius:10px;padding:12px 16px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px';
  banner.innerHTML =
    '<div>'+
      '<div style="font-size:12px;font-weight:700;color:#e65100;text-transform:uppercase;letter-spacing:.4px">Change Order — Linked to Parent</div>'+
      '<div style="font-size:13px;font-weight:700;color:#0d1b2a">'+escHtml(parent.woNumber||'')+' — '+escHtml(parent.customerName||'')+'</div>'+
    '</div>'+
    '<button onclick="openWorkOrder(\"'+parent.id+'\")" '+
      'style="padding:6px 12px;font-size:12px;font-weight:700;border:2px solid #e65100;border-radius:8px;background:#fff;color:#e65100;cursor:pointer">'+
      'View Parent WO</button>';
  headerArea.insertBefore(banner, headerArea.firstChild);
}

function renderWOChangeOrders(woId) {
  // A brand-new, unsaved WO has no id yet (woId null/undefined). Guard against it:
  // otherwise the filter below (w.parentWoId === woId) matches every ordinary WO
  // whose parentWoId is also null — showing the entire work-order list as bogus
  // "change orders" of a WO that doesn't exist yet.
  if (!woId) return '';
  var children = (DB.workOrders||[]).filter(function(w){
    return w.parentWoId && w.parentWoId === woId && !w.deleted;
  });
  if (!children.length) return '';

  var rows = children.map(function(co){
    var statusInfo = _getWOStatusDef(co.status);
    var labor = (DB.woLabor||[]).filter(function(l){ return l.woId===co.id; });
    var totalHours = labor.reduce(function(s,l){ return s+(l.hours||0); }, 0);
    return '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid #f0f0f0;flex-wrap:wrap;gap:8px">'+
      '<div>'+
        '<div style="display:flex;align-items:center;gap:8px">'+
          '<span style="font-size:13px;font-weight:800;color:#1565c0;cursor:pointer" onclick="openWorkOrder(\"'+co.id+'\")">'+escHtml(co.woNumber||co.id)+'</span>'+
          '<span style="font-size:11px;padding:2px 8px;border-radius:10px;background:'+(statusInfo.color||'#e0e0e0')+';font-weight:700">'+escHtml(co.status||'New')+'</span>'+
        '</div>'+
        (co.changeOrderReason?'<div style="font-size:12px;color:#546e7a;margin-top:2px">'+escHtml(co.changeOrderReason.substring(0,60))+'</div>':'')+
        '<div style="font-size:11px;color:#90a4ae;margin-top:2px">'+
          (totalHours?totalHours.toFixed(1)+'h logged · ':'')+
          'Created: '+escHtml((co.createdAt||'').split('T')[0])+
        '</div>'+
      '</div>'+
      '<button onclick="openWorkOrder(\"'+co.id+'\")" class="btn btn-outline btn-sm">Open</button>'+
    '</div>';
  }).join('');

  var totalCOs = children.length;
  var openCOs  = children.filter(function(c){ return _getWOStatusDef(c.status).open; }).length;

  return '<div style="margin:16px 0;border:1px solid #ffb300;border-radius:12px;overflow:hidden">'+
    '<div style="background:#fff3e0;padding:12px 16px;display:flex;align-items:center;justify-content:space-between">'+
      '<div style="font-size:14px;font-weight:800;color:#e65100">📋 Change Orders ('+totalCOs+')</div>'+
      '<div style="font-size:12px;color:#e65100">'+openCOs+' open</div>'+
    '</div>'+
    '<div style="padding:0 16px;background:#fff">'+rows+'</div>'+
    '<div style="padding:10px 16px;background:#fffde7;border-top:1px solid #ffb300">'+
      '<button onclick="createChangeOrder(\"'+woId+'\")" '+
        'style="font-size:13px;font-weight:700;color:#e65100;background:none;border:none;cursor:pointer;padding:0">'+
        '+ Add Another Change Order</button>'+
    '</div>'+
  '</div>';
}

// ─── WORK TRACKING TIE-IN ────────────────────────────────────────────────────
async function wtOpenFromWorkOrder() {
  var wo = _woCurrentId ? (DB.workOrders||[]).find(function(w){ return w.id===_woCurrentId; }) : null;
  if (!wo) { showToast('Save the work order first','warning'); return; }

  // Check if a WT project already exists for this WO/job
  // r661: the link is wo.wtProjectId ↔ wt_projects.work_order_id (r660). The old job_id/name match
  // never found r660 projects and offered to make a duplicate.
  var existing = (DB.wtProjects||[]).find(function(p){
    return (wo.wtProjectId && p.id === wo.wtProjectId) || p.work_order_id === wo.id;
  });
  if (!existing && wo.wtProjectId) {
    // Linked, but this device hasn't got the project (or the server doesn't let this login see it)
    showToast('This work order is linked to a Work Tracking project you can\'t open from this login.','warning',8000); return;
  }

  if (existing) {
    // Open the existing project in Work Tracking
    showToast('Opening Work Tracking project...','success');
    goPage('worktracking');
    setTimeout(function(){
      if (typeof wtOpenProject === 'function') wtOpenProject(existing.id);
    }, 300);
    return;
  }

  // r684: no project yet — open the Job Builder already started from this work order (clean name, customer, budget)
  if (!(await showConfirm('This work order has no Work Tracking project yet. Build one now? The job name, customer and budget start from this work order.', { title:'Track this job', okLabel:'Build the job' }))) return;
  goPage('worktracking');
  setTimeout(function(){
    if (typeof wtOpenBuilder === 'function') { wtOpenBuilder(wo.id); return; }
    if (typeof openNewProjectWizard === 'function') openNewProjectWizard();
  }, 250);
}

// ============================================================
// WORK ORDER FIELD LOG
// Structured daily log entry per tech per WO
// Accessible from WO Field Log tab + clock-out nudge
// ============================================================

var _woFieldLogs = {};  // cache: woId -> array of log entries

// ── Load logs for a WO ───────────────────────────────────────────────────────
async function loadWOFieldLogs(woId) {
  if (!_sb || !woId) return [];
  try {
    var { data, error } = await _sb.from('wo_field_logs')
      .select('*').eq('wo_id', woId)
      .order('log_date', {ascending: false})
      .order('created_at', {ascending: false});
    if (error) throw error;
    _woFieldLogs[woId] = data || [];
    return _woFieldLogs[woId];
  } catch(e) {
    console.error('loadWOFieldLogs:', e);
    return [];
  }
}

// ── Render the Field Log tab ──────────────────────────────────────────────────
async function renderWOFieldLogTab(woId) {
  var content = document.getElementById('wo-tab-content');
  if (!content) return;

  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;

  content.innerHTML = '<div style="padding:20px;text-align:center;color:#90a4ae">Loading field log...</div>';

  var logs = await loadWOFieldLogs(woId);
  var isTech = typeof wtIsFieldTech === 'function' && wtIsFieldTech();

  // Check if tech already logged today
  var today = getTodayISO ? getTodayISO() : getTodayISO();
  var myName = typeof wtCurrentUserName === 'function' ? wtCurrentUserName() : (_currentUser?_currentUser.full_name:'');
  var loggedToday = logs.some(function(l){
    return l.log_date === today && l.tech_name === myName;
  });

  content.innerHTML =
    // Header with add button
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">'+
      '<div>'+
        '<div style="font-size:14px;font-weight:800;color:#0d1b2a">Field Log</div>'+
        '<div style="font-size:12px;color:#546e7a">'+logs.length+' entr'+(logs.length===1?'y':'ies')+' · '+
          (loggedToday
            ? '<span style="color:#2e7d32;font-weight:700">✓ You logged today</span>'
            : '<span style="color:#e65100;font-weight:700">⚠ No entry for today yet</span>')+
        '</div>'+
      '</div>'+
      '<button onclick="openFieldLogEntry(\''+woId+'\')" class="btn btn-primary" '+
        'style="'+(loggedToday?'background:#546e7a;border-color:#546e7a':'')+'">'+
        (loggedToday ? '+ Add Another Entry' : '📝 Log Today\'s Work')+
      '</button>'+
    '</div>'+

    // Log entries grouped by date
    (logs.length ? renderFieldLogEntries(logs, woId) :
      '<div style="text-align:center;padding:40px;background:#f5f7fa;border-radius:12px;color:#90a4ae">'+
        '<div style="font-size:32px;margin-bottom:12px">📝</div>'+
        '<div style="font-size:15px;font-weight:700;margin-bottom:6px">No field log entries yet</div>'+
        '<div style="font-size:13px;margin-bottom:20px">Log what you did on this job each day you work it.</div>'+
        '<button onclick="openFieldLogEntry(\''+woId+'\')" class="btn btn-primary">📝 Log Today\'s Work</button>'+
      '</div>');
}

function renderFieldLogEntries(logs, woId) {
  // Group by date
  var byDate = {};
  logs.forEach(function(l){
    if (!byDate[l.log_date]) byDate[l.log_date] = [];
    byDate[l.log_date].push(l);
  });

  return Object.keys(byDate).map(function(date){
    var dayLogs = byDate[date];
    // formatDateFriendly was never defined — a bare reference threw a ReferenceError
    // that killed the whole Field Log render (left it stuck on "Loading field log...").
    // Guard with typeof and fall back to a readable date.
    var dateLabel;
    if (typeof formatDateFriendly === 'function') {
      dateLabel = formatDateFriendly(date);
    } else {
      try { dateLabel = new Date(date + 'T00:00:00').toLocaleDateString('en-US',{weekday:'short', month:'short', day:'numeric', year:'numeric'}); }
      catch(e) { dateLabel = date; }
    }
    return '<div style="margin-bottom:20px">'+
      '<div style="font-size:12px;font-weight:800;color:#546e7a;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;padding-bottom:6px;border-bottom:2px solid #f0f0f0">'+
        escHtml(dateLabel)+
      '</div>'+
      dayLogs.map(function(l){ return renderFieldLogCard(l, woId); }).join('')+
    '</div>';
  }).join('');
}

function renderFieldLogCard(l, woId) {
  var isOwn = l.tech_name === (typeof wtCurrentUserName==='function'?wtCurrentUserName():'');
  var canEdit = isOwn || (_currentUser && ['owner','manager','back_office'].includes(_currentUser.role));

  return '<div style="background:#fff;border:1px solid #e0e0e0;border-radius:12px;padding:16px;margin-bottom:10px">'+
    // Header
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">'+
      '<div style="display:flex;align-items:center;gap:10px">'+
        '<div style="width:36px;height:36px;border-radius:50%;background:#1565c0;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;flex-shrink:0">'+
          escHtml((l.tech_name||'?').charAt(0).toUpperCase())+
        '</div>'+
        '<div>'+
          '<div style="font-size:13px;font-weight:700;color:#0d1b2a">'+escHtml(l.tech_name)+'</div>'+
          '<div style="font-size:11px;color:#90a4ae">'+
            (l.time_spent ? l.time_spent+'h logged' : 'Time not recorded')+
          '</div>'+
        '</div>'+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:8px">'+
        (l.customer_present?'<span style="font-size:11px;background:#e3f2fd;color:#1565c0;padding:2px 8px;border-radius:10px;font-weight:700">Customer Present</span>':'')+
        (l.follow_up_needed?'<span style="font-size:11px;background:#fff3e0;color:#e65100;padding:2px 8px;border-radius:10px;font-weight:700">⚠ Follow-up Needed</span>':'')+
      '</div>'+
    '</div>'+

    // Work performed
    '<div style="margin-bottom:10px">'+
      '<div style="font-size:11px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Work Performed</div>'+
      '<div style="font-size:13px;color:#0d1b2a;line-height:1.6;white-space:pre-wrap">'+escHtml(l.work_performed)+'</div>'+
    '</div>'+

    // Issues
    (l.issues ? '<div style="margin-bottom:10px;padding:10px;background:#fff3e0;border-radius:8px">'+
      '<div style="font-size:11px;font-weight:700;color:#e65100;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Issues Encountered</div>'+
      '<div style="font-size:13px;color:#0d1b2a;line-height:1.5;white-space:pre-wrap">'+escHtml(l.issues)+'</div>'+
    '</div>' : '')+

    // Internal comments (r79) — internal-only, flagged so no one mistakes it for customer-facing.
    (l.internal_comments ? '<div style="margin-bottom:10px;padding:10px;background:#eceff1;border-left:3px solid #607d8b;border-radius:8px">'+
      '<div style="font-size:11px;font-weight:700;color:#455a64;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">🔒 Internal Comments <span style="font-weight:400;text-transform:none">(not shown to customer)</span></div>'+
      '<div style="font-size:13px;color:#0d1b2a;line-height:1.5;white-space:pre-wrap">'+escHtml(l.internal_comments)+'</div>'+
    '</div>' : '')+

    // Follow-up notes
    (l.follow_up_needed && l.follow_up_notes ? '<div style="margin-bottom:10px;padding:10px;background:#e3f2fd;border-radius:8px">'+
      '<div style="font-size:11px;font-weight:700;color:#1565c0;text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Follow-up Required</div>'+
      '<div style="font-size:13px;color:#0d1b2a;line-height:1.5">'+escHtml(l.follow_up_notes)+'</div>'+
    '</div>' : '')+

    // Site conditions
    (l.site_conditions ? '<div style="font-size:12px;color:#546e7a;font-style:italic;margin-top:6px">Site conditions: '+escHtml(l.site_conditions)+'</div>' : '')+

  '</div>';
}

// ── Open the log entry modal ──────────────────────────────────────────────────
function openFieldLogEntry(woId) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  var today = getTodayISO ? getTodayISO() : getTodayISO();
  var myName = typeof wtCurrentUserName === 'function' ? wtCurrentUserName() : (_currentUser?_currentUser.full_name:'');

  // Pre-populate "time on this job" from the live clock so the tech doesn't re-type hours the system
  // already tracked (Dawn's "why enter time again"). The old code read _clockState.clockInTime, which is
  // NEVER set anywhere in the clock, so the auto-fill silently did nothing and techs typed it by hand.
  // Use the real anchors: on-site minutes accumulated today plus the current on-site segment (on-site is
  // the right proxy for "time on this job" — it excludes travel). The tech can still adjust before saving.
  var timeHint = '';
  try {
    if (typeof _clockState !== 'undefined' && _clockState && _clockState.status && _clockState.status !== 'out') {
      var _flMins = (_clockState.onsiteMins || 0);
      if (_clockState.onsiteStart) _flMins += Math.max(0, (Date.now() - new Date(_clockState.onsiteStart)) / 60000);
      if (_flMins > 0) timeHint = (_flMins / 60).toFixed(2);
    }
  } catch(e){ /* a dead hint must never block logging */ }

  var html = '<div class="modal-overlay open" id="fl-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box" style="max-width:560px;max-height:94vh;display:flex;flex-direction:column">'+
      '<div class="modal-head" style="flex-shrink:0">'+
        '<div>'+
          '<h3 style="margin:0">📝 Field Log Entry</h3>'+
          '<div style="font-size:12px;color:#90a4ae;margin-top:2px">'+escHtml(wo?wo.woNumber||wo.description||'Work Order':'Work Order')+'</div>'+
        '</div>'+
        '<button class="btn-icon" onclick="document.getElementById(\'fl-modal\').remove()">&#x2715;</button>'+
      '</div>'+
      '<div class="modal-body" style="overflow-y:auto;flex:1">'+

        // Date + tech
        '<div style="display:flex;gap:10px;margin-bottom:14px">'+
          '<div style="flex:1">'+
            '<label class="wiz-label">DATE</label>'+
            '<input type="date" id="fl-date" class="form-control" value="'+today+'">'+
          '</div>'+
          '<div style="flex:2">'+
            '<label class="wiz-label">TECH</label>'+
            '<input id="fl-tech" class="form-control" value="'+escHtml(myName)+'" '+
              (typeof wtIsFieldTech==='function'&&wtIsFieldTech()?'readonly style="background:#f5f5f5"':'')+'>'+
          '</div>'+
        '</div>'+

        // Work performed — the most important field
        '<div style="margin-bottom:14px">'+
          '<label class="wiz-label">WHAT DID YOU DO TODAY? *</label>'+
          '<textarea id="fl-work" class="form-control" rows="5" '+
            'placeholder="Describe the work you performed on this job today. Be specific — what was installed, where, how many, any challenges you worked through."></textarea>'+
        '</div>'+

        // Time spent
        '<div style="margin-bottom:14px">'+
          '<label class="wiz-label">TIME ON THIS JOB (hours)</label>'+
          '<input type="number" id="fl-time" class="form-control" step="0.25" min="0" max="24" '+
            'value="'+timeHint+'" placeholder="e.g. 3.5" style="max-width:140px">'+
          (timeHint?'<div style="font-size:11px;color:#1565c0;margin-top:4px">&#x23F1; Auto-filled from your clock — adjust if needed</div>':'')+
        '</div>'+

        // Issues
        '<div style="margin-bottom:14px">'+
          '<label class="wiz-label">ISSUES ENCOUNTERED <span style="font-weight:400;text-transform:none">(optional)</span></label>'+
          '<textarea id="fl-issues" class="form-control" rows="3" '+
            'placeholder="Any problems, obstacles, or things that slowed you down? Missing materials, access issues, rework needed?"></textarea>'+
        '</div>'+

        // Internal comments (r79 — Dawn request): internal-only notes, never shown to the customer.
        '<div style="margin-bottom:14px">'+
          '<label class="wiz-label">INTERNAL COMMENTS <span style="font-weight:400;text-transform:none">(optional — internal only, never shown to the customer)</span></label>'+
          '<textarea id="fl-internal" class="form-control" rows="3" '+
            'placeholder="Notes for the office/team — anything you want on record internally that is NOT part of the customer-facing report."></textarea>'+
        '</div>'+

        // Toggles row
        '<div style="display:flex;gap:12px;margin-bottom:14px;flex-wrap:wrap">'+
          '<label style="display:flex;align-items:center;gap:8px;cursor:pointer">'+
            '<input type="checkbox" id="fl-customer" style="width:18px;height:18px">'+
            '<span style="font-size:13px;font-weight:600">Customer was present</span>'+
          '</label>'+
          '<label style="display:flex;align-items:center;gap:8px;cursor:pointer">'+
            '<input type="checkbox" id="fl-followup" style="width:18px;height:18px" onchange="document.getElementById(\'fl-followup-notes\').style.display=this.checked?\'block\':\'none\'">'+
            '<span style="font-size:13px;font-weight:600">Follow-up needed</span>'+
          '</label>'+
        '</div>'+

        // Follow-up notes (hidden by default)
        '<div id="fl-followup-notes" style="display:none;margin-bottom:14px">'+
          '<label class="wiz-label">FOLLOW-UP DETAILS</label>'+
          '<textarea id="fl-followup-text" class="form-control" rows="2" '+
            'placeholder="What needs to happen next? Who needs to know?"></textarea>'+
        '</div>'+

        // Site conditions
        '<div style="margin-bottom:20px">'+
          '<label class="wiz-label">SITE CONDITIONS <span style="font-weight:400;text-transform:none">(optional)</span></label>'+
          '<input id="fl-site" class="form-control" placeholder="Anything unusual — access restricted, weather affected work, area not ready, etc.">'+
        '</div>'+

        '<button class="btn btn-primary" id="fl-submit-btn" style="width:100%;padding:14px;font-size:15px" onclick="saveFieldLogEntry(\''+woId+'\')">'+
          '💾 Submit Field Log</button>'+

      '</div>'+
    '</div>'+
  '</div>';

  var e = document.getElementById('fl-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  setTimeout(function(){
    var ta = document.getElementById('fl-work');
    if (ta) ta.focus();
  }, 150);
}

// ── Save the log entry ────────────────────────────────────────────────────────
async function saveFieldLogEntry(woId) {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (_woChildWriteBlocked(woId || _woCurrentId, 'the field log')) return;   // r366
  var work = ((document.getElementById('fl-work')||{}).value||'').trim();
  var tech = ((document.getElementById('fl-tech')||{}).value||'').trim();
  var date = (document.getElementById('fl-date')||{}).value || getTodayISO();
  var time = parseFloat((document.getElementById('fl-time')||{}).value)||null;
  var issues  = ((document.getElementById('fl-issues')||{}).value||'').trim();
  var internalComments = ((document.getElementById('fl-internal')||{}).value||'').trim();  // r79
  var custPres = (document.getElementById('fl-customer')||{}).checked||false;
  var followUp = (document.getElementById('fl-followup')||{}).checked||false;
  var followUpNotes = ((document.getElementById('fl-followup-text')||{}).value||'').trim();
  var site    = ((document.getElementById('fl-site')||{}).value||'').trim();

  if (!work) { showToast('Describe the work you performed — that field is required','warning'); return; }
  if (!tech) { showToast('Tech name is required','warning'); return; }

  var btn = document.getElementById('fl-submit-btn');
  if (btn) { btn.disabled=true; btn.textContent='Saving...'; }

  var member = (DB.team||[]).find(function(m){ return m.name===tech; });
  var entry = {
    wo_id:           woId,
    tech_id:         member&&member.userId ? member.userId : (wtCurrentUserId?wtCurrentUserId():null),
    tech_name:       tech,
    log_date:        date,
    work_performed:  work,
    time_spent:      time,
    issues:          issues || null,
    internal_comments: internalComments || null,  // r79: internal-only field-log note
    follow_up_needed:followUp,
    follow_up_notes: followUp ? followUpNotes||null : null,
    customer_present:custPres,
    site_conditions: site || null,
    photos:          [],
  };

  try {
    if (_sb) {
      var { data, error } = await _sb.from('wo_field_logs').insert(entry).select().single();
      if (error) throw error;
      entry = data;
    }

    // Update local cache
    if (!_woFieldLogs[woId]) _woFieldLogs[woId] = [];
    _woFieldLogs[woId].unshift(entry);

    // Mark this WO as having a log today (for clock-out check)
    if (!DB.woFieldLogDates) DB.woFieldLogDates = {};
    if (!DB.woFieldLogDates[woId]) DB.woFieldLogDates[woId] = [];
    DB.woFieldLogDates[woId].push(date);

    document.getElementById('fl-modal').remove();

    // Refresh the tab if still on it
    if (_woTab === 'fieldlog') renderWOFieldLogTab(woId);

    // Notify manager of follow-up if needed
    if (followUp && _sb) {
      await notifyFollowUpNeeded(woId, tech, followUpNotes);
    }

    showToast('📝 Field log saved — good work, '+escHtml(tech.split(' ')[0])+'!','success');

  } catch(e) {
    console.error('saveFieldLogEntry:', e);
    showToast('Error saving log: '+e.message,'error');
    if (btn) { btn.disabled=false; btn.textContent='💾 Submit Field Log'; }
  }
}

async function notifyFollowUpNeeded(woId, techName, notes) {
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!_sb) return;
  // Notify owner and managers
  var managers = (DB.team||[]).filter(function(m){
    return m.userId && ['owner','manager','back_office'].includes(m.role);
  });
  for (var i=0; i<managers.length; i++) {
    await _sb.from('wt_notifications').insert({
      user_id:    managers[i].userId,
      user_name:  managers[i].name,
      type:       'follow_up',
      title:      '⚠ Follow-up needed — '+(wo?wo.woNumber||'WO':'WO'),
      message:    techName+' flagged a follow-up: '+(notes||'See field log'),
      project_id: null,
      ref_module: 'wo', ref_id: woId,   // r276 — deep-link the bell to the work order
    });
  }
}

// ── Clock-out nudge ───────────────────────────────────────────────────────────
async function checkFieldLogBeforeClockOut(onProceed) {
  var today = getTodayISO ? getTodayISO() : getTodayISO();
  var myName = _currentUser ? _currentUser.full_name : '';

  // Find WOs this tech worked today (from labor entries)
  var todayLabor = (DB.woLabor||[]).filter(function(l){
    return l.techName===myName &&
           (l.clockIn||'').startsWith(today);
  });
  var workedWoIds = [...new Set(todayLabor.map(function(l){ return l.woId; }))];

  if (!workedWoIds.length) { onProceed(); return; }

  // Check which ones have no field log today
  var missingLogs = [];
  for (var i=0; i<workedWoIds.length; i++) {
    var woId = workedWoIds[i];
    var logs = _woFieldLogs[woId] || await loadWOFieldLogs(woId);
    var hasLog = logs.some(function(l){ return l.log_date===today && l.tech_name===myName; });
    if (!hasLog) {
      var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
      missingLogs.push({ woId:woId, woNum:wo?wo.woNumber||woId:woId, desc:wo?wo.description||'':'', woObj:wo });
    }
  }

  if (!missingLogs.length) { onProceed(); return; }

  // Show the nudge modal
  var html = '<div class="modal-overlay open" id="fl-nudge-modal" style="z-index:99998">'+
    '<div class="modal-box" style="max-width:460px;text-align:center">'+
      '<div style="font-size:40px;margin-bottom:12px">📝</div>'+
      '<div style="font-size:18px;font-weight:800;color:#0d1b2a;margin-bottom:8px">Before you clock out</div>'+
      '<div style="font-size:14px;color:#546e7a;margin-bottom:20px;line-height:1.6">'+
        'You worked <strong>'+missingLogs.length+'</strong> job'+(missingLogs.length>1?'s':'')+' today without submitting field notes.<br>'+
        'It only takes 2 minutes while it\'s fresh.'+
      '</div>'+
      // List the WOs missing logs
      '<div style="background:#f5f7fa;border-radius:10px;padding:12px;margin-bottom:20px;text-align:left">'+
        missingLogs.map(function(m){
          return '<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #e0e0e0">'+
            '<div>'+
              '<div style="font-size:13px;font-weight:700;color:#0d1b2a">'+escHtml(m.woNum)+'</div>'+
              '<div style="font-size:11px;color:#546e7a">'+escHtml(m.desc.substring(0,45))+'</div>'+
            '</div>'+
            '<button onclick="flNudgeOpenLog(\''+m.woId+'\')" '+
              'style="padding:6px 12px;font-size:12px;font-weight:700;border:none;border-radius:8px;background:#1565c0;color:#fff;cursor:pointer">'+
              'Log Now</button>'+
          '</div>';
        }).join('')+
      '</div>'+
      // Buttons
      '<div style="display:flex;gap:10px">'+
        '<button onclick="flNudgeProceed()" '+
          'style="flex:1;padding:12px;font-size:13px;border:2px solid #e0e0e0;border-radius:10px;background:#fff;color:#546e7a;cursor:pointer;font-weight:700">'+
          'Skip & Clock Out</button>'+
        '<button onclick="flNudgeDismiss()" class="btn btn-primary" style="flex:1;padding:12px">'+
          'Log All Now</button>'+
      '</div>'+
    '</div>'+
  '</div>';

  // Store callback
  window._flNudgeCallback = onProceed;
  window._flMissingLogs   = missingLogs;

  var e = document.getElementById('fl-nudge-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function flNudgeProceed() {
  var e = document.getElementById('fl-nudge-modal'); if(e) e.remove();
  if (window._flNudgeCallback) window._flNudgeCallback();
}

function flNudgeDismiss() {
  var e = document.getElementById('fl-nudge-modal'); if(e) e.remove();
  // Open the first WO needing a log
  if (window._flMissingLogs && window._flMissingLogs.length) {
    var first = window._flMissingLogs[0];
    // Navigate to WO
    goPage('workorders');
    setTimeout(function(){
      if (typeof openWorkOrder === 'function') {
        openWorkOrder(first.woId);
        setTimeout(function(){ switchWOTab('fieldlog'); }, 500);
      }
    }, 300);
  }
}

function flNudgeOpenLog(woId) {
  var e = document.getElementById('fl-nudge-modal'); if(e) e.remove();
  goPage('workorders');
  setTimeout(function(){
    if (typeof openWorkOrder === 'function') {
      openWorkOrder(woId);
      setTimeout(function(){
        switchWOTab('fieldlog');
        setTimeout(function(){ openFieldLogEntry(woId); }, 300);
      }, 500);
    }
  }, 300);
}


// r443 (Joe 2026-12-08): Work Requested / Work Performed can be dragged taller (corner handle) and opened full screen
// for typing (⤢ Expand — the phone-friendly way). Same box, same text: saving works exactly as before.
function _woRtfFullCss(){
  if (document.getElementById('wo-rtf-full-css')) return;
  var st = document.createElement('style'); st.id = 'wo-rtf-full-css';
  st.textContent = '.wo-rtf-full{position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:0!important;z-index:10050!important;background:#fff!important;border-radius:0!important;display:flex!important;flex-direction:column!important;margin:0!important}'+
    '.wo-rtf-full .wo-rtf-resize{flex:1 1 auto!important;height:auto!important;resize:none!important;font-size:16px!important;padding:14px 16px!important}'+
    '.wo-rtf-fullbar{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#0d1b2a;color:#fff;font-weight:700;font-size:14px}'+
    '.wo-rtf-fullbar button{background:#1565c0;color:#fff;border:none;border-radius:8px;padding:8px 18px;font-weight:700;font-size:14px;cursor:pointer}';
  document.head.appendChild(st);
}
function woRtfExpand(id){
  var wrap = document.getElementById(id + '-wrap'), ed = document.getElementById(id);
  if (!wrap || !ed) return;
  if (wrap.classList.contains('wo-rtf-full')) { woRtfCollapse(id); return; }
  _woRtfFullCss();
  var title = id === 'wo-description' ? 'Work Requested' : 'Work Performed';
  var bar = document.createElement('div'); bar.className = 'wo-rtf-fullbar'; bar.id = id + '-fullbar';
  bar.innerHTML = '<span>' + title + '</span><button type="button" onclick="woRtfCollapse(\'' + id + '\')">Done</button>';
  wrap.insertBefore(bar, wrap.firstChild);
  ed._woPrevH = ed.style.height; ed.style.height = '';
  wrap.classList.add('wo-rtf-full');
  if (typeof rtfFloatUpdate === 'function') { try { rtfFloatUpdate(); } catch(e){} }   // put a pinned toolbar back in place
  var _dn = document.getElementById('doc-nav-arrows'); if (_dn) { _dn._woPrevDisp = _dn.style.display; _dn.style.visibility = 'hidden'; }   // prev/next arrows sit above the modal
  document.body.style.overflow = 'hidden';
  window._woRtfFullId = id;
  if (ed.getAttribute('contenteditable') === 'true') { try { ed.focus(); } catch(e){} }
}
function woRtfCollapse(id){
  id = id || window._woRtfFullId; if (!id) return;
  var wrap = document.getElementById(id + '-wrap'), ed = document.getElementById(id), bar = document.getElementById(id + '-fullbar');
  if (bar) bar.remove();
  if (wrap) wrap.classList.remove('wo-rtf-full');
  if (ed && ed._woPrevH != null) ed.style.height = ed._woPrevH;
  var _dn = document.getElementById('doc-nav-arrows'); if (_dn) _dn.style.visibility = '';
  document.body.style.overflow = '';
  window._woRtfFullId = null;
}
document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && window._woRtfFullId) { e.stopPropagation(); woRtfCollapse(); } }, true);


// ── r447 (Joe 2026-12-09): Internal Notes = a running log (wo_notes). Every note carries who + when (stamped by the
// database from the signed-in login); nothing is overwritten or edited. Read/add = wo.internal_notes (the database
// enforces it). The old single box text shows read-only as "Earlier notes" until r447b moves it into the log.
var _woNotesCache = {};
function _woNoteComposerText(){
  var el = document.getElementById('wo-internal-notes'); if (!el) return '';
  var html = (el.getAttribute && el.getAttribute('contenteditable') != null) ? el.innerHTML : (el.value || '');
  var txt = String(html||'').replace(/<br\s*\/?>/gi,' ').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').trim();
  return txt ? html : '';
}
function _woNoteBodyHTML(b){
  b = String(b||'');
  if (/<[a-z][\s\S]*>/i.test(b)) return (typeof rtfDisplayHTML==='function') ? rtfDisplayHTML(b) : escHtml(b);
  return escHtml(b).replace(/\r?\n/g,'<br>');   // plain text (old notes from the CRM import)
}
function _woNoteWhen(ts){
  try { var d = new Date(ts); return d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) + ' ' + d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}); } catch(e){ return ''; }
}
function _woNotesRender(wo){
  var box = document.getElementById('wo-notes-list'); if (!box) return;
  var list = (_woNotesCache[wo.id] || []).filter(function(n){ return !n.earlier; });
  var earlier = (_woNotesCache[wo.id] || []).filter(function(n){ return n.earlier; });
  var old = String(wo.internalNotes||'').trim();
  var h = list.map(function(n){
    return '<div style="border:1px solid #e0e7ef;border-radius:8px;padding:8px 10px;background:#fff">'+
      '<div style="font-size:11px;color:#546e7a;font-weight:700;margin-bottom:3px">'+escHtml(n.author_name||'Unknown')+' · '+escHtml(_woNoteWhen(n.created_at))+'</div>'+
      '<div style="font-size:13px;color:#1f3b57;line-height:1.5">'+_woNoteBodyHTML(n.body)+'</div></div>';
  }).join('');
  var earlierText = earlier.length ? earlier.map(function(n){ return _woNoteBodyHTML(n.body); }).join('<hr style="border:none;border-top:1px dashed #cfd8dc;margin:6px 0">') : (old ? _woNoteBodyHTML(old) : '');
  if (earlierText) h += '<div style="border:1px dashed #cfd8dc;border-radius:8px;padding:8px 10px;background:#fafbfc">'+
      '<div style="font-size:11px;color:#90a4ae;font-weight:700;margin-bottom:3px">Earlier notes (before the log)</div>'+
      '<div style="font-size:13px;color:#546e7a;line-height:1.5">'+earlierText+'</div></div>';
  if (!h) h = '<div style="font-size:12px;color:#90a4ae">No notes yet.</div>';
  box.innerHTML = h;
}
async function woNotesLoad(wo){
  if (!wo || !wo.id) return;
  var box = document.getElementById('wo-notes-list');
  if (typeof hasPermission === 'function' && !hasPermission('wo.internal_notes')) { if (box) box.innerHTML = ''; return; }
  _woNotesRender(wo);   // what we have now (old text / cache)
  if (typeof _sb === 'undefined' || !_sb) return;
  try {
    var r = await _sb.from('wo_notes').select('id,body,author_name,created_at,earlier').eq('wo_id', wo.id).order('created_at', { ascending: false });
    if (r.error) throw r.error;
    _woNotesCache[wo.id] = r.data || [];
    if (_woCurrentId === wo.id) _woNotesRender(wo);
  } catch(e){ console.warn('[WO notes] load', e && e.message); }
}
async function woNoteAdd(woId, opts){
  opts = opts || {};
  woId = woId || _woCurrentId;
  var body = _woNoteComposerText();
  if (!body) { if (!opts.quiet) showToast('Type a note first','warning'); return; }
  if (!woId) { showToast('Save the work order first, then add the note','warning'); return; }
  if (typeof _sb === 'undefined' || !_sb) { showToast('Adding a note needs a connection','error'); return; }
  var btn = document.getElementById('wo-note-add-btn'); if (btn) btn.disabled = true;
  try {
    var r = await _sb.from('wo_notes').insert({ wo_id: woId, body: body }).select('id,body,author_name,created_at,earlier').single();
    if (r.error) throw r.error;
    (_woNotesCache[woId] = _woNotesCache[woId] || []).unshift(r.data);
    if (_woCurrentId === woId) {
      if (typeof sv === 'function') sv('wo-internal-notes', ''); else { var el = document.getElementById('wo-internal-notes'); if (el) el.innerHTML = ''; }
      var wo = (DB.workOrders||[]).find(function(w){ return w.id === woId; });
      if (wo) _woNotesRender(wo);
    }
    if (!opts.quiet) showToast('Note added','success');
  } catch(e){
    var m = (e && e.message) || '';
    showToast(/foreign key/i.test(m) ? 'Save the work order first, then add the note' : 'Note not added — ' + m, 'error');
  } finally { if (btn) btn.disabled = false; }
}
function _woNotesPrintHTML(wo){
  var list = _woNotesCache[wo.id] || [];
  var old = String(wo.internalNotes||'').trim();
  if (!list.length && !old) return '';
  var rows = list.filter(function(n){ return !n.earlier; }).map(function(n){
    return '<div style="margin-bottom:6px"><b>'+escHtml(n.author_name||'Unknown')+' · '+escHtml(_woNoteWhen(n.created_at))+'</b><br>'+_woNoteBodyHTML(n.body)+'</div>';
  }).join('');
  var earlier = list.filter(function(n){ return n.earlier; }).map(function(n){ return _woNoteBodyHTML(n.body); }).join('<br>') || (old ? _woNoteBodyHTML(old) : '');
  return '<div class="section"><h2>Notes</h2><div class="desc-box">'+rows+(earlier ? '<div style="margin-top:6px;color:#666"><i>Earlier notes:</i><br>'+earlier+'</div>' : '')+'</div></div>';
}

// r467: "From quote Q-#### · Rev N (signed …)" on the work order — the revision is linked by the database (the signed
// revision, else the latest when the work order was made). Opens the frozen copy of that revision.
function woRenderQuoteLink(wo){
  var el = document.getElementById('wo-quote-link'); if (!el) return;
  var q = (wo && wo.quoteId) ? (DB.quotes||[]).find(function(x){ return String(x.id) === String(wo.quoteId); }) : null;
  var num = (q && q.num) || (wo && wo.quoteNumber) || '';
  if (!wo || !wo.quoteId || !num) { el.style.display = 'none'; el.innerHTML = ''; return; }
  var e = (typeof escHtml === 'function') ? escHtml : function(t){ return String(t); };
  el.style.display = 'flex';
  el.innerHTML = '<span style="font-size:10px;font-weight:700;color:#455a64;text-transform:uppercase;letter-spacing:.4px">From quote</span>' +
    '<span style="font-weight:700;color:#1565c0">' + e(num) + (wo.quoteRev ? ' · Rev ' + e(wo.quoteRev) : '') +
    (wo.quoteRevId ? ' <button type="button" class="btn btn-ghost btn-sm" data-action="qrOpenRev" data-id="' + e(wo.quoteRevId) + '" style="padding:0 6px;font-size:11px">Open</button>' : '') + '</span>';
}


// GPS step 1 — the work order's job-site location box. The office (wo.edit) sets it; everyone else only sees it.
function woGeoRender(wo){
  var slot = document.getElementById('wo-geo-slot'); if (!slot || typeof geoLocBlockHTML!=='function') return;
  wo = wo || {};
  var v = { lat:wo.siteLat, lng:wo.siteLng, radiusFt:wo.siteRadiusFt, geofence:wo.siteGeofence, geoSource:wo.siteGeoSource, geoAt:wo.siteGeoAt };
  if (v.lat==null && wo.siteId && typeof siteById==='function'){ var st=siteById(wo.siteId); if (st && st.lat!=null) v={ lat:st.lat, lng:st.lng, radiusFt:st.radiusFt, geofence:st.geofence, geoSource:st.geoSource, geoAt:st.geoAt }; }
  var canEdit = (typeof hasPermission!=='function') || hasPermission('wo.edit');
  // r571: linked to a saved site with a pin → that site's pin + range are the ones used; shown here, changed on the site
  var _ps = (typeof woPinnedSite==='function') ? woPinnedSite(wo) : null;
  if (_ps && typeof geoSiteLinkedHTML==='function') { slot.innerHTML = geoSiteLinkedHTML(_ps, canEdit); return; }
  slot.innerHTML = canEdit ? geoLocBlockHTML('wo-geo', v)
    : '<div style="font-size:11px;color:#78909c;margin-top:6px">'+geoLocStatusText(v)+'</div>';
}
