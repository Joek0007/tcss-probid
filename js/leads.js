// ============================================================
// LEADS MODULE — r380 (step 4b): Settings → Leads tab (per-company configuration)
// Plan: claude/MAP-step4-leads-build-2026-12-05.md · Rules: Addendum 3 rule 71.
// Data lives in the r379 tables (lead_settings, lead_pipelines, lead_stages, lead_sources, lead_lost_reasons),
// keyed by owner_co. Loaded by DIRECT queries (never the localStorage sync). The database enforces who may edit
// (leads.config + the person's companies); this screen reads back every write and says so when nothing was saved.
// Nothing here names a company, a stage, a source or a reason — they are all data (rule 58/71).
// ============================================================

var _ldcCo = null;            // company being edited
var _ldcData = null;          // { settings, pipelines, stages, sources, reasons }
var _ldcShowRetired = false;
var _ldcBusy = false;

var _LDC_ZONES = [
  ['America/New_York','Eastern'], ['America/Chicago','Central'], ['America/Denver','Mountain'],
  ['America/Phoenix','Arizona'], ['America/Los_Angeles','Pacific'], ['America/Anchorage','Alaska'], ['Pacific/Honolulu','Hawaii']
];
var _LDC_TABLES = { stages:'lead_stages', sources:'lead_sources', reasons:'lead_lost_reasons', pipelines:'lead_pipelines' };

function _ldcEsc(s){ return (typeof escHtml === 'function') ? escHtml(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _ldcToast(m, t){ if (typeof showToast === 'function') showToast(m, t || 'success'); }
function _ldcHour(h){ var ap = h < 12 ? 'AM' : 'PM'; var x = h % 12; if (x === 0) x = 12; return x + ':00 ' + ap; }
function _ldcCanEdit(){ return typeof hasPermission === 'function' && hasPermission('leads.config'); }

async function ldcLoad(co){
  if (typeof _sb === 'undefined' || !_sb || !co) return null;
  var q = function(t){ return _sb.from(t).select('*').eq('owner_co', co); };
  var r = await Promise.all([ q('lead_settings'), q('lead_pipelines').order('sort_order'), q('lead_stages').order('sort_order'),
                              q('lead_sources').order('sort_order'), q('lead_lost_reasons').order('sort_order') ]);
  var err = r.find(function(x){ return x.error; });
  if (err) { console.warn('[leads cfg] load failed', err.error); return null; }
  return { settings: (r[0].data || [])[0] || null, pipelines: r[1].data || [], stages: r[2].data || [], sources: r[3].data || [], reasons: r[4].data || [] };
}

async function renderMsLeadsSettings(){
  var el = document.getElementById('ms-leads-content'); if (!el) return;
  if (!_ldcCanEdit()) { el.innerHTML = '<div style="color:#90a4ae;font-size:13px">You do not have access to the Leads settings.</div>'; return; }
  var m = (typeof coMine === 'function') ? coMine() : { home:null, list:[], multi:false };
  if (!_ldcCo || m.list.indexOf(_ldcCo) < 0) _ldcCo = m.home;
  if (!_ldcCo) { el.innerHTML = '<div style="color:#c62828;font-size:13px">No company is set on your login, so there is nothing to configure. An owner can set it in Team → User Login Access → Companies.</div>'; return; }
  el.innerHTML = '<div style="color:#90a4ae;font-size:13px">Loading…</div>';
  var d = await ldcLoad(_ldcCo);
  if (typeof ldLoadPeopleCompanies === 'function') await ldLoadPeopleCompanies();   // r391: website-lead person picker
  if (!d) { el.innerHTML = '<div style="color:#c62828;font-size:13px">Could not load the Leads settings. Check the connection and open this tab again.</div>'; return; }
  _ldcData = d;
  el.innerHTML = _ldcHTML(m);
}

function _ldcHTML(m){
  var d = _ldcData, s = d.settings, inp = 'padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px';
  var head = '<style>#ms-leads-content input[type=checkbox]{width:16px!important;height:16px!important;min-width:0!important;min-height:0!important;flex:0 0 auto;margin:0 6px 0 0;vertical-align:middle}'+
    '#ms-leads-content select{width:auto!important;display:inline-block;min-height:0}#ms-leads-content input.ldc-lbl{width:220px!important;min-height:0;display:inline-block}'+
    '#ms-leads-content .ldc-row{display:flex;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid #f3f5f8}#ms-leads-content .ldc-row.retired input.ldc-lbl,#ms-leads-content .ldc-row.retired select{opacity:.55;text-decoration:line-through}'+
    '#ms-leads-content .ldc-sec{font-size:12px;font-weight:700;color:#5e35b1;text-transform:uppercase;letter-spacing:.5px;margin:16px 0 6px}</style>';
  var co = m.multi
    ? '<div style="margin-bottom:10px">'+'<label style="font-size:13px;font-weight:700;color:#37474f">Company '+
        '<select id="ldc-co" onchange="ldcPickCo(this.value)" style="'+inp+';margin-left:6px">'+m.list.map(function(c){ return '<option value="'+_ldcEsc(c)+'"'+(c===_ldcCo?' selected':'')+'>'+_ldcEsc(coShortName(c))+'</option>'; }).join('')+'</select></label>'+
        '<span style="font-size:12px;color:#78909c;margin-left:8px">Each company has its own stages, sources, reasons and settings.</span></div>'
    : '';
  var settings;
  if (!s) settings = '<div style="color:#c62828;font-size:13px">This company has no Leads settings row yet. (New companies get their starting set when they are added.)</div>';
  else {
    var zones = _LDC_ZONES.slice(); if (s.time_zone && !zones.some(function(z){ return z[0] === s.time_zone; })) zones.push([s.time_zone, s.time_zone]);
    var hours = []; for (var h = 0; h < 24; h++) hours.push(h);
    settings =
      '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-on"'+(s.module_enabled?' checked':'')+'> <strong>Turn on the Leads module for '+_ldcEsc(coShortName(_ldcCo))+'</strong></label></div>'+
      '<div style="font-size:11px;color:#78909c;margin:2px 0 8px 22px">When on, people in this company who have the Leads Page permission see Leads in the menu (owner + manager by default; others can be granted it in ⚙ Access).</div>'+
      '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-rem"'+(s.reminders_enabled?' checked':'')+'> Send next-action reminders</label></div>'+
      '<div class="ldc-row" style="flex-wrap:wrap"><span style="font-size:13px;min-width:230px">Send date-only reminders at</span>'+
        '<select id="ldc-hour" style="'+inp+'">'+hours.map(function(x){ return '<option value="'+x+'"'+(x===s.reminder_hour?' selected':'')+'>'+_ldcHour(x)+'</option>'; }).join('')+'</select>'+
        '<select id="ldc-tz" style="'+inp+'">'+zones.map(function(z){ return '<option value="'+_ldcEsc(z[0])+'"'+(z[0]===s.time_zone?' selected':'')+'>'+_ldcEsc(z[1])+' time</option>'; }).join('')+'</select></div>'+
      '<div style="font-size:11px;color:#78909c;margin:2px 0 8px">A next action with its own time is reminded at that time instead.</div>'+
      '<div class="ldc-row"><span style="font-size:13px;min-width:230px">Nudge the owner when a lead is untouched for</span>'+
        '<input type="number" id="ldc-stale" min="1" max="365" value="'+(s.stale_days||14)+'" style="'+inp+';width:80px!important;min-height:0"> <span style="font-size:13px">days</span></div>'+
      '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-dup"'+(s.dup_check_enabled?' checked':'')+'> Warn before creating a lead for a customer or contact that already exists</label></div>'+
      _ldcWebHTML(s, inp) +
      _ldcTechHTML(s, inp) +
      // r399 (Joe): ONE save for the whole Settings page — the Leads choices above are saved by 💾 Save Settings (top or bottom)
      '<div style="font-size:12px;color:#546e7a;margin-top:10px;background:#f5f7fa;border-radius:6px;padding:6px 10px">Save the choices above with <b>💾 Save Settings</b> at the top or bottom of the page. Pipelines, stages, sources and lost reasons below save as you change them.</div>';
  }
  var pipes = d.pipelines.filter(function(p){ return _ldcShowRetired || p.is_active; });
  var pipeHTML = pipes.map(function(p){
    var st = d.stages.filter(function(x){ return x.pipeline_id === p.id && (_ldcShowRetired || x.is_active); });
    return '<div style="border:1px solid #e0e7ef;border-radius:8px;padding:10px 12px;margin-bottom:10px'+(p.is_active?'':';background:#fafafa')+'">'+
      '<div class="ldc-row'+(p.is_active?'':' retired')+'" style="border-bottom:1px solid #e0e7ef;padding-bottom:6px">'+
        '<span style="font-size:12px;color:#78909c">Pipeline</span>'+
        '<input class="ldc-lbl" value="'+_ldcEsc(p.label)+'" onchange="ldcRename(\'pipelines\',\''+p.id+'\',this)" style="'+inp+';font-weight:700">'+
        (p.is_active ? '<button class="btn btn-outline btn-sm" onclick="ldcRetire(\'pipelines\',\''+p.id+'\',false)">Retire</button>'
                     : '<button class="btn btn-outline btn-sm" onclick="ldcRetire(\'pipelines\',\''+p.id+'\',true)">Restore</button>')+
      '</div>'+
      st.map(function(x, i){
        return '<div class="ldc-row'+(x.is_active?'':' retired')+'">'+
          '<span style="width:22px;text-align:right;font-size:12px;color:#90a4ae">'+(i+1)+'.</span>'+
          '<input class="ldc-lbl" value="'+_ldcEsc(x.label)+'" onchange="ldcRename(\'stages\',\''+x.id+'\',this)" style="'+inp+'">'+
          '<select onchange="ldcSetKind(\''+x.id+'\',this)" style="'+inp+'" title="What reaching this stage means">'+
            [['open','Still open'],['won','Won'],['lost','Lost']].map(function(k){ return '<option value="'+k[0]+'"'+(x.kind===k[0]?' selected':'')+'>'+k[1]+'</option>'; }).join('')+'</select>'+
          '<button class="btn btn-outline btn-sm" title="Move up" onclick="ldcMove(\'stages\',\''+x.id+'\',-1)">↑</button>'+
          '<button class="btn btn-outline btn-sm" title="Move down" onclick="ldcMove(\'stages\',\''+x.id+'\',1)">↓</button>'+
          (x.is_active ? '<button class="btn btn-outline btn-sm" onclick="ldcRetire(\'stages\',\''+x.id+'\',false)">Retire</button>'
                       : '<button class="btn btn-outline btn-sm" onclick="ldcRetire(\'stages\',\''+x.id+'\',true)">Restore</button>')+
        '</div>';
      }).join('')+
      (p.is_active ? '<button class="btn btn-outline btn-sm" style="margin-top:6px" onclick="ldcAdd(\'stages\',\''+p.id+'\')">+ Add stage</button>' : '')+
      // r384 (4e): which stage a lead moves to when a quote is made from it — a per-pipeline setting, never a stage name
      '<div class="ldc-row" style="margin-top:8px;border-top:1px dashed #e0e7ef;padding-top:6px"><span style="font-size:12px;color:#546e7a">When a quote is created, move the lead to</span>'+
        '<select onchange="ldcSetQuoteStage(\''+p.id+'\',this)" style="'+inp+';width:auto">'+
          '<option value="">— don\'t move it —</option>'+
          d.stages.filter(function(x){ return x.pipeline_id === p.id && x.kind === 'open' && (x.is_active || x.id === p.quote_stage_id); })
            .map(function(x){ return '<option value="'+x.id+'"'+(x.id===p.quote_stage_id?' selected':'')+'>'+_ldcEsc(x.label)+'</option>'; }).join('')+
        '</select></div>'+
    '</div>';
  }).join('') || '<div style="font-size:13px;color:#90a4ae">No pipelines.</div>';
  function list(kind, rows, title, help){
    var vis = rows.filter(function(x){ return _ldcShowRetired || x.is_active; });
    return '<div class="ldc-sec">'+title+'</div><div style="font-size:11px;color:#78909c;margin-bottom:4px">'+help+'</div>'+
      vis.map(function(x){
        return '<div class="ldc-row'+(x.is_active?'':' retired')+'">'+
          '<input class="ldc-lbl" value="'+_ldcEsc(x.label)+'" onchange="ldcRename(\''+kind+'\',\''+x.id+'\',this)" style="'+inp+'">'+
          '<button class="btn btn-outline btn-sm" title="Move up" onclick="ldcMove(\''+kind+'\',\''+x.id+'\',-1)">↑</button>'+
          '<button class="btn btn-outline btn-sm" title="Move down" onclick="ldcMove(\''+kind+'\',\''+x.id+'\',1)">↓</button>'+
          (x.is_active ? '<button class="btn btn-outline btn-sm" onclick="ldcRetire(\''+kind+'\',\''+x.id+'\',false)">Retire</button>'
                       : '<button class="btn btn-outline btn-sm" onclick="ldcRetire(\''+kind+'\',\''+x.id+'\',true)">Restore</button>')+
        '</div>';
      }).join('')+
      '<button class="btn btn-outline btn-sm" style="margin-top:6px" onclick="ldcAdd(\''+kind+'\')">+ Add</button>';
  }
  return head + co +
    '<div class="ldc-sec" style="margin-top:4px">Module & reminders</div>' + settings +
    '<div class="ldc-sec">Pipelines & stages</div>'+
    '<div style="font-size:11px;color:#78909c;margin-bottom:6px">Changes save as you make them. A pipeline always keeps at least one open, one won and one lost stage. Retired items stay on old leads and in reports; they are just not offered for new ones.</div>'+
    pipeHTML + '<button class="btn btn-outline btn-sm" onclick="ldcAddPipeline()">+ Add pipeline</button>' +
    list('sources', d.sources, 'Lead sources', 'Where leads come from — used for win-rate and revenue-by-source reports.') +
    list('reasons', d.reasons, 'Lost reasons', 'Asked for whenever a lead is marked lost.') +
    '<div style="margin-top:16px"><label style="font-size:13px"><input type="checkbox"'+(_ldcShowRetired?' checked':'')+' onchange="ldcToggleRetired(this.checked)"> Show retired items</label></div>';
}

function ldcPickCo(co){
  if (typeof ldcLeaveGuard === 'function' && !ldcLeaveGuard(function(){ ldcPickCo(co); })) { var sel = document.getElementById('ldc-co'); if (sel) sel.value = _ldcCo; return; }   // r399
  _ldcCo = co; renderMsLeadsSettings();
}
function ldcToggleRetired(on){ _ldcShowRetired = !!on; _ldcRedraw(); }
// r399: every redraw (a stage rename, ↑↓, retire, a new key…) keeps the unsaved choices at the top — only Save or Discard ends them
function _ldcRedraw(){
  var el = document.getElementById('ms-leads-content'); if (!el || !_ldcData) return;
  var keep = {}; _LDC_SETTING_IDS.forEach(function(id){ var e = document.getElementById(id); if (e) keep[id] = e.type === 'checkbox' ? e.checked : e.value; });
  el.innerHTML = _ldcHTML(coMine());
  Object.keys(keep).forEach(function(id){ var e = document.getElementById(id); if (!e) return; if (e.type === 'checkbox') e.checked = keep[id]; else e.value = keep[id]; });
  if (typeof ldcTechTypeHint === 'function') ldcTechTypeHint();
}
function _ldcAudit(id, oldV, newV, note){ if (typeof auditLog === 'function') auditLog('leads_config_changed', 'lead_config', id, { old: oldV, new: newV, note: note }); }

// One write path for every config change: update, read back, report a refused write honestly.
async function _ldcWrite(table, id, patch){
  var r = await _sb.from(table).update(patch).eq('id', id).eq('owner_co', _ldcCo).select('*');
  if (r.error) { _ldcToast(r.error.code === '23505' ? 'That name is already used in this list.' : ('Not saved: ' + (r.error.message || 'error')), 'error'); return null; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this company\'s Leads settings.', 'error'); return null; }
  return r.data[0];
}
function _ldcReplace(kind, row){ var a = _ldcData[kind]; for (var i = 0; i < a.length; i++) if (a[i].id === row.id) { a[i] = row; return; } }

async function ldcSaveSettings(){
  var s = _ldcData && _ldcData.settings; if (!s) return false;
  var g = function(id){ return document.getElementById(id); };
  var stale = parseInt(g('ldc-stale').value, 10);
  if (!(stale >= 1 && stale <= 365)) { _ldcToast('Untouched days must be between 1 and 365.', 'error'); return false; }
  var patch = { module_enabled: g('ldc-on').checked, reminders_enabled: g('ldc-rem').checked, reminder_hour: parseInt(g('ldc-hour').value, 10),
                time_zone: g('ldc-tz').value, stale_days: stale, dup_check_enabled: g('ldc-dup').checked,
                inbound_enabled: g('ldc-web-on').checked, inbound_assignee: g('ldc-web-who').value || null,
                tech_enabled: g('ldc-tech-on').checked, tech_assignee: g('ldc-tech-who').value || null, tech_bonus_type: g('ldc-tech-type').value === 'percent' ? 'percent' : 'flat',
                tech_bonus_value: parseFloat(g('ldc-tech-val').value || '0') };
  // r398: a bonus is a dollar amount (flat) or a percent of the invoiced job (0–100); 0 = no bonus
  if (!(patch.tech_bonus_value >= 0) || (patch.tech_bonus_type === 'percent' && patch.tech_bonus_value > 100)) {
    _ldcToast(patch.tech_bonus_type === 'percent' ? 'The bonus percent must be between 0 and 100.' : 'The bonus amount can\'t be negative.', 'error'); return false; }
  patch.tech_bonus_value = Math.round(patch.tech_bonus_value * 100) / 100;
  // r391: website leads need someone to go to and a key, or every post would be refused
  if (patch.inbound_enabled && !patch.inbound_assignee) { _ldcToast('Pick who new website leads go to, or turn the website form off.', 'error'); return false; }
  if (patch.inbound_enabled && !s.inbound_key) { _ldcToast('Make a website key first (the 🔑 button), then save.', 'error'); return false; }
  if (patch.tech_enabled && !patch.tech_assignee) { _ldcToast('Pick who tech leads go to, or turn tech referrals off.', 'error'); return false; }
  var r = await _sb.from('lead_settings').update(patch).eq('owner_co', _ldcCo).select('*');
  if (r.error) { _ldcToast('Not saved: ' + (r.error.message || 'error'), 'error'); return false; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this company\'s Leads settings.', 'error'); return false; }
  var old = {}; Object.keys(patch).forEach(function(k){ old[k] = s[k]; });
  _ldcData.settings = r.data[0];
  _ldcAudit(_ldcCo, old, patch, 'Leads settings saved for ' + coShortName(_ldcCo));
  _ldcToast('Leads settings saved');
  _ldcRedraw();
  if (typeof ldApplyNav === 'function') ldApplyNav(true);   // r381: the menu entry follows the module switch
  return true;
}

// r399 (Joe 2026-12-06 11:52 AM: "why is there a Save Leads settings when there's a settings save button at the top?")
// The Leads choices are saved by the page's 💾 Save Settings (top or bottom) when they changed, and leaving the tab or
// switching its company with unsaved changes asks first — nothing is silently thrown away.
var _ldcSkipGuard = false;
function _ldcDirty(){
  if (_ldcSkipGuard) return false;
  var s = _ldcData && _ldcData.settings, g = function(id){ return document.getElementById(id); };
  if (!s || !g('ldc-on') || !document.getElementById('ms-leads-content') || !document.getElementById('ms-leads-content').contains(g('ldc-on'))) return false;
  var chk = function(id, v){ return g(id) ? g(id).checked !== !!v : false; };
  var val = function(id, v){ return g(id) ? String(g(id).value) !== String(v == null ? '' : v) : false; };
  return chk('ldc-on', s.module_enabled) || chk('ldc-rem', s.reminders_enabled) || val('ldc-hour', s.reminder_hour) || val('ldc-tz', s.time_zone) ||
         val('ldc-stale', s.stale_days) || chk('ldc-dup', s.dup_check_enabled) || chk('ldc-web-on', s.inbound_enabled) || val('ldc-web-who', s.inbound_assignee) ||
         chk('ldc-tech-on', s.tech_enabled) || val('ldc-tech-who', s.tech_assignee) || val('ldc-tech-type', s.tech_bonus_type || 'flat') ||
         (g('ldc-tech-val') ? Number(g('ldc-tech-val').value || 0) !== Number(s.tech_bonus_value || 0) : false);
}
// Called by the page's 💾 Save Settings: saves the Leads tab only when it has unsaved changes.
async function ldcSaveIfDirty(){ return _ldcDirty() ? await ldcSaveSettings() : null; }
// Save / Discard / Keep editing — resolves 'save' | 'discard' | 'stay' (✕ and Esc = stay, never a silent loss).
function _ldcAskUnsaved(){
  return new Promise(function(resolve){
    var id = 'ldc-unsaved-modal', prev = document.getElementById(id); if (prev) prev.remove();
    document.body.insertAdjacentHTML('beforeend',
      '<div class="modal-overlay open" id="' + id + '" style="z-index:100000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:460px">' +
      '<div class="modal-head"><h3>Unsaved Leads settings</h3><button class="btn-icon" data-ac="stay" aria-label="Close">&#x2715;</button></div>' +
      '<div class="modal-body"><div style="font-size:14px;color:#334155;line-height:1.5">You changed Leads settings that are not saved yet. Save them now?</div>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;align-items:center;flex-wrap:wrap;margin-top:22px">' +   // r592: two choices + a small leave link
      '<button class="unsaved-discard-link" data-ac="discard" style="margin-right:auto">Leave without saving</button><button class="btn btn-outline" data-ac="stay">Stay on Leads settings</button>' +
      '<button class="btn btn-primary" data-ac="save">Save and Close</button></div></div></div></div>');
    var el = document.getElementById(id);
    var done = function(v){ document.removeEventListener('keydown', esc, true); if (el) el.remove(); resolve(v); };
    var esc = function(e){ if (e.key === 'Escape') { e.stopPropagation(); done('stay'); } };
    document.addEventListener('keydown', esc, true);
    el.addEventListener('click', function(e){ var b = e.target.closest('[data-ac]'); if (b) done(b.getAttribute('data-ac')); });
  });
}
// Returns true when it is fine to go on now; otherwise asks, and on Save (saved OK) or Discard runs retry() once.
function ldcLeaveGuard(retry){
  if (!_ldcDirty()) return true;
  _ldcAskUnsaved().then(async function(choice){
    if (choice === 'stay') return;
    if (choice === 'save' && !(await ldcSaveSettings())) return;   // a refused save keeps them on the tab with the message
    _ldcSkipGuard = true; try { retry(); } finally { _ldcSkipGuard = false; }
  });
  return false;
}
if (typeof window !== 'undefined') { window.ldcSaveIfDirty = ldcSaveIfDirty; window.ldcLeaveGuard = ldcLeaveGuard; }

// ── r391 (4g part 2): website contact form → a lead. Plan: claude/MAP-step4g2-website-form-to-leads-2026-12-05.md ──
// The company's own website keeps its form; a small add-on script also sends each submission to the lead-inbound
// function with this company's key. The key decides the company; who it goes to is this setting (data, never code).
var _LDC_SETTING_IDS = ['ldc-on','ldc-rem','ldc-hour','ldc-tz','ldc-stale','ldc-dup','ldc-web-on','ldc-web-who','ldc-tech-on','ldc-tech-who','ldc-tech-type','ldc-tech-val'];   // every field Save reads
function _ldcInboundUrl(){ return (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : '') + '/functions/v1/lead-inbound'; }
function _ldcWebHTML(s, inp){
  var key = s.inbound_key || '';
  var people = (typeof _ldPeopleOptions === 'function') ? _ldPeopleOptions(s.inbound_assignee || '', _ldcCo) : '';
  return '<div class="ldc-sec">Website form</div>'+
    '<div style="font-size:11px;color:#78909c;margin-bottom:4px">Each contact-form submission on the company website also becomes a lead here, in the first open stage, with source “Website”, a call-back next action for today, and a bell + email to the person below. The website\'s own form keeps working exactly as before.</div>'+
    '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-web-on"'+(s.inbound_enabled?' checked':'')+'> Turn website leads on</label></div>'+
    '<div class="ldc-row"><span style="font-size:13px;min-width:230px">New website leads go to</span>'+
      '<select id="ldc-web-who" style="'+inp+'"><option value="">— pick a person —</option>'+people+'</select></div>'+
    '<div class="ldc-row" style="flex-wrap:wrap"><span style="font-size:13px;min-width:230px">Website key</span>'+
      (key ? '<code id="ldc-web-key" style="font-size:12px;background:#f3f5f8;padding:3px 6px;border-radius:4px">'+_ldcEsc(key)+'</code>'
           : '<span id="ldc-web-key" style="font-size:12px;color:#90a4ae">none yet</span>')+
      '<button class="btn btn-outline btn-sm" onclick="ldcNewWebKey()">🔑 '+(key?'Make a new key':'Make a key')+'</button></div>'+
    (key ? '<div style="font-size:11px;color:#78909c;margin:2px 0 4px">Making a new key stops the old one at once — the website snippet must then be replaced.</div>'+
           '<div style="font-size:13px;margin-top:6px">Snippet for the website (paste once, just before <code>&lt;/body&gt;</code> on the page with the contact form):</div>'+
           '<textarea id="ldc-web-snip" readonly style="width:100%;height:120px;font-family:monospace;font-size:11px;border:1px solid #e0e7ef;border-radius:6px;padding:6px;margin-top:4px">'+_ldcEsc(_ldcWebSnippet(key))+'</textarea>'+
           '<button class="btn btn-outline btn-sm" style="margin-top:4px;margin-right:8px" onclick="ldcCopyWebSnippet()">📋 Copy snippet</button>'
         : '');
}
// r398 — TECH REFERRALS (Joe 2026-12-06). Who receives leads techs send from 💡 My Leads, and the referral bonus: ONE type per
// company — a fixed $ earned when the lead's job STARTS (its work order leaves a "Not started" status, rule 80), or a % of
// the job earned per invoice when it is sent/paid (pre-tax). Taken back automatically if voided before it is paid. Earned
// bonuses show on each person's Payroll card; Mark Processed marks them paid. All data — nothing about TCSS is in code.
function _ldcTechHTML(s, inp){
  var people = (typeof _ldPeopleOptions === 'function') ? _ldPeopleOptions(s.tech_assignee || '', _ldcCo) : '';
  var pct = s.tech_bonus_type === 'percent';
  return '<div class="ldc-sec">Tech referrals (💡 My Leads)</div>'+
    '<div style="font-size:11px;color:#78909c;margin-bottom:4px">Anyone with the “Give Us a Lead” permission can send a lead from 💡 My Leads or from a work order (“💡 Spotted more work”). It lands in the first open stage with source “Tech referral”, a call-back next action for today, and a bell to the person below. The tech gets a bell when it is quoted, won or closed, and sees status only — never prices. Turning it off keeps the person and bonus below for when you turn it back on.</div>'+
    // r399 (Joe 11:52 AM): an explicit on/off switch, like the website form — off no longer means "blank the person"
    '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-tech-on"'+(s.tech_enabled?' checked':'')+'> Turn tech referrals on</label></div>'+
    '<div class="ldc-row"><span style="font-size:13px;min-width:230px">Tech leads go to</span>'+
      '<select id="ldc-tech-who" style="'+inp+'"><option value="">— pick a person —</option>'+people+'</select></div>'+
    '<div class="ldc-row" style="flex-wrap:wrap"><span style="font-size:13px;min-width:230px">Referral bonus</span>'+
      '<select id="ldc-tech-type" style="'+inp+'" onchange="ldcTechTypeHint()">'+
        '<option value="flat"'+(pct?'':' selected')+'>A fixed amount — earned when the job starts</option>'+
        '<option value="percent"'+(pct?' selected':'')+'>A percent of the job — earned when invoiced</option></select>'+
      '<input type="number" id="ldc-tech-val" min="0" step="0.01" value="'+(Number(s.tech_bonus_value)||0)+'" style="'+inp+';width:100px!important;min-height:0">'+
      ' <span id="ldc-tech-unit" style="font-size:13px">'+(pct?'% of the pre-tax invoice':'dollars')+'</span></div>'+
    '<div style="font-size:11px;color:#78909c;margin:2px 0 8px">0 = no bonus. Earned bonuses appear on each person\'s Payroll card for that pay period and are marked paid when payroll is marked processed. If the work order or invoice is voided before it is paid, the bonus is taken back automatically.</div>';
}
function ldcTechTypeHint(){
  var t = document.getElementById('ldc-tech-type'), u = document.getElementById('ldc-tech-unit');
  if (t && u) u.textContent = t.value === 'percent' ? '% of the pre-tax invoice' : 'dollars';
}
if (typeof window !== 'undefined') window.ldcTechTypeHint = ldcTechTypeHint;
function _ldcWebSnippet(key){
  return '<!-- ProBid: also send this website\'s contact form to ProBid Leads. Keeps the form\'s own sending as is. -->\n'+
    '<script>(function(){var U=' + JSON.stringify(_ldcInboundUrl()) + ',K=' + JSON.stringify(key) + ';\n'+
    'document.querySelectorAll("form").forEach(function(f){if(!f.querySelector("input[type=email],input[name*=mail i]"))return;\n'+
    ' var h=document.createElement("input");h.type="text";h.name="probid_hp";h.tabIndex=-1;h.autocomplete="off";h.setAttribute("aria-hidden","true");\n'+
    ' h.style.cssText="position:absolute;left:-9999px;width:1px;height:1px;opacity:0";f.appendChild(h);var last=0;\n'+
    ' f.addEventListener("submit",function(){if(Date.now()-last<30000)return;last=Date.now();var o={};\n'+
    '  new FormData(f).forEach(function(v,k){if(typeof v==="string"&&k!=="probid_hp"&&!/pass|card|cvv/i.test(k))o[k]=v;});\n'+
    '  try{fetch(U,{method:"POST",keepalive:true,headers:{"Content-Type":"text/plain"},body:JSON.stringify({key:K,page:location.href,hp:h.value,fields:o})});}catch(e){}\n'+
    ' },true);});})();</' + 'script>';
}
async function ldcNewWebKey(){
  var s = _ldcData && _ldcData.settings; if (!s) return;
  if (s.inbound_key && !(await showConfirm('Make a new website key?\nThe old key stops working right away, so the snippet on the website must be replaced.', { title: 'New website key', okLabel: 'Make a new key', danger: true }))) return;
  var b = new Uint8Array(18); crypto.getRandomValues(b);
  var key = Array.from(b, function(x){ return ('0' + x.toString(16)).slice(-2); }).join('');
  var r = await _sb.from('lead_settings').update({ inbound_key: key }).eq('owner_co', _ldcCo).select('*');
  if (r.error) { _ldcToast('Not saved: ' + (r.error.message || 'error'), 'error'); return; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this company\'s Leads settings.', 'error'); return; }
  _ldcAudit(_ldcCo, s.inbound_key ? 'old key' : null, 'new key', 'Website lead key ' + (s.inbound_key ? 'replaced' : 'made') + ' for ' + coShortName(_ldcCo));
  _ldcData.settings = r.data[0];
  _ldcToast(s.inbound_key ? 'New key made — replace the snippet on the website' : 'Key made — copy the snippet below');
  // r393/r396: the redraw must not throw away ANY choice on this screen that isn't saved yet — r393 kept only the website
  // switch + person, and Joe's "Turn on the Leads module" tick was lost on prod (2026-12-05 11 PM).
  _ldcRedraw();   // r399: _ldcRedraw itself keeps every unsaved choice (_LDC_SETTING_IDS)
}
function ldcCopyWebSnippet(){
  var t = document.getElementById('ldc-web-snip'); if (!t) return;
  var done = function(){ _ldcToast('Snippet copied'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t.value).then(done, function(){ t.select(); document.execCommand('copy'); done(); });
  else { t.select(); document.execCommand('copy'); done(); }
}

async function ldcRename(kind, id, input){
  var row = _ldcData[kind].find(function(x){ return x.id === id; }); if (!row) return;
  var v = String(input.value || '').trim();
  if (!v) { _ldcToast('A name can\'t be blank.', 'error'); input.value = row.label; return; }
  if (v === row.label) return;
  var saved = await _ldcWrite(_LDC_TABLES[kind], id, { label: v });
  if (!saved) { input.value = row.label; return; }
  _ldcAudit(id, row.label, v, 'Renamed "' + row.label + '" to "' + v + '" (' + kind + ', ' + coShortName(_ldcCo) + ')');
  _ldcReplace(kind, saved);
  _ldcToast('Saved');
}

// A pipeline must keep at least one ACTIVE open, won and lost stage, or leads could not move through it.
function _ldcStagesOk(pipelineId, stages){
  var act = stages.filter(function(x){ return x.pipeline_id === pipelineId && x.is_active; });
  return ['open','won','lost'].every(function(k){ return act.some(function(x){ return x.kind === k; }); });
}

async function ldcSetKind(id, sel){
  var row = _ldcData.stages.find(function(x){ return x.id === id; }); if (!row) return;
  var k = sel.value; if (k === row.kind) return;
  if (k !== 'open' && _ldcIsQuoteStage(id)) { _ldcToast('This is the pipeline\'s "when a quote is created" stage — pick a different one below first.', 'error'); sel.value = row.kind; return; }   // r384
  var trial = _ldcData.stages.map(function(x){ return x.id === id ? Object.assign({}, x, { kind: k }) : x; });
  if (row.is_active && !_ldcStagesOk(row.pipeline_id, trial)) { _ldcToast('A pipeline needs at least one open, one won and one lost stage.', 'error'); sel.value = row.kind; return; }
  var saved = await _ldcWrite('lead_stages', id, { kind: k });
  if (!saved) { sel.value = row.kind; return; }
  _ldcAudit(id, row.kind, k, 'Stage "' + row.label + '" now means ' + k + ' (' + coShortName(_ldcCo) + ')');
  _ldcReplace('stages', saved);
  _ldcToast('Saved');
}

async function ldcRetire(kind, id, on){
  if (_ldcBusy) return;
  var row = _ldcData[kind].find(function(x){ return x.id === id; }); if (!row) return;
  if (kind === 'stages' && !on && _ldcIsQuoteStage(id)) { _ldcToast('This is the pipeline\'s "when a quote is created" stage — pick a different one first.', 'error'); return; }   // r384
  if (kind === 'stages' && !on) {
    var trial = _ldcData.stages.map(function(x){ return x.id === id ? Object.assign({}, x, { is_active: false }) : x; });
    if (!_ldcStagesOk(row.pipeline_id, trial)) { _ldcToast('A pipeline needs at least one open, one won and one lost stage.', 'error'); return; }
  }
  if (kind === 'pipelines' && !on && _ldcData.pipelines.filter(function(p){ return p.is_active; }).length <= 1) { _ldcToast('Keep at least one pipeline.', 'error'); return; }
  _ldcBusy = true;
  try {
    var saved = await _ldcWrite(_LDC_TABLES[kind], id, { is_active: !!on });
    if (!saved) return;
    _ldcAudit(id, { active: row.is_active }, { active: !!on }, (on ? 'Restored "' : 'Retired "') + row.label + '" (' + kind + ', ' + coShortName(_ldcCo) + ')');
    _ldcReplace(kind, saved);
    _ldcToast(on ? 'Restored' : 'Retired');
    _ldcRedraw();
  } finally { _ldcBusy = false; }
}

// Move = swap sort_order with the neighbour in the same list (same pipeline for stages).
async function ldcMove(kind, id, dir){
  if (_ldcBusy) return;
  var row = _ldcData[kind].find(function(x){ return x.id === id; }); if (!row) return;
  var sib = _ldcData[kind].filter(function(x){ return (kind !== 'stages' || x.pipeline_id === row.pipeline_id) && (_ldcShowRetired || x.is_active); })
                          .sort(function(a, b){ return a.sort_order - b.sort_order; });
  var i = sib.findIndex(function(x){ return x.id === id; }), j = i + dir;
  if (j < 0 || j >= sib.length) return;
  var other = sib[j], a = row.sort_order, b = other.sort_order;
  if (a === b) b = a + dir;   // equal orders: give them distinct values
  _ldcBusy = true;
  try {
    var s1 = await _ldcWrite(_LDC_TABLES[kind], row.id, { sort_order: b }); if (!s1) return;
    var s2 = await _ldcWrite(_LDC_TABLES[kind], other.id, { sort_order: a });
    _ldcReplace(kind, s1); if (s2) _ldcReplace(kind, s2);
    _ldcAudit(row.id, { position: a }, { position: b }, 'Moved "' + row.label + '" ' + (dir < 0 ? 'up' : 'down') + ' (' + kind + ', ' + coShortName(_ldcCo) + ')');   // r381
    _ldcData[kind].sort(function(x, y){ return x.sort_order - y.sort_order; });
    _ldcRedraw();
  } finally { _ldcBusy = false; }
}

async function ldcAdd(kind, pipelineId){
  var label = await showPrompt(kind === 'stages' ? 'Add stage' : (kind === 'sources' ? 'Add lead source' : 'Add lost reason'), 'Name', { placeholder: '' });
  label = String(label || '').trim(); if (!label) return;
  var rows = _ldcData[kind].filter(function(x){ return kind !== 'stages' || x.pipeline_id === pipelineId; });
  var next = rows.reduce(function(m, x){ return Math.max(m, x.sort_order || 0); }, 0) + 1;
  var rec = { owner_co: _ldcCo, label: label, sort_order: next };
  if (kind === 'stages') {
    rec.pipeline_id = pipelineId; rec.kind = 'open';   // placed before the first won/lost stage by _ldcRenumber below
  }
  var r = await _sb.from(_LDC_TABLES[kind]).insert(rec).select('*');
  if (r.error) { _ldcToast(r.error.code === '23505' ? 'That name is already used in this list.' : ('Not saved: ' + (r.error.message || 'error')), 'error'); return; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this company\'s Leads settings.', 'error'); return; }
  _ldcData[kind].push(r.data[0]);
  _ldcAudit(r.data[0].id, null, label, 'Added "' + label + '" (' + kind + ', ' + coShortName(_ldcCo) + ')');
  if (kind === 'stages') await _ldcRenumber(pipelineId, r.data[0].id);
  _ldcToast('Added');
  _ldcRedraw();
}

// Put a newly added open stage just before the first won/lost stage, then renumber 1..n (only rows whose number changes).
async function _ldcRenumber(pipelineId, newId){
  var st = _ldcData.stages.filter(function(x){ return x.pipeline_id === pipelineId; });
  var nw = st.find(function(x){ return x.id === newId; });
  var rest = st.filter(function(x){ return x.id !== newId; }).sort(function(a, b){ return a.sort_order - b.sort_order; });
  var at = rest.findIndex(function(x){ return x.kind !== 'open'; }); if (at < 0) at = rest.length;
  rest.splice(at, 0, nw);
  for (var i = 0; i < rest.length; i++) {
    if (rest[i].sort_order !== i + 1) { var s = await _ldcWrite('lead_stages', rest[i].id, { sort_order: i + 1 }); if (s) _ldcReplace('stages', s); }
  }
  _ldcData.stages.sort(function(x, y){ return x.sort_order - y.sort_order; });
}

// A new pipeline starts as a copy of this company's first active pipeline's stages (labels + meaning), so no stage
// names are written into code; they are renamed here afterwards.
// r384 (4e): the "move the lead here when a quote is created" stage of a pipeline (open stages only; the database checks too)
function _ldcIsQuoteStage(stageId){ return !!(_ldcData && _ldcData.pipelines.some(function(p){ return p.quote_stage_id === stageId; })); }
async function ldcSetQuoteStage(pipeId, sel){
  var p = _ldcData.pipelines.find(function(x){ return x.id === pipeId; }); if (!p) return;
  var v = sel.value || null; if (v === (p.quote_stage_id || null)) return;
  var saved = await _ldcWrite('lead_pipelines', pipeId, { quote_stage_id: v });
  if (!saved) { sel.value = p.quote_stage_id || ''; return; }
  var lbl = function(id){ var x = _ldcData.stages.find(function(y){ return y.id === id; }); return x ? x.label : '(none)'; };
  _ldcAudit(pipeId, lbl(p.quote_stage_id), lbl(v), 'Pipeline "' + p.label + '": when a quote is created, move the lead to ' + lbl(v) + ' (' + coShortName(_ldcCo) + ')');
  _ldcReplace('pipelines', saved);
  _ldcToast('Saved');
}

async function ldcAddPipeline(){
  var label = await showPrompt('Add pipeline', 'Name (e.g. a separate line of business)', { placeholder: '' });
  label = String(label || '').trim(); if (!label) return;
  var src = _ldcData.pipelines.filter(function(p){ return p.is_active; }).sort(function(a, b){ return a.sort_order - b.sort_order; })[0];
  var tmpl = src ? _ldcData.stages.filter(function(x){ return x.pipeline_id === src.id && x.is_active; }).sort(function(a, b){ return a.sort_order - b.sort_order; }) : [];
  if (!tmpl.length || !['open','won','lost'].every(function(k){ return tmpl.some(function(x){ return x.kind === k; }); })) { _ldcToast('Set up a working pipeline first — the new one copies its stages.', 'error'); return; }
  var next = _ldcData.pipelines.reduce(function(m, x){ return Math.max(m, x.sort_order || 0); }, 0) + 1;
  var code = 'p' + Date.now().toString(36);
  var r = await _sb.from('lead_pipelines').insert({ owner_co: _ldcCo, code: code, label: label, sort_order: next }).select('*');
  if (r.error) { _ldcToast('Not saved: ' + (r.error.message || 'error'), 'error'); return; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this company\'s Leads settings.', 'error'); return; }
  var p = r.data[0]; _ldcData.pipelines.push(p);
  var ins = await _sb.from('lead_stages').insert(tmpl.map(function(x, i){ return { owner_co: _ldcCo, pipeline_id: p.id, label: x.label, kind: x.kind, sort_order: i + 1 }; })).select('*');
  if (ins.error || !ins.data || !ins.data.length) { _ldcToast('Pipeline added, but its stages could not be copied: ' + ((ins.error && ins.error.message) || 'not saved'), 'error'); }
  else {
    ins.data.forEach(function(x){ _ldcData.stages.push(x); });
    // r384: carry the template's "when a quote is created" stage over (matched by position in the copied list)
    var qi = src.quote_stage_id ? tmpl.findIndex(function(x){ return x.id === src.quote_stage_id; }) : -1;
    var qs = qi >= 0 ? ins.data.find(function(x){ return x.sort_order === qi + 1; }) : null;
    if (qs) { var sp = await _ldcWrite('lead_pipelines', p.id, { quote_stage_id: qs.id }); if (sp) _ldcReplace('pipelines', sp); }
  }
  _ldcAudit(p.id, null, label, 'Added pipeline "' + label + '" (' + coShortName(_ldcCo) + ')');
  _ldcToast('Pipeline added');
  _ldcRedraw();
}

// ============================================================
// r381 (step 4c) — THE LEADS PAGE: board per pipeline, list, lead form, activity timeline, assign/reassign, delete.
// Visibility is decided by the DATABASE (rule 71: company scope + own-only + page.leads). This code only draws what the
// database returns and reads back every write. Leads are loaded by direct query (never the localStorage sync).
// The page and its menu entry exist only where a company the person works in has switched the module on.
// ============================================================

var _ld = { cos: [], settings: [], pipes: [], stages: [], sources: [], reasons: [], leads: [], co: null, pipe: null,
            view: 'board', status: 'open', q: '', person: '', loaded: false, dragId: null };
var _ldEnabledCos = null;   // companies (of mine) with the module switched on; null = not checked yet

function _ldMine(){ var m = (typeof coMine === 'function') ? coMine() : { list: [] }; return m.list || []; }
function _ldIsOwner(){ return typeof _currentUser !== 'undefined' && _currentUser && _currentUser.role === 'owner'; }
function _ldCan(k){ return typeof hasPermission === 'function' && hasPermission(k); }
function _ldMoney(n){ n = Number(n); if (!isFinite(n) || !n) return ''; return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 }); }
function _ldDateLbl(d){ if (!d) return ''; return (typeof formatDate === 'function') ? formatDate(d) : d; }
function _ldTimeLbl(t){ if (!t) return ''; var p = String(t).split(':'); var h = +p[0], ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12; return h + ':' + (p[1] || '00') + ' ' + ap; }
function _ldToday(){ return (typeof getTodayISO === 'function') ? getTodayISO() : new Date().toISOString().slice(0, 10); }

// Which of my companies have the module on. Owners can work in every company the database lets them see.
async function ldEnabledCompanies(force){
  if (_ldEnabledCos && !force) return _ldEnabledCos;
  if (typeof _sb === 'undefined' || !_sb) return [];
  var r = await _sb.from('lead_settings').select('owner_co,module_enabled');
  if (r.error || !Array.isArray(r.data)) return _ldEnabledCos || [];
  var mine = _ldMine();
  _ldEnabledCos = r.data.filter(function(s){ return s.module_enabled && (_ldIsOwner() || mine.indexOf(s.owner_co) >= 0); })
                        .map(function(s){ return s.owner_co; });
  return _ldEnabledCos;
}

// Menu entry: shown only with page.leads AND at least one of my companies having the module on.
async function ldApplyNav(force){
  var el = document.querySelector('.nav-item[data-page="leads"]'); if (!el) return;
  var cos = _ldCan('page.leads') ? await ldEnabledCompanies(force) : [];
  el._ldBoard = cos.length > 0;   // r655: tlkApplyNav may still show this item for lead givers
  if (cos.length) el.style.removeProperty('display'); else el.style.setProperty('display', 'none', 'important');
  var g = el.closest('.nav-group');
  if (g) { var any = Array.prototype.some.call(g.querySelectorAll('.nav-item[data-page]'), function(x){ return x.style.display !== 'none'; }); g.style.display = any ? '' : 'none'; }
  if (typeof renderMobileNav === 'function') renderMobileNav();   // r388: a starred Leads page follows the module switch on the phone bar too
  if (typeof tlkApplyNav === 'function') tlkApplyNav(force);   // r398: 💡 My Leads follows the same switch + the tech-leads person
}

// r610 (story run 12/20): a manager's board went stale while the estimator moved the lead (Quoted, Won) — it only
// refreshed on ↻. Now the open Leads page re-reads quietly when the tab comes back into view and every 2 minutes, never
// while a lead window is open, a card is being dragged, or the Reports view is showing (that one runs on demand).
var _ldAutoAt = 0;
async function _ldQuietRefresh(){
  var pg = document.getElementById('leads-body');
  if (!pg || !pg.offsetParent || !_ld.loaded || document.hidden) return;
  if (document.getElementById('modal-ld') || _ld.dragId || _ld.view === 'reports') return;
  if (Date.now() - _ldAutoAt < 20000) return;
  _ldAutoAt = Date.now();
  var keep = { co: _ld.co, pipe: _ld.pipe, person: _ld.person };
  var ok = await ldLoad(); if (!ok) return;
  _ld.co = keep.co; _ld.pipe = keep.pipe; _ld.person = keep.person;
  if (!document.getElementById('modal-ld') && _ld.view !== 'reports') { if (_ld.status === 'trash') return; _ldRedrawView(); }
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) _ldQuietRefresh(); });
  setInterval(_ldQuietRefresh, 120000);
}
async function renderLeadsPage(){
  var el = document.getElementById('leads-body'); if (!el) return;
  el.innerHTML = '<div style="color:#90a4ae;font-size:13px;padding:20px">Loading leads…</div>';
  var btn = document.getElementById('ld-new-btn'); if (btn) btn.style.display = 'none';
  var ok = await ldLoad();
  if (!ok) return;
  if (btn && _ldCan('lead.edit')) btn.style.display = '';
  _ldDraw();
}

async function ldLoad(){
  var el = document.getElementById('leads-body');
  var cos = await ldEnabledCompanies(true);
  if (!cos.length) { if (el) el.innerHTML = '<div style="padding:24px;color:#607d8b;font-size:14px">The Leads module is switched off for your company. An owner can turn it on in Settings → Leads.</div>'; return false; }
  var q = function(t){ return _sb.from(t).select('*').in('owner_co', cos); };
  var r = await Promise.all([ q('lead_settings'), q('lead_pipelines').order('sort_order'), q('lead_stages').order('sort_order'),
    q('lead_sources').order('sort_order'), q('lead_lost_reasons').order('sort_order'),
    q('leads').is('deleted_at', null).order('updated_at', { ascending: false }).limit(5000) ]);
  var err = r.find(function(x){ return x.error; });
  if (err) { if (el) el.innerHTML = '<div style="padding:24px;color:#c62828;font-size:14px">Could not load leads: ' + _ldcEsc(err.error.message || 'error') + '. Check the connection and try again.</div>'; return false; }
  _ld.cos = cos; _ld.settings = r[0].data || []; _ld.pipes = r[1].data || []; _ld.stages = r[2].data || [];
  _ld.sources = r[3].data || []; _ld.reasons = r[4].data || []; _ld.leads = r[5].data || [];
  if (!_ld.co || cos.indexOf(_ld.co) < 0) { var home = (typeof coMine === 'function') ? coMine().home : null; _ld.co = cos.indexOf(home) >= 0 ? home : cos[0]; }
  var ps = _ldPipes(_ld.co);
  if (!_ld.pipe || !ps.some(function(p){ return p.id === _ld.pipe; })) _ld.pipe = ps.length ? ps[0].id : null;
  _ld.loaded = true;
  if (typeof coLoadPeople === 'function') { try { await coLoadPeople(); } catch(e){} }
  await ldLoadPeopleCompanies();
  return true;
}

function _ldPipes(co){ return _ld.pipes.filter(function(p){ return p.owner_co === co && p.is_active; }).sort(function(a, b){ return a.sort_order - b.sort_order; }); }
function _ldStagesOf(pipeId, inclId){ return _ld.stages.filter(function(s){ return s.pipeline_id === pipeId && (s.is_active || s.id === inclId); }).sort(function(a, b){ return a.sort_order - b.sort_order; }); }
function _ldStage(id){ return _ld.stages.find(function(s){ return s.id === id; }) || null; }
function _ldLabel(list, id){ var x = list.find(function(y){ return y.id === id; }); return x ? x.label : ''; }
function _ldPerson(id){ return (typeof coPersonName === 'function' ? coPersonName(id) : '') || ''; }

// r609 (Joe 12/20): the people whose leads this person can see in the company on screen (row security decides what is loaded).
// The Assigned-to filter shows only when that is more than one person — an own-only estimator never sees it.
function _ldVisiblePeople(){
  var ids = {}; _ld.leads.forEach(function(l){ if (l.owner_co === _ld.co && l.assigned_to) ids[l.assigned_to] = 1; });
  return Object.keys(ids).map(function(id){ return { id: id, name: _ldPerson(id) || '(someone no longer active)' }; })
    .sort(function(a, b){ return a.name.localeCompare(b.name); });
}
function ldSetPerson(p){ _ld.person = p || ''; _ldRedrawView(); }
function _ldFiltered(){
  var q = _ld.q.trim().toLowerCase();
  return _ld.leads.filter(function(l){
    if (l.owner_co !== _ld.co || l.pipeline_id !== _ld.pipe) return false;
    if (_ld.drill && !_ld.drill.test(l)) return false;   // r386: a report row's leads
    if (_ld.person && (l.assigned_to || '') !== _ld.person) return false;   // r609: Assigned-to filter
    if (!q) return true;
    return [l.title, l.description, l.company_name, l.contact_name, l.contact_email, l.contact_phone, l.service_interest, l.site_address, _ldPerson(l.assigned_to)]
      .some(function(v){ return v && String(v).toLowerCase().indexOf(q) >= 0; });
  });
}

function _ldDraw(){
  var el = document.getElementById('leads-body'); if (!el) return;
  var sel = 'padding:6px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:13px;width:auto;min-height:0';
  var ps = _ldPipes(_ld.co);
  var bar = '<div class="ld-bar" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;background:#fff;border-radius:12px;box-shadow:0 3px 10px rgba(0,0,0,.07);padding:10px 12px">' +   // r614: toolbar in a white card like Work Orders
    (_ld.cos.length > 1 ? '<label style="font-size:13px;font-weight:700;color:#455a64">Company <select id="ld-co" onchange="ldSetCo(this.value)" style="' + sel + '">' +
        _ld.cos.map(function(c){ return '<option value="' + _ldcEsc(c) + '"' + (c === _ld.co ? ' selected' : '') + '>' + _ldcEsc(coShortName(c)) + '</option>'; }).join('') + '</select></label>' : '') +
    (ps.length > 1 ? '<label style="font-size:13px;font-weight:700;color:#455a64">Pipeline <select id="ld-pipe" onchange="ldSetPipe(this.value)" style="' + sel + '">' +
        ps.map(function(p){ return '<option value="' + p.id + '"' + (p.id === _ld.pipe ? ' selected' : '') + '>' + _ldcEsc(p.label) + '</option>'; }).join('') + '</select></label>' : '') +
    '<div style="display:inline-flex;border:1px solid #cfd8dc;border-radius:6px;overflow:hidden">' +
      ['board', 'list', 'reports'].map(function(v){ return '<button class="btn btn-sm" style="border:none;border-radius:0;' + (_ld.view === v ? 'background:#1565c0;color:#fff' : 'background:#fff;color:#455a64') + '" onclick="ldSetView(\'' + v + '\')">' + (v === 'board' ? '▦ Board' : v === 'list' ? '☰ List' : '📊 Reports') + '</button>'; }).join('') + '</div>' +
    (_ld.view === 'list' ? '<select onchange="ldSetStatus(this.value)" style="' + sel + '">' + [['open', 'Open'], ['won', 'Won'], ['lost', 'Lost'], ['all', 'All']].concat(_ldCan('lead.delete') ? [['trash', '🗑 Trash']] : []).map(function(s){ return '<option value="' + s[0] + '"' + (_ld.status === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select>' : '') +
    (_ld.view === 'list' && _ld.drill ? '<span style="font-size:12px;background:#e3f2fd;color:#1565c0;border-radius:12px;padding:3px 10px">' + _ldcEsc(_ld.drill.label) + ' <a href="javascript:void(0)" onclick="ldClearDrill()" style="color:#c62828;text-decoration:none;font-weight:700">✕</a></span>' : '') +   // r386: from a report row
    (_ld.view !== 'reports' && _ldVisiblePeople().length > 1 ? '<select id="ld-person" aria-label="Assigned to" onchange="ldSetPerson(this.value)" style="' + sel + '"><option value="">Everyone</option>' +
        _ldVisiblePeople().map(function(p){ return '<option value="' + p.id + '"' + (p.id === _ld.person ? ' selected' : '') + '>' + _ldcEsc(p.name) + '</option>'; }).join('') + '</select>' : '') +
    (_ld.view !== 'reports' ? '<input id="ld-q" placeholder="Search leads…" value="' + _ldcEsc(_ld.q) + '" oninput="ldSearch(this.value)" style="' + sel + ';min-width:200px">' : '') +
    '<button class="btn btn-outline btn-sm" onclick="renderLeadsPage()" title="Reload from the server">↻</button>' +
  '</div>';
  if (!_ld.pipe) { el.innerHTML = bar + '<div style="padding:20px;color:#607d8b">This company has no active pipeline. An owner can add one in Settings → Leads.</div>'; return; }
  el.innerHTML = bar + '<div id="ld-view">' + _ldViewHTML() + '</div>';
  if (_ld.view === 'reports') ldRunReport();
}
function _ldViewHTML(){ return _ld.view === 'board' ? _ldBoardHTML() : _ld.view === 'list' ? _ldListHTML() : _ldReportShellHTML(); }
function _ldRedrawView(){ var v = document.getElementById('ld-view'); if (!v) return; if (_ld.view === 'reports') return; v.innerHTML = _ldViewHTML(); }   // the report reloads only on demand
function ldSetCo(c){ _ld.co = c; _ld.drill = null; _ld.person = ''; var ps = _ldPipes(c); _ld.pipe = ps.length ? ps[0].id : null; _ldDraw(); }
function ldSetPipe(p){ _ld.pipe = p; _ld.drill = null; _ldDraw(); }
function ldSetView(v){ _ld.view = v; _ld.drill = null; _ldDraw(); }   // r386: a report drill-down ends when the view changes
function ldSetStatus(s){ _ld.status = s; if (s === 'trash') { _ldLoadTrash(); return; } _ldRedrawView(); }
function ldSearch(q){ _ld.q = q || ''; _ldRedrawView(); }

// r614 (Joe picked look C, 12/20): stage colour from the stage's kind and position — never a company value (rule 7).
var _LD_OPEN_COLORS = [['#78909c','#eceff1'], ['#1e88e5','#e3f2fd'], ['#00897b','#e0f2f1'], ['#7b1fa2','#f3e5f5'], ['#ef6c00','#fff3e0'], ['#5e35b1','#ede7f6'], ['#00838f','#e0f7fa'], ['#6d4c41','#efebe9']];
function _ldStageColor(s, openIdx){
  if (s.kind === 'won') return ['#2e7d32', '#e8f5e9'];
  if (s.kind === 'lost') return ['#c62828', '#ffebee'];
  return _LD_OPEN_COLORS[(openIdx || 0) % _LD_OPEN_COLORS.length];
}
// r617: the same colour for a stage everywhere (strip, column header, lead window stage bar) — by its place in its own pipeline.
function _ldStageColorById(id){
  var s = _ldStage(id); if (!s) return ['#78909c', '#eceff1'];
  var openIdx = 0, list = _ldStagesOf(s.pipeline_id, s.id);
  for (var i = 0; i < list.length && list[i].id !== s.id; i++) if (list[i].kind === 'open') openIdx++;
  return _ldStageColor(s, openIdx);
}
function _ldAddDay(iso, n){ var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _ldPill(bg, fg, text, title){ return '<div style="margin-top:2px"><span' + (title ? ' title="' + _ldcEsc(title) + '"' : '') + ' style="display:inline-block;background:' + bg + ';color:' + fg + ';border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700;line-height:1.35">' + text + '</span></div>'; }

function _ldCardHTML(l){
  var today = _ldToday(), due = l.status === 'open' ? l.next_action_date : null, overdue = due && due < today;   // r610: a closed lead shows no next step
  var soon = due && !overdue && due <= _ldAddDay(today, 1);
  var who = _ldPerson(l.assigned_to);
  var dueTxt = due ? _ldcEsc(_ldDateLbl(due)) + (l.next_action_time ? ' ' + _ldTimeLbl(l.next_action_time) : '') + (l.next_action_note ? ' · ' + _ldcEsc(l.next_action_note) : '') : '';
  return '<div class="ld-card" draggable="' + (_ldCan('lead.edit') ? 'true' : 'false') + '" ondragstart="ldDragStart(event,\'' + l.id + '\')" ondragend="ldDragEnd()" onclick="ldOpen(\'' + l.id + '\')" ' +
    'style="background:#fff;border:1px solid rgba(13,27,42,.04);border-radius:12px;padding:12px;margin-bottom:8px;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.07);display:flex;flex-direction:column;gap:5px">' +
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px"><div style="font-weight:700;font-size:13px;color:#0d1b2a;line-height:1.3;min-width:0">' + _ldcEsc(l.title || l.company_name || '(untitled)') + '</div>' +
      '<div style="display:flex;align-items:center;gap:2px;flex:0 0 auto">' +
      (who ? '<span class="ld-card-who" title="Assigned to ' + _ldcEsc(who) + '" style="width:24px;height:24px;border-radius:50%;background:#1565c0;color:#fff;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center">' + _ldcEsc(_ldInitials(who)) + '</span>' : '') +
      (_ldCan('lead.delete') ? '<button type="button" class="ld-card-trash" title="Trash — junk, no reason needed (Undo, or restore from Trash)" aria-label="Trash this lead" onclick="event.stopPropagation();ldTrash(\'' + l.id + '\')" style="flex:0 0 auto;border:0;background:transparent;cursor:pointer;font-size:14px;line-height:1;padding:2px;opacity:.55">🗑</button>' : '') + '</div></div>' +
    (l.description ? '<div style="font-size:12px;color:#607080;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + _ldcEsc(l.description) + '</div>' : '') +
    (l.company_name && l.title ? '<div style="font-size:12px;color:#455a64">' + _ldcEsc(l.company_name) + '</div>' : '') +
    '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:6px;font-size:12px"><span style="color:#37474f;min-width:0">' + _ldcEsc(l.contact_name || '') + '</span>' +
      '<b style="color:#0d1b2a;font-size:14px;white-space:nowrap">' + _ldcEsc(_ldMoney(l.est_value)) + '</b></div>' +
    (_ldLinks(l).length ? '<div>' + _ldLinksHTML(l, true) + '</div>' : '') +   // r384: where the work went
    (due ? _ldPill(overdue ? '#ffebee' : soon ? '#fff3e0' : '#e8f0fe', overdue ? '#b71c1c' : soon ? '#b45309' : '#1557b0', (overdue ? 'Overdue · ' : '') + dueTxt, 'Next step') : '') +
    (!due && l.status === 'open' ? _ldPill('#fff3e0', '#b45309', '⚠ No next step') : '') +   // r608: nothing scheduled = easy to forget
    (l.status === 'lost' && l.lost_reason_id ? _ldPill('#ffebee', '#b71c1c', 'Lost — ' + _ldcEsc(_ldLabel(_ld.reasons, l.lost_reason_id) || 'reason set'), l.lost_note || '') : '') +
    (_ldNeedsReason(l) ? '<div style="margin-top:2px"><a href="javascript:void(0)" onclick="event.stopPropagation();ldPickLostReason(\'' + l.id + '\')" style="font-size:11px;font-weight:700;color:#e65100">⚠ Why lost? Pick a reason</a>' + (l.lost_note ? '<div style="font-size:11px;color:#8d6e63">' + _ldcEsc(l.lost_note) + '</div>' : '') + '</div>' : '') +
  '</div>';
}

var _LD_CLOSED_DAYS = 30;
function _ldRecentClose(l){ var t = Date.parse(l.stage_changed_at || l.updated_at || ''); return !isFinite(t) || (Date.now() - t) <= _LD_CLOSED_DAYS * 86400000; }
function _ldBoardHTML(){
  var st = _ldStagesOf(_ld.pipe), rows = _ldFiltered();
  var canNew = _ldCan('lead.edit'), openIdx = 0;
  var cols = st.map(function(s){
    var items = rows.filter(function(l){ return l.stage_id === s.id && (s.kind === 'open' || _ldRecentClose(l)); });   // r608: closed columns = last 30 days
    var sum = items.reduce(function(a, l){ return a + (Number(l.est_value) || 0); }, 0);
    return { s: s, items: items, sum: sum, c: _ldStageColor(s, s.kind === 'open' ? openIdx++ : 0) };
  });
  var W = 'flex:0 0 240px;min-width:0';
  // r614: one sideways scroller holds the stage $ strip and the columns, so they line up and move together
  return '<div class="ld-board" ondragover="ldDragEdge(event)" style="overflow-x:auto;padding-bottom:8px">' +   // r616: holding a card near an edge slides the board
    '<div class="ld-strip" style="display:inline-flex;gap:10px;background:#fff;border-radius:12px;box-shadow:0 3px 10px rgba(0,0,0,.07);padding:10px;margin-bottom:12px">' +
    cols.map(function(x){
      return '<div class="ld-strip-tile" style="' + W + ';box-sizing:border-box;background:' + x.c[1] + ';border-radius:8px;border-bottom:3px solid ' + x.c[0] + ';padding:8px 10px;display:flex;flex-direction:column;gap:1px">' +
        '<span style="font-size:11px;font-weight:700;color:#37474f;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _ldcEsc(x.s.label) + '</span>' +
        '<span style="font-size:18px;font-weight:800;color:#0d1b2a">' + (x.sum ? _ldMoney(x.sum) : '$0') + '</span>' +
        '<span style="font-size:11px;color:#546e7a">' + x.items.length + ' lead' + (x.items.length === 1 ? '' : 's') + (x.s.kind !== 'open' ? ' · last ' + _LD_CLOSED_DAYS + ' days' : '') + '</span></div>';
    }).join('') + '</div>' +
    '<div class="ld-lanes" style="display:flex;gap:10px;align-items:stretch;padding:0 10px">' + cols.map(function(x){
      return '<div class="ld-col" ondragover="event.preventDefault()" ondrop="ldDrop(event,\'' + x.s.id + '\')" style="' + W + ';min-height:120px;display:flex;flex-direction:column">' +
        '<div class="ld-col-head" style="background:' + x.c[1] + ';color:#263238;border-bottom:3px solid ' + x.c[0] + ';border-radius:10px;padding:9px 12px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:6px">' +   // r617 (Joe): header takes its stage's colour, like the strip
          '<span style="display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;min-width:0"><span style="flex:0 0 9px;width:9px;height:9px;border-radius:50%;background:' + x.c[0] + ';"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _ldcEsc(x.s.label) + '</span></span>' +
          '<span style="font-size:12px;font-weight:700">' + x.items.length + '</span></div>' +
        x.items.map(_ldCardHTML).join('') +
        (canNew && x.s.kind === 'open' ? '<button class="btn btn-sm ld-add" style="width:100%;font-size:12px;background:transparent;border:1px dashed #b0bec5;border-radius:10px;color:#546e7a" onclick="ldOpen(null,\'' + x.s.id + '\')">+ Add lead</button>' : '') +
      '</div>';
    }).join('') + '</div></div>' +
  '<div style="font-size:11px;color:#78909c">Won and Lost columns show the last ' + _LD_CLOSED_DAYS + ' days. Older ones are in ☰ List.</div>' +
  (_ldCan('lead.edit') ? '<div style="font-size:11px;color:#78909c">Drag a card to another column to move it. On a phone, open the lead and change its Stage.</div>' : '');
}

function _ldListHTML(){
  if (_ld.status === 'trash') return _ldTrashHTML();
  var rows = _ldFiltered().filter(function(l){ return _ld.status === 'all' || l.status === _ld.status; });
  rows.sort(function(a, b){ var x = a.next_action_date || '9999', y = b.next_action_date || '9999'; return x < y ? -1 : x > y ? 1 : (b.updated_at || '').localeCompare(a.updated_at || ''); });
  if (!rows.length) return '<div style="padding:20px;color:#90a4ae;font-size:13px">No leads here.</div>';
  var th = 'padding:6px 8px;text-align:left;font-size:11px;color:#546e7a;text-transform:uppercase;background:#f0f4f8';
  var today = _ldToday();
  return '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>' +
    ['Lead', 'Contact', 'Stage', 'Value', 'Assigned to', 'Next action', 'Source'].map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
    rows.map(function(l){
      var od = l.next_action_date && l.next_action_date < today && l.status === 'open';
      return '<tr style="border-bottom:1px solid #f0f4f8;cursor:pointer" onclick="ldOpen(\'' + l.id + '\')">' +
        '<td style="padding:6px 8px"><strong>' + _ldcEsc(l.title || l.company_name || '(untitled)') + '</strong>' + (l.company_name && l.title ? '<div style="font-size:11px;color:#78909c">' + _ldcEsc(l.company_name) + '</div>' : '') + '</td>' +
        '<td style="padding:6px 8px">' + _ldcEsc(l.contact_name || '') + '</td>' +
        '<td style="padding:6px 8px">' + _ldcEsc(_ldLabel(_ld.stages, l.stage_id)) + '</td>' +
        '<td style="padding:6px 8px;text-align:right">' + _ldcEsc(_ldMoney(l.est_value)) + '</td>' +
        '<td style="padding:6px 8px">' + _ldcEsc(_ldPerson(l.assigned_to)) + '</td>' +
        '<td style="padding:6px 8px;' + (od ? 'color:#c62828;font-weight:700' : '') + '">' + _ldcEsc(_ldDateLbl(l.next_action_date)) + (l.next_action_time ? ' ' + _ldTimeLbl(l.next_action_time) : '') + '</td>' +
        '<td style="padding:6px 8px">' + _ldcEsc(_ldLabel(_ld.sources, l.source_id)) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

function ldDragStart(ev, id){ _ld.dragId = id; try { ev.dataTransfer.setData('text/plain', id); ev.dataTransfer.effectAllowed = 'move'; } catch(e){} }
// r616 (Joe 12/20): while a card is held near the board's left or right edge, the board slides that way — faster the closer to the edge.
// dragover keeps firing while the card is held still, so each call moves a step. Mouse position and the board's box are read in the same units.
function ldDragEdge(ev){
  if (!_ld.dragId) return;
  var b = ev.currentTarget; if (!b || b.scrollWidth <= b.clientWidth) return;
  var r = b.getBoundingClientRect(), x = ev.clientX, zone = Math.min(90, r.width / 5), step = 0;
  if (x < r.left + zone) step = -Math.ceil(28 * (r.left + zone - x) / zone);
  else if (x > r.right - zone) step = Math.ceil(28 * (x - (r.right - zone)) / zone);
  if (step) b.scrollLeft += step;
}
function ldDragEnd(){ _ld.dragId = null; }   // r616: a drag let go outside a column no longer leaves the board thinking a drag is running (that paused the quiet refresh)
async function ldDrop(ev, stageId){
  ev.preventDefault();
  var id = _ld.dragId || (ev.dataTransfer && ev.dataTransfer.getData('text/plain')); _ld.dragId = null;
  if (id) await ldMoveStage(id, stageId);
}

// Ask why a lead was lost (required). Resolves { reasonId, note } or null when cancelled.
function ldAskLost(lead){
  return new Promise(function(resolve){
    var reasons = _ld.reasons.filter(function(r){ return r.owner_co === lead.owner_co && r.is_active; });
    var old = document.getElementById('modal-ld-lost'); if (old) old.remove();
    var inp = 'width:100%;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;box-sizing:border-box';
    var w = document.createElement('div');
    w.innerHTML = '<div class="modal-overlay open" id="modal-ld-lost" style="z-index:13000" data-no-backdrop-close="1"><div class="modal-box sm" style="max-width:420px">' +
      '<div class="modal-head"><h3>Why was this lead lost?</h3></div><div class="modal-body">' +
      '<div style="font-size:13px;color:#546e7a;margin-bottom:8px">' + _ldcEsc(lead.title || lead.company_name || '') + '</div>' +
      '<select id="ld-lost-r" style="' + inp + '"><option value="">— choose a reason —</option>' + reasons.map(function(r){ return '<option value="' + r.id + '"' + (r.id === lead.lost_reason_id ? ' selected' : '') + '>' + _ldcEsc(r.label) + '</option>'; }).join('') + '</select>' +
      '<textarea id="ld-lost-n" rows="2" placeholder="Note (optional)" style="' + inp + ';margin-top:8px">' + _ldcEsc(lead.lost_note || '') + '</textarea>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn btn-ghost" id="ld-lost-c">Cancel</button><button class="btn btn-primary" id="ld-lost-ok">Mark lost</button></div>' +
      '</div></div></div>';
    document.body.appendChild(w.firstChild);
    var done = function(v){ var m = document.getElementById('modal-ld-lost'); if (m) m.remove(); resolve(v); };
    document.getElementById('ld-lost-c').onclick = function(){ done(null); };
    document.getElementById('ld-lost-ok').onclick = function(){
      var r = document.getElementById('ld-lost-r').value;
      if (!r) { _ldcToast('Pick a reason — it is used for the lost-reason reports.', 'error'); return; }
      done({ reasonId: r, note: document.getElementById('ld-lost-n').value.trim() });
    };
  });
}

async function ldMoveStage(id, stageId){
  var l = _ld.leads.find(function(x){ return x.id === id; }); var s = _ldStage(stageId);
  if (!l || !s || l.stage_id === stageId) return;
  if (!_ldCan('lead.edit')) { _ldcToast('You can view leads but not change them.', 'error'); return; }
  var patch = { stage_id: stageId };
  if (s.kind === 'lost') { var a = await ldAskLost(l); if (!a) return; patch.lost_reason_id = a.reasonId; patch.lost_note = a.note || null; }
  else { patch.lost_reason_id = null; patch.lost_note = null; }
  var saved = await _ldUpdate(id, patch); if (!saved) return;
  _ldcToast(s.kind === 'won' ? 'Marked won 🎉' : 'Moved to ' + s.label);
  _ldRedrawView();
}

// One write path: update, read back the row, report a refused write honestly, refresh the local copy.
async function _ldUpdate(id, patch){
  var r = await _sb.from('leads').update(patch).eq('id', id).select('*');
  if (typeof attnLeadsChanged === 'function') attnLeadsChanged();
  if (r.error) { _ldcToast('Not saved: ' + (r.error.message || 'error'), 'error'); return null; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this lead.', 'error'); return null; }
  var row = r.data[0], i = _ld.leads.findIndex(function(x){ return x.id === id; });
  if (row.deleted_at) { if (i >= 0) _ld.leads.splice(i, 1); }
  else if (i >= 0) _ld.leads[i] = row; else _ld.leads.unshift(row);
  return row;
}

// ── lead form ──
// r382: people who can actually see a lead in this company (its company is in their list; owners see every company).
// Assigning a lead to anyone else would hide it from them (row security), so they are not offered.
var _ldPeopleCo = null;
async function ldLoadPeopleCompanies(){
  if (_ldPeopleCo) return _ldPeopleCo;
  try { var r = await _sb.rpc('list_people_companies'); if (!r.error && Array.isArray(r.data)) _ldPeopleCo = r.data; } catch(e){}
  return _ldPeopleCo || [];
}
function _ldPeopleFor(co){
  if (!_ldPeopleCo) return null;   // not loaded: fall back to everyone
  return _ldPeopleCo.filter(function(p){ return p.role === 'owner' || (p.companies || []).indexOf(co) >= 0; });
}
function _ldPeopleOptions(selected, co){
  var ppl = (co && _ldPeopleFor(co)) || (typeof _CO_PEOPLE !== 'undefined' && _CO_PEOPLE) || [];
  var out = ppl.slice().sort(function(a, b){ return (a.full_name || '').localeCompare(b.full_name || ''); })
    .map(function(p){ return '<option value="' + p.id + '"' + (p.id === selected ? ' selected' : '') + '>' + _ldcEsc(p.full_name || '') + '</option>'; }).join('');
  if (selected && !ppl.some(function(p){ return p.id === selected; })) out = '<option value="' + selected + '" selected>' + _ldcEsc(_ldPerson(selected) || '(someone no longer active)') + '</option>' + out;
  return out;
}

// r510 (Joe 12/17, design "Lead window — layouts" D): shaded cards, stage bar, Convert lead card, dark Log activity
// panel, timeline with who + when, Print / Save PDF / Email of a one-page lead sheet. Field ids are unchanged, so
// ldSave / _ldFormFill / ldFormStage work as before.
function _ldInitials(n){ n = String(n || '').trim(); if (!n) return '?'; var p = n.split(/\s+/); return ((p[0] || '')[0] || '').toUpperCase() + ((p.length > 1 ? p[p.length - 1][0] : '') || '').toUpperCase(); }
function _ldCard(title, color, bg, border, inner){
  return '<section style="background:' + bg + ';border:1px solid ' + border + ';border-radius:12px;padding:14px 16px;margin-bottom:14px">' +
    '<h2 style="margin:0 0 10px;font-size:15px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:' + color + '">' + title + '</h2>' + inner + '</section>';
}
function ldOpen(id, stageId){
  if (!_ld.loaded || !_ld.co) { _ldcToast('Leads are still loading — try again in a moment.', 'error'); return; }
  var l = id ? _ld.leads.find(function(x){ return x.id === id; }) : null;
  if (id && !l) return;
  if (l && typeof btRecord === 'function') btRecord('lead', l.id, l.title || l.company_name || 'Lead', l.title ? (l.company_name||'') : '');   // r708 Backtrack
  var canEdit = _ldCan('lead.edit'), canReassign = _ldCan('lead.reassign'), canDelete = _ldCan('lead.delete');
  var co = l ? l.owner_co : _ld.co, pipe = l ? l.pipeline_id : _ld.pipe;
  var st0 = stageId || (l ? l.stage_id : (_ldStagesOf(pipe).find(function(s){ return s.kind === 'open'; }) || {}).id);
  var v = l || { title: '', description: '', site_street: '', site_city: '', site_state: '', site_zip: '', company_name: '', contact_name: '', contact_email: '', contact_phone: '', site_address: '', service_interest: '',
                 est_value: '', probability: '', priority: '', expected_close: '', next_action_date: '', next_action_time: '', next_action_note: '',
                 source_id: '', assigned_to: (typeof _currentUser !== 'undefined' && _currentUser) ? _currentUser.id : null };
  var old = document.getElementById('modal-ld'); if (old) old.remove();
  var inp = 'width:100%;height:40px;padding:0 11px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;box-sizing:border-box;background:#fff';
  var lab = 'font-size:12px;font-weight:600;color:#475569;display:block;margin:0 0 4px';
  var dis = canEdit ? '' : ' disabled';
  var f = function(label, idf, val, type, extra){ return '<div><label for="' + idf + '" style="' + lab + '">' + label + '</label><input id="' + idf + '" type="' + (type || 'text') + '" value="' + _ldcEsc(val == null ? '' : val) + '" style="' + inp + '"' + dis + (extra || '') + '></div>'; };
  var grid = function(n, inner){ return '<div style="display:grid;grid-template-columns:repeat(' + n + ',minmax(0,1fr));gap:10px 12px;margin-bottom:10px">' + inner + '</div>'; };
  var asgName = _ldPerson(v.assigned_to) || (l ? '' : ((typeof _currentUser !== 'undefined' && _currentUser) ? _currentUser.full_name : ''));
  var hb = 'height:38px;padding:0 13px;border:0;background:#fff;color:#334155;font-weight:600;font-size:13px;cursor:pointer';
  var who =
    (!l && _ld.cos.length > 1 ? '<div style="margin-bottom:10px"><label for="ld-f-co" style="' + lab + '">Company</label><select id="ld-f-co" onchange="ldFormCo(this.value)" style="' + inp + '">' + _ld.cos.map(function(c){ return '<option value="' + _ldcEsc(c) + '"' + (c === co ? ' selected' : '') + '>' + _ldcEsc(coShortName(c)) + '</option>'; }).join('') + '</select></div>'
      : '<input type="hidden" id="ld-f-co" value="' + _ldcEsc(co) + '">') +
    '<div style="margin-bottom:10px">' + f('Lead / project name', 'ld-f-title', v.title, 'text', ' placeholder="Short name — e.g. Itron Raleigh, 2 conference rooms"') + '</div>' +
    '<div style="margin-bottom:10px"><label for="ld-f-desc" style="' + lab + '">Job description</label><textarea id="ld-f-desc" rows="3" placeholder="What the job is — scope, rooms, counts, anything the customer asked for" style="' + inp + ';height:auto;min-height:72px;padding:9px 11px;resize:vertical;line-height:1.4"' + dis + '>' + _ldcEsc(v.description || '') + '</textarea></div>' +
    grid(2, f('Prospect company', 'ld-f-company', v.company_name) + f('Contact name', 'ld-f-contact', v.contact_name) +
            f('Email', 'ld-f-email', v.contact_email, 'email') + f('Phone', 'ld-f-phone', v.contact_phone, 'tel')) +
    '<div style="margin-bottom:10px">' + f('Site address — street', 'ld-f-street', _ldSite(v).street) + '</div>' +
    '<div style="display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1.2fr);gap:10px 12px">' +
      f('City', 'ld-f-city', _ldSite(v).city) + f('State', 'ld-f-state', _ldSite(v).state, 'text', ' maxlength="2" autocapitalize="characters" oninput="this.value=this.value.toUpperCase()"') + f('ZIP', 'ld-f-zip', _ldSite(v).zip, 'text', ' inputmode="numeric" maxlength="10"') + '</div>';
  var deal =
    grid(3, '<div><label for="ld-f-source" style="' + lab + '">Source</label><select id="ld-f-source" style="' + inp + '"' + dis + '></select></div>' +
            '<div style="grid-column:span 2">' + f('Service interest', 'ld-f-service', v.service_interest).slice(5)) +
    grid(3, f('Est. value ($)', 'ld-f-value', v.est_value, 'number', ' min="0" step="1"') + f('Chance to win (%)', 'ld-f-prob', v.probability, 'number', ' min="0" max="100" step="5"') + f('Expected close', 'ld-f-close', v.expected_close, 'date')) +
    grid(3, '<div><label for="ld-f-pipe" style="' + lab + '">Pipeline</label><select id="ld-f-pipe" onchange="ldFormPipe(this.value)" style="' + inp + '"' + dis + '></select></div>' +
            '<div style="grid-column:span 2"><label for="ld-f-asg" style="' + lab + '">Assigned to</label>' + (canReassign
              ? '<select id="ld-f-asg" style="' + inp + '">' + _ldPeopleOptions(v.assigned_to, co) + '</select>'
              : '<div style="font-size:14px;padding:9px 0">' + _ldcEsc(asgName) + '</div>') + '</div>') +
    '<select id="ld-f-stage" onchange="ldFormStage()" style="display:none"' + dis + ' aria-hidden="true"></select>' +
    '<div id="ld-f-lostwrap" style="display:none;background:#fbe9e7;border-radius:8px;padding:10px;margin-top:4px"><label for="ld-f-lost" style="' + lab + '">Lost reason</label><select id="ld-f-lost" style="' + inp + '"' + dis + '></select>' +
      '<input id="ld-f-lostnote" aria-label="Lost note" placeholder="Note (optional)" value="' + _ldcEsc(v.lost_note || '') + '" style="' + inp + ';margin-top:8px"' + dis + '></div>';
  var next =
    grid(3, '<div><label for="ld-f-nadate" style="' + lab + '">Date</label><input id="ld-f-nadate" type="date" value="' + _ldcEsc(v.next_action_date || '') + '" style="' + inp + '"' + dis + '></div>' +
            '<div><label for="ld-f-natime" style="' + lab + '">Time</label><input id="ld-f-natime" type="time" value="' + _ldcEsc((v.next_action_time || '').slice(0, 5)) + '" style="' + inp + '"' + dis + ' title="Optional — without a time the reminder goes out at the company\'s reminder hour"></div><div></div>') +
    '<label for="ld-f-nanote" style="' + lab + '">What to do</label><input id="ld-f-nanote" placeholder="Call back, site visit, send quote…" value="' + _ldcEsc(v.next_action_note || '') + '" style="' + inp + '"' + dis + '>';
  var convBtns = l && canEdit && l.status === 'open' ? [
      _ldCan('quote.create') ? '<button class="btn" style="height:46px;border:0;border-radius:8px;background:#2e7d32;color:#fff;font-weight:700;font-size:15px" onclick="ldConvert(\'' + l.id + '\',\'quote\')">Quote</button>' : '',
      _ldCan('wo.create') ? '<button class="btn" style="height:46px;border:1px solid #2e7d32;border-radius:8px;background:#fff;color:#2e7d32;font-weight:700;font-size:15px" onclick="ldConvert(\'' + l.id + '\',\'wo\')">Work order</button>' : '',
      !l.customer_id && _ldCan('cust.edit') ? '<button class="btn" style="height:46px;border:1px solid #2e7d32;border-radius:8px;background:#fff;color:#2e7d32;font-weight:700;font-size:15px" onclick="ldConvert(\'' + l.id + '\',\'customer\')">Customer</button>' : ''
    ].filter(Boolean) : [];
  var conv = convBtns.length ? '<section style="background:#e8f5e9;border:2px solid #81c784;border-radius:12px;padding:14px 16px;margin-bottom:14px">' +
      '<h2 style="margin:0 0 4px;font-size:15px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#2e7d32">Convert lead</h2>' +
      '<p style="margin:0 0 10px;font-size:13px;color:#33691e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Saves the lead, then opens the new quote, work order or customer.</p>' +
      '<div style="display:grid;grid-template-columns:repeat(' + convBtns.length + ',minmax(0,1fr));gap:10px">' + convBtns.join('') + '</div></section>' : '';
  var types = [['call', 'Call'], ['email', 'Email'], ['text', 'Text'], ['meeting', 'Meeting'], ['note', 'Note']];
  var act = l ? ((canEdit ? '<div style="background:#0f2f57;border-radius:12px;padding:14px;color:#fff;margin-bottom:14px">' +
        '<h2 style="margin:0 0 10px;font-size:15px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#fff">Log activity</h2>' +
        '<input type="hidden" id="ld-a-type" value="call" data-unsaved-ignore="1"><div role="group" aria-label="Activity type" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' +
        types.map(function(t, i){ return '<button type="button" class="ld-a-pill" data-t="' + t[0] + '" aria-pressed="' + (i === 0) + '" onclick="ldPickActType(this)" style="height:34px;padding:0 13px;border-radius:999px;font-weight:700;font-size:13px;cursor:pointer;' + (i === 0 ? 'border:0;background:#ffb74d;color:#3e2200' : 'border:1px solid #4d6c94;background:transparent;color:#fff') + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<label for="ld-a-body" style="font-size:12px;font-weight:600;color:#c7d6ea;display:block;margin-bottom:4px">What happened?</label>' +
        '<textarea id="ld-a-body" rows="3" placeholder="e.g. Spoke with them — wants a site walk next week" style="width:100%;box-sizing:border-box;border:0;border-radius:8px;padding:9px 11px;font-size:14px;resize:vertical;min-height:64px"></textarea>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px"><span style="font-size:12px;color:#c7d6ea">Stamped with date, time and your name.</span>' +
        '<button type="button" onclick="ldAddActivity(\'' + l.id + '\')" style="height:38px;padding:0 16px;border:0;border-radius:8px;background:#fff;color:#0f2f57;font-weight:800;cursor:pointer">+ Add</button></div></div>' : '') +
      '<h2 style="margin:0 0 8px;font-size:15px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#0f2f57">Timeline <span style="font-weight:600;color:#64748b;text-transform:none;letter-spacing:0;font-size:13px">· newest first</span></h2>' +
      '<div id="ld-acts" style="font-size:13px;color:#90a4ae">Loading…</div>')
    : '<div style="font-size:13px;color:#64748b;background:#f6f8fb;border-radius:12px;padding:14px">Calls, emails, meetings and notes can be logged once the lead is saved. Stage changes and hand-overs are recorded automatically.</div>';
  var html = '<div class="modal-overlay open" id="modal-ld" style="z-index:12000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:1080px">' +
    '<div style="padding:16px 20px 12px;border-bottom:1px solid #e2e8f0">' +
      '<div data-win-head="1" class="ld-head" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:nowrap">' +   // r592: title bar for moving / ▢ (js/windows.js); r612: one row — a long name shortens with … (full name on hover)
        '<div class="ld-head-l" style="display:flex;align-items:center;gap:10px;flex-wrap:nowrap;min-width:0;flex:1 1 auto">' +
          '<h3 title="' + _ldcEsc(l ? (l.title || l.company_name || 'Lead') : 'New lead') + '" style="margin:0;font-size:22px;color:#1f2933;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (l ? _ldcEsc(l.title || l.company_name || 'Lead') : 'New lead') + '</h3>' +
          (asgName ? '<span id="ld-asg-chip" style="flex-shrink:0;white-space:nowrap;display:inline-flex;align-items:center;gap:7px;background:#eef2f7;border:1px solid #d5dde8;padding:4px 11px 4px 5px;border-radius:999px;font-size:13px;color:#334155"><span aria-hidden="true" style="width:22px;height:22px;border-radius:50%;background:#1565c0;color:#fff;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center">' + _ldcEsc(_ldInitials(asgName)) + '</span>Assigned to <b>' + _ldcEsc(asgName) + '</b></span>' : '') +
        '</div>' +
        '<div class="ld-head-r" style="display:flex;align-items:center;gap:8px;flex-wrap:nowrap;flex-shrink:0">' +
          (l ? '<div role="group" aria-label="Share this lead" style="display:flex;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden">' +
            '<button type="button" style="' + hb + ';border-right:1px solid #cbd5e1" onclick="ldSheetPrint(\'' + l.id + '\')">Print</button>' +
            '<button type="button" style="' + hb + ';border-right:1px solid #cbd5e1" onclick="ldSheetPdf(\'' + l.id + '\')">Save PDF</button>' +
            (_ldCan('lead.edit') ? '<button type="button" style="' + hb + '" onclick="ldSheetEmail(\'' + l.id + '\')">Email</button>' : '') + '</div>' : '') +
          (l && canDelete ? '<button type="button" class="btn btn-outline" id="ld-f-trash" style="color:#c62828;border-color:#ef9a9a" title="Junk — no reason needed. Undo, or restore from ☰ List → 🗑 Trash" onclick="ldTrash(\'' + l.id + '\')">🗑 Trash</button>' : '') +
          (canEdit ? '<button data-save-main class="btn btn-primary" id="ld-f-save" onclick="ldSave(' + (l ? '\'' + l.id + '\'' : 'null') + ')">Save</button>' : '') +
          '<button class="btn-icon" aria-label="Close" onclick="ldClose()">✕</button>' +
        '</div></div>' +
      '<div id="ld-stagebar" role="group" aria-label="Stage" style="display:flex;gap:4px;margin-top:12px;flex-wrap:wrap"></div>' +
    '</div>' +
    '<style>@media (max-width:760px){#modal-ld .ld-form-grid{grid-template-columns:1fr!important}#modal-ld .ld-head,#modal-ld .ld-head-l,#modal-ld .ld-head-r{flex-wrap:wrap!important}#modal-ld .ld-head h3{white-space:normal!important}}</style>' +
    '<div class="modal-body ld-form-grid" style="display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:20px">' +
    '<div>' +
      _ldCard('Who', '#1565c0', '#f4f7fb', '#dde5ef', who) +
      _ldCard('The deal', '#a15c00', '#fff8ec', '#f1dfbd', deal) +
      _ldCard('Next step', '#6a3fb5', '#f5f0fb', '#e2d6f3', next) +
      (l && _ldLinks(l).length ? '<div style="margin-bottom:12px"><div style="' + lab + '">Linked</div>' + _ldLinksHTML(l, false) + '</div>' : '') +
      (l && _ldNeedsReason(l) ? '<div style="margin-bottom:12px;font-size:13px;font-weight:700;color:#e65100">⚠ Lost automatically' + (l.lost_note ? ' (' + _ldcEsc(l.lost_note) + ')' : '') + ' — pick why it was lost in The deal.</div>' : '') +
      conv +
    '</div>' +
    '<div>' + act + '</div></div>' +
    '</div></div>';
  var w = document.createElement('div'); w.innerHTML = html; document.body.appendChild(w.firstChild);
  _ldFormFill(co, pipe, st0, v.source_id, v.lost_reason_id, l);
  if (l) ldLoadActivities(l.id);
}
// The stage bar mirrors the (hidden) stage select — one source of truth for ldSave.
function _ldStageBar(){
  var bar = document.getElementById('ld-stagebar'), sel = document.getElementById('ld-f-stage'); if (!bar || !sel) return;
  var can = !sel.disabled;
  bar.innerHTML = Array.prototype.map.call(sel.options, function(o){
    var s = _ldStage(o.value) || {}, on = o.value === sel.value, c = _ldStageColorById(o.value);   // r617: each stage in its own colour; the current one in the strong shade
    return '<button type="button" aria-pressed="' + on + '"' + (can ? ' onclick="ldPickStage(\'' + o.value + '\')"' : ' disabled') +
      ' style="flex:1 1 auto;min-width:0;min-height:36px;padding:6px 10px;border:0;border-bottom:3px solid ' + c[0] + ';border-radius:6px;background:' + (on ? c[0] : c[1]) + ';color:' + (on ? '#fff' : '#263238') + ';font-weight:' + (on ? 700 : 600) + ';font-size:13px;line-height:1.2;cursor:' + (can ? 'pointer' : 'default') + ';white-space:normal;text-align:center">' + _ldcEsc(s.label || o.text) + '</button>';
  }).join('');
}
function ldPickStage(id){ var sel = document.getElementById('ld-f-stage'); if (!sel || sel.disabled) return; sel.value = id; ldFormStage(); }
function ldPickActType(b){
  document.querySelectorAll('#modal-ld .ld-a-pill').forEach(function(x){ var on = x === b; x.setAttribute('aria-pressed', on);
    x.style.border = on ? '0' : '1px solid #4d6c94'; x.style.background = on ? '#ffb74d' : 'transparent'; x.style.color = on ? '#3e2200' : '#fff'; });
  var h = document.getElementById('ld-a-type'); if (h) h.value = b.getAttribute('data-t');
}
// Convert lead: save the lead first (a refused save stops), then the existing create path.
async function ldConvert(id, kind){
  // r613 (Joe 12/20, after a stray click made a customer): never convert on one click — say what will be made, then do it.
  if (!(await _ldConfirmConvert(id, kind))) return;
  if (_ldCan('lead.edit')) { var ok = await ldSave(id, { keepOpen: true }); if (!ok) return; }
  if (kind === 'quote') return ldCreateQuote(id);
  if (kind === 'wo') return ldCreateWO(id);
  return ldMakeCustomer(id);
}
function ldClose(){ if (typeof btForgetOpen === 'function') btForgetOpen('lead'); var m = document.getElementById('modal-ld'); if (m) m.remove(); }   // r715

// Fill the company-dependent lists (pipelines, stages, sources, lost reasons) — they change with the company.
function _ldFormFill(co, pipe, stageId, sourceId, lostId, l){
  var g = function(i){ return document.getElementById(i); };
  var ps = _ld.pipes.filter(function(p){ return p.owner_co === co && (p.is_active || p.id === pipe); }).sort(function(a, b){ return a.sort_order - b.sort_order; });
  if (!ps.some(function(p){ return p.id === pipe; })) pipe = ps.length ? ps[0].id : null;
  g('ld-f-pipe').innerHTML = ps.map(function(p){ return '<option value="' + p.id + '"' + (p.id === pipe ? ' selected' : '') + '>' + _ldcEsc(p.label) + '</option>'; }).join('');
  var st = _ldStagesOf(pipe, stageId);
  if (!st.some(function(s){ return s.id === stageId; })) { var o = st.find(function(s){ return s.kind === 'open'; }); stageId = o ? o.id : (st[0] && st[0].id); }
  g('ld-f-stage').innerHTML = st.map(function(s){ return '<option value="' + s.id + '"' + (s.id === stageId ? ' selected' : '') + '>' + _ldcEsc(s.label) + (s.kind === 'open' || s.label.toLowerCase().indexOf(s.kind) >= 0 ? '' : ' (' + (s.kind === 'won' ? 'won' : 'lost') + ')') + '</option>'; }).join('');
  var src = _ld.sources.filter(function(x){ return x.owner_co === co && (x.is_active || x.id === sourceId); });
  g('ld-f-source').innerHTML = '<option value="">—</option>' + src.map(function(x){ return '<option value="' + x.id + '"' + (x.id === sourceId ? ' selected' : '') + '>' + _ldcEsc(x.label) + '</option>'; }).join('');
  var rs = _ld.reasons.filter(function(x){ return x.owner_co === co && (x.is_active || x.id === lostId); });
  g('ld-f-lost').innerHTML = '<option value="">— choose a reason —</option>' + rs.map(function(x){ return '<option value="' + x.id + '"' + (x.id === lostId ? ' selected' : '') + '>' + _ldcEsc(x.label) + '</option>'; }).join('');
  var asg = g('ld-f-asg');
  if (asg) { var keep = asg.value; asg.innerHTML = _ldPeopleOptions(keep, co); if (asg.value !== keep && typeof _currentUser !== 'undefined' && _currentUser) asg.value = _currentUser.id; }
  ldFormStage();
}
function ldFormCo(co){ _ldFormFill(co, null, null, null, null); }
function ldFormPipe(p){ var co = document.getElementById('ld-f-co').value; _ldFormFill(co, p, null, document.getElementById('ld-f-source').value, document.getElementById('ld-f-lost').value); }
function ldFormStage(){ var s = _ldStage((document.getElementById('ld-f-stage') || {}).value); var w = document.getElementById('ld-f-lostwrap'); if (w) w.style.display = (s && s.kind === 'lost') ? '' : 'none'; _ldStageBar(); }

async function ldSave(id, opts){
  opts = opts || {};
  var g = function(i){ var e = document.getElementById(i); return e ? e.value : ''; };
  var l = id ? _ld.leads.find(function(x){ return x.id === id; }) : null;
  var title = g('ld-f-title').trim(), company = g('ld-f-company').trim();
  if (!title && !company) { _ldcToast('Give the lead a name or a prospect company.', 'error'); return false; }
  var stage = _ldStage(g('ld-f-stage')), co = g('ld-f-co');
  if (!stage || stage.owner_co !== co) { _ldcToast('Pick a stage.', 'error'); return false; }
  if (stage.kind === 'lost' && !g('ld-f-lost')) { _ldcToast('Pick why the lead was lost.', 'error'); return false; }
  var num = function(x, lo, hi){ if (x === '' || x == null) return null; var n = Number(x); if (!isFinite(n)) return null; if (lo != null && n < lo) n = lo; if (hi != null && n > hi) n = hi; return n; };
  var row = {
    title: title, company_name: company || null, contact_name: g('ld-f-contact').trim() || null, contact_email: g('ld-f-email').trim() || null,
    contact_phone: g('ld-f-phone').trim() || null, description: g('ld-f-desc').trim() || null,
    site_street: g('ld-f-street').trim() || null, site_city: g('ld-f-city').trim() || null, site_state: g('ld-f-state').trim().toUpperCase() || null, site_zip: g('ld-f-zip').trim() || null,
    source_id: g('ld-f-source') || null,
    service_interest: g('ld-f-service').trim() || null, est_value: num(g('ld-f-value'), 0), probability: num(g('ld-f-prob'), 0, 100),
    expected_close: g('ld-f-close') || null, pipeline_id: stage.pipeline_id, stage_id: stage.id,
    lost_reason_id: stage.kind === 'lost' ? g('ld-f-lost') : null, lost_note: stage.kind === 'lost' ? (g('ld-f-lostnote').trim() || null) : null,
    next_action_date: g('ld-f-nadate') || null, next_action_time: g('ld-f-nadate') ? (g('ld-f-natime') || null) : null, next_action_note: g('ld-f-nanote').trim() || null
  };
  if (row.probability != null) row.probability = Math.round(row.probability);
  row.site_address = _ldJoinSite(row);   // r608: the one-line copy (sheet, reminders, older code) is rebuilt from the parts
  var asgEl = document.getElementById('ld-f-asg');
  var wantAsg = asgEl ? asgEl.value : null;
  var btn = document.getElementById('ld-f-save'); if (btn) btn.disabled = true;
  try {
    if (!l) {
      row.owner_co = co;
      // r390 (4g): possible duplicates first — open leads (anyone's, via the database) + customers / contacts
      var dup = await _ldDupCheck(co, row);
      if (dup.action === 'cancel') return;
      if (dup.action === 'open') { ldClose(); ldOpenFromNotif(dup.id); return; }   // switches company / pipeline to the lead if needed
      if (dup.customerId) row.customer_id = dup.customerId;
      if (wantAsg) row.assigned_to = wantAsg;   // without lead.reassign the database assigns the creator
      var r = await _sb.from('leads').insert(row).select('*');
      if (r.error) { _ldcToast(r.error.code === '42501' ? 'Not saved — you can only create leads assigned to yourself in your own companies.' : ('Not saved: ' + (r.error.message || 'error')), 'error'); return; }
      if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to create leads.', 'error'); return; }
      _ld.leads.unshift(r.data[0]); var newId = r.data[0].id; if (typeof attnLeadsChanged === 'function') attnLeadsChanged();
      if (typeof auditLog === 'function') auditLog('lead_created', 'lead', r.data[0].id, { new: { title: title || company, company: co }, note: 'Lead "' + (title || company) + '" created (' + coShortName(co) + ')' });
      _ldcToast('Lead saved');
      _ldRedrawView(); ldOpen(newId);   // r608 (Joe): Save keeps the lead open — now as the saved lead, with Log activity + timeline
      return true;
    } else {
      if (wantAsg && wantAsg !== l.assigned_to) row.assigned_to = wantAsg;
      var saved = await _ldUpdate(l.id, row); if (!saved) return false;
      if (row.assigned_to) {
        if (saved.assigned_to === row.assigned_to) {
          if (typeof auditLog === 'function') auditLog('lead_reassigned', 'lead', l.id, { old: { id: l.assigned_to, name: _ldPerson(l.assigned_to) }, new: { id: saved.assigned_to, name: _ldPerson(saved.assigned_to) }, note: 'Lead "' + (saved.title || saved.company_name) + '" reassigned from ' + (_ldPerson(l.assigned_to) || '?') + ' to ' + (_ldPerson(saved.assigned_to) || '?') });
        } else _ldcToast('Saved, but the assignment was kept — you do not have permission to reassign leads.', 'error');
      }
      if ((saved.assigned_to === row.assigned_to || !row.assigned_to) && !opts.keepOpen) _ldcToast('Lead saved');
    }
    _ldRedrawView();   // r608 (Joe 12/20): Save keeps the lead open; ✕ closes it
    var h = document.querySelector('#modal-ld [data-win-head] h3'); if (h) { h.textContent = saved.title || saved.company_name || 'Lead'; h.title = h.textContent; }
    // r610 (story run 12/20): after a Save the open window shows what was saved — who it's assigned to and the timeline
    // (stage change, reassignment) — not only after reopening it.
    var chip = document.getElementById('ld-asg-chip'), nm = _ldPerson(saved.assigned_to);
    if (chip && nm) { var ini = chip.querySelector('span'), b = chip.querySelector('b'); if (ini) ini.textContent = _ldInitials(nm); if (b) b.textContent = nm; }
    if (document.getElementById('ld-acts')) { try { await ldLoadActivities(l.id); } catch(e){} }
    return true;
  } finally { var b = document.getElementById('ld-f-save'); if (b) b.disabled = false; }
}

// r608 (Joe 12/20): one-tap Trash for junk — no lost reason, out of the reports. It is the soft delete the Recycle Bin
// already restores (needs lead.delete, guarded in the database). A 10-second Undo bar, and ☰ List → 🗑 Trash to restore later.
function ldDelete(id){ return ldTrash(id); }
async function ldTrash(id){
  var l = _ld.leads.find(function(x){ return x.id === id; }); if (!l) return;
  if (!_ldCan('lead.delete')) { _ldcToast('Trashing leads needs the delete-leads permission.', 'error'); return; }
  var r = await _sb.from('leads').update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id,deleted_at');
  if (r.error || !r.data || !r.data.length || !r.data[0].deleted_at) { _ldcToast('Not trashed — you may not have permission to delete leads.', 'error'); return; }
  _ld.leads = _ld.leads.filter(function(x){ return x.id !== id; }); if (typeof attnLeadsChanged === 'function') attnLeadsChanged();
  var name = l.title || l.company_name || 'Lead';
  if (typeof auditLog === 'function') auditLog('lead_deleted', 'lead', id, { old: { title: name }, note: 'Lead "' + name + '" trashed (' + coShortName(l.owner_co) + ')' });
  var m = document.getElementById('modal-ld'); if (m && document.getElementById('ld-f-trash') && m.innerHTML.indexOf("ldTrash('" + id + "')") >= 0) ldClose();
  _ldRedrawView();
  _ldUndoBar('🗑 "' + name + '" moved to Trash', function(){ return ldRestore(id); });
}
async function ldRestore(id){
  var r = await _sb.from('leads').update({ deleted_at: null }).eq('id', id).select('*');
  if (r.error || !r.data || !r.data.length || r.data[0].deleted_at) { _ldcToast('Not restored — you may not have permission to delete or restore leads.', 'error'); return false; }
  var row = r.data[0]; if (typeof attnLeadsChanged === 'function') attnLeadsChanged();
  _ld.leads = _ld.leads.filter(function(x){ return x.id !== id; }); _ld.leads.unshift(row);
  if (_ld.trash) _ld.trash = _ld.trash.filter(function(x){ return x.id !== id; });
  if (typeof auditLog === 'function') auditLog('lead_restored', 'lead', id, { new: { title: row.title || row.company_name }, note: 'Lead "' + (row.title || row.company_name) + '" restored from Trash' });
  _ldcToast('Lead restored'); _ldRedrawView();
  return true;
}
function _ldUndoBar(msg, undo){
  try { _ldUndoBarDraw(msg, undo); } catch(e){ _ldcToast(msg); }   // the bar is a convenience — Trash still has Restore
}
function _ldUndoBarDraw(msg, undo){
  var old = document.getElementById('ld-undo'); if (old) old.remove();
  var b = document.createElement('div'); b.id = 'ld-undo'; b.setAttribute('role', 'status');
  b.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:14000;background:#263238;color:#fff;border-radius:10px;padding:10px 14px;display:flex;gap:14px;align-items:center;font-size:14px;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:92vw';
  b.innerHTML = '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + _ldcEsc(msg) + '</span><button type="button" style="border:0;background:#ffb74d;color:#3e2200;font-weight:800;border-radius:6px;padding:6px 12px;cursor:pointer">UNDO</button>';
  document.body.appendChild(b);
  var t = setTimeout(function(){ b.remove(); }, 10000);
  b.querySelector('button').onclick = async function(){ clearTimeout(t); b.remove(); await undo(); };
}
async function _ldLoadTrash(){
  var v = document.getElementById('ld-view'); if (v) v.innerHTML = '<div style="padding:20px;color:#90a4ae;font-size:13px">Loading Trash…</div>';
  var r = await _sb.from('leads').select('*').eq('owner_co', _ld.co).not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(500);
  _ld.trash = (r.error ? [] : (r.data || [])).filter(function(l){ return !_ld.pipe || l.pipeline_id === _ld.pipe; });
  if (r.error) _ldcToast('Could not load Trash: ' + (r.error.message || 'error'), 'error');
  _ldRedrawView();
}
function _ldTrashHTML(){
  var rows = _ld.trash || [];
  if (!rows.length) return '<div style="padding:20px;color:#90a4ae;font-size:13px">Trash is empty.</div>';
  var th = 'padding:6px 8px;text-align:left;font-size:11px;color:#546e7a;text-transform:uppercase;background:#f0f4f8';
  return '<div style="font-size:12px;color:#78909c;margin-bottom:6px">Trashed leads stay out of the board, reminders and reports. Restore puts one back where it was.</div>' +
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr>' +
    ['Lead', 'Contact', 'Trashed', ''].map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
    rows.map(function(l){
      return '<tr style="border-bottom:1px solid #f0f4f8"><td style="padding:6px 8px"><strong>' + _ldcEsc(l.title || l.company_name || '(untitled)') + '</strong>' + (l.company_name && l.title ? '<div style="font-size:11px;color:#78909c">' + _ldcEsc(l.company_name) + '</div>' : '') + '</td>' +
        '<td style="padding:6px 8px">' + _ldcEsc(l.contact_name || '') + '</td>' +
        '<td style="padding:6px 8px;white-space:nowrap">' + _ldcEsc(_ldLocalDay(l.deleted_at)) + (l.deleted_by ? ' · ' + _ldcEsc(_ldPerson(l.deleted_by)) : '') + '</td>' +
        '<td style="padding:6px 8px;text-align:right"><button class="btn btn-outline btn-sm" onclick="ldRestore(\'' + l.id + '\')">↩ Restore</button></td></tr>';
    }).join('') + '</tbody></table></div>';
}
// r608: the site address in parts (street / city / state / zip). Leads saved before r608 have only the one-line copy.
function _ldSite(l){
  l = l || {};
  if (l.site_street || l.site_city || l.site_state || l.site_zip) return { street: l.site_street || '', city: l.site_city || '', state: l.site_state || '', zip: l.site_zip || '' };
  return _ldSplitAddr(l.site_address) || { street: '', city: '', state: '', zip: '' };
}
function _ldJoinSite(x){
  var cs = [x.site_city, [x.site_state, x.site_zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [x.site_street, cs].filter(Boolean).join(', ') || null;
}

// ── activity timeline ──
var _LD_ACT_ICON = { call: '📞', email: '✉️', text: '💬', meeting: '🤝', note: '📝', stage_change: '➡️', assigned: '👤', converted: '✅', created: '✨' };
// r510: each entry = a coloured type tag, when, and WHO (profile name; no person → the website form or ProBid itself).
var _LD_ACT_TAG = { call: ['Call', '#ffb74d', '#3e2200'], email: ['Email', '#64b5f6', '#0d2b4a'], text: ['Text', '#4db6ac', '#00332e'],
  meeting: ['Meeting', '#9575cd', '#fff'], note: ['Note', '#90a4ae', '#fff'], stage_change: ['Stage', '#e2e8f0', '#334155'],
  assigned: ['Assigned', '#e2e8f0', '#334155'], converted: ['Converted', '#81c784', '#123d16'], created: ['Created', '#e2e8f0', '#334155'] };
function _ldActWho(a, l){ if (a.actor) return _ldPerson(a.actor) || 'Someone'; return (l && l.inbound_meta) ? 'Website form' : 'ProBid'; }
async function _ldActsFetch(leadId){ return _sb.from('lead_activities').select('*').eq('lead_id', leadId).order('occurred_at', { ascending: false }).limit(500); }
async function ldLoadActivities(leadId){
  var el = document.getElementById('ld-acts'); if (!el) return;
  var r = await _ldActsFetch(leadId);
  el = document.getElementById('ld-acts'); if (!el) return;
  if (r.error) { el.innerHTML = '<span style="color:#c62828">Could not load the history.</span>'; return; }
  var rows = r.data || [], l = _ld.leads.find(function(x){ return x.id === leadId; });
  if (!rows.length) { el.innerHTML = 'No activity yet.'; return; }
  el.innerHTML = rows.map(function(a){
    var when = new Date(a.occurred_at), t = _LD_ACT_TAG[a.type] || [a.type || 'Entry', '#e2e8f0', '#334155'];
    return '<div style="border-left:3px solid ' + t[1] + ';padding:4px 0 4px 11px;margin-bottom:12px;color:#1f2933">' +
      '<div style="font-size:12px;color:#64748b;display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<span style="background:' + t[1] + ';color:' + t[2] + ';font-weight:700;padding:1px 8px;border-radius:999px">' + _ldcEsc(t[0]) + '</span>' +
        _ldcEsc(when.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + ' · <b style="color:#1f2933">' + _ldcEsc(_ldActWho(a, l)) + '</b></div>' +
      '<div style="white-space:pre-wrap;font-size:14px;line-height:1.45;margin-top:2px">' + _ldcEsc(a.body || '') + '</div></div>';
  }).join('');
}
async function ldAddActivity(leadId){
  var t = (document.getElementById('ld-a-type') || {}).value, body = ((document.getElementById('ld-a-body') || {}).value || '').trim();
  if (!body) { _ldcToast('Write what happened first.', 'error'); return; }
  var r = await _sb.from('lead_activities').insert({ lead_id: leadId, type: t, body: body }).select('id');
  if (r.error || !r.data || !r.data.length) { _ldcToast('Not saved: ' + ((r.error && r.error.message) || 'you may not have permission'), 'error'); return; }
  document.getElementById('ld-a-body').value = '';
  var l = _ld.leads.find(function(x){ return x.id === leadId; }); if (l) l.last_activity_at = new Date().toISOString();
  ldLoadActivities(leadId);
  if (l && l.status === 'open') _ldAskNextStep(leadId);   // r608: a call just happened — what's next?
}
// r608 (Joe 12/20): after a call / note, offer the next step right there. A quick pick fills Next step and saves the lead.
function _ldAskNextStep(leadId){
  var old = document.getElementById('ld-nextq'); if (old) old.remove();
  var add = document.querySelector('#modal-ld button[onclick^="ldAddActivity"]'); if (!add) return;
  var box = document.createElement('div'); box.id = 'ld-nextq';
  box.style.cssText = 'margin-top:10px;background:#1c4677;border-radius:8px;padding:10px;font-size:13px;color:#fff';
  var day = function(n){ var d = new Date(); d.setDate(d.getDate() + n); while (n > 0 && (d.getDay() === 0 || d.getDay() === 6)) d.setDate(d.getDate() + 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  var picks = [['Tomorrow', day(1)], ['In 3 days', day(3)], ['Next week', day(7)]];
  var pb = 'height:32px;padding:0 12px;border:0;border-radius:6px;background:#fff;color:#0f2f57;font-weight:700;cursor:pointer';
  box.innerHTML = '<div style="font-weight:700;margin-bottom:6px">Next step?</div>' +
    '<input id="ld-nextq-note" aria-label="What to do next" placeholder="What to do — e.g. call back, send quote" style="width:100%;box-sizing:border-box;height:34px;border:0;border-radius:6px;padding:0 9px;font-size:13px;margin-bottom:8px">' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' + picks.map(function(p){ return '<button type="button" data-d="' + p[1] + '" style="' + pb + '">' + p[0] + '</button>'; }).join('') +
    '<button type="button" data-pick="1" style="' + pb + '">Pick a date…</button><button type="button" data-skip="1" style="' + pb + ';background:transparent;color:#c7d6ea;border:1px solid #4d6c94">Not now</button></div>';
  add.closest('div').parentNode.appendChild(box);
  var cur = document.getElementById('ld-f-nanote'); if (cur && cur.value) document.getElementById('ld-nextq-note').value = cur.value;
  Array.prototype.forEach.call(box.querySelectorAll('button'), function(b){ b.onclick = async function(){
    if (b.getAttribute('data-skip')) { box.remove(); return; }
    var note = document.getElementById('ld-nextq-note').value.trim();
    if (note) { var n = document.getElementById('ld-f-nanote'); if (n) n.value = note; }
    if (b.getAttribute('data-pick')) { box.remove(); var dt = document.getElementById('ld-f-nadate'); if (dt) { dt.scrollIntoView({ block: 'center' }); dt.focus(); try { dt.showPicker(); } catch(e){} } return; }
    var d = document.getElementById('ld-f-nadate'); if (d) d.value = b.getAttribute('data-d');
    var ok = await ldSave(leadId, { keepOpen: true });
    if (ok) { box.remove(); _ldcToast('Next step set for ' + _ldDateLbl(b.getAttribute('data-d'))); }
  }; });
}

// ============================================================
// r510 — LEAD SHEET (Joe 12/17, design E). One page: the letterhead of the lead's company from Settings (same as
// proposals — _brandFor), who printed it and when, WHO / THE DEAL / NEXT STEP, the timeline. Print, Save PDF and Email
// all use this one builder. Internal paper, never for the customer.
// ============================================================
function _ldSheetHTML(l, acts){
  var b = (typeof _brandFor === 'function') ? _brandFor({ brand: l.owner_co }) : { cname: coShortName(l.owner_co) };
  var e = _ldcEsc, st = _ldStage(l.stage_id) || {}, me = (typeof _currentUser !== 'undefined' && _currentUser) ? _currentUser.full_name : '';
  var now = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  var dash = function(x){ return (x == null || x === '') ? '—' : e(x); };
  var row = function(k, v){ return '<span style="color:#64748b">' + k + '</span><span>' + v + '</span>'; };
  var h2 = function(t, c){ return '<h2 style="margin:0 0 8px;font-size:14px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:' + c + '">' + t + '</h2>'; };
  var na = l.next_action_date ? '<b>' + e(_ldDateLbl(l.next_action_date)) + (l.next_action_time ? ' ' + e(_ldTimeLbl(l.next_action_time)) : '') + '</b>' + (l.next_action_note ? ' — ' + e(l.next_action_note) : '') : (l.next_action_note ? e(l.next_action_note) : '—');
  var tl = (acts || []).map(function(a){
    var t = _LD_ACT_TAG[a.type] || [a.type || 'Entry'];
    return '<tr data-pb-keep><td style="padding:7px 8px 7px 0;border-bottom:1px solid #e2e8f0;color:#475569;white-space:nowrap;vertical-align:top">' + e(new Date(a.occurred_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</td>' +
      '<td style="padding:7px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;vertical-align:top">' + e(t[0]) + '</td>' +
      '<td style="padding:7px 0 7px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top"><b>' + e(_ldActWho(a, l)) + '</b> — <span style="white-space:pre-wrap">' + e(a.body || '') + '</span></td></tr>';
  }).join('') || '<tr><td colspan="3" style="padding:8px 0;color:#64748b">No activity yet.</td></tr>';
  return '<div class="ld-sheet" style="width:704px;box-sizing:border-box;padding:8px 4px;font-family:Inter,Arial,Helvetica,sans-serif;color:#1f2933;font-size:13px;background:#fff">' +
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:3px solid #0f2f57;padding-bottom:12px">' +
      '<div><div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#64748b">Lead sheet</div>' +
        '<div style="margin-top:4px;font-size:19px;font-weight:700">' + e(l.title || l.company_name || 'Lead') + '</div>' +
        '<div style="margin-top:5px;color:#475569">Stage <b>' + e(st.label || '') + '</b> · Assigned to <b>' + e(_ldPerson(l.assigned_to) || '—') + '</b></div></div>' +
      '<div style="text-align:right;font-size:11px;color:#475569;line-height:1.5">' +
        (b.logoDataUrl ? '<img src="' + b.logoDataUrl + '" alt="" style="max-width:230px;max-height:48px;display:inline-block">' : '') +
        '<div><b style="color:#1f2933">' + e(b.cname || '') + '</b>' + (b.caddr ? '<br>' + e(b.caddr) : '') +
        '<br>' + [b.cphone, b.cemail, b.cweb].filter(Boolean).map(e).join(' · ') + '</div>' +
        '<div style="color:#94a3b8">Printed ' + e(now) + (me ? ' by ' + e(me) : '') + '</div></div></div>' +
    '<div data-pb-keep style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:16px">' +
      '<div style="background:#f4f7fb;border-radius:10px;padding:12px 14px">' + h2('Who', '#1565c0') +
        '<div style="line-height:1.7"><b>' + dash(l.company_name) + '</b><br>' + dash(l.contact_name) + '<br>' + dash(l.contact_email) + '<br>' + dash(l.contact_phone) +
        '<br><span style="color:#64748b">Site address: </span>' + dash(_ldJoinSite({ site_street: _ldSite(l).street, site_city: _ldSite(l).city, site_state: _ldSite(l).state, site_zip: _ldSite(l).zip })) + '</div></div>' +
      '<div style="background:#fff8ec;border-radius:10px;padding:12px 14px">' + h2('The deal', '#a15c00') +
        '<div style="display:grid;grid-template-columns:110px 1fr;row-gap:3px">' +
          row('Source', dash(_ldLabel(_ld.sources, l.source_id))) + row('Interest', dash(l.service_interest)) + row('Est. value', _ldMoney(l.est_value) || '—') +
          row('Chance to win', l.probability != null && l.probability !== '' ? e(l.probability) + '%' : '—') + row('Expected close', l.expected_close ? e(_ldDateLbl(l.expected_close)) : '—') +
          row('Pipeline', dash(_ldLabel(_ld.pipes, l.pipeline_id))) + '</div></div></div>' +
    (l.description ? '<div data-pb-keep style="background:#f4f7fb;border-radius:10px;padding:12px 14px;margin-top:14px">' + h2('Job description', '#1565c0') + '<div style="white-space:pre-wrap">' + e(l.description) + '</div></div>' : '') +
    '<div data-pb-keep style="background:#f5f0fb;border-radius:10px;padding:12px 14px;margin-top:14px">' + h2('Next step', '#6a3fb5') + '<div>' + na + '</div></div>' +
    '<hr style="width:85%;margin:16px auto;border:0;border-top:2px solid #cbd5e1">' +
    h2('Timeline', '#0f2f57') +
    '<table style="width:100%;border-collapse:collapse;border-top:1px solid #cbd5e1">' + tl + '</table>' +
    '<div style="margin-top:18px;font-size:10px;color:#94a3b8">Internal — not for the customer</div>' +
  '</div>';
}
// r511 (live check r510): the sheet reads the SAVED lead — unsaved changes in the open window are saved first,
// like Convert lead, so the paper never shows an old stage or note.
async function _ldSaveOpenFirst(id){
  if (!document.getElementById('modal-ld') || !document.getElementById('ld-f-save') || !_ldCan('lead.edit')) return true;
  var ok = !!(await ldSave(id, { keepOpen: true }));
  // r512: the window stays open, so its timeline must show what the save just recorded (stage change etc.).
  if (ok && document.getElementById('modal-ld')) { try { await ldLoadActivities(id); } catch(e){} }
  return ok;
}
async function _ldSheetData(id){
  if (!(await _ldSaveOpenFirst(id))) return null;
  var l = _ld.leads.find(function(x){ return x.id === id; }); if (!l) { _ldcToast('Lead not found.', 'error'); return null; }
  var r = await _ldActsFetch(id); if (r.error) { _ldcToast('Could not load the timeline: ' + (r.error.message || 'error'), 'error'); return null; }
  return { l: l, acts: r.data || [] };
}
function _ldSheetName(l){ var b = (typeof _brandFor === 'function') ? _brandFor({ brand: l.owner_co }) : {}; return ((b.cabbr || coShortName(l.owner_co) || '') + ' Lead - ' + (l.title || l.company_name || 'lead')).replace(/[\\/:*?"<>|]+/g, ' ').trim(); }
async function ldSheetPrint(id){
  var w = window.open('', '_blank'); if (!w) { _ldcToast('Allow pop-ups to print.', 'error'); return; }
  var d = await _ldSheetData(id); if (!d) { w.close(); return; }
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + _ldcEsc(_ldSheetName(d.l)) + '</title>' +
    '<style>@page{size:letter;margin:0.5in}body{margin:0}tr{break-inside:avoid}[data-pb-keep]{break-inside:avoid}</style></head><body>' + _ldSheetHTML(d.l, d.acts) + '</body></html>');
  w.document.close(); w.focus(); setTimeout(function(){ try { w.print(); } catch(e){} }, 400);
}
// The PDF libraries load on first use, the same way the proposal email loads them (r510 live check: they weren't there).
async function _ldPdfLibs(){
  var add = function(src){ return new Promise(function(res, rej){ var el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = rej; document.head.appendChild(el); }); };
  if (typeof html2canvas === 'undefined') await add('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
  if (typeof window.jspdf === 'undefined' && typeof window.jsPDF === 'undefined') await add('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
}
async function _ldSheetPdf(d){
  try { await _ldPdfLibs(); } catch(e){ _ldcToast('Could not load the PDF maker — check the connection and try again.', 'error'); return null; }
  if (typeof _pdfFromDiv !== 'function') { _ldcToast('The PDF maker is not available — reload ProBid and try again.', 'error'); return null; }
  var host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
  host.innerHTML = _ldSheetHTML(d.l, d.acts); document.body.appendChild(host);
  try { return await _pdfFromDiv(host.firstChild, { repeatHeads:true, footer: _ldSheetName(d.l), blocks: 'tr,[data-pb-keep]' }); } finally { host.remove(); }
}
async function ldSheetPdf(id){
  var d = await _ldSheetData(id); if (!d) return;
  _ldcToast('Making the PDF…', 'info');
  var pdf = await _ldSheetPdf(d); if (!pdf) return;
  pdf.save(_ldSheetName(d.l) + '.pdf');
}
// Email: a review window first (To / CC / subject / message), then the sheet goes as a PDF through the server
// (send-mail purpose 'lead' = lead.edit). Sent as the company's alert sender; replies go to the person who sent it.
async function ldSheetEmail(id){
  if (!(await _ldSaveOpenFirst(id))) return;
  var l = _ld.leads.find(function(x){ return x.id === id; }); if (!l) return;
  if (!_ldCan('lead.edit')) { _ldcToast('Emailing a lead needs "Create & Edit Leads".', 'error'); return; }
  var me = (typeof _currentUser !== 'undefined' && _currentUser) ? _currentUser.full_name : '';
  var o = document.getElementById('modal-ld-mail'); if (o) o.remove();
  var inp = 'width:100%;height:40px;padding:0 11px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;box-sizing:border-box';
  var lab = 'font-size:12px;font-weight:600;color:#475569;display:block;margin:10px 0 4px';
  var h = '<div class="modal-overlay open" id="modal-ld-mail" style="z-index:12100" data-no-backdrop-close="1"><div class="modal-box" style="max-width:560px">' +
    '<div class="modal-head"><h3>Email lead sheet</h3><button class="btn-icon" aria-label="Close" onclick="document.getElementById(\'modal-ld-mail\').remove()">✕</button></div>' +
    '<div class="modal-body">' +
      '<label for="ldm-to" style="' + lab + ';margin-top:0">To</label><input id="ldm-to" style="' + inp + '" placeholder="name@company.com" data-email-lookup="1">' +
      '<label for="ldm-cc" style="' + lab + '">CC</label><input id="ldm-cc" style="' + inp + '" data-email-lookup="1">' +
      '<div style="margin-top:10px"></div>' + (typeof bccRowHTML === 'function' ? bccRowHTML('ldm-bcc', 'font-size:12px;font-weight:600;color:#475569;display:block;margin:0 0 4px', 'flex:1;min-width:0;height:40px;padding:0 11px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;box-sizing:border-box') : '') +   // r515
      '<label for="ldm-subj" style="' + lab + '">Subject</label><input id="ldm-subj" style="' + inp + '" value="' + _ldcEsc('Lead: ' + (l.title || l.company_name || '')) + '">' +
      '<label for="ldm-msg" style="' + lab + '">Message</label><textarea id="ldm-msg" rows="4" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:9px 11px;font-size:14px">' + _ldcEsc('Lead sheet attached.' + (me ? '\n\n— ' + me : '')) + '</textarea>' +
      '<div style="font-size:12px;color:#64748b;margin-top:8px">Attached: ' + _ldcEsc(_ldSheetName(l)) + '.pdf · internal — not for the customer. Replies come back to you.</div>' +
    '</div>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #eceff1">' +
      '<button class="btn btn-ghost" onclick="document.getElementById(\'modal-ld-mail\').remove()">Cancel</button>' +
      '<button class="btn btn-primary" id="ldm-send" onclick="ldSheetEmailSend(\'' + l.id + '\')">Send</button></div></div></div>';
  var w = document.createElement('div'); w.innerHTML = h; document.body.appendChild(w.firstChild);
  if (typeof attachEmailLookup === 'function') { try { attachEmailLookup(document.getElementById('ldm-to')); attachEmailLookup(document.getElementById('ldm-cc')); attachEmailLookup(document.getElementById('ldm-bcc')); } catch(e){} }
  setTimeout(function(){ var t = document.getElementById('ldm-to'); if (t) t.focus(); }, 50);
}
async function ldSheetEmailSend(id){
  var split = function(v){ return String(v || '').split(/[,;\s]+/).map(function(x){ return x.trim(); }).filter(Boolean); };
  var to = split((document.getElementById('ldm-to') || {}).value), cc = split((document.getElementById('ldm-cc') || {}).value), bcc = split((document.getElementById('ldm-bcc') || {}).value);   // r515
  var subj = ((document.getElementById('ldm-subj') || {}).value || '').trim(), msg = ((document.getElementById('ldm-msg') || {}).value || '').trim();
  var re = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  if (!to.length) { _ldcToast('Add at least one recipient.', 'error'); return; }
  var bad = to.concat(cc, bcc).filter(function(x){ return !re.test(x); }); if (bad.length) { _ldcToast('Check this email address: ' + bad[0], 'error'); return; }
  if (typeof confirmRecipients === 'function') { var rc = await confirmRecipients(to, cc, bcc); if (!rc) return; to = rc.to; cc = rc.cc; bcc = rc.bcc || bcc; }
  var mc = (typeof mailCfg === 'function') ? mailCfg() : {}; if (mc.missing) { _ldcToast(mc.missing, 'error'); return; }
  var s = (typeof DB !== 'undefined' && DB.settings) ? DB.settings : {};
  var btn = document.getElementById('ldm-send'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  try {
    var d = await _ldSheetData(id); if (!d) return;
    var pdf = await _ldSheetPdf(d); if (!pdf) return;
    var fd = new FormData();
    var b = (typeof _brandFor === 'function') ? _brandFor({ brand: d.l.owner_co }) : {};
    fd.append('from', String(s.notifFrom || '').trim() || ((b.cabbr || b.cname || coShortName(d.l.owner_co)) + ' ProBid <notifications@' + mc.domain + '>'));
    fd.append('to', to.join(','));
    if (cc.length) fd.append('cc', cc.join(','));
    if (bcc.length) fd.append('bcc', bcc.join(','));   // r515
    var meEmail = (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.email) || '';
    if (meEmail) fd.append('h:Reply-To', meEmail);
    fd.append('subject', subj || ('Lead: ' + (d.l.title || d.l.company_name || '')));
    fd.append('text', msg || 'Lead sheet attached.');
    fd.append('html', '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;white-space:pre-wrap">' + _ldcEsc(msg || 'Lead sheet attached.') + '</div>');
    fd.append('attachment', pdf.output('blob'), _ldSheetName(d.l) + '.pdf');
    fd.append('o:tracking-clicks', 'no'); fd.append('v:probid_type', 'lead'); fd.append('v:probid_id', String(id));
    var res = await mgSend(fd, 'lead'); var j = await res.json().catch(function(){ return {}; });
    if (!res.ok) { _ldcToast('Not sent: ' + (j.message || ('status ' + res.status)), 'error'); return; }
    await _sb.from('lead_activities').insert({ lead_id: id, type: 'email', body: 'Lead sheet emailed to ' + to.join(', ') + (cc.length ? ' (cc ' + cc.join(', ') + ')' : '') });
    var m = document.getElementById('modal-ld-mail'); if (m) m.remove();
    _ldcToast('Lead sheet emailed to ' + to.join(', '));
    ldLoadActivities(id);
  } catch(e){ _ldcToast('Not sent: ' + ((e && e.message) || e), 'error'); }
  finally { var bt = document.getElementById('ldm-send'); if (bt) { bt.disabled = false; bt.textContent = 'Send'; } }
}

// r382: a lead reminder (bell or email link #/open/lead/<id>) opens that lead once the board has loaded.
async function ldOpenFromNotif(id){
  for (var i = 0; i < 40 && !_ld.loaded; i++) await new Promise(function(r){ setTimeout(r, 250); });
  if (!_ld.loaded) return;
  var l = _ld.leads.find(function(x){ return x.id === id; });
  if (!l) { _ldcToast('That lead is no longer open to you (it may have been deleted, closed or handed to someone else).', 'error'); return; }
  if (l.owner_co !== _ld.co) { _ld.co = l.owner_co; }
  if (l.pipeline_id !== _ld.pipe) { _ld.pipe = l.pipeline_id; }
  _ldDraw();
  ldOpen(id);
}

// ============================================================
// r384 (step 4e) — TURN A LEAD INTO WORK. Any OPEN lead offers Create quote / Create work order / Make customer
// (Joe 2026-12-05: you quote before you win, and service work can skip the quote). The lead's outcome is then driven
// by the DATABASE from its quote / work order (trg_quote_lead_sync / trg_wo_lead_sync): quote created → the pipeline's
// quote stage; quote Won/Approved or a work order → Won; quote Lost or WO voided before invoicing → Lost with the reason
// left blank ("⚠ Why lost?"); "No Charge" stays Won. Nothing links until the quote / work order is actually SAVED.
// ============================================================
function _ldNorm(s){ return String(s == null ? '' : s).trim().toLowerCase(); }
function _ldCustName(l){ return (l.company_name || l.contact_name || l.title || '').trim(); }
function _ldCustById(id){ return id ? (DB.customers || []).find(function(c){ return c.id === id; }) || null : null; }
// "Street, City, ST 12345" → parts; anything that doesn't read that way stays in the street line for the person to fix.
function _ldSplitAddr(a){
  a = String(a || '').trim(); if (!a) return null;
  var p = a.split(',').map(function(x){ return x.trim(); }).filter(Boolean);
  var out = { street: a, city: '', state: '', zip: '' };
  if (p.length >= 3) {
    var m = p[p.length - 1].match(/^([A-Za-z]{2})\.?\s*(\d{5}(?:-\d{4})?)?$/);
    if (m) { out.street = p.slice(0, p.length - 2).join(', '); out.city = p[p.length - 2]; out.state = m[1].toUpperCase(); out.zip = m[2] || ''; }
  }
  return out;
}

// Existing customers this lead could be: same company + same name, or a contact with the lead's email.
function _ldCustMatches(l){
  var name = _ldNorm(_ldCustName(l)), em = _ldNorm(l.contact_email);
  var inCo = function(c){ return c && c.active !== false && (!c.ownerCo || c.ownerCo === l.owner_co); };
  var hits = (DB.customers || []).filter(function(c){ return inCo(c) && name && _ldNorm(c.name) === name; });
  // r439: also names that contain each other ("TEST A" vs "TEST A — Eric's DCC customer", "Acme" vs "Acme Corp"), so the
  // person is asked before a near-duplicate customer is made (Test Eric run 12/8). Exact matches stay first.
  if (name.length >= 3) (DB.customers || []).forEach(function(c){
    var cn = _ldNorm(c.name);
    if (inCo(c) && cn && cn !== name && hits.indexOf(c) < 0 && (cn.indexOf(name) >= 0 || (cn.length >= 3 && name.indexOf(cn) >= 0))) hits.push(c);
  });
  if (em) (DB.contacts || []).forEach(function(ct){
    if (_ldNorm(ct.email) !== em) return;
    var c = _ldCustById(ct.customerId);
    if (inCo(c) && hits.indexOf(c) < 0) hits.push(c);
  });
  return hits.slice(0, 6);
}

// Ask: use an existing customer, or create a new one. Resolves {id} | {create:true} | null (cancel).
function _ldAskCustomer(l, hits){
  return new Promise(function(resolve){
    var old = document.getElementById('modal-ld-cust'); if (old) old.remove();
    var w = document.createElement('div');
    w.innerHTML = '<div class="modal-overlay open" id="modal-ld-cust" style="z-index:13000" data-no-backdrop-close="1"><div class="modal-box sm" style="max-width:460px">' +
      '<div class="modal-head"><h3>Is this an existing customer?</h3></div><div class="modal-body">' +
      '<div style="font-size:13px;color:#546e7a;margin-bottom:8px">These customers in ' + _ldcEsc(coShortName(l.owner_co)) + ' match or look like the lead\'s name or email:</div>' +
      hits.map(function(c){ return '<button class="btn btn-outline" style="display:block;width:100%;text-align:left;margin-bottom:6px" data-cid="' + _ldcEsc(c.id) + '">🏢 Use <strong>' + _ldcEsc(c.name) + '</strong>' +
        (c.city ? ' <span style="color:#78909c">· ' + _ldcEsc(c.city) + '</span>' : '') + (c.accountNumber ? ' <span style="color:#78909c">· #' + _ldcEsc(c.accountNumber) + '</span>' : '') + '</button>'; }).join('') +
      '<button class="btn btn-primary" style="display:block;width:100%;margin-top:6px" id="ld-cust-new">+ Create a new customer "' + _ldcEsc(_ldCustName(l)) + '"</button>' +
      '<div style="text-align:right;margin-top:10px"><button class="btn btn-ghost" id="ld-cust-c">Cancel</button></div>' +
      '</div></div></div>';
    document.body.appendChild(w.firstChild);
    var done = function(v){ var m = document.getElementById('modal-ld-cust'); if (m) m.remove(); resolve(v); };
    document.getElementById('ld-cust-c').onclick = function(){ done(null); };
    document.getElementById('ld-cust-new').onclick = function(){ done({ create: true }); };
    Array.prototype.forEach.call(document.querySelectorAll('#modal-ld-cust [data-cid]'), function(b){ b.onclick = function(){ done({ id: b.getAttribute('data-cid') }); }; });
  });
}

// The customer step shared by all three actions. Returns { cust, contact } or null. A NEW customer goes through the normal
// cloud save (_pushCustomerToCloud: _markConfirmed, the keep-deleted guards) with the LEAD's company and assigned person;
// it must be confirmed by the cloud before anything links to it (the quote / work order / lead all reference it).
// r613: the question asked before any convert. Reads the window's current company / contact (what Save is about to store).
async function _ldConfirmConvert(id, kind){
  var l = _ldOpenLead(id) || {}, g = function(i){ var e = document.getElementById(i); return e ? String(e.value || '').trim() : ''; };
  var linked = l.customer_id ? _ldCustById(l.customer_id) : null;
  var name = g('ld-f-company') || g('ld-f-contact') || g('ld-f-title') || _ldCustName(l) || 'this lead';
  var next = kind === 'quote' ? 'a quote' : kind === 'wo' ? 'a work order' : '';
  var msg, title, ok;
  if (linked) { msg = 'Start ' + next + ' for ' + (linked.name || name) + '?'; title = 'Start ' + next; ok = 'Start ' + (kind === 'wo' ? 'work order' : 'quote'); }
  else if (l.customer_id) { msg = 'Start ' + (next || 'this') + ' from this lead?'; title = 'Convert lead'; ok = 'Continue'; }
  else { msg = 'Create customer ' + name + (next ? ' and start ' + next : '') + '?\n\nThe lead is saved first. If a customer with a similar name already exists you can pick it instead.';
         title = 'Create customer'; ok = 'Create customer'; }
  if (typeof showConfirm !== 'function') return true;
  return !!(await showConfirm(msg, { title: title, okLabel: ok }));
}
async function _ldEnsureCustomer(l){
  if (!_ldCan('lead.edit')) { _ldcToast('You can view leads but not change them.', 'error'); return null; }
  if (typeof hasPermission === 'function' && !hasPermission('cust.edit') && !_ldCustById(l.customer_id)) { _ldcToast('Making a customer needs permission to add customers.', 'error'); return null; }
  var cust = _ldCustById(l.customer_id), created = false;
  if (l.customer_id && !cust) { _ldcToast('The customer linked to this lead is not loaded on this device yet — wait for the sync and try again.', 'error'); return null; }
  if (!cust) {
    var name = _ldCustName(l);
    if (!name) { _ldcToast('Give the lead a prospect company or contact name first.', 'error'); return null; }
    var hits = _ldCustMatches(l), pick = { create: true };
    if (hits.length) { pick = await _ldAskCustomer(l, hits); if (!pick) return null; }
    if (pick.id) cust = _ldCustById(pick.id);
    else {
      cust = { id: (typeof makeUUID === 'function') ? makeUUID() : null, name: name, phone: l.contact_phone || '', email: _ldNorm(l.contact_email),
               street: '', city: '', state: '', zip: '', address: '', notes: '', active: true,
               ownerCo: l.owner_co, assignedTo: l.assigned_to || null,   // rule 67/62: the lead's company and the lead's person
               createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      if (!cust.id) { _ldcToast('Could not create an id for the customer.', 'error'); return null; }
      try { if (typeof _allocCustomerNumber === 'function') cust.accountNumber = await _allocCustomerNumber(); } catch(e){}
      if (!DB.customers) DB.customers = [];
      DB.customers.push(cust);
      if (typeof _pushCustomerToCloud === 'function') await _pushCustomerToCloud(cust);
      if (cust._synced !== true) { _ldcToast('The customer was saved on this device but the cloud has not confirmed it yet — try again in a moment.', 'error'); if (typeof saveDB === 'function') saveDB(); return null; }
      created = true;
    }
  }
  // the contact: reuse one under this customer with the same email or name, else make it from the lead
  var contact = l.contact_id ? (DB.contacts || []).find(function(c){ return c.id === l.contact_id; }) : null;
  if (!contact && l.contact_name) {
    contact = (DB.contacts || []).find(function(c){ return c.customerId === cust.id && ((l.contact_email && _ldNorm(c.email) === _ldNorm(l.contact_email)) || _ldNorm(c.name) === _ldNorm(l.contact_name)); }) || null;
    if (!contact) {
      contact = { id: (typeof makeUUID === 'function') ? makeUUID() : null, name: l.contact_name, company: cust.name, phone: l.contact_phone || '', email: _ldNorm(l.contact_email),
                  customerId: cust.id, ownerCo: cust.ownerCo || l.owner_co, notes: '' };
      if (contact.id) {
        if (!DB.contacts) DB.contacts = [];
        DB.contacts.push(contact);
        if (typeof _pushContactToCloud === 'function') await _pushContactToCloud(contact);
        if (contact._synced !== true) contact = null;   // the customer is fine without it; the contact retries with the normal sync
      } else contact = null;
    }
  }
  if (typeof saveDB === 'function') saveDB();
  var patch = {};
  if (l.customer_id !== cust.id) patch.customer_id = cust.id;
  if (created && !l.converted_customer_id) patch.converted_customer_id = cust.id;
  if (contact && l.contact_id !== contact.id) patch.contact_id = contact.id;
  if (created && contact && !l.converted_contact_id) patch.converted_contact_id = contact.id;
  if (Object.keys(patch).length) { var row = await _ldUpdate(l.id, patch); if (!row) return null; }
  if (created && typeof auditLog === 'function') auditLog('lead_customer_made', 'lead', l.id, { new: { id: cust.id, name: cust.name }, note: 'Customer "' + cust.name + '" made from lead "' + (l.title || l.company_name) + '" (' + coShortName(l.owner_co) + ')' });
  return { cust: cust, contact: contact, created: created };
}

function _ldOpenLead(id){ return _ld.leads.find(function(x){ return x.id === id; }) || null; }

async function ldMakeCustomer(id){
  var l = _ldOpenLead(id); if (!l) return;
  var r = await _ldEnsureCustomer(l); if (!r) return;
  _ldcToast(r.created ? 'Customer "' + r.cust.name + '" created and linked' : 'Linked to customer "' + r.cust.name + '"');
  ldClose(); _ldRedrawView(); ldOpen(id);
}

async function ldCreateQuote(id){
  var l = _ldOpenLead(id); if (!l) return;
  if (typeof hasPermission === 'function' && !hasPermission('quote.create')) { _ldcToast('Creating quotes needs quote permission.', 'error'); return; }
  var r = await _ldEnsureCustomer(l); if (!r) return;
  ldClose();
  if (typeof clearQQ === 'function') await clearQQ(true);
  if (typeof goPage === 'function') goPage('qq');
  setTimeout(async function(){
    if (typeof clearQQ === 'function') await clearQQ(true);
    // the quote follows its letterhead (rule 67): start it on the lead's company letterhead when this person may use it
    var bs = document.getElementById('qq-brand');
    if (bs && Array.prototype.some.call(bs.options, function(o){ return o.value === l.owner_co; }) && typeof _applyBrandPickerGate === 'function') {
      _applyBrandPickerGate(l.owner_co);
      var lr = document.getElementById('qq-lr'); if (lr && typeof companyLaborRate === 'function') lr.value = companyLaborRate(l.owner_co, 'Standard');
    }
    if (typeof selectCustomer === 'function') selectCustomer(r.cust.id);
    if (r.contact && typeof selectContact === 'function') selectContact(r.contact.id);
    var site = _ldSite(l);
    if (site.street || site.city) {
      [['qq-ad', site.street], ['qq-city', site.city], ['qq-state', site.state], ['qq-zip', site.zip]].forEach(function(x){ var e = document.getElementById(x[0]); if (e) e.value = x[1]; });
      if (typeof _qqSiteSetAuto === 'function') _qqSiteSetAuto(false);   // the lead's site is a typed site — a later pick won't overwrite it
      var sid = document.getElementById('qq-site-id'); if (sid) sid.value = '';
    }
    var jn = document.getElementById('qq-jn'); if (jn && l.title) jn.value = l.title;
    var lid = document.getElementById('qq-lead-id'); if (lid) lid.value = l.id;   // carried by getQData → links on SAVE only
    if (typeof _qqRefreshStatusUI === 'function') _qqRefreshStatusUI();   // r610: the checks + stage card read the filled boxes
    _ldcToast('Quote started from the lead — it links to the lead when you save it.');
  }, 250);
}

async function ldCreateWO(id){
  var l = _ldOpenLead(id); if (!l) return;
  if (typeof hasPermission === 'function' && !hasPermission('wo.create')) { _ldcToast('Creating work orders needs work-order permission.', 'error'); return; }
  var r = await _ldEnsureCustomer(l); if (!r) return;
  ldClose();
  var req = l.description && String(l.description).trim() ? String(l.description).trim()   // r608: the job description is the work-order request
          : [l.service_interest, l.next_action_note].filter(function(x){ return x && String(x).trim(); }).join(' — ');
  if (typeof openNewWOForCustomer === 'function') openNewWOForCustomer(r.cust.id, r.cust.name, {
    leadId: l.id, contactId: r.contact ? r.contact.id : null, site: (function(x){ return (x.street || x.city) ? x : null; })(_ldSite(l)), description: req || l.title || ''
  });
}

// Links shown on the card and in the form: where the lead's work went.
function _ldLinks(l){
  var out = [];
  var c = _ldCustById(l.customer_id);
  if (l.customer_id) out.push({ icon: '🏢', text: c ? c.name : 'Customer', fn: 'openCustomerProfile', id: l.customer_id });
  if (l.converted_quote_id) { var q = (DB.quotes || []).find(function(x){ return x.id === l.converted_quote_id; }); out.push({ icon: '📄', text: q ? (q.num || 'Quote') + (q.status ? ' · ' + q.status : '') : 'Quote', fn: 'editQuote', id: l.converted_quote_id, page: 'qq' }); }
  if (l.converted_wo_id) { var w = (DB.workOrders || []).find(function(x){ return x.id === l.converted_wo_id; }); out.push({ icon: '🔧', text: w ? (w.woNumber || 'Work order') + (w.status ? ' · ' + w.status : '') : 'Work order', fn: 'openWorkOrder', id: l.converted_wo_id, page: 'workorders' }); }
  return out;
}
function ldGoLink(fn, id, page){
  ldClose();
  if (page && typeof goPage === 'function') goPage(page);
  setTimeout(function(){ var f = window[fn]; if (typeof f === 'function') f(id); else _ldcToast('That record is not loaded on this device.', 'error'); }, page ? 200 : 0);
}
function _ldLinksHTML(l, small){
  return _ldLinks(l).map(function(k){
    return '<a href="javascript:void(0)" onclick="event.stopPropagation();ldGoLink(\'' + k.fn + '\',\'' + _ldcEsc(k.id) + '\',' + (k.page ? '\'' + k.page + '\'' : 'null') + ')" ' +
      'style="display:inline-block;margin:2px 4px 0 0;padding:1px 6px;border-radius:10px;background:#eef3f8;color:#1565c0;text-decoration:none;font-size:' + (small ? '11' : '12') + 'px">' + k.icon + ' ' + _ldcEsc(k.text) + '</a>';
  }).join('');
}
// "⚠ Why lost?" — an automatic Lost (quote lost / work order voided) leaves the reason blank for the person to pick.
function _ldNeedsReason(l){ return l.status === 'lost' && !l.lost_reason_id; }
async function ldPickLostReason(id){
  var l = _ldOpenLead(id); if (!l) return;
  if (!_ldCan('lead.edit')) { _ldcToast('You can view leads but not change them.', 'error'); return; }
  var a = await ldAskLost(l); if (!a) return;
  var saved = await _ldUpdate(id, { lost_reason_id: a.reasonId, lost_note: a.note || l.lost_note || null }); if (!saved) return;
  _ldcToast('Lost reason saved'); _ldRedrawView();
}

// r384: on the customer profile, a small read-only line listing the leads that made or used this customer.
// The database decides which leads the person may see (company scope, own-only); nothing shows when there are none.
async function ldLoadCustomerLeads(customer){
  var stats = document.getElementById('cp-stats'); if (!stats || !customer || typeof _sb === 'undefined' || !_sb) return;
  var line = document.getElementById('cp-leads-line');
  if (!line) { line = document.createElement('div'); line.id = 'cp-leads-line'; line.style.cssText = 'font-size:12px;color:#37474f;margin:8px 0 2px;background:#fff;border-radius:6px;padding:4px 10px;display:none'; stats.parentNode.insertBefore(line, stats.nextSibling); }   // r385: white pill, readable on the blue profile header
  line.innerHTML = ''; line.style.display = 'none';
  if (!_ldCan('page.leads')) return;
  var r = await _sb.from('leads').select('id,title,company_name,status').eq('customer_id', customer.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(10);
  if (typeof _cpCustomerId !== 'undefined' && _cpCustomerId !== customer.id) return;   // the person opened another customer meanwhile
  if (r.error || !r.data || !r.data.length) return;
  var badge = { open: '#1565c0', won: '#2e7d32', lost: '#c62828' };
  line.style.display = 'block';
  line.innerHTML = '🎯 <strong>Leads:</strong> ' + r.data.map(function(x){
    return '<a href="javascript:void(0)" onclick="if(typeof closeCustomerProfile===\'function\')closeCustomerProfile();goPage(\'leads\');ldOpenFromNotif(\'' + x.id + '\')" style="margin-right:8px;color:' + (badge[x.status] || '#546e7a') + '">' + _ldcEsc(x.title || x.company_name || 'Lead') + ' (' + _ldcEsc(x.status) + ')</a>';
  }).join('');
}

// ============================================================
// r386 (step 4f) — LEAD REPORTS. Numbers come from ONE database function, lead_report() (security invoker: the person's
// own scope — company + own-only). Money = PRE-TAX subtotal of the non-void invoices of the lead's quotes / work orders
// (Joe 2026-12-05); Won/Lost count by when the lead closed, money by invoice date. $ shows only with page.invoices.
// ============================================================
function _ldRepDefaults(){
  if (!_ld.rep) { var t = _ldToday(), d = new Date(t + 'T12:00:00'); d.setDate(1); d.setMonth(d.getMonth() - 2);
    _ld.rep = { from: d.toISOString().slice(0, 10), to: t, person: '' }; }
  return _ld.rep;
}
function _ldReportShellHTML(){
  var r = _ldRepDefaults(), inp = 'padding:6px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:13px;width:auto;min-height:0';
  var people = (_ldPeopleFor(_ld.co) || (typeof _CO_PEOPLE !== 'undefined' ? _CO_PEOPLE : []) || []).slice().sort(function(a, b){ return (a.full_name || '').localeCompare(b.full_name || ''); });
  return '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;font-size:13px;color:#455a64">' +
    '<label>From <input type="date" id="ld-rep-from" value="' + r.from + '" style="' + inp + '"></label>' +
    '<label>To <input type="date" id="ld-rep-to" value="' + r.to + '" style="' + inp + '"></label>' +
    '<label>Person <select id="ld-rep-person" style="' + inp + '"><option value="">Everyone I can see</option>' +
      people.map(function(p){ return '<option value="' + p.id + '"' + (p.id === r.person ? ' selected' : '') + '>' + _ldcEsc(p.full_name || '') + '</option>'; }).join('') + '</select></label>' +
    '<button class="btn btn-primary btn-sm" onclick="ldRunReport(true)">Run</button>' +
    '<button class="btn btn-outline btn-sm" onclick="ldReportCsv()">⬇ CSV</button>' +
  '</div><div id="ld-rep" style="font-size:13px;color:#90a4ae">Loading…</div>';
}
async function ldRunReport(fromForm){
  var r = _ldRepDefaults(), g = function(i){ var e = document.getElementById(i); return e ? e.value : ''; };
  if (fromForm) { r.from = g('ld-rep-from') || r.from; r.to = g('ld-rep-to') || r.to; r.person = g('ld-rep-person'); }
  if (r.from > r.to) { _ldcToast('"From" must be on or before "To".', 'error'); return; }
  var box = document.getElementById('ld-rep'); if (box) box.innerHTML = 'Loading…';
  var res = await _sb.rpc('lead_report', { p_co: _ld.co, p_from: r.from, p_to: r.to, p_pipeline: _ld.pipe || null, p_person: r.person || null });
  box = document.getElementById('ld-rep'); if (!box) return;
  if (res.error) { box.innerHTML = '<div style="color:#c62828">Could not run the report: ' + _ldcEsc(res.error.message || 'error') + '</div>'; return; }
  _ld.repData = res.data;
  var team = await _ldTeamRows(r);   // r609: who is following up, from the leads + activity this person may see
  box = document.getElementById('ld-rep'); if (!box) return;
  _ld.repTeam = team;
  box.innerHTML = _ldTeamHTML(team, r) + _ldReportHTML(res.data);
}
// r609 (Joe 12/20) — TEAM FOLLOW-UP: one row per person whose leads I can see in this company/pipeline. Open leads and their
// estimated value, next steps overdue, open leads with no next step, oldest touch, and the calls / emails / texts / meetings /
// notes they logged in the report's period (lead_activities rows I may read — row security follows the lead).
async function _ldTeamRows(r){
  var today = _ldToday();
  var mine = _ld.leads.filter(function(l){ return l.owner_co === _ld.co && (!_ld.pipe || l.pipeline_id === _ld.pipe) && (!r.person || l.assigned_to === r.person); });
  var by = {}, row = function(id){ id = id || ''; return by[id] || (by[id] = { id: id, open: 0, est: 0, overdue: 0, noNext: 0, won: 0, lost: 0, why: {}, acts: { call: 0, email: 0, text: 0, meeting: 0, note: 0 }, actTotal: 0, lastTouch: null }); };
  mine.forEach(function(l){
    var x = row(l.assigned_to);
    if (l.status === 'open') {
      x.open++; x.est += Number(l.est_value) || 0;
      if (!l.next_action_date) x.noNext++; else if (l.next_action_date < today) x.overdue++;
      if (l.last_activity_at && (!x.lastTouch || l.last_activity_at < x.lastTouch)) x.lastTouch = l.last_activity_at;
    } else {
      var d = _ldLocalDay(l.stage_changed_at);
      if (d >= r.from && d <= r.to) { if (l.status === 'won') x.won++; else if (l.status === 'lost') { x.lost++;
        var rs = (_ld.reasons || []).find(function(z){ return z.id === l.lost_reason_id; }), k = rs ? (rs.label || rs.name || 'Other') : 'Not picked yet';   // r613
        x.why[k] = (x.why[k] || 0) + 1; } }
    }
  });
  var ids = mine.map(function(l){ return l.id; });
  if (ids.length) {
    var from = new Date(r.from + 'T00:00:00').toISOString(), to = new Date(r.to + 'T23:59:59').toISOString();
    for (var i = 0; i < ids.length; i += 200) {
      var q = await _sb.from('lead_activities').select('lead_id,type,actor,occurred_at').in('lead_id', ids.slice(i, i + 200))
        .in('type', ['call', 'email', 'text', 'meeting', 'note']).gte('occurred_at', from).lte('occurred_at', to).limit(5000);
      if (q.error) break;
      (q.data || []).forEach(function(a){ var x = row(a.actor); x.acts[a.type] = (x.acts[a.type] || 0) + 1; x.actTotal++; });
    }
  }
  return Object.keys(by).map(function(k){ return by[k]; }).filter(function(x){ return x.id; })
    .sort(function(a, b){ return (_ldPerson(a.id) || '').localeCompare(_ldPerson(b.id) || ''); });
}
function _ldTeamHTML(rows, r){
  var th = 'padding:6px 8px;text-align:left;font-size:11px;color:#546e7a;text-transform:uppercase;background:#f0f4f8', td = 'padding:6px 8px;border-bottom:1px solid #f0f4f8';
  var warn = function(n){ return n ? '<span style="color:#c62828;font-weight:700">' + n + '</span>' : '0'; };
  var days = function(ts){ if (!ts) return '—'; var d = Math.floor((Date.now() - Date.parse(ts)) / 86400000); return d <= 0 ? 'today' : d + ' d ago'; };
  return '<div style="margin-bottom:16px"><div style="font-size:12px;font-weight:800;color:#37474f;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Team follow-up</div>' +
    '<div style="font-size:11px;color:#90a4ae;margin-bottom:4px">Open leads right now; activity, won and lost in the period above. Click a name to see that person\'s leads.</div>' +
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px;color:#37474f;background:#fff"><thead><tr>' +
    ['Person', 'Open leads', 'Est. value', 'Overdue next steps', 'No next step', 'Oldest touch (open)', 'Calls', 'Emails', 'Texts', 'Meetings', 'Notes', 'Won', 'Lost', 'Win rate', 'Lost because'].map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(function(x){
      return '<tr><td style="' + td + '"><a href="javascript:void(0)" onclick="ldTeamPerson(\'' + x.id + '\')" style="font-weight:700;color:#1565c0">' + _ldcEsc(_ldPerson(x.id) || '(someone no longer active)') + '</a></td>' +
        '<td style="' + td + '">' + x.open + '</td><td style="' + td + '">' + _ldUSD(x.est) + '</td><td style="' + td + '">' + warn(x.overdue) + '</td><td style="' + td + '">' + warn(x.noNext) + '</td>' +
        '<td style="' + td + '">' + days(x.lastTouch) + '</td>' +
        ['call', 'email', 'text', 'meeting', 'note'].map(function(k){ return '<td style="' + td + '">' + (x.acts[k] || 0) + '</td>'; }).join('') +
        '<td style="' + td + '">' + x.won + '</td><td style="' + td + '">' + x.lost + '</td>' +
        '<td style="' + td + ';font-weight:700" title="won ÷ (won + lost), closed in the period">' + _ldRate(x.won, x.lost) + '</td>' +   // r613
        '<td style="' + td + ';font-size:12px">' + _ldWhyText(x.why) + '</td></tr>';
    }).join('') : '<tr><td style="' + td + ';color:#90a4ae" colspan="15">No leads here.</td></tr>') + '</tbody></table></div></div>';
}
// r613: "Price 4 · Timing 1" — most first; "Not picked yet" = lost automatically, reason still to pick
function _ldWhyText(why){
  var k = Object.keys(why || {}); if (!k.length) return '—';
  return k.sort(function(a, b){ return why[b] - why[a] || a.localeCompare(b); })
    .map(function(n){ return '<span style="white-space:nowrap' + (n === 'Not picked yet' ? ';color:#e65100' : '') + '">' + _ldcEsc(n) + ' ' + why[n] + '</span>'; }).join(' · ');
}
function ldTeamPerson(id){ _ld.person = id; _ld.status = 'open'; _ld.view = 'list'; _ld.drill = null; _ldDraw(); }
function _ldUSD(n){ n = Number(n) || 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
function _ldRate(w, l){ return (w + l) ? Math.round(1000 * w / (w + l)) / 10 + '%' : '—'; }
function _ldReportHTML(d){
  if (!d) return '';
  var money = d.can_money === true;
  var card = function(v, lbl, sub){ return '<div style="background:#fff;border:1px solid #e0e7ef;border-radius:8px;padding:10px 14px;min-width:130px"><div style="font-size:20px;font-weight:800;color:#263238">' + v + '</div><div style="font-size:11px;color:#607d8b;text-transform:uppercase;letter-spacing:.4px">' + lbl + '</div>' + (sub ? '<div style="font-size:11px;color:#90a4ae">' + sub + '</div>' : '') + '</div>'; };
  var R = d.results || {}, I = d.invoiced || null;
  var th = 'padding:6px 8px;text-align:left;font-size:11px;color:#546e7a;text-transform:uppercase;background:#f0f4f8', td = 'padding:6px 8px;border-bottom:1px solid #f0f4f8';
  var table = function(title, heads, rows, note){
    return '<div style="margin-top:16px"><div style="font-size:12px;font-weight:800;color:#37474f;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">' + title + '</div>' +
      (note ? '<div style="font-size:11px;color:#90a4ae;margin-bottom:4px">' + note + '</div>' : '') +
      '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px;color:#37474f;background:#fff"><thead><tr>' + heads.map(function(h){ return '<th style="' + th + '">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (rows.length ? rows.join('') : '<tr><td style="' + td + ';color:#90a4ae" colspan="' + heads.length + '">Nothing in this period.</td></tr>') + '</tbody></table></div></div>';
  };
  var drill = function(kind, id, label){ return ' style="cursor:pointer" onclick="ldDrill(\'' + kind + '\',' + (id ? '\'' + _ldcEsc(id) + '\'' : 'null') + ',\'' + _ldcEsc(String(label).replace(/'/g, '')) + '\')" title="Show these leads"'; };
  return '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
      card(String(R.created || 0), 'Leads created') +
      card(String(R.won || 0), 'Won') + card(String(R.lost || 0), 'Lost') +
      card(R.win_rate == null ? '—' : R.win_rate + '%', 'Win rate', 'won ÷ (won + lost)') +
      card(R.avg_days_to_win == null ? '—' : R.avg_days_to_win + ' d', 'Avg. days to win') +
      card(money && I ? _ldUSD(I.total) : '—', 'Invoiced from leads', money && I ? I.invoices + ' invoice(s), ' + I.leads + ' lead(s) · pre-tax' : 'needs invoice access') +
    '</div>' +
    table('Pipeline now (open leads)', ['Stage', 'Leads', 'Estimated value'],
      (d.pipeline_now || []).map(function(x){ return '<tr' + drill('stage', x.stage_id, x.label) + '><td style="' + td + '">' + _ldcEsc(x.label) + '</td><td style="' + td + '">' + x.count + '</td><td style="' + td + '">' + _ldUSD(x.est) + '</td></tr>'; }),
      'The estimate typed on each lead — not money. Real money is the invoiced figure above.') +
    table('By source', ['Source', 'Created', 'Won', 'Lost', 'Win rate', 'Invoiced'],
      (d.by_source || []).map(function(x){ return '<tr' + drill('source', x.id, x.label) + '><td style="' + td + '">' + _ldcEsc(x.label) + '</td><td style="' + td + '">' + x.created + '</td><td style="' + td + '">' + x.won + '</td><td style="' + td + '">' + x.lost + '</td><td style="' + td + '">' + _ldRate(x.won, x.lost) + '</td><td style="' + td + '">' + (money ? _ldUSD(x.invoiced) : '—') + '</td></tr>'; })) +
    table('By person', ['Assigned to', 'Created', 'Won', 'Lost', 'Win rate', 'Invoiced'],
      (d.by_person || []).map(function(x){ var n = _ldPerson(x.id) || '(unknown)'; return '<tr' + drill('person', x.id, n) + '><td style="' + td + '">' + _ldcEsc(n) + '</td><td style="' + td + '">' + x.created + '</td><td style="' + td + '">' + x.won + '</td><td style="' + td + '">' + x.lost + '</td><td style="' + td + '">' + _ldRate(x.won, x.lost) + '</td><td style="' + td + '">' + (money ? _ldUSD(x.invoiced) : '—') + '</td></tr>'; })) +
    table('Why leads are lost', ['Reason', 'Leads', 'Share'],
      (function(){ var tot = (d.lost_reasons || []).reduce(function(a, x){ return a + x.count; }, 0);
        return (d.lost_reasons || []).map(function(x){ return '<tr' + drill('reason', x.id, x.label) + '><td style="' + td + ';' + (x.id ? '' : 'color:#e65100;font-weight:700') + '">' + (x.id ? '' : '⚠ ') + _ldcEsc(x.label) + '</td><td style="' + td + '">' + x.count + '</td><td style="' + td + '">' + (tot ? Math.round(100 * x.count / tot) + '%' : '') + '</td></tr>'; }); })(),
      'Leads lost in the period. "Not picked yet" = lost automatically (quote lost / work order voided) and still waiting for a reason.') +
    // r398: leads techs gave us (💡 My Leads), and the referral bonuses earned in the period
    ((d.by_referrer || []).length ? table('Leads by referrer (tech referrals)', ['Referred by', 'Created', 'Won', 'Lost', 'Win rate', 'Invoiced', 'Bonus earned'],
      (d.by_referrer || []).map(function(x){ var n = _ldPerson(x.id) || '(unknown)'; return '<tr><td style="' + td + '">💡 ' + _ldcEsc(n) + '</td><td style="' + td + '">' + x.created + '</td><td style="' + td + '">' + x.won + '</td><td style="' + td + '">' + x.lost + '</td><td style="' + td + '">' + _ldRate(x.won, x.lost) + '</td><td style="' + td + '">' + (money ? _ldUSD(x.invoiced) : '—') + '</td><td style="' + td + '">' + (money ? _ldUSD2(x.bonus) : '—') + '</td></tr>'; })) : '') +
    (money && (d.bonuses || []).length ? table('Referral bonuses earned', ['Earned', 'Tech', 'Lead', 'For', 'Amount', 'Paid'],
      (d.bonuses || []).map(function(b){
        var canPay = typeof hasPermission !== 'function' || hasPermission('page.invoices');
        return '<tr><td style="' + td + '">' + _ldcEsc(_ldLocalDay(b.earned_at)) + '</td><td style="' + td + '">' + _ldcEsc(_ldPerson(b.tech_id) || '(unknown)') + '</td><td style="' + td + '">' + _ldcEsc(b.lead || '') + '</td>' +
          '<td style="' + td + ';font-size:12px;color:#607d8b">' + _ldcEsc(b.note || '') + (b.kind === 'percent' ? ' (' + b.rate + '%)' : '') + '</td><td style="' + td + ';font-weight:700">' + _ldUSD2(b.amount) + '</td>' +
          '<td style="' + td + '">' + (b.paid_at ? '✓ ' + _ldcEsc(_ldLocalDay(b.paid_at)) : 'Not yet') +
            (canPay ? ' <button class="btn btn-outline btn-sm" style="padding:1px 8px;font-size:11px" onclick="ldBonusPaid(\'' + b.id + '\',' + (b.paid_at ? 'false' : 'true') + ')">' + (b.paid_at ? 'Undo' : 'Mark paid') + '</button>' : '') + '</td></tr>';
      }), 'Bonuses are normally marked paid automatically when that person\'s payroll is marked processed (Timesheets → Payroll). Use Mark paid only for one paid outside payroll.') : '');
}
function _ldUSD2(n){ n = Number(n) || 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
async function ldBonusPaid(id, paid){
  var r = await _sb.rpc('lead_bonus_mark_paid', { p_ids: [id], p_paid: !!paid });
  if (r.error) { _ldcToast('Not saved: ' + (r.error.message || 'error'), 'error'); return; }
  _ldcToast(paid ? 'Bonus marked paid' : 'Bonus marked not paid');
  if (typeof auditLog === 'function') auditLog(paid ? 'lead_bonus_paid' : 'lead_bonus_unpaid', 'lead_bonus', id, {});
  ldRunReport();
}
if (typeof window !== 'undefined') window.ldBonusPaid = ldBonusPaid;
// r386b: a timestamp's day in the COMPANY's time zone (Settings → Leads) — the same day the database report counts.
function _ldLocalDay(ts){
  if (!ts) return '';
  var st = (_ld.settings || []).find(function(x){ return x.owner_co === _ld.co; }), tz = (st && st.time_zone) || undefined;
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts)); }
  catch(e){ return String(ts).slice(0, 10); }
}
// A report row → the List view showing just those leads (same company / pipeline; closed rows use the report's dates).
function ldDrill(kind, id, label){
  var r = _ldRepDefaults(), inRange = function(l){ var d = _ldLocalDay(l.stage_changed_at); return d >= r.from && d <= r.to; };
  var person = r.person || null;
  var tests = {
    stage:  function(l){ return l.status === 'open' && l.stage_id === id; },
    source: function(l){ return (l.source_id || null) === id; },
    person: function(l){ return l.assigned_to === id; },
    reason: function(l){ return l.status === 'lost' && (l.lost_reason_id || null) === id && inRange(l); }
  };
  _ld.drill = { label: label, test: function(l){ return (!person || l.assigned_to === person) && tests[kind](l); } };
  _ld.status = kind === 'stage' ? 'open' : kind === 'reason' ? 'lost' : 'all';
  _ld.view = 'list'; _ldDraw();
}
function ldClearDrill(){ _ld.drill = null; _ldDraw(); }
function ldReportCsv(){
  var d = _ld.repData; if (!d) { _ldcToast('Run the report first.', 'error'); return; }
  var money = d.can_money === true, rows = [['ProBid lead report', coShortName(d.company), d.from + ' to ' + d.to], []];
  var R = d.results || {};
  rows.push(['Leads created', R.created], ['Won', R.won], ['Lost', R.lost], ['Win rate %', R.win_rate == null ? '' : R.win_rate], ['Avg days to win', R.avg_days_to_win == null ? '' : R.avg_days_to_win]);
  if (money && d.invoiced) rows.push(['Invoiced from leads (pre-tax)', d.invoiced.total], ['Invoices', d.invoiced.invoices], ['Leads billed', d.invoiced.leads]);
  rows.push([], ['Pipeline now', 'Leads', 'Estimated value']); (d.pipeline_now || []).forEach(function(x){ rows.push([x.label, x.count, x.est]); });
  rows.push([], ['Source', 'Created', 'Won', 'Lost', 'Invoiced']); (d.by_source || []).forEach(function(x){ rows.push([x.label, x.created, x.won, x.lost, money ? x.invoiced : '']); });
  rows.push([], ['Person', 'Created', 'Won', 'Lost', 'Invoiced']); (d.by_person || []).forEach(function(x){ rows.push([_ldPerson(x.id) || '(unknown)', x.created, x.won, x.lost, money ? x.invoiced : '']); });
  rows.push([], ['Lost reason', 'Leads']); (d.lost_reasons || []).forEach(function(x){ rows.push([x.label, x.count]); });
  if ((d.by_referrer || []).length) { rows.push([], ['Referred by', 'Created', 'Won', 'Lost', 'Invoiced', 'Bonus earned']); d.by_referrer.forEach(function(x){ rows.push([_ldPerson(x.id) || '(unknown)', x.created, x.won, x.lost, money ? x.invoiced : '', money ? x.bonus : '']); }); }
  if (money && (d.bonuses || []).length) { rows.push([], ['Bonus earned', 'Tech', 'Lead', 'For', 'Amount', 'Paid on']); d.bonuses.forEach(function(b){ rows.push([_ldLocalDay(b.earned_at), _ldPerson(b.tech_id) || '(unknown)', b.lead || '', b.note || '', b.amount, b.paid_at ? _ldLocalDay(b.paid_at) : '']); }); }
  if (typeof downloadCSV === 'function') downloadCSV('lead-report-' + d.company + '-' + d.from + '-to-' + d.to + '.csv', rows);
}


// ============================================================
// r390 (step 4g part 1) — POSSIBLE DUPLICATES when a new lead is saved (company switch dup_check_enabled, on by default).
// Open leads come from lead_dup_check() (sees other reps' leads; returns only label, stage, owner name, can_open — Joe:
// warn with name + owner). Customers / contacts come from this device. Same matching rules both sides: name after
// normalising (case, punctuation, Inc/LLC/Co/Corp/Ltd/The), email (any case), phone (last 10 digits).
// ============================================================
function _ldNormName(s){
  var t = String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  t = (' ' + t + ' ').replace(/ (inc|llc|co|corp|corporation|company|ltd|the)(?= )/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}
function _ldNormPhone(p){ var d = String(p == null ? '' : p).replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : ''; }
function _ldDupCustomers(co, row){
  var name = _ldNormName(row.company_name || ''), em = String(row.contact_email || '').trim().toLowerCase(), ph = _ldNormPhone(row.contact_phone);
  if (!name && !em && !ph) return [];
  var inCo = function(c){ return c && c.active !== false && (!c.ownerCo || c.ownerCo === co); }, out = [];
  var add = function(c, why){ if (!inCo(c)) return; var e = out.find(function(x){ return x.cust.id === c.id; }); if (e) { if (e.why.indexOf(why) < 0) e.why.push(why); } else out.push({ cust: c, why: [why] }); };
  (DB.customers || []).forEach(function(c){
    if (name && _ldNormName(c.name) === name) add(c, 'same name');
    if (em && String(c.email || '').trim().toLowerCase() === em) add(c, 'same email');
    if (ph && _ldNormPhone(c.phone) === ph) add(c, 'same phone');
  });
  (DB.contacts || []).forEach(function(ct){
    if (ct.active === false) return;
    var c = _ldCustById(ct.customerId); if (!c) return;
    if (em && String(ct.email || '').trim().toLowerCase() === em) add(c, 'contact ' + (ct.name || '') + ' has this email');
    if (ph && _ldNormPhone(ct.phone) === ph) add(c, 'contact ' + (ct.name || '') + ' has this phone');
  });
  return out.slice(0, 5);
}
// Resolves { action:'save' | 'cancel' | 'open', id?, customerId? }
async function _ldDupCheck(co, row){
  var st = (_ld.settings || []).find(function(x){ return x.owner_co === co; });
  if (st && st.dup_check_enabled === false) return { action: 'save' };
  var leadHits = [];
  try {
    var r = await _sb.rpc('lead_dup_check', { p_co: co, p_name: row.company_name || null, p_email: row.contact_email || null, p_phone: row.contact_phone || null, p_exclude: null });
    if (!r.error && Array.isArray(r.data)) leadHits = r.data;
  } catch(e){}
  var custHits = _ldDupCustomers(co, row);
  if (!leadHits.length && !custHits.length) return { action: 'save' };
  return new Promise(function(resolve){
    var old = document.getElementById('modal-ld-dup'); if (old) old.remove();
    var li = 'border:1px solid #e0e7ef;border-radius:8px;padding:8px 10px;margin-bottom:6px;font-size:13px;display:flex;justify-content:space-between;gap:8px;align-items:center';
    var w = document.createElement('div');
    w.innerHTML = '<div class="modal-overlay open" id="modal-ld-dup" style="z-index:13000" data-no-backdrop-close="1"><div class="modal-box sm" style="max-width:520px">' +
      '<div class="modal-head"><h3>⚠ This may already exist</h3></div><div class="modal-body">' +
      (leadHits.length ? '<div style="font-size:11px;font-weight:800;color:#546e7a;text-transform:uppercase;margin-bottom:4px">Open leads</div>' + leadHits.map(function(h){
          return '<div style="' + li + '"><div><strong>' + _ldcEsc(h.label) + '</strong>' + (h.company && h.company !== h.label ? ' · ' + _ldcEsc(h.company) : '') +
            '<div style="font-size:11px;color:#78909c">' + _ldcEsc(h.stage || '') + ' · assigned to ' + _ldcEsc(h.assigned || '—') + ' · ' + _ldcEsc(h.why || '') + '</div></div>' +
            (h.can_open ? '<button class="btn btn-outline btn-sm" data-open="' + _ldcEsc(h.id) + '">Open it</button>' : '<span style="font-size:11px;color:#90a4ae;white-space:nowrap">another rep\'s lead</span>') + '</div>';
        }).join('') : '') +
      (custHits.length ? '<div style="font-size:11px;font-weight:800;color:#546e7a;text-transform:uppercase;margin:8px 0 4px">Customers</div>' + custHits.map(function(h){
          return '<div style="' + li + '"><div><strong>🏢 ' + _ldcEsc(h.cust.name) + '</strong>' + (h.cust.accountNumber ? ' <span style="color:#78909c">#' + _ldcEsc(h.cust.accountNumber) + '</span>' : '') +
            '<div style="font-size:11px;color:#78909c">' + _ldcEsc(h.why.join(', ')) + '</div></div>' +
            '<button class="btn btn-outline btn-sm" data-cust="' + _ldcEsc(h.cust.id) + '">Use this customer</button></div>';
        }).join('') : '') +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn btn-ghost" id="ld-dup-c">Cancel</button><button class="btn btn-primary" id="ld-dup-save">Save as a new lead anyway</button></div>' +
      '</div></div></div>';
    document.body.appendChild(w.firstChild);
    var done = function(v){ var m = document.getElementById('modal-ld-dup'); if (m) m.remove(); resolve(v); };
    document.getElementById('ld-dup-c').onclick = function(){ done({ action: 'cancel' }); };
    document.getElementById('ld-dup-save').onclick = function(){ done({ action: 'save' }); };
    Array.prototype.forEach.call(document.querySelectorAll('#modal-ld-dup [data-open]'), function(b){ b.onclick = function(){ done({ action: 'open', id: b.getAttribute('data-open') }); }; });
    Array.prototype.forEach.call(document.querySelectorAll('#modal-ld-dup [data-cust]'), function(b){ b.onclick = function(){ done({ action: 'save', customerId: b.getAttribute('data-cust') }); }; });
  });
}
