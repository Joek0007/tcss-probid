// ============================================================
// r573 — "You have unsaved changes" on every editor (Joe 2026-12-19: "either the software auto-saves, or if you make changes it
// should flag you … literally on every field"). MAP: claude/MAP-r573-unsaved-changes-guard-everywhere-2026-12-19.md
//
// ONE shared guard for every pop-up editor (.modal-overlay, static or built on the fly) that holds an editable field and a
// Save-type button — not a copy per editor. The work order and the quote editor keep their own guards (skip list).
//  • "Changed" = the editor's field values now differ from a snapshot taken at the person's FIRST touch (focus / click / key),
//    so data that loads after opening never counts, and values filled by a button or a paste do count.
//  • It asks only when the PERSON dismisses: ✕ / Cancel / Close, a click on the dark background, Escape, or a menu move to
//    another page. The app's own closes (after Save, Convert …) are never stopped, and any click on another button inside the
//    editor gives it 6 s of free passage so the follow-up close isn't blocked.
//  • After a success message while the editor stays open, the snapshot is retaken.
// ============================================================
(function(){
  var SKIP = { 'modal-work-order':1, 'modal-auth':1, 'modal-preview':1, 'modal-view-quote':1, 'modal-view-body':1,
               'modal-qq-nav-warn':1, 'modal-wo-nav-warn':1, 'modal-catalog-pick':1, 'app-confirm-modal':1, 'unsaved-guard-modal':1,
               'modal-customize-dash':1, 'modal-customize-menu':1, 'modal-work-note-history':1, 'modal-rc-detail':1 };
  var PASS_MS = 6000;
  var st = new WeakMap();            // overlay → { snap, passUntil }
  var bypass = false;

  function isOpen(el){
    if (!el || !el.isConnected) return false;
    if (el.classList.contains('open')) return true;
    var d = el.style && el.style.display; return d === 'flex' || d === 'block';
  }
  function overlayOf(node){
    var el = node && node.nodeType === 1 ? node : (node && node.parentElement);
    return el && el.closest ? el.closest('.modal-overlay') : null;
  }
  function fields(ov){
    return Array.prototype.filter.call(ov.querySelectorAll('input,select,textarea,[contenteditable="true"]'), function(f){
      if (f.type === 'file' || f.type === 'button' || f.type === 'submit') return false;
      if (f.closest('[data-unsaved-ignore]')) return false;
      return true;
    });
  }
  function hasSaveButton(ov){
    return Array.prototype.some.call(ov.querySelectorAll('button,.btn'), function(b){ return /save/i.test(b.textContent||''); });
  }
  function guarded(ov){
    if (!ov || !ov.id && !ov.className) return false;
    if (ov.id && SKIP[ov.id]) return false;
    if (ov.hasAttribute('data-unsaved-skip')) return false;
    return isOpen(ov) && fields(ov).length > 0 && hasSaveButton(ov);
  }
  function snapshot(ov){
    return fields(ov).map(function(f){
      if (f.isContentEditable) return 'ce:'+f.innerHTML;
      if (f.type === 'checkbox' || f.type === 'radio') return (f.id||f.name||'')+':'+(f.checked?'1':'0');
      if (f.tagName === 'SELECT' && f.multiple) return (f.id||f.name||'')+':'+Array.prototype.map.call(f.selectedOptions,function(o){return o.value;}).join(',');
      return (f.id||f.name||'')+':'+String(f.value);
    }).join('\u0001');
  }
  function stateOf(ov){ var s = st.get(ov); if (!s){ s = { snap:null, passUntil:0 }; st.set(ov, s); } return s; }
  function isDirty(ov){
    if (!guarded(ov)) return false;
    var s = st.get(ov); if (!s || s.snap == null) return false;      // never touched → nothing typed
    return snapshot(ov) !== s.snap;
  }
  window.unsavedIsDirty = isDirty;

  // first touch → snapshot (values loaded after opening never count)
  function touch(e){
    if (!e.isTrusted) return;
    var ov = overlayOf(e.target); if (!ov || !guarded(ov)) return;
    var s = stateOf(ov);
    if (s.snap == null || s.closedAt) { s.snap = snapshot(ov); s.closedAt = 0; }
  }
  document.addEventListener('focusin', touch, true);
  document.addEventListener('mousedown', touch, true);
  document.addEventListener('keydown', touch, true);

  // a fresh opening starts clean: watch class/style changes on overlays and forget the old snapshot when one closes
  try {
    new MutationObserver(function(list){
      list.forEach(function(m){
        var el = m.target;
        if (m.type === 'attributes' && el.classList && el.classList.contains('modal-overlay') && !isOpen(el)) { var s = st.get(el); if (s){ s.snap = null; s.passUntil = 0; } }
      });
    }).observe(document.documentElement, { subtree:true, attributes:true, attributeFilter:['class','style'] });
  } catch(e){}

  function isDismiss(btn, ov){
    if (!btn) return false;
    var t = String(btn.textContent||'').replace(/\s+/g,' ').trim();
    var oc = String(btn.getAttribute('onclick')||'');
    // r687: a bare ✕ closes the window only in the window's title bar or when its click closes something — a ✕ on a
    // row ("remove this item / system / area") is an edit, not a close (it asked "unsaved changes?" and confused people)
    if (/^(✕|×|✖|x)$/i.test(t)) return !!((btn.closest && btn.closest('.modal-head')) || /closeModal\(|getElementById\([^)]*\)\.remove\(\)|close/i.test(oc));
    if (/^(cancel|close|✕ cancel|× cancel)$/i.test(t)) return true;
    if (btn.classList.contains('btn-icon') && /closeModal\(|\.remove\(\)|close/i.test(oc) && !/save/i.test(oc)) return true;
    return false;
  }
  function saveButton(ov){
    var bs = Array.prototype.filter.call(ov.querySelectorAll('button,.btn'), function(b){ return /save/i.test(b.textContent||'') && !b.disabled && b.offsetParent !== null; });
    return bs.find(function(b){ return b.classList.contains('btn-primary'); }) || bs[0] || null;
  }

  // the question — Save / Leave without saving / Keep editing  → resolves 'save' | 'leave' | 'stay'
  function ask(){
    return new Promise(function(resolve){
      var old = document.getElementById('unsaved-guard-modal'); if (old) old.remove();
      var ov = document.createElement('div'); ov.id = 'unsaved-guard-modal';
      ov.style.cssText = 'position:fixed;inset:0;z-index:100080;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:12px';
      ov.innerHTML = '<div style="background:#fff;border-radius:12px;max-width:420px;width:100%;padding:18px 20px;box-shadow:0 10px 40px rgba(0,0,0,.3)">'+
        '<div style="font-size:16px;font-weight:700;color:#263238;margin-bottom:8px">You have unsaved changes</div>'+
        '<div style="font-size:14px;color:#455a64;margin-bottom:14px">Save them before you close this window?</div>'+
        '<div style="display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap">'+   // r592: two choices + a small leave link
          '<button type="button" class="unsaved-discard-link" data-u="leave" style="margin-right:auto">Close without saving</button>'+
          '<button type="button" class="btn btn-outline btn-sm" data-u="stay">Stay</button>'+
          '<button type="button" class="btn btn-primary btn-sm" data-u="save">Save and Close</button>'+
        '</div></div>';
      document.body.appendChild(ov);
      function done(v){ document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(v); }
      function onKey(e){ if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); done('stay'); } }
      document.addEventListener('keydown', onKey, true);
      ov.addEventListener('click', function(e){ var b = e.target.closest('[data-u]'); if (b) done(b.getAttribute('data-u')); else if (e.target === ov) done('stay'); });
    });
  }
  // press the editor's Save; then finish (callback) once it closed or said "saved"
  function saveThen(ov, after){
    var b = saveButton(ov);
    if (!b){ try { showToast('Use the Save button in this window first', 'warning'); } catch(e){} return; }
    var s = stateOf(ov); s.passUntil = Date.now() + PASS_MS; s.savedAt = 0;
    b.click();
    var t0 = Date.now();
    (function wait(){
      if (!isOpen(ov)) { if (after) after(true); return; }
      if (s.savedAt) { if (after) after(false); return; }
      if (Date.now() - t0 > 8000) return;          // a validation message is showing — the person stays in the editor
      setTimeout(wait, 200);
    })();
  }
  window._unsavedAsk = ask;

  // ✕ / Cancel / Close / background — caught before the editor's own handler
  document.addEventListener('click', function(e){
    if (bypass || !e.isTrusted) return;
    var ov = overlayOf(e.target); if (!ov || !guarded(ov)) return;
    var s = stateOf(ov);
    var btn = e.target.closest ? e.target.closest('button,a,.btn,.btn-icon,[onclick]') : null;
    var bgClick = (e.target === ov) && ov.hasAttribute('onclick');   // only editors that really close on a background click
    var dismiss = bgClick || (btn && ov.contains(btn) && isDismiss(btn, ov));
    if (!dismiss){ if (btn && ov.contains(btn) && btn !== ov) s.passUntil = Date.now() + PASS_MS; return; }
    if (!isDirty(ov)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var target = e.target;
    ask().then(function(v){
      if (v === 'leave'){ s.snap = null; bypass = true; try { target.click(); } finally { bypass = false; } }
      else if (v === 'save') saveThen(ov, function(closed){ if (!closed){ s.snap = null; bypass = true; try { target.click(); } finally { bypass = false; } } });
    });
  }, true);

  // Escape inside a changed editor
  document.addEventListener('keydown', function(e){
    if (e.key !== 'Escape' || !e.isTrusted) return;
    if (document.getElementById('app-confirm-modal') || document.getElementById('unsaved-guard-modal')) return;
    var ov = overlayOf(document.activeElement); if (!ov || !isDirty(ov)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    ask().then(function(v){
      if (v === 'save') saveThen(ov);
      else if (v === 'leave') {   // r574: Escape → Leave closes the editor (live check: it stayed open)
        var s = stateOf(ov); s.snap = null;
        var d = Array.prototype.find.call(ov.querySelectorAll('button,.btn,.btn-icon,[onclick]'), function(b){ return isDismiss(b, ov) && b.offsetParent !== null; });
        bypass = true; try { if (d) d.click(); else if (ov.id && typeof closeModal === 'function') closeModal(ov.id); else ov.remove(); } finally { bypass = false; }
      }
    });
  }, true);

  function openDirty(){ return Array.prototype.filter.call(document.querySelectorAll('.modal-overlay'), function(ov){ return isDirty(ov); }); }
  window.unsavedOpenDirty = openDirty;

  // goPage asks here first (core.js): true = stop this move (the question is showing)
  window._unsavedGuardNav = function(go){
    var d = openDirty(); if (!d.length) return false;
    var ov = d[0];
    ask().then(function(v){
      if (v === 'leave'){ d.forEach(function(o){ var s = st.get(o); if (s) s.snap = null; try { if (o.id && document.querySelector('#'+o.id) === o && typeof closeModal === 'function' && o.classList.contains('open')) closeModal(o.id); else o.remove(); } catch(e){} }); go(); }
      else if (v === 'save') saveThen(ov, function(){ go(); });
    });
    return true;
  };

  // a success message while an editor stays open → that is its new saved state
  function wrapToast(){
    var real = window.showToast; if (typeof real !== 'function' || real._unsavedWrapped) return;
    var w = function(msg, type){
      try {
        if (type === 'success') Array.prototype.forEach.call(document.querySelectorAll('.modal-overlay'), function(ov){
          var s = st.get(ov); if (!s || !isOpen(ov)) return;
          if (s.passUntil > Date.now()) { s.savedAt = Date.now(); if (s.snap != null) s.snap = snapshot(ov); }
        });
      } catch(e){}
      return real.apply(this, arguments);
    };
    w._unsavedWrapped = true; window.showToast = w;
    try { showToast = w; } catch(e){}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wrapToast); else wrapToast();
  setTimeout(wrapToast, 3000);
})();
