// ============================================================
// END PHASE 3
// ============================================================
// r678: dark mode belongs to THIS device, not the company. It was saved in the shared company settings, so one person's
// toggle switched everyone (prod snapshot 12/18 shows it flipping). Kept per device, per environment.
function _darkKey(){ return (typeof _envKey === 'function') ? _envKey('probid_dark') : 'probid_dark'; }
function toggleDarkMode() {
  var isDark = document.body.classList.toggle('dark-mode');
  try { localStorage.setItem(_darkKey(), isDark ? '1' : '0'); } catch(e){}
  var btn = document.getElementById('dark-mode-btn');
  if (btn) btn.textContent = isDark ? '☀️' : '🌙';
  if (btn) btn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
}

function applyDarkMode() {
  var isDark = false, mine = null;
  try { mine = localStorage.getItem(_darkKey()); } catch(e){}
  if (mine === '1' || mine === '0') isDark = (mine === '1');
  else isDark = !!(DB.settings && DB.settings.darkMode);   // before r678: the old shared value, until this device chooses
  if (isDark) {
    document.body.classList.add('dark-mode');
    var btn = document.getElementById('dark-mode-btn');
    if (btn) { btn.textContent='☀️'; btn.title='Switch to light mode'; }
  }
}

// ============================================================
// PHASE 2 — IN-APP NOTIFICATION SYSTEM
// ============================================================
var _notifications = [];

function addNotification(type, title, body, action) {
  var notif = {
    id:        'n-'+Date.now(),
    type:      type,   // 'assignment'|'lunch'|'item_reopened'|'eod'|'message'|'absence'
    title:     title,
    body:      body,
    action:    action||null,
    time:      new Date().toISOString(),
    read:      false
  };
  _notifications.unshift(notif);
  // Keep last 50
  if (_notifications.length > 50) _notifications = _notifications.slice(0,50);
  updateNotifBadge();
  renderNotifPanel();
  // Also show as toast for urgent types
  if (type==='item_reopened'||type==='absence'||type==='message'||type==='expense_logged'||type==='low_stock'||type==='clockin_anomaly') {
    showToast('🔔 '+title, 'info', 5000);
  }
}

// Push a notification to the CLOUD feed for every office user (owner/manager/back_office),
// so alerts actually reach the office on their own devices — addNotification() above is
// local-only (the bell on the current browser) and never reached anyone else.
// Recipients come from the `profiles` table (id = auth user id, the value wt_notifications
// is read by), NOT DB.team — team records don't carry the auth user_id in this data, so
// targeting off them notifies no one. De-dupes by id and (by default) skips the person who
// triggered it. Async + fire-and-forget at the call sites.
async function notifyOfficeCloud(type, title, message, excludeSelf, refModule, refId) {
  if (!window._sb) return;
  var meId = (window._currentUser && _currentUser.id) || null;
  try {
    // NB: role is a Postgres enum — 'office' is only a client-side legacy alias and is NOT a
    // valid enum value; including it makes the whole query error out. Use enum values only.
    var r = await _sb.from('profiles').select('id,full_name,role,is_active')
      .in('role', ['owner','manager','back_office'])
      .eq('is_active', true);
    if (r.error) throw r.error;
    var seen = {};
    (r.data||[]).forEach(function(p){
      if (!p.id || seen[p.id]) return;
      if (excludeSelf!==false && meId && p.id===meId) return;
      seen[p.id] = 1;
      _sb.from('wt_notifications').insert({
        user_id:    p.id,
        user_name:  p.full_name,
        type:       type,
        title:      title,
        message:    message,
        project_id: null,
        ref_module: refModule||null, ref_id: refId||null,   // r276 — optional deep-link target
      }).then(function(){}, function(e){ console.warn('[notifyOfficeCloud insert]', (e&&e.message)||e); });
    });
  } catch(e){ console.warn('[notifyOfficeCloud]', (e&&e.message)||e); }
}
window.notifyOfficeCloud = notifyOfficeCloud;

function updateNotifBadge() {
  var localUnread = (_notifications||[]).filter(function(n){ return !n.read; }).length;
  var remoteUnread = (WT.notifications||[]).filter(function(n){ return !n.read; }).length;
  var unread = localUnread + remoteUnread;
  var badge = document.getElementById('notif-badge');
  if (!badge) return;
  badge.style.display = unread > 0 ? 'flex' : 'none';
  badge.textContent = unread > 9 ? '9+' : String(unread);
}

function toggleNotifPanel() {
  var panel = document.getElementById('notif-panel');
  if (!panel) return;
  var isOpen = panel.classList.toggle('open');
  if (isOpen) { renderNotifPanel(); wtLoadNotifFeed(60, renderNotifPanel); }   // r206 — pull read+unread history on open
  // Close on outside click
  if (isOpen) {
    setTimeout(function(){
      document.addEventListener('click', function closePanel(e){
        if (!panel.contains(e.target) && e.target.id!=='notif-bell-wrap') {
          panel.classList.remove('open');
          document.removeEventListener('click', closePanel);
        }
      });
    }, 10);
  }
}

var WT_NOTIF_ICONS = {
  assignment:    '🏗',
  confirmed:     '✅',
  rejected:      '↩',
  rework:        '🔄',   // r671: "Rework assigned to you"
  flag_resolved: '🚩',
  assignment_wo: '📋',
  // legacy local types
  lunch:'🍽', item_reopened:'🔄', eod:'📊', message:'💬', absence:'🚨', confirm:'✅',
  // engine / rule types
  expense_flagged:'💵', notif_rule:'🔔', quote_approved:'✅', po_received:'📦'
};

function wtGetAllNotifications() {
  // Merge local + Supabase WT notifications, deduped, sorted newest first
  var local = (_notifications||[]).map(function(n){
    return { id:n.id, type:n.type, title:n.title, body:n.body||'',
      time:n.time, read:n.read, source:'local', action:n.action||null,
      project_id:null };
  });
  var remote = (WT.notifications||[]).map(function(n){
    return { id:'wt_'+n.id, type:n.type, title:n.title, body:n.message||'',
      time:n.created_at, read:n.read||false, source:'supabase',
      action:null, project_id:n.project_id||null, item_id:n.item_id||null,
      ref_module:n.ref_module||null, ref_id:n.ref_id||null,   // r145 — deep-link target
      raw_id:n.id };
  });
  var all = local.concat(remote);
  all.sort(function(a,b){ return new Date(b.time)-new Date(a.time); });
  return all;
}

// r471: the bell panel has two tabs — New (unread) and All (recent) — and groups rows by day.
var _notifPanelTab = 'new';
function wtNotifPanelTab(t){ _notifPanelTab = (t === 'all') ? 'all' : 'new'; renderNotifPanel(); }
window.wtNotifPanelTab = wtNotifPanelTab;
function _notifDayLabel(t){
  var d = new Date(t); if (isNaN(d)) return 'Earlier';
  var now = new Date(), sod = function(x){ return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  var diff = Math.round((sod(now) - sod(d)) / 86400000);
  if (diff <= 0) return 'Today'; if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
}
function _notifByDayHTML(items){
  var out = '', last = null;
  items.forEach(function(n){ var l = _notifDayLabel(n.time); if (l !== last) { out += '<div class="notif-sec">' + escHtml(l) + '</div>'; last = l; } out += wtNotifRowHTML(n); });
  return out;
}
function renderNotifPanel() {
  var list = document.getElementById('notif-panel-list'); if(!list) return;
  var all = wtFeedItems();                                 // r206 — read + unread (persistent history)
  var unreadAll = all.filter(function(n){ return !n.read; });
  var tabs = '<div style="display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid #f0f0f0;position:sticky;top:0;background:var(--notif-tabs-bg,#fff);z-index:2">' +
    [['new','New' + (unreadAll.length ? ' (' + unreadAll.length + ')' : '')],['all','All']].map(function(t){
      var on = _notifPanelTab === t[0];
      return '<button type="button" onclick="event.stopPropagation();wtNotifPanelTab(\'' + t[0] + '\')" style="border:1px solid ' + (on?'#1565c0':'#cfd8dc') + ';background:' + (on?'#1565c0':'#fff') + ';color:' + (on?'#fff':'#455a64') + ';border-radius:14px;padding:3px 12px;font-size:12px;font-weight:700;cursor:pointer">' + t[1] + '</button>';
    }).join('') + '</div>';
  var seeAll = '<div class="notif-seeall" onclick="wtOpenNotifPage()">See all notifications'+
    (all.length>15 ? ' ('+all.length+')' : '')+' →</div>';
  var rows = _notifPanelTab === 'all' ? all.slice(0, 15) : unreadAll.slice(0, 15);   // r210 — the bell is a short peek
  if (!rows.length) {
    list.innerHTML = tabs + '<div style="padding:24px;text-align:center;color:#90a4ae;font-size:13px">'+
      '<div style="font-size:28px;margin-bottom:8px">🔔</div>' + (_notifPanelTab === 'all' ? 'No notifications yet.' : 'You\'re all caught up.') + '</div>' + seeAll;
    return;
  }
  list.innerHTML = tabs + _notifByDayHTML(rows) + seeAll;
}

function wtReadNotif(id, source, rawId, projectId, refMod, refId) {
  // Mark local notification as read
  if (source === 'local') {
    var n = _notifications.find(function(x){ return x.id===id; });
    if (n) { n.read=true; }
  }
  // Mark Supabase notification as read
  if (source === 'supabase' && rawId && _sb) {
    _sb.from('wt_notifications').update({read:true}).eq('id',rawId).then(function(){});
    // r145 — drop it from the UNREAD feed so the badge updates immediately.
    if (WT.notifications) { WT.notifications = WT.notifications.filter(function(x){ return x.id!==rawId; }); }
    // r206 — but KEEP it in the history feed, just flip it to read, so it moves NEW→EARLIER instead
    // of vanishing (you can come back and revisit it).
    if (WT.notifFeed) { var _ff = WT.notifFeed.find(function(x){ return x.id===rawId; }); if (_ff) _ff.read = true; }
  }
  updateNotifBadge();
  renderNotifPanel();
  // r145/r276 — deep-link: tapping a notification opens its source. r276 routes on module alone
  // (id optional) so page-level targets (tool, expense) and id-less alerts still land somewhere.
  if (refMod && typeof wtOpenNotifTarget==='function') {
    wtOpenNotifTarget(refMod, refId);
  } else if (projectId) {
    document.getElementById('notif-panel').classList.remove('open');
    var _bi = WT._bellItem; WT._bellItem = null;
    goPage('worktracking');
    setTimeout(function(){
      if (_bi && _bi.iid && typeof wtOpenItemFromBell==='function') wtOpenItemFromBell(projectId, _bi.iid, _bi.type);
      else if (typeof wtOpenProject==='function') wtOpenProject(projectId);
    }, 300);
  }
}

// r671 (Story 10): "Work sent back" opened the project on whatever phase was showing — the tech had to hunt for the
// item. Now the bell opens Field View on that item's phase (the sent-back one; All for a rework) with its unit
// searched, scrolls to it and outlines it for a moment.
async function wtOpenItemFromBell(projectId, itemId, type) {
  WT._restoreTried = true;
  await wtOpenProject(projectId);
  if (!WT.proj || WT.proj.id !== projectId) return;
  var d = wtProjData();
  var item = (d.items||[]).find(function(i){ return i.id===itemId; });
  if (!item) { wtRenderFieldView(); return; }
  var room = (d.rooms||[]).find(function(r){ return r.id===item.room_id; });
  var sent = (d.checkoffs||[]).filter(function(c){ return c.item_id===itemId && c.status==='rejected'; })[0];
  WT._restorePhase = (type === 'rejected' && sent) ? sent.phase : 'all';
  WT.fieldSearch = room ? String(room.room_number || room.name || '') : ''; WT.fieldSearchProj = projectId;
  WT.fieldFloorProj = projectId; WT.fieldFloorChosen = false; WT.fieldFloorFilter = '';
  WT.view = 'dashboard';                         // a fresh draw (not "same screen kept its scroll")
  wtRenderFieldView();
  setTimeout(function(){
    var n = document.querySelector('[data-wt-item="'+itemId+'"]');
    if (n) { n.scrollIntoView({ block:'center' }); n.style.outline = '3px solid #f9a825'; n.style.borderRadius = '10px'; setTimeout(function(){ n.style.outline = ''; }, 2600); }
  }, 60);
}

// r277 — CENTRAL module → deep-link map (the ONE source of truth for "a tapped bell opens its record").
// Adding a module takes exactly ONE entry here, plus a trigger that stamps ref_module on the bell.
// This mapping is shared by EVERY rule of a module, so creating new notification rules never needs any
// wiring. `opener(id)` opens the exact record when an id is present AND an opener exists; otherwise we
// land on the module's page — never a dead tap. Unknown module → no-op (a future module = one line here).
//   NOTE: `job` maps to Work Orders (the live data model is quotes→WOs; the jobs table is frozen).
//   quote → viewQuote (detail shows the customer's change note via _loadSignedApproval).
//   inv → reprintInvoice (opens the invoice editor; r280). ct → openRCDetail (Managed Services contract).
//   contact/customer → openCustomerProfile when the id is a customer.
function _notifModuleMap(){
  var F = function(n){ return (typeof window[n]==='function') ? window[n] : null; };
  return {
    po:       { page:'purchaseorders', opener:_openPOTarget, openEmpty:true },   // r316: 'slip:<id>' / no PO → Packing Slip Inbox
    wo:       { page:'workorders',     opener:F('openWorkOrder') },
    job:      { page:'workorders',     opener:F('openWorkOrder') },   // jobs → work orders (jobs table frozen)
    rfq:      { page:'rfq',            opener:F('openRFQ') },
    quote:    { page:'quotes',         opener:_openQuoteTarget },     // r473: waits for a quote not on this device yet (was viewQuote → silent no-op)
    inv:      { page:'invoices',       opener:F('reprintInvoice') },  // r280 — opens the invoice editor (reprintInvoice has a fetch-by-id fallback for not-in-memory ids)
    ct:       { page:'recurring',       opener:F('openRCDetail') },    // r279 — 'Contract' = Managed Services (recurring_contracts); opens the contract detail
    contract: { page:'contracts',       opener:F('openContractModal') }, // r300 — legal Contracts register renewal/expiry reminder → opens the contract
    contact:  { page:'customers',      opener:_openContactTarget },   // r316: contact → its customer profile (else the contact editor)
    customer: { page:'customers',      opener:F('openCustomerProfile') },
    tool:     { page:'tools',          opener:_openToolTarget },      // r316: checkout / 'accept:<checkout>' / tool id → that tool or the Accept screen
    expense:  { page:'expenses',       opener:F('_expFocus') },       // r316: scroll to + highlight that expense row
    lead:     { page:'leads',          opener:F('ldOpenFromNotif'), fallback:{ page:'myleads', opener:null } }, // r382; r398: a tech without Leads → 💡 My Leads
    loan:     { page:'tools',          opener:F('openToolLoanFromNotif') }, // r394: "tool needed right now" → Tool Loans, that need highlighted
    absence:  { page:'dash',           opener:null },     // r426: "can't make it in" → Dashboard (who's out today card)
    clock:    { page:'field',          opener:F('clockReqOpenFromNotif'), openEmpty:true },   // r453: reminder → Time Clock; a decided request → its card
    clockoffice: { page:'timesheet',   opener:F('clockExcOpenFromNotif'), openEmpty:true },   // r453: exceptions / new request → Timesheets → Exceptions
    timeoff:  { page:'timesheet',      opener:F('torOpenFromNotif'), openEmpty:true,
                fallback:{ page:'field', opener:F('torOpenMineFromNotif'), openEmpty:true } },   // r499: request → Timesheets → Time Off; r508: someone who can't open Timesheets (a tech hearing about their own time off) → Time Clock, My Time Off list
    clocklate: { page:'dash',          opener:null },     // r499: someone not clocked in → Dashboard (Needs your attention)
    clockout: { page:'field',          opener:null, openEmpty:true },   // r502: still clocked in → Time Clock
    overnight: { page:'workorders',   opener:F('openWorkOrder') },     // r628: a tech staying overnight with no hotel / per diem set up → that work order (add the expense)
    qapproval: { page:'quotes',        opener:F('qaOpenFromNotif') }    // r464: quote approval → the quote in the editor, approval bar on top. r473: land on the Quotes LIST first (editQuote opens the editor) — landing on the editor showed whatever quote it last held while the real one loaded
  };
}
// (r316) Record openers for bell / email deep-link targets that need resolving first. Each falls back to
// something sensible on its module page — a tap NEVER dead-ends and never throws.
function _openPOTarget(id){
  id = String(id||'');
  // A packing slip with no PO yet (tech used no-lookup mode) carries 'slip:<attachment id>'; legacy slip bells
  // carried an EMPTY id. Either way the action is in the Packing Slip Inbox, where the office assigns the PO.
  if (!id || id.indexOf('slip:') === 0) { if (typeof openPackingSlipInbox==='function') openPackingSlipInbox(); return; }
  if (typeof openPO==='function') openPO(id);
}
function _openToolTarget(id){
  id = String(id||''); if (!id) return;
  var cos = (typeof DB!=='undefined' && DB.toolCheckouts) || [];
  if (id.indexOf('accept:') === 0) {
    var coA = cos.find(function(c){ return c.id===id.slice(7); });
    if (coA && coA.pendingTransfer && typeof openAcceptTransfer==='function') { openAcceptTransfer(coA.id); return; }
    if (coA && coA.toolId && typeof editTool==='function') { editTool(coA.toolId); return; }   // already accepted → show the tool
    return;
  }
  var co = cos.find(function(c){ return c.id===id; });
  var toolId = co ? co.toolId : id;
  if (toolId && ((DB.tools||[]).some(function(t){ return t.id===toolId; })) && typeof editTool==='function') editTool(toolId);
}
// r473: a quote alert can name a quote this device hasn't downloaded yet — wait for one sync, then open it (or say so).
function _openQuoteTarget(id){
  if (!id) return;
  var miss = function(){ if (typeof showToast==='function') showToast('That quote isn\'t available on this device — it may have been deleted, or you may not have access to it.','error',6000); };
  var go = function(q){ if (!q) return miss(); if (typeof viewQuote==='function') viewQuote(id); };
  var local = (typeof DB!=='undefined' && DB.quotes) ? DB.quotes.find(function(x){ return x.id==id; }) : null;
  if (local || typeof qaEnsureQuote!=='function') return go(local);
  return qaEnsureQuote(id).then(go, function(){ miss(); });
}
function _openContactTarget(id){
  var c = ((typeof DB!=='undefined' && DB.contacts) || []).find(function(x){ return x.id===id; });
  if (c && c.customerId && typeof openCustomerProfile==='function') { openCustomerProfile(c.customerId); return; }
  if (typeof editContact==='function') editContact(id);
}
window._openPOTarget=_openPOTarget; window._openToolTarget=_openToolTarget; window._openContactTarget=_openContactTarget;

function wtOpenNotifTarget(mod, id){
  try {
    var panel = document.getElementById('notif-panel'); if(panel) panel.classList.remove('open');
    var canPage = (typeof _canAccessPage==='function') ? _canAccessPage : function(){ return true; };
    var m = _notifModuleMap()[mod];
    if (!m) return;                                   // unknown module → no-op (future module = one map entry)
    if (!canPage(m.page) && m.fallback && canPage(m.fallback.page)) m = m.fallback;   // r398
    if (!canPage(m.page)) { if (typeof showToast==='function') showToast('That opens a page you don\'t have access to — ask the office.','info',5000); return; }   // r508: never a silent dead end
    goPage(m.page);
    if ((id || m.openEmpty) && typeof m.opener==='function') setTimeout(function(){ try{ m.opener(id||''); }catch(e){} }, 300);
  } catch(e){ /* never let a tap throw */ }
}
window.wtOpenNotifTarget = wtOpenNotifTarget;

// ============================================================================
// NOTIFICATION CENTER (r206) — persistent history: two-section bell + full page.
// Notifications no longer vanish when read. wt_notifications keeps every row (read=true),
// so reading moves an item from NEW to EARLIER and it stays clickable to revisit. The
// unread badge still rides WT.notifications (unread poll) + local _notifications; WT.notifFeed
// holds the recent read+unread rows for display (bell = ~60, full page = 200).
// ============================================================================
var NOTIF_TYPE_LABELS = {
  assignment:'Assignment', assignment_wo:'Work Order', confirmed:'Confirmed', rejected:'Sent back', rework:'Rework',
  flag_resolved:'Flag', message:'Message', absence:'Absence', item_reopened:'Reopened',
  eod:'End of Day', lunch:'Lunch', expense_logged:'Expense', low_stock:'Low Stock',
  clockin_anomaly:'Clock-in', po_received:'Receiving',
  // engine / rule types seen in the wild
  expense_flagged:'Expense Flag', notif_rule:'Alert', quote_approved:'Quote Approved'
};
// Friendly label for a type: explicit map, else prettify (underscores → spaces, Title Case).
function _notifTypeLabel(t){
  if (NOTIF_TYPE_LABELS[t]) return NOTIF_TYPE_LABELS[t];
  return String(t||'Notification').replace(/_/g,' ').replace(/\b\w/g, function(c){ return c.toUpperCase(); });
}

// Load recent notifications INCLUDING read ones (the history). Newest first.
async function wtLoadNotifFeed(limit, cb){
  if (!_sb || !_currentUser){ if (typeof cb==='function') cb(); return; }
  try {
    var r = await _sb.from('wt_notifications').select('*')
      .eq('user_id', wtCurrentUserId())
      .order('created_at', { ascending:false })
      .limit(limit || 60);
    if (r.error) throw r.error;
    if (typeof WT==='object' && WT) WT.notifFeed = r.data || [];
  } catch(e){ /* keep stale feed on error */ }
  if (typeof cb==='function') cb();
}
window.wtLoadNotifFeed = wtLoadNotifFeed;

// Merged, normalized, newest-first display items (local session + cloud history feed).
function wtFeedItems(){
  var local = (_notifications||[]).map(function(n){
    return { key:n.id, nid:n.id, src:'local', type:n.type, title:n.title, body:n.body||'',
      time:n.time, read:!!n.read, rid:null, pid:null, refmod:null, refid:null };
  });
  var feed = ((typeof WT==='object' && WT && WT.notifFeed) || []).map(function(n){
    return { key:'wt_'+n.id, nid:'wt_'+n.id, src:'supabase', type:n.type, title:n.title, body:n.message||'',
      time:n.created_at, read:!!n.read, rid:n.id, pid:n.project_id||null, iid:n.item_id||null,
      refmod:n.ref_module||null, refid:n.ref_id||null };
  });
  var all = local.concat(feed);
  all.sort(function(a,b){ return new Date(b.time) - new Date(a.time); });
  return all;
}

// r471: what a notification is ABOUT (its module), so the bell can be filtered by kind. Engine bells all share type
// 'notif_rule', so the old type chips could not tell quotes from work orders. Unknown modules fall under "Other".
var WT_NOTIF_CATS = {
  quote:{k:'quotes',l:'Quotes',i:'📝'}, qapproval:{k:'approvals',l:'Approvals',i:'✅'},
  wo:{k:'wo',l:'Work orders',i:'🔨'}, job:{k:'wo',l:'Work orders',i:'🔨'},
  overnight:{k:'time',l:'Time',i:'⏱'}, clock:{k:'time',l:'Time',i:'⏱'}, clockoffice:{k:'time',l:'Time',i:'⏱'}, clockout:{k:'time',l:'Time',i:'⏱'}, clocklate:{k:'time',l:'Time',i:'⏱'}, absence:{k:'time',l:'Time',i:'⏱'}, timeoff:{k:'time',l:'Time',i:'⏱'},
  lead:{k:'leads',l:'Leads',i:'🎯'}, po:{k:'purch',l:'Purchasing',i:'📦'}, inv:{k:'money',l:'Invoices & billing',i:'💵'},
  ct:{k:'money',l:'Invoices & billing',i:'💵'}, expense:{k:'money',l:'Invoices & billing',i:'💵'},
  contract:{k:'contracts',l:'Contracts',i:'📄'}, tool:{k:'tools',l:'Tools',i:'🧰'}
};
function wtNotifCat(n){
  var c = n && n.refmod && WT_NOTIF_CATS[n.refmod];
  if (c) return c;
  if (n && n.type && n.type !== 'notif_rule') return { k:'t_'+n.type, l:_notifTypeLabel(n.type), i:(WT_NOTIF_ICONS[n.type]||'🔔') };
  return { k:'other', l:'Other', i:'🔔' };
}
window.wtNotifCat = wtNotifCat;
// One clickable notification row — shared by the bell panel and the full page.
function wtNotifRowHTML(n){
  var icon = (n.type && n.type !== 'notif_rule' && WT_NOTIF_ICONS[n.type]) || wtNotifCat(n).i || '🔔';
  var timeStr = (typeof formatTimeAgo==='function') ? formatTimeAgo(n.time) : '';
  return '<div class="notif-item'+(n.read?'':' unread')+'" '+
    'data-nid="'+escHtml(n.nid)+'" data-src="'+escHtml(n.src)+'" '+
    (n.rid?'data-rid="'+escHtml(n.rid)+'" ':'')+
    (n.pid?'data-pid="'+escHtml(n.pid)+'" ':'')+
    (n.iid?'data-iid="'+escHtml(n.iid)+'" data-ntype="'+escHtml(n.type||'')+'" ':'')+   // r671: open the item itself
    (n.refmod?'data-refmod="'+escHtml(n.refmod)+'" ':'')+
    (n.refid?'data-refid="'+escHtml(n.refid)+'" ':'')+
    'onclick="wtReadNotifEl(this)" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer">'+
    '<span style="font-size:18px;flex-shrink:0;margin-top:2px">'+icon+'</span>'+
    '<div style="flex:1;min-width:0">'+
      '<div class="notif-item-title">'+escHtml(n.title)+'</div>'+
      '<div class="notif-item-body">'+escHtml(n.body)+'</div>'+
      '<div class="notif-item-time">'+escHtml(timeStr)+'</div>'+
    '</div>'+
    (!n.read?'<div style="width:8px;height:8px;border-radius:50%;background:#1565c0;flex-shrink:0;margin-top:6px"></div>':'')+
  '</div>';
}

function wtOpenNotifPage(){
  var panel=document.getElementById('notif-panel'); if(panel) panel.classList.remove('open');
  if (typeof goPage==='function') goPage('notifications');
}
window.wtOpenNotifPage = wtOpenNotifPage;

// ---- Full Notifications page ----
var _notifPageFilter = { type:'all', read:'all' };

function renderNotificationsPage(){
  var root = document.getElementById('mynotif-root'); if(!root) return;
  root.innerHTML =
    '<div class="mn-head"><div><h2 style="margin:0">🔔 Notifications</h2>'+
      '<p style="margin:4px 0 0;font-size:12.5px;color:#607d8b">Everything that’s come to you — tap any one to jump to it. Read items stay here so you can revisit them.</p></div>'+
      '<div class="mn-headbtns"><button class="mn-btn" onclick="markAllNotifsRead()">Mark all read</button>'+
      '<button class="mn-btn" onclick="wtLoadNotifFeed(200, renderNotificationsPage)">↻ Refresh</button></div></div>'+
    '<div id="mn-toolbar"></div><div id="mn-list"><div class="mn-empty">Loading…</div></div>';
  wtLoadNotifFeed(200, _renderNotifPageList);
}
window.renderNotificationsPage = renderNotificationsPage;

function _renderNotifPageList(){
  var toolbar=document.getElementById('mn-toolbar'); var listEl=document.getElementById('mn-list');
  if(!listEl) return;
  var all = wtFeedItems();
  // r471: filter by what the notification is about (module), with counts
  var cats = {}; all.forEach(function(n){ var c = wtNotifCat(n); if (!cats[c.k]) cats[c.k] = { c:c, n:0 }; cats[c.k].n++; });
  var typeChips = '<button class="mn-chip'+(_notifPageFilter.type==='all'?' on':'')+'" onclick="notifPageSetType(\'all\')">All</button>' +
    Object.keys(cats).sort(function(a,b){ return cats[a].c.l.localeCompare(cats[b].c.l); }).map(function(k){
      var c = cats[k].c;
      return '<button class="mn-chip'+(_notifPageFilter.type===k?' on':'')+'" onclick="notifPageSetType(\''+escHtml(k)+'\')">'+c.i+' '+escHtml(c.l)+' <span style="opacity:.7">'+cats[k].n+'</span></button>';
    }).join('');
  var readChips = [['all','All'],['unread','Unread'],['read','Read']].map(function(c){
    return '<button class="mn-chip'+(_notifPageFilter.read===c[0]?' on':'')+'" onclick="notifPageSetRead(\''+c[0]+'\')">'+c[1]+'</button>';
  }).join('');
  if(toolbar) toolbar.innerHTML = '<div class="mn-chgrp">'+typeChips+'</div><div class="mn-chgrp">'+readChips+'</div>';
  var filtered = all.filter(function(n){
    if(_notifPageFilter.type!=='all' && wtNotifCat(n).k!==_notifPageFilter.type) return false;   // r471: by kind
    if(_notifPageFilter.read==='unread' && n.read) return false;
    if(_notifPageFilter.read==='read' && !n.read) return false;
    return true;
  });
  if(!filtered.length){ listEl.innerHTML='<div class="mn-empty">No notifications'+((_notifPageFilter.type!=='all'||_notifPageFilter.read!=='all')?' match this filter.':' yet.')+'</div>'; return; }
  var groups = _notifGroupByDate(filtered);
  // r208 — older groups collapse by default: show recent (Today / Yesterday / This Week) open, and
  // tuck This Month / Older behind a one-tap header so the page isn't a wall of history. A manual
  // toggle in _notifPageCollapsed wins over the default once the user clicks a header.
  listEl.innerHTML = groups.map(function(g){
    var collapsed = _notifGroupCollapsed(g.label);
    return '<div class="mn-group">'+
      '<div class="mn-grouphdr" onclick="notifToggleGroup('+taQ(g.label)+')">'+
        '<span class="mn-chev">'+(collapsed?'▸':'▾')+'</span>'+escHtml(g.label)+' <span>'+g.items.length+'</span>'+
      '</div>'+
      (collapsed ? '' : g.items.map(wtNotifRowHTML).join(''))+
    '</div>';
  }).join('');
}

// Default: recent groups open, This Month / Older collapsed. A user click records an explicit
// override in _notifPageCollapsed that takes priority over the default.
var _notifPageCollapsed = {};
function _notifGroupCollapsed(label){
  if (_notifPageCollapsed.hasOwnProperty(label)) return _notifPageCollapsed[label];
  // r209 — default: only the last day or two is open; This Week / This Month / Older collapse so the
  // page lands clean and you tap to dig into anything older.
  return (label !== 'Today' && label !== 'Yesterday');
}
function notifToggleGroup(label){
  _notifPageCollapsed[label] = !_notifGroupCollapsed(label);
  _renderNotifPageList();
}
window.notifToggleGroup = notifToggleGroup;

function _notifGroupByDate(items){
  var now=new Date();
  function sod(d){ return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime(); }
  var today=sod(now), yest=today-86400000, weekAgo=today-6*86400000, monthAgo=today-29*86400000;
  var b=[{label:'Today',items:[]},{label:'Yesterday',items:[]},{label:'This Week',items:[]},{label:'This Month',items:[]},{label:'Older',items:[]}];
  items.forEach(function(n){
    var t=new Date(n.time).getTime();
    if(isNaN(t)){ b[4].items.push(n); return; }
    if(t>=today) b[0].items.push(n);
    else if(t>=yest) b[1].items.push(n);
    else if(t>=weekAgo) b[2].items.push(n);
    else if(t>=monthAgo) b[3].items.push(n);
    else b[4].items.push(n);
  });
  return b.filter(function(x){ return x.items.length; });
}
function notifPageSetType(t){ _notifPageFilter.type=t; _renderNotifPageList(); }
function notifPageSetRead(r){ _notifPageFilter.read=r; _renderNotifPageList(); }
window.notifPageSetType = notifPageSetType; window.notifPageSetRead = notifPageSetRead;

function readNotif(id) { wtReadNotif(id,'local',null,null); }

function wtReadNotifEl(el) {
  var id  = el.getAttribute('data-nid');
  var src = el.getAttribute('data-src') || 'local';
  var rid = el.getAttribute('data-rid') || null;
  var pid = el.getAttribute('data-pid') || null;
  var rmod= el.getAttribute('data-refmod') || null;   // r145
  var rfid= el.getAttribute('data-refid') || null;    // r145
  WT._bellItem = el.getAttribute('data-iid') ? { iid: el.getAttribute('data-iid'), type: el.getAttribute('data-ntype') || '' } : null;   // r671
  wtReadNotif(id, src, rid, pid, rmod, rfid);
}

function markAllNotifsRead() {
  _notifications.forEach(function(n){ n.read=true; });
  // r206 — mark ALL of this user's unread as read in the cloud (not just the loaded 20), so the badge
  // truly clears even with a deep backlog.
  if (_sb && _currentUser) {
    try { _sb.from('wt_notifications').update({read:true}).eq('user_id', wtCurrentUserId()).eq('read', false).then(function(){}); } catch(e){}
  }
  WT.notifications = [];                                             // empty the unread feed → badge clears
  if (WT.notifFeed) WT.notifFeed.forEach(function(n){ n.read=true; }); // r206 keep history, just mark read
  updateNotifBadge();
  renderNotifPanel();
  if (document.getElementById('mn-list')) _renderNotifPageList();    // refresh the full page if it's open
}

function addWOAssignmentNotifications(wo, techNames) {
  // Add local notification for owner (they assigned someone)
  addNotification('assignment_wo',
    'Team assigned to '+escHtml(wo.woNumber||'WO'),
    techNames.join(', ')+' added to '+escHtml(wo.description||'work order'),
    null
  );
  // Send Supabase notification to each tech
  if (!_sb) return;
  techNames.forEach(function(name){
    var member = (DB.team||[]).find(function(m){ return m.name===name; });
    if (!member || !member.userId) return;
    _sb.from('wt_notifications').insert({
      user_id:    member.userId,
      user_name:  name,
      type:       'assignment_wo',
      title:      'You have been assigned to a work order',
      message:    'Work Order: '+(wo.woNumber||'')+(wo.description?' — '+wo.description:'')+
                  (wo.dateRequested?' · Scheduled: '+wo.dateRequested:''),
      project_id: null,
      ref_module: 'wo', ref_id: (wo&&wo.id)||null,   // r276 — deep-link the bell to the work order
    }).then(function(){});
  });
}

// ============================================================
// PHASE 2 — GPS MORNING AUTO-DETECT (Q70: C)
// Detects when tech is at office → prompts "Start Day?"
// ============================================================
var _morningPromptShown = false;
var _morningCheckInterval = null;

function startMorningDetection() {
  if (_morningPromptShown || _clockState.status !== 'out') return;
  clearInterval(_morningCheckInterval);
  _morningCheckInterval = setInterval(function(){
    if (_clockState.status !== 'out' || _morningPromptShown) {
      clearInterval(_morningCheckInterval); return;
    }
    var now = new Date();
    var hour = now.getHours();
    if (hour < 5 || hour > 10) return; // Only check 5am-10am window
    if (typeof _clockSiteOnly==='function' && _clockSiteOnly()) return;   // GPS step 4: pay starts at the job site — no "Start Day at base"
    // GPS step 4: the base is the hotel point while out of town (none yet → no prompt), else the office
    var baseAnchor = (typeof clockBasePoint==='function') ? clockBasePoint()
      : (DB.settings && DB.settings.officeGpsLat ? {lat:DB.settings.officeGpsLat, lng:DB.settings.officeGpsLng} : null);
    if (!baseAnchor || baseAnchor.lat==null) return;
    if (!navigator.geolocation) return;
    if (typeof geoMayAskQuietly==='function' && !geoMayAskQuietly()) return;   // r596: off the clock + on "Ask" = no question every 2 min
    navigator.geolocation.getCurrentPosition(function(pos){
      var lat=pos.coords.latitude, lng=pos.coords.longitude;
      var dist = geoDistanceFt(lat,lng,baseAnchor.lat,baseAnchor.lng);
      if (dist <= ((typeof geoCfg==='function') ? geoCfg().radiusFt : GEO_RADIUS_FT)) {   // GPS step 1: company distance
        showMorningPrompt(now);
      }
    }, null, {enableHighAccuracy:true,timeout:8000,maximumAge:60000});
  }, 120000); // Check every 2 minutes
}

function showMorningPrompt(now) {
  _morningPromptShown = true;
  var prompt = document.getElementById('geo-morning-prompt');
  var timeEl = document.getElementById('geo-morning-time');
  if (!prompt) return;
  if (timeEl) timeEl.textContent = 'GPS confirms you\'re at base — '+now.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
  prompt.style.display='flex';
  // Auto-dismiss after 60 seconds if no action
  setTimeout(function(){ dismissMorningPrompt(); }, 60000);
}

function doStartDayFromPrompt() {
  dismissMorningPrompt();
  goPage('field');
  setTimeout(doStartDay, 300);
}

function dismissMorningPrompt() {
  var prompt = document.getElementById('geo-morning-prompt');
  if (prompt) prompt.style.display='none';
}

// GPS step 5: the old "auto clock-in after 30 seconds" (triggerGeofenceArrival / cancelAutoClockIn) was removed — nothing
// ever called it and its countdown cancelled itself. Arrival help is the smart location monitoring prompt (field.js).


// ============================================================
// WORK TRACKING MODULE — TCSS ProBid V9
// Built for Joe Kucinski / TCSS, Asheboro NC
// ============================================================
// Architecture:
//   DB.wtProjects  — project metadata array (synced via auth.js)
//   DB.wtTemplates — saved templates array
//   WT             — runtime state (not persisted)
//   wt_offline_queue (localStorage) — pending check-offs for sync
//   Supabase fetch-on-demand for buildings/floors/rooms/items/checkoffs
// ============================================================

// ─── STATE ────────────────────────────────────────────────────────────────────
var WT = {
  proj:      null,     // active wt_project object
  data:      {},       // keyed project_id → {buildings,floors,rooms,items,checkoffs,reworks,flags}
  view:      'list',   // 'list'|'dashboard'|'building'|'floor'|'room'|'field'|'confirm'|'reworks'|'flags'|'reports'
  bldgId:    null,
  floorId:   null,
  roomId:    null,
  dashTab:   'heatmap',  // 'heatmap'|'table'|'day'
  bldgTab:   'overview', // 'overview'|'phases'|'techs'
  dayFilter: null,       // Date string for day-drill
  loading:   false,
  online:    navigator.onLine,
  wizard:    { open:false, step:1, data:{} },
};

var WT_OFFLINE_KEY   = (typeof _envKey==='function') ? _envKey('wt_offline_queue') : 'wt_offline_queue';  // WS-2: per-env queue
var WT_CACHE_PREFIX  = 'wt_proj_';

// ─── PHASES ───────────────────────────────────────────────────────────────────
var WT_PHASES_ALL = [
  { id:'rough_in',        label:'Rough-In',              short:'RI',  color:'#e65100', bg:'#fff3e0', isVerify:false },
  { id:'rough_in_verify', label:'Rough-In Verification', short:'RIV', color:'#f57c00', bg:'#fff8e1', isVerify:true  },
  { id:'devicing',        label:'Devicing & Terminating', short:'D&T', color:'#1565c0', bg:'#e3f2fd', isVerify:false },
  { id:'testing',         label:'Testing & Labeling',    short:'T&L', color:'#2e7d32', bg:'#e8f5e9', isVerify:false },
  { id:'final_verify',    label:'Final Verification',    short:'FV',  color:'#6a1b9a', bg:'#f3e5f5', isVerify:true  },
];
// r694 (Joe 12/27, walkthrough #9 "two touches"): the separate verify steps are retired — the lead's confirm IS the
// verification. WT_PHASES = the steps people work and count; WT_PHASES_ALL keeps the old ids for labels only.
// Old verify check-offs stay in the database untouched and are no longer shown or counted.
var WT_PHASES = WT_PHASES_ALL.filter(function(p){ return !p.isVerify; });
// The steps an item has, without the retired verify steps — every count and list uses this.
function wtItemPhases(item) {
  var req = (item && Array.isArray(item.phases_required) && item.phases_required.length) ? item.phases_required : WT_PHASES.map(function(p){ return p.id; });
  return req.filter(function(id){ return !wtIsVerifyPhase(id); });
}
// r694 (#9, #7): the two switches. Job override ('on'/'off') → company setting → ON. Same order as the server's app_wt_rule.
function _wtRuleOn(proj, col, key) {
  proj = proj || WT.proj || {};
  if (proj[col] === 'on') return true;
  if (proj[col] === 'off') return false;
  var v = (typeof DB !== 'undefined' && DB.settings) ? DB.settings[key] : undefined;
  if (v === false || v === 'false' || v === 'off') return false;
  return true;
}
function wtConfirmOn(proj) { return _wtRuleOn(proj, 'confirm_mode', 'wtConfirmRequired'); }
function wtOrderOn(proj)   { return _wtRuleOn(proj, 'order_mode', 'wtPhaseOrder'); }
// One rule for "this check-off counts as finished": confirmed, or Done on a job without a confirm step.
function wtCoCounts(co, proj) { return !!co && (co.status === 'confirmed' || (co.status === 'complete' && !wtConfirmOn(proj))); }

// r698 (Joe 12/27 #14): each company names its own work steps and status words (Work Tracking → ⚙ Rules → "Words
// your crews see", company setting wtWords, saved on the server for everyone). Colours and outlines never change —
// only words. Blank = the standard word. The server reads the same setting (app_wt_word) for bells and refusals.
var WT_WORD_STD  = { rough_in:'Rough-In', devicing:'Devicing & Terminating', testing:'Testing & Labeling',
                     todo:'Tap to complete', done:'Done', confirmed:'Confirmed' };
var WT_STEP_TAB_STD  = { rough_in:'Rough-In', devicing:'Device & Term', testing:'Test & Label' };   // Field View step buttons
var WT_STEP_CODE_STD = { rough_in:'RI', devicing:'D&T', testing:'T&L' };
var WT_WORD_KEYS = ['rough_in','devicing','testing','todo','done','confirmed'];
var WT_WORD_MAX = 24;
function wtWordsSaved() {
  var w = (typeof DB !== 'undefined' && DB.settings) ? DB.settings.wtWords : null;
  if (typeof w === 'string') { try { w = JSON.parse(w); } catch(e) { w = null; } }
  return (w && typeof w === 'object' && !Array.isArray(w)) ? w : {};
}
function wtWordCustom(key) { var v = wtWordsSaved()[key]; return typeof v === 'string' ? v.trim().slice(0, 40) : ''; }
function wtWord(key) { return wtWordCustom(key) || WT_WORD_STD[key] || key; }
// mid-sentence ("39 of 39 done"): the standard word in lower case, or the company's word as they typed it
function wtWordMid(key) { return wtWordCustom(key) || String(WT_WORD_STD[key] || key).toLowerCase(); }
// The short step name (Field View buttons, catalog switch): "Test & Label", or the company's word.
function wtStepTab(id) { return wtWordCustom(id) || WT_STEP_TAB_STD[id] || wtPhaseLabel(id); }
// Rewrites the step list from the setting, so every screen that reads a step's name follows it.
var _wtWordsApplied = { raw: undefined, labels: null };
function wtApplyWords() {
  // r700: called from every draw path and step-name read, so it returns at once when the setting hasn't changed
  var raw = (typeof DB !== 'undefined' && DB.settings) ? DB.settings.wtWords : undefined;
  var labelsObj = (typeof WT_PHASE_LABELS !== 'undefined') ? WT_PHASE_LABELS : null;
  if (_wtWordsApplied.raw === raw && _wtWordsApplied.labels === labelsObj && raw !== undefined) return;
  _wtWordsApplied.raw = raw; _wtWordsApplied.labels = labelsObj;
  WT_PHASES_ALL.forEach(function(p){
    if (!WT_WORD_STD[p.id]) return;
    var c = wtWordCustom(p.id);
    p.label = c || WT_WORD_STD[p.id];
    p.short = c || WT_STEP_CODE_STD[p.id];
    if (typeof WT_PHASE_LABELS !== 'undefined') WT_PHASE_LABELS[p.id] = c || WT_STEP_TAB_STD[p.id];
  });
}

// ─── ITEM TYPES ───────────────────────────────────────────────────────────────
var WT_ITEM_TYPES = {
  outlet:           { label:'Cable Outlet',            icon:'🔌', cat:'outlet'   },
  ap:               { label:'Wireless AP',             icon:'📡', cat:'device'   },
  camera:           { label:'Camera',                  icon:'📷', cat:'device'   },
  door_controller:  { label:'Door Controller',         icon:'🚪', cat:'device'   },
  deadbolt:         { label:'Electronic Deadbolt',     icon:'🔐', cat:'device'   },
  panel:            { label:'Structured Wiring Panel', icon:'🗄',  cat:'device'   },
  tv_drop:          { label:'TV Drop',                 icon:'📺', cat:'outlet'   },
  speaker:          { label:'Speaker',                 icon:'🔊', cat:'device'   },
  fiber_run:        { label:'Fiber Run',               icon:'🔗', cat:'backbone' },
  backbone_cat6:    { label:'Backbone Cat6',           icon:'🔗', cat:'backbone' },
  control_pad:      { label:'Control Pad',             icon:'🎛',  cat:'device'   },
  other:            { label:'Other',                   icon:'⚙',  cat:'other'    },
};

var WT_UNIT_TYPES = ['Studio','1BR','2BR','3BR','4BR','Common','IDF/MDF','Other'];
// r684: the unit types a company uses are its templates' unit types (company standards), never a fixed list
function wtUnitTypeNames(){
  var seen = {}, out = [];
  try { wtGetTemplates().forEach(function(t){ var u = String(t.unit_type||'').trim(); if (u && !seen[u]) { seen[u] = 1; out.push(u); } }); } catch(e) {}
  return out.length ? out : WT_UNIT_TYPES.slice();
}

var WT_REWORK_CATEGORIES = [
  { id:'inspection_failure', label:'Inspection Failure' },
  { id:'customer_complaint', label:'Customer Complaint' },
  { id:'internal_qc',        label:'Internal QC' },
  { id:'damage',             label:'Damage' },
  { id:'other',              label:'Other' },
];

// ─── OFFLINE QUEUE ────────────────────────────────────────────────────────────
// r671 (Story 10): the queue silently DROPPED a check-off after 3 failed sends — field work could vanish with no word.
// Now nothing is dropped: a failed send stays queued and is retried; one the server refuses (no permission) is kept,
// named once, and waits for the tech to Retry or Discard it. Writing the queue can fail when phone storage is full —
// that is said out loud instead of losing the check-off quietly.
function wtQueueGet() { try { return JSON.parse(localStorage.getItem(WT_OFFLINE_KEY)||'[]') || []; } catch(e) { return []; } }
function wtQueueSet(q) {
  try { localStorage.setItem(WT_OFFLINE_KEY, JSON.stringify(q)); return true; }
  catch(e) { if (typeof showToast==='function') showToast('Phone storage is full — this could not be saved offline. Free up space or get signal and try again.','error',9000); return false; }
}
function wtQueueOffline(action) {
  // action: { type:'checkoff'|'flag', data:{...} }
  var q = wtQueueGet();
  action.id = 'offline_'+Date.now()+'_'+Math.random().toString(36).slice(2);
  action.queuedAt = new Date().toISOString();
  action.attempts = 0;
  q.push(action);
  if (!wtQueueSet(q)) throw new Error('Phone storage is full — not saved');
  if (typeof _updateConnPill === 'function') _updateConnPill();
}
function wtPendingCount() { return wtQueueGet().length; }
function _wtQueueLabel(a) {
  var dt = a && a.data || {}, d = WT.data[dt.project_id] || {};
  var it = (d.items||[]).find(function(i){ return i.id===dt.item_id; });
  var rm = it ? (d.rooms||[]).find(function(r){ return r.id===it.room_id; }) : null;
  if (a.type === 'flag') return 'Issue: ' + (dt.title || (dt.description||'').slice(0,40) || 'site issue');
  return ((rm && (rm.room_number||rm.name)) ? (rm.room_number||rm.name) + ' · ' : '') + ((it && it.name) || 'a check-off') + ' — ' + wtPhaseLabel(dt.phase||'');
}
function _wtIsRefusal(e) {
  var m = String((e && (e.message || e.details)) || e || ''), c = e && e.code;
  return c === '42501' || /permission|not allowed|row-level security|Verification is done/i.test(m);
}
// r689: the phone says it's online (bars) but nothing gets through (basement, dead spot). That is NOT a refusal —
// the server never saw it — so field work goes into the same queue as offline work instead of being lost.
function _wtIsNetworkFail(e) {
  if (!e || _wtIsRefusal(e)) return false;
  var m = String(e.message || e.details || e || '');
  return /Failed to fetch|NetworkError|Network request failed|Load failed|network connection|timed out|ERR_INTERNET|ERR_NETWORK/i.test(m);
}
function _wtKeepLocal(co) {
  var d = WT.data[co.project_id];
  if (!d) return;
  var existing = d.checkoffs.find(function(x){ return x.item_id===co.item_id && x.phase===co.phase; });
  if (existing) { Object.assign(existing, co); }
  else { d.checkoffs.push(Object.assign({ id:'offline_'+Date.now() }, co)); }
}
var WT_NO_SIGNAL_MSG = '📶 No signal — saved on this phone. It sends by itself when the signal is back.';
var _wtFlushing = false;
async function wtFlushOfflineQueue(manual) {
  if (_wtFlushing || !WT.online || typeof _sb==='undefined' || !_sb || typeof _currentUser==='undefined' || !_currentUser) return;
  var q = wtQueueGet();
  if (!q.length) return;
  _wtFlushing = true;
  var remaining = [], sent = 0, newlyRefused = [];
  try {
    for (var k = 0; k < q.length; k++) {
      var action = q[k];
      if (action.refused && !manual) { remaining.push(action); continue; }   // waits for Retry / Discard
      try {
        if (action.type === 'checkoff') await wtSaveCheckoff(action.data, true);
        else if (action.type === 'flag') await wtSaveFlag(action.data, true);
        sent++;
      } catch(e) {
        action.attempts = (action.attempts||0) + 1;
        action.lastError = String((e && e.message) || e).slice(0, 200);
        if (_wtIsRefusal(e)) { if (!action.refused) newlyRefused.push(action); action.refused = true; }
        remaining.push(action);
      }
    }
  } finally {
    wtQueueSet(remaining);
    _wtFlushing = false;
    if (typeof _updateConnPill === 'function') _updateConnPill();
  }
  if (sent) showToast('✅ '+sent+' saved-offline '+(sent===1?'item':'items')+' sent', 'success');
  if (newlyRefused.length) showToast('Not accepted: '+newlyRefused.map(_wtQueueLabel).slice(0,3).join('; ')+' — '+newlyRefused[0].lastError, 'error', 10000);
  if ((sent || newlyRefused.length) && WT.proj) wtLoadProjectData(WT.proj.id).then(function(){ if (wtSafeToRedraw()) wtRenderCurrentView(); });
}
function wtQueueDiscard(id) {
  var q = wtQueueGet().filter(function(a){ return a.id !== id; });
  wtQueueSet(q);
  if (typeof _updateConnPill === 'function') _updateConnPill();
  if (WT.view === 'field') wtRenderFieldView();
}
// Field View: what is still waiting on this phone (nothing shows when the queue is empty)
function wtQueueBannerHTML() {
  var q = wtQueueGet(); if (!q.length) return '';
  var refused = q.filter(function(a){ return a.refused; }), waiting = q.length - refused.length;
  return '<div id="wt-queue-banner" style="background:#fff8e1;border:2px solid #f9a825;border-radius:10px;padding:12px 14px;margin-bottom:12px;font-size:13px;color:#5d4037">'+
    (waiting ? '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b>📱 '+waiting+' saved on this phone, not sent yet</b>'+
      (WT.online ? '<button class="btn btn-sm" style="background:#f9a825;color:#fff;border:none" onclick="wtFlushOfflineQueue(true)">Send now</button>' : '<span style="font-size:12px">Sends when you have signal</span>')+'</div>' : '')+
    refused.map(function(a){
      return '<div style="margin-top:8px;padding-top:8px;border-top:1px solid #ffe082"><div style="font-weight:800;color:#c62828">Not accepted: '+escHtml(_wtQueueLabel(a))+'</div>'+
        '<div style="font-size:12px">'+escHtml(a.lastError||'')+'</div>'+
        '<div style="display:flex;gap:6px;margin-top:6px"><button class="btn btn-outline btn-sm" onclick="wtFlushOfflineQueue(true)">Retry</button>'+
        '<button class="btn btn-outline btn-sm" style="color:#c62828;border-color:#ffcdd2" onclick="wtQueueDiscard(\''+a.id+'\')">Discard</button></div></div>';
    }).join('')+
  '</div>';
}

window.addEventListener('online',  function(){ WT.online=true;  wtUpdateOnlineBadge(); wtFlushOfflineQueue(); });
window.addEventListener('offline', function(){ WT.online=false; wtUpdateOnlineBadge(); });
// r689: while the phone says it's online, work saved during a dead spot is retried every 30 s (no 'online' event comes)
if (typeof setInterval === 'function') setInterval(function(){ try { if (WT.online && !_wtFlushing && wtQueueGet().length) wtFlushOfflineQueue(); } catch(e){} }, 30000);

function wtUpdateOnlineBadge() {
  // r689: the Field View header said "● Online" while the phone was offline (it was only set when the screen drew)
  document.querySelectorAll('.wt-fv-conn').forEach(function(s){ s.textContent = WT.online ? '● Online' : '● Offline'; s.style.color = WT.online ? '#2e7d32' : '#c62828'; });
  var el = document.getElementById('wt-online-badge');
  if (!el) return;
  el.textContent = WT.online ? '🟢 Online' : '🔴 Offline — changes queued';
  el.style.color  = WT.online ? '#2e7d32' : '#c62828';
}

// ─── SUPABASE LAYER ───────────────────────────────────────────────────────────
async function wtLoadProjectData(projId, opts) {
  if (!_sb) return;
  WT.loading = true;
  try {
    // r662 (rule 216): the server returns at most 1,000 rows per request — a 96-unit job has ~1,440 items, so the big
    // tables are read page by page (each ordered by a unique column so pages never skip or repeat a row).
    var _all = function(build){ return (typeof _sbSelectAll==='function') ? _sbSelectAll(build) : build(); };
    var [bRes, fRes, rRes, iRes, coRes, rwRes, flRes, asRes, akRes, hoRes, plRes] = await Promise.all([
      _sb.from('wt_buildings').select('*').eq('project_id', projId).order('sort_order'),
      _all(function(){ return _sb.from('wt_floors').select('*').eq('project_id', projId).order('sort_order').order('id'); }),
      _all(function(){ return _sb.from('wt_rooms').select('*').eq('project_id', projId).order('sort_order').order('id'); }),
      _all(function(){ return _sb.from('wt_items').select('*').eq('project_id', projId).order('sort_order').order('id'); }),
      _all(function(){ return _sb.from('wt_checkoffs').select('*').eq('project_id', projId).order('id'); }),
      _sb.from('wt_reworks').select('*').eq('project_id', projId).order('created_at', {ascending:false}),
      _sb.from('wt_flags').select('*').eq('project_id', projId).order('created_at', {ascending:false}),
      _sb.from('wt_assignments').select('*').eq('project_id', projId),
      _sb.from('wt_acknowledgements').select('*').eq('project_id', projId).order('acked_at', {ascending:false}).limit(1),   // r662
      _sb.from('wt_handouts').select('*').eq('project_id', projId).order('created_at'),   // r697: work handed out
      _sb.from('wt_floor_plans').select('*').eq('project_id', projId),   // r703: floor plan drawings
    ]);
    // r689: a part that failed to load keeps what this screen already had (a refresh in a dead spot used to wipe the job
    // to "No items"); only a part that loaded replaces the old copy.
    var _prev = WT.data[projId] || {};
    var _pick = function(res, key){ return (res && !res.error && res.data) ? res.data : (_prev[key] || []); };
    var _anyErr = [bRes, fRes, rRes, iRes, coRes, rwRes, flRes, asRes].some(function(r){ return r && r.error; });
    if (!_anyErr) { WT.loadedAt = WT.loadedAt || {}; WT.loadedAt[projId] = Date.now(); }   // r671: background refresh uses this (not stamped when a part failed, so it tries again)
    WT.data[projId] = {
      buildings: _pick(bRes, 'buildings'),
      floors:    _pick(fRes, 'floors'),
      rooms:     _pick(rRes, 'rooms'),
      items:     _pick(iRes, 'items'),
      checkoffs: _pick(coRes, 'checkoffs'),
      reworks:   _pick(rwRes, 'reworks'),
      flags:     _pick(flRes, 'flags'), assignments: _pick(asRes, 'assignments'),
      handouts:  _pick(hoRes, 'handouts'),   // r697
      plans:     _pick(plRes, 'plans'),   // r703
      lastAck:   (akRes && !akRes.error && akRes.data && akRes.data[0]) || _prev.lastAck || null,   // r662: the office's last stamp
    };
    // r689: work still waiting on this phone stays shown as done until it is sent (the server copy doesn't have it yet)
    try { wtQueueGet().forEach(function(a){ if (a && a.type === 'checkoff' && a.data && a.data.project_id === projId) _wtKeepLocal(a.data); }); } catch(e){}
    var _ld = [['items',iRes],['check-offs',coRes],['rooms',rRes]].filter(function(x){ return x[1] && x[1].error; });
    if (_ld.length && !(opts && opts.quiet && (_prev.items || []).length)) {   // r689: the 45 s background refresh stays quiet when the screen still has the job
      var _had = (_prev.items || []).length > 0;
      showToast(_had ? '📶 Couldn\'t refresh ('+_ld.map(function(x){ return x[0]; }).join(', ')+') — showing what you had. It tries again by itself.'
                     : 'Some project data did not load ('+_ld.map(function(x){ return x[0]; }).join(', ')+') — refresh to try again', _had ? 'warning' : 'error', 9000);
    }
  } finally {
    WT.loading = false;
  }
}

async function wtSaveCheckoff(co, skipQueue) {
  if (!WT.online && !skipQueue) {
    wtQueueOffline({ type:'checkoff', data:co });
    _wtKeepLocal(co);   // Optimistically update local cache
    return { __queued:true };
  }
  var data, error;
  try {
    // r671: photos go to storage first — the row keeps only their paths
    var _ph = co.photos;
    if (_ph && _ph.some(_wtIsDataPhoto)) _ph = await wtStorePhotos(_ph, co.project_id);
    var _row = Object.assign({}, co, { photos:_ph });
    // Upsert by (item_id, phase)
    var _r = await _sb.from('wt_checkoffs').upsert(_row, { onConflict:'item_id,phase' }).select().single();
    data = _r.data; error = _r.error;
    if (error) throw error;
    // r689: an out-of-date build's write gate answers "no error, no row" — that is NOT saved. Treating it as saved put a
    // null in the list and would have let the offline queue drop the work as "sent".
    if (!data) throw new Error('Not saved — ProBid was updated. Tap the blue bar to refresh, then do it again.');
  } catch(e) {
    // r689: no signal while "online" → the tech's own work is queued (sent by the 30 s retry), never dropped.
    // Lead actions (confirm / send back / unlock) are not queued: say plainly it wasn't saved.
    if (!skipQueue && _wtIsNetworkFail(e)) {
      if (co.status === 'complete' || co.status === 'pending') { wtQueueOffline({ type:'checkoff', data:co }); _wtKeepLocal(co); return { __queued:true }; }
      throw new Error('No signal — not saved. Try again when you have signal.');
    }
    throw e;
  }
  WT.rollupAt = 0;   // r662: the list/dashboard numbers changed — re-read them next time they show
  // Update local cache
  var d = WT.data[co.project_id];
  if (d) {
    var idx = d.checkoffs.findIndex(function(x){ return x.item_id===co.item_id && x.phase===co.phase; });
    if (idx >= 0) d.checkoffs[idx] = data;
    else d.checkoffs.push(data);
  }
  return data;
}

async function wtSaveFlag(flag, skipQueue) {
  if (!WT.online && !skipQueue) {
    wtQueueOffline({ type:'flag', data:flag });
    return { __queued:true };
  }
  var data, error;
  try {
    var _ph = flag.photos;
    if (_ph && _ph.some(_wtIsDataPhoto)) _ph = await wtStorePhotos(_ph, flag.project_id);   // r671
    var _r = await _sb.from('wt_flags').insert(Object.assign({}, flag, { photos:_ph })).select().single();
    data = _r.data; error = _r.error;
    if (error) throw error;
    if (!data) throw new Error('Not saved — ProBid was updated. Tap the blue bar to refresh, then do it again.');   // r689
  } catch(e) {
    if (!skipQueue && _wtIsNetworkFail(e)) { wtQueueOffline({ type:'flag', data:flag }); return { __queued:true }; }   // r689
    throw e;
  }
  var d = WT.data[flag.project_id];
  if (d) d.flags.unshift(data);
  return data;
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function wtProjData() { return WT.proj ? (WT.data[WT.proj.id] || {}) : {}; }

function wtPhaseLabel(phaseId) {
  wtApplyWords();   // r700
  var p = WT_PHASES_ALL.find(function(x){ return x.id===phaseId; });
  return p ? p.label : phaseId;
}

function wtGetCheckoff(itemId, phase) {
  // r671 (Story 10): this was a straight search of every check-off, called for every item × phase on each redraw —
  // a 200-unit job (1,400 items, up to 7,000 check-offs) meant millions of comparisons per tap. Now an index
  // (item|phase → position), rebuilt when the list changes; each hit is double-checked, so an edited list can't mislead it.
  var d = wtProjData(), list = d.checkoffs || [];
  var ix = d._coIx;
  if (!ix || ix.ref !== list || ix.len !== list.length) {
    ix = { ref:list, len:list.length, m:{} };
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (c) ix.m[c.item_id + '|' + c.phase] = i; }
    try { Object.defineProperty(d, '_coIx', { value:ix, writable:true, configurable:true, enumerable:false }); } catch(e) { d._coIx = ix; }
  }
  var pos = ix.m[itemId + '|' + phase];
  if (pos == null) return undefined;
  var hit = list[pos];
  if (hit && hit.item_id === itemId && hit.phase === phase) return hit;
  d._coIx = null;                                                     // list was edited in place — rebuild once
  return list.find(function(c){ return c.item_id===itemId && c.phase===phase; });
}

function wtItemPct(item) {
  // r667 (Story 9): 0-100 by CONFIRMED phases only — the same rule as the project list, dashboard and progress report
  // (live 12/25 this screen said 2% / RI 8% while the list and report said 0% for the same work).
  var phases = wtItemPhases(item);
  var done = phases.filter(function(ph){
    var co = wtGetCheckoff(item.id, ph);
    return wtCoCounts(co);
  }).length;
  return phases.length ? Math.round((done / phases.length) * 100) : 0;
}

function wtBuildingPct(buildingId) {
  var d = wtProjData();
  var items = (d.items||[]).filter(function(i){ return i.building_id===buildingId; });
  if (!items.length) return 0;
  var total = items.reduce(function(s,i){ return s + wtItemPct(i); }, 0);
  return Math.round(total / items.length);
}

function wtPhasePct(phase, buildingId) {
  var d = wtProjData();
  var items = (d.items||[]).filter(function(i){ return !buildingId || i.building_id===buildingId; });
  if (!items.length) return 0;
  var done = items.filter(function(i){
    var co = wtGetCheckoff(i.id, phase);
    return wtCoCounts(co);   // r667/r694: counts = confirmed, or Done where the job has no confirm step
  }).length;
  return Math.round((done/items.length)*100);
}

function wtCurrentUserName() {
  return _currentUser ? (_currentUser.full_name||_currentUser.email||'Unknown') : 'Unknown';
}

function wtCurrentUserId() {
  return _currentUser ? _currentUser.id : null;
}

// r662: was a hard-coded role list (back office could confirm in the app after the server stopped allowing it).
// Confirming follows the permission matrix, the same key the server checks (rule 222).
// r670 (Joe 12/26 "helper should not be a verifier"): the two verification phases are for leads and managers —
// the same rule as the server's trg_wt_verify_guard (wt.confirm or wt.reopen).
function wtCanVerify() {
  return typeof hasPermission !== 'function' || hasPermission('wt.confirm') || hasPermission('wt.reopen');
}
function wtIsVerifyPhase(phId) { var ph = WT_PHASES_ALL.find(function(x){ return x.id===phId; }); return !!(ph && ph.isVerify); }
function wtIsVerifyRole() {
  return typeof hasPermission!=='function' || hasPermission('wt.confirm');
}

// ─── MAIN PAGE ENTRY ─────────────────────────────────────────────────────────
function wtScrollTop() {
  // Scroll both the window and the content area to top
  window.scrollTo(0, 0);
  var m = document.getElementById('wt-main');
  if (m) m.scrollTop = 0;
  var content = document.getElementById('content');
  if (content) content.scrollTop = 0;
}


// ─── PERSISTENT NAV BAR ───────────────────────────────────────────────────────
function wtNavBar() {
  // Only show when inside a project
  if (!WT.proj || WT.view === 'list') return '';
  var canGoBack = (WT.view !== 'dashboard');
  var backAction = '';
  if (WT.view === 'building')  backAction = 'wtNav(\'dashboard\')';
  else if (WT.view === 'floor') backAction = 'wtNavBuilding(\''+WT.bldgId+'\')';
  else if (WT.view === 'room')  backAction = 'wtNavFloor(\''+WT.floorId+'\')';
  else if (WT.view === 'field'||WT.view==='confirm'||WT.view==='reworks'||WT.view==='flags'||WT.view==='reports')
    backAction = 'wtNav(\'dashboard\')';

  return '<div style="display:flex;align-items:center;gap:8px;padding:8px 0 14px;flex-wrap:wrap">'+
    // Home button — always goes to project list
    '<button onclick="wtClearViewState();WT.view=\'list\';WT.proj=null;wtRenderProjectList()" '+
      'style="padding:6px 12px;font-size:12px;font-weight:700;border:1px solid #e0e0e0;border-radius:8px;background:#fff;color:#546e7a;cursor:pointer;display:flex;align-items:center;gap:5px">'+
      '&#x1F3E0; Projects</button>'+
    (canGoBack
      ? '<button onclick="'+backAction+'" '+
          'style="padding:6px 12px;font-size:12px;font-weight:700;border:1px solid #e0e0e0;border-radius:8px;background:#fff;color:#546e7a;cursor:pointer;display:flex;align-items:center;gap:5px">'+
          '&#x2190; Back</button>'
      : '')+
    // Current location pill
    '<div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:#90a4ae;padding:0 4px">'+
      (function(){
        var d=wtProjData();
        var parts=[escHtml(WT.proj.name)];
        if(WT.bldgId){var b=(d.buildings||[]).find(function(x){return x.id===WT.bldgId;});if(b)parts.push(escHtml(b.name));}
        if(WT.floorId){var f=(d.floors||[]).find(function(x){return x.id===WT.floorId;});if(f)parts.push(escHtml(f.name));}
        if(WT.roomId){var r=(d.rooms||[]).find(function(x){return x.id===WT.roomId;});if(r)parts.push(escHtml(r.name));}
        return parts.join(' &rsaquo; ');
      })()+
    '</div>'+
    // r721: every change on this job — who, when, before and after
    '<button id="wt-hist-btn" onclick="openRecordHistory(\'wt_project\')" title="Every change: who, when, before and after" '+
      'style="padding:6px 12px;font-size:12px;font-weight:700;border:1px solid #e0e0e0;border-radius:8px;background:#fff;color:#546e7a;cursor:pointer;flex-shrink:0">&#x1F558; History</button>'+
  '</div>' + wtProjTabsHTML();
}

// r692 (Joe 12/27): jump straight between the project's screens — no Back first. Same gates as the dashboard toolbar.
function wtProjTabsHTML() {
  var v = WT.view;
  if (['field','confirm','reworks','flags','reports'].indexOf(v) < 0) return '';
  var can = function(k){ return typeof hasPermission !== 'function' || hasPermission(k); };
  var tabs = [['field','📱 Field View']];
  if (can('wt.confirm') || can('wt.acknowledge')) tabs.push(['confirm', '✅ ' + ((typeof hasPermission==='function' && !hasPermission('wt.confirm')) ? 'Acknowledge' : 'Confirm')]);
  if (can('wt.rework') || can('wt.confirm')) tabs.push(['reworks','🔄 Reworks']);
  tabs.push(['flags','🚩 Flags']);
  if (!wtIsFieldTech()) tabs.push(['reports','📈 Reports']);
  return '<div class="wt-proj-tabs" style="display:flex;gap:6px;overflow-x:auto;padding:0 0 12px;margin-top:-6px">' +
    tabs.map(function(t){
      var on = t[0] === v;
      return '<button type="button" class="wt-proj-tab" aria-pressed="'+(on?'true':'false')+'" onclick="wtNav(\''+t[0]+'\')" '+
        'style="flex:0 0 auto;min-height:38px;padding:6px 12px;border-radius:20px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;'+
        'border:1.5px solid '+(on?'#1565c0':'#cfd8e3')+';background:'+(on?'#1565c0':'#fff')+';color:'+(on?'#fff':'#37474f')+'">'+t[1]+'</button>';
    }).join('') + '</div>';
}

// r695: the team is the work order's techs, so a tech taken off the work order loses the job. When a download says the
// open job is no longer his, leave it (a saved copy on the phone could otherwise keep showing an empty job).
function wtProjSig(list) { return (list||[]).map(function(p){ return p.id+'|'+(p.updated_at||''); }).join(','); }
function wtLeaveIfNotMine() {
  if (typeof WT === 'undefined' || !WT.proj || WT.view === 'list' || WT.view === 'builder') return false;
  if (wtIsClosed(WT.proj) || (DB.wtProjects||[]).some(function(p){ return p.id === WT.proj.id; })) return false;
  wtClearViewState(); WT.proj = null; WT.view = 'list';
  if (_wtPageShowing()) wtRenderProjectList();
  showToast('That job is no longer on your list — you were taken off its work order, or it was closed.', 'warning', 9000);
  return true;
}
// r660: opening the project list asks the server for this person's projects, so a tech assigned a minute ago sees
// the project now, not after the next full sync. Redraws only when the list changed.
var _wtRefreshing = false;
async function wtRefreshProjects(){
  if (_wtRefreshing || typeof _sb === 'undefined' || !_sb || (typeof navigator!=='undefined' && navigator.onLine===false)) return;
  _wtRefreshing = true;
  try {
    var r = await _sb.from('wt_projects').select('*').in('status',['active','paused']).order('created_at',{ ascending:false });
    if (r && !r.error && r.data) {
      DB.wtProjects = r.data;
      if (wtLeaveIfNotMine()) return;
      // r695: compare with what the list on screen shows (another download may have changed DB.wtProjects already)
      if ((WT.view === 'list' || !WT.proj) && wtProjSig(r.data) !== WT._listSig && _wtPageShowing()) wtRenderProjectList();
    }
  } catch(e) { console.warn('wtRefreshProjects', e); }
  finally { _wtRefreshing = false; }
}

// ─── r671 COME BACK WHERE YOU WERE (MAP-r671 #12) ───────────────────────────────
// Story 10 (Joe on his phone): a refresh dropped him on the project list. The open job, screen, phase and search are
// kept per environment and per person (12 h); opening Work Tracking with no job open puts them back if the job is
// still there and still theirs. The Projects button clears it (going to the list on purpose).
var WT_VIEW_KEY = (typeof _envKey==='function') ? _envKey('wt_view_state') : 'wt_view_state';
var WT_VIEW_TTL = 12 * 3600 * 1000;
function wtSaveViewState() {
  try {
    if (!WT.proj || !WT.view || WT.view === 'list' || WT._restoring) return;
    localStorage.setItem(WT_VIEW_KEY, JSON.stringify({ pid:WT.proj.id, view:WT.view, phase:WT.fieldPhase||'', search:_wtFieldSearchFor(WT.proj),
      floor: WT.fieldFloorChosen ? (WT.fieldFloorFilter||'') : null, uid: wtCurrentUserId(), at: Date.now() }));
  } catch(e) {}
}
function wtClearViewState() { try { localStorage.removeItem(WT_VIEW_KEY); } catch(e) {} }
function wtReadViewState(now) {
  try {
    var s = JSON.parse(localStorage.getItem(WT_VIEW_KEY) || 'null');
    if (!s || !s.pid || !s.at || ((now || Date.now()) - s.at) > WT_VIEW_TTL) return null;
    if (s.uid && s.uid !== wtCurrentUserId()) return null;
    return s;
  } catch(e) { return null; }
}
async function wtRestoreViewState(s) {
  var p = (DB.wtProjects||[]).find(function(x){ return x.id === s.pid; });
  if (!p && typeof _sb !== 'undefined' && _sb && WT.online) {
    try { var r = await _sb.from('wt_projects').select('*').eq('id', s.pid).maybeSingle(); if (r && r.data) { p = r.data; if (!DB.wtProjects) DB.wtProjects = []; DB.wtProjects.push(p); } } catch(e) {}
  }
  if (!p || wtIsClosed(p)) { wtClearViewState(); wtRenderProjectList(); wtRefreshProjects(); return; }
  WT._restoring = true;
  try {
    WT.fieldSearch = s.search || ''; WT.fieldSearchProj = s.pid;
    if (s.phase) WT._restorePhase = s.phase;
    if (s.floor != null) { WT.fieldFloorProj = s.pid; WT.fieldFloorChosen = true; WT.fieldFloorFilter = s.floor; }
    await wtOpenProject(s.pid);
    var ok = { field:1, confirm:1, flags:1, reworks:1, dashboard:1 };
    if (WT.proj && WT.proj.id === s.pid && ok[s.view] && WT.view !== s.view) {
      if (s.view === 'field') { if (s.phase) WT._restorePhase = s.phase; wtRenderFieldView(); }
      else { WT.view = s.view; wtRenderCurrentView(); }
    }
  } finally { WT._restoring = false; }
  wtSaveViewState();
}

function renderWorkTracking() {
  wtScrollTop();
  wtFlushOfflineQueue();
  if (WT.view === 'builder' && typeof wtRenderBuilder === 'function') { wtRenderBuilder(); return; }   // r684: coming back to the page keeps the job you were building
  if ((WT.view === 'list' || !WT.proj) && !WT._restoreTried) {
    WT._restoreTried = true;
    var _st = wtReadViewState();
    if (_st) { wtRestoreViewState(_st); return; }
  }
  if (WT.view === 'list' || !WT.proj) {
    wtRenderProjectList();
    wtRefreshProjects();
  } else {
    wtRenderCurrentView();
  }
}


// ─── r671 FRESH DATA (MAP-r671 #6) ─────────────────────────────────────────────
// Story 10 (12/26): a project's data loaded only when it was opened from the list — the lead's Confirm screen kept
// saying "0 waiting" after the helper resubmitted, even after Back → Confirm. Now the open screen refreshes itself in
// the background: when Confirm / Field View / the project / Flags / Reworks open (if the data is >10 s old), when the
// app comes back to the front, and every 45 s while a project screen is showing. It redraws only when something
// changed, never while a window is open or someone is typing, and Field View keeps its search, phase and scroll.
var WT_REFRESH_MS = 45000, WT_REFRESH_STALE_MS = 10000, _wtRefreshBusy = false;
function _wtDataSig(d) {
  d = d || {};
  var sig = function(list, f){ var n = 0, mx = '', st = {}; (list||[]).forEach(function(x){ n++; var u = x.updated_at || x.created_at || ''; if (u > mx) mx = u; var s = x[f] || ''; st[s] = (st[s]||0) + 1; }); return n + '/' + mx + '/' + JSON.stringify(st); };
  return [sig(d.checkoffs,'status'), sig(d.flags,'status'), sig(d.reworks,'status'), sig(d.items,'room_id'), sig(d.rooms,'floor_id'), (d.lastAck && d.lastAck.acked_at) || '', sig(d.handouts,'assigned_to_name')].join('|');   // r697: hand-outs too
}
function wtSafeToRedraw() {
  if (document.querySelector('.modal-overlay.open, #wt-photo-viewer')) return false;
  var a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && document.getElementById('wt-main') && document.getElementById('wt-main').contains(a)) return false;
  return true;
}
function _wtPageShowing() { var m = document.getElementById('wt-main'); return !!(m && m.offsetParent !== null); }
async function wtRefreshProjectData(reason) {
  if (_wtRefreshBusy || !WT.proj || !WT.online || typeof _sb === 'undefined' || !_sb) return false;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false;
  if (!WT.view || WT.view === 'list' || WT.view === 'reports' || WT.view === 'builder' || !_wtPageShowing()) return false;
  var pid = WT.proj.id;
  _wtRefreshBusy = true;
  try {
    var before = _wtDataSig(WT.data[pid]);
    await wtLoadProjectData(pid, { quiet:true });
    if (!WT.proj || WT.proj.id !== pid) return false;
    var changed = _wtDataSig(WT.data[pid]) !== before;
    if (changed) {
      WT.rollupAt = 0;
      if (wtSafeToRedraw()) {
        var c = document.getElementById('content'), sy = window.scrollY, cy = c ? c.scrollTop : 0;
        WT._refreshing = true;
        try { wtRenderCurrentView(); } finally { WT._refreshing = false; }
        if (WT.view !== 'field') { window.scrollTo(0, sy); if (c) c.scrollTop = cy; }
      } else WT._redrawPending = true;
    }
    return changed;
  } catch(e) { console.warn('wtRefreshProjectData', reason, e); return false; }
  finally { _wtRefreshBusy = false; }
}
// called by the screens that show live work — refreshes only when the data is older than 10 s
function wtMaybeRefresh(reason) {
  if (WT._refreshing || !WT.proj) return;
  var at = (WT.loadedAt || {})[WT.proj.id] || 0;
  if (Date.now() - at > WT_REFRESH_STALE_MS) setTimeout(function(){ wtRefreshProjectData(reason || 'open'); }, 0);
}
if (typeof window !== 'undefined' && !window._wtRefreshTimer) {
  window._wtRefreshTimer = setInterval(function(){
    if (WT._redrawPending && wtSafeToRedraw() && _wtPageShowing() && WT.view !== 'reports') { WT._redrawPending = false; WT._refreshing = true; try { wtRenderCurrentView(); } finally { WT._refreshing = false; } }
    wtRefreshProjectData('tick');
    if (WT.proj && _wtPageShowing()) wtRefreshProjects();   // r695: notices being taken off the work order
  }, WT_REFRESH_MS);
  document.addEventListener('visibilitychange', function(){ if (document.visibilityState === 'visible') wtMaybeRefresh('visible'); });
}

function wtRenderCurrentView() {
  wtApplyWords();   // r698: the company's own step names
  switch (WT.view) {
    case 'list':      wtRenderProjectList();       break;
    case 'dashboard': wtRenderDashboard();         break;
    case 'building':  wtRenderBuildingView();      break;
    case 'floor':     wtRenderFloorView();         break;
    case 'room':      wtRenderRoomView();          break;
    case 'field':     wtRenderFieldView();         break;
    case 'confirm':   wtRenderConfirmView();       break;
    case 'reworks':   wtRenderReworksView();       break;
    case 'flags':     wtRenderFlagsView();         break;
    case 'reports':   wtRenderReportsView();       break;
    case 'builder':   if (typeof wtRenderBuilder === 'function') wtRenderBuilder(); else wtRenderProjectList(); break;   // r684
    default:          wtRenderProjectList();
  }
}


function wtProjectCard(p) {
  var statusColor = { active:'#2e7d32', paused:'#e65100', completed:'#1565c0', archived:'#90a4ae' };
  return '<div class="card" style="transition:box-shadow .15s;border-left:3px solid '+(statusColor[p.status]||'#90a4ae')+'" onmouseenter="this.style.boxShadow=\'0 6px 20px rgba(0,0,0,.12)\'" onmouseleave="this.style.boxShadow=\'\'" >'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px">'+
      '<div style="flex:1;min-width:0">'+
        '<div style="font-size:16px;font-weight:800;color:#0d1b2a">'+escHtml(p.name)+'</div>'+
        (p.customer_name?'<div style="font-size:12px;color:#546e7a;margin-top:2px">'+escHtml(p.customer_name)+'</div>':'')+
        (p.systems&&p.systems.length?'<div style="font-size:11px;color:#90a4ae;margin-top:2px">'+p.systems.length+' systems selected</div>':'')+
      '</div>'+
      '<span style="font-size:11px;font-weight:700;padding:3px 10px;border-radius:12px;background:'+(statusColor[p.status]||'#90a4ae')+'20;color:'+(statusColor[p.status]||'#90a4ae')+';flex-shrink:0">'+
        (p.status||'active').toUpperCase()+
      '</span>'+
    '</div>'+
    '<div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid #f0f0f0">'+
      '<div style="font-size:12px;color:#90a4ae">Created '+new Date(p.created_at).toLocaleDateString()+'</div>'+
      '<button onclick="wtOpenProject(\''+p.id+'\')" class="btn btn-primary btn-sm">Open Project →</button>'+
    '</div>'+
  '</div>';
}
async function wtOpenProject(projId) {
  try {
    var p = (DB.wtProjects||[]).find(function(x){ return x.id===projId; });
    if (!p) {
      // Try a direct Supabase fetch if not in local cache
      if (_sb) {
        var { data:pd } = await _sb.from('wt_projects').select('*').eq('id',projId).single();
        if (pd) { p = pd; if (!DB.wtProjects) DB.wtProjects=[]; DB.wtProjects.push(pd); saveDB(); }
      }
      if (!p) { showToast('Project not found — try refreshing the page','error'); return; }
    }
    WT.proj = p;
    if (typeof btRecord === 'function') btRecord('wt', p.id, p.name||'Job', p.customer_name||'');   // r708 Backtrack
    WT.bldgId = null; WT.floorId = null; WT.roomId = null;
    // Field techs skip the dashboard entirely — go straight to Field View
    WT.view = wtIsFieldTech() ? 'field' : 'dashboard';
    wtScrollTop();
    var el = document.getElementById('wt-main');
    if (el) el.innerHTML = '<div style="padding:60px;text-align:center;color:#546e7a"><div style="font-size:32px;margin-bottom:12px">&#x231B;</div><div style="font-size:16px;font-weight:600">Loading '+escHtml(p.name)+'...</div></div>';
    await wtLoadProjectData(projId);
    if (wtIsFieldTech()) { wtRenderFieldView(); } else { wtRenderDashboard(); }
  } catch(e) {
    console.error('wtOpenProject error:', e);
    showToast('Error: '+(e.message||String(e)),'error');
  }
}


function wtDashTab(tab) {
  WT.dashTab = tab;
  var el = document.getElementById('wt-dash-content');
  if (el) el.innerHTML = wtRenderDashContent();
  // Re-render the toggle buttons
  document.querySelectorAll('[onclick^="wtDashTab"]').forEach(function(b){
    var t = b.getAttribute('onclick').match(/'([^']+)'/)[1];
    b.style.border = '2px solid '+(WT.dashTab===t?'#1565c0':'#e0e0e0');
    b.style.background = WT.dashTab===t?'#1565c0':'#fff';
    b.style.color = WT.dashTab===t?'#fff':'#546e7a';
  });
}

function wtRenderDashContent() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  if (WT.dashTab === 'heatmap')  return wtHeatmap();
  if (WT.dashTab === 'table')    return wtPhaseTable();
  if (WT.dashTab === 'day')      return wtDayDrill();
  if (WT.dashTab === 'plan' && typeof wtPlanTabHTML === 'function') {   // r703: floor plans
    setTimeout(function(){ wtPlanHydrate(document.getElementById('wt-dash-content')); }, 0);
    return wtPlanTabHTML();
  }
  return '';
}

function wtHeatmap() {
  var d = wtProjData();
  var buildings = d.buildings || [];
  if (!buildings.length) return '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">No buildings yet. Click "+ Building" to add one.</div>';

  return buildings.map(function(b) {
    var pct = wtBuildingPct(b.id);
    var color = pct===100?'#2e7d32':pct>=75?'#1565c0':pct>=50?'#f57c00':pct>=25?'#e65100':'#c62828';
    var bg = pct===100?'#e8f5e9':pct>=75?'#e3f2fd':pct>=50?'#fff3e0':pct>=25?'#fff8e1':'#ffebee';
    var items = (d.items||[]).filter(function(i){ return i.building_id===b.id; });
    var pending = (d.reworks||[]).filter(function(r){ return r.building_id===b.id && r.status!=='resolved'; });
    var floors = (d.floors||[]).filter(function(f){ return f.building_id===b.id; });

    return '<div class="card" style="margin-bottom:12px;border-left:4px solid '+color+';cursor:pointer" onclick="wtNavBuilding(\''+b.id+'\')">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">'+
        '<div>'+
          '<div style="font-size:16px;font-weight:800;color:#0d1b2a">'+escHtml(b.name)+'</div>'+
          '<div style="font-size:12px;color:#546e7a">'+
            floors.length+' floors · '+items.length+' items'+
            (pending.length?' · <span style="color:#c62828;font-weight:600">'+pending.length+' open reworks</span>':'')+
          '</div>'+
        '</div>'+
        '<div style="background:'+bg+';border-radius:12px;padding:8px 16px;text-align:center">'+
          '<div style="font-size:28px;font-weight:900;color:'+color+'">'+pct+'%</div>'+
          '<div style="font-size:10px;font-weight:700;color:'+color+';text-transform:uppercase">Complete</div>'+
        '</div>'+
      '</div>'+
      // Phase breakdown per building
      '<div style="display:flex;gap:4px">'+
        WT_PHASES.map(function(ph){
          var p = wtPhasePct(ph.id, b.id);
          return '<div style="flex:1;min-width:0;text-align:center">'+
            '<div style="font-size:9px;font-weight:700;color:'+ph.color+';margin-bottom:2px">'+ph.short+'</div>'+
            '<div style="background:#e0e0e0;border-radius:3px;height:8px">'+
              '<div style="background:'+ph.color+';height:8px;border-radius:3px;width:'+p+'%"></div>'+
            '</div>'+
            '<div style="font-size:9px;color:#90a4ae;margin-top:1px">'+p+'%</div>'+
          '</div>';
        }).join('')+
      '</div>'+
    '</div>';
  }).join('');
}

function wtPhaseTable() {
  var d = wtProjData();
  var buildings = d.buildings || [];
  if (!buildings.length) return '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">No buildings yet.</div>';

  var hdr = '<th style="text-align:left;padding:10px 12px;background:#f5f7fa;font-size:12px;font-weight:700;color:#546e7a;border-bottom:2px solid #e0e0e0">Building</th>'+
    WT_PHASES.map(function(ph){
      return '<th style="text-align:center;padding:10px 8px;background:#f5f7fa;font-size:11px;font-weight:700;color:'+ph.color+';border-bottom:2px solid #e0e0e0">'+ph.short+'</th>';
    }).join('')+
    '<th style="text-align:center;padding:10px 8px;background:#f5f7fa;font-size:12px;font-weight:700;color:#546e7a;border-bottom:2px solid #e0e0e0">Total</th>';

  var rows = buildings.map(function(b){
    var cells = WT_PHASES.map(function(ph){
      var p = wtPhasePct(ph.id, b.id);
      var c = p===100?'#2e7d32':p>=50?'#1565c0':'#546e7a';
      return '<td style="text-align:center;padding:10px 8px;border-bottom:1px solid #f0f0f0">'+
        '<div style="font-size:14px;font-weight:700;color:'+c+'">'+p+'%</div>'+
        '<div style="background:#e0e0e0;border-radius:2px;height:4px;width:50px;margin:4px auto 0">'+
          '<div style="background:'+c+';height:4px;border-radius:2px;width:'+p+'%"></div>'+
        '</div>'+
      '</td>';
    }).join('');
    var total = wtBuildingPct(b.id);
    var tc = total===100?'#2e7d32':total>=50?'#1565c0':'#546e7a';
    return '<tr onclick="wtNavBuilding(\''+b.id+'\')" style="cursor:pointer" onmouseenter="this.style.background=\'#f9f9f9\'" onmouseleave="this.style.background=\'\'">'+
      '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-weight:700;font-size:13px;color:#0d1b2a">'+escHtml(b.name)+'</td>'+
      cells+
      '<td style="text-align:center;padding:10px 8px;border-bottom:1px solid #f0f0f0">'+
        '<span style="font-size:15px;font-weight:800;color:'+tc+'">'+total+'%</span>'+
      '</td>'+
    '</tr>';
  }).join('');

  return '<div class="card" style="overflow-x:auto">'+
    '<table style="width:100%;border-collapse:collapse">'+
      '<thead><tr>'+hdr+'</tr></thead>'+
      '<tbody>'+rows+'</tbody>'+
    '</table>'+
  '</div>';
}

function wtDayDrill() {
  var d = wtProjData();
  var dateInput = WT.dayFilter || new Date().toISOString().slice(0,10);
  var checkoffs = (d.checkoffs||[]).filter(function(c){
    return c.checked_at && c.checked_at.slice(0,10)===dateInput;
  });

  var grouped = {}; // user_name → [{item,phase,note,time}]
  checkoffs.forEach(function(c){
    var techList = Array.isArray(c.checked_by) ? c.checked_by : [];
    if (!techList.length && c.checked_by_name) techList = [{user_name:c.checked_by_name}];
    techList.forEach(function(t){
      var name = t.user_name||'Unknown';
      if (!grouped[name]) grouped[name]=[];
      var item = (d.items||[]).find(function(i){ return i.id===c.item_id; });
      grouped[name].push({ item:item, phase:c.phase, note:c.note, status:c.status, time:c.checked_at });
    });
  });

  return '<div class="card" style="margin-bottom:12px">'+
    '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">'+
      '<div class="card-title" style="margin:0">📅 Day Drill</div>'+
      '<input type="date" value="'+dateInput+'" onchange="WT.dayFilter=this.value;document.getElementById(\'wt-dash-content\').innerHTML=wtRenderDashContent()" '+
        'style="padding:6px 10px;border:1px solid #e0e0e0;border-radius:8px;font-size:13px">'+
      '<span style="font-size:13px;color:#546e7a">'+checkoffs.length+' check-offs on this day</span>'+
    '</div>'+
  '</div>'+
  (!Object.keys(grouped).length
    ? '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">No check-offs recorded on this date.</div>'
    : Object.keys(grouped).map(function(name){
        var checks = grouped[name];
        return '<div class="card" style="margin-bottom:12px">'+
          '<div style="font-size:15px;font-weight:800;color:#0d1b2a;margin-bottom:12px">👷 '+escHtml(name)+' &mdash; '+checks.length+' items</div>'+
          '<table style="width:100%;border-collapse:collapse">'+
            checks.map(function(c){
              var ph = WT_PHASES_ALL.find(function(x){ return x.id===c.phase; }) || {};
              return '<tr>'+
                '<td style="padding:8px 12px;border-bottom:1px solid #f0f0f0;font-size:13px">'+escHtml((c.item&&c.item.name)||'Unknown item')+'</td>'+
                '<td style="padding:8px 12px;border-bottom:1px solid #f0f0f0"><span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:'+(ph.bg||'#f5f5f5')+';color:'+(ph.color||'#546e7a')+'">'+escHtml(ph.short||c.phase)+'</span></td>'+
                '<td style="padding:8px 12px;border-bottom:1px solid #f0f0f0;font-size:12px;color:#546e7a">'+escHtml(c.note||'')+'</td>'+
                '<td style="padding:8px 12px;border-bottom:1px solid #f0f0f0;font-size:11px;color:#90a4ae">'+(c.time?new Date(c.time).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}):'')+'</td>'+
              '</tr>';
            }).join('')+
          '</table>'+
        '</div>';
      }).join('')
  );
}

// ─── NAVIGATION ───────────────────────────────────────────────────────────────
function wtNav(view) {
  WT.view = view;
  wtScrollTop();
  wtRenderCurrentView();
}

function wtNavBuilding(bldgId) {
  WT.view = 'building'; WT.bldgId = bldgId;
  wtScrollTop(); wtRenderBuildingView();
}

function wtNavFloor(floorId) {
  WT.view = 'floor'; WT.floorId = floorId;
  wtScrollTop(); wtRenderFloorView();
}

function wtNavRoom(roomId) {
  WT.view = 'room'; WT.roomId = roomId;
  wtScrollTop(); wtRenderRoomView();
}

function wtBreadcrumb() {
  var crumbs = [{ label:'Projects', onclick:'WT.view=\'list\'; WT.proj=null; wtRenderProjectList()' }];
  if (WT.proj) crumbs.push({ label:escHtml(WT.proj.name), onclick:'wtNav(\'dashboard\')' });
  if (WT.view==='building'||WT.view==='floor'||WT.view==='room') {
    var d = wtProjData();
    if (WT.bldgId) {
      var b = (d.buildings||[]).find(function(x){ return x.id===WT.bldgId; });
      if (b) crumbs.push({ label:escHtml(b.name), onclick:'wtNavBuilding(\''+WT.bldgId+'\')' });
    }
    if (WT.floorId) {
      var f = (d.floors||[]).find(function(x){ return x.id===WT.floorId; });
      if (f) crumbs.push({ label:escHtml(f.name), onclick:'wtNavFloor(\''+WT.floorId+'\')' });
    }
    if (WT.roomId) {
      var r = (d.rooms||[]).find(function(x){ return x.id===WT.roomId; });
      if (r) crumbs.push({ label:escHtml(r.name) });
    }
  } else if (WT.view!=='list'&&WT.view!=='dashboard') {
    crumbs.push({ label: {field:'Field View',confirm:'Confirm',reworks:'Reworks',flags:'Flags',reports:'Reports'}[WT.view]||WT.view });
  }

  return '<div style="display:flex;align-items:center;gap:6px;margin-bottom:16px;font-size:13px">'+
    crumbs.map(function(c,i){
      return (c.onclick&&i<crumbs.length-1)
        ? '<span onclick="'+c.onclick+'" style="color:#1565c0;cursor:pointer;font-weight:600">'+c.label+'</span>'
        : '<span style="color:'+(i<crumbs.length-1?'#90a4ae':'#0d1b2a')+';font-weight:'+(i<crumbs.length-1?'400':'700')+'">'+c.label+'</span>';
    }).join('<span style="color:#90a4ae;margin:0 2px">›</span>')+
  '</div>';
}





// ─── CHECK-OFF MODAL ──────────────────────────────────────────────────────────
var _wtCheckoffItem = null;
var _wtCheckoffPhase = null;
var _wtCheckoffPhotos = [];

function openWTCheckoffModal(itemId, phase) {
  if (wtIsVerifyPhase(phase) && !wtCanVerify()) { showToast('Verification is done by a lead or manager', 'info', 6000); return; }   // r670
  var d = wtProjData();
  _wtCheckoffItem  = (d.items||[]).find(function(i){ return i.id===itemId; });
  _wtCheckoffPhase = phase;
  _wtCheckoffPhotos = [];
  if (!_wtCheckoffItem) return;

  var ph = WT_PHASES_ALL.find(function(x){ return x.id===phase; }) || {};
  var co = wtGetCheckoff(itemId, phase);
  var isVerify = ph.isVerify;
  var canVerify = wtIsVerifyRole();
  var locked = co && co.status==='confirmed';

  var existingCheckers = '';
  // r667 (Story 9): the tech never saw WHY his work was sent back
  if (co && co.status==='rejected') existingCheckers += wtRejectedNoteHTML(co);
  if (co && Array.isArray(co.checked_by) && co.checked_by.length) {
    existingCheckers += '<div style="margin-bottom:12px;padding:10px;background:#f5f7fa;border-radius:8px">'+
      '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:6px">ALREADY CHECKED BY</div>'+
      co.checked_by.map(function(t){
        return '<div style="font-size:13px;font-weight:600;color:#0d1b2a">✓ '+escHtml(t.user_name||'')+'<span style="font-size:11px;color:#90a4ae;margin-left:8px">'+(t.checked_at?new Date(t.checked_at).toLocaleString():'')+'</span></div>';
      }).join('')+
    '</div>';
  }

  var html = '<div class="modal-overlay open" id="wt-checkoff-modal" onclick="if(event.target===this)closeWTCheckoffModal()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head" style="border-bottom-color:'+ph.color+'">'+
        '<h3 style="color:'+ph.color+'">'+escHtml(ph.label||phase)+'</h3>'+
        '<button class="btn-icon" onclick="closeWTCheckoffModal()">✕</button>'+
      '</div>'+
      '<div class="modal-body">'+
        '<div style="font-size:15px;font-weight:700;color:#0d1b2a;margin-bottom:16px">'+escHtml(_wtCheckoffItem.name)+'</div>'+
        existingCheckers+
        (locked
          ? '<div style="padding:16px;background:#e8f5e9;border-radius:8px;color:#2e7d32;font-weight:600;text-align:center">'+
              '✅ '+escHtml(wtWord('confirmed'))+' by '+escHtml(co.confirmed_by_name||'')+'<br>'+
              '<span style="font-size:11px;font-weight:400">'+(co.confirmed_at?new Date(co.confirmed_at).toLocaleString():'')+'</span>'+
            '</div>'+
            ((typeof hasPermission==='function'&&hasPermission('wt.reopen'))
              ? '<button class="btn btn-outline btn-sm" style="margin-top:12px;width:100%" onclick="wtUnlockCheckoff(\''+itemId+'\',\''+phase+'\')">🔓 Back Office Unlock</button>'
              : '')
          : '<div>'+
              (isVerify&&!canVerify
                ? '<div style="padding:12px;background:#fff3e0;border-radius:8px;color:#e65100;font-size:13px;font-weight:600;margin-bottom:12px">'+
                    '⚠ Verification phases require Lead Tech or Project Manager'+
                  '</div>'
                : '')+
              '<div style="margin-bottom:12px">'+
                '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">STATUS</label>'+
                '<div style="display:flex;gap:8px">'+
                  '<button id="wt-co-btn-complete" onclick="wtCoSelectStatus(\'complete\',\''+ph.color+'\',\''+ph.bg+'\')" style="flex:1;padding:14px;border:2px solid #e0e0e0;border-radius:10px;background:#fff;font-size:14px;font-weight:700;cursor:pointer">&#x2713; Complete</button>'+
                  '<button id="wt-co-btn-progress" onclick="wtCoSelectStatus(\'in_progress\',\'#f57c00\',\'#fff8e1\')" style="flex:1;padding:14px;border:2px solid #e0e0e0;border-radius:10px;background:#fff;font-size:14px;font-weight:700;cursor:pointer">&#x23F3; In Progress</button>'+
                '</div>'+
                '<input type="hidden" id="wt-co-status" value="'+(co?co.status||'':'')+'">'+
              '</div>'+
              '<div style="margin-bottom:12px">'+
                '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">NOTE (optional)</label>'+
                '<textarea id="wt-co-note" rows="2" placeholder="Any notes about this phase..." '+
                  'style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #e0e0e0;border-radius:8px;font-size:13px;resize:vertical">'+escHtml((co&&co.note)||'')+'</textarea>'+
              '</div>'+
              // Photo upload
              ((item_photo_required(itemId,phase))
                ? '<div data-wt-photo-needed style="margin-bottom:12px;padding:10px;background:#fff3e0;border-radius:8px;font-size:13px;font-weight:700;color:#e65100">📸 Add a photo to finish this step — this item type needs one.</div>'
                : '')+
              '<div style="margin-bottom:16px">'+
                '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">PHOTOS</label>'+
                '<div id="wt-co-photo-list" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px"></div>'+
                '<label style="cursor:pointer;display:inline-block;padding:8px 14px;background:#f5f7fa;border:2px dashed #ccc;border-radius:8px;font-size:13px;color:#546e7a">'+
                  '📸 Add Photo <input type="file" accept="image/*" multiple onchange="wtAddCheckoffPhotos(this)" style="display:none">'+
                '</label>'+
              '</div>'+
              // r697: hand this one item to a tech on the work order (Hand Out Work permission)
              ((wtCanHandOut() && wtWOTeamNames().length)
                ? '<div data-wt-handto style="display:flex;gap:6px;align-items:center;margin-bottom:12px;font-size:12px;color:#546e7a"><label for="wt-co-handto" style="font-weight:700;white-space:nowrap">✋ Hand this item to</label>'+
                    '<select id="wt-co-handto" style="flex:1;min-width:0;padding:6px;border:1px solid #cfd8dc;border-radius:8px"><option value="">— pick a tech —</option>'+
                    wtWOTeamNames().map(function(n){ return '<option>'+escHtml(n)+'</option>'; }).join('')+'</select>'+
                    '<button type="button" class="btn btn-outline btn-sm" onclick="wtHandItemFromWindow(\''+itemId+'\')">Hand out</button></div>'
                : '')+
              '<div style="display:flex;gap:8px">'+
                '<button class="btn btn-primary" style="flex:1;padding:14px;font-size:14px" onclick="wtSubmitCheckoff()">Submit</button>'+
                (!wtIsFieldTech()&&co&&(co.status==='complete'||co.status==='in_progress')&&canVerify&&!wtIsMyCheckoff(co)   // r662: never your own
                  ? '<button class="btn btn-success" style="flex:1" onclick="wtConfirmCheckoff(\''+itemId+'\',\''+phase+'\')" >&#x2705; Confirm</button>'
                  : '')+
                (!wtIsFieldTech()&&co&&co.status!=='rejected'&&co.status!=='confirmed'&&(typeof hasPermission==='function'&&hasPermission('wt.confirm'))
                  ? '<button class="btn btn-outline" onclick="wtRejectCheckoffPrompt(\''+itemId+'\',\''+phase+'\')">Reject</button>'
                  : '')+
              '</div>'+
            '</div>'
        )+
      '</div>'+
    '</div>'+
  '</div>';

  var existing = document.getElementById('wt-checkoff-modal');
  if (existing) existing.remove();
  document.body.insertAdjacentHTML('beforeend', html);

  // Pre-highlight the current status button if one exists
  if (co && co.status && (co.status === 'complete' || co.status === 'in_progress')) {
    setTimeout(function(){
      var statusVal = co.status;
      var color = statusVal === 'complete' ? '#1565c0' : '#f57c00';
      var bg    = statusVal === 'complete' ? '#e3f2fd' : '#fff8e1';
      var btnId = statusVal === 'complete' ? 'wt-co-btn-complete' : 'wt-co-btn-progress';
      var btn = document.getElementById(btnId);
      if (btn) { btn.style.border='2px solid '+color; btn.style.background=bg; btn.style.color=color; }
    }, 50);
  }
}

// ─── r671 PHOTOS (MAP-r671 #7) ─────────────────────────────────────────────────
// Story 10 (12/26): photos were saved as full-size base64 inside each row — a 3–5 MB phone photo per check-off, every
// project open downloaded them all, and offline they sat in small phone storage. Now: shrink on the phone
// (compressImage, 1600 px), upload to the job-photos bucket, save only the path. Offline the shrunk copy waits in the
// queue and is uploaded when the queue sends. Old base64 photos still show.
var WT_PHOTO_MAX = 1600, WT_PHOTO_Q = 0.8;
function _wtFileToDataUrl(f) {
  return new Promise(function(res, rej){ var r = new FileReader(); r.onload = function(e){ res(e.target.result); }; r.onerror = rej; r.readAsDataURL(f); });
}
async function wtPrepPhoto(file) {
  var f = file;
  try { if (typeof compressImage === 'function') f = await compressImage(file, { maxDim:WT_PHOTO_MAX, quality:WT_PHOTO_Q }); } catch(e) {}
  return await _wtFileToDataUrl(f);
}
async function wtPrepPhotos(files) {
  var out = [];
  for (var i = 0; i < (files ? files.length : 0); i++) { try { out.push(await wtPrepPhoto(files[i])); } catch(e) { console.warn('wtPrepPhoto', e); } }
  return out;
}
function _wtIsDataPhoto(v) { return typeof v === 'string' && v.indexOf('data:') === 0; }
function _wtDataUrlToBlob(u) {
  var p = String(u).split(','), m = (p[0].match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  var b = atob(p[1] || ''), a = new Uint8Array(b.length);
  for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return new Blob([a], { type:m });
}
async function wtStorePhoto(v, projId) {
  if (!_wtIsDataPhoto(v)) return v;                                   // already a stored path (or an old link)
  if (typeof _sb === 'undefined' || !_sb || !WT.online) return v;     // offline — stays in the queue as the shrunk copy
  var path = 'wt/' + (projId || 'misc') + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
  var up = await _sb.storage.from('job-photos').upload(path, _wtDataUrlToBlob(v), { contentType:'image/jpeg', upsert:false, cacheControl:'3600' });
  if (up && up.error) throw new Error('Photo upload failed: ' + (up.error.message || up.error));
  return path;
}
async function wtStorePhotos(list, projId) {
  var out = [];
  for (var i = 0; i < (list || []).length; i++) out.push(await wtStorePhoto(list[i], projId));
  return out;
}
// One way to show a Work Tracking photo: an old base64 / link shows as-is; a stored path gets a signed link (data-sp →
// hydrateSignedMedia in core.js). Tap → full size.
function wtPhotoTag(v, size) {
  if (!v) return '';
  size = size || 56;
  var st = 'width:'+size+'px;height:'+size+'px;object-fit:cover;border-radius:6px;cursor:zoom-in;background:#eceff1;flex-shrink:0';
  var isPath = !/^(data:|https?:|blob:)/.test(v);
  return '<img ' + (isPath ? 'src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-sp="'+escHtml(v)+'"' : 'src="'+escHtml(v)+'"') +
    ' alt="Photo" style="'+st+'" onclick="event.stopPropagation();wtViewPhoto(this)">';
}
function wtViewPhoto(img) {
  var src = img && img.src; if (!src || /R0lGODlhAQABAAAAACw/.test(src)) return;
  var o = document.createElement('div');
  o.id = 'wt-photo-viewer';
  o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:5000;display:flex;align-items:center;justify-content:center;padding:12px;cursor:zoom-out';
  o.innerHTML = '<img src="'+escHtml(src)+'" alt="Photo" style="max-width:96vw;max-height:90vh;border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,.6)">'+
    '<button aria-label="Close" style="position:absolute;top:14px;right:14px;width:40px;height:40px;border-radius:50%;border:none;background:#fff;font-size:18px;font-weight:800;cursor:pointer">✕</button>';
  o.onclick = function(){ o.remove(); };
  var old = document.getElementById('wt-photo-viewer'); if (old) old.remove();
  document.body.appendChild(o);
}
function wtPhotoRowHTML(list, size) {
  list = (list || []).filter(Boolean);
  if (!list.length) return '';
  return '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">' + list.map(function(p){ return wtPhotoTag(p, size); }).join('') + '</div>';
}

function item_photo_required(itemId, phase) {
  var d = wtProjData();
  return wtNeedsPhoto((d.items||[]).find(function(i){ return i.id===itemId; }), phase);
}
// r696 (Joe 12/28): an item type can need a photo to finish Test & Label. The item carries it (photo_required_phases,
// copied from its catalog type when made); the server's trg_wt_checkoff_rules refuses the same thing.
function wtNeedsPhoto(item, phase) {
  return !!item && Array.isArray(item.photo_required_phases) && item.photo_required_phases.indexOf(phase) >= 0;
}
function wtNeedsPhotoMsg(phase) {
  var ph = WT_PHASES_ALL.find(function(x){ return x.id === phase; });
  return 'This item needs a photo to finish ' + ((ph && ph.label) || 'this step') + ' — add one.';
}
// The catalog switch: missing = ON (Joe 12/28: default ON). Every item made from the type copies it.
function wtCatPhotoOn(ci) { return !!ci && ci.photo_tl !== false; }
function wtCatPhotoPhases(ci) { return wtCatPhotoOn(ci) ? ['testing'] : []; }

async function wtAddCheckoffPhotos(input) {
  if (!input.files) return;
  var files = Array.from(input.files); input.value = '';
  for (var i = 0; i < files.length; i++) {
    try { _wtCheckoffPhotos.push({ dataUrl: await wtPrepPhoto(files[i]), name: files[i].name }); } catch(e) { showToast('That photo could not be read','error'); }
    wtRenderCheckoffPhotoList();
  }
}

function wtRenderCheckoffPhotoList() {
  var list = document.getElementById('wt-co-photo-list'); if (!list) return;
  list.innerHTML = _wtCheckoffPhotos.map(function(p,i){
    return '<div style="position:relative">'+
      '<img src="'+p.dataUrl+'" style="width:60px;height:60px;object-fit:cover;border-radius:6px">'+
      '<button onclick="_wtCheckoffPhotos.splice('+i+',1);wtRenderCheckoffPhotoList()" '+
        'style="position:absolute;top:-6px;right:-6px;background:#c62828;color:#fff;border:none;border-radius:50%;width:18px;height:18px;font-size:10px;cursor:pointer;display:flex;align-items:center;justify-content:center">✕</button>'+
    '</div>';
  }).join('');
}

async function wtSubmitCheckoff() {
  if (typeof hasPermission==='function' && !hasPermission('wt.checkoff')) { showToast('You do not have permission to complete check-offs','error'); return; }
  var status = (document.getElementById('wt-co-status')||{}).value;
  if (!status) { showToast('Please select Complete or In Progress', 'warning'); return; }
  if (!_wtCheckoffItem || !_wtCheckoffPhase) return;

  var note = (document.getElementById('wt-co-note')||{}).value || '';
  var projId = WT.proj ? WT.proj.id : null;
  var co = wtGetCheckoff(_wtCheckoffItem.id, _wtCheckoffPhase) || {};
  // r694 (#7) work in order · (#10, Joe: "when someone fixes something, they should always have to submit a picture")
  var _blk = (status === 'complete' || status === 'in_progress') && co.status !== 'complete' && co.status !== 'confirmed' ? wtOrderBlock(_wtCheckoffItem, _wtCheckoffPhase) : null;
  if (_blk) { showToast(wtOrderBlockMsg(_blk), 'warning', 7000); return; }
  if (co.status === 'rejected' && status === 'complete' && !_wtCheckoffPhotos.length) {
    showToast('A fix needs a photo — add one, then resubmit.', 'warning', 7000); return;
  }
  // r696: the item type needs a photo to finish this step (a photo already on the check-off counts)
  if (status === 'complete' && co.status !== 'complete' && co.status !== 'confirmed' && wtNeedsPhoto(_wtCheckoffItem, _wtCheckoffPhase) &&
      !_wtCheckoffPhotos.length && !(Array.isArray(co.photos) && co.photos.length)) {
    showToast(wtNeedsPhotoMsg(_wtCheckoffPhase), 'warning', 7000); return;
  }

  // Build or update checked_by array (multi-tech support)
  var checkers = Array.isArray(co.checked_by) ? co.checked_by.slice() : [];
  var myEntry = { user_id: wtCurrentUserId(), user_name: wtCurrentUserName(), checked_at: new Date().toISOString() };
  var myIdx = checkers.findIndex(function(t){ return t.user_id === wtCurrentUserId(); });
  if (myIdx >= 0) checkers[myIdx] = myEntry; else checkers.push(myEntry);

  var payload = {
    item_id:     _wtCheckoffItem.id,
    project_id:  projId,
    phase:       _wtCheckoffPhase,
    status:      status,
    checked_by:  checkers,
    checked_at:  new Date().toISOString(),
    note:        note,
    photos:      _wtCheckoffPhotos.map(function(p){ return p.dataUrl; }),   // r671: uploaded to job-photos in wtSaveCheckoff (or queued offline)
    offline_id:  'offl_'+Date.now(),
  };

  try {
    var _sv = await wtSaveCheckoff(payload);
    closeWTCheckoffModal();
    wtRenderCurrentView();
    if (_sv && _sv.__queued && WT.online) showToast(WT_NO_SIGNAL_MSG, 'warning', 8000);   // r689
    else showToast((status==='complete'?'✅':'⏳')+' Check-off saved', 'success');
    if (status === 'complete') setTimeout(wtCheckHandoutDone, 400);   // r697
  } catch(e) {
    showToast('Error saving: '+e.message, 'error');
  }
}

/* r662: wtConfirmCheckoff lives with the confirm screen below (one copy — this older one changed the screen before the server answered) */

async function wtUnlockCheckoff(itemId, phase) {
  if (typeof hasPermission==='function' && !hasPermission('wt.reopen')) { showToast('You do not have permission to reopen confirmed check-offs','error'); return; }
  if (!(await showConfirm('This will unlock a confirmed check-off. Back office only. Continue?', { title:'Unlock check-off', okLabel:'Unlock', danger:true }))) return;   // r369: in-app dialog
  var co = wtGetCheckoff(itemId, phase);
  if (!co) return;
  try {
    var payload = Object.assign({}, co, { status:'complete', confirmed_by:null, confirmed_by_name:null, confirmed_at:null });
    await wtSaveCheckoff(payload);
    closeWTCheckoffModal();
    wtRenderCurrentView();
    showToast('🔓 Check-off unlocked', 'info');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

async function wtRejectCheckoffPrompt(itemId, phase) {
  var reason = (await showPrompt('Send back', 'Why is it going back? The tech sees this.', {}));   // r671: the button says Send back — so does the window
  if (!reason) return;
  var co = wtGetCheckoff(itemId, phase);
  if (!co) return;
  try {
    var payload = Object.assign({}, co, {
      status: 'rejected',
      rejected_by: wtCurrentUserId(),
      rejected_by_name: wtCurrentUserName(),
      rejected_at: new Date().toISOString(),
      rejection_reason: reason,
    });
    await wtSaveCheckoff(payload);
    // Auto-create rework
    await wtCreateRework(itemId, co.id||null, reason, 'internal_qc', 'original_tech');
    closeWTCheckoffModal();
    wtRenderCurrentView();
    showToast('↩ Sent back — the tech has been told', 'warning');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

function closeWTCheckoffModal() {
  var m = document.getElementById('wt-checkoff-modal'); if (m) m.remove();
}

function wtCoSelectStatus(status, color, bg) {
  document.getElementById('wt-co-status').value = status;
  document.querySelectorAll('[id^=wt-co-btn]').forEach(function(b){
    b.style.border = '2px solid #e0e0e0';
    b.style.background = '#fff';
    b.style.color = '';
  });
  var btn = document.getElementById('wt-co-btn-'+(status==='complete'?'complete':'progress'));
  if (btn) { btn.style.border='2px solid '+color; btn.style.background=bg; btn.style.color=color; }
}

// ─── FIELD VIEW ───────────────────────────────────────────────────────────────
// ─── FIELD VIEW — IMPROVED ────────────────────────────────────────────────────

// r661: structure / team changes follow the permission matrix (wt.create), never a hard-coded role list.
function wtCanManage() { return typeof hasPermission!=='function' || hasPermission('wt.create'); }
function _wtDenyManage() { if (wtCanManage()) return false; showToast('You do not have permission to change this project\'s setup or team','error'); return true; }
// r661: an update/delete the server's rules refuse comes back with NO error and 0 rows. Every
// Work Tracking change asks for the changed rows back (.select('id')) and stops here if none came back,
// so a refused change is reported as refused instead of "saved".
function _wtMustChange(res, what) {
  if (res && res.error) throw res.error;
  if (!res || !res.data || !res.data.length) throw new Error('The server did not save '+(what||'this change')+' — your login is not allowed to change it.');
  return res.data;
}
function wtIsFieldTech() {
  // Matches the actual Supabase user_role enum values for field technicians
  var r = _currentUser ? _currentUser.role : '';
  return r === 'helper_tech' || r === 'field' || r === 'field_tech';
}

// r668: the search a tech typed is kept for THAT job only — another job's Field View starts empty
function _wtFieldSearchFor(proj) {
  return (proj && WT.fieldSearchProj === proj.id) ? (WT.fieldSearch || '') : '';
}
// r668: every element that can scroll the Field View (the window, the app's content pane) — saved and put back
function _wtFieldScrollSave() {
  var list = [document.scrollingElement || document.documentElement];
  var el = document.getElementById('wt-main');
  for (var n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1) list.push(n);
  }
  return list.map(function(n){ return { n: n, top: n.scrollTop }; });
}
function _wtFieldScrollRestore(saved) {
  (saved || []).forEach(function(x){ try { x.n.scrollTop = x.top; } catch(_s){} });
}
function wtRenderFieldView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  // r668 (Joe 12/25 after Story 9): saving a check-off redrew this whole screen — the search box emptied and the list
  // jumped to the top. Keep what was typed and where the tech was scrolled when the SAME screen is redrawn.
  var _wasField = WT.view === 'field';
  var _keep = _wasField ? _wtFieldScrollSave() : null;
  WT.view = 'field';
  wtMaybeRefresh('field');   // r671
  setTimeout(wtSaveViewState, 0);
  if (!WT.fieldFilter)      WT.fieldFilter      = '';
  if (!WT.fieldFloorFilter) WT.fieldFloorFilter = '';
  if (!WT.fieldPhase)       WT.fieldPhase       = '';
  if (!WT.fieldMyItems)     WT.fieldMyItems     = false;
  // r671 (Story 10): "All" set the phase to '' — the same value as "not chosen yet" — so the smart default below picked
  // the busiest phase again and All could never be chosen. All is now 'all'; '' only means not chosen for this project.
  var _projKey = WT.proj && WT.proj.id;
  if (WT.fieldPhaseProj !== _projKey) { WT.fieldPhaseProj = _projKey; if (!WT._restorePhase) WT.fieldPhase = ''; }
  if (WT._restorePhase) { WT.fieldPhase = WT._restorePhase; WT._restorePhase = null; }

  var d = wtProjData();
  var buildings = d.buildings || [];

  // Smart default: find the phase most items are currently working on
  if (!WT.fieldPhase) {
    var phaseCounts = {};
    (d.items||[]).forEach(function(item){
      var phases = wtItemPhases(item);
      for (var pi=0; pi<phases.length; pi++) {
        var co = wtGetCheckoff(item.id, phases[pi]);
        var st = co ? co.status : 'pending';
        if (st !== 'confirmed') { phaseCounts[phases[pi]] = (phaseCounts[phases[pi]]||0)+1; break; }
      }
    });
    var topPhase = '';
    var topCount = 0;
    Object.keys(phaseCounts).forEach(function(ph){ if (phaseCounts[ph]>topCount){ topCount=phaseCounts[ph]; topPhase=ph; } });
    WT.fieldPhase = topPhase || 'all';
  }
  // r671: big jobs open on one floor (see wtBigJobFloor) — once per project, until the tech picks a floor
  if (WT.fieldFloorProj !== _projKey) { WT.fieldFloorProj = _projKey; WT.fieldFloorChosen = false; WT.fieldFloorFilter = ''; }
  if (!WT.fieldFloorChosen && !WT.fieldFloorFilter && !_wtFieldSearchFor(WT.proj)) WT.fieldFloorFilter = wtBigJobFloor(d, wtFieldPhaseFilter());

  var isOffline = !WT.online;
  // r697: To do shows only when work is handed to me; a room picked on the board belongs to this job only
  var _myHo = wtMyHandouts(d);
  if (!_myHo.length) WT.fieldMyItems = false;
  var _todoN = _myHo.length ? wtMyTodo(d, wtFieldPhaseFilter()).length : 0;
  if (WT.fieldRoomOnlyProj !== _projKey) { WT.fieldRoomOnly = null; WT.fieldRoomOnlyProj = _projKey; }
  if (WT.fieldBoardProj !== _projKey) { WT.fieldBoardProj = _projKey; WT.fieldBoard = false; WT.handoutMode = false; WT.boardAll = false; }

  el.innerHTML =
    // ── r671: what's waiting on this phone (offline itself shows app-wide — wtSyncOfflineBar) ──
    wtQueueBannerHTML() +

    // ── Header ──────────────────────────────────────────────────────
    wtNavBar()+
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:8px">'+
      '<div>'+
        '<h3 style="margin:0;font-size:18px;font-weight:800;color:#0d1b2a">📱 Field View</h3>'+
        '<div style="font-size:12px;color:#546e7a;margin-top:2px">'+escHtml(wtCurrentUserName())+
          ' · <span class="wt-fv-conn" style="font-weight:600;color:'+(isOffline?'#c62828':'#2e7d32')+'">'+(isOffline?'● Offline':'● Online')+'</span>'+   // r689: kept current by wtUpdateOnlineBadge
        '</div>'+
      '</div>'+
      '<button class="btn btn-outline btn-sm" onclick="wtAddFlag(null,null)">🚩 Report Issue</button>'+
    '</div>'+

    // ── Building filter ──────────────────────────────────────────────
    (buildings.length > 1
      ? '<div id="wt-field-filters" style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;margin-bottom:8px">'+
          wtFieldFilterButtons(buildings, WT.fieldFilter)+
        '</div>'
      : '<input type="hidden" id="wt-field-area" value="">') +

    // ── Floor filter (shows when building selected — r671: or when the job has one building) ──
    '<div id="wt-floor-filters" style="margin-bottom:12px">'+
      wtFloorFilterButtons(d, wtFieldBldg(d), WT.fieldFloorFilter)+
    '</div>'+

    // ── Phase filter pills ───────────────────────────────────────────
    '<div style="margin-bottom:14px">'+
      '<div style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.6px;margin-bottom:6px">PHASE</div>'+
      '<div style="display:flex;gap:6px;flex-wrap:wrap">'+
        wtPhaseFilterButtons(WT.fieldPhase)+
      '</div>'+
    '</div>'+

    // ── To do (r697) · Rooms · Search ──────────────────────────────────
    '<div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;align-items:center">'+
      (_myHo.length
        ? '<button onclick="wtToggleMyItems()" id="wt-myitems-btn" class="wt-pill-btn'+(WT.fieldMyItems?' on':'')+'" aria-pressed="'+(WT.fieldMyItems?'true':'false')+'">📋 To do · '+_todoN+'</button>'
        : '')+
      '<button onclick="wtToggleBoard()" id="wt-board-btn" class="wt-pill-btn'+(WT.fieldBoard?' on':'')+'" aria-pressed="'+(WT.fieldBoard?'true':'false')+'">▦ Rooms</button>'+
      '<input id="wt-field-search" placeholder="🔍 Search..." value="'+escHtml(_wtFieldSearchFor(WT.proj))+'" oninput="WT.fieldSearch=this.value;WT.fieldSearchProj=(WT.proj&&WT.proj.id)||null;wtRenderFieldItems();wtSaveViewState()" '+
        'style="flex:1;min-width:120px;padding:8px 12px;border:2px solid #e0e0e0;border-radius:20px;font-size:14px">'+
    '</div>'+

    // ── Hidden inputs for state ──────────────────────────────────────
    '<input type="hidden" id="wt-field-area" value="'+(WT.fieldFilter||'')+'">'+
    '<input type="hidden" id="wt-field-phase" value="'+(WT.fieldPhase||'')+'">'+

    // ── Item list ────────────────────────────────────────────────────
    '<div id="wt-field-items"></div>';

  wtRenderFieldItems();
  if (_keep) _wtFieldScrollRestore(_keep);
  wtUpdateOnlineBadge();
}

// ─── FILTER BUTTON HELPERS ────────────────────────────────────────────────────
function wtFieldFilterButtons(buildings, activeId) {
  var html = '<button onclick="wtSetFieldFilter(\'\')" '+
    'style="flex-shrink:0;padding:10px 16px;font-size:13px;font-weight:700;'+
    'border:2px solid '+(activeId===''?'#1565c0':'#e0e0e0')+';border-radius:22px;'+
    'background:'+(activeId===''?'#1565c0':'#fff')+';color:'+(activeId===''?'#fff':'#546e7a')+';cursor:pointer">All</button>';
  (buildings||[]).forEach(function(b){
    var active = activeId === b.id;
    html += '<button onclick="wtSetFieldFilter(\''+b.id+'\')" '+
      'style="flex-shrink:0;padding:10px 16px;font-size:13px;font-weight:700;'+
      'border:2px solid '+(active?'#1565c0':'#e0e0e0')+';border-radius:22px;'+
      'background:'+(active?'#1565c0':'#fff')+';color:'+(active?'#fff':'#546e7a')+';cursor:pointer">'+
      escHtml(b.name)+'</button>';
  });
  return html;
}

function wtFloorFilterButtons(d, bldgId, activeFloorId) {
  if (!bldgId) return '';
  var floors = (d.floors||[]).filter(function(f){ return f.building_id === bldgId; });
  if (!floors.length) return '';
  var html = '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:2px">'+
    '<button onclick="wtSetFloorFilter(\'\')" '+
      'style="flex-shrink:0;padding:7px 14px;font-size:12px;font-weight:700;'+
      'border:2px solid '+(activeFloorId===''?'#1565c0':'#e0e0e0')+';border-radius:20px;'+
      'background:'+(activeFloorId===''?'#1565c0':'#fff')+';color:'+(activeFloorId===''?'#fff':'#546e7a')+';cursor:pointer">All Floors</button>';
  floors.forEach(function(f){
    var active = activeFloorId === f.id;
    // Count pending items on this floor
    var floorRooms = (d.rooms||[]).filter(function(r){ return r.floor_id===f.id; }).map(function(r){ return r.id; });
    var pending = (d.items||[]).filter(function(i){ return floorRooms.indexOf(i.room_id)>=0 && wtItemPct(i)<100; }).length;
    html += '<button onclick="wtSetFloorFilter(\''+f.id+'\')" '+
      'style="flex-shrink:0;padding:7px 14px;font-size:12px;font-weight:700;'+
      'border:2px solid '+(active?'#1565c0':'#e0e0e0')+';border-radius:20px;'+
      'background:'+(active?'#1565c0':'#fff')+';color:'+(active?'#fff':'#546e7a')+';cursor:pointer">'+
      escHtml(f.name)+(pending?' <span style="font-size:10px;opacity:.8">('+pending+')</span>':'')+
    '</button>';
  });
  return html + '</div>';
}

// Full phase names for field techs — no cryptic abbreviations
var WT_PHASE_LABELS = {
  rough_in:        'Rough-In',
  rough_in_verify: 'RI Verify',
  devicing:        'Device & Term',
  testing:         'Test & Label',
  final_verify:    'Final Verify',
};
wtApplyWords();   // r698: once at load too (settings may already be here)

// r671: the phase filter Field View draws with — 'all' (or not chosen) = every phase
// r671: "Cat6 Outlet — Single — Kitchen" → main "Cat6 Outlet", detail "Single · Kitchen"
function wtItemNameParts(name) {
  var parts = String(name || '').split(' — ').map(function(s){ return s.trim(); }).filter(Boolean);
  return { main: parts[0] || 'Item', detail: parts.slice(1).join(' · ') };
}
// r671: identical full names in one unit → { itemId: 1|2|3… } (only for names that repeat)
function wtDupNumbers(items) {
  var seen = {}, out = {};
  (items||[]).forEach(function(i){ var k = String(i.name||''); seen[k] = (seen[k]||0) + 1; });
  var n = {};
  (items||[]).forEach(function(i){ var k = String(i.name||''); if (seen[k] > 1) { n[k] = (n[k]||0) + 1; out[i.id] = n[k]; } });
  return out;
}
function wtFieldPhaseFilter() {
  // r694: a step saved before the verify steps were retired (RIV/FV) falls back to All
  if (WT.fieldPhase && WT.fieldPhase !== 'all' && !WT_PHASES.some(function(p){ return p.id === WT.fieldPhase; })) WT.fieldPhase = 'all';
  return (WT.fieldPhase && WT.fieldPhase !== 'all') ? WT.fieldPhase : '';
}
function wtPhaseFilterButtons(activePhase) {
  var isAll = !activePhase || activePhase === 'all';
  var all = '<button onclick="wtSetPhaseFilter(\'all\')" '+
    'style="padding:8px 14px;font-size:12px;font-weight:700;white-space:nowrap;'+
    'border:2px solid '+(isAll?'#546e7a':'#e0e0e0')+';border-radius:20px;'+
    'background:'+(isAll?'#546e7a':'#fff')+';color:'+(isAll?'#fff':'#546e7a')+';cursor:pointer">All</button>';
  var phases = WT_PHASES.map(function(ph){
    var active = activePhase === ph.id;
    var label  = WT_PHASE_LABELS[ph.id] || ph.short;
    return '<button onclick="wtSetPhaseFilter(\''+ph.id+'\')" '+
      'style="padding:8px 14px;font-size:12px;font-weight:700;white-space:nowrap;'+
      'border:2px solid '+(active?ph.color:'#e0e0e0')+';border-radius:20px;'+
      'background:'+(active?ph.color:'#fff')+';color:'+(active?'#fff':ph.color)+';cursor:pointer">'+
      escHtml(label)+'</button>';
  }).join('');
  return all + phases;
}

// r671: the building whose floors get chips — the chosen one, or the only one
function wtFieldBldg(d) { d = d || wtProjData(); return WT.fieldFilter || (((d.buildings||[]).length === 1) ? d.buildings[0].id : ''); }
// r671 (Story 10): a 200-unit job drew every unit on every tap (1.3 MB, ~300 ms on a desktop, seconds on a phone).
// Above WT_BIG_JOB items, with no search and no floor chosen yet, Field View opens on the first floor that still has
// work in the chosen phase. The floor chips switch floors; "All Floors" is still there.
var WT_BIG_JOB = 300;
function wtBigJobFloor(d, phFilter) {
  if ((d.items||[]).length <= WT_BIG_JOB) return '';
  var bId = wtFieldBldg(d);
  var floors = (d.floors||[]).filter(function(f){ return !bId || f.building_id === bId; });
  floors = _wtSortKeys(floors.map(function(f){ return f.id; }), d.floors, 'floor_number').map(function(id){ return floors.find(function(f){ return f.id===id; }); });
  var roomsBy = {}; (d.rooms||[]).forEach(function(r){ (roomsBy[r.floor_id] = roomsBy[r.floor_id] || {})[r.id] = 1; });
  for (var k = 0; k < floors.length; k++) {
    var rs = roomsBy[floors[k].id] || {};
    var open = (d.items||[]).some(function(i){
      if (!rs[i.room_id]) return false;
      if (!phFilter) return wtItemPct(i) < 100;
      var co = wtGetCheckoff(i.id, phFilter); return !co || co.status !== 'confirmed';
    });
    if (open) return floors[k].id;
  }
  return floors.length ? floors[0].id : '';
}

function wtSetFieldFilter(bldgId) {
  WT.fieldFilter = bldgId;
  WT.fieldFloorFilter = '';
  var inp = document.getElementById('wt-field-area'); if (inp) inp.value = bldgId;
  var fb = document.getElementById('wt-field-filters');
  if (fb) { var d=wtProjData(); fb.innerHTML=wtFieldFilterButtons(d.buildings||[], bldgId); }
  var ff = document.getElementById('wt-floor-filters');
  if (ff) { ff.innerHTML=wtFloorFilterButtons(wtProjData(), bldgId || wtFieldBldg(), ''); }
  wtRenderFieldItems();
}

function wtSetFloorFilter(floorId) {
  WT.fieldFloorFilter = floorId;
  WT.fieldFloorChosen = true;   // r671: the tech picked (All Floors included) — the big-job default stops choosing
  wtSaveViewState();
  var ff = document.getElementById('wt-floor-filters');
  if (ff) { ff.innerHTML=wtFloorFilterButtons(wtProjData(), wtFieldBldg(), floorId); }
  wtRenderFieldItems();
}

function wtSetPhaseFilter(phase) {
  WT.fieldPhase = phase || 'all';
  var inp = document.getElementById('wt-field-phase'); if (inp) inp.value = phase;
  // Re-render full field view to update pill styles + items together
  wtRenderFieldView();
}

// r697 (Joe 12/27 #2): "My Items" read as "my work to do" but showed what I'd already checked off. It is now "To do" =
// the items handed to me (whole floor, a unit, or one item) not yet done in the picked step. Shown only when I have work
// handed to me — with none, I see and help on everything, as before.
function wtToggleMyItems() {
  WT.fieldMyItems = !WT.fieldMyItems;
  WT.fieldBoard = false;
  wtRenderFieldView();
}

// ─── r697 (Joe 12/27 #2 #11): hand out work · To do · room squares · "You're done — what's next?" ───────────────────
// Who may hand out = "Hand Out Work" in the one permission matrix (wt.handout); the server (wt_handouts row rules +
// trg_wt_handout_guard) refuses the same thing. Hand-outs split work INSIDE the work order's team (r695).
function wtCanHandOut() { return typeof hasPermission !== 'function' || hasPermission('wt.handout'); }
function wtIsMine(h) {
  var id = wtCurrentUserId(), nm = String(wtCurrentUserName() || '').trim().toLowerCase();
  return !!h && ((h.assigned_to && h.assigned_to === id) || (!!nm && String(h.assigned_to_name || '').trim().toLowerCase() === nm));
}
function wtMyHandouts(d) { d = d || wtProjData(); return (d.handouts || []).filter(wtIsMine); }
// The items a set of hand-outs covers (a floor = every unit on it; a unit = its items; an item = itself)
function wtHandoutItemIds(d, list) {
  var roomsOf = {}; (d.rooms || []).forEach(function(r){ (roomsOf[r.floor_id] = roomsOf[r.floor_id] || []).push(r.id); });
  var rooms = {}, items = {}, ids = {};
  (list || []).forEach(function(h){
    if (h.kind === 'floor') (roomsOf[h.target_id] || []).forEach(function(r){ rooms[r] = 1; });
    else if (h.kind === 'room') rooms[h.target_id] = 1;
    else items[h.target_id] = 1;
  });
  (d.items || []).forEach(function(i){ if (rooms[i.room_id] || items[i.id]) ids[i.id] = 1; });
  return ids;
}
// "Done" for a tech's own progress = Done or confirmed (#11 note: with the confirm step off, the report's confirmed-only
// colours would never turn green)
function wtStepDone(item, ph) { var co = wtGetCheckoff(item.id, ph); return !!co && (co.status === 'complete' || co.status === 'confirmed'); }
function wtItemAllDone(item) { return wtItemPhases(item).every(function(ph){ return wtStepDone(item, ph); }); }
function wtMyTodo(d, ph) {
  d = d || wtProjData();
  var ids = wtHandoutItemIds(d, wtMyHandouts(d));
  return (d.items || []).filter(function(i){
    if (!ids[i.id]) return false;
    return ph ? (wtItemPhases(i).indexOf(ph) >= 0 && !wtStepDone(i, ph)) : !wtItemAllDone(i);
  });
}
function wtInitials(n) { return String(n || '').trim().split(/\s+/).map(function(w){ return w.charAt(0); }).join('').slice(0, 3).toUpperCase(); }

// A unit's square: white = nothing done, yellow = some, green = all (in the picked step; All = every step). Green is dashed
// while anything waits for a confirm and solid when all is confirmed (r692 rule). Gray never means "not done".
function wtRoomStatus(rItems, ph) {
  var steps = 0, done = 0, conf = 0, confOn = wtConfirmOn();
  (rItems || []).forEach(function(i){
    (ph ? (wtItemPhases(i).indexOf(ph) >= 0 ? [ph] : []) : wtItemPhases(i)).forEach(function(p){
      steps++;
      var co = wtGetCheckoff(i.id, p);
      if (co && (co.status === 'complete' || co.status === 'confirmed')) { done++; if (co.status === 'confirmed' || !confOn) conf++; }
    });
  });
  return { steps: steps, done: done, conf: conf, state: (!steps || !done) ? 'none' : (done < steps ? 'some' : 'all') };
}
function wtToggleBoard() {
  WT.fieldBoard = !WT.fieldBoard;
  if (!WT.fieldBoard) { WT.handoutMode = false; }
  WT.fieldRoomOnly = null;
  wtRenderFieldView();
}
function wtOpenRoomFromBoard(roomId) {
  WT.fieldRoomOnly = roomId; WT.fieldRoomOnlyProj = WT.proj && WT.proj.id;
  WT.fieldBoard = false; WT.handoutMode = false; WT.fieldMyItems = false;
  var r = (wtProjData().rooms || []).find(function(x){ return x.id === roomId; });
  if (r) { WT.fieldFloorFilter = ''; WT.fieldFloorChosen = true; WT.fieldFilter = ''; }
  wtRenderFieldView();
  if (typeof wtScrollTop === 'function') wtScrollTop();
}
function wtRoomBoardHTML(d) {
  var ph = wtFieldPhaseFilter();
  var mine = wtMyHandouts(d), myIds = mine.length ? wtHandoutItemIds(d, mine) : null;
  // r700: while handing out work, the whole job shows (a lead who was handed units himself could only hand out his own)
  var onlyMine = !!myIds && !WT.boardAll && !WT.handoutMode;
  var itemsByRoom = {}; (d.items || []).forEach(function(i){ (itemsByRoom[i.room_id] = itemsByRoom[i.room_id] || []).push(i); });
  // who has each floor / unit (initials under the square)
  var who = {}; (d.handouts || []).forEach(function(h){ if (h.kind === 'floor' || h.kind === 'room') (who[h.kind + ':' + h.target_id] = who[h.kind + ':' + h.target_id] || []).push(h); });
  var phLabel = ph ? ((WT_PHASES_ALL.find(function(x){ return x.id === ph; }) || {}).label || ph) : 'All steps';
  var canHand = wtCanHandOut(), team = canHand ? wtWOTeamNames() : [];
  var tech = WT.handoutMode ? (WT.handoutTech || '') : '';
  var html = '<div class="wt-board" data-wt-board>';
  html += '<div class="wt-board-head"><div><b>▦ Rooms</b> <span class="wt-board-sub">' + escHtml(phLabel) + '</span></div>' +
    '<div class="wt-board-legend"><span class="wt-sq-key none"></span>Not started <span class="wt-sq-key some"></span>In progress <span class="wt-sq-key all"></span>'+escHtml(wtWord('done'))+'</div></div>';
  if (myIds && !WT.handoutMode) html += '<div class="wt-board-mine">' + (onlyMine ? 'Showing the units handed to you · <button type="button" class="jb-link wt-link" onclick="WT.boardAll=true;wtRenderFieldItems()">Show whole job</button>'
                                                          : 'Showing the whole job · <button type="button" class="jb-link wt-link" onclick="WT.boardAll=false;wtRenderFieldItems()">Show only mine</button>') + '</div>';
  if (canHand) {
    if (!WT.handoutMode) html += '<button type="button" class="btn btn-outline btn-sm wt-handout-btn" onclick="WT.handoutMode=true;wtRenderFieldItems()">✋ Hand out work</button>';
    else html += '<div class="wt-handout-bar" data-wt-handout-bar><label for="wt-handout-tech"><b>Hand out to</b></label> ' +
      '<select id="wt-handout-tech" onchange="WT.handoutTech=this.value;wtRenderFieldItems()"><option value="">— pick a tech —</option>' +
      team.map(function(n){ return '<option' + (n === tech ? ' selected' : '') + '>' + escHtml(n) + '</option>'; }).join('') + '</select>' +
      '<span class="wt-handout-help">' + (tech ? 'Tap a floor name or units to hand them to ' + escHtml(tech) + '. Tap again to take back.' : (team.length ? 'Pick who gets the work.' : 'No techs on the work order yet.')) + '</span>' +
      '<button type="button" class="btn btn-primary btn-sm" onclick="WT.handoutMode=false;wtRenderFieldItems()">Done handing out</button></div>';
  }
  var floorsByB = {}; (d.floors || []).forEach(function(f){ (floorsByB[f.building_id] = floorsByB[f.building_id] || []).push(f); });
  var roomsByF = {}; (d.rooms || []).forEach(function(r){ (roomsByF[r.floor_id] = roomsByF[r.floor_id] || []).push(r); });
  var shown = 0;
  _wtSortKeys(Object.keys(floorsByB), d.buildings).forEach(function(bId){
    var b = (d.buildings || []).find(function(x){ return x.id === bId; });
    _wtSortKeys((floorsByB[bId] || []).map(function(f){ return f.id; }), d.floors, 'floor_number').forEach(function(fId){
      var f = (d.floors || []).find(function(x){ return x.id === fId; });
      var rooms = _wtSortKeys((roomsByF[fId] || []).map(function(r){ return r.id; }), d.rooms, 'room_number').map(function(id){ return (d.rooms || []).find(function(r){ return r.id === id; }); });
      if (onlyMine) rooms = rooms.filter(function(r){ return (itemsByRoom[r.id] || []).some(function(i){ return myIds[i.id]; }); });
      if (!rooms.length) return;
      shown += rooms.length;
      var fWho = who['floor:' + fId] || [];
      var fMineToTech = tech && fWho.some(function(h){ return String(h.assigned_to_name).toLowerCase() === tech.toLowerCase(); });
      html += '<div class="wt-board-floor"><div class="wt-board-fname">' +
        (tech ? '<button type="button" class="wt-board-fbtn' + (fMineToTech ? ' on' : '') + '" onclick="wtToggleFloorHandout(\'' + fId + '\')" title="' + (fMineToTech ? 'Take this floor back from ' : 'Hand this whole floor to ') + escHtml(tech) + '">' : '<span>') +
        escHtml((b && (d.buildings || []).length > 1 ? b.name + ' › ' : '') + (f ? f.name : 'Floor')) +
        (tech ? (fMineToTech ? ' ✓' : ' ✋') + '</button>' : '</span>') +
        (fWho.length ? ' <span class="wt-board-who">' + fWho.map(function(h){ return escHtml(h.assigned_to_name); }).join(', ') + ' has the floor</span>' : '') +
        (typeof wtPlanFieldButton === 'function' && !tech ? wtPlanFieldButton(d, fId) : '') +   // r703: the floor's drawing
        '</div><div class="wt-board-sqs">';
      rooms.forEach(function(r){
        var st = wtRoomStatus(itemsByRoom[r.id] || [], ph);
        var rWho = (who['room:' + r.id] || []).concat(fWho);
        var mineToTech = tech && (who['room:' + r.id] || []).some(function(h){ return String(h.assigned_to_name).toLowerCase() === tech.toLowerCase(); });
        var cls = 'wt-sq ' + st.state + (st.state === 'all' ? (st.conf < st.done ? ' waiting' : ' confirmed') : '') + (mineToTech ? ' handed' : '');
        html += '<button type="button" class="' + cls + '" data-wt-sq="' + r.id + '" onclick="' + (tech ? 'wtToggleRoomHandout(\'' + r.id + '\')' : 'wtOpenRoomFromBoard(\'' + r.id + '\')') + '" ' +
          'aria-label="Unit ' + escHtml(r.room_number || r.name || '') + ', ' + st.done + ' of ' + st.steps + ' ' + escHtml(wtWordMid('done')) + '">' +
          '<b>' + escHtml(r.room_number || r.name || '?') + '</b><span>' + st.done + '/' + st.steps + '</span>' +
          (rWho.length ? '<i>' + rWho.map(function(h){ return escHtml(wtInitials(h.assigned_to_name)); }).join(' ') + '</i>' : '') + '</button>';
      });
      html += '</div></div>';
    });
  });
  if (!shown) html += '<div class="wt-board-empty">' + (onlyMine ? 'Nothing handed to you is in this job any more.' : 'No units yet.') + '</div>';
  // what's handed out (people who may hand out see it, with ✕ to take back)
  if (canHand && (d.handouts || []).length) {
    var byTech = {}; (d.handouts || []).forEach(function(h){ (byTech[h.assigned_to_name] = byTech[h.assigned_to_name] || []).push(h); });
    html += '<div class="wt-board-list"><b>Handed out</b>' + Object.keys(byTech).sort().map(function(n){
      return '<div class="wt-board-tech"><span>' + escHtml(n) + '</span>' + byTech[n].map(function(h){
        return '<span class="wt-chip">' + escHtml(wtHandoutLabel(d, h)) + ' <button type="button" aria-label="Take back ' + escHtml(wtHandoutLabel(d, h)) + ' from ' + escHtml(n) + '" onclick="wtTakeBack(\'' + h.id + '\')">✕</button></span>';
      }).join('') + '</div>';
    }).join('') + '</div>';
  }
  return html + '</div>';
}
function wtHandoutLabel(d, h) {
  if (h.kind === 'floor') { var f = (d.floors || []).find(function(x){ return x.id === h.target_id; }); var b = f && (d.buildings || []).find(function(x){ return x.id === f.building_id; });
    return ((b && (d.buildings || []).length > 1) ? b.name + ' › ' : '') + (f ? f.name : 'A floor'); }
  if (h.kind === 'room') { var r = (d.rooms || []).find(function(x){ return x.id === h.target_id; }); return 'Unit ' + (r ? (r.room_number || r.name) : '?'); }
  var i = (d.items || []).find(function(x){ return x.id === h.target_id; }); var rr = i && (d.rooms || []).find(function(x){ return x.id === i.room_id; });
  return (i ? wtItemNameParts(i.name).main : 'An item') + (rr ? ' (' + (rr.room_number || rr.name) + ')' : '');
}
async function wtHandOut(kind, targetId, name) {
  if (!wtCanHandOut()) { showToast('Your login can\'t hand out work.', 'error'); return; }
  if (!WT.proj || !name) return;
  try {
    var r = await _sb.from('wt_handouts').insert({ project_id: WT.proj.id, kind: kind, target_id: targetId, assigned_to_name: name }).select().single();
    if (r.error) throw r.error;
    if (!r.data) throw new Error('nothing came back (ProBid may have been updated — refresh)');   // rule 235
    var d = wtProjData(); (d.handouts = d.handouts || []).push(r.data);
    showToast('✋ ' + wtHandoutLabel(d, r.data) + ' handed to ' + name + (r.data.assigned_to ? '' : ' (no ProBid login — no bell)'), 'success', 4000);
  } catch(e) { showToast('Not handed out — ' + (e.message || e), 'error', 9000); }
  wtRenderFieldItems();
}
async function wtTakeBack(hid) {
  if (!wtCanHandOut()) return;
  var d = wtProjData(), h = (d.handouts || []).find(function(x){ return x.id === hid; }); if (!h) return;
  try {
    _wtMustChange(await _sb.from('wt_handouts').delete().eq('id', hid).select('id'), 'taking back ' + wtHandoutLabel(d, h));
    d.handouts = (d.handouts || []).filter(function(x){ return x.id !== hid; });
    showToast(wtHandoutLabel(d, h) + ' taken back from ' + h.assigned_to_name, 'success', 3500);
  } catch(e) { showToast('Not taken back — ' + (e.message || e), 'error', 9000); }
  wtRenderFieldItems();
}
function _wtFindHandout(kind, target, name) {
  return (wtProjData().handouts || []).find(function(h){ return h.kind === kind && h.target_id === target && String(h.assigned_to_name).toLowerCase() === String(name || '').toLowerCase(); });
}
function wtToggleRoomHandout(roomId) {
  var t = WT.handoutTech; if (!t) { showToast('Pick who gets the work first.', 'warning'); return; }
  var h = _wtFindHandout('room', roomId, t); return h ? wtTakeBack(h.id) : wtHandOut('room', roomId, t);
}
function wtToggleFloorHandout(floorId) {
  var t = WT.handoutTech; if (!t) { showToast('Pick who gets the work first.', 'warning'); return; }
  var h = _wtFindHandout('floor', floorId, t); return h ? wtTakeBack(h.id) : wtHandOut('floor', floorId, t);
}
function wtHandItemFromWindow(itemId) {
  var sel = document.getElementById('wt-co-handto'); var n = sel && sel.value;
  if (!n) { showToast('Pick who gets this item.', 'warning'); return; }
  if (_wtFindHandout('item', itemId, n)) { showToast('Already handed to ' + n + '.', 'info'); return; }
  return wtHandOut('item', itemId, n);
}

// "You're done — what's next?" — when a check-off finishes the last of what was handed to me (all steps)
function wtCheckHandoutDone() {
  if (!WT.proj) return;
  var d = wtProjData(), mine = wtMyHandouts(d);
  if (!mine.length || wtMyTodo(d, '').length) return;
  var key = 'wtDoneShown_' + WT.proj.id + '_' + mine.map(function(h){ return h.id; }).sort().join(',').slice(0, 300);
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch(e) {}
  wtShowDoneWhatsNext();
}
function wtShowDoneWhatsNext() {
  var d = wtProjData(), myIds = wtHandoutItemIds(d, wtMyHandouts(d));
  var itemsByRoom = {}; (d.items || []).forEach(function(i){ (itemsByRoom[i.room_id] = itemsByRoom[i.room_id] || []).push(i); });
  var myFloors = {}; (d.rooms || []).forEach(function(r){ if ((itemsByRoom[r.id] || []).some(function(i){ return myIds[i.id]; })) myFloors[r.floor_id] = 1; });
  var left = (d.rooms || []).filter(function(r){ var st = wtRoomStatus(itemsByRoom[r.id] || [], ''); return st.steps && st.state !== 'all'; });
  left.sort(function(a, b){ return (myFloors[b.floor_id] ? 1 : 0) - (myFloors[a.floor_id] ? 1 : 0) || String(a.room_number || a.name).localeCompare(String(b.room_number || b.name), undefined, { numeric: true }); });
  var old = document.getElementById('wt-done-modal'); if (old) old.remove();
  var m = document.createElement('div'); m.id = 'wt-done-modal'; m.className = 'modal-overlay open'; m.style.display = 'flex';
  m.innerHTML = '<div class="modal" style="max-width:460px;width:94vw"><div class="modal-head"><h3>🎉 You\'re done — what\'s next?</h3>' +
    '<button class="btn-icon" onclick="document.getElementById(\'wt-done-modal\').remove()">✕</button></div>' +
    '<div style="padding:16px;display:flex;flex-direction:column;gap:12px">' +
      '<div style="font-size:14px;color:#37474f">Everything handed to you on this job is done.</div>' +
      '<button type="button" class="btn btn-primary" id="wt-ask-work" data-save-main style="padding:14px;font-size:15px" onclick="wtAskForWork()">🙋 Ask the lead for more work</button>' +
      (left.length ? '<div><div style="font-size:12px;font-weight:800;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px">What\'s left on the job</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px">' + left.slice(0, 12).map(function(r){
          var st = wtRoomStatus(itemsByRoom[r.id] || [], '');
          return '<button type="button" class="wt-sq ' + st.state + '" onclick="document.getElementById(\'wt-done-modal\').remove();wtOpenRoomFromBoard(\'' + r.id + '\')"><b>' + escHtml(r.room_number || r.name || '?') + '</b><span>' + st.done + '/' + st.steps + '</span></button>';
        }).join('') + '</div>' + (left.length > 12 ? '<div style="font-size:12px;color:#78909c;margin-top:4px">+' + (left.length - 12) + ' more units — see ▦ Rooms</div>' : '') + '</div>'
      : '<div style="font-size:13px;color:#2e7d32;font-weight:700">The whole job is done.</div>') +
    '</div></div>';
  document.body.appendChild(m);
}
async function wtAskForWork() {
  if (!WT.proj) return;
  var btn = document.getElementById('wt-ask-work'); if (btn) { btn.disabled = true; btn.textContent = 'Asking…'; }
  try {
    var r = await _sb.rpc('wt_ask_for_work', { p_project: WT.proj.id });
    if (r.error) throw r.error;
    if (r.data == null) throw new Error('nothing came back (ProBid may have been updated — refresh and try again)');   // rule 235
    var msg = r.data ? ('✓ Asked — ' + r.data + ' lead' + (r.data === 1 ? '' : 's') + ' told') : 'Nobody who can hand out work was found to tell — call the office.';
    showToast(msg, r.data ? 'success' : 'warning', 7000);
    if (btn) btn.textContent = msg;
  } catch(e) {
    showToast('Not sent — ' + (e.message || e), 'error', 9000);
    if (btn) { btn.disabled = false; btn.textContent = '🙋 Ask the lead for more work'; }
  }
}

// ─── FIELD ITEMS RENDER — IMPROVED ────────────────────────────────────────────
function wtItemPhaseCount(item) {
  var phases = wtItemPhases(item);
  var done = phases.filter(function(phId){
    var co = wtGetCheckoff(item.id, phId);
    return co && (co.status === 'confirmed' || co.status === 'complete');
  }).length;
  var confirmed = phases.filter(function(phId){
    var co = wtGetCheckoff(item.id, phId);
    return wtCoCounts(co);
  }).length;
  return { done: done, confirmed: confirmed, total: phases.length };
}

// r667 (Story 9): typing a unit number ("202") found nothing — search covered item names only
function wtFieldSearchText(d, i) {
  var room = (d.rooms||[]).find(function(r){ return r.id===i.room_id; });
  var floor = room ? (d.floors||[]).find(function(f){ return f.id===room.floor_id; }) : null;
  var bldg = (d.buildings||[]).find(function(b){ return b.id===i.building_id; });
  return [i.name, room && room.room_number, room && room.name, floor && floor.name, bldg && bldg.name].filter(Boolean).join(' ').toLowerCase();
}
// r667 (Story 9): Field View listed Floor 2 before Floor 1 (groups came out in item order) — sort by the plan's order
function _wtSortKeys(keys, list, numField) {
  var by = {}; (list||[]).forEach(function(x){ by[x.id] = x; });
  return keys.slice().sort(function(a, b){
    var A = by[a], B = by[b];
    if (!A || !B) return A ? -1 : B ? 1 : 0;
    var sa = A.sort_order != null ? A.sort_order : 1e9, sb = B.sort_order != null ? B.sort_order : 1e9;
    if (sa !== sb) return sa - sb;
    var na = String((numField && A[numField]) || A.name || ''), nb = String((numField && B[numField]) || B.name || '');
    return na.localeCompare(nb, undefined, { numeric:true });
  });
}
// r670 (Story 9 list): an issue tied to a unit shows on that unit in Field View
function wtUnitIssuesHTML(d, roomId) {
  var open = (d.flags||[]).filter(function(f){ return f.room_id === roomId && (f.status||'open') !== 'resolved'; });
  if (!open.length) return '';
  return '<div style="margin:-4px 0 10px;padding:8px 10px;background:#fff5f5;border-left:4px solid #c62828;border-radius:8px;font-size:12.5px;color:#7f1d1d">'+
    '<div style="font-weight:800">🚩 '+open.length+' open issue'+(open.length>1?'s':'')+'</div>'+
    open.slice(0,3).map(function(f){ return '<div>'+escHtml(f.title || f.description || '')+'</div>'; }).join('')+
    (open.length>3 ? '<div>+ '+(open.length-3)+' more</div>' : '')+'</div>';
}
// r670 (Joe 12/26: yes): "Mark whole unit done" — one phase picked; only items still pending in that phase
// r671 (Story 10): RI Verify could be tapped on a unit where nothing was roughed in. A verify phase checks the work
// phase before it (RIV → Rough-In, FV → Test & Label): the single button warns and asks; the whole-unit button
// verifies only items whose work is done and says how many it left out.
function wtPriorWorkPhase(item, phId) {
  var need = item ? (Array.isArray(item.phases_required) && item.phases_required.length ? item.phases_required : WT_PHASES_ALL.map(function(p){ return p.id; })) : WT_PHASES.map(function(p){ return p.id; });
  var idx = need.indexOf(phId);
  for (var k = idx - 1; k >= 0; k--) { var p = WT_PHASES_ALL.find(function(x){ return x.id===need[k]; }); if (p && !p.isVerify) return p; }
  return null;
}
function wtPriorWorkDone(item, phId) {
  if (!wtIsVerifyPhase(phId)) return !wtOrderBlock(item, phId);
  var p = wtPriorWorkPhase(item, phId); if (!p) return true;
  var co = wtGetCheckoff(item.id, p.id);
  return !!co && (co.status === 'complete' || co.status === 'confirmed');
}
// r694 (Joe 12/27, walkthrough #7): on a job that "works in order", Device & Terminate waits for that item's Rough-In,
// and Testing & Labeling for its Device & Terminate — "finished" = Done, or confirmed when the job has a confirm step.
// Returns the step it waits on, or null. Same rule as the server's trg_wt_checkoff_rules.
function wtOrderBlock(item, phId) {
  if (!item || (phId !== 'devicing' && phId !== 'testing') || !wtOrderOn()) return null;
  var steps = wtItemPhases(item), idx = steps.indexOf(phId);
  if (idx <= 0) return null;
  var prev = steps[idx - 1];
  if (wtCoCounts(wtGetCheckoff(item.id, prev))) return null;
  return WT_PHASES_ALL.find(function(x){ return x.id === prev; }) || { id:prev, label:prev };
}
function wtOrderBlockMsg(p) { return (p && p.label || 'The step before') + ' has to be ' + (wtConfirmOn() ? wtWordMid('confirmed') : wtWordMid('done')) + ' first on this item — this job works in order.'; }
async function wtTapVerify(itemId, phId) {
  var item = (wtProjData().items||[]).find(function(i){ return i.id===itemId; });
  if (item && !wtPriorWorkDone(item, phId)) {
    var p = wtPriorWorkPhase(item, phId) || { label:'the work' };
    if (!(await showConfirm(p.label+' is not marked done on this item yet. Verify it anyway?', { title:'Nothing to verify yet?', okLabel:'Verify anyway' }))) return;
  }
  openWTCheckoffModal(itemId, phId);
}
function wtUnitPendingItems(rItems, phId, readyOnly) {
  return (rItems||[]).filter(function(i){
    var need = wtItemPhases(i);
    if (need.indexOf(phId) < 0) return false;
    var co = wtGetCheckoff(i.id, phId);
    if (co && co.status && co.status !== 'pending') return false;
    return !readyOnly || (wtPriorWorkDone(i, phId) && !wtNeedsPhoto(i, phId));   // r696: photo items are done one by one
  });
}
function wtUnitDoneButtonHTML(roomId, rItems, phId, room) {
  if (!phId) return '';
  if (typeof hasPermission === 'function' && !hasPermission('wt.checkoff')) return '';
  if (wtIsVerifyPhase(phId) && !wtCanVerify()) return '';
  var all = wtUnitPendingItems(rItems, phId).length, n = wtUnitPendingItems(rItems, phId, true).length;
  if (n < 2) return '';
  var ph = WT_PHASES_ALL.find(function(x){ return x.id===phId; }) || {};
  var pending = wtUnitPendingItems(rItems, phId), photoOut = pending.filter(function(i){ return wtNeedsPhoto(i, phId) && wtPriorWorkDone(i, phId); }).length;
  var skipped = all - n - photoOut, prior = skipped ? (wtPriorWorkPhase((rItems||[])[0], phId) || {}).label : '';
  return '<button onclick="wtMarkUnitDone(\''+roomId+'\',\''+phId+'\')" '+
    'style="width:100%;margin:-2px 0 10px;padding:12px;border:2px solid '+(ph.color||'#1565c0')+';border-radius:12px;background:#fff;'+
    'color:'+(ph.color||'#1565c0')+';font-size:14px;font-weight:800;cursor:pointer">✓ Mark all '+n+' '+escHtml(ph.short||phId)+' '+escHtml(wtWordMid('done'))+' in '+escHtml((room && (room.room_number||room.name)) || 'this unit')+
    (skipped ? '<span style="display:block;font-size:12px;font-weight:600;color:#78909c">'+skipped+' left out — '+escHtml(prior||'work')+' not '+(wtIsVerifyPhase(phId)||!wtConfirmOn()?'done':'confirmed')+' yet</span>' : '')+
    (photoOut ? '<span style="display:block;font-size:12px;font-weight:600;color:#78909c">'+photoOut+' left out — need'+(photoOut===1?'s':'')+' a photo, do '+(photoOut===1?'it':'them')+' one by one</span>' : '')+'</button>';
}
async function wtMarkUnitDone(roomId, phId) {
  if (typeof hasPermission === 'function' && !hasPermission('wt.checkoff')) { showToast('You do not have permission to complete check-offs','error'); return; }
  if (wtIsVerifyPhase(phId) && !wtCanVerify()) { showToast('Verification is done by a lead or manager','info'); return; }
  var d = wtProjData();
  var room = (d.rooms||[]).find(function(r){ return r.id===roomId; });
  var items = wtUnitPendingItems((d.items||[]).filter(function(i){ return i.room_id===roomId; }), phId, true);   // r671: verify only finished work
  if (!items.length) return;
  var ph = WT_PHASES_ALL.find(function(x){ return x.id===phId; }) || { label: phId };
  var label = (room && (room.room_number||room.name)) || 'this unit';
  if (!(await showConfirm('Mark '+items.length+' items in '+label+' — '+ph.label+' — complete?', { title:'Mark whole unit done', okLabel:'Mark '+items.length+' '+wtWordMid('done') }))) return;
  var done = 0, failed = '', queued = 0;
  for (var k = 0; k < items.length; k++) {
    var it = items[k];
    var co = wtGetCheckoff(it.id, phId) || {};
    var me = { user_id:wtCurrentUserId(), user_name:wtCurrentUserName(), checked_at:new Date().toISOString() };
    var checkers = Array.isArray(co.checked_by) ? co.checked_by.filter(function(t){ return t && t.user_id !== me.user_id; }) : [];
    checkers.push(me);
    try {
      var _sv = await wtSaveCheckoff(Object.assign({}, co, { item_id:it.id, project_id:WT.proj ? WT.proj.id : null, phase:phId, status:'complete',
        note:co.note||'', photos:co.photos||[], checked_by:checkers, checked_at:new Date().toISOString(), offline_id:'offl_'+Date.now()+'_'+k }));
      done++; if (_sv && _sv.__queued) queued++;
    } catch(e) { failed = (e && e.message) || String(e); break; }
  }
  wtRenderFieldItems();
  if (failed) showToast('Saved '+done+' of '+items.length+' — stopped: '+failed, 'error', 9000);
  else if (queued && WT.online) showToast(WT_NO_SIGNAL_MSG + ' (' + queued + ' items in ' + label + ')', 'warning', 8000);   // r689
  else showToast('✓ '+done+' items in '+label+' — '+ph.label+' marked complete', 'success');
  if (done) setTimeout(wtCheckHandoutDone, 400);   // r697
}
function wtRenderFieldItems() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-field-items'); if (!el) return;
  var d = wtProjData();
  var search     = ((document.getElementById('wt-field-search')||{}).value||'').toLowerCase();
  var phFilter   = wtFieldPhaseFilter();
  var bldgFilter = WT.fieldFilter || '';
  var floorFilter= (search && !WT.fieldFloorChosen) ? '' : (WT.fieldFloorFilter || '');   // r671: a search covers the whole job unless the tech picked a floor
  var myOnly     = WT.fieldMyItems || false;
  var _roomById  = {}; (d.rooms||[]).forEach(function(r){ _roomById[r.id] = r; });   // r671: one lookup table, not a search per item
  var myUid      = wtCurrentUserId();
  // r697: the room squares replace the list; "To do" = the items handed to me not yet done in the picked step
  var _tb = document.getElementById('wt-myitems-btn');
  if (_tb) {
    if (!wtMyHandouts(d).length) {   // r700: the last hand-out was taken back → the button goes (it stayed as "To do · 0")
      _tb.remove();
      if (WT.fieldMyItems) { WT.fieldMyItems = false; setTimeout(function(){ if (typeof wtRenderFieldView === 'function') wtRenderFieldView(); }, 0); }   // the list was filtered to his work — show the whole job again
    } else _tb.textContent = '📋 To do · ' + wtMyTodo(d, phFilter).length;   // r697: count stays current
  }
  if (WT.fieldBoard) { el.innerHTML = wtRoomBoardHTML(d); return; }
  var _todoIds = null;
  if (myOnly) { _todoIds = {}; wtMyTodo(d, phFilter).forEach(function(i){ _todoIds[i.id] = 1; }); }
  var roomOnly = WT.fieldRoomOnly || null;

  // Filter items
  var items = (d.items||[]).filter(function(i){
    if (bldgFilter && i.building_id !== bldgFilter) return false;
    if (floorFilter) {
      var room = _roomById[i.room_id];
      if (!room || room.floor_id !== floorFilter) return false;
    }
    if (search && wtFieldSearchText(d, i).indexOf(search) < 0) return false;   // r667: unit number, floor, building too
    if (myOnly && !_todoIds[i.id]) return false;   // r697: To do
    if (roomOnly && i.room_id !== roomOnly) return false;   // r697: a square tapped on the board
    return true;
  });

  var _roomChip = roomOnly ? '<div class="wt-roomonly-chip" data-wt-room-only>Unit '+escHtml((_roomById[roomOnly]||{}).room_number || (_roomById[roomOnly]||{}).name || '')+' only · '+
      '<button type="button" class="jb-link wt-link" onclick="WT.fieldRoomOnly=null;WT.fieldBoard=true;wtRenderFieldView()">← All rooms</button></div>' : '';
  if (!items.length) {
    el.innerHTML = _roomChip + '<div style="text-align:center;padding:48px 20px;color:#90a4ae">'+
      '<div style="font-size:32px;margin-bottom:12px">'+(myOnly?'✅':'🔍')+'</div>'+
      '<div style="font-size:15px;font-weight:600">'+(myOnly?'Nothing left in your To do for this step':'No items match your filter')+'</div>'+
      (myOnly?'<div style="font-size:13px;margin-top:6px">Pick another step, or ▦ Rooms to see the rest of the job.</div>':'')+
    '</div>';
    return;
  }

  // Group by building → floor → room
  var bldgMap = {};
  items.forEach(function(i){
    var bId = i.building_id||'_none';
    var room = _roomById[i.room_id];
    var fId  = room ? room.floor_id : '_none';
    if (!bldgMap[bId]) bldgMap[bId] = {};
    if (!bldgMap[bId][fId]) bldgMap[bId][fId] = {};
    var rId  = i.room_id||'_none';
    if (!bldgMap[bId][fId][rId]) bldgMap[bId][fId][rId] = [];
    bldgMap[bId][fId][rId].push(i);
  });

  var html = _roomChip;

  _wtSortKeys(Object.keys(bldgMap), d.buildings).forEach(function(bId){
    var bldg = (d.buildings||[]).find(function(b){ return b.id===bId; });

    _wtSortKeys(Object.keys(bldgMap[bId]), d.floors, 'floor_number').forEach(function(fId){
      var floor = (d.floors||[]).find(function(f){ return f.id===fId; });

      // ── Floor section header with progress bar ─────────────────
      var floorRoomIds = Object.keys(bldgMap[bId][fId]);
      var allFloorItems = [];
      floorRoomIds.forEach(function(rId){ allFloorItems = allFloorItems.concat(bldgMap[bId][fId][rId]); });
      // Phase-aware progress count
      var phActive = wtFieldPhaseFilter();
      var countable = allFloorItems;
      var doneCount, totalCount, waitCount = 0;
      if (phActive) {
        // r671 (Story 10): this header counted SUBMITTED (5/10) while the unit said "0/5 done" and items 0% (confirmed
        // only). Now one rule: the bar and number are confirmed; submitted-but-not-confirmed shows as "N waiting".
        totalCount = allFloorItems.filter(function(i){ return wtItemPhases(i).indexOf(phActive) >= 0; }).length;
        doneCount  = allFloorItems.filter(function(i){
          return wtCoCounts(wtGetCheckoff(i.id, phActive));
        }).length;
        waitCount  = !wtConfirmOn() ? 0 : allFloorItems.filter(function(i){   // r694: no confirm step → nothing waits
          var co = wtGetCheckoff(i.id, phActive);
          return co && co.status==='complete';
        }).length;
      } else {
        totalCount = allFloorItems.length;
        doneCount  = allFloorItems.filter(function(i){ return wtItemPct(i)===100; }).length;
      }
      var pct = totalCount ? Math.round(doneCount/totalCount*100) : 0;
      var headerColor = pct===100?'#2e7d32':pct>0?'#1565c0':'#546e7a';
      var phaseLabel  = phActive ? (WT_PHASE_LABELS[phActive]||phActive)+': ' : '';

      // r692 (Joe 12/27): "39/39" sat far right next to the first unit — he couldn't tell it was the whole floor. Now the
      // bar sits right under the floor name and says what it counts, in words.
      html += '<div style="margin-bottom:20px">'+
        '<div class="wt-floor-head" style="padding:10px 14px 9px;background:#f5f7fa;border-radius:10px 10px 0 0;border:1px solid #e0e0e0;border-bottom:none">'+
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">'+
            '<div style="font-size:13px;font-weight:800;color:'+headerColor+'">'+
              (bldg&&!bldgFilter?escHtml(bldg.name)+' &rsaquo; ':'')+
              escHtml(floor?floor.name:'No Floor')+
            '</div>'+
            (waitCount ? '<span style="font-size:11px;font-weight:700;color:#1565c0;white-space:nowrap">'+waitCount+' waiting</span>' : '')+
          '</div>'+
          '<div class="wt-floor-bar" style="position:relative;margin-top:6px;background:#e0e0e0;border-radius:6px;height:18px;overflow:hidden" title="whole floor, confirmed of total">'+
            '<div style="background:'+headerColor+';opacity:.85;height:18px;width:'+pct+'%;transition:width .3s"></div>'+
            '<div style="position:absolute;inset:0;display:flex;align-items:center;padding:0 8px;font-size:11px;font-weight:800;color:#0d1b2a">'+
              escHtml(phaseLabel ? phaseLabel.replace(/: $/,'') + ' · ' : '')+doneCount+' of '+totalCount+(phaseLabel?'':' items')+' '+escHtml(wtWordMid('done'))+'</div>'+
          '</div>'+
        '</div>'+
        // Rooms
        '<div style="border:1px solid #e0e0e0;border-radius:0 0 10px 10px;overflow:hidden">';

      var roomKeys = _wtSortKeys(Object.keys(bldgMap[bId][fId]), d.rooms, 'room_number');
      roomKeys.forEach(function(rId, rIdx){
        var room = (d.rooms||[]).find(function(r){ return r.id===rId; });
        var rItems = bldgMap[bId][fId][rId];
        // r693: with a step picked, the unit's "x/y done" counts that step (confirmed) — it said "0/6 done" under a floor
        // bar reading "6 of 6 done" because it counted all steps.
        var rCount = phFilter ? rItems.filter(function(i){ return wtItemPhases(i).indexOf(phFilter) >= 0; }) : rItems;
        var rDone = phFilter ? rCount.filter(function(i){ return wtCoCounts(wtGetCheckoff(i.id, phFilter)); }).length
                             : rItems.filter(function(i){ return wtItemPct(i)===100; }).length;
        var rAllDone = rCount.length > 0 && rDone === rCount.length;
        var _dupNo = wtDupNumbers(rItems);   // r671

        html += '<div style="'+(rIdx>0?'border-top:1px solid #f0f0f0;':'')+'padding:12px 14px">'+
          // Room name
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">'+
            '<div style="font-size:14px;font-weight:700;color:#0d1b2a">'+
              escHtml(room?room.name:'No Room')+
              (room&&room.unit_type?'<span style="font-size:11px;font-weight:600;margin-left:6px;padding:2px 7px;border-radius:10px;background:'+
                (wtUnitDef(room.unit_type).bg||'#f5f5f5')+';color:'+(wtUnitDef(room.unit_type).color||'#546e7a')+'">'+
                escHtml(room.unit_type)+'</span>':'') +
            '</div>'+
            '<div style="display:flex;align-items:center;gap:8px">'+
              (rAllDone?'<span style="font-size:12px;font-weight:700;color:#2e7d32">✅ '+escHtml(wtWord('done'))+'</span>':
                '<span style="font-size:11px;color:#90a4ae">'+rDone+'/'+rCount.length+' '+escHtml(wtWordMid('done'))+'</span>')+
              // r692 (Joe 12/27): report an issue right where it is — the room is filled in; just say what's wrong + photo
              (room ? '<button type="button" class="wt-room-flag" title="Report an issue in '+escHtml(room.name||'')+'" aria-label="Report an issue in '+escHtml(room.name||'')+'" '+
                'onclick="wtAddFlag(null,\''+room.id+'\')" style="min-width:40px;min-height:36px;border:1px solid #ffcdd2;background:#fff;border-radius:8px;font-size:15px;cursor:pointer">🚩</button>' : '')+
            '</div>'+
          '</div>'+
          wtUnitIssuesHTML(d, rId) +
          wtUnitDoneButtonHTML(rId, rItems, phFilter, room) +
          // Items
          rItems.map(function(item){
            var phases = wtItemPhases(item);
            var phasesToShow = phFilter ? phases.filter(function(p){ return p===phFilter; }) : phases;
            var overallPct = wtItemPct(item);

            // r671 (Story 10, Joe's phone): the name was cut at the first " — ", so "Cat6 + Coax Outlet — Bedroom 1" and
            // "— Bedroom 2" both read "Cat6 + Coax Outlet". Now the rest shows on a second line, and identical names in
            // one unit get #1, #2… so a tech can always tell them apart.
            var _np = wtItemNameParts(item.name);
            var shortName = _np.main + (_dupNo[item.id] ? ' #' + _dupNo[item.id] : '');

            return '<div data-wt-item="'+item.id+'" style="padding:10px 0;border-top:1px solid #f8f8f8">'+
              // Item header
              '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">'+
                '<div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0">'+
                  '<span style="font-size:16px;flex-shrink:0">'+(WT_ITEM_TYPES[item.item_type]||{icon:'⚙'}).icon+'</span>'+
                  '<span class="wt-item-name" style="font-size:13px;font-weight:700;color:#0d1b2a;line-height:1.3;word-break:break-word" title="'+escHtml(item.name)+'">'+escHtml(shortName)+
                    (_np.detail ? '<span class="wt-item-detail" style="display:block;font-size:12px;font-weight:600;color:#546e7a">'+escHtml(_np.detail)+'</span>' : '')+'</span>'+
                '</div>'+
                '<span style="font-size:13px;font-weight:800;flex-shrink:0;margin-left:8px;color:'+(overallPct===100?'#2e7d32':'#1565c0')+'">'+overallPct+'%</span>'+
              '</div>'+
              // Phase buttons — if one phase filtered, show ONE big button
              (phasesToShow.length === 1
                ? wtBigPhaseButton(item, phasesToShow[0])
                : '<div style="display:grid;grid-template-columns:repeat('+phasesToShow.length+',1fr);gap:6px">'+
                    phasesToShow.map(function(phId){ return wtSmallPhaseButton(item, phId); }).join('')+
                  '</div>')+
            '</div>';
          }).join('')+
        '</div>';
      });

      html += '</div></div>';
    });
  });

  el.innerHTML = html;
}

// ── Phase status color constants — consistent everywhere ──────────────────────
var WT_ST = {
  pending:   { bg:'#f5f5f5',   border:'#e0e0e0', color:'#90a4ae' },
  in_progress:{ bg:'#fff8e1',  border:'#f9a825', color:'#f57c00' },
  complete:  { bg:'#e3f2fd',   border:'#1565c0', color:'#1565c0' },
  confirmed: { bg:'#e8f5e9',   border:'#2e7d32', color:'#2e7d32' },
  rejected:  { bg:'#ffebee',   border:'#c62828', color:'#c62828' },
};

function wtStIcon(st) {
  return st==='confirmed'?'✅' : st==='complete'?'☑' : st==='rejected'?'❌' : st==='in_progress'?'⏳' : '';
}

function wtSmallPhaseButton(item, phId) {
  var ph = WT_PHASES_ALL.find(function(x){ return x.id===phId; }) || {};
  var co = wtGetCheckoff(item.id, phId);
  var st = co ? co.status : 'pending';
  var s  = WT_ST[st] || WT_ST.pending;
  var blk = (st === 'pending' || st === 'in_progress') ? wtOrderBlock(item, phId) : null;   // r694: works in order
  var locked = st === 'confirmed' || (!!ph.isVerify && !wtCanVerify()) || !!blk;   // r670: verification = lead's
  var onclick = locked ? '' : ((ph.isVerify ? 'wtTapVerify' : 'openWTCheckoffModal')+'(\''+item.id+'\',\''+phId+'\')');   // r671: verify warns if the work isn't done
  if (blk) s = { border:'#cfd8dc', bg:'#eceff1', color:'#90a4ae' };   // gray = can't tap (rule 236)
  return '<button '+(onclick?'onclick="'+onclick+'"':'')+(blk?' title="'+escHtml(wtOrderBlockMsg(blk))+'"':'')+' '+
    'style="padding:10px 4px;border:2px solid '+s.border+';border-radius:10px;'+
    'background:'+s.bg+';color:'+s.color+';'+
    'font-size:11px;font-weight:700;cursor:'+(locked?'default':'pointer')+';'+
    'min-height:52px;text-align:center;line-height:1.3">'+
    wtStIcon(st)+'<div>'+escHtml(ph.short||phId)+'</div>'+
  '</button>';
}

function wtBigPhaseButton(item, phId) {
  var ph = WT_PHASES_ALL.find(function(x){ return x.id===phId; }) || {};
  var co = wtGetCheckoff(item.id, phId);
  var st = co ? co.status : 'pending';
  var s  = WT_ST[st] || WT_ST.pending;

  // ── Confirmed — locked, solid green, no tap ───────────────────────────────
  // r692 (Joe 12/27): pale = not done, the same blue much darker = done; dashed outline while it waits on a lead,
  // solid once confirmed. Gray stays for can't-tap only.
  if (st === 'confirmed') {
    return '<div class="wt-btn-done wt-btn-confirmed" style="padding:14px;background:#1565c0;border-radius:12px;outline:2px solid #0d47a1;outline-offset:2px;'+
      'color:#fff;font-size:14px;font-weight:800;text-align:center;'+
      'display:flex;align-items:center;justify-content:center;gap:8px">'+
      '✓ '+escHtml(wtWord('done'))+' · '+escHtml(wtWord('confirmed'))+'</div>';
  }

  // ── Rejected ──────────────────────────────────────────────────────────────
  if (st === 'rejected') {
    return wtRejectedNoteHTML(co) + '<button onclick="openWTCheckoffModal(\''+item.id+'\',\''+phId+'\')" '+
      'style="width:100%;padding:14px;border:2px solid #c62828;border-radius:12px;'+
      'background:#ffebee;color:#c62828;font-size:14px;font-weight:700;cursor:pointer">'+
      '❌ Sent back — fix it, then tap to resubmit</button>';
  }

  // r670: a verification phase is the lead's — others see a locked box (the server refuses their writes too)
  if (ph.isVerify && !wtCanVerify()) {
    var vDone = st==='complete' || st==='confirmed';
    return '<div style="padding:14px;border:2px dashed #cfd8dc;border-radius:12px;background:#fafafa;color:#78909c;'+
      'font-size:13px;font-weight:700;text-align:center">'+(vDone ? '✅ Verified by the lead' : st==='in_progress' ? '⏳ Lead is verifying' : '🔒 Lead verifies')+'</div>';
  }
  // ── Verify phases — always open modal ─────────────────────────────────────
  if (ph.isVerify) {
    var _notReady = st==='pending' && !wtPriorWorkDone(item, phId);   // r671
    var vLabel = st==='complete' ? '☑ Submitted — awaiting verification'
               : st==='in_progress' ? '⏳ In Progress — tap to update'
               : 'Tap to Verify' + (_notReady ? '<span style="display:block;font-size:12px;font-weight:600;color:#78909c">'+escHtml((wtPriorWorkPhase(item, phId)||{}).label||'Work')+' not done yet</span>' : '');
    return '<button onclick="wtTapVerify(\''+item.id+'\',\''+phId+'\')" '+
      'style="width:100%;padding:16px;border:2px solid '+s.border+';border-radius:12px;'+
      'background:'+s.bg+';color:'+s.color+';font-size:14px;font-weight:700;cursor:pointer">'+
      vLabel+'</button>';
  }

  // r694 (#7): this job works in order and the step before isn't finished — gray, can't tap (rule 236)
  var blk = (st === 'pending' || st === 'in_progress') ? wtOrderBlock(item, phId) : null;
  if (blk) {
    return '<div class="wt-btn-blocked" title="'+escHtml(wtOrderBlockMsg(blk))+'" style="padding:16px;background:#eceff1;border:2px solid #cfd8dc;border-radius:12px;'+
      'color:#78909c;font-size:14px;font-weight:800;text-align:center">🔒 '+escHtml(blk.label)+' first</div>';
  }

  // ── Complete (awaiting confirmation) ──────────────────────────────────────
  if (st === 'complete') {
    // r667 (Story 9): Undo only on YOUR OWN unconfirmed check-off (or with wt.reopen) — the same rule the server enforces
    // (live 12/25 the helper had Undo on the lead's work and the server let anyone delete anyone's check-off).
    // r694 (#9): no confirm step on this job → Done is finished (solid outline); else dashed while it waits on a lead
    var _noConf = !wtConfirmOn();
    var _doneSt = 'padding:14px;background:#1565c0;border-radius:12px;outline:2px '+(_noConf?'solid':'dashed')+' #0d47a1;outline-offset:2px;color:#fff;font-size:14px;font-weight:800;text-align:center';
    if (!wtCanUndoCheckoff(co)) {
      var who = (co && Array.isArray(co.checked_by) ? co.checked_by.map(function(t){ return t && t.user_name; }).filter(Boolean).join(', ') : '') || 'another tech';
      return '<div class="wt-btn-done '+(_noConf?'wt-btn-confirmed':'wt-btn-waiting')+'" title="'+escHtml(_noConf?wtWord('done'):wtWord('done')+' — waiting for a lead to confirm')+'" style="'+_doneSt+'">&#x2714; '+escHtml(wtWord('done'))+' · '+escHtml(who)+'</div>';
    }
    return '<div style="display:flex;gap:8px">'+
      '<div class="wt-btn-done '+(_noConf?'wt-btn-confirmed':'wt-btn-waiting')+'" title="'+escHtml(_noConf?wtWord('done'):wtWord('done')+' — waiting for a lead to confirm')+'" style="flex:1;'+_doneSt+'">'+
        '&#x2714; '+escHtml(wtWord('done'))+'</div>'+
      '<button onclick="wtUndoComplete(\''+item.id+'\',\''+phId+'\')" '+
        'title="Undo — mark as not done" '+
        'style="padding:14px 18px;border:3px solid #c62828;border-radius:12px;background:#fff;'+
        'color:#c62828;font-size:14px;font-weight:800;cursor:pointer">Undo</button>'+
    '</div>';
  }

  // ── In Progress ───────────────────────────────────────────────────────────
  if (st === 'in_progress') {
    return '<button onclick="openWTCheckoffModal(\''+item.id+'\',\''+phId+'\')" '+
      'style="width:100%;padding:14px;border:2px solid #f9a825;border-radius:12px;'+
      'background:#fff8e1;color:#f57c00;font-size:14px;font-weight:700;cursor:pointer">'+
      '⏳ In Progress — tap to complete</button>';
  }

  // ── Pending — one-tap complete ────────────────────────────────────────────
  return '<button class="wt-btn-todo" onclick="wtQuickComplete(\''+item.id+'\',\''+phId+'\')" aria-label="'+escHtml(wtWord('todo'))+' '+escHtml(ph.label||ph.short||'')+'" '+
    'style="width:100%;padding:18px;border:2px solid #90caf9;border-radius:12px;'+
    'background:#e3f2fd;color:#0d47a1;font-size:15px;font-weight:800;cursor:pointer">'+
    (wtNeedsPhoto(item, phId) ? escHtml(wtWord('todo'))+' · 📸 photo needed' : escHtml(wtWord('todo')))+'</button>';
}

async function wtUndoComplete(itemId, phId) {
  // Undoing a not-yet-confirmed check-off is part of managing your own check-off
  // (the Undo button only renders for status 'complete'; confirmed items are locked
  // in the UI). Gated by wt.checkoff so anyone who can check off can undo before
  // confirmation; reopening a CONFIRMED item is the supervisory wt.reopen path.
  if (typeof hasPermission==='function' && !hasPermission('wt.checkoff')) { showToast('You do not have permission to change check-offs','error'); return; }
  if (!wtCanUndoCheckoff(wtGetCheckoff(itemId, phId))) { showToast('Only the tech who checked it off can undo it, and only before it is confirmed','warning',7000); return; }
  // Remove the checkoff entirely — as if nothing was done
  if (!(await showConfirm('Mark this item as not done? The check-off will be removed.', { title:'Mark not done', okLabel:'Mark not done', danger:true }))) return;   // r369: in-app dialog
  var d = wtProjData();
  try {
    if (_sb) {
      _wtMustChange(await _sb.from('wt_checkoffs')
        .delete()
        .eq('item_id', itemId)
        .eq('phase', phId)
        .select('id'), 'the undo');   // r661
    }
    // Remove from local cache
    if (d.checkoffs) {
      var idx = d.checkoffs.findIndex(function(c){ return c.item_id===itemId && c.phase===phId; });
      if (idx >= 0) d.checkoffs.splice(idx, 1);
    }
    wtRenderFieldItems();
    showToast('Check-off removed', 'success');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

async function wtQuickComplete(itemId, phId) {
  if (typeof hasPermission==='function' && !hasPermission('wt.checkoff')) { showToast('You do not have permission to complete check-offs','error'); return; }
  // One-tap complete for non-verify phases — no modal needed
  var d = wtProjData();
  var item = (d.items||[]).find(function(i){ return i.id===itemId; });
  if (!item) return;
  var _blk = wtOrderBlock(item, phId);   // r694
  if (_blk) { showToast(wtOrderBlockMsg(_blk), 'warning', 7000); return; }
  var co = wtGetCheckoff(itemId, phId) || {};
  // r696: a photo is needed — open the check-off window (photo box) instead of a one-tap complete
  if (wtNeedsPhoto(item, phId) && !(Array.isArray(co.photos) && co.photos.length)) { openWTCheckoffModal(itemId, phId); return; }
  var checkers = Array.isArray(co.checked_by) ? co.checked_by.slice() : [];
  var myEntry = { user_id:wtCurrentUserId(), user_name:wtCurrentUserName(), checked_at:new Date().toISOString() };
  var myIdx = checkers.findIndex(function(t){ return t.user_id===wtCurrentUserId(); });
  if (myIdx>=0) checkers[myIdx]=myEntry; else checkers.push(myEntry);

  var payload = Object.assign({}, co, {
    item_id:    itemId,
    project_id: WT.proj ? WT.proj.id : null,
    phase:      phId,
    status:     'complete',
    note:       co.note || '',
    photos:     co.photos || [],
    checked_by: checkers,
    checked_at: new Date().toISOString(),
    offline_id: 'offl_'+Date.now(),
  });
  try {
    var _sv = await wtSaveCheckoff(payload);
    wtRenderFieldItems();
    setTimeout(wtCheckHandoutDone, 400);   // r697
    if (_sv && _sv.__queued && WT.online) showToast(WT_NO_SIGNAL_MSG, 'warning', 8000);   // r689
    else showToast('✓ '+(item.name||'Item')+' — '+((WT_PHASES_ALL.find(function(p){return p.id===phId;})||{label:phId}).label)+' marked complete', 'success');   // r660: read "undefined marked complete" (misplaced bracket)
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}



// ─── CONFIRM VIEW ─────────────────────────────────────────────────────────────
// r662 (MAP-r662, Joe 12/24 #2): the LEAD confirms what OTHERS checked off — never their own (the server refuses it,
// trg_wt_checkoff_confirm) — and the OFFICE acknowledges what was confirmed since its last look (wt_acknowledgements).
function wtIsMyCheckoff(co) {
  var me = wtCurrentUserId();
  return !!(me && co && Array.isArray(co.checked_by) && co.checked_by.some(function(t){ return t && t.user_id === me; }));
}
// r667: who may undo a check-off — the same rule as the server's trg_wt_checkoff_guard
function wtCanUndoCheckoff(co) {
  if (!co) return false;
  if (typeof hasPermission === 'function' && hasPermission('wt.reopen')) return true;
  return co.status !== 'confirmed' && wtIsMyCheckoff(co);
}
// r667: the sent-back note a tech sees (reason, who, when)
function wtRejectedNoteHTML(co) {
  if (!co || co.status !== 'rejected') return '';
  var when = co.rejected_at ? new Date(co.rejected_at).toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }) : '';
  return '<div style="margin-bottom:8px;padding:10px 12px;background:#fff5f5;border-left:4px solid #c62828;border-radius:8px;font-size:13px;color:#7f1d1d;text-align:left">'+
    '<div style="font-weight:800;margin-bottom:2px">Sent back'+(co.rejected_by_name ? ' by '+escHtml(co.rejected_by_name) : '')+(when ? ' · '+escHtml(when) : '')+'</div>'+
    '<div>'+escHtml(co.rejection_reason || 'No reason given')+'</div></div>';
}
function _wtPlaceLabel(d, item) {
  var room = item ? (d.rooms||[]).find(function(r){ return r.id===item.room_id; }) : null;
  var bldg = item ? (d.buildings||[]).find(function(b){ return b.id===item.building_id; }) : null;
  var fl = room ? (d.floors||[]).find(function(f){ return f.id===room.floor_id; }) : null;
  return { bldg:bldg, floor:fl, room:room, group:[bldg&&bldg.name, fl&&fl.name].filter(Boolean).join(' · ') };
}
// r671 (Story 10): the confirm list came in save order (101, 102, 101, 101…). Building → floor → phase → unit
// (natural: 2 < 10 < 101A) → item.
function wtSortCheckoffsByPlace(d, list) {
  var idx = {}; WT_PHASES.forEach(function(p, i){ idx[p.id] = i; });
  function key(co) {
    var item = (d.items||[]).find(function(i){ return i.id===co.item_id; }) || {};
    var pl = _wtPlaceLabel(d, item);
    return {
      b: pl.bldg ? (pl.bldg.sort_order != null ? pl.bldg.sort_order : 0) : 0, bn: (pl.bldg && pl.bldg.name) || '',
      f: pl.floor ? (pl.floor.floor_number != null ? Number(pl.floor.floor_number) : (pl.floor.sort_order || 0)) : 0, fn: (pl.floor && pl.floor.name) || '',
      p: idx[co.phase] != null ? idx[co.phase] : 99,
      u: String((pl.room && (pl.room.room_number || pl.room.name)) || ''),
      n: String(item.name || '')
    };
  }
  var nat = function(a, b){ return String(a).localeCompare(String(b), undefined, { numeric:true, sensitivity:'base' }); };
  return list.map(function(co){ return { co:co, k:key(co) }; }).sort(function(A, B){
    var a = A.k, b = B.k;
    return (a.b - b.b) || nat(a.bn, b.bn) || (a.f - b.f) || nat(a.fn, b.fn) || (a.p - b.p) || nat(a.u, b.u) || nat(a.n, b.n);
  }).map(function(x){ return x.co; });
}
function wtConfirmedSinceAck(d) {
  var since = d.lastAck ? (d.lastAck.through_at || d.lastAck.acked_at) : null;
  // r694 (#9): on a job with no confirm step, Done work is what the office sees (by when it was done); verify rows are retired
  var noConf = !wtConfirmOn();
  return (d.checkoffs||[]).filter(function(c){
    if (wtIsVerifyPhase(c.phase) || !wtCoCounts(c)) return false;
    var t = (c.status === 'confirmed' ? c.confirmed_at : null) || (noConf ? c.checked_at : null);
    return !since || (t && t > since);
  });
}
// r690: Joe 12/27 — a working lead checks one tech's work at a time. Who checked a check-off off, as keys (user id,
// or "name:…" for old rows with no id). A check-off two techs did counts for both.
function _wtCoTechKeys(co) {
  return (Array.isArray(co && co.checked_by) ? co.checked_by : []).filter(Boolean)
    .map(function(t){ return t.user_id || ('name:' + (t.user_name || '')); });
}
// The techs with work waiting, with counts, A→Z.
function wtConfirmTechList(pending) {
  var m = {};
  pending.forEach(function(co){
    (Array.isArray(co.checked_by) ? co.checked_by : []).filter(Boolean).forEach(function(t){
      var k = t.user_id || ('name:' + (t.user_name || ''));
      if (!m[k]) m[k] = { key:k, name: t.user_id ? wtPersonName(t.user_id, t.user_name) : (t.user_name || 'Unknown'), n:0, mine: t.user_id && t.user_id === wtCurrentUserId() };
      m[k].n++;
    });
  });
  return Object.keys(m).map(function(k){ return m[k]; }).sort(function(a, b){ return a.name.localeCompare(b.name); });
}
// The tech picked on this project's Confirm screen, or null for everyone (a pick from another job, or a tech with
// nothing left waiting, falls back to everyone).
function wtConfirmTechPick(pending) {
  var k = WT.confirmTech, pid = WT.proj && WT.proj.id;
  if (!k || WT.confirmTechProj !== pid) return null;
  return pending.some(function(co){ return _wtCoTechKeys(co).indexOf(k) >= 0; }) ? k : null;
}
function wtSetConfirmTech(k) {
  WT.confirmTech = k || null; WT.confirmTechProj = WT.proj && WT.proj.id;
  wtRenderConfirmView();
}
function wtRenderConfirmView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  // r690: what you confirm stays on screen (green) until you leave the Confirm screen — it used to just vanish
  // Arriving = the Confirm screen isn't what's on screen now (wtNav sets WT.view before drawing, so WT.view can't tell).
  if (!el.querySelector('[data-wt-confirm-view]') || WT.justConfirmedProj !== (WT.proj && WT.proj.id)) { WT.justConfirmed = {}; WT.justConfirmedProj = WT.proj && WT.proj.id; }
  WT.view = 'confirm';
  wtMaybeRefresh(WT.view); wtSaveViewState();   // r671
  var d = wtProjData();
  var canReopen = typeof hasPermission!=='function' || hasPermission('wt.reopen');
  var just = WT.justConfirmed || {};
  var canConfirm = typeof hasPermission!=='function' || hasPermission('wt.confirm');
  var canAck = typeof hasPermission!=='function' || hasPermission('wt.acknowledge');
  // r694: retired verify rows never wait; a job with no confirm step has nothing waiting (Done = finished)
  var allPending = !wtConfirmOn() ? [] : wtSortCheckoffsByPlace(d, (d.checkoffs||[]).filter(function(c){ return c.status==='complete' && !wtIsVerifyPhase(c.phase); }));   // r671: in unit order
  var techs = wtConfirmTechList(allPending), pick = wtConfirmTechPick(allPending);   // r690: by tech
  var pickName = pick ? ((techs.find(function(t){ return t.key===pick; }) || {}).name || '') : '';
  var pending = pick ? allPending.filter(function(co){ return _wtCoTechKeys(co).indexOf(pick) >= 0; }) : allPending;
  var others = pending.filter(function(c){ return !wtIsMyCheckoff(c); });
  var byPick = function(co){ return !pick || _wtCoTechKeys(co).indexOf(pick) >= 0; };
  var justDone = (d.checkoffs||[]).filter(function(c){ return c.status==='confirmed' && c.id && just[c.id] && byPick(c); });
  var shown = wtSortCheckoffsByPlace(d, pending.concat(justDone));   // the ones you just confirmed stay in their place
  var today = new Date().toDateString();
  var doneToday = (d.checkoffs||[]).filter(function(c){ return c.status==='confirmed' && !(c.id && just[c.id]) && c.confirmed_at && new Date(c.confirmed_at).toDateString()===today && byPick(c); })
    .sort(function(a, b){ return String(b.confirmed_at).localeCompare(String(a.confirmed_at)); });
  var chip = function(k, label, n, on){
    return '<button type="button" class="wt-tech-chip" aria-pressed="'+(on?'true':'false')+'" onclick="wtSetConfirmTech('+(k?'\''+escHtml(k).replace(/'/g,'&#39;')+'\'':'null')+')" '+
      'style="min-height:40px;padding:6px 12px;border-radius:20px;font-size:13px;font-weight:700;cursor:pointer;border:1.5px solid '+(on?'#1565c0':'#cfd8e3')+';background:'+(on?'#1565c0':'#fff')+';color:'+(on?'#fff':'#37474f')+'">'+
      escHtml(label)+' · '+n+'</button>';
  };
  var techBar = (techs.length < 1) ? '' :
    '<div style="padding:10px 16px;border-bottom:1px solid #eef2f6;display:flex;gap:8px;flex-wrap:wrap;align-items:center">'+
      '<span style="font-size:12px;font-weight:700;color:#546e7a;margin-right:2px">Checked off by</span>'+
      chip(null, 'Everyone', allPending.length, !pick)+
      techs.map(function(t){ return chip(t.key, t.mine ? t.name+' (you)' : t.name, t.n, t.key===pick); }).join('')+
    '</div>';
  // group by building · floor · phase
  var groups = {}, order = [];
  shown.forEach(function(co){
    var item = (d.items||[]).find(function(i){ return i.id===co.item_id; });
    var pl = _wtPlaceLabel(d, item), ph = WT_PHASES_ALL.find(function(x){ return x.id===co.phase; }) || {};
    var key = (pl.group||'—') + ' · ' + (ph.label||co.phase);
    if (!groups[key]) { groups[key] = []; order.push(key); }
    groups[key].push({ co:co, item:item, pl:pl, ph:ph });
  });
  var leadCard = !canConfirm ? '' :
    '<div class="card" style="margin-bottom:12px;padding:0;overflow:hidden">'+
      '<div style="padding:14px 16px;border-bottom:1px solid #eef2f6;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">'+
        '<div><div style="font-size:11px;font-weight:700;letter-spacing:.06em;color:#e65100">CONFIRM</div>'+
          '<div style="font-size:16px;font-weight:800;color:#0d1b2a">Waiting for confirmation · '+allPending.length+'</div>'+
          (pick ? '<div style="font-size:13px;font-weight:700;color:#1565c0">Showing '+pending.length+' from '+escHtml(pickName)+'</div>' : '')+
          '<div style="font-size:12px;color:#546e7a">You confirm what others checked off. Your own check-offs are confirmed by another lead or a manager.</div></div>'+
        (others.length ? '<button class="btn btn-success" style="min-height:44px" onclick="wtConfirmAllVisible()">Confirm all '+others.length+' from '+(pick ? escHtml(pickName) : 'others')+'</button>' : '')+
      '</div>'+ techBar +
      (!shown.length ? (!wtConfirmOn() ? '<div class="wt-noconfirm-note" style="text-align:center;padding:26px 18px;color:#546e7a;font-size:14px">This job has no confirm step — a tech\'s <b>'+escHtml(wtWord('done'))+'</b> counts as finished.<div style="font-size:12px;color:#90a4ae;margin-top:4px">Turn the confirm step on for this job in ✏ Edit, or for the company in Work Tracking → ⚙ Rules.</div></div>'
                                       : '<div style="text-align:center;padding:32px;color:#90a4ae">🎉 Nothing waiting — all caught up!</div>') :
        order.map(function(key){
          return '<div style="padding:8px 16px 4px;font-size:11px;font-weight:700;color:#546e7a;letter-spacing:.05em;text-transform:uppercase;background:#fafbfc;border-top:1px solid #eef2f6">'+escHtml(key)+'</div>'+
            groups[key].map(function(g){
              if (g.co.status === 'confirmed') return wtConfirmedRowHTML(g.co, g.item, g.pl, canReopen, true);   // r690
              var mine = wtIsMyCheckoff(g.co);
              var techs = Array.isArray(g.co.checked_by) ? g.co.checked_by.map(function(t){ return t.user_name||''; }).filter(Boolean).join(', ') : '';
              var when = g.co.checked_at ? new Date(g.co.checked_at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : '';
              return '<div style="display:flex;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid #f0f3f6;flex-wrap:wrap'+(mine?';background:#fafbfc':'')+'">'+
                '<div style="flex:1;min-width:200px"><div style="font-size:14px;font-weight:700;color:'+(mine?'#607d8b':'#0d1b2a')+'">'+
                  escHtml(((g.pl.room&&g.pl.room.name)?g.pl.room.name+' · ':'')+((g.item&&g.item.name)||'Unknown item'))+'</div>'+
                  '<div style="font-size:12px;color:#607d8b">Checked off by '+(mine?'<b>you</b>':escHtml(techs||'—'))+(when?' · '+escHtml(when):'')+'</div>'+
                  (g.co.note?'<div style="font-size:12px;color:#546e7a;font-style:italic">'+escHtml(g.co.note)+'</div>':'')+
                  wtPhotoRowHTML(g.co.photos, 48)+'</div>'+   // r671: the photos themselves (was "· 1 photo" with no way to see it)
                (mine
                  ? '<div style="font-size:12px;font-weight:700;color:#607d8b;border:1px solid #cfd8e3;border-radius:6px;padding:10px 12px">Your own</div>'
                  : '<button class="btn btn-success btn-sm" style="min-height:40px" onclick="wtConfirmCheckoff(\''+g.co.item_id+'\',\''+g.co.phase+'\')">Confirm</button>'+
                    '<button class="btn btn-outline btn-sm" style="min-height:40px;color:#c62828;border-color:#ffcdd2" onclick="wtRejectCheckoffPrompt(\''+g.co.item_id+'\',\''+g.co.phase+'\')">Send back</button>')+
              '</div>';
            }).join('');
        }).join(''))+
      (!doneToday.length ? '' :
        '<div class="wt-confirmed-head" style="padding:10px 16px 4px;font-size:11px;font-weight:700;color:#2e7d32;letter-spacing:.05em;text-transform:uppercase;background:#f1f8f1;border-top:1px solid #dcefdc">'+
          escHtml(wtWord('confirmed'))+' today'+(pick ? ' · '+escHtml(pickName) : '')+' · '+doneToday.length+'</div>'+
        doneToday.map(function(co){
          var item = (d.items||[]).find(function(i){ return i.id===co.item_id; });
          var pl = _wtPlaceLabel(d, item), ph = WT_PHASES_ALL.find(function(x){ return x.id===co.phase; }) || {};
          return wtConfirmedRowHTML(co, item, pl, canReopen, false, (pl.group ? pl.group+' · ' : '')+(ph.label||co.phase));
        }).join(''))+
    '</div>';
  var since = wtConfirmedSinceAck(d);
  var ackGroups = {}, ackOrder = [];
  since.forEach(function(co){
    var item = (d.items||[]).find(function(i){ return i.id===co.item_id; });
    var pl = _wtPlaceLabel(d, item), ph = WT_PHASES_ALL.find(function(x){ return x.id===co.phase; }) || {};
    var key = (pl.group||'—') + ' · ' + (ph.label||co.phase);
    if (!ackGroups[key]) { ackGroups[key] = { n:0, by:{} }; ackOrder.push(key); }
    ackGroups[key].n++; if (co.confirmed_by_name) ackGroups[key].by[co.confirmed_by_name] = 1;
  });
  var la = d.lastAck;
  var ackCard = !canAck ? '' :
    '<div class="card" style="margin-bottom:12px;padding:0;overflow:hidden">'+
      '<div style="padding:14px 16px;border-bottom:1px solid #eef2f6">'+
        '<div style="font-size:11px;font-weight:700;letter-spacing:.06em;color:#1565c0">OFFICE</div>'+
        '<div style="font-size:16px;font-weight:800;color:#0d1b2a">'+escHtml(wtWord('confirmed'))+' since your last look · '+since.length+'</div>'+
        '<div style="font-size:12px;color:#546e7a">'+(la ? 'Last acknowledged '+escHtml(new Date(la.acked_at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))+' by '+escHtml(la.user_name||'—') : 'Not acknowledged yet')+'</div>'+
      '</div>'+
      (since.length
        ? ackOrder.map(function(k){ var g = ackGroups[k];
            return '<div style="display:flex;justify-content:space-between;align-items:center;padding:9px 16px;border-top:1px solid #f0f3f6;font-size:13px">'+
              '<div><b>'+escHtml(k)+'</b><div style="font-size:12px;color:#546e7a">confirmed by '+escHtml(Object.keys(g.by).join(', ')||'—')+'</div></div>'+
              '<div style="text-align:right"><div style="font-size:16px;font-weight:800">'+g.n+'</div><div style="font-size:11px;color:#546e7a">item'+(g.n===1?'':'s')+' confirmed</div></div></div>'; }).join('')+
          '<div style="padding:12px 16px;border-top:1px solid #eef2f6"><button class="btn btn-primary" style="min-height:44px;width:100%" onclick="wtAcknowledge()">Acknowledge '+since.length+' confirmed</button>'+
          '<div style="font-size:12px;color:#546e7a;margin-top:6px">This stamps your name and the time. It doesn\'t lock anything — it moves your "since last look" mark.</div></div>'
        : '<div style="text-align:center;padding:24px;color:#90a4ae">Nothing new since your last look.</div>')+
    '</div>';
  el.innerHTML = '<span data-wt-confirm-view hidden></span>' + wtNavBar() + (leadCard || ackCard ? leadCard + ackCard :
    '<div class="card" style="text-align:center;padding:32px;color:#90a4ae">You don\'t have permission to confirm or acknowledge on this project.</div>');
}

// r690: a confirmed line on the Confirm screen — green, who confirmed it and when, who did the work. Only a manager
// (wt.reopen, the same rule as the server's trg_wt_checkoff_guard) gets Undo; everyone else sees it's locked.
function wtConfirmedRowHTML(co, item, pl, canReopen, justNow, where) {
  var techs = Array.isArray(co.checked_by) ? co.checked_by.map(function(t){ return t && t.user_name || ''; }).filter(Boolean).join(', ') : '';
  var at = co.confirmed_at ? new Date(co.confirmed_at).toLocaleTimeString([], { hour:'numeric', minute:'2-digit' }) : '';
  var byMe = co.confirmed_by && co.confirmed_by === wtCurrentUserId();
  return '<div class="wt-confirmed-row" style="display:flex;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid #dcefdc;flex-wrap:wrap;background:'+(justNow?'#e8f5e9':'#f7fbf7')+'">'+
    '<div style="flex:1;min-width:200px">'+
      (where ? '<div style="font-size:11px;font-weight:700;color:#607d8b">'+escHtml(where)+'</div>' : '')+
      '<div style="font-size:14px;font-weight:700;color:#1b5e20">✓ '+escHtml(((pl&&pl.room&&pl.room.name)?pl.room.name+' · ':'')+((item&&item.name)||'Unknown item'))+'</div>'+
      '<div style="font-size:12px;color:#2e7d32">'+escHtml(wtWord('confirmed'))+' by '+(byMe?'<b>you</b>':escHtml(co.confirmed_by_name||'—'))+(at?' · '+escHtml(at):'')+
        ' · checked off by '+escHtml(techs||'—')+'</div></div>'+
    (canReopen
      ? '<button class="btn btn-outline btn-sm" style="min-height:40px" onclick="wtUnlockCheckoff(\''+co.item_id+'\',\''+co.phase+'\')">Undo</button>'
      : '<div style="font-size:12px;font-weight:700;color:#2e7d32;border:1px solid #c8e6c9;border-radius:6px;padding:10px 12px">🔒 Locked</div>')+
  '</div>';
}
function _wtMarkJustConfirmed(itemId, phase) {
  var co = wtGetCheckoff(itemId, phase);
  if (co && co.id) { if (!WT.justConfirmed) WT.justConfirmed = {}; WT.justConfirmed[co.id] = true; WT.justConfirmedProj = WT.proj && WT.proj.id; }
}
async function wtAcknowledge() {
  if (typeof hasPermission==='function' && !hasPermission('wt.acknowledge')) { showToast('You do not have permission to acknowledge','error'); return; }
  var d = wtProjData(), since = wtConfirmedSinceAck(d);
  if (!since.length) return;
  try {
    var r = await _sb.from('wt_acknowledgements').insert({ project_id: WT.proj.id, confirmed_count: since.length }).select().single();
    if (r.error) throw r.error;
    d.lastAck = r.data;
    wtRenderConfirmView();
    showToast('Acknowledged '+since.length+' confirmed check-off'+(since.length>1?'s':''), 'success');
  } catch(e) { showToast('Not acknowledged: '+(e.message||e), 'error', 9000); }
}

// r662: save FIRST, change the screen only after the server agrees (r661 changed it before — a refused confirm showed
// as confirmed). The server stamps who/when and refuses your own work.
async function wtConfirmCheckoff(itemId, phase) {
  if (typeof hasPermission==='function' && !hasPermission('wt.confirm')) { showToast('You do not have permission to confirm check-offs','error'); return; }
  var co = wtGetCheckoff(itemId, phase);
  if (!co || !co.id) return;
  if (wtIsMyCheckoff(co)) { showToast('You can\'t confirm your own work — another lead or a manager confirms it','warning',7000); return; }
  if (!WT.online) { showToast('Confirming needs a connection — try again when you\'re online','warning'); return; }
  try {
    await wtConfirmCheckoff_silent(itemId, phase);
    _wtMarkJustConfirmed(itemId, phase);   // r690
    closeWTCheckoffModal();
    wtRenderCurrentView();
    showToast('✅ Check-off confirmed and locked', 'success');
  } catch(e) {
    showToast('Not confirmed: '+(e.message||e), 'error', 9000);
  }
}

async function wtConfirmAllVisible() {
  if (typeof hasPermission==='function' && !hasPermission('wt.confirm')) { showToast('You do not have permission to confirm check-offs','error'); return; }
  if (!WT.online) { showToast('Confirming needs a connection — try again when you\'re online','warning'); return; }
  var d = wtProjData();
  var all = (d.checkoffs||[]).filter(function(c){ return c.status==='complete'; });
  var pick = wtConfirmTechPick(all);   // r690: only the tech on screen
  var pickName = pick ? ((wtConfirmTechList(all).find(function(t){ return t.key===pick; }) || {}).name || '') : '';
  var pending = all.filter(function(c){ return !wtIsMyCheckoff(c) && (!pick || _wtCoTechKeys(c).indexOf(pick) >= 0); });
  if (!pending.length) return;
  if (!(await showConfirm('Confirm all '+pending.length+' check-offs from '+(pick ? pickName : 'others')+'?', { title:'Confirm check-offs', okLabel:'Confirm' }))) return;   // r369: in-app dialog
  showSpinner('Confirming…');
  var ok = 0, failed = [];
  try {
    for (var co of pending) {
      try { await wtConfirmCheckoff_silent(co.item_id, co.phase); _wtMarkJustConfirmed(co.item_id, co.phase); ok++; }
      catch(e) { failed.push(e.message||String(e)); }   // r662: one refusal doesn't stop the rest
    }
  } finally { hideSpinner(); }
  wtRenderConfirmView();
  if (failed.length) showToast(ok+' confirmed, '+failed.length+' not confirmed: '+failed[0], 'error', 10000);
  else showToast('✅ All '+ok+' check-offs confirmed', 'success');
}

async function wtConfirmCheckoff_silent(itemId, phase) {
  var co = wtGetCheckoff(itemId, phase);
  if (!co) return;
  var saved = await wtSaveCheckoff(Object.assign({}, co, { status: 'confirmed' }), true);   // server fills confirmed_by / _name / _at
  if (saved) Object.assign(co, saved);
  // r667: the server closes this check-off's sent-back rework (trg_wt_rework_autoresolve) — show the same here
  var d = wtProjData();
  (d && d.reworks || []).forEach(function(rw){ if (co.id && rw.checkoff_id === co.id && rw.status !== 'resolved') rw.status = 'resolved'; });
  if (typeof WT !== 'undefined') WT.rollupAt = 0;
}

// ─── REWORKS VIEW ─────────────────────────────────────────────────────────────
async function wtCreateRework(itemId, checkoffId, description, category, fault) {
  if (!_sb || !WT.proj) return;
  var d = wtProjData();
  var item = (d.items||[]).find(function(i){ return i.id===itemId; });
  var co   = checkoffId ? (d.checkoffs||[]).find(function(c){ return c.id===checkoffId; }) : null;
  var originalTechs = co && Array.isArray(co.checked_by) ? co.checked_by.map(function(t){ return t.user_id; }) : [];

  var rw = {
    item_id: itemId, checkoff_id: checkoffId||null,
    project_id: WT.proj.id,
    severity: 'standard', category: category||'internal_qc',
    fault: fault||'external',
    original_tech_ids: originalTechs,
    description: description,
    status: 'open',
    created_by: wtCurrentUserId(), created_by_name: wtCurrentUserName(),
  };
  var { data, error } = await _sb.from('wt_reworks').insert(rw).select().single();
  if (error) throw error;
  var proj = WT.data[WT.proj.id];
  if (proj) proj.reworks.unshift(data);
  return data;
}

function wtRenderReworksView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'reworks';
  wtMaybeRefresh(WT.view); wtSaveViewState();   // r671
  var d = wtProjData();
  var reworks = d.reworks || [];

  var open   = reworks.filter(function(r){ return r.status==='open'; });
  var inProg = reworks.filter(function(r){ return r.status==='in_progress'; });
  var done   = reworks.filter(function(r){ return r.status==='resolved'; });

  el.innerHTML = wtNavBar()+
    '<div class="card" style="margin-bottom:12px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between">'+
        '<div class="card-title" style="margin:0">🔄 Rework Log</div>'+
        '<button class="btn btn-outline btn-sm" onclick="wtOpenReworkModal()">+ Log Rework</button>'+
      '</div>'+
      '<div style="display:flex;gap:16px;margin-top:12px;font-size:13px">'+
        '<span style="color:#c62828;font-weight:700">● '+open.length+' Open</span>'+
        '<span style="color:#e65100;font-weight:700">● '+inProg.length+' In Progress</span>'+
        '<span style="color:#2e7d32;font-weight:700">✓ '+done.length+' Resolved</span>'+
      '</div>'+
    '</div>'+
    ([['open',open,'#c62828'],['in_progress',inProg,'#e65100'],['resolved',done,'#2e7d32']]).map(function(group){
      var status=group[0], list=group[1], color=group[2];
      if (!list.length) return '';
      return '<div style="margin-bottom:8px;font-size:11px;font-weight:700;color:'+color+';text-transform:uppercase;letter-spacing:.5px">'+status.replace('_',' ')+'</div>'+
        list.map(function(rw){
          var item = (d.items||[]).find(function(i){ return i.id===rw.item_id; });
          var bldg = item ? (d.buildings||[]).find(function(b){ return b.id===item.building_id; }) : null;
          var svr  = {critical:'#c62828',standard:'#e65100',minor:'#f57c00'};
          return '<div class="card" style="margin-bottom:8px;border-left:3px solid '+(svr[rw.severity]||'#90a4ae')+'">'+
            '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">'+
              '<div style="flex:1">'+
                '<div style="font-size:14px;font-weight:700;color:#0d1b2a">'+escHtml((item&&item.name)||'Unknown item')+'</div>'+
                (wtLocationText(d, rw) ? '<div style="font-size:11px;font-weight:700;color:#1565c0">📍 '+escHtml(wtLocationText(d, rw))+'</div>' : (bldg?'<div style="font-size:11px;color:#546e7a">'+escHtml(bldg.name)+'</div>':''))+   // r671: the unit, not just the building
                '<div style="font-size:12px;color:#546e7a;margin-top:4px">'+(typeof rtfDisplayHTML==='function'?rtfDisplayHTML(rw.description):escHtml(rw.description))+'</div>'+
                '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:11px">'+
                  '<span style="padding:2px 8px;border-radius:10px;background:'+(svr[rw.severity]||'#90a4ae')+'20;color:'+(svr[rw.severity]||'#90a4ae')+';font-weight:700">'+
                    (rw.severity||'standard').toUpperCase()+
                  '</span>'+
                  '<span style="padding:2px 8px;border-radius:10px;background:'+(rw.fault==='original_tech'?'#ffebee':'#f5f5f5')+';color:'+(rw.fault==='original_tech'?'#c62828':'#546e7a')+';font-weight:700">'+
                    (rw.fault==='original_tech'?'⚠ TECH FAULT':'External Cause')+
                  '</span>'+
                  (rw.assigned_to_name?'<span style="color:#90a4ae">Assigned: '+escHtml(rw.assigned_to_name)+'</span>':'')+
                '</div>'+
                (rw.status==='resolved' && (rw.resolution_note || rw.resolution_photo)
                  ? '<div style="margin-top:8px;padding:8px;background:#e8f5e9;border-radius:8px;font-size:12px;color:#2e7d32">✅ '+escHtml(rw.resolution_note||'Resolved')+wtPhotoRowHTML(rw.resolution_photo?[rw.resolution_photo]:[], 50)+'</div>'
                  : '')+
              '</div>'+
              (rw.status!=='resolved'
                ? '<button class="btn btn-success btn-sm" onclick="wtOpenResolveRework(\''+rw.id+'\')">Resolve</button>'
                : '<div style="font-size:11px;color:#2e7d32;font-weight:700;text-align:right">✓ Resolved<br><span style="font-weight:400;color:#90a4ae">'+escHtml(rw.resolved_by_name||'')+'</span></div>'
              )+
            '</div>'+
          '</div>';
        }).join('');
    }).join('');
}

var _wtReworkTarget = null;

function wtOpenReworkModal(itemId) {
  if (typeof hasPermission==='function' && !hasPermission('wt.rework')) { showToast('You do not have permission to log reworks','error'); return; }
  _wtReworkTarget = itemId || null;
  var d = wtProjData();
  // r671 (Story 10): the list was the whole company A–Z; this job's techs come first
  var _onJob = {}; wtWOTeamNames().forEach(function(n){ _onJob[n] = 1; });   // r695: this job's team = its work order's techs
  var _opt = function(m){ return '<option value="'+m.id+'">'+escHtml(m.name)+'</option>'; };
  var _team = (DB.team||[]).filter(function(m){ return m && m.name && m.active !== false; });
  var _job = _team.filter(function(m){ return _onJob[m.name]; }), _rest = _team.filter(function(m){ return !_onJob[m.name]; });
  var teamOptions = (_job.length ? '<optgroup label="On this job">'+_job.map(_opt).join('')+'</optgroup><optgroup label="Everyone else">'+_rest.map(_opt).join('')+'</optgroup>' : _rest.map(_opt).join(''));
  // r660: name the room — "Cat6 Outlet — Living Room" alone was the same line in every unit
  var _rmNo = {}; (d.rooms||[]).forEach(function(r){ _rmNo[r.id] = r.room_number || r.name || ''; });
  var itemOptions = !itemId ? (d.items||[]).map(function(i){ var rn=_rmNo[i.room_id]; return '<option value="'+i.id+'">'+escHtml((rn?rn+' · ':'')+(i.name||''))+'</option>'; }).join('') : '';

  var html = '<div class="modal-overlay open" id="wt-rework-modal" onclick="if(event.target===this)document.getElementById(\'wt-rework-modal\').remove()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>🔄 Log Rework</h3><button class="btn-icon" onclick="document.getElementById(\'wt-rework-modal\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        (!itemId?'<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">ITEM</label><select id="rw-item" class="form-control">'+itemOptions+'</select></div>':'')+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">DESCRIPTION *</label><textarea id="rw-desc" rows="3" class="form-control" placeholder="What needs to be reworked?"></textarea></div>'+
        '<div class="form-row cols2" style="margin-bottom:12px">'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">SEVERITY</label>'+
            '<select id="rw-sev" class="form-control"><option value="standard">Standard</option><option value="critical">Critical</option><option value="minor">Minor</option></select></div>'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">CATEGORY</label>'+
            '<select id="rw-cat" class="form-control">'+WT_REWORK_CATEGORIES.map(function(c){ return '<option value="'+c.id+'">'+c.label+'</option>'; }).join('')+'</select></div>'+
        '</div>'+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">FAULT</label>'+
          '<div style="display:flex;gap:8px">'+
            '<button id="rw-fault-orig" onclick="document.getElementById(\'rw-fault\').value=\'original_tech\';this.style.background=\'#ffebee\';this.style.border=\'2px solid #c62828\';this.style.color=\'#c62828\';document.getElementById(\'rw-fault-ext\').style.background=\'#fff\';document.getElementById(\'rw-fault-ext\').style.border=\'2px solid #e0e0e0\';document.getElementById(\'rw-fault-ext\').style.color=\'#546e7a\'" '+
              'style="flex:1;padding:10px;border:2px solid #e0e0e0;border-radius:8px;background:#fff;font-size:13px;font-weight:600;cursor:pointer">⚠ Tech Fault</button>'+
            '<button id="rw-fault-ext" onclick="document.getElementById(\'rw-fault\').value=\'external\';this.style.background=\'#f5f5f5\';this.style.border=\'2px solid #546e7a\';this.style.color=\'#0d1b2a\';document.getElementById(\'rw-fault-orig\').style.background=\'#fff\';document.getElementById(\'rw-fault-orig\').style.border=\'2px solid #e0e0e0\';document.getElementById(\'rw-fault-orig\').style.color=\'#546e7a\'" '+
              'style="flex:1;padding:10px;border:2px solid #e0e0e0;border-radius:8px;background:#fff;font-size:13px;font-weight:600;cursor:pointer">External Cause</button>'+
          '</div>'+
          '<input type="hidden" id="rw-fault" value="external">'+
        '</div>'+
        '<div style="margin-bottom:16px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">ASSIGN TO</label>'+
          '<select id="rw-assign" class="form-control"><option value="">— Unassigned —</option>'+teamOptions+'</select></div>'+
        '<button data-save-main class="btn btn-primary" style="width:100%" onclick="wtSaveRework()">Save Rework</button>'+
      '</div>'+
    '</div>'+
  '</div>';

  var existing = document.getElementById('wt-rework-modal');
  if (existing) existing.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

async function wtSaveRework() {
  if (typeof hasPermission==='function' && !hasPermission('wt.rework')) { showToast('You do not have permission to log reworks','error'); return; }
  var desc  = (document.getElementById('rw-desc')||{}).value||'';
  var itemId = _wtReworkTarget || (document.getElementById('rw-item')||{}).value||'';
  if (!desc.trim()) { showToast('Description is required', 'warning'); return; }
  if (!itemId)       { showToast('Select an item', 'warning'); return; }
  var sev    = (document.getElementById('rw-sev')||{}).value||'standard';
  var cat    = (document.getElementById('rw-cat')||{}).value||'internal_qc';
  var fault  = (document.getElementById('rw-fault')||{}).value||'external';
  var assign = document.getElementById('rw-assign')||{};
  var assignId   = assign.value||null;
  var assignName = assign.options && assignId ? assign.options[assign.selectedIndex].text : null;

  try {
    await wtCreateRework(itemId, null, desc, cat, fault);
    // r660: severity is always saved (it was saved only when someone was assigned), and the assignee's LOGIN comes from
    // their name on the server (the list's value is a team id, which is not a login id).
    if (WT.data[WT.proj.id]) {
      var rw = WT.data[WT.proj.id].reworks[0];
      if (rw) {
        var upd = { severity:sev, category:cat, fault:fault };
        if (assignId) { upd.assigned_to = null; upd.assigned_to_name = assignName; rw.assigned_to_name = assignName; }
        var ru = await _sb.from('wt_reworks').update(upd).eq('id',rw.id).select().single();
        if (ru && ru.error) throw ru.error;
        if (ru && ru.data) Object.assign(rw, ru.data);
      }
    }
    document.getElementById('wt-rework-modal').remove();
    wtRenderReworksView();
    showToast('🔄 Rework logged', 'success');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

function wtOpenResolveRework(rwId) {
  var html = '<div class="modal-overlay open" id="wt-resolve-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>✅ Resolve Rework</h3><button class="btn-icon" onclick="document.getElementById(\'wt-resolve-modal\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        '<p style="font-size:13px;color:#546e7a;margin-bottom:16px">Confirm the fix is complete. A photo and note are required to close this out.</p>'+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">RESOLUTION NOTE *</label>'+
          '<textarea id="resolve-note" rows="3" class="form-control" placeholder="Describe what was done to fix this..."></textarea></div>'+
        '<div style="margin-bottom:16px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">CONFIRMATION PHOTO (required)</label>'+
          '<div id="resolve-photo-preview" style="margin-bottom:8px"></div>'+
          '<label style="cursor:pointer;display:inline-block;padding:8px 14px;background:#f5f7fa;border:2px dashed #ccc;border-radius:8px;font-size:13px;color:#546e7a">'+
            '📸 Take / Add Photo <input type="file" accept="image/*" onchange="wtPreviewResolvePhoto(this)" style="display:none">'+
          '</label></div>'+
        '<button class="btn btn-success" style="width:100%" onclick="wtSubmitResolve(\''+rwId+'\')">✅ Mark Resolved</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var existing = document.getElementById('wt-resolve-modal'); if (existing) existing.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

var _wtResolvePhoto = null;

async function wtPreviewResolvePhoto(input) {
  if (!input.files || !input.files[0]) return;
  try { _wtResolvePhoto = await wtPrepPhoto(input.files[0]); } catch(e) { showToast('That photo could not be read','error'); return; }
  input.value = '';
  var prev = document.getElementById('resolve-photo-preview');
  if (prev) prev.innerHTML = wtPhotoTag(_wtResolvePhoto, 80);
}

async function wtSubmitResolve(rwId) {
  var note = (document.getElementById('resolve-note')||{}).value||'';
  if (!note.trim()) { showToast('Resolution note is required', 'warning'); return; }
  if (!_wtResolvePhoto) { showToast('Photo confirmation is required', 'warning'); return; }
  try {
    var _rwRes = await _sb.from('wt_reworks').update({
      status: 'resolved',
      resolved_by: wtCurrentUserId(), resolved_by_name: wtCurrentUserName(),
      resolved_at: new Date().toISOString(),
      resolution_photo: await wtStorePhoto(_wtResolvePhoto, WT.proj && WT.proj.id),   // r671: storage path, not base64
      resolution_note: note,
    }).eq('id', rwId).select('id');
    _wtMustChange(_rwRes, 'the rework sign-off');
    var d = WT.data[WT.proj.id];
    if (d) { var rw = d.reworks.find(function(r){ return r.id===rwId; }); if (rw) { rw.status='resolved'; rw.resolved_by_name = wtCurrentUserName(); rw.resolution_note = note; } }   // r671: the card showed no name until a reload
    document.getElementById('wt-resolve-modal').remove();
    _wtResolvePhoto = null;
    wtRenderReworksView();
    showToast('✅ Rework resolved and signed off', 'success');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

// ─── FLAGS VIEW ───────────────────────────────────────────────────────────────
// r671 (Story 10): flag and rework cards said only "Building 1" (or nothing) — one helper names the spot:
// Building · Floor · Unit, from the item if there is one, else the saved room / floor / building.
function wtLocationText(d, x) {
  d = d || {}; x = x || {};
  var item = x.item_id ? (d.items||[]).find(function(i){ return i.id===x.item_id; }) : null;
  var roomId = (item && item.room_id) || x.room_id || null;
  var room = roomId ? (d.rooms||[]).find(function(r){ return r.id===roomId; }) : null;
  var floorId = (room && room.floor_id) || (item && item.floor_id) || x.floor_id || null;
  var floor = floorId ? (d.floors||[]).find(function(f){ return f.id===floorId; }) : null;
  var bldgId = (floor && floor.building_id) || (item && item.building_id) || x.building_id || null;
  var bldg = bldgId ? (d.buildings||[]).find(function(b){ return b.id===bldgId; }) : null;
  var parts = [];
  if (bldg && bldg.name && (d.buildings||[]).length > 1) parts.push(bldg.name);
  if (floor && floor.name) parts.push(floor.name);
  if (room) parts.push((room.room_number ? 'Unit ' + room.room_number : (room.name || '')));
  if (!parts.length && bldg && bldg.name) parts.push(bldg.name);
  return parts.filter(Boolean).join(' · ');
}

function wtRenderFlagsView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'flags';
  wtMaybeRefresh(WT.view); wtSaveViewState();   // r671
  var d = wtProjData();
  var flags = d.flags || [];
  var open  = flags.filter(function(f){ return f.status!=='resolved'; });
  var done  = flags.filter(function(f){ return f.status==='resolved'; });

  el.innerHTML = wtNavBar()+
    '<div class="card" style="margin-bottom:12px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between">'+
        '<div class="card-title" style="margin:0">🚩 Site Flags & Issues</div>'+
        '<button class="btn btn-outline btn-sm" onclick="wtAddFlag(null,null)">+ Report Issue</button>'+
      '</div>'+
      '<div style="font-size:13px;color:#546e7a;margin-top:8px">'+
        open.length+' open · '+done.length+' resolved'+
      '</div>'+
    '</div>'+
    open.concat(done).map(function(flag){   // r671: open first
      var isOpen = flag.status !== 'resolved';
      return '<div class="card" style="margin-bottom:10px;border-left:3px solid '+(isOpen?'#c62828':'#2e7d32')+'">'+
        '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">'+
          '<div style="flex:1">'+
            '<div style="font-size:14px;font-weight:700;color:#0d1b2a">'+(flag.title?escHtml(flag.title):'Site Issue')+'</div>'+
            (wtLocationText(d, flag) ? '<div style="font-size:11px;font-weight:700;color:#1565c0;margin-top:2px">📍 '+escHtml(wtLocationText(d, flag))+'</div>' : '')+
            '<div style="font-size:12px;color:#546e7a;margin-top:2px">'+escHtml(flag.description)+'</div>'+
            '<div style="font-size:11px;color:#90a4ae;margin-top:6px">'+
              'By '+escHtml(flag.created_by_name||'')+' · '+
              new Date(flag.created_at).toLocaleDateString()+
            '</div>'+
            wtPhotoRowHTML(flag.photos, 50)+
            (!isOpen&&flag.resolution_note
              ? '<div style="margin-top:8px;padding:8px;background:#e8f5e9;border-radius:8px;font-size:12px;color:#2e7d32">'+
                  '✅ Resolved'+(flag.resolved_by_name?' by '+escHtml(flag.resolved_by_name):'')+': '+escHtml(flag.resolution_note)+
                  wtPhotoRowHTML(flag.resolution_photo ? [flag.resolution_photo] : [], 50)+
                '</div>'
              : '')+
          '</div>'+
          (isOpen ? '<button class="btn btn-success btn-sm" onclick="wtOpenResolveFlag(\''+flag.id+'\')">Resolve</button>' : '')+
        '</div>'+
      '</div>';
    }).join('')+
    (!flags.length ? '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">No flags reported yet.</div>' : '');
}

// r693: the issue window opened from a room/item didn't say where it was going — a tech couldn't see it said B-101.
function wtFlagWhereHTML(d, itemId, roomId) {
  var item = itemId ? (d.items||[]).find(function(i){ return i.id===itemId; }) : null;
  var room = (d.rooms||[]).find(function(r){ return r.id === (roomId || (item && item.room_id)); });
  if (!room) return '';
  var floor = (d.floors||[]).find(function(f){ return f.id===room.floor_id; });
  var bldg = (d.buildings||[]).find(function(b){ return b.id===(room.building_id || (floor && floor.building_id) || (item && item.building_id)); });
  var parts = [bldg && bldg.name, floor && floor.name, room.name || room.room_number, item && item.name].filter(Boolean).map(escHtml);
  return '<div class="wt-flag-where" style="margin-bottom:12px;padding:8px 10px;background:#f5f7fa;border:1px solid #e0e6ee;border-radius:8px;font-size:13px;color:#37474f">📍 <b>'+parts.join(' &rsaquo; ')+'</b></div>';
}
function wtAddFlag(itemId, roomId) {
  var d = wtProjData();
  var bldgOptions = (d.buildings||[]).map(function(b){ return '<option value="'+b.id+'">'+escHtml(b.name)+'</option>'; }).join('');

  var html = '<div class="modal-overlay open" id="wt-flag-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>🚩 Report Site Issue</h3><button class="btn-icon" onclick="document.getElementById(\'wt-flag-modal\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">TITLE (optional)</label>'+
          '<input id="flag-title" class="form-control" placeholder="Brief title for this issue..."></div>'+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">DESCRIPTION *</label>'+
          '<textarea id="flag-desc" rows="3" class="form-control" placeholder="Describe the issue — what, where, how bad..."></textarea></div>'+
        (!itemId&&!roomId ? '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">LOCATION (optional)</label>'+
          '<select id="flag-bldg" class="form-control" onchange="wtFlagLocChanged(\'bldg\')"><option value="">— Building —</option>'+bldgOptions+'</select>'+
          // r667 (Story 9): building only — a tech couldn't say which unit; floor + unit now (saved as floor_id / room_id)
          '<select id="flag-floor" class="form-control" style="margin-top:6px" onchange="wtFlagLocChanged(\'floor\')" disabled><option value="">— Floor —</option></select>'+
          '<select id="flag-room" class="form-control" style="margin-top:6px" disabled><option value="">— Unit / area —</option></select></div>' : wtFlagWhereHTML(d, itemId, roomId))+
        '<div style="margin-bottom:16px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">PHOTOS</label>'+
          '<div id="flag-photo-list" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"></div>'+
          '<label style="cursor:pointer;display:inline-block;padding:8px 14px;background:#f5f7fa;border:2px dashed #ccc;border-radius:8px;font-size:13px;color:#546e7a">'+
            '📸 Add Photo <input type="file" accept="image/*" multiple onchange="wtFlagAddPhotos(this)" style="display:none">'+
          '</label></div>'+
        '<button class="btn btn-primary" style="width:100%" onclick="wtSubmitFlag('+(itemId?'\''+itemId+'\'':'null')+','+(roomId?'\''+roomId+'\'':'null')+')">Submit Flag</button>'+   // r660: an empty item/room is null, not the word 'null'
      '</div>'+
    '</div>'+
  '</div>';

  var existing = document.getElementById('wt-flag-modal'); if (existing) existing.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  window._wtFlagPhotos = [];
}

function wtFlagLocChanged(level) {
  var d = wtProjData();
  var bId = (document.getElementById('flag-bldg')||{}).value || '';
  var fSel = document.getElementById('flag-floor'), rSel = document.getElementById('flag-room');
  if (!fSel || !rSel) return;
  if (level === 'bldg') {
    var floors = (d.floors||[]).filter(function(f){ return f.building_id === bId; });
    floors = _wtSortKeys(floors.map(function(f){ return f.id; }), d.floors, 'floor_number').map(function(id){ return floors.find(function(f){ return f.id===id; }); });
    fSel.innerHTML = '<option value="">— Floor —</option>' + floors.map(function(f){ return '<option value="'+f.id+'">'+escHtml(f.name||'')+'</option>'; }).join('');
    fSel.disabled = !bId || !floors.length;
  }
  var fId = fSel.value || '';
  var rooms = (d.rooms||[]).filter(function(r){ return fId && r.floor_id === fId; });
  rooms = _wtSortKeys(rooms.map(function(r){ return r.id; }), d.rooms, 'room_number').map(function(id){ return rooms.find(function(r){ return r.id===id; }); });
  rSel.innerHTML = '<option value="">— Unit / area —</option>' + rooms.map(function(r){ return '<option value="'+r.id+'">'+escHtml(r.room_number || r.name || '')+'</option>'; }).join('');
  rSel.disabled = !rooms.length;
}
async function wtFlagAddPhotos(input) {
  if (!input.files) return;
  var files = Array.from(input.files); input.value = '';
  window._wtFlagPhotos = window._wtFlagPhotos || [];
  for (var i = 0; i < files.length; i++) {
    try { window._wtFlagPhotos.push(await wtPrepPhoto(files[i])); } catch(e) { showToast('That photo could not be read','error'); }
  }
  wtRenderFlagPhotoList();
}
// r671 (Story 10): the new-flag photos had no way to take one back — ✕ like the check-off window
function wtRenderFlagPhotoList() {
  var list = document.getElementById('flag-photo-list'); if (!list) return;
  list.innerHTML = (window._wtFlagPhotos||[]).map(function(p, i){
    return '<div style="position:relative">'+wtPhotoTag(p, 56)+
      '<button aria-label="Remove photo" onclick="window._wtFlagPhotos.splice('+i+',1);wtRenderFlagPhotoList()" '+
      'style="position:absolute;top:-6px;right:-6px;background:#c62828;color:#fff;border:none;border-radius:50%;width:20px;height:20px;font-size:11px;cursor:pointer">✕</button></div>';
  }).join('');
}

async function wtSubmitFlag(itemId, roomId) {
  // r660: before r660 the button passed the TEXT 'null', which the database refused as an id — no flag could be saved
  function _id(x){ return (x && x!=='null' && x!=='undefined') ? x : null; }
  itemId = _id(itemId); roomId = _id(roomId);
  var desc  = (document.getElementById('flag-desc')||{}).value||'';
  var title = (document.getElementById('flag-title')||{}).value||'';
  var bldgId = (document.getElementById('flag-bldg')||{}).value||null;
  var floorId = (document.getElementById('flag-floor')||{}).value||null;
  if (!roomId) roomId = (document.getElementById('flag-room')||{}).value||null;
  if (!desc.trim()) { showToast('Description is required', 'warning'); return; }

  var flag = {
    project_id:   WT.proj.id,
    item_id:      itemId||null,
    room_id:      roomId||null,
    building_id:  bldgId||null,
    floor_id:     floorId||null,
    is_freeform:  !itemId&&!roomId,
    title:        title||null,
    description:  desc,
    photos:       window._wtFlagPhotos||[],
    status: 'open',
    created_by:      wtCurrentUserId(),
    created_by_name: wtCurrentUserName(),
  };

  try {
    var _sv = await wtSaveFlag(flag);
    document.getElementById('wt-flag-modal').remove();
    window._wtFlagPhotos = [];
    if (WT.view==='flags') wtRenderFlagsView();
    if (_sv && _sv.__queued && WT.online) showToast(WT_NO_SIGNAL_MSG, 'warning', 8000);   // r689
    else showToast('🚩 Issue reported', 'success');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

function wtOpenResolveFlag(flagId) {
  if (typeof hasPermission==='function' && !hasPermission('wt.flags')) { showToast('You do not have permission to resolve flags','error'); return; }
  var html = '<div class="modal-overlay open" id="wt-resolve-flag-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>✅ Resolve Flag</h3><button class="btn-icon" onclick="document.getElementById(\'wt-resolve-flag-modal\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">RESOLUTION NOTE *</label>'+
          '<textarea id="rfl-note" rows="3" class="form-control" placeholder="What was done to resolve this?"></textarea></div>'+
        '<div style="margin-bottom:16px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">CONFIRMATION PHOTO *</label>'+
          '<div id="rfl-photo-prev" style="margin-bottom:8px"></div>'+
          '<label style="cursor:pointer;display:inline-block;padding:8px 14px;background:#f5f7fa;border:2px dashed #ccc;border-radius:8px;font-size:13px;color:#546e7a">'+
            '📸 Photo <input type="file" accept="image/*" onchange="wtPickResolveFlagPhoto(this)" style="display:none">'+   // r671: was an inline FileReader whose quotes broke the attribute — no flag could ever be resolved (Story 10)
          '</label></div>'+
        '<button class="btn btn-success" style="width:100%" onclick="wtSubmitFlagResolve(\''+flagId+'\')">✅ Mark Resolved</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var existing = document.getElementById('wt-resolve-flag-modal'); if (existing) existing.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  window._rflPhoto = null;
}

async function wtPickResolveFlagPhoto(input) {
  if (!input.files || !input.files[0]) return;
  try { window._rflPhoto = await wtPrepPhoto(input.files[0]); } catch(e) { showToast('That photo could not be read','error'); return; }
  input.value = '';
  var p = document.getElementById('rfl-photo-prev');
  if (p) p.innerHTML = '<div style="position:relative;display:inline-block">'+wtPhotoTag(window._rflPhoto, 80)+
    '<button aria-label="Remove photo" onclick="window._rflPhoto=null;document.getElementById(\'rfl-photo-prev\').innerHTML=\'\'" '+
    'style="position:absolute;top:-6px;right:-6px;background:#c62828;color:#fff;border:none;border-radius:50%;width:20px;height:20px;font-size:11px;cursor:pointer">✕</button></div>';
}

async function wtSubmitFlagResolve(flagId) {
  if (typeof hasPermission==='function' && !hasPermission('wt.flags')) { showToast('You do not have permission to resolve flags','error'); return; }
  var note = (document.getElementById('rfl-note')||{}).value||'';
  if (!note.trim()) { showToast('Note is required', 'warning'); return; }
  if (!window._rflPhoto) { showToast('Photo is required', 'warning'); return; }
  try {
    _wtMustChange(await _sb.from('wt_flags').update({
      status: 'resolved',
      resolved_by: wtCurrentUserId(), resolved_by_name: wtCurrentUserName(),
      resolved_at: new Date().toISOString(),
      resolution_photo: await wtStorePhoto(window._rflPhoto, WT.proj && WT.proj.id),   // r671: storage path, not base64
      resolution_note: note,
    }).eq('id', flagId).select('id'), 'the flag resolution');
    var d = WT.data[WT.proj.id];
    if (d) { var fl = d.flags.find(function(f){ return f.id===flagId; }); if (fl) { fl.status='resolved'; fl.resolved_by_name = wtCurrentUserName(); fl.resolution_note = note; } }
    document.getElementById('wt-resolve-flag-modal').remove();
    wtRenderFlagsView();
    showToast('✅ Flag resolved', 'success');
  } catch(e) {
    showToast('Error: '+e.message, 'error');
  }
}

// ─── REPORTS VIEW ─────────────────────────────────────────────────────────────
function wtRenderReportsView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'reports';
  el.innerHTML = wtNavBar()+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">'+
      // r664: the progress report (customer + team, Look A / B) comes first and opens by default
      ['progress','weekly','leaderboard','rework_stats'].map(function(r){
        return '<button onclick="wtShowReport(\''+r+'\')" style="padding:8px 16px;font-size:13px;font-weight:600;border:2px solid #e0e0e0;border-radius:8px;background:#fff;color:#546e7a;cursor:pointer">'+
          {progress:'📄 Progress report', weekly:'📅 Tech Weekly', leaderboard:'🏆 Leaderboard', rework_stats:'🔄 Rework Stats'}[r]+
        '</button>';
      }).join('')+
    '</div>'+
    '<div id="wt-report-content"></div>';
  wtShowReport('progress');
}

function wtShowReport(type) {
  var el = document.getElementById('wt-report-content'); if (!el) return;
  if (type === 'progress') { if (typeof wtRenderProgressReport === 'function') wtRenderProgressReport(); return; }   // r664 (js/wtreport.js)
  var d = wtProjData();

  if (type === 'leaderboard') {
    if (typeof hasPermission==='function' && !hasPermission('wt.leaderboard')) {
      el.innerHTML = '<div class="card" style="text-align:center;padding:24px;color:#90a4ae">'+
        '<div style="font-size:32px;margin-bottom:8px">🔒</div>'+
        '<div style="font-weight:700">You do not have permission to view the leaderboard.</div></div>';
      return;
    }
    // r671 (Story 10): scores were keyed by NAME for check-offs but by login id for reworks, so one tech showed twice
    // (once as "7f72539c-…" with −3). Now everything is keyed by login id and named once by wtPersonName.
    var techScore = {};
    var _sc = function(uid, name){ var k = uid || ('name:'+(name||'Unknown')); if (!techScore[k]) techScore[k] = { confirmed:0, reworks:0, name: wtPersonName(uid, name) }; return techScore[k]; };
    (d.checkoffs||[]).filter(function(c){ return c.status==='confirmed'; }).forEach(function(c){
      (Array.isArray(c.checked_by)?c.checked_by:[]).forEach(function(t){ if (t) _sc(t.user_id, t.user_name).confirmed++; });
    });
    (d.reworks||[]).filter(function(r){ return r.fault==='original_tech'; }).forEach(function(rw){
      (rw.original_tech_ids||[]).forEach(function(uid){ _sc(uid, null).reworks++; });
    });
    var sorted = Object.values(techScore).sort(function(a,b){ return (b.confirmed-b.reworks*3)-(a.confirmed-a.reworks*3); });
    el.innerHTML = '<div class="card">'+
      '<div class="card-title" style="margin-bottom:16px">🏆 Tech Leaderboard</div>'+
      '<table style="width:100%;border-collapse:collapse">'+
        '<thead><tr>'+
          ['Rank','Tech','Confirmed','Reworks (fault)','Net Score'].map(function(h){ return '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e0e0e0;font-size:12px;font-weight:700;color:#546e7a">'+h+'</th>'; }).join('')+
        '</tr></thead>'+
        '<tbody>'+sorted.map(function(t,i){
          var score = t.confirmed - t.reworks*3;
          var medal = i===0?'🥇':i===1?'🥈':i===2?'🥉':'#'+(i+1);
          return '<tr>'+
            '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-size:14px">'+medal+'</td>'+
            '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-weight:700">'+escHtml(t.name)+'</td>'+
            '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;color:#2e7d32;font-weight:700">'+t.confirmed+'</td>'+
            '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;color:'+(t.reworks?'#c62828':'#90a4ae')+';font-weight:700">'+t.reworks+'</td>'+
            '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-size:16px;font-weight:900;color:'+(score>0?'#1565c0':score<0?'#c62828':'#90a4ae')+'">'+score+'</td>'+
          '</tr>';
        }).join('')+'</tbody></table></div>';

  } else if (type === 'rework_stats') {
    var byTech = {};
    (d.reworks||[]).filter(function(r){ return r.fault==='original_tech'; }).forEach(function(rw){
      (rw.original_tech_ids||[]).forEach(function(uid){
        var n = wtPersonName(uid, null);   // r671: a name, never a raw login id
        if (!byTech[n]) byTech[n]={open:0,resolved:0,total:0,critical:0};
        byTech[n].total++;
        if (rw.status==='resolved') byTech[n].resolved++; else byTech[n].open++;
        if (rw.severity==='critical') byTech[n].critical++;
      });
    });
    var sortedT = Object.keys(byTech).sort(function(a,b){ return byTech[b].total-byTech[a].total; });
    el.innerHTML = '<div class="card">'+
      '<div class="card-title" style="margin-bottom:16px">🔄 Reworks by Tech (fault = original tech)</div>'+
      (sortedT.length
        ? '<table style="width:100%;border-collapse:collapse">'+
          '<thead><tr>'+['Tech','Total','Open','Resolved','Critical'].map(function(h){ return '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e0e0e0;font-size:12px;font-weight:700;color:#546e7a">'+h+'</th>'; }).join('')+'</tr></thead>'+
          '<tbody>'+sortedT.map(function(n){
            var t=byTech[n];
            return '<tr>'+
              '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-weight:700">'+escHtml(n)+'</td>'+
              '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;font-size:16px;font-weight:800;color:#c62828">'+t.total+'</td>'+
              '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;color:#e65100;font-weight:700">'+t.open+'</td>'+
              '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;color:#2e7d32;font-weight:700">'+t.resolved+'</td>'+
              '<td style="padding:10px 12px;border-bottom:1px solid #f0f0f0;color:#c62828;font-weight:700">'+t.critical+'</td>'+
            '</tr>';
          }).join('')+'</tbody></table>'
        : '<div style="text-align:center;padding:40px;color:#90a4ae">No reworks logged yet.</div>'
      )+'</div>';

  } else {
    wtRenderTechWeekly(el, d);   // r671 (Story 10): was a placeholder with no report
  }
}

// r671: one name for a person everywhere in Work Tracking — from what the data already says about that login
// (check-off names, assignments, reworks), then the team list; a raw id is never shown.
function wtPersonName(uid, fallback) {
  if (!uid) return fallback || 'Unknown';
  var d = wtProjData(), n = null;
  (d.checkoffs||[]).some(function(c){
    return (Array.isArray(c.checked_by)?c.checked_by:[]).some(function(t){ if (t && t.user_id===uid && t.user_name) { n = t.user_name; return true; } return false; }) ||
      (c.confirmed_by===uid && c.confirmed_by_name && (n = c.confirmed_by_name)) || (c.rejected_by===uid && c.rejected_by_name && (n = c.rejected_by_name));
  });
  if (!n) (d.assignments||[]).some(function(a){ if (a.assigned_to===uid && a.assigned_to_name) { n = a.assigned_to_name; return true; } return false; });
  if (!n) (d.reworks||[]).some(function(r){ if (r.assigned_to===uid && r.assigned_to_name) { n = r.assigned_to_name; return true; } if (r.resolved_by===uid && r.resolved_by_name) { n = r.resolved_by_name; return true; } return false; });
  if (!n) { var m = (DB.team||[]).find(function(t){ return t.id===uid || t.user_id===uid || t.auth_user_id===uid || t.profile_id===uid; }); if (m) n = m.name; }
  if (!n && typeof _currentUser !== 'undefined' && _currentUser && _currentUser.id === uid) n = (typeof wtCurrentUserName==='function' ? wtCurrentUserName() : null);
  return n || fallback || 'Former team member';
}

// r671: Tech Weekly — this week (Mon–Sun, the phone's own calendar) per person. Hours only with wt.viewall.
function _wtWeekStart(offset) {
  var now = new Date(); var day = (now.getDay() + 6) % 7;   // Monday = 0
  var s = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day + 7 * (offset||0));
  return s;
}
function wtWeeklyRows(d, start, end) {
  var rows = {};
  var row = function(uid, name){ var k = uid || ('name:'+(name||'')); if (!rows[k]) rows[k] = { uid:uid, name: wtPersonName(uid, name), checked:0, confirmedMine:0, confirmedOthers:0, sentBack:0, reworks:0, hours:null }; return rows[k]; };
  var inWk = function(ts){ if (!ts) return false; var t = new Date(ts).getTime(); return t >= start.getTime() && t < end.getTime(); };
  (d.checkoffs||[]).forEach(function(c){
    var who = Array.isArray(c.checked_by) ? c.checked_by.filter(Boolean) : [];
    who.forEach(function(t){
      if (inWk(t.checked_at || c.checked_at)) row(t.user_id, t.user_name).checked++;
      if (c.status==='confirmed' && inWk(c.confirmed_at)) row(t.user_id, t.user_name).confirmedMine++;
      if (c.rejected_at && inWk(c.rejected_at)) row(t.user_id, t.user_name).sentBack++;
    });
    if (c.status==='confirmed' && c.confirmed_by && inWk(c.confirmed_at)) row(c.confirmed_by, c.confirmed_by_name).confirmedOthers++;
  });
  (d.reworks||[]).filter(function(r){ return r.fault==='original_tech' && inWk(r.created_at); }).forEach(function(r){
    (r.original_tech_ids||[]).forEach(function(uid){ row(uid, null).reworks++; });
  });
  return Object.keys(rows).map(function(k){ return rows[k]; }).sort(function(a,b){ return (b.checked+b.confirmedOthers)-(a.checked+a.confirmedOthers) || a.name.localeCompare(b.name); });
}
async function wtRenderTechWeekly(el, d, offset) {
  if (offset == null) offset = WT.weekOffset || 0;
  WT.weekOffset = offset;
  var start = _wtWeekStart(offset), end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  var rows = wtWeeklyRows(d, start, end);
  var canHours = typeof hasPermission!=='function' || hasPermission('wt.viewall');
  var fmt = function(x){ return x.toLocaleDateString([], { month:'short', day:'numeric' }); };
  var draw = function(){
    var th = function(h){ return '<th style="text-align:left;padding:8px 10px;border-bottom:2px solid #e0e0e0;font-size:12px;font-weight:700;color:#546e7a">'+h+'</th>'; };
    var td = function(v, c){ return '<td style="padding:9px 10px;border-bottom:1px solid #f0f0f0;font-weight:700;color:'+(c||'#37474f')+'">'+v+'</td>'; };
    el.innerHTML = '<div class="card">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">'+
        '<div class="card-title" style="margin:0">📅 Tech Weekly · '+escHtml(fmt(start))+' – '+escHtml(fmt(new Date(end.getTime()-86400000)))+'</div>'+
        '<div style="display:flex;gap:6px">'+
          '<button class="btn btn-outline btn-sm" onclick="wtRenderTechWeekly(document.getElementById(\'wt-report-content\'), wtProjData(), '+(offset-1)+')">‹ Last week</button>'+
          (offset < 0 ? '<button class="btn btn-outline btn-sm" onclick="wtRenderTechWeekly(document.getElementById(\'wt-report-content\'), wtProjData(), '+(offset+1)+')">Next week ›</button>' : '')+
        '</div></div>'+
      (rows.length
        ? '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>'+
            th('Person')+th('Checked off')+th('Confirmed (their work)')+th('Confirmed for others')+th('Sent back')+th('Reworks (our fault)')+(canHours?th('Hours'):'')+
          '</tr></thead><tbody>'+rows.map(function(r){
            return '<tr>'+td(escHtml(r.name), '#0d1b2a')+td(r.checked)+td(r.confirmedMine, '#2e7d32')+td(r.confirmedOthers, '#1565c0')+
              td(r.sentBack, r.sentBack?'#c62828':'#90a4ae')+td(r.reworks, r.reworks?'#c62828':'#90a4ae')+(canHours?td(r.hours==null?'—':r.hours):'')+'</tr>';
          }).join('')+'</tbody></table></div>'
        : '<div style="text-align:center;padding:32px;color:#90a4ae">No work recorded this week.</div>')+
      '<div style="font-size:11px;color:#90a4ae;margin-top:8px">Counts come from check-offs on this project. Hours are clock time on its work order (team only).</div>'+
    '</div>';
  };
  draw();
  // hours: clock time on the linked work order, this week, per login (team only — the server returns hours only with wt.viewall)
  var p = WT.proj;
  if (canHours && p && p.work_order_id && typeof _sb !== 'undefined' && _sb) {
    try {
      var iso = function(x){ return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0'); };
      var r = await _sb.from('time_entries').select('user_id,tech_name,total_mins,total_hours,entry_date,deleted')
        .eq('wo_id', p.work_order_id).gte('entry_date', iso(start)).lt('entry_date', iso(end));
      if (r && !r.error && r.data) {
        var byU = {};
        r.data.filter(function(t){ return !t.deleted; }).forEach(function(t){ var k = t.user_id || ('name:'+t.tech_name); byU[k] = (byU[k]||0) + (t.total_mins != null ? t.total_mins/60 : (t.total_hours||0)); });
        Object.keys(byU).forEach(function(k){
          var hit = rows.find(function(x){ return x.uid === k; });
          if (!hit) { hit = { uid:k, name: wtPersonName(k.indexOf('name:')===0?null:k, k.indexOf('name:')===0?k.slice(5):null), checked:0, confirmedMine:0, confirmedOthers:0, sentBack:0, reworks:0, hours:null }; rows.push(hit); }
          hit.hours = Math.round(byU[k]*10)/10;
        });
        if (WT.view === 'reports' && document.body.contains(el)) draw();
      }
    } catch(e) { console.warn('wt weekly hours', e); }
  }
}

// ─── QUICK ADD HELPERS ────────────────────────────────────────────────────────

// ============================================================
// ADD BUILDING WIZARD — runs inside an existing project
// 4 steps: Basics → Floors & Rooms → Systems → Review & Create
// ============================================================

var _wtABW = {
  step: 1,
  bldg: { name:'', type:'residential', floors:[] },
  systems: [],
  s2floor: 0,
};

function wtOpenAddBuildingWizard() {
  var d = wtProjData();
  var nextNum = (d.buildings||[]).length + 1;
  _wtABW = {
    step: 1,
    bldg: { name:'Building '+nextNum, type:'residential', floors:[] },
    systems: (WT.proj && WT.proj.systems) ? WT.proj.systems.slice() : [],
    s2floor: 0,
  };
  wtShowABW();
}

function wtShowABW() {
  var e=document.getElementById('wt-abw-modal'); if(e) e.remove();
  var labels=['Basics','Floors & Rooms','Systems','Review'];
  var content=[wtAbwStep1,wtAbwStep2,wtAbwStep3,wtAbwStep4][_wtABW.step-1]();
  var html='<div class="modal-overlay open" id="wt-abw-modal">'+
    '<div class="modal-box" style="max-width:860px;max-height:94vh;display:flex;flex-direction:column">'+
      '<div class="modal-head" style="flex-shrink:0">'+
        '<div>'+
          '<h3 style="margin:0">🏗 Add Building</h3>'+
          '<div style="font-size:11px;color:#90a4ae;margin-top:2px">'+escHtml(WT.proj?WT.proj.name:'')+' &mdash; Step '+_wtABW.step+' of 4</div>'+
        '</div>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-abw-modal\').remove()">&#x2715;</button>'+
      '</div>'+
      '<div style="display:flex;gap:0;padding:0 22px;border-bottom:1px solid #f0f0f0;flex-shrink:0">'+
        labels.map(function(l,i){
          var a=i+1===_wtABW.step,d=i+1<_wtABW.step;
          return '<div style="flex:1;text-align:center;padding:8px 4px;font-size:11px;font-weight:'+(a?800:600)+';'+
            'color:'+(a?'#1565c0':d?'#2e7d32':'#90a4ae')+';border-bottom:3px solid '+(a?'#1565c0':d?'#2e7d32':'transparent')+';margin-bottom:-1px">'+
            (d?'&#x2713; ':'')+l+'</div>';
        }).join('')+
      '</div>'+
      '<div class="modal-body" style="overflow-y:auto;flex:1;padding:20px 22px">'+content+'</div>'+
    '</div></div>';
  document.body.insertAdjacentHTML('beforeend',html);
}

function wtAbwRefreshStep2() {
  var e=document.getElementById('wt-abw-modal'); if(e) e.remove();
  wtShowABW();
}

// ─── STEP 1: BASICS ──────────────────────────────────────────────────────────
function wtAbwStep1() {
  var types=wtGetBuildingTypes();
  return '<h4 style="margin:0 0 6px;font-size:16px;font-weight:800">Building Details</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 20px">Name this building exactly as it appears on the plans.</p>'+
    '<div style="margin-bottom:16px"><label class="wiz-label">BUILDING NAME *</label>'+
      '<input id="abw-name" class="form-control" value="'+escHtml(_wtABW.bldg.name)+'" placeholder="e.g. Building 3, Parking Garage, Clubhouse"></div>'+
    '<div style="margin-bottom:24px"><label class="wiz-label">BUILDING TYPE</label>'+
      '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px">'+
        types.map(function(t){
          var sel=_wtABW.bldg.type===t.id;
          return '<div onclick="document.querySelectorAll(\'[data-abwt]\').forEach(function(e){e.style.border=\'1px solid #e0e0e0\';e.style.background=\'#fff\'});this.style.border=\'2px solid #1565c0\';this.style.background=\'#e3f2fd\';_wtABW.bldg.type=\''+t.id+'\'" data-abwt="'+t.id+'" '+
            'style="padding:10px 14px;border:'+(sel?'2px solid #1565c0':'1px solid #e0e0e0')+';border-radius:8px;cursor:pointer;background:'+(sel?'#e3f2fd':'#fff')+';font-size:13px;font-weight:600;color:#0d1b2a">'+
            escHtml(t.label)+'</div>';
        }).join('')+
      '</div></div>'+
    '<div style="display:flex;justify-content:flex-end">'+
      '<button class="btn btn-primary" onclick="wtAbwNext(1)">Next &#x2192; Floors &amp; Rooms</button></div>';
}

// ─── STEP 2: FLOORS & ROOM ROSTER ────────────────────────────────────────────
function wtAbwStep2() {
  var bldg=_wtABW.bldg;
  if (!bldg.floors||!bldg.floors.length) {
    bldg.floors=[{id:'f_'+Date.now(),name:'Floor 1',floorNum:1,rooms:[]}];
  }
  _wtABW.s2floor=Math.max(0,Math.min(_wtABW.s2floor,bldg.floors.length-1));
  var fl=bldg.floors[_wtABW.s2floor];

  return '<h4 style="margin:0 0 4px;font-size:16px;font-weight:800">Floors &amp; Room Setup</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 14px">Build the room roster for each floor, then assign unit types.</p>'+
    // Floor tabs
    '<div style="display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap;align-items:center">'+
      bldg.floors.map(function(f,i){
        var a=i===_wtABW.s2floor;
        var done=f.rooms.length>0&&f.rooms.every(function(r){ return r.unitType; });
        return '<button onclick="_wtABW.s2floor='+i+';wtAbwRefreshStep2()" '+
          'style="padding:5px 14px;font-size:12px;font-weight:700;border:2px solid '+(a?'#1565c0':done?'#2e7d32':'#e0e0e0')+';border-radius:20px;background:'+(a?'#1565c0':done?'#e8f5e9':'#fff')+';color:'+(a?'#fff':done?'#2e7d32':'#546e7a')+';cursor:pointer">'+
          escHtml(f.name)+' <span style="font-size:10px;opacity:.8">('+f.rooms.length+')</span>'+
          (done?' &#x2713;':'')+
        '</button>';
      }).join('')+
      '<button onclick="wtAbwAddFloor()" style="padding:5px 12px;font-size:12px;border:2px dashed #ccc;border-radius:20px;background:#fff;color:#546e7a;cursor:pointer">+ Floor</button>'+
      (bldg.floors.length>1?'<button onclick="wtAbwDeleteFloor()" style="padding:5px 8px;font-size:11px;border:1px solid #ffcdd2;border-radius:20px;background:#fff;color:#c62828;cursor:pointer" title="Delete floor">&#x1F5D1;</button>':'')+
    '</div>'+
    // Floor + building name inline edit
    '<div style="display:flex;align-items:center;gap:16px;margin-bottom:14px;flex-wrap:wrap">'+
      '<div style="display:flex;align-items:center;gap:6px">'+
        '<span style="font-size:11px;color:#90a4ae;font-weight:700">BUILDING:</span>'+
        '<input id="abw-bname" value="'+escHtml(bldg.name)+'" oninput="_wtABW.bldg.name=this.value" '+
          'style="font-size:14px;font-weight:700;border:none;border-bottom:2px solid #1565c0;padding:3px 0;background:transparent;color:#0d1b2a;width:180px">'+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:6px">'+
        '<span style="font-size:11px;color:#90a4ae;font-weight:700">FLOOR:</span>'+
        '<input id="abw-fname" value="'+escHtml(fl.name)+'" oninput="_wtABW.bldg.floors[_wtABW.s2floor].name=this.value" '+
          'style="font-size:14px;font-weight:700;border:none;border-bottom:2px solid #e0e0e0;padding:3px 0;background:transparent;color:#0d1b2a;width:120px">'+
      '</div>'+
    '</div>'+
    // Generate bar
    '<div id="abw-gen-bar">'+wtAbwGenBarHtml(fl)+'</div>'+
    '<div style="height:12px"></div>'+
    // Roster
    '<div id="abw-roster-wrap">'+wtAbwRosterHtml()+'</div>'+
    // Footer
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;margin-bottom:20px;flex-wrap:wrap;gap:8px">'+
      '<button onclick="wtAbwAddRoom()" style="padding:8px 16px;font-size:13px;color:#2e7d32;background:#e8f5e9;border:2px dashed #a5d6a7;border-radius:8px;cursor:pointer;font-weight:700">+ Add Room</button>'+
      '<div style="display:flex;gap:8px">'+
        '<button onclick="wtAbwSetAllModal()" style="padding:8px 14px;font-size:12px;border:1px solid #1565c0;border-radius:8px;background:#e3f2fd;color:#1565c0;cursor:pointer;font-weight:600">Set All &#x2192;</button>'+
        '<button onclick="wtAbwCopyFloorModal()" style="padding:8px 14px;font-size:12px;border:1px solid #e0e0e0;border-radius:8px;background:#fff;cursor:pointer">&#x1F4CB; Copy Floor</button>'+
      '</div>'+
    '</div>'+
    '<div id="abw-bldg-progress">'+wtAbwBldgProgress()+'</div>'+   // r671: redrawn with the roster
    '<div style="display:flex;justify-content:space-between;margin-top:8px">'+
      '<button class="btn btn-outline" onclick="_wtABW.step=1;wtShowABW()">&#x2190; Back</button>'+
      '<button class="btn btn-primary" onclick="wtAbwNext(2)">Next &#x2192; Systems</button></div>';
}

// ─── ABW ROSTER HELPERS ───────────────────────────────────────────────────────
function wtAbwRosterHtml() {
  setTimeout(function(){ var _pg=document.getElementById('abw-bldg-progress'); if(_pg) _pg.innerHTML=wtAbwBldgProgress(); }, 0);   // r671: "N/M typed" follows Set All / Copy Floor
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];
  if (!fl||!fl.rooms.length) return '<div style="padding:30px;text-align:center;color:#90a4ae;border:1px solid #e0e0e0;border-radius:10px">No rooms yet — use Quick Generate above or add rooms one by one.</div>';

  var typeHdrs=WT_UNIT_DEF.map(function(t){
    return '<th style="text-align:center;padding:6px 4px;font-size:10px;font-weight:700;color:'+t.color+';min-width:38px">'+t.short+'</th>';
  }).join('');

  var rows=fl.rooms.map(function(r,ri){
    var typeCells=WT_UNIT_DEF.map(function(t){
      var sel=r.unitType===t.id;
      return '<td style="text-align:center;padding:4px 2px">'+
        '<button onclick="wtAbwSetType('+ri+',\''+t.id+'\')" title="'+t.id+'" '+
          'style="width:34px;height:28px;border:2px solid '+(sel?t.color:'#e0e0e0')+';border-radius:6px;background:'+(sel?t.color:'#fff')+';color:'+(sel?'#fff':t.color)+';font-size:10px;font-weight:800;cursor:pointer">'+
          t.short+'</button></td>';
    }).join('');
    return '<tr style="background:'+(r.unitType?'#fff':'#fffde7')+'" id="abw-row-'+ri+'">'+
      '<td style="padding:6px 8px;font-size:11px;color:#90a4ae;text-align:right;width:30px">'+(ri+1)+'</td>'+
      '<td style="padding:4px 6px;width:100px">'+
        '<input value="'+escHtml(r.number)+'" oninput="_wtABW.bldg.floors[_wtABW.s2floor].rooms['+ri+'].number=this.value" '+
          'style="width:100%;padding:5px 7px;border:1px solid '+(r.number?'#e0e0e0':'#f57c00')+';border-radius:6px;font-size:13px;font-weight:700;color:#0d1b2a;box-sizing:border-box">'+
      '</td>'+
      typeCells+
      '<td style="padding:4px 6px;width:32px">'+
        '<button onclick="wtAbwDeleteRoom('+ri+')" style="width:28px;height:28px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer;font-size:12px">&#x2715;</button>'+
      '</td>'+
    '</tr>';
  }).join('');

  return '<div style="overflow-x:auto;border:1px solid #e0e0e0;border-radius:10px">'+
    '<table style="width:100%;border-collapse:collapse;min-width:500px">'+
      '<thead><tr style="background:#f5f7fa">'+
        '<th style="width:30px"></th>'+
        '<th style="text-align:left;padding:8px 6px;font-size:11px;font-weight:700;color:#546e7a;width:100px">ROOM #</th>'+
        typeHdrs+'<th style="width:32px"></th>'+
      '</tr></thead>'+
      '<tbody>'+rows+'</tbody>'+
    '</table></div>';
}

function wtAbwGenBarHtml(fl) {
  var hasRooms=fl&&fl.rooms&&fl.rooms.length>0;
  var firstVal=hasRooms?fl.rooms[0].number:'101';
  var lastVal=hasRooms?fl.rooms[fl.rooms.length-1].number:'125';
  return '<div style="background:#f5f7fa;border-radius:10px;padding:14px 16px">'+
    '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px">&#x26A1; Generate Room Numbers</div>'+
    '<div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:8px">'+
      '<div><label style="font-size:11px;color:#546e7a;font-weight:700;display:block;margin-bottom:4px">FIRST ROOM</label>'+
        '<input id="abw-first" value="'+escHtml(firstVal)+'" oninput="wtAbwUpdatePreview()" placeholder="e.g. 1001" '+
          'style="width:90px;padding:8px 10px;border:2px solid #1565c0;border-radius:8px;font-size:16px;font-weight:700;text-align:center;color:#0d1b2a"></div>'+
      '<div style="font-size:22px;color:#90a4ae;padding-bottom:4px">&#x2192;</div>'+
      '<div><label style="font-size:11px;color:#546e7a;font-weight:700;display:block;margin-bottom:4px">LAST ROOM</label>'+
        '<input id="abw-last" value="'+escHtml(lastVal)+'" oninput="wtAbwUpdatePreview()" placeholder="e.g. 1025" '+
          'style="width:90px;padding:8px 10px;border:2px solid #1565c0;border-radius:8px;font-size:16px;font-weight:700;text-align:center;color:#0d1b2a"></div>'+
      '<div><label style="font-size:11px;color:#546e7a;font-weight:700;display:block;margin-bottom:4px">SUFFIX <span style="font-weight:400">(opt)</span></label>'+
        '<input id="abw-sfx" oninput="wtAbwUpdatePreview()" placeholder="e.g. A" '+
          'style="width:65px;padding:8px 10px;border:1px solid #e0e0e0;border-radius:8px;font-size:14px;text-align:center"></div>'+
      '<button onclick="wtAbwGenRooms()" class="btn btn-primary" style="flex-shrink:0;height:38px">'+
        (hasRooms?'&#x21BB; Regenerate':'&#x25B6; Generate')+
      '</button>'+
    '</div>'+
    '<div id="abw-gen-preview" style="font-size:12px;font-weight:600;min-height:18px">'+
      wtWizGenPreview2(firstVal,lastVal,'')+
    '</div>'+
    (hasRooms
      ?'<div style="border-top:1px solid #e0e0e0;margin-top:12px;padding-top:12px">'+
          '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px">Modify Existing Room Numbers</div>'+
          '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">'+
            '<div style="display:flex;align-items:center;gap:6px">'+
              '<span style="font-size:12px;color:#546e7a;font-weight:600">Add Prefix:</span>'+
              '<input id="abw-mod-pfx" placeholder="e.g. A" style="width:65px;padding:5px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:13px;text-align:center">'+
              '<button onclick="wtAbwApplyPrefix()" class="btn btn-outline btn-sm">Apply to All</button>'+
            '</div>'+
            '<div style="display:flex;align-items:center;gap:6px">'+
              '<span style="font-size:12px;color:#546e7a;font-weight:600">Add Suffix:</span>'+
              '<input id="abw-mod-sfx" placeholder="e.g. A" style="width:65px;padding:5px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:13px;text-align:center">'+
              '<button onclick="wtAbwApplySuffix()" class="btn btn-outline btn-sm">Apply to All</button>'+
            '</div>'+
          '</div>'+
          '<div style="font-size:11px;color:#e65100;margin-top:8px">&#x26A0; Regenerate replaces all '+fl.rooms.length+' rooms but preserves types for matching numbers.</div>'+
        '</div>'
      :'')+
  '</div>';
}

function wtAbwUpdatePreview() {
  var first=(document.getElementById('abw-first')||{}).value||'';
  var last=(document.getElementById('abw-last')||{}).value||'';
  var sfx=(document.getElementById('abw-sfx')||{}).value||'';
  var el=document.getElementById('abw-gen-preview');
  if(el) el.innerHTML=wtWizGenPreview2(first,last,sfx);
}

function wtAbwGenRooms() {
  var first=((document.getElementById('abw-first')||{}).value||'').trim();
  var last=((document.getElementById('abw-last')||{}).value||'').trim();
  var sfx=(document.getElementById('abw-sfx')||{}).value||'';
  if(!first){showToast('Enter the first room number','warning');return;}
  var f=wtWizParseRoom(first),l=last?wtWizParseRoom(last):f;
  if(!f){showToast('Invalid format','warning');return;}
  if(!l)l=f;
  var start=f.num,end=l.num;
  if(end<start){showToast('Last Room must be >= First Room','warning');return;}
  var count=end-start+1;
  if(count>200){showToast('Maximum 200 rooms per floor','warning');return;}
  var digits=Math.max(f.digits,l.digits),prefix=f.prefix,suffix=f.suffix+sfx;
  var fl=_wtABW.bldg.floors[_wtABW.s2floor]; if(!fl)return;
  var oldTypes={};
  (fl.rooms||[]).forEach(function(r){if(r.unitType)oldTypes[r.number]=r.unitType;});
  var rooms=[];
  for(var i=0;i<count;i++){
    var num=start+i,rnum=prefix+String(num).padStart(digits,'0')+suffix;
    rooms.push({id:'r_'+Date.now()+'_'+i,number:rnum,unitType:oldTypes[rnum]||null});
  }
  fl.rooms=rooms;
  var el=document.getElementById('abw-roster-wrap');if(el)el.innerHTML=wtAbwRosterHtml();
  var bar=document.getElementById('abw-gen-bar');if(bar)bar.innerHTML=wtAbwGenBarHtml(fl);
}

function wtAbwSetType(ri,typeId) {
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl||!fl.rooms[ri])return;
  fl.rooms[ri].unitType=fl.rooms[ri].unitType===typeId?null:typeId;
  var row=document.getElementById('abw-row-'+ri);if(!row)return;
  row.style.background=fl.rooms[ri].unitType?'#fff':'#fffde7';
  row.querySelectorAll('button[title]').forEach(function(btn){
    var tid=btn.getAttribute('title'),td=wtUnitDef(tid),sel=fl.rooms[ri].unitType===tid;
    btn.style.border='2px solid '+(sel?td.color:'#e0e0e0');
    btn.style.background=sel?td.color:'#fff';
    btn.style.color=sel?'#fff':td.color;
  });
}

function wtAbwAddRoom() {
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl)return;
  fl.rooms.push({id:'r_'+Date.now(),number:'',unitType:null});
  var el=document.getElementById('abw-roster-wrap');if(el)el.innerHTML=wtAbwRosterHtml();
  setTimeout(function(){var inputs=document.querySelectorAll('#abw-roster-wrap input');if(inputs.length)inputs[inputs.length-1].focus();},80);
}

function wtAbwDeleteRoom(ri) {
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl)return;
  fl.rooms.splice(ri,1);
  var el=document.getElementById('abw-roster-wrap');if(el)el.innerHTML=wtAbwRosterHtml();
}

function wtAbwApplyPrefix() {
  var pfx=(document.getElementById('abw-mod-pfx')||{}).value||'';
  if(!pfx.trim()){showToast('Enter a prefix','warning');return;}
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl||!fl.rooms.length)return;
  fl.rooms.forEach(function(r){r.number=pfx+r.number;});
  var el=document.getElementById('abw-roster-wrap');if(el)el.innerHTML=wtAbwRosterHtml();
  var bar=document.getElementById('abw-gen-bar');if(bar)bar.innerHTML=wtAbwGenBarHtml(fl);
  showToast('Prefix added to all rooms','success');
}

function wtAbwApplySuffix() {
  var sfx=(document.getElementById('abw-mod-sfx')||{}).value||'';
  if(!sfx.trim()){showToast('Enter a suffix','warning');return;}
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl||!fl.rooms.length)return;
  fl.rooms.forEach(function(r){r.number=r.number+sfx;});
  var el=document.getElementById('abw-roster-wrap');if(el)el.innerHTML=wtAbwRosterHtml();
  var bar=document.getElementById('abw-gen-bar');if(bar)bar.innerHTML=wtAbwGenBarHtml(fl);
  showToast('Suffix added to all rooms','success');
}

function wtAbwAddFloor() {
  var n=_wtABW.bldg.floors.length+1;
  _wtABW.bldg.floors.push({id:'f_'+Date.now(),name:'Floor '+n,floorNum:n,rooms:[]});
  _wtABW.s2floor=_wtABW.bldg.floors.length-1;
  wtAbwRefreshStep2();
}

async function wtAbwDeleteFloor() {
  if(_wtABW.bldg.floors.length<=1)return;
  if(!(await showConfirm('Delete "'+_wtABW.bldg.floors[_wtABW.s2floor].name+'"?', { title:'Delete floor', okLabel:'Delete', danger:true })))return;   // r369: in-app dialog
  _wtABW.bldg.floors.splice(_wtABW.s2floor,1);
  _wtABW.s2floor=Math.max(0,_wtABW.s2floor-1);
  wtAbwRefreshStep2();
}

function wtAbwSetAllModal() {
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl)return;
  var untyped=fl.rooms.filter(function(r){return!r.unitType;}).length;
  var html='<div class="modal-overlay open" id="wt-abw-setall" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm"><div class="modal-head"><h3>Set Type</h3>'+
      '<button class="btn-icon" onclick="document.getElementById(\'wt-abw-setall\').remove()">&#x2715;</button></div>'+
    '<div class="modal-body">'+
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">'+
        WT_UNIT_DEF.map(function(t){
          return '<button onclick="wtAbwDoSetAll(\''+t.id+'\',false)" '+
            'style="padding:10px 16px;font-size:13px;font-weight:700;border:2px solid '+t.color+';border-radius:8px;background:'+t.bg+';color:'+t.color+';cursor:pointer">'+t.id+'</button>';
        }).join('')+
      '</div>'+
      (untyped<fl.rooms.length?'<div style="border-top:1px solid #f0f0f0;padding-top:10px">'+
        '<p style="font-size:12px;color:#546e7a;margin:0 0 8px">Unassigned rooms only ('+untyped+'):</p>'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
          WT_UNIT_DEF.map(function(t){
            return '<button onclick="wtAbwDoSetAll(\''+t.id+'\',true)" '+
              'style="padding:8px 12px;font-size:12px;font-weight:700;border:2px solid '+t.color+';border-radius:8px;background:#fff;color:'+t.color+';cursor:pointer">'+t.id+' (unassigned)</button>';
          }).join('')+
        '</div></div>':'')+ 
    '</div></div></div>';
  var e=document.getElementById('wt-abw-setall');if(e)e.remove();
  document.body.insertAdjacentHTML('beforeend',html);
}

function wtAbwDoSetAll(typeId,unassignedOnly) {
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];if(!fl)return;
  fl.rooms.forEach(function(r){if(!unassignedOnly||!r.unitType)r.unitType=typeId;});
  document.getElementById('wt-abw-setall').remove();
  var el=document.getElementById('abw-roster-wrap');if(el)el.innerHTML=wtAbwRosterHtml();
}

function wtAbwCopyFloorModal() {
  var fl=_wtABW.bldg.floors[_wtABW.s2floor];
  if(!fl||!fl.rooms.length){showToast('Add rooms first','warning');return;}
  var others=_wtABW.bldg.floors.filter(function(f,i){return i!==_wtABW.s2floor;});
  var html='<div class="modal-overlay open" id="wt-abw-cpfl" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm"><div class="modal-head"><h3>&#x1F4CB; Copy Floor</h3>'+
      '<button class="btn-icon" onclick="document.getElementById(\'wt-abw-cpfl\').remove()">&#x2715;</button></div>'+
    '<div class="modal-body">'+
      '<p style="font-size:13px;color:#546e7a;margin:0 0 12px">Copy <strong>'+escHtml(fl.name)+'</strong> ('+fl.rooms.length+' rooms) to:</p>'+
      _wtRenumberBoxHTML('abw-cp-renum')+
      (others.length?others.map(function(f){
        return '<label style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0f0f0;cursor:pointer">'+
          '<input type="checkbox" data-abwfid="'+f.id+'" style="width:16px;height:16px">'+
          '<span style="font-size:13px;font-weight:600">'+escHtml(f.name)+'</span>'+
          '<span style="font-size:11px;color:#90a4ae">('+f.rooms.length+' rooms)</span></label>';
      }).join(''):'<p style="color:#90a4ae;font-size:13px">No other floors yet.</p>')+
      '<div style="margin-top:12px;padding-top:12px;border-top:1px solid #f0f0f0">'+
        '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">CREATE NEW FLOORS:</label>'+
        '<input id="abw-cp-new" type="number" min="0" value="0" style="width:60px;padding:6px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:13px;text-align:center">'+
        '<span style="font-size:12px;color:#546e7a;margin-left:8px">additional floors</span></div>'+
      '<button class="btn btn-primary" style="width:100%;margin-top:14px" onclick="wtAbwDoCopyFloor()">&#x1F4CB; Copy</button>'+
    '</div></div></div>';
  var e=document.getElementById('wt-abw-cpfl');if(e)e.remove();
  document.body.insertAdjacentHTML('beforeend',html);
}

function wtAbwDoCopyFloor() {
  var srcFl=_wtABW.bldg.floors[_wtABW.s2floor];if(!srcFl)return;
  var srcRooms=JSON.parse(JSON.stringify(srcFl.rooms));
  var count=0;
  var renum=!!(document.getElementById('abw-cp-renum')||{}).checked, srcNum=_wtFloorNum(srcFl, _wtABW.s2floor);
  document.querySelectorAll('#wt-abw-cpfl [data-abwfid]:checked').forEach(function(cb){
    var fid=cb.getAttribute('data-abwfid');
    var tgt=_wtABW.bldg.floors.find(function(f){return f.id===fid;});
    if(tgt){tgt.rooms=_wtCopyRoomsTo(srcRooms, srcNum, _wtFloorNum(tgt, _wtABW.bldg.floors.indexOf(tgt)), renum);count++;}
  });
  var newCount=parseInt((document.getElementById('abw-cp-new')||{}).value)||0;
  for(var i=0;i<newCount;i++){
    var n=_wtABW.bldg.floors.length+1;
    _wtABW.bldg.floors.push({id:'f_'+Date.now()+'_'+i,name:'Floor '+n,floorNum:n,
      rooms:_wtCopyRoomsTo(srcRooms, srcNum, n, renum)});
    count++;
  }
  document.getElementById('wt-abw-cpfl').remove();
  wtAbwRefreshStep2();
  showToast('&#x1F4CB; Floor copied to '+count+' floor'+(count>1?'s':''),'success');
}

function wtAbwBldgProgress() {
  var bldg=_wtABW.bldg;
  var totalRooms=0,typedRooms=0;
  (bldg.floors||[]).forEach(function(f){
    totalRooms+=f.rooms.length;
    typedRooms+=f.rooms.filter(function(r){return r.unitType;}).length;
  });
  if(!totalRooms)return '';
  var pct=Math.round(typedRooms/totalRooms*100);
  return '<div style="padding:10px 12px;background:#f5f7fa;border-radius:8px;margin-bottom:8px">'+
    '<div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px">'+
      '<span style="font-weight:700;color:#0d1b2a">'+escHtml(bldg.name)+' &mdash; '+totalRooms+' rooms across '+bldg.floors.length+' floor'+(bldg.floors.length>1?'s':'')+'</span>'+
      '<span style="font-weight:700;color:'+(pct===100?'#2e7d32':'#e65100')+'">'+typedRooms+'/'+totalRooms+' typed</span>'+
    '</div>'+
    '<div style="background:#e0e0e0;border-radius:3px;height:6px">'+
      '<div style="background:'+(pct===100?'#2e7d32':'#1565c0')+';height:6px;border-radius:3px;width:'+pct+'%;transition:width .3s"></div>'+
    '</div>'+
  '</div>';
}

// ─── STEP 3: SYSTEMS ─────────────────────────────────────────────────────────
function wtAbwStep3() {
  var systems=[
    {id:'structured_wiring',label:'Structured Wiring',icon:'&#x1F50C;',desc:'Cat6 outlets'},
    {id:'wireless_ap',label:'Wireless APs',icon:'&#x1F4E1;',desc:'PoE AP locations'},
    {id:'access_control',label:'Access Control',icon:'&#x1F6AA;',desc:'Readers, strikes'},
    {id:'deadbolts',label:'Electronic Deadbolts',icon:'&#x1F510;',desc:'Tenant deadbolts'},
    {id:'fiber_interbuilding',label:'Fiber Interbuilding',icon:'&#x1F517;',desc:'Backbone fiber'},
    {id:'clubhouse_av',label:'Clubhouse AV',icon:'&#x1F50A;',desc:'Speakers, TV drops'},
    {id:'perimeter_cameras',label:'Perimeter Cameras',icon:'&#x1F4F7;',desc:'Exterior cameras'},
    {id:'gate_access',label:'Gate Access',icon:'&#x1F3D7;',desc:'Vehicle gates'},
  ];
  return '<h4 style="margin:0 0 6px;font-size:16px;font-weight:800">Systems</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Select systems for <strong>'+escHtml(_wtABW.bldg.name)+'</strong>. This building can differ from the rest of the project.</p>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:24px">'+
      systems.map(function(s){
        var sel=_wtABW.systems.indexOf(s.id)>=0;
        return '<div onclick="var i=_wtABW.systems.indexOf(\''+s.id+'\');if(i>=0)_wtABW.systems.splice(i,1);else _wtABW.systems.push(\''+s.id+'\');this.style.border=\'2px solid \'+(i<0?\'#1565c0\':\'#e0e0e0\');this.style.background=\'\'+(i<0?\'#e3f2fd\':\'#fff\')" '+
          'style="padding:12px;border:2px solid '+(sel?'#1565c0':'#e0e0e0')+';border-radius:10px;cursor:pointer;background:'+(sel?'#e3f2fd':'#fff')+';display:flex;align-items:center;gap:10px">'+
          '<span style="font-size:20px">'+s.icon+'</span>'+
          '<div><div style="font-size:13px;font-weight:700;color:#0d1b2a">'+s.label+'</div>'+
          '<div style="font-size:11px;color:#546e7a">'+s.desc+'</div></div></div>';
      }).join('')+
    '</div>'+
    '<div style="display:flex;justify-content:space-between">'+
      '<button class="btn btn-outline" onclick="_wtABW.step=2;wtShowABW()">&#x2190; Back</button>'+
      '<button class="btn btn-primary" onclick="wtAbwNext(3)">Next &#x2192; Review</button></div>';
}

// ─── r662: COMMERCIAL AREAS (MAP-r662) ───────────────────────────────────────
// A commercial floor holds AREAS (a wt_rooms row each: name = area, unit_type = area type) with a typed COUNT per
// catalog item. Items are made from the counts. Area types are a company Settings list (DB.settings.wtAreaTypes),
// never a hardwired vocabulary.
var WT_DEFAULT_AREA_TYPES = ['Office','Production','Warehouse','IDF / MDF','Common area','Exterior','Other'];
function wtAreaTypes(){
  var l = (DB.settings && Array.isArray(DB.settings.wtAreaTypes)) ? DB.settings.wtAreaTypes.filter(function(x){ return String(x||'').trim(); }) : [];
  return l.length ? l : WT_DEFAULT_AREA_TYPES.slice();
}
function wtWizAreaCols(){
  var cat = wtGetCatalog();
  if (!Array.isArray(_wiz.proj.areaCols) || !_wiz.proj.areaCols.length) {
    var pick = function(type){ var c = cat.find(function(x){ return x.item_type===type; }); return c ? c.id : null; };
    _wiz.proj.areaCols = ['outlet','ap','camera','fiber_run'].map(pick).filter(Boolean);
  }
  _wiz.proj.areaCols = _wiz.proj.areaCols.filter(function(id){ return !!wtCatalogItem(id); });
  return _wiz.proj.areaCols;
}
function wtWizAreaItemCount(r){
  var n = 0, c = (r && r.counts) || {};
  Object.keys(c).forEach(function(k){ var v = parseInt(c[k],10); if (v > 0 && wtCatalogItem(k)) n += v; });
  return n;
}
function _wtWizAreaSummary(fl){
  var n = (fl.rooms||[]).reduce(function(a,r){ return a + wtWizAreaItemCount(r); }, 0);
  return (fl.rooms||[]).length + ' area' + ((fl.rooms||[]).length===1?'':'s') + ' · ' + n + ' item' + (n===1?'':'s') + ' on this floor';
}
function wtWizStep3Commercial(b, fl) {
  var cols = wtWizAreaCols(), types = wtAreaTypes(), cat = wtGetCatalog();
  var th = 'padding:7px 8px;font-size:11px;font-weight:700;color:#546e7a;letter-spacing:.04em;text-transform:uppercase;border-bottom:1px solid #e0e6ed;background:#f5f7fa';
  var td = 'padding:5px 6px;border-bottom:1px solid #eef2f6';
  var rows = (fl.rooms||[]).map(function(r, ri){
    if (!r.counts) r.counts = {};
    return '<tr>'+
      '<td style="'+td+'"><input aria-label="Area name" value="'+escHtml(r.number||'')+'" placeholder="e.g. East office wing" oninput="wtWizAreaSet('+ri+',\'number\',this.value)" class="form-control" style="min-height:0;height:34px"></td>'+
      '<td style="'+td+'"><select aria-label="Area type" onchange="wtWizAreaSet('+ri+',\'unitType\',this.value)" class="form-control" style="min-height:0;height:34px">'+
        '<option value="">— type —</option>'+types.map(function(t){ return '<option'+(r.unitType===t?' selected':'')+'>'+escHtml(t)+'</option>'; }).join('')+
        ((r.unitType && types.indexOf(r.unitType)<0) ? '<option selected>'+escHtml(r.unitType)+'</option>' : '')+
      '</select></td>'+
      cols.map(function(cid){
        return '<td style="'+td+'"><input aria-label="'+escHtml((wtCatalogItem(cid)||{}).name||'')+' count" type="number" min="0" step="1" value="'+escHtml(r.counts[cid]!=null?String(r.counts[cid]):'')+'" oninput="wtWizAreaCount('+ri+',\''+cid+'\',this.value)" class="form-control" style="min-height:0;height:34px;text-align:right"></td>';
      }).join('')+
      '<td style="'+td+';text-align:center"><button type="button" aria-label="Remove area" onclick="wtWizAreaDel('+ri+')" style="width:34px;height:34px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">✕</button></td>'+
    '</tr>';
  }).join('');
  var unused = cat.filter(function(c){ return cols.indexOf(c.id) < 0; });
  return '<h4 style="margin:0 0 4px;font-size:16px;font-weight:800">Floor &amp; Area Setup</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 14px">Name each area from your plans, pick its type, and type how many of each item go there.</p>'+
    _wtWizS3Head(b, fl)+
    '<div style="overflow-x:auto;border:1px solid #e0e6ed;border-radius:8px;margin-bottom:10px">'+
      '<table style="width:100%;border-collapse:separate;border-spacing:0;font-size:13px">'+
        '<thead><tr><th scope="col" style="'+th+';text-align:left;min-width:180px">Area</th><th scope="col" style="'+th+';text-align:left;min-width:130px">Type</th>'+
          cols.map(function(cid){ var ci = wtCatalogItem(cid)||{};
            return '<th scope="col" style="'+th+';text-align:right;min-width:90px">'+escHtml(ci.name||cid)+
              ' <button type="button" aria-label="Remove column '+escHtml(ci.name||'')+'" onclick="wtWizAreaDelCol(\''+cid+'\')" style="border:none;background:none;color:#90a4ae;cursor:pointer;padding:0 2px">✕</button></th>'; }).join('')+
          '<th scope="col" style="'+th+'"><span style="position:absolute;left:-9999px">Remove</span></th></tr></thead>'+
        '<tbody>'+(rows || '<tr><td colspan="'+(cols.length+3)+'" style="padding:24px;text-align:center;color:#90a4ae">No areas yet — add the first one below.</td></tr>')+'</tbody>'+
      '</table></div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px">'+
      '<button type="button" onclick="wtWizAreaAdd()" style="padding:8px 16px;font-size:13px;color:#2e7d32;background:#e8f5e9;border:2px dashed #a5d6a7;border-radius:8px;cursor:pointer;font-weight:700">+ Add area</button>'+
      (unused.length ? '<select aria-label="Add an item column" onchange="if(this.value){wtWizAreaAddCol(this.value);}" class="form-control" style="width:auto;min-height:0;height:38px"><option value="">+ Item column…</option>'+
        unused.map(function(c){ return '<option value="'+escHtml(c.id)+'">'+escHtml(c.name)+'</option>'; }).join('')+'</select>' : '')+
      '<button type="button" onclick="wtWizAreaCopyFloor()" style="padding:8px 14px;font-size:12px;border:1px solid #e0e0e0;border-radius:8px;background:#fff;cursor:pointer">📋 Copy areas to a new floor</button>'+
      '<button type="button" onclick="wtOpenAreaTypeManager()" style="padding:8px 14px;font-size:12px;border:none;background:none;color:#1565c0;cursor:pointer">⚙ Area types</button>'+
    '</div>'+
    '<div id="wiz-area-summary" style="font-size:13px;color:#546e7a;margin-bottom:12px">'+_wtWizAreaSummary(fl)+'</div>'+
    '<div style="display:flex;justify-content:space-between;margin-top:12px">'+
      '<button class="btn btn-outline" onclick="_wiz.step=2;wtShowWizard()">← Back</button>'+
      '<button class="btn btn-primary" onclick="wtWizNext(3)">Next → Systems</button></div>';
}
function _wtWizCurFloor(){ var b=_wiz.buildings[_wiz.s3bldg]; return b && b.floors[_wiz.s3floor]; }
function wtWizAreaSet(ri, field, val){
  var fl=_wtWizCurFloor(); if(!fl||!fl.rooms[ri]) return;
  fl.rooms[ri][field] = val;
  wtWizSaveDraft();
}
function wtWizAreaCount(ri, cid, val){
  var fl=_wtWizCurFloor(); if(!fl||!fl.rooms[ri]) return;
  if (!fl.rooms[ri].counts) fl.rooms[ri].counts = {};
  var n = parseInt(val,10);
  if (val==='' || isNaN(n) || n < 0) delete fl.rooms[ri].counts[cid]; else fl.rooms[ri].counts[cid] = n;
  var sm=document.getElementById('wiz-area-summary'); if (sm) sm.textContent = _wtWizAreaSummary(fl);
  wtWizSaveDraft();
}
function wtWizAreaAdd(){
  var fl=_wtWizCurFloor(); if(!fl) return;
  fl.rooms.push({ id:'r_'+Date.now(), number:'', unitType:'', counts:{} });
  wtWizSaveDraft(); wtWizRefreshStep3();
}
function wtWizAreaDel(ri){
  var fl=_wtWizCurFloor(); if(!fl) return;
  fl.rooms.splice(ri,1); wtWizSaveDraft(); wtWizRefreshStep3();
}
function wtWizAreaAddCol(cid){
  var cols = wtWizAreaCols(); if (cols.indexOf(cid) < 0 && wtCatalogItem(cid)) cols.push(cid);
  wtWizSaveDraft(); wtWizRefreshStep3();
}
async function wtWizAreaDelCol(cid){
  var used = _wiz.buildings.some(function(b){ return (b.floors||[]).some(function(f){ return (f.rooms||[]).some(function(r){ return r.counts && r.counts[cid] > 0; }); }); });
  if (used && !(await showConfirm('Some areas have a count in this column. Remove the column and those counts?', { title:'Remove column', okLabel:'Remove', danger:true }))) return;
  _wiz.proj.areaCols = wtWizAreaCols().filter(function(x){ return x!==cid; });
  _wiz.buildings.forEach(function(b){ (b.floors||[]).forEach(function(f){ (f.rooms||[]).forEach(function(r){ if (r.counts) delete r.counts[cid]; }); }); });
  wtWizSaveDraft(); wtWizRefreshStep3();
}
function wtWizAreaCopyFloor(){
  var b=_wiz.buildings[_wiz.s3bldg], fl=_wtWizCurFloor(); if(!b||!fl) return;
  var n = b.floors.length + 1;
  b.floors.push({ id:'f_'+Date.now(), name:'Floor '+n, floorNum:n,
    rooms: fl.rooms.map(function(r,i){ return { id:'r_'+Date.now()+'_'+i, number:r.number, unitType:r.unitType, counts:JSON.parse(JSON.stringify(r.counts||{})) }; }) });
  _wiz.s3floor = b.floors.length - 1;
  wtWizSaveDraft(); wtWizRefreshStep3();
  showToast('Copied '+fl.rooms.length+' area'+(fl.rooms.length===1?'':'s')+' to Floor '+n,'success');
}
function wtOpenAreaTypeManager(){
  if (_wtDenyManage()) return;
  var list = wtAreaTypes();
  var html = '<div class="modal-overlay open" id="wt-at-modal" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm"><div class="modal-head"><h3>Area types</h3>'+
      '<button class="btn-icon" aria-label="Close" onclick="document.getElementById(\'wt-at-modal\').remove()">✕</button></div>'+
    '<div class="modal-body"><p style="font-size:13px;color:#546e7a;margin:0 0 10px">One per line. Shared by everyone in the company.</p>'+
      '<textarea id="wt-at-text" class="form-control" rows="9" style="width:100%">'+escHtml(list.join('\n'))+'</textarea>'+
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn btn-outline" onclick="document.getElementById(\'wt-at-modal\').remove()">Cancel</button>'+
      '<button class="btn btn-primary" data-save-main onclick="wtSaveAreaTypes()">Save</button></div></div></div></div>';
  var e=document.getElementById('wt-at-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}
async function wtSaveAreaTypes(){
  if (_wtDenyManage()) return;
  var raw = (document.getElementById('wt-at-text')||{}).value || '';
  var seen = {}, list = raw.split('\n').map(function(x){ return x.trim(); }).filter(function(x){ var k=x.toLowerCase(); if(!x||seen[k]) return false; seen[k]=1; return true; });
  if (!list.length) { showToast('Keep at least one area type','warning'); return; }
  if (!DB.settings) DB.settings = {};
  DB.settings.wtAreaTypes = list; saveDB();
  try {
    var r = (typeof _pushSettingsToCloud==='function') ? await _pushSettingsToCloud() : null;
    if (r && r.error) throw r.error;
    showToast('Area types saved','success');
  } catch(e) { showToast('Saved on this device, but not to the server: '+(e.message||e),'error',9000); }
  var m=document.getElementById('wt-at-modal'); if(m) m.remove();
  if (document.getElementById('wt-wizard-modal') && _wiz.step===3) wtWizRefreshStep3();
}

// ─── STEP 4: REVIEW & CREATE ─────────────────────────────────────────────────
function wtAbwStep4() {
  var totalRooms=0,typedRooms=0,totalItems=0;
  var tmpls=wtGetTemplates();
  (_wtABW.bldg.floors||[]).forEach(function(f){
    totalRooms+=f.rooms.length;
    f.rooms.forEach(function(r){
      if(r.unitType)typedRooms++;
      var tpl=r.unitType?tmpls.find(function(t){return t.unit_type===r.unitType;}):null;
      if(tpl)totalItems+=(tpl.areas||[]).reduce(function(s,a){return s+(a.items||[]).reduce(function(s2,i){return s2+i.qty;},0);},0);
    });
  });
  var untyped=totalRooms-typedRooms;
  return '<h4 style="margin:0 0 6px;font-size:16px;font-weight:800">Review &amp; Add</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Confirm before adding this building to the project.</p>'+
    '<div class="card" style="background:#f9fbff;margin-bottom:12px">'+
      '<div style="font-size:16px;font-weight:800;color:#0d1b2a;margin-bottom:4px">'+escHtml(_wtABW.bldg.name)+'</div>'+
      '<div style="font-size:13px;color:#546e7a">'+escHtml((_wtABW.bldg.type||'').replace('_',' '))+'</div>'+
    '</div>'+
    '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px">'+
      [['&#x1F3E2;',(_wtABW.bldg.floors||[]).length,'Floors'],['&#x1F6AA;',totalRooms,'Rooms'],['&#x1F4CB;','~'+totalItems,'Items'],['&#x2699;',_wtABW.systems.length,'Systems']].map(function(r){
        return '<div style="text-align:center;padding:12px;background:#fff;border:1px solid #e0e0e0;border-radius:8px">'+
          '<div style="font-size:11px;color:#546e7a">'+r[0]+' '+r[2]+'</div>'+
          '<div style="font-size:22px;font-weight:900;color:#0d1b2a">'+r[1]+'</div></div>';
      }).join('')+
    '</div>'+
    (untyped?'<div style="padding:12px;background:#fff3e0;border-left:4px solid #e65100;border-radius:8px;margin-bottom:12px;font-size:13px;color:#e65100">'+
      '&#x26A0; '+untyped+' room'+(untyped>1?'s are':' is')+' untyped — will be created without items.</div>':'')+
    (_wtABW.bldg.floors||[]).map(function(f){
      return '<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:13px">'+
        '<span style="font-weight:700">'+escHtml(f.name)+'</span>'+
        '<span style="color:#546e7a">'+f.rooms.length+' rooms</span></div>';
    }).join('')+
    '<div style="display:flex;justify-content:space-between;margin-top:24px">'+
      '<button class="btn btn-outline" onclick="_wtABW.step=3;wtShowABW()">&#x2190; Back</button>'+
      '<button class="btn btn-primary" id="abw-create-btn" onclick="wtAbwCreate()">&#x1F680; Add Building</button></div>';
}

// ─── NAVIGATION ───────────────────────────────────────────────────────────────
function wtAbwNext(fromStep) {
  if(fromStep===1){
    var name=(document.getElementById('abw-name')||{}).value||'';
    if(!name.trim()){showToast('Building name is required','warning');return;}
    // Check for duplicate building name in this project
    var existingNames=(wtProjData().buildings||[]).map(function(b){ return b.name.trim().toLowerCase(); });
    if(existingNames.indexOf(name.trim().toLowerCase())>=0){
      showToast('"'+name.trim()+'" already exists in this project — use a different name','warning');
      return;
    }
    _wtABW.bldg.name=name.trim();
  } else if(fromStep===2){
    var anyRooms=(_wtABW.bldg.floors||[]).some(function(f){return f.rooms&&f.rooms.length>0;});
    if(!anyRooms){showToast('Add at least one room before continuing','warning');return;}
  }
  _wtABW.step=fromStep+1;
  var e=document.getElementById('wt-abw-modal');if(e)e.remove();
  wtShowABW();
}

// ─── CREATE BUILDING IN PROJECT ───────────────────────────────────────────────
async function wtAbwCreate() {
  var btn=document.getElementById('abw-create-btn');
  if(btn){btn.disabled=true;btn.textContent='Adding...';}
  try {
    if(!_sb)throw new Error('Not connected to Supabase');
    var d=wtProjData();
    var tmpls=wtGetTemplates();

    // Final duplicate name check
    var existingNames=(d.buildings||[]).map(function(b){ return b.name.trim().toLowerCase(); });
    if(existingNames.indexOf(_wtABW.bldg.name.trim().toLowerCase())>=0){
      showToast('"'+_wtABW.bldg.name+'" already exists — go back and rename it','warning');
      if(btn){btn.disabled=false;btn.textContent='&#x1F680; Add Building';}
      return;
    }

    // 1. Create building
    var {data:bRec,error:be}=await _sb.from('wt_buildings').insert({
      project_id:WT.proj.id, name:_wtABW.bldg.name,
      building_type:_wtABW.bldg.type||'residential',
      sort_order:(d.buildings||[]).length
    }).select().single();
    if(be)throw be;
    d.buildings.push(bRec);

    // 2. Floors → Rooms → Items
    for(var fi=0;fi<(_wtABW.bldg.floors||[]).length;fi++){
      var wf=_wtABW.bldg.floors[fi];
      var {data:fRec,error:fe}=await _sb.from('wt_floors').insert({
        building_id:bRec.id,project_id:WT.proj.id,
        name:wf.name,floor_number:wf.floorNum||fi+1,sort_order:fi
      }).select().single();
      if(fe)throw fe;
      d.floors.push(fRec);

      if(!wf.rooms||!wf.rooms.length)continue;

      var roomIns=wf.rooms.map(function(r,ri){
        return{floor_id:fRec.id,building_id:bRec.id,project_id:WT.proj.id,
          name:r.number||('Room '+(ri+1)),room_number:r.number||null,
          unit_type:r.unitType||null,sort_order:ri};
      });
      var {data:roomRecs,error:re}=await _sb.from('wt_rooms').insert(roomIns).select();
      if(re)throw re;
      d.rooms.push.apply(d.rooms,roomRecs);

      // Generate items from templates
      var itemIns=[];
      for(var ri=0;ri<wf.rooms.length;ri++){
        var wr=wf.rooms[ri],rRec=roomRecs[ri];
        if(!wr.unitType)continue;
        var tpl=tmpls.find(function(t){return t.unit_type===wr.unitType;});
        if(!tpl)continue;
        var sort=0;
        (tpl.areas||[]).forEach(function(area){
          (area.items||[]).forEach(function(ai){
            var ci=wtCatalogItem(ai.catalog_id);if(!ci)return;
            for(var q=0;q<(ai.qty||1);q++){
              itemIns.push({
                room_id:rRec.id,building_id:bRec.id,project_id:WT.proj.id,
                name:ci.name+(ai.qty>1?' #'+(q+1):'')+' \u2014 '+area.name,
                category:ci.category,item_type:ci.item_type,
                cable_count:ci.cable_count||0,cable_types:ci.cable_types||[],
                outlet_type:ci.outlet_type||null,
                phases_required:WT_PHASES.map(function(p){ return p.id; }),
                photo_required_phases:wtCatPhotoPhases(ci),   // r696
                sort_order:sort++
              });
            }
          });
        });
      }
      for(var chunk=0;chunk<itemIns.length;chunk+=100){
        var batch=itemIns.slice(chunk,chunk+100);
        var {data:iRecs,error:ie}=await _sb.from('wt_items').insert(batch).select();
        if(ie)throw ie;
        d.items.push.apply(d.items,iRecs);
      }
    }

    document.getElementById('wt-abw-modal').remove();
    wtRenderDashboard();
    showToast('&#x1F3D7; "'+_wtABW.bldg.name+'" added \u2014 '+
      d.rooms.filter(function(r){return r.building_id===bRec.id;}).length+' rooms, '+
      d.items.filter(function(i){return i.building_id===bRec.id;}).length+' items','success');

  } catch(e){
    console.error('wtAbwCreate error:',e);
    showToast('Error: '+(e.message||String(e)),'error');
    if(btn){btn.disabled=false;btn.textContent='&#x1F680; Add Building';}
  }
}


async function wtAddBuilding() {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  wtOpenAddBuildingWizard();
}



async function wtAddFloor(bldgId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var existingFloors = (d.floors||[]).filter(function(f){ return f.building_id===bldgId; });
  var nextNum = existingFloors.length + 1;
  var name = (await showPrompt('Add floor', 'Floor name:', { value: 'Floor '+nextNum }));   // r369: in-app dialog
  if (!name) return;
  try {
    var { data, error } = await _sb.from('wt_floors').insert({
      building_id:bldgId, project_id:WT.proj.id,
      name:name.trim(), floor_number:nextNum, sort_order:nextNum-1
    }).select().single();
    if (error) throw error;
    var proj = WT.data[WT.proj.id]; if (proj) proj.floors.push(data);
    wtRenderBuildingView();
    showToast('Floor added', 'success');
  } catch(e) { showToast('Error: '+e.message, 'error'); }
}

async function wtAddRoom(floorId, bldgId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  // r671: the same one window as Edit unit (name + type buttons); the unit number is saved too, so search finds it
  var res = await wtRoomEditDialog({ name:'', unit_type:'2BR' }, 'Add unit');
  if (!res) return;
  var name = res.name, unitType = res.type;
  try {
    var d = wtProjData();
    var sortOrder = (d.rooms||[]).filter(function(r){ return r.floor_id===floorId; }).length;
    var { data, error } = await _sb.from('wt_rooms').insert({
      floor_id:floorId, building_id:bldgId, project_id:WT.proj.id,
      name:name.trim(), room_number:name.trim(), unit_type:unitType||null, sort_order:sortOrder
    }).select().single();
    if (error) throw error;
    if (WT.data[WT.proj.id]) WT.data[WT.proj.id].rooms.push(data);
    wtRenderFloorView();
    showToast('Room added', 'success');
  } catch(e) { showToast('Error: '+e.message, 'error'); }
}

async function wtAddItem(roomId, bldgId) {
  // Replaced by catalog picker
  wtOpenItemPicker(roomId, bldgId);
}

async function wtSaveBuildingTemplate(bldgId) {
  var name = (await showPrompt('Save building template', 'Template name (e.g. "Smith Properties 2BR Standard Building"):', {}));   // r369: in-app dialog
  if (!name) return;
  var d = wtProjData();
  // Capture full building structure
  var bldg    = (d.buildings||[]).find(function(b){ return b.id===bldgId; });
  var floors  = (d.floors||[]).filter(function(f){ return f.building_id===bldgId; });
  var rooms   = (d.rooms||[]).filter(function(r){ return r.building_id===bldgId; });
  var itemIds = new Set(rooms.map(function(r){ return r.id; }));
  var items   = (d.items||[]).filter(function(i){ return i.building_id===bldgId; });

  var templateData = { building:bldg, floors:floors, rooms:rooms, items:items };
  try {
    await _sb.from('wt_templates').insert({
      name:name.trim(), template_type:'building',
      source_building_id: bldgId, source_project_id: WT.proj.id,
      data: templateData,
      created_by: wtCurrentUserId(), created_by_name: wtCurrentUserName(),
    });
    showToast('💾 Building template saved: "'+name+'"', 'success');
  } catch(e) { showToast('Error: '+e.message, 'error'); }
}


// ─── ITEM CATALOG — DEFAULTS ──────────────────────────────────────────────────
var WT_DEFAULT_CATALOG = [
  // Outlets & Faceplates
  { id:'itm_01', name:'Cat6 Outlet — Single',       category:'outlet',     item_type:'outlet',         cable_count:1, cable_types:['Cat6'],              outlet_type:'single_gang', sort_order:1  },
  { id:'itm_02', name:'Cat6 Outlet — Dual',         category:'outlet',     item_type:'outlet',         cable_count:2, cable_types:['Cat6','Cat6'],        outlet_type:'double_gang', sort_order:2  },
  { id:'itm_03', name:'Cat6 + Coax Outlet',         category:'outlet',     item_type:'outlet',         cable_count:2, cable_types:['Cat6','RG6'],         outlet_type:'single_gang', sort_order:3  },
  { id:'itm_04', name:'Dual Cat6 + Coax Outlet',    category:'outlet',     item_type:'outlet',         cable_count:3, cable_types:['Cat6','Cat6','RG6'],  outlet_type:'double_gang', sort_order:4  },
  { id:'itm_05', name:'Coax Outlet — Single',       category:'outlet',     item_type:'outlet',         cable_count:1, cable_types:['RG6'],               outlet_type:'single_gang', sort_order:5  },
  { id:'itm_06', name:'Cat6A Outlet — Single',      category:'outlet',     item_type:'outlet',         cable_count:1, cable_types:['Cat6A'],             outlet_type:'single_gang', sort_order:6  },
  { id:'itm_07', name:'TV Drop (Coax)',              category:'outlet',     item_type:'tv_drop',        cable_count:1, cable_types:['RG6'],               outlet_type:'single_gang', sort_order:7  },
  { id:'itm_08', name:'Floor Box — Dual Cat6',      category:'outlet',     item_type:'outlet',         cable_count:2, cable_types:['Cat6','Cat6'],        outlet_type:'floor_box',   sort_order:8  },
  // Devices
  { id:'itm_09', name:'Wireless AP — Ceiling',      category:'device',     item_type:'ap',             cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:9  },
  { id:'itm_10', name:'Wireless AP — Wall',         category:'device',     item_type:'ap',             cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:10 },
  { id:'itm_11', name:'IP Camera — Indoor',         category:'device',     item_type:'camera',         cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:11 },
  { id:'itm_12', name:'IP Camera — Outdoor/Dome',   category:'device',     item_type:'camera',         cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:12 },
  { id:'itm_13', name:'Door Controller — Full',     category:'device',     item_type:'door_controller', cable_count:5, cable_types:['Cat6','18/2','18/2','18/4','Cat6'], outlet_type:null, sort_order:13 },
  { id:'itm_14', name:'Electronic Deadbolt',        category:'device',     item_type:'deadbolt',       cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:14 },
  { id:'itm_15', name:'Structured Wiring Panel',    category:'device',     item_type:'panel',          cable_count:0, cable_types:[],                    outlet_type:null,          sort_order:15 },
  { id:'itm_16', name:'Ceiling Speaker',            category:'device',     item_type:'speaker',        cable_count:1, cable_types:['16/2'],              outlet_type:null,          sort_order:16 },
  { id:'itm_17', name:'Control Pad',                category:'device',     item_type:'control_pad',    cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:17 },
  { id:'itm_18', name:'Gate Controller',            category:'device',     item_type:'door_controller', cable_count:2, cable_types:['Cat6','18/4'],      outlet_type:null,          sort_order:18 },
  // Backbone
  { id:'itm_19', name:'Backbone Cat6 Run',          category:'backbone',   item_type:'backbone_cat6',  cable_count:1, cable_types:['Cat6'],              outlet_type:null,          sort_order:19 },
  { id:'itm_20', name:'Backbone Cat6A Run',         category:'backbone',   item_type:'backbone_cat6',  cable_count:1, cable_types:['Cat6A'],             outlet_type:null,          sort_order:20 },
  { id:'itm_21', name:'Fiber Run — Interbuilding',  category:'backbone',   item_type:'fiber_run',      cable_count:1, cable_types:['OM4 Fiber'],         outlet_type:null,          sort_order:21 },
];

// ─── ROOM TEMPLATE DEFAULTS ───────────────────────────────────────────────────
var WT_DEFAULT_TEMPLATES = [
  { id:'tpl_studio', name:'Studio — Standard', unit_type:'Studio', areas:[
    { id:'a1', name:'Main Room',  items:[{ catalog_id:'itm_02', qty:1 },{ catalog_id:'itm_07', qty:1 },{ catalog_id:'itm_09', qty:1 }] },
    { id:'a2', name:'Kitchen',   items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a3', name:'Entry',     items:[{ catalog_id:'itm_15', qty:1 },{ catalog_id:'itm_14', qty:1 }] },
  ]},
  { id:'tpl_1br', name:'1BR — Standard', unit_type:'1BR', areas:[
    { id:'a1', name:'Living Room', items:[{ catalog_id:'itm_02', qty:1 },{ catalog_id:'itm_07', qty:1 },{ catalog_id:'itm_09', qty:1 }] },
    { id:'a2', name:'Bedroom',     items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a3', name:'Kitchen',     items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a4', name:'Entry',       items:[{ catalog_id:'itm_15', qty:1 },{ catalog_id:'itm_14', qty:1 }] },
  ]},
  { id:'tpl_2br', name:'2BR — Standard', unit_type:'2BR', areas:[
    { id:'a1', name:'Living Room', items:[{ catalog_id:'itm_02', qty:1 },{ catalog_id:'itm_07', qty:1 },{ catalog_id:'itm_09', qty:1 }] },
    { id:'a2', name:'Bedroom 1',   items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a3', name:'Bedroom 2',   items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a4', name:'Kitchen',     items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a5', name:'Entry',       items:[{ catalog_id:'itm_15', qty:1 },{ catalog_id:'itm_14', qty:1 }] },
  ]},
  { id:'tpl_3br', name:'3BR — Standard', unit_type:'3BR', areas:[
    { id:'a1', name:'Living Room', items:[{ catalog_id:'itm_02', qty:1 },{ catalog_id:'itm_07', qty:1 },{ catalog_id:'itm_09', qty:1 }] },
    { id:'a2', name:'Bedroom 1',   items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a3', name:'Bedroom 2',   items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a4', name:'Bedroom 3',   items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a5', name:'Kitchen',     items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a6', name:'Entry',       items:[{ catalog_id:'itm_15', qty:1 },{ catalog_id:'itm_14', qty:1 }] },
  ]},
  { id:'tpl_4br', name:'4BR — Standard', unit_type:'4BR', areas:[
    { id:'a1', name:'Living Room', items:[{ catalog_id:'itm_04', qty:1 },{ catalog_id:'itm_07', qty:1 },{ catalog_id:'itm_09', qty:1 }] },
    { id:'a2', name:'Bedroom 1',   items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a3', name:'Bedroom 2',   items:[{ catalog_id:'itm_03', qty:1 }] },
    { id:'a4', name:'Bedroom 3',   items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a5', name:'Bedroom 4',   items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a6', name:'Kitchen',     items:[{ catalog_id:'itm_01', qty:1 }] },
    { id:'a7', name:'Entry',       items:[{ catalog_id:'itm_15', qty:1 },{ catalog_id:'itm_14', qty:1 }] },
  ]},
  { id:'tpl_common', name:'Common Area — Standard', unit_type:'Common', areas:[
    { id:'a1', name:'Main Space',  items:[{ catalog_id:'itm_02', qty:2 },{ catalog_id:'itm_09', qty:2 },{ catalog_id:'itm_07', qty:1 }] },
    { id:'a2', name:'Entry/Lobby', items:[{ catalog_id:'itm_13', qty:1 },{ catalog_id:'itm_11', qty:1 }] },
  ]},
  { id:'tpl_idf', name:'IDF/MDF — Standard', unit_type:'IDF/MDF', areas:[
    { id:'a1', name:'Closet', items:[{ catalog_id:'itm_19', qty:4 },{ catalog_id:'itm_15', qty:1 }] },
  ]},
];

// ─── CATALOG HELPERS ─────────────────────────────────────────────────────────
function wtGetCatalog() {
  if (typeof wtStdApply === 'function') wtStdApply();   // r684: company standards (server) first
  if (!DB.wtItemCatalog || !DB.wtItemCatalog.length) {
    // Return defaults in memory without persisting — only save when user modifies
    DB.wtItemCatalog = JSON.parse(JSON.stringify(WT_DEFAULT_CATALOG));
  }
  return DB.wtItemCatalog;
}

function wtGetTemplates() {
  if (typeof wtStdApply === 'function') wtStdApply();   // r684
  if (!DB.wtRoomTemplates || !DB.wtRoomTemplates.length) {
    DB.wtRoomTemplates = JSON.parse(JSON.stringify(WT_DEFAULT_TEMPLATES));
  }
  return DB.wtRoomTemplates;
}

function wtCatalogItem(id) {
  return wtGetCatalog().find(function(c){ return c.id===id; }) || null;
}

// ─── ITEM CATALOG MANAGER ─────────────────────────────────────────────────────
function wtOpenCatalogManager() {
  var html = '<div class="modal-overlay open" id="wt-catalog-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box" style="max-width:780px;max-height:90vh">'+
      '<div class="modal-head">'+
        '<h3>🔌 Item Catalog</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-catalog-modal\').remove()">✕</button>'+
      '</div>'+
      '<div class="modal-body" style="overflow-y:auto;max-height:calc(90vh-120px)">'+
        '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Define every item your techs will install. These populate the Room Template editor and the project wizard.</p>'+
        '<div style="display:flex;justify-content:flex-end;margin-bottom:12px">'+
          '<button class="btn btn-primary btn-sm" onclick="wtOpenCatalogItemForm(null)">+ Add Item</button>'+
        '</div>'+
        '<div id="wt-catalog-table">'+wtRenderCatalogTable()+'</div>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-catalog-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtRenderCatalogTable() {
  var cat = wtGetCatalog();
  var cats = { outlet:'#e3f2fd', device:'#e8f5e9', backbone:'#f3e5f5', infrastructure:'#fff3e0', other:'#f5f5f5' };
  var groups = {};
  cat.forEach(function(i){ if(!groups[i.category]) groups[i.category]=[]; groups[i.category].push(i); });

  return Object.keys(groups).map(function(grp){
    return '<div style="margin-bottom:16px">'+
      '<div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#546e7a;margin-bottom:6px">'+grp+'</div>'+
      groups[grp].map(function(item){
        var cables = (item.cable_types||[]).join(', ');
        return '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:#fff;border:1px solid #e0e0e0;border-radius:8px;margin-bottom:6px">'+
          '<div style="flex:1;min-width:0">'+
            '<div style="font-size:13px;font-weight:700;color:#0d1b2a">'+escHtml(item.name)+'</div>'+
            '<div style="font-size:11px;color:#546e7a">'+
              (item.cable_count?item.cable_count+'× cable':'No cable')+
              (cables?' ('+escHtml(cables)+')':'')+
              (item.outlet_type?' · '+escHtml(item.outlet_type.replace('_',' ')):'')+
            '</div>'+
          '</div>'+
          (wtCatPhotoOn(item) ? '<span data-wt-cat-photo title="A photo is required to complete '+escHtml(wtStepTab('testing'))+'" style="font-size:10px;padding:2px 8px;border-radius:10px;background:#fff3e0;color:#e65100;font-weight:800;flex-shrink:0">📸 '+escHtml(((WT_PHASES_ALL.find(function(x){ return x.id==='testing'; })||{}).short)||'T&L')+'</span>' : '')+
          '<span style="font-size:10px;padding:2px 8px;border-radius:10px;background:'+(cats[item.category]||'#f5f5f5')+';color:#546e7a;font-weight:700;flex-shrink:0">'+item.category+'</span>'+
          '<button onclick="wtOpenCatalogItemForm(\''+item.id+'\')" style="padding:5px 10px;font-size:12px;border:1px solid #e0e0e0;border-radius:6px;background:#fff;cursor:pointer;flex-shrink:0">✏</button>'+
          '<button onclick="wtDeleteCatalogItem(\''+item.id+'\')" style="padding:5px 10px;font-size:12px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer;flex-shrink:0">🗑</button>'+
        '</div>';
      }).join('')+
    '</div>';
  }).join('');
}

function wtOpenCatalogItemForm(itemId) {
  var cat = wtGetCatalog();
  var item = itemId ? cat.find(function(i){ return i.id===itemId; }) : null;
  var cableList = item ? (item.cable_types||[]).join(', ') : '';

  var html = '<div class="modal-overlay open" id="wt-catitem-modal" onclick="if(event.target===this)this.remove()" style="z-index:10001">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head">'+
        '<h3>'+(item?'Edit':'Add')+' Catalog Item</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-catitem-modal\').remove()">✕</button>'+
      '</div>'+
      '<div class="modal-body">'+
        '<div style="margin-bottom:12px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">NAME *</label>'+
          '<input id="ci-name" class="form-control" value="'+escHtml(item?item.name:'')+'" placeholder="e.g. Cat6 + Coax Outlet"></div>'+
        '<div class="form-row cols2" style="margin-bottom:12px">'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">CATEGORY</label>'+
            '<select id="ci-cat" class="form-control">'+
              ['outlet','device','backbone','infrastructure','other'].map(function(c){
                return '<option value="'+c+'"'+(item&&item.category===c?' selected':'')+'>'+c+'</option>';
              }).join('')+
            '</select></div>'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">TYPE</label>'+
            '<select id="ci-type" class="form-control">'+
              Object.keys(WT_ITEM_TYPES).map(function(k){
                return '<option value="'+k+'"'+(item&&item.item_type===k?' selected':'')+'>'+WT_ITEM_TYPES[k].label+'</option>';
              }).join('')+
            '</select></div>'+
        '</div>'+
        '<div class="form-row cols2" style="margin-bottom:12px">'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">CABLE COUNT</label>'+
            '<input id="ci-cnt" type="number" min="0" class="form-control" value="'+(item?item.cable_count||0:0)+'"></div>'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">OUTLET TYPE</label>'+
            '<select id="ci-outlet" class="form-control">'+
              ['','single_gang','double_gang','floor_box','ceiling','wall'].map(function(o){
                return '<option value="'+o+'"'+(item&&item.outlet_type===o?' selected':'')+'>'+escHtml(o||'— N/A —')+'</option>';
              }).join('')+
            '</select></div>'+
        '</div>'+
        '<div style="margin-bottom:16px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">CABLE TYPES <span style="font-weight:400">(comma separated)</span></label>'+
          '<input id="ci-cables" class="form-control" placeholder="Cat6, RG6" value="'+escHtml(cableList)+'"></div>'+
        // r696 (Joe 12/28): per item type, ON unless turned off
        '<label style="display:flex;gap:10px;align-items:flex-start;margin-bottom:16px;padding:10px 12px;border:1px solid #ffe0b2;background:#fff8f0;border-radius:10px;cursor:pointer">'+
          '<input type="checkbox" id="ci-photo-tl" '+(wtCatPhotoOn(item || {})?'checked':'')+' style="width:20px;height:20px;margin-top:1px">'+
          '<span><b style="font-size:13px;color:#0d1b2a">📸 Photo required to complete '+escHtml(wtStepTab('testing'))+'</b>'+
          '<span style="display:block;font-size:12px;color:#546e7a">Techs can\'t finish '+escHtml(wtStepTab('testing'))+' on this item without adding a photo.</span></span></label>'+
        '<button data-save-main class="btn btn-primary" style="width:100%" onclick="wtSaveCatalogItem(\''+escHtml(itemId||'')+'\')">'+(item?'Save Changes':'Add to Catalog')+'</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-catitem-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtSaveCatalogItem(itemId) {
  var name = (document.getElementById('ci-name')||{}).value||'';
  if (!name.trim()) { showToast('Name is required','warning'); return; }
  var cat    = (document.getElementById('ci-cat')||{}).value||'outlet';
  var type   = (document.getElementById('ci-type')||{}).value||'other';
  var cnt    = parseInt((document.getElementById('ci-cnt')||{}).value)||0;
  var outlet = (document.getElementById('ci-outlet')||{}).value||null;
  var cables = ((document.getElementById('ci-cables')||{}).value||'').split(',').map(function(s){ return s.trim(); }).filter(Boolean);
  if (!cnt && cables.length) cnt = cables.length;   // r687: typed cable types but no count — count them, never show "No cable (Cat6)"
  var _pbox = document.getElementById('ci-photo-tl'), photoTl = _pbox ? !!_pbox.checked : true;   // r696

  var catalog = wtGetCatalog();
  var _was = null;
  if (itemId) {
    var idx = catalog.findIndex(function(i){ return i.id===itemId; });
    if (idx>=0) { _was = { on: wtCatPhotoOn(catalog[idx]), name: catalog[idx].name, type: catalog[idx].item_type };
      catalog[idx] = Object.assign(catalog[idx], { name:name.trim(), category:cat, item_type:type, cable_count:cnt, cable_types:cables, outlet_type:outlet||null, photo_tl:photoTl }); }
  } else {
    catalog.push({ id:'itm_'+Date.now(), name:name.trim(), category:cat, item_type:type, cable_count:cnt, cable_types:cables, outlet_type:outlet||null, photo_tl:photoTl, sort_order:catalog.length+1 });
  }
  DB.wtItemCatalog = catalog;
  if (typeof wtSaveStandards === 'function') wtSaveStandards();   // r684: saved for everyone, not just this device
  saveDB();
  document.getElementById('wt-catitem-modal').remove();
  var tbl = document.getElementById('wt-catalog-table');
  if (tbl) tbl.innerHTML = wtRenderCatalogTable();
  showToast('✅ Catalog updated','success');
  // r696: the photo switch changed → offer to update the items already made from this type on open jobs
  if (_was && _was.on !== photoTl) wtOfferApplyPhotoRule(_was.name, _was.type, photoTl);
}
async function wtOfferApplyPhotoRule(name, type, on) {
  if (typeof _sb === 'undefined' || !_sb) return;
  if (typeof hasPermission === 'function' && !hasPermission('wt.create')) return;
  if (!(await showConfirm('Also ' + (on ? 'require' : 'stop requiring') + ' a photo for ' + wtStepTab('testing') + ' on the "' + name + '" items already on open jobs? (New jobs follow the catalog either way.)',
        { title:'Apply to open jobs?', okLabel:'Apply to open jobs', cancelLabel:'New jobs only' }))) return;
  try {
    var r = await _sb.rpc('wt_apply_photo_rule', { p_name:name, p_type:type, p_on:on });
    if (r.error) throw r.error;
    if (r.data == null) throw new Error('nothing came back (ProBid may have been updated — refresh and try again)');   // rule 235: no answer is not "0 changed"
    var n = r.data;
    // keep the open job on this device in step (the server already changed the rows)
    Object.keys(WT.data || {}).forEach(function(pid){ ((WT.data[pid] || {}).items || []).forEach(function(i){
      if (i.item_type === type && (i.name === name || i.name.indexOf(name + ' — ') === 0 || i.name.indexOf(name + ' #') === 0)) i.photo_required_phases = on ? ['testing'] : [];
    }); });
    showToast(n ? (n + ' item' + (n === 1 ? '' : 's') + ' on open jobs updated') : 'No items on open jobs needed changing', 'success', 6000);
  } catch(e) { showToast('Open jobs not updated: ' + (e.message || e), 'error', 9000); }
}

async function wtDeleteCatalogItem(itemId) {
  // r687: say which Room Templates use it and take it off them too — otherwise those units silently lose it in new jobs.
  var usedIn = wtGetTemplates().filter(function(t){ return (t.areas||[]).some(function(a){ return (a.items||[]).some(function(ai){ return ai.catalog_id===itemId; }); }); });
  var msg = 'Remove this item from the catalog?\nThis does not affect items already added to projects.' +
    (usedIn.length ? '\n\nIt is in ' + usedIn.length + ' room template' + (usedIn.length>1?'s':'') + ' (' + usedIn.map(function(t){ return t.name || t.unit_type; }).join(', ') + ') — it will be taken off ' + (usedIn.length>1?'those':'that') + ' too.' : '');
  if (!(await showConfirm(msg, { title:'Remove catalog item', okLabel:'Remove', danger:true }))) return;   // r369: in-app dialog
  usedIn.forEach(function(t){ (t.areas||[]).forEach(function(a){ a.items = (a.items||[]).filter(function(ai){ return ai.catalog_id!==itemId; }); }); });
  DB.wtItemCatalog = wtGetCatalog().filter(function(i){ return i.id!==itemId; });
  if (typeof wtSaveStandards === 'function') wtSaveStandards();   // r684
  saveDB();
  var tbl = document.getElementById('wt-catalog-table');
  if (tbl) tbl.innerHTML = wtRenderCatalogTable();
  showToast('Item removed','info');
}

// ─── ROOM TEMPLATE MANAGER ────────────────────────────────────────────────────
function wtOpenTemplateManager() {
  var tmpls = wtGetTemplates();
  var html = '<div class="modal-overlay open" id="wt-tmpl-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box" style="max-width:780px;max-height:90vh">'+
      '<div class="modal-head"><h3>📋 Room Templates</h3><button class="btn-icon" onclick="document.getElementById(\'wt-tmpl-modal\').remove()">✕</button></div>'+
      '<div class="modal-body" style="overflow-y:auto;max-height:calc(90vh-120px)">'+
        '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Define what gets installed in each unit type. The wizard uses these to generate every item automatically.</p>'+
        '<div style="display:flex;justify-content:flex-end;margin-bottom:12px">'+
          '<button class="btn btn-primary btn-sm" onclick="wtOpenTemplateEditor(null)">+ New Template</button>'+
        '</div>'+
        '<div id="wt-tmpl-list">'+wtRenderTemplateList()+'</div>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-tmpl-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtRenderTemplateList() {
  var tmpls = wtGetTemplates();
  if (!tmpls.length) return '<div style="text-align:center;padding:40px;color:#90a4ae">No templates yet. Add one above.</div>';
  return tmpls.map(function(t){
    var itemCount = (t.areas||[]).reduce(function(s,a){ return s+(a.items||[]).reduce(function(s2,i){ return s2+i.qty; },0); },0);
    return '<div style="border:1px solid #e0e0e0;border-radius:10px;margin-bottom:10px;overflow:hidden">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:#f9f9f9">'+
        '<div>'+
          '<span style="font-size:14px;font-weight:700;color:#0d1b2a">'+escHtml(t.name)+'</span>'+
          '<span style="font-size:11px;color:#546e7a;margin-left:10px">'+t.unit_type+' · '+(t.areas||[]).length+' areas · '+itemCount+' items</span>'+
        '</div>'+
        '<div style="display:flex;gap:6px">'+
          '<button onclick="wtOpenTemplateEditor(\''+t.id+'\')" style="padding:5px 12px;font-size:12px;border:1px solid #e0e0e0;border-radius:6px;background:#fff;cursor:pointer">✏ Edit</button>'+
          '<button onclick="wtDeleteTemplate(\''+t.id+'\')" style="padding:5px 12px;font-size:12px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">🗑</button>'+
        '</div>'+
      '</div>'+
      (t.areas||[]).map(function(a){
        return '<div style="padding:8px 14px;border-top:1px solid #f0f0f0;display:flex;align-items:center;gap:10px">'+
          '<span style="font-size:12px;font-weight:700;color:#546e7a;min-width:110px">'+escHtml(a.name)+'</span>'+
          '<div style="font-size:12px;color:#0d1b2a">'+
            (a.items||[]).map(function(ai){
              var ci = wtCatalogItem(ai.catalog_id);
              return ci ? (ai.qty>1?ai.qty+'× ':'')+escHtml(ci.name) : '?';
            }).join(' &nbsp;·&nbsp; ')+
          '</div>'+
        '</div>';
      }).join('')+
    '</div>';
  }).join('');
}

// ─── TEMPLATE EDITOR ─────────────────────────────────────────────────────────
var _wtTe = null; // template being edited

function wtOpenTemplateEditor(tplId) {
  var tmpls = wtGetTemplates();
  var src   = tplId ? tmpls.find(function(t){ return t.id===tplId; }) : null;
  _wtTe = src
    ? JSON.parse(JSON.stringify(src))
    : { id:'tpl_'+Date.now(), name:'', unit_type:'', areas:[] };   // r687: blank — 2BR already exists, so the old default was always refused

  wtShowTemplateEditor();
}

function wtShowTemplateEditor() {
  var catalog = wtGetCatalog();
  var catOptions = catalog.map(function(c){ return '<option value="'+c.id+'">'+escHtml(c.name)+'</option>'; }).join('');

  var html = '<div class="modal-overlay open" id="wt-te-modal" onclick="if(event.target===this)this.remove()" style="z-index:10001">'+
    '<div class="modal-box" style="max-width:720px;max-height:92vh">'+
      '<div class="modal-head"><h3>📋 '+((_wtTe.name&&_wtTe.name.trim())?escHtml(_wtTe.name):'New Template')+'</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-te-modal\').remove()">✕</button></div>'+
      '<div class="modal-body" style="overflow-y:auto;max-height:calc(92vh-120px)">'+
        // Header fields
        '<div class="form-row cols2" style="margin-bottom:16px">'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">TEMPLATE NAME *</label>'+
            '<input id="te-name" class="form-control" value="'+escHtml(_wtTe.name||'')+'" placeholder="e.g. 2BR — Smith Properties" oninput="_wtTe.name=this.value"></div>'+
          '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">UNIT TYPE</label>'+
            // r684: the short code painted on units in the Job Builder (e.g. 2BR). Type a new one or pick one in use.
            '<input id="te-utype" class="form-control" list="te-utype-list" value="'+escHtml(_wtTe.unit_type||'')+'" placeholder="e.g. 2BR" maxlength="12" oninput="_wtTe.unit_type=this.value">'+
            '<datalist id="te-utype-list">'+wtUnitTypeNames().map(function(t){ return '<option value="'+escHtml(t)+'">'; }).join('')+'</datalist>'+
            '<div style="font-size:11px;color:#78909c;margin-top:3px">The short code shown on each unit in the Job Builder.</div></div>'+
        '</div>'+
        // Areas
        '<div style="font-size:12px;font-weight:700;color:#546e7a;margin-bottom:10px">AREAS & ITEMS</div>'+
        '<div id="te-areas-list">'+wtRenderTeAreas(catOptions)+'</div>'+
        '<button onclick="wtTeAddArea()" style="font-size:13px;color:#1565c0;background:#e3f2fd;border:2px dashed #90caf9;border-radius:8px;cursor:pointer;padding:10px;width:100%;font-weight:700;margin-bottom:20px">+ Add Area</button>'+
        '<button data-save-main class="btn btn-primary" style="width:100%" onclick="wtSaveTemplate()">💾 Save Template</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-te-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtRenderTeAreas(catOptions) {
  if (!catOptions) {
    catOptions = wtGetCatalog().map(function(c){ return '<option value="'+c.id+'">'+escHtml(c.name)+'</option>'; }).join('');
  }
  return (_wtTe.areas||[]).map(function(area, ai){
    return '<div style="border:1px solid #e0e0e0;border-radius:10px;margin-bottom:10px;overflow:hidden" id="te-area-'+ai+'">'+
      '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:#f5f7fa">'+
        '<input value="'+escHtml(area.name)+'" oninput="_wtTe.areas['+ai+'].name=this.value" '+
          'placeholder="Area name (e.g. Living Room)" '+
          'style="flex:1;font-size:13px;font-weight:700;border:none;border-bottom:2px solid #e0e0e0;padding:4px 0;background:transparent;color:#0d1b2a">'+
        '<button onclick="wtTeRemoveArea('+ai+')" style="padding:4px 10px;font-size:11px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">Remove</button>'+
      '</div>'+
      // Item rows
      '<div style="padding:10px 12px" id="te-area-items-'+ai+'">'+
        wtRenderTeAreaItems(ai, catOptions)+
      '</div>'+
      '<div style="padding:0 12px 10px">'+
        '<button onclick="wtTeAddItem('+ai+')" style="font-size:12px;color:#2e7d32;background:#e8f5e9;border:none;border-radius:6px;cursor:pointer;padding:6px 12px">+ Add Item</button>'+
      '</div>'+
    '</div>';
  }).join('');
}

function wtRenderTeAreaItems(areaIdx, catOptions) {
  var area = _wtTe.areas[areaIdx]; if (!area) return '';
  catOptions = catOptions || wtGetCatalog().map(function(c){ return '<option value="'+c.id+'">'+escHtml(c.name)+'</option>'; }).join('');
  return (area.items||[]).map(function(item, ii){
    return '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'+
      '<select oninput="_wtTe.areas['+areaIdx+'].items['+ii+'].catalog_id=this.value" style="flex:1;font-size:12px;padding:6px 8px;border:1px solid #e0e0e0;border-radius:6px">'+
        catOptions.replace('value="'+item.catalog_id+'"','value="'+item.catalog_id+'" selected')+
      '</select>'+
      '<label style="font-size:11px;color:#546e7a;flex-shrink:0">Qty</label>'+
      '<input type="number" value="'+item.qty+'" min="1" oninput="_wtTe.areas['+areaIdx+'].items['+ii+'].qty=parseInt(this.value)||1" '+
        'style="width:52px;font-size:13px;text-align:center;border:1px solid #e0e0e0;border-radius:6px;padding:6px 4px">'+
      '<button onclick="wtTeRemoveItem('+areaIdx+','+ii+')" style="padding:5px 8px;font-size:11px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">✕</button>'+
    '</div>';
  }).join('');
}

function wtTeAddArea(catOptions) {
  _wtTe.areas.push({ id:'a_'+Date.now(), name:'', items:[] });
  var list = document.getElementById('te-areas-list');
  if (list) list.innerHTML = wtRenderTeAreas(catOptions);
}

function wtTeRemoveArea(ai) {
  _wtTe.areas.splice(ai, 1);
  var list = document.getElementById('te-areas-list');
  if (list) list.innerHTML = wtRenderTeAreas();
}

function wtTeAddItem(areaIdx, catOptions) {
  if (!_wtTe.areas[areaIdx]) return;
  var firstCat = wtGetCatalog()[0];
  _wtTe.areas[areaIdx].items.push({ catalog_id: firstCat ? firstCat.id : '', qty:1 });
  var el = document.getElementById('te-area-items-'+areaIdx);
  if (el) el.innerHTML = wtRenderTeAreaItems(areaIdx, catOptions);
}

function wtTeRemoveItem(areaIdx, itemIdx) {
  if (_wtTe.areas[areaIdx]) _wtTe.areas[areaIdx].items.splice(itemIdx,1);
  var el = document.getElementById('te-area-items-'+areaIdx);
  if (el) el.innerHTML = wtRenderTeAreaItems(areaIdx);
}

function wtSaveTemplate() {
  _wtTe.name = (document.getElementById('te-name')||{}).value||'';
  _wtTe.unit_type = String((document.getElementById('te-utype')||{}).value||'').trim();
  if (!_wtTe.name.trim()) { showToast('Template name is required','warning'); return; }
  if (!_wtTe.unit_type) { showToast('Give it a unit type code (e.g. 2BR) — that is what you paint on units','warning'); return; }
  // r684: the Job Builder paints units by this code, so two templates may not share it
  var _dup = wtGetTemplates().find(function(t){ return t.id !== _wtTe.id && String(t.unit_type||'').trim().toLowerCase() === _wtTe.unit_type.toLowerCase(); });
  if (_dup) { showToast('"'+_wtTe.unit_type+'" is already used by "'+(_dup.name||'another template')+'". Pick another code.','warning',8000); return; }

  var tmpls = wtGetTemplates();
  var idx = tmpls.findIndex(function(t){ return t.id===_wtTe.id; });
  if (idx>=0) tmpls[idx] = _wtTe; else tmpls.push(_wtTe);
  DB.wtRoomTemplates = tmpls;
  saveDB();
  if (typeof wtSaveStandards === 'function') wtSaveStandards();   // r684: saved for everyone
  if (typeof WT !== 'undefined' && WT.view === 'builder' && typeof wtJbRefresh === 'function') setTimeout(function(){ wtJbRefresh(['palette','contents','preview']); }, 0);

  var _tm = document.getElementById('wt-te-modal'); if (_tm) _tm.remove();
  var list = document.getElementById('wt-tmpl-list');
  if (list) list.innerHTML = wtRenderTemplateList();
  showToast('✅ Template saved','success');
}

async function wtDeleteTemplate(tplId) {
  var _t = wtGetTemplates().find(function(t){ return t.id===tplId; }) || {};   // r687: say which one
  if (!(await showConfirm('Delete "' + (_t.name || 'this template') + '"' + (_t.unit_type ? ' (' + _t.unit_type + ')' : '') + '?\nJobs already created keep their items. New jobs can no longer use this unit type.', { title:'Delete template', okLabel:'Delete', danger:true }))) return;   // r369: in-app dialog
  DB.wtRoomTemplates = wtGetTemplates().filter(function(t){ return t.id!==tplId; });
  if (typeof wtSaveStandards === 'function') wtSaveStandards();   // r684
  saveDB();
  var list = document.getElementById('wt-tmpl-list');
  if (list) list.innerHTML = wtRenderTemplateList();
  showToast('Template deleted','info');
}

// ─── PROJECT WIZARD — 5 STEPS ────────────────────────────────────────────────
// Step 1: Basics
// Step 2: Buildings & Floors
// Step 3: Room Numbering
// Step 4: Unit → Template Mapping
// Step 5: Systems + Review

// ─── WIZARD DRAFT (auto-save) ─────────────────────────────────────────────────
var WT_WIZ_DRAFT = 'wt_wizard_draft';

function wtWizSaveDraft() {
  try {
    // Trim generated IDs from draft to reduce size — they get regenerated on create
    var slim = JSON.parse(JSON.stringify(_wiz));
    localStorage.setItem(WT_WIZ_DRAFT, JSON.stringify(slim));
    // Flash the "Draft saved" badge
    var badge = document.getElementById('wiz-save-badge');
    if (badge) {
      badge.style.opacity = '1';
      clearTimeout(wtWizSaveDraft._t);
      wtWizSaveDraft._t = setTimeout(function(){ badge.style.opacity='0'; }, 2000);
    }
  } catch(e) {
    if (e.name === 'QuotaExceededError') {
      // Try clearing old wizard drafts first, then retry
      try {
        localStorage.removeItem(WT_WIZ_DRAFT);
        localStorage.setItem(WT_WIZ_DRAFT, JSON.stringify(_wiz));
      } catch(e2) {
        console.warn('Wizard draft could not be saved — localStorage full');
      }
    }
  }
}
function wtWizClearDraft() {
  try { localStorage.removeItem(WT_WIZ_DRAFT); } catch(e) {}
}
function wtWizLoadDraft() {
  try { var d=localStorage.getItem(WT_WIZ_DRAFT); return d?JSON.parse(d):null; } catch(e) { return null; }
}

var _wiz = {
  step: 1, totalSteps: 5,
  proj: { name:'', jobId:'', customerName:'', structureType:'multi', systems:[] },
  buildings: [],
  // buildings[i] = { id, name, type, floors:[{ id, name, num, units:[{unitType,qty}], numbering:{mode,startNum,digits,prefix,customList} }] }
  templateMap: {}, // unitType → tplId
};


// ─── BUILDING TYPES ───────────────────────────────────────────────────────────
function wtGetBuildingTypes() {
  if (typeof wtStdApply === 'function') wtStdApply();   // r684
  if (!DB.wtBuildingTypes || !DB.wtBuildingTypes.length) {
    DB.wtBuildingTypes = [
      { id:'residential',    label:'Residential'    },
      { id:'common_area',    label:'Common Area'    },
      { id:'network_closet', label:'Network Closet' },
      { id:'infrastructure', label:'Infrastructure' },
      { id:'parking',        label:'Parking'        },
      { id:'recreational',   label:'Recreational'   },
      { id:'retail',         label:'Retail'         },
      { id:'office',         label:'Office'         },
    ];
  }
  return DB.wtBuildingTypes;
}

function wtBtRender() {
  var types = wtGetBuildingTypes();
  return types.map(function(t, i){
    var del = types.length > 1
      ? '<button onclick="wtBtDelete('+i+')" style="padding:4px 8px;font-size:11px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">Del</button>'
      : '';
    return '<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid #e0e0e0;border-radius:8px;margin-bottom:6px">'+
      '<input value="'+escHtml(t.label)+'" oninput="wtBtRename('+i+',this.value)" '+
        'style="flex:1;font-size:13px;font-weight:600;border:none;border-bottom:2px solid #e0e0e0;padding:3px 0;background:transparent;color:#0d1b2a">'+
      del+'</div>';
  }).join('');
}
function wtBtRename(i, val) { if (DB.wtBuildingTypes[i]) { DB.wtBuildingTypes[i].label=val; saveDB(); if (typeof wtSaveStandards === 'function') wtSaveStandards({ quiet:true }); } }
function wtBtDelete(i) {
  DB.wtBuildingTypes.splice(i,1); saveDB(); if (typeof wtSaveStandards === 'function') wtSaveStandards();
  var el=document.getElementById('bt-list'); if(el) el.innerHTML=wtBtRender();
}
function wtBtAdd() {
  DB.wtBuildingTypes.push({ id:'bt_'+Date.now(), label:'New Type' }); saveDB(); if (typeof wtSaveStandards === 'function') wtSaveStandards({ quiet:true });
  var el=document.getElementById('bt-list'); if(el) el.innerHTML=wtBtRender();
}
function wtOpenBuildingTypeManager() {
  var html = '<div class="modal-overlay open" id="wt-bt-modal" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>Building Types</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-bt-modal\').remove()">&#x2715;</button></div>'+
      '<div class="modal-body">'+
        '<p style="font-size:13px;color:#546e7a;margin:0 0 14px">Edit, add, or remove building type options used in the wizard.</p>'+
        '<div id="bt-list">'+wtBtRender()+'</div>'+
        '<button onclick="wtBtAdd()" style="font-size:13px;color:#1565c0;background:#e3f2fd;border:2px dashed #90caf9;border-radius:8px;cursor:pointer;padding:10px;width:100%;font-weight:700;margin-top:8px">+ Add Type</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-bt-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

// ============================================================
// PROJECT WIZARD V2 — Floor-first, room-by-room roster
// ============================================================

var _wiz = {
  step:1, totalSteps:5,
  proj:{ name:'', jobId:'', customerName:'', structureType:'multi', systems:[] },
  buildings:[],
  s3bldg:0, s3floor:0,
};

// Unit type definitions — used throughout wizard and app
var WT_UNIT_DEF = [
  { id:'Studio', short:'S',   color:'#7b1fa2', bg:'#f3e5f5' },
  { id:'1BR',    short:'1BR', color:'#1565c0', bg:'#e3f2fd' },
  { id:'2BR',    short:'2BR', color:'#2e7d32', bg:'#e8f5e9' },
  { id:'3BR',    short:'3BR', color:'#e65100', bg:'#fff3e0' },
  { id:'4BR',    short:'4BR', color:'#c62828', bg:'#ffebee' },
  { id:'Common', short:'CMN', color:'#546e7a', bg:'#eceff1' },
  { id:'Other',  short:'OTH', color:'#90a4ae', bg:'#f5f5f5' },
];

function wtUnitDef(id) {
  return WT_UNIT_DEF.find(function(t){ return t.id===id; }) || WT_UNIT_DEF[6];
}

// ─── WIZARD OPEN / SHOW ───────────────────────────────────────────────────────
async function openNewProjectWizard() {
  if (typeof wtOpenBuilder === 'function') return wtOpenBuilder();   // r684: the one-page Job Builder replaces the pop-up
  if (typeof hasPermission==='function' && !hasPermission('wt.create')) { showToast('You do not have permission to create Work Tracking projects','error'); return; }
  var draft = wtWizLoadDraft();
  // Validate draft is compatible with V5 format (rooms array, not units)
  var draftValid = draft && draft.proj && draft.proj.name && draft.proj.name.trim() &&
    Array.isArray(draft.buildings) && typeof draft.s3bldg === 'number';
  if (draftValid) {
    if ((await showConfirm('You have an unsaved project "'+draft.proj.name+'" in progress (Step '+draft.step+' of 5).\nResume where you left off?', { title:'Resume project?', okLabel:'Resume' }))) {   // r369: in-app dialog
      _wiz = draft;
      // Ensure buildings have rooms arrays not units (V4→V5 migration)
      (_wiz.buildings||[]).forEach(function(b){
        (b.floors||[]).forEach(function(f){
          if (!f.rooms) f.rooms = [];
        });
      });
      wtShowWizard();
      return;
    }
    wtWizClearDraft();
  } else if (draft) {
    wtWizClearDraft(); // clear incompatible old draft silently
  }
  _wiz = { step:1, totalSteps:5,
    proj:{ name:'', jobId:'', customerName:'', structureType:'multi', systems:[], shape:'apartments', startDate:'', targetDate:'', budgetHours:null, areaCols:null },
    buildings:[], s3bldg:0, s3floor:0 };
  wtShowWizard();
}

function wtShowWizard() {
  var e=document.getElementById('wt-wizard-modal'); if(e) e.remove();
  var labels = ['Basics','Buildings','Rooms','Systems','Review'];
  var content = [wtWizStep1,wtWizStep2,wtWizStep3,wtWizStep4,wtWizStep5][_wiz.step-1]();
  var html='<div class="modal-overlay open" id="wt-wizard-modal">'+
    '<div class="modal-box" style="max-width:860px;max-height:94vh;display:flex;flex-direction:column">'+
      '<div class="modal-head" style="flex-shrink:0">'+
        '<div><h3 style="margin:0">🏗 New Project Wizard</h3>'+
          '<div style="display:flex;align-items:center;gap:10px;margin-top:2px">'+
            '<span style="font-size:11px;color:#90a4ae">Step '+_wiz.step+' of 5 — '+labels[_wiz.step-1]+'</span>'+
            '<span id="wiz-save-badge" style="font-size:10px;color:#2e7d32;font-weight:700;opacity:0;transition:opacity .5s">✓ Draft saved</span>'+
          '</div></div>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-wizard-modal\').remove()">✕</button>'+
      '</div>'+
      '<div style="display:flex;gap:0;padding:0 22px;border-bottom:1px solid #f0f0f0;flex-shrink:0">'+
        labels.map(function(l,i){
          var a=i+1===_wiz.step,d=i+1<_wiz.step;
          return '<div style="flex:1;text-align:center;padding:8px 4px;font-size:11px;font-weight:'+(a?800:600)+';'+
            'color:'+(a?'#1565c0':d?'#2e7d32':'#90a4ae')+';border-bottom:3px solid '+(a?'#1565c0':d?'#2e7d32':'transparent')+';margin-bottom:-1px">'+
            (d?'✓ ':'')+l+'</div>';
        }).join('')+
      '</div>'+
      '<div class="modal-body" style="overflow-y:auto;flex:1;padding:20px 22px">'+content+'</div>'+
    '</div></div>';
  document.body.insertAdjacentHTML('beforeend',html);
}

// ─── STEP 1: BASICS ───────────────────────────────────────────────────────────
// r660 (MAP-r660): the work order is found by TYPING (WO number, customer or description) — the old list held every
// work order (4,725 on staging) by job name only, and its inline onchange had clashing quotes (it threw, so the
// customer was never filled in). The pick is kept in _wiz.proj.jobId (the work order's id) and saved as work_order_id.
function _wtWOLabel(w){
  if (!w) return '';
  // r661: WO descriptions are rich text — show words, not <p> tags
  var desc = String(w.description||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
  return [w.woNumber||'', w.customerName||'', desc.slice(0,60)].filter(Boolean).join(' · ');
}
function wtWizWOMatches(q){
  q = String(q||'').trim().toLowerCase();
  if (!q) return [];
  var words = q.split(/\s+/);
  return (DB.workOrders||[]).filter(function(w){
    var hay = ((w.woNumber||'')+' '+(w.customerName||'')+' '+(w.description||'')).toLowerCase();
    return words.every(function(x){ return hay.indexOf(x) >= 0; });
  }).sort(function(a,b){ return String(b.dateOpened||b.createdAt||'').localeCompare(String(a.dateOpened||a.createdAt||'')); }).slice(0,20);
}
function wtWizWOSearch(q){
  var box = document.getElementById('wiz-wo-results'); if (!box) return;
  var list = wtWizWOMatches(q);
  if (!String(q||'').trim()) { box.innerHTML=''; box.style.display='none'; return; }
  box.style.display='block';
  box.innerHTML = list.length ? list.map(function(w){
    return '<div class="wiz-wo-opt" data-wo="'+escHtml(w.id)+'" onclick="wtWizPickWO(this.getAttribute(\'data-wo\'))" style="padding:8px 10px;cursor:pointer;border-bottom:1px solid #eef2f6;font-size:13px">'+escHtml(_wtWOLabel(w))+'</div>';
  }).join('') : '<div style="padding:8px 10px;font-size:13px;color:#90a4ae">No work order matches</div>';
}
function wtWizPickWO(woId){
  var w = (DB.workOrders||[]).find(function(x){ return x.id===woId; });
  _wiz.proj.jobId = w ? w.id : '';
  var inp = document.getElementById('wiz-wo-search'); if (inp) inp.value = w ? _wtWOLabel(w) : '';
  var box = document.getElementById('wiz-wo-results'); if (box) { box.innerHTML=''; box.style.display='none'; }
  var clr = document.getElementById('wiz-wo-clear'); if (clr) clr.style.display = w ? '' : 'none';
  var cust = document.getElementById('wiz-cust');
  if (w && cust && w.customerName) { cust.value = w.customerName; _wiz.proj.customerName = w.customerName; }
  var nm = document.getElementById('wiz-name');
  if (w && nm && !nm.value.trim()) nm.value = w.description || w.woNumber || '';
  // r662: budget hours start from the WO's quote when it has labor hours (prod 12/25: no linked WO has any yet)
  var bh = document.getElementById('wiz-budget'), qh = wtQuoteHoursForWO(w);
  if (bh && qh && !bh.value) { bh.value = qh; _wiz.proj.budgetHours = qh; }
}
function wtQuoteHoursForWO(w){
  if (!w || !w.quoteId) return null;
  var q = (DB.quotes||[]).find(function(x){ return x.id===w.quoteId; });
  var h = q ? parseFloat(q.totalLaborHours) : NaN;
  return (h > 0) ? Math.round(h*10)/10 : null;
}
function wtWizSetShape(shape){
  _wiz.proj.shape = (shape==='commercial') ? 'commercial' : 'apartments';
  document.querySelectorAll('[data-shape]').forEach(function(el){
    var on = el.getAttribute('data-shape')===_wiz.proj.shape;
    el.style.border = '2px solid '+(on?'#1565c0':'#e0e0e0'); el.style.background = on?'#e3f2fd':'#fff';
    var h = el.firstChild; if (h) h.style.color = on?'#1565c0':'#0d1b2a';
  });
  wtWizSaveDraft();
}
function wtWizStep1() {
  var curWO = _wiz.proj.jobId ? (DB.workOrders||[]).find(function(x){ return x.id===_wiz.proj.jobId; }) : null;
  return '<h4 style="margin:0 0 20px;font-size:16px;font-weight:800">Project Basics</h4>'+
    '<div style="margin-bottom:14px"><label class="wiz-label">PROJECT NAME *</label>'+
      '<input id="wiz-name" class="form-control" placeholder="e.g. Smith Properties Phase 2" value="'+escHtml(_wiz.proj.name||'')+'"></div>'+
    '<div style="margin-bottom:14px;position:relative"><label class="wiz-label" for="wiz-wo-search">LINK TO WORK ORDER <span style="font-weight:400;text-transform:none">(optional — the techs on that work order see this project)</span></label>'+
      '<div style="display:flex;gap:6px"><input id="wiz-wo-search" class="form-control" autocomplete="off" placeholder="Type a WO number, customer or description" value="'+escHtml(_wtWOLabel(curWO))+'" oninput="_wiz.proj.jobId=\'\';wtWizWOSearch(this.value)">'+
      '<button type="button" id="wiz-wo-clear" class="btn btn-outline btn-sm" style="'+(curWO?'':'display:none')+'" onclick="wtWizPickWO(\'\')">Clear</button></div>'+
      '<div id="wiz-wo-results" style="display:none;position:absolute;left:0;right:0;z-index:5;max-height:260px;overflow-y:auto;background:#fff;border:1px solid #c9d1dc;border-radius:6px;box-shadow:0 6px 18px rgba(16,42,80,.12)"></div></div>'+
    '<div style="margin-bottom:20px"><label class="wiz-label">CUSTOMER NAME</label>'+
      '<input id="wiz-cust" class="form-control" placeholder="Customer / Property name" value="'+escHtml(_wiz.proj.customerName||'')+'"></div>'+
    // r662 (MAP-r662): dates drive the list's On track / Behind; budget hours are internal (team copy + list)
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:14px">'+
      '<div><label class="wiz-label" for="wiz-start">START DATE</label><input id="wiz-start" type="date" class="form-control" value="'+escHtml(_wiz.proj.startDate||'')+'"></div>'+
      '<div><label class="wiz-label" for="wiz-target">TARGET FINISH</label><input id="wiz-target" type="date" class="form-control" value="'+escHtml(_wiz.proj.targetDate||'')+'"></div>'+
      '<div><label class="wiz-label" for="wiz-budget">BUDGET HOURS <span style="font-weight:400;text-transform:none">(internal)</span></label><input id="wiz-budget" type="number" min="0" step="0.5" class="form-control" placeholder="From the quote, or type" value="'+escHtml(_wiz.proj.budgetHours!=null?String(_wiz.proj.budgetHours):'')+'"></div>'+
    '</div>'+
    '<div style="margin-bottom:14px"><label class="wiz-label">JOB TYPE — HOW IS THE WORK LAID OUT?</label>'+
      '<div style="display:flex;gap:10px">'+
        [['apartments','Apartments','Buildings → floors → units. Pick a unit type and its items are made for you.'],
         ['commercial','Commercial','Buildings → floors → areas you name. You type how many of each item.']].map(function(t){
          var s=(_wiz.proj.shape||'apartments')===t[0];
          return '<button type="button" data-shape="'+t[0]+'" onclick="wtWizSetShape(\''+t[0]+'\')" '+
            'style="flex:1;text-align:left;padding:14px;border:2px solid '+(s?'#1565c0':'#e0e0e0')+';border-radius:10px;cursor:pointer;background:'+(s?'#e3f2fd':'#fff')+'">'+
            '<div style="font-size:15px;font-weight:800;color:'+(s?'#1565c0':'#0d1b2a')+';margin-bottom:4px">'+t[1]+'</div>'+
            '<div style="font-size:12px;color:#546e7a;line-height:1.4">'+t[2]+'</div></button>';
        }).join('')+
      '</div></div>'+
    '<div style="margin-bottom:24px"><label class="wiz-label">PROJECT TYPE</label>'+
      '<div style="display:flex;gap:10px">'+
        [['multi','🏘 Multi-Building','Multiple buildings on one project'],
         ['single','🏠 Single Building','One building or structure']].map(function(t){
          var s=_wiz.proj.structureType===t[0];
          return '<div onclick="document.querySelectorAll(\'[data-pt]\').forEach(function(e){e.style.border=\'2px solid #e0e0e0\';e.style.background=\'#fff\'});this.style.border=\'2px solid #1565c0\';this.style.background=\'#e3f2fd\';_wiz.proj.structureType=\''+t[0]+'\'" data-pt="'+t[0]+'" '+
            'style="flex:1;padding:14px;border:2px solid '+(s?'#1565c0':'#e0e0e0')+';border-radius:10px;cursor:pointer;background:'+(s?'#e3f2fd':'#fff')+'">'+
            '<div style="font-size:15px;margin-bottom:4px">'+t[1]+'</div>'+
            '<div style="font-size:11px;color:#546e7a">'+t[2]+'</div></div>';
        }).join('')+
      '</div></div>'+
    '<div style="display:flex;justify-content:flex-end">'+
      '<button class="btn btn-primary" onclick="wtWizNext(1)">Next → Buildings</button></div>';
}

// ─── STEP 2: BUILDINGS ────────────────────────────────────────────────────────
function wtWizStep2() {
  if (!_wiz.buildings.length) {
    _wiz.buildings=[{ id:'b_'+Date.now(), name:'Building 1', type:'residential', floors:[] }];
  }
  var types=wtGetBuildingTypes();
  return '<h4 style="margin:0 0 6px;font-size:16px;font-weight:800">Buildings</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 4px">Name each building exactly as it appears on the plans — your team will use these names to navigate the job.</p>'+
    '<p style="font-size:12px;color:#1565c0;margin:0 0 16px;cursor:pointer" onclick="wtOpenBuildingTypeManager()">⚙ Manage building types</p>'+
    '<div id="wiz-s2-list">'+wtWizS2Render()+'</div>'+
    '<button onclick="wtWizS2Add()" style="font-size:13px;color:#1565c0;background:#e3f2fd;border:2px dashed #90caf9;border-radius:10px;cursor:pointer;padding:12px;width:100%;font-weight:700;margin-bottom:24px">+ Add Building</button>'+
    '<div style="display:flex;justify-content:space-between">'+
      '<button class="btn btn-outline" onclick="_wiz.step=1;wtShowWizard()">← Back</button>'+
      '<button class="btn btn-primary" onclick="wtWizNext(2)">Next → Rooms</button></div>';
}

function wtWizS2Render() {
  var types=wtGetBuildingTypes();
  return _wiz.buildings.map(function(b,bi){
    var typeOpts=types.map(function(t){
      return '<option value="'+t.id+'"'+(b.type===t.id?' selected':'')+'>'+escHtml(t.label)+'</option>';
    }).join('');
    return '<div style="display:flex;align-items:center;gap:10px;padding:12px;border:1px solid #e0e0e0;border-radius:10px;margin-bottom:8px;background:#fff">'+
      '<input value="'+escHtml(b.name)+'" oninput="_wiz.buildings['+bi+'].name=this.value" '+
        'placeholder="e.g. North Tower, Clubhouse" '+
        'aria-label="Building name" style="flex:1 1 220px;min-width:0;font-size:14px;font-weight:700;border:none;border-bottom:2px solid #1565c0;padding:4px 0;background:transparent;color:#0d1b2a">'+
      '<select aria-label="Building type" oninput="_wiz.buildings['+bi+'].type=this.value" style="flex:none;width:auto;max-width:45%;font-size:12px;padding:6px 8px;border:1px solid #e0e0e0;border-radius:6px">'+typeOpts+'</select>'+   // r660: the global select width:100% squeezed the name box to nothing
      (_wiz.buildings.length>1
        ?'<button onclick="_wiz.buildings.splice('+bi+',1);document.getElementById(\'wiz-s2-list\').innerHTML=wtWizS2Render()" '+
          'style="padding:5px 10px;font-size:12px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">✕</button>'
        :'')+
    '</div>';
  }).join('');
}

function wtWizS2Add() {
  _wiz.buildings.push({ id:'b_'+Date.now(), name:'Building '+(_wiz.buildings.length+1), type:'residential', floors:[] });
  var el=document.getElementById('wiz-s2-list'); if(el) el.innerHTML=wtWizS2Render();
}

// ─── STEP 3: FLOOR & ROOM ROSTER ─────────────────────────────────────────────
// r662: building tabs + floor tabs + name row — one copy for both job types
function _wtWizS3Head(b, fl) {
  return ''+
    // Building tabs (only if multi-building)
    (_wiz.buildings.length>1
      ?'<div style="display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap">'+
          _wiz.buildings.map(function(bd,i){
            var a=i===_wiz.s3bldg;
            return '<button onclick="_wiz.s3bldg='+i+';_wiz.s3floor=0;wtWizRefreshStep3()" '+
              'style="padding:6px 14px;font-size:12px;font-weight:700;border:2px solid '+(a?'#1565c0':'#e0e0e0')+';border-radius:8px;background:'+(a?'#1565c0':'#fff')+';color:'+(a?'#fff':'#546e7a')+';cursor:pointer">'+
              escHtml(bd.name)+'</button>';
          }).join('')+
        '</div>' : '')+

    // Floor tabs
    '<div style="display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap;align-items:center">'+
      b.floors.map(function(f,i){
        var a=i===_wiz.s3floor;
        var done=f.rooms.length>0&&f.rooms.every(function(r){ return r.unitType; });
        return '<button onclick="_wiz.s3floor='+i+';wtWizRefreshStep3()" '+
          'style="padding:5px 14px;font-size:12px;font-weight:700;border:2px solid '+(a?'#1565c0':done?'#2e7d32':'#e0e0e0')+';border-radius:20px;background:'+(a?'#1565c0':done?'#e8f5e9':'#fff')+';color:'+(a?'#fff':done?'#2e7d32':'#546e7a')+';cursor:pointer">'+
          escHtml(f.name)+
          ' <span style="font-size:10px;opacity:.8">('+f.rooms.length+')</span>'+
          (done?' ✓':'')+
        '</button>';
      }).join('')+
      '<button onclick="wtWizS3AddFloor()" '+
        'style="padding:5px 12px;font-size:12px;border:2px dashed #ccc;border-radius:20px;background:#fff;color:#546e7a;cursor:pointer">+ Floor</button>'+
      (b.floors.length>1
        ?'<button onclick="wtWizS3DeleteFloor()" style="padding:5px 8px;font-size:11px;border:1px solid #ffcdd2;border-radius:20px;background:#fff;color:#c62828;cursor:pointer" title="Delete this floor">🗑</button>'
        :'')+
    '</div>'+

    // Building + Floor name row
    '<div style="display:flex;align-items:center;gap:16px;margin-bottom:14px;flex-wrap:wrap">'+
      '<div style="display:flex;align-items:center;gap:6px">'+
        '<span style="font-size:11px;color:#90a4ae;font-weight:700">BUILDING:</span>'+
        '<input id="wiz-bld-name" value="'+escHtml(b.name)+'" '+
          'oninput="_wiz.buildings[_wiz.s3bldg].name=this.value;wtWizSaveDraft();var tabs=document.querySelectorAll(\'[data-bldg-tab]\');if(tabs[_wiz.s3bldg])tabs[_wiz.s3bldg].textContent=this.value||(\'Building \'+(+_wiz.s3bldg+1))" '+
          'style="font-size:14px;font-weight:700;border:none;border-bottom:2px solid #1565c0;padding:4px 0;background:transparent;color:#0d1b2a;width:180px" placeholder="Building name">'+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:6px">'+
        '<span style="font-size:11px;color:#90a4ae;font-weight:700">FLOOR:</span>'+
        '<input id="wiz-fl-name" value="'+escHtml(fl.name)+'" '+
          'oninput="_wiz.buildings[_wiz.s3bldg].floors[_wiz.s3floor].name=this.value;wtWizSaveDraft()" '+
          'style="font-size:14px;font-weight:700;border:none;border-bottom:2px solid #e0e0e0;padding:4px 0;background:transparent;color:#0d1b2a;width:120px" placeholder="Floor name">'+
      '</div>'+
    '</div>';
}

function wtWizStep3() {
  if (!_wiz.buildings.length) { _wiz.step=2; wtShowWizard(); return ''; }
  _wiz.s3bldg = Math.max(0,Math.min(_wiz.s3bldg,_wiz.buildings.length-1));
  var b = _wiz.buildings[_wiz.s3bldg];
  if (!b.floors) b.floors=[];
  if (!b.floors.length) b.floors.push({ id:'f_'+Date.now(), name:'Floor 1', floorNum:1, rooms:[] });
  _wiz.s3floor = Math.max(0,Math.min(_wiz.s3floor,b.floors.length-1));
  var fl = b.floors[_wiz.s3floor];
  if (_wiz.proj.shape === 'commercial') return wtWizStep3Commercial(b, fl);   // r662
  var untyped = fl.rooms.filter(function(r){ return !r.unitType; }).length;

  return '<h4 style="margin:0 0 4px;font-size:16px;font-weight:800">Floor & Room Setup</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 14px">Generate room numbers from your plans, then tap to assign each room\'s type.</p>'+

    _wtWizS3Head(b, fl)+   // r662: shared with the Commercial areas step

    // Generate bar — refreshable div
    '<div id="wiz-gen-bar">'+wtWizGenBarHtml(fl)+'</div>'+

    // Roster
    '<div id="wiz-roster-wrap">'+wtWizRosterHtml()+'</div>'+

    // Footer
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-wrap:wrap;gap:8px">'+
      '<button onclick="wtWizRosterAddRoom()" '+
        'style="padding:8px 16px;font-size:13px;color:#2e7d32;background:#e8f5e9;border:2px dashed #a5d6a7;border-radius:8px;cursor:pointer;font-weight:700">+ Add Room</button>'+
      '<div style="display:flex;gap:8px">'+
        '<button onclick="wtWizSetAllModal()" '+
          'style="padding:8px 14px;font-size:12px;border:1px solid #1565c0;border-radius:8px;background:#e3f2fd;color:#1565c0;cursor:pointer;font-weight:600">Set All →</button>'+
        '<button onclick="wtWizCopyFloorModal()" '+
          'style="padding:8px 14px;font-size:12px;border:1px solid #e0e0e0;border-radius:8px;background:#fff;cursor:pointer">📋 Copy Floor</button>'+
        (_wiz.buildings.length>1
          ?'<button onclick="wtWizCopyBuildingModal()" '+
            'style="padding:8px 14px;font-size:12px;border:1px solid #7b1fa2;border-radius:8px;background:#f3e5f5;color:#7b1fa2;cursor:pointer;font-weight:600">🏗 Copy Building →</button>'
          :'')+
      '</div>'+
    '</div>'+

    // Building completion overview
    '<div id="wiz-bldg-progress">'+wtWizBldgProgress()+'</div>'+   // r661: redrawn on each type tap

    '<div style="display:flex;justify-content:space-between;margin-top:12px">'+
      '<button class="btn btn-outline" onclick="_wiz.step=2;wtShowWizard()">← Back</button>'+
      '<button class="btn btn-primary" onclick="wtWizNext(3)">Next → Systems</button></div>';
}

function wtWizRosterHtml() {
  setTimeout(function(){ var _pg=document.getElementById('wiz-bldg-progress'); if(_pg) _pg.innerHTML=wtWizBldgProgress(); }, 0);   // r671 (Story 10): stayed "0/50 typed" after Set All
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if (!fl) return '';
  if (!fl.rooms.length) return '<div style="padding:30px;text-align:center;color:#90a4ae;border:1px solid #e0e0e0;border-radius:10px">'+
    'No rooms yet — use Quick Generate above or add rooms one by one below.</div>';

  var typeHdrs = WT_UNIT_DEF.map(function(t){
    return '<th style="text-align:center;padding:6px 4px;font-size:10px;font-weight:700;color:'+t.color+';min-width:38px">'+t.short+'</th>';
  }).join('');

  var rows = fl.rooms.map(function(r,ri){
    var typeCells = WT_UNIT_DEF.map(function(t){
      var sel = r.unitType===t.id;
      return '<td style="text-align:center;padding:4px 2px">'+
        '<button onclick="wtWizSetType('+ri+',\''+t.id+'\')" '+
          'title="'+t.id+'" '+
          'style="width:34px;height:28px;border:2px solid '+(sel?t.color:'#e0e0e0')+';border-radius:6px;'+
          'background:'+(sel?t.color:'#fff')+';color:'+(sel?'#fff':t.color)+';'+
          'font-size:10px;font-weight:800;cursor:pointer;transition:all .1s">'+
          t.short+
        '</button></td>';
    }).join('');

    return '<tr style="background:'+(r.unitType?'#fff':'#fffde7')+'" id="wiz-row-'+ri+'">'+
      '<td style="padding:6px 8px;font-size:11px;color:#90a4ae;text-align:right;width:30px">'+(ri+1)+'</td>'+
      '<td style="padding:4px 6px;width:100px">'+
        '<input value="'+escHtml(r.number)+'" '+
          'oninput="_wiz.buildings[_wiz.s3bldg].floors[_wiz.s3floor].rooms['+ri+'].number=this.value" '+
          'style="width:100%;padding:5px 7px;border:1px solid '+(r.number?'#e0e0e0':'#f57c00')+';border-radius:6px;font-size:13px;font-weight:700;color:#0d1b2a;box-sizing:border-box">'+
      '</td>'+
      typeCells+
      '<td style="padding:4px 6px;width:32px">'+
        '<button onclick="wtWizDeleteRoom('+ri+')" '+
          'style="width:28px;height:28px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer;font-size:12px">✕</button>'+
      '</td>'+
    '</tr>';
  }).join('');

  return '<div style="overflow-x:auto;border:1px solid #e0e0e0;border-radius:10px">'+
    '<table style="width:100%;border-collapse:collapse;min-width:500px">'+
      '<thead><tr style="background:#f5f7fa">'+
        '<th style="width:30px"></th>'+
        '<th style="text-align:left;padding:8px 6px;font-size:11px;font-weight:700;color:#546e7a;width:100px">ROOM #</th>'+
        typeHdrs+
        '<th style="width:32px"></th>'+
      '</tr></thead>'+
      '<tbody>'+rows+'</tbody>'+
    '</table>'+
  '</div>';
}

function wtWizSetType(ri, typeId) {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if (!fl||!fl.rooms[ri]) return;
  fl.rooms[ri].unitType = fl.rooms[ri].unitType===typeId ? null : typeId;
  // Re-render just the row for performance
  var row = document.getElementById('wiz-row-'+ri);
  if (row) {
    var t = wtUnitDef(fl.rooms[ri].unitType);
    row.style.background = fl.rooms[ri].unitType ? '#fff' : '#fffde7';
    var btns = row.querySelectorAll('button[title]');
    btns.forEach(function(btn){
      var tid = btn.getAttribute('title');
      var td = wtUnitDef(tid);
      var sel = fl.rooms[ri].unitType === tid;
      btn.style.border = '2px solid '+(sel?td.color:'#e0e0e0');
      btn.style.background = sel?td.color:'#fff';
      btn.style.color = sel?'#fff':td.color;
    });
  }
  // r661: the "N/M typed" summary follows each tap (it stayed at 0/4)
  var _pg = document.getElementById('wiz-bldg-progress'); if (_pg) _pg.innerHTML = wtWizBldgProgress();
  // Auto-save after type assignment
  clearTimeout(wtWizSetType._t);
  wtWizSetType._t = setTimeout(wtWizSaveDraft, 800);
}


// Live preview of generated room numbers

// ─── GENERATE BAR HELPERS ─────────────────────────────────────────────────────
function wtWizParseRoom(s) {
  s = (s||'').trim();
  var m = s.match(/^([^0-9]*)(\d+)([^0-9]*)$/);
  return m ? { prefix:m[1], num:parseInt(m[2]), digits:m[2].length, suffix:m[3] } : null;
}

function wtWizGenPreview2(firstVal, lastVal, sfx) {
  sfx = sfx||'';
  var f = wtWizParseRoom(firstVal);
  if (!f) return firstVal ? '<span style="color:#c62828">Invalid room number</span>' : '';
  var l = wtWizParseRoom(lastVal);
  if (!l) l = f;
  var start=f.num, end=l.num;
  if (end < start) return '<span style="color:#c62828">Last must be &ge; First</span>';
  var count = end-start+1;
  if (count > 200) return '<span style="color:#c62828">Max 200 rooms ('+count+' selected)</span>';
  var digits = Math.max(f.digits, l.digits);
  var pfx=f.prefix, sfxAll=f.suffix+sfx;
  function fmt(n){ return pfx+String(n).padStart(digits,'0')+sfxAll; }
  var preview;
  if (count<=5) {
    var arr=[]; for(var i=0;i<count;i++) arr.push(fmt(start+i));
    preview = arr.join(', ');
  } else {
    preview = fmt(start)+', '+fmt(start+1)+', ..., '+fmt(end);
  }
  return '&#x1F50D; <span style="color:#0d1b2a;font-family:monospace">'+
    escHtml(preview)+'</span> &nbsp;<span style="color:#546e7a">('+count+
    ' room'+(count>1?'s':'')+')</span>';
}

function wtWizUpdatePreview2() {
  var first=(document.getElementById('wiz-first')||{}).value||'';
  var last =(document.getElementById('wiz-last') ||{}).value||'';
  var sfx  =(document.getElementById('wiz-sfx2') ||{}).value||'';
  var el=document.getElementById('wiz-gen-preview2');
  if(el) el.innerHTML=wtWizGenPreview2(first,last,sfx);
}

function wtWizGenBarHtml(fl) {
  var hasRooms = fl && fl.rooms && fl.rooms.length > 0;
  var firstVal = hasRooms ? fl.rooms[0].number : '101';
  var lastVal  = hasRooms ? fl.rooms[fl.rooms.length-1].number : '125';
  return '<div style="background:#f5f7fa;border-radius:10px;padding:14px 16px">'+
    '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px">&#x26A1; Generate Room Numbers</div>'+
    '<div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:8px">'+
      '<div>'+
        '<label style="font-size:11px;color:#546e7a;font-weight:700;display:block;margin-bottom:4px">FIRST ROOM</label>'+
        '<input id="wiz-first" value="'+escHtml(firstVal)+'" oninput="wtWizUpdatePreview2()" '+
          'placeholder="e.g. 1001" '+
          'style="width:90px;padding:8px 10px;border:2px solid #1565c0;border-radius:8px;font-size:16px;font-weight:700;text-align:center;color:#0d1b2a">'+
      '</div>'+
      '<div style="font-size:22px;color:#90a4ae;padding-bottom:4px">&#x2192;</div>'+
      '<div>'+
        '<label style="font-size:11px;color:#546e7a;font-weight:700;display:block;margin-bottom:4px">LAST ROOM</label>'+
        '<input id="wiz-last" value="'+escHtml(lastVal)+'" oninput="wtWizUpdatePreview2()" '+
          'placeholder="e.g. 1025" '+
          'style="width:90px;padding:8px 10px;border:2px solid #1565c0;border-radius:8px;font-size:16px;font-weight:700;text-align:center;color:#0d1b2a">'+
      '</div>'+
      '<div>'+
        '<label style="font-size:11px;color:#546e7a;font-weight:700;display:block;margin-bottom:4px">SUFFIX <span style="font-weight:400;text-transform:none">(optional)</span></label>'+
        '<input id="wiz-sfx2" oninput="wtWizUpdatePreview2()" '+
          'placeholder="e.g. A" '+
          'style="width:65px;padding:8px 10px;border:1px solid #e0e0e0;border-radius:8px;font-size:14px;text-align:center">'+
      '</div>'+
      '<button onclick="wtWizGenRooms2()" class="btn btn-primary" style="flex-shrink:0;height:38px">'+
        (hasRooms ? '&#x21BB; Regenerate' : '&#x25B6; Generate')+
      '</button>'+
    '</div>'+
    '<div id="wiz-gen-preview2" style="font-size:12px;font-weight:600;min-height:18px">'+
      wtWizGenPreview2(firstVal, lastVal, '')+
    '</div>'+
    (hasRooms
      ? '<div style="border-top:1px solid #e0e0e0;margin-top:12px;padding-top:12px">'+
          '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px">Modify Existing Room Numbers</div>'+
          '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">'+
            '<div style="display:flex;align-items:center;gap:6px">'+
              '<span style="font-size:12px;color:#546e7a;font-weight:600">Add Prefix:</span>'+
              '<input id="mod-pfx" placeholder="e.g. A" style="width:65px;padding:5px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:13px;text-align:center">'+
              '<button onclick="wtWizApplyPrefix()" class="btn btn-outline btn-sm">Apply to All</button>'+
            '</div>'+
            '<div style="display:flex;align-items:center;gap:6px">'+
              '<span style="font-size:12px;color:#546e7a;font-weight:600">Add Suffix:</span>'+
              '<input id="mod-sfx" placeholder="e.g. A" style="width:65px;padding:5px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:13px;text-align:center">'+
              '<button onclick="wtWizApplySuffix()" class="btn btn-outline btn-sm">Apply to All</button>'+
            '</div>'+
          '</div>'+
          '<div style="font-size:11px;color:#e65100;margin-top:8px">'+
            '&#x26A0; Regenerate replaces all '+fl.rooms.length+' rooms but preserves types for matching numbers.'+
          '</div>'+
        '</div>'
      : '')+
  '</div>';
}

function wtWizGenRooms2() {
  var first=((document.getElementById('wiz-first')||{}).value||'').trim();
  var last =((document.getElementById('wiz-last') ||{}).value||'').trim();
  var sfx  = (document.getElementById('wiz-sfx2') ||{}).value||'';
  if (!first) { showToast('Enter the first room number','warning'); return; }
  var f=wtWizParseRoom(first);
  var l=last?wtWizParseRoom(last):f;
  if (!f) { showToast('Invalid format — enter something like 101 or A101','warning'); return; }
  if (!l) l=f;
  var start=f.num, end=l.num;
  if (end<start) { showToast('Last Room must be >= First Room','warning'); return; }
  var count=end-start+1;
  if (count>200) { showToast('Maximum 200 rooms per floor','warning'); return; }
  var digits=Math.max(f.digits,l.digits);
  var prefix=f.prefix, suffix=f.suffix+sfx;
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if (!fl) return;
  var oldTypes={};
  (fl.rooms||[]).forEach(function(r){ if(r.unitType) oldTypes[r.number]=r.unitType; });
  var rooms=[];
  for (var i=0;i<count;i++) {
    var num=start+i;
    var rnum=prefix+String(num).padStart(digits,'0')+suffix;
    rooms.push({ id:'r_'+Date.now()+'_'+i, number:rnum, unitType:oldTypes[rnum]||null });
  }
  fl.rooms=rooms;
  wtWizSaveDraft();
  wtWizRefreshStep3();   // r660: redraw the whole step — the floor tabs kept saying "Floor 1 (0)" after rooms were generated
}

function wtWizApplyPrefix() {
  var pfx=(document.getElementById('mod-pfx')||{}).value||'';
  if (!pfx.trim()) { showToast('Enter a prefix to apply','warning'); return; }
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if(!fl||!fl.rooms.length) return;
  fl.rooms.forEach(function(r){ r.number=pfx+r.number; });
  var el=document.getElementById('wiz-roster-wrap'); if(el) el.innerHTML=wtWizRosterHtml();
  var bar=document.getElementById('wiz-gen-bar'); if(bar) bar.innerHTML=wtWizGenBarHtml(fl);
  wtWizSaveDraft();
  showToast('Prefix "'+pfx+'" added to all '+fl.rooms.length+' rooms','success');
}

function wtWizApplySuffix() {
  var sfx=(document.getElementById('mod-sfx')||{}).value||'';
  if (!sfx.trim()) { showToast('Enter a suffix to apply','warning'); return; }
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if(!fl||!fl.rooms.length) return;
  fl.rooms.forEach(function(r){ r.number=r.number+sfx; });
  var el=document.getElementById('wiz-roster-wrap'); if(el) el.innerHTML=wtWizRosterHtml();
  var bar=document.getElementById('wiz-gen-bar'); if(bar) bar.innerHTML=wtWizGenBarHtml(fl);
  wtWizSaveDraft();
  showToast('Suffix "'+sfx+'" added to all '+fl.rooms.length+' rooms','success');
}

// Shims for old function names
function wtWizGenPreview()  { return ''; }
function wtWizUpdatePreview() {}
function wtWizGenRooms()    { wtWizGenRooms2(); }


function wtWizRosterAddRoom() {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if (!fl) return;
  fl.rooms.push({ id:'r_'+Date.now(), number:'', unitType:null });
  wtWizSaveDraft();
  var el=document.getElementById('wiz-roster-wrap');
  if(el) el.innerHTML=wtWizRosterHtml();
  // Focus the new room number input
  setTimeout(function(){
    var inputs=document.querySelectorAll('#wiz-roster-wrap input');
    if(inputs.length) inputs[inputs.length-1].focus();
  },80);
}

function wtWizDeleteRoom(ri) {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if (!fl) return;
  fl.rooms.splice(ri,1);
  wtWizSaveDraft();
  var el=document.getElementById('wiz-roster-wrap');
  if(el) el.innerHTML=wtWizRosterHtml();
}

function wtWizS3AddFloor() {
  var b=_wiz.buildings[_wiz.s3bldg]; if(!b) return;
  var n=b.floors.length+1;
  b.floors.push({ id:'f_'+Date.now(), name:'Floor '+n, floorNum:n, rooms:[] });
  _wiz.s3floor=b.floors.length-1;
  wtWizSaveDraft();
  wtWizRefreshStep3();
}

async function wtWizS3DeleteFloor() {
  var b=_wiz.buildings[_wiz.s3bldg]; if(!b||b.floors.length<=1) return;
  if (!(await showConfirm('Delete "'+b.floors[_wiz.s3floor].name+'"? All rooms on this floor will be removed.', { title:'Delete floor', okLabel:'Delete', danger:true }))) return;   // r369: in-app dialog
  b.floors.splice(_wiz.s3floor,1);
  _wiz.s3floor=Math.max(0,_wiz.s3floor-1);
  wtWizRefreshStep3();
}

function wtWizRefreshStep3() {
  var e=document.getElementById('wt-wizard-modal'); if(e) e.remove();
  wtShowWizard();
}

// Set All — assign one type to all unassigned rooms on current floor
function wtWizSetAllModal() {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if(!fl) return;
  var untyped=fl.rooms.filter(function(r){ return !r.unitType; }).length;
  var html='<div class="modal-overlay open" id="wt-setall-modal" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>Set Type</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-setall-modal\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Apply a type to rooms on this floor:</p>'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">'+
          WT_UNIT_DEF.map(function(t){
            return '<button onclick="wtWizDoSetAll(\''+t.id+'\',false)" '+
              'style="padding:10px 16px;font-size:13px;font-weight:700;border:2px solid '+t.color+';border-radius:8px;background:'+t.bg+';color:'+t.color+';cursor:pointer">'+t.id+'</button>';
          }).join('')+
        '</div>'+
        (untyped<fl.rooms.length
          ?'<div style="border-top:1px solid #f0f0f0;padding-top:12px">'+
              '<p style="font-size:12px;color:#546e7a;margin:0 0 10px">Or set ONLY the '+untyped+' unassigned rooms:</p>'+
              '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
                WT_UNIT_DEF.map(function(t){
                  return '<button onclick="wtWizDoSetAll(\''+t.id+'\',true)" '+
                    'style="padding:8px 12px;font-size:12px;font-weight:700;border:2px solid '+t.color+';border-radius:8px;background:#fff;color:'+t.color+';cursor:pointer">'+t.id+' (unassigned only)</button>';
                }).join('')+
              '</div></div>'
          :'')+
      '</div></div></div>';
  var e=document.getElementById('wt-setall-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend',html);
}

function wtWizDoSetAll(typeId, unassignedOnly) {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if(!fl) return;
  fl.rooms.forEach(function(r){
    if (!unassignedOnly || !r.unitType) r.unitType=typeId;
  });
  document.getElementById('wt-setall-modal').remove();
  wtWizSaveDraft();
  var el=document.getElementById('wiz-roster-wrap');
  if(el) el.innerHTML=wtWizRosterHtml();
}

// r667 (Story 9): Copy Floor copied unit numbers exactly (floor 2 came out 101–106) and renumbering afterwards wiped the
// unit types. Renumber while copying: the floor part of each number follows the target floor (101 on Floor 1 → 201 on
// Floor 2, 1203 on Floor 12 → 1303 on Floor 13). Numbers that don't start with the source floor's number stay as they are.
function wtRenumberForFloor(num, srcFloor, dstFloor) {
  var m = /^(\D*)(\d+)(\D*)$/.exec(String(num == null ? '' : num));
  var sf = String(srcFloor || ''), df = String(dstFloor || '');
  if (!m || !sf || !df) return num;
  var digits = m[2];
  if (digits.indexOf(sf) !== 0 || digits.length - sf.length < 2) return num;
  return m[1] + df + digits.slice(sf.length) + m[3];
}
function _wtFloorNum(f, idx) { return (f && (f.floorNum || f.floor_number)) || (idx + 1); }
function _wtCopyRoomsTo(srcRooms, srcNum, dstNum, renumber) {
  return srcRooms.map(function(r){
    var c = Object.assign({}, r, { id:'r_'+Date.now()+'_'+Math.random() });
    if (renumber && c.number != null) c.number = wtRenumberForFloor(c.number, srcNum, dstNum);
    return c;
  });
}
function _wtRenumberBoxHTML(id) {
  return '<label style="display:flex;align-items:center;gap:8px;margin:0 0 12px;font-size:13px;font-weight:600;color:#0d1b2a;cursor:pointer">'+
    '<input type="checkbox" id="'+id+'" checked style="width:16px;height:16px"> Renumber units for each floor (101 → 201) — unit types are kept</label>';
}
// Copy Floor — copy current floor's room roster to other floors
function wtWizCopyFloorModal() {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if(!fl||!fl.rooms.length) { showToast('Add rooms to this floor first','warning'); return; }
  var otherFloors=b.floors.filter(function(f,i){ return i!==_wiz.s3floor; });
  var html='<div class="modal-overlay open" id="wt-cpfl-modal" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>📋 Copy Floor</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-cpfl-modal\').remove()">✕</button></div>'+
      '<div class="modal-body">'+
        '<p style="font-size:13px;color:#546e7a;margin:0 0 4px">Copy <strong>'+escHtml(fl.name)+'</strong> ('+fl.rooms.length+' rooms) to:</p>'+
        _wtRenumberBoxHTML('cp-renum')+
        (otherFloors.length
          ?'<div style="margin-bottom:14px">'+
              otherFloors.map(function(f){
                return '<label style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0f0f0;cursor:pointer">'+
                  '<input type="checkbox" data-fid="'+f.id+'" style="width:16px;height:16px">'+
                  '<span style="font-size:13px;font-weight:600">'+escHtml(f.name)+'</span>'+
                  '<span style="font-size:11px;color:#90a4ae">('+f.rooms.length+' rooms)</span>'+
                '</label>';
              }).join('')+
            '</div>'
          :'<p style="color:#90a4ae;font-size:13px">No other floors yet.</p>')+
        '<div style="border-top:1px solid #f0f0f0;padding-top:12px;margin-bottom:12px">'+
          '<label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">ALSO CREATE NEW FLOORS:</label>'+
          '<input id="cp-new" type="number" min="0" value="0" style="width:60px;padding:6px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:13px;text-align:center">'+
          '<span style="font-size:12px;color:#546e7a;margin-left:8px">additional floors</span>'+
        '</div>'+
        '<button class="btn btn-primary" style="width:100%" onclick="wtWizDoCopyFloor()">📋 Copy</button>'+
      '</div></div></div>';
  var e=document.getElementById('wt-cpfl-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend',html);
}

function wtWizDoCopyFloor() {
  var b=_wiz.buildings[_wiz.s3bldg], fl=b&&b.floors[_wiz.s3floor];
  if(!fl) return;
  var srcRooms=JSON.parse(JSON.stringify(fl.rooms));
  var copyCount=0;
  var renum=!!(document.getElementById('cp-renum')||{}).checked, srcNum=_wtFloorNum(fl, _wiz.s3floor);
  // Copy to checked floors
  document.querySelectorAll('#wt-cpfl-modal [data-fid]:checked').forEach(function(cb){
    var fid=cb.getAttribute('data-fid');
    var target=b.floors.find(function(f){ return f.id===fid; });
    if(target){
      target.rooms=_wtCopyRoomsTo(srcRooms, srcNum, _wtFloorNum(target, b.floors.indexOf(target)), renum);
      copyCount++;
    }
  });
  // Create new floors
  var newCount=parseInt((document.getElementById('cp-new')||{}).value)||0;
  for(var i=0;i<newCount;i++){
    var n=b.floors.length+1;
    b.floors.push({
      id:'f_'+Date.now()+'_'+i, name:'Floor '+n, floorNum:n,
      rooms:_wtCopyRoomsTo(srcRooms, srcNum, n, renum)
    });
    copyCount++;
  }
  document.getElementById('wt-cpfl-modal').remove();
  wtWizSaveDraft();
  wtWizRefreshStep3();
  showToast('📋 Floor copied to '+copyCount+' floor'+(copyCount>1?'s':''),'success');
}


// ─── COPY BUILDING (wizard) ────────────────────────────────────────────────────
function wtWizCopyBuildingModal() {
  var srcIdx = _wiz.s3bldg;
  var src = _wiz.buildings[srcIdx];
  if (!src) return;
  var totalRooms = (src.floors||[]).reduce(function(s,f){ return s+(f.rooms||[]).length; },0);
  if (!totalRooms) { showToast('This building has no rooms to copy','warning'); return; }

  var targets = _wiz.buildings.filter(function(b,i){ return i!==srcIdx; });
  var html = '<div class="modal-overlay open" id="wt-cpbldg-modal" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>&#x1F3D7; Copy Building</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-cpbldg-modal\').remove()">&#x2715;</button></div>'+
      '<div class="modal-body">'+
        '<div style="padding:12px;background:#f3e5f5;border-radius:8px;margin-bottom:16px;font-size:13px;color:#7b1fa2">'+
          'Copy all floors, rooms, and type assignments from <strong>'+escHtml(src.name)+'</strong><br>'+
          '<span style="font-size:11px">('+src.floors.length+' floors &nbsp;·&nbsp; '+totalRooms+' rooms)</span>'+
        '</div>'+
        '<div style="font-size:12px;font-weight:700;color:#546e7a;margin-bottom:8px">COPY TO:</div>'+
        targets.map(function(b){
          var bRooms=(b.floors||[]).reduce(function(s,f){ return s+(f.rooms||[]).length; },0);
          return '<label style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #f0f0f0;cursor:pointer">'+
            '<input type="checkbox" data-cpbldg="'+escHtml(b.name)+'" style="width:18px;height:18px">'+
            '<div>'+
              '<div style="font-size:13px;font-weight:700">'+escHtml(b.name)+'</div>'+
              '<div style="font-size:11px;color:#90a4ae">'+
                (bRooms>0?'Currently has '+bRooms+' rooms — will be replaced':'Empty — ready to copy into')+
              '</div>'+
            '</div>'+
          '</label>';
        }).join('')+
        '<div style="margin-top:14px;padding:8px;background:#fff3e0;border-radius:6px;font-size:11px;color:#e65100">'+
          '&#x26A0; This replaces all existing floors and rooms in the selected buildings.'+
        '</div>'+
        '<button class="btn btn-primary" style="width:100%;margin-top:14px" onclick="wtWizDoCopyBuilding('+srcIdx+')">&#x1F3D7; Copy Building</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-cpbldg-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtWizDoCopyBuilding(srcIdx) {
  var srcBldg = _wiz.buildings[srcIdx];
  if (!srcBldg) return;
  var checked = document.querySelectorAll('#wt-cpbldg-modal [data-cpbldg]:checked');
  if (!checked.length) { showToast('Select at least one building to copy to','warning'); return; }

  var copyCount = 0;
  checked.forEach(function(cb){
    var targetName = cb.getAttribute('data-cpbldg');
    var targetIdx = _wiz.buildings.findIndex(function(b){ return b.name===targetName; });
    if (targetIdx < 0 || targetIdx===srcIdx) return;
    // Deep copy floors+rooms, generate fresh IDs
    _wiz.buildings[targetIdx].floors = JSON.parse(JSON.stringify(srcBldg.floors)).map(function(f){
      f.id = 'f_'+Date.now()+'_'+Math.random();
      f.rooms = f.rooms.map(function(r){
        r.id = 'r_'+Date.now()+'_'+Math.random();
        return r;
      });
      return f;
    });
    copyCount++;
  });

  document.getElementById('wt-cpbldg-modal').remove();
  wtWizSaveDraft();
  wtWizRefreshStep3();
  showToast('&#x1F3D7; Building copied to '+copyCount+' building'+(copyCount>1?'s':''),'success');
}

function wtWizBldgProgress() {
  var b=_wiz.buildings[_wiz.s3bldg]; if(!b) return '';
  var totalRooms=0, typedRooms=0;
  b.floors.forEach(function(f){
    totalRooms+=f.rooms.length;
    typedRooms+=f.rooms.filter(function(r){ return r.unitType; }).length;
  });
  if(!totalRooms) return '';
  var pct=Math.round(typedRooms/totalRooms*100);
  return '<div style="padding:10px 12px;background:#f5f7fa;border-radius:8px;margin-bottom:8px">'+
    '<div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px">'+
      '<span style="font-weight:700;color:#0d1b2a">'+escHtml(b.name)+' — '+totalRooms+' rooms across '+b.floors.length+' floor'+(b.floors.length>1?'s':'')+'</span>'+
      '<span style="font-weight:700;color:'+(pct===100?'#2e7d32':'#e65100')+'">'+typedRooms+'/'+totalRooms+' typed</span>'+
    '</div>'+
    '<div style="background:#e0e0e0;border-radius:3px;height:6px">'+
      '<div style="background:'+(pct===100?'#2e7d32':'#1565c0')+';height:6px;border-radius:3px;width:'+pct+'%;transition:width .3s"></div>'+
    '</div>'+
  '</div>';
}

// ─── STEP 4: SYSTEMS ─────────────────────────────────────────────────────────
function wtWizStep4() {
  var systems=[
    { id:'structured_wiring',  label:'Structured Wiring',  icon:'🔌', desc:'Cat6 outlets throughout' },
    { id:'wireless_ap',        label:'Wireless APs',        icon:'📡', desc:'PoE AP locations' },
    { id:'access_control',     label:'Access Control',      icon:'🚪', desc:'Readers, strikes, mag-locks' },
    { id:'deadbolts',          label:'Electronic Deadbolts',icon:'🔐', desc:'Tenant door deadbolts' },
    { id:'fiber_interbuilding',label:'Fiber Interbuilding', icon:'🔗', desc:'Building-to-MDF backbone' },
    { id:'clubhouse_av',       label:'Clubhouse AV',        icon:'🔊', desc:'Speakers, TV drops' },
    { id:'perimeter_cameras',  label:'Perimeter Cameras',   icon:'📷', desc:'Exterior cameras' },
    { id:'gate_access',        label:'Gate Access',         icon:'🏗',  desc:'Vehicle & pedestrian gates' },
  ];
  return '<h4 style="margin:0 0 6px;font-size:16px;font-weight:800">Systems</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Select all systems being installed. These determine which catalog items get generated per room.</p>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:24px">'+
      systems.map(function(s){
        var sel=_wiz.proj.systems.indexOf(s.id)>=0;
        return '<div onclick="var i=_wiz.proj.systems.indexOf(\''+s.id+'\');if(i>=0)_wiz.proj.systems.splice(i,1);else _wiz.proj.systems.push(\''+s.id+'\');this.style.border=\'2px solid \'+(i<0?\'#1565c0\':\'#e0e0e0\');this.style.background=\'\'+(i<0?\'#e3f2fd\':\'#fff\')" '+
          'style="padding:12px;border:2px solid '+(sel?'#1565c0':'#e0e0e0')+';border-radius:10px;cursor:pointer;background:'+(sel?'#e3f2fd':'#fff')+';display:flex;align-items:center;gap:10px">'+
          '<span style="font-size:20px">'+s.icon+'</span>'+
          '<div><div style="font-size:13px;font-weight:700;color:#0d1b2a">'+s.label+'</div>'+
          '<div style="font-size:11px;color:#546e7a">'+s.desc+'</div></div></div>';
      }).join('')+
    '</div>'+
    '<div style="display:flex;justify-content:space-between">'+
      '<button class="btn btn-outline" onclick="_wiz.step=3;wtShowWizard()">← Back</button>'+
      '<button class="btn btn-primary" onclick="wtWizNext(4)">Next → Review</button></div>';
}

// ─── STEP 5: REVIEW ───────────────────────────────────────────────────────────
function wtWizStep5() {
  var totalRooms=0, typedRooms=0, totalItems=0;
  var tmpls=wtGetTemplates();
  _wiz.buildings.forEach(function(b){
    b.floors.forEach(function(f){
      totalRooms+=f.rooms.length;
      f.rooms.forEach(function(r){
        if(r.unitType){ typedRooms++; }
        if (_wiz.proj.shape === 'commercial') { totalItems += wtWizAreaItemCount(r); return; }   // r662: counts, not templates
        var tpl=r.unitType?tmpls.find(function(t){ return t.unit_type===r.unitType; }):null;
        if(tpl) totalItems+=(tpl.areas||[]).reduce(function(s,a){ return s+(a.items||[]).reduce(function(s2,i){ return s2+i.qty; },0); },0);
      });
    });
  });
  var untyped=(_wiz.proj.shape === 'commercial') ? 0 : totalRooms-typedRooms;   // r662: a commercial area needs counts, not a type
  var isCom = _wiz.proj.shape === 'commercial';
  return '<h4 style="margin:0 0 6px;font-size:16px;font-weight:800">Review & Create</h4>'+
    '<p style="font-size:13px;color:#546e7a;margin:0 0 16px">Confirm everything before the wizard generates your project.</p>'+
    // Project summary
    '<div class="card" style="background:#f9fbff;margin-bottom:12px">'+
      '<div style="font-size:16px;font-weight:800;color:#0d1b2a;margin-bottom:4px">'+escHtml(_wiz.proj.name)+'</div>'+
      (_wiz.proj.customerName?'<div style="font-size:13px;color:#546e7a">'+escHtml(_wiz.proj.customerName)+'</div>':'')+
      '<div style="font-size:12px;color:#546e7a;margin-top:4px">'+(isCom?'Commercial':'Apartments')+
        (_wiz.proj.startDate?' · starts '+escHtml(_wiz.proj.startDate):'')+(_wiz.proj.targetDate?' · target '+escHtml(_wiz.proj.targetDate):' · no target date')+
        (_wiz.proj.budgetHours!=null?' · budget '+escHtml(String(_wiz.proj.budgetHours))+' h':'')+'</div>'+
    '</div>'+
    // Counts grid
    '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px">'+
      [['🏗',_wiz.buildings.length,'Buildings'],['🏢',_wiz.buildings.reduce(function(s,b){ return s+b.floors.length; },0),'Floors'],['🚪',totalRooms,isCom?'Areas':'Rooms'],['📋',(isCom?'':'~')+totalItems,'Items']].map(function(r){
        return '<div style="text-align:center;padding:12px;background:#fff;border:1px solid #e0e0e0;border-radius:8px">'+
          '<div style="font-size:11px;color:#546e7a">'+r[0]+' '+r[2]+'</div>'+
          '<div style="font-size:22px;font-weight:900;color:#0d1b2a">'+r[1]+'</div></div>';
      }).join('')+
    '</div>'+
    // Warnings
    (untyped>0
      ?'<div style="padding:12px;background:#fff3e0;border-left:4px solid #e65100;border-radius:8px;margin-bottom:12px;font-size:13px;color:#e65100">'+
          '⚠ <strong>'+untyped+' room'+(untyped>1?'s are':' is')+' untyped.</strong> Those rooms will be created without items. You can add them manually after setup.'+
        '</div>'
      :'')+
    // Building breakdown
    '<div style="margin-bottom:20px">'+
      _wiz.buildings.map(function(b){
        var bRooms=b.floors.reduce(function(s,f){ return s+f.rooms.length; },0);
        return '<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:13px">'+
          '<span style="font-weight:700">'+escHtml(b.name)+'</span>'+
          '<span style="color:#546e7a">'+b.floors.length+' floor'+(b.floors.length===1?'':'s')+' &nbsp;·&nbsp; '+bRooms+(isCom?' area':' room')+(bRooms===1?'':'s')+'</span></div>';
      }).join('')+
    '</div>'+
    '<div style="display:flex;justify-content:space-between">'+
      '<button class="btn btn-outline" onclick="_wiz.step=4;wtShowWizard()">← Back</button>'+
      '<button class="btn btn-primary" id="wiz-create-btn" onclick="wtCreateProject()">🚀 Create Project</button></div>';
}

// ─── WIZARD NAVIGATION ────────────────────────────────────────────────────────
async function wtWizNext(fromStep) {
  if (fromStep===1) {
    var name=(document.getElementById('wiz-name')||{}).value||'';
    if(!name.trim()){ showToast('Project name is required','warning'); return; }
    _wiz.proj.name=name.trim();
    /* r660: _wiz.proj.jobId is set by wtWizPickWO (typed search), not read from a list */
    _wiz.proj.customerName=(document.getElementById('wiz-cust')||{}).value||'';
    _wiz.proj.startDate=(document.getElementById('wiz-start')||{}).value||'';
    _wiz.proj.targetDate=(document.getElementById('wiz-target')||{}).value||'';
    var _bh=(document.getElementById('wiz-budget')||{}).value;
    _wiz.proj.budgetHours=(_bh===''||_bh==null||isNaN(parseFloat(_bh)))?null:parseFloat(_bh);
    if (_wiz.proj.startDate && _wiz.proj.targetDate && _wiz.proj.targetDate < _wiz.proj.startDate) { showToast('Target finish is before the start date','warning'); return; }
    if (!_wiz.proj.shape) _wiz.proj.shape='apartments';
  } else if (fromStep===2) {
    if(!_wiz.buildings.length){ showToast('Add at least one building','warning'); return; }
    // Ensure all buildings have at least one floor initialized
    _wiz.buildings.forEach(function(b){ if(!b.floors) b.floors=[]; });
  } else if (fromStep===3) {
    // Validate: at least ONE building must have rooms configured
    var anyRooms = _wiz.buildings.some(function(b){
      return b.floors && b.floors.some(function(f){ return f.rooms && f.rooms.length>0; });
    });
    if (!anyRooms) { showToast('Add rooms to at least one building before continuing','warning'); return; }
    // Warn (not block) about buildings with no rooms
    var empties = _wiz.buildings.filter(function(b){
      return !b.floors || !b.floors.length || !b.floors.some(function(f){ return f.rooms && f.rooms.length>0; });
    });
    if (empties.length) {
      var names = empties.map(function(b){ return '"'+b.name+'"'; }).join(', ');
      if (!(await showConfirm(names+' '+(empties.length>1?'have':'has')+' no rooms and will be created empty. Continue anyway?', { title:'Empty floors', okLabel:'Continue' }))) return;   // r369: in-app dialog
    }
  }
  _wiz.step=fromStep+1;
  wtWizSaveDraft();
  var e=document.getElementById('wt-wizard-modal'); if(e) e.remove();
  wtShowWizard();
}

// ─── CREATE PROJECT ───────────────────────────────────────────────────────────
async function wtCreateProject() {
  if (typeof hasPermission==='function' && !hasPermission('wt.create')) { showToast('You do not have permission to create Work Tracking projects','error'); return; }
  // r695 (Joe #3): every project hangs off a work order — the builder's Create is gray without one, and the server refuses too
  if (!(_wiz && _wiz.proj && _wiz.proj.jobId)) { showToast('Pick the work order first — every Work Tracking project belongs to one.','warning',7000); return; }
  var btn=document.getElementById('wiz-create-btn');
  if(btn){ btn.disabled=true; btn.textContent='Creating… one moment'; }
  try {
    if(!_sb) throw new Error('Not connected to Supabase');
    var tmpls=wtGetTemplates();
    // 1. Create project
    var proj = null;
    var _r = await _sb.from('wt_projects').insert({
      name:_wiz.proj.name, work_order_id:_wiz.proj.jobId||null,   // r660: work orders have TEXT ids — job_id (uuid) refused every one
      customer_name:_wiz.proj.customerName||null,
      structure_type:_wiz.proj.structureType,
      systems:_wiz.proj.systems, status:'active',
      // r662: job type, dates, internal budget, and the letterhead company (from the linked work order)
      job_shape:(_wiz.proj.shape==='commercial'?'commercial':'apartments'),
      start_date:_wiz.proj.startDate||null, target_date:_wiz.proj.targetDate||null,
      budget_hours:(_wiz.proj.budgetHours!=null?_wiz.proj.budgetHours:null),
      brand:wtBrandForWO(_wiz.proj.jobId),
      created_by:wtCurrentUserId(), created_by_name:wtCurrentUserName(),
    }).select().single();
    if(_r.error) throw _r.error;
    proj = _r.data; _wtCreating = proj.id;   // r684: if anything below fails, this project is removed again

    WT.data[proj.id]={ buildings:[], floors:[], rooms:[], items:[], checkoffs:[], reworks:[], flags:[] };
    var d=WT.data[proj.id];

    // 2. Buildings → Floors → Rooms → Items
    for(var bi=0;bi<_wiz.buildings.length;bi++){
      var wb=_wiz.buildings[bi];
      var { data:bRec, error:be }=await _sb.from('wt_buildings').insert({
        project_id:proj.id, name:wb.name, building_type:wb.type, sort_order:bi
      }).select().single();
      if(be) throw be;
      d.buildings.push(bRec);

      for(var fi=0;fi<(wb.floors||[]).length;fi++){
        var wf=wb.floors[fi];
        var { data:fRec, error:fe }=await _sb.from('wt_floors').insert({
          building_id:bRec.id, project_id:proj.id,
          name:wf.name, floor_number:wf.floorNum||fi+1, sort_order:fi
        }).select().single();
        if(fe) throw fe;
        d.floors.push(fRec);

        if(!wf.rooms||!wf.rooms.length) continue;

        // Batch insert rooms
        var roomIns=wf.rooms.map(function(r,ri){
          return { floor_id:fRec.id, building_id:bRec.id, project_id:proj.id,
            name:r.number||((_wiz.proj.shape==='commercial'?'Area ':'Room ')+(ri+1)), room_number:r.number||null,
            unit_type:r.unitType||null, sort_order:ri };
        });
        var { data:roomRecs, error:re }=await _sb.from('wt_rooms').insert(roomIns).select();
        if(re) throw re;
        d.rooms.push.apply(d.rooms,roomRecs);

        // r684: ONE plan function makes the items (the builder's preview uses the same one, so the count you saw is what you get)
        var itemIns=[];
        for(var ri2=0;ri2<wf.rooms.length;ri2++){
          var rRec=roomRecs[ri2]; var sort=0;
          var _pr = wf.rooms[ri2]; if (!_pr.number) _pr = Object.assign({}, _pr, { number: rRec.name });
          var planned = (typeof wtPlanRoomItems === 'function') ? wtPlanRoomItems(_pr, _wiz.proj.shape==='commercial'?'commercial':'apartments', _wiz.proj.systems) : [];
          planned.forEach(function(it){
            var ci=it.ci;
            itemIns.push({ room_id:rRec.id, building_id:bRec.id, project_id:proj.id, name:it.name,
              category:ci.category, item_type:ci.item_type, cable_count:ci.cable_count||0, cable_types:ci.cable_types||[], outlet_type:ci.outlet_type||null,
              phases_required:WT_PHASES.map(function(p){ return p.id; }), photo_required_phases:wtCatPhotoPhases(ci), sort_order:sort++ });   // r696
          });
        }
        // Insert items in batches of 100
        for(var chunk=0;chunk<itemIns.length;chunk+=100){
          var batch=itemIns.slice(chunk,chunk+100);
          var { data:iRecs, error:ie }=await _sb.from('wt_items').insert(batch).select();
          if(ie) throw ie;
          d.items.push.apply(d.items,iRecs);
        }
      }
    }

    // 3. Save to local DB
    if(!DB.wtProjects) DB.wtProjects=[];
    DB.wtProjects.unshift(proj);
    // r660: ONE link — the work order points back at its project (work_orders.wt_project_id), so the WO screen's
    // Phases tab and the techs on that work order find it.
    if (proj.work_order_id) { try { await wtLinkWorkOrder(proj.work_order_id, proj.id); } catch(_l) { console.warn('wtLinkWorkOrder', _l); } }
    saveDB();
    wtWizClearDraft();

    _wtCreating = null;
    var _wm=document.getElementById('wt-wizard-modal'); if(_wm) _wm.remove();
    if (typeof wtNextStepsSet === 'function') wtNextStepsSet(proj.id, { created: Date.now() });   // r684: the Next steps card
    WT.proj=proj; WT.view='dashboard';
    wtScrollTop();
    showToast('✅ "'+proj.name+'" created — '+d.rooms.length+(proj.job_shape==='commercial'?' areas, ':' rooms, ')+d.items.length+' items','success');   // r663
    wtRenderDashboard();

  } catch(e) {
    console.error('wtCreateProject error:',e);
    // r684: never leave a half-made project behind — remove what was made (children first), keep everything typed
    var _half = _wtCreating; _wtCreating = null;
    if (_half && typeof _sb !== 'undefined' && _sb) {
      try {
        // buildings, floors, rooms and items all cascade from the project (one delete; wt.create may delete projects)
        var _dr = await _sb.from('wt_projects').delete().eq('id', _half).select('id');
        if (_dr.error || !(_dr.data||[]).length) console.warn('wtCreateProject cleanup did not remove', _half, _dr.error);
      } catch(_c) { console.warn('wtCreateProject cleanup', _c); }
      if (WT.data) delete WT.data[_half];
    }
    showToast('Project not created: '+(e.message||String(e))+' — nothing was saved, your job is still here. Try again.','error',12000);
    if (WT.view==='builder' && typeof wtJbRefresh==='function') wtJbRefresh(['preview']);   // r684: the button shows its count again
    else if(btn){ btn.disabled=false; btn.textContent='🚀 Create Project'; }
  }
}
var _wtCreating = null;

// r660: which system a catalog item belongs to (the wizard's Systems step). Nothing picked → every item is kept.
var WT_ITEM_SYSTEMS = {
  outlet:['structured_wiring'], tv_drop:['structured_wiring','clubhouse_av'], panel:['structured_wiring'], backbone_cat6:['structured_wiring'],
  ap:['wireless_ap'], door_controller:['access_control','gate_access'], deadbolt:['deadbolts'], fiber_run:['fiber_interbuilding'],
  speaker:['clubhouse_av'], control_pad:['clubhouse_av'], camera:['perimeter_cameras']
};
function wtItemFitsSystems(itemType, systems){
  if (typeof wtItemFitsSystemsStd === 'function') return wtItemFitsSystemsStd(itemType, systems);   // r684: the company's systems list
  if (!systems || !systems.length) return true;
  var sys = WT_ITEM_SYSTEMS[itemType];
  if (!sys) return true;   // an item type with no system (a company's own catalog item) is never dropped
  return sys.some(function(x){ return systems.indexOf(x) >= 0; });
}
// r660: link a work order and a project both ways (work_orders.wt_project_id + wt_projects.work_order_id).
async function wtLinkWorkOrder(woId, projId){
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (wo) { wo.wtProjectId = projId || null; }
  if (typeof _sb !== 'undefined' && _sb) {
    var r = await _sb.from('work_orders').update({ wt_project_id: projId || null }).eq('id', woId);
    if (r && r.error) throw r.error;
    if (projId) { _wtMustChange(await _sb.from('wt_projects').update({ work_order_id: woId }).eq('id', projId).select('id'), 'the project link'); }
  }
  if (typeof saveDB === 'function') saveDB();
}

// r662: one item row per counted catalog item (commercial). Typed counts are explicit, so the Systems step does not
// drop them (r660's filter is for template-made apartment items).
function wtItemsFromCounts(rooms, roomRecs, buildingId, projectId){
  var out = [];
  (rooms||[]).forEach(function(r, ri){
    var rec = roomRecs[ri]; if (!rec) return;
    var sort = 0, area = r.number || rec.name || ('Area '+(ri+1));
    Object.keys(r.counts||{}).forEach(function(cid){
      var n = parseInt(r.counts[cid],10), ci = wtCatalogItem(cid);
      if (!ci || !(n > 0)) return;
      for (var q=0; q<n; q++) out.push({
        room_id:rec.id, building_id:buildingId, project_id:projectId,
        name:ci.name+(n>1?' #'+(q+1):'')+' — '+area,
        category:ci.category, item_type:ci.item_type,
        cable_count:ci.cable_count||0, cable_types:ci.cable_types||[], outlet_type:ci.outlet_type||null,
        phases_required:WT_PHASES.map(function(p){ return p.id; }),
        photo_required_phases:wtCatPhotoPhases(ci),   // r696
        sort_order:sort++
      });
    });
  });
  return out;
}
// r662: the project prints on the linked work order's company letterhead (TCSS / DCC …), never a hardwired company
function wtBrandForWO(woId){
  var w = woId ? (DB.workOrders||[]).find(function(x){ return x.id===woId; }) : null;
  return (w && (w.brand || w.ownerCo)) || null;
}

// Legacy shim
function wtGenerateRoomItems(room, bldgId, projId, systems) { return []; }




// ─── ROOM ITEM PICKER ─────────────────────────────────────────────────────────
// Full catalog browser with quantity controls for any room
var _wtPicker = { roomId:null, bldgId:null, sel:{}, catFilter:'all', search:'' };

function wtOpenItemPicker(roomId, bldgId) {
  _wtPicker = { roomId:roomId, bldgId:bldgId, sel:{}, catFilter:'all', search:'' };
  var d = wtProjData();
  var room = (d.rooms||[]).find(function(r){ return r.id===roomId; });
  var roomName = room ? room.name : 'Room';

  var html = '<div class="modal-overlay open" id="wt-picker-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box" style="max-width:680px;max-height:92vh;display:flex;flex-direction:column">'+
      '<div class="modal-head" style="flex-shrink:0">'+
        '<div>'+
          '<h3 style="margin:0">+ Add Items</h3>'+
          '<div style="font-size:12px;color:#90a4ae;margin-top:2px">'+escHtml(roomName)+'</div>'+
        '</div>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-picker-modal\').remove()">&#x2715;</button>'+
      '</div>'+
      // Filter bar
      '<div style="padding:10px 16px;border-bottom:1px solid #f0f0f0;display:flex;gap:8px;align-items:center;flex-shrink:0;flex-wrap:wrap">'+
        '<div style="display:flex;gap:4px">'+
          ['all','outlet','device','backbone'].map(function(cat){
            var labels = {all:'All',outlet:'Outlets',device:'Devices',backbone:'Backbone'};
            var active = _wtPicker.catFilter===cat;
            return '<button onclick="wtPickerFilter(\''+cat+'\')" '+
              'style="padding:5px 12px;font-size:12px;font-weight:700;border:2px solid '+(active?'#1565c0':'#e0e0e0')+';border-radius:20px;background:'+(active?'#1565c0':'#fff')+';color:'+(active?'#fff':'#546e7a')+';cursor:pointer">'+
              labels[cat]+'</button>';
          }).join('')+
        '</div>'+
        '<input id="wt-picker-search" placeholder="&#x1F50D; Search..." oninput="wtPickerSearch(this.value)" '+
          'style="flex:1;min-width:120px;padding:6px 10px;border:1px solid #e0e0e0;border-radius:8px;font-size:13px">'+
      '</div>'+
      // Catalog list
      '<div id="wt-picker-list" style="overflow-y:auto;flex:1;padding:8px 0">'+
        wtPickerListHtml()+
      '</div>'+
      // Selection summary + add button
      '<div id="wt-picker-footer" style="padding:14px 16px;border-top:1px solid #e0e0e0;flex-shrink:0">'+
        wtPickerFooterHtml()+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-picker-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtPickerListHtml() {
  var catalog = wtGetCatalog();
  var filtered = catalog.filter(function(item){
    if (_wtPicker.catFilter !== 'all' && item.category !== _wtPicker.catFilter) return false;
    if (_wtPicker.search && item.name.toLowerCase().indexOf(_wtPicker.search.toLowerCase()) < 0) return false;
    return true;
  });
  if (!filtered.length) return '<div style="text-align:center;padding:40px;color:#90a4ae">No items match your filter.</div>';

  // Group by category
  var groups = {outlet:[],device:[],backbone:[],infrastructure:[],other:[]};
  filtered.forEach(function(item){ (groups[item.category]||groups.other).push(item); });
  var catLabels = {outlet:'Outlets & Faceplates',device:'Devices',backbone:'Backbone',infrastructure:'Infrastructure',other:'Other'};
  var catColors = {outlet:'#1565c0',device:'#2e7d32',backbone:'#7b1fa2',infrastructure:'#e65100',other:'#546e7a'};

  return Object.keys(groups).filter(function(k){ return groups[k].length>0; }).map(function(cat){
    return '<div>'+
      '<div style="padding:8px 16px 4px;font-size:10px;font-weight:800;color:'+catColors[cat]+';text-transform:uppercase;letter-spacing:.8px;background:#fafafa;border-bottom:1px solid #f0f0f0">'+
        catLabels[cat]+
      '</div>'+
      groups[cat].map(function(item){
        var qty = _wtPicker.sel[item.id] || 0;
        var selected = qty > 0;
        var cables = (item.cable_types||[]).join(', ');
        var itype = WT_ITEM_TYPES[item.item_type]||WT_ITEM_TYPES.other;
        return '<div id="wt-pick-row-'+item.id+'" style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:1px solid #f5f5f5;background:'+(selected?'#e8f5e9':'#fff')+';transition:background .1s">'+
          '<span style="font-size:20px;flex-shrink:0">'+itype.icon+'</span>'+
          '<div style="flex:1;min-width:0">'+
            '<div style="font-size:13px;font-weight:'+(selected?'700':'500')+';color:#0d1b2a">'+escHtml(item.name)+'</div>'+
            '<div style="font-size:11px;color:#90a4ae">'+
              (item.cable_count?item.cable_count+'× ':'')+(cables?escHtml(cables):'')+(item.outlet_type?' · '+item.outlet_type.replace('_',' '):'')+
            '</div>'+
          '</div>'+
          // Quantity controls
          '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0">'+
            '<button onclick="wtPickerDecr(\''+item.id+'\')" '+
              'style="width:28px;height:28px;border:1px solid '+(selected?'#2e7d32':'#e0e0e0')+';border-radius:6px;background:'+(selected?'#e8f5e9':'#fff')+';color:'+(selected?'#2e7d32':'#90a4ae')+';font-size:16px;cursor:pointer;font-weight:700;line-height:1">&#x2212;</button>'+
            '<span id="wt-pick-qty-'+item.id+'" style="min-width:28px;text-align:center;font-size:15px;font-weight:700;color:'+(selected?'#2e7d32':'#90a4ae')+'">'+qty+'</span>'+
            '<button onclick="wtPickerIncr(\''+item.id+'\')" '+
              'style="width:28px;height:28px;border:1px solid '+(selected?'#2e7d32':'#e0e0e0')+';border-radius:6px;background:'+(selected?'#2e7d32':'#fff')+';color:'+(selected?'#fff':'#546e7a')+';font-size:16px;cursor:pointer;font-weight:700;line-height:1">+</button>'+
          '</div>'+
        '</div>';
      }).join('')+
    '</div>';
  }).join('');
}

function wtPickerFooterHtml() {
  var totalQty = Object.values(_wtPicker.sel).reduce(function(s,q){ return s+q; }, 0);
  var summaryItems = Object.keys(_wtPicker.sel).filter(function(id){ return _wtPicker.sel[id]>0; });
  var summary = summaryItems.length
    ? summaryItems.map(function(id){
        var ci = wtCatalogItem(id);
        return (ci?escHtml(ci.name):'?')+' &times;'+_wtPicker.sel[id];
      }).join('&nbsp; · &nbsp;')
    : '<span style="color:#90a4ae">No items selected — use + buttons above</span>';

  return '<div style="font-size:12px;color:#546e7a;margin-bottom:10px;min-height:16px">'+summary+'</div>'+
    '<button class="btn btn-primary" style="width:100%;font-size:15px;padding:12px" '+
      (totalQty===0?'disabled style="width:100%;font-size:15px;padding:12px;opacity:.5;cursor:not-allowed"':'')+
      ' onclick="wtPickerAddItems()">'+
      (totalQty>0?'Add '+totalQty+' Item'+(totalQty>1?'s':'')+' to Room':'Select items above')+
    '</button>';
}

function wtPickerIncr(itemId) {
  _wtPicker.sel[itemId] = (_wtPicker.sel[itemId]||0) + 1;
  wtPickerRefreshRow(itemId);
  wtPickerRefreshFooter();
}

function wtPickerDecr(itemId) {
  var cur = _wtPicker.sel[itemId]||0;
  if (cur <= 0) return;
  _wtPicker.sel[itemId] = cur - 1;
  if (_wtPicker.sel[itemId] === 0) delete _wtPicker.sel[itemId];
  wtPickerRefreshRow(itemId);
  wtPickerRefreshFooter();
}

function wtPickerRefreshRow(itemId) {
  var row = document.getElementById('wt-pick-row-'+itemId);
  var qtyEl = document.getElementById('wt-pick-qty-'+itemId);
  if (!row || !qtyEl) return;
  var qty = _wtPicker.sel[itemId]||0;
  var sel = qty > 0;
  row.style.background = sel ? '#e8f5e9' : '#fff';
  qtyEl.textContent = qty;
  qtyEl.style.color = sel ? '#2e7d32' : '#90a4ae';
  var btns = row.querySelectorAll('button');
  // minus button
  if (btns[0]) {
    btns[0].style.borderColor = sel ? '#2e7d32' : '#e0e0e0';
    btns[0].style.background  = sel ? '#e8f5e9' : '#fff';
    btns[0].style.color       = sel ? '#2e7d32' : '#90a4ae';
  }
  // plus button
  if (btns[1]) {
    btns[1].style.borderColor = sel ? '#2e7d32' : '#e0e0e0';
    btns[1].style.background  = sel ? '#2e7d32' : '#fff';
    btns[1].style.color       = sel ? '#fff'    : '#546e7a';
  }
  // name bold
  var nameEl = row.querySelector('div > div:first-child');
  if (nameEl) nameEl.style.fontWeight = sel ? '700' : '500';
}

function wtPickerRefreshFooter() {
  var el = document.getElementById('wt-picker-footer');
  if (el) el.innerHTML = wtPickerFooterHtml();
}

function wtPickerFilter(cat) {
  _wtPicker.catFilter = cat;
  var el = document.getElementById('wt-picker-list');
  if (el) el.innerHTML = wtPickerListHtml();
  // Re-style filter buttons
  document.querySelectorAll('#wt-picker-modal button[onclick^="wtPickerFilter"]').forEach(function(b){
    var bCat = b.getAttribute('onclick').match(/'([^']+)'/)[1];
    var active = bCat === cat;
    b.style.border = '2px solid '+(active?'#1565c0':'#e0e0e0');
    b.style.background = active?'#1565c0':'#fff';
    b.style.color = active?'#fff':'#546e7a';
  });
}

function wtPickerSearch(val) {
  _wtPicker.search = val;
  var el = document.getElementById('wt-picker-list');
  if (el) el.innerHTML = wtPickerListHtml();
}

async function wtPickerAddItems() {
  var selected = Object.keys(_wtPicker.sel).filter(function(id){ return _wtPicker.sel[id]>0; });
  if (!selected.length) return;

  var d = wtProjData();
  var sortStart = (d.items||[]).filter(function(i){ return i.room_id===_wtPicker.roomId; }).length;
  var inserts = [];

  selected.forEach(function(catalogId){
    var ci = wtCatalogItem(catalogId);
    if (!ci) return;
    var qty = _wtPicker.sel[catalogId];
    for (var q=0; q<qty; q++) {
      inserts.push({
        room_id:     _wtPicker.roomId,
        building_id: _wtPicker.bldgId,
        project_id:  WT.proj.id,
        name:        ci.name + (qty>1 ? ' #'+(q+1) : ''),
        category:    ci.category,
        item_type:   ci.item_type,
        cable_count: ci.cable_count||0,
        cable_types: ci.cable_types||[],
        outlet_type: ci.outlet_type||null,
        phases_required: WT_PHASES.map(function(p){ return p.id; }),
        photo_required_phases: wtCatPhotoPhases(ci),   // r696
        sort_order:  sortStart + inserts.length,
      });
    }
  });

  var btn = document.querySelector('#wt-picker-footer .btn-primary');
  if (btn) { btn.disabled=true; btn.textContent='Adding...'; }

  try {
    var { data:newItems, error } = await _sb.from('wt_items').insert(inserts).select();
    if (error) throw error;
    if (WT.data[WT.proj.id]) WT.data[WT.proj.id].items.push.apply(WT.data[WT.proj.id].items, newItems);
    document.getElementById('wt-picker-modal').remove();
    wtRenderRoomView();
    showToast('&#x2705; '+inserts.length+' item'+(inserts.length>1?'s':'')+' added to room','success');
  } catch(e) {
    showToast('Error: '+e.message,'error');
    if (btn) { btn.disabled=false; btn.textContent='Add '+inserts.length+' Items to Room'; }
  }
}


// ============================================================
// WORK TRACKING — ASSIGNMENT SYSTEM
// Assigns techs to projects, gates field view access,
// creates notifications on assignment
// ============================================================

// ── Load assignments for a project ───────────────────────────────────────────
async function wtLoadAssignments(projId) {
  if (!_sb || !projId) return [];
  try {
    var { data, error } = await _sb.from('wt_assignments')
      .select('*').eq('project_id', projId).order('created_at');
    if (error) throw error;
    return data || [];
  } catch(e) {
    console.error('wtLoadAssignments:', e);
    return [];
  }
}

// ── Is the current user assigned to the work order that backs a WT project? ────
// Joe's access model: a WT project is linked to a work order (project.jobId ===
// work order id). If an employee is assigned to that WO, they get the project.
// Office/PM roles get a blanket toggle (wt.viewall) instead of per-WO linkage.
function _wtWOAssignedToMe(woId) {
  if (!woId) return false;
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId || w.woId===woId; });
  if (!wo) return false;
  var at = wo.assignedTechs || [];
  if (!at.length) return false;
  var me = String((_currentUser && (_currentUser.full_name||_currentUser.name))||'').trim().toLowerCase();
  if (!me) return false;
  return at.some(function(t){
    var nm = (typeof t==='string' ? t : (t && (t.name||t.techName) || '')).trim().toLowerCase();
    return nm && nm===me;
  });
}

// ── Check if current user may access a project ───────────────────────────────
// r660 (MAP-r660): THE SERVER decides (app_wt_can_see: "View All WT Projects", assigned to the project, or on its work
// order), and the download gives each person exactly those projects. Before r660 the browser decided — by role name
// and by a work-order link that could never be saved — so the assigned tech saw nothing while the server handed every
// login everything. A project on this device is a project this person may open.
function wtIsAssigned(projId) {
  return (DB.wtProjects||[]).some(function(p){ return p.id===projId; });
}

// ── Project list — what the server gave this person ─────────────────────────
function wtGetVisibleProjects() {
  return DB.wtProjects || [];
}

// ── r695 (Joe #4): the team IS the work order's techs ────────────────────────
// The office assigns techs on the work order; Work Tracking shows them read-only. The server gives a tech the job only
// when he is on its work order (app_wt_can_see). Work Tracking's own Assign/Remove (wt_assignments) is gone — that table
// is read-only history. Being put on the team rings his bell from the work order (trg_notif_wo_assigned, one engine).
function wtProjWO(p) {
  p = p || WT.proj; if (!p) return null;
  var list = DB.workOrders || [];
  return (p.work_order_id && list.find(function(w){ return w.id === p.work_order_id; })) ||
         list.find(function(w){ return w.wtProjectId === p.id; }) || null;
}
function wtWOTeamNames(p) {
  var wo = wtProjWO(p);
  return ((wo && wo.assignedTechs) || []).map(function(t){ return typeof t === 'string' ? t : ((t && (t.name || t.techName)) || ''); })
    .map(function(n){ return String(n).trim(); }).filter(Boolean);
}
function wtCanChangeWOTeam() { return typeof hasPermission !== 'function' || hasPermission('wo.edit'); }
function wtOpenProjWO() {
  var wo = wtProjWO();
  if (!wo) { if (WT.proj && WT.proj.work_order_id && typeof openWorkOrder === 'function') return openWorkOrder(WT.proj.work_order_id); showToast('This project has no work order yet — link one in ✏ Edit.', 'warning', 6000); return; }
  if (typeof openWorkOrder === 'function') openWorkOrder(wo.id);
}
// Called by the WO team window after the server took the change — redraw if this project is on screen
function wtAfterWOTeamChange(woId) {
  if (typeof WT === 'undefined' || !WT.proj || WT.view !== 'dashboard') return;
  var wo = wtProjWO(); if (!wo || wo.id !== woId) return;
  if (document.getElementById('wt-team-panel') && typeof wtRenderDashboard === 'function') wtRenderDashboard();
}
function wtRenderAssignmentPanel() {
  var p = WT.proj; if (!p) return '';
  var wo = wtProjWO(p), names = wtWOTeamNames(p), canWO = wtCanChangeWOTeam();
  var role = function(n){ var m = (DB.team||[]).find(function(t){ return t && t.name === n; }); return m && m.role ? String(m.role).replace(/_/g, ' ') : ''; };
  var woLabel = wo ? (wo.woNumber || 'the work order') : (p.work_order_id ? 'the work order' : '');
  if (!p.work_order_id && !wo) {
    return '<div class="card" id="wt-team-panel" data-wt-team-panel style="margin-bottom:16px;border-left:4px solid #e65100">'+
      '<div style="font-size:14px;font-weight:800;color:#0d1b2a;margin-bottom:6px">👥 Team</div>'+
      '<div style="font-size:13px;color:#bf360c">No work order — techs can\'t see this job. '+(wtCanManage() ? 'Link one in ✏ Edit; the team comes from it.' : 'Ask the office to link one.')+'</div></div>';
  }
  var items = names.length
    ? names.map(function(n){
        return '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #f0f0f0">'+
          '<div style="width:32px;height:32px;border-radius:50%;background:#1565c0;color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700">'+escHtml(n.charAt(0).toUpperCase())+'</div>'+
          '<div><div style="font-size:13px;font-weight:700;color:#0d1b2a">'+escHtml(n)+'</div>'+
          (role(n) ? '<div style="font-size:11px;color:#90a4ae">'+escHtml(role(n))+'</div>' : '')+'</div></div>';
      }).join('')
    : '<div style="font-size:13px;color:#90a4ae;padding:8px 0">No techs on '+escHtml(woLabel)+' yet — techs see this job once they are on it.</div>';
  return '<div class="card" id="wt-team-panel" data-wt-team-panel style="margin-bottom:16px">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:10px">'+
      '<div><div style="font-size:14px;font-weight:800;color:#0d1b2a">👥 Team</div>'+
      '<div style="font-size:11.5px;color:#546e7a">from '+escHtml(woLabel)+' · '+names.length+' tech'+(names.length===1?'':'s')+'</div></div>'+
      (canWO ? '<button onclick="wtOpenProjWO()" class="btn btn-outline btn-sm" title="The team is set on the work order">Change on '+escHtml(woLabel)+'</button>' : '')+
    '</div>'+
    items+
  '</div>';
}


async function wtLoadNotifications() {
  if (!_sb || !_currentUser) return;
  try {
    var { data, error } = await _sb.from('wt_notifications')
      .select('*')
      .eq('user_id', wtCurrentUserId())
      .eq('read', false)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw error;
    // r145 — ALWAYS reassign the feed, even when the unread set is now empty. Previously this was
    // guarded by `if (data && data.length)`, so reading your LAST unread notification left the stale
    // (now-read) row stuck in the panel until a full reload. Unconditional assignment clears it.
    WT.notifications = data || [];
    wtUpdateNotificationBell();
    if (data && data.length) {
      // r57 — cross-device freshness. The notification poll (every 45s) is the one
      // thing that keeps running even when a tech just sits on the Work Orders list and
      // never backgrounds the app or navigates. When a genuinely NEW notification lands
      // (e.g. the office just re-assigned this tech to a WO and a text/bell fired), pull
      // fresh data so the newly-assigned order appears without waiting out the 15-min
      // auto-sync. Throttled + edit/modal-safe via _syncDataOnReturn. First load only
      // primes the baseline (no sync) so login's own full sync isn't duplicated.
      try {
        var newestId = data[0] && data[0].id;
        if (typeof _lastNotifSeenId === 'undefined') { window._lastNotifSeenId = null; }
        if (_lastNotifSeenId !== null && newestId && newestId !== _lastNotifSeenId) {
          if (typeof _syncForNewAlert === 'function') _syncForNewAlert();          // r528: waits its turn instead of being dropped
          else if (typeof _syncDataOnReturn === 'function') _syncDataOnReturn();
        }
        if (newestId) _lastNotifSeenId = newestId;
      } catch(e) { /* non-fatal */ }
    }
  } catch(e) { /* silent */ }
}
var _lastNotifSeenId;

function wtUpdateNotificationBell() {
  updateNotifBadge();
  // Also refresh panel if open
  var panel = document.getElementById('notif-panel');
  if (panel && panel.classList.contains('open')) renderNotifPanel();
}


// ─── EDIT / DELETE LAYER ──────────────────────────────────────────────────────
async function wtEditProject(focus) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  if (!WT.proj) return;
  window._wteWO = undefined;   // r684: the work order picked in this window (undefined = not changed)
  // r662: one details window (name, customer, dates, budget) instead of two prompts
  var p = WT.proj, v = function(x){ return escHtml(x==null?'':String(x)); };
  var html = '<div class="modal-overlay open" id="wt-edit-modal" onclick="if(event.target===this)this.remove()" style="z-index:10002">'+
    '<div class="modal-box sm"><div class="modal-head"><h3>Project details</h3>'+
      '<button class="btn-icon" aria-label="Close" onclick="document.getElementById(\'wt-edit-modal\').remove()">✕</button></div>'+
    '<div class="modal-body" style="display:flex;flex-direction:column;gap:12px">'+
      '<div><label class="wiz-label" for="wte-name">PROJECT NAME</label><input id="wte-name" class="form-control" value="'+v(p.name)+'"></div>'+
      '<div><label class="wiz-label" for="wte-cust">CUSTOMER</label><input id="wte-cust" class="form-control" value="'+v(p.customer_name)+'"></div>'+
      // r684: the work order can be linked or changed here (the builder's "Next steps" sends people to this box)
      '<div style="position:relative"><label class="wiz-label" for="wte-wo-q">WORK ORDER</label>'+
        '<div id="wte-wo-cur" style="font-size:13px;margin-bottom:4px;color:#0d1b2a">'+wtWOCurrentLabel(p.work_order_id)+'</div>'+
        '<input id="wte-wo-q" class="form-control" autocomplete="off" placeholder="Type a WO number or customer to '+(p.work_order_id?'change':'link')+' it" oninput="wtEditWOSearch(this.value)">'+
        '<div id="wte-wo-res" style="display:none;position:absolute;left:0;right:0;z-index:5;background:#fff;border:1px solid #c9d1dc;border-radius:8px;max-height:220px;overflow:auto;box-shadow:0 8px 20px rgba(0,0,0,.15)"></div></div>'+
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">'+
        '<div><label class="wiz-label" for="wte-start">START DATE</label><input id="wte-start" type="date" class="form-control" value="'+v(p.start_date)+'"></div>'+
        '<div><label class="wiz-label" for="wte-target">TARGET FINISH</label><input id="wte-target" type="date" class="form-control" value="'+v(p.target_date)+'"></div>'+
      '</div>'+
      '<div><label class="wiz-label" for="wte-budget">BUDGET HOURS <span style="font-weight:400;text-transform:none">(internal)</span></label><input id="wte-budget" type="number" min="0" step="0.5" class="form-control" value="'+v(p.budget_hours)+'"></div>'+
      // r694 (#9, #7): this job's rules — company default unless set here
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">'+
        wtRuleSelectHTML('wte-confirm', 'CONFIRM STEP', p.confirm_mode, wtConfirmOn({}), 'A lead or the office confirms '+wtWord('done')+' work', wtWord('done')+' counts as finished')+
        wtRuleSelectHTML('wte-order', 'WORK IN ORDER', p.order_mode, wtOrderOn({}), wtPhaseLabel('devicing')+' waits for '+wtPhaseLabel('rough_in'), 'Steps can be done in any order')+
      '</div>'+
      '<div style="font-size:12px;color:#546e7a">Job type: <b>'+(p.job_shape==='commercial'?'Commercial':'Apartments')+'</b></div>'+
      // r671 (Story 10): there was no way to close a finished job — they stayed on the list and dashboard forever
      ((typeof hasPermission!=='function' || hasPermission('wt.close'))
        ? '<div style="border-top:1px solid #eef2f6;padding-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">'+
            '<div style="font-size:12px;color:#546e7a">'+(wtIsClosed(p) ? 'Closed'+(p.closed_by_name?' by '+v(p.closed_by_name):'')+(p.closed_at?' · '+v(new Date(p.closed_at).toLocaleDateString()):'') : 'Finished? Close it — it leaves the list and dashboard. You can reopen it.')+'</div>'+
            '<button class="btn btn-outline btn-sm" style="'+(wtIsClosed(p)?'':'color:#c62828;border-color:#ffcdd2')+'" onclick="wtSetProjectClosed('+(wtIsClosed(p)?'false':'true')+')">'+(wtIsClosed(p)?'Reopen project':'Close project')+'</button></div>'
        : '')+
      '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn btn-outline" onclick="document.getElementById(\'wt-edit-modal\').remove()">Cancel</button>'+
      '<button class="btn btn-primary" id="wte-save" data-save-main onclick="wtSaveProjectDetails()">Save</button></div>'+
    '</div></div></div>';
  var e=document.getElementById('wt-edit-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  var fid = focus === 'wo' ? 'wte-wo-q' : focus === 'date' ? 'wte-target' : null;
  if (fid) { var fe = document.getElementById(fid); if (fe) { fe.focus(); fe.style.boxShadow = '0 0 0 3px #ffcc80'; } }
}
function wtWOCurrentLabel(woId){
  if (!woId) return '<span style="color:#e65100">No work order — techs can\'t see this job until one is linked</span>';
  var w = (DB.workOrders||[]).find(function(x){ return x.id===woId; });
  // r695 (Joe #3): a project always has a work order — it can be changed here, never removed
  return '🔗 '+escHtml(w ? _wtWOLabel(w) : woId);
}
function wtEditWOSearch(q){
  var box = document.getElementById('wte-wo-res'); if (!box) return;
  if (!String(q||'').trim()) { box.style.display='none'; box.innerHTML=''; return; }
  var list = wtWizWOMatches(q), pid = WT.proj && WT.proj.id;
  box.style.display='block';
  box.innerHTML = list.length ? list.map(function(w){
    var other = (DB.wtProjects||[]).find(function(x){ return x.id!==pid && (x.id===w.wtProjectId || x.work_order_id===w.id); }) || (w.wtProjectId && w.wtProjectId!==pid);
    return '<div data-wo="'+escHtml(w.id)+'" style="padding:8px 10px;border-bottom:1px solid #eef2f6;font-size:13px;cursor:'+(other?'not-allowed;color:#90a4ae':'pointer')+'" '+(other?'':'onclick="wtEditWOPick(this.getAttribute(\'data-wo\'))"')+'>'+escHtml(_wtWOLabel(w))+(other?' <i style="color:#e65100">— already tracked in another project</i>':'')+'</div>';
  }).join('') : '<div style="padding:8px 10px;font-size:13px;color:#90a4ae">No work order matches</div>';
}
function wtEditWOPick(woId){
  if (!woId) return;   // r695: never unlink — a project always has a work order
  window._wteWO = woId;
  var cur = document.getElementById('wte-wo-cur'); if (cur) cur.innerHTML = wtWOCurrentLabel(woId);
  var q = document.getElementById('wte-wo-q'); if (q) q.value = '';
  var r = document.getElementById('wte-wo-res'); if (r) { r.style.display='none'; r.innerHTML=''; }
  var w = woId ? (DB.workOrders||[]).find(function(x){ return x.id===woId; }) : null, c = document.getElementById('wte-cust');
  if (w && c && !c.value.trim() && w.customerName) c.value = w.customerName;
}
// r694 (Joe 12/27 #9 #7): the two rules. Company switches live in Work Tracking → ⚙ Rules; a job can override them in ✏ Edit.
function wtCanEditRules(){ return (typeof hasPermission !== 'function') || hasPermission('wt.create') || hasPermission('settings.company'); }
function wtRuleSelectHTML(id, label, cur, companyOn, onText, offText) {
  var o = function(v, t){ return '<option value="'+v+'"'+((cur||'')===v?' selected':'')+'>'+escHtml(t)+'</option>'; };
  return '<div><label class="wiz-label" for="'+id+'">'+escHtml(label)+'</label><select id="'+id+'" class="form-control">'+
    o('', 'Company default ('+(companyOn?'On':'Off')+')') + o('on', 'On — '+onText) + o('off', 'Off — '+offText) + '</select></div>';
}
// r698 (Joe #14): "Words your crews see" — rename the 3 steps and 3 status words. Blank = the standard word.
function wtWordsFormHTML() {
  var lab = { rough_in:'Step 1', devicing:'Step 2', testing:'Step 3', todo:'Not done yet (button)', done:'Done', confirmed:'Confirmed' };
  var box = function(k){
    return '<label style="display:flex;flex-direction:column;gap:3px;font-size:11.5px;font-weight:700;color:#546e7a">'+escHtml(lab[k])+
      '<input id="wt-word-'+k+'" data-wt-word="'+k+'" class="form-control" maxlength="'+WT_WORD_MAX+'" placeholder="'+escHtml(WT_WORD_STD[k])+'" value="'+escHtml(wtWordCustom(k))+'" oninput="wtWordsPreview()" style="font-weight:600"></label>';
  };
  return '<div data-wt-words style="border:1px solid #e0e6ee;border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:10px">'+
    '<div><b style="font-size:14px;color:#0d1b2a">Words your crews see</b>'+
      '<span style="display:block;font-size:12.5px;color:#546e7a;margin-top:2px">Call the steps and statuses what your people call them. Leave a box empty for the standard word. Colours and outlines stay the same.</span></div>'+
    '<div style="font-size:11px;font-weight:800;color:#90a4ae;letter-spacing:.5px">WORK STEPS</div>'+
    '<div class="wt-words-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">'+['rough_in','devicing','testing'].map(box).join('')+'</div>'+
    '<div style="font-size:11px;font-weight:800;color:#90a4ae;letter-spacing:.5px">STATUS WORDS</div>'+
    '<div class="wt-words-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">'+['todo','done','confirmed'].map(box).join('')+'</div>'+
    '<div style="font-size:11px;font-weight:800;color:#90a4ae;letter-spacing:.5px">HOW IT LOOKS</div>'+
    '<div id="wt-words-preview" style="display:flex;flex-direction:column;gap:10px"></div>'+
    '<button type="button" class="wt-link" style="align-self:flex-start;background:none;border:none;color:#1565c0;font-weight:700;cursor:pointer;padding:0" onclick="wtWordsReset()">Use the standard words</button>'+
  '</div>';
}
function _wtWordsFromForm() {
  var out = {};
  WT_WORD_KEYS.forEach(function(k){ var el = document.getElementById('wt-word-'+k); var v = el ? String(el.value||'').trim().slice(0, WT_WORD_MAX) : ''; if (v) out[k] = v; });
  return out;
}
function wtWordsPreview() {
  var box = document.getElementById('wt-words-preview'); if (!box) return;
  var w = _wtWordsFromForm(), g = function(k){ return w[k] || WT_WORD_STD[k]; };
  var step = w.devicing || WT_WORD_STD.devicing;
  box.innerHTML =
    '<div style="font-size:12px;color:#546e7a">'+escHtml(g('rough_in'))+' → '+escHtml(step)+' → '+escHtml(g('testing'))+'</div>'+
    // the same styles as the real Field View buttons (wtBigPhaseButton)
    '<div class="wt-btn-todo" style="pointer-events:none;padding:14px;border:2px solid #90caf9;border-radius:12px;background:#e3f2fd;color:#0d47a1;font-size:15px;font-weight:800;text-align:center">'+escHtml(g('todo'))+'</div>'+
    '<div class="wt-btn-done wt-btn-waiting" style="pointer-events:none;padding:14px;background:#1565c0;border-radius:12px;outline:2px dashed #0d47a1;outline-offset:2px;color:#fff;font-size:14px;font-weight:800;text-align:center">&#x2714; '+escHtml(g('done'))+' · Pat <span style="font-weight:600;opacity:.85">(waiting)</span></div>'+
    '<div class="wt-btn-done wt-btn-confirmed" style="pointer-events:none;padding:14px;background:#1565c0;border-radius:12px;outline:2px solid #0d47a1;outline-offset:2px;color:#fff;font-size:14px;font-weight:800;text-align:center">✓ '+escHtml(g('done'))+' · '+escHtml(g('confirmed'))+'</div>';
}
function wtWordsReset() { WT_WORD_KEYS.forEach(function(k){ var el = document.getElementById('wt-word-'+k); if (el) el.value = ''; }); wtWordsPreview(); }
function wtOpenRules() {
  if (!wtCanEditRules()) { showToast('Only people who can create projects can change the Work Tracking rules.', 'error'); return; }
  var old = document.getElementById('wt-rules-modal'); if (old) old.remove();
  var c = wtConfirmOn({}), o = wtOrderOn({});
  var row = function(id, on, title, onTxt, offTxt){
    return '<label style="display:flex;gap:12px;align-items:flex-start;padding:12px;border:1px solid #e0e6ee;border-radius:10px;cursor:pointer">'+
      '<input type="checkbox" id="'+id+'" '+(on?'checked':'')+' style="width:22px;height:22px;margin-top:2px">'+
      '<span><b style="font-size:14px;color:#0d1b2a">'+escHtml(title)+'</b>'+
      '<span style="display:block;font-size:12.5px;color:#546e7a;margin-top:2px">On: '+escHtml(onTxt)+'<br>Off: '+escHtml(offTxt)+'</span></span></label>';
  };
  var m = document.createElement('div'); m.id = 'wt-rules-modal'; m.className = 'modal-overlay'; m.style.display = 'flex';
  m.innerHTML = '<div class="modal" style="max-width:560px;width:94vw;max-height:92vh;overflow:auto">'+
    '<div class="modal-head"><h3>⚙ Work Tracking rules</h3><button class="btn-icon" onclick="document.getElementById(\'wt-rules-modal\').remove()">✕</button></div>'+
    '<div style="padding:16px;display:flex;flex-direction:column;gap:12px">'+
      '<div style="font-size:13px;color:#546e7a">The company default for every job. Any job can change these in its ✏ Edit window.</div>'+
      row('wt-rule-confirm', c, 'Confirm step', 'a tech\'s '+wtWord('done')+' waits for a lead or the office to confirm it (dashed → solid).', 'a tech\'s '+wtWord('done')+' counts as finished — no confirm step.')+
      row('wt-rule-order', o, 'Work in order', wtPhaseLabel('devicing')+' waits for that item\'s '+wtPhaseLabel('rough_in')+', and '+wtPhaseLabel('testing')+' for its '+wtPhaseLabel('devicing')+'.', 'steps can be done in any order (finished spaces, one tech pulling while another jacks).')+
      wtWordsFormHTML()+
      '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn btn-outline" onclick="document.getElementById(\'wt-rules-modal\').remove()">Cancel</button>'+
      '<button class="btn btn-primary" id="wt-rules-save" data-save-main onclick="wtSaveRules()">Save for everyone</button></div>'+
    '</div></div>';
  document.body.appendChild(m);
  wtWordsPreview();
}
// Saves only these two settings, only once this session has the company's settings (r676), then reads the row back (rule 234).
function _wtWordsSorted(w) { var o = {}; if (w && typeof w === 'object') Object.keys(w).sort().forEach(function(k){ if (String(w[k]||'').trim()) o[k] = String(w[k]).trim(); }); return o; }
async function wtSaveRules() {
  if (!wtCanEditRules()) return;
  var c = !!(document.getElementById('wt-rule-confirm')||{}).checked, o = !!(document.getElementById('wt-rule-order')||{}).checked;
  var btn = document.getElementById('wt-rules-save'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  var fail = function(m){ showToast('Not saved — ' + m, 'error', 9000); if (btn) { btn.disabled = false; btn.textContent = 'Save for everyone'; } };
  try {
    if (typeof _sb === 'undefined' || !_sb) return fail('not connected');
    if (!window.__settingsBaseline) return fail('company settings are still loading. Try again in a moment.');
    var words = document.getElementById('wt-word-done') ? _wtWordsFromForm() : null;   // r698: only when the words part is on screen
    var sets = [{ path:['wtConfirmRequired'], value:c }, { path:['wtPhaseOrder'], value:o }];
    if (words) sets.push({ path:['wtWords'], value:words });
    var res = await _sb.rpc('merge_company_settings_paths', { p_sets: sets, p_removes: [] });
    if (res.error) return fail(/settings_not_allowed/.test(String(res.error.message||res.error)) ? 'your login can\'t change the Work Tracking rules' : (res.error.message || String(res.error)));
    var chk = await _sb.from('company_settings').select('settings_json').eq('id', 1).maybeSingle();
    var sj = (chk && chk.data && chk.data.settings_json) || {};
    if (String(sj.wtConfirmRequired) !== String(c) || String(sj.wtPhaseOrder) !== String(o)) return fail('the server kept the old values.');
    if (words && JSON.stringify(_wtWordsSorted(sj.wtWords)) !== JSON.stringify(_wtWordsSorted(words))) return fail('the server kept the old words.');
    DB.settings = DB.settings || {}; DB.settings.wtConfirmRequired = c; DB.settings.wtPhaseOrder = o; if (words) DB.settings.wtWords = words;
    try { window.__settingsBaseline.wtConfirmRequired = c; window.__settingsBaseline.wtPhaseOrder = o; if (words) window.__settingsBaseline.wtWords = words; } catch(e){}
    wtApplyWords();
    if (typeof saveDB === 'function') saveDB();
    var mm = document.getElementById('wt-rules-modal'); if (mm) mm.remove();
    showToast('✓ Rules saved for everyone', 'success');
    WT.rollupAt = 0; wtRenderCurrentView();
  } catch(e) { fail((e && e.message) || String(e)); }
}
async function wtSaveProjectDetails() {
  if (_wtDenyManage()) return;
  var g = function(id){ return ((document.getElementById(id)||{}).value||'').trim(); };
  var name = g('wte-name'); if (!name) { showToast('Project name is required','warning'); return; }
  var start = g('wte-start') || null, target = g('wte-target') || null, bh = g('wte-budget');
  if (start && target && target < start) { showToast('Target finish is before the start date','warning'); return; }
  var upd = { name:name, customer_name:g('wte-cust')||null, start_date:start, target_date:target,
              budget_hours:(bh===''||isNaN(parseFloat(bh)))?null:parseFloat(bh), updated_at:new Date().toISOString() };
  // r694: '' = company default (null)
  var _cm = g('wte-confirm'), _om = g('wte-order');
  if (document.getElementById('wte-confirm')) upd.confirm_mode = (_cm === 'on' || _cm === 'off') ? _cm : null;
  if (document.getElementById('wte-order'))   upd.order_mode   = (_om === 'on' || _om === 'off') ? _om : null;
  var btn=document.getElementById('wte-save'); if(btn){ btn.disabled=true; btn.textContent='Saving…'; }
  try {
    var newWO = window._wteWO, oldWO = WT.proj.work_order_id || '';
    var rows = _wtMustChange(await _sb.from('wt_projects').update(upd).eq('id',WT.proj.id).select('*'), 'the project');
    Object.assign(WT.proj, rows[0]);
    // r684: change the one link both ways — the old work order lets go, the new one points here
    if (newWO !== undefined && newWO !== oldWO) {
      if (oldWO) await wtLinkWorkOrder(oldWO, null);
      if (newWO) { await wtLinkWorkOrder(newWO, WT.proj.id); WT.proj.work_order_id = newWO;
        var _br = wtBrandForWO(newWO); if (_br && _br !== WT.proj.brand) { var _bu = await _sb.from('wt_projects').update({ brand:_br }).eq('id', WT.proj.id).select('id'); if (!_bu.error && (_bu.data||[]).length) WT.proj.brand = _br; } }
      else WT.proj.work_order_id = null;
      rows[0] = Object.assign({}, rows[0], { work_order_id: WT.proj.work_order_id });
    }
    var idx = (DB.wtProjects||[]).findIndex(function(x){ return x.id===WT.proj.id; });
    if (idx>=0) { Object.assign(DB.wtProjects[idx], rows[0]); saveDB(); }
    WT.rollupAt = 0;
    var m=document.getElementById('wt-edit-modal'); if(m) m.remove();
    wtRenderDashboard();
    showToast('Project updated','success');
  } catch(e) { showToast('Not saved: '+(e.message||e),'error',9000); if(btn){ btn.disabled=false; btn.textContent='Save'; } }
}

// r671: Close / Reopen (permission wt.close — the server's trg_wt_project_close_guard enforces the same)
// r671 fix: the database's word is 'completed' (wt_projects_status_check: active | paused | completed | archived)
function wtIsClosed(p) { return !!p && (p.status === 'completed' || p.status === 'complete' || p.status === 'archived'); }
async function wtSetProjectClosed(close) {
  if (!WT.proj) return;
  if (typeof hasPermission==='function' && !hasPermission('wt.close')) { showToast('You do not have permission to close projects','error'); return; }
  var p = WT.proj, d = wtProjData();
  if (close) {
    var open = (d.checkoffs||[]).filter(function(c){ return c.status==='complete'; }).length;
    var issues = (d.flags||[]).filter(function(f){ return f.status!=='resolved'; }).length + (d.reworks||[]).filter(function(r){ return r.status!=='resolved'; }).length;
    var msg = 'Close "'+(p.name||'this project')+'"? It leaves the project list and dashboard. Techs can no longer open it. You can reopen it from "Show closed".' +
      (open ? '\n\n'+open+' check-off'+(open>1?'s are':' is')+' still waiting for confirmation.' : '') +
      (issues ? '\n'+issues+' issue'+(issues>1?'s are':' is')+' still open.' : '');
    if (!(await showConfirm(msg, { title:'Close project', okLabel:'Close project', danger:true }))) return;
  }
  var upd = close ? { status:'completed', closed_at:new Date().toISOString(), closed_by_name:wtCurrentUserName() } : { status:'active', closed_at:null, closed_by_name:null };
  try {
    var rows = _wtMustChange(await _sb.from('wt_projects').update(upd).eq('id', p.id).select('*'), close ? 'closing the project' : 'reopening the project');
    Object.assign(p, rows[0]);
    var idx = (DB.wtProjects||[]).findIndex(function(x){ return x.id===p.id; });
    if (idx>=0) { Object.assign(DB.wtProjects[idx], rows[0]); } else if (!close) { (DB.wtProjects = DB.wtProjects||[]).push(rows[0]); }
    if (close) DB.wtProjects = (DB.wtProjects||[]).filter(function(x){ return x.id !== p.id; });
    if (typeof saveDB==='function') saveDB();
    WT.rollupAt = 0;
    var m=document.getElementById('wt-edit-modal'); if(m) m.remove();
    if (close) { wtClearViewState(); WT.view='list'; WT.proj=null; wtRenderProjectList(); showToast('Project closed','success'); }
    else { WT.closedList = null; WT.showClosed = false; wtOpenProject(p.id); showToast('Project reopened','success'); }
  } catch(e) { showToast((close?'Not closed: ':'Not reopened: ')+(e.message||e),'error',9000); }
}
// "Show closed" on the project list — read from the server on demand (the list itself keeps active/paused only)
async function wtToggleClosedList() {
  WT.showClosed = !WT.showClosed;
  if (WT.showClosed && typeof _sb !== 'undefined' && _sb) {
    try { var r = await _sb.from('wt_projects').select('*').in('status',['completed','archived']).order('closed_at',{ ascending:false, nullsFirst:false }).limit(100); WT.closedList = (r && r.data) || []; } catch(e) { WT.closedList = []; }
  }
  wtRenderProjectList();
}
async function wtReopenFromList(pid) {
  var p = (WT.closedList||[]).find(function(x){ return x.id===pid; }); if (!p) return;
  WT.proj = p;
  await wtSetProjectClosed(false);
  WT.closedList = (WT.closedList||[]).filter(function(x){ return x.id!==pid; });
}

async function wtEditBuilding(bldgId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var b = (d.buildings||[]).find(function(x){ return x.id===bldgId; });
  if (!b) return;
  var name = (await showPrompt('Edit building', 'Building name:', { value: b.name }));   // r369: in-app dialog
  if (!name || !name.trim()) return;
  try {
    _wtMustChange(await _sb.from('wt_buildings').update({ name:name.trim() }).eq('id',bldgId).select('id'), 'the building name');
    b.name = name.trim();
    wtRenderBuildingView();
    showToast('Building renamed','success');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

// Bounded cloud-cascade of checkoffs for a set of item ids (checkoffs only key on
// item_id). Chunked so a big building can't build an over-long request URL.
async function _wtDelCheckoffsForItems(itemIds) {
  for (var i = 0; i < itemIds.length; i += 100) {
    var chunk = itemIds.slice(i, i+100);
    if (chunk.length) { try { await _sb.from('wt_checkoffs').delete().in('item_id', chunk); } catch(e) {} }
  }
}

// Every wtDelete* below now (1) explicitly deletes ALL descendants in the cloud —
// not just the top row — so children can't linger as orphans and reappear on the
// next project load, and (2) guards the primary delete with .select('id'): a delete
// that RLS silently blocks (no error, 0 rows) must NOT be reported as success and
// must NOT remove local state, or the row resurrects on reload. On a blocked/failed
// delete we reload from the cloud (the source of truth for this module) and warn.
async function wtDeleteBuilding(bldgId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var b = (d.buildings||[]).find(function(x){ return x.id===bldgId; });
  if (!b) return;
  if (!(await showConfirm('Delete "'+b.name+'" and ALL its floors, rooms, and items? This cannot be undone.', { title:'Delete building', okLabel:'Delete', danger:true }))) return;   // r369: in-app dialog
  try {
    // Cascade descendants first (all carry building_id except checkoffs, keyed by item_id).
    var itemIds = (d.items||[]).filter(function(x){ return x.building_id===bldgId; }).map(function(x){ return x.id; });
    await _wtDelCheckoffsForItems(itemIds);
    await _sb.from('wt_items').delete().eq('building_id',bldgId);
    await _sb.from('wt_rooms').delete().eq('building_id',bldgId);
    await _sb.from('wt_floors').delete().eq('building_id',bldgId);
    var res = await _sb.from('wt_buildings').delete().eq('id',bldgId).select('id');
    if (res.error || !(res.data && res.data.length)) {
      showToast('Building not deleted (no permission or already removed) — refreshing','error');
      await wtLoadProjectData(WT.proj.id); wtNav('dashboard'); return;
    }
    WT.data[WT.proj.id].buildings = d.buildings.filter(function(x){ return x.id!==bldgId; });
    WT.data[WT.proj.id].floors    = (d.floors||[]).filter(function(x){ return x.building_id!==bldgId; });
    WT.data[WT.proj.id].rooms     = (d.rooms||[]).filter(function(x){ return x.building_id!==bldgId; });
    WT.data[WT.proj.id].items     = (d.items||[]).filter(function(x){ return x.building_id!==bldgId; });
    WT.data[WT.proj.id].checkoffs = (d.checkoffs||[]).filter(function(x){ return itemIds.indexOf(x.item_id) < 0; });
    wtNav('dashboard');
    showToast('Building deleted','info');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

async function wtEditFloor(floorId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var f = (d.floors||[]).find(function(x){ return x.id===floorId; });
  if (!f) return;
  var name = (await showPrompt('Edit floor', 'Floor name:', { value: f.name }));   // r369: in-app dialog
  if (!name || !name.trim()) return;
  try {
    _wtMustChange(await _sb.from('wt_floors').update({ name:name.trim() }).eq('id',floorId).select('id'), 'the floor name');
    f.name = name.trim();
    wtRenderBuildingView();
    showToast('Floor renamed','success');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

async function wtDeleteFloor(floorId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var f = (d.floors||[]).find(function(x){ return x.id===floorId; });
  if (!f) return;
  if (!(await showConfirm('Delete "'+f.name+'" and all its rooms and items?', { title:'Delete floor', okLabel:'Delete', danger:true }))) return;   // r369: in-app dialog
  try {
    // Rooms carry floor_id; items carry room_id (not floor_id), so cascade items by their room ids.
    var roomIds = (d.rooms||[]).filter(function(r){ return r.floor_id===floorId; }).map(function(r){ return r.id; });
    var itemIds = (d.items||[]).filter(function(x){ return roomIds.indexOf(x.room_id) >= 0; }).map(function(x){ return x.id; });
    await _wtDelCheckoffsForItems(itemIds);
    for (var i=0;i<roomIds.length;i+=100){ var ch=roomIds.slice(i,i+100); if(ch.length) await _sb.from('wt_items').delete().in('room_id',ch); }
    await _sb.from('wt_rooms').delete().eq('floor_id',floorId);
    var res = await _sb.from('wt_floors').delete().eq('id',floorId).select('id');
    if (res.error || !(res.data && res.data.length)) {
      showToast('Floor not deleted (no permission or already removed) — refreshing','error');
      await wtLoadProjectData(WT.proj.id); wtRenderBuildingView(); return;
    }
    var roomIdSet = new Set(roomIds);
    WT.data[WT.proj.id].floors = (d.floors||[]).filter(function(x){ return x.id!==floorId; });
    WT.data[WT.proj.id].rooms  = (d.rooms||[]).filter(function(x){ return x.floor_id!==floorId; });
    WT.data[WT.proj.id].items  = (d.items||[]).filter(function(x){ return !roomIdSet.has(x.room_id); });
    WT.data[WT.proj.id].checkoffs = (d.checkoffs||[]).filter(function(x){ return itemIds.indexOf(x.item_id) < 0; });
    wtRenderBuildingView();
    showToast('Floor deleted','info');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

async function wtEditRoom(roomId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var r = (d.rooms||[]).find(function(x){ return x.id===roomId; });
  if (!r) return;
  // r671 (Story 10): two prompts in a row, the second a typed unit type ("1br", "studio "…). One window: name + type buttons.
  var res = await wtRoomEditDialog(r);
  if (!res) return;
  var name = res.name, utype = res.type;
  try {
    _wtMustChange(await _sb.from('wt_rooms').update({ name:name.trim(), room_number:name.trim(), unit_type:utype||null }).eq('id',roomId).select('id'), 'the room');
    r.name = name.trim(); r.room_number = name.trim(); r.unit_type = utype||null;
    wtRenderFloorView();
    showToast('Room updated','success');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

function wtRoomEditDialog(r, title) {
  return new Promise(function(resolve){
    var cur = r.unit_type || '';
    var btns = WT_UNIT_DEF.map(function(t){
      return '<button type="button" data-ut="'+t.id+'" onclick="document.querySelectorAll(\'#wt-room-edit [data-ut]\').forEach(function(b){b.style.outline=\'\';b.setAttribute(\'aria-pressed\',\'false\')});this.style.outline=\'3px solid '+t.color+'\';this.setAttribute(\'aria-pressed\',\'true\');document.getElementById(\'wtre-type\').value=\''+t.id+'\'" '+
        'aria-pressed="'+(cur===t.id?'true':'false')+'" style="padding:8px 10px;border-radius:8px;border:1px solid '+t.color+';background:'+t.bg+';color:'+t.color+';font-weight:800;font-size:12px;cursor:pointer;'+(cur===t.id?'outline:3px solid '+t.color:'')+'">'+escHtml(t.id)+'</button>';
    }).join('');
    var html = '<div class="modal-overlay open" id="wt-room-edit" style="z-index:10004"><div class="modal-box sm"><div class="modal-head"><h3>'+escHtml(title||'Edit unit')+'</h3>'+
      '<button class="btn-icon" aria-label="Close" id="wtre-x">✕</button></div><div class="modal-body" style="display:flex;flex-direction:column;gap:12px">'+
      '<div><label class="wiz-label" for="wtre-name">UNIT NAME / NUMBER</label><input id="wtre-name" class="form-control" value="'+escHtml(r.name||r.room_number||'')+'"></div>'+
      '<div><div class="wiz-label">UNIT TYPE</div><div style="display:flex;gap:6px;flex-wrap:wrap">'+btns+'</div><input type="hidden" id="wtre-type" value="'+escHtml(cur)+'"></div>'+
      '<div style="font-size:12px;color:#546e7a">Changing the type does not add or remove items in this unit.</div>'+
      '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn btn-outline" id="wtre-cancel">Cancel</button><button class="btn btn-primary" id="wtre-save">Save</button></div>'+
      '</div></div></div>';
    var old = document.getElementById('wt-room-edit'); if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', html);
    var m = document.getElementById('wt-room-edit');
    var done = function(v){ if (m) m.remove(); resolve(v); };
    document.getElementById('wtre-x').onclick = function(){ done(null); };
    document.getElementById('wtre-cancel').onclick = function(){ done(null); };
    document.getElementById('wtre-save').onclick = function(){
      var n = (document.getElementById('wtre-name').value || '').trim();
      if (!n) { showToast('Unit name is required','warning'); return; }
      done({ name:n, type:(document.getElementById('wtre-type').value || null) });
    };
    setTimeout(function(){ var i = document.getElementById('wtre-name'); if (i) { i.focus(); i.select(); } }, 30);
  });
}

async function wtDeleteRoom(roomId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var r = (d.rooms||[]).find(function(x){ return x.id===roomId; });
  if (!r) return;
  var _rItemIds = (d.items||[]).filter(function(x){ return x.room_id===roomId; }).map(function(x){ return x.id; });
  var _rWork = (d.checkoffs||[]).filter(function(c){ return _rItemIds.indexOf(c.item_id) >= 0; }).length;   // r671: say what is lost
  if (!(await showConfirm('Delete unit "'+r.name+'" and its '+_rItemIds.length+' items?'+(_rWork ? ' '+_rWork+' check-off'+(_rWork>1?'s':'')+' on them will be deleted too.' : ''), { title:'Delete unit', okLabel:'Delete', danger:true }))) return;   // r369: in-app dialog
  try {
    var itemIds = (d.items||[]).filter(function(x){ return x.room_id===roomId; }).map(function(x){ return x.id; });
    await _wtDelCheckoffsForItems(itemIds);
    await _sb.from('wt_items').delete().eq('room_id',roomId);
    var res = await _sb.from('wt_rooms').delete().eq('id',roomId).select('id');
    if (res.error || !(res.data && res.data.length)) {
      showToast('Room not deleted (no permission or already removed) — refreshing','error');
      await wtLoadProjectData(WT.proj.id); wtRenderFloorView(); return;
    }
    WT.data[WT.proj.id].rooms = (d.rooms||[]).filter(function(x){ return x.id!==roomId; });
    WT.data[WT.proj.id].items = (d.items||[]).filter(function(x){ return x.room_id!==roomId; });
    WT.data[WT.proj.id].checkoffs = (d.checkoffs||[]).filter(function(x){ return itemIds.indexOf(x.item_id) < 0; });
    wtRenderFloorView();
    showToast('Room deleted','info');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

async function wtEditItem(itemId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var item = (d.items||[]).find(function(x){ return x.id===itemId; });
  if (!item) return;
  var name = (await showPrompt('Edit item', 'Item name:', { value: item.name }));   // r369: in-app dialog
  if (!name || !name.trim()) return;
  try {
    _wtMustChange(await _sb.from('wt_items').update({ name:name.trim(), updated_at:new Date().toISOString() }).eq('id',itemId).select('id'), 'the item');
    item.name = name.trim();
    wtRenderRoomView();
    showToast('Item updated','success');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

async function wtDeleteItem(itemId) {
  if (_wtDenyManage()) return;   // r661: matrix, not role list
  var d = wtProjData();
  var item = (d.items||[]).find(function(x){ return x.id===itemId; });
  if (!item || !(await showConfirm('Delete item "'+item.name+'"?', { title:'Delete item', okLabel:'Delete', danger:true }))) return;   // r369: in-app dialog
  try {
    await _sb.from('wt_checkoffs').delete().eq('item_id',itemId);
    var res = await _sb.from('wt_items').delete().eq('id',itemId).select('id');
    if (res.error || !(res.data && res.data.length)) {
      showToast('Item not deleted (no permission or already removed) — refreshing','error');
      await wtLoadProjectData(WT.proj.id); wtRenderRoomView(); return;
    }
    WT.data[WT.proj.id].items     = (d.items||[]).filter(function(x){ return x.id!==itemId; });
    WT.data[WT.proj.id].checkoffs = (d.checkoffs||[]).filter(function(x){ return x.item_id!==itemId; });
    wtRenderRoomView();
    showToast('Item deleted','info');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}

// ─── PROJECT LIST — UPDATED (adds Catalog + Template buttons) ─────────────────
// r662 (MAP-r662): the project list is a roll-up — every active project's % (confirmed phases ÷ all phases), target,
// last activity and status, from ONE server call (wt_projects_rollup: each person's rules decide what they get;
// hours only with wt.viewall). The dashboard card shows the top 5 of the same list.
function wtRollupStatus(p, r, now) {
  now = now || new Date();
  // r694 (#9): a job without a confirm step counts Done work (the rollup returns both counts)
  var _cnt = r ? ((typeof wtConfirmOn !== 'function' || wtConfirmOn(p)) ? r.phases_confirmed : (r.phases_done != null ? r.phases_done : r.phases_confirmed)) : 0;
  var pct = (r && r.phases_total) ? Math.min(100, Math.round(_cnt / r.phases_total * 100)) : 0;
  var day = 86400000, today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  var d = function(x){ if (!x) return null; var a = String(x).slice(0,10).split('-'); return new Date(+a[0], +a[1]-1, +a[2]).getTime(); };
  var start = d(p.start_date), target = d(p.target_date);
  var last = r && r.last_activity ? new Date(r.last_activity).getTime() : null;
  var idleDays = last ? Math.floor((now.getTime() - last) / day) : null;
  var expected = null;
  if (start != null && target != null && target > start) expected = Math.max(0, Math.min(100, (today - start) / (target - start) * 100));
  var st;
  if (r && r.phases_total && pct >= 100) st = { key:'done', label:'Done', color:'#2e7d32', bg:'#e8f5e9' };
  else if (target != null && (today > target || (expected != null && pct < Math.floor(expected)))) st = { key:'behind', label:'Behind', color:'#c62828', bg:'#ffebee' };
  else if (idleDays != null && idleDays >= 5 && (start == null || today >= start)) st = { key:'idle', label:'Idle '+idleDays+' days', color:'#8a5a00', bg:'#fff8e1' };
  else if (target == null) st = { key:'no_target', label:'No target date', color:'#546e7a', bg:'#eceff1' };
  else st = { key:'on_track', label:'On track', color:'#2e7d32', bg:'#e8f5e9' };
  st.pct = pct; st.expected = expected == null ? null : Math.round(expected); st.idleDays = idleDays;
  return st;
}
function wtLoadRollup(force) {
  if (!_sb) return Promise.resolve(null);
  if (!force && WT.rollupAt && (Date.now() - WT.rollupAt) < 60000) return Promise.resolve(WT.rollup);
  if (WT._rollupP) return WT._rollupP;
  WT._rollupP = _sb.rpc('wt_projects_rollup').then(function(res){
    WT._rollupP = null;
    if (res.error) { console.warn('wt_projects_rollup', res.error.message); return null; }
    var m = {}; (res.data||[]).forEach(function(r){ m[r.project_id] = r; });
    WT.rollup = m; WT.rollupAt = Date.now();
    return m;
  }, function(e){ WT._rollupP = null; console.warn('wt_projects_rollup', e); return null; });
  return WT._rollupP;
}
function _wtFmtWhen(ts, nowArg) {
  // r671 (Story 10): counted 24-hour blocks, so 11:27 PM two evenings ago read "1 days ago". Calendar days now.
  if (!ts) return '—';
  var t = new Date(ts), now = nowArg ? new Date(nowArg) : new Date();
  var d0 = new Date(t.getFullYear(), t.getMonth(), t.getDate()), d1 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var days = Math.round((d1 - d0) / 86400000);
  if (days <= 0) return 'Today ' + t.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'});
  if (days === 1) return 'Yesterday';
  if (days < 30) return days + ' days ago';
  return t.toLocaleDateString([], { month:'short', day:'numeric', year: (t.getFullYear() !== now.getFullYear() ? 'numeric' : undefined) });
}
function _wtFmtDate(x) {
  if (!x) return 'Not set';
  var a = String(x).slice(0,10).split('-'); var dt = new Date(+a[0], +a[1]-1, +a[2]);
  return dt.toLocaleDateString([], {month:'short', day:'numeric'}) + (dt.getFullYear() !== new Date().getFullYear() ? ', ' + dt.getFullYear() : '');
}
function wtRollupRows(projects) {
  var rm = WT.rollup || {};
  // r671: the filter checked 'complete' — the stored word is 'completed'
  return (projects||[]).filter(function(p){ return !wtIsClosed(p); }).map(function(p){
    var r = rm[p.id] || null;
    return { p:p, r:r, st:wtRollupStatus(p, r) };
  }).sort(function(a,b){
    var w = { behind:0, idle:1, no_target:2, on_track:3, done:4 };
    return (w[a.st.key]-w[b.st.key]) || String((b.r&&b.r.last_activity)||'').localeCompare(String((a.r&&a.r.last_activity)||''));
  });
}
function wtRenderProjectList() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'list';
  var projects = (typeof wtGetVisibleProjects==='function') ? wtGetVisibleProjects() : (DB.wtProjects || []);
  WT._listSig = wtProjSig(projects);   // r695: what this screen shows, so a refresh knows when it's out of date
  var canCreate = typeof hasPermission!=='function' || hasPermission('wt.create');
  var showHours = typeof hasPermission!=='function' || hasPermission('wt.viewall');
  var rows = wtRollupRows(projects);
  var loaded = !!WT.rollup;
  var kpi = function(label, val, color){ return '<div class="card" style="margin:0;padding:12px 14px"><div style="font-size:11px;font-weight:700;color:'+(color||'#546e7a')+';letter-spacing:.05em">'+label+'</div><div style="font-size:26px;font-weight:800;color:'+(color||'#0d1b2a')+'">'+val+'</div></div>'; };
  var sum = function(k){ return rows.reduce(function(a,x){ return a + ((x.r && x.r[k] && !(k === 'waiting_confirm' && !wtConfirmOn(x.p))) ? x.r[k] : 0); }, 0); };   // r694: no confirm step → nothing waits
  var th = 'text-align:left;padding:10px 12px;font-size:11px;font-weight:700;color:#546e7a;letter-spacing:.05em;text-transform:uppercase;background:#f5f7fa;border-bottom:1px solid #e6ebf0';
  var td = 'padding:11px 12px;border-bottom:1px solid #eef2f6;vertical-align:middle;font-size:13.5px';
  el.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:12px">'+
      '<h2 style="margin:0;font-size:22px;font-weight:800;color:#0d1b2a">✅ Work Tracking</h2>'+
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'+
        '<span id="wt-online-badge" style="font-size:12px;font-weight:600;padding:4px 10px;border-radius:20px;background:#f5f5f5"></span>'+
        (wtCanManage() ? '<button class="btn btn-outline btn-sm" onclick="wtOpenCatalogManager()">🔌 Item Catalog</button>' : '')+
        (wtCanManage() ? '<button class="btn btn-outline btn-sm" onclick="wtOpenTemplateManager()">📋 Room Templates</button>' : '')+
        (wtCanEditRules() ? '<button class="btn btn-outline btn-sm" onclick="wtOpenRules()">⚙ Rules</button>' : '')+   // r694
        (canCreate ? '<button class="btn btn-primary" onclick="openNewProjectWizard()">+ New Project</button>' : '')+
      '</div>'+
    '</div>'+
    (!projects.length
      ? (canCreate
          ? '<div class="card" style="text-align:center;padding:60px 20px;color:#90a4ae">'+
              '<div style="font-size:48px;margin-bottom:16px">🏗</div>'+
              '<div style="font-size:18px;font-weight:700;margin-bottom:8px">No projects yet</div>'+
              '<div style="font-size:14px;margin-bottom:24px">Build your first project with the guided wizard — it generates every room and item automatically.</div>'+
              '<button class="btn btn-primary" onclick="openNewProjectWizard()">+ Create First Project</button>'+
            '</div>'
          : '<div class="card" style="text-align:center;padding:60px 20px;color:#90a4ae">'+
              '<div style="font-size:48px;margin-bottom:16px">📋</div>'+
              '<div style="font-size:18px;font-weight:700;margin-bottom:8px">No projects assigned to you</div>'+
              '<div style="font-size:14px">Projects appear here once you\'re assigned to their work order. Check with your office if you expected to see one.</div>'+
            '</div>')
      : '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:14px">'+
          kpi('ACTIVE PROJECTS', rows.length)+
          kpi('BEHIND TARGET', loaded ? rows.filter(function(x){ return x.st.key==='behind'; }).length : '…', '#c62828')+
          kpi('WAITING TO CONFIRM', loaded ? sum('waiting_confirm') : '…')+
          kpi('OPEN ISSUES', loaded ? sum('open_issues') : '…')+
        '</div>'+
        '<div class="wt-list" style="overflow-x:auto;border-radius:10px;box-shadow:0 1px 3px rgba(13,27,42,.1);background:#fff">'+   // r688: class for dark mode
          '<table style="width:100%;border-collapse:separate;border-spacing:0;min-width:760px">'+
            '<thead><tr><th scope="col" style="'+th+';width:30%">Project</th><th scope="col" style="'+th+'">Type</th><th scope="col" style="'+th+';width:20%">Progress</th><th scope="col" style="'+th+'">Target</th><th scope="col" style="'+th+'">Last activity</th>'+
              (showHours ? '<th scope="col" style="'+th+';text-align:right">Hours</th>' : '')+'<th scope="col" style="'+th+'">Status</th></tr></thead>'+
            '<tbody>'+rows.map(function(x){
              var p = x.p, r = x.r, st = x.st;
              var wo = p.work_order_id ? (DB.workOrders||[]).find(function(w){ return w.id===p.work_order_id; }) : null;
              var sub = [wo && wo.woNumber, p.customer_name].filter(Boolean).join(' · ');
              var hrs = '—';
              if (r && (r.actual_hours != null || r.budget_hours != null)) {
                var a = r.actual_hours != null ? Number(r.actual_hours) : 0, b = r.budget_hours != null ? Number(r.budget_hours) : null;
                hrs = '<span style="font-weight:700'+(b!=null&&a>b?';color:#c62828':'')+'">'+a.toLocaleString()+'</span>'+(b!=null?' / '+b.toLocaleString()+' h':' h · no budget');
              }
              return '<tr style="cursor:pointer" onclick="wtOpenProject(\''+p.id+'\')">'+
                '<th scope="row" style="'+td+';text-align:left;text-transform:none;letter-spacing:normal;font-weight:400"><div style="font-weight:800;color:#0d1b2a">'+escHtml(p.name||'')+(p.work_order_id?'':' <span class="wt-nowo" title="No work order — techs can\'t see this job" style="font-size:10.5px;font-weight:800;color:#bf360c;background:#fff3e0;border-radius:8px;padding:2px 7px;margin-left:4px">No WO</span>')+'</div>'+(sub?'<div style="font-size:12px;color:#546e7a;font-weight:400">'+escHtml(sub)+'</div>':'')+'</th>'+
                '<td style="'+td+'">'+(p.job_shape==='commercial'?'Commercial':'Apartments')+'</td>'+
                '<td style="'+td+'">'+(r ? '<div style="display:flex;align-items:center;gap:8px"><div style="flex:1;height:8px;background:#edf0f4;border-radius:4px"><div style="width:'+st.pct+'%;height:8px;background:#1565c0;border-radius:4px"></div></div><b>'+st.pct+'%</b></div>' : '<span style="color:#90a4ae">'+(loaded?'—':'…')+'</span>')+'</td>'+
                '<td style="'+td+'">'+escHtml(_wtFmtDate(p.target_date))+'</td>'+
                '<td style="'+td+'">'+escHtml(r ? _wtFmtWhen(r.last_activity) : '…')+'</td>'+
                (showHours ? '<td style="'+td+';text-align:right;white-space:nowrap">'+hrs+'</td>' : '')+
                '<td style="'+td+'">'+(r ? '<span style="font-size:11.5px;font-weight:700;color:'+st.color+';background:'+st.bg+';border-radius:10px;padding:4px 9px;white-space:nowrap">'+escHtml(st.label)+'</span>' : '')+'</td>'+
              '</tr>';
            }).join('')+'</tbody></table></div>'+
        '<div style="font-size:12px;color:#546e7a;margin-top:8px;line-height:1.5">% = confirmed phases out of all phases. Behind = below a straight line from start date to target finish. Idle = no check-off for 5+ days.</div>'
    ) + wtClosedListHTML();
  wtUpdateOnlineBadge();
  if (!loaded || (Date.now() - (WT.rollupAt||0)) > 60000) wtLoadRollup().then(function(m){ if (m && WT.view === 'list' && document.getElementById('wt-main')) wtRenderProjectList(); });
}

// r671: closed projects — a link under the list; the list itself shows active jobs only
function wtClosedListHTML() {
  var can = typeof hasPermission!=='function' || hasPermission('wt.close') || hasPermission('wt.viewall');
  if (!can) return '';
  var list = WT.showClosed ? (WT.closedList || []) : null;
  return '<div style="margin-top:14px">'+
    '<button class="btn btn-outline btn-sm" onclick="wtToggleClosedList()">'+(WT.showClosed ? 'Hide closed projects' : 'Show closed projects')+'</button>'+
    (list ? (list.length
      ? '<div class="card" style="margin-top:10px;padding:0;overflow:hidden">'+list.map(function(p){
          return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;border-top:1px solid #eef2f6;flex-wrap:wrap">'+
            '<div><div style="font-weight:800;color:#0d1b2a">'+escHtml(p.name||'')+'</div><div style="font-size:12px;color:#546e7a">'+
              escHtml([p.customer_name, 'Closed'+(p.closed_at?' '+new Date(p.closed_at).toLocaleDateString():'')+(p.closed_by_name?' by '+p.closed_by_name:'')].filter(Boolean).join(' · '))+'</div></div>'+
            ((typeof hasPermission!=='function' || hasPermission('wt.close')) ? '<button class="btn btn-outline btn-sm" onclick="wtReopenFromList(\''+p.id+'\')">Reopen</button>' : '')+
          '</div>';
        }).join('')+'</div>'
      : '<div style="font-size:13px;color:#90a4ae;margin-top:8px">No closed projects.</div>') : '')+
  '</div>';
}

// ─── UPDATED DASHBOARD (adds Edit button) ─────────────────────────────────────
function wtRenderDashboard() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'dashboard';
  var p = WT.proj; if (!p) return;
  wtMaybeRefresh('dashboard'); wtSaveViewState();   // r671
  var d = wtProjData();
  var buildings = d.buildings || [];

  el.innerHTML =
    wtNavBar()+
    (typeof wtNextStepsCard === 'function' ? wtNextStepsCard(p) : '')+   // r684: what to do next after the builder
    '<div class="card" style="margin-bottom:16px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">'+
        '<div>'+
          '<div style="font-size:20px;font-weight:800;color:#0d1b2a">'+escHtml(p.name)+'</div>'+
          (p.customer_name?'<div style="font-size:13px;color:#546e7a">'+escHtml(p.customer_name)+'</div>':'')+
        '</div>'+
          wtRenderAssignmentPanel()+
        '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
          (wtCanManage() ? '<button class="btn btn-outline btn-sm" onclick="wtEditProject()">✏ Edit</button>' : '')+
          '<button class="btn btn-outline btn-sm" onclick="wtNav(\'field\')">📱 Field View</button>'+
          // r663: the same screen holds the office's Acknowledge panel — r662 hid it from the office (wt.acknowledge without wt.confirm)
          ((typeof hasPermission!=='function'||hasPermission('wt.confirm')||hasPermission('wt.acknowledge')) ? '<button class="btn btn-outline btn-sm" onclick="wtNav(\'confirm\')">✅ '+((typeof hasPermission==='function'&&!hasPermission('wt.confirm'))?'Acknowledge':'Confirm')+'</button>' : '')+
          ((typeof hasPermission!=='function'||hasPermission('wt.rework')||hasPermission('wt.confirm')) ? '<button class="btn btn-outline btn-sm" onclick="wtNav(\'reworks\')">🔄 Reworks</button>' : '')+
          '<button class="btn btn-outline btn-sm" onclick="wtNav(\'flags\')">🚩 Flags</button>'+
          (!wtIsFieldTech() ? '<button class="btn btn-outline btn-sm" onclick="wtNav(\'reports\')">📈 Reports</button>' : '')+
          // r695: no Team button — the team comes from the work order (panel → "Change on WO-…")
          (wtCanManage() ? '<button class="btn btn-primary btn-sm" onclick="wtAddBuilding()">+ Building</button>' : '')+
        '</div>'+
      '</div>'+
      '<div style="margin-top:16px;display:flex;gap:6px">'+
        WT_PHASES.map(function(ph){
          var pct = wtPhasePct(ph.id, null);
          return '<div style="flex:1;min-width:0">'+
            '<div style="font-size:10px;font-weight:700;color:'+ph.color+';margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+ph.short+'</div>'+
            '<div style="background:#e0e0e0;border-radius:3px;height:10px">'+
              '<div style="background:'+ph.color+';height:10px;border-radius:3px;width:'+pct+'%"></div>'+
            '</div>'+
            '<div style="font-size:10px;color:#546e7a;margin-top:2px">'+pct+'%</div>'+
          '</div>';
        }).join('')+
      '</div>'+
    '</div>'+
    '<div style="display:flex;gap:4px;margin-bottom:16px">'+
      ['heatmap','table','day'].concat(typeof wtPlanTabHTML === 'function' ? ['plan'] : []).map(function(t){
        return '<button onclick="wtDashTab(\''+t+'\')" style="padding:7px 16px;font-size:12px;font-weight:600;border:2px solid '+(WT.dashTab===t?'#1565c0':'#e0e0e0')+';border-radius:8px;background:'+(WT.dashTab===t?'#1565c0':'#fff')+';color:'+(WT.dashTab===t?'#fff':'#546e7a')+';cursor:pointer">'+
          {heatmap:'🔥 Heatmap',table:'📊 Phase Table',day:'📅 Day Drill',plan:'🗺 Floor plans'}[t]+
        '</button>';
      }).join('')+
    '</div>'+
    '<div id="wt-dash-content">'+wtRenderDashContent()+'</div>';
}

// ─── UPDATED BUILDING VIEW (adds edit/delete buttons) ─────────────────────────
function wtRenderBuildingView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'building';
  var d = wtProjData();
  var b = (d.buildings||[]).find(function(x){ return x.id===WT.bldgId; });
  if (!b) { wtNav('dashboard'); return; }
  var floors = (d.floors||[]).filter(function(f){ return f.building_id===b.id; });
  var items  = (d.items||[]).filter(function(i){ return i.building_id===b.id; });

  el.innerHTML = wtNavBar()+
    '<div class="card" style="margin-bottom:16px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">'+
        '<div>'+
          '<div style="font-size:20px;font-weight:800;color:#0d1b2a">'+escHtml(b.name)+'</div>'+
          '<div style="font-size:12px;color:#546e7a">'+floors.length+' floors · '+items.length+' items · '+wtBuildingPct(b.id)+'% complete</div>'+
        '</div>'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
          '<button class="btn btn-outline btn-sm" onclick="wtEditBuilding(\''+b.id+'\')">✏ Rename</button>'+
          '<button class="btn btn-outline btn-sm" style="color:#c62828;border-color:#ffcdd2" onclick="wtDeleteBuilding(\''+b.id+'\')">🗑 Delete</button>'+
          '<button class="btn btn-outline btn-sm" onclick="wtAddFloor(\''+b.id+'\')">+ Floor</button>'+
          '<button class="btn btn-outline btn-sm" onclick="wtOpenDuplicateBuildingModal(\''+b.id+'\')" style="color:#1565c0;border-color:#1565c0">&#x2398; Duplicate</button>'+
          '<button data-save-main class="btn btn-primary btn-sm" onclick="wtSaveBuildingTemplate(\''+b.id+'\')">💾 Save Template</button>'+
        '</div>'+
      '</div>'+
      '<div style="display:flex;gap:6px">'+
        WT_PHASES.map(function(ph){
          var pct = wtPhasePct(ph.id, b.id);
          return '<div style="flex:1;min-width:0">'+
            '<div style="font-size:10px;font-weight:700;color:'+ph.color+';margin-bottom:3px">'+ph.short+'</div>'+
            '<div style="background:#e0e0e0;border-radius:3px;height:8px"><div style="background:'+ph.color+';height:8px;border-radius:3px;width:'+pct+'%"></div></div>'+
            '<div style="font-size:10px;color:#546e7a;margin-top:2px">'+pct+'%</div>'+
          '</div>';
        }).join('')+
      '</div>'+
    '</div>'+
    (floors.length
      ? floors.map(function(f){
          var fRooms = (d.rooms||[]).filter(function(r){ return r.floor_id===f.id; });
          var fItems = (d.items||[]).filter(function(i){ return fRooms.some(function(r){ return r.id===i.room_id; }); });
          var fPct   = fItems.length ? Math.round(fItems.filter(function(i){ return wtItemPct(i)===100; }).length/fItems.length*100) : 0;
          return '<div class="card" style="margin-bottom:10px;border-left:3px solid #1565c0">'+
            '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">'+
              '<div style="cursor:pointer;flex:1" onclick="wtNavFloor(\''+f.id+'\')">'+
                '<div style="font-size:15px;font-weight:700;color:#0d1b2a">'+escHtml(f.name)+'</div>'+
                '<div style="font-size:12px;color:#546e7a">'+fRooms.length+' rooms · '+fItems.length+' items</div>'+
              '</div>'+
              '<div style="display:flex;align-items:center;gap:8px">'+
                '<div style="text-align:right;cursor:pointer" onclick="wtNavFloor(\''+f.id+'\')">'+
                  '<div style="font-size:20px;font-weight:800;color:#1565c0">'+fPct+'%</div>'+
                  '<div style="font-size:10px;color:#90a4ae">complete</div>'+
                '</div>'+
                '<button onclick="wtQuickAddRoom(\''+f.id+'\',\''+f.building_id+'\')" style="padding:4px 10px;font-size:11px;border:1px solid #2e7d32;border-radius:6px;background:#e8f5e9;color:#2e7d32;cursor:pointer;font-weight:700">+ Room</button>'+
                '<button onclick="wtEditFloor(\''+f.id+'\')" style="padding:4px 8px;font-size:11px;border:1px solid #e0e0e0;border-radius:6px;background:#fff;cursor:pointer">✏</button>'+
                '<button onclick="wtDeleteFloor(\''+f.id+'\')" style="padding:4px 8px;font-size:11px;border:1px solid #ffcdd2;border-radius:6px;background:#fff;color:#c62828;cursor:pointer">🗑</button>'+
              '</div>'+
            '</div>'+
            '<div style="background:#e0e0e0;border-radius:3px;height:5px;margin-top:8px">'+
              '<div style="background:#1565c0;height:5px;border-radius:3px;width:'+fPct+'%"></div></div>'+
          '</div>';
        }).join('')
      : '<div class="card" style="text-align:center;padding:40px;color:#90a4ae">No floors yet.</div>'
    );
}

// ─── UPDATED FLOOR VIEW (adds edit/delete on rooms) ───────────────────────────
function wtRenderFloorView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'floor';
  var d = wtProjData();
  var f = (d.floors||[]).find(function(x){ return x.id===WT.floorId; });
  if (!f) { wtNavBuilding(WT.bldgId); return; }
  WT.bldgId = f.building_id;
  var rooms = (d.rooms||[]).filter(function(r){ return r.floor_id===f.id; });

  el.innerHTML = wtNavBar()+
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:8px">'+
      '<h3 style="margin:0;font-size:18px;font-weight:800;color:#0d1b2a">'+escHtml(f.name)+'</h3>'+
      '<div style="display:flex;gap:8px">'+
        '<button class="btn btn-outline btn-sm" onclick="wtOpenRenumberTool(\''+f.id+'\')" style="color:#6a1b9a;border-color:#ce93d8">&#x2116; Renumber</button>'+
        '<button class="btn btn-outline btn-sm" onclick="wtAddRoom(\''+f.id+'\',\''+f.building_id+'\')" >+ Add Room</button>'+
      '</div>'+
    '</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px">'+
      rooms.map(function(r){
        var rItems = (d.items||[]).filter(function(i){ return i.room_id===r.id; });
        var pct = rItems.length ? Math.round(rItems.reduce(function(s,i){ return s+wtItemPct(i); },0)/rItems.length) : 0;
        var col = pct===100?'#2e7d32':pct>0?'#1565c0':'#90a4ae';
        return '<div class="card" style="border-top:3px solid '+col+';padding:14px;position:relative">'+
          '<div style="position:absolute;top:8px;right:8px;display:flex;gap:4px">'+
            '<button onclick="event.stopPropagation();wtEditRoom(\''+r.id+'\')" style="padding:2px 6px;font-size:10px;border:1px solid #e0e0e0;border-radius:4px;background:#fff;cursor:pointer">✏</button>'+
            '<button onclick="event.stopPropagation();wtDeleteRoom(\''+r.id+'\')" style="padding:2px 6px;font-size:10px;border:1px solid #ffcdd2;border-radius:4px;background:#fff;color:#c62828;cursor:pointer">🗑</button>'+
          '</div>'+
          '<div style="cursor:pointer" onclick="wtNavRoom(\''+r.id+'\')">'+
            '<div style="font-size:14px;font-weight:800;color:#0d1b2a;margin-bottom:2px;padding-right:40px">'+escHtml(r.name)+'</div>'+
            (r.unit_type?'<div style="font-size:11px;color:#546e7a;margin-bottom:8px">'+escHtml(r.unit_type)+'</div>':'')+
            '<div style="font-size:22px;font-weight:900;color:'+col+'">'+pct+'%</div>'+
            '<div style="background:#e0e0e0;border-radius:3px;height:4px;margin:4px 0">'+
              '<div style="background:'+col+';height:4px;border-radius:3px;width:'+pct+'%"></div></div>'+
            '<div style="font-size:11px;color:#90a4ae">'+rItems.length+' items</div>'+
          '</div>'+
        '</div>';
      }).join('')+
      '<div class="card" style="cursor:pointer;border:2px dashed #e0e0e0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;color:#90a4ae;min-height:100px" '+
        'onclick="wtAddRoom(\''+f.id+'\',\''+f.building_id+'\')" onmouseenter="this.style.borderColor=\'#1565c0\';this.style.color=\'#1565c0\'" onmouseleave="this.style.borderColor=\'#e0e0e0\';this.style.color=\'#90a4ae\'">'+
        '<div style="font-size:24px">+</div><div style="font-size:12px;font-weight:600">Add Room</div>'+
      '</div>'+
    '</div>';
}

// ─── UPDATED ROOM VIEW (adds edit/delete on items) ────────────────────────────
function wtRenderRoomView() {
  wtApplyWords();   // r700: every draw path applies the company's words (a screen drawn before settings arrived kept the standard step names)
  var el = document.getElementById('wt-main'); if (!el) return;
  WT.view = 'room';
  var d = wtProjData();
  var r = (d.rooms||[]).find(function(x){ return x.id===WT.roomId; });
  if (!r) { wtNavFloor(WT.floorId); return; }
  WT.bldgId = r.building_id; WT.floorId = r.floor_id;
  var items = (d.items||[]).filter(function(i){ return i.room_id===r.id; });
  var rPct = items.length ? Math.round(items.reduce(function(s,i){ return s+wtItemPct(i); },0)/items.length) : 0;

  el.innerHTML = wtNavBar()+
    '<div class="card" style="margin-bottom:16px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">'+
        '<div>'+
          '<div style="font-size:20px;font-weight:800;color:#0d1b2a">'+escHtml(r.name)+'</div>'+
          (r.unit_type?'<div style="font-size:12px;color:#546e7a">'+escHtml(r.unit_type)+' · '+items.length+' items</div>':'')+
        '</div>'+
        '<div style="display:flex;gap:8px">'+
          '<button class="btn btn-outline btn-sm" onclick="wtEditRoom(\''+r.id+'\')">✏ Edit Room</button>'+
          '<button class="btn btn-outline btn-sm" onclick="wtAddItem(\''+r.id+'\',\''+r.building_id+'\')">+ Add Items</button>'+
          '<button class="btn btn-outline btn-sm" onclick="wtAddFlag(null,\''+r.id+'\')">🚩 Flag</button>'+
        '</div>'+
      '</div>'+
      '<div style="margin-top:8px;background:#e0e0e0;border-radius:4px;height:8px">'+
        '<div style="background:'+(rPct===100?'#2e7d32':'#1565c0')+';height:8px;border-radius:4px;width:'+rPct+'%"></div>'+
      '</div>'+
    '</div>'+
    items.map(function(item){ return wtItemChecklistCard(item, d); }).join('')+
    (!items.length?'<div class="card" style="text-align:center;padding:60px 20px;color:#90a4ae">'+
    '<div style="font-size:36px;margin-bottom:12px">&#x1F4CB;</div>'+
    '<div style="font-size:15px;font-weight:700;margin-bottom:8px;color:#546e7a">No items yet</div>'+
    '<div style="font-size:13px;margin-bottom:20px">Open your catalog and select what belongs in this room.</div>'+
    '<button class="btn btn-primary" onclick="wtOpenItemPicker(\''+r.id+'\',\''+r.building_id+'\')" >&#x1F4CB; Add Items from Catalog</button>'+
    '</div>':'');
}

// ─── UPDATED ITEM CHECKLIST CARD (adds edit/delete) ───────────────────────────
function wtItemChecklistCard(item, d) {
  var phases = wtItemPhases(item);
  var pct    = wtItemPct(item);
  var itype  = WT_ITEM_TYPES[item.item_type] || WT_ITEM_TYPES.other;

  return '<div class="card" style="margin-bottom:10px">'+
    '<div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:10px">'+
      '<div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">'+
        '<span style="font-size:18px;flex-shrink:0">'+itype.icon+'</span>'+
        '<div style="min-width:0">'+
          '<div style="font-size:14px;font-weight:700;color:#0d1b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+escHtml(item.name)+'</div>'+
          '<div style="font-size:11px;color:#546e7a">'+itype.label+
            (item.cable_count?' · '+item.cable_count+'× '+(item.cable_types||[]).join(','): '')+
          '</div>'+
        '</div>'+
      '</div>'+
      '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">'+
        '<span style="font-size:16px;font-weight:800;color:'+(pct===100?'#2e7d32':pct>0?'#1565c0':'#90a4ae')+'">'+pct+'%</span>'+
        '<button onclick="wtEditItem(\''+item.id+'\')" style="padding:3px 7px;font-size:10px;border:1px solid #e0e0e0;border-radius:4px;background:#fff;cursor:pointer">✏</button>'+
        '<button onclick="wtDeleteItem(\''+item.id+'\')" style="padding:3px 7px;font-size:10px;border:1px solid #ffcdd2;border-radius:4px;background:#fff;color:#c62828;cursor:pointer">🗑</button>'+
      '</div>'+
    '</div>'+
    '<div style="display:flex;gap:4px;flex-wrap:nowrap">'+
      phases.map(function(phId){
        var ph = WT_PHASES_ALL.find(function(x){ return x.id===phId; }) || {};
        var co = wtGetCheckoff(item.id, phId);
        var st = co ? co.status : 'pending';
        var bg = st==='confirmed'?ph.color:st==='complete'?ph.bg:'#f5f5f5';
        var clr= st==='confirmed'?'#fff':st==='complete'?ph.color:'#90a4ae';
        var icon=st==='confirmed'?'✅':st==='complete'?'⏳':st==='rejected'?'❌':'';
        return '<button onclick="openWTCheckoffModal(\''+item.id+'\',\''+phId+'\')" '+
          'style="flex:1;min-width:0;padding:7px 2px;border:2px solid '+(st==='pending'?'#e0e0e0':ph.color)+';border-radius:8px;background:'+bg+';color:'+clr+';font-size:10px;font-weight:700;cursor:pointer;text-align:center;line-height:1.2">'+
          (icon?icon+' ':'')+escHtml(ph.short||phId)+
          (co&&Array.isArray(co.checked_by)&&co.checked_by.length?'<div style="font-size:8px;margin-top:1px;opacity:.8">'+co.checked_by.map(function(t){ return (t.user_name||'').split(' ')[0]; }).join('+')+'</div>':'')+
        '</button>';
      }).join('')+
    '</div>'+
  '</div>';
}


// ─── DUPLICATE BUILDING ───────────────────────────────────────────────────────
function wtOpenDuplicateBuildingModal(bldgId) {
  var d = wtProjData();
  var src = (d.buildings||[]).find(function(b){ return b.id===bldgId; });
  if (!src) return;

  // Auto-suggest next name
  var suggestName = (function(){
    var m = src.name.match(/^(.*?)(\d+)(\s*)$/);
    if (m) {
      var nums = (d.buildings||[]).map(function(b){
        var bm = b.name.match(/^(.*?)(\d+)(\s*)$/);
        return bm && bm[1]===m[1] ? parseInt(bm[2]) : 0;
      });
      return m[1] + (Math.max.apply(null,nums)+1) + m[3];
    }
    return src.name + ' (copy)';
  })();

  var types = wtGetBuildingTypes();
  var typeOpts = types.map(function(t){
    return '<option value="'+t.id+'"'+(t.id===src.building_type?' selected':'')+'>'+escHtml(t.label)+'</option>';
  }).join('');

  var srcFloors  = (d.floors||[]).filter(function(f){ return f.building_id===bldgId; });
  var srcRooms   = (d.rooms||[]).filter(function(r){ return r.building_id===bldgId; });
  var srcItems   = (d.items||[]).filter(function(i){ return i.building_id===bldgId; });

  var html = '<div class="modal-overlay open" id="wt-dup-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head"><h3>&#x2398; Duplicate Building</h3>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-dup-modal\').remove()">&#x2715;</button></div>'+
      '<div class="modal-body">'+
        '<div style="padding:12px;background:#e3f2fd;border-radius:8px;margin-bottom:16px;font-size:13px;color:#1565c0">'+
          'Copies all floors, rooms, and items from <strong>'+escHtml(src.name)+'</strong>.<br>'+
          '<span style="font-size:11px">'+srcFloors.length+' floors &nbsp;·&nbsp; '+srcRooms.length+' rooms &nbsp;·&nbsp; '+srcItems.length+' items &nbsp;·&nbsp; Room numbers carry over &nbsp;·&nbsp; No check-off history copied.</span>'+
        '</div>'+
        '<div style="margin-bottom:14px"><label class="wiz-label">NEW BUILDING NAME</label>'+
          '<input id="dup-name" class="form-control" value="'+escHtml(suggestName)+'"></div>'+
        '<div style="margin-bottom:20px"><label class="wiz-label">TYPE</label>'+
          '<select id="dup-type" class="form-control">'+typeOpts+'</select></div>'+
        '<button class="btn btn-primary" style="width:100%" id="dup-btn" onclick="wtDuplicateBuilding(\''+bldgId+'\')">&#x2398; Duplicate Building</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-dup-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  setTimeout(function(){ var el=document.getElementById('dup-name'); if(el){el.focus();el.select();} },100);
}

async function wtDuplicateBuilding(srcBldgId) {
  var name = (document.getElementById('dup-name')||{}).value||'';
  var type = (document.getElementById('dup-type')||{}).value||'residential';
  if (!name.trim()) { showToast('Name is required','warning'); return; }

  var btn = document.getElementById('dup-btn');
  if (btn) { btn.disabled=true; btn.textContent='Duplicating...'; }

  var d = wtProjData();
  var srcFloors = (d.floors||[]).filter(function(f){ return f.building_id===srcBldgId; });

  try {
    // 1 — Create new building
    var { data:newBldg, error:be } = await _sb.from('wt_buildings').insert({
      project_id: WT.proj.id, name: name.trim(),
      building_type: type, sort_order: (d.buildings||[]).length
    }).select().single();
    if (be) throw be;
    d.buildings.push(newBldg);

    // 2 — Duplicate each floor
    for (var fi=0; fi<srcFloors.length; fi++) {
      var srcFl = srcFloors[fi];
      var { data:newFl, error:fe } = await _sb.from('wt_floors').insert({
        building_id: newBldg.id, project_id: WT.proj.id,
        name: srcFl.name, floor_number: srcFl.floor_number, sort_order: srcFl.sort_order
      }).select().single();
      if (fe) throw fe;
      d.floors.push(newFl);

      // 3 — Duplicate rooms (same names = same numbers)
      var srcRooms = (d.rooms||[]).filter(function(r){ return r.floor_id===srcFl.id; })
        .sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); });

      if (!srcRooms.length) continue;

      var roomInserts = srcRooms.map(function(r){
        return { floor_id:newFl.id, building_id:newBldg.id, project_id:WT.proj.id,
          name:r.name, room_number:r.room_number||r.name, unit_type:r.unit_type, sort_order:r.sort_order };
      });

      var { data:newRooms, error:re } = await _sb.from('wt_rooms').insert(roomInserts).select();
      if (re) throw re;
      d.rooms.push.apply(d.rooms, newRooms);

      // 4 — Duplicate items (no check-offs)
      var itemInserts = [];
      for (var ri=0; ri<srcRooms.length; ri++) {
        var srcItems = (d.items||[]).filter(function(i){ return i.room_id===srcRooms[ri].id; })
          .sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); });
        srcItems.forEach(function(item){
          itemInserts.push({
            room_id:newRooms[ri].id, building_id:newBldg.id, project_id:WT.proj.id,
            name:item.name, category:item.category, item_type:item.item_type,
            cable_count:item.cable_count||0, cable_types:item.cable_types||[],
            outlet_type:item.outlet_type||null, device_model:item.device_model||null,
            device_serial:item.device_serial||null, source_location:item.source_location||null,
            dest_location:item.dest_location||null,
            phases_required:wtItemPhases(item),
            photo_required_phases:item.photo_required_phases||[],
            sort_order:item.sort_order||0
          });
        });
      }

      // Batch insert items in chunks of 100
      for (var chunk=0; chunk<itemInserts.length; chunk+=100) {
        var batch = itemInserts.slice(chunk, chunk+100);
        var { data:newItems, error:ie } = await _sb.from('wt_items').insert(batch).select();
        if (ie) throw ie;
        d.items.push.apply(d.items, newItems);
      }
    }

    var modal = document.getElementById('wt-dup-modal'); if(modal) modal.remove();
    wtRenderDashboard();
    showToast('&#x2398; "'+name.trim()+'" created — '+d.rooms.filter(function(r){ return r.building_id===newBldg.id; }).length+' rooms, '+d.items.filter(function(i){ return i.building_id===newBldg.id; }).length+' items','success');

  } catch(e) {
    showToast('Error: '+e.message,'error');
    if(btn){ btn.disabled=false; btn.textContent='&#x2398; Duplicate Building'; }
  }
}

// ─── FLOOR RENUMBER TOOL ─────────────────────────────────────────────────────
var _wtRn = { floorId:null, rooms:[], dragSrc:-1 };

function wtOpenRenumberTool(floorId) {
  var d = wtProjData();
  var fl = (d.floors||[]).find(function(f){ return f.id===floorId; });
  if (!fl) return;

  _wtRn.floorId = floorId;
  _wtRn.dragSrc = -1;
  _wtRn.rooms = (d.rooms||[])
    .filter(function(r){ return r.floor_id===floorId; })
    .sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); })
    .map(function(r){ return { id:r.id, currentName:r.name, newName:r.name }; });

  var html = '<div class="modal-overlay open" id="wt-rn-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box" style="max-width:620px;max-height:92vh">'+
      '<div class="modal-head">'+
        '<div><h3>&#x2116; Renumber Rooms</h3>'+
          '<div style="font-size:12px;color:#90a4ae;margin-top:2px">'+escHtml(fl.name)+' &mdash; '+_wtRn.rooms.length+' rooms</div>'+
        '</div>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-rn-modal\').remove()">&#x2715;</button>'+
      '</div>'+
      // Pattern bar
      '<div style="padding:14px 22px;background:#f5f7fa;border-bottom:1px solid #e0e0e0">'+
        '<div style="font-size:11px;font-weight:700;color:#546e7a;margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px">Auto-Pattern Generator</div>'+
        '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">'+
          '<div><label style="font-size:11px;color:#546e7a;display:block;margin-bottom:3px">Prefix</label>'+
            '<input id="rn-prefix" class="form-control" style="width:80px" placeholder="e.g. A-"></div>'+
          '<div><label style="font-size:11px;color:#546e7a;display:block;margin-bottom:3px">Start #</label>'+
            '<input id="rn-start" type="number" class="form-control" style="width:70px;text-align:center" value="1"></div>'+
          '<div><label style="font-size:11px;color:#546e7a;display:block;margin-bottom:3px">Digits</label>'+
            '<select id="rn-digits" class="form-control" style="width:100px">'+
              '<option value="0">None (1,2...)</option>'+
              '<option value="2" selected>2-digit (01...)</option>'+
              '<option value="3">3-digit (001...)</option>'+
            '</select></div>'+
          '<div><label style="font-size:11px;color:#546e7a;display:block;margin-bottom:3px">Suffix</label>'+
            '<input id="rn-suffix" class="form-control" style="width:70px" placeholder="e.g. B"></div>'+
          '<div style="padding-bottom:1px">'+
            '<button onclick="wtRnApplyPattern()" class="btn btn-outline btn-sm" style="white-space:nowrap">&#x21BB; Apply Pattern</button>'+
          '</div>'+
        '</div>'+
      '</div>'+
      // Room list
      '<div class="modal-body" style="overflow-y:auto;max-height:calc(92vh-260px);padding:0">'+
        '<div style="display:grid;grid-template-columns:36px 1fr 1fr;gap:0;font-size:11px;font-weight:700;color:#546e7a;padding:10px 16px;border-bottom:2px solid #e0e0e0;background:#fafafa">'+
          '<span></span><span>CURRENT</span><span>NEW NUMBER</span>'+
        '</div>'+
        '<div id="wt-rn-list">'+wtRnRenderRows()+'</div>'+
      '</div>'+
      '<div style="padding:14px 22px;border-top:1px solid #e0e0e0;display:flex;justify-content:space-between;align-items:center">'+
        '<button class="btn btn-outline" onclick="document.getElementById(\'wt-rn-modal\').remove()">Cancel</button>'+
        '<button class="btn btn-primary" onclick="wtApplyRenumber()">Apply Changes ('+_wtRn.rooms.length+' rooms)</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-rn-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}

function wtRnRenderRows() {
  return _wtRn.rooms.map(function(r, i){
    var changed = r.newName !== r.currentName;
    return '<div draggable="true" id="rn-row-'+i+'" '+
      'ondragstart="wtRnDragStart('+i+')" '+
      'ondragover="event.preventDefault();wtRnDragOver('+i+')" '+
      'ondragend="wtRnDragEnd()" '+
      'style="display:grid;grid-template-columns:36px 1fr 1fr;gap:0;align-items:center;'+
        'padding:8px 16px;border-bottom:1px solid #f0f0f0;'+
        'background:'+(changed?'#fff8e1':'#fff')+';cursor:grab;'+
        'transition:background .15s">'+
      '<span style="font-size:18px;color:#90a4ae;cursor:grab;user-select:none" title="Drag to reorder">&#8942;</span>'+
      '<span style="font-size:13px;color:#546e7a;font-weight:500">'+escHtml(r.currentName)+'</span>'+
      '<div style="padding-right:8px">'+
        '<input value="'+escHtml(r.newName)+'" oninput="_wtRn.rooms['+i+'].newName=this.value;wtRnRefreshChanged()" '+
          'style="width:100%;padding:6px 8px;border:1px solid '+(changed?'#f57c00':'#e0e0e0')+';border-radius:6px;font-size:13px;font-weight:'+(changed?'700':'400')+';'+
          'color:'+(changed?'#e65100':'#0d1b2a')+';box-sizing:border-box">'+
      '</div>'+
    '</div>';
  }).join('');
}

function wtRnRefreshChanged() {
  // Re-color rows without full re-render to avoid losing focus
  _wtRn.rooms.forEach(function(r, i){
    var row = document.getElementById('rn-row-'+i);
    if (!row) return;
    var changed = r.newName !== r.currentName;
    row.style.background = changed ? '#fff8e1' : '#fff';
    var inp = row.querySelector('input');
    if (inp) {
      inp.style.border = '1px solid '+(changed?'#f57c00':'#e0e0e0');
      inp.style.fontWeight = changed?'700':'400';
      inp.style.color = changed?'#e65100':'#0d1b2a';
    }
  });
}

function wtRnDragStart(i) {
  _wtRn.dragSrc = i;
  var row = document.getElementById('rn-row-'+i);
  if (row) row.style.opacity = '0.4';
}

function wtRnDragOver(i) {
  if (_wtRn.dragSrc < 0 || _wtRn.dragSrc === i) return;
  var item = _wtRn.rooms.splice(_wtRn.dragSrc, 1)[0];
  _wtRn.rooms.splice(i, 0, item);
  _wtRn.dragSrc = i;
  var el = document.getElementById('wt-rn-list');
  if (el) el.innerHTML = wtRnRenderRows();
  // Restore opacity on the moved row
  var row = document.getElementById('rn-row-'+i);
  if (row) row.style.opacity = '0.4';
}

function wtRnDragEnd() {
  _wtRn.dragSrc = -1;
  var el = document.getElementById('wt-rn-list');
  if (el) el.innerHTML = wtRnRenderRows();
}

function wtRnRefreshList() {
  var el = document.getElementById('wt-rn-list');
  if (el) el.innerHTML = wtRnRenderRows();
}

function wtRnApplyPattern() {
  var prefix = (document.getElementById('rn-prefix')||{}).value||'';
  var suffix = (document.getElementById('rn-suffix')||{}).value||'';
  var start  = parseInt((document.getElementById('rn-start')||{}).value)||1;
  var digits = parseInt((document.getElementById('rn-digits')||{}).value)||2;
  _wtRn.rooms.forEach(function(r, i){
    var num    = start + i;
    var numStr = digits > 0 ? String(num).padStart(digits,'0') : String(num);
    r.newName  = prefix + numStr + suffix;
  });
  wtRnRefreshList();
}

async function wtApplyRenumber() {
  var changed = _wtRn.rooms.filter(function(r){ return r.newName.trim() && r.newName !== r.currentName; });
  if (!changed.length && _wtRn.rooms.every(function(r,i){ return (r.sort_order||i)===i; })) {
    showToast('No changes to apply','info');
    return;
  }

  var btn = document.querySelector('#wt-rn-modal .btn-primary');
  if (btn) { btn.disabled=true; btn.textContent='Saving...'; }

  try {
    // Update each room — name + sort_order
    for (var i=0; i<_wtRn.rooms.length; i++) {
      var r = _wtRn.rooms[i];
      var newName = r.newName.trim() || r.currentName;
      _wtMustChange(await _sb.from('wt_rooms').update({
        name: newName, room_number: newName, sort_order: i
      }).eq('id', r.id).select('id'), 'room '+newName);
      // Update local cache
      var cached = (WT.data[WT.proj.id].rooms||[]).find(function(x){ return x.id===r.id; });
      if (cached) { cached.name=newName; cached.room_number=newName; cached.sort_order=i; }
    }
    var modal = document.getElementById('wt-rn-modal'); if(modal) modal.remove();
    wtRenderFloorView();
    showToast('&#x2116; '+_wtRn.rooms.length+' rooms renumbered','success');
  } catch(e) {
    showToast('Error: '+e.message,'error');
    if(btn){ btn.disabled=false; btn.textContent='Apply Changes ('+_wtRn.rooms.length+' rooms)'; }
  }
}

// Quick-add room from building view (without navigating to floor)
function wtQuickAddRoom(floorId, buildingId) {
  var d = wtProjData();
  var fl = (d.floors||[]).find(function(f){ return f.id===floorId; });
  if (!fl) return;

  var html = '<div class="modal-overlay open" id="wt-qaroom-modal" onclick="if(event.target===this)this.remove()">'+
    '<div class="modal-box sm">'+
      '<div class="modal-head">'+
        '<div><h3>+ Add Room</h3>'+
          '<div style="font-size:12px;color:#90a4ae;margin-top:2px">'+escHtml(fl.name)+'</div>'+
        '</div>'+
        '<button class="btn-icon" onclick="document.getElementById(\'wt-qaroom-modal\').remove()">&#x2715;</button>'+
      '</div>'+
      '<div class="modal-body">'+
        '<div style="margin-bottom:12px"><label class="wiz-label">ROOM NAME / NUMBER *</label>'+
          '<input id="qar-name" class="form-control" placeholder="e.g. 101, Unit 204B, Suite 300"></div>'+
        '<div style="margin-bottom:20px"><label class="wiz-label">UNIT TYPE</label>'+
          '<select id="qar-utype" class="form-control">'+
            '<option value="">— Select —</option>'+
            wtUnitTypeNames().map(function(t){ return '<option value="'+escHtml(t)+'">'+escHtml(t)+'</option>'; }).join('')+
          '</select></div>'+
        '<div style="display:flex;gap:8px">'+
          '<button class="btn btn-outline" style="flex:1" onclick="document.getElementById(\'wt-qaroom-modal\').remove()">Cancel</button>'+
          '<button class="btn btn-primary" style="flex:1" onclick="wtSubmitQuickAddRoom(\''+floorId+'\',\''+buildingId+'\')">Add Room</button>'+
        '</div>'+
      '</div>'+
    '</div>'+
  '</div>';
  var e=document.getElementById('wt-qaroom-modal'); if(e) e.remove();
  document.body.insertAdjacentHTML('beforeend', html);
  setTimeout(function(){ var el=document.getElementById('qar-name'); if(el) el.focus(); },100);
}

async function wtSubmitQuickAddRoom(floorId, buildingId) {
  var name  = (document.getElementById('qar-name')||{}).value||'';
  var utype = (document.getElementById('qar-utype')||{}).value||null;
  if (!name.trim()) { showToast('Room name is required','warning'); return; }
  var modal = document.getElementById('wt-qaroom-modal'); if(modal) modal.remove();
  try {
    var d = wtProjData();
    var sortOrder = (d.rooms||[]).filter(function(r){ return r.floor_id===floorId; }).length;
    var { data, error } = await _sb.from('wt_rooms').insert({
      floor_id:floorId, building_id:buildingId, project_id:WT.proj.id,
      name:name.trim(), room_number:name.trim(), unit_type:utype||null, sort_order:sortOrder
    }).select().single();
    if (error) throw error;
    if (WT.data[WT.proj.id]) WT.data[WT.proj.id].rooms.push(data);
    // Refresh current view
    if (WT.view==='building') wtRenderBuildingView();
    else if (WT.view==='floor') wtRenderFloorView();
    showToast('Room added: '+name.trim(),'success');
  } catch(e) { showToast('Error: '+e.message,'error'); }
}


// ─── CSS HELPER (injected once) ───────────────────────────────────────────────
(function() {
  if (document.getElementById('wt-v2-styles')) return;
  var style = document.createElement('style');
  style.id = 'wt-v2-styles';
  style.textContent = '.wiz-label{font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px;text-transform:uppercase;letter-spacing:.3px}';
  document.head.appendChild(style);
})();

// ─── PAGE INIT (shims) ────────────────────────────────────────────────────────
function renderWTProjectCards() { wtRenderProjectList(); }
function loadWTProject(id)       { if(id) wtOpenProject(id); }
function switchWTView(v) {
  var map = { structure:'dashboard', field:'field', progress:'dashboard', confirm:'confirm', reports:'reports', reworks:'reworks' };
  wtNav(map[v]||v);
}
function renderWTConfirmView()   { wtRenderConfirmView(); }
function renderWTFieldView()     { wtRenderFieldView(); }
function renderWTProgressView()  { wtRenderDashboard(); }
function renderWTReworksView()   { wtRenderReworksView(); }
function renderWTReport(t)       { wtNav('reports'); setTimeout(function(){ wtShowReport(t); }, 100); }
function openAddBuildingModal()  { wtAddBuilding(); }
function confirmCheckoff(id)     {}
function reopenCheckoff(id)      {}
function confirmAllVisible()     { wtConfirmAllVisible(); }
function openReworkFromItem(id)  { wtOpenReworkModal(id); }
function openAddReworkModal()    { wtOpenReworkModal(null); }
function saveRework()            { wtSaveRework(); }
function renderMiniPhaseBar()    { return ''; }
function renderWTPhaseBar()      {}
function renderWTStructureView() { wtRenderDashboard(); }
function renderWTBuilding()      {}
function toggleWTBuilding()      {}
function renderWTFieldItem()     {}
function openCheckoffModal(i,p)  { openWTCheckoffModal(i,p); }
function submitWTCheckoff()      { wtSubmitCheckoff(); }
function onCoPhotoSelected(i)    { wtAddCheckoffPhotos(i); }
function bulkCompleteRoom()      {}
// DUP-4 RESOLVED: real QR-room-label printing, ported to the current WT data model
// (WT.proj + wtProjData() → buildings/floors/rooms). The old copy in permissions.js read
// the legacy DB.wtProjects/wtBuildings/wtRooms model the V9 module no longer populates.
function printQRLabels() {
  if (!WT.proj) { showToast('Open a work-tracking project first','warning'); return; }
  var project   = WT.proj;
  var d         = wtProjData();
  var buildings = d.buildings || [];
  var rooms     = d.rooms || [];
  var floors    = d.floors || [];
  if (!rooms.length) { showToast('No rooms on this project yet','warning'); return; }
  var floorById = {}; floors.forEach(function(f){ floorById[f.id] = f; });

  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8">'+
    '<title>QR Labels — '+escHtml(project.name||'Project')+'</title>'+
    '<script src="https://cdn.jsdelivr.net/npm/qrcode@1.5.3/build/qrcode.min.js"><\/script>'+
    '<style>'+
      'body{font-family:Arial,sans-serif;margin:0;padding:16px;background:#fff}'+
      'h2{font-size:16px;margin:0 0 16px;color:#1565c0}'+
      '.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px}'+
      '.label{border:2px solid #1565c0;border-radius:10px;padding:10px;text-align:center;break-inside:avoid}'+
      '.label-bld{font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.5px}'+
      '.label-room{font-size:16px;font-weight:900;color:#0d1b2a;margin:4px 0}'+
      '.label-floor{font-size:10px;color:#90a4ae}'+
      'canvas{margin:6px 0}'+
      '.bld-title{font-size:14px;font-weight:700;color:#0d1b2a;margin:16px 0 8px;padding-bottom:4px;border-bottom:2px solid #1565c0}'+
      '@media print{.no-print{display:none}@page{margin:10mm}}'+
    '</style></head><body>'+
    '<div class="no-print" style="margin-bottom:16px">'+
      '<h2>🏷 QR Room Labels — '+escHtml(project.name||'')+'</h2>'+
      '<button onclick="window.print()" style="background:#1565c0;color:#fff;border:none;border-radius:8px;padding:10px 20px;font-size:14px;font-weight:700;cursor:pointer;margin-right:8px">🖨 Print Labels</button>'+
      '<button onclick="window.close()" style="background:none;border:1px solid #e0e0e0;border-radius:8px;padding:10px 16px;font-size:14px;cursor:pointer">Close</button>'+
    '</div>';

  buildings.forEach(function(b){
    var bRooms = rooms.filter(function(r){ return r.building_id===b.id; });
    if (!bRooms.length) return;
    html += '<div class="bld-title">🏢 '+escHtml(b.name||'Building')+'</div><div class="grid">';
    bRooms.forEach(function(r){
      var fl = floorById[r.floor_id];
      var floorLabel = fl ? escHtml(fl.name || ('Floor '+(fl.floor_number||''))) : '';
      var roomTitle = escHtml(r.name || r.room_number || 'Room');
      var qrData = 'TCSS-ROOM:'+r.id;
      html += '<div class="label">'+
        '<div class="label-bld">'+escHtml(b.name||'')+'</div>'+
        '<div class="label-room">'+roomTitle+'</div>'+
        '<div class="label-floor">'+floorLabel+(r.unit_type?' · '+escHtml(r.unit_type):'')+'</div>'+
        '<canvas id="qr-'+escHtml(r.id)+'"></canvas>'+
        '<div style="font-size:8px;color:#90a4ae;margin-top:2px">'+escHtml(qrData)+'</div>'+
      '</div>';
    });
    html += '</div>';
  });

  html += '<script>'+
    'document.addEventListener("DOMContentLoaded",function(){'+
    'document.querySelectorAll("canvas[id^=\'qr-\']").forEach(function(canvas){'+
      'var roomId=canvas.id.replace("qr-","");'+
      'QRCode.toCanvas(canvas,"TCSS-ROOM:"+roomId,{width:90,margin:1},function(){});'+
    '});});'+
  '<\/script></body></html>';

  var win = window.open('','_blank','width=900,height=700');
  if (win) { win.document.write(html); win.document.close(); }
  else showToast('Allow popups to print QR labels','warning');
}

// ─── INDEX.HTML PAGE ENTRY POINT ──────────────────────────────────────────────
// <div id="wt-main"></div>  ← sole mount point; this module populates it

// ============================================================
// END WORK TRACKING MODULE
// ============================================================

// ============================================================
// END WORK TRACKING MODULE
// ============================================================
// ============================================================
var _absenceStep = 1;
var _absenceData = {};

function openAbsenceModal() {
  if (typeof hasPermission==='function' && !hasPermission('leave.request')) { showToast('You do not have permission to request time off','error'); return; }
  _absenceStep = 1;
  _absenceData = {};
  // Populate team datalist
  var dl = document.getElementById('abs-team-list');
  if (dl) dl.innerHTML = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'; }).join('');
  // Pre-fill name if logged in
  var nameEl = document.getElementById('abs-name');
  if (nameEl && _currentUser) nameEl.value = _currentUser.full_name||'';
  if (nameEl) { var _absOthers = (typeof hasPermission!=='function') || hasPermission('leave.approve'); nameEl.readOnly = !_absOthers; nameEl.title = _absOthers ? '' : 'Reports are filed under your own name'; }   // r425
  // Reset all steps
  [1,2,3,4].forEach(function(n){
    var s = document.getElementById('abs-step-'+n);
    if (s) s.style.display = n===1 ? 'block' : 'none';
    var dot = document.getElementById('abs-step-dot-'+n);
    if (dot) { dot.style.background = n===1?'#1565c0':'#e0e0e0'; dot.style.color = n===1?'#fff':'#90a4ae'; }
  });
  // Reset selections
  document.querySelectorAll('.abs-reason-btn,.abs-dur-btn,.abs-cov-btn').forEach(function(b){ b.classList.remove('selected'); });
  ['abs-reason-val','abs-reason-label','abs-duration-val','abs-coverage-val'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
  var det = document.getElementById('abs-details'); if(det) det.value='';
  var dd = document.getElementById('abs-duration-detail'); if(dd){ dd.value=''; dd.style.display='none'; }
  // Button state
  var back = document.getElementById('abs-back-btn'); if(back) back.style.display='none';
  var next = document.getElementById('abs-next-btn'); if(next) next.textContent='Next →';
  var cancel = document.getElementById('abs-cancel-btn'); if(cancel) cancel.style.display='inline-flex';
  openModal('modal-absence');
}

function absenceStepNext() {
  // Validate current step
  if (_absenceStep === 1) {
    var name = ((document.getElementById('abs-name')||{}).value||'').trim();
    // r425 (Joe 12/07): only "Approve Time Off" reports an absence for someone else — the database refuses the rest
    var _absMe = (typeof _currentUser!=='undefined' && _currentUser && _currentUser.full_name) || '';
    if (typeof hasPermission==='function' && !hasPermission('leave.approve') && _absMe) name = _absMe;
    var reason = (document.getElementById('abs-reason-val')||{}).value||'';
    if (!name)   { showToast('Please enter your name','error'); return; }
    if (!reason) { showToast('Please select a reason','error'); return; }
    _absenceData.name   = name;
    _absenceData.reason = reason;
    _absenceData.reasonLabel = (document.getElementById('abs-reason-label')||{}).value||reason;
  }
  else if (_absenceStep === 2) {
    var dur = (document.getElementById('abs-duration-val')||{}).value||'';
    if (!dur) { showToast('Please select how long you\'ll be out','error'); return; }
    _absenceData.duration = dur;
    _absenceData.durationDetail = ((document.getElementById('abs-duration-detail')||{}).value||'').trim();
  }
  else if (_absenceStep === 3) {
    var cov = (document.getElementById('abs-coverage-val')||{}).value||'';
    if (!cov) { showToast('Please select your leave coverage','error'); return; }
    _absenceData.coverage = cov;
    _absenceData.details  = ((document.getElementById('abs-details')||{}).value||'').trim();
  }
  else if (_absenceStep === 4) {
    submitAbsence();
    return;
  }

  _absenceStep++;
  showAbsenceStep(_absenceStep);
}

function absenceStepBack() {
  if (_absenceStep <= 1) return;
  _absenceStep--;
  showAbsenceStep(_absenceStep);
}

function showAbsenceStep(step) {
  [1,2,3,4].forEach(function(n){
    var s = document.getElementById('abs-step-'+n);
    if (s) s.style.display = n===step ? 'block' : 'none';
    var dot = document.getElementById('abs-step-dot-'+n);
    if (dot) {
      if (n < step)  { dot.style.background='#2e7d32'; dot.style.color='#fff'; dot.textContent='✓'; }
      else if (n===step){ dot.style.background='#1565c0'; dot.style.color='#fff'; dot.textContent=String(n); }
      else           { dot.style.background='#e0e0e0'; dot.style.color='#90a4ae'; dot.textContent=String(n); }
    }
  });
  var back = document.getElementById('abs-back-btn'); if(back) back.style.display = step>1?'inline-flex':'none';
  var next = document.getElementById('abs-next-btn');
  if (next) next.textContent = step===4 ? '🚨 Submit Absence Report' : 'Next →';

  // Build confirm summary on step 4
  if (step === 4) {
    var now = new Date();
    // r426: the late-notice time is a setting (Settings → Time & Payroll → Absence late after), not a fixed 5:30
    var _lateAt = (typeof payrollCfg==='function' ? payrollCfg().absenceLateAfter : '05:30').split(':');
    var _lateMin = (parseInt(_lateAt[0],10)||0)*60 + (parseInt(_lateAt[1],10)||0);
    var isLate = (now.getHours()*60 + now.getMinutes()) >= _lateMin;
    var timeStr = now.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
    var durLabels = {today:'Today only',today_tomorrow:'Today and tomorrow',unsure:'Not sure — will update',multiple:'Multiple days'};
    var covLabels = {pto:'Using PTO',vacation:'Using Vacation',makeup:'Will make up time',unpaid:'Unpaid'};
    var summary = document.getElementById('abs-confirm-summary');
    if (summary) {
      summary.innerHTML =
        '<div style="margin-bottom:6px"><strong>'+escHtml(_absenceData.name)+'</strong> is reporting an absence</div>'+
        '<div>📋 <strong>Reason:</strong> '+escHtml(_absenceData.reasonLabel)+'</div>'+
        '<div>⏱ <strong>Duration:</strong> '+escHtml(durLabels[_absenceData.duration]||_absenceData.duration)+(_absenceData.durationDetail?' — '+escHtml(_absenceData.durationDetail):'')+'</div>'+
        '<div>💰 <strong>Coverage:</strong> '+escHtml(covLabels[_absenceData.coverage]||_absenceData.coverage)+'</div>'+
        (_absenceData.details?'<div style="margin-top:6px;padding-top:6px;border-top:1px solid #ffcdd2">📝 '+(typeof rtfDisplayHTML==='function'?rtfDisplayHTML(_absenceData.details):escHtml(_absenceData.details))+'</div>':'')+
        '<div style="margin-top:8px;font-size:11px;color:#90a4ae">Submitted at '+timeStr+'</div>';
    }
    var lateWarn = document.getElementById('abs-late-warning');
    if (lateWarn) {
      lateWarn.style.display = isLate ? 'block' : 'none';
      var _lt = new Date(2000,0,1,parseInt(_lateAt[0],10)||0,parseInt(_lateAt[1],10)||0).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
      lateWarn.textContent = '⚠ This is a late notice — submitted after ' + _lt + '. The alert will say so.';
    }
    _absenceData.isLate = isLate;
    _absenceData.submittedAt = now.toISOString();
  }
}

function selectAbsReason(val, label) {
  document.querySelectorAll('.abs-reason-btn').forEach(function(b){ b.classList.remove('selected'); });
  event.currentTarget.classList.add('selected');
  var v = document.getElementById('abs-reason-val'); if(v) v.value=val;
  var l = document.getElementById('abs-reason-label'); if(l) l.value=label;
}

function selectAbsDuration(val, label) {
  document.querySelectorAll('.abs-dur-btn').forEach(function(b){ b.classList.remove('selected'); });
  event.currentTarget.classList.add('selected');
  var v = document.getElementById('abs-duration-val'); if(v) v.value=val;
  var det = document.getElementById('abs-duration-detail');
  if (det) det.style.display = val==='multiple' ? 'block' : 'none';
}

function selectAbsCoverage(val, label) {
  document.querySelectorAll('.abs-cov-btn').forEach(function(b){ b.classList.remove('selected'); });
  event.currentTarget.classList.add('selected');
  var v = document.getElementById('abs-coverage-val'); if(v) v.value=val;
}

function submitAbsence() {
  if (typeof hasPermission==='function' && !hasPermission('leave.request')) { showToast('You do not have permission to request time off','error'); return; }
  var record = {
    id:           'abs-'+Date.now(),
    techName:     _absenceData.name,
    reason:       _absenceData.reason,
    reasonLabel:  _absenceData.reasonLabel,
    duration:     _absenceData.duration,
    durationDetail: _absenceData.durationDetail||'',
    durationLabel: ({today:'Today only',today_tomorrow:'Today and tomorrow',unsure:'Not sure yet',multiple:'Multiple days'})[_absenceData.duration] || _absenceData.duration || '',   // r426: readable text for the alert
    coverageLabel: ({pto:'PTO',vacation:'Vacation',makeup:'Will make up time',unpaid:'Unpaid'})[_absenceData.coverage] || _absenceData.coverage || '',
    coverage:     _absenceData.coverage,
    details:      _absenceData.details||'',
    isLate:       _absenceData.isLate,
    submittedAt:  _absenceData.submittedAt||new Date().toISOString(),
    date:         getTodayISO(),
    status:       'reported',
    alertVia:     'engine'   // r426: alerted by trg_notif_absence (Notification Rules), not from the phone
  };

  if (!DB.absences) DB.absences=[];
  DB.absences.push(record);
  saveDB();

  closeModal('modal-absence');

  // Show confirmation on field page
  var statusEl = document.getElementById('field-absence-status');
  if (statusEl) {
    statusEl.innerHTML =
      '<div style="background:#e8f5e9;border-radius:8px;padding:10px 12px;font-size:12px;color:#2e7d32;font-weight:700">'+
        '✓ Absence reported at '+new Date(record.submittedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})+
        (record.isLate?' <span style="color:#e65100">(Late notice)</span>':'')+
      '</div>';
  }

  // r426: the alert goes out from the database through the one notification engine when this report reaches the cloud
  // (trg_notif_absence → Notification Rules: everyone with "See Who's Out" by default). Nothing is sent from this phone.
  showToast('Absence reported — the people who watch absence reports are being alerted','success',5000);
}

// r426: the absence alert text + recipients live in the database (fn_notif_absence → Notification Rules); the old
// phone-side ClickSend send (sendAbsenceAlert / _absenceAlertMessage) is gone.

// ---- ABSENCE DASHBOARD (back office) ----
// r425: "who's out today" — shown to everyone with "See Who's Out" (absence.view), office AND field dashboards.
// It was built but never called, so nobody saw absence reports outside the Dispatch Board.
function renderAbsenceDashboard() {
  var el = document.getElementById('dash-absence-alerts'); if(!el) return;
  var h = _absenceTodayHTML();
  el.style.display = h ? 'block' : 'none'; el.innerHTML = h;
}
function _absenceTodayHTML() {
  if (typeof hasPermission==='function' && !hasPermission('absence.view')) return '';
  var today = getTodayISO();
  var todayAbs = (DB.absences||[]).filter(function(a){ return a.date===today; });
  if (!todayAbs.length) return '';
  return (
    '<div style="background:#ffebee;border:2px solid #ffcdd2;border-radius:12px;padding:14px;margin-bottom:14px">'+
      '<div style="font-weight:800;font-size:14px;color:#c62828;margin-bottom:10px">🚨 '+todayAbs.length+' Absence Report'+(todayAbs.length>1?'s':'')+' Today</div>'+
      todayAbs.map(function(a){
        var covLabels={pto:'PTO',vacation:'Vacation',makeup:'Make up',unpaid:'Unpaid'};
        var durLabels={today:'Today only',today_tomorrow:'2 days',unsure:'Duration TBD',multiple:a.durationDetail||'Multiple days'};
        return '<div style="background:#fff;border-radius:8px;padding:10px;margin-bottom:8px;border:1px solid #ffcdd2">'+
          '<div style="display:flex;align-items:center;justify-content:space-between">'+
            '<div style="font-weight:700;font-size:13px">'+escHtml(a.techName)+'</div>'+
            (a.isLate?'<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">⚠ Late notice</span>':
                      '<span style="background:#e8f5e9;color:#2e7d32;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">On time</span>')+
          '</div>'+
          '<div style="font-size:12px;color:#546e7a;margin-top:4px">'+
            escHtml(a.reasonLabel)+' · '+escHtml(durLabels[a.duration]||a.duration)+' · '+escHtml(covLabels[a.coverage]||a.coverage)+
          '</div>'+
          (a.details?'<div style="font-size:11px;color:#546e7a;margin-top:4px;font-style:italic">'+(typeof rtfDisplayHTML==='function'?rtfDisplayHTML(a.details):escHtml(a.details))+'</div>':'')+
          '<div style="font-size:10px;color:#90a4ae;margin-top:4px">Reported '+new Date(a.submittedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})+'</div>'+
        '</div>';
      }).join('')+
    '</div>');
}

// ============================================================
// END ABSENCE REPORTING
// ============================================================
var _offlineQueue = [];
var _isOnline = navigator.onLine;

window.addEventListener('online',  function(){ _isOnline=true;  checkOfflineStatus(); flushOfflineQueue(); });
window.addEventListener('offline', function(){ _isOnline=false; checkOfflineStatus(); });

function checkOfflineStatus() {
  var banner = document.getElementById('offline-banner');
  var countEl = document.getElementById('offline-queue-count');
  if (!banner) return;
  var queue = loadOfflineQueue();
  banner.style.display = (!_isOnline || queue.length > 0) ? 'block' : 'none';
  if (countEl) countEl.textContent = queue.length > 0 ? queue.length+' event(s) pending sync' : (_isOnline ? 'Back online — syncing...' : '');
}

function loadOfflineQueue() {
  try { return JSON.parse(localStorage.getItem((typeof _envKey==='function')?_envKey('tcss_offline_queue'):'tcss_offline_queue')||'[]'); } catch(e){ return []; }
}

function saveOfflineQueue(q) {
  try { localStorage.setItem((typeof _envKey==='function')?_envKey('tcss_offline_queue'):'tcss_offline_queue', JSON.stringify(q)); } catch(e){}
}

function queueOfflineEvent(eventData) {
  var q = loadOfflineQueue();
  q.push(Object.assign({}, eventData, {queuedAt: new Date().toISOString()}));
  saveOfflineQueue(q);
  checkOfflineStatus();
}

async function flushOfflineQueue() {
  if (!_sb || !_currentUser || !_isOnline) return;
  var q = loadOfflineQueue();
  if (!q.length) return;
  showToast('Syncing '+q.length+' offline events...', 'info', 3000);
  var failed = [];
  for (var i=0; i<q.length; i++) {
    var ev = q[i];
    try {
      var _r = await _sb.from('time_events').insert({
        user_id: _currentUser.id,
        user_name: _currentUser.full_name,
        event_type: ev.type,
        job_id: ev.jobId||null,
        job_name: ev.jobName||null,
        lat: ev.lat||null,
        lng: ev.lng||null,
        accuracy: ev.accuracy||null,
        timestamp: ev.timestamp||ev.queuedAt,
        note: ev.note||'Offline sync'
      });
      if (_r && _r.error) failed.push(ev);   // r513: a refused save is NOT sent — keep it
    } catch(e) {
      failed.push(ev);
    }
  }
  saveOfflineQueue(failed);
  checkOfflineStatus();
  if (!failed.length) showToast('All offline events synced ✓', 'success');
  else showToast(failed.length+' events failed to sync — will retry', 'warning', 4000);
}

// Override logTimeEvent to queue when offline.
// NOTE: this MUST be a capture-then-ASSIGN, not a `function logTimeEvent(){}`
// declaration. A declaration hoists to the top of this module and overwrites
// field.js's real logTimeEvent BEFORE the line below runs, so `_origLogTimeEvent`
// would capture this wrapper itself -> infinite recursion on every online event.
// The assignment form captures field.js's version first, then replaces the global.
var _origLogTimeEvent = logTimeEvent;
logTimeEvent = async function(){   // r605: pass EVERY argument through (r503 added atIso by hand; r605's job argument was dropped here — found live)
  // r513: one queue only — field.js's clock queue already keeps punches with no signal (and keeps the session link).
  // The old second queue (below) only drains what phones already hold; it counted a refused save as sent.
  return _origLogTimeEvent.apply(this, arguments);
};

// ============================================================
// CLOCK-IN REMINDER
// ============================================================
var _clockInReminderInterval = null;

function startClockInReminder() {
  clearInterval(_clockInReminderInterval);
  var reminderTime = DB.settings && DB.settings.clockInReminderTime;
  if (!reminderTime) return; // not configured
  _clockInReminderInterval = setInterval(function(){
    if (_clockState.status !== 'out') { clearInterval(_clockInReminderInterval); return; }
    var now = new Date();
    var parts = reminderTime.split(':');
    var rH = parseInt(parts[0]), rM = parseInt(parts[1])||0;
    if (now.getHours() === rH && now.getMinutes() === rM) {
      showToast('⏰ Reminder: You haven\'t started your day yet!', 'warning', 8000);
      // Show on field page if visible
      var geo = document.getElementById('geo-alert');
      if (geo) { geo.innerHTML='⏰ You haven\'t clocked in yet today. Tap Start Day when you arrive at base.'; geo.style.display='block'; }
      clearInterval(_clockInReminderInterval);
    }
  }, 60000);
}

// ============================================================
// PTO/VACATION BALANCE DEDUCTION
// ============================================================
function getLeaveBalance(techName, type) {
  // r323: settings-driven (js/payroll.js leaveBalance): policy tiers + optional starting balance from ADP,
  // minus the paid leave actually in the day records (not request totals).
  if (typeof leaveBalance==='function') {
    var m=(DB.team||[]).find(function(x){ return x.name===techName; })||{name:techName};
    return leaveBalance(DB.workDays||[], m, type, getTodayISO()).balance;
  }
  return 0;
}

// Update leave balances display to use real deducted balance
function getLeaveBalanceDisplay(techName) {
  var vac = getLeaveBalance(techName, 'vacation');
  var pto = getLeaveBalance(techName, 'pto');
  return {vacAccrued: vac, ptoAccrued: pto};
}

// ============================================================
// YEAR-END FORFEITURE WORKFLOW
// ============================================================
function checkYearEndForfeiture() {
  var now = new Date();
  // Only relevant in December
  if (now.getMonth() !== 11) return;
  var isAdmin = _currentUser && (_currentUser.role==='owner'||_currentUser.role==='back_office');
  if (!isAdmin) return;
  // Check if already processed this year
  var processed = DB.settings && DB.settings.yearEndForfeitureYear;
  if (processed === now.getFullYear()) return;

  // r330: say what will actually happen (Settings → Time & Payroll → Year end), once per year per browser.
  // It pointed to a "Timesheets → Year End" screen that does not exist, every login in December.
  var _yk = 'probid_yearEndNotice_'+now.getFullYear();
  try { if (localStorage.getItem(_yk)) return; } catch(e){}
  var _c = (typeof payrollCfg==='function') ? payrollCfg() : {};
  var forfeit = [];
  if (!_c.rolloverVac) forfeit.push('vacation');
  if (!_c.rolloverPto) forfeit.push('PTO');
  var techsWithBalance = (DB.team||[]).filter(function(m){
    return (!_c.rolloverVac && getLeaveBalance(m.name,'vacation')>0) || (!_c.rolloverPto && getLeaveBalance(m.name,'pto')>0);
  });
  if (!forfeit.length || !techsWithBalance.length) return;
  setTimeout(function(){
    var msg = techsWithBalance.length+' team member(s) have unused '+forfeit.join(' and ')+' that is forfeited on Dec 31 (Settings → Time & Payroll → Year end).';
    showToast('📅 Year-End: '+msg, 'warning', 10000);
    try { localStorage.setItem(_yk,'1'); } catch(e){}
  }, 2000);
}

function renderYearEndReview() {
  var now = new Date();
  var techs = (DB.team||[]).map(function(m){
    var vac = getLeaveBalance(m.name,'vacation');
    var pto = getLeaveBalance(m.name,'pto');
    return {name:m.name, vac:vac, pto:pto};
  }).filter(function(t){ return t.vac>0||t.pto>0; });

  if (!techs.length) return '<div style="color:#90a4ae;padding:12px 0">No unused leave balances — nothing to forfeit.</div>';

  return '<div style="font-size:12px;color:#546e7a;margin-bottom:12px">Unused balances expire Dec 31. Choose to forfeit (default) or roll over for each tech.</div>'+
    techs.map(function(t){
      return '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:8px">'+
        '<div style="font-weight:700;font-size:13px;margin-bottom:8px">'+escHtml(t.name)+'</div>'+
        '<div style="display:flex;gap:14px;font-size:12px;color:#546e7a;margin-bottom:8px">'+
          (t.vac?'<span>🏖 Vacation: <strong>'+t.vac+' hrs</strong></span>':'')+
          (t.pto?'<span>🏥 PTO: <strong>'+t.pto+' hrs</strong></span>':'')+
        '</div>'+
        '<div style="display:flex;gap:6px">'+
          '<button class="btn btn-danger btn-sm" onclick="forfeitLeave(\''+escHtml(t.name)+'\')">✗ Forfeit (default)</button>'+
          '<button class="btn btn-outline btn-sm" onclick="rolloverLeave(\''+escHtml(t.name)+'\')">↻ Roll Over</button>'+
        '</div>'+
      '</div>';
    }).join('');
}

function forfeitLeave(techName) {
  if (typeof hasPermission==='function' && !hasPermission('payroll.process')) { showToast('You do not have permission to change year-end leave','error'); return; }   // r425
  if (!DB.leaveForfeiture) DB.leaveForfeiture=[];
  var now = new Date();
  DB.leaveForfeiture.push({
    techName:techName, year:now.getFullYear(),
    vacForfeited:getLeaveBalance(techName,'vacation'),
    ptoForfeited:getLeaveBalance(techName,'pto'),
    action:'forfeit', processedBy:_currentUser?_currentUser.full_name:'Admin',
    processedAt:now.toISOString()
  });
  DB.settings = Object.assign({},DB.settings,{yearEndForfeitureYear:now.getFullYear()});
  saveDB();
  showToast(techName+' — unused leave forfeited','info');
}

async function rolloverLeave(techName) {
  if (typeof hasPermission==='function' && !hasPermission('payroll.process')) { showToast('You do not have permission to change year-end leave','error'); return; }   // r425
  var hours = (typeof _pyAskText==='function') ? await _pyAskText('Roll over leave','How many hours to roll over for '+techName+'?','Hours') : null;   // r329: no native prompt()
  if (!hours||isNaN(parseFloat(hours))) return;
  if (!DB.leaveForfeiture) DB.leaveForfeiture=[];
  var now = new Date();
  DB.leaveForfeiture.push({
    techName:techName, year:now.getFullYear(),
    vacRolled:getLeaveBalance(techName,'vacation'),
    ptoRolled:getLeaveBalance(techName,'pto'),
    hoursRolled:parseFloat(hours),
    action:'rollover', processedBy:_currentUser?_currentUser.full_name:'Admin',
    processedAt:now.toISOString()
  });
  DB.settings = Object.assign({},DB.settings,{yearEndForfeitureYear:now.getFullYear()});
  saveDB();
  showToast(techName+' — '+hours+' hours rolled over','success');
}

// ============================================================
// END TIME TRACKING GAPS
// ============================================================
// Holidays now come from Settings → Time & Payroll (js/payroll.js)
// ============================================================
// r322: getTCSSHolidays() moved to js/payroll.js (settings-driven payroll engine)


// r322: isHoliday() moved to js/payroll.js (settings-driven payroll engine)


// ============================================================
// FEATURE 2: TIME OFF REQUEST WORKFLOW
// ============================================================
function openTimeOffModal() {
  var teamOpts = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>'; }).join('');
  var dl = document.getElementById('toff-team-list'); if(dl) dl.innerHTML=teamOpts;
  var today = getTodayISO();
  ['toff-name','toff-hours','toff-note'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
  var s=document.getElementById('toff-start'); if(s) s.value=today;
  var e=document.getElementById('toff-end');   if(e) e.value=today;
  var myName = _currentUser ? _currentUser.full_name : '';
  var nm=document.getElementById('toff-name'); if(nm&&myName) nm.value=myName;
  // r424 (Addendum 4 rule 100): only someone with "Approve Time Off" files a request for another person — the database refuses the rest
  var _torForOthers = (typeof hasPermission!=='function') || hasPermission('leave.approve');
  if (nm) { nm.readOnly = !_torForOthers; nm.title = _torForOthers ? '' : 'Requests are filed under your own name'; }
  var _c=(typeof payrollCfg==='function')?payrollCfg():{minLeaveHours:2,dayHours:8};   // r332: from settings, not hard-coded
  var hh=document.getElementById('toff-hours'); if(hh){ hh.min=_c.minLeaveHours; hh.placeholder='Leave blank for full days ('+_c.dayHours+' h each)'; }
  var hint=document.getElementById('toff-hours-hint'); if(hint) hint.textContent='Minimum '+_c.minLeaveHours+' hours. Vacation and PTO come from what you\'ve earned; anything more needs a manager to advance it.';
  openModal('modal-time-off');
}

function submitTimeOffRequest() {
  var name   = ((document.getElementById('toff-name')||{}).value||'').trim();
  var type   = (document.getElementById('toff-type')||{}).value||'vacation';
  var start  = (document.getElementById('toff-start')||{}).value||'';
  var end    = (document.getElementById('toff-end')||{}).value||'';
  // r329: a blank Hours box means "the full days in the range". It used to default to 8, and approval treats the
  // hours as the TOTAL — so a blank 4-day request paid one day and marked the rest unpaid.
  var _hv    = ((document.getElementById('toff-hours')||{}).value||'').trim();
  var hours  = _hv==='' ? null : parseFloat(_hv);
  var note   = (document.getElementById('toff-note')||{}).value||'';
  var _torMe = (typeof _currentUser!=='undefined' && _currentUser && _currentUser.full_name) || '';
  if (typeof hasPermission==='function' && !hasPermission('leave.approve') && _torMe) name = _torMe;   // r424: your own request only
  if (!name)  { showToast('Please enter your name','error'); return; }
  // r329: the name must be a team member — a typo saved a request payroll could never match to anyone
  var _tm = (DB.team||[]).find(function(m){ return m && m.name && m.name.toLowerCase()===name.toLowerCase(); });
  if ((DB.team||[]).length && !_tm) { showToast('Pick a name from the list — “'+name+'” isn’t on the team','error'); return; }
  if (_tm) name = _tm.name;
  if (!start) { showToast('Please select a start date','error'); return; }
  if (end && end < start) { showToast('The end date is before the start date','error'); return; }
  var _minH = (typeof payrollCfg==='function') ? payrollCfg().minLeaveHours : 2;   // r332: setting (TCSS 2 h), was hard-coded 4
  if (hours!==null && (isNaN(hours) || hours < _minH)) { showToast('Minimum '+_minH+' hours per request (or leave Hours blank for full days)','error'); return; }
  // r499/r500: the same person asking for the same days again is REFUSED (Joe 12/16 — Dawn asked for 12/28–12/29 three times,
  // Pretend Tech four times, and two of Dawn's got approved). The office changes or cancels the existing request instead.
  // The database refuses it too (trg_time_off_no_dup), so a second phone or an old tab can't slip one through.
  var _dupT = (typeof _torOverlaps!=='function') ? [] : _torOverlaps({ id:'', techName:name, startDate:start, endDate:end||start }, ['pending','approved']);
  if (_dupT.length) {
    showToast(name+' already has '+_dupT.map(function(x){ return _torSpan(x); }).join(', ')+'. Ask the office to change or cancel it instead of sending another.','error',9000);
    return;
  }
  if (!DB.timeOffRequests) DB.timeOffRequests=[];
  var _newTor = {
    id:          'tor-'+Date.now(),
    techName:    name,
    type:        type,
    startDate:   start,
    endDate:     end||start,
    hours:       hours,
    note:        note,
    status:      'pending',
    submittedAt: getTodayISO()
  };
  if (_torMe && _currentUser.id && name.toLowerCase() === _torMe.toLowerCase()) _newTor.techId = _currentUser.id;   // r424: own request carries the login id
  DB.timeOffRequests.push(_newTor);
  saveDB();
  // per-row cloud sync (upsert the single new request immediately)
  if (typeof _sb!=='undefined' && _sb && typeof _timeOffToRow==='function') {
    try { _sb.from('time_off_requests').upsert(_timeOffToRow(_newTor), { onConflict:'id' }).then(function(r){ if(r&&r.error){ console.warn('[TimeOff push]',r.error.message); showToast('Time off request was NOT saved to the cloud: '+r.error.message,'error',9000);
        if (/already asked/i.test(r.error.message||'')) {   // r500: the database refused a repeat — take it back off this device too
          DB.timeOffRequests = (DB.timeOffRequests||[]).filter(function(x){ return x.id!==_newTor.id; }); saveDB();
          try{ renderTimeOffTab(); if (typeof renderFieldTimeOffList==='function') renderFieldTimeOffList(); }catch(e){}
        } } else if (typeof _officeMarkSynced==='function') _officeMarkSynced('time_off_requests', _newTor); }); } catch(e){}
  }
  closeModal('modal-time-off');
  renderTimeOffTab();
  try{ if (typeof renderFieldTimeOffList==='function') renderFieldTimeOffList(); }catch(e){}   // r500: the request shows on the Time Clock page at once
  showToast('Time off request sent — it shows below as ⏳ Pending','success');
}

// r499: other requests by the same person whose dates overlap this one (statuses given)
function _torOverlaps(r, statuses){
  var nl=String(r.techName||'').trim().toLowerCase(), a=r.startDate||'', b=r.endDate||r.startDate||'';
  return (DB.timeOffRequests||[]).filter(function(x){
    return x && x.id!==r.id && !x.deleted && statuses.indexOf(x.status)>=0 && String(x.techName||'').trim().toLowerCase()===nl &&
      (x.startDate||'')<=b && (x.endDate||x.startDate||'')>=a;
  });
}
function _torSpan(x){ return (x.status==='approved'?'an approved':'a pending')+' request ('+x.startDate+(x.endDate&&x.endDate!==x.startDate?' – '+x.endDate:'')+')'; }
// r499: red count on the Time Off tab for approvers (same look as Exceptions)
function _torRenderBadge(){
  var b=document.getElementById('ts-tor-badge'); if(!b) return;
  var can=(typeof hasPermission!=='function')||hasPermission('leave.approve');
  var n=can?(DB.timeOffRequests||[]).filter(function(r){ return r && !r.deleted && r.status==='pending'; }).length:0;
  b.innerHTML = n ? ' <span style="background:#c62828;color:#fff;border-radius:9px;padding:0 6px;font-size:11px">'+n+'</span>' : '';
}
function torOpenFromNotif(id){ try{ switchTsTab('time-off'); }catch(e){} }
// r508: the person's own time off on the Time Clock page (the list renderFieldTimeOffList draws) — scrolled into view
function torOpenMineFromNotif(id){ setTimeout(function(){ try{ if (typeof renderFieldTimeOffList==='function') renderFieldTimeOffList(); var el=document.getElementById('field-timeoff-status'); if (el && el.scrollIntoView) el.scrollIntoView({behavior:'smooth',block:'center'}); }catch(e){} }, 250); }
window.torOpenMineFromNotif=torOpenMineFromNotif;
window.torOpenFromNotif=torOpenFromNotif; window._torOverlaps=_torOverlaps; window._torRenderBadge=_torRenderBadge;

function renderTimeOffTab() {
  try{ _torRenderBadge(); }catch(e){}
  var myName  = _currentUser ? _currentUser.full_name : '';
  var myRole  = _currentUser ? _currentUser.role : '';
  // The approve/deny queue is governed by the leave.approve permission (owner can adjust
  // per role in Settings). Falls back to the old office-role check if the permission
  // system isn't loaded yet.
  var isAdmin = (typeof hasPermission==='function')
    ? hasPermission('leave.approve')
    : (myRole==='owner'||myRole==='manager'||myRole==='back_office');
  var requests = DB.timeOffRequests||[];

  // My requests
  var myEl = document.getElementById('ts-my-timeoff');
  if (myEl) {
    var mine = requests.filter(function(r){ return r.techName===myName; }).slice().reverse();
    myEl.innerHTML = mine.length ? mine.map(function(r){ return renderTimeOffRow(r, false); }).join('')
      : '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No time off requests yet. Click + Request Time Off to submit one.</div>';
  }

  // Admin pending queue
  var adminCard = document.getElementById('ts-admin-timeoff-card');
  var adminEl   = document.getElementById('ts-admin-timeoff');
  if (adminCard) adminCard.style.display = isAdmin ? 'block' : 'none';
  if (adminEl && isAdmin) {
    var pending = requests.filter(function(r){ return r.status==='pending'; });
    adminEl.innerHTML = (pending.length ? pending.map(function(r){ return renderTimeOffRow(r, true); }).join('')
      : '<div style="color:#90a4ae;font-size:13px;padding:8px 0">No pending requests.</div>');
    // r332: upcoming approved time off — can be cancelled (paid days come back off payroll, audited)
    var _today = (typeof getTodayISO==='function') ? getTodayISO() : '';
    var upcoming = requests.filter(function(r){ return r.status==='approved' && (r.endDate||r.startDate) >= _today; })
      .slice().sort(function(a,b){ return String(a.startDate).localeCompare(String(b.startDate)); });
    if (upcoming.length) adminEl.innerHTML += '<div style="font-size:12px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin:14px 0 6px">Upcoming approved</div>'+
      upcoming.map(function(r){ return renderTimeOffRow(r, true); }).join('');
    // r507: the last 30 days too — "Mark as off" records a day that already passed, and Cancel time off is its undo
    var _since = (function(){ var d=new Date(); d.setDate(d.getDate()-30); return (typeof _crISO==='function')?_crISO(d):d.toISOString().slice(0,10); })();
    var recent = requests.filter(function(r){ var e=(r.endDate||r.startDate||''); return r.status==='approved' && !r.deleted && e < _today && e >= _since; })
      .slice().sort(function(a,b){ return String(b.startDate).localeCompare(String(a.startDate)); });
    if (recent.length) adminEl.innerHTML += '<div style="font-size:12px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin:14px 0 6px">Approved — last 30 days</div>'+
      recent.map(function(r){ return renderTimeOffRow(r, true); }).join('');
  }
}

// r329: what a request covers, in workdays and hours (blank hours = the full workdays; holidays/weekends skipped)
function _torHoursLabel(r){
  var plan = (typeof planTimeOff==='function') ? planTimeOff(r, 1e6) : null;
  var days = plan ? plan.workdays : 1;
  var hrs  = (r.hours!=null && r.hours!=='') ? parseFloat(r.hours) : (plan ? plan.paidMins/60 : 8);
  return (Math.round(hrs*100)/100)+' hrs'+(days>1 ? ' · '+days+' workdays' : '');
}
// r331: the approval dialog says how many HOURS go unpaid (a partly-covered day read "1 day(s) unpaid")
function _torPlanLines(r, plan){
  var cfg = (typeof payrollCfg==='function') ? payrollCfg() : {dayHours:8};
  var full = Math.round((cfg.dayHours||8)*60);
  if (plan.days.length===1 && r.hours!=null && r.hours!=='') full = Math.round(parseFloat(r.hours)*60) || full;
  var h = function(m){ return (Math.round(m/60*100)/100)+' h'; }, unpaid = 0;
  var lines = plan.days.map(function(x){
    var u = Math.max(0, full - (x.mins||0)); unpaid += u;
    return x.date+': '+(!x.mins ? 'UNPAID ('+h(full)+')' : (u ? h(x.mins)+' paid, '+h(u)+' unpaid' : h(x.mins)+' paid'));
  });
  return lines.join('\n')+'\n\nApprove with '+h(unpaid)+' unpaid?';
}
function renderTimeOffRow(r, showActions) {
  var typeLabels = {vacation:'🏖 Vacation',pto:'🏥 PTO',unpaid:'Unpaid'};
  var statusBadge = r.status==='pending'  ? '<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">⏳ Pending</span>'
                  : r.status==='approved' ? '<span style="background:#e8f5e9;color:#2e7d32;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">✓ Approved</span>'
                  : r.status==='cancelled' ? '<span style="background:#eceff1;color:#546e7a;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">Cancelled</span>'
                  : '<span style="background:#ffebee;color:#c62828;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">✗ Denied</span>';
  var actions = showActions && r.status==='pending'
    ? '<div style="display:flex;gap:6px;margin-top:8px">'+
        '<button class="btn btn-success btn-sm" onclick="resolveTimeOff(\''+r.id+'\',\'approved\')">✓ Approve</button>'+
        '<button class="btn btn-danger btn-sm" onclick="resolveTimeOff(\''+r.id+'\',\'denied\')">✗ Deny</button>'+
      '</div>'
    : (showActions && r.status==='approved'
      ? '<div style="display:flex;gap:6px;margin-top:8px"><button class="btn btn-outline btn-sm" onclick="resolveTimeOff(\''+r.id+'\',\'cancelled\')">Cancel time off</button></div>' : '');
  return '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:8px">'+
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">'+
      '<div style="font-weight:700;font-size:13px">'+escHtml(typeLabels[r.type]||r.type)+'</div>'+
      statusBadge+
    '</div>'+
    '<div style="font-size:12px;color:#546e7a">'+
      (showActions?'<strong>'+escHtml(r.techName)+'</strong> · ':'')+
      escHtml(r.startDate)+(r.endDate&&r.endDate!==r.startDate?' — '+escHtml(r.endDate):'')+
      ' · <strong>'+_torHoursLabel(r)+'</strong>'+
    '</div>'+
    (r.note?'<div style="font-size:11px;color:#90a4ae;margin-top:3px">'+escHtml(r.note)+'</div>':'')+
    (r.advancedHrs?'<div style="font-size:11px;color:#e65100;margin-top:3px">'+r.advancedHrs+' h advanced before earned — approved by '+escHtml(r.advancedBy||'')+'</div>':'')+
    (r.denyReason?'<div style="font-size:11px;color:#c62828;margin-top:3px">'+(/^Cancelled: /.test(r.denyReason)?'':'Denied: ')+escHtml(r.denyReason)+'</div>':'')+
    actions+
  '</div>';
}

// r333: after any await, the request may have been replaced by a cloud pull — carry the decision onto the current object
function _torRefresh(r, id){
  var cur = (DB.timeOffRequests||[]).find(function(x){ return x.id===id; });
  if (!cur || cur===r) return r;
  ['status','resolvedAt','resolvedBy','denyReason'].forEach(function(k){ if (r[k]!==undefined) cur[k]=r[k]; });
  return cur;
}
async function resolveTimeOff(id, status) {
  if (typeof hasPermission==='function' && !hasPermission('leave.approve')) { showToast('You do not have permission to approve or deny time off','error'); return; }
  var r = (DB.timeOffRequests||[]).find(function(x){ return x.id===id; }); if(!r) return;
  // r499: approving the same days a second time paid them twice (Dawn 12/28–12/29 on prod) — ask first
  if (status==='approved') {
    var _ov = (typeof _torOverlaps==='function') ? _torOverlaps(r, ['approved']) : [];
    if (_ov.length) {
      var _dmsg = r.techName+' already has '+_ov.map(function(x){ return _torSpan(x); }).join(', ')+'. Approving this one too pays the same days twice.';
      var _dp = (typeof _pyChoice==='function') ? await _pyChoice('Same days already approved', _dmsg, [{key:'approve',label:'Approve anyway'},{key:'deny',label:'Deny as duplicate',cls:'btn-primary'}])
                : null;
      r = _torRefresh(r, id);
      if (!_dp) { if (typeof _pyChoice!=='function') showToast(_dmsg,'error',8000); return; }
      if (_dp==='deny') { status='denied'; r.denyReason='Duplicate — the same days are already approved'; }
    }
  }
  if (status==='denied' && r.denyReason!=='Duplicate — the same days are already approved') {
    var reason = (typeof _pyAskText==='function') ? await _pyAskText('Deny time off','Reason for denial (optional):','Reason') : (prompt('Reason for denial (optional):','')||'');
    if (reason===null) return;                 // cancelled
    r.denyReason = reason||'';
  }
  if (status==='cancelled') {                  // r332: an approved request is called off — its paid days come back off payroll
    if (r.status!=='approved') return;
    // r507: its paid days can't be taken back out of a processed pay period without "Unlock Processed Payroll"
    var _sealedDays = (typeof _dayLockState!=='function') ? [] : (DB.workDays||[]).filter(function(d){
      return d && (d.timeOffRequestId===r.id || String(d.id).indexOf('wd-toff-'+r.id+'-')===0) && (d.totalPaidMins||0)>0 && _dayLockState(r.techName, d.date).sealed; });
    if (_sealedDays.length && !(typeof hasPermission==='function' && hasPermission('payroll.unlock'))) {
      showToast(r.techName+' — '+_sealedDays.map(function(d){ return (typeof _crFmtDate==='function') ? _crFmtDate(d.date) : d.date; }).join(', ')+' is in a processed pay period. Someone with "Unlock Processed Payroll" must reopen it before this time off can be cancelled.','error',10000);
      return;
    }
    var _cr = await _pyAskText('Cancel approved time off', r.techName+' · '+r.startDate+(r.endDate&&r.endDate!==r.startDate?' — '+r.endDate:'')+'\nThe paid days are taken back off payroll (kept in the audit trail). Why is it cancelled?','Reason (required)');
    if (_cr===null) return;
    _cr = String(_cr||'').trim(); if (!_cr) { showToast('A reason is required to cancel approved time off','error'); return; }
    r.denyReason = 'Cancelled: '+_cr;
  }
  // r333: a cloud pull can run while a dialog is open and replace DB.timeOffRequests with new objects — always act on
  // the CURRENT object, or the change lands on a copy the page no longer shows (and a stale copy gets pushed later).
  var _cur = (DB.timeOffRequests||[]).find(function(x){ return x.id===id; });
  if (_cur && _cur!==r) { if (r.denyReason!==undefined) _cur.denyReason = r.denyReason; r = _cur; }
  r.status = status;
  r.resolvedAt = getTodayISO();
  r.resolvedBy = _currentUser ? _currentUser.full_name : 'Admin';
  // r323: spread the request over its scheduled workdays (dayHours each, company holidays skipped), pay only
  // what the person's balance covers, and record the rest as UNPAID days (Joe 2026-12-03). One record per day,
  // id 'wd-toff-<requestId>-<date>' — so approving twice, or on two devices, never adds hours.
  if (!DB.workDays) DB.workDays=[];
  var _who=_currentUser?_currentUser.full_name:'Admin';
  var _mine=DB.workDays.filter(function(d){ return d && (d.id==='wd-toff-'+r.id || String(d.id).indexOf('wd-toff-'+r.id+'-')===0); });
  function _zero(d, why){ if((d.totalPaidMins||0)<=0) return; if(!Array.isArray(d.corrections)) d.corrections=[];
    d.corrections.push({ correctedAt:new Date().toISOString(), correctedBy:_who, reason:why, original:{totalPaidMins:d.totalPaidMins,dayType:d.dayType} });
    d.totalPaidMins=0; d.approved=false; d.corrected=true; if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(d); }
  if (status==='approved' && (r.type==='vacation'||r.type==='pto'||r.type==='unpaid')) {
    var _ex={}; _mine.forEach(function(d){ _ex[d.id]=1; });
    var _member=(DB.team||[]).find(function(m){ return m.name===r.techName; })||{name:r.techName};
    var _bal=(r.type==='unpaid'||typeof leaveBalance!=='function') ? {balance:0} : leaveBalance(DB.workDays, _member, r.type, r.startDate, null, {excludeIds:_ex});
    var _plan=(typeof planTimeOff==='function') ? planTimeOff(r, _bal.balance) : {days:[{date:r.startDate,mins:Math.round((parseFloat(r.hours)||0)*60),paid:true}],paidMins:0,unpaidDays:0};
    var _advHrs = 0;
    if (r.type!=='unpaid' && _plan.unpaidDays>0) {
      var _earned = _bal.balance||0, _bankLeft = (_bal.bankLeft!=null) ? _bal.bankLeft : _earned;
      var _head = r.techName+' has '+_earned+' h of '+r.type+' earned by '+r.startDate+(_bal.bank!=null?' (this year\'s bank: '+_bal.bank+' h, '+_bankLeft+' h not yet used)':'')+
        (_bal.hireMissing?' — no hire date or starting balance on file (Settings → Time & Payroll)':'')+'.';
      if (_bankLeft > _earned && typeof _pyChoice==='function') {
        // r332: everything accrues, but management may advance days up to the year's bank — warn, then let them decide
        var _advPlan = planTimeOff(r, _bankLeft);
        _advHrs = Math.round((_advPlan.paidMins - _plan.paidMins)/60*100)/100;
        var _pick = await _pyChoice('Not earned yet',
          _head+'\n\nIf approved as earned:\n'+_torPlanLines(r,_plan).replace(/\n\nApprove with .*$/,'')+
          '\n\nAdvancing '+_advHrs+' h from this year\'s bank:\n'+_torPlanLines(r,_advPlan).replace(/\n\nApprove with .*$/,'')+
          '\n\nAre you sure you want to advance time that hasn\'t been earned yet? It is recorded with your name.',
          [{key:'unpaid',label:'Approve — unearned unpaid'},{key:'advance',label:'Advance '+_advHrs+' h & approve',cls:'btn-primary'}]);
        r = _torRefresh(r, id);
        if (!_pick) { r.status='pending'; r.resolvedAt=null; r.resolvedBy=null; return; }
        if (_pick==='advance') _plan = _advPlan; else _advHrs = 0;
      } else {
        var _msg=_head+'\n\n'+_torPlanLines(r, _plan);
        var _ok = (typeof showConfirm==='function') ? await showConfirm(_msg,{title:'Some days are unpaid',okLabel:'Approve'}) : confirm(_msg);
        r = _torRefresh(r, id);
        if (!_ok) { r.status='pending'; r.resolvedAt=null; r.resolvedBy=null; return; }
      }
    }
    // r507: a paid day record can't be written into a processed (sealed) pay period or a locked day without the right switch —
    // the database refuses it silently, which left an approved request with no pay behind it (found live 12/17). Stop first.
    var _blocked = (_plan.days||[]).filter(function(x){
      if (typeof _dayLockState!=='function') return false;
      var st=_dayLockState(r.techName, x.date);
      if (st.sealed && !(typeof hasPermission==='function' && hasPermission('payroll.unlock'))) return true;
      if ((st.recs||[]).some(function(d){ return d.dayLocked; }) && !(typeof hasPermission==='function' && hasPermission('time.correct'))) return true;
      return false;
    });
    if (_blocked.length) {
      r = _torRefresh(r, id); r.status='pending'; r.resolvedAt=null; r.resolvedBy=null;
      var _fd = function(d){ return (typeof _crFmtDate==='function') ? _crFmtDate(d) : d; };
      var _bm = r.techName+' — '+_blocked.map(function(x){ return _fd(x.date); }).join(', ')+(_blocked.length>1?' are':' is')+' in a processed pay period (or a locked day). Someone with "Unlock Processed Payroll" must reopen it first — nothing was approved.';
      if (typeof showConfirm==='function') await showConfirm(_bm,{title:'Pay period already processed',okLabel:'OK',noCancel:true}); else showToast(_bm,'error',10000);
      return { status:'pending', push:null, blocked:true };
    }
    var _keep={};
    _plan.days.forEach(function(x){
      var id='wd-toff-'+r.id+'-'+x.date; _keep[id]=1;
      var rec={ id:id, techName:r.techName, date:x.date, totalPaidMins:x.mins, onsiteMins:0, travelMins:0, lunchMins:0, breakMins:0,
                jobName:x.mins?'':(r.offReason||'Unpaid time off'), dayType:x.mins?r.type:'unpaid', approved:true, approvedBy:_who, timeOffRequestId:r.id };
      var ex=DB.workDays.find(function(d){ return d.id===id; });
      if (ex) Object.assign(ex,rec); else { DB.workDays.push(rec); ex=rec; }
      if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(ex);
    });
    _mine.forEach(function(d){ if(!_keep[d.id]) _zero(d,'Replaced by the per-day time-off records (r323)'); });
    r.paidHours=Math.round(_plan.paidMins/60*100)/100; r.unpaidDays=_plan.unpaidDays;
    if (_advHrs>0){ r.advancedHrs=_advHrs; r.advancedBy=_who; r.advancedAt=new Date().toISOString();
      if (typeof auditLog==='function') auditLog('leave_advanced','time_off',r.id,{tech:r.techName,type:r.type,hours:_advHrs,by:_who}); }
  } else if (status==='denied' || status==='cancelled') {
    _mine.forEach(function(d){ _zero(d, status==='cancelled' ? 'Approved time off cancelled: '+String(r.denyReason||'').replace(/^Cancelled: /,'') : 'Time-off request denied'); });
  }  saveDB();
  // per-row cloud sync (upsert the resolved request immediately). r506: the result is returned so "Mark as off" can undo on a refusal.
  var _push = null;
  if (typeof _sb!=='undefined' && _sb && typeof _timeOffToRow==='function') {
    try { _push = _sb.from('time_off_requests').upsert(_timeOffToRow(r), { onConflict:'id' }).then(function(rr){ if(rr&&rr.error)console.warn('[TimeOff push]',rr.error.message); else if (typeof _officeMarkSynced==='function') _officeMarkSynced('time_off_requests', r); return rr; }); } catch(e){}
  }
  renderTimeOffTab();
  showToast('Request '+status,'success');
  return { status: r.status, push: _push };
}

// ============================================================
// FEATURE 3: PAYROLL SUMMARY + EXPORT
// ============================================================
// r322: getPayPeriodByOffset() moved to js/payroll.js (settings-driven payroll engine)


// r322: renderPayrollTab() moved to js/payroll.js (settings-driven payroll engine)


// r322: markPayrollProcessed() moved to js/payroll.js (settings-driven payroll engine)


// r322: exportPayrollCSV() moved to js/payroll.js (settings-driven payroll engine)


// ============================================================
// FEATURE 4: LIVE ACTIVITY PANEL
// ============================================================
// r336: '21:56' → '9:56 PM' (same style as the phone-clock rows).
function _wtHHMM12(t){ var p=String(t||'').split(':'); var h=parseInt(p[0],10), m=p[1]||'00'; if(isNaN(h)) return '?'; return ((h%12)||12)+':'+m+' '+(h<12?'AM':'PM'); }
function renderLiveActivity() {
  var el = document.getElementById('live-activity'); if(!el) return;
  // Refresh from the live clock_sessions table if our cache is stale (the fetch repaints us).
  if (typeof _fetchLiveSessions==='function' && (Date.now()-(typeof _liveSessionsFetchedAt!=='undefined'?_liveSessionsFetchedAt:0))>20000) { _fetchLiveSessions(); }
  // All currently-open sessions across the whole crew (from clock_sessions, clock_out_at IS NULL).
  var sessions = (typeof _liveSessions!=='undefined' && Array.isArray(_liveSessions)) ? _liveSessions.slice() : [];
  // Show THIS device's user immediately even before the first fetch lands.
  if (_clockState.status!=='out' && _currentUser && !sessions.some(function(s){ return s.user_id===_currentUser.id || (s.user_name&&s.user_name===_currentUser.full_name); })) {
    var m2s={at_homebase:'at_homebase',traveling:'traveling',onsite:'clocked_in',break:'on_break',lunch:'at_lunch',returning:'returning'};
    sessions.push({ user_name:_currentUser.full_name, status:m2s[_clockState.status]||'clocked_in', job_name:_clockState.jobName||'—', clock_in_at:_clockState.dayStart?_clockState.dayStart.toISOString():null });
  }
  // r335: people a lead/office clocked in with "Clock Teammate" (an open time entry, no phone session) — they were
  // missing here, so the panel said "No one currently clocked in" while someone was on the clock.
  if (typeof _openTeamShifts==='function'){
    _openTeamShifts().forEach(function(e){
      if (sessions.some(function(s){ return s.user_name===e.techName; })) return;
      sessions.push({ user_name:e.techName, status:'team_clock', job_name:'Team clock by '+(e.addedBy||'?'), since_text:(e.date!==getTodayISO()?'yesterday ':'')+_wtHHMM12(e.startTime) });
    });
  }
  if (!sessions.length) {
    el.innerHTML='<div style="color:#90a4ae;font-size:13px;padding:8px 0">No one currently clocked in. Live status syncs when field devices connect.</div>';
    return;
  }
  var statusLabels={at_homebase:'🏠 At Base',traveling:'🚗 Traveling',clocked_in:'🔧 On Site',on_break:'⏸ On Break',at_lunch:'🍽 At Lunch',returning:'🚗 Returning',team_clock:'⏱ On the clock'};
  el.innerHTML=sessions.map(function(s){
    var since = s.since_text ? s.since_text : (s.clock_in_at ? new Date(s.clock_in_at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}) : '—');
    return '<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid #f5f5f5">'+
      '<div>'+
        '<div style="font-weight:700;font-size:13px">'+escHtml(s.user_name||'—')+'</div>'+
        '<div style="font-size:11px;color:#546e7a">'+escHtml(s.job_name||'—')+' · Since '+escHtml(since)+'</div>'+
      '</div>'+
      '<span style="font-size:12px;font-weight:700;color:#2e7d32">'+escHtml(statusLabels[s.status]||s.status)+'</span>'+
    '</div>';
  }).join('');
}

// ============================================================
// FEATURE 5: MANUAL TIME CORRECTION
// ============================================================
function openTimeCorrectionModal(workDayId) {
  var wd = (DB.workDays||[]).find(function(d){ return d.id===workDayId; });
  if (!wd) return;
  function sv(id,v){ var e=document.getElementById(id); if(e) e.value=v||''; }
  var h = function(m){ return Math.round(((m||0)/60)*100)/100; };   // r328: the dialog works in hours
  sv('tc-tech',  wd.techName);
  sv('tc-date',  wd.date);
  sv('tc-total', h(wd.totalPaidMins));
  sv('tc-onsite',h(wd.onsiteMins));
  sv('tc-travel',h(wd.travelMins));
  sv('tc-lunch', h(wd.lunchMins));
  sv('tc-reason','');
  var who=document.getElementById('tc-who'); if (who) who.textContent=(wd.techName||'')+' · '+(typeof formatDate==='function'?formatDate(wd.date):wd.date);
  sv('tc-workday-id', workDayId);
  openModal('modal-time-correction');
}

function saveTimeCorrection() {
  var id     = (document.getElementById('tc-workday-id')||{}).value||'';
  var reason = ((document.getElementById('tc-reason')||{}).value||'').trim();
  if (!reason) { showToast('Please enter a reason for the correction','error'); return; }
  var wd = (DB.workDays||[]).find(function(d){ return d.id===id; });
  if (!wd) { showToast('Work day not found','error'); return; }
  // r328: same gates as every other time edit — permission, and a locked / payroll-sealed day can't change
  if (typeof hasPermission==='function' && !hasPermission('time.correct')) { showToast('You do not have permission to correct time','error'); return; }
  if (typeof _dayEditBlockMsg==='function') { var _blk=_dayEditBlockMsg(wd.techName, wd.date); if (_blk) { showToast(_blk,'error'); return; } }
  var _vals = ['tc-total','tc-onsite','tc-travel','tc-lunch'].map(function(k){ var v=(document.getElementById(k)||{}).value; return (v===''||v==null) ? 0 : Math.round(parseFloat(v)*60); });
  if (_vals.some(function(v){ return isNaN(v) || v<0 || v>24*60; })) { showToast('Enter hours between 0 and 24','error'); return; }
  if (_vals[1]+_vals[2] > _vals[0]) { showToast('On site + travel can’t be more than the total paid','error'); return; }
  // Archive original
  if (!wd.corrections) wd.corrections=[];
  wd.corrections.push({
    correctedAt:  new Date().toISOString(),
    correctedBy:  _currentUser ? _currentUser.full_name : 'Admin',
    reason:       reason,
    original:     {totalPaidMins:wd.totalPaidMins,onsiteMins:wd.onsiteMins,travelMins:wd.travelMins,lunchMins:wd.lunchMins,officeMins:wd.officeMins}
  });
  // Apply correction
  wd.totalPaidMins = _vals[0];
  wd.onsiteMins    = _vals[1];
  wd.travelMins    = _vals[2];
  wd.lunchMins     = _vals[3];
  wd.officeMins    = Math.max(0, _vals[0]-_vals[1]-_vals[2]);
  wd.corrected     = true;
  saveDB();
  if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(wd);   // r328: land it now, not only on the next full push
  if (typeof auditLog==='function') auditLog('time_corrected','workday',wd.id,{tech:wd.techName,date:wd.date,reason:reason,from:wd.corrections[wd.corrections.length-1].original.totalPaidMins,to:wd.totalPaidMins});
  closeModal('modal-time-correction');
  loadTimesheets();
  showToast('Time correction saved — original preserved in audit trail','success');
}

// ============================================================
// END TIME MANAGEMENT FEATURES
// ============================================================
// r45: render a day's actual CLOCK PUNCHES (in/out, travel, on-site, break, lunch) from the stored
// work-day events, so a tech can see their own clock in/out times on My Hours and the office can see
// any tech's punch timeline on All Timesheets. Display-only; reads the events already recorded on the
// day. Handles both Date objects (freshly clocked) and ISO strings (pulled from the cloud).
function _punchTimeStr(t){
  try { var d = (t instanceof Date) ? t : new Date(t); if (isNaN(d.getTime())) return ''; return d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}); }
  catch(e){ return ''; }
}
function _punchTimelineHTML(events){
  if (!events || !events.length) return '';
  var rows = events.filter(function(e){ return e && e.time && (e.label||e.type); }).map(function(e){
    return '<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:2px 0;color:#546e7a">'+
             '<span style="font-weight:600">'+escHtml(e.label||e.type)+'</span>'+
             '<span style="font-variant-numeric:tabular-nums;white-space:nowrap">'+_punchTimeStr(e.time)+'</span>'+
           '</div>';
  }).join('');
  if (!rows) return '';
  return '<div style="margin-top:6px;padding:8px 10px;background:#f7f9fc;border:1px solid #e7edf3;border-radius:6px">'+
           '<div style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Clock punches</div>'+
           rows+
         '</div>';
}
// Collapsible "🕐 Clock punches" block for a day row (only when the day has recorded punches).
function _punchDetailsHTML(d){
  if (!d || !d.events || !d.events.length) return '';
  return '<details style="margin:-2px 0 8px 2px">'+
    '<summary style="cursor:pointer;font-size:11px;color:#1565c0;padding:2px 4px">🕐 Clock punches</summary>'+
    _punchTimelineHTML(d.events)+
  '</details>';
}

// ============================================================
// r46 — FIELD-TECH WORK NOTES (tech-owned, office-correctable, locked once office edits)
// ============================================================
// Apply a work-note edit to a work day, enforcing the ownership + lock rules and recording an
// audit entry for EVERY change. Pure (no DOM, no network) so it is unit-tested directly.
//   actor = { name, canEditNotes }  where canEditNotes === hasPermission('time.editnotes') (office/manager).
// Rules:
//   • A field tech may edit ONLY their own day's note; a note-editor (canEditNotes) may edit any day's note.
//   • Every change (tech or office) appends {at,by,role,prev,next} to wd.noteAudit.
// r48: notes no longer auto-lock on an office edit. "Frozen" is now the DAY lock (_applyDayLock / the
// day-lock gate in saveWorkNote); a locked or payroll-processed day is blocked BEFORE this is called, so
// this function only enforces ownership + records the change. (time.editnotes split done in r47.)
// Returns { ok:bool, reason:string }.
function _applyWorkNote(wd, text, actor){
  if (!wd) return { ok:false, reason:'not_found' };
  actor = actor || {};
  var isOffice = !!actor.canEditNotes;
  var isOwner  = !!(actor.name && wd.techName === actor.name);
  if (!isOffice && !isOwner) return { ok:false, reason:'not_yours' };
  var prev = wd.workNote || '';
  var next = (text==null ? '' : String(text)).replace(/\s+$/,'').replace(/^\s+/,'');
  if (prev === next) return { ok:false, reason:'nochange' };
  if (!Array.isArray(wd.noteAudit)) wd.noteAudit = [];
  wd.noteAudit.push({ at:new Date().toISOString(), by:(actor.name||'Unknown'), role:(isOffice?'office':'tech'), prev:prev, next:next });
  wd.workNote = next;
  return { ok:true, reason:(isOffice ? 'office_saved' : 'tech_saved') };
}

// ============================================================
// r48 — DAY LOCK (payroll-integrity lock: Open → soft-locked → payroll-sealed)
// ============================================================
// A day is LOCKED (frozen — no edits to hours or note) when it is soft-locked by the office, OR when its
// pay period has been marked processed and the day has not been deliberately reopened. Pure helper so it
// is unit-testable: pass `processed` in (computed from DB.payrollLog by the caller, _isDayProcessed).
function _dayIsLocked(wd, processed){
  if (!wd) return !!processed;                       // no record yet, but a processed period still seals it
  if (wd.dayLocked) return true;                     // deliberate soft lock
  if (processed && !wd.payrollUnlocked) return true; // sealed by payroll unless reopened
  return false;
}

// Apply a lock/unlock to a day, enforcing the permission tiers and recording an audit entry. Pure.
//   action : 'lock' | 'unlock'
//   actor  : { name, canCorrect, canUnlockProcessed }
//            canCorrect         === hasPermission('time.correct')   (office — soft lock/unlock)
//            canUnlockProcessed === hasPermission('payroll.unlock') (reopen a processed/sealed day)
//   processed : whether this day's pay period is already marked processed (from DB.payrollLog)
// Rules:
//   • Lock   → needs canCorrect.
//   • Unlock a sealed (processed, not-yet-reopened) day → needs canUnlockProcessed; sets payrollUnlocked.
//   • Unlock a soft-locked (not sealed) day → needs canCorrect.
// Returns { ok:bool, reason:string }.
function _applyDayLock(wd, action, actor, processed){
  if (!wd) return { ok:false, reason:'not_found' };
  actor = actor || {};
  if (action === 'lock'){
    if (!actor.canCorrect) return { ok:false, reason:'no_perm' };
    wd.dayLocked = true;
    if (processed) wd.payrollUnlocked = false;   // r327: locking a reopened processed day seals it again
  } else if (action === 'unlock'){
    if (processed && !wd.payrollUnlocked){
      if (!actor.canUnlockProcessed) return { ok:false, reason:'need_payroll_unlock' };
      wd.payrollUnlocked = true; wd.dayLocked = false;
    } else {
      if (!actor.canCorrect) return { ok:false, reason:'no_perm' };
      wd.dayLocked = false;
    }
  } else {
    return { ok:false, reason:'bad_action' };
  }
  if (!Array.isArray(wd.lockAudit)) wd.lockAudit = [];
  wd.lockAudit.push({ at:new Date().toISOString(), by:(actor.name||'Unknown'), action:action, afterProcessed:!!processed });
  return { ok:true, reason:action };
}

// Render the work-note block for a day. Reads globals (_currentUser, hasPermission) so the same
// helper serves My Hours (tech) and All Timesheets (office). Shows the note text, who last touched
// it, a 🔒 marker when locked, and an edit affordance only when the viewer is allowed to edit.
function _workNoteHTML(d){
  if (!d || !d.id) return '';
  var myName      = (typeof _currentUser!=='undefined' && _currentUser) ? _currentUser.full_name : '';
  var canEditNotes= (typeof hasPermission==='function') ? hasPermission('time.editnotes') : false;
  var isOwner     = myName && d.techName === myName;
  // r48: "locked" is now the DAY lock (soft lock or payroll-sealed), not a note-only flag. A locked day
  // blocks note edits for everyone inline — the office unlocks the day first (separate control).
  var processed   = (typeof _isDayProcessed==='function') ? _isDayProcessed(d.techName, d.date) : false;
  var locked      = (typeof _dayIsLocked==='function') ? _dayIsLocked(d, processed) : !!(d.dayLocked || d.noteLocked);
  var note        = d.workNote || '';
  var canEdit     = !locked && (canEditNotes || isOwner);
  if (!note && !canEdit) return '';   // nothing to show and nothing to do
  var audit = Array.isArray(d.noteAudit) ? d.noteAudit : [];
  var last  = audit.length ? audit[audit.length-1] : null;
  var byLine = last
    ? '<div style="font-size:10px;color:#90a4ae;margin-top:3px">'+
        (last.role==='office'?'✎ edited by office':'✎ by '+escHtml(last.by))+
        ' · '+_punchTimeStr(last.at)+(locked?' · 🔒 locked':'')+
      '</div>'
    : '';
  var historyBtn = (canEditNotes && audit.length>1)
    ? ' <a href="#" onclick="event.preventDefault();showWorkNoteHistory(\''+escHtml(d.id)+'\')" style="font-size:10px;color:#1565c0">history ('+audit.length+')</a>'
    : '';
  // r50: when there's NO note, don't render the whole yellow panel on every row — collapse to a single
  // subtle one-line link. The full box only appears once a note actually exists. Cuts the vertical bloat.
  if (!note){
    return '<div style="margin-top:2px"><a href="#" onclick="event.preventDefault();openWorkNoteModal(\''+escHtml(d.id)+'\')" style="font-size:11px;color:#90a4ae;text-decoration:none">📝 '+(isOwner&&!canEditNotes?'Add what you did today':'Add work note')+'</a></div>';
  }
  var editBtn = canEdit
    ? '<button onclick="openWorkNoteModal(\''+escHtml(d.id)+'\')" style="background:none;border:1px solid #cfe0f5;border-radius:5px;padding:1px 7px;font-size:11px;cursor:pointer;color:#1565c0">✏ Edit</button>'
    : '';
  return '<div style="margin-top:4px;padding:6px 9px;background:#fffdf5;border:1px solid #f0e7cf;border-radius:6px">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px">'+
        '<span style="font-size:10px;font-weight:700;color:#a98e3f;text-transform:uppercase;letter-spacing:.5px">📝 Work note'+(locked&&isOwner&&!canEditNotes?' (locked)':'')+historyBtn+'</span>'+
        editBtn+
      '</div>'+
      '<div style="font-size:12px;color:#37474f;white-space:pre-wrap;word-break:break-word">'+escHtml(note)+'</div>'+
      byLine+
  '</div>';
}

function renderDayRow(d) {
  // r53: give My Hours / Pay Period the same structured card as All Timesheets — a status-colored left
  // accent stripe, date + total on the top line, stats + flags below, and a hairline rule above the
  // punches/note footer. Laid out so it reads cleanly on a phone.
  var otMins = Math.max(0, (d.totalPaidMins||0) - 480);
  var otStr = otMins > 0 ? '<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">OT +'+fmtMins(otMins)+'</span>' : '';
  var _dproc = (typeof _isDayProcessed==='function') ? _isDayProcessed(d.techName, d.date) : false;
  var _dlock = (typeof _dayIsLocked==='function') ? _dayIsLocked(d, _dproc) : !!(d.dayLocked || d.noteLocked);
  var _isFlagged = !!(d.autoStopped || (d.totalPaidMins||0) > 16*60);
  var _accent = (_dproc && _dlock) ? '#c62828' : _dlock ? '#90a4ae' : _isFlagged ? '#ef6c00' : '#1565c0';
  var chips = '';
  if (d.lunchFlagged) chips += '<span style="background:#fde8e8;color:#c62828;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">⚠ Lunch</span>';
  if (_dlock)        chips += '<span style="background:#eceff1;color:#455a64;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">'+(_dproc?'🔒 Sealed':'🔒 Locked')+'</span>';
  if (d.autoStopped) chips += '<span style="background:#fdecea;color:#b71c1c;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">⚠ Auto-stopped</span>';
  else if ((d.totalPaidMins||0) > 16*60) chips += '<span style="background:#fff3e0;color:#e65100;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">⚠ Long day</span>';
  var stats = '<span style="font-size:12px;color:#546e7a;white-space:nowrap">🔧 '+fmtMins(d.onsiteMins)+'</span>'+
              '<span style="font-size:12px;color:#546e7a;white-space:nowrap">🚗 '+fmtMins(d.travelMins)+'</span>'+
              (d.lunchMins?'<span style="font-size:12px;color:#546e7a;white-space:nowrap">🍽 '+fmtMins(d.lunchMins)+'</span>':'');
  var secondLine = (stats+chips+otStr)
    ? '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:5px">'+stats+chips+otStr+'</div>'
    : '';
  var footer = _punchDetailsHTML(d) + _workNoteHTML(d);
  if (footer) footer = '<div style="border-top:1px solid #eef2f7;margin-top:7px;padding-top:6px">'+footer+'</div>';
  return '<div style="background:#fff;border:1px solid #e6edf5;border-left:3px solid '+_accent+';border-radius:8px;padding:9px 11px 8px 12px;margin-bottom:6px">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">'+
      '<span style="font-weight:700;font-size:14px">'+formatDate(d.date)+'</span>'+
      '<span style="font-weight:700;color:#1565c0;font-size:14px;font-variant-numeric:tabular-nums;white-space:nowrap">'+fmtMins(d.totalPaidMins)+'</span>'+
    '</div>'+
    secondLine+
    footer+
  '</div>';
}

// Render a full day summary card (for today)
function renderDaySummaryCard(d) {
  return '<div class="ts-stat-grid">'+
    '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(d.totalPaidMins)+'</div><div class="ts-stat-lbl">Total Paid</div></div>'+
    '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(d.onsiteMins)+'</div><div class="ts-stat-lbl">On Site</div></div>'+
    '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(d.travelMins)+'</div><div class="ts-stat-lbl">Travel</div></div>'+
    '<div class="ts-stat"><div class="ts-stat-val">'+fmtMins(d.lunchMins)+'</div><div class="ts-stat-lbl">Lunch</div></div>'+
  '</div>'+
  // r53: set the punches + note off from the stat tiles with the same hairline rule used elsewhere.
  (function(){ var f=_punchTimelineHTML(d.events)+_workNoteHTML(d); return f?'<div style="border-top:1px solid #eef2f7;margin-top:8px;padding-top:6px">'+f+'</div>':''; })();
}

function resolveLunchFlag(flagId, action) {
  if (typeof hasPermission==='function' && !hasPermission('time.approveflag')) { showToast('You do not have permission to approve lunch flags','error'); return; }
  var flag=(DB.lunchFlags||[]).find(function(f){return f.id===flagId;});
  if(!flag) return;
  if (typeof _lfCanResolve==='function' && !_lfCanResolve(flag)) { showToast('Someone else resolves your own lunch flag','error'); return; }   // r425
  // r536: "−30 min" only marked the flag — nothing ever took the time off, so payroll paid the full day (Story 5: 8.50 h stayed 8.50 h).
  // Now it takes the missing lunch off that day's shift, through the same rules as a time correction (permission, locked/sealed day).
  if (action==='deduct'){
    if (typeof hasPermission==='function' && !hasPermission('time.correct')) { showToast('Taking time off needs “Edit Time Corrections” — Approve, or ask the office','error',7000); return; }
    if (typeof _dayEditBlockMsg==='function') { var _blk=_dayEditBlockMsg(flag.techName, flag.date); if (_blk) { showToast(_blk,'error',7000); return; } }
    var _nl=String(flag.techName||'').toLowerCase();
    var _days=(DB.workDays||[]).filter(function(d){ return d && String(d.techName||'').toLowerCase()===_nl && d.date===flag.date && (d.totalPaidMins||0)>0 && !d.dayType && String(d.id||'').indexOf('wd-toff-')!==0; });
    var wd=_days.sort(function(a,b){ return (b.totalPaidMins||0)-(a.totalPaidMins||0); })[0];
    if (!wd) { showToast('No worked time on '+flag.date+' to take the lunch from','error',7000); return; }
    var _need=Math.max(0, 30-(parseInt(flag.lunchMins,10)||0)), _m=Math.min(_need, wd.totalPaidMins||0);
    if (_m>0){
      if (!Array.isArray(wd.corrections)) wd.corrections=[];
      wd.corrections.push({ correctedAt:new Date().toISOString(), correctedBy:_currentUser?_currentUser.full_name:'Office', reason:'Lunch not taken — '+_m+' min taken off (lunch flag)', original:{totalPaidMins:wd.totalPaidMins,onsiteMins:wd.onsiteMins,travelMins:wd.travelMins,lunchMins:wd.lunchMins,officeMins:wd.officeMins} });
      var _from=wd.totalPaidMins;
      wd.totalPaidMins=(wd.totalPaidMins||0)-_m;
      wd.lunchMins=(wd.lunchMins||0)+_m;
      var _rest=_m, _off=Math.min(wd.officeMins||0, _rest); wd.officeMins=(wd.officeMins||0)-_off; _rest-=_off;
      if (_rest>0){ var _on=Math.min(wd.onsiteMins||0, _rest); wd.onsiteMins=(wd.onsiteMins||0)-_on; _rest-=_on; }
      if (_rest>0) wd.travelMins=Math.max(0,(wd.travelMins||0)-_rest);
      wd.corrected=true;
      if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(wd);
      if (typeof auditLog==='function') auditLog('time_corrected','workday',wd.id,{tech:wd.techName,date:wd.date,reason:'lunch flag: '+_m+' min taken off',from:_from,to:wd.totalPaidMins});
    }
    flag.deductedMins=_m; flag.workDayId=wd.id;
  }
  flag.status='resolved'; flag.resolution=action;
  flag.resolvedAt=getTodayISO();
  flag.resolvedBy=_currentUser?_currentUser.full_name:'Office';
  saveDB(); loadTimesheets();
  showToast(action==='deduct' && flag.deductedMins ? 'Flag resolved — '+flag.deductedMins+' min taken off '+flag.date : 'Flag resolved','success');
}

// RESTORE SESSION ON LOGIN
// Pure, testable: replay a day's time_events into clock-state fields. Mirrors the live
// transitions in field.js (doStartDay / doStartTravel / doArriveOnSite / doLeaveOnSite /
// doNextJob / break+lunch / day_end) so a RESTORED day matches exactly what the tech had.
// No DOM, no _sb here — so it can be unit-tested directly.
function _reconstructClockState(events){
// GPS step 3: a punch the server judged away from the site (geo_result 'outside'), or one the phone noted itself.
// Kept inside so the unit suites that slice this function out still run it.
  function _geoEvFlag(e){ return !!(e && (e.geo_result==='outside' || /Outside geofence/.test(String(e.note||'')))); }
// r441: an Undo never deletes a punch — it adds a closing punch noted "UNDO:". Drop that punch AND the one it
// undid (the latest earlier break_start / lunch_start / job_change / return_office / clock_out), so the day
// replays as if the mistaken tap never happened (no 0-minute lunch that trips the lunch flag, no stray travel).
  var _CLOCK_UNDO_PAIRS = { break_end:['break_start'], lunch_end:['lunch_start'], clock_in:['job_change','return_office','clock_out'],
    office_start:['travel_start'], day_start:['travel_start','office_start'] };   // r603: Undo of Drive to this job / Work at the Office
  function _clockDropUndone(events){
  var out=[];
  (events||[]).forEach(function(e){
    var type=e.event_type||e.type, note=String(e.note||'');
    if (note.indexOf('UNDO:')===0 && _CLOCK_UNDO_PAIRS[type]){
      for (var i=out.length-1;i>=0;i--){
        var t=out[i].event_type||out[i].type;
        if (_CLOCK_UNDO_PAIRS[type].indexOf(t)>=0){ out.splice(i,1); return; }
      }
    }
    out.push(e);
  });
  return out;
}
  var s = {
    status:'out', sessionId:null, dayStart:null, homebaseStart:null,
    travelOutStart:null, travelOutMins:0, onsiteStart:null, onsiteMins:0,
    travelBackStart:null, travelBackMins:0, breakStart:null, breakMins:0,
    lunchStart:null, lunchMins:0, lunchCount:0, jobId:null, jobName:null, onsiteBreakBase:0, returnTo:'base', todayEvents:[]
  };
  function ms(x){ return x==null?null:(x instanceof Date?x.getTime():new Date(x).getTime()); }
  function mins(a,b){ return (a==null||b==null)?0:Math.round((b-a)/60000); }
  function _newShift(){
    if (!s.dayEnded) return;
    s.travelOutStart=null; s.travelOutMins=0; s.onsiteStart=null; s.onsiteMins=0; s.travelBackStart=null; s.travelBackMins=0;
    s.breakStart=null; s.breakMins=0; s.lunchStart=null; s.lunchMins=0; s.lunchCount=0; s.onsiteBreakBase=0;
    s.sessionId=null; s.returnTo='base'; s.todayEvents=[]; s.homebaseStart=null; s.dayEnded=false;
  }
  var _lastT = null;
  // r481: the day a punch belongs to is the COMPANY's day (Settings → Time & Payroll → time zone), not the device's —
  // a phone on another time zone (or CI on UTC) must not split one shift into two days. Blank setting = this device.
  var _coTZ = ''; try { _coTZ = (typeof payrollCfg === 'function' && payrollCfg() && payrollCfg().timeZone) || ''; } catch(e){ _coTZ = ''; }
  var _coFmt = null; if (_coTZ) { try { _coFmt = new Intl.DateTimeFormat('en-CA', { timeZone: _coTZ, year:'numeric', month:'2-digit', day:'2-digit' }); } catch(e){ _coFmt = null; } }
  function _localDay(x){
    if (_coFmt) { try { return Number(_coFmt.format(new Date(x)).replace(/-/g,'')); } catch(e){} }
    var d=new Date(x); return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();
  }
  _clockDropUndone(events||[]).forEach(function(e){
    var t = ms(e.timestamp);
    var _prevT = _lastT; _lastT = t;
    switch(e.event_type){
      case 'day_start':
        // Honor a day_start only when not already in an active day. A stray/duplicate day_start
        // mid-shift (seen in real data) must NOT reset an in-progress day back to at_homebase —
        // otherwise the event replay loses the true status and the restore reverts the tech.
        // r453: EXCEPT when the open day is from an earlier calendar day — yesterday's day was never ended, so today's
        // Start Day begins a new day (before, it was ignored and the screen kept yesterday's start).
        if (s.status!=='out' && _prevT!=null && _localDay(t) > _localDay(_prevT)) { s.dayEnded = true; s.status = 'out'; }
        if (s.status==='out' || s.status==='at_homebase') {
          // r322: a NEW shift after the day was ended starts from zero. Before, the earlier shift's lunch /
          // break / travel carried over, so a second shift on the same day was recorded short (Lisa 11/4: −52 min).
          _newShift();
          s.status='at_homebase'; s.dayStart=t; s.homebaseStart=t; s.dayEnded=false; // new day — clear the terminal flag
          s.todayEvents.push({type:'day_start', time:t, label:'Started Day at Base', flagged:_geoEvFlag(e)});
        }
        break;
      case 'travel_start':
        _newShift(); s.officeJobId=null; s.officeJobName=null;   // r605
        s.status='traveling'; if(e.session_id) s.sessionId=e.session_id;
        s.dayStart=t; s.travelOutStart=t; s.jobId=e.job_id||s.jobId; s.jobName=e.job_name||s.jobName;
        s.todayEvents.push({type:'travel_start', time:t, label:'Started Travel', jobId:s.jobId, jobName:s.jobName}); break;
      case 'clock_in':
        // GPS step 4: a clock-in with no day open = someone whose pay starts at the job site — the day starts here
        if (s.status==='out'){ _newShift(); s.dayStart=t; s.homebaseStart=null; if(e.session_id) s.sessionId=e.session_id; }
        s.travelOutMins += mins(s.travelOutStart, t); s.onsiteStart=t; s.status='onsite';
        s.onsiteBreakBase = s.breakMins + s.lunchMins; // this leg discounts only breaks taken AFTER it starts
        if(e.job_id) s.jobId=e.job_id; if(e.job_name) s.jobName=e.job_name;
        s.todayEvents.push({type:'clock_in', time:t, label:'Arrived On Site', jobId:s.jobId, jobName:s.jobName, flagged:_geoEvFlag(e)}); break;
      case 'clock_out':
        s.onsiteMins += mins(s.onsiteStart, t); s.onsiteStart=null; s.travelBackStart=t; s.status='returning'; s.returnTo='base';
        s.todayEvents.push({type:'clock_out', time:t, label:'Left Job Site', flagged:_geoEvFlag(e)}); break;
      // #2 — leaving a WO to go BACK to the office (distinct from ending the day).
      case 'return_office':
        s.onsiteMins += mins(s.onsiteStart, t); s.onsiteStart=null; s.travelBackStart=t; s.status='returning'; s.returnTo='office';
        s.todayEvents.push({type:'return_office', time:t, label:'Returning to the office', flagged:_geoEvFlag(e)}); break;
      case 'job_change':
        s.officeJobId=null; s.officeJobName=null;   // r605
        s.onsiteMins += mins(s.onsiteStart||t, t); s.jobId=e.job_id||s.jobId; s.jobName=e.job_name||s.jobName;
        s.status='traveling'; s.travelOutStart=t; s.onsiteStart=null;
        s.todayEvents.push({type:'job_change', time:t, label:'Traveling to next job', jobId:s.jobId, jobName:s.jobName}); break;
      // #2 — office working leg (start-of-day "Work at Office", or "Return to Office" after a WO).
      case 'office_start':
        _newShift();
        if (s.travelBackStart){ s.travelBackMins += mins(s.travelBackStart, t); s.travelBackStart=null; } // close the return trip
        s.status='office'; s.jobId='office'; s.jobName='Office / General'; s.onsiteStart=null; s.travelOutStart=null;
        // r605: office time picked against a work order — keep the WO (the day's time block is that job's), status stays office
        var _ow = (e.job_id && e.job_id!=='office') ? e.job_id : null;
        s.officeJobId=_ow; s.officeJobName=_ow ? (e.job_name||'') : null;
        s.todayEvents.push({type:'office_start', time:t, label:_ow?('At the office — '+(e.job_name||'')):'At the Office', jobId:_ow||'office', jobName:_ow?(e.job_name||''):'Office / General', atOffice:true, flagged:_geoEvFlag(e)}); break;
      case 'break_start':
        s.breakStart=t; s.resumeStatus=(s.status==='office'?'office':'onsite'); s.status='break'; s.todayEvents.push({type:'break_start', time:t, label:'Break Started'}); break;
      case 'break_end':
        s.breakMins += mins(s.breakStart, t); s.breakStart=null; s.status=(s.jobId==='office'?'office':'onsite');
        s.todayEvents.push({type:'break_end', time:t, label:'Break Ended'}); break;
      case 'lunch_start':
        s.lunchStart=t; s.resumeStatus=(s.status==='office'?'office':'onsite'); s.status='lunch'; s.todayEvents.push({type:'lunch_start', time:t, label:'Lunch Started'}); break;
      case 'lunch_end':
        s.lunchMins += mins(s.lunchStart, t); s.lunchCount+=1; s.lunchStart=null; s.status=(s.jobId==='office'?'office':'onsite');
        s.todayEvents.push({type:'lunch_end', time:t, label:'Back from Lunch'}); break;
      case 'day_end':
        s.officeJobId=null; s.officeJobName=null;   // r605
        s.status='out'; s.dayEnded=true; s.todayEvents.push({type:'day_end', time:t, label:'Day Complete'}); break;
    }
  });
  return s;
}
if (typeof module !== 'undefined' && module.exports) { module.exports = { _reconstructClockState: _reconstructClockState }; }

// Restore an in-progress day when the tech reopens the app. Previously a stub — which is why a
// tech who closed/reopened mid-day lost their clock status (data was safe in the cloud, just not
// read back). Authoritative source for "is there an active shift + its status/job" is the open
// clock_session (clock_out_at IS NULL); the running TOTALS are rebuilt from today's time_events.
async function restoreClockSession(opts){
  opts = opts || {};
  try {
    if (typeof _sb==='undefined' || !_sb || typeof _currentUser==='undefined' || !_currentUser) return;
    if (typeof _clockState==='undefined') return;
    // Initial restore runs only when this device is idle (never clobber a live local clock).
    // r20 resync: allowed to refresh a live-but-stale view (a second device, or the office watching
    // their own clock), but ONLY when online AND this device has nothing waiting in its offline queue,
    // so it can never overwrite a punch this device made that hasn't synced yet.
    if (!opts.resync){
      if (_clockState.status !== 'out') return;
    } else {
      if (typeof navigator!=='undefined' && navigator.onLine===false) return;
      if (typeof _clockPending==='function' && _clockPending()>0) return;
    }
    var uid = _currentUser.id;
    // 1) Authoritative: is there an OPEN clock session?
    var sess=null;
    try {
      var sRes = await _sb.from('clock_sessions').select('*').eq('user_id',uid).is('clock_out_at',null).order('clock_in_at',{ascending:false});
      if (!sRes.error && sRes.data && sRes.data.length){
        sess = sRes.data[0];   // newest open session wins
        // r21: reconcile a split — if two devices each opened a session offline, there will be more
        // than one open session for this user. Keep the newest, close the older duplicate(s). Same
        // user, so RLS-safe; self-healing on the tech's own device. Fire-and-forget.
        if (sRes.data.length>1){
          var _nowClose = new Date().toISOString();
          for (var _di=1; _di<sRes.data.length; _di++){
            (function(dupId){
              try { _sb.from('clock_sessions').update({clock_out_at:_nowClose}).eq('id',dupId).then(function(r){ if(r&&r.error) console.warn('[Clock] dup session close', r.error.message); }); } catch(e){}
            })(sRes.data[_di].id);
          }
          console.log('[Clock] reconciled '+(sRes.data.length-1)+' duplicate open session(s)');
        }
      }
    } catch(e){}
    // 2) Pull today's events (from local midnight, or the session start if earlier for overnight shifts)
    var now=new Date();
    var floor=new Date(now.getFullYear(),now.getMonth(),now.getDate(),0,0,0,0).getTime();
    if (sess && sess.clock_in_at){ var ci=new Date(sess.clock_in_at).getTime()-60*60000; if(ci<floor) floor=ci; }
    // r502: with no open session, look back 4 days — a day started at base and never ended (no session) used to be lost at
    // midnight, so nobody was ever asked what time they left. A later completed day still closes it in the replay.
    if (!sess){ var _lb=now.getTime()-4*86400e3; if (_lb<floor) floor=_lb; }
    var evRes = await _sb.from('time_events')
      .select('event_type,timestamp,job_id,job_name,session_id,note,geo_result')   // GPS step 3: the server's judgement
      .eq('user_id',uid).gte('timestamp', new Date(floor).toISOString())
      .order('timestamp',{ascending:true});
    if (evRes.error && /geo_result/.test(evRes.error.message||'')) {   // database not updated yet — the clock must still restore
      evRes = await _sb.from('time_events').select('event_type,timestamp,job_id,job_name,session_id,note')
        .eq('user_id',uid).gte('timestamp', new Date(floor).toISOString()).order('timestamp',{ascending:true});
    }
    if (evRes.error){ console.warn('[Clock restore] events error', evRes.error.message); return; }
    var st = _reconstructClockState(evRes.data||[]);
    // 3) Decide whether there is an active day to resume.
    // The EVENT timeline is the source of truth for the current status (it records job changes,
    // breaks, etc. in order). The session row's status can lag (e.g. a job change mid-shift), so
    // it's only a fallback for "a shift is open" when the events don't reconstruct an active state.
    var SMAP={traveling:'traveling',clocked_in:'onsite',returning:'returning',on_break:'break',at_lunch:'lunch'};
    var status=null;
    if (st.status!=='out') status=st.status;                   // events are authoritative
    // r18: only fall back to an open session row when the event timeline did NOT already end the day.
    // A completed day (day_end in today's events) must not be resurrected by a stale open session that
    // was never closed — that's what left a second device showing "traveling" after arriving back.
    else if (sess && SMAP[sess.status] && !st.dayEnded) status=SMAP[sess.status];
    if (!status){
      // r20: on a resync, if the cloud shows the day is over / no open session but THIS device still
      // displays an active clock, bring it to 'out' so a stale second device doesn't linger.
      if (opts.resync && _clockState.status!=='out'){
        try { clearInterval(_clockState.timerInterval); } catch(e){}
        _clockState.status='out'; _clockState.sessionId=null; _clockState.jobId=null; _clockState.jobName=null;
        if (typeof onClockStateChange==='function') onClockStateChange('out');
        if (typeof updateClockUI==='function') updateClockUI();
      }
      return;                                                  // nothing to resume
    }
    // 4) Apply: event-reconstructed status/job/numbers; sessionId from the open session row
    _clockState.status = status;
    _clockState.dayStart       = st.dayStart?new Date(st.dayStart):(sess&&sess.clock_in_at?new Date(sess.clock_in_at):null);
    _clockState.homebaseStart  = st.homebaseStart?new Date(st.homebaseStart):null;
    _clockState.travelOutStart = st.travelOutStart?new Date(st.travelOutStart):null;
    _clockState.travelOutMins  = st.travelOutMins;
    _clockState.onsiteStart    = st.onsiteStart?new Date(st.onsiteStart):null;
    _clockState.onsiteMins     = st.onsiteMins;
    _clockState.travelBackStart= st.travelBackStart?new Date(st.travelBackStart):null;
    _clockState.travelBackMins = st.travelBackMins;
    _clockState.breakStart     = st.breakStart?new Date(st.breakStart):null;
    _clockState.breakMins      = st.breakMins;
    _clockState.lunchStart     = st.lunchStart?new Date(st.lunchStart):null;
    _clockState.lunchMins      = st.lunchMins;
    _clockState.lunchCount     = st.lunchCount;
    _clockState.onsiteBreakBase= st.onsiteBreakBase||0;
    // Job comes from the EVENT timeline first (job_change events are the source of truth for the
    // current job), falling back to the session row. Previously the session won, so an open session
    // created before a job change (its job_id never updated) reverted the tech to the original job.
    _clockState.jobId          = st.jobId||(sess&&sess.job_id)||null;
    _clockState.jobName        = st.jobName||(sess&&sess.job_name)||null;
    _clockState.sessionId      = (sess&&sess.id)||st.sessionId||null;
    // #2 — keep jobId/jobName on restored events so _buildDaySegments can split a day that is ended
    // AFTER a mid-day refresh; also restore the return destination so the "arrived" action is correct.
    _clockState.todayEvents    = (st.todayEvents||[]).map(function(e){ return {type:e.type,time:new Date(e.time),label:e.label,jobId:e.jobId,jobName:e.jobName}; });
    _clockState.returnTo       = st.returnTo || 'base';
    _clockState.officeJobId    = st.officeJobId || null;   // r605: office time on a work order survives a reload
    _clockState.officeJobName  = st.officeJobName || null;
    // 5) Ensure the marker for the CURRENT running state exists so the live timer is accurate
    var ciD = sess&&sess.clock_in_at?new Date(sess.clock_in_at):now;
    if (status==='onsite'    && !_clockState.onsiteStart)     _clockState.onsiteStart=ciD;
    if (status==='traveling' && !_clockState.travelOutStart)  _clockState.travelOutStart=ciD;
    if (status==='returning' && !_clockState.travelBackStart) _clockState.travelBackStart=ciD;
    if (status==='break'     && !_clockState.breakStart)      _clockState.breakStart=now;
    if (status==='lunch'     && !_clockState.lunchStart)      _clockState.lunchStart=now;
    if (typeof onClockStateChange==='function') onClockStateChange(_clockState.status);
    if (typeof updateClockUI==='function') updateClockUI();
    if (typeof startClockTimer==='function') startClockTimer();
    if (!opts.resync){ try { showToast('Welcome back — picking up your day where you left off','info',4000); } catch(e){} }
    console.log('[Clock restore] resumed', _clockState.status, 'job:', _clockState.jobName);
    if (typeof _forgotClockOutCheck==='function') setTimeout(function(){ try{ _forgotClockOutCheck(); }catch(e){} }, 800);   // r502: a day left running → ask what time they left
  } catch(e){ console.warn('[Clock restore] failed', e&&e.message); }
}

// =============================================
// END TIME CLOCK & GEOFENCING
// =============================================

var DEFAULT_ASSUMPTIONS = [
  'Existing infrastructure (conduit, power, network backbone) is assumed functional and accessible',
  'Adequate power and network connectivity are available at required locations',
  'Reasonable site access during normal working hours (7am–5pm, Mon–Fri)',
  'No unforeseen structural, hazardous material, or AHJ conditions',
  'Customer will provide accurate site drawings or access for site walk prior to install'
];

var DEFAULT_EXCLUSIONS = [
  'Patch, paint, or restoration of walls/ceilings unless explicitly specified',
  'Permits (permit acquisition available upon request — pricing TBD)',
  'Network switching/routing equipment unless included in line items',
  'Lift/aerial equipment rental unless included in line items',
  'Trenching, underground conduit, or civil work unless specified',
  'IT infrastructure beyond scope of this proposal'
];

var JT_ADDENDUM_TYPES = [
  { key:'New Construction',  icon:'🏗️', hint:'Add clauses specific to new builds (rough-in coordination, inspection phases, etc.)' },
  { key:'Remodel',  icon:'🔨', hint:'Unknown conditions, demo coordination, working in occupied spaces' },
  { key:'Service Call',      icon:'🔧', hint:'Diagnostic fees, minimum billing, parts markup, response time' },
  { key:'Upgrade',           icon:'⬆️', hint:'Compatibility with existing systems, data migration, downtime windows' },
  { key:'Addition',          icon:'➕', hint:'Tie-in to existing infrastructure, warranty on new work only' }
];

function getProposalDefaults() {
  return DB.settings.proposalDefaults || {
    showAssumptions: true,
    showExclusions:  true,
    assumptions:     DEFAULT_ASSUMPTIONS.slice(),
    exclusions:      DEFAULT_EXCLUSIONS.slice()
  };
}

function getJtAddendums() {
  return DB.settings.jtAddendums || {};
}

// r30: Assumptions/Exclusions are now free-form rich HTML (was a one-per-line string[]). This
// normalizes whatever is stored — a new HTML string, a legacy array, or empty — into HTML for the
// editors and the proposal render, so existing data keeps working and legacy lists show as bullets
// until the user edits them.
function clauseToHtml(val, defaultsArr){
  if (typeof val === 'string') return val;                       // already HTML (new model)
  var arr = (Array.isArray(val) && val.length) ? val : (defaultsArr || []);
  if (!arr.length) return '';
  return '<ul>' + arr.map(function(s){ return '<li>' + (typeof escHtml==='function'?escHtml(String(s)):String(s)) + '</li>'; }).join('') + '</ul>';
}
window.clauseToHtml = clauseToHtml;

// =============================================================================
// PROPOSAL TERMS (r64) — type/system-aware assumptions, exclusions & terms.
// Each quote assembles its proposal terms from four layers, all editable per quote:
//   1) locked CORE terms (owner-governed, always on)
//   2) the JOB-TYPE template (assumptions/exclusions/terms for New Construction, etc.)
//   3) the SYSTEMS the estimator ticks by hand (each attaches its library clauses)
//   4) the clause LIBRARY (master source + à-la-carte adds)
// Phase 1 seeds all of this from CODE below. getters fall back to code and only read
// DB.settings.proposalDefaults.{library,coreTerms,templates} if a future owner-admin UI
// (Phase 2, gated by quote.terms_admin) has written overrides there — so nothing is
// persisted into settings_json in Phase 1 (no sync churn, seed text never frozen).
// =============================================================================

// The 11 low-voltage disciplines the estimator ticks (order = display order).
var TERM_SYSTEMS = ["Structured Cabling","Cameras","Access Control","Wireless","Network","Outside Plant","AV","Paging / MNS","Fire Alarm","Rack & Ground","Demarc / ISP"];

var TERM_CORE = [
  {text:"Payment terms: Net 30 from invoice date. Retainage per the prime contract where applicable."},
  {text:"All changes to scope must be approved in writing before the affected work proceeds."},
  {text:"One-year warranty on labor; materials carry the manufacturer’s warranty."},
  {text:"This proposal is valid for 30 days from the date issued."},
  {text:"Governing law and dispute resolution per {company}’s standard agreement."}   // r448: was the TCSS name in code (rule 7); the proposal fills in the letterhead
];

var TERM_TEMPLATES = {
  "New Construction":{
    assumptions:[
      "Pricing is based on the drawings, specifications, and material list provided by the Owner and General Contractor. Pricing assumes no pre-bid site walk unless noted.",
      "Work is coordinated with the General Contractor and other trades; the GC provides overall schedule and sequencing.",
      "Temporary power, lighting, and safe, unobstructed site access are provided by others.",
      "Cable is priced at an average run length of 200 ft; pathways are accessible above drop ceilings.",
      "Work is performed during normal business hours, Monday–Friday."
    ],
    exclusions:[
      "Permits and inspection fees (by others).",
      "120V power to our devices, backboards, and plywood unless specifically noted.",
      "Firestopping beyond our own penetrations; patching, painting, and ceiling-tile replacement.",
      "Core drilling of structural members, trenching, and concrete cutting.",
      "Prevailing wage / certified payroll unless specified in the bid documents."
    ],
    terms:[ "Billed by schedule of values with monthly progress billing." ]
  },
  "Remodel":{
    assumptions:[
      "Work is performed in an occupied facility; work areas are made available by the Owner on a mutually agreed schedule.",
      "Existing conditions are assumed serviceable; concealed or unknown conditions are addressed by change order.",
      "Dust control and after-hours access are coordinated with the Owner."
    ],
    exclusions:[
      "Asbestos or hazardous-material testing or abatement.",
      "Patching, painting, and finish restoration.",
      "Repair of undocumented existing cabling or devices."
    ],
    terms:[ "After-hours and weekend work in occupied areas billed at 1.5× when required by the Owner’s schedule." ]
  },
  "Service Call":{
    assumptions:[
      "Time is billed portal-to-portal with a one-hour minimum.",
      "Diagnostic time is billable; first-visit resolution is not guaranteed.",
      "Parts are billed at cost plus standard markup."
    ],
    exclusions:[
      "No warranty on pre-existing equipment or on prior work performed by others.",
      "Permits, if required, are billed separately."
    ],
    terms:[ "After-hours, weekend, and holiday labor billed at 1.5× the standard rate." ]
  },
  "Upgrade":{
    assumptions:[
      "New equipment integrates with the Owner’s existing system as described; existing infrastructure is assumed compatible.",
      "The Owner provides current system credentials and admin access needed for integration."
    ],
    exclusions:[
      "No warranty on retained existing equipment.",
      "VLAN or switch changes on Owner-managed network gear (by others)."
    ],
    terms:[ "Cutover scheduled to minimize downtime; a maintenance window is coordinated with the Owner." ]
  },
  "Addition":{
    assumptions:[
      "New systems tie into existing infrastructure at the point of connection designated by the Owner.",
      "As-built documentation of existing systems is provided by the Owner."
    ],
    exclusions:[
      "Upgrades to existing head-end equipment to support the added capacity.",
      "Trenching or boring between buildings (by others)."
    ],
    terms:[ "Added devices are commissioned and tested with the existing system at completion." ]
  }
};
var TERM_JOB_TYPES = Object.keys(TERM_TEMPLATES);

// Clause library — tagged by System (sys) + target card (assumptions/exclusions/terms).
var TERM_LIBRARY = [
  // General — applies across systems
  {id:"co-basis",   sys:"General",            cat:"Change Orders",  card:"assumptions", text:"This proposal covers only the scope defined in the referenced change document; the prior contract scope is unchanged."},
  {id:"lift",       sys:"General",            cat:"Equipment",      card:"assumptions", text:"Lift pricing is based on a standard rental lift for overhead work; ceiling height has not been verified. Larger equipment is billed as a change order."},
  {id:"lift-cust",  sys:"General",            cat:"Equipment",      card:"assumptions", text:"When the Customer furnishes a lift in place of our rental, that lift must be fully operational and safe — charged or fueled, with good batteries that hold a full working day's charge, and of adequate reach and load capacity for the scope — and available and dedicated to our crew 100% of the time we are on site. If it is unavailable when needed, unsafe, or fails during our work, the resulting crew downtime is billed as lost time at our standard labor rate, and any replacement lift we must rent to keep the work moving is added to the contract by change order at cost plus markup."},
  {id:"afterhrs",   sys:"General",            cat:"After-Hours",    card:"terms",       text:"After-hours, weekend, or holiday work is billed at 1.5× the standard rate."},
  {id:"permits",    sys:"General",            cat:"Permits & Code", card:"exclusions",  text:"Permits and inspection fees are by others."},
  {id:"deposit",    sys:"General",            cat:"Payment",        card:"terms",       text:"A 50% deposit is required to schedule; the balance is due on completion."},
  {id:"nowarr",     sys:"General",            cat:"Warranty",       card:"exclusions",  text:"No warranty is provided on existing equipment or on work performed by others."},
  {id:"coord",      sys:"General",            cat:"Coordination",   card:"assumptions", text:"A pre-installation coordination meeting with the GC is assumed prior to rough-in."},
  {id:"clean",      sys:"General",            cat:"Site Conditions",card:"assumptions", text:"Prices assume a clean, dry, and accessible work area free of other trades at the time of installation."},
  {id:"escal",      sys:"General",            cat:"Payment",        card:"assumptions", text:"Material pricing is held firm for 30 days; long-lead items are subject to manufacturer escalation."},
  {id:"restock",    sys:"General",            cat:"Payment",        card:"terms",       text:"Cancelled orders are subject to manufacturer restocking fees on special-order material."},
  // Structured Cabling / Data
  {id:"sc-cert",    sys:"Structured Cabling", cat:"Testing",        card:"assumptions", text:"Copper and fiber are tested and certified to the specified category (Cat6A) and registered under the manufacturer’s certified-installer warranty."},
  {id:"sc-abandon", sys:"Structured Cabling", cat:"Scope",          card:"exclusions",  text:"Removal or abatement of abandoned cable, unless specifically listed."},
  {id:"sc-sleeve",  sys:"Structured Cabling", cat:"Pathway",        card:"exclusions",  text:"Fire-rated pathway sleeves and firestopping beyond our own penetrations."},
  // Cameras / Video Surveillance
  {id:"cam-fov",    sys:"Cameras",            cat:"Design",         card:"assumptions", text:"Camera locations and fields of view are per the provided camera plan; final aiming is completed at commissioning."},
  {id:"cam-light",  sys:"Cameras",            cat:"Site Conditions",card:"assumptions", text:"Adequate ambient or IR lighting is assumed for acceptable night-time image quality."},
  {id:"cam-vms",    sys:"Cameras",            cat:"Licensing",      card:"exclusions",  text:"VMS / cloud subscription fees, monitoring service, and storage beyond the specified retention period."},
  // Access Control
  {id:"ac-hardware",sys:"Access Control",     cat:"Coordination",   card:"assumptions", text:"Door hardware, electric strikes / mag locks, and power-transfer hinges are furnished and installed by the door / hardware contractor; we terminate and connect."},
  {id:"ac-egress",  sys:"Access Control",     cat:"Code",           card:"exclusions",  text:"Door modifications and AHJ egress / relocking compliance (by others)."},
  {id:"ac-cred",    sys:"Access Control",     cat:"Owner-provided", card:"assumptions", text:"Credentials, cards, and cardholder enrollment are provided by the Owner."},
  // Wireless / WiFi
  {id:"wifi-design",sys:"Wireless",           cat:"Design",         card:"assumptions", text:"Access-point count and placement are per the provided predictive design; an on-site validation survey is a separate line item."},
  {id:"wifi-rf",    sys:"Wireless",           cat:"Licensing",      card:"exclusions",  text:"Controller / cloud licensing and RF remediation for unforeseen interference."},
  // Network / Active Equipment
  {id:"net-config", sys:"Network",            cat:"Owner IT",       card:"assumptions", text:"Switches, PoE budget, and configuration are provided by the Owner’s IT unless listed; we provide physical installation and patching."},
  {id:"net-design", sys:"Network",            cat:"Scope",          card:"exclusions",  text:"VLAN / IP scheme design, firewall rules, and ISP / circuit coordination."},
  // Outside Plant / Underground
  {id:"osp-locate", sys:"Outside Plant",      cat:"Site Conditions",card:"assumptions", text:"811 utility locates are completed before any trenching; routes are clear of unmarked private utilities."},
  {id:"osp-dig",    sys:"Outside Plant",      cat:"Scope",          card:"exclusions",  text:"Trenching, directional boring, concrete / asphalt restoration, handholes, and vaults unless specifically listed."},
  {id:"osp-rock",   sys:"Outside Plant",      cat:"Change Orders",  card:"terms",       text:"Rock, caliche, or unsuitable soil encountered during boring / trenching is addressed by change order."},
  // Audio / Visual
  {id:"av-block",   sys:"AV",                 cat:"Coordination",   card:"assumptions", text:"Wall blocking / backing for heavy displays is provided by others."},
  {id:"av-prog",    sys:"AV",                 cat:"Scope",          card:"exclusions",  text:"Content / signage subscriptions and control-system programming beyond the listed scope."},
  // Paging / Mass Notification
  {id:"pg-zones",   sys:"Paging / MNS",       cat:"Design",         card:"assumptions", text:"Speaker coverage is based on standard zoning; sound-pressure levels are verified at commissioning."},
  {id:"pg-fa",      sys:"Paging / MNS",       cat:"Coordination",   card:"exclusions",  text:"Integration with the fire alarm system for mass notification (by the fire-alarm contractor / AHJ)."},
  // Fire Alarm / Life Safety
  {id:"fa-others",  sys:"Fire Alarm",         cat:"Scope",          card:"exclusions",  text:"All fire alarm and life-safety work, including AHJ-required monitoring, is by others unless specifically contracted."},
  // Rack & Grounding
  {id:"rk-ground",  sys:"Rack & Ground",      cat:"Coordination",   card:"assumptions", text:"A dedicated ground bar at each MDF / IDF is provided by the electrician; we bond racks and pathways to it."},
  {id:"rk-power",   sys:"Rack & Ground",      cat:"Scope",          card:"exclusions",  text:"Dedicated electrical circuits to racks and electrical grounding infrastructure (by others)."},
  // Demarc / ISP
  {id:"dm-carrier", sys:"Demarc / ISP",       cat:"Scope",          card:"exclusions",  text:"Carrier / ISP circuits, demarc extensions, and service-provider coordination fees."}
];

var TERM_CARDS = ['assumptions','exclusions','terms'];

// Getters: owner override else code seed.
// (r202) The override is stored as ONE JSON STRING in DB.settings.proposalTermsJSON — NOT as nested
// object/array keys. The field-level settings sync (merge_company_settings) deep-merges nested
// objects/arrays and can only ADD keys/elements — it cannot REMOVE a clause or replace an array,
// so the r201 approach (pd.library/coreTerms/templates arrays) silently dropped edits & deletions on
// sync. A string value is treated as a scalar and REPLACED wholesale by the merge, so add/edit/remove
// all propagate correctly. _termsOverride() parses it once; invalid/empty => code seed.
function _termsOverride(){
  try {
    var s = (DB.settings && DB.settings.proposalTermsJSON) || '';
    if (!s) return null;
    var o = JSON.parse(s);
    return (o && typeof o === 'object') ? o : null;
  } catch(e){ return null; }
}
function getClauseLibrary(){ var o=_termsOverride(); return (o && Array.isArray(o.library) && o.library.length) ? o.library : TERM_LIBRARY; }
function getCoreTerms(){ var o=_termsOverride(); return (o && Array.isArray(o.coreTerms) && o.coreTerms.length) ? o.coreTerms : TERM_CORE; }
function getTermTemplates(){ var o=_termsOverride(); return (o && o.templates && Object.keys(o.templates).length) ? o.templates : TERM_TEMPLATES; }

// Library clauses for one system (never General — General is à-la-carte only).
function termSystemClauses(sysName){ return getClauseLibrary().filter(function(l){ return l.sys === sysName; }); }

// Empty card bundle.
function termEmptyClauses(){ return { assumptions:[], exclusions:[], terms:[] }; }

// Fresh base for a job type: template assumptions/exclusions + core terms then template terms.
function termBuildBase(jobType){
  var tpl = getTermTemplates()[jobType] || { assumptions:[], exclusions:[], terms:[] };
  var out = termEmptyClauses();
  out.assumptions = (tpl.assumptions||[]).map(function(t){ return { text:t, source:'template' }; });
  out.exclusions  = (tpl.exclusions ||[]).map(function(t){ return { text:t, source:'template' }; });
  out.terms = getCoreTerms().map(function(c){ return { text:c.text, source:'core', locked:true }; })
    .concat((tpl.terms||[]).map(function(t){ return { text:t, source:'template' }; }));
  return out;
}

// Attach/detach a ticked system's library clauses (in place), de-duped by libId.
function termAttachSystem(items, sysName){
  termSystemClauses(sysName).forEach(function(l){
    var arr = items[l.card]; if (!arr) return;
    if (!arr.some(function(it){ return it.libId === l.id; }))
      arr.push({ text:l.text, source:'system', libId:l.id, sys:l.sys });
  });
}
function termDetachSystem(items, sysName){
  TERM_CARDS.forEach(function(card){
    items[card] = (items[card]||[]).filter(function(it){ return !(it.source==='system' && it.sys===sysName); });
  });
}

// Build the per-quote clause bundle. If `existing` already has saved clauses, return it
// unchanged (hydration path — the editor owns edits/order). Otherwise seed from the job
// type template + core, then attach each ticked system. Used for new quotes and to give
// pre-feature quotes a sensible preview without forcing a save.
function assembleQuoteClauses(jobType, selectedSystems, existing){
  if (existing && TERM_CARDS.some(function(c){ return (existing[c]||[]).length; })) return existing;
  var items = termBuildBase(jobType || TERM_JOB_TYPES[0]);
  (selectedSystems || []).forEach(function(s){ termAttachSystem(items, s); });
  return items;
}

// Expose for reports.js (collect/hydrate), quotes.js (render), and the quote-editor UI.
window.TERM_SYSTEMS = TERM_SYSTEMS;
window.TERM_JOB_TYPES = TERM_JOB_TYPES;
window.TERM_CARDS = TERM_CARDS;
window.getClauseLibrary = getClauseLibrary;
window.getCoreTerms = getCoreTerms;
window.termSystemClauses = termSystemClauses;
window.termEmptyClauses = termEmptyClauses;
window.termBuildBase = termBuildBase;
window.termAttachSystem = termAttachSystem;
window.termDetachSystem = termDetachSystem;
window.assembleQuoteClauses = assembleQuoteClauses;

// =============================================================================
// PROPOSAL CLAUSE LIBRARY — ADMIN (Phase 2, r201). Owner-governed editor for the
// master clause library, core terms, and job-type templates that feed the per-quote
// Proposal Terms builder. Writes overrides into DB.settings.proposalDefaults.{library,
// coreTerms,templates} (the getClauseLibrary/getCoreTerms/getTermTemplates getters read
// these, falling back to the code seed). Gated by the quote.terms_admin permission.
// Edits affect NEW/future quotes only — saved quotes keep their own snapshotted
// proposalClauses, so nothing already sent ever changes. Legacy proposalDefaults keys
// (assumptions/exclusions/showAssumptions/showExclusions) are preserved untouched.
// =============================================================================
var TADMIN = { library:[], core:[], templates:{}, jobType:null, tab:'library' };

function termsAdminAllowed(){ return (typeof hasPermission!=='function') || hasPermission('quote.terms_admin'); }
function taQ(s){ return "'" + String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'") + "'"; }

function loadTermsAdmin(){
  var card = document.getElementById('terms-admin-card');
  if (!card) return;
  if (!termsAdminAllowed()){ card.style.display='none'; return; }
  card.style.display='';
  // Deep-clone the CURRENT effective values (owner override if present, else code seed),
  // so the admin edits a full working copy and Save writes it back whole.
  TADMIN.library   = JSON.parse(JSON.stringify((typeof getClauseLibrary==='function') ? getClauseLibrary() : []));
  TADMIN.core      = JSON.parse(JSON.stringify((typeof getCoreTerms==='function') ? getCoreTerms() : []));
  TADMIN.templates = JSON.parse(JSON.stringify((typeof getTermTemplates==='function') ? getTermTemplates() : {}));
  (window.TERM_JOB_TYPES||[]).forEach(function(t){ if(!TADMIN.templates[t]) TADMIN.templates[t]={assumptions:[],exclusions:[],terms:[]}; });
  TADMIN.jobType = (window.TERM_JOB_TYPES && TERM_JOB_TYPES[0]) || Object.keys(TADMIN.templates)[0] || 'New Construction';
  TADMIN.tab = 'library';
  renderTermsAdmin();
}

function taSysOptions(sel){
  var systems = ['General'].concat(window.TERM_SYSTEMS || []);
  return systems.map(function(s){ return '<option value="'+escHtml(s)+'"'+(s===sel?' selected':'')+'>'+escHtml(s)+'</option>'; }).join('');
}
function taCardOptions(sel){
  var cards=[['assumptions','Assumption'],['exclusions','Exclusion'],['terms','Term']];
  return cards.map(function(c){ return '<option value="'+c[0]+'"'+(c[0]===sel?' selected':'')+'>'+c[1]+'</option>'; }).join('');
}

function renderTermsAdmin(){
  var host = document.getElementById('terms-admin-body'); if (!host) return;
  var tabs=[['library','Clause Library'],['core','Core Terms'],['templates','Job-Type Templates']];
  var bar='<div class="ta-tabs">'+tabs.map(function(t){
    var n = t[0]==='library' ? TADMIN.library.length : (t[0]==='core' ? TADMIN.core.length : Object.keys(TADMIN.templates).length);
    return '<button type="button" class="ta-tab'+(TADMIN.tab===t[0]?' active':'')+'" onclick="taSwitch('+taQ(t[0])+')">'+t[1]+' <span class="ta-ct">'+n+'</span></button>';
  }).join('')+'</div>';
  var body = TADMIN.tab==='library' ? taRenderLibrary() : (TADMIN.tab==='core' ? taRenderCore() : taRenderTemplates());
  host.innerHTML = bar + body;
}

function taRenderLibrary(){
  var rows = TADMIN.library.map(function(cl,i){
    return '<div class="ta-row">'+
      '<div class="ta-row-top">'+
        '<select title="System" onchange="taSet('+taQ('library')+','+i+','+taQ('sys')+',this.value)">'+taSysOptions(cl.sys)+'</select>'+
        '<select title="Card" onchange="taSet('+taQ('library')+','+i+','+taQ('card')+',this.value)">'+taCardOptions(cl.card)+'</select>'+
        '<input type="text" value="'+escHtml(cl.cat||'')+'" placeholder="Category (optional)" oninput="taSet('+taQ('library')+','+i+','+taQ('cat')+',this.value)">'+
        '<button type="button" class="ta-del" title="Remove clause" onclick="taDel('+taQ('library')+','+i+')">✕</button>'+
      '</div>'+
      '<textarea rows="2" oninput="taSet('+taQ('library')+','+i+','+taQ('text')+',this.value)">'+escHtml(cl.text||'')+'</textarea>'+
    '</div>';
  }).join('');
  return '<div class="ta-hint">These are the master clauses the per-quote builder pulls from. Each is tagged to a <b>System</b> and a <b>card</b> (Assumption / Exclusion / Term). Ticking a system on a quote pulls in that system’s clauses automatically; <b>General</b> clauses are add-only (available in the quote’s “+ Add clause” picker but never auto-pulled).</div>'+
    (rows||'<div class="ta-empty">No clauses yet.</div>')+
    '<button type="button" class="ta-add" onclick="taAdd('+taQ('library')+')">+ Add clause</button>';
}

function taRenderCore(){
  var rows = TADMIN.core.map(function(c,i){
    return '<div class="ta-row">'+
      '<div class="ta-row-top">'+
        '<span class="ta-locknote">🔒 Always on &amp; locked on every quote</span>'+
        '<button type="button" class="ta-up" title="Move up" onclick="taMove('+taQ('core')+','+i+',-1)">↑</button>'+
        '<button type="button" class="ta-up" title="Move down" onclick="taMove('+taQ('core')+','+i+',1)">↓</button>'+
        '<button type="button" class="ta-del" title="Remove" onclick="taDel('+taQ('core')+','+i+')">✕</button>'+
      '</div>'+
      '<textarea rows="2" oninput="taSet('+taQ('core')+','+i+','+taQ('text')+',this.value)">'+escHtml(c.text||'')+'</textarea>'+
    '</div>';
  }).join('');
  return '<div class="ta-hint">Core terms are <b>always applied and locked</b> on every quote’s Terms &amp; Conditions — the estimator can’t remove them. Order here is the order they print.</div>'+
    (rows||'<div class="ta-empty">No core terms.</div>')+
    '<button type="button" class="ta-add" onclick="taAdd('+taQ('core')+')">+ Add core term</button>';
}

function taRenderTemplates(){
  (window.TERM_JOB_TYPES||[]).forEach(function(t){ if(!TADMIN.templates[t]) TADMIN.templates[t]={assumptions:[],exclusions:[],terms:[]}; });
  var types = Object.keys(TADMIN.templates);
  if (!TADMIN.jobType || !TADMIN.templates[TADMIN.jobType]) TADMIN.jobType = types[0];
  var jt = TADMIN.jobType, tpl = TADMIN.templates[jt] || {assumptions:[],exclusions:[],terms:[]};
  var typeBar='<div class="ta-types">'+types.map(function(t){
    return '<button type="button" class="ta-type'+(t===jt?' active':'')+'" onclick="taPickType('+taQ(t)+')">'+escHtml(t)+'</button>';
  }).join('')+'</div>';
  function sec(card,label){
    var arr = tpl[card] || [];
    var rows = arr.map(function(txt,i){
      return '<div class="ta-row"><div class="ta-row-top"><span class="ta-cardlbl">'+label+'</span>'+
        '<button type="button" class="ta-del" title="Remove" onclick="taTplDel('+taQ(card)+','+i+')">✕</button></div>'+
        '<textarea rows="2" oninput="taTplSet('+taQ(card)+','+i+',this.value)">'+escHtml(txt)+'</textarea></div>';
    }).join('');
    return '<div class="ta-tplsec"><div class="ta-tplttl">'+label+'</div>'+(rows||'<div class="ta-empty">None.</div>')+
      '<button type="button" class="ta-add" onclick="taTplAdd('+taQ(card)+')">+ Add</button></div>';
  }
  return '<div class="ta-hint">Each job type seeds a new quote’s <b>base</b> Assumptions, Exclusions and Terms before any systems are ticked. Editing here changes what NEW quotes of that type start with.</div>'+
    typeBar + sec('assumptions','Assumptions') + sec('exclusions','Exclusions') + sec('terms','Terms');
}

// ---- working-model ops (text edits update the model WITHOUT re-render to keep focus;
//      structural ops re-render from the model) ----
function taSwitch(tab){ TADMIN.tab=tab; renderTermsAdmin(); }
function taSet(section,i,field,val){ if(TADMIN[section] && TADMIN[section][i]) TADMIN[section][i][field]=val; }
function taAdd(section){
  if (section==='library') TADMIN.library.push({ id:'cl-'+Date.now().toString(36)+Math.floor(Math.random()*1000).toString(36), sys:'General', cat:'', card:'assumptions', text:'' });
  else if (section==='core') TADMIN.core.push({ text:'' });
  renderTermsAdmin();
  var host=document.getElementById('terms-admin-body'); if(host){ var tas=host.querySelectorAll('.ta-row textarea'); if(tas.length) tas[tas.length-1].focus(); }
}
function taDel(section,i){ if(TADMIN[section]) TADMIN[section].splice(i,1); renderTermsAdmin(); }
function taMove(section,i,dir){ var a=TADMIN[section]; if(!a) return; var j=i+dir; if(j<0||j>=a.length) return; var t=a[i]; a[i]=a[j]; a[j]=t; renderTermsAdmin(); }
function taPickType(t){ TADMIN.jobType=t; renderTermsAdmin(); }
function taTplSet(card,i,val){ var tpl=TADMIN.templates[TADMIN.jobType]; if(tpl && tpl[card]) tpl[card][i]=val; }
function taTplAdd(card){ var tpl=TADMIN.templates[TADMIN.jobType]; if(!tpl) return; if(!tpl[card]) tpl[card]=[]; tpl[card].push(''); renderTermsAdmin(); }
function taTplDel(card,i){ var tpl=TADMIN.templates[TADMIN.jobType]; if(tpl && tpl[card]) tpl[card].splice(i,1); renderTermsAdmin(); }

function saveTermsAdmin(btn){
  if (!termsAdminAllowed()){ if(typeof showToast==='function') showToast('Only users with the clause-library permission can save this','error'); return; }
  var lib = TADMIN.library.filter(function(c){ return (c.text||'').trim(); }).map(function(c){
    return { id:c.id||('cl-'+Math.random().toString(36).slice(2,9)), sys:c.sys||'General', cat:(c.cat||'').trim(), card:c.card||'assumptions', text:(c.text||'').trim() };
  });
  var core = TADMIN.core.filter(function(c){ return (c.text||'').trim(); }).map(function(c){ return { text:(c.text||'').trim() }; });
  var tpls = {};
  Object.keys(TADMIN.templates).forEach(function(t){
    var s = TADMIN.templates[t] || {};
    tpls[t] = {
      assumptions:(s.assumptions||[]).map(function(x){return (x||'').trim();}).filter(Boolean),
      exclusions :(s.exclusions ||[]).map(function(x){return (x||'').trim();}).filter(Boolean),
      terms      :(s.terms      ||[]).map(function(x){return (x||'').trim();}).filter(Boolean)
    };
  });
  // (r202) Persist as ONE JSON string so the field-level settings merge replaces it wholesale and
  // edits & removals propagate (nested arrays were deep-merged and could never shrink). Also clear any
  // legacy r201 object-form keys locally so they can't shadow the string.
  DB.settings.proposalTermsJSON = JSON.stringify({ library:lib, coreTerms:core, templates:tpls });
  var _pd = DB.settings.proposalDefaults; if (_pd){ delete _pd.library; delete _pd.coreTerms; delete _pd.templates; }
  saveDB();
  // (r203) EXPLICIT settings push — saveDB alone does not reliably push settings to the cloud in time
  // (every other settings save in the app pairs saveDB with this). Without it the edit/remove silently
  // stayed local and was wiped by the next pull.
  if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  if (typeof showToast==='function') showToast('Proposal clause library saved ✓','success');
  var note=document.getElementById('terms-admin-saved'); if(note){ note.style.display='inline'; setTimeout(function(){ note.style.display='none'; }, 2500); }
}

async function resetTermsAdmin(){
  var go = (await showConfirm('Reset the clause library, core terms, and job-type templates back to the built-in defaults? Any custom edits you saved will be removed.', { title:'Reset terms', okLabel:'Reset', danger:true }));   // r369: in-app dialog
  if (!go) return;
  // (r202) An empty string reverts to the code seed and propagates through the merge (a key deletion
  // cannot — the merge only adds/updates keys present in the delta).
  DB.settings.proposalTermsJSON = '';
  var _pd = DB.settings.proposalDefaults; if (_pd){ delete _pd.library; delete _pd.coreTerms; delete _pd.templates; }
  saveDB();
  if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();   // (r203) explicit push
  loadTermsAdmin();
  if (typeof showToast==='function') showToast('Reverted to built-in defaults ✓','success');
}

window.loadTermsAdmin=loadTermsAdmin; window.renderTermsAdmin=renderTermsAdmin;
window.taSwitch=taSwitch; window.taSet=taSet; window.taAdd=taAdd; window.taDel=taDel; window.taMove=taMove;
window.taPickType=taPickType; window.taTplSet=taTplSet; window.taTplAdd=taTplAdd; window.taTplDel=taTplDel;
window.saveTermsAdmin=saveTermsAdmin; window.resetTermsAdmin=resetTermsAdmin;

function loadProposalDefaultsUI() {
  var pd = getProposalDefaults();

  // Toggles
  var ta = document.getElementById('toggle-assumptions');
  var te = document.getElementById('toggle-exclusions');
  if (ta) ta.checked = pd.showAssumptions !== false;
  if (te) te.checked = pd.showExclusions  !== false;
  updateClauseLabel('assumptions', pd.showAssumptions !== false);
  updateClauseLabel('exclusions',  pd.showExclusions  !== false);

  // r30: free-form rich editors (replaced the per-line clause lists). clauseToHtml converts any
  // legacy array into a starter bullet list so nothing is lost on first load.
  var aEl = document.getElementById('assumptions-rich');
  var eEl = document.getElementById('exclusions-rich');
  if (aEl) aEl.value = clauseToHtml(pd.assumptions, DEFAULT_ASSUMPTIONS);
  if (eEl) eEl.value = clauseToHtml(pd.exclusions,  DEFAULT_EXCLUSIONS);
}

function renderClauseList(type, items) {
  var list = document.getElementById(type + '-list');
  if (!list) return;
  list.innerHTML = '';
  items.forEach(function(text, i) {
    var li = document.createElement('li');
    li.className = 'clause-item';
    li.innerHTML =
      '<span style="font-size:16px;color:#90a4ae;cursor:grab;flex-shrink:0;padding-top:4px">⋮⋮</span>' +
      '<textarea data-clause-type="' + type + '" data-clause-idx="' + i + '" rows="2">' + escHtml(text) + '</textarea>' +
      '<button class="clause-del-btn" onclick="deleteClause(\'' + type + '\',' + i + ')" title="Remove">✕</button>';
    list.appendChild(li);
  });
}

function addClause(type) {
  var pd = getProposalDefaults();
  var arr = type === 'assumptions' ? (pd.assumptions || []) : (pd.exclusions || []);
  arr.push('');
  if (type === 'assumptions') pd.assumptions = arr; else pd.exclusions = arr;
  DB.settings.proposalDefaults = pd;
  renderClauseList(type, arr);
  // Focus the new textarea
  var list = document.getElementById(type + '-list');
  if (list) {
    var textareas = list.querySelectorAll('textarea');
    if (textareas.length) textareas[textareas.length - 1].focus();
  }
}

function deleteClause(type, idx) {
  var pd = getProposalDefaults();
  var arr = type === 'assumptions' ? (pd.assumptions || []) : (pd.exclusions || []);
  arr.splice(idx, 1);
  if (type === 'assumptions') pd.assumptions = arr; else pd.exclusions = arr;
  DB.settings.proposalDefaults = pd;
  renderClauseList(type, arr);
}

function toggleClause(type) {
  var cb = document.getElementById('toggle-' + type);
  if (!cb) return;
  var on = cb.checked;
  updateClauseLabel(type, on);
}

function updateClauseLabel(type, on) {
  var lbl = document.getElementById('toggle-' + type + '-label');
  if (lbl) { lbl.textContent = on ? 'YES' : 'NO'; lbl.className = 'toggle-value-label' + (on ? ' on' : ''); }
}

function readClauseListFromDOM(type) {
  var list = document.getElementById(type + '-list');
  if (!list) return [];
  var items = [];
  list.querySelectorAll('textarea').forEach(function(ta) {
    var val = ta.value.trim();
    if (val) items.push(val);
  });
  return items;
}

function saveProposalDefaults() {
  var ta = document.getElementById('toggle-assumptions');
  var te = document.getElementById('toggle-exclusions');
  var aEl = document.getElementById('assumptions-rich');
  var eEl = document.getElementById('exclusions-rich');
  var cur = getProposalDefaults();
  var pd = {
    showAssumptions: ta ? ta.checked : true,
    showExclusions:  te ? te.checked : true,
    // r30: store the rich HTML. Fall back to the normalized current value if an editor is missing,
    // so we never blank a list we simply failed to read.
    assumptions:     aEl ? aEl.value : clauseToHtml(cur.assumptions, DEFAULT_ASSUMPTIONS),
    exclusions:      eEl ? eEl.value : clauseToHtml(cur.exclusions,  DEFAULT_EXCLUSIONS)
  };
  DB.settings.proposalDefaults = pd;
  saveDB();
  var note = document.getElementById('clauses-saved-note');
  if (note) { note.style.display='inline'; setTimeout(function(){ note.style.display='none'; }, 2500); }
}

// =============================================
// TERMS BY JOB TYPE
// =============================================

function loadJtAddendumsUI() {
  var addendums = getJtAddendums();
  var container = document.getElementById('jt-addendum-list');
  if (!container) return;
  container.innerHTML = JT_ADDENDUM_TYPES.map(function(jt) {
    var val = addendums[jt.key] || '';
    return '<div class="jt-addendum-item">' +
      '<div class="jt-addendum-title">' + jt.icon + ' ' + escHtml(jt.key) +
        '<span style="font-size:10px;font-weight:400;color:#90a4ae;margin-left:4px">— ' + escHtml(jt.hint) + '</span>' +
      '</div>' +
      '<textarea id="jt-addendum-' + jt.key.replace(/[^a-z]/gi,'') + '" placeholder="Leave blank to use base T&amp;C only. Add job-type-specific clauses here — they will append after the base terms on the proposal..." rows="3">' +
        escHtml(val) +
      '</textarea>' +
    '</div>';
  }).join('');
}

function saveJtAddendums() {
  var addendums = {};
  JT_ADDENDUM_TYPES.forEach(function(jt) {
    var id = 'jt-addendum-' + jt.key.replace(/[^a-z]/gi,'');
    var el = document.getElementById(id);
    if (el && el.value.trim()) addendums[jt.key] = el.value.trim();
  });
  DB.settings.jtAddendums = addendums;
  saveDB();
  var note = document.getElementById('jt-saved-note');
  if (note) { note.style.display='inline'; setTimeout(function(){ note.style.display='none'; }, 2500); }
}

// =============================================
// PROPOSAL DEFAULTS — END

// =============================================
// CUSTOMER & CONTACT AUTOCOMPLETE
// =============================================

function onCustomerInput(val) {
  var dropdown = document.getElementById('customer-dropdown');
  if (!dropdown) return;
  var sl = (val||'').trim().toLowerCase();
  var matches = sl
    ? (DB.customers||[]).filter(function(c){ return (c.name||'').toLowerCase().includes(sl); }).slice(0,10)
    : (DB.customers||[]).slice().sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); }).slice(0,15);

  var html = matches.map(function(c){
    return '<div class="autocomplete-item" style="position:relative;padding-right:78px" onmousedown="selectCustomer(\''+c.id+'\')">'+
      '<span class="autocomplete-item-main">'+escHtml(c.name||'')+'</span>'+
      '<span class="autocomplete-item-sub">'+(c.phone||'')+(c.email?' · '+c.email:'')+'</span>'+
      '<button type="button" title="Edit this customer’s info (name, contact, email, address)" onmousedown="event.preventDefault();event.stopPropagation();editCustomerFromQuote(\''+c.id+'\')" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);font-size:11px;font-weight:700;padding:4px 10px;border:1px solid #90caf9;background:#fff;color:#1565c0;border-radius:12px;cursor:pointer">✏️ Edit</button>'+
    '</div>';
  }).join('');

  // Exact match exists — no need for "create" option
  var exactMatch = DB.customers.find(function(c){ return (c.name||'').toLowerCase()===sl; });
  if (!exactMatch) {
    html += '<div class="autocomplete-item" data-name="'+escHtml(val)+'" onmousedown="createCustomerFromQuoteEl(this)" style="border-top:1px solid #e0e0e0;color:#1565c0">'+   // r644: name via data attribute (an apostrophe broke the old call)
      '<span class="autocomplete-item-main">✚ Create new customer: <strong>'+escHtml(val)+'</strong></span>'+
      '<span class="autocomplete-item-sub">Opens the New Customer window — saved to your customer list</span>'+
    '</div>';
  }

  dropdown.innerHTML = html;
  dropdown.style.display = 'block';
}

function selectCustomer(id) {
  var cust = DB.customers.find(function(c){ return c.id===id; });
  if (!cust) return;
  // r735: a quote may only point at a customer the cloud has (quotes.customer_id is a real link in the database)
  if (cust._synced !== true && typeof cust._sh !== 'string') {
    // r736: put the box back to the customer the quote is really on
    (function(){ var _idEl = document.getElementById('qq-customer-id'), _nmEl = document.getElementById('qq-cn');
      var _cur = (_idEl && _idEl.value) ? (DB.customers || []).find(function(x){ return x && x.id === _idEl.value; }) : null;
      if (_nmEl) _nmEl.value = _cur ? (_cur.name || '') : ''; })();
    if (typeof showToast === 'function') showToast('"' + (cust.name || 'This customer') + '" isn\'t saved to the cloud yet, so a quote can\'t use it. Open the customer and save it again, or wait for it to finish saving.', 'error', 10000);
    return;
  }
  var cnEl=document.getElementById('qq-cn');       if(cnEl) cnEl.value=cust.name||'';
  var cidEl=document.getElementById('qq-customer-id'); if(cidEl) cidEl.value=cust.id||'';
  var phEl=document.getElementById('qq-ph');       if(phEl&&cust.phone&&!phEl.value) phEl.value=cust.phone;
  var emEl=document.getElementById('qq-em');       if(emEl&&cust.email&&!emEl.value) emEl.value=cust.email;
  // r339: job site filled only while empty or auto-filled — switching customers updates an auto-filled site,
  // a typed site is never overwritten.
  if (typeof _qqSiteFill==='function') _qqSiteFill({ street: cust.street||cust.address||'', city: cust.city||'', state: cust.state||'', zip: cust.zip||'' });
  // r341: a saved site belongs to one customer — drop a link to another customer's site, then list this customer's sites
  (function(){ var h=document.getElementById('qq-site-id'); var st=(h&&h.value&&typeof siteById==='function')?siteById(h.value):null; if (h && h.value && (!st || st.customerId!==cust.id)) h.value=''; })();
  if (typeof qqSitesRefresh==='function') qqSitesRefresh();
  var ptEl=document.getElementById('qq-pt');       if(ptEl&&cust.defaultTerms) ptEl.value=cust.defaultTerms;
  // r72: cascade the customer's default tax rate onto the quote on the PRIMARY customer-pick path
  // (the autocomplete dropdown → selectCustomer). Tax-exempt wins (→ 0); else the customer's rate if
  // set; else leave the company-default seed. The qq-tx field stays editable per quote.
  var txEl=document.getElementById('qq-tx');
  if(txEl){ if(cust.taxExempt) txEl.value='0'; else if(cust.defaultTaxRate!=null) txEl.value=cust.defaultTaxRate; }
  closeCustomerDropdown();
  // r412 (rule 67): picking the customer on a NEW quote (no number yet) puts it on that customer's company letterhead,
  // the same rule as a quote started from the customer's profile or a lead. A saved quote keeps its letterhead.
  (function(){
    var _num = ((document.getElementById('qq-num')||{}).value||'').trim(), _qid = ((document.getElementById('qq-id')||{}).value||'').trim();
    var _bs = document.getElementById('qq-brand');
    if (!_num && !_qid && cust.ownerCo && _bs && _bs.value !== cust.ownerCo && Array.prototype.some.call(_bs.options, function(o){ return o.value === cust.ownerCo; }) && typeof _applyBrandPickerGate === 'function') {
      _applyBrandPickerGate(cust.ownerCo);
      var _lr = document.getElementById('qq-lr'); if (_lr && typeof companyLaborRate === 'function') _lr.value = companyLaborRate(cust.ownerCo, 'Standard');
    }
  })();
  // Fire office alert if scoped to quotes
  var isOffice = typeof _currentUser!=='undefined'&&_currentUser&&['owner','manager','back_office','estimator'].includes(_currentUser.role);
  var quoteAlert = (cust.moduleAlerts && cust.moduleAlerts.quote) || '';
  if (isOffice && quoteAlert) {
    if (typeof _showHotNotesQueue === 'function') {
      _showHotNotesQueue([{ title:'📋 Quote Alert — '+escHtml(cust.name), body:quoteAlert, icon:'📋' }]);
    }
  }
  // Clear old contact selection
  var ctEl=document.getElementById('qq-contact-name');
  var ctIdEl=document.getElementById('qq-contact-id');
  if(ctIdEl) ctIdEl.value='';
  // Find contacts linked to this customer
  var contacts = DB.contacts.filter(function(c){
    return c.customerId===cust.id ||
      (!c.customerId && (c.company||'').toLowerCase()===(cust.name||'').toLowerCase());
  });
  // Pre-select default contact if one is flagged
  var defaultContact = cust.defaultContactId
    ? contacts.find(function(c){ return c.id===cust.defaultContactId; })
    : null;
  if (defaultContact) {
    selectContact(defaultContact.id);
  } else if (contacts.length===1) {
    selectContact(contacts[0].id);
  } else if (contacts.length>1 && ctEl) {
    ctEl.placeholder='Select contact...';
    ctEl.value='';
    showContactsForCustomer(contacts);
  } else if (ctEl) {
    ctEl.placeholder='No contacts on file';
    ctEl.value='';
  }
}

// r644 (Joe 12/22): "Create new customer" on a quote opens the SAME New Customer window as the Customers page (street /
// city / state / zip, account number, primary contact, Company, Bill To, terms, tax) — the old quick panel had one address
// box and saved only a name/phone/email/address. The new customer belongs to the quote's company (rule 67) and is picked
// on the quote when it's saved.
function createCustomerFromQuote(name) {
  closeCustomerDropdown();
  if (typeof hasPermission==='function' && !hasPermission('cust.edit')) { showToast('You do not have permission to add customers','error'); return; }
  if (typeof newCustomer !== 'function') return;
  newCustomer();
  window._newCustReturnToQuote = true;     // newCustomer() clears it; set after
  var nameEl = document.getElementById('m-cname');
  if (nameEl) { nameEl.value = String(name||'').trim(); try { nameEl.focus(); } catch(e){} }
  try {
    var co = (typeof coFromBrand === 'function') ? coFromBrand((typeof _qqBrand === 'function') ? _qqBrand() : null) : null;
    if (co && typeof coMountPicker === 'function' && document.getElementById('m-cco')) coMountPicker('m-cco-wrap', 'm-cco', co);
  } catch(e){}
}
function createCustomerFromQuoteEl(el) { createCustomerFromQuote(el ? (el.getAttribute('data-name') || '') : ''); }
function saveNewCustomerFromQuote() { createCustomerFromQuote(((document.getElementById('qq-cn')||{}).value)||''); }   // r644: old panel gone
function cancelNewCustomerFromQuote() {}   // r644: kept — clearQQ still calls it

function closeCustomerDropdown() {
  var d=document.getElementById('customer-dropdown'); if(d) d.style.display='none';
}

function onContactFocus() {
  var custId   = (document.getElementById('qq-customer-id')||{}).value||'';
  var custName = (document.getElementById('qq-cn')||{}).value||'';
  if (!custId && !custName) return; // no customer selected yet
  var cust = custId ? (DB.customers||[]).find(function(c){ return c.id===custId; }) : null;
  var contacts = DB.contacts.filter(function(c){
    return c.customerId===custId ||
      (!c.customerId && (c.company||'').toLowerCase()===(custName||'').toLowerCase());
  });
  if (!contacts.length) return; // no contacts on file — let them type
  showContactsForCustomer(contacts);
  // Select all text so they can type to filter immediately if they want
  var el = document.getElementById('qq-contact-name');
  if (el) el.select();
}

function onContactInput(val) {
  var dropdown=document.getElementById('contact-dropdown');
  if (!dropdown) return;
  if (!val||val.length<1) { dropdown.style.display='none'; return; }

  var sl = val.toLowerCase();
  // Get currently selected customer ID
  var custId = (document.getElementById('qq-customer-id')||{}).value||'';
  var custName = (document.getElementById('qq-cn')||{}).value||'';

  // Filter contacts — if customer selected, show only their contacts
  // If no customer yet, search all contacts
  var pool = DB.contacts.filter(function(c){
    if (custId) return c.customerId===custId ||
      (!c.customerId && (c.company||'').toLowerCase()===(custName||'').toLowerCase());
    return true;
  });

  var matches = pool.filter(function(c){
    return (c.name||'').toLowerCase().includes(sl);
  }).slice(0,8);

  var html = matches.map(function(c){
    return '<div class="autocomplete-item" onmousedown="selectContact(\''+c.id+'\')">' +
      '<span class="autocomplete-item-main">'+escHtml(c.name||'')+'</span>' +
      '<span class="autocomplete-item-sub">'+(c.title||c.role||'')+(c.phone?' · '+c.phone:'')+'</span>' +
    '</div>';
  }).join('');

  // Add "Create new contact" if no exact match
  var exactMatch = pool.find(function(c){ return (c.name||'').toLowerCase()===sl; });
  if (!exactMatch && val.trim().length > 1) {
    html += '<div class="autocomplete-item" onmousedown="createContactFromQuote(\''+escHtml(val)+'\')" style="border-top:1px solid #e0e0e0;color:#1565c0">'+
      '<span class="autocomplete-item-main">✚ Create new contact: <strong>'+escHtml(val)+'</strong></span>'+
      '<span class="autocomplete-item-sub">'+(custName?'Will be linked to '+escHtml(custName):'Add customer first to link')+'</span>'+
    '</div>';
  }

  if (!html) { dropdown.style.display='none'; return; }
  dropdown.innerHTML = html;
  dropdown.style.display='block';
}

function showContactsForCustomer(contacts) {
  var dropdown=document.getElementById('contact-dropdown');
  if (!dropdown) return;
  var custName = (document.getElementById('qq-cn')||{}).value||'';
  var custId = (document.getElementById('qq-customer-id')||{}).value||'';
  var cust = custId ? (DB.customers||[]).find(function(c){ return c.id===custId; }) : null;
  dropdown.innerHTML=
    contacts.map(function(c){
      var isDefault = cust && cust.defaultContactId === c.id;
      var phones = [c.phone, c.phone2].filter(Boolean).join(' / ');
      return '<div style="display:flex;align-items:center;gap:0">' +
        '<div class="autocomplete-item" onmousedown="selectContact(\''+c.id+'\')" style="flex:1;border-radius:6px 0 0 6px">' +
          '<span class="autocomplete-item-main">'+escHtml(c.name||'')+(isDefault?' <span style="font-size:10px;color:#1565c0;font-weight:700">DEFAULT</span>':'')+'</span>' +
          '<span class="autocomplete-item-sub">'+(c.title||c.role||'')+(phones?' · '+phones:'')+(c.email?' · '+c.email:'')+'</span>' +
        '</div>' +
        '<div onmousedown="editContactFromQQ(\''+c.id+'\')" title="Edit this contact" ' +
          'style="padding:0 10px;cursor:pointer;color:#1565c0;font-size:15px;border-left:1px solid #e0e7ef;height:100%;display:flex;align-items:center;background:#f8fafc;border-radius:0 6px 6px 0;min-height:44px">✏️</div>' +
      '</div>';
    }).join('')+
    '<div class="autocomplete-item" onmousedown="createContactFromQuote(\'\')" style="border-top:1px solid #e0e0e0;color:#1565c0">'+
      '<span class="autocomplete-item-main">✚ Add new contact for '+escHtml(custName)+'</span>'+
      '<span class="autocomplete-item-sub">Fill in name, title, phone and email</span>'+
    '</div>';
  dropdown.style.display='block';
}

function editContactFromQQ(contactId) {
  closeContactDropdown();
  // Store which contact we're editing so we can re-select after save
  window._qqEditingContactId = contactId;
  if (typeof editContact === 'function') editContact(contactId);
}

function selectContact(id) {
  var contact=DB.contacts.find(function(c){ return c.id===id; });
  if (!contact) return;
  var ctEl=document.getElementById('qq-contact-name');   if(ctEl)   ctEl.value=contact.name||'';
  var ctIdEl=document.getElementById('qq-contact-id');   if(ctIdEl) ctIdEl.value=contact.id||'';
  var tiEl=document.getElementById('qq-contact-title');  if(tiEl)   tiEl.value=contact.title||contact.role||'';
  // Contact phone/email always take priority over customer-level values
  var phEl=document.getElementById('qq-ph');  if(phEl&&contact.phone) phEl.value=contact.phone;
  var emEl=document.getElementById('qq-em');  if(emEl&&contact.email) emEl.value=contact.email;
  // Job site (r339): the contact's own address if set, else the customer's — but ONLY while the job site is
  // empty or was auto-filled. Before r339 this always overwrote it, so a typed job site "reverted" to the
  // customer's address as soon as a contact was picked (Joe 2026-12-03).
  if (typeof _qqSiteFill==='function') {
    if (contact.street || contact.city) {
      _qqSiteFill({ street: contact.street||'', city: contact.city||'', state: contact.state||'', zip: contact.zip||'' });
    } else {
      var custId = (document.getElementById('qq-customer-id')||{}).value;
      var cust = custId ? (DB.customers||[]).find(function(c){ return c.id===custId; }) : null;
      if (cust) _qqSiteFill({ street: cust.street||cust.address||'', city: cust.city||'', state: cust.state||'', zip: cust.zip||'' });
    }
  }
  closeContactDropdown();
}

function createContactFromQuote(name) {
  closeContactDropdown();
  // Use the SAME full contact modal as everywhere else (dual phone, type/pref, address) —
  // not the old single-phone inline panel. Pre-fill name + link to the quote's customer,
  // and flag so saveContact links the new contact back into the quote.
  if (typeof newContact !== 'function') return;
  newContact();
  window._qqAddingContact = true;
  var custId   = (document.getElementById('qq-customer-id')||{}).value||'';
  var custName = (document.getElementById('qq-cn')||{}).value||'';
  var qTitle   = (document.getElementById('qq-contact-title')||{}).value||'';
  setTimeout(function(){
    var nm = document.getElementById('m-ctname'); if (nm) nm.value = (name||'').trim();
    var custSel = document.getElementById('m-ct-custid'); if (custSel && custId) custSel.value = custId;
    var co = document.getElementById('m-ctco'); if (co && custName) co.value = custName;
    var tit = document.getElementById('m-ctrole'); if (tit && qTitle) tit.value = qTitle;
    if (typeof populateDynamicSelects === 'function') populateDynamicSelects();
    if (nm) nm.focus();
  }, 120);
}

// (Removed) saveNewContactFromQuote / cancelNewContactFromQuote — the legacy single-phone
// quick-add panel they drove is gone. Adding a contact from a quote now goes through
// createContactFromQuote() -> newContact() (the full dual-phone contact modal).

function closeContactDropdown() {
  var d=document.getElementById('contact-dropdown'); if(d) d.style.display='none';
}

// =============================================
// END AUTOCOMPLETE
// =============================================
// =============================================
var _cqqEnabled = false;

function toggleCQQ() {
  var cb    = document.getElementById('cqq-enabled');
  var body  = document.getElementById('cqq-body');
  var label = document.getElementById('cqq-toggle-label');
  if (!cb||!body) return;
  _cqqEnabled = cb.checked;
  body.classList.toggle('expanded', _cqqEnabled);
  if (label) { label.textContent=_cqqEnabled?'YES':'NO'; label.className='toggle-value-label'+(_cqqEnabled?' on':''); }
  if (_cqqEnabled) cqqCalc();
}

function cqqCalc() {
  var count   = parseInt((document.getElementById('cqq-count')||{}).value)||4;
  var type    = (document.getElementById('cqq-type')||{}).value||'standard';
  var cableRun= parseInt((document.getElementById('cqq-cable')||{}).value)||150;
  var nvrYes  = (document.getElementById('cqq-nvr')||{}).value!=='no';
  var laborHr = parseFloat((document.getElementById('cqq-labor')||{}).value)||2;

  // Camera specs by type
  var specs = {
    standard: { name:'IP Camera Outdoor Bullet 4MP', mc:115, icon:'📷' },
    verkada:  { name:'Verkada CD62 Outdoor Camera',  mc:429, icon:'📸' },
    ptz:      { name:'PTZ Camera',                   mc:385, icon:'🎥' }
  };
  var cam = specs[type]||specs.standard;

  // NVR sizing
  var nvrName='', nvrMc=0;
  if (nvrYes) {
    if (count<=8)  { nvrName='NVR 8-Channel 4K';  nvrMc=280; }
    else if (count<=16) { nvrName='NVR 16-Channel 4K'; nvrMc=420; }
    else           { nvrName='NVR 32-Channel 4K'; nvrMc=680; }
  }

  // HDD sizing
  var hddCount = Math.max(1, Math.ceil(count/8));
  var totalCable = count * cableRun;
  var totalLabor = count * laborHr;
  var cableMc = type==='verkada' ? 0.10 : 0.35; // CAT6 vs RG59

  // Build preview rows
  var rows = [
    { desc: cam.name,                 qty: count,      unit:'ea',   mc: cam.mc },
    { desc: type==='verkada'?'Verkada CMD Bridge':'Camera Mounting Bracket', qty: type==='verkada'?1:count, unit:'ea', mc: type==='verkada'?299:18 },
  ];
  if (type==='verkada') rows.push({ desc:'Verkada License - 1yr (per camera)', qty:count, unit:'ea', mc:149 });
  if (nvrYes) {
    rows.push({ desc: nvrName, qty:1, unit:'ea', mc:nvrMc });
    rows.push({ desc:'2TB Surveillance HDD', qty:hddCount, unit:'ea', mc:75 });
  }
  rows.push({ desc: type==='verkada'?'CAT6 Cable (per 1000ft)':'Camera Cable RG59+Power', qty:totalCable, unit:'ft', mc:cableMc });
  rows.push({ desc:'General Labor', qty:totalLabor, unit:'hr', mc:0 });

  var totalMat = rows.reduce(function(s,r){ return s + r.mc*r.qty; },0);
  var preview  = document.getElementById('cqq-preview-rows');
  if (!preview) return;
  preview.innerHTML = rows.map(function(r){
    return '<div class="cqq-preview-row"><span>'+escHtml(r.desc)+'</span><span>×'+r.qty+' '+r.unit+(r.mc>0?' — $'+(r.mc*r.qty).toFixed(0):'')+'</span></div>';
  }).join('') +
  '<div class="cqq-preview-row" style="margin-top:4px;padding-top:4px;border-top:1.5px solid #90caf9"><span>Total Material Cost</span><span style="font-weight:700;color:#1565c0">$'+totalMat.toFixed(0)+'</span></div>';

  // Store for append
  window._cqqRows = rows;
}

function cqqAppend() {
  if (!window._cqqRows||!window._cqqRows.length) { cqqCalc(); }
  var rows = window._cqqRows||[];
  rows.forEach(function(r){
    addRow(newLI(r.desc, r.mc>0?'Security':'Labor', r.qty, r.unit, r.mc, r.mc===0?1:0));
  });
  renderLI(); calcTotals();
  // Turn off CQQ toggle after append
  var cb=document.getElementById('cqq-enabled'); if(cb) cb.checked=false; toggleCQQ();
  // Flash confirm
  var flash=document.getElementById('tlib-appended-flash');
  if(flash){flash.style.display='inline';setTimeout(function(){flash.style.display='none';},2000);}
  goPage('qq');
}

// =============================================
// SERVICE CONTRACT OFFER
// =============================================
var _svcTier = null; // 'basic' | 'standard' | 'premium'

var SVC_TIERS = [
  { id:'basic',    label:'Basic',    pct:0.05, color:'#546e7a',
    includes:['Annual system inspection','Phone support (business hours)','Health check report'] },
  { id:'standard', label:'Standard', pct:0.07, color:'#1565c0',
    includes:['Annual inspection + 1 service visit','Remote monitoring support','Priority scheduling','Health check report'] },
  { id:'premium',  label:'Premium',  pct:0.10, color:'#4a148c',
    includes:['2 site visits per year','24/7 priority response','Parts coverage (cameras/hardware)','Annual system upgrade review'] }
];

function toggleServiceContract() {
  var cb    = document.getElementById('svc-enabled');
  var body  = document.getElementById('svc-body');
  var label = document.getElementById('svc-toggle-label');
  if (!cb||!body) return;
  var on = cb.checked;
  body.classList.toggle('expanded', on);
  if (label) { label.textContent=on?'YES':'NO'; label.className='toggle-value-label'+(on?' on':''); }
  if (on) renderSvcTiers();
  else _svcTier=null;
}

function renderSvcTiers() {
  var grid    = document.getElementById('svc-tier-grid');
  var rateEl  = document.getElementById('svc-rate');
  var totalEl = document.getElementById('ps-total');
  if (!grid) return;
  var rate    = parseFloat((rateEl||{}).value||7)/100;
  var total   = parseFloat(((totalEl||{}).textContent||'0').replace(/[^0-9.]/g,''))||0;

  grid.innerHTML = SVC_TIERS.map(function(tier){
    var annualPrice = total * (tier.pct * (rate / 0.07)); // scale by rate vs default 7%
    var isSelected  = _svcTier===tier.id;
    return '<div class="svc-card'+(isSelected?' selected':'')+'" onclick="selectSvcTier(\''+tier.id+'\')">'+
      '<div class="svc-card-tier">'+tier.label+'</div>'+
      '<div class="svc-card-price" style="color:'+tier.color+'">$'+Math.round(annualPrice)+'/yr</div>'+
      '<div class="svc-card-desc">'+tier.includes.map(function(i){ return '· '+i; }).join('<br>')+'</div>'+
    '</div>';
  }).join('');
  updateSvcInfo();
}

function selectSvcTier(id) {
  _svcTier = id;
  renderSvcTiers();
}

function updateSvcInfo() {
  var info = document.getElementById('svc-selected-info');
  if (!info) return;
  if (!_svcTier) { info.textContent=''; return; }
  var tier   = SVC_TIERS.find(function(t){ return t.id===_svcTier; });
  var termEl = document.getElementById('svc-term');
  var rateEl = document.getElementById('svc-rate');
  var total  = parseFloat(((document.getElementById('ps-total')||{}).textContent||'0').replace(/[^0-9.]/g,''))||0;
  var rate   = parseFloat((rateEl||{}).value||7)/100;
  var years  = parseInt((termEl||{}).value||1);
  var annualPrice = total * (tier.pct*(rate/0.07));
  info.textContent = tier.label+' plan selected — $'+Math.round(annualPrice)+'/yr × '+years+' year'+(years>1?'s':'');
}

function getSvcContractData() {
  if (!_svcTier) return null;
  var tier   = SVC_TIERS.find(function(t){ return t.id===_svcTier; });
  var termEl = document.getElementById('svc-term');
  var rateEl = document.getElementById('svc-rate');
  var total  = parseFloat(((document.getElementById('ps-total')||{}).textContent||'0').replace(/[^0-9.]/g,''))||0;
  var rate   = parseFloat((rateEl||{}).value||7)/100;
  var years  = parseInt((termEl||{}).value||1);
  return {
    tier:      tier.id,
    label:     tier.label,
    annualPct: rate,
    annual:    Math.round(total*(tier.pct*(rate/0.07))),
    term:      years,
    includes:  tier.includes
  };
}

// r682: FOREMAN CLOSEOUT removed (its answers were never saved to the server). Job profit = Reports → Job Profit
// (js/jobprofit.js, server function job_profit_report), worked out from hours, parts, expenses, per diem and invoices.

// ---- SETTINGS ----
function loadSettings() {
  const s = DB.settings || {};
  // r676: what the form was filled from — a save keeps any newer server value in a box the person did not change
  try { window.__settingsFormBase = JSON.parse(JSON.stringify(s)); } catch(e){ window.__settingsFormBase = null; }
  function sv(id,v){const el=document.getElementById(id);if(el)el.value=v||'';}
  sv('s-appurl', s.appUrl||'');   // r316
  try { if (typeof qaLoadSettingsUI === 'function') qaLoadSettingsUI(); } catch(_){}   // r464 quote approval card
  sv('s-cname',s.cname);sv('s-cabbr',s.cabbr);sv('s-cphone',s.cphone);sv('s-cemail',s.cemail);sv('s-billing-email',s.billingEmail);sv('s-dispatch-email',s.dispatchEmail);sv('s-caddr',s.caddr);sv('s-clic',s.clic);sv('s-cweb',s.cweb);sv('s-ctag',s.ctag);
  sv('s-lr',s.laborRate||100);sv('s-mk',s.targetMargin||35);sv('s-tx',s.taxRate||0);sv('s-vd',s.validDays||30);sv('s-pt',s.payTerms);sv('s-tc',s.tc);
  var sNoM=document.getElementById('s-nomargin'); if(sNoM) sNoM.checked = !!s.defaultNoMargin; // No Margin (price at cost) company default
  // Managed Services — automatic billing controls (settings tab)
  var mAB=document.getElementById('set-ms-autobill'); if(mAB) mAB.checked = !!s.msAutobillOn;
  var mSB=document.getElementById('set-ms-sandbox');  if(mSB) mSB.checked = (s.msSendSandbox !== false);   // default ON
  var mST=document.getElementById('set-ms-sandboxto');if(mST) mST.value   = s.msSandboxTo || s.notifSandboxTo || '';   // r360
  sv('s-followup-days', s.followupDays||7);
  sv('s-quote-phone', (typeof _quotePhoneMode === 'function') ? _quotePhoneMode() : (s.quotePhoneMode || 'office_else_company'));   // r719
  sv('s-perdiem-markup', s.perDiemMarkup!==undefined ? s.perDiemMarkup : 15);
  sv('s-parts-markup', s.partsMarkupPct!==undefined ? s.partsMarkupPct : 0); // Wave 1c: WO-invoice parts markup default
  // r314: billable labor rounding
  (function(){ var lr=(typeof _laborRoundingCfg==='function')?_laborRoundingCfg():{on:false,inc:30,dir:'up',min:0};
    var on=document.getElementById('s-lr-on'); if(on) on.checked=!!lr.on;
    sv('s-lr-min', String(lr.min)); sv('s-lr-inc', String(lr.inc)); sv('s-lr-dir', lr.dir);
    if (typeof _lrSettingsExample==='function') _lrSettingsExample(); })();
  // r489: one Fiscal Year Starts box per registered company (Joe 12/13: TCSS Nov 1, DCC Jan 1)
  (function(){ var box=document.getElementById('s-fiscal-cos'); if(!box) return;
    var reg=(typeof coRegistry==='function')?(coRegistry()||[]):[]; var by=s.fiscalYearStartByCo||{};
    var mon=['January','February','March','April','May','June','July','August','September','October','November','December'];
    var list=reg.length?reg.map(function(c){ return {code:c.code, name:(typeof coShortName==='function')?coShortName(c.code):(c.short_name||c.name||c.code)}; }):[{code:'_default',name:''}];
    box.innerHTML=list.map(function(c){ var v=parseInt(by[c.code]||s.fiscalYearStartMonth)||1;
      return '<div style="display:flex;align-items:center;gap:8px">'+(c.name?'<span style="min-width:60px;font-size:12px;font-weight:700">'+escHtml(c.name)+'</span>':'')+
        '<select id="s-fiscal-co-'+escHtml(c.code)+'" data-co="'+escHtml(c.code)+'" style="flex:1">'+mon.map(function(m,i){ return '<option value="'+(i+1)+'"'+(i+1===v?' selected':'')+'>'+m+'</option>'; }).join('')+'</select></div>';
    }).join('');
  })();
  sv('s-uname',s.uname);sv('s-utitle',s.utitle);sv('s-uphone',s.uphone);sv('s-uemail',s.uemail);
  // Geofence settings
  sv('s-office-addr', s.officeAddr||'');
  sv('s-clockin-reminder', s.clockInReminderTime||'');
  // GPS step 1: Location check Off / Flag / Block + default distance (older key geofenceEnforce true = Block)
  var _gc = (typeof geoCfg==='function') ? geoCfg() : { mode:(s.geofenceEnforce?'block':'flag'), radiusFt:500 };
  sv('s-geo-mode', _gc.mode);
  var _gr = document.getElementById('s-geo-radius'); if (_gr) _gr.value = (s.geoRadiusFt ? s.geoRadiusFt : '');
  sv('s-geo-noloc', s.geoNoLocation==='refuse' ? 'refuse' : 'allow');   // GPS step 3
  sv('s-clock-start', s.clockStartDefault==='site' ? 'site' : 'base');   // GPS step 4
  var _gw = document.getElementById('s-geo-weak'); if (_gw) _gw.value = (s.geoWeakM ? s.geoWeakM : '');
  var gfCb = document.getElementById('s-geofence-enforce'); if (gfCb) gfCb.checked = _gc.mode==='block';
  if (typeof geoModeNote==='function') geoModeNote();
  // ClickSend SMS settings
  sv('s-csfrom', s.csFrom||'');   // r360: no hard-coded tenant
  // r360: Email sending card
  sv('s-mg-domain', s.mgDomain||''); sv('s-mg-from', s.mgFrom||''); sv('s-mg-qfrom', s.mgQuoteFrom||''); sv('s-mg-nfrom', s.notifFrom||'');   // r431
  // r497: the key boxes show only whether a key is stored (company_secret_status) — the key itself never comes to this device
  _renderSendKeyBoxes();
  if (typeof refreshSendKeyStatus==='function') refreshSendKeyStatus().then(_renderSendKeyBoxes);
  // Proposal email templates (subject/body) + PO reply-to. Email itself sends via Mailgun — no key.
  sv('s-pfname', s.proposalFileName || '');   // r483: show the saved pattern as saved (blank = the built-in default)
  sv('s-sgsubject',  (typeof proposalSubjectTpl==='function') ? (proposalSubjectTpl(s.sgSubject)===proposalSubjectTpl('') ? '' : s.sgSubject) : (s.sgSubject||''));   // r403: blank = the built-in default (no hardwired company)
  sv('s-sgbody',     (typeof proposalIntroTpl==='function') ? (proposalIntroTpl(s.sgBody)===proposalIntroTpl('') ? '' : s.sgBody) : (s.sgBody||''));   // r404: blank = the email's built-in opening sentence
  sv('s-po-replyto', s.poReplyTo||'');
  sv('s-po-approval-threshold', (s.poApprovalThreshold!=null?s.poApprovalThreshold:0));   // (r138)
  sv('s-inv-late-days', (parseInt(s.invoiceDueOnReceiptDays,10)>0 ? parseInt(s.invoiceDueOnReceiptDays,10) : 30));   // r618: read by the server's daily overdue check
  sv('s-job-avgrate', (s.jobCostAvgRate!=null && s.jobCostAvgRate!=='' && Number(s.jobCostAvgRate)>0) ? Number(s.jobCostAvgRate) : '');   // r683: blank = use Team pay rates
  sv('s-job-burden', (s.jobCostBurdenPct!=null && s.jobCostBurdenPct!=='' && !isNaN(Number(s.jobCostBurdenPct))) ? Number(s.jobCostBurdenPct) : '');   // r682: blank = not set
  const cb=document.getElementById('company-badge'); if(cb) cb.textContent=(s.cname||'').substring(0,12); try{ if(typeof coHeaderApply==='function') coHeaderApply(); }catch(e){}   // r454
  // (r186) DCC brand profile (pass-through)
  var _d = s.dccBrand || {};
  sv('s-dcc-cname',_d.cname);sv('s-dcc-cabbr',_d.cabbr);sv('s-dcc-cphone',_d.cphone);sv('s-dcc-cemail',_d.cemail);sv('s-dcc-cweb',_d.cweb);sv('s-dcc-caddr',_d.caddr);sv('s-dcc-clic',_d.clic);sv('s-dcc-ctag',_d.ctag);sv('s-dcc-qfrom',_d.qfrom||'');   /* r462 */
  sv('s-dcc-default-emails',(_d.defaultForEmails||[]).join(', '));
  var _dp=document.getElementById('s-dcc-logo-preview');
  if(_dp){ if(_d.logoDataUrl){ _dp.src=_d.logoDataUrl; _dp.style.display=''; } else { _dp.src=''; _dp.style.display='none'; } }
  loadMarginFloors();
  applyLogoEverywhere(s.logoDataUrl || null);
  // r95: old proposal-defaults / terms-by-job-type editors removed (Proposal Terms builder owns terms now).
}

// Push full DB.settings to Supabase for persistence across devices/reloads
// r484: this whole-settings write overwrote every setting with THIS device's copy — measured 2026-12-13 06:47:14Z: an
// older browser (Edge) wiped the proposal file name saved from another browser one minute earlier. With the field-level
// merge on (the default), every caller now sends only the keys this device changed (merge_company_settings).
function _pushSettingsToSupabase() {
  if (typeof _writesBlocked === 'function' && _writesBlocked()) return;
  if (typeof _settingsMerge === 'function' && _settingsMerge() && typeof _settingsMergePush === 'function' && typeof _sb !== 'undefined' && _sb) {
    try {
      var _mp = _settingsMergePush();
      if (_mp && typeof _mp.then === 'function') _mp.then(function(r){ if (r && r.error) { console.warn('[Settings] merge push error:', r.error.message);
        // r676: the server refuses a save that would overwrite many settings at once (an out-of-date copy) — say so
        if (/settings_push_too_big/.test(r.error.message || '') && typeof showToast === 'function') showToast('Settings NOT saved — this device\'s copy of the settings is out of date. Reload ProBid, then make the change again.', 'error', 10000);
        // r678: the server checks the permission matrix setting by setting
        else if (/settings_not_allowed/.test(r.error.message || '') && typeof showToast === 'function') showToast('Settings NOT saved — ' + String(r.error.message).replace(/^.*settings_not_allowed:\s*/, '') + '. Ask an owner.', 'error', 10000); } });
    } catch(e){ console.warn('[Settings] merge push error:', e && e.message); }
    return;
  }
  if (typeof _sb !== 'undefined' && _sb && DB.settings) {
    // Include woSettings so custom statuses/types survive across devices and reloads
    var settingsPayload = Object.assign({}, DB.settings);
    if (typeof DB.woSettings !== 'undefined' && DB.woSettings) {
      settingsPayload._woSettings = DB.woSettings;
    }
    // Bundle Managed-Services settings too, so both settings writers carry the same complete
    // blob and don't clobber each other (RED #6).
    if (typeof DB.msSettings !== 'undefined' && DB.msSettings) {
      settingsPayload._msSettings = DB.msSettings;
    }
    _sb.from('company_settings').upsert({
      id: 1,
      settings_json: settingsPayload,
      company_name: DB.settings.cname || '',   // r360: no hard-coded tenant
    }).then(function(r){
      if (r && r.error) console.warn('[Settings] Supabase push error:', r.error.message);
    });
  }
}

// r314: live example under Settings → Billable Labor Rounding, so the owner sees what a setting does.
function _lrSettingsExample(){
  var el=document.getElementById('s-lr-example'); if(!el || typeof _billableLaborHours!=='function') return;
  function v(id){ var e=document.getElementById(id); return e?e.value:''; }
  var cfg={ on: !!(document.getElementById('s-lr-on')||{}).checked, min:parseInt(v('s-lr-min'),10)||0, inc:parseInt(v('s-lr-inc'),10)||30, dir:(v('s-lr-dir')==='nearest'?'nearest':'up') };
  if(!cfg.on){ el.textContent='Off — invoices bill the exact time worked (e.g. 43 min → 0.72 hr).'; return; }
  el.textContent='Examples: '+[20,43,61,75,95].map(function(m){ return m+' min → '+_billableLaborHours(m/60,cfg).toFixed(2)+' hr'; }).join(' · ');
}
window._lrSettingsExample=_lrSettingsExample;
document.addEventListener('change', function(e){ var id=e&&e.target&&e.target.id; if(id==='s-lr-on'||id==='s-lr-min'||id==='s-lr-inc'||id==='s-lr-dir') _lrSettingsExample(); });

// r401: the page's 💾 Save Settings = saveAllSettings (js/settingsave.js): this main part + every changed tab, as one save
function saveSettings(){ return (typeof saveAllSettings === 'function') ? saveAllSettings() : _saveMainSettings(); }
function _saveMainSettings() {
  function gv(id){const el=document.getElementById(id);return el?el.value:'';}
  // Capture before-state of the billing-critical flags so a change is audited (money feature).
  var _wasMsAutobill = !!(DB.settings && DB.settings.msAutobillOn);
  var _wasMsSandbox  = !(DB.settings && DB.settings.msSendSandbox === false);
  // Preserve fields not in the settings form (logo, favorites, usage tracking, etc.)
  DB.settings = Object.assign({}, DB.settings, {
    appUrl:(function(){ var u=String(gv('s-appurl')||'').trim(); if(!u){ try{ u=location.origin+location.pathname; }catch(e){ u=''; } } if(u && !/\/$/.test(u) && !/\.html?$/i.test(u)) u+='/'; return u; })(),   // r316: base for email deep links
    cname:gv('s-cname'),cabbr:gv('s-cabbr'),cphone:gv('s-cphone'),cemail:gv('s-cemail'),billingEmail:gv('s-billing-email'),dispatchEmail:gv('s-dispatch-email'),caddr:gv('s-caddr'),clic:gv('s-clic'),cweb:gv('s-cweb'),ctag:gv('s-ctag'),
    laborRate:parseFloat(gv('s-lr'))||100,targetMargin:parseFloat(gv('s-mk'))||35,taxRate:parseFloat(gv('s-tx'))||0,validDays:parseInt(gv('s-vd'))||30,payTerms:gv('s-pt'), /* r95: base T&C editor (s-tc) removed — omit tc so Object.assign preserves the stored DB.settings.tc for legacy quotes */
    defaultNoMargin: !!(document.getElementById('s-nomargin')||{}).checked, // No Margin (price at cost) company default
    followupDays:parseInt(gv('s-followup-days'))||7,
    quotePhoneMode: gv('s-quote-phone') || 'office_else_company',   // r719: Settings → Quoting → Phone on proposals
    perDiemMarkup:parseFloat(gv('s-perdiem-markup'))||0,
    partsMarkupPct:parseFloat(gv('s-parts-markup'))||0, // Wave 1c: WO-invoice parts markup default
    laborRounding:{ on: !!(document.getElementById('s-lr-on')||{}).checked, min: parseInt(gv('s-lr-min'),10)||0,
                    inc: parseInt(gv('s-lr-inc'),10)||30, dir: (gv('s-lr-dir')==='nearest'?'nearest':'up') },   // r314
    poApprovalThreshold:parseFloat(gv('s-po-approval-threshold'))||0, // (r138) PO approval threshold ($); 0 = off
    jobCostAvgRate:(function(){ var v=String(gv('s-job-avgrate')||'').trim(); var n=parseFloat(v); return (v===''||isNaN(n)||n<=0) ? '' : Math.round(n*100)/100; })(), // r683: Job Profit company-wide labor $/h; '' = use Team rates
    jobCostBurdenPct:(function(){ var v=String(gv('s-job-burden')||'').trim(); var n=parseFloat(v); return (v===''||isNaN(n)||n<0) ? '' : Math.round(n*10)/10; })(), // r682: Job Profit labor burden %; '' = not set
    invoiceDueOnReceiptDays:Math.max(1, parseInt(gv('s-inv-late-days'),10)||30), // r618: Due on Receipt invoices are late after this many days (server overdue alert)
    fiscalYearStartByCo:(function(){ var o={}; document.querySelectorAll('#s-fiscal-cos select[data-co]').forEach(function(el){ var c=el.getAttribute('data-co'); if(c&&c!=='_default') o[c]=parseInt(el.value)||1; }); return o; })(),   // r489
    fiscalYearStartMonth:(function(){ var el=document.querySelector('#s-fiscal-cos select[data-co]'); return el ? (parseInt(el.value)||1) : ((DB.settings&&DB.settings.fiscalYearStartMonth)||1); })(),   // first company's (older builds read this)
    uname:gv('s-uname'),utitle:gv('s-utitle'),uphone:gv('s-uphone'),uemail:gv('s-uemail'),
    // Managed Services automatic billing. msAutobillOn is read SERVER-SIDE by the nightly cron, so the
    // _pushSettingsToSupabase below is what makes it take effect. msSendSandbox default is ON.
    msAutobillOn: !!(document.getElementById('set-ms-autobill')||{}).checked,
    msSendSandbox: !!(document.getElementById('set-ms-sandbox')||{}).checked,
    msSandboxTo: gv('set-ms-sandboxto').trim()
  });
  saveDB();
  const cb=document.getElementById('company-badge');if(cb)cb.textContent=(DB.settings.cname||'').substring(0,12); try{ if(typeof coHeaderApply==='function') coHeaderApply(); }catch(e){}   // r454
  _pushSettingsToSupabase();
  // Audit any change to the billing-critical flags (first-class auditability).
  var _nowMsAutobill = !!DB.settings.msAutobillOn, _nowMsSandbox = (DB.settings.msSendSandbox !== false);
  if (typeof auditLog==='function') {
    if (_nowMsAutobill !== _wasMsAutobill) auditLog('ms_autobill_'+(_nowMsAutobill?'enabled':'disabled'),'setting','msAutobillOn',{old:{on:_wasMsAutobill},new:{on:_nowMsAutobill},note:'Nightly auto-billing turned '+(_nowMsAutobill?'ON':'OFF')});
    if (_nowMsSandbox !== _wasMsSandbox) auditLog('ms_sandbox_'+(_nowMsSandbox?'on':'off'),'setting','msSendSandbox',{old:{sandbox:_wasMsSandbox},new:{sandbox:_nowMsSandbox},note:'Email sandbox turned '+(_nowMsSandbox?'ON (office inbox)':'OFF (LIVE to clients)')});
  }
  showToast('Settings saved','success');
}

// (r186) DCC brand profile — logo picker + save. Logo stored as a data URL on DB.settings.dccBrand.
// (r192) Auto-shrink any uploaded logo so an oversized file can NEVER bloat storage/sync/email or crash
// the tab (a 4–6MB logo did exactly that). Downscales to <=820px wide and re-encodes: transparent PNG
// when the image has alpha (so it still works on colored backgrounds like the sidebar), otherwise a
// flattened white JPEG (much smaller). Re-encoding via canvas also yields a correct MIME, so this
// supersedes the r189 magic-byte relabel. Returns a Promise of the optimized data URL; on any failure
// it resolves the original so an upload is never lost.
function _shrinkLogoDataUrl(dataUrl){
  return new Promise(function(resolve){
    try {
      if (!dataUrl || !/^data:/.test(dataUrl)) { resolve(dataUrl); return; }
      var img = new Image();
      img.onerror = function(){ resolve(dataUrl); };
      img.onload = function(){
        try {
          function render(W){
            var H = Math.round((img.naturalHeight||1) * W / (img.naturalWidth||W));
            var c = document.createElement('canvas'); c.width=W; c.height=H;
            var ctx = c.getContext('2d');
            ctx.clearRect(0,0,W,H); ctx.drawImage(img,0,0,W,H);
            var hasAlpha = false;
            try { var px = ctx.getImageData(0,0,W,H).data; for (var i=3;i<px.length;i+=4){ if (px[i] < 250){ hasAlpha=true; break; } } }
            catch(_e){ hasAlpha = true; }   // reading pixels blocked -> assume alpha (safer: keep PNG)
            if (hasAlpha) return c.toDataURL('image/png');
            ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,W,H); ctx.drawImage(img,0,0,W,H);
            return c.toDataURL('image/jpeg', 0.92);
          }
          var W = Math.min(820, img.naturalWidth || 820);
          var out = render(W);
          if (out.length > 400*1024 && W > 560) out = render(560);   // transparent + heavy -> shrink more
          resolve(out || dataUrl);
        } catch(_e){ resolve(dataUrl); }
      };
      img.src = dataUrl;
    } catch(_e){ resolve(dataUrl); }
  });
}
window._shrinkLogoDataUrl = _shrinkLogoDataUrl;

function onDCCLogoPick(input){
  var f=input&&input.files&&input.files[0]; if(!f) return;
  var r=new FileReader();
  r.onload=function(e){
    var url=e.target.result;
    var apply=function(u){ var dp=document.getElementById('s-dcc-logo-preview'); if(dp){ dp.src=u; dp.style.display=''; } };
    // (r192) auto-shrink before preview/save so the stored DCC logo is always lightweight + correctly typed
    if (typeof _shrinkLogoDataUrl==='function') { _shrinkLogoDataUrl(url).then(apply); }
    else { apply(url); }
  };
  r.readAsDataURL(f);
}
function saveDCCBrand(){
  function gv(id){var el=document.getElementById(id);return el?el.value.trim():'';}
  var _qf=gv('s-dcc-qfrom');   // r462: a DCC proposal sending address must be on the verified sending domain
  if(_qf && typeof mailCfg==='function' && !mailCfg().isCompanyAddress(_qf)){ showToast('DCC proposals send from must end in @'+(mailCfg().domain||'your sending domain'),'error',6000); return; }
  var emails=gv('s-dcc-default-emails').split(/[\n,;]+/).map(function(x){return x.trim().toLowerCase();}).filter(Boolean);
  var dp=document.getElementById('s-dcc-logo-preview');
  var existingLogo=(DB.settings&&DB.settings.dccBrand&&DB.settings.dccBrand.logoDataUrl)||null;
  var logo=(dp && dp.src && /^data:/.test(dp.src)) ? dp.src : existingLogo;
  DB.settings=DB.settings||{};
  DB.settings.dccBrand=Object.assign({}, DB.settings.dccBrand, {
    cname:gv('s-dcc-cname'), cabbr:gv('s-dcc-cabbr'), cphone:gv('s-dcc-cphone'), cemail:gv('s-dcc-cemail'), cweb:gv('s-dcc-cweb'),
    caddr:gv('s-dcc-caddr'), clic:gv('s-dcc-clic'), ctag:gv('s-dcc-ctag'), qfrom:gv('s-dcc-qfrom'),   // r462
    logoDataUrl:logo, defaultForEmails:emails
  });
  saveDB();
  if(typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  showToast('DCC brand saved','success');
}
window.onDCCLogoPick=onDCCLogoPick; window.saveDCCBrand=saveDCCBrand;

// (r136) Saves the proposal email TEMPLATES only (subject/body). Email sends via Mailgun; there is
// no email-provider API key to configure in the app. (Renamed from the old saveSendGridSettings.)
function saveEmailTemplates() {
  function gv(id){var el=document.getElementById(id);return el?el.value.trim():'';}
  DB.settings = DB.settings || {};
  DB.settings.proposalFileName = gv('s-pfname');   // r479: proposal PDF name pattern (blank = default)
  DB.settings.sgSubject  = gv('s-sgsubject');   // r403: blank = built-in default 'Your Proposal from {company} — {quote_num}' (was a hardwired TCSS)
  DB.settings.sgBody     = gv('s-sgbody');
  DB.settings.poReplyTo  = gv('s-po-replyto');   // (r137) PO reply-to / contact email
  saveDB();
  if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  loadSettings();
  showToast('Email templates saved','success');
}

// ── ClickSend SMS ────────────────────────────────────────────────────────────
async function sendSMS(toPhone, message, purpose) {
  // r497: through the server (send-sms) — the ClickSend login and key never reach a device.
  if (typeof smsSend !== 'function') return false;
  var r = await smsSend(toPhone, message, purpose || 'sms_dispatch');
  if (!r.ok) console.warn('[SMS] Failed:', r.message);
  return r.ok;
}

// Send SMS to a team member by name
async function sendSMSToTech(techName, message) {
  var member = (DB.team||[]).find(function(m){ return m.name === techName; });
  if (!member || !member.phone) {
    console.warn('[SMS] No phone for', techName);
    return false;
  }
  return sendSMS(member.phone, message);
}

// Send assignment notification SMS
async function sendAssignmentSMS(techName, projectOrWOName, scheduledDate) {
  var _coAsg = (typeof coLabel==='function' ? coLabel() : '');
  var msg = (_coAsg ? _coAsg+': ' : '') + 'You have been assigned to ' + projectOrWOName;
  if (scheduledDate) msg += ' — starting ' + scheduledDate;
  msg += '. Open the ProBid app for details.';
  return sendSMSToTech(techName, msg);
}

// r497: key boxes show stored / not stored only.
function _renderSendKeyBoxes(){
  var st = (typeof _sendKeyStatus !== 'undefined' && _sendKeyStatus) || {};
  var csu = document.getElementById('s-csuser'); if (csu && document.activeElement !== csu && !csu.dataset.touched) csu.value = st.csUser || '';
  var csKeyEl = document.getElementById('s-cskey'); if (csKeyEl) csKeyEl.placeholder = st.csKey ? '••••• (key saved)' : 'API key from ClickSend dashboard';
  var mgKeyEl = document.getElementById('s-mg-key'); if (mgKeyEl && !mgKeyEl.value) mgKeyEl.placeholder = st.mgKey ? '••••• (key saved)' : 'key-xxxxxxxxxxxx';
  if (typeof _renderMailStatus==='function') _renderMailStatus();
  var csBadge = document.getElementById('clicksend-status-badge');
  if (csBadge) {
    if (st.csUser && st.csKey) { csBadge.textContent='✅ Connected'; csBadge.style.background='#e8f5e9'; csBadge.style.color='#2e7d32'; }
    else { csBadge.textContent='⏳ Not configured'; csBadge.style.background='#fff3e0'; csBadge.style.color='#e65100'; }
  }
}
async function _saveSendKey(name, value){
  try {
    var r = await _sb.rpc('set_company_secret', { p_name: name, p_value: value });
    if (r && r.error) { showToast('Key not saved: '+r.error.message,'error',6000); return false; }
    if (typeof refreshSendKeyStatus==='function') { await refreshSendKeyStatus(); _renderSendKeyBoxes(); }
    return true;
  } catch(e){ showToast('Key not saved: '+(e.message||e),'error',6000); return false; }
}
function saveClickSendSettings() {
  function gv(id){var el=document.getElementById(id);return el?el.value.trim():'';}
  DB.settings = DB.settings || {};
  var newKey = gv('s-cskey'), newUser = gv('s-csuser');
  var _st = (typeof _sendKeyStatus !== 'undefined' && _sendKeyStatus) || {};
  if (newKey) { _saveSendKey('csKey', newKey); var _ck=document.getElementById('s-cskey'); if (_ck) _ck.value=''; }   // r497: stored on the server only
  if (newUser !== (_st.csUser || '')) _saveSendKey('csUser', newUser);
  delete DB.settings.csKey; delete DB.settings.csUser;
  DB.settings.csFrom = gv('s-csfrom') || (typeof coLabel==='function' ? coLabel().slice(0,11) : '');   // r360: no hard-coded tenant
  saveDB();
  _pushSettingsToSupabase();
  loadSettings();
  showToast('SMS settings saved','success');
}

// r360: outbound email identity (sending domain, default From, Mailgun key) — the values the send code reads via mailCfg().
function _renderMailStatus(){
  var s = DB.settings || {}, mc = (typeof mailCfg==='function') ? mailCfg() : {};
  var badge = document.getElementById('mail-status-badge'), eff = document.getElementById('mail-effective');
  var _kst = (typeof _sendKeyStatus !== 'undefined' && _sendKeyStatus) || {};
  var ok = !!(_kst.mgKey && mc.domain && mc.from);   // r497
  if (badge){ badge.textContent = ok ? '✅ Ready' : '⏳ Not configured'; badge.style.background = ok ? '#e8f5e9' : '#fff3e0'; badge.style.color = ok ? '#2e7d32' : '#e65100'; }
  if (eff){ eff.innerHTML = 'In use now: domain <b>'+escHtml(mc.domain||'—')+'</b> · from <b>'+escHtml(mc.from||'—')+'</b>' + (_kst.mgKey ? '' : ' · <span style="color:#c62828">no API key saved</span>'); }
}
function saveEmailSendSettings(){
  function gv(id){ var el=document.getElementById(id); return el ? el.value.trim() : ''; }
  DB.settings = DB.settings || {};
  var dom = gv('s-mg-domain').toLowerCase().replace(/^@/,''), from = gv('s-mg-from'), qfrom = gv('s-mg-qfrom'), nfrom = gv('s-mg-nfrom'), key = gv('s-mg-key');
  if (dom && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom)) { showToast('Sending domain looks wrong — e.g. yourcompany.com','error',5000); return; }
  if (from && !(typeof isValidEmail==='function' ? isValidEmail(_mailAddrOf(from)) : /@/.test(from))) { showToast('Default From needs a valid address, e.g. Invoicing <invoicing@'+(dom||'yourcompany.com')+'>','error',6000); return; }
  if (from && dom && _mailDomOf(from) !== dom) { showToast('The From address must be on the sending domain ('+dom+') or Mailgun will refuse it','error',6000); return; }
  if (qfrom && (!/@/.test(qfrom) || (dom && _mailDomOf(qfrom) !== dom))) { showToast('Proposals From must be an address on the sending domain ('+(dom||'yourcompany.com')+')','error',6000); return; }
  if (nfrom && (!/@/.test(nfrom) || (dom && _mailDomOf(nfrom) !== dom))) { showToast('Alert emails From must be an address on the sending domain ('+(dom||'yourcompany.com')+')','error',6000); return; }
  DB.settings.notifFrom = nfrom;   // r431: alert-email sender, separate from the invoice sender
  DB.settings.mgDomain = dom;
  DB.settings.mgQuoteFrom = qfrom;
  DB.settings.mgFrom = from;
  if (key) { _saveSendKey('mgKey', key); var _mk=document.getElementById('s-mg-key'); if (_mk) _mk.value=''; }   // r497: stored on the server only
  delete DB.settings.mgKey;
  saveDB();
  if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  loadSettings();
  showToast('Email settings saved','success');
}

async function testClickSendSMS() {
  var phone = (await showPrompt('Test SMS', 'Enter a phone number to send a test SMS to (10 digits):', {}));   // r369: in-app dialog
  if (!phone) return;
  showToast('Sending test SMS...','info',2000);
  var _coT = (typeof coLabel==='function' ? coLabel() : '');
  var ok = await sendSMS(phone, (_coT ? _coT+': ' : '') + 'SMS notifications are working correctly.', 'sms_test');   // r497
  if (ok) {
    showToast('Test SMS sent successfully!','success',4000);
  } else {
    showToast('SMS failed — check your ClickSend credentials in settings','error',5000);
  }
}

// (r136) SendGrid REMOVED. This app sends ALL email via Mailgun (see emailInvoiceDirect / the
// proposal send in quotes.js and emailPO in purchaseorders.js). The old sendViaSendGrid/
// testSendGridEmail helpers + the sgKey/sgFrom/sgFromName provider settings are deleted — they were
// never configured and only ever caused "the email button is broken" confusion. SMS is ClickSend.
// (sgSubject/sgBody remain as the proposal email subject/body TEMPLATES — not a provider.)

// ---- EXPORT/IMPORT DATA ----
// =============================================
// IMPORT / EXPORT — CATALOG, TEMPLATES, BACKUP
// =============================================

function parseCSV(text) {
  const lines = text.replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n').filter(function(l){ return l.trim(); });
  return lines.map(function(line){
    const cols=[]; let cur=''; let inQ=false;
    for (let i=0;i<line.length;i++) {
      const ch=line[i];
      if (ch==='"') { if(inQ&&line[i+1]==='"'){cur+='"';i++;}else inQ=!inQ; }
      else if (ch===','&&!inQ) { cols.push(cur.trim()); cur=''; }
      else cur+=ch;
    }
    cols.push(cur.trim()); return cols;
  });
}
function toCSVRow(arr) {
  return arr.map(function(v){ const s=(v===null||v===undefined)?'':String(v); return s.includes(',')||s.includes('"')||s.includes('\n')?'"'+s.replace(/"/g,'""')+'"':s; }).join(',');
}
function downloadCSV(filename, rows) {
  const csv=rows.map(toCSVRow).join('\n');
  const blob=new Blob([csv],{type:'text/csv'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=filename; a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
}
function showImportResult(elId, success, message) {
  const el=document.getElementById(elId); if(!el) return;
  el.style.display='block';
  el.style.background=success?'#e8f5e9':'#ffebee';
  el.style.border=success?'1px solid #a5d6a7':'1px solid #ef9a9a';
  el.style.color=success?'#2e7d32':'#c62828';
  el.textContent=message;
  setTimeout(function(){el.style.display='none';},7000);
}

// ---- CATALOG EXPORT ----
function exportCatalogCSV() {
  const rows=[['id','name','category','unit','material_cost','labor_hours']];
  (DB.catalog||[]).forEach(function(i){ rows.push([i.id||'',i.name||'',i.cat||'',i.unit||'ea',i.mc!==undefined?i.mc:0,i.lh!==undefined?i.lh:0]); });
  downloadCSV('tcss-catalog-'+getTodayISO()+'.csv', rows);
}

// ---- CATALOG IMPORT ----
async function handleCatalogImport(input) {
  const file=input.files[0]; if(!file) return;
  const reader=new FileReader();
  reader.onload=async function(e){
    try {
      const parsed=parseCSV(e.target.result);
      if(parsed.length<2){showImportResult('catalog-import-result',false,'File appears empty — need header + at least one row.');return;}
      const hdr=parsed[0].map(function(h){return h.toLowerCase().replace(/[^a-z0-9]/g,'_');});
      const col=function(row,name){const i=hdr.indexOf(name);return i>=0?row[i]||'':''};
      const missing=['name','category','unit'].filter(function(r){return !hdr.includes(r);});
      if(missing.length){showImportResult('catalog-import-result',false,'Missing columns: '+missing.join(', '));input.value='';return;}
      const items=[]; let seq=1; const usedIds=new Set();
      parsed.slice(1).forEach(function(row){
        if(row.every(function(c){return !c.trim();}))return;
        const name=col(row,'name').trim(); if(!name)return;
        let id=col(row,'id').trim();
        if(!id||usedIds.has(id)){id='ci'+(Date.now()+seq);}
        usedIds.add(id);
        items.push({id,name,cat:col(row,'category').trim()||'General',unit:col(row,'unit').trim()||'ea',mc:parseFloat(col(row,'material_cost'))||0,lh:parseFloat(col(row,'labor_hours'))||0});
        seq++;
      });
      if(!items.length){showImportResult('catalog-import-result',false,'No valid items found.');input.value='';return;}
      if(!(await showConfirm('Import '+items.length+' catalog items? This REPLACES your current catalog ('+((DB.catalog||[]).length)+' items). Quotes are not affected.', { title:'Import catalog', okLabel:'Import', danger:true }))){input.value='';return;}   // r369: in-app dialog
      DB.catalog=items; DB.catalogVersion='custom-'+Date.now(); saveDB(); input.value='';
      showImportResult('catalog-import-result',true,'✓ Imported '+items.length+' catalog items successfully.');
    } catch(err){showImportResult('catalog-import-result',false,'Parse error: '+err.message);input.value='';}
  };
  reader.readAsText(file);
}

// ---- TEMPLATES EXPORT ----
function exportTemplatesCSV() {
  const rows=[['template_id','template_name','icon','category','environment','margin','item_desc','item_category','qty','unit','mat_cost','labor_hrs']];
  (DB.templates||[]).forEach(function(t){
    const items=t.items||[];
    if(!items.length){rows.push([t.id||'',t.name||'',t.icon||'📐',t.cat||'Custom',t.env||'office',t.margin||35,'','',1,'ea',0,0]);}
    else items.forEach(function(item){rows.push([t.id||'',t.name||'',t.icon||'📐',t.cat||'Custom',t.env||'office',t.margin||35,item.desc||'',item.cat||'',item.qty||1,item.unit||'ea',item.mc||0,item.lh||0]);});
  });
  downloadCSV('tcss-templates-'+getTodayISO()+'.csv', rows);
}

// ---- TEMPLATES IMPORT ----
async function handleTemplatesImport(input) {
  const file=input.files[0]; if(!file) return;
  const reader=new FileReader();
  reader.onload=async function(e){
    try {
      const parsed=parseCSV(e.target.result);
      if(parsed.length<2){showImportResult('templates-import-result',false,'File appears empty.');return;}
      const hdr=parsed[0].map(function(h){return h.toLowerCase().replace(/[^a-z0-9]/g,'_');});
      const col=function(row,name){const i=hdr.indexOf(name);return i>=0?row[i]||'':''};
      const missing=['template_name','category'].filter(function(r){return !hdr.includes(r);});
      if(missing.length){showImportResult('templates-import-result',false,'Missing columns: '+missing.join(', '));input.value='';return;}
      const tplMap={}; const tplOrder=[]; let autoSeq=1;
      parsed.slice(1).forEach(function(row){
        if(row.every(function(c){return !c.trim();}))return;
        const tName=col(row,'template_name').trim(); if(!tName)return;
        let tId=col(row,'template_id').trim()||('ti'+tName.replace(/\W+/g,'').toLowerCase().substring(0,8)+autoSeq);
        const key=tId||tName;
        if(!tplMap[key]){
          tplMap[key]={id:tId||(Date.now().toString()+autoSeq),name:tName,icon:col(row,'icon').trim()||'📐',cat:col(row,'category').trim()||'Custom',env:col(row,'environment').trim()||'office',margin:parseFloat(col(row,'margin'))||35,items:[]};
          tplOrder.push(key); autoSeq++;
        }
        const itemDesc=col(row,'item_desc').trim();
        if(itemDesc) tplMap[key].items.push({desc:itemDesc,cat:col(row,'item_category').trim()||tplMap[key].cat,qty:parseFloat(col(row,'qty'))||1,unit:col(row,'unit').trim()||'ea',mc:parseFloat(col(row,'mat_cost'))||0,lh:parseFloat(col(row,'labor_hrs'))||0});
      });
      const templates=tplOrder.map(function(k){return tplMap[k];});
      if(!templates.length){showImportResult('templates-import-result',false,'No valid templates found.');input.value='';return;}
      const summary=templates.slice(0,5).map(function(t){return t.name+' ('+t.items.length+' items)';}).join('\n')+(templates.length>5?'\n+ '+(templates.length-5)+' more...':'');
      if(!(await showConfirm('Import '+templates.length+' templates?\n\n'+summary+'\n\nReplaces current templates ('+(DB.templates||[]).length+'). Quotes unaffected. Continue?', { title:'Import templates', okLabel:'Import', danger:true }))){input.value='';return;}   // r369: in-app dialog
      DB.templates=templates; saveDB(); input.value='';
      if(typeof renderTplLibrary==='function') renderTplLibrary();
      if(typeof renderTemplates==='function') renderTemplates();
      const totalItems=templates.reduce(function(s,t){return s+t.items.length;},0);
      showImportResult('templates-import-result',true,'✓ Imported '+templates.length+' templates ('+totalItems+' total line items). Template Library updated.');
    } catch(err){showImportResult('templates-import-result',false,'Parse error: '+err.message);input.value='';}
  };
  reader.readAsText(file);
}

// ---- FULL JSON BACKUP / RESTORE ----
function exportData() {
  const json=JSON.stringify(DB,null,2);
  const blob=new Blob([json],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='tcss-probid-backup-'+getTodayISO()+'.json'; a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
}
async function importData() {
  const input=document.getElementById('import-file'); if(!input) return;
  input.onchange=async function(e){
    const file=e.target.files[0]; if(!file) return;
    if(!(await showConfirm('Restore from backup? This REPLACES all current data — quotes, jobs, customers, catalog, templates, settings. Cannot be undone. Continue?', { title:'Restore from backup', okLabel:'Restore', danger:true }))){input.value='';return;}   // r369: in-app dialog
    const reader=new FileReader();
    reader.onload=function(ev){
      try {
        const data=JSON.parse(ev.target.result);
        DB=Object.assign({quotes:[],customers:[],contacts:[],jobs:[],team:[],catalog:[],templates:[],settings:{},marginFloors:{},inventory:[],checkoutLog:[],tools:[],toolCheckouts:[],quoteSeq:1000,jobSeq:1,invSeq:1,toolSeq:1},data);
        saveDB();
        input.value='';
        if (_sb && _currentUser) {
          showToast('Backup restored — pushing to cloud...','info');
          pushAllToCloud().then(function() {
            localStorage.setItem((typeof _envKey==='function')?_envKey('_skipNextPull'):'_skipNextPull', '1');
            showToast('Pushed to cloud ✓','success');
            location.reload();
          }).catch(function() {
            showToast('Backup restored locally','success'); location.reload();
          });
        } else {
          showToast('Backup restored','success'); location.reload();
        }
      } catch(err){showToast('Error reading backup: '+err.message,'error');input.value='';}
    };
    reader.readAsText(file);
  };
  input.click();
}
async function clearData() {
  if(!(await showConfirm('CLEAR ALL DATA?\n\nPermanently deletes ALL quotes, jobs, customers, contacts, catalog, templates, and settings.\n\nThis CANNOT be undone.', { title:'Clear all data', okLabel:'Clear', danger:true }))) return;   // r369: in-app dialog
  if(!(await showConfirm('Last warning — everything will be gone. Are you absolutely sure?', { title:'Clear all data', okLabel:'Clear', danger:true }))) return;   // r369: in-app dialog
  localStorage.removeItem(DB_KEY); showToast('All data cleared','info'); location.reload();
}

// ---- PROJECT ENVIRONMENT HANDLER ----
// r637 (Joe 12/22): the environment is a label only (proposal / reports). It no longer changes the margin — before, every
// change overwrote the margin box from fixed numbers in the code (Office 35, Warehouse 32 …) and wiped a typed margin.
let _envManualOverride = false;
function onEnvChange() {
  const noteEl = document.getElementById('env-default-note');
  if (noteEl) noteEl.classList.remove('visible');
  calcTotals();
}
// r637: the job type sets the starting margin AND the floor (Settings → margin floors). window._qqMkTyped = someone typed a
// margin (or the quote was loaded) — then nothing overwrites it; a typed margin below the floor gets a message + a Raise button.
function qqFloorPct(jt){
  jt = jt || ((document.getElementById('qq-jt')||{}).value || '');
  var f = (typeof getMarginFloor === 'function') ? parseFloat(getMarginFloor(jt)) : NaN;
  return isNaN(f) ? null : f;
}
// the floor in the margin box's own units (margin %, or markup % in markup mode)
function qqFloorInMode(f){
  if (f == null) return null;
  var mode = (typeof currentPricingMode === 'function') ? currentPricingMode() : 'margin';
  if (mode === 'markup') return f >= 99 ? f : Math.round(f / (100 - f) * 1000) / 10;
  return f;
}
function qqStartMargin(jt){
  var f = qqFloorInMode(qqFloorPct(jt));
  if (f != null) return f;
  var s = (typeof DB !== 'undefined' && DB.settings) || {};
  return (s.targetMargin !== undefined && s.targetMargin !== null && s.targetMargin !== '') ? s.targetMargin : 30;
}
function qqFloorCheck(){
  var mk = document.getElementById('qq-mk'); if (!mk) return;
  var jt = (document.getElementById('qq-jt')||{}).value || '';
  var floor = qqFloorInMode(qqFloorPct(jt));
  var on = (typeof isNoMarginOn === 'function') && isNoMarginOn();
  var v = parseFloat(mk.value);
  var below = !on && floor != null && mk.value !== '' && !isNaN(v) && v < floor;
  var lc = window._qqLaborCheck;   // r638: no materials → the margin floor doesn't apply; labor is checked against standard rates
  if (lc && lc.noMaterials) below = false;
  var laborBelow = !on && !!(lc && lc.below);   // r640: every quote
  var box = document.getElementById('qq-floor-msg');
  if (!box) {
    box = document.createElement('div'); box.id = 'qq-floor-msg';
    box.style.cssText = 'display:none;margin-top:6px;padding:7px 9px;border-radius:7px;background:#fff3e0;border:1px solid #ffb74d;color:#5d4037;font-size:12px;line-height:1.35';
    var anchor = document.getElementById('qq-nomargin-row') || mk;
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
  }
  // r706 (Joe 12/30): approved at the price on screen → no "raise it" note (the green box below says approved, by whom).
  // A price change makes qaApprovedNow false again, so the note comes back with the orange "needs approval again" box.
  if (typeof qaApprovedNow === 'function' && qaApprovedNow()) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var canGoBelow = (typeof hasPermission !== 'function') || hasPermission('quote.bypass');
  var esc = function(x){ return String(x).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  // r641: the company's "Any discount needs approval" switch — say so on the quote as soon as a discount is typed
  var discNote = '';
  try {
    var dAmt = parseFloat((window._qqLastTotals || {}).discountAmt) || 0;
    var dCo = (typeof coFromBrand === 'function') ? coFromBrand((typeof _qqBrand === 'function') ? _qqBrand() : null) : null;
    if (dAmt > 0.005 && typeof qaDiscountRuleOn === 'function' && qaDiscountRuleOn(dCo))
      discNote = '⚠️ This quote has a discount. ' + (canGoBelow ? 'Discounts normally need approval; you can give one.' : 'Any discount needs approval before the quote can be sent.');
  } catch(e){}
  // r644: fixed-price lines can bring the real (achieved) margin under the floor even when the box is at it
  var lt = window._qqLastTotals || {};
  if (!below && !on && !(lc && lc.noMaterials) && floor != null && (lt.fixedNoCost || (lt.hasFixed && typeof lt.achievedMarginPct === 'number' && lt.achievedMarginPct < qqFloorPct(jt) - 0.005))) {
    var fxMsg = lt.fixedNoCost
      ? '⚠️ A 🔒 fixed-price line has no cost. Enter its cost so the real margin shows' + (canGoBelow ? '.' : ' — until then the quote needs approval before it can be sent.')
      : '⚠️ With the fixed-price lines the quote’s margin is ' + (Math.round(lt.achievedMarginPct*10)/10) + '%, under this job type’s ' + qqFloorPct(jt) + '% floor. ' + (canGoBelow ? 'You can go below it.' : 'Below it, the quote needs approval before it can be sent.');
    box.innerHTML = fxMsg + (laborBelow ? '' : (discNote ? '<br>' + discNote : ''));
    if (!laborBelow) { box.style.display = 'block'; return; }
  }
  if (discNote && !laborBelow && !below) { box.innerHTML = discNote; box.style.display = 'block'; return; }
  if (laborBelow) {
    var m2 = function(n){ return '$' + (Math.round(n*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); };
    var stdR = (typeof companyLaborRate === 'function') ? companyLaborRate((typeof _qqBrand==='function') ? _qqBrand() : 'TCSS', 'Standard') : null;
    var lr = parseFloat((document.getElementById('qq-lr')||{}).value);
    var btn = (stdR != null && !isNaN(lr) && lr < stdR) ? ' <button type="button" class="btn btn-sm" style="margin-left:4px;padding:3px 9px;font-size:11px;background:#ef6c00;color:#fff;border:none;border-radius:6px;cursor:pointer" onclick="qqUseStdLaborRate()">Use standard rate ($' + stdR + '/hr)</button>' : '';
    var flr = below ? ('⚠️ This job type (' + esc(jt || 'Job') + ') has a ' + floor + '% floor. <button type="button" class="btn btn-sm" style="margin-left:4px;padding:3px 9px;font-size:11px;background:#ef6c00;color:#fff;border:none;border-radius:6px;cursor:pointer" onclick="qqRaiseToFloor()">Raise to ' + floor + '%</button><br>') : '';
    box.innerHTML = flr + '⚠️ Labor is below the standard rates: it comes to ' + m2(lc.net) + '; at standard rates it is ' + m2(lc.std) + '. ' +
      (canGoBelow ? 'You can go below it.' : 'Below the standard, the quote needs approval before it can be sent.') + btn + (discNote ? '<br>' + discNote : '');
    box.style.display = 'block'; return;
  }
  if (!below) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.innerHTML = '⚠️ This job type (' + esc(jt || 'Job') + ') has a ' + floor + '% floor. ' +
    (canGoBelow ? 'You can go below it.' : 'Below it, the quote needs approval before it can be sent.') +
    ' <button type="button" class="btn btn-sm" style="margin-left:4px;padding:3px 9px;font-size:11px;background:#ef6c00;color:#fff;border:none;border-radius:6px;cursor:pointer" onclick="qqRaiseToFloor()">Raise to ' + floor + '%</button>' + (discNote ? '<br>' + discNote : '');
  box.style.display = 'block';
}
function qqUseStdLaborRate(){   // r638: put the quote's Labor Rate box back to the company Standard rate
  var el = document.getElementById('qq-lr'); if (!el || typeof companyLaborRate !== 'function') return;
  el.value = companyLaborRate((typeof _qqBrand==='function') ? _qqBrand() : 'TCSS', 'Standard');
  if (typeof renderLI === 'function') renderLI();
  calcTotals();
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Labor rate set to the standard rate');
}
function qqRaiseToFloor(){
  var mk = document.getElementById('qq-mk'); var f = qqFloorInMode(qqFloorPct());
  if (!mk || f == null) return;
  mk.value = f; window._qqMkTyped = true;
  if (typeof renderLI === 'function') renderLI();
  calcTotals(); qqFloorCheck();
  if (typeof setQQDirty === 'function') setQQDirty(true, 'Margin raised to the floor');
}
function qqOnJobTypeChange(){
  var mk = document.getElementById('qq-mk');
  var on = (typeof isNoMarginOn === 'function') && isNoMarginOn();
  if (mk && !on && !window._qqMkTyped) { mk.value = qqStartMargin(); if (typeof renderLI === 'function') renderLI(); }
  else qqEnforceFloor('jobtype');   // r644: a typed margin under the NEW job type's floor is raised for people without bypass
  calcTotals(); qqFloorCheck();
}
// r645: Quick Quote opened straight from a link / start-up fills the new quote's margin before the margin floors finish
// downloading, so it started at the 35 fallback (seen live as Chris: 35 instead of his 30 floor). When the floors arrive,
// a still-untouched NEW quote (no id, margin not typed, no lines, No Margin off) moves to the job type's start margin.
function qqRefreshStartMargin(){
  try { if (typeof populateJTDropdown === 'function') populateJTDropdown(); } catch(e){}   // r704: the job type list is the company's, once it arrives
  var mk = document.getElementById('qq-mk'); if (!mk) return false;
  if (window._qqMkTyped) return false;
  if ((typeof _qqCurrentId === 'function') && _qqCurrentId()) return false;
  if ((typeof lineItems !== 'undefined') && lineItems && lineItems.length) return false;
  if ((typeof isNoMarginOn === 'function') && isNoMarginOn()) return false;
  var start = qqStartMargin();
  if (String(mk.value) === String(start)) return false;
  mk.value = start;
  try { if (typeof calcTotals === 'function') calcTotals(); qqFloorCheck(); } catch(e){}
  return true;
}
// r644 (Joe 12/22): without "Bypass Margin Floor" (quote.bypass) the margin box can go up but never below the job type's
// floor — a lower number would only mislead the estimator about his price, since it can't go out without approval anyway.
// Runs when the box is committed (change), never on each keystroke, and never on opening an old quote (that would
// silently change saved prices). The approval gate stays the hard guard.
function qqEnforceFloor(why){
  var mk = document.getElementById('qq-mk'); if (!mk) return false;
  if ((typeof hasPermission !== 'function') || hasPermission('quote.bypass')) return false;
  if ((typeof isNoMarginOn === 'function') && isNoMarginOn()) return false;
  var floor = qqFloorInMode(qqFloorPct());
  var v = parseFloat(mk.value);
  if (floor == null || (!isNaN(v) && v >= floor)) return false;
  mk.value = floor; window._qqMkTyped = true;
  if (typeof showToast === 'function') showToast((why === 'jobtype' ? 'This job type has a ' : 'The margin can’t go below this job type’s ') + floor + '% floor' + (why === 'jobtype' ? ' — margin raised to ' + floor + '%' : ' — set back to ' + floor + '%') + '. For a lump-sum price, tick 🔒 Fixed on the line.', 'info', 6000);
  if (typeof renderLI === 'function') renderLI();
  return true;
}
function onMarginManualChange() {
  _envManualOverride = true;
  window._qqMkTyped = true;   // r637
  const noteEl = document.getElementById('env-default-note');
  if (noteEl) noteEl.classList.remove('visible');
  // Re-render line items so per-line Unit Mat Sell reflects the new rate
  renderLI();
  calcTotals();
  qqFloorCheck();   // r637
}

// ---- UPDATE LINE ITEM ----
function updateLI(id, field, value, rerender) {
  var numId = typeof id === 'string' ? parseInt(id) : id;
  var item = lineItems.find(function(x){ return x._id === numId || x._id === id; });
  if (!item) return;
  if (field==='qty'||field==='mc'||field==='lh'||field==='flatLabor') {
    item[field] = parseFloat(value)||0;
    // r169: hours and flat labor $ are mutually exclusive on a line — a line is priced EITHER by
    // hours×rate OR by a flat labor amount, not both (prevents double-counting). Entering one zeros the
    // other. Applied on commit (blur / re-render), never mid-keystroke, so it can't yank a value you're typing.
    if (rerender) {
      if (field==='lh' && item.lh>0) item.flatLabor = 0;
      else if (field==='flatLabor' && item.flatLabor>0) item.lh = 0;
      renderLI(); // only re-render when explicitly requested (on blur)
    }
  } else if (field==='laborRate') {               // r168: custom $/hr — null when blank, no re-render (keep focus)
    var _r = parseFloat(value); item.laborRate = (isNaN(_r)||_r<=0) ? null : _r;
    if (rerender) renderLI();
  } else if (field==='laborMult') {               // r168: rate dropdown (Std 1 / 1.5 / 2 / Custom = 0)
    var _m = parseFloat(value); item.laborMult = isNaN(_m) ? 1 : _m;
    if (item.laborMult !== 0) item.laborRate = null;   // leaving Custom clears the custom rate
    renderLI();                                        // discrete change → safe to re-render (shows/hides custom $/hr)
  } else if (field==='fixed') {                   // r644: 🔒 Fixed price tick — start the typed price at today's sell
    if (value === true || value === 'true') {
      var _isMk = (typeof currentPricingMode==='function' && currentPricingMode()==='markup') && !(typeof isNoMarginOn==='function' && isNoMarginOn());
      var _rt = (typeof isNoMarginOn==='function' && isNoMarginOn()) ? 0 : (typeof getMarginDecimal==='function' ? getMarginDecimal() : 0);
      var _cur = (typeof qLineMatUnitSell==='function') ? qLineMatUnitSell(Object.assign({}, item, { fixedSell:null }), _rt, _isMk) : 0;
      item.fixedSell = Math.round((_cur || 0) * 100) / 100;
    } else {
      delete item.fixedSell;
    }
    renderLI();
    if (typeof setQQDirty==='function') setQQDirty(true, 'Fixed price changed');
  } else if (field==='fixedSell') {               // r644: the typed unit sell of a fixed-price line
    var _fs = parseFloat(value); item.fixedSell = isNaN(_fs) ? 0 : Math.max(0, _fs);
    if (rerender) renderLI();
  } else if (field==='laborClass') {              // r233: per-line labor class (Standard / Access control)
    item.laborClass = value || 'Standard';
    renderLI();                                        // discrete change → re-render to update the shown line labor
  } else {
    item[field] = value; // text fields: just update data, don't re-render (preserves focus)
  }
  calcTotals();
}


// ---- SEED CATALOG & TEMPLATES ----
const CATALOG_VERSION = 'v8.2'; // bump this whenever seed data changes

function seedCatalogAndTemplates() {
  // Force reseed if catalog is empty OR on a version mismatch (upgrades)
  if (DB.catalog && DB.catalog.length > 0 && DB.catalogVersion === CATALOG_VERSION) return;
  const cats = [
    // ── Structured Wiring ──────────────────────────────────────────
    {id:'c1', name:'CAT6 Cable (per 1000ft)',            cat:'Structured Wiring', unit:'roll', mc:85,   lh:0},
    {id:'c2', name:'CAT6 Jack Keystone',                 cat:'Structured Wiring', unit:'ea',   mc:4.5,  lh:0.15},
    {id:'c3', name:'CAT6 Patch Panel 24-Port',           cat:'Structured Wiring', unit:'ea',   mc:55,   lh:1.0},
    {id:'c4', name:'CAT6 Patch Cable 5ft',               cat:'Structured Wiring', unit:'ea',   mc:5,    lh:0.05},
    {id:'c5', name:'Structured Wiring Panel 14"',        cat:'Structured Wiring', unit:'ea',   mc:55,   lh:1.5},
    {id:'c6', name:'Low Voltage Bracket',                cat:'Structured Wiring', unit:'ea',   mc:2.5,  lh:0.1},
    {id:'c7', name:'Decora Wall Plate (1-port)',         cat:'Structured Wiring', unit:'ea',   mc:1.8,  lh:0.05},
    {id:'c8', name:'Decora Wall Plate (2-port)',         cat:'Structured Wiring', unit:'ea',   mc:2.25, lh:0.05},
    {id:'c9', name:'Decora Wall Plate (3-port)',         cat:'Structured Wiring', unit:'ea',   mc:2.75, lh:0.05},
    {id:'c10',name:'Coax Keystone (F-type)',             cat:'Structured Wiring', unit:'ea',   mc:3.5,  lh:0.1},
    {id:'c11',name:'Voice/Data Outlet — 1V/2D',         cat:'Structured Wiring', unit:'ea',   mc:18,   lh:0.75},
    {id:'c12',name:'Voice/Data Outlet — 1V/2D/1Coax',  cat:'Structured Wiring', unit:'ea',   mc:24,   lh:0.9},
    {id:'c13',name:'Data Outlet — 2 Data',              cat:'Structured Wiring', unit:'ea',   mc:14,   lh:0.6},
    {id:'c14',name:'Data Outlet — 4 Data',              cat:'Structured Wiring', unit:'ea',   mc:22,   lh:0.85},
    {id:'c15',name:'Velcro Cable Tie (50pk)',            cat:'Structured Wiring', unit:'pkg',  mc:8,    lh:0},
    {id:'c16',name:'Cable Staples / J-Hook (100pk)',     cat:'Structured Wiring', unit:'pkg',  mc:12,   lh:0},
    // ── Fiber ──────────────────────────────────────────────────────
    {id:'c17',name:'Fiber — Single Mode OS2 (per 1000ft)',cat:'Fiber',           unit:'roll', mc:145,  lh:0},
    {id:'c18',name:'Fiber — Multimode OM3 (per 1000ft)', cat:'Fiber',            unit:'roll', mc:195,  lh:0},
    {id:'c19',name:'Fiber Patch Cable SM 3ft (LC-LC)',   cat:'Fiber',            unit:'ea',   mc:12,   lh:0.1},
    {id:'c20',name:'Fiber Patch Cable MM 3ft (LC-LC)',   cat:'Fiber',            unit:'ea',   mc:10,   lh:0.1},
    {id:'c21',name:'Fiber Media Converter (SM)',         cat:'Fiber',            unit:'ea',   mc:55,   lh:0.5},
    {id:'c22',name:'Fiber Splice Enclosure',             cat:'Fiber',            unit:'ea',   mc:85,   lh:1.5},
    {id:'c23',name:'Fiber Patch Panel 12-Port',          cat:'Fiber',            unit:'ea',   mc:65,   lh:1.0},
    // ── Networking ─────────────────────────────────────────────────
    {id:'c24',name:'Network Switch 8-Port',              cat:'Networking',       unit:'ea',   mc:65,   lh:0.5},
    {id:'c25',name:'Network Switch 24-Port',             cat:'Networking',       unit:'ea',   mc:180,  lh:1.0},
    {id:'c26',name:'PoE Switch 8-Port',                  cat:'Networking',       unit:'ea',   mc:110,  lh:0.75},
    {id:'c27',name:'PoE+ Switch 16-Port',                cat:'Networking',       unit:'ea',   mc:245,  lh:0.75},
    {id:'c28',name:'PoE+ Managed Switch 24-Port (1U)',   cat:'Networking',       unit:'ea',   mc:485,  lh:1.0},
    {id:'c29',name:'Wireless Access Point',              cat:'Networking',       unit:'ea',   mc:185,  lh:1.5},
    // ── Security / Cameras ─────────────────────────────────────────
    {id:'c30',name:'IP Camera Indoor Dome 4MP',          cat:'Security',         unit:'ea',   mc:95,   lh:1.5},
    {id:'c31',name:'IP Camera Outdoor Bullet 4MP',       cat:'Security',         unit:'ea',   mc:115,  lh:2.0},
    {id:'c32',name:'IP Camera Outdoor Turret 4MP',       cat:'Security',         unit:'ea',   mc:125,  lh:2.0},
    {id:'c33',name:'NVR 8-Channel 4K',                   cat:'Security',         unit:'ea',   mc:280,  lh:2.5},
    {id:'c34',name:'NVR 16-Channel 4K',                  cat:'Security',         unit:'ea',   mc:420,  lh:3.0},
    {id:'c35',name:'2TB Surveillance HDD',               cat:'Security',         unit:'ea',   mc:75,   lh:0.25},
    {id:'c36',name:'Camera Cable RG59+Power',            cat:'Security',         unit:'ft',   mc:0.35, lh:0.01},
    {id:'c37',name:'Camera Mounting Bracket',            cat:'Security',         unit:'ea',   mc:18,   lh:0.25},
    {id:'c38',name:'Verkada CD62 Outdoor Camera',        cat:'Security',         unit:'ea',   mc:429,  lh:2.0},
    {id:'c39',name:'Verkada CD42 Indoor Dome Camera',    cat:'Security',         unit:'ea',   mc:349,  lh:1.5},
    {id:'c40',name:'Verkada CMD Bridge',                 cat:'Security',         unit:'ea',   mc:299,  lh:1.0},
    {id:'c41',name:'Verkada License - 1yr (per camera)', cat:'Security',         unit:'ea',   mc:149,  lh:0},
    // ── Access Control ─────────────────────────────────────────────
    {id:'c42',name:'Access Control Panel 2-Door',        cat:'Access Control',   unit:'ea',   mc:320,  lh:4.0},
    {id:'c43',name:'Card Reader Proximity',              cat:'Access Control',   unit:'ea',   mc:85,   lh:1.5},
    {id:'c44',name:'Magnetic Lock 600lb',                cat:'Access Control',   unit:'ea',   mc:95,   lh:2.0},
    {id:'c45',name:'Electric Strike Fail-Secure',        cat:'Access Control',   unit:'ea',   mc:120,  lh:2.5},
    {id:'c46',name:'Door Sensor Contact',                cat:'Access Control',   unit:'ea',   mc:18,   lh:0.5},
    {id:'c47',name:'REX Motion Sensor',                  cat:'Access Control',   unit:'ea',   mc:35,   lh:0.5},
    {id:'c48',name:'Verkada AC41 Access Controller (2-Door)',cat:'Access Control',unit:'ea',  mc:599,  lh:3.0},
    {id:'c49',name:'Verkada Card Reader',                cat:'Access Control',   unit:'ea',   mc:189,  lh:1.5},
    {id:'c50',name:'Verkada Access License - 1yr (per door)',cat:'Access Control',unit:'ea',  mc:99,   lh:0},
    // ── Infrastructure ─────────────────────────────────────────────
    {id:'c51',name:'Wall-Mount Server Rack 12U',         cat:'Infrastructure',   unit:'ea',   mc:285,  lh:2.0},
    {id:'c52',name:'1U Rackmount Power Strip (PDU)',      cat:'Infrastructure',   unit:'ea',   mc:95,   lh:0.5},
    {id:'c53',name:'1U Cable Management Ring',           cat:'Infrastructure',   unit:'ea',   mc:28,   lh:0.25},
    {id:'c54',name:'UPS Battery Backup 1500VA (1U)',      cat:'Infrastructure',   unit:'ea',   mc:295,  lh:0.75},
    // ── Labor ──────────────────────────────────────────────────────
    {id:'c55',name:'General Labor',                      cat:'Labor',            unit:'hr',   mc:0,    lh:1.0},
    {id:'c56',name:'Service Call (First Hour)',          cat:'Labor',            unit:'ea',   mc:0,    lh:1.0},
    {id:'c57',name:'Programming / Configuration',        cat:'Labor',            unit:'hr',   mc:0,    lh:1.0},
    {id:'c58',name:'Termination Labor (per point)',      cat:'Labor',            unit:'ea',   mc:0,    lh:0.25},
  ];
  DB.catalog = cats;

  DB.templates = [
    // ── Structured Wiring ──────────────────────────────────────────
    { id:'t1', name:'Outlet Config — 1 Voice / 2 Data', icon:'🔌', cat:'Structured Wiring', env:'office', margin:40,
      items:[
        {desc:'Low Voltage Bracket',           cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.5,  lh:0.1},
        {desc:'Decora Wall Plate (3-port)',     cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.75, lh:0.05},
        {desc:'CAT6 Jack Keystone',            cat:'Structured Wiring',qty:2, unit:'ea',   mc:4.5,  lh:0.15},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:1, unit:'roll', mc:85,   lh:0},
        {desc:'General Labor',                 cat:'Labor',            qty:1, unit:'ea',   mc:0,    lh:0.75}
      ]},
    { id:'t2', name:'Outlet Config — 1 Voice / 2 Data / 1 Coax', icon:'🔌', cat:'Structured Wiring', env:'office', margin:40,
      items:[
        {desc:'Low Voltage Bracket',           cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.5,  lh:0.1},
        {desc:'Decora Wall Plate (3-port)',     cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.75, lh:0.05},
        {desc:'CAT6 Jack Keystone',            cat:'Structured Wiring',qty:2, unit:'ea',   mc:4.5,  lh:0.15},
        {desc:'Coax Keystone (F-type)',        cat:'Structured Wiring',qty:1, unit:'ea',   mc:3.5,  lh:0.1},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:1, unit:'roll', mc:85,   lh:0},
        {desc:'General Labor',                 cat:'Labor',            qty:1, unit:'ea',   mc:0,    lh:0.9}
      ]},
    { id:'t3', name:'Outlet Config — 2 Data', icon:'🔌', cat:'Structured Wiring', env:'office', margin:40,
      items:[
        {desc:'Low Voltage Bracket',           cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.5,  lh:0.1},
        {desc:'Decora Wall Plate (2-port)',     cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.25, lh:0.05},
        {desc:'CAT6 Jack Keystone',            cat:'Structured Wiring',qty:2, unit:'ea',   mc:4.5,  lh:0.15},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:1, unit:'roll', mc:85,   lh:0},
        {desc:'General Labor',                 cat:'Labor',            qty:1, unit:'ea',   mc:0,    lh:0.6}
      ]},
    { id:'t4', name:'Outlet Config — 4 Data', icon:'🔌', cat:'Structured Wiring', env:'office', margin:40,
      items:[
        {desc:'Low Voltage Bracket',           cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.5,  lh:0.1},
        {desc:'Decora Wall Plate (3-port)',     cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.75, lh:0.05},
        {desc:'CAT6 Jack Keystone',            cat:'Structured Wiring',qty:4, unit:'ea',   mc:4.5,  lh:0.15},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:2, unit:'roll', mc:85,   lh:0},
        {desc:'General Labor',                 cat:'Labor',            qty:1, unit:'ea',   mc:0,    lh:0.85}
      ]},
    { id:'t5', name:'Cat6 Home Run — Single Drop', icon:'📡', cat:'Structured Wiring', env:'office', margin:40,
      items:[
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:1, unit:'roll', mc:85,   lh:0},
        {desc:'CAT6 Jack Keystone',            cat:'Structured Wiring',qty:1, unit:'ea',   mc:4.5,  lh:0.15},
        {desc:'Low Voltage Bracket',           cat:'Structured Wiring',qty:1, unit:'ea',   mc:2.5,  lh:0.1},
        {desc:'Termination Labor (per point)', cat:'Labor',            qty:2, unit:'ea',   mc:0,    lh:0.25}
      ]},
    { id:'t6', name:'Fiber Run — Single Mode OS2', icon:'💡', cat:'Structured Wiring', env:'office', margin:42,
      items:[
        {desc:'Fiber — Single Mode OS2 (per 1000ft)',cat:'Fiber',     qty:1, unit:'roll', mc:145,  lh:0},
        {desc:'Fiber Splice Enclosure',        cat:'Fiber',            qty:2, unit:'ea',   mc:85,   lh:1.5},
        {desc:'Fiber Patch Cable SM 3ft (LC-LC)',cat:'Fiber',          qty:2, unit:'ea',   mc:12,   lh:0.1},
        {desc:'General Labor',                 cat:'Labor',            qty:4, unit:'hr',   mc:0,    lh:1.0}
      ]},
    { id:'t7', name:'Patch Panel Termination — 24 Port', icon:'🔧', cat:'Structured Wiring', env:'office', margin:40,
      items:[
        {desc:'CAT6 Patch Panel 24-Port',       cat:'Structured Wiring',qty:1, unit:'ea',  mc:55,   lh:1.0},
        {desc:'1U Cable Management Ring',       cat:'Infrastructure',   qty:1, unit:'ea',  mc:28,   lh:0.25},
        {desc:'Termination Labor (per point)',  cat:'Labor',            qty:24,unit:'ea',  mc:0,    lh:0.25}
      ]},
    // ── Security / Cameras ─────────────────────────────────────────
    { id:'t8', name:'Security — 4 Camera System', icon:'📷', cat:'Security', env:'office', margin:38,
      items:[
        {desc:'IP Camera Outdoor Bullet 4MP',  cat:'Security',         qty:4, unit:'ea',   mc:115,  lh:2.0},
        {desc:'NVR 8-Channel 4K',              cat:'Security',         qty:1, unit:'ea',   mc:280,  lh:2.5},
        {desc:'2TB Surveillance HDD',          cat:'Security',         qty:1, unit:'ea',   mc:75,   lh:0.25},
        {desc:'Camera Cable RG59+Power',       cat:'Security',         qty:400,unit:'ft',  mc:0.35, lh:0.01},
        {desc:'Camera Mounting Bracket',       cat:'Security',         qty:4, unit:'ea',   mc:18,   lh:0.25},
        {desc:'General Labor',                 cat:'Labor',            qty:6, unit:'hr',   mc:0,    lh:1.0}
      ]},
    { id:'t9', name:'Security — 8 Camera System', icon:'🎥', cat:'Security', env:'office', margin:38,
      items:[
        {desc:'IP Camera Outdoor Bullet 4MP',  cat:'Security',         qty:6, unit:'ea',   mc:115,  lh:2.0},
        {desc:'IP Camera Indoor Dome 4MP',     cat:'Security',         qty:2, unit:'ea',   mc:95,   lh:1.5},
        {desc:'NVR 16-Channel 4K',             cat:'Security',         qty:1, unit:'ea',   mc:420,  lh:3.0},
        {desc:'2TB Surveillance HDD',          cat:'Security',         qty:2, unit:'ea',   mc:75,   lh:0.25},
        {desc:'PoE Switch 8-Port',             cat:'Security',         qty:1, unit:'ea',   mc:110,  lh:0.75},
        {desc:'Camera Cable RG59+Power',       cat:'Security',         qty:800,unit:'ft',  mc:0.35, lh:0.01},
        {desc:'Camera Mounting Bracket',       cat:'Security',         qty:8, unit:'ea',   mc:18,   lh:0.25},
        {desc:'General Labor',                 cat:'Labor',            qty:10,unit:'hr',   mc:0,    lh:1.0}
      ]},
    { id:'t10',name:'Verkada — 4 Camera System', icon:'📸', cat:'Security', env:'office', margin:40,
      items:[
        {desc:'Verkada CD62 Outdoor Camera',   cat:'Security',         qty:4, unit:'ea',   mc:429,  lh:2.0},
        {desc:'Verkada CMD Bridge',            cat:'Security',         qty:1, unit:'ea',   mc:299,  lh:1.0},
        {desc:'Verkada License - 1yr (per camera)',cat:'Security',     qty:4, unit:'ea',   mc:149,  lh:0},
        {desc:'PoE Switch 8-Port',             cat:'Security',         qty:1, unit:'ea',   mc:110,  lh:0.5},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:1,unit:'roll', mc:85,   lh:0},
        {desc:'Camera Mounting Bracket',       cat:'Security',         qty:4, unit:'ea',   mc:18,   lh:0.25},
        {desc:'General Labor - Config & Commission',cat:'Labor',       qty:4, unit:'hr',   mc:0,    lh:1.0}
      ]},
    { id:'t11',name:'Verkada — 8 Camera + Access (2 Door)', icon:'🏢', cat:'Security', env:'office', margin:42,
      items:[
        {desc:'Verkada CD62 Outdoor Camera',   cat:'Security',         qty:6, unit:'ea',   mc:429,  lh:2.0},
        {desc:'Verkada CD42 Indoor Dome Camera',cat:'Security',        qty:2, unit:'ea',   mc:349,  lh:1.5},
        {desc:'Verkada CMD Bridge',            cat:'Security',         qty:1, unit:'ea',   mc:299,  lh:1.0},
        {desc:'Verkada License - 1yr (per camera)',cat:'Security',     qty:8, unit:'ea',   mc:149,  lh:0},
        {desc:'Verkada AC41 Access Controller (2-Door)',cat:'Access Control',qty:1,unit:'ea',mc:599,lh:3.0},
        {desc:'Verkada Card Reader',           cat:'Access Control',   qty:2, unit:'ea',   mc:189,  lh:1.5},
        {desc:'Verkada Access License - 1yr (per door)',cat:'Access Control',qty:2,unit:'ea',mc:99, lh:0},
        {desc:'Magnetic Lock 600lb',           cat:'Access Control',   qty:2, unit:'ea',   mc:95,   lh:2.0},
        {desc:'PoE+ Switch 16-Port',           cat:'Networking',       qty:1, unit:'ea',   mc:245,  lh:0.75},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:2,unit:'roll', mc:85,   lh:0},
        {desc:'General Labor - Config & Commission',cat:'Labor',       qty:8, unit:'hr',   mc:0,    lh:1.0}
      ]},
    // ── Access Control ─────────────────────────────────────────────
    { id:'t12',name:'Access Control — 2 Door', icon:'🚪', cat:'Access Control', env:'office', margin:40,
      items:[
        {desc:'Access Control Panel 2-Door',   cat:'Access Control',   qty:1, unit:'ea',   mc:320,  lh:4.0},
        {desc:'Card Reader Proximity',         cat:'Access Control',   qty:2, unit:'ea',   mc:85,   lh:1.5},
        {desc:'Magnetic Lock 600lb',           cat:'Access Control',   qty:2, unit:'ea',   mc:95,   lh:2.0},
        {desc:'Door Sensor Contact',           cat:'Access Control',   qty:2, unit:'ea',   mc:18,   lh:0.5},
        {desc:'REX Motion Sensor',             cat:'Access Control',   qty:2, unit:'ea',   mc:35,   lh:0.5},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:1,unit:'roll', mc:85,   lh:0},
        {desc:'General Labor',                 cat:'Labor',            qty:4, unit:'hr',   mc:0,    lh:1.0}
      ]},
    { id:'t13',name:'Access Control — 4 Door', icon:'🚪', cat:'Access Control', env:'office', margin:40,
      items:[
        {desc:'Access Control Panel 2-Door',   cat:'Access Control',   qty:2, unit:'ea',   mc:320,  lh:4.0},
        {desc:'Card Reader Proximity',         cat:'Access Control',   qty:4, unit:'ea',   mc:85,   lh:1.5},
        {desc:'Magnetic Lock 600lb',           cat:'Access Control',   qty:4, unit:'ea',   mc:95,   lh:2.0},
        {desc:'Door Sensor Contact',           cat:'Access Control',   qty:4, unit:'ea',   mc:18,   lh:0.5},
        {desc:'REX Motion Sensor',             cat:'Access Control',   qty:4, unit:'ea',   mc:35,   lh:0.5},
        {desc:'CAT6 Cable (per 1000ft)',        cat:'Structured Wiring',qty:2,unit:'roll', mc:85,   lh:0},
        {desc:'General Labor',                 cat:'Labor',            qty:8, unit:'hr',   mc:0,    lh:1.0}
      ]},
    // ── Infrastructure ─────────────────────────────────────────────
    { id:'t14',name:'IDF Rack Buildout — Full', icon:'🖥️', cat:'Infrastructure', env:'mixed', margin:38,
      items:[
        {desc:'Wall-Mount Server Rack 12U',    cat:'Infrastructure',   qty:1, unit:'ea',   mc:285,  lh:2.0},
        {desc:'CAT6 Patch Panel 24-Port',       cat:'Structured Wiring',qty:2,unit:'ea',   mc:65,   lh:1.0},
        {desc:'1U Rackmount Power Strip (PDU)', cat:'Infrastructure',   qty:1, unit:'ea',   mc:95,   lh:0.5},
        {desc:'1U Cable Management Ring',       cat:'Infrastructure',   qty:2, unit:'ea',   mc:28,   lh:0.25},
        {desc:'PoE+ Managed Switch 24-Port (1U)',cat:'Networking',      qty:1, unit:'ea',   mc:485,  lh:1.0},
        {desc:'UPS Battery Backup 1500VA (1U)', cat:'Infrastructure',   qty:1, unit:'ea',   mc:295,  lh:0.75},
        {desc:'Fiber Patch Panel 12-Port',      cat:'Fiber',            qty:1, unit:'ea',   mc:65,   lh:1.0},
        {desc:'CAT6 Patch Cable 5ft (bundle)', cat:'Structured Wiring',qty:1, unit:'lot',  mc:55,   lh:0.5},
        {desc:'General Labor - Rack Build & Dress',cat:'Labor',        qty:6, unit:'hr',   mc:0,    lh:1.0}
      ]},
    // ── Service ────────────────────────────────────────────────────
    { id:'t15',name:'Service Call — Troubleshoot', icon:'🔧', cat:'Service', env:'office', margin:42,
      items:[
        {desc:'Service Call (First Hour)',     cat:'Labor',            qty:1, unit:'ea',   mc:0,    lh:1.0},
        {desc:'General Labor',                cat:'Labor',            qty:1, unit:'hr',   mc:0,    lh:1.0}
      ]},
    { id:'t16',name:'Service Call — Network Troubleshoot', icon:'🌐', cat:'Service', env:'office', margin:42,
      items:[
        {desc:'Service Call (First Hour)',     cat:'Labor',            qty:1, unit:'ea',   mc:0,    lh:1.0},
        {desc:'Programming / Configuration',  cat:'Labor',            qty:1, unit:'hr',   mc:0,    lh:1.0},
        {desc:'CAT6 Patch Cable 5ft',          cat:'Structured Wiring',qty:2, unit:'ea',   mc:5,    lh:0.05}
      ]}
  ];
  DB.catalogVersion = CATALOG_VERSION;
}

// ---- EVENT DELEGATION ----
document.addEventListener('click', function(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.getAttribute('data-action');
  const id = el.getAttribute('data-id');
  const modal = el.getAttribute('data-modal');

  switch(action) {
    case 'newQuote':   // r718: one path for every "new quote" button — blank editor, asks first if there are unsaved changes
      if (typeof qqStartNewQuote === 'function') qqStartNewQuote(); else { clearQQ(true); goPage('qq'); }
      break;
    case 'saveQQ': saveQQ(); break;
    case 'clearQQ': clearQQ(); break;
    case 'previewQQ': previewQQ(); break;
    case 'startEditSummary':   startEditSummary(); break;
    case 'applySummary':       applySummary(); break;
    case 'cancelEditSummary':  cancelEditSummary(); break;
    case 'resetSummary':       resetSummary(); break;
    case 'printInternal': printInternal(); break;
    case 'emailQuote': emailQuote(); break;
    case 'emailQuoteQQ': emailQuoteQQ(); break;
    case 'emailSavedQuote': emailSavedQuote(id); break;
    case 'emailFromView': if(_viewingQuoteId) emailSavedQuote(_viewingQuoteId); break;
    case 'addRow': addRow(); break;
    case 'addComment': if(typeof addCommentRow==='function') addCommentRow(); break;
    case 'delRow': delRow(id); break;
    case 'openCatalog': openCatalog(); break;
    case 'addFromCatalog': addFromCatalog(); break;
    case 'addCatToQQ': addCatToQQ(id); break;
    case 'loadTemplate': loadTemplate(id); break;
    // V5 Phase 1
    case 'addEquipRow': addEquipRow(); break;
    case 'delEquipRow': delEquipRow(id); break;
    case 'saveMarginFloors': saveMarginFloors(); break;
    case 'removeLogo': removeLogo(); break;
    // V6 Phase 2
    case 'newToolItem':    newToolItem(); break;
    case 'saveToolItem':   saveToolItem(); break;
    case 'editTool':       editTool(id); break;
    case 'delTool':        delTool(id); break;
    case 'checkoutTool':   checkoutTool(id); break;
    case 'checkinTool':    checkinTool(id); break;
    case 'cqqAppend':      cqqAppend(); break;
    case 'convertToJob': openConvertToJob(id); break;
    case 'confirmConvertJob': confirmConvertJob(); break;
    case 'snoozeFollowup': snoozeFollowup(id); break;
    case 'goJobsPage': goPage('jobs'); break;
    // V8 Phase 4 — Inventory
    case 'newInventoryItem':   newInventoryItem(); break;
    case 'editInventoryItem':  editInventoryItem(id); break;
    case 'saveInventoryItem':  saveInventoryItem(); break;
    case 'delInventoryItem':   delInventoryItem(id); break;
    case 'openAdjustQty':      openAdjustQty(id); break;
    case 'checkoutItem':       checkoutItem(id); break;
    case 'confirmCheckout':    confirmCheckout(); break;
    case 'checkinItem':        checkinItem(id); break;
    case 'exportInventoryCSV': exportInventoryCSV(); break;
    // Template Library
    case 'exportReportCSV': exportReportCSV(); break;
    case 'saveAsTemplate': saveAsTemplate(); break;
    case 'confirmSaveAsTemplate': confirmSaveAsTemplate(); break;
    case 'appendSelectedTemplates': appendSelectedTemplates(); break;
    case 'clearTemplateSelection':  clearTemplateSelection(); break;
    case 'clearTlibSearch':         clearTlibSearch(); break;
    case 'editQuote': editQuote(id); break;
    case 'dupQuote': dupQuote(id); break;
    case 'qqDuplicate': if(typeof qqDuplicate==='function') qqDuplicate(); break;   // r467
    case 'viewQuote': viewQuote(id); break;
    case 'deleteQuote': deleteQuote(id); break;
    case 'copyPortalLink': copyPortalLink(id); break;
    case 'qaRequest': if(typeof qaRequest==='function') qaRequest(); break;   // r464
    case 'qrOpenList': if(typeof qrOpenList==='function') qrOpenList(); break;   // r466
    case 'qrCloseList': if(typeof qrCloseList==='function') qrCloseList(); break;
    case 'qrOpenRev': if(typeof qrOpenRev==='function') qrOpenRev(id); break;
    case 'qrOpenPdf': if(typeof qrOpenPdf==='function') qrOpenPdf(id); break;
    case 'qaApprove': if(typeof qaDecide==='function') qaDecide('approved'); break;
    case 'qaReturn':  if(typeof qaDecide==='function') qaDecide('returned'); break;
    case 'refreshQuotes': if(typeof loadEmailEvents==='function') loadEmailEvents(true); renderQuotes(); break;
    case 'refreshDash': (async function(btn){   // r528: Refresh downloads the latest first (it only redrew the old copy)
        if (btn) { btn.disabled = true; btn.dataset.lbl = btn.textContent; btn.textContent = 'Refreshing…'; }
        try { if (typeof syncAllFromCloud === 'function') await syncAllFromCloud(true); if (typeof wtLoadNotifications === 'function') wtLoadNotifications(); } catch(e){}
        finally { renderDash(); if (btn) { btn.disabled = false; btn.textContent = btn.dataset.lbl || '↻ Refresh'; } }
      })(el); break;
    case 'editFromView': closeModal('modal-view-quote'); if(_viewingQuoteId) editQuote(_viewingQuoteId); break;
    case 'dupFromView': closeModal('modal-view-quote'); if(_viewingQuoteId) dupQuote(_viewingQuoteId); break;
    case 'previewFromView': closeModal('modal-view-quote'); if(_viewingQuoteId) { const q=DB.quotes.find(function(x){return x.id==_viewingQuoteId}); if(q){ _previewQuoteData=q; _refreshPreview(q); _updateSummaryBadge(q); openModal('modal-preview'); } } break;
    case 'exportCSV': exportCSV(); break;
    case 'newCustomer': newCustomer(); break;
    case 'editCustomer': editCustomer(id); break;
    case 'saveCustomer': saveCustomer(); break;
    case 'delCustomer': delCustomer(id); break;
    case 'newContact': newContact(); break;
    case 'editContact': editContact(id); break;
    case 'saveContact': saveContact(); break;
    case 'delContact': delContact(id); break;
    case 'newTeamMember': newTeamMember(); break;
    case 'editTeamMember': editTeamMemberV2(id); break;
    case 'inviteTeamMember': sendInviteToMember(id); break;
    case 'saveTeamMember': saveTeamMember(); break;
    case 'delTeamMember': delTeamMember(id); break;
    case 'newJob': newJob(); break;
    case 'editJob': editJob(id); break;
    case 'saveJob': saveJob(); break;
    case 'delJob': delJob(id); break;
    case 'newCatalogItem': newCatalogItem(); break;
    case 'editCatalogItem': editCatalogItem(id); break;
    case 'saveCatalogItem': saveCatalogItem(); break;
    case 'delCatalogItem': delCatalogItem(id); break;
    case 'togglePriceUpdateMode': togglePriceUpdateMode(); break;
    case 'savePriceUpdates': savePriceUpdates(); break;
    case 'newTemplate': newTemplate(); break;
    case 'editTemplate': editTemplate(id); break;
    case 'saveTemplate': saveTemplate(); break;
    case 'delTemplate': delTemplate(id); break;
    case 'tmgmtDuplicate': tmgmtDuplicate(id); break;
    case 'addTplRow': addTplRow(); break;
    case 'delTplRow': delTplRow(id); break;
    case 'saveSettings': saveSettings(); break;
    case 'exportData': exportData(); break;
    case 'importData': importData(); break;
    case 'clearData':  clearData(); break;
    case 'exportCatalogCSV':   exportCatalogCSV(); break;
    case 'exportTemplatesCSV': exportTemplatesCSV(); break;
    case 'closeModal': if(modal) closeModal(modal); break;
    default: break;
  }
});

// Close modal by clicking overlay — EXCEPT data-entry modals marked
// data-no-backdrop-close, so a stray click can't discard a half-filled form.
document.addEventListener('click', function(e) {
  if (e.target.classList.contains('modal-overlay')) {
    if (e.target.getAttribute('data-no-backdrop-close')) return;
    e.target.classList.remove('open');
  }
});

// Photo thumbnail click handler — uses data-photo-key to avoid base64 in onclick attrs
document.addEventListener('click', function(e) {
  var img = e.target.closest('[data-photo-key]');
  if (img) {
    var key = img.getAttribute('data-photo-key');
    var caption = img.getAttribute('data-photo-caption')||'';
    viewPhotoById(key, caption);
  }
});

// Navigation
document.addEventListener('click', function(e) {
  // Favorite star toggle (sits inside a nav <a>) — never navigate.
  var star = e.target.closest('.nav-star');
  if (star) {
    e.preventDefault();
    var host = star.closest('[data-page]');
    if (host && typeof toggleFavorite === 'function') toggleFavorite(host.getAttribute('data-page'));
    return;
  }
  // Collapse / expand a section by clicking its heading.
  var groupTitle = e.target.closest('.nav-group-title');
  if (groupTitle && groupTitle.closest('#sidebar')) {
    if (typeof toggleGroupCollapsed === 'function') toggleGroupCollapsed(groupTitle);
    return;
  }
  const ni = e.target.closest('[data-page]');
  if (ni && ni.classList.contains('nav-item')) {
    // The nav items are real <a href="#/page"> links now, so the browser can
    // "Open in new tab/window". Let modified / non-primary clicks fall through to
    // the browser so that works; only a plain left-click routes in-app (which
    // keeps the unsaved-quote / work-order guards firing via goPage).
    if (e.defaultPrevented) return;
    if (typeof e.button === 'number' && e.button !== 0) return; // middle/right
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // open-in-new-tab combos
    e.preventDefault();
    goPage(ni.getAttribute('data-page'));
  }
});

// Re-render line item row when user tabs out of a numeric field
document.addEventListener('blur', function(e) {
  var el = e.target;
  if (el.hasAttribute('data-li') && el.hasAttribute('data-field')) {
    var field = el.getAttribute('data-field');
    // r170: include the r168/r169 labor fields so the blur commit actually reaches updateLI — this is
    // what fires the hours↔flat mutual-exclusion (r169) and refreshes the custom-rate line's Total Labor.
    // Without flatLabor here, entering a flat never zeroed the hours and the line double-counted.
    if (field === 'qty' || field === 'mc' || field === 'lh' || field === 'flatLabor' || field === 'laborRate' || field === 'fixedSell') {   // r644: + fixedSell
      // r713: the redraw replaces the row's boxes, so Tab/click into the next box lost its place
      // (found testing Joe's 0.600 report). Remember where focus was going and put it back after the redraw.
      if (el.value === '' && (field === 'mc' || field === 'flatLabor' || field === 'lh')) el.value = '0';   // r713: left empty → back to 0.00
      var nx = e.relatedTarget, nxLi = null, nxField = null;
      if (nx && nx.closest && nx.closest('#li-tb') && nx.hasAttribute && nx.hasAttribute('data-li')) { nxLi = nx.getAttribute('data-li'); nxField = nx.getAttribute('data-field'); }
      updateLI(el.getAttribute('data-li'), field, el.value, true); // re-render on blur
      if (nxLi != null && nxField) {
        setTimeout(function(){
          var back = document.querySelector('#li-body [data-li="'+String(nxLi).replace(/"/g,'')+'"][data-field="'+String(nxField).replace(/"/g,'')+'"]');
          if (back && document.activeElement !== back) { try { back.focus(); if (back.type === 'number' || back.type === 'text' || !back.type) back.select && back.select(); } catch(_e){} }
        }, 0);
      }
    }
  }
}, true); // capture phase so blur fires on inputs

// Line item input changes (event delegation)
document.addEventListener('input', function(e) {
  const el = e.target;
  if (el.hasAttribute('data-li') && el.hasAttribute('data-field')) {
    // Pass false — don't re-render on every keystroke (preserves focus for all fields)
    updateLI(el.getAttribute('data-li'), el.getAttribute('data-field'), (el.type === 'checkbox' ? el.checked : el.value), false);   // r644: a tick passes checked
    return;
  }
  // Template item row
  if (el.hasAttribute('data-tplidx') && el.hasAttribute('data-tplf')) {
    const idx = parseInt(el.getAttribute('data-tplidx'));
    const f = el.getAttribute('data-tplf');
    if (tplItems[idx]) {
      if (f==='qty'||f==='mc'||f==='lh') tplItems[idx][f] = parseFloat(el.value)||0;
      else tplItems[idx][f] = el.value;
    }
    return;
  }
  // V5: Equipment row inputs
  if (el.hasAttribute('data-eqfield') && el.hasAttribute('data-eqid')) {
    const eqid = parseInt(el.getAttribute('data-eqid'));
    const eqf = el.getAttribute('data-eqfield');
    const row = equipmentRows.find(function(r){ return r._id === eqid; });
    if (row) {
      if (eqf === 'days' || eqf === 'dailyRate') row[eqf] = parseFloat(el.value)||0;
      else row[eqf] = el.value;
      // Auto-fill daily rate when type changes (handled in change event)
    }
    calcTotals();
    return;
  }
  // V6: actual hours input on job card
  if (e.target.classList.contains('actual-hrs-input')) {
    const jid = e.target.getAttribute('data-jobid');
    const job = typeof _findJobOrWO==="function"?_findJobOrWO(jid):(DB.jobs||[]).find(function(j){return j.id==jid;});
    if (job) { job.actualLaborHours = parseFloat(e.target.value)||0; saveDB(); renderJobs(); }
    return;
  }
  // V6: per diem inputs
  const pdIds = ['pd-men','pd-days','pd-rate','pd-rooms','pd-nights','pd-lodging-rate','pd-trips','pd-travel-rate','pd-travel-desc'];
  if (pdIds.indexOf(el.id) !== -1) { calcPerDiem(); calcTotals(); return; }
  if (el.id === 'lumpsum-label') { updateLumpSumPreview(); return; }
  // Pricing inputs on QQ page
  const pricingIds = ['qq-lr','qq-tx','qq-disc'];
  if (pricingIds.indexOf(el.id) !== -1) { calcTotals(); return; }
  if (el.id === 'qq-mk') { onMarginManualChange(); return; }
  if (el.id === 'qq-env') { _envManualOverride = false; onEnvChange(); return; }
  // Search/filter on quotes/catalog
  if (el.id === 'cat-search' || el.id === 'cat-filter') renderCatalog();
  if (el.id === 'cp-search') renderCPick();
  if (el.id === 'tlib-search') tlibOnSearch(el.value);
  if (el.id === 'tlib-sort')   renderTplLibrary();
  if (el.id === 'tmgmt-search') { _tmgmtSearch = el.value; _buildTmgmtList(); }
  if (el.id === 'inv-search') renderInventory();
});

// Job status select and actual hours — event delegation via change/input
document.addEventListener('change', function(e) {
  if (e.target.id === 'qq-env') { _envManualOverride = false; onEnvChange(); }
  if (e.target.id === 'qq-mk') { window._qqJtChecked = true; qqEnforceFloor('typed'); onMarginManualChange(); if (typeof updateQQStage3UI === 'function') updateQQStage3UI(); }   // r644: floor lock on commit; r704: setting the margin yourself counts as looking
  if (e.target.id === 'cat-filter') renderCatalog();
  if (e.target.id === 'cp-cat') renderCPick();
  if (e.target.id === 'rpt-date-filter') renderReports();
  if (e.target.id === 'tlib-sort') renderTplLibrary();
  if (e.target.id === 'tmgmt-sort') _buildTmgmtList();
  if (e.target.id === 'inv-cat-filter' || e.target.id === 'inv-loc-filter') renderInventory();
  if (e.target.id === 'permit-lv' || e.target.id === 'permit-elec' || e.target.id === 'permit-other' || e.target.id === 'permit-none') {
    updatePermitStatus();
  }
  if (e.target.hasAttribute('data-eqfield') && e.target.getAttribute('data-eqfield') === 'type') {
    const eqid = parseInt(e.target.getAttribute('data-eqid'));
    const row = equipmentRows.find(function(r){ return r._id === eqid; });
    if (row) {
      row.type = e.target.value;
      const typeInfo = EQUIPMENT_TYPES.find(function(t){ return t.id === e.target.value; });
      if (typeInfo && typeInfo.daily > 0) {
        row.dailyRate = typeInfo.daily;
        const rateInput = document.querySelector('[data-eqfield="dailyRate"][data-eqid="'+eqid+'"]');
        if (rateInput) rateInput.value = typeInfo.daily;
      }
      calcTotals();
    }
  }
  if (e.target.id === 'qq-jt') { window._qqJtChecked = true; qqOnJobTypeChange(); if (typeof updateQQStage3UI === 'function') updateQQStage3UI(); }   // r637: job type sets the starting margin + floor; r704: clears the outline
  // V6: job status change from job card
  if (e.target.classList.contains('job-status-select')) {
    const jid = e.target.getAttribute('data-jobid');
    const job = typeof _findJobOrWO==="function"?_findJobOrWO(jid):(DB.jobs||[]).find(function(j){return j.id==jid;});
    if (job) {
      job.status = e.target.value;
      // WS-1: WO-backed job → persist through the gate (_saveJobToWO normalizes + pushes).
      if (job._isWO && typeof _saveJobToWO==='function') { _saveJobToWO(job); }
      saveDB(); renderJobs(); renderDash();
    }
  }
  // V6: job filter
  if (e.target.id === 'job-filter-status') renderJobs();
});

// Click on catalog picker row toggles checkbox
document.addEventListener('click', function(e) {
  const row = e.target.closest('.cpick-row');
  if (row) {
    const cb = row.querySelector('input[type=checkbox]');
    if (cb && e.target !== cb) cb.checked = !cb.checked;
  }
});

// =============================================
// V6 PHASE 2: FOLLOW-UP DATE HELPERS
// =============================================
function getFollowupDays() {
  return parseInt(DB.settings.followupDays) || 7;
}
function calcFollowupDate(quoteDateStr) {
  // Parse as LOCAL Y-M-D (not new Date("YYYY-MM-DD"), which is UTC and drifts across DST),
  // add the follow-up days, and format from local components.
  var p = String(quoteDateStr || getTodayISO()).split('-');
  var d = new Date(parseInt(p[0],10), parseInt(p[1],10)-1, parseInt(p[2],10));
  if (isNaN(d.getTime())) d = new Date();
  d.setDate(d.getDate() + getFollowupDays());
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function isFollowupDue(q) {
  if (!q.followupDate) return false;
  if (q.status === 'approved' || q.status === 'declined') return false;
  return q.followupDate <= getTodayISO();
}
function isFollowupOverdue(q) {
  if (!q.followupDate) return false;
  if (q.status === 'approved' || q.status === 'declined') return false;
  var _d = new Date(); _d.setDate(_d.getDate() - 3);
  var threeDaysAgo = _d.getFullYear()+'-'+String(_d.getMonth()+1).padStart(2,'0')+'-'+String(_d.getDate()).padStart(2,'0');
  return q.followupDate < threeDaysAgo;
}

// =============================================
// V6 PHASE 2: CONVERT QUOTE TO JOB (upgraded in CRM module)
// =============================================
var _ctjOpening = false;
async function openConvertToJob(qid) {
  if (typeof hasPermission==='function' && !hasPermission('quote.convert')) { showToast('You do not have permission to convert quotes to jobs','error'); return; }
  // r523 (Joe 12/17): people click Job again and again when nothing seems to happen — extra clicks are ignored while the
  // first one is still checking, and a "Checking…" note shows at once.
  if (_ctjOpening) return;
  _ctjOpening = true;
  try {
    if (typeof showToast === 'function') showToast('Checking the quote…', 'info');
    // r469: turning a quote into a job marks it Won — a way out of ProBid like sending it, so it passes the same approval gate
    var _cq = (DB.quotes||[]).find(function(x){ return x.id == qid; });
    if (_cq && typeof qaGateOut === 'function' && !(await qaGateOut(_cq, 'status'))) return;
    prepareConvertModal(qid);
    openModal('modal-convert-job');
  } finally { _ctjOpening = false; }
}

// confirmConvertJob is defined in CRM MODULE above

// =============================================
// V6 PHASE 2: JOBS PAGE - CARD VIEW
// =============================================
function renderJobs() {
  var _jobAddBtn = document.getElementById('job-add-btn');
  if (_jobAddBtn) _jobAddBtn.style.display = (typeof hasPermission!=='function' || hasPermission('job.create')) ? '' : 'none';
  var search = ((document.getElementById('job-search')||{}).value||'').toLowerCase();
  var filter = (document.getElementById('job-filter-status')||{}).value||'';
  var sort   = (document.getElementById('job-sort')||{}).value||'date-desc';

  var list = typeof _getActiveWOsAsJobs==="function" ? _getActiveWOsAsJobs() : (DB.jobs||[]).slice();

  // Summary strip
  function setS(id,v){ var el=document.getElementById(id); if(el) el.textContent=v; }
  var _allJobs = typeof _getActiveWOsAsJobs==="function" ? _getActiveWOsAsJobs() : (DB.jobs||[]);
  setS('js-total',     _allJobs.length);
  setS('js-scheduled', _allJobs.filter(function(j){ return String(j.status||'').toLowerCase()==='scheduled'; }).length);
  setS('js-active',    _allJobs.filter(function(j){ var s=String(j.status||'').toLowerCase(); return s==='in progress'||s.indexOf('in progress')>=0||s.indexOf('in-progress')>=0; }).length);
  setS('js-onhold',    _allJobs.filter(function(j){ return String(j.status||'').toLowerCase()==='on hold'; }).length);
  var totalVal = _allJobs.reduce(function(s,j){ return s+(j.estTotal||0); },0);
  setS('js-value',    '$'+Math.round(totalVal).toLocaleString());
  setS('js-invoiced', (DB.invoices||[]).length);

  // Search
  if (search) list = list.filter(function(j){
    return (j.name||'').toLowerCase().includes(search)||
           (j.customer||'').toLowerCase().includes(search)||
           (j.address||'').toLowerCase().includes(search)||
           (j.num||'').toLowerCase().includes(search)||
           (j.assignedTo||'').toLowerCase().includes(search);
  });

  // Filter
  if (filter) list = list.filter(function(j){ return j.status===filter; });

  // Sort
  list.sort(function(a,b){
    if (sort==='date-desc')    return (b.createdAt||'').localeCompare(a.createdAt||'');
    if (sort==='date-asc')     return (a.createdAt||'').localeCompare(b.createdAt||'');
    if (sort==='name-asc')     return (a.name||'').localeCompare(b.name||'');
    if (sort==='customer-asc') return (a.customer||'').localeCompare(b.customer||'');
    if (sort==='value-desc')   return (b.estTotal||0)-(a.estTotal||0);
    if (sort==='scheduled')    return (a.scheduledDate||'9999').localeCompare(b.scheduledDate||'9999');
    return 0;
  });

  var cont = document.getElementById('jobs-list');
  if (!cont) return;

  if (!list.length) {
    cont.innerHTML = '<div style="padding:40px;text-align:center;color:#90a4ae">'+
      (search||filter?'No jobs match your search.':'No jobs yet. Convert a won quote or create one manually.')+
    '</div>';
    return;
  }

  // Column header
  var header = '<div style="display:grid;grid-template-columns:2fr 1.2fr 0.8fr 0.8fr 0.8fr auto;gap:12px;padding:8px 14px;border-bottom:2px solid #e8e8e8;background:#f8f9fa;border-radius:8px 8px 0 0">'+
    '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">Job</span>'+
    '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">Customer</span>'+
    '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">Status</span>'+
    '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">Scheduled</span>'+
    '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">Value</span>'+
    '<span style="font-size:10px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.5px">Actions</span>'+
  '</div>';

  var rows = list.map(function(j){
    var statusColors = {
      'Scheduled':  {bg:'#e3f2fd',color:'#1565c0'},
      'In Progress':{bg:'#e8f5e9',color:'#2e7d32'},
      'Open- "In Progress"':{bg:'#e8f5e9',color:'#2e7d32'},
      'On Hold':    {bg:'#fff3e0',color:'#e65100'},
      'Open -- Ready For Office-Review':{bg:'#fde8e8',color:'#c62828'},
      'Complete':   {bg:'#f5f5f5',color:'#546e7a'},
      'Closed':     {bg:'#f5f5f5',color:'#546e7a'},
    };
    var sc = statusColors[j.status]||{bg:'#f5f5f5',color:'#546e7a'};

    // WT progress
    var wtProj = (DB.wtProjects||[]).find(function(p){ return p.jobId===j.id; });
    var wtPct = null;
    if (wtProj) {
      var items=(DB.wtItems||[]).filter(function(i){return i.projectId===wtProj.id;});
      var done=items.filter(function(i){return i.status==='done';}).length;
      wtPct=items.length?Math.round(done/items.length*100):0;
    }

    // Crew badges
    var crew = (j.crew||[]);
    var lead = j.assignedTo||'';
    var crewHtml = lead
      ? '<span style="font-size:11px;color:#546e7a">👷 '+escHtml(lead)+(crew.length>1?' +'+( crew.length-1):'')+'</span>'
      : '<span style="font-size:11px;color:#d0d0d0">Unassigned</span>';

    // Customer name — resolve from customers table if job.customer is empty
    var custName = j.customer || '';
    if (!custName && j.customerId) {
      var custLookup = (DB.customers||[]).find(function(c){ return c.id===j.customerId; });
      if (custLookup) custName = custLookup.name || '';
    }
    var custLink = j.customerId
      ? '<a href="#" onclick="openCustomerProfile(\''+j.customerId+'\');return false" style="color:#1565c0;text-decoration:none;font-size:13px;font-weight:600">'+escHtml(custName)+'</a>'
      : (custName ? '<span style="font-size:13px;color:#0d1b2a;font-weight:600">'+escHtml(custName)+'</span>'
                  : '<span style="font-size:12px;color:#d0d0d0">No customer</span>');

    var estH = parseFloat(j.estLaborHours)||0;
    var actH = parseFloat(j.actualLaborHours)||0;
    var varHtml = '';
    if (actH>0 && estH>0) {
      var vp = ((actH-estH)/estH*100).toFixed(0);
      var vc = actH>estH*1.05?'#c62828':actH<estH*0.95?'#2e7d32':'#546e7a';
      varHtml = '<span style="font-size:10px;color:'+vc+';">'+(parseFloat(vp)>0?'+':'')+vp+'%</span>';
    }

    return '<div style="display:grid;grid-template-columns:2fr 1.2fr 0.8fr 0.8fr 0.8fr auto;gap:12px;padding:12px 14px;border-bottom:1px solid #f0f0f0;align-items:center;transition:background .1s" onmouseover="this.style.background=\'#f8f9fa\'" onmouseout="this.style.background=\'\'">'+
      // Job name + meta
      '<div>'+
        '<div style="font-weight:700;font-size:14px;color:#0d1b2a">'+escHtml(j.name||'')+'</div>'+
        '<div style="font-size:11px;color:#90a4ae;margin-top:2px">'+
          (j.num?escHtml(j.num)+' · ':'')+
          crewHtml+
          (j.address?' · 📍'+escHtml(j.address.split(',')[0]):'')+ 
        '</div>'+
        (wtPct!==null?'<div style="display:flex;align-items:center;gap:6px;margin-top:4px">'+
          '<div class="wt-progress-bar" style="width:80px;height:4px"><div class="wt-progress-fill" style="width:'+wtPct+'%;height:4px"></div></div>'+
          '<span style="font-size:10px;color:#1565c0;font-weight:700">'+wtPct+'%</span>'+
        '</div>':'')+
      '</div>'+
      // Customer
      '<div>'+custLink+'</div>'+
      // Status
      '<div>'+
        '<span style="background:'+sc.bg+';color:'+sc.color+';border-radius:6px;padding:3px 8px;font-size:11px;font-weight:700">'+escHtml(j.status||'')+'</span>'+
      '</div>'+
      // Scheduled date
      '<div style="font-size:12px;color:#546e7a">'+
        (j.scheduledDate?'📅 '+j.scheduledDate:'<span style="color:#d0d0d0">—</span>')+
        (j.scheduledTime?'<div style="font-size:11px;color:#90a4ae">⏱ '+j.scheduledTime+'</div>':'')+
      '</div>'+
      // Value + hours
      '<div>'+
        '<div style="font-weight:700;font-size:13px;color:#2e7d32">'+fmt(j.estTotal||0)+'</div>'+
        (estH?'<div style="font-size:11px;color:#90a4ae">'+estH.toFixed(1)+'h est '+varHtml+'</div>':'')+
      '</div>'+
      // Actions
      '<div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">'+
        '<button class="btn btn-outline btn-sm" onclick="openDispatchDetail(\''+j.id+'\')" title="Dispatch Board">🗂</button>'+
        (wtProj?'<button class="btn btn-outline btn-sm" onclick="loadWTProject(\''+wtProj.id+'\');goPage(\'worktracking\')" title="Work Tracking">✅</button>':'')+
        '<button class="btn btn-sm" onclick="var _j=typeof _findJobOrWO==="function"?_findJobOrWO(\''+j.id+'\'):(DB.jobs||[]).find(function(x){return x.id===\''+j.id+'\'});;if(_j)openInvoiceModal(_j);" style="background:#e3f2fd;color:#1565c0;border:1px solid #90caf9;font-weight:700" title="Generate Invoice">🧾 Invoice</button>'+
        ((typeof hasPermission!=='function' || hasPermission('job.create')) ? '<button class="btn btn-outline btn-sm" data-action="editJob" data-id="'+j.id+'" title="Edit">✏</button>' : '')+
        ((typeof hasPermission!=='function' || hasPermission('job.delete')) ? '<button class="btn btn-danger btn-sm" data-action="delJob" data-id="'+j.id+'" title="Delete">✕</button>' : '')
      +'</div>'+
    '</div>';
  }).join('');

  cont.innerHTML = header + rows;
}

// =============================================
// V6 PHASE 2: ALERTS ENGINE
// =============================================
function buildAlerts() {
  const alerts = [];
  const today = getTodayISO();

  DB.quotes.forEach(function(q) {
    // Follow-ups due
    if (isFollowupDue(q)) {
      const overdue = isFollowupOverdue(q);
      alerts.push({
        type: overdue ? 'red' : 'orange',
        msg: (overdue ? '🔴 Overdue follow-up: ' : '📅 Follow-up due: ') + escHtml(q.cn||'') + ' — ' + escHtml(q.jn||'') + ' (' + (q.followupDate||'') + ')',
        action: 'editQuote', id: q.id
      });
    }
    // Low margin quotes still open
    if ((q.status === 'draft' || q.status === 'sent') && q.pricingHealth === 'Low') {
      alerts.push({ type: 'orange', msg: '⚠️ Low margin quote: ' + escHtml(q.num||'') + ' — ' + escHtml(q.cn||''), action: 'editQuote', id: q.id });
    }
  });

  _allJobs.forEach(function(j) {
    // Jobs in progress with no actual hours logged
    if (j.status === 'In Progress' && (!j.actualLaborHours || j.actualLaborHours === 0)) {
      alerts.push({ type: 'blue', msg: '🔧 Job in progress, no hours logged: ' + escHtml(j.name||''), action: 'editJob', id: j.id });
    }
    // Jobs over estimated hours
    if (j.actualLaborHours > 0 && j.estLaborHours > 0 && j.actualLaborHours > j.estLaborHours * 1.1) {
      alerts.push({ type: 'red', msg: '⏱ Over estimate: ' + escHtml(j.name||'') + ' (' + j.actualLaborHours + 'h actual vs ' + j.estLaborHours + 'h est)', action: 'editJob', id: j.id });
    }
  });

  const bar = document.getElementById('dash-alert-bar');
  const list = document.getElementById('dash-alert-list');
  if (!bar || !list) return;
  if (alerts.length === 0) { bar.classList.remove('visible'); return; }
  bar.classList.add('visible');
  list.innerHTML = alerts.map(function(a) {
    return '<div class="alert-item" data-action="' + a.action + '" data-id="' + a.id + '"><span class="alert-dot ' + a.type + '"></span>' + a.msg + '</div>';
  }).join('');
}


// =============================================
// V6 PHASE 2: SNOOZE FOLLOW-UP
// =============================================
function snoozeFollowup(qid) {
  const q = DB.quotes.find(function(x){ return x.id==qid; });
  if (!q) return;
  const d = new Date(q.followupDate || new Date());
  d.setDate(d.getDate() + 3);
  q.followupDate = d.toISOString().split('T')[0];
  saveDB();
  renderDash();
}

// =============================================
// V6 PHASE 2: LOGO MANAGEMENT (carried from v5)
// =============================================
function initLogoUpload() {
  const input = document.getElementById('logo-file-input');
  if (!input) return;
  input.addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (!file) return;
    // (r192) No hard size cap — auto-shrink handles any size instead of rejecting. Keep a sane sanity limit.
    if (file.size > 30 * 1024 * 1024) { showToast('That image is unusually large (over 30MB). Please pick a smaller file.','error'); return; }
    const reader = new FileReader();
    reader.onload = function(ev) {
      const store = function(u){ DB.settings.logoDataUrl = u; saveDB(); applyLogoEverywhere(u); };
      if (typeof _shrinkLogoDataUrl==='function') { _shrinkLogoDataUrl(ev.target.result).then(store); }
      else { store(ev.target.result); }
    };
    reader.readAsDataURL(file);
    // Reset input so same file can be re-selected
    input.value = '';
  });

  // Drag & drop support
  const zone = document.getElementById('logo-drop-zone');
  if (zone) {
    zone.addEventListener('dragover', function(e) { e.preventDefault(); zone.style.borderColor='#1976d2'; });
    zone.addEventListener('dragleave', function() { zone.style.borderColor=''; });
    zone.addEventListener('drop', function(e) {
      e.preventDefault();
      zone.style.borderColor = '';
      const file = e.dataTransfer.files[0];
      if (!file || !file.type.startsWith('image/')) { showToast('Please drop an image file.','error'); return; }
      if (file.size > 30 * 1024 * 1024) { showToast('That image is unusually large (over 30MB). Please pick a smaller file.','error'); return; }
      const reader = new FileReader();
      reader.onload = function(ev) {
        const store = function(u){ DB.settings.logoDataUrl = u; saveDB(); applyLogoEverywhere(u); };
        if (typeof _shrinkLogoDataUrl==='function') { _shrinkLogoDataUrl(ev.target.result).then(store); }
        else { store(ev.target.result); }
      };
      reader.readAsDataURL(file);
    });
  }
}

// r454: the app header (sidebar logo + company badge) shows the signed-in person's HOME company letterhead — a DCC-only
// person saw the TCSS logo and "Total Commun…" (prod 12/9, Eric Test). Same letterhead source as documents (_brandFor);
// no company named here. People whose home is the main company see it exactly as before.
function _coHeaderBrand(){
  try {
    if (typeof _brandFor !== 'function' || typeof coMine !== 'function') return null;
    var b = _brandFor({ brand: coMine().home });
    return (b && b._isDCC) ? b : null;
  } catch(e){ return null; }
}
function coHeaderApply(){
  var hb = _coHeaderBrand(), s = DB.settings || {};
  var cb = document.getElementById('company-badge');
  if (cb) cb.textContent = String(hb ? (hb.cabbr || hb.cname || '') : (s.cname || '')).substring(0,12);
  applyLogoEverywhere(s.logoDataUrl || null);
}
window.coHeaderApply = coHeaderApply;

function applyLogoEverywhere(dataUrl) {
  // 1. Sidebar — r454: the person's home company letterhead when it is the second brand
  var _hb = _coHeaderBrand(), sideUrl = _hb ? (_hb.logoDataUrl || null) : dataUrl;   // settings previews below keep the main logo
  const icon = document.getElementById('sidebar-logo-icon');
  const imgWrap = document.getElementById('sidebar-logo-img-wrap');
  const img = document.getElementById('sidebar-logo-img');
  const textBlock = document.getElementById('sidebar-logo-text-block');
  if (sideUrl) {
    if (icon) icon.style.display = 'none';
    if (img) img.src = sideUrl;
    if (imgWrap) imgWrap.style.display = 'block';
    if (textBlock) textBlock.style.display = 'none';
  } else {
    if (icon) icon.style.display = 'flex';
    if (imgWrap) imgWrap.style.display = 'none';
    if (textBlock) textBlock.style.display = '';
  }

  // 2. Settings preview panels
  const settIconPrev = document.getElementById('settings-logo-icon-prev');
  const settImgPrev = document.getElementById('settings-logo-img-prev');
  const propIconPrev = document.getElementById('settings-prop-icon-prev');
  const propImgPrev = document.getElementById('settings-prop-img-prev');

  if (dataUrl) {
    if (settIconPrev) settIconPrev.style.display = 'none';
    if (settImgPrev) { settImgPrev.src = dataUrl; settImgPrev.style.display = 'block'; }
    if (propIconPrev) propIconPrev.style.display = 'none';
    if (propImgPrev) { propImgPrev.src = dataUrl; propImgPrev.style.display = 'block'; }
  } else {
    if (settIconPrev) settIconPrev.style.display = 'flex';
    if (settImgPrev) settImgPrev.style.display = 'none';
    if (propIconPrev) propIconPrev.style.display = 'block';
    if (propImgPrev) propImgPrev.style.display = 'none';
  }

  // 3. Upload zone appearance
  const zone = document.getElementById('logo-drop-zone');
  const placeholder = document.getElementById('logo-upload-placeholder');
  const previewImg = document.getElementById('logo-preview-img');
  const removeBtn = document.getElementById('btn-remove-logo');
  if (dataUrl) {
    if (zone) zone.classList.add('has-logo');
    if (previewImg) { previewImg.src = dataUrl; previewImg.style.display = 'block'; }
    if (placeholder) placeholder.style.display = 'none';
    if (removeBtn) removeBtn.style.display = 'inline-flex';
  } else {
    if (zone) zone.classList.remove('has-logo');
    if (previewImg) { previewImg.src = ''; previewImg.style.display = 'none'; }
    if (placeholder) placeholder.style.display = 'block';
    if (removeBtn) removeBtn.style.display = 'none';
  }
}

async function removeLogo() {
  if (!(await showConfirm('Remove the company logo?', { title:'Remove logo', okLabel:'Remove', danger:true }))) return;   // r369: in-app dialog
  DB.settings.logoDataUrl = null;
  saveDB();
  applyLogoEverywhere(null);
}

function loadLogoOnStartup() {
  const dataUrl = DB.settings && DB.settings.logoDataUrl;
  if (dataUrl) applyLogoEverywhere(dataUrl);
}


