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
  if (!d) { el.innerHTML = '<div style="color:#c62828;font-size:13px">Could not load the Leads settings. Check the connection and open this tab again.</div>'; return; }
  _ldcData = d;
  el.innerHTML = _ldcHTML(m);
}

function _ldcHTML(m){
  var d = _ldcData, s = d.settings, inp = 'padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px';
  var head = '<style>#ms-leads-content input[type=checkbox]{width:16px!important;height:16px!important;min-width:0!important;min-height:0!important;flex:0 0 auto;margin:0 6px 0 0;vertical-align:middle}'+
    '#ms-leads-content select{width:auto!important;display:inline-block;min-height:0}#ms-leads-content input.ldc-lbl{width:220px!important;min-height:0;display:inline-block}'+
    '#ms-leads-content .ldc-row{display:flex;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid #f3f5f8}#ms-leads-content .ldc-row.retired{opacity:.5}'+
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
      '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-on"'+(s.module_enabled?' checked':'')+'> <strong>Leads module is on</strong> for '+_ldcEsc(coShortName(_ldcCo))+'</label></div>'+
      '<div style="font-size:11px;color:#78909c;margin:2px 0 8px 22px">The Leads page itself arrives in the next build. Until then this switch only prepares it — nobody sees anything new.</div>'+
      '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-rem"'+(s.reminders_enabled?' checked':'')+'> Send next-action reminders</label></div>'+
      '<div class="ldc-row" style="flex-wrap:wrap"><span style="font-size:13px;min-width:230px">Send date-only reminders at</span>'+
        '<select id="ldc-hour" style="'+inp+'">'+hours.map(function(x){ return '<option value="'+x+'"'+(x===s.reminder_hour?' selected':'')+'>'+_ldcHour(x)+'</option>'; }).join('')+'</select>'+
        '<select id="ldc-tz" style="'+inp+'">'+zones.map(function(z){ return '<option value="'+_ldcEsc(z[0])+'"'+(z[0]===s.time_zone?' selected':'')+'>'+_ldcEsc(z[1])+' time</option>'; }).join('')+'</select></div>'+
      '<div style="font-size:11px;color:#78909c;margin:2px 0 8px">A next action with its own time is reminded at that time instead. (Reminders start in a later build.)</div>'+
      '<div class="ldc-row"><span style="font-size:13px;min-width:230px">Nudge the owner when a lead is untouched for</span>'+
        '<input type="number" id="ldc-stale" min="1" max="365" value="'+(s.stale_days||14)+'" style="'+inp+';width:80px!important;min-height:0"> <span style="font-size:13px">days</span></div>'+
      '<div class="ldc-row"><label style="font-size:13px"><input type="checkbox" id="ldc-dup"'+(s.dup_check_enabled?' checked':'')+'> Warn before creating a lead for a customer or contact that already exists</label></div>'+
      '<button class="btn btn-primary btn-sm" style="margin-top:10px" onclick="ldcSaveSettings()">💾 Save Leads settings</button>';
  }
  var pipes = d.pipelines.filter(function(p){ return _ldcShowRetired || p.is_active; });
  var pipeHTML = pipes.map(function(p){
    var st = d.stages.filter(function(x){ return x.pipeline_id === p.id && (_ldcShowRetired || x.is_active); });
    return '<div style="border:1px solid #e0e7ef;border-radius:8px;padding:10px 12px;margin-bottom:10px'+(p.is_active?'':';opacity:.55')+'">'+
      '<div class="ldc-row" style="border-bottom:1px solid #e0e7ef;padding-bottom:6px">'+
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

function ldcPickCo(co){ _ldcCo = co; renderMsLeadsSettings(); }
function ldcToggleRetired(on){ _ldcShowRetired = !!on; var el = document.getElementById('ms-leads-content'); if (el && _ldcData) el.innerHTML = _ldcHTML(coMine()); }
function _ldcRedraw(){ var el = document.getElementById('ms-leads-content'); if (el && _ldcData) el.innerHTML = _ldcHTML(coMine()); }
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
  var s = _ldcData && _ldcData.settings; if (!s) return;
  var g = function(id){ return document.getElementById(id); };
  var stale = parseInt(g('ldc-stale').value, 10);
  if (!(stale >= 1 && stale <= 365)) { _ldcToast('Untouched days must be between 1 and 365.', 'error'); return; }
  var patch = { module_enabled: g('ldc-on').checked, reminders_enabled: g('ldc-rem').checked, reminder_hour: parseInt(g('ldc-hour').value, 10),
                time_zone: g('ldc-tz').value, stale_days: stale, dup_check_enabled: g('ldc-dup').checked };
  var r = await _sb.from('lead_settings').update(patch).eq('owner_co', _ldcCo).select('*');
  if (r.error) { _ldcToast('Not saved: ' + (r.error.message || 'error'), 'error'); return; }
  if (!r.data || !r.data.length) { _ldcToast('Not saved — you may not have permission to change this company\'s Leads settings.', 'error'); return; }
  var old = {}; Object.keys(patch).forEach(function(k){ old[k] = s[k]; });
  _ldcData.settings = r.data[0];
  _ldcAudit(_ldcCo, old, patch, 'Leads settings saved for ' + coShortName(_ldcCo));
  _ldcToast('Leads settings saved');
  _ldcRedraw();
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
  else ins.data.forEach(function(x){ _ldcData.stages.push(x); });
  _ldcAudit(p.id, null, label, 'Added pipeline "' + label + '" (' + coShortName(_ldcCo) + ')');
  _ldcToast('Pipeline added');
  _ldcRedraw();
}
