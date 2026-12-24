// r398 — TECHS GIVE US LEADS. Plan: claude/MAP-tech-submitted-leads-2026-12-06.md · Addendum 3 rule 81.
// "💡 My Leads" page: a "Give us a lead" form (what you saw, customer, contact, photo, how hot) + the leads I sent with
// their status and any referral bonus. Saving goes through ONE server function, lead_submit_tech(), which decides the
// company, routes the lead to the person set in Settings → Leads → Tech referrals, and bells them. A tech never reads
// or edits other leads, and never sees prices — only "earned / paid" bonus amounts on their own leads.
// Offline: a lead typed with no signal waits in an outbox on this device and is sent when the connection returns.

var _tlk = { cos: null, rows: [], loading: false, woId: null };
var _TLK_OUTBOX = 'probid_techlead_outbox_v1';

function _tlkEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
function _tlkToast(m, t){ if (typeof showToast === 'function') showToast(m, t || 'success'); }
function _tlkCan(){ return typeof hasPermission !== 'function' || hasPermission('lead.submit'); }
function _tlkUSD(n){ n = Number(n) || 0; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function _tlkOutbox(){ try { return JSON.parse(localStorage.getItem(_TLK_OUTBOX) || '[]') || []; } catch(e){ return []; } }
function _tlkSetOutbox(a){ try { localStorage.setItem(_TLK_OUTBOX, JSON.stringify(a)); } catch(e){} }

// The companies I belong to where tech leads are switched on (module on AND someone picked to receive them).
async function tlkCompanies(force){
  if (_tlk.cos && !force) return _tlk.cos;
  if (typeof _sb === 'undefined' || !_sb) return [];
  var r = await _sb.from('lead_settings').select('owner_co,module_enabled,tech_enabled,tech_assignee');
  if (r.error || !Array.isArray(r.data)) return _tlk.cos || [];
  _tlk.cos = r.data.filter(function(s){ return s.module_enabled && s.tech_enabled && s.tech_assignee; })   // r399: the explicit switch.map(function(s){ return s.owner_co; });
  return _tlk.cos;
}

// Menu entry: lead.submit AND at least one of my companies has tech leads set up (rows are already limited to my companies).
// r655: My Leads is no longer its own menu item — it's a tab of Leads. Someone who may only give leads sees the one
// Leads item, and goPage('leads') takes them to My Leads (core.js). window._tlkNavOn also decides the My Leads tab.
async function tlkApplyNav(force){
  var el = document.querySelector('.nav-item[data-page="leads"]'); if (!el) return;
  var on = _tlkCan() && (await tlkCompanies(force)).length > 0;
  window._tlkNavOn = on;
  var board = el._ldBoard === true;   // ldApplyNav already showed it for the Leads board
  if (board || on) el.style.removeProperty('display'); else el.style.setProperty('display', 'none', 'important');
  var g = el.closest('.nav-group');
  if (g) { var any = Array.prototype.some.call(g.querySelectorAll('.nav-item[data-page]'), function(x){ return x.style.display !== 'none'; }); g.style.display = any ? '' : 'none'; }
  if (typeof renderMobileNav === 'function') renderMobileNav();
}

// WO header button "💡 Spotted more work" — only on a saved WO, for people who may submit, where it's set up.
async function tlkWOButton(woId){
  var b = document.getElementById('wo-btn-techlead'); if (!b) return;
  b.style.display = 'none';
  if (!woId || !_tlkCan()) return;
  var wo = (DB.workOrders || []).find(function(w){ return w.id === woId; });
  var cos = await tlkCompanies();
  if (wo && cos.indexOf(wo.ownerCo || cos[0]) >= 0 && _woCurrentIdIs(woId)) b.style.removeProperty('display');
}
function _woCurrentIdIs(id){ return typeof _woCurrentId === 'undefined' || _woCurrentId === id; }
async function tlkFromWO(){
  var id = (typeof _woCurrentId !== 'undefined') ? _woCurrentId : null;
  var wo = (DB.workOrders || []).find(function(w){ return w.id === id; });
  if (!wo) { _tlkToast('Save the work order first.', 'error'); return; }
  if (typeof woTryClose === 'function') await woTryClose();               // unsaved WO edits get the normal "Discard?" question
  var m = document.getElementById('modal-work-order');
  if (m && m.classList.contains('open')) return;                          // they chose Keep Editing
  _tlk.woId = wo.id;
  var ct = wo.contactId ? ((DB.contacts || []).find(function(c){ return c.id === wo.contactId; }) || null) : null;
  var ctName = ct ? (ct.name || [ct.firstName, ct.lastName].filter(Boolean).join(' ')) : '';
  _tlk.prefill = { customer_id: wo.customerId || '', company: wo.customerName || '', contact: ctName || '',
                   site: [wo.siteAddr, wo.siteCity, wo.siteState].filter(Boolean).join(', '), wo_num: wo.woNumber || '' };
  goPage('myleads');
}

async function renderMyLeadsPage(){
  var el = document.getElementById('myleads-body'); if (!el) return;
  if (!_tlkCan()) { el.innerHTML = '<div style="color:#90a4ae;padding:20px">Your login is not set up to send leads.</div>'; return; }
  el.innerHTML = _tlkFormHTML() + '<div id="tlk-list" style="margin-top:18px"><div style="color:#90a4ae;font-size:13px">Loading your leads…</div></div>';
  _tlkFlushOutbox();
  _tlkLoadList();
}

function _tlkFormHTML(){
  var p = _tlk.prefill || {}, inp = 'width:100%;padding:9px 10px;border:1px solid #cfd8dc;border-radius:8px;font-size:14px;box-sizing:border-box';
  var custs = ((typeof DB !== 'undefined' && DB.customers) || []).filter(function(c){ return c && c.name && c.active !== false; })
              .sort(function(a, b){ return String(a.name).localeCompare(String(b.name)); }).slice(0, 2000);
  var outbox = _tlkOutbox().length;
  return '<div style="background:#fffde7;border:1px solid #fff59d;border-radius:12px;padding:14px;max-width:640px">' +
    '<div style="font-size:16px;font-weight:800;color:#5d4037;margin-bottom:2px">💡 Give us a lead</div>' +
    '<div style="font-size:12px;color:#795548;margin-bottom:10px">Saw more work a customer needs, or someone asked you about a job? Send it here — the office follows up and you\'ll get a bell as it moves.' +
      (p.wo_num ? ' <strong>From work order ' + _tlkEsc(p.wo_num) + '.</strong>' : '') + '</div>' +
    '<label style="font-size:12px;font-weight:700;color:#5d4037">What did you see or hear? *</label>' +
    '<textarea id="tlk-note" rows="3" style="' + inp + ';margin:3px 0 8px" placeholder="e.g. They want 4 more cameras on the back lot and asked for a price"></textarea>' +
    '<label style="font-size:12px;font-weight:700;color:#5d4037">Customer / company</label>' +
    '<input id="tlk-company" list="tlk-custlist" style="' + inp + ';margin:3px 0 8px" value="' + _tlkEsc(p.company || '') + '" placeholder="Pick a customer or type a new name">' +
    '<datalist id="tlk-custlist">' + custs.map(function(c){ return '<option value="' + _tlkEsc(c.name) + '">'; }).join('') + '</datalist>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<div style="flex:1;min-width:160px"><label style="font-size:12px;font-weight:700;color:#5d4037">Contact name</label><input id="tlk-contact" style="' + inp + ';margin:3px 0 8px" value="' + _tlkEsc(p.contact || '') + '"></div>' +
      '<div style="flex:1;min-width:140px"><label style="font-size:12px;font-weight:700;color:#5d4037">Phone</label><input id="tlk-phone" type="tel" style="' + inp + ';margin:3px 0 8px"></div>' +
    '</div>' +
    '<label style="font-size:12px;font-weight:700;color:#5d4037">Email</label><input id="tlk-email" type="email" style="' + inp + ';margin:3px 0 8px">' +
    '<label style="font-size:12px;font-weight:700;color:#5d4037">Where (site address)</label><input id="tlk-site" style="' + inp + ';margin:3px 0 8px" value="' + _tlkEsc(p.site || '') + '">' +
    '<label style="font-size:12px;font-weight:700;color:#5d4037">How hot is it?</label>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 8px">' +
      [['idea','Just an idea'],['price','They asked for a price'],['soon','They want it soon']].map(function(h, i){
        return '<label style="font-size:13px;background:#fff;border:1px solid #e0e0e0;border-radius:16px;padding:5px 12px;cursor:pointer;display:inline-flex;align-items:center;gap:6px"><input type="radio" name="tlk-heat" value="' + h[0] + '"' + (i === 0 ? ' checked' : '') + ' style="width:16px!important;height:16px!important;min-width:0!important;min-height:0!important;margin:0;flex:0 0 auto">' + h[1] + '</label>';   // r399: app-wide input CSS made these huge (rule 70)
      }).join('') + '</div>' +
    '<label style="font-size:12px;font-weight:700;color:#5d4037">Photo (optional)</label><input id="tlk-photo" type="file" accept="image/*" capture="environment" style="display:block;margin:4px 0 10px;font-size:13px">' +
    '<button class="btn btn-primary" id="tlk-send" onclick="tlkSubmit()">💡 Send lead</button>' +
    (p.wo_num ? ' <button class="btn btn-outline btn-sm" onclick="tlkClearWO()">Not from this work order</button>' : '') +
    (outbox ? '<div style="font-size:12px;color:#e65100;margin-top:8px">📤 ' + outbox + ' lead' + (outbox > 1 ? 's' : '') + ' waiting to send (no connection when saved). They go automatically when you\'re back online.</div>' : '') +
  '</div>';
}
function tlkClearWO(){ _tlk.woId = null; _tlk.prefill = null; renderMyLeadsPage(); }

function _tlkCustomerId(name){
  var n = String(name || '').trim().toLowerCase(); if (!n) return '';
  var p = _tlk.prefill || {};
  if (p.customer_id && String(p.company || '').trim().toLowerCase() === n) return p.customer_id;
  var c = ((typeof DB !== 'undefined' && DB.customers) || []).find(function(x){ return x && String(x.name || '').trim().toLowerCase() === n; });
  return c ? c.id : '';
}

async function tlkSubmit(){
  var g = function(id){ var e = document.getElementById(id); return e ? e.value.trim() : ''; };
  var note = g('tlk-note');
  if (!note) { _tlkToast('Tell us what you saw.', 'error'); var n = document.getElementById('tlk-note'); if (n) n.focus(); return; }
  var heatEl = document.querySelector('input[name="tlk-heat"]:checked');
  var item = { p_note: note, p_customer_id: _tlkCustomerId(g('tlk-company')), p_company: g('tlk-company'), p_contact: g('tlk-contact'),
               p_phone: g('tlk-phone'), p_email: g('tlk-email'), p_site: g('tlk-site'), p_heat: heatEl ? heatEl.value : 'idea',
               p_wo_id: _tlk.woId || '', p_photo: '', at: new Date().toISOString() };
  var btn = document.getElementById('tlk-send'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  var fileEl = document.getElementById('tlk-photo'), file = fileEl && fileEl.files && fileEl.files[0];
  if (file && navigator.onLine !== false && typeof _uploadToolPhotoFile === 'function') {
    item.p_photo = (await _uploadToolPhotoFile(file, 'leads')) || '';
  }
  var res = navigator.onLine === false ? { offline: true } : await _tlkSend(item);
  if (btn) { btn.disabled = false; btn.textContent = '💡 Send lead'; }
  if (res.offline) {
    var ob = _tlkOutbox(); ob.push(item); _tlkSetOutbox(ob);
    _tlkToast('No connection — saved on this phone. It sends by itself when you\'re back online.' + (file ? ' (The photo could not be sent offline.)' : ''), 'info');
  } else if (!res.ok) { _tlkToast(res.why || 'Not sent.', 'error'); return; }
  else _tlkToast(res.duplicate ? 'Sent — thanks! (The office may already have this one; they\'ll sort it out.)' : 'Sent — thanks! The office will follow up.');
  _tlk.woId = null; _tlk.prefill = null;
  renderMyLeadsPage();
}

async function _tlkSend(item){
  if (typeof _sb === 'undefined' || !_sb) return { offline: true };
  var args = {}; Object.keys(item).forEach(function(k){ if (k.indexOf('p_') === 0) args[k] = item[k] || null; });
  args.p_note = item.p_note;
  try {
    var r = await _sb.rpc('lead_submit_tech', args);
    if (r.error) {
      var m = String(r.error.message || '');
      if (/fetch|network|Failed to fetch|timeout/i.test(m)) return { offline: true };
      return { ok: false, why: 'Not sent: ' + m };
    }
    return r.data || { ok: false, why: 'Not sent.' };
  } catch(e){ return { offline: true }; }
}

async function _tlkFlushOutbox(){
  var ob = _tlkOutbox(); if (!ob.length || navigator.onLine === false) return;
  var left = [], sent = 0, refused = [];
  for (var i = 0; i < ob.length; i++) {
    var r = await _tlkSend(ob[i]);
    if (r.offline) left.push(ob[i]); else if (r.ok) sent++; else refused.push(r.why);
  }
  _tlkSetOutbox(left);
  if (sent) _tlkToast(sent + ' saved lead' + (sent > 1 ? 's' : '') + ' sent — thanks!');
  if (refused.length) _tlkToast('A saved lead could not be sent: ' + refused[0], 'error');
  if (sent || refused.length) { var el = document.getElementById('myleads-body'); if (el && document.getElementById('tlk-list')) renderMyLeadsPage(); }
}
if (typeof window !== 'undefined') window.addEventListener('online', function(){ setTimeout(_tlkFlushOutbox, 1500); });

async function _tlkLoadList(){
  var box = document.getElementById('tlk-list'); if (!box) return;
  var r = await _sb.rpc('my_referred_leads');
  if (r.error) { box.innerHTML = '<div style="color:#c62828;font-size:13px">Couldn\'t load your leads: ' + _tlkEsc(r.error.message) + '</div>'; return; }
  var rows = r.data || [];
  var earned = rows.reduce(function(a, x){ return a + Number(x.bonus_earned || 0); }, 0), paid = rows.reduce(function(a, x){ return a + Number(x.bonus_paid || 0); }, 0);
  var badge = function(x){
    var c = x.status === 'won' ? ['#e8f5e9','#2e7d32','Won 🎉'] : x.status === 'lost' ? ['#eceff1','#607d8b','Closed'] : ['#e3f2fd','#1565c0', x.stage || 'Open'];
    return '<span style="background:' + c[0] + ';color:' + c[1] + ';border-radius:12px;padding:2px 9px;font-size:11px;font-weight:700">' + _tlkEsc(c[2]) + '</span>';
  };
  box.innerHTML = '<div style="font-size:15px;font-weight:800;color:#37474f;margin-bottom:6px">Leads you\'ve sent</div>' +
    (earned > 0 ? '<div style="font-size:13px;color:#2e7d32;margin-bottom:8px">Referral bonuses: <strong>' + _tlkUSD(earned) + '</strong> earned' + (paid > 0 ? ' · ' + _tlkUSD(paid) + ' paid' : '') + (earned - paid > 0 ? ' · ' + _tlkUSD(earned - paid) + ' coming on a future paycheck' : '') + '</div>' : '') +
    (rows.length ? '<div style="display:flex;flex-direction:column;gap:6px;max-width:640px">' + rows.map(function(x){
        var b = Number(x.bonus_earned || 0), bp = Number(x.bonus_paid || 0);
        return '<div style="background:#fff;border:1px solid #e0e7ef;border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;gap:8px;align-items:center">' +
          '<div><div style="font-weight:700;font-size:14px;color:#263238">' + _tlkEsc(x.company_name || x.title) + '</div>' +
          '<div style="font-size:11px;color:#90a4ae">Sent ' + new Date(x.created_at).toLocaleDateString() + (b > 0 ? ' · <span style="color:#2e7d32;font-weight:700">' + _tlkUSD(b) + ' bonus ' + (bp >= b ? 'paid' : 'earned') + '</span>' : '') + '</div></div>' +
          badge(x) + '</div>';
      }).join('') + '</div>'
      : '<div style="color:#90a4ae;font-size:13px">None yet — your first one could be today.</div>');
}

if (typeof window !== 'undefined') {
  window.renderMyLeadsPage = renderMyLeadsPage; window.tlkSubmit = tlkSubmit; window.tlkApplyNav = tlkApplyNav; window.tlkCompanies = tlkCompanies;
  window.tlkWOButton = tlkWOButton; window.tlkFromWO = tlkFromWO; window.tlkClearWO = tlkClearWO;
}
if (typeof module !== 'undefined' && module.exports) module.exports = { _tlkCustomerId: _tlkCustomerId, _tlkFormHTML: _tlkFormHTML, _tlk: _tlk };
