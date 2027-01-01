// ============================================================
// r719 (2026-12-31) — RECORD MERGE: a save sends only the boxes this person changed.
// Rule (standards): a shared record is never saved as a whole-row overwrite. Each save compares three copies:
//   base   = the server copy this device last saw (before the person started changing things)
//   mine   = what this person is saving now
//   server = what the server holds right now (someone else may have saved since)
// Only mine-changed boxes are sent. A box only the other person changed is left as theirs. A box both changed to
// different values is a conflict: the person picks Keep mine / Use theirs (or, for a background save, nothing is sent).
// Generic: any table can use it (quotes first). No tenant-specific values in here.
// ============================================================
var RM = (function(){
  var _base = {};     // table -> id -> flat copy
  var _pinned = {};   // table -> id -> true  (the record open in an editor keeps the base it opened with)

  // Values compare by meaning, not by spelling: '' / null / undefined are all empty; numbers to 4 decimals;
  // objects by their sorted JSON. So the same value coming back from the server never looks "changed".
  function norm(v){
    if (v === undefined || v === null || v === '') return '';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v * 10000) / 10000) : '';
    if (typeof v === 'string') {
      if (/^-?\d+(\.\d+)?$/.test(v.trim())) return String(Math.round(parseFloat(v) * 10000) / 10000);
      return v;
    }
    if (Array.isArray(v)) return '[' + v.map(norm).join(',') + ']';
    if (typeof v === 'object') {
      var ks = Object.keys(v).filter(function(k){ return norm(v[k]) !== ''; }).sort();
      return '{' + ks.map(function(k){ return k + ':' + norm(v[k]); }).join(',') + '}';
    }
    return String(v);
  }
  function eq(a, b){ return norm(a) === norm(b); }

  function setBase(table, id, flat, force){
    if (id == null || !flat) return;
    id = String(id);
    _base[table] = _base[table] || {};
    if (!force && _pinned[table] && _pinned[table][id] && _base[table][id]) return;   // the open editor keeps its own base
    _base[table][id] = flat;
  }
  function getBase(table, id){ return (id != null && _base[table]) ? (_base[table][String(id)] || null) : null; }
  function pin(table, id){ _pinned[table] = {}; if (id != null) _pinned[table][String(id)] = true; }
  function unpin(table){ _pinned[table] = {}; }
  function isPinned(table, id){ return !!(id != null && _pinned[table] && _pinned[table][String(id)]); }

  // groups: { groupName: [keys...] } — keys that only make sense together (e.g. line items + the totals they produce).
  // A group is decided as one box. skip: keys never compared or sent.
  function diff(base, mine, server, opts){
    opts = opts || {};
    var groups = opts.groups || {}, skip = opts.skip || {};
    var noBase = !base;
    if (noBase) base = server || {};
    server = server || {};
    var inGroup = {};
    Object.keys(groups).forEach(function(g){ groups[g].forEach(function(k){ inGroup[k] = g; }); });
    var send = [], theirs = [], conflicts = [];
    Object.keys(mine).forEach(function(k){
      if (skip[k] || inGroup[k]) return;
      var mc = !eq(mine[k], base[k]), tc = !eq(server[k], base[k]);
      if (mc && !tc) send.push(k);
      else if (mc && tc) { if (!eq(mine[k], server[k])) conflicts.push({ key: k, mine: mine[k], theirs: server[k] }); }
      else if (!mc && tc) theirs.push(k);
    });
    Object.keys(groups).forEach(function(g){
      var ks = groups[g].filter(function(k){ return Object.prototype.hasOwnProperty.call(mine, k); });
      var mcG = ks.some(function(k){ return !eq(mine[k], base[k]); });
      var tcG = ks.some(function(k){ return !eq(server[k], base[k]); });
      var differs = ks.filter(function(k){ return !eq(mine[k], server[k]); });
      if (mcG && !tcG) differs.forEach(function(k){ send.push(k); });
      else if (mcG && tcG) { if (differs.length) conflicts.push({ key: g, group: true, keys: ks }); }
      else if (!mcG && tcG) ks.forEach(function(k){ if (!eq(server[k], base[k])) theirs.push(k); });
    });
    return { send: send, theirs: theirs, conflicts: conflicts, noBase: noBase };
  }

  function _esc(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function _show(v){
    if (v === undefined || v === null || v === '') return '(empty)';
    var s = (typeof v === 'object') ? JSON.stringify(v) : String(v);
    s = s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > 140 ? s.slice(0, 137) + '…' : (s || '(empty)');
  }

  // The conflict window. rows: [{ key, label, mine, theirs }] (mine/theirs already readable). Resolves to
  // { key: 'mine'|'theirs' } or null when the person cancels (nothing is saved).
  function ask(rows, who, what){
    return new Promise(function(resolve){
      var id = 'rm-conflict-modal';
      var prev = document.getElementById(id); if (prev) prev.remove();
      var name = who ? _esc(who) : 'Someone else';
      var body = rows.map(function(r, i){
        return '<div class="rm-row" style="border:1px solid rgba(148,163,184,.45);border-radius:8px;padding:10px 12px;margin-bottom:10px">' +
          '<div style="font-weight:700;margin-bottom:6px">' + _esc(r.label) + '</div>' +
          '<label style="display:flex;gap:8px;align-items:flex-start;justify-content:flex-start;text-align:left;margin-bottom:4px;cursor:pointer"><input type="radio" style="width:auto;flex:0 0 auto;margin-top:3px" name="rm-c-' + i + '" value="mine" checked> <span><b>Keep mine:</b> ' + _esc(_show(r.mine)) + '</span></label>' +
          '<label style="display:flex;gap:8px;align-items:flex-start;justify-content:flex-start;text-align:left;cursor:pointer"><input type="radio" style="width:auto;flex:0 0 auto;margin-top:3px" name="rm-c-' + i + '" value="theirs"> <span><b>Use ' + name + '\'s:</b> ' + _esc(_show(r.theirs)) + '</span></label>' +
          '</div>';
      }).join('');
      var html =
        '<div class="modal-overlay open" id="' + id + '" style="z-index:100001" data-no-backdrop-close="1">' +
          '<div class="modal-box" style="max-width:560px">' +
            '<div class="modal-head"><h3>Someone else changed this</h3><button class="btn-icon" data-ac="cancel" aria-label="Close">&#x2715;</button></div>' +
            '<div class="modal-body">' +
              '<div style="font-size:14px;line-height:1.5;margin-bottom:12px">' + name + ' saved ' + _esc(what || 'this record') + ' after you opened it and changed the same ' + (rows.length === 1 ? 'box' : 'boxes') + '. Pick which one to keep. Everything else you changed is saved either way, and their other changes stay.</div>' +
              '<div style="max-height:52vh;overflow:auto">' + body + '</div>' +
              '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px">' +
                '<button class="btn btn-outline" data-ac="cancel">Cancel (don\'t save)</button>' +
                '<button class="btn btn-primary" data-ac="ok">Save with these choices</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
      document.body.insertAdjacentHTML('beforeend', html);
      var el = document.getElementById(id);
      if (el && typeof _dialogOnTop === 'function') _dialogOnTop(el);
      var settled = false;
      function done(ok){
        if (settled) return; settled = true;
        document.removeEventListener('keydown', onKey, true);
        var out = null;
        if (ok && el) { out = {}; rows.forEach(function(r, i){ var c = el.querySelector('input[name="rm-c-' + i + '"]:checked'); out[r.key] = c ? c.value : 'mine'; }); }
        if (el) el.remove();
        resolve(out);
      }
      function onKey(e){ if (e.key === 'Escape') { e.stopPropagation(); done(false); } }
      if (!el) { resolve(null); return; }
      el.addEventListener('click', function(e){ var b = e.target.closest ? e.target.closest('[data-ac]') : null; if (b) done(b.getAttribute('data-ac') === 'ok'); });
      document.addEventListener('keydown', onKey, true);
    });
  }

  return { norm: norm, eq: eq, setBase: setBase, getBase: getBase, pin: pin, unpin: unpin, isPinned: isPinned, diff: diff, ask: ask };
})();
if (typeof window !== 'undefined') window.RM = RM;
