// r343 — Dawn 2026-12-04 (prod r339): after viewing a CLOSED work order, "New Work Order" opened with the red
// "closed — view only" banner, every field greyed, and the previous order's Work Performed text; WO-904528 (open)
// also opened greyed. Runs the REAL _applyWOLockUI / _woClearLockUI against a small fake form.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r343 work order lock reset ──');
function grab(name){ const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }

// ── tiny fake DOM ───────────────────────────────────────────────────────────────────────────────────────────
function El(tag, id, o){ o = o || {}; this.tagName = tag; this.id = id || ''; this.disabled = !!o.disabled; this.readOnly = !!o.readOnly;
  this.style = { background: o.bg || '', display: '' }; this.dataset = {}; this.attrs = Object.assign({}, o.attrs || {}); this.innerHTML = o.html || ''; this.value = ''; }
El.prototype.setAttribute = function(k, v){ this.attrs[k] = String(v); };
El.prototype.getAttribute = function(k){ return this.attrs[k]; };
El.prototype.remove = function(){ els = els.filter(e => e !== this); };
let els;
function reset(){
  els = [
    new El('INPUT', 'wo-site-addr'), new El('INPUT', 'wo-ref-num'),
    new El('INPUT', 'wo-created-date', { readOnly: true, bg: '#eceff1' }),          // read-only BY DESIGN
    new El('SELECT', 'wo-priority'), new El('TEXTAREA', 'wo-internal-notes'),
    new El('DIV', 'wo-work-performed', { attrs: { contenteditable: 'true' }, html: 'Changed VM messages on 2 phones' }),
    new El('DIV', 'wo-description', { attrs: { contenteditable: 'true' } }),
    new El('BUTTON', 'save-top', { attrs: { onclick: 'saveWorkOrder()' } }) ];
}
const modal = { querySelectorAll(sel){
  return els.filter(e => sel.split(',').some(s => { s = s.trim();
    if (s === 'input') return e.tagName === 'INPUT'; if (s === 'select') return e.tagName === 'SELECT'; if (s === 'textarea') return e.tagName === 'TEXTAREA';
    if (s === '[contenteditable="true"]') return e.attrs.contenteditable === 'true';
    if (s === '[data-wo-lock]') return e.dataset.woLock !== undefined; if (s === '[data-wo-lock-ce]') return e.dataset.woLockCe !== undefined;
    if (s === '[onclick*="saveWorkOrder"]') return /saveWorkOrder/.test(e.attrs.onclick || ''); return false; })); },
  querySelector(){ return null; }, insertBefore(b){ els.push(b); } };
global.document = { getElementById(id){ if (id === 'modal-work-order') return modal; return els.find(e => e.id === id) || null; },
  createElement(tag){ return new El(tag.toUpperCase()); } };
global.window = global; global.escHtml = x => String(x); global.hasPermission = () => true;
global._isWOLocked = wo => /closed|void|invoice sent/i.test(wo.status || '');
const timers = []; global.setTimeout = (fn) => { timers.push(fn); return timers.length; }; global.clearTimeout = (id) => { if (id) timers[id - 1] = null; };
function flush(){ timers.splice(0).forEach(f => f && f()); }
eval('global._woClearLockUI=' + grab('_woClearLockUI').replace(/^function \w+/, 'function'));
eval('global._applyWOLockUI=' + grab('_applyWOLockUI').replace(/^function \w+/, 'function'));
const $ = id => els.find(e => e.id === id);

// 1. closed WO locks the form (existing behaviour kept)
reset(); global._woCurrentId = 'wo-closed';
_applyWOLockUI({ id: 'wo-closed', status: 'Invoice Sent (By E-MAIL)' }); flush();
ok('closed WO: fields greyed, rich text locked, Save hidden, banner shown',
  $('wo-site-addr').disabled && $('wo-work-performed').attrs.contenteditable === 'false' && $('save-top').style.display === 'none' && !!$('wo-lock-banner'));

// 2. next WO is OPEN → everything the lock changed comes back; read-only-by-design stays read-only
global._woCurrentId = 'wo-904528'; _woClearLockUI(); _applyWOLockUI({ id: 'wo-904528', status: 'NEW' }); flush();
ok('open WO after a closed one: fields editable again (WO-904528 bug)', !$('wo-site-addr').disabled && !$('wo-site-addr').readOnly && $('wo-site-addr').style.background === '' && !$('wo-priority').disabled && !$('wo-internal-notes').disabled);
ok('rich text editable again, Save shown, no banner', $('wo-work-performed').attrs.contenteditable === 'true' && $('save-top').style.display === '' && !$('wo-lock-banner'));
ok('Created date stays read-only by design (restored to its own prior state)', $('wo-created-date').readOnly === true && $('wo-created-date').style.background === '#eceff1');

// 3. closed WO, then New WO opened BEFORE the delayed lock fires → the new form must not get locked
reset(); global._woCurrentId = 'wo-closed';
_applyWOLockUI({ id: 'wo-closed', status: 'Void' });           // lock queued, not yet applied
global._woCurrentId = null; _woClearLockUI(); flush();          // New WO: openNewWorkOrder sets id null + clears
ok('New WO opened quickly after a closed one is not locked by the late timer', !$('wo-site-addr').disabled && $('wo-work-performed').attrs.contenteditable === 'true' && !$('wo-lock-banner'));

// 4. lock applied, then New WO → unlocked (the main Dawn path)
reset(); global._woCurrentId = 'wo-closed'; _applyWOLockUI({ id: 'wo-closed', status: 'Void' }); flush();
global._woCurrentId = null; _woClearLockUI();
ok('New WO after a locked one: banner gone, fields + Save back', !$('wo-lock-banner') && !$('wo-site-addr').disabled && $('save-top').style.display === '');

// wiring: both open paths reset first; New WO clears rich text + team the way openWorkOrder does
const nw = grab('openNewWorkOrder'), ow = grab('openWorkOrder');
ok('New WO clears the lock before anything else', nw.indexOf('_woClearLockUI()') > 0 && nw.indexOf('_woClearLockUI()') < nw.indexOf('// Clear fields'));
ok('New WO empties Work Requested / Work Performed even when they were locked', /\['wo-description','wo-work-performed'\]\.forEach\(function\(rid\)\{[\s\S]{0,200}contenteditable','true'\)[\s\S]{0,80}innerHTML=''/.test(nw));
ok("New WO redraws the Team panel empty (no previous WO's techs/hours)", /renderAssignedTechs\(null\)/.test(nw));
ok('Opening an existing WO clears any leftover lock first', ow.indexOf('_woClearLockUI()') > 0 && ow.indexOf('_woClearLockUI()') < ow.indexOf('_applyWOLockUI(wo)'));
// r528: a new WO saves the techs picked ON it (before the first Save) — never the previous WO's team: the picks reset on open
ok('new WO saves only its own picks (reset when a new WO opens)', /assignedTechs:\s+isNew \? \(window\._woPendingTeam\|\|\[\]\)\.slice\(\) :/.test(src) && /window\._woPendingTeam = \[\];/.test(nw) && nw.indexOf('window._woPendingTeam = []') < nw.indexOf('renderAssignedTechs(null)'));

console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
