// r590 (Joe 12/19): every pop-up window behaves like a Windows window.
//  • Drag it by its title bar to see what's behind it (the backdrop lightens once it's moved).
//  • ▢ button next to the close ✕, or double-click the title bar, fills the screen; again puts it back.
//  • Clicking off the window (on the dark backdrop) does NOT close it — ✕ / Cancel / Escape do.
//  • Every window opens centred and normal size again.
// One shared module for all ~80 windows (.modal-overlay → .modal-box / .modal → .modal-head / .modal-header).
// MAP: claude/MAP-r590-movable-windows-2026-12-19.md. Loaded BEFORE unsaved.js so its background-click path never fires.
(function(){
  if (window._winInstalled) return; window._winInstalled = true;
  var HEAD = '.modal-head, .modal-header, [data-win-head]';   // r592: [data-win-head] for windows with their own title row (lead window)
  var BOX = '.modal-box, .modal';
  var SKIP = 'button, input, select, textarea, a, label, [contenteditable="true"], .btn, [onclick]';
  function small(){ return (window.innerWidth || 1000) < 700; }
  function zoom(){ var z = parseFloat((document.body && document.body.style.zoom) || ''); return z > 0 ? z : 1; }
  function boxOf(head){ var b = head && head.closest(BOX); return (b && b.closest('.modal-overlay')) ? b : null; }

  // 1) A click on the backdrop itself does nothing (capture phase: runs before the old global closer,
  //    the inline onclick="if(event.target===this)…" closers and unsaved.js).
  document.addEventListener('click', function(e){
    var t = e.target;
    if (t && t.classList && t.classList.contains('modal-overlay')) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);

  // keep the original look so closing/reopening puts it back
  function remember(box){ if (box.getAttribute('data-win-css') == null) box.setAttribute('data-win-css', box.style.cssText || ''); }
  function reset(box){
    if (!box || box.getAttribute('data-win-css') == null) return;
    box.style.cssText = box.getAttribute('data-win-css'); box.removeAttribute('data-win-css');
    box.classList.remove('win-max', 'win-moved');
    var ov = box.closest('.modal-overlay'); if (ov) ov.classList.remove('win-moved-ov');
    var mb = box.querySelector('.win-max-btn'); if (mb) { mb.textContent = '\u25A2'; mb.title = 'Fill the screen (or double-click the title bar)'; }
  }
  function pin(box){
    remember(box);
    var r = box.getBoundingClientRect(), z = zoom();
    box.style.position = 'fixed'; box.style.margin = '0';
    box.style.left = (r.left / z) + 'px'; box.style.top = (r.top / z) + 'px';
    box.style.width = (r.width / z) + 'px'; box.style.maxWidth = 'none';
    box.classList.add('win-moved');
    var ov = box.closest('.modal-overlay'); if (ov) ov.classList.add('win-moved-ov');
  }

  // 2) Drag by the title bar
  var drag = null;
  document.addEventListener('mousedown', function(e){
    if (e.button !== 0 || small()) return;
    var head = e.target.closest && e.target.closest(HEAD); if (!head) return;
    var sk = e.target.closest(SKIP); if (sk && sk !== head && head.contains(sk)) return;   // a button/field in the title bar (r591: not the overlay's own onclick)
    var box = boxOf(head); if (!box || box.classList.contains('win-max')) return;
    drag = { box: box, x: e.clientX, y: e.clientY, moved: false, left: 0, top: 0 };
  }, true);
  document.addEventListener('mousemove', function(e){
    if (!drag) return;
    var z = zoom(), dx = (e.clientX - drag.x) / z, dy = (e.clientY - drag.y) / z;
    if (!drag.moved) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      pin(drag.box); drag.moved = true;
      drag.left = parseFloat(drag.box.style.left) || 0; drag.top = parseFloat(drag.box.style.top) || 0;
      document.body.classList.add('win-dragging');
    }
    var vw = window.innerWidth / z, vh = window.innerHeight / z, w = drag.box.offsetWidth;
    // the whole width stays on screen (so the title bar's ✕ and buttons can always be reached); a window wider than the
    // screen can only slide between its two edges
    var lo = Math.min(0, vw - w), hi = Math.max(0, vw - w);
    var nl = Math.min(Math.max(drag.left + dx, lo), hi);
    var nt = Math.min(Math.max(drag.top + dy, 0), vh - 40);            // title bar never above the top or below the bottom
    drag.box.style.left = nl + 'px'; drag.box.style.top = nt + 'px';
    e.preventDefault();
  }, true);
  document.addEventListener('mouseup', function(){ if (drag) { drag = null; document.body.classList.remove('win-dragging'); } }, true);

  // 3) Maximize — button next to the close ✕ + double-click the title bar
  function toggleMax(box){
    if (!box) return;
    var mb = box.querySelector('.win-max-btn');
    setTimeout(function(){ try { window.dispatchEvent(new Event('resize')); } catch(_r){} }, 30);   // let windows that fit their content (previews) re-fit
    if (box.classList.contains('win-max')) {
      var keep = box.getAttribute('data-win-pos');   // back to where it was (moved spot, or centred)
      box.classList.remove('win-max');
      if (keep) { box.style.cssText = keep; box.removeAttribute('data-win-pos'); } else reset(box);
      if (mb) { mb.textContent = '\u25A2'; mb.title = 'Fill the screen (or double-click the title bar)'; }
      if (box.classList.contains('win-moved')) { var ov = box.closest('.modal-overlay'); if (ov) ov.classList.add('win-moved-ov'); }
    } else {
      remember(box);
      box.setAttribute('data-win-pos', box.style.cssText);
      box.classList.add('win-max');
      if (mb) { mb.textContent = '\u2750'; mb.title = 'Back to normal size (or double-click the title bar)'; }
    }
  }
  window._winToggleMax = toggleMax;
  document.addEventListener('dblclick', function(e){
    if (small()) return;
    var head = e.target.closest && e.target.closest(HEAD); if (!head) return;
    var sk = e.target.closest(SKIP); if (sk && sk !== head && head.contains(sk)) return;   // a button/field in the title bar (r591: not the overlay's own onclick)
    toggleMax(boxOf(head));
  }, true);
  function isClose(b){
    var t = (b.textContent || '').trim(), oc = b.getAttribute('onclick') || '';
    return t === '\u2715' || t === '\u00D7' || t === '\u2716' || /closeModal|\.remove\(\)|close/i.test(oc) && t.length <= 2;
  }
  function addMaxButton(ov){
    if (small()) return;
    var head = ov.querySelector(HEAD); if (!head || head.querySelector('.win-max-btn')) return;
    var box = boxOf(head); if (!box) return;
    var btns = head.querySelectorAll('button'), close = null;
    for (var i = btns.length - 1; i >= 0; i--) { if (isClose(btns[i])) { close = btns[i]; break; } }
    if (!close) return;   // no close ✕ in this title bar → leave it alone (double-click still works)
    var mb = document.createElement('button');
    mb.type = 'button'; mb.className = (close.className || 'btn-icon') + ' win-max-btn';
    mb.textContent = '\u25A2'; mb.title = 'Fill the screen (or double-click the title bar)';
    mb.setAttribute('aria-label', 'Maximize');
    mb.addEventListener('click', function(ev){ ev.stopPropagation(); toggleMax(box); });
    close.parentNode.insertBefore(mb, close);
  }

  // 4) Reset when a window closes / is removed; add the ▢ button when one opens
  function scan(){ Array.prototype.forEach.call(document.querySelectorAll('.modal-overlay.open'), addMaxButton); }
  var mo = new MutationObserver(function(list){
    var need = false;
    list.forEach(function(m){
      if (m.type === 'attributes' && m.target.classList && m.target.classList.contains('modal-overlay')) {
        if (!m.target.classList.contains('open')) Array.prototype.forEach.call(m.target.querySelectorAll('[data-win-css]'), reset);
        else need = true;
      } else if (m.type === 'childList' && m.addedNodes.length) need = true;
    });
    if (need) scan();
  });
  function start(){ mo.observe(document.body, { subtree:true, childList:true, attributes:true, attributeFilter:['class'] }); scan(); }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
