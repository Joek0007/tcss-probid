// r464 (Joe 12/12) — internal quote approval before a quote can leave ProBid. r467: the switch + backup timing per company.
// Settings → Quoting → "Quote approval": company switch + how the backup comes in ('out' = only when the approver is out,
// 'both' = approver and backup together). Each person's ⚙ Access screen: [Every quote] [Below margin floor], Approver, Backup.
// Stored in company_settings.settings_json.quoteApproval (owner / back office only can write it).
// The quote's approval state (quote.ia, columns ia_*) changes ONLY through the database functions
// quote_request_approval / quote_decide_approval — the database keeps any other change and resets an approved quote
// whose price a non-approver changed. Owners can always approve. Alerts go through Notification Rules (module qapproval).
// Until approved: no Review & Send, no Print / Save as PDF, no approval link, no hand-marking Sent / Won;
// preview and every printed copy carry "DRAFT — NOT APPROVED".
(function(){
  'use strict';
  function _db(){ return (typeof DB !== 'undefined' && DB) ? DB : {}; }
  function qaCfg(){ var s = _db().settings || {}; return s.quoteApproval || {}; }
  function qaPersonCfg(uid){ var p = qaCfg().people || {}; return (uid && p[uid]) || {}; }
  function _me(){ return (typeof _currentUser !== 'undefined' && _currentUser) || {}; }
  function _isOwner(){ return _me().role === 'owner'; }
  function _num(v){ var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function qaSaved(q){
    if (!q) return null;
    var L = _db().quotes || [];
    return (q.id && L.find(function(x){ return x.id === q.id; })) || (q.num && L.find(function(x){ return x.num === q.num; })) || null;
  }
  function qaRep(q){ var s = qaSaved(q) || q || {}; return s.salesRepId || s.createdBy || q.salesRepId || q.createdBy || null; }
  function qaIA(q){ var s = qaSaved(q); return (s && s.ia) || (q && q.ia) || { state:'' }; }
  function qaTotal(q){ return _num(q && (q.total != null ? q.total : q.totalSell)); }
  function qaBelowFloor(q){
    if (q && q.belowMarginFloor != null) return !!q.belowMarginFloor;
    var s = qaSaved(q); return !!(s && s.belowMarginFloor);
  }
  // r467: the switch + backup timing are PER COMPANY (quoteApproval.companies[code]); the quote's company is its owner_co.
  // The old one-switch shape (top-level enabled / backupMode) is read until the settings are saved once.
  function qaCo(q){
    if (!q) return null;
    var s = qaSaved(q) || {};
    return s.ownerCo || q.ownerCo || ((typeof coFromBrand === 'function') ? coFromBrand(q.brand || s.brand) : null) || null;
  }
  function qaCoCfg(co){
    var c = qaCfg();
    if (c.companies && typeof c.companies === 'object') return (co && c.companies[co]) || {};
    return { enabled: !!c.enabled, backupMode: c.backupMode === 'both' ? 'both' : 'out' };
  }
  function qaCoList(){
    var reg = (typeof coRegistry === 'function') ? (coRegistry() || []) : [];
    return reg.map(function(x){ return { code: x.code, name: (typeof coShortName === 'function') ? coShortName(x.code) : (x.short_name || x.name || x.code) }; });
  }
  // Does this quote need internal approval? (its company's switch on AND the rep's own rule says so)
  // r637 (Joe 12/22): below the job type's margin floor a quote needs approval unless its rep may go below the floor
  // (quote.bypass "Bypass Margin Floor") — in every company, whatever the company switch or the rep's own rule says.
  // The database decides the same way (app_quote_below_floor + app_qa_required). For someone else's quote the device can't
  // see that rep's permissions, so it treats owners and managers as allowed and everyone else as not.
  var _repBypass = {};   // rep id → may go below the floor (asked from the database once per rep, in qaPrepare)
  function qaRepCanGoBelow(q){
    var rep = qaRep(q), me = _me().id;
    if (!rep || rep === me) return (typeof hasPermission !== 'function') || hasPermission('quote.bypass');
    return _repBypass[rep] === true;   // unknown → treated as not allowed until the database answers (it decides anyway)
  }
  async function _qaLoadRepBypass(q){
    var rep = qaRep(q); if (!rep || rep === _me().id || _repBypass[rep] != null) return;
    if (typeof _sb === 'undefined' || !_sb) return;
    try { var r = await _sb.rpc('app_perm_for', { p_uid: rep, permkey: 'quote.bypass', default_roles: ['owner','manager'] }); if (r && !r.error) _repBypass[rep] = r.data === true; } catch(e){}
  }
  function qaFloorRequired(q){ return !!q && qaBelowFloor(q) && !qaRepCanGoBelow(q); }
  // r641 (Joe 12/22): a per-company switch "Any discount needs approval" (Settings → Quote approval). On → a quote with ANY
  // discount needs approval before it goes out, whatever its margin — unless its rep may go below the floor (quote.bypass:
  // owners and managers by default, the people who approve). The database decides the same way (app_qa_required).
  function qaDiscountOf(q){ var s = qaSaved(q) || {}; return _num(q && q.discount != null ? q.discount : s.discount); }
  function qaDiscountRuleOn(co){ return !!(qaCoCfg(co).discount); }
  function qaDiscountRequired(q){ return !!q && qaDiscountRuleOn(qaCo(q)) && qaDiscountOf(q) > 0.005 && !qaRepCanGoBelow(q); }
  function qaRequired(q){
    if (!q) return false;
    if (qaFloorRequired(q)) return true;   // r637
    if (qaDiscountRequired(q)) return true;   // r641
    var c = qaCoCfg(qaCo(q)); if (!c.enabled) return false;
    var p = qaPersonCfg(qaRep(q));
    return !!(p.every || (p.belowFloor && qaBelowFloor(q)));
  }
  // Approved, but the price on screen differs from the approved price
  function qaPriceChanged(q){
    var ia = qaIA(q);
    return ia.state === 'approved' && ia.total != null && Math.abs(qaTotal(q) - _num(ia.total)) > 0.005;
  }
  function qaCanDecideLocal(q){
    if (_isOwner()) return true;
    var me = _me().id; if (!me) return false;
    if (typeof hasPermission === 'function' && !(hasPermission('quote.approve') && hasPermission('quote.view'))) return false;   // r526
    var p = qaPersonCfg(qaRep(q));
    if (p.approver && p.approver === me) return true;
    if (p.backup && p.backup === me && (qaCoCfg(qaCo(q)).backupMode === 'both' || !p.approver)) return true;
    return false;   // "backup while the approver is out" is decided by the database (qaCanDecide)
  }
  var _canCache = {};
  async function qaCanDecide(q){
    if (qaCanDecideLocal(q)) return true;
    var s = qaSaved(q); if (!s || !s.id || typeof _sb === 'undefined' || !_sb || !_me().id) return false;
    var k = s.id + '|' + new Date().toDateString();
    if (_canCache[k] != null) return _canCache[k];
    try { var r = await _sb.rpc('app_qa_can_decide', { p_quote: s.id, p_uid: _me().id }); _canCache[k] = !!(r && !r.error && r.data); }
    catch(e){ _canCache[k] = false; }
    return _canCache[k];
  }
  // r498: approval is about what goes OUT (Joe 12/16). A quote whose current proposal is exactly what already went out
  // (same fingerprint as its last frozen revision), or that the customer signed before revisions existed and whose
  // price hasn't changed since, needs nothing new. Changed after it went out → the normal gate. Unknown → not exempt.
  var _signedCache = {};
  function _qaId(q){ return (qaSaved(q) || {}).id || (q && q.id) || null; }
  function qaWentOutUnchanged(q){
    var id = _qaId(q); if (!id) return false;
    var c = (typeof qrCurrent === 'function') ? qrCurrent(q) : null;   // null until this quote's revisions are loaded
    if (!c) return false;
    if (c.frozen) return { kind:'rev', rev:c.rev, at:c.at };
    if (c.last) return false;                                         // went out before, changed since
    var s = qaSaved(q) || q;
    if (Math.abs(qaTotal(q) - qaTotal(s)) > 0.005) return false;     // unsaved price change on screen
    return _signedCache[id + '|' + qaTotal(s).toFixed(2)] === true ? { kind:'signed' } : false;
  }
  async function qaPrepare(q){
    await _qaLoadRepBypass(q);   // r637
    var id = _qaId(q); if (!id) return;
    try { if (typeof qrLoad === 'function') await qrLoad(q); } catch(e){}
    var c = (typeof qrCurrent === 'function') ? qrCurrent(q) : null;
    if (!c || c.last) return;                                         // has revisions → the fingerprint decides
    var s = qaSaved(q) || q;
    if (!(s.approval && s.approval.status === 'approved')) return;   // never signed online
    var k = id + '|' + qaTotal(s).toFixed(2);
    if (_signedCache[k] != null || typeof _sb === 'undefined' || !_sb) return;
    try { var r = await _sb.rpc('app_qa_signed_unchanged', { p_quote: id }); _signedCache[k] = !!(r && !r.error && r.data === true); }
    catch(e){ _signedCache[k] = false; }
  }
  // Is this quote blocked from leaving? An approver / owner is blocked too until they press Approve (one click) —
  // the approval is then on record with their name.
  function qaBlocks(q){
    if (!qaRequired(q)) return false;
    if (qaWentOutUnchanged(q)) return false;   // r498
    var ia = qaIA(q);
    return ia.state !== 'approved' || qaPriceChanged(q);
  }
  // A rep's login can't look other people up (company / own-only rules), so the owner's ⚙ Access save also stores the
  // approver / backup NAMES with the rule; those are the fallback.
  function _pname(id){
    if (!id) return '';
    var n = (typeof coPersonName === 'function') ? (coPersonName(id) || '') : '';
    if (n) return n;
    var ppl = qaCfg().people || {};
    for (var k in ppl) { var p = ppl[k] || {}; if (p.approver === id && p.approverName) return p.approverName; if (p.backup === id && p.backupName) return p.backupName; }
    return '';
  }
  function _when(t){ try { return t ? new Date(t).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }) : ''; } catch(e){ return ''; } }
  function _esc(s){ return (typeof escHtml === 'function') ? escHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]; }); }
  function _toast(m, t, d){ if (typeof showToast === 'function') showToast(m, t || 'info', d || 3500); }

  // ── the one gate every way out of ProBid passes through (Review & Send, Print / PDF, approval link, mark Sent / Won) ──
  async function qaGateOut(q, action){
    try {
      await qaPrepare(q);   // r498: know what already went out before deciding
      if (!qaBlocks(q)) return true;
      var ia = qaIA(q), changed = qaPriceChanged(q);
      var what = action === 'print' ? 'printed or saved as a PDF' : action === 'link' ? 'given an approval link' : action === 'status' ? 'marked Sent or Won' : 'sent';
      var why = changed ? 'The price changed after it was approved (' + _fmt(ia.total) + ' → ' + _fmt(qaTotal(q)) + ').'
              : ia.state === 'pending' ? 'It is waiting for approval' + (ia.approver ? ' from ' + (_pname(ia.approver) || 'the approver') : '') + '.'
              : ia.state === 'returned' ? 'It was sent back' + (ia.decidedName ? ' by ' + ia.decidedName : '') + (ia.note ? ': "' + ia.note + '"' : '') + '.'
              : 'It needs approval first.';
      var canDecide = await qaCanDecide(q);
      var opts = [{ key:'close', label:'Close', cls:'btn-outline' }];
      if (canDecide && !changed) opts.push({ key:'approve', label:'Approve now', cls:'btn-primary' });
      else if (ia.state !== 'pending' || changed) opts.push({ key:'request', label:'Request approval', cls:'btn-primary' });
      var k = (typeof showChoice === 'function') ? await showChoice('Needs approval', 'This quote can\'t be ' + what + ' yet. ' + why, opts) : 'close';
      // r470: act on THIS quote (the gate also runs from the Quotes list / dashboard, where the editor may hold another quote)
      var _gid = (qaSaved(q) || {}).id || q.id || null;
      if (k === 'approve') { var ok = await qaDecide('approved', _gid); return !!ok && !qaBlocks(qaSaved(q) || q); }
      if (k === 'request') await qaRequest(_gid);
      return false;
    } catch(e){ console.warn('[qa] gate', e); return false; }   // when unsure, keep it in
  }
  function _fmt(n){ return (typeof fmt === 'function') ? fmt(_num(n)) : '$' + _num(n).toFixed(2); }

  // ── the editor bar ──
  function _editorQuote(){
    var id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null;
    var form = null; try { form = (typeof getQData === 'function') ? getQData() : null; } catch(e){}
    var saved = id ? (_db().quotes || []).find(function(x){ return x.id === id; }) : null;
    if (form && saved) { form.id = saved.id; form.num = saved.num; form.ia = saved.ia; form.createdBy = saved.createdBy; if (!form.salesRepId) form.salesRepId = saved.salesRepId; }
    return form || saved;
  }
  var _barSeq = 0;
  async function qaRenderBar(){
    var bar = document.getElementById('qa-bar'); if (!bar) return;
    var q = _editorQuote(), seq = ++_barSeq;
    if (!q || !qaRequired(q)) { bar.style.display = 'none'; bar.innerHTML = ''; _wm(false); return; }
    await qaPrepare(q); if (seq !== _barSeq) return;   // r498
    var ia = qaIA(q), changed = qaPriceChanged(q), saved = qaSaved(q);
    var out = qaWentOutUnchanged(q);
    if (out && !(ia.state === 'approved' && !changed)) {
      bar.style.cssText = 'display:flex;align-items:center;gap:12px;background:#f1f8e9;border-left:4px solid #7cb342;padding:8px 14px;margin-bottom:8px;border-radius:0 6px 6px 0;font-size:13px;color:#33691e';
      bar.innerHTML = '<div style="flex:1;min-width:240px">' + (out.kind === 'rev'
        ? '✓ <b>Already went out</b> — Rev ' + _esc(out.rev) + (out.at ? ' · ' + _esc(_when(out.at)) : '') + '. It needs approval only if it changes and goes out again.'
        : '✓ <b>Signed by the customer</b>. It needs approval only if the price changes.') + '</div>';
      _wm(false); return;
    }
    var canDecide = await qaCanDecide(q); if (seq !== _barSeq) return;
    var p = qaPersonCfg(qaRep(q));
    var appr = _pname(ia.approver || p.approver) || 'the approver';
    var bg, border, html, btns = '';
    if (ia.state === 'approved' && !changed) {
      bg = '#e8f5e9'; border = '#2e7d32';
      html = '✅ <b>Approved</b>' + (ia.decidedName ? ' by ' + _esc(ia.decidedName) : '') + (ia.decidedAt ? ' · ' + _esc(_when(ia.decidedAt)) : '') + ' — ready to send.';
    } else if (changed) {
      bg = '#fff3e0'; border = '#e65100';
      html = '⚠ <b>Price changed after approval</b> (' + _esc(_fmt(ia.total)) + ' → ' + _esc(_fmt(qaTotal(q))) + '). It needs approval again before it can go out.';
      btns = canDecide ? '<button class="btn btn-primary btn-sm" data-action="qaApprove">✅ Approve at the new price</button>' : '<button class="btn btn-primary btn-sm" data-action="qaRequest">📨 Request approval</button>';
    } else if (ia.state === 'pending') {
      bg = '#fffde7'; border = '#f9a825';
      // r528: name the backup too — when the approver is out the backup is the one who acts (Story 2)
      var _bk = (ia.state === 'pending' && ia.backup && ia.backup !== ia.approver) ? _pname(ia.backup) : '';
      var _bkTxt = !_bk ? '' : (qaCoCfg(qaCo(q)).backupMode === 'both' || !ia.approver
        ? (ia.approver ? ' or ' + _esc(_bk) + ' (backup)' : '')
        : ' — or ' + _esc(_bk) + ' (backup) if ' + _esc(appr) + ' is out');
      if (_bk && !ia.approver) appr = _bk;
      html = '⏳ <b>Waiting for approval</b> from ' + _esc(appr) + _bkTxt + (ia.requestedName ? ' — asked by ' + _esc(ia.requestedName) : '') + (ia.requestedAt ? ' · ' + _esc(_when(ia.requestedAt)) : '') +
             (ia.note ? '<div style="margin-top:4px;color:#5d4037">“' + _esc(ia.note) + '”</div>' : '') +
             '<div style="font-size:12px;color:#795548;margin-top:2px">You can keep editing and previewing. It can\'t be sent or printed until it is approved.</div>';
      if (canDecide) btns = '<button class="btn btn-primary btn-sm" data-action="qaApprove">✅ Approve</button> <button class="btn btn-outline btn-sm" data-action="qaReturn">↩ Send back</button>';
    } else if (ia.state === 'returned') {
      bg = '#ffebee'; border = '#c62828';
      html = '↩ <b>Sent back</b>' + (ia.decidedName ? ' by ' + _esc(ia.decidedName) : '') + (ia.decidedAt ? ' · ' + _esc(_when(ia.decidedAt)) : '') +
             (ia.note ? '<div style="margin-top:4px;color:#7f0000">“' + _esc(ia.note) + '”</div>' : '');
      btns = canDecide ? '<button class="btn btn-primary btn-sm" data-action="qaApprove">✅ Approve</button> ' : '';
      btns += '<button class="btn btn-outline btn-sm" data-action="qaRequest">📨 Request again</button>';
    } else {
      bg = '#fff8e1'; border = '#ffa000';
      html = '🔒 <b>Needs approval</b> before it can be sent or printed' + (p.approver ? ' — approver: ' + _esc(appr) : '') + '.' +
             (ia.note ? '<div style="margin-top:4px;color:#5d4037">' + _esc(ia.note) + '</div>' : '') +
             (!saved ? '<div style="font-size:12px;color:#795548;margin-top:2px">It will be saved when you ask.</div>' : '');
      btns = canDecide ? '<button class="btn btn-primary btn-sm" data-action="qaApprove">✅ Approve</button> ' : '';
      btns += '<button class="btn btn-' + (canDecide ? 'outline' : 'primary') + ' btn-sm" data-action="qaRequest">📨 Request approval</button>';
    }
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:' + bg + ';border-left:4px solid ' + border + ';padding:10px 14px;margin-bottom:8px;border-radius:0 6px 6px 0;font-size:13px;color:#263238';
    bar.innerHTML = '<div style="flex:1;min-width:240px">' + html + '</div>' + (btns ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' + btns + '</div>' : '');
    _wm(qaBlocks(q));
  }
  function _wm(on){ try { document.body.classList.toggle('qa-unapproved', !!on); } catch(_){} }

  // r705 (Joe 12/30): the right-panel floor box followed the margin only, so an APPROVED below-floor quote still showed
  // "🚫 BELOW MARGIN FLOOR" to the approver and the rep. It now says what the approval says. Returns true when the quote
  // is approved at the price on screen (the caller then doesn't push readiness down to REVIEW).
  var _MF_RED = '🚫 BELOW MARGIN FLOOR — check the price before sending';
  function qaFloorState(q, belowFloor){
    if (!belowFloor || !q) return 'none';
    var ia = qaIA(q);
    if (ia.state !== 'approved') return 'open';
    return qaPriceChanged(q) ? 'changed' : 'approved';
  }
  // Called from inside calcTotals with the live total — it must NOT call getQData/_editorQuote (they run calcTotals again).
  function qaFloorNote(belowFloor, liveTotal){
    var el = (typeof document !== 'undefined') ? document.getElementById('mf-approval') : null;
    var id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null;
    var saved = id ? (_db().quotes || []).find(function(x){ return x.id === id; }) : null;
    var q = saved ? Object.assign({}, saved, liveTotal != null && isFinite(liveTotal) ? { total: liveTotal } : {}) : null;
    var st = qaFloorState(q, belowFloor);
    if (!el) return st === 'approved';
    if (st === 'none') { el.style.background = ''; el.textContent = _MF_RED; return false; }
    var ia = qaIA(q);
    if (st === 'approved') {
      el.style.background = '#2e7d32';
      el.textContent = '✅ Below floor — approved' + (ia.decidedName ? ' by ' + ia.decidedName : '') + (ia.decidedAt ? ' · ' + _when(ia.decidedAt) : '') + ' · ready to send';
    } else if (st === 'changed') {
      el.style.background = '#e65100';
      el.textContent = '⚠ Price changed after approval (' + _fmt(ia.total) + ' → ' + _fmt(qaTotal(q)) + ') — needs approval again';
    } else {
      el.style.background = '';
      el.textContent = _MF_RED;
    }
    el.classList.add('visible');
    return st === 'approved';
  }

  // r706 (Joe 12/30): true when the open quote is internally approved AT THE PRICE ON SCREEN. Used to hide the orange
  // "raise it to the floor" note under Target Margin — the green box already says it's approved; a price change brings it back.
  function qaApprovedNow(){
    try {
      var id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null; if (!id) return false;
      var saved = (_db().quotes || []).find(function(x){ return x.id === id; }); if (!saved) return false;
      var lt = (typeof window !== 'undefined' && window._qqLastTotals) || {};
      var q = Object.assign({}, saved, (lt.totalSell != null && isFinite(lt.totalSell)) ? { total: lt.totalSell } : {});
      return qaFloorState(q, true) === 'approved';
    } catch(_){ return false; }
  }

  // r705 (Joe 12/30): an approver who prices SOMEONE ELSE's quote below the floor is asked right away whether to approve
  // it at that price, instead of having to find the Approve button afterwards. Once per quote + price per session.
  var _askedAfterSave = {};
  function _mfFloorPct(q){
    var jt = (q && (q.jt || q.jobType)) || ((typeof document !== 'undefined' && document.getElementById('qq-jt')) || {}).value || '';
    var f = (typeof getMarginFloor === 'function') ? getMarginFloor(jt) : null;
    return f == null ? null : f;
  }
  function _achievedPct(){
    try { var t = (typeof window !== 'undefined') && window._qqLastTotals; if (t && t.achievedMarginPct != null && isFinite(t.achievedMarginPct)) return t.achievedMarginPct; } catch(_){}
    return null;
  }
  async function qaAfterSave(id){
    try {
      if (!id) return false;
      await _refreshIA(id);   // the server may already have re-approved an approver's own re-price (fn_quote_ia_guard)
      var s = (_db().quotes || []).find(function(x){ return x.id === id; }); if (!s) return false;
      var rep = qaRep(s), me = _me().id;
      if (!rep || !me || rep === me) return false;          // own quote: the bypass rule covers it
      await qaPrepare(s);
      if (!qaBlocks(s)) return false;                        // nothing to approve (above floor, or already approved here)
      if (!(await qaCanDecide(s))) return false;             // not an approver for this rep
      var key = id + '|' + qaTotal(s).toFixed(2);
      if (_askedAfterSave[key]) return false;
      _askedAfterSave[key] = true;
      var who = _pname(rep) || String(s.rep || '').trim() || (s.ia && s.ia.requestedName) || 'the rep';   // s.rep: the quote's own Sales Rep name
      var Who = who.charAt(0).toUpperCase() + who.slice(1);
      var floor = _mfFloorPct(s), ach = _achievedPct();
      var why = qaBelowFloor(s) ? ('is below the ' + (floor != null ? floor + '% ' : '') + 'margin floor' + (ach != null ? ' (' + ach.toFixed(1) + '%)' : '')) : 'needs approval';
      var price = (ach != null ? ach.toFixed(1) + '% at ' : '') + _fmt(qaTotal(s));
      var k = (typeof showChoice === 'function') ? await showChoice('Approve it now?',
        (s.num || 'This quote') + ' ' + why + '. Approve ' + price + ' for ' + who + '\'s quote? ' + Who + ' is told right away and can send it at this price.',
        [{ key:'later', label:'Not now', cls:'btn-outline' }, { key:'approve', label:'✅ Approve', cls:'btn-primary' }]) : 'later';
      if (k !== 'approve') return false;
      var ok = await qaDecide('approved', id);
      try { if (typeof calcTotals === 'function') calcTotals(); } catch(_){}
      return !!ok;
    } catch(e){ console.warn('[qa] after save', e); return false; }
  }

  async function _refreshIA(id){
    if (!id || typeof _sb === 'undefined' || !_sb) return;
    try {
      var r = await _sb.from('quotes').select('id,updated_at,ia_state,ia_note,ia_requested_by,ia_requested_name,ia_requested_at,ia_approver,ia_backup,ia_decided_by,ia_decided_name,ia_decided_at,ia_total').eq('id', id).maybeSingle();
      if (r && !r.error && r.data) {
        var q = (_db().quotes || []).find(function(x){ return x.id === id; });
        if (q) { q.ia = qaFromRow(r.data); if (r.data.updated_at) q.updatedAt = r.data.updated_at; }   // rule 124: stamp from the database reply
        try { qaRenderWaitingOnMe(); } catch(_){}
        if (typeof saveDB === 'function') saveDB();
      }
    } catch(e){ console.warn('[qa] refresh', e); }
  }
  function qaFromRow(row){
    if (!row) return { state:'' };
    return { state: row.ia_state || '', note: row.ia_note || '', requestedBy: row.ia_requested_by || null, requestedName: row.ia_requested_name || '',
             requestedAt: row.ia_requested_at || null, approver: row.ia_approver || null, backup: row.ia_backup || null,
             decidedBy: row.ia_decided_by || null, decidedName: row.ia_decided_name || '', decidedAt: row.ia_decided_at || null,
             total: row.ia_total != null ? _num(row.ia_total) : null };
  }

  async function qaRequest(qidArg){
    var _ed = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null;
    var _useEd = !qidArg || qidArg === _ed;   // r470: a quote named by the caller that isn't the one open in the editor
    if (_useEd && typeof saveQQ === 'function') { var dirty = (typeof _qqDirty !== 'undefined' && _qqDirty) || !_ed; if (dirty) await saveQQ(); }
    var id = _useEd ? ((typeof _qqCurrentId === 'function') ? _qqCurrentId() : null) : qidArg;
    if (!id) { _toast('Save the quote first', 'error'); return false; }
    // the save must have reached the cloud (the database decides on the saved price and rep)
    if (typeof _pushQuoteToCloud === 'function') { try { var sq = (_db().quotes || []).find(function(x){ return x.id === id; }); if (sq) await _pushQuoteToCloud(sq); } catch(e){} }
    var note = (typeof showPrompt === 'function') ? await showPrompt('Request approval', 'Anything the approver should know? (optional)', { value:'', placeholder:'e.g. tight margin to win it — customer is ready to sign', okLabel:'Send for approval' }) : '';
    if (note === null) return false;
    try {
      var r = await _sb.rpc('quote_request_approval', { p_quote: id, p_note: note || null });
      if (r && r.error) { _toast(r.error.message || 'Could not request approval', 'error', 6000); return false; }
      await _refreshIA(id);
      var to = r && r.data && r.data.to; _toast('Sent for approval' + (to && _pname(to) ? ' to ' + _pname(to) : '') + ' ✓', 'success', 4500);
      qaRenderBar(); try { qaRenderWaitingOnMe(); } catch(_){} return true;
    } catch(e){ _toast('Could not request approval: ' + (e.message || e), 'error', 6000); return false; }
  }
  async function qaDecide(decision, qidArg){
    var id = qidArg || ((typeof _qqCurrentId === 'function') ? _qqCurrentId() : null);   // r470: the caller's quote first
    var vq = (!id && typeof _viewingQuoteId !== 'undefined') ? _viewingQuoteId : null;
    id = id || vq;
    if (!id) { _toast('Open the quote first', 'error'); return false; }
    var note = null;
    if (decision === 'returned') {
      note = (typeof showPrompt === 'function') ? await showPrompt('Send back', 'What should be changed? The rep sees this note.', { value:'', placeholder:'e.g. labor hours look low on the cabling line', okLabel:'Send back' }) : '';
      if (note === null) return false;
      if (!String(note).trim()) { _toast('Add a note saying what to change', 'error'); return false; }
    } else {
      // approve what is SAVED — unsaved edits first
      if (typeof _qqDirty !== 'undefined' && _qqDirty && typeof saveQQ === 'function' && id === ((typeof _qqCurrentId === 'function') && _qqCurrentId())) {
        await saveQQ();
        if (typeof _pushQuoteToCloud === 'function') { try { var sq = (_db().quotes || []).find(function(x){ return x.id === id; }); if (sq) await _pushQuoteToCloud(sq); } catch(e){} }
      }
    }
    try {
      var r = await _sb.rpc('quote_decide_approval', { p_quote: id, p_decision: decision, p_note: note });
      if (r && r.error) { _toast(r.error.message || 'Could not save the decision', 'error', 6000); return false; }
      await _refreshIA(id);
      _toast(decision === 'approved' ? 'Approved ✓ — the rep can send it' : 'Sent back to the rep with your note', 'success', 4500);
      qaRenderBar(); return true;
    } catch(e){ _toast('Could not save the decision: ' + (e.message || e), 'error', 6000); return false; }
  }
  // Bell / email link → open the quote in the editor with its approval bar on top
  // r473: a bell / email link can name a quote this device hasn't downloaded yet (Joe 12/12: signed in on his phone
  // from the approval email for brand-new Q-2095 → editQuote found nothing and quietly stopped, so the editor kept
  // showing the last quote it held, Q-2093). Look locally; if missing, wait for (or run) one cloud sync, look again.
  async function qaEnsureQuote(id){
    var find = function(){ return (typeof DB !== 'undefined' && DB.quotes) ? DB.quotes.find(function(x){ return x.id == id; }) : null; };
    var q = find(); if (q || !id) return q || null;
    try { if (typeof syncAllFromCloud === 'function' && typeof _sb !== 'undefined' && _sb) await syncAllFromCloud(true); } catch(_){}
    return find() || null;
  }
  if (typeof window !== 'undefined') window.qaEnsureQuote = qaEnsureQuote;
  async function qaOpenFromNotif(id){
    if (!id) return;
    if (!(typeof DB !== 'undefined' && DB.quotes && DB.quotes.some(function(x){ return x.id == id; }))) {
      if (typeof showToast === 'function') showToast('Opening the quote…', 'info', 2500);
      var found = await qaEnsureQuote(id);
      if (!found) { if (typeof showToast === 'function') showToast('That quote isn\'t available on this device — it may have been deleted, or you may not have access to it.', 'error', 6000); return; }
    }
    if (typeof editQuote === 'function') {
      editQuote(id);
      // the bar is the first thing on the page — show the top of the page right away (a late scroll moved buttons
      // under the person's pointer and tucked the bar behind the fixed header — found in the r464 live check)
      try { window.scrollTo(0, 0); var c = document.getElementById('content'); if (c) c.scrollTop = 0; } catch(_){}
      qaRenderBar();
    }
  }
  // Hand-marking the quote Sent / Won is a way out too
  if (typeof document !== 'undefined') document.addEventListener('change', async function(e){
    var t = e.target; if (!t || t.id !== 'qq-status') return;
    var v = t.value; if (['sent','followup','approved'].indexOf(v) < 0) return;
    var q = _editorQuote(); if (!q || !qaBlocks(q)) return;
    var prev = (qaSaved(q) || {}).status || 'draft';
    t.value = (['sent','followup','approved'].indexOf(prev) >= 0) ? prev : 'draft';   // undo at once (other handlers save)
    // r498: the gate first learns what already went out; if it lets this through, put the choice back
    if (await qaGateOut(q, 'status') && !qaBlocks(_editorQuote() || q)) { t.value = v; t.dispatchEvent(new Event('change', { bubbles:true })); }
  }, true);

  // ── Settings → Quoting card: one row per registered company (r467) ──
  function qaLoadSettingsUI(){
    var host = document.getElementById('qa-co-rows'); if (!host) return;
    var cos = qaCoList();
    if (!cos.length) { host.innerHTML = '<div style="font-size:12px;color:#90a4ae">No companies are set up yet.</div>'; return; }
    host.innerHTML = cos.map(function(co){
      var c = qaCoCfg(co.code), k = _esc(co.code);
      return '<div class="qa-co-row" data-co="' + k + '" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:8px 0;border-top:1px solid #eef2f6">' +
        '<label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;cursor:pointer;min-width:200px"><input type="checkbox" id="s-qa-en-' + k + '"' + (c.enabled ? ' checked' : '') + ' style="width:auto"> ' + _esc(co.name) + ' — approval on</label>' +
        '<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer" title="On: any quote with a discount needs approval before it goes out, whatever its margin. People with Bypass Margin Floor (owners and managers) are not held."><input type="checkbox" id="s-qa-disc-' + k + '"' + (c.discount ? ' checked' : '') + ' style="width:auto"> Any discount needs approval</label>' +
        '<label style="font-size:12px;color:#546e7a">Backup approver gets it ' +
          '<select id="s-qa-mode-' + k + '" style="padding:4px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:13px">' +
            '<option value="out"' + (c.backupMode === 'both' ? '' : ' selected') + '>only when the approver is out</option>' +
            '<option value="both"' + (c.backupMode === 'both' ? ' selected' : '') + '>at the same time as the approver</option>' +
          '</select></label></div>';
    }).join('');
  }
  function saveQuoteApprovalSettings(){
    var s = _db().settings; if (!s) return;
    var prev = s.quoteApproval || {}, companies = {};
    // keep companies this screen didn't show (none expected) and fill the shown ones from the screen
    if (prev.companies && typeof prev.companies === 'object') Object.keys(prev.companies).forEach(function(k){ companies[k] = prev.companies[k]; });
    qaCoList().forEach(function(co){
      var en = document.getElementById('s-qa-en-' + co.code), md = document.getElementById('s-qa-mode-' + co.code), dc = document.getElementById('s-qa-disc-' + co.code);
      if (!en && !md) return;
      companies[co.code] = Object.assign({}, companies[co.code] || {}, { enabled: !!(en && en.checked), backupMode: (md && md.value === 'both') ? 'both' : 'out', discount: !!(dc && dc.checked) });   // r641
    });
    var next = { companies: companies, people: prev.people || {} };
    s.quoteApproval = next;   // the old top-level enabled / backupMode are dropped — companies is the one place now
    if (typeof saveDB === 'function') saveDB();
    if (typeof _pushSettingsToSupabase === 'function') _pushSettingsToSupabase();
    _toast('Quote approval saved', 'success');
  }
  // ── ⚙ Access: the person's own approval rule ──
  // r526 (Joe 12/17): only people who may approve quotes (quote.approve + quote.view — the database's list_quote_approvers)
  // can be picked. A saved approver / backup who no longer qualifies is shown flagged so the owner picks someone else.
  function qaAccessSectionHTML(uid, people, approvers){
    if (Array.isArray(approvers)) {
      var _ok = {}; approvers.forEach(function(a){ if (a && a.id) _ok[a.id] = 1; });
      people = (people || []).filter(function(x){ return _ok[x.id]; });
      approvers.forEach(function(a){ if (a && a.id && !people.some(function(x){ return x.id === a.id; })) people.push(a); });
    }
    var p = qaPersonCfg(uid), cos = qaCoList();
    var _bad = function(id){ return id && Array.isArray(approvers) && !approvers.some(function(a){ return a && a.id === id; }); };
    var _badNote = (_bad(p.approver) || _bad(p.backup))
      ? '<div id="qa-bad-pick" style="font-size:12px;color:#c62828;font-weight:700;margin:6px 0">⚠ ' + _esc([_bad(p.approver) ? 'The approver' : '', _bad(p.backup) ? 'the backup' : ''].filter(Boolean).join(' and ').replace(/^t/, 'T')) + ' can\'t approve quotes (needs the Approve Others\' Quotes permission), so requests skip them. Pick someone else.</div>' : '';
    var onCos = cos.filter(function(co){ return qaCoCfg(co.code).enabled; }).map(function(co){ return co.name; });
    var on = onCos.length > 0;
    var opts = function(sel){ return '<option value="">— none —</option>' + (people || []).filter(function(x){ return x.id !== uid; }).map(function(x){ return '<option value="' + _esc(x.id) + '"' + (x.id === sel ? ' selected' : '') + '>' + _esc(x.full_name || x.email || x.id) + '</option>'; }).join('') +
      (_bad(sel) ? '<option value="' + _esc(sel) + '" selected>' + _esc(_pname(sel) || 'Someone') + ' — can\'t approve quotes</option>' : ''); };
    return '<div id="qa-access" style="margin:12px 0 4px;padding:10px 12px;border:1px solid #e0e7ef;border-radius:8px;background:#f8fbff">' +
      '<div style="font-size:11px;font-weight:800;color:#1565c0;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px">Quote approval</div>' +
      (on ? '<div style="font-size:12px;color:#2e7d32;margin-bottom:6px">Approval is on for: ' + _esc(onCos.join(', ')) + '. These choices apply to this person\'s quotes in those companies.</div>'
          : '<div style="font-size:12px;color:#e65100;margin-bottom:6px">Quote approval is switched off for every company (Settings → Quoting). These choices take effect where it is on.</div>') +
      '<div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:8px">' +
        '<label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer"><input type="checkbox" id="qa-every"' + (p.every ? ' checked' : '') + ' style="width:auto"> Every quote needs approval</label>' +
        '<label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer"><input type="checkbox" id="qa-floor"' + (p.belowFloor ? ' checked' : '') + ' style="width:auto"> Below margin floor needs approval</label>' +
      '</div>' +
      _badNote +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
        '<label style="font-size:12px;color:#546e7a;flex:1;min-width:180px">Approver<select id="qa-approver" style="display:block;width:100%;margin-top:2px;padding:4px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px">' + opts(p.approver) + '</select></label>' +
        '<label style="font-size:12px;color:#546e7a;flex:1;min-width:180px">Backup approver<select id="qa-backup" style="display:block;width:100%;margin-top:2px;padding:4px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px">' + opts(p.backup) + '</select></label>' +
      '</div>' +
      '<div style="font-size:11px;color:#78909c;margin-top:6px">Owners can always approve. Only people with Approve Others\' Quotes (owners and managers unless changed in Permissions) are listed. When the backup gets it (only when the approver is out, or at the same time) is set per company in Settings → Quoting.</div>' +
    '</div>';
  }
  // returns true when it changed something (and pushed it)
  function qaAccessSave(uid){
    var box = document.getElementById('qa-access'); if (!box) return false;
    var s = _db().settings; if (!s) return false;
    var every = !!(document.getElementById('qa-every') || {}).checked, floor = !!(document.getElementById('qa-floor') || {}).checked;
    var appr = (document.getElementById('qa-approver') || {}).value || '', bk = (document.getElementById('qa-backup') || {}).value || '';
    var cur = qaPersonCfg(uid);
    if (!!cur.every === every && !!cur.belowFloor === floor && (cur.approver || '') === appr && (cur.backup || '') === bk &&
        (!appr || cur.approverName) && (!bk || cur.backupName)) return false;   // (an older save without names gets them now)
    if ((every || floor) && !appr && !bk) { _toast('Pick an approver (or a backup) for this person, or untick the approval boxes', 'error', 6000); return null; }
    if (appr && bk && appr === bk) { _toast('The approver and the backup must be different people', 'error', 5000); return null; }
    var _isBad = function(id){ var el = document.getElementById(id); var o = el && el.options[el.selectedIndex]; return !!(o && o.value && /can't approve quotes$/.test(o.text)); };   // r526
    if (_isBad('qa-approver') || _isBad('qa-backup')) { _toast('Pick an approver and backup who can approve quotes (owners and managers)', 'error', 6000); return null; }
    var cfg = Object.assign({}, s.quoteApproval || {});
    cfg.people = Object.assign({}, cfg.people || {});
    if (!every && !floor && !appr && !bk) delete cfg.people[uid];
    else {
      var _sel = function(id){ var el = document.getElementById(id); return (el && el.selectedIndex > 0) ? el.options[el.selectedIndex].text : ''; };
      cfg.people[uid] = { every: every, belowFloor: floor, approver: appr || null, backup: bk || null, approverName: appr ? _sel('qa-approver') : '', backupName: bk ? _sel('qa-backup') : '' };
    }
    s.quoteApproval = cfg;
    if (typeof saveDB === 'function') saveDB();
    if (typeof _pushSettingsToSupabase === 'function') _pushSettingsToSupabase();
    return true;
  }

  // ── r469 "Waiting on me" dashboard card: quotes waiting for MY approval, and my quotes sent back / approved-not-sent ──
  function qaWaitingItems(){
    var me = _me().id; if (!me) return { approve:[], returned:[], ready:[] };
    var out = { approve:[], returned:[], ready:[] };
    (_db().quotes || []).forEach(function(q){
      if (!q || !q.id || q.deleted) return;
      var ia = q.ia || {}, st = String(q.status || 'draft').toLowerCase();
      if (ia.state === 'pending' && (ia.approver === me || ia.backup === me)) out.approve.push({ q:q, backup: ia.approver !== me });
      else if (qaRep(q) === me && ia.state === 'returned') out.returned.push({ q:q });
      else if (qaRep(q) === me && ia.state === 'approved' && !qaPriceChanged(q) && (st === 'draft' || st === 'review') && qaRequired(q)) out.ready.push({ q:q });
    });
    return out;
  }
  function qaRenderWaitingOnMe(){
    if (typeof attnRender === 'function') return attnRender();   // r499: the card is now the whole "Needs your attention" list (js/attention.js)
    var el = document.getElementById('dash-waiting-on-me'); if (!el) return;
    var it = qaWaitingItems(), total = it.approve.length + it.returned.length + it.ready.length;
    if (!total) { el.style.display = 'none'; el.innerHTML = ''; return; }
    var row = function(x, btn, tone){
      var q = x.q, ia = q.ia || {};
      var sub = tone === 'approve' ? ('asked by ' + (ia.requestedName || 'the rep') + (ia.requestedAt ? ' · ' + _when(ia.requestedAt) : '') + (x.backup ? ' · you are the backup' : '') + (ia.note ? ' — “' + ia.note + '”' : ''))
              : tone === 'returned' ? ('sent back by ' + (ia.decidedName || 'the approver') + (ia.note ? ' — “' + ia.note + '”' : ''))
              : ('approved by ' + (ia.decidedName || 'the approver') + ' — ready to send');
      return '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:9px 0;border-bottom:1px solid #e8eef5">' +
        '<div style="min-width:0;flex:1 1 200px"><b style="color:#1565c0">' + _esc(q.num || '') + '</b> <span style="color:#b0bec5">·</span> ' + _esc(q.cn || '') +
          '<div style="font-size:11.5px;color:#546e7a">' + _esc(sub) + '</div></div>' +
        '<div style="font-weight:700;white-space:nowrap">' + _esc(_fmt(qaTotal(q))) + '</div>' +
        '<button class="btn btn-primary btn-sm" data-wom-open="' + _esc(q.id) + '">' + btn + '</button></div>';
    };
    var h = '<div class="dash-card" style="border:1px solid #bbdefb;background:#f7fbff"><div class="dash-card-head"><div class="dash-card-title">⏳ Waiting on me ' +
      '<span style="display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:#1565c0;color:#fff;font-size:11px;margin-left:4px;vertical-align:middle">' + total + '</span></div></div>';
    if (it.approve.length) h += '<div style="font-size:12px;font-weight:700;color:#f57f17;margin:2px 0">Quotes waiting for your approval (' + it.approve.length + ')</div>' + it.approve.map(function(x){ return row(x, 'Review', 'approve'); }).join('');
    if (it.returned.length) h += '<div style="font-size:12px;font-weight:700;color:#c62828;margin:12px 0 2px">Sent back to you (' + it.returned.length + ')</div>' + it.returned.map(function(x){ return row(x, 'Fix', 'returned'); }).join('');
    if (it.ready.length) h += '<div style="font-size:12px;font-weight:700;color:#2e7d32;margin:12px 0 2px">Approved — ready to send (' + it.ready.length + ')</div>' + it.ready.map(function(x){ return row(x, 'Open', 'ready'); }).join('');
    el.style.display = ''; el.innerHTML = h + '</div>';
    el.querySelectorAll('[data-wom-open]').forEach(function(b){ b.addEventListener('click', function(){ qaOpenFromNotif(b.getAttribute('data-wom-open')); }); });
  }

  var api = { qaTotal:qaTotal, qaFmt:_fmt, qaCfg:qaCfg, qaWaitingItems:qaWaitingItems, qaRenderWaitingOnMe:qaRenderWaitingOnMe, qaPersonCfg:qaPersonCfg, qaCo:qaCo, qaCoCfg:qaCoCfg, qaCoList:qaCoList, qaRequired:qaRequired, qaBlocks:qaBlocks, qaWentOutUnchanged:qaWentOutUnchanged, qaPrepare:qaPrepare, qaPriceChanged:qaPriceChanged, qaGateOut:qaGateOut,
              qaRenderBar:qaRenderBar, qaRequest:qaRequest, qaDecide:qaDecide, qaFromRow:qaFromRow, qaOpenFromNotif:qaOpenFromNotif,
              qaLoadSettingsUI:qaLoadSettingsUI, saveQuoteApprovalSettings:saveQuoteApprovalSettings, qaAccessSectionHTML:qaAccessSectionHTML,
              qaAccessSave:qaAccessSave, qaCanDecideLocal:qaCanDecideLocal, qaFloorState:qaFloorState, qaFloorNote:qaFloorNote, qaApprovedNow:qaApprovedNow, qaAfterSave:qaAfterSave, qaDiscountRuleOn:qaDiscountRuleOn, qaDiscountRequired:qaDiscountRequired };
  if (typeof window !== 'undefined') Object.keys(api).forEach(function(k){ window[k] = api[k]; });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
