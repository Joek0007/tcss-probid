// r401 — ONE 💾 Save Settings for the whole Settings page (Joe 2026-12-06 12:29 PM: move every tab's own save button onto it,
// "make sure … you didn't strand or break anything it touches"). Plan: claude/MAP-one-save-settings-all-tabs-r401-2026-12-06.md
// Addendum 3 rule 82.
//
// Each group = the boxes one old save button used to save, plus that save function and the loader that puts the saved
// values back (for "Discard"). Typing in a group marks it changed; 💾 Save Settings (top or bottom) saves the main settings
// and every CHANGED group, in a fixed order, as ONE operation:
//   • the old savers call loadSettings() (refills EVERY box) and push the whole settings blob to the cloud (not debounced) —
//     both are held during the run, then done ONCE at the end, so one group can't wipe another's unsaved typing and
//     overlapping pushes can't land out of order;
//   • a group "fails" when it raises an error message (validation / permission) — it stays marked changed, its message is
//     shown, the others still save, and the final refill is skipped so the person's typing stays on screen;
//   • one summary message instead of a dozen.
// Leaving a tab (or the Settings page) with unsaved changes on that tab asks Save / Discard / Keep editing.

var _SG_MAIN_IDS = ['s-appurl','s-cname','s-cabbr','s-cphone','s-cemail','s-billing-email','s-dispatch-email','s-caddr','s-clic','s-cweb','s-ctag',
  's-lr','s-mk','s-tx','s-vd','s-pt','s-nomargin','s-followup-days','s-quote-phone','s-perdiem-markup','s-parts-markup','s-lr-on','s-lr-min','s-lr-inc','s-lr-dir',
  's-po-approval-threshold','s-inv-late-days','s-job-avgrate','s-job-burden','s-uname','s-utitle','s-uphone','s-uemail','set-ms-autobill','set-ms-sandbox','set-ms-sandboxto'];
function _sgIn(sel){ return function(el){ return !!(el && el.closest && el.closest(sel)); }; }
function _sgIds(list){ return function(el){ return !!(el && el.id && list.indexOf(el.id) >= 0); }; }
function _sgPre(p){ return function(el){ return !!(el && el.id && el.id.indexOf(p) === 0); }; }
function _sgCall(name){ var a = Array.prototype.slice.call(arguments, 1); return function(){ var f = window[name]; if (typeof f === 'function') return f.apply(null, a); }; }

// Order = save order. main first (it was always the page's Save); loadSettings-calling savers are harmless because it is held.
var _SG_GROUPS = [
  { key:'main',      label:'Company & defaults',   match:function(el){ return _sgIds(_SG_MAIN_IDS)(el) || _sgPre('s-fiscal-co-')(el); } /* r489: per-company fiscal year */,                                   reload:_sgCall('loadSettings') },
  { key:'dcc',       label:'DCC Brand',            match:_sgPre('s-dcc-'),             save:'saveDCCBrand',        reload:_sgCall('loadSettings') },
  { key:'qa',        label:'Quote approval',       match:_sgPre('s-qa-'),              save:'saveQuoteApprovalSettings', reload:_sgCall('loadSettings') },   // r464
  { key:'field',     label:'Field Operations',     match:_sgIds(['s-geofence-enforce','s-geo-mode','s-geo-radius','s-geo-noloc','s-geo-weak','s-clock-start','s-office-addr','s-clockin-reminder','s-office-lat','s-office-lng']), save:'saveFieldSettings', reload:_sgCall('loadSettings') },
  { key:'access',    label:'Access Policy',        match:_sgIds(['ms-access-joinpolicy']), save:'saveAccessPolicy', reload:_sgCall('loadAccessPolicy') },
  { key:'security',  label:'App Lock',             match:_sgPre('ms-sec-'),            save:'saveSecuritySettings', reload:_sgCall('loadSecuritySettings') },
  { key:'margin',    label:'Margin Floors',        match:_sgIn('#mf-tbody'),           save:'saveMarginFloors',    reload:_sgCall('mfDiscardDraft') },   // drops the typing working copy
  { key:'terms',     label:'Payment Terms',        match:_sgIn('#pt-tbody'),           save:'savePaymentTerms',    reload:_sgCall('ptDiscardDraft') },   // drops the typing working copy
  { key:'clauses',   label:'Proposal Clause Library', match:_sgIn('#terms-admin-card'), clicks:true, save:'saveTermsAdmin', reload:_sgCall('loadTermsAdmin') },
  { key:'emailtpl',  label:'Email templates',      match:_sgIds(['s-sgsubject','s-sgbody','s-po-replyto','s-pfname']), save:'saveEmailTemplates', reload:_sgCall('loadSettings') },
  { key:'sms',       label:'SMS (ClickSend)',      match:_sgIds(['s-cskey','s-csuser','s-csfrom']), save:'saveClickSendSettings', reload:_sgCall('loadSettings') },
  { key:'mail',      label:'Email sending (Mailgun)', match:_sgPre('s-mg-'),           save:'saveEmailSendSettings', reload:_sgCall('loadSettings') },
  { key:'notif',     label:'Notifications',        match:_sgPre('ms-notif-'),          save:'saveNotificationSettings', reload:_sgCall('loadNotificationSettings') },
  { key:'time',      label:'Time & Payroll',       match:_sgIn('#ms-time-content'),    clicks:true, save:'saveMsTimeSettings', reload:_sgCall('renderMsTimeSettings') }
];
var _sgDirty = {};          // key -> settings tab id (ms-<tab>) where the change was made
var _sgSaving = false, _sgSkipGuard = false;

function _sgTabOf(el){ var s = el && el.closest && el.closest('.ms-section'); return s ? s.id : ''; }
// r403: a change only counts when it is made on the tab that is OPEN. Every tab but Company fills its boxes from the saved
// settings only when it is opened (switchMsTab), so a box on a tab that was never opened still holds the page's blank
// defaults — saving that group would write those blanks over the real settings (seen in the r402 check: a script changed a
// hidden Notifications box → alerts switched off, numbers blanked). A person can only type on the open tab anyway.
function _sgOnOpenTab(el){
  var t = _sgTabOf(el);
  if (!t || typeof document === 'undefined' || !document.querySelector) return true;
  return t === _sgActiveTab();
}
function _sgMark(el, isClick){
  if (_sgSaving || !el) return;
  if (!_sgOnOpenTab(el)) return;
  _SG_GROUPS.forEach(function(g){ if ((!isClick || g.clicks) && g.match(el)) _sgDirty[g.key] = _sgTabOf(el); });
}
function _sgListen(){
  var page = document.getElementById('page-settings'); if (!page || page._sgOn) return;
  page._sgOn = true;
  page.addEventListener('input',  function(e){ _sgMark(e.target, false); }, true);
  page.addEventListener('change', function(e){ _sgMark(e.target, false); }, true);
  // list editors that change an in-memory list with buttons (add/remove a clause, holiday, tier) — not the Save buttons
  page.addEventListener('click', function(e){ var b = e.target.closest && e.target.closest('button'); if (b && !/saveSettings|saveAllSettings|resetTermsAdmin/.test(b.getAttribute('onclick') || '')) _sgMark(b, true); }, true);   // resetTermsAdmin saves itself after asking — not a change to save
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _sgListen); else _sgListen();
}

// Which groups have unsaved changes (optionally only those made on one tab). Leads keeps its own exact check (r399).
function settingsDirtyGroups(tabSectionId){
  var out = _SG_GROUPS.filter(function(g){ return _sgDirty[g.key] !== undefined && (!tabSectionId || _sgDirty[g.key] === tabSectionId); });
  if ((!tabSectionId || tabSectionId === 'ms-leads') && typeof _ldcDirty === 'function' && _ldcDirty()) out.push({ key:'leads', label:'Leads' });
  return out;
}

// The page's ONE save. Returns { ok, saved:[labels], failed:[{label,msg}] }.
async function saveAllSettings(){if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (_sgSaving) return { ok:false, saved:[], failed:[] };
  // r676: never save settings before this session has downloaded them — this device's copy may be days old
  if (typeof window.__settingsBaseline === 'undefined' || window.__settingsBaseline === null) {
    if (typeof showToast === 'function') showToast('Settings are still loading from the server — wait a moment and press 💾 Save Settings again.', 'warning', 8000);
    return { ok:false, saved:[], failed:[{ label:'Settings', msg:'still loading' }] };
  }
  var _sgBefore = null; try { _sgBefore = JSON.parse(JSON.stringify(DB.settings || {})); } catch(e){}
  _sgSaving = true;
  var held = { showToast: window.showToast, loadSettings: window.loadSettings, push: window._pushSettingsToSupabase, flash: window.flashSavedBtn };
  var msgs = [], pushed = false, saved = [], failed = [], needRefill = false;
  try {
    window.showToast = function(m, t){ msgs.push({ m: String(m == null ? '' : m), t: t || 'info' }); };
    window.loadSettings = function(){ needRefill = true; };
    window._pushSettingsToSupabase = function(){ pushed = true; };
    window.flashSavedBtn = function(){};
    var groups = _SG_GROUPS.filter(function(g){ return g.key === 'main' || _sgDirty[g.key] !== undefined; });
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i], before = msgs.length, fn = g.key === 'main' ? window._saveMainSettings : window[g.save];
      if (typeof fn !== 'function') { failed.push({ label: g.label, msg: 'Could not save ' + g.label + ' (screen not loaded) — open its tab and try again.' }); continue; }
      try { var r = fn(); if (r && typeof r.then === 'function') await r; }
      catch (e) { msgs.push({ m: String(e && e.message || e), t: 'error' }); }   // the label is added once, in the summary
      var err = msgs.slice(before).filter(function(x){ return x.t === 'error'; })[0];
      if (err) failed.push({ label: g.label, msg: err.m });
      else { saved.push(g.label); delete _sgDirty[g.key]; }
    }
  } finally {
    window.showToast = held.showToast; window.loadSettings = held.loadSettings; window._pushSettingsToSupabase = held.push; window.flashSavedBtn = held.flash;
    _sgSaving = false;
  }
  var _kept = [];
  try { _kept = settingsKeepNewer(_sgBefore, window.__settingsFormBase); if (_kept.length) { saveDB(); needRefill = true; console.log('[Settings] kept newer server values for untouched boxes:', _kept.join(', ')); } } catch(e){}   // r676; r677: refill so the boxes show what is really saved
  if (pushed && typeof window._pushSettingsToSupabase === 'function') window._pushSettingsToSupabase();   // ONE push with everything
  if (needRefill && !failed.length && typeof window.loadSettings === 'function') window.loadSettings();     // keep typing on screen if anything failed
  // Leads (its own table, async) — r399 save. Its messages are collected too: the app shows ONE message at a time, so a
  // separate message would be covered by the summary (found in the r401 live check — the reason was hidden).
  var leadsOk = true;
  if (typeof ldcSaveIfDirty === 'function') {
    var lmsgs = [], realToast = window.showToast;
    window.showToast = function(m, t){ lmsgs.push({ m: String(m == null ? '' : m), t: t || 'info' }); };
    var lr;
    try { lr = await ldcSaveIfDirty(); } finally { window.showToast = realToast; }
    if (lr === false) { leadsOk = false; var le = lmsgs.filter(function(x){ return x.t === 'error'; })[0]; failed.push({ label: 'Leads', msg: le ? le.m : 'not saved' }); }
    else if (lr === true) saved.push('Leads');
  }
  var extra = saved.filter(function(l){ return l !== 'Company & defaults'; });
  if (failed.length) {
    // ONE message that says what saved, what didn't, and WHY (r402)
    held.showToast((saved.length ? 'Saved: ' + saved.join(', ') + '. ' : '') + 'Not saved — ' +
      failed.map(function(f){ return f.label + (f.msg ? ': ' + f.msg : ''); }).join(' · ') + '. Fix it and press 💾 Save Settings again.', 'error', 12000);
  } else {
    held.showToast('Settings saved' + (extra.length ? ' — ' + extra.join(', ') : '') +
      (_kept.length ? '. ' + _kept.length + (_kept.length === 1 ? ' setting was' : ' settings were') + ' changed on another device since this page opened — kept that newer value, and the page now shows it.' : ''), 'success', _kept.length ? 8000 : undefined);   // r677
  }
  return { ok: !failed.length && leadsOk, saved: saved, failed: failed };
}

// r676 — a save writes every box of a section, touched or not. When the form was filled from an older copy and a newer
// value has since arrived from the server, an untouched box would write the OLD value back (how "No Margin" kept
// flipping). Rule: if a setting now equals what the form was filled with (form base) but the value just before the save
// was different (newer), the person did not change it — keep the newer value. Top-level keys. Returns the keys kept.
function settingsKeepNewer(before, formBase){
  var kept = [];
  if (!before || !formBase || typeof DB === 'undefined' || !DB.settings) return kept;
  var J = function(v){ return v === undefined ? '__undef__' : JSON.stringify(v); };
  Object.keys(DB.settings).forEach(function(k){
    var c = J(DB.settings[k]), b = J(before[k]), o = J(formBase[k]);
    if (c !== b && c === o && b !== o) {
      if (Object.prototype.hasOwnProperty.call(before, k)) DB.settings[k] = JSON.parse(JSON.stringify(before[k])); else delete DB.settings[k];
      kept.push(k);
    }
  });
  return kept;
}

// Save / Discard / Keep editing — 'save' | 'discard' | 'stay' (✕ and Esc = stay, never a silent loss)
function _sgAsk(labels){
  return new Promise(function(resolve){
    var id = 'sg-unsaved-modal', prev = document.getElementById(id); if (prev) prev.remove();
    var esc = function(s){ return String(s).replace(/[&<>"]/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]; }); };
    document.body.insertAdjacentHTML('beforeend',
      '<div class="modal-overlay open" id="' + id + '" style="z-index:100000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:460px">' +
      '<div class="modal-head"><h3>Unsaved settings</h3><button class="btn-icon" data-ac="stay" aria-label="Close">&#x2715;</button></div>' +
      '<div class="modal-body"><div style="font-size:14px;color:#334155;line-height:1.5">You changed settings that are not saved yet: <b>' + esc(labels.join(', ')) + '</b>. Save them now?</div>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;align-items:center;flex-wrap:wrap;margin-top:22px">' +   // r592: two choices + a small leave link
      '<button class="unsaved-discard-link" data-ac="discard" style="margin-right:auto">Leave without saving</button><button class="btn btn-outline" data-ac="stay">Stay on Settings</button>' +
      '<button class="btn btn-primary" data-ac="save">Save and Close</button></div></div></div></div>');
    var el = document.getElementById(id);
    var done = function(v){ document.removeEventListener('keydown', key, true); if (el) el.remove(); resolve(v); };
    var key = function(e){ if (e.key === 'Escape') { e.stopPropagation(); done('stay'); } };
    document.addEventListener('keydown', key, true);
    el.addEventListener('click', function(e){ var b = e.target.closest('[data-ac]'); if (b) done(b.getAttribute('data-ac')); });
  });
}
function _sgDiscard(groups){
  var ran = {};
  groups.forEach(function(g){
    if (g.key === 'leads') { if (typeof renderMsLeadsSettings === 'function') renderMsLeadsSettings(); return; }
    delete _sgDirty[g.key];
    var full = _SG_GROUPS.filter(function(x){ return x.key === g.key; })[0];
    if (full && full.reload && !ran[full.reload.toString() + full.key]) { ran[full.reload.toString() + full.key] = 1; try { full.reload(); } catch (e) {} }
  });
}
// true = fine to go on now; otherwise asks, and on Save (all saved) or Discard runs retry() once. tabSectionId limits it to one tab.
function settingsLeaveGuard(retry, tabSectionId){
  if (_sgSkipGuard || _sgSaving) return true;
  var groups = settingsDirtyGroups(tabSectionId);
  if (!groups.length) return true;
  _sgAsk(groups.map(function(g){ return g.label; })).then(async function(choice){
    if (choice === 'stay') return;
    if (choice === 'save') { var r = await saveAllSettings(); if (!r.ok) return; }
    else _sgDiscard(groups);
    _sgSkipGuard = true; if (typeof _ldcSkipGuard !== 'undefined') _ldcSkipGuard = true;
    try { retry(); } finally { _sgSkipGuard = false; if (typeof _ldcSkipGuard !== 'undefined') _ldcSkipGuard = false; }
  });
  return false;
}
function _sgActiveTab(){ var s = document.querySelector('#page-settings .ms-section.active'); return s ? s.id : ''; }

if (typeof window !== 'undefined') {
  window.saveAllSettings = saveAllSettings; window.settingsLeaveGuard = settingsLeaveGuard; window.settingsDirtyGroups = settingsDirtyGroups;
  window._sgActiveTab = _sgActiveTab;
}
if (typeof module !== 'undefined' && module.exports) module.exports = { _SG_GROUPS: _SG_GROUPS, _SG_MAIN_IDS: _SG_MAIN_IDS, _sgDirty: _sgDirty, _sgMark: _sgMark, saveAllSettings: saveAllSettings, settingsDirtyGroups: settingsDirtyGroups };
