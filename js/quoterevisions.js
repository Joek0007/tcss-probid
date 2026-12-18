// r466 (Joe 12/12) — quote revisions.
// A revision is frozen only when the quote LEAVES ProBid (emailed, printed / saved as PDF for the customer, approval link
// handed out), and only when the customer proposal changed since the last frozen one (same proposal again = same
// revision; the send is added to its log). Numbers: Rev 1, Rev 2… per quote, with the date. Stored append-only in
// quote_revisions by the database function quote_freeze_revision; emailed PDFs in the private 'quote-revisions' bucket.
// r467: approval + customer signature are recorded on the revision; 'marked' = marked Sent by hand.
// The proposal prints "Revision: Rev N — Month D, YYYY" and the file is named "… Proposal-Q-#### Rev N YYYY-MM-DD-Customer".
(function(){
  'use strict';
  var _cache = {};      // quote id → [revisions, newest first] (no proposal_html)
  var _loaded = {};     // quote id → true once loaded
  function _db(){ return (typeof DB !== 'undefined' && DB) ? DB : {}; }
  function _qid(q){
    if (!q) return null;
    if (q.id) return q.id;
    var L = _db().quotes || []; var s = q.num && L.find(function(x){ return x.num === q.num; });
    return s ? s.id : null;
  }
  // stable fingerprint of what the customer receives (the rev label and the draft stamp left out)
  var _qrHashing = 0;   // r523: belt and braces — a fingerprint never starts another fingerprint
  function qrHash(q){
    if (_qrHashing) return '';
    _qrHashing++;
    try {
      var html = buildPrintHTML(Object.assign({}, q, { _noRev: true }), 'client');
      html = html.replace(/<div class="qa-wm"[^>]*>[^<]*<\/div>/g, '');
      var h = 5381; for (var i = 0; i < html.length; i++) { h = ((h << 5) + h + html.charCodeAt(i)) | 0; }
      return 'h' + (h >>> 0).toString(36) + '-' + html.length;
    } catch(e){ return ''; } finally { _qrHashing--; }
  }
  async function qrLoad(q, force){
    var id = _qid(q); if (!id || typeof _sb === 'undefined' || !_sb) return [];
    if (_loaded[id] && !force) return _cache[id] || [];
    try {
      var r = await _sb.from('quote_revisions').select('id,rev,created_at,created_name,how,sent_to,total,content_hash,pdf_path,sends,approved_name,approved_at,approved_total,signed_at,signed_name').eq('quote_id', id).order('rev', { ascending: false });
      if (r && !r.error) { _cache[id] = r.data || []; _loaded[id] = true; }
    } catch(e){ console.warn('[rev] load', e); }
    return _cache[id] || [];
  }
  // The revision this quote IS right now: the last frozen one if nothing changed, else the next number (not yet frozen)
  function qrCurrent(q){
    var id = _qid(q); if (!id || !_loaded[id]) return null;
    var list = _cache[id] || [], last = list[0] || null, h = qrHash(q);
    if (last && h && last.content_hash === h) return { rev: last.rev, at: last.created_at, frozen: true, last: last };
    return { rev: last ? last.rev + 1 : 1, at: new Date().toISOString(), frozen: false, last: last };
  }
  function _long(t){ try { return new Date(t).toLocaleDateString('en-US', { month:'long', day:'numeric', year:'numeric' }); } catch(e){ return ''; } }
  function _iso(t){ var d = new Date(t); if (isNaN(d)) return ''; var m = d.getMonth()+1, dd = d.getDate(); return d.getFullYear() + '-' + (m<10?'0':'') + m + '-' + (dd<10?'0':'') + dd; }
  // line on the proposal (only once the quote's revisions are known; never inside the fingerprint)
  function qrLabel(q){
    if (!q || q._noRev) return '';
    var c = qrCurrent(q); if (!c) return '';
    return '<div>Revision: Rev ' + c.rev + ' — ' + _long(c.at) + '</div>';
  }
  // r479: the parts of the proposal file name — revision number + its date as YYYY.MM.DD (the frozen revision's own date,
  // or today for the revision about to go out). null while this quote's revisions aren't known yet.
  function qrFileParts(q){
    if (!q || q._noRev) return null;
    var c = qrCurrent(q); if (!c) return null;
    return { rev: c.rev, date: _iso(c.at).replace(/-/g, '.') };
  }
  function qrFileSuffix(q){
    if (!q || q._noRev) return '';
    var c = qrCurrent(q); if (!c) return '';
    return ' Rev ' + c.rev + ' ' + _iso(c.at);
  }
  function _snap(q){
    return { num:q.num||'', customer:q.cn||'', job:q.jn||'', total:q.total!=null?q.total:null, subtotal:q.sellBeforeTax!=null?q.sellBeforeTax:null,
             tax:q.taxAmount!=null?q.taxAmount:null, rep:q.rep||'', brand:q.brand||'', items:(q.items||[]).map(function(it){ return { desc:it.desc, qty:it.qty, unit:it.unit, mc:it.mc, lh:it.lh, isComment:!!it.isComment }; }) };
  }
  // Freeze (or log another send of) the current revision. Never throws — the customer already has it.
  async function qrFreeze(q, how, sentTo, pdfBlob){
    var id = _qid(q); if (!id || typeof _sb === 'undefined' || !_sb) return null;
    try {
      // r467: the database copies what the approval page shows from the SAVED quote row — make sure the save landed first
      var _sv = (_db().quotes || []).find(function(x){ return x.id === id; });
      if (_sv && typeof _pushQuoteToCloud === 'function') { try { await _pushQuoteToCloud(_sv); } catch(_){} }
      await qrLoad(q);
      var cur = qrCurrent(q) || { rev: 1 };
      var path = null;
      if (pdfBlob) {
        try {
          path = id + '/rev' + cur.rev + '-' + Date.now() + '.pdf';
          var up = await _sb.storage.from('quote-revisions').upload(path, pdfBlob, { contentType:'application/pdf', upsert:false });
          if (up && up.error) { console.warn('[rev] pdf upload', up.error.message); path = null; }
        } catch(e){ path = null; }
      }
      var html = buildPrintHTML(q, 'client');
      var r = await _sb.rpc('quote_freeze_revision', { p_quote: id, p_how: how, p_sent_to: sentTo || '', p_hash: qrHash(q), p_html: html, p_snapshot: _snap(q), p_pdf_path: path });
      if (r && r.error) { console.warn('[rev] freeze', r.error.message); if (typeof showToast === 'function') showToast('The revision record was not saved: ' + r.error.message, 'error', 6000); return null; }
      await qrLoad(q, true);
      qrRenderChip();
      return r.data;
    } catch(e){ console.warn('[rev] freeze', e); return null; }
  }
  // ── editor chip + list ──
  function _editorQuote(){
    try {
      var id = (typeof _qqCurrentId === 'function') ? _qqCurrentId() : null; if (!id) return null;
      var f = (typeof getQData === 'function') ? getQData() : null; if (!f) return null;
      var s = (_db().quotes || []).find(function(x){ return x.id === id; }); if (s) { f.id = s.id; f.num = s.num; }
      return f;
    } catch(e){ return null; }
  }
  var _chipT = null, _chipRetry = { id:null, n:0 };
  function qrRenderChipSoon(){ clearTimeout(_chipT); _chipT = setTimeout(qrRenderChip, 1200); }
  async function qrRenderChip(){
    var host = document.getElementById('qq-rev-chip'); if (!host) return;
    var q = _editorQuote();
    if (!q || !q.id) { host.innerHTML = ''; return; }
    await qrLoad(q);
    var c = qrCurrent(q), list = _cache[q.id] || [];
    // r539: right after the app starts, the first quote opened often isn't loaded yet when this runs — the chip
    // (and the job line) stayed blank until the quote was opened a second time. Try again shortly, same quote only.
    if (!c) { host.innerHTML = '';
      if (_chipRetry.id !== q.id) _chipRetry = { id: q.id, n: 0 };
      if (_chipRetry.n++ < 5) { clearTimeout(_chipT); _chipT = setTimeout(function(){ var e = _editorQuote(); if (e && e.id === _chipRetry.id) qrRenderChip(); }, 2000); }
      return; }
    var txt, cls;
    if (!list.length) { txt = 'Rev 1 · not sent yet'; cls = '#90a4ae'; }
    else if (c.frozen && c.last && c.last.signed_at) { txt = 'Rev ' + c.rev + ' · signed ' + new Date(c.last.signed_at).toLocaleDateString('en-US', { month:'short', day:'numeric' }) + (c.last.signed_name ? ' by ' + c.last.signed_name : ''); cls = '#1b5e20'; }
    else if (c.frozen) { txt = 'Rev ' + c.rev + ' · went out ' + new Date(c.at).toLocaleDateString('en-US', { month:'short', day:'numeric' }); cls = '#2e7d32'; }
    else if (list[0] && list[0].signed_at) { txt = 'Rev ' + c.rev + ' · draft — customer signed Rev ' + list[0].rev; cls = '#c62828'; }
    else { txt = 'Rev ' + c.rev + ' · draft (changed since Rev ' + (c.rev - 1) + ')'; cls = '#e65100'; }
    host.innerHTML = '<span style="font-size:12px;font-weight:800;color:' + cls + ';border:1px solid ' + cls + ';border-radius:12px;padding:2px 9px;background:#fff">' + txt + '</span>' +
      (list.length ? ' <button type="button" class="btn btn-ghost btn-sm" data-action="qrOpenList" style="padding:2px 8px;font-size:12px">🕘 Revisions (' + list.length + ')</button>' : '') +
      '<div id="qq-job-line" style="margin-top:4px;font-size:12px;font-weight:700;color:#37474f"></div>';
    qrRenderJobLine(q.id);
  }
  // r539 (Story 6): the person who sold the quote sees the job it became — number, status, date —
  // without being given the work order itself. Server: quote_job_status() returns rows only for
  // quotes this person can already read (RLS). Offline or no job → the line stays empty.
  async function qrRenderJobLine(qid){
    try {
      if (typeof _sb === 'undefined' || !_sb || !/^[0-9a-f-]{36}$/i.test(String(qid||''))) return;
      var r = await _sb.rpc('quote_job_status', { p_quote_ids: [qid] });
      var el = document.getElementById('qq-job-line'); if (!el || r.error || !r.data || !r.data.length) return;
      el.innerHTML = r.data.map(function(j){
        var d = j.date_closed || j.scheduled_date || '';
        var ds = d ? new Date(String(d).slice(0,10) + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' }) : '';
        return '🛠 Job ' + _esc(j.wo_number || '') + ' · ' + _esc(j.status || '') + (ds ? ' · ' + (j.date_closed ? 'closed ' : 'scheduled ') + ds : '');
      }).join('<br>');
    } catch(e){}
  }
  function _esc(s){ return (typeof escHtml === 'function') ? escHtml(String(s == null ? '' : s)) : String(s == null ? '' : s); }
  function _fmt(n){ return (typeof fmt === 'function') ? fmt(Number(n)||0) : '$' + (Number(n)||0).toFixed(2); }
  async function qrOpenList(qidArg){
    var q = qidArg ? { id: qidArg } : _editorQuote(); if (!q || !q.id) return;
    var list = await qrLoad(q, true);
    var howWord = function(h){ return h === 'email' ? 'Emailed' : h === 'print' ? 'Printed / PDF' : h === 'link' ? 'Approval link' : h === 'marked' ? 'Marked Sent' : h; };
    var _when = function(t){ try { return new Date(t).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }); } catch(e){ return ''; } };
    var rows = list.map(function(r){
      var sends = (r.sends || []).map(function(s){ return '<div style="font-size:12px;color:#607d8b">' + _esc(howWord(s.how)) + (s.to ? ' to ' + _esc(s.to) : '') + ' · ' + _esc(new Date(s.at).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' })) + (s.by ? ' · ' + _esc(s.by) : '') + '</div>'; }).join('');
      return '<div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid #eceff1">' +
        '<div><div style="font-weight:800;color:#0d1b2a">Rev ' + r.rev + ' — ' + _esc(_long(r.created_at)) + ' · ' + _esc(_fmt(r.total)) + '</div>' +
          (r.approved_name ? '<div style="font-size:12px;color:#2e7d32;font-weight:700">✅ Approved by ' + _esc(r.approved_name) + (r.approved_at ? ' · ' + _esc(_when(r.approved_at)) : '') + (r.approved_total != null ? ' at ' + _esc(_fmt(r.approved_total)) : '') + '</div>' : '') +
          (r.signed_at ? '<div style="font-size:12px;color:#1b5e20;font-weight:800">✍️ Customer signed' + (r.signed_name ? ' — ' + _esc(r.signed_name) : '') + ' · ' + _esc(_when(r.signed_at)) + '</div>' : '') +
          sends + '</div>' +
        '<div style="display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap">' +
          '<button class="btn btn-outline btn-sm" data-action="qrOpenRev" data-id="' + _esc(r.id) + '">Open</button>' +
          (r.pdf_path ? '<button class="btn btn-outline btn-sm" data-action="qrOpenPdf" data-id="' + _esc(r.id) + '">PDF</button>' : '') +
        '</div></div>';
    }).join('') || '<div style="color:#90a4ae;padding:12px 0">No revisions yet — one is saved the first time this quote goes out.</div>';
    var o = document.getElementById('qr-overlay'); if (!o) { o = document.createElement('div'); o.id = 'qr-overlay'; document.body.appendChild(o); }
    o.style.cssText = 'position:fixed;inset:0;z-index:2000000;background:rgba(13,27,42,.5);display:flex;align-items:center;justify-content:center;padding:20px';
    o.innerHTML = '<div style="background:#fff;border-radius:12px;max-width:620px;width:100%;max-height:84vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
      '<div style="padding:14px 18px;border-bottom:1px solid #eceff1;display:flex;justify-content:space-between;align-items:center"><div style="font-size:16px;font-weight:800">🕘 Revisions — ' + _esc((list[0] && '') || ((_db().quotes||[]).find(function(x){ return x.id === q.id; }) || {}).num || '') + '</div><button class="btn btn-ghost btn-sm" data-action="qrCloseList">✕</button></div>' +
      '<div style="padding:4px 18px 14px;overflow:auto">' + rows + '<div style="font-size:11px;color:#90a4ae;margin-top:8px">Each revision is the proposal exactly as it went out. Revisions can\'t be changed or deleted.</div></div></div>';
    o.onclick = function(e){ if (e.target === o) qrCloseList(); };
  }
  function qrCloseList(){ var o = document.getElementById('qr-overlay'); if (o && o.parentNode) o.parentNode.removeChild(o); }
  async function qrOpenRev(revId){
    var w = window.open('', '_blank');   // open in the click (pop-up blockers)
    try {
      var r = await _sb.from('quote_revisions').select('rev,created_at,proposal_html').eq('id', revId).maybeSingle();
      if (!r || r.error || !r.data) { if (w) w.close(); if (typeof showToast === 'function') showToast('Could not open that revision', 'error'); return; }
      if (w) { w.document.open(); w.document.write(r.data.proposal_html || '<p>No copy stored.</p>'); w.document.close(); }
    } catch(e){ if (w) w.close(); }
  }
  async function qrOpenPdf(revId){
    var w = window.open('', '_blank');
    try {
      var all = []; Object.keys(_cache).forEach(function(k){ all = all.concat(_cache[k] || []); });
      var r = all.find(function(x){ return x.id === revId; });
      if (!r || !r.pdf_path) { if (w) w.close(); return; }
      var s = await _sb.storage.from('quote-revisions').createSignedUrl(r.pdf_path, 600);
      if (s && !s.error && s.data && s.data.signedUrl) { if (w) w.location = s.data.signedUrl; }
      else { if (w) w.close(); if (typeof showToast === 'function') showToast('Could not open the PDF', 'error'); }
    } catch(e){ if (w) w.close(); }
  }
  var api = { qrHash:qrHash, qrLoad:qrLoad, qrCurrent:qrCurrent, qrLabel:qrLabel, qrFileSuffix:qrFileSuffix, qrFileParts:qrFileParts, qrFreeze:qrFreeze,
              qrRenderChip:qrRenderChip, qrRenderChipSoon:qrRenderChipSoon, qrOpenList:qrOpenList, qrCloseList:qrCloseList, qrOpenRev:qrOpenRev, qrOpenPdf:qrOpenPdf,
              _qrTest: { cache:_cache, loaded:_loaded, iso:_iso } };
  if (typeof window !== 'undefined') Object.keys(api).forEach(function(k){ window[k] = api[k]; });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
