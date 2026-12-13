// r475 phone fit (Joe 12/12: "mixed results" on his phone at 140% text; the Quotes list showed as a full desktop page).
// Measured on prod in a 390px frame at 140%: lists were desktop tables 800–2,100px wide (Quotes 1,521, Expenses 2,123),
// fixed-pixel grid lists (Contacts, Invoices, Contracts, Managed Services), and rows of tabs / tiles / buttons that never
// wrap. Rule: on a phone-width screen, change ONLY what actually sticks out of its box —
//   • a read-only table wider than its box → one card per row, each value labelled with its column header (.m-cards)
//   • a grid row wider than its box → values flow two per line (.m-grid); its column-header row is hidden (.m-gridhead)
//   • a flex row (tabs, tiles, toolbars) wider than its box → wraps (.m-wrap)
// Never on wide screens; never inside [data-nofit], the calendar or the dispatch board (deliberate sideways scroll);
// never a table you type into (inputs in its body). Re-runs when the page changes. Styles live in index.html (.m-*).
(function(){
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  var MQ = window.matchMedia ? window.matchMedia('(max-width: 768px)') : null;
  var SKIP = '[data-nofit], #page-calendar, #page-dispatch';
  // r478: full-screen panels that are not .modal-overlay windows (customer / vehicle profile, Review & Send, ⚙ Access,
  // settings drawer, managed-services editors, notification-rule editor) — fitted whenever they are showing
  var PANELS = '#customer-profile-overlay, #vehicle-profile-overlay, #modal-email-quote, #modal-email-invoice, #user-perms-overlay, #settings-drawer, #ms-edit-overlay, #rc-invoice-overlay, #rc-ahead-overlay, #rc-paid-overlay, #nr-overlay, #hot-notes-popup';
  function phone(){ return !!(MQ && MQ.matches); }
  function rightOf(el){ return el.getBoundingClientRect().right; }
  function boxRight(el){
    for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || p.id === 'content' || p.classList.contains('modal-body') || p.classList.contains('modal-box')) {
        var r = p.getBoundingClientRect(); return r.right - (parseFloat(cs.paddingRight) || 0);
      }
    }
    return window.innerWidth;
  }
  function sticksOut(el){ var r = el.getBoundingClientRect(); return r.width > 0 && (el.scrollWidth > el.clientWidth + 2 || r.right > boxRight(el) + 2); }
  function skipped(el){ return !!(el.closest && el.closest(SKIP)); }

  function fitTable(t){
    if (skipped(t) || !t.tHead || !t.tBodies.length) return;
    if (t.classList.contains('m-cards')) { label(t, heads(t)); return; }   // rows redrawn since → label them again
    if (t.querySelector('tbody input:not([type=checkbox]):not([type=radio]), tbody textarea, tbody [contenteditable=true]')) return;   // a table you TYPE into stays a table (dropdowns / checkboxes are fine as cards)
    if (!sticksOut(t)) return;
    label(t, heads(t));
    t.classList.add('m-cards');
  }
  function heads(t){ return [].map.call(t.tHead.rows[t.tHead.rows.length - 1].cells, function(c){ return (c.textContent || '').replace(/[▲▼⇅↑↓]/g, '').trim(); }); }
  function label(t, heads){
    [].forEach.call(t.tBodies, function(tb){
      [].forEach.call(tb.rows, function(tr){
        var i = 0;
        [].forEach.call(tr.cells, function(td){
          var span = td.colSpan || 1;
          var want = (span > 1 && tr.cells.length === 1) ? '' : (heads[i] || '');
          if (td.getAttribute('data-label') !== want) td.setAttribute('data-label', want);
          i += span;
        });
      });
    });
  }
  function fitGrid(el){
    if (el.classList.contains('m-grid') || el.classList.contains('m-gridhead') || skipped(el)) return;
    var cs = getComputedStyle(el); if (cs.display !== 'grid' && cs.display !== 'inline-grid') return;
    if (!sticksOut(el)) return;
    if (isHeaderRow(el)) { el.classList.add('m-gridhead'); return; }
    el.classList.add('m-grid');
  }
  // a column-header row: sort headers (.ls-hdr), a header-ish class, or sort arrows with nothing to click on but sorting
  function isHeaderRow(el){
    if (el.querySelector(':scope > .ls-hdr, :scope > div > .ls-hdr')) return true;
    if (/(^|[\s-])(col-header|list-head|thead|hdr)(\s|$)/i.test(String(el.className || ''))) return true;
    if (!/[⇅▲▼]/.test(el.textContent || '') || el.querySelector('button, a[href], input, select, textarea')) return false;
    // …and it must be the FIRST of a run of rows with the same columns (a record row showing a ▲ is never hidden)
    var nx = el.nextElementSibling, pv = el.previousElementSibling;
    var same = function(o){ return !!(o && o.style && o.style.gridTemplateColumns === el.style.gridTemplateColumns); };
    return !!el.style.gridTemplateColumns && same(nx) && !same(pv);
  }
  function fitFlex(el){
    if (el.classList.contains('m-wrap') || skipped(el)) return;
    var cs = getComputedStyle(el);
    if ((cs.display !== 'flex' && cs.display !== 'inline-flex') || cs.flexWrap !== 'nowrap' || cs.flexDirection.indexOf('column') === 0) return;
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return;          // a deliberate sideways scroller
    if (!sticksOut(el)) return;
    el.classList.add('m-wrap');
  }
  function fitText(el){   // inline "white-space:nowrap" text that runs off the screen (e.g. the dashboard backup line) may wrap
    if (el.classList.contains('m-text') || skipped(el)) return;
    if (getComputedStyle(el).whiteSpace !== 'nowrap' || !sticksOut(el)) return;
    el.classList.add('m-text');
  }
  function run(){
    if (!phone()) return;
    var roots = [document.getElementById('content')].concat([].slice.call(document.querySelectorAll('.modal-overlay.open .modal-box')))   // r477: the whole window — its title-bar buttons too (were outside .modal-body)
      .concat([].slice.call(document.querySelectorAll(PANELS)).filter(function(p){ var cs = getComputedStyle(p), r = p.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.left < window.innerWidth - 4 && r.right > 4; }));   // r478: only panels actually on screen (the settings drawer slides away when closed)
    roots.forEach(function(root){
      if (!root) return;
      var page = root.id === 'content' ? (root.querySelector('.page.active') || root) : root;
      page.querySelectorAll('table').forEach(fitTable);
      page.querySelectorAll('div, nav, header').forEach(function(el){ fitGrid(el); fitFlex(el); });   // grids set inline OR by class (Customers / Contacts rows)
      page.querySelectorAll('[style*="nowrap"]').forEach(fitText);
    });
  }
  // Throttle, never starve: the quote editor's pricing summary redraws ~4×/second even while its page is hidden
  // (measured: #ps-health etc.), so a "wait until quiet" timer never fired. Changes on hidden pages are ignored, and a
  // pending pass is never pushed back. A second pass catches lists that finish drawing late.
  var timer = null, late = null;
  function relevant(muts){
    if (!muts || !muts.length) return true;
    for (var i = 0; i < muts.length; i++) {
      var t = muts[i].target; if (t && t.nodeType !== 1) t = t.parentElement;
      if (!t || !t.closest) return true;
      if (t.classList && t.classList.contains('page')) return true;                 // a page switch
      if (t.closest('.page.active') || t.closest('.modal-overlay.open') || (t.classList && t.classList.contains('modal-overlay')) || t === document.body || t.closest(PANELS)) return true;
    }
    return false;
  }
  // r476: decide list tables BEFORE the browser paints them. Measured on prod (Expenses, 500 rows): the wide 1,820px
  // table was drawn, then ~1.2 s later re-laid out as cards (a visible flash, and the layout work twice). A
  // MutationObserver callback runs before the next paint, so a newly added read-only table with 5+ columns becomes
  // cards right there, without measuring; smaller tables keep the measure-first rule.
  function quickTables(muts){
    if (!muts || !muts.length) return;
    for (var i = 0; i < muts.length; i++) {
      var added = muts[i].addedNodes; if (!added) continue;
      for (var j = 0; j < added.length; j++) {
        var n = added[j]; if (!n || n.nodeType !== 1) continue;
        var list = n.tagName === 'TABLE' ? [n] : (n.querySelectorAll ? n.querySelectorAll('table') : []);
        for (var k = 0; k < list.length; k++) quickTable(list[k]);
        if (n.tagName === 'TR' || n.tagName === 'TBODY') { var t = n.closest && n.closest('table.m-cards'); if (t) label(t, heads(t)); }
      }
    }
  }
  function quickTable(t){
    if (t.classList.contains('m-cards') || skipped(t) || !t.tHead || !t.tBodies.length) return;
    if (!(t.closest && (t.closest('.page.active') || t.closest('.modal-overlay.open')))) return;
    var hr = t.tHead.rows[t.tHead.rows.length - 1]; if (!hr || hr.cells.length < 5) return;
    if (t.querySelector('tbody input:not([type=checkbox]):not([type=radio]), tbody textarea, tbody [contenteditable=true]')) return;
    label(t, heads(t)); t.classList.add('m-cards');
  }
  function soon(muts){
    if (!phone()) return;
    quickTables(muts);
    if (!relevant(muts)) return;
    if (!timer) timer = setTimeout(function(){ timer = null; run(); }, 300);
    clearTimeout(late); late = setTimeout(run, 1500);
  }
  function start(){
    var c = document.getElementById('content');
    if (c && window.MutationObserver) new MutationObserver(soon).observe(c, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });   // page switches flip .active
    if (window.MutationObserver) new MutationObserver(soon).observe(document.body, { attributes: true, subtree: false, attributeFilter: ['class'], childList: true });   // r478: panels appended to the page
    // r477: a window opened from a bell, a link or code (not a tap inside it) must be fitted too — watch each window
    // for opening, and its contents for filling in
    if (window.MutationObserver) { var mo = new MutationObserver(soon); document.querySelectorAll('.modal-overlay').forEach(function(m){ mo.observe(m, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true }); }); }
    document.addEventListener('click', function(){ soon(); }, true);   // r478: any tap may open a panel (throttled — cheap)
    window.addEventListener('resize', soon);
    if (MQ && MQ.addEventListener) MQ.addEventListener('change', function(){ if (!phone()) document.querySelectorAll('.m-cards,.m-grid,.m-gridhead,.m-wrap,.m-text').forEach(function(e){ e.classList.remove('m-cards','m-grid','m-gridhead','m-wrap','m-text'); }); else soon(); });
    soon();
  }
  window.phoneFit = run;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
