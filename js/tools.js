// =============================================
// TOOLS & ASSETS — Separated from Inventory
// =============================================

// DB.tools = array of tool objects
// DB.toolCheckouts = array of checkout records
// DB.toolSeq = next available tag number (starts at 1)

function getTools() { return DB.tools || []; }
function getToolCheckouts() { return DB.toolCheckouts || []; }
// Identity on custody actions: a person without tool.checkout_other (i.e. a field tech) can only
// ever act as THEMSELVES — the name fields are locked to their login name and forced on save, so a
// tech can't check a tool out to, or return it in, anyone else's name. Office/leads (the permission)
// may act on behalf of others.
function _toolActForOthers(){ return (typeof hasPermission==='function') ? hasPermission('tool.checkout_other') : false; }
function _toolMyName(){ return (_currentUser&&_currentUser.full_name)||''; }
// r532 (Story 4): readable day for a stored date or moment ("Thu, Dec 17").
function _toolDay(v){
  if (!v) return '';
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v)); var d;
  if (m) d = new Date(+m[1], +m[2]-1, +m[3]); else { d = new Date(v); if (isNaN(d.getTime())) return String(v); }
  try { return d.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' }); } catch(e){ return String(v); }
}
// r532: the people who may Return / Transfer a checked-out tool = the person holding it, or anyone allowed to act for others.
function _toolCanActOn(co){ return !!co && (co.toName === _toolMyName() || _toolActForOthers() || _isOfficeRole()); }
// r532: parts of a kit that are out on their own (a hand-off left them with someone) — still out, not yet returned.
function _toolHeldParts(toolId){
  var out = [];
  (DB.toolCheckouts||[]).forEach(function(c){
    if (!c.isGroupSplit || c.returnedAt || c.status === 'pending_verify' || c.status === 'verified') return;
    if (c.splitFromToolId !== toolId && c.toolId !== toolId) return;
    (c.groupsIncluded||[]).filter(function(g){ return g.included; }).forEach(function(g){ out.push({ groupId:g.groupId, label:g.label, holder:c.toName||'' }); });
  });
  return out;
}
// r532: a small line naming the pieces of a parts-only return (Pending Verify).
function _toolPiecesLine(c){
  if (!c || !c.isGroupSplit) return '';
  var names = (c.groupsIncluded||[]).filter(function(g){ return g.included; }).map(function(g){ return g.label; });
  return names.length ? '<div style="font-size:11px;color:#1565c0;margin-top:2px">📦 Parts only: '+escHtml(names.join(', '))+'</div>' : '';
}
// r532: overdue = still out and the expected return day is before today (company day).
function _toolOverdue(co){
  if (!co || !co.expectedReturn || co.returnedAt || co.status === 'pending_verify' || co.status === 'verified') return false;
  var today = (typeof getTodayISO === 'function') ? getTodayISO() : new Date().toISOString().slice(0,10);
  return String(co.expectedReturn).slice(0,10) < today;
}
// (feat hk-polish) clickable Work Order chip for the Checked-Out / History rows. Falls back to the
// plain job/purpose text when a checkout isn't linked to a WO.
function _woChipHtml(c){
  if (c && c.woNumber && c.woId){
    return '<a href="javascript:void(0)" onclick="event.stopPropagation();openWorkOrder(\''+String(c.woId).replace(/\\/g,"\\\\").replace(/'/g,"\\'")+'\')" '+
      'style="display:inline-block;background:#e3f2fd;color:#0d47a1;border:1px solid #bbdefb;border-radius:6px;padding:1px 7px;font-size:11px;font-weight:700;text-decoration:none" '+
      'title="Open work order '+escHtml(c.woNumber)+(c.woCustomer?' — '+escHtml(c.woCustomer):'')+'">\uD83D\uDD27 '+escHtml(c.woNumber)+'</a>'+
      (c.woCustomer?' <span style="font-size:11px;color:#607d8b">'+escHtml(c.woCustomer)+'</span>':'');
  }
  return escHtml((c&&c.jobName)||'—');
}
// (feat hk-polish) live type-to-search on the checkout Work Order dropdown (filters by WO # OR
// customer, anywhere in the label). The blank "optional" option (index 0) always stays visible.
function _toolWoFilter(q){
  var sel=document.getElementById('tool-co-wo'); if(!sel) return;
  var s=String(q||'').trim().toLowerCase();
  for(var i=1;i<sel.options.length;i++){ var o=sel.options[i]; o.hidden = !!s && o.text.toLowerCase().indexOf(s)<0; }
}

// (build ib) PER-ROW checkout persistence. When _checkoutsPerRow() is on, every
// created/mutated checkout is written to its OWN row via CheckoutsDB (optimistic
// -concurrency guarded) instead of riding the clobber-prone whole-array blob.
// Dormant by default: when the flag is off this is a no-op and the existing blob
// path is completely unchanged. Fire-and-forget; the in-memory DB.toolCheckouts
// is already updated by the caller, so the UI is correct immediately.
function _coPersist(co){
  try {
    if (co && typeof _checkoutsPerRow==='function' && _checkoutsPerRow() && window.CheckoutsDB){
      CheckoutsDB.save(co).then(function(res){
        if (res && res.conflict){
          try{ showToast('That checkout was just changed on another device — reloading the latest','warning',4500); }catch(e){}
          try{ CheckoutsDB.load().then(function(list){ DB.toolCheckouts = list; if(typeof renderTools==='function') renderTools(); try{ if(typeof renderPendingVerifyTab==='function') renderPendingVerifyTab(); }catch(e){} }); }catch(e){}
        } else if (res && res.error){ console.warn('[CheckoutsDB save]', res.error); }
      }).catch(function(e){ console.warn('[CheckoutsDB save]', e&&e.message); });
    }
  } catch(e){ console.warn('[CheckoutsDB persist]', e&&e.message); }
}

// (gt) Fill the tool Location + Assigned-Tech pickers from real data:
//   Location  = Inventory Locations (Main Shop + trucks) + team members (a tool's
//               home can be a place OR a person's kit).
//   Assigned Tech = existing team members only.
function _populateToolLocAssignLists() {
  var teamOpts = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'; }).join('');
  var locDl = document.getElementById('tool-loc-list');
  if (locDl) {
    var locs = (typeof getLocations==='function' ? (getLocations()||[]) : []);
    var locOpts = locs.map(function(l){ return '<option value="'+escHtml((l&&l.name)||l||'')+'">'; }).join('');
    locDl.innerHTML = locOpts + teamOpts;   // places + people
  }
  var asgDl = document.getElementById('tool-assigned-list');
  if (asgDl) asgDl.innerHTML = teamOpts;     // team members only
}

// ---- TAG GENERATION ----
// Format: TCSS -001 (space before dash, zero-padded to 3 digits up to 999, then 4 digits)
function formatTag(n) {
  var num = parseInt(n)||1;
  if (num > 999) return 'TCSS -' + String(num).padStart(4,'0');
  return 'TCSS -' + String(num).padStart(3,'0');
}

function nextAvailableTag() {
  var used = (DB.tools||[]).map(function(t){ return t.tag||''; });
  for (var i=1; i<=1000; i++) {
    var tag = formatTag(i);
    if (!used.includes(tag)) return tag;
  }
  return formatTag(1001); // overflow safety
}

function autoAssignTag() {
  var el = document.getElementById('tool-tag');
  if (el) el.value = nextAvailableTag();
}

// ---- RENDER TOOLS LIST ----
// ---- LIVE REFRESH (while the Tools page is open) ----
// Mirrors the dispatch board's refresh timer: every 20s, quietly reload tools +
// checkouts from the per-row cloud tables and re-render ONLY if something changed, so a
// second person's checkout / hand-off / photo shows without a hard refresh. Never runs
// while a modal is open or an input is focused, so it can't interrupt an action in progress.
var _toolsLiveTimer = null;
var _toolsLiveSig = null;
function _toolsComputeSig(){
  var t = (DB.tools||[]).map(function(x){ return (x._uuid||x.id)+':'+(x._rev||'')+':'+(x.photoUrl?'1':'0'); }).join('|');
  var c = (DB.toolCheckouts||[]).map(function(x){ return (x.id)+':'+(x.returnedAt||'')+':'+(x.status||'')+':'+(x.toName||'')+':'+((x.pendingTransfer&&x.pendingTransfer.to)||''); }).join('|');
  return t+'##'+c;
}
function _startToolsLivePoll(){
  clearInterval(_toolsLiveTimer);
  _toolsLiveSig = _toolsComputeSig();
  _toolsLiveTimer = setInterval(_toolsLiveTick, 20000);
}
function _stopToolsLivePoll(){ clearInterval(_toolsLiveTimer); _toolsLiveTimer = null; }
async function _toolsLiveTick(){
  try {
    if (!window._currentUser || typeof _sb==='undefined' || !_sb) { _stopToolsLivePoll(); return; }
    var pg = document.getElementById('page-tools');
    if (!pg || !pg.classList.contains('active')) { _stopToolsLivePoll(); return; }
    if (typeof _anyModalVisible==='function' ? _anyModalVisible() : document.querySelector('.modal-overlay')) return;   // an action is open — leave the view alone
    var ae = document.activeElement;
    if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
    try { if (typeof wtLoadNotifications==='function') wtLoadNotifications(); } catch(e){}  // keep the bell current while on this page
    if (typeof _toolsPerRow==='function' && _toolsPerRow() && window.ToolsDB) {
      try { DB.tools = await ToolsDB.load(); } catch(e){ return; }
    }
    if (typeof _checkoutsPerRow==='function' && _checkoutsPerRow() && window.CheckoutsDB) {
      try { DB.toolCheckouts = await CheckoutsDB.load(); } catch(e){ return; }
    }
    var sig = _toolsComputeSig();
    if (sig === _toolsLiveSig) return;                      // nothing changed — skip re-render
    _toolsLiveSig = sig;
    if (typeof _anyModalVisible==='function' ? _anyModalVisible() : document.querySelector('.modal-overlay')) return;   // a modal opened during the await
    var ae2 = document.activeElement;
    if (ae2 && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae2.tagName) || ae2.isContentEditable)) return;
    if (typeof renderTools==='function') renderTools();
    try { if (typeof renderPendingVerifyTab==='function') renderPendingVerifyTab(); } catch(e){}
  } catch(e) { /* silent */ }
}

// Column-sort value accessor for the Equipment Ledger headers (see lsHdr/lsApply).
// status/assigned read the transient keys set in _renderToolsInner before the sort.
function _toolSortVal(t, f){
  switch(f){
    case 'tag':      return t.tag||'';
    case 'name':     return t.name||'';
    case 'cat':      return t.cat||'';
    case 'location': return t.location||'';
    case 'status':   return t._ssort||'';
    case 'assigned': return t._asort||'';
    default: return '';
  }
}
function renderTools() {
  try { _renderToolsInner(); } catch(e) {
    console.error('[renderTools] Error:', e);
    var tbl = document.getElementById('tool-tbl');
    if (tbl) tbl.innerHTML = '<tr><td colspan="8" style="padding:20px;color:#c62828">Error rendering tools: '+escHtml(e.message)+'. Please refresh.</td></tr>';
  }
}
function _renderToolsInner() {
  try { if (typeof _sweepExpiredTransfers==='function') _sweepExpiredTransfers(); } catch(e){}
  // Hide the "+ Add Tool" button for roles without tool.edit (field techs check out/in only).
  var _canEditTools = (typeof hasPermission!=='function' || hasPermission('tool.edit'));
  var _addBtn = document.getElementById('tool-add-btn');
  if (_addBtn) _addBtn.style.display = _canEditTools ? '' : 'none';
  var _ptBtn = document.getElementById('tool-printtags-btn');   // (hh) batch tag printing — managers only
  if (_ptBtn) _ptBtn.style.display = _canEditTools ? '' : 'none';
  var search   = ((document.getElementById('tool-search')||{}).value||'').toLowerCase();
  var catF     = (document.getElementById('tool-cat-filter')||{}).value||'';
  var tools    = getTools().slice();
  var checkouts = getToolCheckouts();
  var active   = checkouts.filter(function(c){ return !c.returnedAt && c.status !== 'pending_verify' && c.status !== 'verified'; });
  var pending  = checkouts.filter(function(c){ return c.status === 'pending_verify'; });

  if (search) tools = tools.filter(function(t){
    return (t.name||'').toLowerCase().includes(search)||
           (t.tag||'').toLowerCase().includes(search)||
           (t.cat||'').toLowerCase().includes(search);
  });
  if (catF) tools = tools.filter(function(t){ return (t.cat||'')=== catF; });

  // Stats
  var totalOut = active.length;
  var totalPV  = pending.length;
  var totalIn  = tools.filter(function(t){ return !active.find(function(c){ return c.toolId===t.id && !c.isGroupSplit; }) && !pending.find(function(c){ return c.toolId===t.id; }); }).length;
  var tagged   = tools.filter(function(t){ return t.tag; }).length;
  var setT = function(id,v){ var el=document.getElementById(id); if(el) el.textContent=v; };
  setT('tool-total', tools.length);
  setT('tool-out',   totalOut);
  setT('tool-in',    totalIn);
  setT('tool-pv',    totalPV);
  setT('tool-tags',  tagged);

  // Category filter
  var cats = []; tools.forEach(function(t){ if(t.cat&&!cats.includes(t.cat)) cats.push(t.cat); });
  var cf = document.getElementById('tool-cat-filter');
  if (cf) {
    var prev = cf.value;
    cf.innerHTML = '<option value="">All Categories</option>' + cats.sort().map(function(c){ return '<option value="'+escHtml(c)+'"'+(c===prev?' selected':'')+'>'+escHtml(c)+'</option>'; }).join('');
  }

  // Sortable column headers (lsHdr/lsApply). Status & Assigned are derived from the
  // active checkout, so decorate each tool with a sortable key before applying the sort.
  var _coByTool = {}; checkouts.forEach(function(c){ if((!c.returnedAt || c.status==='pending_verify') && !c.isGroupSplit && c.status!=='verified') _coByTool[c.toolId]=c; });   // r533
  tools.forEach(function(t){
    var co=_coByTool[t.id];
    t._ssort = co ? (co.status==='pending_verify'?'2 pending':(co.pendingTransfer?'3 transfer':'1 out')) : '0 available';
    t._asort = co ? (co.toName||'') : (t.assignedTech || (t.ownerType==='personal'?(t.ownerId||''):'') || '');
  });
  if (typeof lsApply==='function') tools = lsApply('tools', tools, _toolSortVal);
  var _thr = document.getElementById('tool-thead-row');
  if (_thr && typeof lsHdr==='function'){
    _thr.innerHTML =
      '<th>'+lsHdr('tools','tag','Asset Tag')+'</th>'+
      '<th>'+lsHdr('tools','name','Tool / Equipment')+'</th>'+
      '<th>'+lsHdr('tools','cat','Category')+'</th>'+
      '<th>'+lsHdr('tools','location','Location')+'</th>'+
      '<th>Linked Groups</th>'+
      '<th>'+lsHdr('tools','status','Status')+'</th>'+
      '<th>'+lsHdr('tools','assigned','Assigned To')+'</th>'+
      '<th>Actions</th>';
  }

  // Table
  var tbl = document.getElementById('tool-tbl');
  if (!tbl) return;
  if (!tools.length) { tbl.innerHTML='<tr><td colspan="8" class="empty-state"><p>No tools yet. Click + Add Tool to get started.</p></td></tr>'; return; }

  tbl.innerHTML = tools.map(function(t){
    var co = checkouts.find(function(c){ return c.toolId===t.id && (!c.returnedAt || c.status==='pending_verify') && !c.isGroupSplit && c.status!=='verified'; });   // r533: waiting for check-in is not Available
    var isPV = co && co.status === 'pending_verify';
    var isOut = co && !isPV;

    // Status badge
    var isPendingTr = isOut && co.pendingTransfer;
    var statusBadge = isPV
      ? '<span class="ts-badge" style="background:#f9a825;color:#333">⏳ Waiting for check-in</span>'
      : isPendingTr
        ? '<span class="ts-badge" style="background:#ede7f6;color:#5e35b1">⏳ Transfer pending → '+escHtml(co.pendingTransfer.to||'')+'</span>'
        : isOut
          ? '<span class="ts-badge ts-break">🔄 Out — '+escHtml(co.toName||'')+'</span>'
          : '<span class="ts-badge ts-in">✓ Available</span>';
    // r532: overdue mark, and a kit whose parts are still out with someone shows "Partly out" (was plain Available)
    if (isOut && _toolOverdue(co)) statusBadge += ' <span class="ts-badge" style="background:#ffebee;color:#c62828">⏰ Overdue — due '+escHtml(_toolDay(co.expectedReturn))+'</span>';
    var _held = _toolHeldParts(t.id);
    if (_held.length) statusBadge += '<div style="font-size:11px;color:#e65100;margin-top:3px;font-weight:700">◐ Partly out: '+escHtml(_held.map(function(h){ return h.label+' with '+h.holder; }).join('; '))+'</div>';

    // Photo thumbnail
    var photoHtml = t.photoUrl
      ? photoThumb(t.photoUrl, t.name, 32, 'vertical-align:middle')
      : '<span style="font-size:18px">🔧</span>';

    // Linked groups count
    var lgCount = (t.linkedGroups||[]).length;
    var lgBadge = lgCount > 0
      ? '<span style="background:#e3f2fd;color:#1565c0;border-radius:10px;padding:1px 7px;font-size:11px;font-weight:700">'+lgCount+'</span>'
      : '—';

    // Personal tool badge
    var personalBadge = t.ownerType==='personal'
      ? ' <span style="background:#e8eaf6;color:#3949ab;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">👤 '+escHtml(t.ownerId||'Personal')+'</span>'
      : '';

    // Unresolved flags on this tool
    var openFlags = (t.flags||[]).filter(function(f){ return !f.resolved; });
    var flagBadge = openFlags.length > 0
      ? ' <span style="background:#ffebee;color:#c62828;border-radius:4px;padding:1px 5px;font-size:10px;font-weight:700" title="'+escHtml(openFlags.map(function(f){return f.item+': '+f.type;}).join(', '))+'">⚠ '+openFlags.length+' FLAG'+(openFlags.length>1?'S':'')+'</span>'
      : '';

    // Action buttons
    var actions = '';
    var isMyPersonalTool = t.ownerType==='personal' && t.ownerId===(_currentUser&&_currentUser.full_name);
    var isPersonalOther  = t.ownerType==='personal' && !isMyPersonalTool;
    if (isPV) {
      actions = '<button class="btn btn-success btn-sm" onclick="verifyToolReturn(\''+co.id+'\')">🔍 Inspect & Verify</button> '+
                (_toolCustodyCfg().asIs ? '<button class="btn btn-sm" style="background:#e65100;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px" onclick="openAsIsCheckout(\''+co.id+'\')" title="Take this tool as-is before the office verifies it">📦 As-Is</button> ' : '');
    } else if (isPendingTr) {
      var _me = (_currentUser&&_currentUser.full_name)||'';
      var _pt = co.pendingTransfer;
      var canAccept = _isOfficeRole() || _me===_pt.to || !_pt.to;      // receiver (or office) accepts
      var canCancel = _isOfficeRole() || _me===co.toName;             // sender (or office) cancels
      actions = (canAccept ? '<button class="btn btn-success btn-sm" onclick="openAcceptTransfer(\''+co.id+'\')" title="Receiver accepts and takes responsibility">✓ Accept Hand-Off</button> ' : '<span style="font-size:11px;color:#7e57c2">awaiting '+escHtml(_pt.to||'')+'</span> ')+
                (canCancel ? '<button class="btn btn-outline btn-sm" onclick="cancelTransferRequest(\''+co.id+'\')">✕ Cancel</button> ' : '');
    } else if (isOut && _toolCanActOn(co)) {
      actions = '<button class="btn btn-success btn-sm" data-action="checkinTool" data-id="'+co.id+'">✓ Return</button> '+
                '<button class="btn btn-sm" style="background:#e65100;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px" onclick="openTransferModal(\''+t.id+'\')">⇄ Transfer</button> ';
    } else if (isOut) {
      actions = '<span style="font-size:11px;color:#78909c">With '+escHtml(co.toName||'')+'</span> ';   // r532: someone else's tool — no Return / Transfer
    } else {
      actions = '<button class="btn btn-outline btn-sm" data-action="checkoutTool" data-id="'+t.id+'">Check Out</button> ';
    }
    // Edit/Delete only for roles that can manage tools (tool.edit). Field techs get
    // Check Out / Return / Transfer only — not create/edit/delete.
    if (typeof hasPermission !== 'function' || hasPermission('tool.edit')) {
      actions += '<button class="btn btn-outline btn-sm" onclick="printToolTag(\''+t.id+'\')" title="Print or reprint this tool\'s barcode asset tag (same number)">🏷️ Tag</button> '+
                 '<button class="btn btn-outline btn-sm" data-action="editTool" data-id="'+t.id+'">Edit</button> '+
                 '<button class="btn btn-danger btn-sm" data-action="delTool" data-id="'+t.id+'">Del</button>';
    }

    // r361: on a phone the Actions column is off-screen — tapping the tool's tag or name does the row's main action
    // (Check Out when available, Return when out). Same data-action the button uses, so the same handler + permissions.
    var _tap = isPV || isPendingTr || (isOut && !_toolCanActOn(co)) ? '' : (isOut ? ' class="tool-tap" data-action="checkinTool" data-id="'+co.id+'" title="Tap to return"'
                                                 : ' class="tool-tap" data-action="checkoutTool" data-id="'+t.id+'" title="Tap to check out"');
    return '<tr>'+
      '<td'+_tap+'><span class="asset-tag-badge">'+escHtml(t.tag||'—')+'</span></td>'+
      '<td'+_tap+' style="display:flex;align-items:center;gap:8px;padding:8px 12px">'+photoHtml+' <div><span style="font-weight:700">'+escHtml(t.name||'')+'</span>'+personalBadge+flagBadge+'</div></td>'+
      '<td style="font-size:12px">'+escHtml(t.cat||'')+'</td>'+
      '<td style="font-size:12px">'+escHtml(t.location||'')+'</td>'+
      '<td>'+lgBadge+'</td>'+
      '<td>'+statusBadge+'</td>'+
      '<td style="font-size:12px">'+escHtml(co ? (co.toName||'') : (t.assignedTech || (t.ownerType==='personal'?(t.ownerId||''):'') || '—'))+'</td>'+
      '<td style="white-space:nowrap">'+actions+'</td>'+
    '</tr>';
  }).join('');

  renderToolCheckouts();
  renderPendingVerifyTab();
  renderToolHistory();
} // end _renderToolsInner

function switchToolTab(tab) {
  document.querySelectorAll('.tool-section').forEach(function(s){ s.classList.remove('active'); });
  document.querySelectorAll('#page-tools .inv-tab').forEach(function(b){ b.classList.remove('active'); });
  var section = document.getElementById('tool-'+tab);
  if (section) section.classList.add('active');
  var tabs = document.querySelectorAll('#page-tools .inv-tab');
  var map = {'assets':0,'checkouts':1,'pendingverify':2,'borrows':3,'history':4};
  var idx = map[tab];
  if (idx !== undefined && tabs[idx]) tabs[idx].classList.add('active');
  if (tab === 'borrows') renderToolLoansTab();
}

// r532: where the main tool of an accessories-only record is NOW (was the name saved at hand-off time, stale once it came back).
function _toolMainWhere(c){
  var pid = c.splitFromToolId || c.toolId;
  var main = (DB.toolCheckouts||[]).find(function(x){ return x.toolId===pid && !x.isGroupSplit && (!x.returnedAt || x.status==='pending_verify') && x.status!=='verified'; });   // r533
  if (!main) return 'the tool is back at the shop';
  return main.status === 'pending_verify' ? 'the tool is waiting for check-in' : 'tool with '+(main.toName||'another tech');
}
function renderToolCheckouts() {
  var tbl = document.getElementById('tool-co-tbl');
  if (!tbl) return;
  var active = getToolCheckouts().filter(function(c){
    return !c.returnedAt && c.status !== 'pending_verify' && c.status !== 'verified';
  });
  if (!active.length) { tbl.innerHTML='<tr><td colspan="7" class="empty-state"><p>No tools currently checked out.</p></td></tr>'; return; }
  var today = getTodayISO();

  tbl.innerHTML = active.map(function(c){
    // Resolve tool — for group split records, use the parent tool
    var tool = (DB.tools||[]).find(function(t){ return t.id===c.toolId; });
    var parentTool = c.isGroupSplit ? (DB.tools||[]).find(function(t){ return t.id===c.splitFromToolId; }) : tool;
    var displayTool = parentTool || tool;
    var overdue = c.expectedReturn && c.expectedReturn < today;

    // Tool photo
    var toolPhotoHtml = (displayTool&&displayTool.photoUrl)
      ? photoThumb(displayTool.photoUrl, (displayTool&&displayTool.name)||'', 48, 'display:block;margin-bottom:4px')
      : '<div style="width:48px;height:48px;background:#e8eaf6;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:22px;margin-bottom:4px">🔧</div>';

    // Tool name display
    var toolNameHtml = c.isGroupSplit
      ? '<span style="font-weight:700;font-size:13px">'+escHtml((displayTool&&displayTool.name)||c.splitFromTool||'Unknown')+'</span>'+
        '<div style="font-size:10px;background:#e3f2fd;color:#1565c0;border-radius:4px;padding:1px 6px;display:inline-block;margin-top:2px">📦 Accessories only ('+escHtml(_toolMainWhere(c))+')</div>'
      : '<span style="font-weight:700;font-size:13px">'+escHtml((displayTool&&displayTool.name)||'Unknown')+'</span>'+
        (c.transferredFrom?'<div style="font-size:10px;color:#90a4ae">Transferred from '+escHtml(c.transferredFrom)+'</div>':'');

    // Linked items with photos — pull from parent tool's linkedGroups
    var included = (c.groupsIncluded||[]).filter(function(g){ return g.included; });
    var groupsHtml = '';
    if (included.length > 0) {
      var toolGroups = (displayTool&&displayTool.linkedGroups)||[];
      groupsHtml = '<div style="margin-top:8px;padding-top:8px;border-top:1px solid #e0e0e0">'+
        '<div style="font-size:10px;font-weight:700;color:#90a4ae;margin-bottom:4px;text-transform:uppercase;letter-spacing:.5px">'+
        (c.isGroupSplit ? 'Accessories held by this tech:' : 'Items checked out with this tool:')+
        '</div>'+
        included.map(function(g){
          var tg = toolGroups.find(function(x){ return x.id===g.groupId; })||{};
          var ph = tg.photoUrl
            ? photoThumb(tg.photoUrl, g.label, 40)
            : '<div style="width:40px;height:40px;background:#f0f0f0;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">📦</div>';
          var badge = g.mode==='required'
            ? '<span style="background:#c62828;color:#fff;border-radius:3px;padding:1px 5px;font-size:9px;font-weight:700">REQ</span>'
            : '<span style="background:#e65100;color:#fff;border-radius:3px;padding:1px 5px;font-size:9px;font-weight:700">OPT</span>';
          return '<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid #f5f5f5">'+
            ph+
            '<div style="flex:1;min-width:0">'+
              '<div style="font-size:12px;font-weight:700">'+escHtml(g.label)+'</div>'+
              (tg.description?'<div style="font-size:10px;color:#90a4ae">'+escHtml(tg.description)+'</div>':'')+
            '</div>'+
            badge+
          '</div>';
        }).join('')+
      '</div>';
    }

    var assetTag = (displayTool&&displayTool.tag)
      ? '<span class="asset-tag-badge">'+escHtml(displayTool.tag)+'</span>'
      : (c.isGroupSplit ? '<span style="font-size:10px;color:#90a4ae">accessories</span>' : '<span class="asset-tag-badge">—</span>');

    return '<tr>'+
      '<td>'+assetTag+'</td>'+
      '<td>'+toolPhotoHtml+toolNameHtml+groupsHtml+'</td>'+
      '<td>'+escHtml(c.toName||'')+'</td>'+
      '<td style="font-size:12px">'+_woChipHtml(c)+'</td>'+
      '<td style="font-size:12px">'+escHtml(_toolDay(c.date||''))+'</td>'+
      '<td style="font-size:12px;'+(overdue?'color:#c62828;font-weight:700':'')+'">'+escHtml(c.expectedReturn?_toolDay(c.expectedReturn):'—')+(overdue?' ⏰ Overdue':'')+'</td>'+
      '<td>'+(c.pendingTransfer
        ? ('<div style="font-size:11px;color:#5e35b1;font-weight:700;margin-bottom:3px">⏳ → '+escHtml(c.pendingTransfer.to||'')+'</div>'+
           ((_isOfficeRole() || _toolMyName()===c.pendingTransfer.to) ? '<button class="btn btn-success btn-sm" onclick="openAcceptTransfer(\''+c.id+'\')">✓ Accept</button> ' : '')+
           ((_isOfficeRole() || _toolMyName()===c.toName) ? '<button class="btn btn-outline btn-sm" onclick="cancelTransferRequest(\''+c.id+'\')">✕ Cancel</button>' : ''))
        : (_toolCanActOn(c) ? '<button class="btn btn-success btn-sm" data-action="checkinTool" data-id="'+c.id+'">✓ Return</button>' : '<span style="font-size:11px;color:#78909c">—</span>'))+'</td>'+
    '</tr>';
  }).join('');
}

function renderToolHistory() {
  var tbl = document.getElementById('tool-hist-tbl');
  if (!tbl) return;
  var history = getToolCheckouts().slice().reverse().slice(0,100);
  if (!history.length) { tbl.innerHTML='<tr><td colspan="7" class="empty-state"><p>No checkout history yet.</p></td></tr>'; return; }

  tbl.innerHTML = history.map(function(c){
    // Resolve tool — group splits reference parent via splitFromToolId
    var tool = (DB.tools||[]).find(function(t){ return t.id===c.toolId; });
    var parentTool = c.isGroupSplit ? (DB.tools||[]).find(function(t){ return t.id===c.splitFromToolId; }) : tool;
    var displayTool = parentTool || tool;
    var toolGroups = (displayTool&&displayTool.linkedGroups)||[];

    // Status
    var statusBadge = '';
    if (c.status === 'verified') {
      statusBadge = c.discrepancyNote
        ? '<span class="ts-badge" style="background:#ff9800;color:#fff">⚠ Issues</span>'
        : '<span class="ts-badge ts-in">✓ Verified</span>';
    } else if (c.returnedAt) {
      statusBadge = '<span class="ts-badge ts-in">Returned</span>';
    } else {
      statusBadge = '<span class="ts-badge ts-break">Out</span>';
    }

    // Transfer chain note
    var transferNote = '';
    if (c.transferredFrom) transferNote += '<div style="font-size:10px;color:#1565c0">← From: '+escHtml(c.transferredFrom)+'</div>';
    if (c.transferredTo)   transferNote += '<div style="font-size:10px;color:#e65100">→ To: '+escHtml(c.transferredTo)+'</div>';

    // Linked items summary
    var included = (c.groupsIncluded||[]).filter(function(g){ return g.included; });
    var itemsHtml = '';
    if (included.length > 0) {
      itemsHtml = '<div style="margin-top:4px">'+
        included.map(function(g){
          var tg = toolGroups.find(function(x){ return x.id===g.groupId; })||{};
          var ph = tg.photoUrl
            ? photoThumb(tg.photoUrl, g.label, 20)
            : '<span style="font-size:12px">📦</span>';
          // Check inspection result if verified
          var inspResult = '';
          if (c.itemInspection) {
            var insp = c.itemInspection.find(function(x){ return x.id===g.groupId; });
            if (insp && insp.status === 'missing') inspResult = ' <span style="color:#c62828;font-size:9px;font-weight:700">MISSING</span>';
            if (insp && insp.status === 'damaged') inspResult = ' <span style="color:#f57c00;font-size:9px;font-weight:700">DAMAGED</span>';
          }
          return '<span style="display:inline-flex;align-items:center;gap:3px;margin-right:6px;margin-bottom:2px;background:#f5f5f5;border-radius:4px;padding:1px 5px">'+
            ph+
            '<span style="font-size:10px">'+escHtml(g.label)+'</span>'+
            inspResult+
          '</span>';
        }).join('')+
      '</div>';
    }

    // Discrepancy note
    var discrepHtml = c.discrepancyNote
      ? '<div style="font-size:10px;color:#c62828;margin-top:2px">⚠ '+escHtml(c.discrepancyNote)+'</div>'
      : '';

    var toolPhotoHtml = (displayTool&&displayTool.photoUrl)
      ? photoThumb(displayTool.photoUrl, (displayTool&&displayTool.name)||'', 40, 'display:block;margin-bottom:4px;flex-shrink:0')
      : '<div style="width:40px;height:40px;background:#e8eaf6;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:18px;margin-bottom:4px;flex-shrink:0">🔧</div>';

    var toolLabel = c.isGroupSplit
      ? escHtml((displayTool&&displayTool.name)||c.splitFromTool||'Unknown')+' <span style="font-size:10px;color:#90a4ae">(accessories)</span>'
      : escHtml((displayTool&&displayTool.name)||'Unknown');

    var assetTag = (displayTool&&displayTool.tag)
      ? '<span class="asset-tag-badge">'+escHtml(displayTool.tag)+'</span>'
      : '<span style="font-size:10px;color:#90a4ae">—</span>';

    return '<tr>'+
      '<td>'+assetTag+'</td>'+
      '<td><div style="display:flex;align-items:flex-start;gap:8px">'+toolPhotoHtml+'<div>'+toolLabel+transferNote+itemsHtml+discrepHtml+'</div></div></td>'+
      '<td>'+escHtml(c.toName||'')+'</td>'+
      '<td style="font-size:12px">'+escHtml(c.date||'')+'</td>'+
      '<td style="font-size:12px">'+escHtml(c.returnedAt||'—')+'</td>'+
      '<td style="font-size:12px">'+_woChipHtml(c)+'</td>'+
      '<td>'+statusBadge+'</td>'+
    '</tr>';
  }).join('');
}

// ---- NEW / EDIT / SAVE / DELETE TOOL ----
function newToolItem() {
  if (typeof hasPermission==='function' && !hasPermission('tool.edit')) { showToast('You do not have permission to add tools','error'); return; }
  var title = document.getElementById('tool-modal-title');
  if (title) title.textContent = 'New Tool / Asset';
  ['tool-name','tool-tag','tool-serial','tool-notes','tool-id','tool-photo-url'].forEach(function(id){
    var el=document.getElementById(id); if(el) el.value='';
  });
  var costEl=document.getElementById('tool-cost'); if(costEl) costEl.value=0;
  var catEl=document.getElementById('tool-cat'); if(catEl) catEl.value='Power Tools';
  var locEl=document.getElementById('tool-loc'); if(locEl) locEl.value='';
  var asgEl0=document.getElementById('tool-assigned'); if(asgEl0) asgEl0.value='';
  var pdEl=document.getElementById('tool-purchase-date'); if(pdEl) pdEl.value='';
  var tagEl=document.getElementById('tool-tag'); if(tagEl) tagEl.value=nextAvailableTag();
  _populateToolLocAssignLists();
  // Reset ownership
  var companyRadio = document.getElementById('tool-owner-company');
  if (companyRadio) companyRadio.checked = true;
  var ownerRow = document.getElementById('tool-owner-name-row');
  if (ownerRow) ownerRow.style.display = 'none';
  var ownerName = document.getElementById('tool-owner-name');
  if (ownerName) ownerName.value = '';
  var reqPhoto = document.getElementById('tool-require-return-photo');
  if (reqPhoto) reqPhoto.checked = false;
  // Populate owner datalist from team
  var ownerDl = document.getElementById('tool-owner-list');
  if (ownerDl) ownerDl.innerHTML = (DB.team||[]).map(function(t){ return '<option value="'+escHtml(t.name)+'">'; }).join('');
  // Reset photo preview
  var preview=document.getElementById('tool-photo-preview'); if(preview) preview.innerHTML='📷';
  var clr=document.getElementById('tool-photo-clear'); if(clr) clr.style.display='none';
  // Reset linked groups
  window._editingToolGroups=[];
  renderLinkedGroupsEditor();
  openModal('modal-tool-item');
}

function editTool(id) {
  var t=(DB.tools||[]).find(function(x){return x.id==id}); if(!t) return;
  var title=document.getElementById('tool-modal-title'); if(title) title.textContent='Edit Tool';
  function sv(eid,v){var el=document.getElementById(eid);if(el)el.value=v||'';}
  sv('tool-name',t.name); sv('tool-tag',t.tag); sv('tool-cat',t.cat||'Power Tools');
  sv('tool-loc',t.location); sv('tool-cost',t.cost||0); sv('tool-serial',t.serial);
  sv('tool-notes',t.notes); sv('tool-id',t.id); sv('tool-assigned',t.assignedTech);
  _populateToolLocAssignLists();
  var pd=document.getElementById('tool-purchase-date'); if(pd) pd.value=t.purchaseDate||'';
  // Load ownership
  var isPersonal = t.ownerType === 'personal';
  var companyR = document.getElementById('tool-owner-company');
  var personalR = document.getElementById('tool-owner-personal');
  if (companyR) companyR.checked = !isPersonal;
  if (personalR) personalR.checked = isPersonal;
  var ownerRow = document.getElementById('tool-owner-name-row');
  if (ownerRow) ownerRow.style.display = isPersonal ? 'block' : 'none';
  var ownerNameEl = document.getElementById('tool-owner-name');
  if (ownerNameEl) ownerNameEl.value = t.ownerId||'';
  var reqPhotoEl = document.getElementById('tool-require-return-photo');
  if (reqPhotoEl) reqPhotoEl.checked = t.requireReturnPhoto||false;
  var ownerDl = document.getElementById('tool-owner-list');
  if (ownerDl) ownerDl.innerHTML = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'; }).join('');
  // Load photo
  var urlEl=document.getElementById('tool-photo-url'); if(urlEl) urlEl.value=t.photoUrl||'';
  var preview=document.getElementById('tool-photo-preview');
  if(preview) preview.innerHTML=t.photoUrl?'<img src="'+escHtml(t.photoUrl)+'" style="width:100%;height:100%;object-fit:cover">':'📷';
  var clr=document.getElementById('tool-photo-clear'); if(clr) clr.style.display=t.photoUrl?'block':'none';
  // Load linked groups
  window._editingToolGroups=JSON.parse(JSON.stringify(t.linkedGroups||[]));
  renderLinkedGroupsEditor();
  openModal('modal-tool-item');
}

// (hi, 2026-11-14) Scan a physical barcode tag (McAuley/etc.) straight into the asset-tag field
// while adding/editing a tool, via the shared cross-platform scanner (ProBidScan). One scan instead
// of typing the number — the fast way to map each physical sticker to its tool. Save-time format
// validation below still applies to whatever lands here.
function scanFillToolTag() {
  if (!window.ProBidScan) { showToast('Scanner unavailable — type the tag or use the USB scanner','warning'); return; }
  ProBidScan.open({ title:'📷 Scan Asset Tag', onCode:function(code){
    var el=document.getElementById('tool-tag');
    if (el) { el.value=(code||'').trim(); try{ el.focus(); }catch(e){} }
    var dupe=(DB.tools||[]).find(function(t){ return (t.tag||'')===(code||'').trim(); });
    if (dupe) showToast('Heads up: '+(code||'').trim()+' is already on "'+(dupe.name||'')+'"','warning',3500);
  }});
}

function saveToolItem() {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  if (typeof hasPermission==='function' && !hasPermission('tool.edit')) { showToast('You do not have permission to add or edit tools','error'); return; }
  var id   = document.getElementById('tool-id').value;
  var name = document.getElementById('tool-name').value.trim();
  if (!name) { showToast('Tool name is required.','error'); return; }
  var tag  = (document.getElementById('tool-tag').value||'').trim();
  // Validate tag format
  if (tag && !/^TCSS -\d+$/.test(tag)) {
    showToast('Asset tag must be in format: TCSS -001','error'); return;
  }
  // Check for duplicate tag
  var dupe = (DB.tools||[]).find(function(t){ return t.tag===tag && t.id!==id; });
  if (dupe) { showToast('Asset tag '+tag+' already assigned to: '+dupe.name,'error'); return; }

  var data = {
    id:           id || Date.now().toString(),
    _new:         !id,   // (fix hf) brand-new tool: nothing references its temp Date.now id yet,
                         // so it must store NO legacy_id → its app-id stays its stable uuid on reload
    name:         name,
    tag:          tag,
    cat:          document.getElementById('tool-cat').value||'Other',
    location:     document.getElementById('tool-loc').value||'',
    assignedTech: (document.getElementById('tool-assigned')||{}).value||'',
    cost:         parseFloat(document.getElementById('tool-cost').value)||0,
    serial:       document.getElementById('tool-serial').value||'',
    notes:        document.getElementById('tool-notes').value||'',
    purchaseDate: document.getElementById('tool-purchase-date').value||'',
    photoUrl:     (document.getElementById('tool-photo-url')||{}).value||'',
    linkedGroups: window._editingToolGroups||[],
    ownerType:    document.getElementById('tool-owner-personal').checked ? 'personal' : 'company',
    ownerId:      (document.getElementById('tool-owner-name')||{}).value||'',
    requireReturnPhoto: (document.getElementById('tool-require-return-photo')||{}).checked||false,
    personalShareRequests: id ? ((DB.tools||[]).find(function(t){return t.id===id;})||{}).personalShareRequests||[] : [],
    createdAt:    id ? undefined : new Date().toISOString()
  };

  if (!DB.tools) DB.tools=[];
  // (build hc) PER-ROW save path (flagged). Writes this one tool as its own row with an
  // optimistic-concurrency guard, so two people editing the same tool can't silently
  // clobber. Legacy blob path remains below for when the flag is off.
  if (typeof _toolsPerRow==='function' && _toolsPerRow() && window.ToolsDB) {
    var _ex = id ? (DB.tools||[]).find(function(t){return t.id==id;}) : null;
    if (_ex) { data._uuid=_ex._uuid; data._rev=_ex._rev; }
    closeModal('modal-tool-item');
    ToolsDB.saveTool(data).then(function(res){
      if (res && res.conflict) { showToast('That tool was just changed by someone else — reloading the latest','error'); ToolsDB.load().then(function(list){ DB.tools=list; renderTools(); }); return; }
      if (res && res.error) { showToast('Save failed: '+res.error,'error'); return; }
      data._uuid = res.id;
      var ix=(DB.tools||[]).findIndex(function(t){return t.id==data.id;});
      if(ix>=0) DB.tools[ix]=data; else DB.tools.push(data);
      renderTools();
      showToast('Tool saved — '+data.tag, 'success');
    });
    return;
  }
  if (id) {
    var idx=DB.tools.findIndex(function(t){return t.id==id});
    if(idx>=0) DB.tools[idx]=data; else DB.tools.push(data);
  } else {
    DB.tools.push(data);
  }
  saveDB();
  closeModal('modal-tool-item');
  renderTools();
  showToast('Tool saved — '+data.tag, 'success');
}

async function delTool(id) {
  if (typeof hasPermission==='function' && !hasPermission('tool.edit')) { showToast('You do not have permission to delete tools','error'); return; }
  var t=(DB.tools||[]).find(function(x){return x.id==id}); if(!t) return;
  var active=(DB.toolCheckouts||[]).find(function(c){ return c.toolId===id && !c.returnedAt && !c.isGroupSplit; });
  if(active){showToast('Cannot delete — checked out to '+active.toName+'. Return it first.','error');return;}
  if (!(await showConfirm('Delete '+t.name+' ('+t.tag+')? This cannot be undone.', { title:'Delete', okLabel:'Delete', danger:true }))) return;   // r370: in-app dialog
  DB.tools=DB.tools.filter(function(x){return x.id!=id});
  saveDB(); renderTools();
}

// ---- CHECKOUT / CHECKIN ----
function checkoutTool(toolId) {
  if (typeof hasPermission==='function' && !hasPermission('tool.checkout')) { showToast('You do not have permission to check out tools','error'); return; }
  var tool=(DB.tools||[]).find(function(t){return t.id==toolId}); if(!tool) return;
  // Show flag warning if tool has unresolved issues
  var openFlags = (tool.flags||[]).filter(function(f){ return !f.resolved; });
  var flagWarningHtml = '';
  if (openFlags.length > 0) {
    flagWarningHtml = '<div style="background:#fff3e0;border:1px solid #ffcc02;border-radius:8px;padding:10px;margin-bottom:14px">'+
      '<div style="font-weight:700;color:#e65100;font-size:13px">⚠ This tool has '+openFlags.length+' unresolved issue'+(openFlags.length>1?'s':'')+':</div>'+
      '<ul style="margin:4px 0 0 16px;padding:0;font-size:12px;color:#555">'+
      openFlags.map(function(f){
        return '<li><strong>'+escHtml(f.item)+'</strong>: '+escHtml(f.type)+(f.note?' — '+escHtml(f.note):'')+'</li>';
      }).join('')+
      '</ul>'+
      '<div style="font-size:11px;color:#90a4ae;margin-top:4px">Back office can resolve these flags in the tool\'s edit screen.</div>'+
    '</div>';
  }
  // (fix hj) Checkout recipients come from the ACTIVE Team roster, and the option VALUE is the
  // roster member id — so a checkout binds to a real roster record, not a loose name string.
  var teamOpts = (DB.team||[]).filter(function(m){ return m.active!==false && m.is_active!==false; }).map(function(m){
    return '<option value="'+escHtml(m.id)+'">'+escHtml(m.name)+'</option>';
  }).join('');
  // (feat hk) optional Work Order link — active (New / Scheduled / all Open) work orders, via the
  // authoritative open-status model (_getActiveWOsAsJobs excludes Billed/Invoiced/Void/No-Charge/etc).
  // Newest first. The checkout can also be left unlinked (the blank "optional" default option).
  var _activeWOs = (typeof _getActiveWOsAsJobs==='function') ? _getActiveWOsAsJobs().slice() : [];
  _activeWOs.sort(function(a,b){ return String(b.woNumber||'').localeCompare(String(a.woNumber||''), undefined, {numeric:true}); });
  var woOpts = _activeWOs.map(function(w){
    var lbl = (w.woNumber||w.id) + ((w.customerName||w.customer) ? ' — '+(w.customerName||w.customer) : '') + (w.status ? ' ['+w.status+']' : '');
    return '<option value="'+escHtml(w.id)+'">'+escHtml(lbl)+'</option>';
  }).join('');
  var today = new Date(); var ret = new Date(today); ret.setDate(ret.getDate()+7);
  var retStr = ret.toISOString().split('T')[0];

  // Build linked groups section
  var groupsHtml = '';
  var _heldBy = {}; _toolHeldParts(tool.id).forEach(function(h){ _heldBy[h.groupId] = h.holder; });   // r532: parts still out with someone
  if ((tool.linkedGroups||[]).length > 0) {
    var _reqN = (tool.linkedGroups||[]).filter(function(g){return g.mode==='required';}).length;
    var _optN = (tool.linkedGroups||[]).length - _reqN;
    groupsHtml = '<div style="margin-top:14px"><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:6px">PACKING CHECKLIST'+
      '<span style="font-weight:600;color:#90a4ae;margin-left:6px">'+_reqN+' required \u00b7 '+_optN+' optional</span></label>'+
      '<div style="background:#f8f9fa;border-radius:8px;padding:10px">'+
      tool.linkedGroups.map(function(g){
        var req = g.mode === 'required';
        var badge = req
          ? '<span style="background:#c62828;color:#fff;border-radius:6px;padding:1px 7px;font-size:10px;font-weight:700">REQUIRED</span>'
          : '<span style="background:#e65100;color:#fff;border-radius:6px;padding:1px 7px;font-size:10px;font-weight:700">OPTIONAL</span>';
        var photoHtml = g.photoUrl
          ? photoThumb(g.photoUrl, g.label, 40)
          : '<div style="width:40px;height:40px;background:#e8eaf6;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">📦</div>';
        return '<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #e8e8e8'+(req?'':';opacity:.92')+'">'+
          '<input type="checkbox" id="cog-'+escHtml(g.id)+'"'+(req?' checked disabled':'')+(_heldBy[g.id]?' disabled':'')+' style="width:16px;height:16px;flex-shrink:0;accent-color:'+(req?'#c62828':'#1565c0')+'">'+
          photoHtml+
          '<div style="flex:1">'+
            '<div style="font-weight:700;font-size:13px">'+escHtml(g.label)+'</div>'+
            (_heldBy[g.id]?'<div style="font-size:11px;color:#c62828;font-weight:700">Out with '+escHtml(_heldBy[g.id])+' — can\'t be checked out until it comes back</div>':'')+
            (g.description?'<div style="font-size:11px;color:#546e7a">'+escHtml(g.description)+'</div>':'')+
          '</div>'+
          badge+'</div>';
      }).join('')+
      '<p style="font-size:11px;color:#90a4ae;margin-top:6px">Required items are locked in and always go. Optional items start <strong>unchecked</strong> \u2014 tick only what you\'re actually taking.</p>'+
    '</div></div>';
  }

  // Photo header
  var photoHtml = tool.photoUrl
    ? '<img src="'+escHtml(tool.photoUrl)+'" style="width:44px;height:44px;object-fit:cover;border-radius:8px">'
    : '<span style="font-size:28px">🔧</span>';

  // Build and open a simple inline modal using the existing modal system
  // We'll reuse modal-tool-item's body approach but for checkout
  var modalId = 'modal-tool-co-dyn';
  var existing = document.getElementById(modalId);
  if (existing) existing.remove();
  var div = document.createElement('div');
  div.className = 'modal-overlay'; div.id = modalId; div.style.display='flex';
  div.innerHTML =
    '<div class="modal-box">'+
      '<div class="modal-head"><h3>Check Out Tool</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        flagWarningHtml+
        '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:14px;display:flex;align-items:center;gap:10px">'+
          photoHtml+
          '<div><div style="font-weight:800;font-size:15px">'+escHtml(tool.name)+'</div>'+
          '<span class="asset-tag-badge">'+escHtml(tool.tag||'Untagged')+'</span>'+
          ' <span style="font-size:12px;color:#546e7a">'+escHtml(tool.cat||'')+(tool.location?' · '+escHtml(tool.location):'')+'</span></div>'+
        '</div>'+
        '<div class="form-row cols2">'+
          '<div><label>Checked Out To *</label>'+
            (_toolActForOthers()
              ? '<select id="tool-co-to" required><option value="">— Select team member (required) —</option>'+teamOpts+'</select>'
              : '<input id="tool-co-to" value="'+escHtml(_toolMyName())+'" readonly title="Field techs can only check out tools to themselves" style="background:#f1f5f9;color:#546e7a">')+
          '</div>'+
          '<div><label>Expected Return</label>'+
            '<input id="tool-co-ret" type="date" value="'+retStr+'"></div>'+
        '</div>'+
        '<div style="margin-top:10px"><label>Work Order</label>'+
          '<input id="tool-co-wo-search" placeholder="🔍 Filter by WO # or customer…" oninput="_toolWoFilter(this.value)" style="margin-bottom:4px">'+
          '<select id="tool-co-wo"><option value="">— Optional: not tied to a work order —</option>'+woOpts+'</select></div>'+
        '<div style="margin-top:10px"><label>Job / Purpose <span style="font-weight:400;color:#90a4ae">(optional note)</span></label><input id="tool-co-job" placeholder="Job name or purpose (optional)"></div>'+
        groupsHtml+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\''+modalId+'\').remove()">Cancel</button>'+
        '<button class="btn btn-success" onclick="saveCheckoutModal(\''+toolId+'\',\''+modalId+'\')">✓ Check Out</button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(div);
}

async function saveCheckoutModal(toolId, modalId) {if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  var tool = (DB.tools||[]).find(function(t){ return t.id==toolId; }); if(!tool) return;
  // (fix hj, 2026-11-14) HARD RULE — a tool can NEVER be checked out to no one. It must be assigned
  // to a real person on the ACTIVE Team roster. Office picks from the roster (select value = roster
  // member id); a field tech is resolved to their OWN roster record (by email, then name). No roster
  // match → no checkout, with a clear message. This is the single save path for BOTH the tool list
  // and the scanner, so every checkout route is covered here.
  var member;
  if (_toolActForOthers()) {
    member = _tlTeamByAny((document.getElementById('tool-co-to')||{}).value||'');
    if (!member) { showToast('Pick who is taking this tool — a checkout must be assigned to someone on the Team roster.','error'); return; }
  } else {
    member = _tlTeamByAny(_tlEmail()) || _tlTeamByAny(_toolMyName());   // techs: themselves, must be on the roster
    if (!member) { showToast('You are not on the Team roster yet — ask the office to add you before checking out tools.','error'); return; }
  }
  var toName = (member.name||'').trim();
  if (!toName) { showToast('That roster person has no name set — fix their Team roster entry first.','error'); return; }
  var _heldNow = {}; _toolHeldParts(tool.id).forEach(function(h){ _heldNow[h.groupId] = h.holder; });   // r532: never hand out a part someone still holds
  var groupsIncluded = (tool.linkedGroups||[]).map(function(g){
    var cb = document.getElementById('cog-'+g.id);
    return { groupId:g.id, label:g.label, included: !_heldNow[g.id] && (g.mode==='required'||(cb&&cb.checked)), mode:g.mode };
  });
  // Packing reminder (Settings → Tool Custody → "Remind when optional items are skipped").
  // Soft nudge only when there ARE optional items and the tech ticked NONE of them.
  if (_toolCustodyCfg().remindSkippedOptional) {
    var _optG = (tool.linkedGroups||[]).filter(function(g){ return g.mode!=='required' && !_heldNow[g.id]; });
    var _skip = _optG.filter(function(g){ var cb=document.getElementById('cog-'+g.id); return !(cb&&cb.checked); });
    if (_optG.length && _skip.length===_optG.length) {
      var _names = _skip.map(function(g){ return '\u2022 '+g.label; }).join('\n');
      if (!(await showConfirm('Packing reminder \u2014 you didn\'t add any of the optional items for this tool:\n\n'+_names+'\n\nThese are just reminders, not required. Check out without them?', { title:'Please confirm', okLabel:'OK' }))) return;   // r370: in-app dialog
    }
  }
  // (feat hk) optional Work Order link resolved from the dropdown (job_id stays null in the DB — a
  // WO id is text, not a jobs-FK uuid, so it's safe; the link rides in woId/woNumber/woCustomer).
  var _woId = (document.getElementById('tool-co-wo')||{}).value||'';
  var _woJob = (_woId && typeof _getActiveWOsAsJobs==='function') ? _getActiveWOsAsJobs().find(function(w){ return w.id===_woId; }) : null;
  var _freeJob = (document.getElementById('tool-co-job')||{}).value||'';
  var _jobName = _woJob ? ((_woJob.woNumber||'') + ((_woJob.customerName||_woJob.customer) ? ' — '+(_woJob.customerName||_woJob.customer) : '')) : _freeJob;
  if (!DB.toolCheckouts) DB.toolCheckouts=[];
  var _newCo = {
    id:             Date.now().toString(),
    toolId:         toolId,
    // NOTE (fix hj2): do NOT set checkedOutToId to the team-roster id — tool_checkouts.checked_out_to_id
    // is a FK to profiles(id) (login users), and many roster people have no login profile, so a roster
    // id there fails the FK and silently drops the whole checkout. The enforced roster NAME (below) is
    // the record of who has it; checked_out_to_id stays null, exactly as every prior checkout.
    toName:         toName.trim(),
    jobName:        _jobName,
    jobPurpose:     _woJob ? _freeJob : undefined,
    woId:           _woJob ? _woJob.id : undefined,
    woNumber:       _woJob ? (_woJob.woNumber||'') : undefined,
    woCustomer:     _woJob ? (_woJob.customerName||_woJob.customer||'') : undefined,
    date:           getTodayISO(),
    expectedReturn: (document.getElementById('tool-co-ret')||{}).value||'',
    returnedAt:     null,
    status:         'checked_out',
    groupsIncluded: groupsIncluded
  };
  DB.toolCheckouts.push(_newCo);
  saveDB(); _coPersist(_newCo);
  var m = document.getElementById(modalId); if(m) m.remove();
  renderTools();
  showToast((tool.tag||tool.name)+' checked out to '+toName.trim(),'success');
}

// r533: one thumbnail for tool/part rows in the hand-off and return windows (same look as the accept window).
function _toolPieceThumb(photoUrl, label, isTool) {
  var n = isTool ? 34 : 30;
  if (photoUrl && typeof photoThumb==='function') return photoThumb(photoUrl, label, n, 'border-radius:7px;flex-shrink:0');
  return '<span style="width:'+n+'px;height:'+n+'px;background:'+(isTool?'#e3eaf6':'#eef0f5')+';border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:'+(isTool?18:15)+'px;flex-shrink:0">'+(isTool?'🔧':'📦')+'</span>';
}
// r533: what this return brings back — the tool + its included parts, or only the parts for a parts-only record.
function _toolReturnPiecesHtml(tool, co) {
  var groups = (tool&&tool.linkedGroups)||[];
  var parts = (co.groupsIncluded||[]).filter(function(g){ return g.included; });
  var rows = [];
  if (!co.isGroupSplit) rows.push('<div style="display:flex;align-items:center;gap:10px;padding:7px 12px">'+_toolPieceThumb(tool&&tool.photoUrl,(tool&&tool.name)||'',true)+'<span style="flex:1;font-size:13px;font-weight:700">'+escHtml((tool&&tool.name)||'Tool')+'</span></div>');
  parts.forEach(function(g){
    var tg = groups.find(function(x){ return x.id===g.groupId; })||{};
    rows.push('<div style="display:flex;align-items:center;gap:10px;padding:7px 12px;border-top:1px solid #f2f4f8">'+_toolPieceThumb(tg.photoUrl,g.label,false)+'<span style="flex:1;font-size:13px">'+escHtml(g.label)+'</span>'+
      (g.mode==='required'?'<span style="background:#c62828;color:#fff;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700">REQUIRED</span>':'<span style="background:#e8820c;color:#fff;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700">OPTIONAL</span>')+'</div>');
  });
  if (rows.length < 2 && !co.isGroupSplit) return '';   // a plain tool with no parts — the header already says it
  return '<div style="font-size:11px;color:#607d8b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin:2px 0 6px">Bring back all '+rows.length+' item'+(rows.length===1?'':'s')+'</div>'+
    '<div style="border:1px solid #e6e9ef;border-radius:10px;overflow:hidden;margin-bottom:14px;max-height:200px;overflow-y:auto">'+rows.join('')+'</div>';
}

function checkinTool(checkoutId) {
  var co=(DB.toolCheckouts||[]).find(function(c){return c.id==checkoutId}); if(!co) return;
  if (!_toolCanActOn(co)) { showToast('Only '+(co.toName||'the person holding it')+' or the office can return this tool.','error',4500); return; }   // r532
  var tool=(DB.tools||[]).find(function(t){return t.id==co.toolId});
  var toolName = tool ? tool.name : 'tool';
  var toolTag  = tool ? (tool.tag||'Untagged') : '';
  var _selfCI  = _toolCustodyCfg().selfCheckin;   // (gs) allow after-hours self check-in?
  // r492: only someone with "Inspect Returned Tools" may verify on the spot — a tech returning his own tool no longer gets
  // "Verify Now" pre-selected with himself as the verifier (story test 12/13); he submits it for the office to inspect.
  var _canVerify = (typeof hasPermission!=='function') || hasPermission('tool.inspect');
  var _showLater = _selfCI || !_canVerify;

  // Build dynamic return modal
  var modalId = 'modal-tool-ret-dyn';
  var existing = document.getElementById(modalId); if(existing) existing.remove();
  var div = document.createElement('div');
  div.className = 'modal-overlay'; div.id = modalId; div.style.display = 'flex';
  div.innerHTML =
    '<div class="modal-box">'+
      '<div class="modal-head"><h3>Return Tool</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:14px">'+
          '<div style="font-weight:800;font-size:15px">'+escHtml(toolName)+'</div>'+
          '<span class="asset-tag-badge">'+escHtml(toolTag)+'</span>'+
          ' <span style="font-size:12px;color:#546e7a">Currently assigned to '+escHtml(co.toName||'')+'.</span>'+
        '</div>'+
        _toolReturnPiecesHtml(tool, co)+   // r533: show every piece being returned, with its photo
        '<div style="display:grid;grid-template-columns:'+((_canVerify&&_showLater)?'1fr 1fr':'1fr')+';gap:10px;margin-bottom:14px">'+
          (_canVerify ?
          '<div id="ret-opt-now" onclick="selectReturnOpt(\'now\')" style="border:2px solid #1565c0;background:#e3f2fd;border-radius:10px;padding:14px;cursor:pointer">'+
            '<div style="font-weight:800;font-size:14px;color:#1565c0">Verify Now</div>'+
            '<div style="font-size:11px;color:#546e7a;margin-top:4px">Office verifies immediately and closes the custody record.</div>'+
          '</div>' : '')+
          (_showLater ?
          '<div id="ret-opt-later" onclick="selectReturnOpt(\'later\')" style="border:2px solid '+(_canVerify?'#e0e0e0':'#1565c0;background:#e3f2fd')+';border-radius:10px;padding:14px;cursor:pointer">'+
            '<div style="font-weight:800;font-size:14px">Verify Later (self check-in)</div>'+
            '<div style="font-size:11px;color:#546e7a;margin-top:4px">Submit return now, move to Pending Verify for office review.</div>'+
          '</div>' : '')+
        '</div>'+
        '<div id="ret-now-fields"'+(_canVerify?'':' style="display:none"')+'>'+
          '<label>Verifier Name *</label>'+
          '<input id="ret-verifier" value="'+escHtml(_toolMyName())+'"'+(_toolActForOthers()?'':' readonly title="Locked to your own name" style="background:#f1f5f9;color:#546e7a"')+'>'+
        '</div>'+
        '<div id="ret-later-fields"'+(_canVerify?' style="display:none"':'')+'>'+
          '<label>Submitted By *</label><input id="ret-submitter" value="'+escHtml(_toolMyName())+'"'+(_toolActForOthers()?' placeholder="Person dropping it off"':' readonly title="Locked to your own name" style="background:#f1f5f9;color:#546e7a"')+'>'+
          '<div style="margin-top:10px"><label>Drop-Off Location / Note</label>'+
          '<input id="ret-dropoff" placeholder="Front office / shop shelf"></div>'+
        '</div>'+
        '<input type="hidden" id="ret-co-id" value="'+escHtml(checkoutId)+'">'+
        '<input type="hidden" id="ret-opt" value="'+(_canVerify?'now':'later')+'">'+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\''+modalId+'\').remove()">Cancel</button>'+
        '<button class="btn btn-success" onclick="confirmReturn(\''+modalId+'\')">Confirm Return</button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(div);
}

function selectReturnOpt(opt) {
  document.getElementById('ret-opt').value = opt;
  var nowCard = document.getElementById('ret-opt-now');
  var latCard = document.getElementById('ret-opt-later');
  var nowF    = document.getElementById('ret-now-fields');
  var latF    = document.getElementById('ret-later-fields');
  if (!nowCard || !latCard) return;   // r492: only one choice shown
  if (opt === 'now') {
    nowCard.style.border='2px solid #1565c0'; nowCard.style.background='#e3f2fd';
    latCard.style.border='2px solid #e0e0e0'; latCard.style.background='';
    nowF.style.display='block'; latF.style.display='none';
  } else {
    latCard.style.border='2px solid #1565c0'; latCard.style.background='#e3f2fd';
    nowCard.style.border='2px solid #e0e0e0'; nowCard.style.background='';
    nowF.style.display='none'; latF.style.display='block';
  }
}

function confirmReturn(modalId) {
  var coId = (document.getElementById('ret-co-id')||{}).value||'';
  var opt  = (document.getElementById('ret-opt')||{}).value||'now';
  if (opt === 'now' && typeof hasPermission==='function' && !hasPermission('tool.inspect')) opt = 'later';   // r492
  var co   = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var now  = getTodayISO();

  if (opt === 'now') {
    // Close this modal and open the full per-item inspection
    // Mark as pending_verify temporarily so verifyToolReturn can find it
    co.status            = 'pending_verify';
    co.returnedAt        = now;
    co.returnSubmittedAt = new Date().toISOString();   // r492: the moment, not midnight (was the date only)
    co.returnSubmittedBy = !_toolActForOthers() ? _toolMyName() : ((document.getElementById('ret-verifier')||{}).value||_toolMyName()||'Office');
    co.dropoffLocation   = 'Direct verify';
    saveDB(); _coPersist(co);
    var m = document.getElementById(modalId); if(m) m.remove();
    // Open inspection modal immediately
    verifyToolReturn(coId);
  } else {
    var submitter = !_toolActForOthers() ? _toolMyName() : ((document.getElementById('ret-submitter')||{}).value||'').trim();
    if (!submitter) { showToast('Please enter who is dropping it off','error'); return; }
    co.returnedAt         = now;
    co.status             = 'pending_verify';
    co.returnSubmittedAt  = new Date().toISOString();   // r492
    co.returnSubmittedBy  = submitter;
    co.dropoffLocation    = (document.getElementById('ret-dropoff')||{}).value||'';
    showToast((tool&&tool.tag||'Tool')+' return submitted — pending verification','info');
    saveDB(); _coPersist(co);
    var m = document.getElementById(modalId); if(m) m.remove();
    renderTools();
  }
}

// ---- TRANSFER ----
// ============================================================
// FORMAL FIELD HAND-OFF (build gv) — a transfer is a two-party handshake,
// not a one-way push. Responsibility only moves when the receiver
// affirmatively accepts; until then the tool stays the sender's (state
// `pendingTransfer` on the sender's checkout). An office/manager/owner can
// broker a reassignment as a clearly-labeled exception.
//   • sendTransferRequest  — sender proposes; tool enters "Transfer pending".
//   • openAcceptTransfer / confirmAcceptTransfer — receiver accepts (parts
//                            present + accept responsibility); custody moves.
//   • disputeTransfer      — receiver rejects; bounces back to sender, flags office.
//   • cancelTransferRequest— sender withdraws a pending request.
//   • brokerTransfer       — office forces the move, recorded as brokered.
//   • confirmTransfer      — legacy one-way move (only when acceptance is OFF).
// Config: Settings → Inventory → Tool Custody.
// ============================================================

// Read which linked groups travel vs stay from the transfer modal's checkboxes.
function _readTransferGroups(co) {
  var travel=[], stay=[];
  (co.groupsIncluded||[]).filter(function(g){ return g.included; }).forEach(function(g){
    var cb = document.getElementById('trg-'+g.groupId);
    var travels = g.mode==='required' || (cb&&cb.checked);
    (travels?travel:stay).push({ groupId:g.groupId, label:g.label, included:true, mode:g.mode });
  });
  return { travel:travel, stay:stay };
}

// The actual custody move. Closes the sender's checkout, opens the receiver's
// (stamped with the trail in `meta`), and splits off any parts left behind.
function _executeTransferMove(co, tool, toName, travelGroups, stayGroups, note, meta) {
  var now = getTodayISO();
  meta = meta || {};
  if (co.pendingTransfer) delete co.pendingTransfer;
  co.returnedAt     = now;
  co.status         = 'verified';
  co.transferredTo  = toName;
  co.groupsIncluded = travelGroups.map(function(g){ return Object.assign({}, g, {included:true}); });
  var _recvCo = {
    id:              Date.now().toString(),
    toolId:          co.toolId,
    toName:          toName,
    jobName:         co.jobName||'',
    woId:            co.woId||'',            // r493: the work-order link travels with the tool (was dropped on hand-off)
    woNumber:        co.woNumber||'',
    woCustomer:      co.woCustomer||'',
    date:            now,
    expectedReturn:  co.expectedReturn||'',
    notes:           note||'',
    status:          'checked_out',
    returnedAt:      null,
    groupsIncluded:  travelGroups,
    transferredFrom: co.toName||'',
    transferMode:    meta.mode||'peer',       // 'peer' (accepted) | 'brokered' | 'oneway'
    acceptedBy:      meta.acceptedBy||'',
    acceptedAt:      meta.acceptedAt||'',
    brokeredBy:      meta.brokeredBy||'',
    brokeredAt:      meta.brokeredAt||'',
    approvedBy:      meta.approvedBy||'',
    acceptCondition: meta.condition||'',
    transferPriorCoId: co.id
  };
  DB.toolCheckouts.push(_recvCo);
  var _splitCo = null;
  if (stayGroups && stayGroups.length > 0) {
    _splitCo = {
      id:              (Date.now()+1).toString(),
      toolId:          co.toolId,            // (ib) real tool id — the synthetic "_groups" id is gone;
      toName:          co.toName||'',        //       isGroupSplit keeps it out of active-holder lookups
      jobName:         co.jobName||'',
      date:            now,
      expectedReturn:  co.expectedReturn||'',
      notes:           'Group split from hand-off to '+toName+' — these items remain with '+co.toName,
      status:          'checked_out',
      returnedAt:      null,
      groupsIncluded:  stayGroups,
      isGroupSplit:    true,
      splitFromToolId: co.toolId,
      splitFromTool:   tool ? (tool.name||'') : ''
    };
    DB.toolCheckouts.push(_splitCo);
  }
  saveDB();
  _coPersist(co); _coPersist(_recvCo); if (_splitCo) _coPersist(_splitCo);
  return stayGroups ? stayGroups.length : 0;
}

// Drop pending transfers that have sat past their expiry back to the sender.
function _sweepExpiredTransfers() {
  var now = Date.now(), changed = false;
  (DB.toolCheckouts||[]).forEach(function(c){
    if (c.pendingTransfer && c.pendingTransfer.expiresAt && c.pendingTransfer.expiresAt < now) {
      c.transferExpiredNote = 'Hand-off to '+(c.pendingTransfer.to||'')+' expired unaccepted on '+getTodayISO();
      delete c.pendingTransfer; changed = true; _coPersist(c);
    }
  });
  if (changed) { try{ saveDB(); }catch(e){} }
}

function openTransferModal(toolId) {
  if (typeof hasPermission==='function' && !hasPermission('tool.transfer')) { showToast('You do not have permission to transfer tools','error'); return; }
  var tool = (DB.tools||[]).find(function(t){ return t.id==toolId; }); if(!tool) return;
  var co   = (DB.toolCheckouts||[]).find(function(c){ return c.toolId===toolId && !c.returnedAt && c.status !== 'pending_verify' && !c.isGroupSplit; }); if(!co) return;
  if (co.pendingTransfer) { showToast('A hand-off to '+co.pendingTransfer.to+' is already pending','info'); return; }
  if (!_toolCanActOn(co)) { showToast('Only '+(co.toName||'the person holding it')+' or the office can hand this tool off.','error',4500); return; }   // r532
  var cfg = _toolCustodyCfg();
  var teamOpts = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>'; }).join('');
  var groupsHtml = '';
  if ((co.groupsIncluded||[]).filter(function(g){return g.included;}).length > 0) {
    groupsHtml = '<div style="margin-top:12px"><label style="font-size:12px;font-weight:700;color:#546e7a">WHICH PIECES TRAVEL WITH THIS HAND-OFF?</label>'+
      '<div style="background:#f8f9fa;border-radius:8px;padding:10px;margin-top:6px">'+
      co.groupsIncluded.filter(function(g){return g.included;}).map(function(g){
        var req = g.mode === 'required';
        return '<div style="display:flex;align-items:center;gap:8px;padding:5px 0">'+
          '<input type="checkbox" id="trg-'+escHtml(g.groupId)+'"'+(req?' checked disabled':' checked')+' style="width:15px;height:15px">'+
          _toolPieceThumb(((tool.linkedGroups||[]).find(function(x){return x.id===g.groupId;})||{}).photoUrl, g.label, false)+   // r533: photo
          '<span style="font-weight:600;font-size:13px;flex:1">'+escHtml(g.label)+'</span>'+
          (req?'<span style="background:#c62828;color:#fff;border-radius:6px;padding:1px 6px;font-size:10px">REQUIRED</span>':
               '<span style="background:#e65100;color:#fff;border-radius:6px;padding:1px 6px;font-size:10px">OPTIONAL</span>')+
        '</div>';
      }).join('')+'</div></div>';
  }
  var footer;
  if (!cfg.transferRequireAccept) {
    footer = '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\'modal-tool-tr-dyn\').remove()">Cancel</button>'+
             '<button class="btn btn-primary" onclick="confirmTransfer(\'modal-tool-tr-dyn\')">Transfer</button>';
  } else {
    footer = '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\'modal-tool-tr-dyn\').remove()">Cancel</button>'+
             (( _isOfficeRole() && cfg.allowBrokered) ? '<button class="btn btn-outline btn-sm" onclick="brokerTransfer(\'modal-tool-tr-dyn\')" title="Manager/office override — use only when the receiver cannot accept on their own device (no service, phone not with them, broken). Recorded as a forced hand-off, not receiver-accepted.">⚙ Force Hand-Off (override)</button>' : '')+
             '<button class="btn btn-success" onclick="sendTransferRequest(\'modal-tool-tr-dyn\',false)">📨 Send Hand-Off Request</button>';
  }
  var modalId = 'modal-tool-tr-dyn';
  var existing = document.getElementById(modalId); if(existing) existing.remove();
  var div = document.createElement('div');
  div.className = 'modal-overlay'; div.id = modalId; div.style.display='flex';
  div.innerHTML =
    '<div class="modal-box">'+
      '<div class="modal-head"><h3>Hand Off Tool</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:14px;display:flex;gap:10px;align-items:center">'+_toolPieceThumb(tool.photoUrl,tool.name,true)+'<div>'+   // r533: photo
          '<div style="font-weight:800">'+escHtml(tool.name)+'</div>'+
          '<span class="asset-tag-badge">'+escHtml(tool.tag||'Untagged')+'</span>'+
          ' <span style="font-size:12px;color:#546e7a">Currently with: '+escHtml(co.toName||'')+'</span>'+
        '</div></div>'+
        (cfg.transferRequireAccept?'<div style="font-size:12px;color:#607d8b;margin-bottom:8px">The receiver gets a notification and must <strong>accept</strong> it on their own device before responsibility moves. Until then, <strong>'+escHtml(co.toName||'')+'</strong> stays responsible.</div>':'')+
        '<label>Hand Off To *</label>'+
        '<input id="tr-to" list="tr-team" placeholder="Receiving technician">'+
        '<datalist id="tr-team">'+teamOpts+'</datalist>'+
        '<div style="margin-top:10px"><label>Reason / Note</label>'+
        '<input id="tr-note" placeholder="Field handoff, job change..."></div>'+
        groupsHtml+
        '<input type="hidden" id="tr-tool-id" value="'+escHtml(toolId)+'">'+
        '<input type="hidden" id="tr-co-id" value="'+escHtml(co.id)+'">'+
      '</div>'+
      '<div class="modal-foot">'+footer+'</div>'+
    '</div>';
  document.body.appendChild(div);
}

// Ping a team member's notification bell about a tool hand-off (mirrors the
// work-order assignment notifications — inserts into wt_notifications for their user).
function _notifyToolHandoff(toName, title, message, refId) {
  try {
    if (typeof _sb === 'undefined' || !_sb || !toName) return;
    // r492: no device carries a login id on the staff list (member.userId was never set), so the hand-off alert
    // silently went nowhere while the sender was told "they've been notified" (story test 12/13). Look the
    // receiver's login up by name through list_assignable_people (the same read-only list the pickers use).
    var member = (DB.team||[]).find(function(m){ return m.name===toName; });
    var _send = function(uid){
      if (!uid) { console.warn('[tool handoff notif] no login found for', toName); return; }
      _sb.from('wt_notifications').insert({
      user_id: uid, user_name: toName,
      type: 'tool_handoff', title: title, message: message, project_id: null,
      ref_module: 'tool',   // r276 — deep-link the bell to the Tools page
      ref_id: refId || null // r316 — 'accept:<checkout>' opens Accept Transfer; a tool id opens that tool
      }).then(function(r){ if (r && r.error) console.warn('[tool handoff notif]', r.error.message); }, function(e){ console.warn('[tool handoff notif]', e&&e.message); });
    };
    if (member && member.userId) { _send(member.userId); return; }
    var _nm = String(toName).trim().toLowerCase();
    _sb.rpc('list_assignable_people').then(function(r){
      var p = ((r && r.data) || []).find(function(x){ return String(x.full_name||'').trim().toLowerCase() === _nm; });
      _send(p && p.id);
    }, function(e){ console.warn('[tool handoff notif]', e&&e.message); });
  } catch(e) { console.warn('[tool handoff notif]', e&&e.message); }
}

// Sender proposes a hand-off → tool enters "Transfer pending"; sender stays responsible.
function sendTransferRequest(modalId, acceptNow) {
  var coId   = (document.getElementById('tr-co-id')||{}).value||'';
  var toName = ((document.getElementById('tr-to')||{}).value||'').trim();
  if (!toName) { showToast('Please enter who is receiving this tool','error'); return; }
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co) return;
  if (toName === co.toName) { showToast('That tool is already with '+toName,'error'); return; }
  var grp = _readTransferGroups(co);
  var cfg = _toolCustodyCfg();
  co.pendingTransfer = {
    to: toName,
    by: (co.toName)||'',
    byUser: (_currentUser&&_currentUser.full_name)||'',
    at: getTodayISO(),
    travel: grp.travel,
    stay: grp.stay,
    note: (document.getElementById('tr-note')||{}).value||'',
    expiresAt: Date.now() + (cfg.transferExpiryHours*3600*1000)
  };
  try{ saveDB(); }catch(e){} _coPersist(co);
  var _tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var _tname = (_tool && ((_tool.tag?_tool.tag+' \u00b7 ':'')+(_tool.name||'Tool'))) || 'A tool';
  var _from = (co.toName)||((_currentUser&&_currentUser.full_name)||'');
  _notifyToolHandoff(toName, 'A tool is being handed to you',
    _tname+' from '+_from+' \u2014 open Tools to accept or dispute.', 'accept:'+co.id);
  var m = document.getElementById(modalId); if(m) m.remove();
  if (acceptNow) { openAcceptTransfer(co.id); }
  else { showToast('Hand-off request sent to '+toName+' \u2014 they\'ve been notified to accept it','info',4500); if(typeof renderTools==='function') renderTools(); }
}

function cancelTransferRequest(coId) {
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co||!co.pendingTransfer) return;
  var to = co.pendingTransfer.to;
  delete co.pendingTransfer;
  try{ saveDB(); }catch(e){} _coPersist(co);
  if(typeof renderTools==='function') renderTools();
  showToast('Hand-off request to '+to+' canceled','info');
}

// Receiver's acceptance step — parts present + explicit acceptance of responsibility.
function openAcceptTransfer(coId) {
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co||!co.pendingTransfer) return;
  var pt = co.pendingTransfer;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var toolGroups = (tool&&tool.linkedGroups)||[];
  function _thumb(photoUrl,label,isTool){
    if (photoUrl && typeof photoThumb==='function') return photoThumb(photoUrl,label,isTool?34:30,'border-radius:7px;flex-shrink:0');
    return '<span style="width:'+(isTool?34:30)+'px;height:'+(isTool?34:30)+'px;background:'+(isTool?'#e3eaf6':'#eef0f5')+';border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:'+(isTool?18:15)+'px;flex-shrink:0">'+(isTool?'🔧':'📦')+'</span>';
  }
  var parts = (pt.travel||[]);
  var partsHtml =
    '<div style="font-size:11px;color:#607d8b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin:2px 0 6px">Confirm all '+(parts.length+1)+' items are present</div>'+
    '<div style="border:1px solid #e6e9ef;border-radius:10px;overflow:hidden;margin-bottom:14px">'+
      '<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#eef3fb;border-bottom:1px solid #e6e9ef">'+
        _thumb(tool&&tool.photoUrl,(tool&&tool.name)||'',true)+
        '<span style="font-weight:800;font-size:14px;flex:1">'+escHtml((tool&&tool.name)||'Tool')+'</span>'+
        '<span class="asset-tag-badge">'+escHtml((tool&&tool.tag)||'—')+'</span>'+
      '</div>'+
      '<div style="max-height:180px;overflow-y:auto">'+
        (parts.length ? parts.map(function(g){
          var req=g.mode==='required'; var tg=toolGroups.find(function(x){return x.id===g.groupId;})||{};
          return '<div style="display:flex;align-items:center;gap:10px;padding:7px 12px;border-top:1px solid #f2f4f8">'+
            _thumb(tg.photoUrl,g.label,false)+
            '<span style="flex:1;font-size:13px">'+escHtml(g.label)+'</span>'+
            (req?'<span style="background:#c62828;color:#fff;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700">REQUIRED</span>':'<span style="background:#e8820c;color:#fff;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700">OPTIONAL</span>')+
          '</div>';
        }).join('') : '<div style="padding:10px 12px;font-size:12px;color:#90a4ae">Tool only — no extra parts.</div>')+
      '</div>'+
    '</div>';
  var modalId = 'modal-tool-acc-dyn';
  var existing = document.getElementById(modalId); if(existing) existing.remove();
  var div = document.createElement('div');
  div.className='modal-overlay'; div.id=modalId; div.style.display='flex';
  div.innerHTML =
    '<div class="modal-box">'+
      '<div class="modal-head"><h3>Accept Hand-Off</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        '<div style="background:#eaf4ff;border:1px solid #b6d8ff;border-radius:8px;padding:10px;margin-bottom:12px;font-size:12px;color:#17496b">'+
          '<strong>'+escHtml(pt.by||'A tech')+'</strong> is handing this tool to <strong>'+escHtml(pt.to||'')+'</strong>. Accepting transfers responsibility to '+escHtml(pt.to||'you')+'.'+
        '</div>'+
        partsHtml+
        '<div style="margin-top:4px"><label>Condition note (optional)</label><input id="acc-note" placeholder="Any damage or concern at hand-off"></div>'+
        '<label for="acc-ack" style="display:flex;align-items:flex-start;gap:12px;font-size:13px;margin-top:14px;padding:12px 14px;border:1.5px solid #2e7d32;background:#eef7ed;border-radius:10px;cursor:pointer">'+
          '<input type="checkbox" id="acc-ack" style="width:20px;height:20px;margin-top:0;flex-shrink:0;accent-color:#2e7d32">'+
          '<span style="line-height:1.45">I, <strong>'+escHtml(pt.to||'')+'</strong>, received this tool, confirm all parts above are <strong>present</strong>, and accept responsibility for it.</span>'+
        '</label>'+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\''+modalId+'\').remove()">Later</button>'+
        '<button class="btn btn-sm" style="background:#c62828;color:#fff;border:none;border-radius:6px;padding:6px 12px;cursor:pointer" onclick="disputeTransfer(\''+co.id+'\',\''+modalId+'\')">⚠ Dispute</button>'+
        '<button class="btn btn-success" onclick="confirmAcceptTransfer(\''+co.id+'\',\''+modalId+'\')">✓ Accept & Take Responsibility</button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(div);
}

function confirmAcceptTransfer(coId, modalId) {
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co||!co.pendingTransfer) return;
  if (!(document.getElementById('acc-ack')||{}).checked) { showToast('You must confirm the parts are present and accept responsibility','error'); return; }
  var pt = co.pendingTransfer;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var now = getTodayISO();
  var stay = (pt.stay||0) && pt.stay.length;
  var n = _executeTransferMove(co, tool, pt.to, pt.travel||[], pt.stay||[], pt.note||'', {
    mode:'peer', acceptedBy: pt.to, acceptedAt: new Date().toISOString(),   // r532: the real moment, not midnight
    condition: ((document.getElementById('acc-note')||{}).value||'').trim()
  });
  var m = document.getElementById(modalId); if(m) m.remove();
  if(typeof renderTools==='function') renderTools();
  _notifyToolHandoff(pt.by, (tool&&tool.tag||'Tool')+' hand-off accepted',
    pt.to+' accepted the tool you handed off. Responsibility has moved to them.', (tool&&tool.id)||null);
  showToast((tool&&tool.tag||'Tool')+' accepted by '+pt.to+' \u2014 responsibility transferred'+(n?'. '+n+' item(s) stayed behind':''),'success',4000);
}

function disputeTransfer(coId, modalId) {
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co||!co.pendingTransfer) return;
  var reason = ((document.getElementById('acc-note')||{}).value||'').trim();
  var pt = co.pendingTransfer;
  co.transferDispute = { by: pt.to, from: pt.by, at: new Date().toISOString(), reason: reason||'Not accepted' };   // r532: real moment
  delete co.pendingTransfer;
  try{ saveDB(); }catch(e){} _coPersist(co);
  var _dtool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var m = document.getElementById(modalId); if(m) m.remove();
  if(typeof renderTools==='function') renderTools();
  // r532: the sender AND the office are told by the database (trg_notif_tool_custody → one alert engine), not from this phone.
  showToast('Hand-off disputed \u2014 tool stays with '+co.toName+'; '+co.toName+' and the office are notified','warning',5000);
}

// Office/manager/owner forces the reassignment (clearly recorded as brokered).
function brokerTransfer(modalId) {
  var cfg = _toolCustodyCfg();
  if (!cfg.allowBrokered) { showToast('Office-brokered transfers are turned off','error'); return; }
  if (!_isOfficeRole()) { showToast('Only office/manager/owner can broker a reassignment','error'); return; }
  var role = (_currentUser&&_currentUser.role)||'';
  if (cfg.requireApprovalBrokered && !(role==='owner'||role==='manager')) { showToast('Brokered reassignment requires a manager or owner','error'); return; }
  var coId   = (document.getElementById('tr-co-id')||{}).value||'';
  var toName = ((document.getElementById('tr-to')||{}).value||'').trim();
  if (!toName) { showToast('Please enter who is receiving this tool','error'); return; }
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var grp = _readTransferGroups(co);
  var now = getTodayISO();
  var n = _executeTransferMove(co, tool, toName, grp.travel, grp.stay, (document.getElementById('tr-note')||{}).value||'', {
    mode:'brokered', brokeredBy: (_currentUser&&_currentUser.full_name)||'Office', brokeredAt: new Date().toISOString(),   // r532: real moment
    approvedBy: cfg.requireApprovalBrokered ? ((_currentUser&&_currentUser.full_name)||'') : ''
  });
  var m = document.getElementById(modalId); if(m) m.remove();
  if(typeof renderTools==='function') renderTools();
  // r532: the receiver AND the person it was taken from are told by the database (trg_notif_tool_custody → one alert engine).
  showToast((tool&&tool.tag||'Tool')+' reassigned to '+toName+' by office (brokered)'+(n?'. '+n+' item(s) stayed behind':''),'info',4000);
}

// Legacy one-way move (used only when "require receiver acceptance" is OFF).
function confirmTransfer(modalId) {
  if (typeof hasPermission==='function' && !hasPermission('tool.transfer')) { showToast('You do not have permission to transfer tools','error'); return; }
  var coId   = (document.getElementById('tr-co-id')||{}).value||'';
  var toName = ((document.getElementById('tr-to')||{}).value||'').trim();
  if (!toName) { showToast('Please enter who is receiving this tool','error'); return; }
  var co   = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var grp = _readTransferGroups(co);
  var n = _executeTransferMove(co, tool, toName, grp.travel, grp.stay, (document.getElementById('tr-note')||{}).value||'', {mode:'oneway'});
  var m = document.getElementById(modalId); if(m) m.remove();
  if(typeof renderTools==='function') renderTools();
  showToast((tool&&tool.tag||'Tool')+' transferred to '+toName+(n?'. '+n+' item(s) stayed behind':''),'success');
}

// ---- PENDING VERIFY TAB ----
// ============================================================
// TOOL CUSTODY — self check-in & take-as-is (build gs)
// Owner toggles (Settings -> Inventory -> Tool Custody):
//   toolAllowSelfCheckin    (default ON)  — a tech may drop a tool off after
//        hours ("Verify Later") into Pending Verify for the office to confirm later.
//   toolAllowAsIsCheckout   (default ON)  — before the office verifies a returned
//        tool, another tech may take it "as-is" by confirming all parts are present
//        and accepting responsibility; custody passes to them.
//   toolRequireApprovalAsIs (default OFF) — that take-as-is step needs a
//        manager/owner name on record.
// The chain of responsibility (who held it, who dropped it, who took it as-is,
// who office-verified) is kept on the checkout records so there is never a gap.
// ============================================================
function _toolCustodyCfg() {
  var s = DB.settings || {};
  return {
    selfCheckin:     s.toolAllowSelfCheckin  !== false,  // default on
    asIs:            s.toolAllowAsIsCheckout  !== false,  // default on
    requireApproval: !!s.toolRequireApprovalAsIs,         // default off
    // Transfer (field hand-off) chain-of-responsibility (build gv)
    transferRequireAccept:   s.toolTransferRequireAccept   !== false, // default on (peer handshake)
    allowBrokered:           s.toolAllowBrokeredTransfer    !== false, // default on (office override)
    requireApprovalBrokered: !!s.toolRequireApprovalBrokered,          // default off
    transferExpiryHours:     (typeof s.toolTransferExpiryHours==='number' && s.toolTransferExpiryHours>0) ? s.toolTransferExpiryHours : 24,
    remindSkippedOptional:   s.toolRemindSkippedOptional !== false     // default on (packing reminder)
  };
}
// Is the current user an office/manager/owner (allowed to broker a reassignment)?
function _isOfficeRole() {
  var r = (_currentUser && _currentUser.role) || '';
  return r==='owner' || r==='manager' || r==='back_office' || r==='office' || r==='project_manager';
}
function setToolCustody(key, v) {
  if (!DB.settings) DB.settings = {};
  DB.settings[key] = !!v;
  try { if (typeof saveDB === 'function') saveDB(); } catch(e){}
  if (typeof showToast === 'function') showToast('Tool custody setting saved', 'success', 1500);
}

// Take a returned-but-unverified tool as-is (custody transfer before office verify).
function openAsIsCheckout(coId) {
  if (!_toolCustodyCfg().asIs) { showToast('Take-as-is checkout is turned off in Settings','error'); return; }
  if (typeof hasPermission==='function' && !hasPermission('tool.checkout')) { showToast('You do not have permission to check out tools','error'); return; }
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId && c.status==='pending_verify'; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var reqApproval = _toolCustodyCfg().requireApproval;
  var teamOpts = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>'; }).join('');
  var included = (co.groupsIncluded||[]).filter(function(g){ return g.included; });
  var toolGroups = (tool&&tool.linkedGroups)||[];
  function _asisThumb(photoUrl, label, isTool){
    if (photoUrl && typeof photoThumb==='function') return photoThumb(photoUrl, label, isTool?34:30, 'border-radius:7px;flex-shrink:0');
    return '<span style="width:'+(isTool?34:30)+'px;height:'+(isTool?34:30)+'px;background:'+(isTool?'#e3eaf6':'#eef0f5')+';border-radius:7px;display:inline-flex;align-items:center;justify-content:center;font-size:'+(isTool?18:15)+'px;flex-shrink:0">'+(isTool?'🔧':'📦')+'</span>';
  }
  var partsHtml =
    '<div style="font-size:11px;color:#607d8b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin:2px 0 6px">Confirm all '+(included.length+1)+' items are present</div>'+
    '<div style="border:1px solid #e6e9ef;border-radius:10px;overflow:hidden;margin-bottom:14px">'+
      '<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#eef3fb;border-bottom:1px solid #e6e9ef">'+
        _asisThumb(tool&&tool.photoUrl,(tool&&tool.name)||'',true)+
        '<span style="font-weight:800;font-size:14px;flex:1">'+escHtml((tool&&tool.name)||'Tool')+'</span>'+
        '<span class="asset-tag-badge">'+escHtml((tool&&tool.tag)||'—')+'</span>'+
      '</div>'+
      '<div style="max-height:190px;overflow-y:auto">'+
        (included.length ? included.map(function(g){
          var req=g.mode==='required';
          var tg=toolGroups.find(function(x){return x.id===g.groupId;})||{};
          return '<div style="display:flex;align-items:center;gap:10px;padding:7px 12px;border-top:1px solid #f2f4f8">'+
            _asisThumb(tg.photoUrl, g.label, false)+
            '<span style="flex:1;font-size:13px">'+escHtml(g.label)+'</span>'+
            (req?'<span style="background:#c62828;color:#fff;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700;letter-spacing:.3px">REQUIRED</span>':'<span style="background:#e8820c;color:#fff;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700;letter-spacing:.3px">OPTIONAL</span>')+
          '</div>';
        }).join('') : '<div style="padding:10px 12px;font-size:12px;color:#90a4ae">No linked parts.</div>')+
      '</div>'+
    '</div>';
  var modalId = 'modal-tool-asis-dyn';
  var existing = document.getElementById(modalId); if(existing) existing.remove();
  var div = document.createElement('div');
  div.className='modal-overlay'; div.id=modalId; div.style.display='flex';
  div.innerHTML =
    '<div class="modal-box">'+
      '<div class="modal-head"><h3>Check Out As-Is (Before Office Verify)</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        '<div style="background:#fff3e0;border:1px solid #ffcc02;border-radius:8px;padding:10px;margin-bottom:12px;font-size:12px;color:#8a5a00">'+
          'This tool was returned by <strong>'+escHtml(co.returnSubmittedBy||co.toName||'a tech')+'</strong> but the office hasn’t verified it yet. Taking it as-is transfers responsibility to you.'+
        '</div>'+
        partsHtml+
        '<div class="form-row cols2">'+
          '<div><label>Checked Out To *</label><input id="asis-to" list="asis-team" value="'+escHtml((_currentUser&&_currentUser.full_name)||'')+'"><datalist id="asis-team">'+teamOpts+'</datalist></div>'+
          '<div><label>Job / Purpose</label><input id="asis-job" placeholder="Job name or purpose"></div>'+
        '</div>'+
        (reqApproval?'<div style="margin-top:10px"><label>Approved By (manager/owner) *</label><input id="asis-approver" placeholder="Name of approver"></div>':'')+
        '<div style="margin-top:10px"><label>Note (optional)</label><input id="asis-note" placeholder="Anything the office should know"></div>'+
        '<label for="asis-ack" style="display:flex;align-items:flex-start;gap:12px;font-size:13px;margin-top:14px;padding:12px 14px;border:1.5px solid #f0b000;background:#fff8e6;border-radius:10px;cursor:pointer">'+
          '<input type="checkbox" id="asis-ack" style="width:20px;height:20px;margin-top:0;flex-shrink:0;accent-color:#2e7d32">'+
          '<span style="line-height:1.45">I confirm all parts listed above are <strong>present</strong> and I accept full responsibility for this tool <strong>as-is</strong>.</span>'+
        '</label>'+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\''+modalId+'\').remove()">Cancel</button>'+
        '<button class="btn btn-success" onclick="confirmAsIsCheckout(\''+coId+'\',\''+modalId+'\')">📦 Take Responsibility & Check Out</button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(div);
}

function confirmAsIsCheckout(coId, modalId) {
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId && c.status==='pending_verify'; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var toName = ((document.getElementById('asis-to')||{}).value||'').trim();
  if (!toName) { showToast('Enter who is taking the tool','error'); return; }
  if (!(document.getElementById('asis-ack')||{}).checked) { showToast('You must confirm the parts are present and accept responsibility','error'); return; }
  var reqApproval = _toolCustodyCfg().requireApproval;
  var approver = ((document.getElementById('asis-approver')||{}).value||'').trim();
  if (reqApproval && !approver) { showToast('A manager/owner approval name is required','error'); return; }
  var note = ((document.getElementById('asis-note')||{}).value||'').trim();
  var job  = ((document.getElementById('asis-job')||{}).value||'').trim();
  var now  = getTodayISO();

  // Resolve the prior unverified drop-off as released as-is (kept on record, leaves Pending Verify).
  co.status         = 'as_is_released';
  co.asIsReleasedTo = toName;
  co.asIsReleasedAt = now;
  co.asIsReleasedBy = (_currentUser&&_currentUser.full_name)||'';

  // New active custody for the person taking it as-is (carry the same parts).
  var carried = (co.groupsIncluded||[]).filter(function(g){ return g.included; }).map(function(g){ return {groupId:g.groupId,label:g.label,included:true,mode:g.mode}; });
  var _asisCo = {
    id:             Date.now().toString(),
    toolId:         co.toolId,
    toName:         toName,
    jobName:        job || co.jobName || '',
    date:           now,
    expectedReturn: co.expectedReturn || '',
    returnedAt:     null,
    status:         'checked_out',
    groupsIncluded: carried,
    takenAsIs:      true,
    asIsFrom:       co.returnSubmittedBy || co.toName || '',
    asIsAckBy:      (_currentUser&&_currentUser.full_name)||'',
    asIsApprovedBy: reqApproval ? approver : '',
    asIsNote:       note,
    asIsPriorCoId:  coId
  };
  DB.toolCheckouts.push(_asisCo);

  try { if (typeof saveDB==='function') saveDB(); } catch(e){}
  _coPersist(co); _coPersist(_asisCo);
  var m = document.getElementById(modalId); if(m) m.remove();
  if (typeof renderTools==='function') renderTools();
  showToast((tool&&tool.tag||'Tool')+' taken as-is by '+toName+' — responsibility transferred','success',4000);
}

function renderPendingVerifyTab() {
  var tbl = document.getElementById('tool-pv-tbl'); if(!tbl) return;
  var pending = getToolCheckouts().filter(function(c){ return c.status === 'pending_verify'; });
  if (!pending.length) { tbl.innerHTML='<tr><td colspan="6" class="empty-state"><p>No returns pending verification.</p></td></tr>'; return; }
  tbl.innerHTML = pending.map(function(c){
    var tool = (DB.tools||[]).find(function(t){ return t.id===c.toolId; });
    var toolPhotoHtml = (tool&&tool.photoUrl)
      ? photoThumb(tool.photoUrl, (tool&&tool.name)||'', 36, 'vertical-align:middle;margin-right:6px')
      : '<span style="font-size:20px;margin-right:6px">🔧</span>';
    // Show flags if tool has outstanding issues
    var flagHtml = '';
    if (tool&&tool.flags&&tool.flags.filter(function(f){return !f.resolved;}).length > 0) {
      flagHtml = ' <span style="background:#ffebee;color:#c62828;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">⚠ FLAGS</span>';
    }
    return '<tr>'+
      '<td><span class="asset-tag-badge">'+escHtml((tool&&tool.tag)||'—')+'</span></td>'+
      '<td>'+toolPhotoHtml+'<span style="font-weight:700">'+escHtml((tool&&tool.name)||'Unknown')+'</span>'+flagHtml+_toolPiecesLine(c)+'</td>'+
      '<td>'+escHtml(c.returnSubmittedBy||c.toName||'')+'</td>'+
      '<td style="font-size:12px">'+escHtml(_toolDay(c.returnSubmittedAt||c.returnedAt||''))+'</td>'+
      '<td style="font-size:12px">'+escHtml(c.dropoffLocation||'—')+'</td>'+
      '<td>'+
        '<button class="btn btn-success btn-sm" onclick="verifyToolReturn(\''+c.id+'\')">🔍 Inspect & Verify</button>'+
        (_toolCustodyCfg().asIs ? ' <button class="btn btn-sm" style="background:#e65100;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px" onclick="openAsIsCheckout(\''+c.id+'\')" title="Let a tech take this tool before the office verifies it, accepting responsibility as-is">📦 Check Out As-Is</button>' : '')+
      '</td>'+
    '</tr>';
  }).join('');
}

function verifyToolReturn(coId) {
  if (typeof hasPermission==='function' && !hasPermission('tool.inspect')) { showToast('You do not have permission to inspect returned tools','error'); return; }
  var co = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var included = (co.groupsIncluded||[]).filter(function(g){ return g.included; });
  var toolGroups = (tool&&tool.linkedGroups)||[];

  // Tool's own photo header
  var toolPhotoHtml = (tool&&tool.photoUrl)
    ? photoThumb(tool.photoUrl, (tool&&tool.name)||'', 64)
    : '<div style="width:64px;height:64px;background:#e8eaf6;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:30px;flex-shrink:0">🔧</div>';

  // Build per-item inspection cards
  // Each item (parent tool + each linked group) gets a card with large photo and 3-state status
  var allItems = [];

  // Parent tool is first item to inspect — r532: not for a parts-only (split) return; those pieces are all that came back
  if (!co.isGroupSplit) allItems.push({
    id:          'parent',
    label:       (tool&&tool.name)||'Tool',
    description: (tool&&tool.tag)||'',
    photoUrl:    (tool&&tool.photoUrl)||'',
    mode:        'required',
    isParent:    true
  });

  // Then linked groups
  included.forEach(function(g){
    var tg = toolGroups.find(function(x){ return x.id===g.groupId; })||{};
    allItems.push({
      id:          g.groupId,
      label:       g.label,
      description: tg.description||'',
      photoUrl:    tg.photoUrl||'',
      mode:        g.mode,
      isParent:    false
    });
  });

  var itemCardsHtml = allItems.map(function(item){
    var photoHtml = item.photoUrl
      ? photoThumb(item.photoUrl, item.label, 72, 'display:block')
      : '<div style="width:72px;height:72px;background:#e8eaf6;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:30px;flex-shrink:0">'+(item.isParent?'🔧':'📦')+'</div>';

    var reqBadge = item.mode==='required'
      ? '<span style="background:#c62828;color:#fff;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">REQUIRED</span>'
      : '<span style="background:#e65100;color:#fff;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">OPTIONAL</span>';

    return '<div style="background:#fff;border:2px solid #e0e0e0;border-radius:10px;padding:12px;margin-bottom:10px" id="vrf-card-'+escHtml(item.id)+'">'+
      '<div style="display:flex;gap:12px;align-items:flex-start">'+
        photoHtml+
        '<div style="flex:1">'+
          '<div style="font-weight:800;font-size:14px">'+escHtml(item.label)+'</div>'+
          (item.description?'<div style="font-size:11px;color:#546e7a;margin-top:2px">'+escHtml(item.description)+'</div>':'')+
          '<div style="margin-top:4px">'+reqBadge+'</div>'+
        '</div>'+
      '</div>'+
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:10px">'+
        '<button onclick="setItemStatus(\''+escHtml(item.id)+'\',\'present\')" id="vrf-btn-present-'+escHtml(item.id)+'" '+
          'style="padding:8px 4px;border:2px solid #2e7d32;background:#e8f5e9;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;color:#2e7d32">'+
          '✓ Present</button>'+
        '<button onclick="setItemStatus(\''+escHtml(item.id)+'\',\'damaged\')" id="vrf-btn-damaged-'+escHtml(item.id)+'" '+
          'style="padding:8px 4px;border:2px solid #e0e0e0;background:#fff;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;color:#555">'+
          '⚠ Damaged</button>'+
        '<button onclick="setItemStatus(\''+escHtml(item.id)+'\',\'missing\')" id="vrf-btn-missing-'+escHtml(item.id)+'" '+
          'style="padding:8px 4px;border:2px solid #e0e0e0;background:#fff;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;color:#555">'+
          '✗ Missing</button>'+
      '</div>'+
      '<div id="vrf-note-'+escHtml(item.id)+'" style="display:none;margin-top:8px">'+
        '<input placeholder="Describe damage or note where item was left..." style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #e0e0e0;border-radius:6px;font-size:12px" id="vrf-note-text-'+escHtml(item.id)+'">'+
      '</div>'+
    '</div>';
  }).join('');

  var modalId = 'modal-tool-vrf-dyn';
  var existing = document.getElementById(modalId); if(existing) existing.remove();
  var div = document.createElement('div');
  div.className='modal-overlay'; div.id=modalId; div.style.display='flex';
  div.innerHTML =
    '<div class="modal-box" style="max-width:560px">'+
      '<div class="modal-head"><h3>Verify Return — Inspect All Items</h3>'+
        '<button class="close-btn" onclick="document.getElementById(\''+modalId+'\').remove()">×</button></div>'+
      '<div class="modal-body">'+
        '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:14px;display:flex;align-items:center;gap:12px">'+
          toolPhotoHtml+
          '<div>'+
            '<div style="font-weight:800;font-size:15px">'+escHtml(tool&&tool.name||'Tool')+'</div>'+
            '<span class="asset-tag-badge">'+escHtml(tool&&tool.tag||'—')+'</span>'+
            '<div style="font-size:12px;color:#546e7a;margin-top:2px">Returned by <strong>'+escHtml(co.returnSubmittedBy||co.toName||'')+'</strong></div>'+
            (co.dropoffLocation?'<div style="font-size:11px;color:#546e7a">Drop-off: '+escHtml(co.dropoffLocation)+'</div>':'')+
            (co.isPersonalBorrow?'<div style="font-size:11px;background:#fff3e0;border-radius:4px;padding:3px 8px;margin-top:4px;color:#e65100">👤 Personal tool on loan — owner: <strong>'+escHtml(co.ownerName||'')+'</strong>. Borrowing tech is responsible for any damage.</div>':'')+
          '</div>'+
        '</div>'+
        '<div style="font-size:12px;color:#546e7a;margin-bottom:10px;font-weight:600">Tap each item\'s photo to enlarge. Mark each item as Present, Damaged, or Missing:</div>'+
        itemCardsHtml+
        '<input type="hidden" id="vrf-co-id" value="'+escHtml(coId)+'">'+
        '<input type="hidden" id="vrf-items-json" value="'+escHtml(JSON.stringify(allItems.map(function(i){return {id:i.id,label:i.label,status:'present'};})))+'">'+
      '</div>'+
      '<div class="modal-foot">'+
        '<button class="btn btn-ghost btn-sm" onclick="document.getElementById(\''+modalId+'\').remove()">Cancel</button>'+
        '<button class="btn btn-success" onclick="confirmVerifyReturn(\''+modalId+'\')">Complete Verification</button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(div);

  // Default all to "present" on open
  allItems.forEach(function(item){ setItemStatus(item.id,'present'); });
}

function setItemStatus(itemId, status) {
  // Update button styles
  var states = ['present','damaged','missing'];
  var colors = {present:'#2e7d32', damaged:'#f57c00', missing:'#c62828'};
  var bgs    = {present:'#e8f5e9', damaged:'#fff3e0', missing:'#ffebee'};
  var labels = {present:'✓ Present', damaged:'⚠ Damaged', missing:'✗ Missing'};
  states.forEach(function(s){
    var btn = document.getElementById('vrf-btn-'+s+'-'+itemId);
    if (!btn) return;
    if (s === status) {
      btn.style.border = '2px solid '+colors[status];
      btn.style.background = bgs[status];
      btn.style.color = colors[status];
    } else {
      btn.style.border = '2px solid #e0e0e0';
      btn.style.background = '#fff';
      btn.style.color = '#555';
    }
  });
  // Show/hide note field
  var noteDiv = document.getElementById('vrf-note-'+itemId);
  if (noteDiv) noteDiv.style.display = (status==='damaged'||status==='missing') ? 'block' : 'none';
  // Update card border
  var card = document.getElementById('vrf-card-'+itemId);
  if (card) {
    card.style.border = status==='present' ? '2px solid #c8e6c9' :
                        status==='damaged' ? '2px solid #ffcc02' :
                        '2px solid #ffcdd2';
  }
  // Store in hidden field
  var hiddenEl = document.getElementById('vrf-items-json');
  if (hiddenEl) {
    try {
      var items = JSON.parse(hiddenEl.value);
      var item = items.find(function(i){ return i.id===itemId; });
      if (item) item.status = status;
      hiddenEl.value = JSON.stringify(items);
    } catch(e){}
  }
}

function confirmVerifyReturn(modalId) {
  var coId = (document.getElementById('vrf-co-id')||{}).value||'';
  var co   = (DB.toolCheckouts||[]).find(function(c){ return c.id===coId; }); if(!co) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===co.toolId; });
  var now  = getTodayISO();

  // Read inspection results
  var items = [];
  try { items = JSON.parse((document.getElementById('vrf-items-json')||{}).value||'[]'); } catch(e){}

  // Collect notes for non-present items
  var issues = [];
  items.forEach(function(item){
    if (item.status !== 'present') {
      var noteEl = document.getElementById('vrf-note-text-'+item.id);
      var note = noteEl ? noteEl.value.trim() : '';
      issues.push({ id:item.id, label:item.label, status:item.status, note:note });
    }
  });

  co.status     = 'verified';
  co.verifiedAt = now;
  co.verifiedBy = (_currentUser&&_currentUser.full_name)||'Office';
  co.itemInspection = items;

  if (issues.length > 0) {
    co.discrepancyNote = issues.map(function(i){
      return i.label+': '+i.status+(i.note?' ('+i.note+')':'');
    }).join(' | ');

    // Flag the tool with any issues so next checkout shows the warning
    if (tool) {
      if (!tool.flags) tool.flags = [];
      issues.forEach(function(issue){
        tool.flags.push({
          date:    now,
          type:    issue.status,  // 'damaged' or 'missing'
          item:    issue.label,
          note:    issue.note,
          coId:    coId,
          holder:  co.toName||'',
          resolved:false
        });
      });
    }
  }

  saveDB();
  _coPersist(co);
  // (ib) if verification flagged the tool, persist that flag per-row too, so the
  // tools cutover's blob-skip can't drop it on the next reload.
  try { if (issues.length > 0 && tool && typeof _toolsPerRow==='function' && _toolsPerRow() && window.ToolsDB) { ToolsDB.saveTool(tool); } } catch(e){}
  var m = document.getElementById(modalId); if(m) m.remove();
  renderTools();

  if (issues.length > 0) {
    showToast('Return verified with issues — '+issues.length+' item(s) flagged','warning',5000);
  } else {
    showToast((tool&&tool.tag||'Tool')+' return verified — all items present ✓','success');
  }
}

// ---- PHOTO VIEWER ----
// Photo cache — stores base64 URLs by key so onclick attrs don't embed huge strings
var _photoCache = {};
function cachePhoto(key, url) { _photoCache[key] = url; return key; }
function viewPhotoById(key, caption) { if(_photoCache[key]) viewPhoto(_photoCache[key], caption); }

// Build a safe photo thumbnail — uses data attributes to avoid base64 in onclick
function photoThumb(url, caption, size, extraStyle) {
  if (!url) return '';
  var key = 'p' + Math.random().toString(36).substr(2,8);
  _photoCache[key] = url;
  var s = size || 40;
  return '<img src="'+escHtml(url)+'" '+
    'style="width:'+s+'px;height:'+s+'px;object-fit:cover;border-radius:'+(s>50?'10':'6')+'px;cursor:pointer;flex-shrink:0'+(extraStyle?';'+extraStyle:'')+'" '+
    'data-photo-key="'+key+'" data-photo-caption="'+escHtml(caption||'')+'" '+
    'title="Tap to enlarge">';
}

function viewPhoto(url, caption) {
  var existing = document.getElementById('photo-viewer-overlay');
  if (existing) existing.remove();
  var div = document.createElement('div');
  div.id = 'photo-viewer-overlay';
  div.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer';
  div.onclick = function(){ div.remove(); };
  div.innerHTML =
    '<img src="'+escHtml(url)+'" style="max-width:90vw;max-height:80vh;object-fit:contain;border-radius:8px;box-shadow:0 8px 32px rgba(0,0,0,.5)">'+
    (caption?'<div style="color:#fff;font-size:13px;margin-top:12px;text-align:center;max-width:80vw">'+escHtml(caption)+'</div>':'')+
    '<div style="color:rgba(255,255,255,.5);font-size:11px;margin-top:8px">Tap anywhere to close</div>';
  document.body.appendChild(div);
}

// ---- PHOTO HANDLERS ----
// (build gx) Tool photos now upload to Supabase Storage (existing public job-photos
// bucket, under a tool-photos/ path) and we persist only the short public URL — never
// base64 inside the synced tools blob. This keeps the image bytes completely OUT of the
// last-writer-wins blob sync, so a checkout, transfer, or new-build cold-sync can never
// wipe them again. Mirrors the proven upload pattern used for work-order / vehicle docs.
async function _uploadToolPhotoFile(file, subId) {
  if (typeof _sb === 'undefined' || !_sb || !_currentUser) { showToast('Not logged in — photo not saved','error'); return null; }
  if (!file) return null;
  try {
    // Compress FIRST (phone photos are routinely 5-12MB) — then guard against the
    // bucket's 10MB cap. The old pre-compression 5MB gate silently rejected normal
    // phone photos before they could upload, which looked like "nothing happens".
    if (typeof compressImage === 'function') file = await compressImage(file);
    if (file && file.size > 10*1024*1024) { showToast('Photo is still over 10MB after compression — please use a smaller image','error'); return null; }
    var safe = ((file && file.name) || 'photo.jpg').replace(/[^a-zA-Z0-9._-]/g,'_');
    var path = (subId || 'misc') + '/' + Date.now() + '-' + Math.random().toString(36).slice(2,6) + '-' + safe;
    var up = await _sb.storage.from('tool-photos').upload(path, file, { cacheControl:'3600', upsert:false });
    if (up.error) throw up.error;
    var pu = _sb.storage.from('tool-photos').getPublicUrl(path);
    return (pu && pu.data) ? pu.data.publicUrl : null;
  } catch(e) { showToast('Photo upload failed: ' + (e.message || e), 'error'); return null; }
}

async function onToolPhotoSelected(input) {
  var file = input.files[0]; if(!file) return;
  var preview = document.getElementById('tool-photo-preview');
  if (preview) preview.innerHTML = '<div style="font-size:11px;color:#1565c0">Uploading…</div>';
  var toolId = (document.getElementById('tool-id')||{}).value || 'new';
  var url = await _uploadToolPhotoFile(file, toolId);
  if (!url) { if (preview) preview.innerHTML = '\ud83d\udcf7'; return; }
  document.getElementById('tool-photo-url').value = url;
  if (preview) preview.innerHTML = '<img src="'+url+'" style="width:100%;height:100%;object-fit:cover">';
  var clr = document.getElementById('tool-photo-clear'); if(clr) clr.style.display='block';
}

function clearToolPhoto() {
  document.getElementById('tool-photo-url').value = '';
  var preview = document.getElementById('tool-photo-preview'); if(preview) preview.innerHTML='📷';
  var clr = document.getElementById('tool-photo-clear'); if(clr) clr.style.display='none';
  var inp = document.getElementById('tool-photo-input'); if(inp) inp.value='';
}

// ---- LINKED GROUPS EDITOR ----
window._editingToolGroups = [];

function renderLinkedGroupsEditor() {
  var container = document.getElementById('linked-groups-editor'); if(!container) return;
  var groups = window._editingToolGroups || [];
  if (!groups.length) { container.innerHTML='<div style="color:#90a4ae;font-size:13px;padding:8px 0">No linked groups yet.</div>'; return; }
  container.innerHTML = groups.map(function(g,i){
    var groupThumbHtml = g.photoUrl
      ? '<div style="display:flex;flex-direction:column;align-items:center;gap:2px;flex-shrink:0">'+photoThumb(g.photoUrl, g.label, 40)+'<a href="#" onclick="addGroupPhoto('+i+');return false" style="font-size:10px;color:#1565c0">Change</a></div>'   // r532
      : '<button type="button" onclick="addGroupPhoto('+i+')" style="flex-shrink:0;border:1px dashed #1565c0;background:#e3f2fd;color:#1565c0;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer" title="Add a photo of this part">📷 Add photo</button>';   // r532: was an unlabelled 📷 square
    return '<div style="background:#f8f9fa;border-radius:8px;padding:10px;margin-bottom:6px;display:flex;align-items:center;gap:10px">'+
      groupThumbHtml+
      '<div style="flex:1">'+
        '<div style="font-weight:700;font-size:13px">'+escHtml(g.label)+'</div>'+
        (g.description?'<div style="font-size:11px;color:#546e7a">'+escHtml(g.description)+'</div>':'')+
      '</div>'+
      '<select onchange="updateGroupMode('+i+',this.value)" style="font-size:11px;padding:2px 6px;border:1px solid #e0e0e0;border-radius:6px">'+
        '<option value="optional"'+(g.mode==='optional'?' selected':'')+'>Optional</option>'+
        '<option value="required"'+(g.mode==='required'?' selected':'')+'>Required</option>'+
      '</select>'+
      '<button onclick="removeLinkedGroup('+i+')" style="background:#ffebee;border:none;color:#c62828;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:13px">×</button>'+
    '</div>';
  }).join('');
}

async function addLinkedGroup() {
  var label = (await showPrompt('Accessory / group', 'Accessory / group name:', { value: '' })); if(!label||!label.trim()) return;   // r370: in-app dialog
  var desc  = (await showPrompt('Accessory / group', 'Description (optional, e.g. "Should contain 2 items"):', { value: '' }))||'';   // r370: in-app dialog
  var newGroup = { id:'g'+Date.now(), label:label.trim(), description:desc.trim(), mode:'optional', photoUrl:'' };
  if (!window._editingToolGroups) window._editingToolGroups=[];
  window._editingToolGroups.push(newGroup);
  renderLinkedGroupsEditor();
  // Offer photo upload after adding
  if ((await showConfirm('Add a photo for "'+label.trim()+'"? (Recommended — helps techs identify the item in the field)', { title:'Please confirm', okLabel:'OK' }))) {   // r370: in-app dialog
    var inp = document.createElement('input');
    inp.type='file'; inp.accept='image/*';
    inp.onchange = async function() {
      var file = inp.files[0]; if(!file) return;
      var url = await _uploadToolPhotoFile(file, newGroup.id);
      if (!url) return;
      newGroup.photoUrl = url;
      renderLinkedGroupsEditor();
      showToast('Photo added for '+label.trim(),'success');
    };
    inp.click();
  }
}

function addGroupPhoto(idx) {
  var inp = document.createElement('input');
  inp.type='file'; inp.accept='image/*';
  inp.onchange = async function() {
    var file = inp.files[0]; if(!file) return;
    var grp = window._editingToolGroups && window._editingToolGroups[idx];
    if (!grp) return;
    var url = await _uploadToolPhotoFile(file, grp.id || ('grp'+idx));
    if (!url) return;
    grp.photoUrl = url;
    renderLinkedGroupsEditor();
    showToast('Photo added','success');
  };
  inp.click();
}

function removeLinkedGroup(idx) {
  if (window._editingToolGroups) window._editingToolGroups.splice(idx,1);
  renderLinkedGroupsEditor();
}

function updateGroupMode(idx,mode) {
  if (window._editingToolGroups&&window._editingToolGroups[idx]) window._editingToolGroups[idx].mode=mode;
}

function onOwnerTypeChange() {
  var isPersonal = document.getElementById('tool-owner-personal').checked;
  var row = document.getElementById('tool-owner-name-row');
  if (row) row.style.display = isPersonal ? 'block' : 'none';
}

// ---- TOOL LOAN SYSTEM ----
// Two entry points:
// A) Post a Need — tech asks team if anyone has a tool
// B) Offer a Loan — lender initiates, recipient accepts and takes responsibility
// Both end at the same loan record with photo, accountability, and return tracking.

// DB.toolLoans = [{
//   id, type ('need'|'offer'),
//   status ('open'|'offered'|'accepted'|'active'|'returned'|'cancelled'),
//   postedBy, postedAt,
//   itemDescription, whenNeeded, jobName,
//   offeredBy, offeredAt, offeredToolId, offeredToolName, offeredPhotoUrl,
//   recipientName, acceptedAt, expectedReturn,
//   checkoutId (once accepted → creates a checkout record),
//   declinedBy, declineReason
// }]

// ---- Tool Loans data layer: a DEDICATED per-row Supabase table (tool_loans), read/written DIRECTLY
// via _sb. This deliberately bypasses the blob/collection sync (pushAllToCloud/_pushBlobsToCloud),
// which refuses to push for helper_tech — the reason a field tech's loan never reached anyone. Table
// RLS is role-agnostic (is_active_user), so any active user, techs included, can post/offer/accept.
var _tlRows=[], _tlLoaded=false, _tlLoading=false;
function getToolLoans() { return _tlRows; }
function _tlSbc(){ return window._sb; }
async function _tlLoad(){
  var sb=_tlSbc(); if(!sb){ _tlLoaded=true; return; }
  _tlLoading=true;
  try{
    var r=await sb.from('tool_loans').select('*').order('created_at',{ascending:true});
    if(r.error) throw r.error;
    _tlRows=(r.data||[]).map(function(row){ return Object.assign({}, row.data||{}, {id:row.id, type:row.type, status:row.status}); });
    DB.toolLoans=_tlRows; // mirror so any legacy reader stays consistent
  }catch(e){ console.warn('[toolLoans load]', (e&&e.message)||e); }
  _tlLoaded=true; _tlLoading=false;
}
async function _tlSave(loan){
  var sb=_tlSbc(); if(!sb){ if(typeof showToast==='function') showToast('Not connected — change not saved','error',4000); return false; }
  var row={ id:loan.id, type:loan.type||'need', status:loan.status||'open', data:loan, updated_at:new Date().toISOString() };
  try{
    var r=await sb.from('tool_loans').upsert(row,{onConflict:'id'});
    if(r.error) throw r.error;
    var i=_tlRows.findIndex(function(x){return x.id===loan.id;});
    if(i>=0) _tlRows[i]=loan; else _tlRows.push(loan);
    return true;
  }catch(e){ console.warn('[toolLoans save]', (e&&e.message)||e); if(typeof showToast==='function') showToast('Could not save loan — '+((e&&e.message)||e),'error',4500); return false; }
}
// Loan identity must ride a STABLE key (email/id), never a typed display name — "Lisa Lamonds"
// vs "Lisa Lammonds", or a team name that differs from a login name, must still resolve to the
// same person. We store recipientEmail / offeredByEmail / postedByEmail at write time and match on
// those; a normalized-name compare is only a fallback for rows written before this.
function _tlEmail(){ return String((_currentUser&&_currentUser.email)||'').trim().toLowerCase(); }
function _tlNorm(s){ return String(s==null?'':s).trim().toLowerCase(); }
function _tlMyName(){ return (_currentUser&&_currentUser.full_name)||''; }
function _tlIsForMe(l){
  var em=_tlEmail();
  if (l.recipientEmail && em) return _tlNorm(l.recipientEmail)===em;
  return _tlNorm(l.recipientName)===_tlNorm(_tlMyName());
}
function _tlIsMine(l){
  var em=_tlEmail();
  if (em && l.neededByEmail && _tlNorm(l.neededByEmail)===em) return true;   // r388: the teammate a need was posted for
  if (em && (l.postedByEmail || l.offeredByEmail)) return _tlNorm(l.postedByEmail)===em || _tlNorm(l.offeredByEmail)===em;
  return _tlNorm(l.postedBy)===_tlNorm(_tlMyName()) || _tlNorm(l.offeredBy)===_tlNorm(_tlMyName());
}
// r383 (Dawn 2026-12-05): ONE rule for who may move a loan along (picked up / returned / accept / decline):
// the borrower, the lender or the person who posted the need — or someone the office trusts with other people's
// tools (matrix key tool.checkout_other). Everyone else sees the loan read-only. Before r383 "Mark as Picked Up" and
// "Mark Returned" showed for EVERYONE (Pretend Tech moved Lisa→Dawn's loan to Out on Loan).
function _tlInLoan(l){ return _tlIsForMe(l) || _tlIsMine(l); }
function _tlCanMove(l){ return _tlInLoan(l) || (typeof hasPermission === 'function' && hasPermission('tool.checkout_other')); }
function _tlStamp(loan, step){   // record WHO did each step (name + login email at the time)
  loan[step+'By'] = _tlMyName();
  loan[step+'ByEmail'] = _tlEmail();
}
function _tlWho(l){
  var parts = [];
  if (l.acceptedBy) parts.push('Accepted by ' + l.acceptedBy + (l.acceptedAt ? ' (' + _tlDay(l.acceptedAt) + ')' : ''));
  if (l.pickedUpBy) parts.push('Picked up — marked by ' + l.pickedUpBy + (l.pickedUpAt ? ' (' + _tlDay(l.pickedUpAt) + ')' : ''));
  if (l.returnedBy) parts.push('Returned — marked by ' + l.returnedBy + (l.returnedAt ? ' (' + _tlDay(l.returnedAt) + ')' : ''));
  if (l.filledBy)   parts.push('Filled by ' + l.filledBy + (l.filledAt ? ' (' + _tlDay(l.filledAt) + ')' : ''));   // r392
  return parts.join(' · ');
}
// r392 (Dawn 2026-12-05): a stored calendar date reads "Mon, Dec 7"; anything else (old typed text like "Monday") as written.
function _tlDay(v){
  var t = String(v == null ? '' : v).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  var d = (typeof calDate === 'function') ? calDate(t) : new Date(t + 'T00:00:00');
  return isNaN(d) ? t : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
// r392: offers made with "Offer My Tool" on a need carry needId; these are that need's offers still waiting for an answer.
function _tlPendingOffers(need){
  return getToolLoans().filter(function(o){ return o.type === 'offer' && o.needId === need.id && o.status === 'open'; });
}
function _tlIsNow(l){ return !!l && l.type === 'need' && l.status === 'open' && l.urgency === 'now'; }   // r394
// r394: a "Tool needed right now" bell / text link opens Tool Loans on that need (rec id = the loan id).
function openToolLoanFromNotif(id){
  if (typeof switchToolTab === 'function') switchToolTab('borrows');
  var tries = 0;
  (function look(){
    var el = document.querySelector('[data-loan-id="' + String(id).replace(/"/g, '') + '"]');
    if (el) { el.scrollIntoView({ block: 'center' }); el.style.boxShadow = '0 0 0 3px #ffcc80'; setTimeout(function(){ el.style.boxShadow = ''; }, 4000); return; }
    if (++tries < 20) setTimeout(look, 250);   // the list loads from the cloud on first open
  })();
}
function _tlRefuse(){ if (typeof showToast === 'function') showToast('Only the people in this loan (or the office) can change it.', 'error', 4500); }
function _tlTeamByAny(v){
  var vv=_tlNorm(v); if(!vv) return null;
  return (DB.team||[]).find(function(m){ return String(m.id)===String(v) || _tlNorm(m.name)===vv || _tlNorm(m.email)===vv; }) || null;
}

function renderToolLoansTab() {
  var container = document.getElementById('tool-loans-list');
  if (!container) return;
  if (!_tlLoaded) { container.innerHTML='<div style="text-align:center;padding:24px;color:#90a4ae">Loading loans…</div>'; _tlLoad().then(renderToolLoansTab); return; }
  var loans = getToolLoans().slice().reverse();
  if (!loans.length) {
    container.innerHTML =
      '<div style="text-align:center;padding:32px;color:#90a4ae">'+
        '<div style="font-size:40px;margin-bottom:8px">🤝</div>'+
        '<div style="font-weight:700;margin-bottom:4px">No active loans</div>'+
        '<div style="font-size:12px">Use <strong>Post a Need</strong> to ask the team, or <strong>Offer a Loan</strong> to send one directly.</div>'+
      '</div>';
    return;
  }

  var active   = loans.filter(function(l){ return l.status==='open'||l.status==='offered'||l.status==='accepted'||l.status==='active'; });
  active.sort(function(a, b){ return (_tlIsNow(b) ? 1 : 0) - (_tlIsNow(a) ? 1 : 0); });   // r394: right-now needs on top (stable sort keeps newest-first otherwise)
  var finished = loans.filter(function(l){ return l.status==='returned'||l.status==='cancelled'||l.status==='filled'; });   // r392: filled needs

  function renderLoan(l) {
    var isNeed  = l.type === 'need';
    var typeTag = isNeed
      ? '<span style="background:#e3f2fd;color:#1565c0;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">📢 NEED</span>'
      : '<span style="background:#e8f5e9;color:#2e7d32;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">🤝 OFFER</span>';

    var statusBadge = {
      open:      '<span style="background:#ff9800;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">Open</span>',
      offered:   '<span style="background:#1565c0;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">Offer Sent</span>',
      accepted:  '<span style="background:#2e7d32;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">Accepted</span>',
      active:    '<span style="background:#2e7d32;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">🔄 Out on Loan</span>',
      returned:  '<span style="background:#546e7a;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">Returned</span>',
      cancelled: '<span style="background:#546e7a;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">Cancelled</span>',
      filled:    '<span style="background:#2e7d32;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">✓ Filled</span>'
    }[l.status] || '';

    // Photo
    var photoHtml = l.offeredPhotoUrl
      ? photoThumb(l.offeredPhotoUrl, l.offeredToolName||l.itemDescription, 48)
      : '<div style="width:48px;height:48px;background:#e8eaf6;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">🔧</div>';

    // Main description
    var desc = isNeed
      ? '<strong>'+escHtml(l.neededBy||l.postedBy||'')+'</strong> needs a <strong>'+escHtml(l.itemDescription||'')+'</strong>'+
        (l.neededBy && l.postedBy && _tlNorm(l.neededBy)!==_tlNorm(l.postedBy) ? ' <span style="color:#78909c;font-size:12px">(posted by '+escHtml(l.postedBy)+')</span>' : '')
      : '<strong>'+escHtml(l.offeredBy||'')+'</strong> is offering to loan a <strong>'+escHtml(l.offeredToolName||l.itemDescription||'')+'</strong> to <strong>'+escHtml(l.recipientName||'')+'</strong>';

    var meta = [];
    if (_tlIsNow(l)) statusBadge += ' <span style="background:#c62828;color:#fff;border-radius:4px;padding:1px 7px;font-size:10px;font-weight:700">🚨 Needed now</span>';   // r394
    if (l.urgency === 'now') meta.push('🚨 Needed right now' + (l.postedAt && l.postedAt !== getTodayISO() ? ' (posted ' + escHtml(_tlDay(l.postedAt)) + ')' : ''));
    else if (l.whenNeeded) meta.push('📅 Needed '+escHtml(l.whenNeeded === getTodayISO() ? 'today' : _tlDay(l.whenNeeded)));   // r392/r394: escaped + readable date
    if (l.jobName)       meta.push('📍 '+escHtml(l.jobName));
    if (l.expectedReturn) meta.push('Return by '+escHtml(_tlDay(l.expectedReturn)));
    if (isNeed && l.status==='open') {   // r392: offers waiting on this need
      var po = _tlPendingOffers(l);
      if (po.length) meta.push('<strong style="color:#1565c0">Offer pending from '+po.map(function(o){ return escHtml(o.offeredBy||''); }).join(', ')+'</strong>');
    }
    if (l.offeredBy && isNeed && l.status==='offered') meta.push('Offer from: '+l.offeredBy);

    // Actions
    var actions = '';
    var myName = _currentUser && _currentUser.full_name;
    if (l.status === 'open' && !isNeed) {
      // Recipient hasn't accepted yet
      if (_tlIsForMe(l)) {
        actions = '<button class="btn btn-success btn-sm" onclick="openAcceptLoanModal(\''+l.id+'\')">✓ Accept & Take Responsibility</button> '+
                  '<button class="btn btn-outline btn-sm" onclick="declineLoan(\''+l.id+'\')">Decline</button>';
      }
    } else if (l.status === 'open' && isNeed) {
      // Anyone can offer
      actions = '<button class="btn btn-primary btn-sm" onclick="openOfferOnNeedModal(\''+l.id+'\')">🤝 Offer My Tool</button>';
      if (_tlIsMine(l)) {
        actions += ' <button class="btn btn-outline btn-sm" onclick="cancelLoan(\''+l.id+'\')">Cancel Need</button>';
      }
    } else if (l.status === 'offered' && isNeed) {
      // Need has an offer — poster accepts or declines
      if (_tlIsMine(l)) {
        actions = '<button class="btn btn-success btn-sm" onclick="openAcceptLoanModal(\''+l.id+'\')">✓ Accept Offer</button> '+
                  '<button class="btn btn-outline btn-sm" onclick="declineLoan(\''+l.id+'\')">Decline Offer</button>';
      }
    } else if (l.status === 'accepted' && _tlCanMove(l)) {   // r383: only the people in the loan (or the office)
      actions = '<button class="btn btn-outline btn-sm" onclick="activateLoan(\''+l.id+'\')">📦 Mark as Picked Up</button>';
    } else if (l.status === 'active' && _tlCanMove(l)) {
      actions = '<button class="btn btn-success btn-sm" onclick="returnLoan(\''+l.id+'\')">✓ Mark Returned</button>';
    }
    var who = _tlWho(l);   // r383: who accepted / picked up / returned
    if (who) meta.push(escHtml(who));

    return '<div data-loan-id="'+escHtml(l.id)+'" style="background:#fff;border:1px solid '+(_tlIsNow(l)?'#ef9a9a':'#e0e0e0')+';border-radius:10px;padding:14px;margin-bottom:10px">'+
      '<div style="display:flex;align-items:flex-start;gap:12px">'+
        (l.offeredPhotoUrl ? photoHtml : '<div style="width:48px;height:48px;background:#e8eaf6;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">🔧</div>')+
        '<div style="flex:1">'+
          '<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">'+typeTag+statusBadge+'</div>'+
          '<div style="font-size:13px;margin-bottom:4px">'+desc+'</div>'+
          (meta.length?'<div style="font-size:11px;color:#90a4ae">'+meta.join(' · ')+'</div>':'')+
          (actions?'<div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">'+actions+'</div>':'')+
        '</div>'+
      '</div>'+
    '</div>';
  }

  var html = '';
  if (active.length) html += active.map(renderLoan).join('');
  if (finished.length) {
    html += '<div style="font-weight:700;font-size:12px;color:#90a4ae;margin:16px 0 8px;text-transform:uppercase;letter-spacing:.5px">Past Loans</div>';
    html += finished.slice(0,10).map(renderLoan).join('');
  }
  container.innerHTML = html;
}

// SCENARIO A — Post a Need
function openNeedPostModal() {
  // r388 (Dawn 2026-12-05): "Who needs it?" is a real teammate, pre-set to me — free text let a need say "Joe" while only
  // the poster could manage it. The person picked becomes the borrower (see _tlIsMine / openOfferOnNeedModal).
  var team = (DB.team||[]).filter(function(m){ return m && m.name && m.active !== false; })
    .slice().sort(function(a,b){ return String(a.name).localeCompare(String(b.name)); });
  var me = _tlTeamByAny(_tlEmail()) || _tlTeamByAny(_tlMyName());
  var sel = document.getElementById('need-requester');
  if (sel) {
    sel.innerHTML = (me ? '' : '<option value="">— pick who needs it —</option>') + team.map(function(m){
      return '<option value="'+escHtml(String(m.id))+'"'+(me && m.id===me.id ? ' selected' : '')+'>'+escHtml(m.name)+(me && m.id===me.id ? ' (me)' : '')+'</option>'; }).join('');
  }
  ['need-item','need-when','need-job'].forEach(function(id){ var e=document.getElementById(id); if(e) e.value=''; });
  var wn = document.getElementById('need-when'); if (wn && typeof getTodayISO === 'function') wn.min = getTodayISO();   // r392: calendar, no past days
  needSetWhen('today');   // r394: Today unless they pick Right now or a date
  openModal('modal-post-need');
}
// r394 (Joe 2026-12-05): "I need it RIGHT NOW — anyone got one?" One tap; Right now alerts everyone with Tools access
// through the notification engine (trg_notif_tool_need_now → rule "Tool needed right now").
var _needWhenKind = 'today';
function needSetWhen(kind){
  _needWhenKind = (kind === 'now' || kind === 'date') ? kind : 'today';
  var box = document.getElementById('need-when-kind');
  if (box) Array.prototype.forEach.call(box.querySelectorAll('button[data-kind]'), function(b){
    var on = b.getAttribute('data-kind') === _needWhenKind;
    b.className = 'btn btn-sm ' + (on ? (_needWhenKind === 'now' ? 'btn-danger' : 'btn-primary') : 'btn-outline');
  });
  var d = document.getElementById('need-when'); if (d) d.style.display = _needWhenKind === 'date' ? '' : 'none';
  var h = document.getElementById('need-when-help'); if (h) h.style.display = _needWhenKind === 'now' ? '' : 'none';
}

function submitNeedPost() {
  var item      = ((document.getElementById('need-item')||{}).value||'').trim();
  var requester = ((document.getElementById('need-requester')||{}).value||'').trim();
  var who = requester ? _tlTeamByAny(requester) : null;   // r388: must be a real teammate
  if (!item)      { showToast('Please describe what you need','error'); return; }
  if (!who)       { showToast('Pick who needs it from the team list','error'); return; }
  var picked = ((document.getElementById('need-when')||{}).value||'').trim();
  if (_needWhenKind === 'date' && !picked) { showToast('Pick the date you need it, or choose Right now / Today','error'); return; }   // r394
  var loan = {
    id:              'tl-'+Date.now(),
    type:            'need',
    status:          'open',
    postedBy:        _tlMyName(),                          // r388: the poster is always the signed-in person
    postedById:      (_currentUser&&_currentUser.id)||'',
    postedByEmail:   _tlEmail(),
    neededBy:        who.name||'',                         // r388: who the tool is for (the borrower)
    neededById:      who.id||'',
    neededByEmail:   String(who.email||'').trim().toLowerCase(),
    postedAt:        getTodayISO(),
    itemDescription: item,
    urgency:         _needWhenKind,                        // r394: 'now' | 'today' | 'date' — 'now' alerts the team (DB trigger)
    whenNeeded:      _needWhenKind === 'date' ? picked : getTodayISO(),
    jobName:         (document.getElementById('need-job')||{}).value||''
  };
  _tlSave(loan).then(function(ok){ if(!ok) return;
    closeModal('modal-post-need');
    switchToolTab('borrows');
    showToast(loan.urgency === 'now' ? 'Need posted — the team is being alerted now' : 'Need posted — the team can now offer their tools','success');
  });
}

// SCENARIO B — Initiate a Loan Offer (lender starts it)
function openInitiateLoanModal() {
  var teamOpts = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.id)+'">'+escHtml(m.name)+'</option>'; }).join('');
  // List personal tools owned by current user
  var myTools = (DB.tools||[]).filter(function(t){ return t.ownerType==='personal' && t.ownerId===(_currentUser&&_currentUser.full_name); });
  var myToolOpts = myTools.length
    ? '<optgroup label="Your Personal Tools">'+myTools.map(function(t){ return '<option value="'+escHtml(t.id)+'">'+escHtml(t.name)+(t.tag?' ('+t.tag+')':'')+'</option>'; }).join('')+'</optgroup>'
    : '';

  document.getElementById('modal-offer-loan-body').removeAttribute('data-need-id');   // r392: a plain offer never inherits an old need
  document.getElementById('modal-offer-loan-body').innerHTML =
    '<p style="font-size:13px;color:#546e7a;margin-bottom:14px">You\'re offering to loan a tool to a colleague. They\'ll need to accept and take responsibility before it\'s official.</p>'+
    '<label>Who are you loaning to? *</label>'+
    '<select id="offer-recipient" style="width:100%;padding:8px;border:1px solid #e0e0e0;border-radius:6px"><option value="">— Select a team member —</option>'+teamOpts+'</select>'+
    '<div style="margin-top:12px"><label>What are you loaning? *</label>'+
    (myTools.length
      ? '<div style="margin-bottom:6px"><select id="offer-tool-select" onchange="onOfferToolSelect(this)" style="width:100%;padding:8px;border:1px solid #e0e0e0;border-radius:6px"><option value="">— Select from your tools or describe below —</option>'+myToolOpts+'</select></div>'
      : '')+
    '<input id="offer-tool-name" placeholder="Tool name / description (e.g. Klein wire stripper)"></div>'+
    '<div style="margin-top:12px"><label>Tool Photo</label>'+
    '<div style="display:flex;align-items:center;gap:10px;margin-top:6px">'+
      '<div id="offer-photo-preview" onclick="document.getElementById(\'offer-photo-input\').click()" style="width:64px;height:64px;border:2px dashed #e0e0e0;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:26px;cursor:pointer;overflow:hidden;background:#f8f9fa">📷</div>'+
      '<div>'+
        '<button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById(\'offer-photo-input\').click()">📷 Take or Upload Photo</button>'+
        '<input type="file" id="offer-photo-input" accept="image/*" style="display:none" onchange="onOfferPhotoSelected(this)">'+
        '<div style="font-size:11px;color:#90a4ae;margin-top:4px">A photo helps the recipient confirm they got the right item.</div>'+
      '</div>'+
    '</div>'+
    '<input type="hidden" id="offer-photo-url"></div>'+
    '<div style="margin-top:12px"><label>Return Expected By</label>'+
    '<input id="offer-return" type="date" value="'+new Date(Date.now()+7*86400000).toISOString().split('T')[0]+'"></div>'+
    '<div style="margin-top:10px"><label>Note (optional)</label>'+
    '<input id="offer-note" placeholder="Any conditions or details..."></div>';

  openModal('modal-offer-loan');
}

function onOfferToolSelect(sel) {
  if (!sel.value) return;
  var tool = (DB.tools||[]).find(function(t){ return t.id===sel.value; });
  if (!tool) return;
  var nameEl = document.getElementById('offer-tool-name');
  if (nameEl) nameEl.value = tool.name + (tool.tag?' ('+tool.tag+')':'');
  if (tool.photoUrl) {
    document.getElementById('offer-photo-url').value = tool.photoUrl;
    var preview = document.getElementById('offer-photo-preview');
    if (preview) preview.innerHTML = '<img src="'+escHtml(tool.photoUrl)+'" style="width:100%;height:100%;object-fit:cover">';
  }
}

async function onOfferPhotoSelected(input) {
  var file=input.files[0]; if(!file) return;
  var preview=document.getElementById('offer-photo-preview');
  if(preview) preview.innerHTML='<div style="font-size:11px;color:#1565c0">Uploading\u2026</div>';
  var url = await _uploadToolPhotoFile(file, 'loan');
  if(!url){ if(preview) preview.innerHTML='\ud83d\udcf7'; return; }
  document.getElementById('offer-photo-url').value=url;
  if(preview) preview.innerHTML='<img src="'+url+'" style="width:100%;height:100%;object-fit:cover">';
}

function submitLoanOffer() {
  var recipientVal = ((document.getElementById('offer-recipient')||{}).value||'').trim();
  var toolName  = ((document.getElementById('offer-tool-name')||{}).value||'').trim();
  var photoUrl  = (document.getElementById('offer-photo-url')||{}).value||'';
  var rm = _tlTeamByAny(recipientVal);
  if (!rm)       { showToast('Please select who you are loaning to','error'); return; }
  if (!toolName)  { showToast('Please describe the tool','error'); return; }
  var loan = {
    id:              'tl-'+Date.now(),
    type:            'offer',
    status:          'open',  // waiting for recipient to accept
    offeredBy:       _tlMyName(),
    offeredById:     (_currentUser&&_currentUser.id)||'',
    offeredByEmail:  _tlEmail(),
    offeredAt:       getTodayISO(),
    offeredToolName: toolName,
    offeredPhotoUrl: photoUrl,
    recipientName:   rm.name||'',
    recipientId:     rm.id||'',
    recipientEmail:  (rm.email||'').trim().toLowerCase(),
    expectedReturn:  (document.getElementById('offer-return')||{}).value||'',
    note:            (document.getElementById('offer-note')||{}).value||''
  };
  // r392: "Offer My Tool" on a need links the offer to it (the id was stored but never read before r392)
  var needId = (document.getElementById('modal-offer-loan-body')||{getAttribute:function(){return '';}}).getAttribute('data-need-id') || '';
  if (needId && getToolLoans().some(function(n){ return n.id === needId && n.type === 'need'; })) loan.needId = needId;
  _tlSave(loan).then(function(ok){ if(!ok) return;
    closeModal('modal-offer-loan');
    switchToolTab('borrows');
    showToast('Loan offer sent to '+(rm.name||'')+' — waiting for acceptance','success');
  });
}

// Someone offers on a posted need
function openOfferOnNeedModal(loanId) {
  var loan = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  // Pre-fill the offer modal targeting the person who posted the need
  openInitiateLoanModal();
  setTimeout(function(){
    var recip = document.getElementById('offer-recipient');
    var pm = _tlTeamByAny(loan.neededById||loan.neededByEmail||loan.neededBy||'') || _tlTeamByAny(loan.postedById||loan.postedByEmail||loan.postedBy);   // r388: the offer goes to whoever NEEDS it
    if (recip) recip.value = pm ? pm.id : '';
    var note = document.getElementById('offer-note');
    if (note) note.value = 'Responding to need: '+loan.itemDescription;
    // Store the need loan id so we can link them on submit
    document.getElementById('modal-offer-loan-body').setAttribute('data-need-id', loanId);
  }, 100);
}

// Recipient accepts the loan offer
function openAcceptLoanModal(loanId) {
  var loan = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  var photoHtml = loan.offeredPhotoUrl
    ? photoThumb(loan.offeredPhotoUrl, loan.offeredToolName||'', 72)
    : '<div style="width:72px;height:72px;background:#e8eaf6;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:32px">🔧</div>';

  document.getElementById('modal-accept-loan-body').innerHTML =
    '<div style="background:#f8f9fa;border-radius:8px;padding:14px;margin-bottom:14px;display:flex;align-items:center;gap:14px">'+
      photoHtml+
      '<div>'+
        '<div style="font-weight:800;font-size:16px">'+escHtml(loan.offeredToolName||loan.itemDescription||'Tool')+'</div>'+
        '<div style="font-size:13px;color:#546e7a;margin-top:2px">Offered by <strong>'+escHtml(loan.offeredBy||'')+'</strong></div>'+
        (loan.expectedReturn?'<div style="font-size:12px;color:#546e7a">Return by '+escHtml(_tlDay(loan.expectedReturn))+'</div>':'')+   // r393: readable date
        (loan.note?'<div style="font-size:12px;color:#546e7a;margin-top:2px;font-style:italic">'+escHtml(loan.note)+'</div>':'')+
      '</div>'+
    '</div>'+
    '<div style="background:#fff3e0;border:1px solid #ffcc02;border-radius:8px;padding:12px;font-size:13px">'+
      '<strong>⚠ By accepting, you agree:</strong><br>'+
      '<ul style="margin:6px 0 0 16px;padding:0;font-size:12px;color:#555">'+
        '<li>You are responsible for this tool while it\'s in your possession</li>'+
        '<li>Any damage or loss is your responsibility, not the company\'s</li>'+
        '<li>You will return it by '+escHtml(loan.expectedReturn ? _tlDay(loan.expectedReturn) : 'the agreed date')+'</li>'+
      '</ul>'+
    '</div>'+
    '<input type="hidden" id="accept-loan-id" value="'+escHtml(loanId)+'">';

  openModal('modal-accept-loan');
}

function acceptLoanOffer() {
  var loanId = (document.getElementById('accept-loan-id')||{}).value||'';
  var loan   = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  // r383: an offer is accepted by the person it was offered TO; a need's offer by the person who posted the need.
  var mayAccept = loan.type === 'need' ? _tlIsMine(loan) : _tlIsForMe(loan);
  if (!mayAccept) { closeModal('modal-accept-loan'); _tlRefuse(); return; }
  loan.status     = 'accepted';
  loan.acceptedAt = getTodayISO();
  _tlStamp(loan, 'accepted');
  _tlSave(loan).then(async function(ok){ if(!ok) return;
    // r392: accepting an offer that answers a need closes that need ("Filled") — no second card to clean up
    var need = loan.needId ? getToolLoans().find(function(n){ return n.id === loan.needId && n.type === 'need'; }) : null;
    if (need && need.status === 'open') {
      need.status = 'filled'; need.filledAt = getTodayISO(); need.filledBy = loan.offeredBy || ''; need.filledByOfferId = loan.id;
      await _tlSave(need);
    }
    closeModal('modal-accept-loan');
    renderToolLoansTab();
    showToast('Loan accepted — click Mark as Picked Up when you have it' + (need ? ' (your need is marked filled)' : ''),'success');
  });
}

function declineLoan(loanId) {
  var loan = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  if (!_tlInLoan(loan)) { _tlRefuse(); return; }   // r383
  loan.status = loan.type==='need' ? 'open' : 'cancelled';
  // r383: clear the declined offerer's identity too, or they'd still count as "in" the loan by email
  if (loan.type==='need') { loan.offeredBy=''; loan.offeredById=''; loan.offeredByEmail=''; loan.offeredPhotoUrl=''; loan.offeredToolName=''; loan.status='open'; }
  else loan.status = 'cancelled';
  _tlSave(loan).then(function(ok){ if(!ok) return;
    renderToolLoansTab();
    showToast('Offer declined','info');
  });
}

async function cancelLoan(loanId) {
  var loan = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  if (!(_tlIsMine(loan) || (typeof hasPermission === 'function' && hasPermission('tool.checkout_other')))) { _tlRefuse(); return; }   // r383
  if (!(await showConfirm('Cancel this loan/need?', { title:'Cancel', okLabel:'Yes, cancel' }))) return;   // r370: in-app dialog
  loan.status='cancelled';
  _tlSave(loan).then(function(ok){ if(ok) renderToolLoansTab(); });
}

function activateLoan(loanId) {
  var loan = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  if (!_tlCanMove(loan)) { _tlRefuse(); return; }   // r383
  loan.status='active';
  loan.pickedUpAt=getTodayISO();
  _tlStamp(loan, 'pickedUp');
  _tlSave(loan).then(function(ok){ if(!ok) return;
    renderToolLoansTab();
    showToast('Marked as picked up — loan is now active','success');
  });
}

function returnLoan(loanId) {
  var loan = getToolLoans().find(function(l){ return l.id===loanId; }); if(!loan) return;
  if (!_tlCanMove(loan)) { _tlRefuse(); return; }   // r383
  loan.status='returned';
  loan.returnedAt=getTodayISO();
  _tlStamp(loan, 'returned');
  _tlSave(loan).then(function(ok){ if(!ok) return;
    renderToolLoansTab();
    showToast('Loan returned ✓','success');
  });
}

// ---- END TOOL LOAN SYSTEM ----

function renderBorrowRequestsTab() {
  var container = document.getElementById('borrow-requests-list');
  if (!container) return;
  var allRequests = [];
  (DB.tools||[]).forEach(function(t) {
    if (t.ownerType !== 'personal') return;
    (t.personalShareRequests||[]).forEach(function(r) {
      allRequests.push(Object.assign({}, r, { toolId:t.id, toolName:t.name, toolTag:t.tag, ownerName:t.ownerId, toolPhotoUrl:t.photoUrl }));
    });
  });
  if (!allRequests.length) {
    container.innerHTML = '<div style="text-align:center;color:#90a4ae;padding:24px">No loan requests yet.</div>';
    return;
  }
  var pending  = allRequests.filter(function(r){ return r.status==='pending'; });
  var approved = allRequests.filter(function(r){ return r.status==='approved'||r.status==='picked_up'; });
  var denied   = allRequests.filter(function(r){ return r.status==='denied'; });

  function renderRequest(r) {
    var ph = r.toolPhotoUrl ? photoThumb(r.toolPhotoUrl, r.toolName, 40) : '<div style="width:40px;height:40px;background:#e8eaf6;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:18px">🔧</div>';
    var statusBadge = r.status==='pending'   ? '<span style="background:#ff9800;color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700">⏳ Pending</span>'
                    : r.status==='approved'  ? '<span style="background:#2e7d32;color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700">✓ Approved</span>'
                    : r.status==='picked_up' ? '<span style="background:#1565c0;color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700">📦 Out</span>'
                    : '<span style="background:#c62828;color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700">✗ Denied</span>';
    var isOwnerOrAdmin = r.ownerName===(_currentUser&&_currentUser.full_name) || (_currentUser&&(_currentUser.role==='owner'||_currentUser.role==='manager'));
    var actions = '';
    if (r.status==='pending' && isOwnerOrAdmin) {
      actions = '<div style="display:flex;gap:6px;margin-top:8px">'+
        '<button class="btn btn-success btn-sm" onclick="approveBorrowRequest(\''+escHtml(r.toolId)+'\',\''+escHtml(r.id)+'\')">✓ Approve</button>'+
        '<button class="btn btn-danger btn-sm" onclick="denyBorrowRequest(\''+escHtml(r.toolId)+'\',\''+escHtml(r.id)+'\')">✗ Deny</button>'+
      '</div>';
    }
    if (r.status==='approved') {
      actions = '<div style="margin-top:8px"><button class="btn btn-outline btn-sm" onclick="convertBorrowToCheckout(\''+escHtml(r.toolId)+'\',\''+escHtml(r.id)+'\')">📦 Mark as Picked Up</button></div>';
    }
    return '<div style="background:#fff;border:1px solid #e0e0e0;border-radius:10px;padding:12px;margin-bottom:10px">'+
      '<div style="display:flex;align-items:center;gap:10px">'+ph+
        '<div style="flex:1"><div style="font-weight:800;font-size:14px">'+escHtml(r.toolName)+'</div>'+
        '<div style="font-size:11px;color:#546e7a">Owner: <strong>'+escHtml(r.ownerName||'')+'</strong></div></div>'+
        statusBadge+'</div>'+
      '<div style="margin-top:8px;font-size:12px;color:#546e7a"><strong>'+escHtml(r.requesterName||'')+'</strong> is requesting a loan'+
        (r.duration?' for <strong>'+escHtml(r.duration)+'</strong>':'')+' · '+escHtml(r.requestedAt||'')+'</div>'+
      (r.note?'<div style="font-size:12px;color:#546e7a;margin-top:4px;font-style:italic">'+escHtml(r.note)+'</div>':'')+
      (r.denyReason?'<div style="font-size:12px;color:#c62828;margin-top:4px">Denied: '+escHtml(r.denyReason)+'</div>':'')+
      actions+'</div>';
  }
  var html = '';
  if (pending.length)  html += '<div style="font-weight:700;font-size:13px;margin-bottom:8px;color:#e65100">⏳ Pending ('+pending.length+')</div>'+pending.map(renderRequest).join('');
  if (approved.length) html += '<div style="font-weight:700;font-size:13px;margin:12px 0 8px;color:#2e7d32">✓ Approved / Out</div>'+approved.map(renderRequest).join('');
  if (denied.length)   html += '<div style="font-weight:700;font-size:13px;margin:12px 0 8px;color:#c62828">✗ Denied</div>'+denied.map(renderRequest).join('');
  container.innerHTML = html;
}

function openBorrowRequestModal(toolId) {
  var tool = (DB.tools||[]).find(function(t){ return t.id===toolId; }); if(!tool) return;
  var teamOpts = (DB.team||[]).map(function(m){ return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>'; }).join('');
  var ph = tool.photoUrl ? photoThumb(tool.photoUrl, tool.name, 48) : '<span style="font-size:30px">🔧</span>';
  document.getElementById('modal-borrow-body').innerHTML =
    '<div style="background:#f8f9fa;border-radius:8px;padding:12px;margin-bottom:14px;display:flex;align-items:center;gap:12px">'+
      ph+'<div><div style="font-weight:800;font-size:15px">'+escHtml(tool.name)+'</div>'+
      '<div style="font-size:12px;color:#546e7a">Personal tool owned by <strong>'+escHtml(tool.ownerId||'')+'</strong></div>'+
      (tool.tag?'<span class="asset-tag-badge">'+escHtml(tool.tag)+'</span>':'')+'</div></div>'+
    '<div style="background:#fff3e0;border:1px solid #ffcc02;border-radius:8px;padding:10px;margin-bottom:14px;font-size:12px">'+
      '⚠ <strong>Your responsibility:</strong> You are accountable for any damage to this tool during the loan period.</div>'+
    '<label>Your Name *</label>'+
    '<input id="borrow-requester" list="borrow-team-list" placeholder="Your name">'+
    '<datalist id="borrow-team-list">'+teamOpts+'</datalist>'+
    '<div style="margin-top:10px"><label>How Long Do You Need It? *</label>'+
    '<input id="borrow-duration" placeholder="e.g. 2 days, this week, until Friday"></div>'+
    '<div style="margin-top:10px"><label>Reason / Note</label>'+
    '<input id="borrow-note" placeholder="What job or purpose? (optional)"></div>'+
    '<input type="hidden" id="borrow-tool-id" value="'+escHtml(toolId)+'">';
  openModal('modal-borrow-request');
}

function submitBorrowRequest() {
  var toolId    = (document.getElementById('borrow-tool-id')||{}).value||'';
  var requester = ((document.getElementById('borrow-requester')||{}).value||'').trim();
  var duration  = ((document.getElementById('borrow-duration')||{}).value||'').trim();
  if (!requester) { showToast('Please enter your name','error'); return; }
  if (!duration)  { showToast('Please enter how long you need it','error'); return; }
  var tool = (DB.tools||[]).find(function(t){ return t.id===toolId; }); if(!tool) return;
  if (requester===tool.ownerId) { showToast('You own this tool!','info'); return; }
  if (!tool.personalShareRequests) tool.personalShareRequests=[];
  tool.personalShareRequests.push({
    id:            'br-'+Date.now(),
    requesterId:   requester,
    requesterName: requester,
    duration:      duration,
    note:          (document.getElementById('borrow-note')||{}).value||'',
    status:        'pending',
    requestedAt:   getTodayISO()
  });
  saveDB();
  closeModal('modal-borrow-request');
  renderTools();
  showToast('Loan request sent to '+tool.ownerId,'success');
}

function approveBorrowRequest(toolId, requestId) {
  var tool = (DB.tools||[]).find(function(t){ return t.id===toolId; }); if(!tool) return;
  var req  = (tool.personalShareRequests||[]).find(function(r){ return r.id===requestId; }); if(!req) return;
  req.status='approved'; req.approvedAt=getTodayISO();
  saveDB(); renderBorrowRequestsTab();
  showToast('Loan approved — '+req.requesterName+' can pick it up','success');
}

async function denyBorrowRequest(toolId, requestId) {
  var tool = (DB.tools||[]).find(function(t){ return t.id===toolId; }); if(!tool) return;
  var req  = (tool.personalShareRequests||[]).find(function(r){ return r.id===requestId; }); if(!req) return;
  var reason = (await showPrompt('Deny request', 'Reason for denying (optional):', { value: '' }))||'';   // r370: in-app dialog
  req.status='denied'; req.denyReason=reason; req.deniedAt=getTodayISO();
  saveDB(); renderBorrowRequestsTab(); showToast('Request denied','info');
}

function convertBorrowToCheckout(toolId, requestId) {
  var tool = (DB.tools||[]).find(function(t){ return t.id===toolId; }); if(!tool) return;
  var req  = (tool.personalShareRequests||[]).find(function(r){ return r.id===requestId; }); if(!req) return;
  if (!DB.toolCheckouts) DB.toolCheckouts=[];
  var ret=new Date(); ret.setDate(ret.getDate()+7);
  var _borrowCo = {
    id:'co-'+Date.now(), toolId:toolId, toName:req.requesterName, jobName:req.note||'',
    date:getTodayISO(), expectedReturn:ret.toISOString().split('T')[0],
    returnedAt:null, status:'checked_out', groupsIncluded:[],
    isPersonalBorrow:true, ownerName:tool.ownerId||'', borrowRequestId:requestId
  };
  DB.toolCheckouts.push(_borrowCo);
  req.status='picked_up'; req.pickedUpAt=getTodayISO();
  saveDB(); _coPersist(_borrowCo); renderTools();
  showToast(req.requesterName+' picked up '+tool.name,'success');
}

// ---- END PERSONAL TOOL SHARING ----

var _barcodeInterval = null;

function openBarcodeScanner() {
  var bar = document.getElementById('barcode-scan-bar');
  if (bar) {
    bar.style.display = bar.style.display==='none' ? 'block' : 'none';
    if (bar.style.display==='block') {
      setTimeout(function(){
        var inp=document.getElementById('barcode-input');
        if(inp){inp.value='';inp.focus();}
      },100);
    } else {
      closeBarcodeScanner();
    }
  }
}

function closeBarcodeScanner() {
  stopCamera();
  var bar=document.getElementById('barcode-scan-bar'); if(bar) bar.style.display='none';
  var res=document.getElementById('barcode-result'); if(res) res.innerHTML='';
}

function onBarcodeInput(val) {
  // USB barcode readers send the full barcode then Enter — auto-lookup on Enter is handled by onkeydown
  // For typed input, show suggestions after 3 chars
  if (val.length >= 3) {
    var matches=(DB.tools||[]).filter(function(t){
      return (t.tag||'').toLowerCase().includes(val.toLowerCase())||
             (t.name||'').toLowerCase().includes(val.toLowerCase());
    }).slice(0,5);
    if (matches.length===1) lookupBarcode(matches[0].tag);
  }
}

function lookupBarcode(val) {
  var tag=(val||'').trim();
  if (!tag) return;
  var result=document.getElementById('barcode-result'); if(!result) return;

  // (fix hg) tolerant match: a scanned Code128 tag ("TCSS -011") must find the tool whose tag is
  // "TCSS -011" even if spacing / case / dashes drift between the sticker and the stored value.
  // Exact (case-insensitive) first, then a normalized compare (letters+digits only, uppercased).
  var _tagNorm=function(s){ return String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,''); };
  var _want=_tagNorm(tag);
  var tool=(DB.tools||[]).find(function(t){
    return (t.tag||'').toLowerCase()===tag.toLowerCase()||
           t.id===tag||
           (_want && _tagNorm(t.tag)===_want)||
           (_want && _tagNorm(t.id)===_want);
  });

  if (!tool) {
    result.innerHTML='<div style="background:#ffebee;border-radius:8px;padding:12px;color:#c62828;font-weight:700">❌ Tag not found: '+escHtml(tag)+'<br><span style="font-size:11px;font-weight:400">This tag is not assigned to any tool. Add the tool first.</span></div>';
    return;
  }

  var co=(DB.toolCheckouts||[]).find(function(c){return c.toolId===tool.id&&!c.returnedAt&&!c.isGroupSplit;});
  var statusHtml=co
    ? '<span class="barcode-result-status brs-checked-out">🔄 Checked Out to '+escHtml(co.toName||'')+'</span>'
    : '<span class="barcode-result-status brs-available">✓ Available</span>';

  result.innerHTML='<div class="barcode-result-card">'+
    '<div class="barcode-result-tag">'+escHtml(tool.tag||'')+'</div>'+
    '<div class="barcode-result-name">'+escHtml(tool.name||'')+'</div>'+
    '<div class="barcode-result-meta">'+escHtml(tool.cat||'')+(tool.location?' · '+escHtml(tool.location):'')+'</div>'+
    statusHtml+
    (co
      ? '<br><button class="btn btn-success btn-sm" onclick="checkinTool(\''+co.id+'\');closeBarcodeScanner()">✓ Return Now</button>'
      : '<br><button class="btn btn-primary btn-sm" onclick="checkoutTool(\''+tool.id+'\')">Check Out</button>')+
    ((typeof hasPermission!=='function' || hasPermission('tool.edit')) ? ' <button class="btn btn-outline btn-sm" onclick="editTool(\''+tool.id+'\')">Edit</button>' : '')+
  '</div>';
}

function toggleCamera() {
  // (fix hg, 2026-11-11) REAL camera decoding via the shared scanner (ProBidScan): native
  // BarcodeDetector on Android, bundled ZXing fallback on iPhone/iPad. Decodes the Code128
  // "TCSS -001" asset stickers and feeds the tag straight into the existing lookup. This replaces
  // the old camera that only showed a video feed and never decoded (it literally noted "Full
  // barcode decoding requires a library like ZXing"). USB/typed entry below is unchanged.
  if (window.ProBidScan) {
    ProBidScan.open({ title:'📷 Scan Asset Tag', onCode:function(code){
      var inp=document.getElementById('barcode-input'); if(inp) inp.value=code;
      if (typeof lookupBarcode==='function') lookupBarcode(code);
    }});
  } else {
    showToast('Scanner unavailable — type the tag or use the USB scanner','warning',3000);
  }
}

function stopCamera() {
  if (_cameraStream) {
    _cameraStream.getTracks().forEach(function(t){t.stop();});
    _cameraStream=null;
  }
  clearInterval(_barcodeInterval);
}

// =============================================
// END TOOLS & ASSETS
// =============================================

