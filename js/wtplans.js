// r703 — Floor plans in Work Tracking (walkthrough #6, Joe 12/27 + 12/30). MAP claude/MAP-r703-floor-plans-2026-12-30.md
// One drawing per floor (several floors may share one picture), each unit pinned once as a dot, each dot coloured by the
// SAME rule as the room squares (wtRoomStatus — rule 232/242: never a second count). Drawings and pins are set up by the
// people who set up jobs (wt.create — wtCanManage); the server's row rules refuse everyone else (wt_floor_plans +
// wt_rooms wt660_wr). Pins are fractions of the picture (0–1) so they sit right at any size.

var WTP = { floorId: null, place: false, pick: null, ph: '', urls: {}, view: {}, overlay: null, busy: false, rpt: {} };
var WTP_MAX_EDGE = 3000;   // long edge of a stored drawing, in pixels

// ─── data ────────────────────────────────────────────────────────────────────
function wtPlanOf(d, floorId) { return ((d && d.plans) || []).find(function(p){ return p.floor_id === floorId; }) || null; }
function wtPlanFloorLabel(d, f) {
  var b = (d.buildings || []).find(function(x){ return x.id === f.building_id; });
  return ((b && (d.buildings || []).length > 1) ? b.name + ' › ' : '') + (f.name || ('Floor ' + (f.floor_number == null ? '' : f.floor_number)));
}
function wtPlanFloors(d) {
  var out = [];
  var floorsByB = {}; (d.floors || []).forEach(function(f){ (floorsByB[f.building_id] = floorsByB[f.building_id] || []).push(f); });
  var bIds = (typeof _wtSortKeys === 'function') ? _wtSortKeys(Object.keys(floorsByB), d.buildings) : Object.keys(floorsByB);
  bIds.forEach(function(bId){
    var fIds = (floorsByB[bId] || []).map(function(f){ return f.id; });
    if (typeof _wtSortKeys === 'function') fIds = _wtSortKeys(fIds, d.floors, 'floor_number');
    fIds.forEach(function(id){ var f = (d.floors || []).find(function(x){ return x.id === id; }); if (f) out.push(f); });
  });
  return out;
}
function wtPlanRooms(d, floorId) {
  var ids = (d.rooms || []).filter(function(r){ return r.floor_id === floorId; }).map(function(r){ return r.id; });
  if (typeof _wtSortKeys === 'function') ids = _wtSortKeys(ids, d.rooms, 'room_number');
  return ids.map(function(id){ return (d.rooms || []).find(function(r){ return r.id === id; }); }).filter(Boolean);
}
function wtPlanIsPinned(r) { return r && r.pin_x != null && r.pin_y != null && r.pin_x !== '' && r.pin_y !== ''; }
function wtPlanCanSetUp() { return typeof wtCanManage !== 'function' || wtCanManage(); }

async function wtPlanUrl(path) {
  var c = WTP.urls[path];
  if (c && c.until > Date.now()) return c.url;
  var r = await _sb.storage.from('job-photos').createSignedUrl(path, 3600);
  if (r.error || !r.data) throw (r.error || new Error('No link for the drawing'));
  WTP.urls[path] = { url: r.data.signedUrl, until: Date.now() + 50 * 60000 };
  return r.data.signedUrl;
}

// ─── how a unit's dot looks (the room-square rule) ───────────────────────────
function wtPlanPinClass(d, r, ph) {
  var items = (d.items || []).filter(function(i){ return i.room_id === r.id; });
  var st = (typeof wtRoomStatus === 'function') ? wtRoomStatus(items, ph) : { state: 'none', done: 0, steps: 0, conf: 0 };
  return { st: st, cls: st.state + (st.state === 'all' ? (st.conf < st.done ? ' waiting' : ' confirmed') : '') };
}
function wtPlanWho(d, r) {
  return (d.handouts || []).filter(function(h){ return (h.kind === 'room' && h.target_id === r.id) || (h.kind === 'floor' && h.target_id === r.floor_id); });
}

// ─── the viewer (shared by the project's Floor plans tab and Field View's overlay) ─────────────────
function wtPlanViewerHTML(d, f, ctx) {
  var plan = wtPlanOf(d, f.id);
  if (!plan) return '';
  var ph = ctx === 'field' ? ((typeof wtFieldPhaseFilter === 'function') ? wtFieldPhaseFilter() : '') : WTP.ph;
  var rooms = wtPlanRooms(d, f.id);
  var pins = rooms.filter(wtPlanIsPinned).map(function(r){
    var pc = wtPlanPinClass(d, r, ph), who = wtPlanWho(d, r);
    var picked = WTP.place && WTP.pick === r.id;
    return '<button type="button" class="wtp-pin ' + pc.cls + (picked ? ' picked' : '') + (who.length ? ' handed' : '') + '" data-wtp-room="' + r.id + '" ' +
      'style="left:' + (Number(r.pin_x) * 100) + '%;top:' + (Number(r.pin_y) * 100) + '%" ' +
      'aria-label="Unit ' + escHtml(r.room_number || r.name || '') + ', ' + pc.st.done + ' of ' + pc.st.steps + ' ' + escHtml(typeof wtWordMid === 'function' ? wtWordMid('done') : 'done') + '">' +
      '<b>' + escHtml(r.room_number || r.name || '?') + '</b>' +
      (who.length ? '<i>' + who.map(function(h){ return escHtml(typeof wtInitials === 'function' ? wtInitials(h.assigned_to_name) : ''); }).join(' ') + '</i>' : '') + '</button>';
  }).join('');
  return '<div class="wtp-stage' + (WTP.place && ctx !== 'field' ? ' placing' : '') + '" data-wtp-stage data-wtp-floor="' + f.id + '" data-wtp-ctx="' + ctx + '" style="aspect-ratio:' + plan.width + ' / ' + plan.height + ';width:min(100%, calc(var(--wtp-maxh, 75vh) * ' + plan.width + ' / ' + plan.height + '))">' +
      '<div class="wtp-canvas" data-wtp-canvas>' +
        '<img class="wtp-img" data-wtp-path="' + escHtml(plan.image_path) + '" alt="Floor plan of ' + escHtml(wtPlanFloorLabel(d, f)) + '" draggable="false">' +
        pins +
      '</div>' +
      '<div class="wtp-zoom"><button type="button" onclick="wtPlanZoomBy(this,1.4)" aria-label="Zoom in">＋</button><button type="button" onclick="wtPlanZoomBy(this,1/1.4)" aria-label="Zoom out">−</button><button type="button" onclick="wtPlanZoomFit(this)" aria-label="Fit the drawing">⤢</button></div>' +
      '<div class="wtp-loading" data-wtp-loading>Loading the drawing…</div>' +
    '</div>';
}
function wtPlanLegendHTML() {
  var w = function(k, s){ return typeof wtWord === 'function' ? wtWord(k) : s; };
  return '<div class="wtp-legend"><span class="wt-sq-key none"></span>Not started <span class="wt-sq-key some"></span>In progress ' +
    '<span class="wtp-key waiting"></span>' + escHtml(w('done', 'Done')) + ', waiting <span class="wt-sq-key all"></span>' + escHtml(w('confirmed', 'Confirmed')) + '</div>';
}

// Fill in picture links, put back the zoom the person had, and wire nothing per element (events are delegated)
async function wtPlanHydrate(root) {
  var imgs = (root || document).querySelectorAll('img[data-wtp-path]');
  for (var i = 0; i < imgs.length; i++) {
    var im = imgs[i], st = im.closest('[data-wtp-stage]');
    if (st) wtPlanApplyView(st);
    if (im.getAttribute('src')) continue;
    try {
      im.src = await wtPlanUrl(im.getAttribute('data-wtp-path'));
      im.onload = function(){ var s = this.closest('[data-wtp-stage]'); var l = s && s.querySelector('[data-wtp-loading]'); if (l) l.remove(); };
      im.onerror = function(){ var s = this.closest('[data-wtp-stage]'); var l = s && s.querySelector('[data-wtp-loading]'); if (l) l.textContent = 'The drawing did not load. Check your signal and reopen.'; };
    } catch (e) {
      var l = st && st.querySelector('[data-wtp-loading]'); if (l) l.textContent = 'The drawing did not load (' + (e.message || e) + ').';
    }
  }
}

// ─── zoom and pan (mouse wheel, two fingers, drag) ───────────────────────────
function _wtpView(st) { var k = st.getAttribute('data-wtp-floor') + ':' + st.getAttribute('data-wtp-ctx'); return WTP.view[k] || (WTP.view[k] = { s: 1, tx: 0, ty: 0 }); }
function wtPlanApplyView(st) {
  var v = _wtpView(st), c = st.querySelector('[data-wtp-canvas]'); if (!c) return;
  var w = st.clientWidth, h = st.clientHeight;
  if (v.s <= 1) { v.s = 1; v.tx = 0; v.ty = 0; }
  else { v.tx = Math.min(0, Math.max(w - w * v.s, v.tx)); v.ty = Math.min(0, Math.max(h - h * v.s, v.ty)); }
  c.style.transform = 'translate(' + v.tx + 'px,' + v.ty + 'px) scale(' + v.s + ')';
  c.style.setProperty('--wtp-k', String(1 / v.s));
}
function _wtpZoomAt(st, factor, cx, cy) {   // cx, cy: point inside the stage in CSS px
  var v = _wtpView(st), ns = Math.max(1, Math.min(8, v.s * factor));
  v.tx = cx - (cx - v.tx) * (ns / v.s); v.ty = cy - (cy - v.ty) * (ns / v.s); v.s = ns;
  wtPlanApplyView(st);
}
function _wtpScale(st) { var r = st.getBoundingClientRect(); return (r.width / (st.offsetWidth || 1)) || 1; }   // screen px per CSS px (the app's text-size zoom, rule 232)
function _wtpLocal(st, clientX, clientY) { var r = st.getBoundingClientRect(), k = _wtpScale(st); return { x: (clientX - r.left) / k, y: (clientY - r.top) / k }; }
function wtPlanZoomBy(btn, f) { var st = btn.closest('[data-wtp-stage]'); if (st) _wtpZoomAt(st, f, st.clientWidth / 2, st.clientHeight / 2); }
function wtPlanZoomFit(btn) { var st = btn.closest('[data-wtp-stage]'); if (!st) return; var v = _wtpView(st); v.s = 1; wtPlanApplyView(st); }

var _wtpPtr = { pts: {}, st: null, moved: false, start: null, base: null, pinDrag: null, downEl: null };
function _wtpDown(ev) {
  var st = ev.target.closest && ev.target.closest('[data-wtp-stage]'); if (!st) return;
  if (ev.target.closest('.wtp-zoom')) return;
  _wtpPtr.st = st; _wtpPtr.pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
  if (Object.keys(_wtpPtr.pts).length === 1) {
    _wtpPtr.moved = false; _wtpPtr.start = { x: ev.clientX, y: ev.clientY };
    _wtpPtr.downEl = ev.target;   // the stage captures the pointer, so the lift is aimed at the stage — the tap belongs to what was pressed
    var v = _wtpView(st); _wtpPtr.base = { tx: v.tx, ty: v.ty, s: v.s };
    var pin = ev.target.closest('.wtp-pin');
    _wtpPtr.pinDrag = (pin && WTP.place && st.getAttribute('data-wtp-ctx') !== 'field' && wtPlanCanSetUp()) ? pin : null;
  } else { _wtpPtr.pinDrag = null; _wtpPtr.moved = true; _wtpPtr.pinch = null; }
  try { st.setPointerCapture(ev.pointerId); } catch (e) {}
}
function _wtpMove(ev) {
  var st = _wtpPtr.st; if (!st || !_wtpPtr.pts[ev.pointerId]) return;
  _wtpPtr.pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
  var ids = Object.keys(_wtpPtr.pts), k = _wtpScale(st);
  if (ids.length >= 2) {   // two fingers: pinch about their middle
    var a = _wtpPtr.pts[ids[0]], b = _wtpPtr.pts[ids[1]];
    var dist = Math.hypot(a.x - b.x, a.y - b.y), mid = _wtpLocal(st, (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (_wtpPtr.pinch) _wtpZoomAt(st, dist / _wtpPtr.pinch, mid.x, mid.y);
    _wtpPtr.pinch = dist; ev.preventDefault(); return;
  }
  var dx = (ev.clientX - _wtpPtr.start.x) / k, dy = (ev.clientY - _wtpPtr.start.y) / k;
  if (!_wtpPtr.moved && Math.hypot(dx, dy) < 6) return;
  _wtpPtr.moved = true; ev.preventDefault();
  if (_wtpPtr.pinDrag) {   // moving a pin while placing pins
    var c = st.querySelector('[data-wtp-canvas]').getBoundingClientRect();
    var fx = Math.min(1, Math.max(0, (ev.clientX - c.left) / c.width)), fy = Math.min(1, Math.max(0, (ev.clientY - c.top) / c.height));
    _wtpPtr.pinDrag.style.left = (fx * 100) + '%'; _wtpPtr.pinDrag.style.top = (fy * 100) + '%';
    _wtpPtr.pinDrag._wtp = { x: fx, y: fy };
    return;
  }
  var v = _wtpView(st);
  if (v.s > 1) { v.tx = _wtpPtr.base.tx + dx; v.ty = _wtpPtr.base.ty + dy; wtPlanApplyView(st); }
}
function _wtpUp(ev) {
  var st = _wtpPtr.st; if (!st) return;
  delete _wtpPtr.pts[ev.pointerId];
  if (Object.keys(_wtpPtr.pts).length) return;
  _wtpPtr.pinch = null;
  var drag = _wtpPtr.pinDrag; _wtpPtr.pinDrag = null; _wtpPtr.st = null;
  if (drag && drag._wtp) { var p = drag._wtp; drag._wtp = null; wtPlanSavePin(drag.getAttribute('data-wtp-room'), p.x, p.y); _wtpPtr.moved = true; return; }
  if (_wtpPtr.moved) return;   // a drag/pinch is not a tap
  wtPlanTap(st, ev, _wtpPtr.downEl);
}
function _wtpWheel(ev) {
  var st = ev.target.closest && ev.target.closest('[data-wtp-stage]'); if (!st) return;
  ev.preventDefault();
  var p = _wtpLocal(st, ev.clientX, ev.clientY);
  _wtpZoomAt(st, ev.deltaY < 0 ? 1.2 : 1 / 1.2, p.x, p.y);
}
if (typeof document !== 'undefined' && !window._wtpWired) {
  window._wtpWired = true;
  document.addEventListener('pointerdown', _wtpDown);
  document.addEventListener('pointermove', _wtpMove, { passive: false });
  document.addEventListener('pointerup', _wtpUp);
  document.addEventListener('pointercancel', function(ev){ delete _wtpPtr.pts[ev.pointerId]; if (!Object.keys(_wtpPtr.pts).length) { _wtpPtr.st = null; _wtpPtr.pinDrag = null; _wtpPtr.pinch = null; } });
  document.addEventListener('wheel', _wtpWheel, { passive: false });
}

// A tap: on a dot → that unit (or pick it while placing); on the drawing while placing → put the picked unit there
function wtPlanTap(st, ev, downEl) {
  var ctx = st.getAttribute('data-wtp-ctx'), floorId = st.getAttribute('data-wtp-floor');
  var pin = ((downEl && downEl.closest) ? downEl : ev.target).closest('.wtp-pin');
  var placing = WTP.place && ctx !== 'field' && wtPlanCanSetUp();
  if (pin) {
    var rid = pin.getAttribute('data-wtp-room');
    if (placing) { WTP.pick = rid; wtPlanRerender(); return; }
    wtPlanOpenUnit(rid, ctx); return;
  }
  if (!placing) return;
  if (!WTP.pick) { showToast('Pick a unit in the list first, then tap where it is on the drawing', 'info', 5000); return; }
  var c = st.querySelector('[data-wtp-canvas]').getBoundingClientRect();
  var fx = (ev.clientX - c.left) / c.width, fy = (ev.clientY - c.top) / c.height;
  if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
  wtPlanSavePin(WTP.pick, fx, fy, floorId);
}
function wtPlanOpenUnit(roomId, ctx) {
  if (ctx === 'field') { wtPlanCloseOverlay(); if (typeof wtOpenRoomFromBoard === 'function') wtOpenRoomFromBoard(roomId); return; }
  if (typeof wtNavRoom === 'function') wtNavRoom(roomId);
}

// ─── saving pins ─────────────────────────────────────────────────────────────
async function wtPlanSavePin(roomId, fx, fy, floorId) {
  if (typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  var d = wtProjData(), r = (d.rooms || []).find(function(x){ return x.id === roomId; }); if (!r) return;
  var x = fx == null ? null : Math.round(Math.min(1, Math.max(0, fx)) * 10000) / 10000;
  var y = fy == null ? null : Math.round(Math.min(1, Math.max(0, fy)) * 10000) / 10000;
  try {
    _wtMustChange(await _sb.from('wt_rooms').update({ pin_x: x, pin_y: y }).eq('id', roomId).select('id'), 'the pin');
    r.pin_x = x; r.pin_y = y;
    if (x != null && WTP.pick === roomId) {   // next unpinned unit on this floor, so pinning a floor is one tap per unit
      var next = wtPlanRooms(d, r.floor_id).find(function(u){ return !wtPlanIsPinned(u); });
      WTP.pick = next ? next.id : null;
    }
    wtPlanRerender();
  } catch (e) { showToast('Pin not saved: ' + (e.message || e), 'error', 8000); wtPlanRerender(); }
}
function wtPlanPick(roomId) { WTP.pick = WTP.pick === roomId ? null : roomId; wtPlanRerender(); }
function wtPlanUnpin() { if (WTP.pick) wtPlanSavePin(WTP.pick, null, null); }
function wtPlanTogglePlace() {
  if (!WTP.place && typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  WTP.place = !WTP.place;
  if (WTP.place && !WTP.pick) { var d = wtProjData(); var u = wtPlanRooms(d, WTP.floorId).find(function(r){ return !wtPlanIsPinned(r); }); WTP.pick = u ? u.id : null; }
  wtPlanRerender();
}

// ─── the project's "🗺 Floor plans" tab ──────────────────────────────────────
function wtPlanTabHTML() {
  var d = wtProjData(), floors = wtPlanFloors(d), can = wtPlanCanSetUp();
  if (!floors.length) return '<div class="card wtp-card">No floors yet. Floors come from the job setup.</div>';
  if (!WTP.floorId || !floors.some(function(f){ return f.id === WTP.floorId; })) {
    var withPlan = floors.find(function(f){ return wtPlanOf(d, f.id); });
    WTP.floorId = (withPlan || floors[0]).id; WTP.place = false; WTP.pick = null;
  }
  var f = floors.find(function(x){ return x.id === WTP.floorId; }), plan = wtPlanOf(d, f.id), rooms = wtPlanRooms(d, f.id);
  var pinned = rooms.filter(wtPlanIsPinned).length;
  var nPlans = floors.filter(function(x){ return wtPlanOf(d, x.id); }).length;
  var steps = (typeof WT_PHASES !== 'undefined' ? WT_PHASES : []);
  var html = '<div class="card wtp-card" data-wtp-tab>';
  html += '<div class="wtp-floors" role="tablist" aria-label="Floors">' + floors.map(function(x){
    var has = !!wtPlanOf(d, x.id);
    return '<button type="button" role="tab" aria-selected="' + (x.id === f.id) + '" class="wtp-fbtn' + (x.id === f.id ? ' on' : '') + (has ? ' has' : '') + '" onclick="wtPlanPickFloor(\'' + x.id + '\')">' +
      escHtml(wtPlanFloorLabel(d, x)) + (has ? ' 🗺' : '') + '</button>';
  }).join('') + '</div>';
  html += '<div class="wtp-sub">' + nPlans + ' of ' + floors.length + ' floors have a drawing</div>';
  if (!plan) {
    html += '<div class="wtp-empty"><div class="wtp-empty-t">No drawing for ' + escHtml(wtPlanFloorLabel(d, f)) + ' yet</div>' +
      (can ? '<div class="wtp-empty-s">Add the floor\'s page from the plans (a PDF) or a photo of the drawing. Then tap each unit once to place its dot.</div>' +
             '<button type="button" class="btn btn-primary" onclick="wtPlanAddDrawing(\'' + f.id + '\')">＋ Add drawing</button>' +
             (nPlans ? ' <button type="button" class="btn btn-outline" onclick="wtPlanCopyFromOpen(\'' + f.id + '\')">Use another floor\'s drawing</button>' : '')
           : '<div class="wtp-empty-s">The person who set up this job can add one.</div>') + '</div>';
    return html + '</div>';
  }
  // step picker (same steps as everywhere, company words)
  html += '<div class="wtp-steps">' + [{ id: '', label: 'All steps' }].concat(steps.map(function(s){ return { id: s.id, label: typeof wtStepTab === 'function' ? wtStepTab(s.id) : s.label }; })).map(function(s){
    return '<button type="button" class="wtp-step' + (WTP.ph === s.id ? ' on' : '') + '" onclick="WTP.ph=\'' + s.id + '\';wtPlanRerender()">' + escHtml(s.label) + '</button>';
  }).join('') + '</div>';
  html += wtPlanLegendHTML();
  if (can) {
    html += '<div class="wtp-tools">' +
      '<button type="button" class="btn ' + (WTP.place ? 'btn-primary' : 'btn-outline') + ' btn-sm" onclick="wtPlanTogglePlace()">' + (WTP.place ? '✓ Done placing' : '📍 Place unit dots') + '</button>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="wtPlanCopyOpen(\'' + f.id + '\')">⧉ Use on other floors</button>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="wtPlanAddDrawing(\'' + f.id + '\')">Replace drawing</button>' +
      '<button type="button" class="btn btn-outline btn-sm wtp-danger" onclick="wtPlanRemove(\'' + f.id + '\')">Remove drawing</button>' +
      '<span class="wtp-count">' + pinned + ' of ' + rooms.length + ' units placed</span></div>';
  } else {
    html += '<div class="wtp-count">' + pinned + ' of ' + rooms.length + ' units placed' + (pinned < rooms.length ? ' — the person who set up the job places the rest' : '') + '</div>';
  }
  if (WTP.place && can) {
    var pick = rooms.find(function(r){ return r.id === WTP.pick; });
    html += '<div class="wtp-place-help" data-wtp-help>' + (pick ? 'Tap where <b>' + escHtml(pick.room_number || pick.name) + '</b> is on the drawing' + (wtPlanIsPinned(pick) ? ' (or drag its dot) · <button type="button" class="jb-link wt-link" onclick="wtPlanUnpin()">Remove its dot</button>' : '') :
      (pinned === rooms.length ? 'Every unit on this floor is placed. Drag a dot to move it, or tap one to pick it.' : 'Pick a unit below.')) + '</div>';
    html += '<div class="wtp-units">' + rooms.map(function(r){
      return '<button type="button" class="wtp-unit' + (wtPlanIsPinned(r) ? ' done' : '') + (WTP.pick === r.id ? ' on' : '') + '" onclick="wtPlanPick(\'' + r.id + '\')">' +
        escHtml(r.room_number || r.name || '?') + (wtPlanIsPinned(r) ? ' ✓' : '') + '</button>';
    }).join('') + '</div>';
  }
  html += wtPlanViewerHTML(d, f, 'tab');
  html += '<div class="wtp-hint">' + (WTP.place && can ? 'Scroll or pinch to zoom in for small units.' : 'Tap a dot to open that unit. Scroll, pinch or use ＋ to zoom; drag to move around.') + '</div>';
  return html + '</div>';
}
function wtPlanPickFloor(id) { WTP.floorId = id; WTP.place = false; WTP.pick = null; wtPlanRerender(); }

function wtPlanRerender() {
  if (WTP.overlay) { wtPlanDrawOverlay(); return; }
  var el = document.getElementById('wt-dash-content');
  if (el && WT.dashTab === 'plan') { el.innerHTML = wtPlanTabHTML(); wtPlanHydrate(el); }
}

// ─── Field View: the floor's drawing, full screen, coloured by the step picked there ──────────────
function wtPlanFieldButton(d, floorId) {
  return wtPlanOf(d, floorId) ? ' <button type="button" class="wt-board-planbtn" onclick="event.stopPropagation();wtPlanOpenOverlay(\'' + floorId + '\')" aria-label="Open the floor plan">🗺 Plan</button>' : '';
}
function wtPlanOpenOverlay(floorId) { WTP.overlay = floorId; wtPlanDrawOverlay(); }
function wtPlanCloseOverlay() { WTP.overlay = null; var o = document.getElementById('wtp-overlay'); if (o) o.remove(); }
function wtPlanDrawOverlay() {
  var d = wtProjData(), f = (d.floors || []).find(function(x){ return x.id === WTP.overlay; });
  if (!f || !wtPlanOf(d, f.id)) { wtPlanCloseOverlay(); return; }
  var o = document.getElementById('wtp-overlay');
  if (!o) { o = document.createElement('div'); o.id = 'wtp-overlay'; o.className = 'wtp-overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); document.body.appendChild(o); }
  var ph = (typeof wtFieldPhaseFilter === 'function') ? wtFieldPhaseFilter() : '';
  var phLabel = ph ? ((typeof wtStepTab === 'function') ? wtStepTab(ph) : ph) : 'All steps';
  o.setAttribute('aria-label', 'Floor plan of ' + wtPlanFloorLabel(d, f));
  o.innerHTML = '<div class="wtp-ov-head"><div><b>🗺 ' + escHtml(wtPlanFloorLabel(d, f)) + '</b> <span class="wtp-ov-sub">' + escHtml(phLabel) + '</span></div>' +
    '<button type="button" class="btn btn-outline btn-sm" onclick="wtPlanCloseOverlay()">✕ Close</button></div>' +
    wtPlanLegendHTML() + wtPlanViewerHTML(d, f, 'field') + '<div class="wtp-hint">Tap a dot to open that unit. Pinch to zoom.</div>';
  wtPlanHydrate(o);
}

// ─── adding a drawing: a PDF page or a picture → one JPEG (long edge ≤ 3000 px) ──────────────────
function wtPlanAddDrawing(floorId) {
  if (typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  var inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/pdf,image/*'; inp.style.display = 'none';
  inp.onchange = function(){ var file = inp.files && inp.files[0]; inp.remove(); if (file) wtPlanFromFile(floorId, file); };
  document.body.appendChild(inp); inp.click();
}
async function wtPlanFromFile(floorId, file) {
  if (WTP.busy) return;
  try {
    var isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name || '');
    if (isPdf) {
      showToast('Opening the PDF…', 'info', 3000);
      var lib = await _voipEnsurePdfLib();
      var pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      var page = pdf.numPages > 1 ? await wtPlanChoosePage(pdf, file.name) : 1;
      if (!page) return;
      var pg = await pdf.getPage(page), vp1 = pg.getViewport({ scale: 1 });
      var sc = Math.min(WTP_MAX_EDGE / Math.max(vp1.width, vp1.height), 6);
      var vp = pg.getViewport({ scale: sc }), cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      await wtPlanStore(floorId, cv, file.name, page);
    } else {
      var bmp = await createImageBitmap(file);
      var k = Math.min(1, WTP_MAX_EDGE / Math.max(bmp.width, bmp.height));
      var c2 = document.createElement('canvas'); c2.width = Math.round(bmp.width * k); c2.height = Math.round(bmp.height * k);
      var x2 = c2.getContext('2d'); x2.fillStyle = '#fff'; x2.fillRect(0, 0, c2.width, c2.height); x2.drawImage(bmp, 0, 0, c2.width, c2.height);
      await wtPlanStore(floorId, c2, file.name, null);
    }
  } catch (e) {
    showToast('The drawing could not be added: ' + (e && e.message || e), 'error', 9000);
  }
}
// Pick the page of a multi-page PDF (thumbnails of the first 40 pages, or type a number)
function wtPlanChoosePage(pdf, name) {
  return new Promise(function(resolve){
    var n = pdf.numPages, shown = Math.min(n, 40), done = false;
    var o = document.createElement('div'); o.className = 'wtp-overlay wtp-pages'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Pick the page');
    o.innerHTML = '<div class="wtp-ov-head"><div><b>Which page is this floor?</b> <span class="wtp-ov-sub">' + escHtml(name || '') + ' · ' + n + ' pages</span></div>' +
      '<button type="button" class="btn btn-outline btn-sm" data-wtp-cancel>Cancel</button></div>' +
      '<div class="wtp-page-num"><label for="wtp-pg">Page</label> <input id="wtp-pg" type="number" min="1" max="' + n + '" value="1" inputmode="numeric"> <button type="button" class="btn btn-primary btn-sm" data-wtp-use>Use this page</button></div>' +
      '<div class="wtp-thumbs">' + Array.apply(null, Array(shown)).map(function(_, i){ return '<button type="button" class="wtp-thumb" data-wtp-page="' + (i + 1) + '"><canvas></canvas><span>Page ' + (i + 1) + '</span></button>'; }).join('') + '</div>' +
      (n > shown ? '<div class="wtp-hint">Showing the first ' + shown + ' pages — type a page number for later ones.</div>' : '');
    document.body.appendChild(o);
    var finish = function(v){ if (done) return; done = true; o.remove(); resolve(v); };
    o.querySelector('[data-wtp-cancel]').onclick = function(){ finish(null); };
    o.querySelector('[data-wtp-use]').onclick = function(){ var v = parseInt(o.querySelector('#wtp-pg').value, 10); if (v >= 1 && v <= n) finish(v); else showToast('Pick a page from 1 to ' + n, 'warning'); };
    Array.prototype.forEach.call(o.querySelectorAll('[data-wtp-page]'), function(b){ b.onclick = function(){ finish(parseInt(b.getAttribute('data-wtp-page'), 10)); }; });
    (async function(){
      for (var i = 1; i <= shown && !done; i++) {
        try {
          var pg = await pdf.getPage(i), vp1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 220 / Math.max(vp1.width, vp1.height) });
          var cv = o.querySelector('[data-wtp-page="' + i + '"] canvas'); if (!cv) break;
          cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        } catch (e) { /* a thumbnail that won't draw still leaves its button */ }
      }
    })();
  });
}
async function wtPlanStore(floorId, canvas, srcName, srcPage) {
  var d = wtProjData(), projId = WT.proj && WT.proj.id; if (!projId) return;
  WTP.busy = true;
  try {
    showToast('Saving the drawing…', 'info', 4000);
    var blob = await new Promise(function(res){ canvas.toBlob(res, 'image/jpeg', 0.85); });
    if (!blob) throw new Error('the picture could not be made');
    var path = 'wt-plans/' + projId + '/' + floorId + '-' + Date.now() + '.jpg';
    var up = await _sb.storage.from('job-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
    if (up.error) throw up.error;
    var row = { project_id: projId, floor_id: floorId, image_path: path, width: canvas.width, height: canvas.height, source_name: srcName || null, source_page: srcPage || null };
    var res = await _sb.from('wt_floor_plans').upsert(row, { onConflict: 'floor_id' }).select();
    var saved = _wtMustChange(res, 'the drawing')[0];
    d.plans = (d.plans || []).filter(function(p){ return p.floor_id !== floorId; }).concat([saved]);
    WTP.floorId = floorId; WTP.view = {};
    var pinned = wtPlanRooms(d, floorId).filter(wtPlanIsPinned).length;
    showToast(pinned ? 'Drawing saved. The ' + pinned + ' dots already placed stayed where they were — check them.' : 'Drawing saved. Now tap 📍 Place unit dots.', 'success', 7000);
    wtPlanRerender();
  } finally { WTP.busy = false; }
}
async function wtPlanRemove(floorId) {
  if (typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  var d = wtProjData(), f = (d.floors || []).find(function(x){ return x.id === floorId; });
  var ok = await showConfirm('Remove the drawing from ' + (f ? wtPlanFloorLabel(d, f) : 'this floor') + '? The unit dots are kept, so adding the same drawing again puts them back.', { title: 'Remove drawing', okLabel: 'Remove drawing', danger: true });
  if (!ok) return;
  try {
    _wtMustChange(await _sb.from('wt_floor_plans').delete().eq('floor_id', floorId).eq('project_id', WT.proj.id).select('id'), 'removing the drawing');
    d.plans = (d.plans || []).filter(function(p){ return p.floor_id !== floorId; });
    WTP.place = false; WTP.pick = null;
    showToast('Drawing removed', 'success'); wtPlanRerender();
  } catch (e) { showToast('Not removed: ' + (e.message || e), 'error', 8000); }
}

// ─── one drawing for several floors, dots copied by unit number ──────────────
// A unit's number without its floor's number in front: 305 on floor 3 → "05"; anything else is kept whole.
function wtPlanUnitKey(r, f) {
  var n = String((r && (r.room_number || r.name)) || '').trim(), fn = f && f.floor_number != null ? String(f.floor_number) : '';
  return (fn && n.length > fn.length && n.indexOf(fn) === 0) ? n.slice(fn.length) : n;
}
// Which target units get which dot: matched by that key; returns { moves:[{room, x, y}], missed:[room] }
function wtPlanMatchPins(d, srcFloor, dstFloor) {
  var byKey = {};
  wtPlanRooms(d, srcFloor.id).filter(wtPlanIsPinned).forEach(function(r){ byKey[wtPlanUnitKey(r, srcFloor)] = r; });
  var moves = [], missed = [];
  wtPlanRooms(d, dstFloor.id).forEach(function(r){
    var s = byKey[wtPlanUnitKey(r, dstFloor)];
    if (s) moves.push({ room: r, x: Number(s.pin_x), y: Number(s.pin_y) }); else missed.push(r);
  });
  return { moves: moves, missed: missed };
}
function wtPlanCopyOpen(srcFloorId) {
  if (typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  var d = wtProjData(), src = (d.floors || []).find(function(f){ return f.id === srcFloorId; }); if (!src) return;
  var others = wtPlanFloors(d).filter(function(f){ return f.id !== srcFloorId; });
  if (!others.length) { showToast('This job has only one floor', 'info'); return; }
  var body = '<p style="margin:0 0 10px">Use the drawing of <b>' + escHtml(wtPlanFloorLabel(d, src)) + '</b> on these floors too. Dots are copied to units with the same number on each floor (' +
    escHtml((wtPlanRooms(d, src.id)[0] || {}).room_number || '101') + ' → the same unit one floor up).</p>' +
    '<div class="wtp-copy-list">' + others.map(function(f){
      var m = wtPlanMatchPins(d, src, f), has = wtPlanOf(d, f.id);
      return '<label class="wtp-copy-row"><input type="checkbox" data-wtp-copy="' + f.id + '"' + (has ? '' : ' checked') + '> <b>' + escHtml(wtPlanFloorLabel(d, f)) + '</b> ' +
        '<span>' + m.moves.length + ' of ' + wtPlanRooms(d, f.id).length + ' units matched' + (has ? ' · has its own drawing now (it would be replaced)' : '') + '</span></label>';
    }).join('') + '</div>';
  var html = '<div class="modal-overlay open" id="wtp-copy-modal" style="display:flex"><div class="modal" style="max-width:560px;width:94vw"><div class="modal-head"><h3>⧉ Use this drawing on other floors</h3>' +
    '<button type="button" class="btn-icon" onclick="document.getElementById(\'wtp-copy-modal\').remove()" aria-label="Close">✕</button></div>' +
    '<div style="padding:16px">' + body + '</div><div class="modal-foot" style="display:flex;justify-content:flex-end;gap:8px;padding:12px 16px">' +
    '<button type="button" class="btn btn-outline" onclick="document.getElementById(\'wtp-copy-modal\').remove()">Cancel</button>' +
    '<button type="button" class="btn btn-primary" data-save-main onclick="wtPlanCopyRun(\'' + srcFloorId + '\')">Copy</button></div></div></div>';
  var old = document.getElementById('wtp-copy-modal'); if (old) old.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}
// From an empty floor: pick which floor's drawing to use (the first floor with a drawing in the same building, else any)
function wtPlanCopyFromOpen(dstFloorId) {
  var d = wtProjData(), dst = (d.floors || []).find(function(f){ return f.id === dstFloorId; }); if (!dst) return;
  var withPlan = wtPlanFloors(d).filter(function(f){ return wtPlanOf(d, f.id); });
  var src = withPlan.find(function(f){ return f.building_id === dst.building_id; }) || withPlan[0];
  if (!src) return;
  wtPlanCopyOpen(src.id);
}
async function wtPlanCopyRun(srcFloorId) {
  if (typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  var d = wtProjData(), src = (d.floors || []).find(function(f){ return f.id === srcFloorId; }), plan = wtPlanOf(d, srcFloorId);
  var modal = document.getElementById('wtp-copy-modal');
  var ids = modal ? Array.prototype.map.call(modal.querySelectorAll('[data-wtp-copy]:checked'), function(c){ return c.getAttribute('data-wtp-copy'); }) : [];
  if (!src || !plan || !ids.length) { if (modal) modal.remove(); return; }
  var btn = modal.querySelector('[data-save-main]'); if (btn) { btn.disabled = true; btn.textContent = 'Copying…'; }
  var placed = 0, missed = [], failed = [];
  for (var i = 0; i < ids.length; i++) {
    var f = (d.floors || []).find(function(x){ return x.id === ids[i]; }); if (!f) continue;
    try {
      var res = await _sb.from('wt_floor_plans').upsert({ project_id: WT.proj.id, floor_id: f.id, image_path: plan.image_path, width: plan.width, height: plan.height,
        source_name: plan.source_name, source_page: plan.source_page }, { onConflict: 'floor_id' }).select();
      var saved = _wtMustChange(res, 'the drawing')[0];
      d.plans = (d.plans || []).filter(function(p){ return p.floor_id !== f.id; }).concat([saved]);
      var m = wtPlanMatchPins(d, src, f);
      for (var j = 0; j < m.moves.length; j++) {
        var mv = m.moves[j];
        _wtMustChange(await _sb.from('wt_rooms').update({ pin_x: mv.x, pin_y: mv.y }).eq('id', mv.room.id).select('id'), 'a dot');
        mv.room.pin_x = mv.x; mv.room.pin_y = mv.y; placed++;
      }
      m.missed.forEach(function(r){ missed.push(wtPlanFloorLabel(d, f) + ' ' + (r.room_number || r.name)); });
    } catch (e) { failed.push(wtPlanFloorLabel(d, f) + ' (' + (e.message || e) + ')'); }
  }
  if (modal) modal.remove();
  var msg = 'Drawing used on ' + (ids.length - failed.length) + ' floor' + (ids.length - failed.length === 1 ? '' : 's') + ', ' + placed + ' dots placed.';
  if (missed.length) msg += ' Not matched (place by hand): ' + missed.slice(0, 12).join(', ') + (missed.length > 12 ? ' and ' + (missed.length - 12) + ' more' : '') + '.';
  if (failed.length) msg += ' Not saved: ' + failed.join('; ') + '.';
  showToast(msg, failed.length ? 'error' : (missed.length ? 'warning' : 'success'), 12000);
  wtPlanRerender();
}

// ─── the progress report: one page per floor with a drawing ──────────────────
// The picture is drawn here with its dots (the PDF maker can't load an outside link), cached until the job changes.
var WTP_RPT_FILL = { none: '#ffffff', some: '#fff3c4', all: '#c8e6c9' }, WTP_RPT_LINE = { none: '#78909c', some: '#f9a825', all: '#2e7d32' };
function _wtpRptSig(d) {
  var co = d.checkoffs || [];
  var last = co.reduce(function(a, c){ var t = c.updated_at || c.confirmed_at || c.checked_at || ''; return t > a ? t : a; }, '');
  return [(d.plans || []).map(function(p){ return p.floor_id + p.image_path; }).join(','), (d.rooms || []).filter(wtPlanIsPinned).map(function(r){ return r.id + r.pin_x + r.pin_y; }).join(','), co.length, last].join('|');
}
function wtPlanReportReady(proj, d) {
  var c = WTP.rpt[proj && proj.id];
  return (c && c.sig === _wtpRptSig(d)) ? c.pages : null;
}
async function wtPlanReportPages(proj, d) {
  if (!proj || !(d.plans || []).length) return [];
  var ready = wtPlanReportReady(proj, d); if (ready) return ready;
  var sig = _wtpRptSig(d), pages = [];
  var floors = wtPlanFloors(d).filter(function(f){ return wtPlanOf(d, f.id); });
  var bmps = {};
  for (var i = 0; i < floors.length; i++) {
    var f = floors[i], plan = wtPlanOf(d, f.id);
    try {
      if (!bmps[plan.image_path]) {
        var dl = await _sb.storage.from('job-photos').download(plan.image_path);
        if (dl.error || !dl.data) throw (dl.error || new Error('no picture'));
        bmps[plan.image_path] = await createImageBitmap(dl.data);
      }
      var bmp = bmps[plan.image_path], W = 1400, k = W / bmp.width, H = Math.round(bmp.height * k);
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); cx.drawImage(bmp, 0, 0, W, H);
      var rad = Math.max(18, Math.round(W / 52));
      wtPlanRooms(d, f.id).filter(wtPlanIsPinned).forEach(function(r){
        var pc = wtPlanPinClass(d, r, ''), st = pc.st.state, x = Number(r.pin_x) * W, y = Number(r.pin_y) * H;
        cx.beginPath(); cx.arc(x, y, rad, 0, Math.PI * 2); cx.fillStyle = WTP_RPT_FILL[st]; cx.fill();
        cx.lineWidth = 4; cx.strokeStyle = WTP_RPT_LINE[st];
        cx.setLineDash(st === 'all' && pc.st.conf < pc.st.done ? [7, 5] : []); cx.stroke(); cx.setLineDash([]);
        cx.fillStyle = '#0d1b2a'; cx.font = 'bold ' + Math.round(rad * 0.8) + 'px Arial'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
        cx.fillText(String(r.room_number || r.name || ''), x, y);
      });
      pages.push({ label: wtPlanFloorLabel(d, f), src: cv.toDataURL('image/jpeg', 0.82), w: W, h: H,
        placed: wtPlanRooms(d, f.id).filter(wtPlanIsPinned).length, units: wtPlanRooms(d, f.id).length });
    } catch (e) { pages.push({ label: wtPlanFloorLabel(d, f), error: String(e && e.message || e) }); }
  }
  WTP.rpt[proj.id] = { sig: sig, pages: pages };
  return pages;
}
function wtPlanReportHTML(pages) {
  if (!pages || !pages.length) return '';
  var e = (typeof _wtRptE === 'function') ? _wtRptE : escHtml;
  var key = function(fill, line, dash, t){ return '<span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px"><span style="display:inline-block;width:13px;height:13px;border-radius:50%;background:' + fill + ';border:2px ' + (dash ? 'dashed' : 'solid') + ' ' + line + '"></span>' + e(t) + '</span>'; };
  var w = function(k, s){ return typeof wtWord === 'function' ? wtWord(k) : s; };
  var legend = '<div style="font-size:11px;color:#4a5568;margin:4px 0 8px">' + key('#fff', '#78909c', false, 'Not started') + key('#fff3c4', '#f9a825', false, 'In progress') +
    key('#c8e6c9', '#2e7d32', true, w('done', 'Done') + ', waiting') + key('#c8e6c9', '#2e7d32', false, w('confirmed', 'Confirmed')) + '</div>';
  return pages.map(function(p){
    var box = p.error ? '<div style="padding:30px;border:1px dashed #d9dee6;color:#4a5568;font-size:12px">The drawing could not be loaded for this report (' + e(p.error) + ').</div>'
      : (function(){ var maxW = 720, maxH = 850, s = Math.min(maxW / p.w, maxH / p.h); return '<img src="' + p.src + '" alt="Floor plan ' + e(p.label) + '" style="display:block;width:' + Math.round(p.w * s) + 'px;height:' + Math.round(p.h * s) + 'px;border:1px solid #d9dee6">'; })();
    return '<div data-pb-keep data-wtp-rpt-page style="width:816px;box-sizing:border-box;padding:28px 48px 20px;font-family:Arial,Helvetica,sans-serif;color:#1a202c;background:#fff">' +
      '<div style="font-size:10px;font-weight:700;letter-spacing:.08em;color:#5b6575;text-transform:uppercase">Floor plan</div>' +
      '<div style="font-size:17px;font-weight:800;color:#1b3a63;margin:2px 0">' + e(p.label) + '</div>' + legend + box +
      (p.error ? '' : '<div style="font-size:10.5px;color:#5b6575;margin-top:6px">' + p.placed + ' of ' + p.units + ' units marked · all steps</div>') + '</div>';
  }).join('');
}

// ─── styles ──────────────────────────────────────────────────────────────────
(function(){
  if (typeof document === 'undefined' || document.getElementById('wtp-css')) return;
  var css = '' +
    '.wtp-card{padding:14px}' +
    '.wtp-floors{display:flex;flex-wrap:wrap;gap:6px}.wtp-fbtn{min-height:38px;padding:0 12px;border:2px solid #cfd8dc;border-radius:8px;background:#fff;color:#37474f;font:inherit;font-size:13px;font-weight:700;cursor:pointer}' +
    '.wtp-fbtn.has{border-color:#90caf9}.wtp-fbtn.on{background:#1565c0;border-color:#1565c0;color:#fff}' +
    '.wtp-sub{font-size:12px;color:#546e7a;margin:6px 0 10px}' +
    '.wtp-empty{border:2px dashed #cfd8dc;border-radius:12px;padding:26px 16px;text-align:center}.wtp-empty-t{font-size:16px;font-weight:800;color:#263238;margin-bottom:6px}.wtp-empty-s{font-size:13px;color:#546e7a;margin:0 auto 14px;max-width:460px}' +
    '.wtp-steps{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.wtp-step{min-height:36px;padding:0 12px;border:2px solid #e0e0e0;border-radius:18px;background:#fff;color:#546e7a;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}.wtp-step.on{border-color:#1565c0;background:#e3f2fd;color:#1565c0}' +
    '.wtp-legend{font-size:12px;color:#546e7a;display:flex;flex-wrap:wrap;align-items:center;gap:2px;margin-bottom:8px}' +
    '.wtp-key{display:inline-block;width:14px;height:14px;border-radius:4px;border:2px dashed #2e7d32;background:#c8e6c9;margin-left:6px}' +
    '.wtp-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px}.wtp-count{font-size:12.5px;color:#546e7a;font-weight:700}.wtp-danger{color:#c62828!important}' +
    '.wtp-place-help{background:#fff8e1;border:1px solid #ffe082;border-radius:8px;padding:8px 12px;font-size:13px;margin-bottom:8px}' +
    '.wtp-units{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;max-height:150px;overflow:auto}.wtp-unit{min-height:36px;min-width:52px;padding:0 10px;border:2px solid #b0bec5;border-radius:8px;background:#fff;font:inherit;font-weight:800;cursor:pointer}' +
    '.wtp-unit.done{border-color:#81c784;color:#2e7d32}.wtp-unit.on{background:#1565c0;border-color:#1565c0;color:#fff}' +
    '.wtp-stage{position:relative;margin:0 auto;overflow:hidden;border:1px solid #cfd8dc;border-radius:10px;background:#f5f7f9;touch-action:none;user-select:none;-webkit-user-select:none}' +
    '.wtp-stage.placing{cursor:crosshair;outline:3px solid #ffb300;outline-offset:-3px}' +
    '.wtp-canvas{position:absolute;inset:0;transform-origin:0 0}.wtp-img{display:block;width:100%;height:100%;object-fit:contain;pointer-events:none}' +
    '.wtp-pin{position:absolute;transform:translate(-50%,-50%) scale(var(--wtp-k,1));min-width:34px;height:34px;padding:0 6px;border-radius:17px;border:3px solid #78909c;background:#fff;color:#0d1b2a;font:inherit;font-size:12px;line-height:1;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.35)}' +
    '.wtp-pin b{font-weight:800}.wtp-pin i{position:absolute;top:100%;margin-top:2px;font-style:normal;font-size:10px;font-weight:800;color:#6a1b9a;background:rgba(255,255,255,.85);border-radius:4px;padding:0 3px;white-space:nowrap}' +
    '.wtp-pin.some{background:#fff3c4;border-color:#f9a825}.wtp-pin.all{background:#c8e6c9;border-color:#2e7d32}.wtp-pin.all.waiting{border-style:dashed}.wtp-pin.all.confirmed{border-style:solid}' +
    '.wtp-pin.handed{box-shadow:0 0 0 3px #ffb74d,0 1px 4px rgba(0,0,0,.35)}.wtp-pin.picked{box-shadow:0 0 0 4px #1565c0,0 1px 4px rgba(0,0,0,.35)}' +
    '.wtp-zoom{position:absolute;right:8px;top:8px;display:flex;flex-direction:column;gap:4px;z-index:2}.wtp-zoom button{width:40px;height:40px;border-radius:8px;border:1px solid #b0bec5;background:#fff;font-size:18px;font-weight:800;cursor:pointer;color:#263238}' +
    '.wtp-loading{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;border-radius:8px;padding:8px 14px;font-size:13px;color:#546e7a;box-shadow:0 1px 4px rgba(0,0,0,.15)}' +
    '.wtp-hint{font-size:12px;color:#78909c;margin-top:6px}' +
    '.wtp-overlay{position:fixed;inset:0;z-index:9000;background:#fff;display:flex;flex-direction:column;padding:10px 12px calc(10px + env(safe-area-inset-bottom));box-sizing:border-box;overflow:auto}' +
    '.wtp-overlay{--wtp-maxh:calc(100vh - 150px)}.wtp-overlay .wtp-stage{flex:0 0 auto}.wtp-ov-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}.wtp-ov-sub{font-size:12px;color:#546e7a;font-weight:700}' +
    '.wtp-page-num{display:flex;align-items:center;gap:8px;margin:6px 0 10px}.wtp-page-num input{width:90px;min-height:38px}' +
    '.wtp-thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}.wtp-thumb{display:flex;flex-direction:column;align-items:center;gap:4px;border:2px solid #e0e0e0;border-radius:8px;background:#fff;padding:6px;cursor:pointer;font:inherit;font-size:12px;font-weight:700}' +
    '.wtp-thumb:hover{border-color:#1565c0}.wtp-thumb canvas{max-width:100%;height:auto;background:#f5f5f5}' +
    '.wtp-copy-list{display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow:auto}.wtp-copy-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px;border:1px solid #e0e0e0;border-radius:8px;font-size:13px;cursor:pointer}' +
    '.wtp-copy-row input{width:18px;height:18px;min-height:0}.wtp-copy-row span{color:#546e7a;font-size:12px}' +
    '.wt-board-planbtn{margin-left:8px;min-height:32px;padding:0 10px;border:2px solid #90caf9;border-radius:8px;background:#e3f2fd;color:#1565c0;font:inherit;font-size:12px;font-weight:800;cursor:pointer}' +
    '@media (max-width:700px){.wtp-card{--wtp-maxh:62vh}.wtp-tools .btn{flex:1 1 auto}.wtp-pin{min-width:28px;height:28px;border-radius:14px;font-size:10.5px;border-width:2px}}' +
    'body.dark-mode .wtp-fbtn,body.dark-mode .wtp-step,body.dark-mode .wtp-unit,body.dark-mode .wtp-zoom button,body.dark-mode .wtp-thumb{background:#252525!important;color:#e9eef3!important;border-color:#607d8b!important}' +
    'body.dark-mode .wtp-fbtn.on,body.dark-mode .wtp-unit.on{background:#1565c0!important;border-color:#1565c0!important;color:#fff!important}body.dark-mode .wtp-step.on{background:#0d3c6e!important;color:#bbdefb!important;border-color:#64b5f6!important}' +
    'body.dark-mode .wtp-stage{background:#1e1e1e;border-color:#455a64}body.dark-mode .wtp-place-help{background:#4a3c0f;border-color:#f9a825;color:#fff3c4}' +
    'body.dark-mode .wtp-overlay{background:#121212;color:#e9eef3}body.dark-mode .wtp-empty{border-color:#455a64}body.dark-mode .wtp-empty-t{color:#e9eef3}body.dark-mode .wtp-sub,body.dark-mode .wtp-empty-s,body.dark-mode .wtp-legend,body.dark-mode .wtp-count,body.dark-mode .wtp-ov-sub{color:#b0bec5}' +
    'body.dark-mode .wtp-loading{background:#252525;color:#b0bec5}body.dark-mode .wtp-copy-row{border-color:#455a64}body.dark-mode .wt-board-planbtn{background:#0d3c6e!important;color:#bbdefb!important;border-color:#64b5f6!important}';
  var s = document.createElement('style'); s.id = 'wtp-css'; s.textContent = css; document.head.appendChild(s);
})();
