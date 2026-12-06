// r404 — Ctrl+S (⌘+S on a Mac) saves wherever there is a Save button (Joe 2026-12-06 2:33 PM: "allow the Ctrl-S keyboard
// r405: windows drawn as their own full-screen layer (not .modal-overlay) now count as the front window — found in the r404 live check.
// shortcut to be usable anywhere there is a save button for robust power users" — 2:56 PM "yes" to the plan).
// Plan: claude/MAP-ctrl-s-save-shortcut-everywhere-2026-12-06.md · Addendum 3 rule 83.
//
// ONE rule, in ONE place:
//   • Ctrl/⌘+S (no Shift/Alt) always stops the browser's own "Save page as…" box while ProBid is open; a held key saves once.
//   • An in-app question is showing (Confirm / Prompt / Unsaved-changes — every one uses [data-ac] buttons), the PIN lock is
//     up, or nobody is signed in → nothing happens.
//   • Otherwise it presses the MAIN save of the window in front: the top-most open pop-up (.modal-overlay, or a panel marked
//     [data-save-scope] that is .open — the settings drawer), else the open page. If the cursor is inside a part of that
//     window that has its own main save (e.g. the new-customer panel on the quote page), that one wins.
//   • "Main save" is marked by hand with data-save-main — never guessed. Send / email / invite / print / "and another" /
//     "as new" / "as template" / "company default" / "& leave" / submit / record-payment buttons are NEVER marked.
//   • It CLICKS that button, so exactly the same code, permission checks, validation and messages run as with the mouse.
//     A hidden or disabled button doesn't count → "Nothing to save on this screen".
//   • Focus leaves the box first so the browser's change event fires before the save (r402 lesson), then comes back if the
//     box is still on screen.
// New windows join by adding data-save-main to their main save button (test-checked).

function _ksVisible(el){
  if (!el || el.disabled) return false;
  if (!el.getClientRects || !el.getClientRects().length) return false;
  var cs = window.getComputedStyle ? getComputedStyle(el) : null;
  return !cs || (cs.visibility !== 'hidden' && cs.display !== 'none');
}
function _ksScopeOpen(el){
  if (el.hasAttribute && el.hasAttribute('data-save-scope')) return el.classList.contains('open');
  return _ksVisible(el);
}
function _ksBlocked(){
  var lock = document.getElementById('applock-overlay');
  if (lock && _ksVisible(lock)) return true;
  if (typeof _currentUser !== 'undefined' && !_currentUser) return true;
  return Array.prototype.some.call(document.querySelectorAll('[data-ac]'), _ksVisible);
}
function _ksZ(el){ var z = parseInt((window.getComputedStyle ? getComputedStyle(el).zIndex : el.style.zIndex), 10); return isNaN(z) ? 0 : z; }
// A window drawn as its own full-screen layer (position:fixed covering the screen) — Review & Send, the invoice email window,
// per diem, user access, notification-rule builder, recurring billing windows … — not every window uses .modal-overlay
// (found in the r404 live check: Ctrl+S in Review & Send pressed the Settings page's Save behind it). Hidden subtrees
// (closed windows, inactive pages) are skipped whole, so the walk stays fast.
function _ksCoverLayers(){
  var out = [], W = window.innerWidth || 0, H = window.innerHeight || 0;
  if (!document.createTreeWalker || !document.body || !W || !H) return out;
  var tw = document.createTreeWalker(document.body, 1, { acceptNode: function(el){
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return 2;   // FILTER_REJECT: skip it and everything inside
    if (cs.position === 'fixed') { var r = el.getBoundingClientRect(); if (r.width >= W * 0.9 && r.height >= H * 0.9) return 1; }
    return 3;   // FILTER_SKIP: look inside
  } });
  while (tw.nextNode()) out.push(tw.currentNode);
  return out;
}
function _ksFrontScope(){
  var open = Array.prototype.filter.call(document.querySelectorAll('.modal-overlay, [data-save-scope]'), _ksScopeOpen);
  _ksCoverLayers().forEach(function(el){ if (open.indexOf(el) < 0) open.push(el); });
  if (open.length){
    open.sort(function(a, b){
      var d = _ksZ(a) - _ksZ(b); if (d) return d;
      return (a.compareDocumentPosition(b) & 4) ? -1 : 1;   // same layer: the one later in the page is on top
    });
    return open[open.length - 1];
  }
  return document.querySelector('.page.active');
}
function _ksMains(root){ return Array.prototype.filter.call(root.querySelectorAll('[data-save-main]'), _ksVisible); }
function _ksMainSave(scope){
  if (!scope) return null;
  var a = document.activeElement;
  if (a && a !== scope && scope.contains(a)) {
    for (var n = a.parentNode; n && n !== scope.parentNode; n = n.parentNode) {
      if (n.querySelectorAll) { var m = _ksMains(n); if (m.length) return m[0]; }
      if (n === scope) break;
    }
  }
  var all = _ksMains(scope);
  return all.length ? all[0] : null;
}
function _ksIsSaveKey(e){
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return false;
  return String(e.key || '').toLowerCase() === 's' || e.code === 'KeyS';
}
function _ksOnKey(e){
  if (!_ksIsSaveKey(e)) return;
  e.preventDefault();
  if (e.repeat) return;
  if (_ksBlocked()) return;
  var btn = _ksMainSave(_ksFrontScope());
  if (!btn) { if (typeof showToast === 'function') showToast('Nothing to save on this screen', 'info'); return; }
  var a = document.activeElement;
  if (a && a !== document.body && a.blur) a.blur();
  btn.click();
  setTimeout(function(){ if (a && a.isConnected && a.focus && _ksVisible(a) && a !== btn) { try { a.focus({ preventScroll: true }); } catch(_){} } }, 0);
}
function _ksHint(){ return /Mac|iPhone|iPad/.test((navigator.platform || '') + ' ' + (navigator.userAgent || '')) ? '⌘+S' : 'Ctrl+S'; }
function _ksTitle(e){
  var b = e.target && e.target.closest ? e.target.closest('[data-save-main]') : null;
  if (b && !b.title) b.title = 'Save (' + _ksHint() + ')';
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('keydown', _ksOnKey, true);
  document.addEventListener('mouseover', _ksTitle, true);
}
if (typeof module !== 'undefined' && module.exports) module.exports = { _ksIsSaveKey: _ksIsSaveKey, _ksOnKey: _ksOnKey, _ksFrontScope: _ksFrontScope, _ksMainSave: _ksMainSave, _ksBlocked: _ksBlocked };
