// r708 — Backtrack (Joe 12/30, after the old Tiger Paw footprint): the last 15 records this person opened, newest
// first, the same list on every device. A footprints button sits right after the page title on every page; hover says
// "Backtrack"; tap opens the list; tap a line to go straight back to that record.
// Stores ids and labels only (table user_recent, "your own rows only"). Opening still goes through the record's own
// opener, so its permission and "not found" checks apply — this list never opens anything the person can't open.
(function(){
  var BT_MAX = 15;
  var _bt = { list: [], open: false, uid: null, fetching: null };

  // One table for every record type: icon, word, and how to open it (each opener does its own not-found message).
  // Go to the record's page, then open it — only once that page is really showing. goPage can stop to ask first
  // (e.g. "Leave Work Tracking?"); if the person cancels, nothing opens behind the question. Gives up after 15 s.
  function _goThen(page, fn, wait){
    var pg = function(){ var el = document.getElementById('page-' + page); return !!(el && el.classList.contains('active')); };
    var already = pg();
    try { if (!already && typeof goPage === 'function') goPage(page); } catch(_){}
    var t0 = Date.now();
    (function tick(){
      if (pg()) { setTimeout(fn, already ? 0 : (wait || 300)); return; }
      if (Date.now() - t0 > 15000) return;
      setTimeout(tick, 150);
    })();
  }
  var BT_TYPES = {
    quote:    { icon:'📄', word:'Quote',    open:function(id){
                  var has = (typeof DB !== 'undefined' && DB.quotes || []).some(function(q){ return q.id == id; });
                  if (!has && typeof window.qaEnsureQuote === 'function') {
                    window.qaEnsureQuote(id).then(function(q){ if (q && typeof editQuote === 'function') editQuote(id); else _btGone(); });
                    return;
                  }
                  if (has && typeof editQuote === 'function') editQuote(id); else _btGone(); } },
    wo:       { icon:'🔨', word:'Work order', open:function(id){ if (typeof openWorkOrder === 'function') openWorkOrder(id); } },
    po:       { icon:'🧾', word:'Purchase order', open:function(id){ if (typeof openPO === 'function') openPO(id); } },
    invoice:  { icon:'💵', word:'Invoice',  open:function(id){ if (typeof reprintInvoice === 'function') reprintInvoice(id); } },
    customer: { icon:'🏢', word:'Customer', open:function(id){
                  var has = (typeof DB !== 'undefined' && DB.customers || []).some(function(c){ return c.id === id; });
                  if (!has) return _btGone();
                  _goThen('customers', function(){ if (typeof openCustomerProfile === 'function') openCustomerProfile(id); }, 250); } },
    contact:  { icon:'👤', word:'Contact',  open:function(id){
                  var has = (typeof DB !== 'undefined' && DB.contacts || []).some(function(c){ return c.id == id; });
                  if (!has) return _btGone();
                  if (typeof editContact === 'function') editContact(id); } },
    lead:     { icon:'🎯', word:'Lead',     open:function(id){ _goThen('leads', function(){ if (typeof ldOpenFromNotif === 'function') ldOpenFromNotif(id); }, 400); } },
    wt:       { icon:'📋', word:'Work Tracking', open:function(id){ _goThen('worktracking', function(){ if (typeof wtOpenProject === 'function') wtOpenProject(id); }, 300); } }
  };
  function _btGone(){ if (typeof showToast === 'function') showToast('That record is no longer available — it may have been deleted, or you may not have access to it.', 'error', 5000); }

  // ---- pure list logic (tested in tests/backtrack_r708.test.js) ----
  // Put one open at the top: same record moves up (never listed twice), unknown types are ignored, keep the newest 15.
  function btPush(list, e, max){
    max = max || BT_MAX;
    if (!e || !BT_TYPES[e.t] || e.id == null || e.id === '') return (list || []).slice(0, max);
    var key = e.t + '|' + e.id;
    var out = [e].concat((list || []).filter(function(x){ return (x.t + '|' + x.id) !== key; }));
    out.sort(function(a, b){ return String(b.at).localeCompare(String(a.at)); });
    return out.slice(0, max);
  }
  // Merge the server's list with this device's not-yet-sent opens (newest copy of each record wins).
  function btMerge(server, local, max){
    var out = (server || []).slice();
    (local || []).forEach(function(l){
      if (!l.p) return;   // only opens the server hasn't got yet
      var i = out.findIndex(function(s){ return s.t === l.t && s.id === l.id; });
      if (i < 0) out.push(l); else if (String(l.at) > String(out[i].at)) out[i] = l;
    });
    out.sort(function(a, b){ return String(b.at).localeCompare(String(a.at)); });
    return out.slice(0, max || BT_MAX);
  }
  function btAgo(iso, now){
    var t = Date.parse(iso); if (isNaN(t)) return '';
    var s = Math.max(0, Math.round(((now || Date.now()) - t) / 1000));
    if (s < 60) return 'just now';
    var m = Math.round(s / 60); if (m < 60) return m + ' min ago';
    var h = Math.round(m / 60); if (h < 24) return h + ' hr ago';
    var d = Math.round(h / 24); if (d < 7) return d + (d === 1 ? ' day ago' : ' days ago');
    try { return new Date(t).toLocaleDateString(undefined, { month:'short', day:'numeric' }); } catch(_) { return ''; }
  }

  // ---- storage: this device's copy (instant + offline) and the server's (follows the person) ----
  function _uid(){ return (typeof _currentUser !== 'undefined' && _currentUser && _currentUser.id) ? _currentUser.id : null; }
  function _envKey(){ var env = (typeof PROBID_ENV === 'string' && PROBID_ENV) || 'prod'; return 'pb_bt_' + env + '_' + (_uid() || 'anon'); }
  function _load(){ try { var v = JSON.parse(localStorage.getItem(_envKey()) || '[]'); return Array.isArray(v) ? v : []; } catch(_) { return []; } }
  function _save(){ try { localStorage.setItem(_envKey(), JSON.stringify(_bt.list)); } catch(_) {} }
  function _ensureUser(){ var u = _uid(); if (u !== _bt.uid) { _bt.uid = u; _bt.list = u ? _load() : []; } return u; }
  function _canWrite(){ return !!(_uid() && typeof _sb !== 'undefined' && _sb && !window.__PB_VIEW_AS); }

  function _send(e){
    if (!_canWrite()) return Promise.resolve(false);
    return _sb.from('user_recent')
      .upsert({ rtype: e.t, record_id: String(e.id), label: e.label || null, sub: e.sub || null, opened_at: e.at }, { onConflict: 'user_id,rtype,record_id' })
      .select('id')
      .then(function(r){
        // rule 222/235: no error and no row is NOT saved
        if (r && !r.error && r.data && r.data.length) { e.p = false; _save(); return true; }
        return false;
      }, function(){ return false; });
  }

  // ---- r715: a refresh puts you back on the record you had open (Joe 12/30: "anytime you're in a module,
  // it always kicks you out of it when you do a hard refresh"). Kept per TAB (sessionStorage), 12 hours max.
  // Opening goes through the same opener as Backtrack, so its permission and not-found checks apply.
  // Work Tracking already restores its own job and screen (rule 225), so it is left to that.
  var BT_REOPEN_MODAL = { wo:'modal-work-order', po:'modal-po', invoice:'modal-invoice', contact:'modal-contact', lead:'modal-ld' };
  var BT_REOPEN_MAX_MS = 12 * 3600 * 1000;
  // Two slots per tab: the PAGE record (quote editor, customer profile) and a WINDOW over it (WO, PO, invoice,
  // contact, lead). Closing the window forgets only the window, so the quote under it still comes back.
  function _reKey(slot){ return 'pb_reopen_' + ((typeof window !== 'undefined' && window.PROBID_ENV) || 'prod') + '_' + slot; }
  function _reSlot(t){ return BT_REOPEN_MODAL[t] ? 'win' : 'page'; }
  function _rePage(){ try { var el = document.querySelector('.page.active'); return el && el.id ? el.id.replace(/^page-/, '') : ''; } catch(_) { return ''; } }
  function _reRead(slot){ try { return JSON.parse(sessionStorage.getItem(_reKey(slot)) || 'null'); } catch(_) { return null; } }
  function btRememberOpen(t, id){
    if (!BT_TYPES[t] || t === 'wt' || id == null || id === '') return;
    setTimeout(function(){   // after the opener has switched pages
      try {
        var slot = _reSlot(t), page = _rePage();
        sessionStorage.setItem(_reKey(slot), JSON.stringify({ t: t, id: String(id), page: page, at: Date.now() }));
        // opening a page record on a page drops a stale window from before
        if (slot === 'page') { var w = _reRead('win'); if (w && w.page !== page) sessionStorage.removeItem(_reKey('win')); }
      } catch(_) {}
    }, 0);
  }
  function btForgetOpen(t){
    ['page','win'].forEach(function(slot){ var o = _reRead(slot); if (o && (!t || o.t === t)) { try { sessionStorage.removeItem(_reKey(slot)); } catch(_) {} } });
  }
  function btForgetModal(modalId){ for (var t in BT_REOPEN_MODAL) if (BT_REOPEN_MODAL[t] === modalId) btForgetOpen(t); }
  // Decide what to reopen at start-up: only a record opened on the page the refresh landed on, recent enough.
  function btReopenPick(o, bootPage, now){
    if (!o || !o.t || !o.id || !BT_TYPES[o.t] || o.t === 'wt') return null;
    if (!(now - (+o.at || 0) <= BT_REOPEN_MAX_MS)) return null;
    if (!bootPage || o.page !== bootPage) return null;
    return o;
  }
  function _reOpenWhenReady(o, done){
    var store = { wo:'workOrders', customer:'customers', contact:'contacts' }[o.t];   // openers that need the list loaded
    var t0 = Date.now();
    (function wait(){
      var ready = !store || (typeof DB !== 'undefined' && Array.isArray(DB[store]) && DB[store].length > 0);
      if (!ready && Date.now() - t0 < 15000) return setTimeout(wait, 250);
      try { BT_TYPES[o.t].open(o.id); } catch(_) {}
      if (done) setTimeout(done, 1200);
    })();
  }
  function btReopenAfterBoot(bootPage){
    var now = Date.now();
    var p = btReopenPick(_reRead('page'), bootPage, now), w = btReopenPick(_reRead('win'), bootPage, now);
    if (p) _reOpenWhenReady(p, w ? function(){ _reOpenWhenReady(w); } : null);
    else if (w) _reOpenWhenReady(w);
  }

  function btRecord(t, id, label, sub){
    try {
      btRememberOpen(t, id);
      if (!BT_TYPES[t] || id == null || id === '' || !_ensureUser()) return;
      var e = { t: t, id: String(id), label: String(label || '').slice(0, 200), sub: String(sub || '').slice(0, 200), at: new Date().toISOString(), p: true };
      _bt.list = btPush(_bt.list, e);
      _save();
      if (_bt.open) _btRender();
      _send(e);
    } catch(_) {}
  }

  function btRefresh(){
    if (!_ensureUser() || typeof _sb === 'undefined' || !_sb) return Promise.resolve();
    if (_bt.fetching) return _bt.fetching;
    _bt.fetching = _sb.from('user_recent').select('rtype,record_id,label,sub,opened_at').order('opened_at', { ascending: false }).limit(BT_MAX)
      .then(function(r){
        _bt.fetching = null;
        if (!r || r.error || !Array.isArray(r.data)) return;   // a failed load never replaces what we have (rule 235)
        var server = r.data.map(function(x){ return { t: x.rtype, id: x.record_id, label: x.label || '', sub: x.sub || '', at: x.opened_at, p: false }; })
                           .filter(function(x){ return BT_TYPES[x.t]; });
        var pending = _bt.list.filter(function(x){ return x.p; });
        _bt.list = btMerge(server, _bt.list);
        _save();
        pending.forEach(function(e){ _send(e); });
        if (_bt.open) _btRender();
      }, function(){ _bt.fetching = null; });
    return _bt.fetching;
  }

  // ---- the button and its list ----
  // r709 (Joe 12/30): real footprints, toes toward the top. r730 (Joe 1/1, showed a stock picture he liked): solid soles that
  // narrow to the heel with an arch on the inside, a big toe and four toes getting smaller, both feet leaning to the right,
  // the RIGHT foot ahead (higher). Our own drawing in that style — the stock picture itself is not used.
  var _BT_FOOT = '<path d="M4.2 14.2C4.2 9.3 7.8 7 12 7S19.3 9.7 18.8 14.8C18.4 19.8 16.7 23.4 16.1 27.8C15.5 32.8 14.6 39.3 11 39.3S7.2 35.6 7.5 31.4C7.8 27.6 6.6 24.4 5.5 21.5C4.6 19.1 4.2 16.6 4.2 14.2Z"/><ellipse cx="6.5" cy="3.7" rx="2.6" ry="3.3"/><circle cx="10.7" cy="2.5" r="1.55"/><circle cx="13.8" cy="3.1" r="1.38"/><circle cx="16.5" cy="4.7" r="1.22"/><circle cx="18.6" cy="7" r="1.06"/>';
  var FEET_SVG = '<svg width="24" height="24" viewBox="0 0 48 48" aria-hidden="true" focusable="false" fill="currentColor">'
    + '<g transform="translate(24 9) scale(-1 1) rotate(-12 11 20) scale(0.96)">' + _BT_FOOT + '</g>'
    + '<g transform="translate(25 0.5) rotate(12 11 20) scale(0.96)">' + _BT_FOOT + '</g></svg>';

  function _esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }

  function _btMount(){
    if (document.getElementById('bt-btn')) return;
    var tt = document.getElementById('topbar-title'); if (!tt || !tt.parentNode) return;
    var b = document.createElement('button');
    b.id = 'bt-btn'; b.type = 'button'; b.title = 'Backtrack — your last ' + BT_MAX + ' records';   // r709 Joe: hover says "Backtrack — your last 15 records"
    b.setAttribute('aria-label', 'Backtrack — your last ' + BT_MAX + ' records');
    b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = FEET_SVG;
    b.addEventListener('click', function(ev){ ev.stopPropagation(); btToggle(); });
    tt.parentNode.insertBefore(b, tt.nextSibling);
    var p = document.createElement('div');
    p.id = 'bt-panel'; p.setAttribute('role', 'menu'); p.style.display = 'none';
    p.addEventListener('click', function(ev){ ev.stopPropagation(); });
    document.body.appendChild(p);
    document.addEventListener('click', function(){ if (_bt.open) btClose(); });
    document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape' && _bt.open) btClose(); });
    window.addEventListener('resize', function(){ if (_bt.open) _btPlace(); });
  }
  function _btPlace(){
    var b = document.getElementById('bt-btn'), p = document.getElementById('bt-panel'); if (!b || !p) return;
    // The app's Text size setting zooms <body> (rule 232): screen pixels ÷ zoom = the panel's own CSS pixels.
    var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
    var vw = (document.documentElement.clientWidth || window.innerWidth) / z;
    var r = b.getBoundingClientRect();
    var w = Math.min(380, vw - 16);
    p.style.width = w + 'px';
    p.style.top = Math.round(r.bottom / z + 6) + 'px';
    p.style.left = Math.round(Math.max(8, Math.min(r.left / z, vw - w - 8))) + 'px';
  }
  function _btRender(){
    var p = document.getElementById('bt-panel'); if (!p) return;
    var now = Date.now();
    var rows = _bt.list.map(function(e, i){
      var T = BT_TYPES[e.t];
      return '<button type="button" class="bt-row" role="menuitem" data-i="' + i + '">'
        + '<span class="bt-ic" aria-hidden="true">' + T.icon + '</span>'
        + '<span class="bt-tx"><span class="bt-lb">' + _esc(e.label || (T.word + ' ' + e.id)) + '</span>'
        + (e.sub ? '<span class="bt-sb">' + _esc(T.word) + ' · ' + _esc(e.sub) + '</span>' : '<span class="bt-sb">' + _esc(T.word) + '</span>') + '</span>'
        + '<span class="bt-ag">' + _esc(btAgo(e.at, now)) + '</span></button>';
    }).join('');
    p.innerHTML = '<div class="bt-hd"><span class="bt-ti">Backtrack</span><span class="bt-hn">your last ' + BT_MAX + ' records</span></div>'
      + (rows || '<div class="bt-empty">Nothing yet. Quotes, work orders, POs, invoices, customers, contacts, leads and Work Tracking jobs you open will show here.</div>');
    Array.prototype.forEach.call(p.querySelectorAll('.bt-row'), function(el){
      el.addEventListener('click', function(){ var e = _bt.list[+el.getAttribute('data-i')]; btClose(); if (e && BT_TYPES[e.t]) BT_TYPES[e.t].open(e.id); });
    });
  }
  function btOpen(){
    _btMount(); _ensureUser();
    var p = document.getElementById('bt-panel'), b = document.getElementById('bt-btn'); if (!p) return;
    _bt.open = true; _btRender(); p.style.display = 'block'; _btPlace();
    if (b) b.setAttribute('aria-expanded', 'true');
    btRefresh();
  }
  function btClose(){
    var p = document.getElementById('bt-panel'), b = document.getElementById('bt-btn');
    _bt.open = false; if (p) p.style.display = 'none'; if (b) b.setAttribute('aria-expanded', 'false');
  }
  function btToggle(){ if (_bt.open) btClose(); else btOpen(); }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _btMount); else _btMount();
  }

  var api = { btRecord: btRecord, btRefresh: btRefresh, btOpen: btOpen, btClose: btClose, btToggle: btToggle,
              btRememberOpen: btRememberOpen, btForgetOpen: btForgetOpen, btForgetModal: btForgetModal,
              btReopenPick: btReopenPick, btReopenAfterBoot: btReopenAfterBoot,
              btPush: btPush, btMerge: btMerge, btAgo: btAgo, BT_TYPES: BT_TYPES, BT_MAX: BT_MAX, _bt: _bt };
  if (typeof window !== 'undefined') { for (var k in api) window[k] = api[k]; }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
