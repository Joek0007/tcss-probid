// ============================================================
// DISPATCH BOARD — Full Multi-Crew Edition
// ============================================================

var _dispatchRefreshTimer = null;
var _dispatchDragJob      = null;
var _dispatchDragSource   = null;
var _dispatchStatusFilter = '';

var DISPATCH_START_HOUR  = 6;
var DISPATCH_END_HOUR    = 20;
var DISPATCH_TOTAL_HRS   = DISPATCH_END_HOUR - DISPATCH_START_HOUR;
var DISPATCH_MINS_TOTAL  = DISPATCH_TOTAL_HRS * 60;

var JOB_PALETTE = [
  {bg:'#1565c0',border:'#0d47a1',text:'#fff'},
  {bg:'#2e7d32',border:'#1b5e20',text:'#fff'},
  {bg:'#6a1b9a',border:'#4a148c',text:'#fff'},
  {bg:'#e65100',border:'#bf360c',text:'#fff'},
  {bg:'#00695c',border:'#004d40',text:'#fff'},
  {bg:'#ad1457',border:'#880e4f',text:'#fff'},
  {bg:'#37474f',border:'#263238',text:'#fff'},
  {bg:'#558b2f',border:'#33691e',text:'#fff'},
  {bg:'#4527a0',border:'#311b92',text:'#fff'},
  {bg:'#c62828',border:'#b71c1c',text:'#fff'},
];
var _jobColorMap = {};

function getJobColor(jobId) {
  if (_jobColorMap[jobId] === undefined) {
    _jobColorMap[jobId] = Object.keys(_jobColorMap).length % JOB_PALETTE.length;
  }
  return JOB_PALETTE[_jobColorMap[jobId]];
}

var TECH_STATUS = {
  out:         {dot:'#d0d0d0',label:'Off Clock',  text:'#90a4ae',pulse:false},
  at_homebase: {dot:'#1565c0',label:'At Base',    text:'#1565c0',pulse:false},
  traveling:   {dot:'#1565c0',label:'Traveling',  text:'#1565c0',pulse:true},
  onsite:      {dot:'#2e7d32',label:'On Site',    text:'#2e7d32',pulse:true},
  break:       {dot:'#e65100',label:'On Break',   text:'#e65100',pulse:false},
  lunch:       {dot:'#6a1b9a',label:'At Lunch',   text:'#6a1b9a',pulse:false},
  returning:   {dot:'#1565c0',label:'Returning',  text:'#1565c0',pulse:true},
  complete:    {dot:'#90a4ae',label:'Done Today', text:'#90a4ae',pulse:false},
};

function getJobCrew(job) {
  if (job.crew && job.crew.length) return job.crew;
  if (job.assignedTo) return [{techName:job.assignedTo,role:'lead',addedDate:job.scheduledDate||getTodayISO()}];
  return [];
}

function getJobLead(job) {
  var crew = getJobCrew(job);
  var lead = crew.find(function(c){return c.role==='lead';});
  return lead ? lead.techName : (crew[0]?crew[0].techName:'');
}

function isCrewMember(job, techName) {
  return getJobCrew(job).some(function(c){return c.techName===techName;});
}

function addCrewMember(job, techName, role) {
  if (!job.crew) job.crew = getJobCrew(job);
  var existing = job.crew.find(function(c){return c.techName===techName;});
  if (existing) { existing.role=role||existing.role; return; }
  job.crew.push({techName:techName,role:role||'helper',addedDate:getTodayISO()});
  job.assignedTo = getJobLead(job);
}

function removeCrewMember(job, techName) {
  if (!job.crew) job.crew = getJobCrew(job);
  job.crew = job.crew.filter(function(c){return c.techName!==techName;});
  if (job.crew.length && !job.crew.find(function(c){return c.role==='lead';})) {
    job.crew[0].role = 'lead';
  }
  job.assignedTo = getJobLead(job)||'';
}

function setCrewLead(job, techName) {
  if (!job.crew) job.crew = getJobCrew(job);
  job.crew.forEach(function(c){c.role=c.techName===techName?'lead':'helper';});
  // Move the lead to the front. For WO-backed jobs the crew is rebuilt from
  // wo.assignedTechs on every render and whoever is FIRST becomes the lead, so the
  // new lead must be persisted as assignedTechs[0] or the change snaps back.
  var li = job.crew.findIndex(function(c){ return c.techName===techName; });
  if (li > 0) { job.crew.unshift(job.crew.splice(li,1)[0]); }
  job.assignedTo = techName;
}

// Write job changes back to the WO in DB.workOrders
function _saveJobToWO(job) {
  if (!job || !job._isWO) return; // not a WO-backed job
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===job.id; });
  if (!wo) return;
  // Sync crew → assignedTechs
  var crew = job.crew || [];
  wo.assignedTechs = crew.map(function(c){ return c.techName; });
  // Sync schedule
  if (job.scheduledDate) wo.scheduledDate = job.scheduledDate;
  if (job.scheduledTime) wo.scheduledTime = job.scheduledTime;
  // WS-1: route status through the gate so a dispatch-board word (Scheduled/In Progress/On Hold/…)
  // only ever lands on the WO as a configured status id. We do our own combined cloud update below,
  // so no save/push here. Reflect the normalized value back onto the job view for the render.
  if (job.status) { job.status = setWOStatus(wo, job.status, {noSave:true, noPush:true}); }
  if (job.scheduledDuration != null) wo.scheduledDuration = job.scheduledDuration;  // persist timeline duration (WO-backed jobs)
  saveDB();
  // Push to Supabase
  if (typeof _sb !== 'undefined' && _sb) {
    _sb.from('work_orders').update({
      assigned_techs: wo.assignedTechs,
      assigned_tech_ids: _woTechIds(wo.assignedTechs),
      status: wo.status||null,
      scheduled_date: wo.scheduledDate||null,
      scheduled_time: wo.scheduledTime||null,
      scheduled_duration: (wo.scheduledDuration!=null ? wo.scheduledDuration : null),
    }).eq('id', wo.id).then(function(r){
      if (r && r.error) console.warn('[Dispatch] WO update error:', r.error.message);
    });
  }
  // r284 — the dispatch SMS for a newly-assigned tech now flows through the ONE
  // notification engine (this update wrote assigned_tech_ids above → trg_notif_wo_assigned
  // → fn_notif_dispatch → notification_outbox). The Dispatch Board no longer sends it
  // directly, same as the WO modal. The manual "send dispatch SMS now" button stays.
}


// ── Tech → WO Pool Card assignment ───────────────────────────────────────────
function dispatchTechDragStart(e, techName) {
  _dispatchDragTech = techName;
  e.dataTransfer.setData('text/plain', 'TECH:' + techName);
  e.dataTransfer.effectAllowed = 'copy';
  e.currentTarget.classList.add('dragging');
}
function dispatchTechDragEnd(e) {
  _dispatchDragTech = null;
  e.currentTarget.classList.remove('dragging');
}
function dispatchPoolCardDragOver(e) {
  // Only accept if a tech is being dragged
  if (!_dispatchDragTech) return;
  e.preventDefault();
  e.stopPropagation(); // Don't let timeline show snap guide for tech drags
  e.dataTransfer.dropEffect = 'copy';
  e.currentTarget.classList.add('drag-over');
}
function dispatchPoolCardDragLeave(e) {
  e.currentTarget.classList.remove('drag-over');
}
function dispatchPoolCardDrop(e, woId) {
  e.preventDefault();
  e.stopPropagation(); // Prevent timeline ondrop from also firing
  e.currentTarget.classList.remove('drag-over');
  var techName = _dispatchDragTech;
  if (!techName || !woId) return;
  _dispatchDragTech = null;

  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;

  // Add tech to WO if not already assigned
  if (!wo.assignedTechs) wo.assignedTechs = [];
  var already = wo.assignedTechs.some(function(t){
    return (typeof t==='string'?t:(t.name||'')).toLowerCase()===techName.toLowerCase();
  });
  if (already) { showToast(techName+' is already assigned', 'info', 2000); return; }

  wo.assignedTechs.push(techName);
  saveDB();

  // Sync to Supabase
  if (typeof _sb !== 'undefined' && _sb) {
    // r695: the work order's team is also who sees its Work Tracking job — a refused save must never look saved (rule 222)
    _sb.from('work_orders').update({ assigned_techs: wo.assignedTechs, assigned_tech_ids: _woTechIds(wo.assignedTechs) })
      .eq('id', wo.id).select('id').then(function(r){
        if (r && (r.error || !(r.data||[]).length)) {
          wo.assignedTechs = wo.assignedTechs.filter(function(t){ return (typeof t === 'string' ? t : (t && t.name) || '') !== techName; });
          saveDB();
          if (typeof renderDispatchBoard === 'function') { try { renderDispatchBoard(); } catch(e) {} }
          if (typeof showToast === 'function') showToast(techName + ' was NOT added — ' + (r.error ? (r.error.message || r.error) : 'the server kept the old team'), 'error', 9000);
        }
      });
  }

  // Send SMS — guarded by the same wo.smsNotified array used elsewhere so a
  // tech doesn't get a duplicate text if this assignment also triggers the
  // Work Order modal's or calendar sync's notification logic.
  if (typeof sendSMS === 'function') {
    if (!wo.smsNotified) wo.smsNotified = [];
    if (wo.smsNotified.indexOf(techName) < 0) {
      var member = (DB.team||[]).find(function(m){ return m.name === techName; });
      if (member && member.phone && member.smsEnabled !== false) {
        wo.smsNotified.push(techName);
        saveDB();
        var _coA = (typeof coLabel==='function' ? coLabel() : '');
        var assignMsg = (_coA ? _coA+': ' : '') + 'You have been assigned to ' + (wo.woNumber||wo.description||'Work Order');
        if (wo.scheduledDate) assignMsg += ' — starting ' + wo.scheduledDate;
        assignMsg += '. Open the ProBid app for details.';
        sendSMS(member.phone, assignMsg).then(function(ok){
          if (!ok) {
            var idx = wo.smsNotified.indexOf(techName);
            if (idx >= 0) wo.smsNotified.splice(idx, 1);
            saveDB();
          }
        });
      }
    }
  }

  showToast(techName + ' assigned to ' + (wo.woNumber||'WO'), 'success', 3000);
  renderDispatchBoard();
  // If crew panel is open for this WO, refresh it in real time
  var panel = document.getElementById('dispatch-detail-panel');
  if (panel && panel.getAttribute('data-wo-id') === woId) {
    openDispatchDetail(woId);
  }
}

// Helpers for active work strip
function dispatchActiveStripDragStart(e) {
  var card = e.currentTarget;
  var jobId = card.getAttribute('data-job-id');
  if (jobId) onDispatchDragStart(e, jobId, 'active');
}
function dispatchScheduleFromStrip(e) {
  e.stopPropagation();
  var card = e.currentTarget.closest('.dispatch-active-wo-card');
  if (card) scheduleWO(card.getAttribute('data-job-id'));
}


function _woHasHours(woId) {
  try {
    // Check all sources of logged time
    // 1. WO Labor tab entries
    var labor = (DB.woLabor||[]).filter(function(l){ return l.woId===woId||l.wo_id===woId; });
    if (labor.length) return true;
    // 2. Field log entries with hours
    var logs = (DB.woFieldLogs||[]).filter(function(l){
      return (l.woId===woId||l.wo_id===woId) && ((l.hoursWorked||l.hours_worked||0)>0);
    });
    if (logs.length) return true;
    // 3. Time clock entries linked to this WO
    var clock = (DB.timeEntries||[]).filter(function(t){
      return (t.woId===woId||t.wo_id===woId||t.jobId===woId);
    });
    if (clock.length) return true;
    // 4. If WO status is beyond Scheduled — work has been done
    var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
    if (wo) {
      var safeToReset = ['New','Scheduled'];
      if (safeToReset.indexOf(wo.status)===-1) return true;
    }
    return false;
  } catch(e) { return false; }
}

function dispatchResetWO(e) {
  e.stopPropagation();
  var card = e.currentTarget.closest ? e.currentTarget.closest('[data-job-id]') : null;
  var woId = card ? card.getAttribute('data-job-id') : e.currentTarget.getAttribute('data-wo-id');
  if (!woId) return;
  if (_woHasHours(woId)) {
    showToast('Cannot reset — labor hours are logged','warning',3000);
    return;
  }
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;
  setWOStatus(wo, 'New', {noSave:true, noPush:true}); wo.scheduledDate=''; wo.scheduledTime=''; wo.assignedTechs=[];
  saveDB();
  if (typeof _sb!=='undefined' && _sb) {
    _sb.from('work_orders').update({status:wo.status,scheduled_date:null,scheduled_time:null,assigned_techs:[],assigned_tech_ids:[]}).eq('id',wo.id).then(function(){});
  }
  showToast('WO reset to New — moved to Unscheduled','success',3000);
  renderDispatchBoard();
}


// ── Real-time Tech Activity Track ────────────────────────────────────────────
var _todayTimeEvents = {}; // techName → sorted array of events

async function loadTodayTimeEvents(boardDate) {
  if (!_sb || !boardDate) return;
  try {
    var dayStart = boardDate + 'T00:00:00.000Z';
    var dayEnd   = boardDate + 'T23:59:59.999Z';
    var { data, error } = await _sb
      .from('time_events')
      .select('*')
      .gte('timestamp', dayStart)
      .lte('timestamp', dayEnd)
      .order('timestamp', { ascending: true });
    if (error || !data) return;

    _todayTimeEvents = {};
    data.forEach(function(e){
      var name = e.user_name || '';
      if (!name) return;
      if (!_todayTimeEvents[name]) _todayTimeEvents[name] = [];
      _todayTimeEvents[name].push(e);
    });
  } catch(err) {
    console.warn('[Dispatch] time_events load error:', err);
  }
}

function buildActivityTrack(techName, boardDate, isToday) {
  var events = (_todayTimeEvents[techName] || []).slice().sort(function(a,b){
    return (a.timestamp||'').localeCompare(b.timestamp||'');
  });
  if (!events.length) return '';

  // Color map for event types
  var segColors = {
    'travel_start':  { bg:'#f57c00', label:'Traveling',  border:'#e65100' },
    'traveling':     { bg:'#f57c00', label:'Traveling',  border:'#e65100' },
    'onsite':        { bg:'#1565c0', label:'On Site',    border:'#0d47a1' },
    'arrive':        { bg:'#1565c0', label:'On Site',    border:'#0d47a1' },
    'work_start':    { bg:'#1565c0', label:'On Site',    border:'#0d47a1' },
    'break_start':   { bg:'#f9a825', label:'Break',      border:'#f57f17' },
    'lunch_start':   { bg:'#e65100', label:'Lunch',      border:'#bf360c' },
    'travel_back':   { bg:'#ffb74d', label:'Returning',  border:'#f57c00' },
    'returning':     { bg:'#ffb74d', label:'Returning',  border:'#f57c00' },
    'day_start':     { bg:'#78909c', label:'At Base',    border:'#546e7a' },
    'at_base':       { bg:'#78909c', label:'At Base',    border:'#546e7a' },
    'day_end':       { bg:'#2e7d32', label:'Finished',   border:'#1b5e20' },
    'complete':      { bg:'#2e7d32', label:'Finished',   border:'#1b5e20' },
  };

  function tToMins(isoStr) {
    if (!isoStr) return null;
    var d = new Date(isoStr);
    return d.getHours()*60 + d.getMinutes();
  }
  function minsToLeft(m) {
    return Math.max(0, Math.min(100, (m - DISPATCH_START_HOUR*60) / DISPATCH_MINS_TOTAL * 100));
  }
  function minsToWidth(start, end) {
    return Math.max(0.3, Math.min(100 - minsToLeft(start), (end - start) / DISPATCH_MINS_TOTAL * 100));
  }

  var nowMins = new Date().getHours()*60 + new Date().getMinutes();
  var segments = '';

  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    var col = segColors[ev.event_type] || { bg:'#90a4ae', label:ev.event_type||'', border:'#78909c' };
    var startMins = tToMins(ev.timestamp);
    if (startMins === null) continue;
    var endMins = (i < events.length-1) ? tToMins(events[i+1].timestamp) : (isToday ? nowMins : startMins + 30);
    if (endMins <= startMins) endMins = startMins + 15;

    var left  = minsToLeft(startMins);
    var width = minsToWidth(startMins, endMins);
    var isActive = (i === events.length-1) && isToday && ev.event_type !== 'day_end' && ev.event_type !== 'complete';
    var pulse = isActive ? 'animation:dispatch-pulse 2s infinite;' : '';

    segments += '<div title="'+escHtml(col.label)+' · '+escHtml((ev.job_name||''))+'" '
      +'style="position:absolute;bottom:0;height:6px;border-radius:3px;'
      +'left:'+left+'%;width:'+width+'%;'
      +'background:'+col.bg+';'
      +'border:1px solid '+col.border+';'
      +pulse
      +'z-index:2;transition:width .5s"></div>';
  }

  return segments ? '<div style="position:absolute;bottom:0;left:0;right:0;height:6px;background:#e0e7ef;border-radius:3px;overflow:visible">'+segments+'</div>' : '';
}

function initDispatchBoard() {
  var dateEl = document.getElementById('dispatch-date');
  if (dateEl && !dateEl.value) dateEl.value = getTodayISO();
  _dispatchStatusFilter = '';
  var bd = (dateEl && dateEl.value) || getTodayISO();
  loadTodayTimeEvents(bd).then(function(){ renderDispatchBoard(); });
  clearInterval(_dispatchRefreshTimer);
  _dispatchRefreshTimer = setInterval(function(){
    var page = document.getElementById('page-dispatch');
    if (page && page.classList.contains('active')) {
      var bd2 = (document.getElementById('dispatch-date')||{}).value || getTodayISO();
      loadTodayTimeEvents(bd2).then(function(){ renderDispatchBoard(); });
    } else clearInterval(_dispatchRefreshTimer);
  }, 60000);
  // Wire resize observer for accurate NOW line positioning
  setTimeout(attachDispatchResizeObserver, 300);
  // Wire touch drag
  setTimeout(attachTouchDrag, 300);
}

function dispatchChangeDate(delta) {
  var dateEl = document.getElementById('dispatch-date');
  if (!dateEl) return;
  var d = new Date((dateEl.value||getTodayISO())+'T12:00:00');
  d.setDate(d.getDate()+delta);
  dateEl.value = d.toISOString().split('T')[0];
  renderDispatchBoard();
}

function dispatchGoToday() {
  var dateEl = document.getElementById('dispatch-date');
  if (dateEl) dateEl.value = getTodayISO();
  renderDispatchBoard();
}

function renderDispatchBoard() {
  // #3 (Dawn): belt-and-suspenders — clear any leftover drag state at the start of every render so an
  // interrupted drag (desktop OR a tablet/phone touch drag whose touchend was lost to a mid-drag
  // re-render) can never leave a card/row stuck at opacity 0.4 (grayed) or carry a dangling .drag-over
  // / orphan touch ghost. The board rebuilds its contents below anyway; this also sweeps stragglers.
  try {
    document.querySelectorAll('.dispatch-pool-card,.dispatch-job-block').forEach(function(el){ el.style.opacity=''; el.classList.remove('dragging'); });
    document.querySelectorAll('.dispatch-tech-timeline').forEach(function(el){ el.classList.remove('drag-over'); });
    var _ghost=document.querySelector('.dispatch-touch-ghost'); if(_ghost) _ghost.remove();
  } catch(e){}
  var dateEl    = document.getElementById('dispatch-date');
  var boardDate = dateEl ? dateEl.value : getTodayISO();
  var isToday   = boardDate === getTodayISO();
  var lrEl      = document.getElementById('dispatch-last-refresh');
  if (lrEl) lrEl.textContent = 'Updated '+new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});

  var team    = DB.team||[];
  // WOs are jobs — use WOs as the source of truth for dispatch
  var allJobs = typeof _getActiveWOsAsJobs==='function' ? _getActiveWOsAsJobs() : (DB.jobs||[]);

  // ── Three display buckets ─────────────────────────────────────────────────
  // 1. dayJobs    — scheduled for boardDate + time + at least 1 tech → timeline
  // 2. needsTech  — scheduled for boardDate but no tech assigned → holding panel
  // 3. pool       — no scheduled date yet (backlog) OR unscheduled

  function _isActive(j) {
    return j.status!=='Complete'&&j.status!=='Closed'&&j.status!=='Billed'&&j.status!=='Void';
  }
  function _hasTech(j) {
    return (j.assignedTechs&&j.assignedTechs.length>0)||(j.crew&&j.crew.length>0);
  }

  var dayJobs = allJobs.filter(function(j){
    if (!_isActive(j)) return false;
    return (j.scheduledDate||'')=== boardDate && _hasTech(j);
  });

  // Has a scheduled date but no tech — show regardless of which date
  var needsTech = allJobs.filter(function(j){
    if (!_isActive(j)) return false;
    return !!(j.scheduledDate) && !_hasTech(j);
  });

  // True backlog — no date set at all
  var unassigned = allJobs.filter(function(j){
    if (!_isActive(j)) return false;
    return !(j.scheduledDate);
  });

  var activeWOs = []; // No longer used — removed Active Work strip

  if (_dispatchStatusFilter) {
    dayJobs = dayJobs.filter(function(j){
      return (j.status||'Scheduled')===_dispatchStatusFilter;
    });
  }

  var summaryEl = document.getElementById('dispatch-day-summary');
  if (summaryEl) {
    var sc=dayJobs.filter(function(j){return j.status==='Scheduled';}).length;
    var ip=dayJobs.filter(function(j){return j.status==='In Progress';}).length;
    summaryEl.innerHTML =
      pill(sc,'Scheduled','#e3f2fd','#1565c0')+
      (ip?pill(ip,'Active','#e8f5e9','#2e7d32'):'')+
      (unassigned.length?pill(unassigned.length,'Unassigned','#ffebee','#c62828'):'');
  }

  console.log('[Dispatch] renderDispatchBoard — team:', team.length, 'allJobs:', allJobs.length, 'dayJobs:', dayJobs.length, 'needsTech:', needsTech.length, 'unassigned:', unassigned.length);
  renderDispatchPool(unassigned, needsTech);
  renderDispatchRuler();
  renderDispatchTechRows(team, dayJobs, activeWOs, boardDate, isToday);
  renderStatusBar(allJobs, boardDate);
  if (isToday) setTimeout(updateNowLine,100);
}

function pill(count,label,bg,color) {
  return '<span style="background:'+bg+';color:'+color+';border-radius:10px;padding:2px 8px;font-size:11px;font-weight:700;margin-right:4px">'+count+' '+label+'</span>';
}

function renderDispatchPool(jobs, needsTech) {
  needsTech = needsTech || [];

  // Sort: Needs Tech by scheduled date ascending (soonest first)
  needsTech = needsTech.slice().sort(function(a,b){
    return (a.scheduledDate||'').localeCompare(b.scheduledDate||'');
  });

  // Sort: Unscheduled by priority then creation date
  var priorityOrder = {Urgent:0,High:1,Normal:2,'':3};
  jobs = jobs.slice().sort(function(a,b){
    var pa = priorityOrder[a.priority||'']||3;
    var pb = priorityOrder[b.priority||'']||3;
    if (pa!==pb) return pa-pb;
    return (a.createdAt||'').localeCompare(b.createdAt||'');
  });

  // Apply filter from dropdown
  var filterEl = document.getElementById('dispatch-pool-filter');
  var filter = filterEl ? filterEl.value : 'all';
  if (filter === 'needs_tech') jobs = [];
  if (filter === 'unscheduled') needsTech = [];

  var countEl = document.getElementById('dispatch-unassigned-count');
  if (countEl) countEl.textContent = (jobs.length + needsTech.length) || '';
  var pool = document.getElementById('dispatch-pool-jobs');
  if (!pool) return;

  function makeCard(j, urgent) {
    var color = getJobColor(j.id);
    var dur   = j.estLaborHours||j.scheduledDuration||4;
    return '<div class="dispatch-pool-card'+(urgent?' dispatch-needs-sched':'')+'" draggable="true" data-job-id="'+j.id+'" '
      +'style="border-left-color:'+color.bg+'" '
      +'ondragstart="(function(e){onDispatchDragStart(e,e.currentTarget.dataset.jobId,\'pool\');}).call(null,event)" '
      +'ondragend="onDispatchDragEnd(event)" '
      +'ondragover="dispatchPoolCardDragOver(event)" ondragleave="dispatchPoolCardDragLeave(event)" ondrop="dispatchPoolCardDrop(event,this.dataset.jobId)" onclick="openDispatchDetail(this.dataset.jobId)">'
      +'<div style="font-size:11px;font-weight:700;color:'+color.bg+'">'+escHtml(j.woNumber||'')+'</div>'
      +'<div class="dispatch-pool-card-name">'+escHtml((j.name||'').substring(0,35))+'</div>'
      +'<div class="dispatch-pool-card-sub">'+escHtml(j.customer||j.customerName||'')+'</div>'
      +(j.address?'<div class="dispatch-pool-card-sub">📍 '+escHtml(j.address.split(',')[0])+'</div>':'')
      +(j.scheduledDate?'<div style="font-size:10px;color:#1565c0;margin-top:3px">📅 '+j.scheduledDate+(j.scheduledTime?' · '+j.scheduledTime:'')+'</div>':'')
      +'<div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px">'
        +'<span style="font-size:10px;font-weight:700;color:'+color.bg+'">⏱ '+dur+'h</span>'
        +(urgent && !_woHasHours(j.id)
          ? '<button class="dispatch-reset-btn" onclick="dispatchResetWO(event)" data-wo-id="'+j.id+'">↺ Reset</button>'
          : urgent ? '<span style="font-size:10px;font-weight:700;color:#c62828">Needs tech</span>' : '')
      +'</div>'
      +'</div>';
  }

  var html = '';

  // Section 1: Scheduled but no tech — highest priority
  if (needsTech.length) {
    html += '<div class="dispatch-pool-section-header dispatch-needs-tech-header">⚠ Scheduled — Needs a Tech ('+needsTech.length+')</div>';
    html += needsTech.map(function(j){ return makeCard(j, true); }).join('');
  }

  // Section 2: Unscheduled backlog
  if (jobs.length) {
    html += '<div class="dispatch-pool-section-header">📋 Unscheduled ('+jobs.length+')</div>';
    html += jobs.map(function(j){ return makeCard(j, false); }).join('');
  }

  if (!needsTech.length && !jobs.length) {
    html = '<div style="text-align:center;padding:24px 12px;color:#90a4ae;font-size:12px"><div style="font-size:28px;margin-bottom:6px">✓</div>All jobs assigned</div>';
  }

  pool.innerHTML = html;
}

function renderDispatchRuler() {
  var ruler = document.getElementById('dispatch-ruler');
  if (!ruler) return;
  var html='';
  for (var h=DISPATCH_START_HOUR;h<=DISPATCH_END_HOUR;h++) {
    var pct=((h-DISPATCH_START_HOUR)/DISPATCH_TOTAL_HRS)*100;
    var label=h===12?'12 PM':h<12?h+' AM':(h-12)+' PM';
    html+='<div style="position:absolute;left:'+pct+'%;top:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:4px;padding-left:4px">'+
      '<div style="position:absolute;top:0;left:0;width:1px;height:100%;background:'+(h%2===0?'#d0d7e0':'#ebebeb')+'"></div>'+
      '<span style="font-size:10px;font-weight:700;color:#546e7a;white-space:nowrap">'+label+'</span></div>';
  }
  ruler.innerHTML=html;
}

function renderDispatchTechRows(team, dayJobs, activeWOs, boardDate, isToday) {
  var container = document.getElementById('dispatch-tech-rows');
  console.log('[Dispatch] renderDispatchTechRows called — team:', team.length, 'dayJobs:', dayJobs.length, 'activeWOs:', (activeWOs||[]).length, 'container:', !!container);
  if (!container) { console.error('[Dispatch] dispatch-tech-rows container NOT FOUND'); return; }
  if (!team.length) { container.innerHTML='<div style="padding:60px;text-align:center;color:#90a4ae">No team members. Add your crew in Team.</div>'; return; }

  var clockMap={};
  (DB.workDays||[]).filter(function(d){return d.date===boardDate;}).forEach(function(d){clockMap[d.techName]=d;});

  var techJobMap={};
  team.forEach(function(m){techJobMap[m.name]=[];});
  dayJobs.forEach(function(j){
    getJobCrew(j).forEach(function(cm){
      if (!techJobMap[cm.techName]) techJobMap[cm.techName]=[];
      techJobMap[cm.techName].push({job:j,crewEntry:cm});
    });
  });

  var avatarColors=['#1565c0','#2e7d32','#6a1b9a','#e65100','#00695c','#ad1457','#37474f'];
  var WORK_DAY_HRS = 8;

  container.innerHTML = team.map(function(member,idx){
    var name=member.name||'';
    var clockData=clockMap[name];
    var initials=name.split(' ').map(function(w){return w[0];}).join('').toUpperCase().slice(0,2);
    var avatarBg=avatarColors[idx%avatarColors.length];

    var liveStatus='out';
    if (isToday&&_currentUser&&_currentUser.full_name===name) liveStatus=_clockState.status||'out';
    else if (clockData&&!clockData.clockOutTime&&clockData.clockInTime) liveStatus='onsite';
    else if (clockData&&clockData.clockOutTime) liveStatus='complete';
    var statusInfo=TECH_STATUS[liveStatus]||TECH_STATUS.out;

    var absent=(DB.absences||[]).find(function(a){return a.date===boardDate&&a.techName===name;});
    var myJobs=techJobMap[name]||[];

    // Capacity calculation
    var bookedHrs=myJobs.reduce(function(s,e){return s+parseFloat(e.job.estLaborHours||e.job.scheduledDuration||4);},0);
    var capPct=Math.min(100,Math.round(bookedHrs/WORK_DAY_HRS*100));
    var capColor=capPct>=100?'#c62828':capPct>=80?'#e65100':'#2e7d32';

    var blocksHtml=myJobs.map(function(e){return buildJobBlock(e.job,e.crewEntry,name);}).join('');

    // Travel dotted line: clock-in → first job
    var travelHtml='';
    if (clockData&&clockData.clockInTime&&myJobs.length) {
      var first=myJobs.slice().sort(function(a,b){return timeStrToMins(a.job.scheduledTime||'08:00')-timeStrToMins(b.job.scheduledTime||'08:00');})[0];
      var ciM=timeStrToMins(clockData.clockInTime)-DISPATCH_START_HOUR*60;
      var jM=timeStrToMins(first.job.scheduledTime||'08:00')-DISPATCH_START_HOUR*60;
      if (jM>ciM+15) {
        var lP=Math.max(0,ciM/DISPATCH_MINS_TOTAL*100);
        var wP=Math.min(100-lP,(jM-ciM)/DISPATCH_MINS_TOTAL*100);
        travelHtml='<div class="dispatch-travel-line" style="left:'+lP+'%;width:'+wP+'%;border-color:#1565c0;top:36px"></div>';
      }
    }

    // Clock worked segment (green bar at bottom)
    var segHtml='';
    if (clockData&&clockData.clockInTime) {
      var iM=timeStrToMins(clockData.clockInTime)-DISPATCH_START_HOUR*60;
      var oM=clockData.clockOutTime?timeStrToMins(clockData.clockOutTime)-DISPATCH_START_HOUR*60:(isToday?(new Date().getHours()*60+new Date().getMinutes())-DISPATCH_START_HOUR*60:iM);
      if (iM>=0&&oM>iM) {
        var iP2=Math.max(0,iM/DISPATCH_MINS_TOTAL*100);
        var wP2=Math.min(100-iP2,(oM-iM)/DISPATCH_MINS_TOTAL*100);
        segHtml='<div class="dispatch-clock-seg" style="left:'+iP2+'%;width:'+wP2+'%"></div>';
      }
    }

    return '<div class="dispatch-tech-row" id="drow-'+escHtml(name.replace(/\W/g,'-'))+'">'+
      '<div class="dispatch-tech-label" draggable="true" '+
        'ondragstart="dispatchTechDragStart(event,\''+escHtml(name)+'\')" '+
        'ondragend="dispatchTechDragEnd(event)">'+
        '<div class="dispatch-tech-avatar" style="background:'+avatarBg+';color:#fff;border-color:rgba(0,0,0,.1)">'+
          (absent?'<span style="font-size:16px">🚫</span>':escHtml(initials))+
        '</div>'+
        '<div class="dispatch-tech-info">'+
          '<div style="display:flex;align-items:center;justify-content:space-between">'+
            '<div class="dispatch-tech-name">'+escHtml(name)+'</div>'+
            '<button onclick="event.stopPropagation();openJournalEntry(\''+escHtml(name)+'\')") '+
              'title="Log journal entry for '+escHtml(name)+'" '+
              'style="padding:2px 6px;font-size:10px;border:1px solid #e0e0e0;border-radius:4px;background:#fff;cursor:pointer;color:#546e7a;flex-shrink:0">📝</button>'+
          '</div>'+
          '<div class="dispatch-tech-status">'+
            '<div class="dispatch-tech-status-dot'+(statusInfo.pulse?' pulse':'')+'" style="background:'+statusInfo.dot+'"></div>'+
            '<span style="color:'+statusInfo.text+';font-size:10px">'+(absent?'<span style="color:#c62828">Out</span>':statusInfo.label)+'</span>'+
          '</div>'+
          (myJobs.length?
            '<div style="margin-top:3px">'+
              '<div style="display:flex;justify-content:space-between;align-items:center">'+
                '<span style="font-size:9px;color:'+capColor+';font-weight:700">'+bookedHrs.toFixed(1)+'h booked</span>'+
                (capPct>=100?'<span style="font-size:8px;background:#ffebee;color:#c62828;border-radius:3px;padding:1px 4px;font-weight:700">FULL</span>':
                 capPct>=80?'<span style="font-size:8px;background:#fff3e0;color:#e65100;border-radius:3px;padding:1px 4px;font-weight:700">BUSY</span>':'')+
              '</div>'+
              '<div class="dispatch-capacity-bar">'+
                '<div class="dispatch-capacity-fill" style="width:'+capPct+'%;background:'+capColor+'"></div>'+
              '</div>'+
            '</div>':
            '<div style="font-size:9px;color:#90a4ae;margin-top:2px">Available</div>'
          )+
        '</div>'+
      '</div>'+
      '<div class="dispatch-tech-timeline" data-tech="'+escHtml(name)+'" '+
        'ondragover="onDispatchDragOver(event)" ondragleave="onDispatchDragLeave(event)" '+
        'ondrop="onDispatchDrop(event,\''+escHtml(name)+'\')">'+
        travelHtml+blocksHtml+segHtml+
        buildActivityTrack(name, boardDate, isToday)+
      '</div>'+

    '</div>';
  }).join('');

  // Re-attach touch drag listeners after DOM update
  setTimeout(attachTouchDrag, 50);
}



function buildJobBlock(job, crewEntry, techName) {
  var startTime=job.scheduledTime||'08:00';
  var dur=parseFloat(job.estLaborHours||job.scheduledDuration||4);
  var color=getJobColor(job.id);
  var isLead=crewEntry&&crewEntry.role==='lead';
  var startMins=timeStrToMins(startTime)-DISPATCH_START_HOUR*60;
  var durMins=dur*60;
  var leftPct=Math.max(0,startMins/DISPATCH_MINS_TOTAL*100);
  var widPct=Math.min(100-leftPct,durMins/DISPATCH_MINS_TOTAL*100);
  if (widPct<0.5) widPct=0.5;

  // WT progress bar
  var wtProj=(DB.wtProjects||[]).find(function(p){return p.jobId===job.id;});
  var pctBar='';
  if (wtProj) {
    var items=(DB.wtItems||[]).filter(function(i){return i.projectId===wtProj.id;});
    var done=items.filter(function(i){return i.status==='done';}).length;
    var pct=items.length?Math.round(done/items.length*100):0;
    pctBar='<div style="position:absolute;bottom:0;left:0;height:3px;width:'+pct+'%;background:rgba(255,255,255,.5);border-radius:0 0 0 8px"></div>';
  }

  // Multi-day indicator
  var isMultiDay = job.scheduledEndDate && job.scheduledEndDate !== job.scheduledDate;
  var multiDayBadge = isMultiDay ? '<span class="dispatch-multiday-badge">∞</span>' : '';

  // Crew badges
  var crew=getJobCrew(job);
  var crewBadge=crew.length>1?'<span class="dispatch-role-badge">👥'+crew.length+'</span>':'';
  var roleBadge=isLead?'<span class="dispatch-role-badge" style="background:#ffc107;color:#5d4037;letter-spacing:.3px">LEAD</span>':'<span class="dispatch-role-badge" style="opacity:.6">+</span>';

  return '<div class="dispatch-job-block'+(isLead?' is-lead':' is-helper')+'" '+
    'style="left:'+leftPct+'%;width:'+widPct+'%;background:'+color.bg+';border-color:'+color.border+';color:'+color.text+';opacity:'+(isLead?1:0.88)+';" '+
    'draggable="true" data-job-id="'+job.id+'" '+
    'ondragstart="onDispatchDragStart(event,\''+job.id+'\',\'board\')" '+
    'ondragend="onDispatchDragEnd(event)" '+
    'ondragover="dispatchPoolCardDragOver(event)" '+
    'ondragleave="dispatchPoolCardDragLeave(event)" '+
    'ondrop="dispatchPoolCardDrop(event,this.dataset.jobId)" '+
    'onclick="openDispatchDetail(\''+job.id+'\')" '+
    '>'+
    multiDayBadge+
    '<div class="dispatch-job-block-name">'+(job.woNumber?'<span class="dispatch-job-block-wo-num">'+escHtml(job.woNumber)+'</span> ':'')+escHtml((job.name||'').substring(0,28))+'</div>'+
    '<div class="dispatch-job-block-sub">'+escHtml(job.customer||job.customerName||'')+(job.scheduledTime?' · '+job.scheduledTime:'')+'</div>'+
    '<div class="dispatch-job-block-badges">'+roleBadge+crewBadge+'</div>'+
    pctBar+
  '</div>';
}



function renderStatusBar(allJobs, boardDate) {
  var bar=document.getElementById('dispatch-status-bar');
  if (!bar) return;
  var dayJobs=allJobs.filter(function(j){return (j.scheduledDate||j.startDate||'')===boardDate;});
  var statuses=[
    {key:'',label:'All',icon:''},
    {key:'Scheduled',label:'Scheduled',icon:'📅'},
    {key:'In Progress',label:'Working',icon:'▶'},
    {key:'Paused',label:'Paused',icon:'⏸'},
    {key:'On Hold',label:'Hold',icon:'⏳'},
    {key:'Complete',label:'Done',icon:'✓'},
  ];
  bar.innerHTML=statuses.map(function(s){
    var count=s.key===''?dayJobs.length:dayJobs.filter(function(j){return (j.status||'Scheduled')===s.key;}).length;
    var isActive=_dispatchStatusFilter===s.key;
    return '<div class="dispatch-status-pill'+(isActive?' active':'')+'" onclick="setDispatchFilter(\''+escHtml(s.key)+'\')">'+
      (s.icon?s.icon+' ':'')+s.label+' <span class="dp-count">'+count+'</span></div>';
  }).join('');
}

function setDispatchFilter(status){_dispatchStatusFilter=status;renderDispatchBoard();}

function onDispatchDragStart(e,jobId,source){
  _dispatchDragJob=jobId;_dispatchDragSource=source;
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',jobId);
  var el=e.currentTarget;
  setTimeout(function(){el.style.opacity='0.4';el.classList.add('dragging');},0);
}
function onDispatchDragEnd(e){
  _dispatchDragJob=null;_dispatchDragSource=null;
  document.querySelectorAll('.dispatch-job-block,.dispatch-pool-card').forEach(function(el){el.style.opacity='1';el.classList.remove('dragging');});
  document.querySelectorAll('.dispatch-tech-timeline').forEach(function(el){el.classList.remove('drag-over');});
}
function onDispatchDragOver(e){
  e.preventDefault();
  e.dataTransfer.dropEffect='move';
  e.currentTarget.classList.add('drag-over');
  // Show snap guide line
  var rect=e.currentTarget.getBoundingClientRect();
  var xPct=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
  var snapMins=Math.round(xPct*DISPATCH_MINS_TOTAL/15)*15;
  var snapPct=(snapMins/DISPATCH_MINS_TOTAL)*100;
  var guide=e.currentTarget.querySelector('.dispatch-snap-guide');
  if (!guide) {
    guide=document.createElement('div');
    guide.className='dispatch-snap-guide';
    e.currentTarget.appendChild(guide);
  }
  guide.style.left=snapPct+'%';
  // Show time label
  var h=DISPATCH_START_HOUR+Math.floor(snapMins/60);
  var m=snapMins%60;
  var ampm=h>=12?'PM':'AM';
  var h12=h>12?h-12:(h===0?12:h);
  guide.setAttribute('data-time',h12+':'+(m===0?'00':m)+' '+ampm);
}
function onDispatchDragLeave(e){
  e.currentTarget.classList.remove('drag-over');
  var guide=e.currentTarget.querySelector('.dispatch-snap-guide');
  if(guide) guide.remove();
}

function onDispatchDrop(e, techName) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  var guide=e.currentTarget.querySelector('.dispatch-snap-guide');
  if(guide) guide.remove();
  var jobId=_dispatchDragJob||e.dataTransfer.getData('text/plain');
  if (!jobId) return;
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  var rect=e.currentTarget.getBoundingClientRect();
  var xPct=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
  var dropMins=Math.round(xPct*DISPATCH_MINS_TOTAL/15)*15; // Snap to 15-min increments
  var dropHour=DISPATCH_START_HOUR+Math.floor(dropMins/60);
  var dropMin=dropMins%60;
  var dropTime=String(dropHour).padStart(2,'0')+':'+String(dropMin).padStart(2,'0');
  console.log('[Drop] tech:',techName,'clientX:',e.clientX,'rect.left:',Math.round(rect.left),'rect.width:',Math.round(rect.width),'xPct:',xPct.toFixed(3),'dropTime:',dropTime);
  var dateEl=document.getElementById('dispatch-date');
  var boardDate=dateEl?dateEl.value:getTodayISO();
  var already=isCrewMember(job,techName);
  if (!already) {
    var crew=getJobCrew(job);
    addCrewMember(job,techName,crew.length===0?'lead':'helper');
  }
  // Only update time if WO had no time yet (from pool) or same tech is rescheduling
  var hadTime = !!job.scheduledTime;
  if (!hadTime || already) {
    job.scheduledDate=boardDate;
    job.scheduledTime=dropTime;
  } else {
    // Adding tech to existing WO — keep original time, just update date if needed
    job.scheduledDate=boardDate;
  }
  if(!job.status||job.status==='') job.status='Scheduled';
  _saveJobToWO(job);
  saveDB();renderDispatchBoard();
  showToast(already?escHtml(job.name||'')+' rescheduled to '+dropTime:escHtml(techName)+' added to '+escHtml(job.name||'')+(getJobCrew(job).length>1?' (crew)':''),'success');
}

function openDispatchDetail(jobId) {
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  var panel=document.getElementById('dispatch-detail-panel');
  var nameEl=document.getElementById('dsp-job-name');
  var bodyEl=document.getElementById('dsp-body');
  if(!panel||!bodyEl) return;
  if(nameEl) nameEl.textContent=job.name||'';
  if(panel) panel.setAttribute('data-wo-id', jobId);
  var color=getJobColor(job.id);
  var crew=getJobCrew(job);
  var wtProj=(DB.wtProjects||[]).find(function(p){return p.jobId===job.id;});
  var pct=null;
  if (wtProj){var items=(DB.wtItems||[]).filter(function(i){return i.projectId===wtProj.id;});var done=items.filter(function(i){return i.status==='done';}).length;pct=items.length?Math.round(done/items.length*100):0;}
  var avatarColors=['#1565c0','#2e7d32','#6a1b9a','#e65100','#00695c','#ad1457'];

  bodyEl.innerHTML='<div style="padding:14px">'+
    '<div style="display:flex;align-items:center;gap:8px;margin-bottom:14px">'+
      '<div style="width:12px;height:12px;border-radius:3px;background:'+color.bg+'"></div>'+
      '<span style="font-size:12px;color:#546e7a">'+(job.scheduledDate||'')+(job.scheduledTime?' · '+job.scheduledTime:'')+'</span>'+
      '<span style="background:'+color.bg+'22;color:'+color.bg+';border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700">'+escHtml(job.status||'Scheduled')+'</span>'+
    '</div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:14px">'+
      dspInfoTile('Customer',job.customer||'—')+dspInfoTile('Est Hrs',(job.estLaborHours||'—')+'h')+
      dspInfoTile('Est Value','$'+(job.estTotal||0).toLocaleString())+dspInfoTile('Job #',job.num||'—')+
    '</div>'+
    (pct!==null?'<div style="margin-bottom:14px"><div style="font-size:10px;font-weight:700;color:#546e7a;margin-bottom:4px">WORK TRACKING</div>'+
      '<div style="display:flex;align-items:center;gap:8px"><div class="wt-progress-bar" style="flex:1"><div class="wt-progress-fill" style="width:'+pct+'%"></div></div><span style="font-weight:700;color:#1565c0">'+pct+'%</span></div></div>':'')+
    (job.address?'<div style="background:#f8f9fa;border-radius:6px;padding:8px;font-size:12px;color:#546e7a;margin-bottom:14px">📍 '+escHtml(job.address)+'</div>':'')+
    (job.dispatchNotes?'<div style="background:#fff8e1;border-radius:6px;padding:8px;font-size:12px;color:#f57f17;margin-bottom:14px;border-left:3px solid #ffb300">📋 '+(typeof rtfDisplayHTML==='function'?rtfDisplayHTML(job.dispatchNotes):escHtml(job.dispatchNotes))+'</div>':'')+
    // Crew
    '<div style="border-top:1px solid #f0f0f0;padding-top:12px;margin-bottom:14px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">'+
        '<div style="font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px">CREW ('+crew.length+')</div>'+
        '<button class="btn btn-outline btn-sm" onclick="openDispatchCrewPicker(\''+jobId+'\')">+ Add</button>'+
      '</div>'+
      (crew.length?crew.map(function(cm,ci){
        var abb=(cm.techName||'?').split(' ').map(function(w){return w[0];}).join('').toUpperCase().slice(0,2);
        var bg=avatarColors[ci%avatarColors.length];
        var roleTag = (cm.role==='lead')
          ? '<span style="background:#ffc107;color:#5d4037;font-weight:800;border-radius:6px;padding:1px 6px;font-size:9px;letter-spacing:.3px">LEAD</span>'
          : 'Helper';
        return '<div class="crew-member-row">'+
          '<div class="crew-avatar" style="background:'+bg+';color:#fff">'+escHtml(abb)+'</div>'+
          '<div style="flex:1"><div style="font-weight:700;font-size:12px">'+escHtml(cm.techName||'')+'</div>'+
          '<div style="font-size:10px;color:#546e7a">'+roleTag+(cm.addedDate?' · '+cm.addedDate:'')+'</div></div>'+
          '<div style="display:flex;gap:6px;align-items:center">'+
            '<button class="dispatch-sms-btn" onclick="dispatchSendSMS(\''+escHtml(cm.techName)+'\',\''+jobId+'\')" title="Text this tech about the job">💬</button>'+
            (cm.role!=='lead'?'<button class="btn btn-outline btn-sm" style="font-size:12px;padding:7px 11px;white-space:nowrap" title="Make this person the crew lead" onclick="dispatchSetLead(\''+jobId+'\',\''+escHtml(cm.techName)+'\')">Make Lead</button>':'')+
            '<button onclick="dispatchRemoveCrew(\''+jobId+'\',\''+escHtml(cm.techName)+'\')" title="Remove from crew" style="width:36px;height:36px;border-radius:7px;border:1px solid #ef9a9a;background:#fdecea;color:#c62828;font-size:17px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0">✕</button>'+
          '</div></div>';
      }).join(''):'<div style="color:#90a4ae;font-size:12px;padding:8px 0">No crew assigned. Drag onto a row or click + Add.</div>')+
    '</div>'+
    // Reschedule
    '<div style="border-top:1px solid #f0f0f0;padding-top:12px;margin-bottom:14px">'+
      '<div style="font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px">RESCHEDULE</div>'+
      '<div style="display:flex;gap:6px;margin-bottom:6px">'+
        '<input type="date" id="dsp-new-date" value="'+(job.scheduledDate||'')+'" style="flex:1;padding:6px;border:1px solid #e0e0e0;border-radius:6px;font-size:12px">'+
        '<input type="time" id="dsp-new-time" value="'+(job.scheduledTime||'')+'" style="flex:1;padding:6px;border:1px solid #e0e0e0;border-radius:6px;font-size:12px">'+
      '</div>'+
      '<input type="number" id="dsp-new-dur" value="'+(job.estLaborHours||4)+'" min="0.5" max="24" step="0.5" placeholder="Duration hrs" style="width:100%;padding:6px;border:1px solid #e0e0e0;border-radius:6px;font-size:12px;margin-bottom:6px;box-sizing:border-box">'+
      '<button class="btn btn-primary btn-sm" style="width:100%" onclick="rescheduleJobFromDetail(\''+jobId+'\')">Update Schedule</button>'+
    '</div>'+
    // Quick status
    '<div style="border-top:1px solid #f0f0f0;padding-top:12px;margin-bottom:14px">'+
      '<div style="font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px">QUICK STATUS</div>'+
      '<div style="display:flex;gap:4px;flex-wrap:wrap">'+
        ['Scheduled','In Progress','On Hold','Complete'].map(function(s){
          var active=(typeof _normalizeWOStatusId==='function')
            ? _normalizeWOStatusId(job.status||'Scheduled')===_normalizeWOStatusId(s)
            : (job.status||'Scheduled')===s;
          var selSty='background:#1565c0;color:#fff;border-color:#1565c0;font-weight:800;box-shadow:0 2px 8px rgba(21,101,192,.45)';
          var offSty='background:#fff;color:#90a4ae;border-color:#cfd8dc;font-weight:600';
          return '<button class="btn btn-sm" style="font-size:10px;'+(active?selSty:offSty)+'" onclick="dispatchSetStatus(\''+jobId+'\',\''+s+'\')">'+(active?'\u2713 ':'')+escHtml(s)+'</button>';
        }).join('')+
      '</div>'+
    '</div>'+
    '<div style="border-top:1px solid #f0f0f0;padding-top:12px;display:flex;gap:6px;flex-wrap:wrap">'+
      '<button class="btn btn-outline btn-sm" onclick="goPage(\'jobs\');closeDispatchDetail()">Open Job</button>'+
      (wtProj?'<button class="btn btn-outline btn-sm" onclick="loadWTProject(\''+wtProj.id+'\');goPage(\'worktracking\');closeDispatchDetail()">Work Tracking</button>':'')+
      '<button class="btn btn-outline btn-sm" onclick="openCommsModal(\'\',\''+jobId+'\')">📞 Log Comm</button>'+
      '<button class="btn btn-outline btn-sm" onclick="openPhotoUpload(\''+jobId+'\')">📷 Photos</button>'+
    '</div>'+
    // Photos section
    '<div style="border-top:1px solid #f0f0f0;padding-top:12px;margin-top:12px">'+
      '<div style="font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px">PHOTOS</div>'+
      '<div id="job-photos-section-'+jobId+'"></div>'+
    '</div>'+
    // Comms section
    '<div style="border-top:1px solid #f0f0f0;padding-top:12px;margin-top:4px">'+
      '<div style="font-size:10px;font-weight:700;color:#546e7a;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px">COMMUNICATIONS</div>'+
      '<div id="job-comms-section-'+jobId+'"></div>'+
    '</div>'+
  '</div>';

  panel.style.display='block';
  // Render photos and comms sections
  if (typeof renderJobPhotosSection === 'function') renderJobPhotosSection(jobId);
  if (typeof renderJobCommsSection  === 'function') renderJobCommsSection(jobId);
}

function dspInfoTile(label,val){
  return '<div style="background:#f8f9fa;border-radius:6px;padding:8px"><div style="font-size:9px;font-weight:700;color:#90a4ae;text-transform:uppercase;letter-spacing:.4px">'+escHtml(label)+'</div><div style="font-size:12px;font-weight:700;color:#0d1b2a;margin-top:2px">'+escHtml(String(val))+'</div></div>';
}

// ---- DISPATCH CREW PICKER ----
// Multi-select crew assignment that mirrors the Work Order "Assign Team" modal:
// search + Technicians/All filter + a scrollable checkbox list + All/None, and one
// Save that adds everyone checked and removes anyone unchecked (no more one-at-a-time).
var _dcrewSel = [];      // names currently checked
var _dcrewJobId = null;  // job being edited

function openDispatchCrewPicker(jobId){
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  _dcrewJobId = jobId;
  _dcrewSel = getJobCrew(job).map(function(c){ return c.techName; });  // pre-check current crew
  var s=document.getElementById('dcrew-modal-search'); if(s) s.value='';
  var f=document.getElementById('dcrew-modal-filter'); if(f) f.value='techs';
  _renderDispatchCrewList(_dcrewSel, '');
  openModal('modal-dispatch-crew');
}

function _renderDispatchCrewList(sel, search){
  var listEl=document.getElementById('dcrew-modal-list'); if(!listEl) return;
  var filterType=(document.getElementById('dcrew-modal-filter')||{}).value||'techs';
  var techRoles=['field','lead_tech','helper_tech','subcontractor','project_manager'];
  var members=(DB.team||[]).filter(function(m){
    if(!m.active && m.active!==undefined) return false;
    var role=m.access||m.systemRole||m.role||'field';
    if(filterType==='techs' && techRoles.indexOf(role)<0) return false;
    if(search && !(m.name||'').toLowerCase().includes(search.toLowerCase()) &&
                 !(m.email||'').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }).sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); });
  listEl.innerHTML=members.map(function(m,i){
    var isChecked=sel.indexOf(m.name)>=0;
    var role=m.access||m.systemRole||m.role||'field';
    var bg=isChecked?'#bbdefb':(i%2===0?'#e8edf4':'#f5f7fa');
    var border=isChecked?'1px solid #90caf9':'1px solid #d0d9e8';
    return '<label style="display:flex;align-items:center;gap:10px;padding:7px 14px;cursor:pointer;background:'+bg+';border-bottom:'+border+'">'+
      '<input type="checkbox" data-name="'+escHtml(m.name)+'" '+(isChecked?'checked':'')+
      ' onchange="_dispatchCrewCheck(this)" style="width:16px;height:16px;cursor:pointer;flex-shrink:0;accent-color:#1565c0">'+
      '<span style="font-size:13px;font-weight:'+(isChecked?'700':'600')+';flex:1;color:'+(isChecked?'#0d47a1':'#1a2840')+'">'+escHtml(m.name||'')+'</span>'+
      '<span style="font-size:11px;font-weight:600;color:'+(isChecked?'#1565c0':'#78909c')+'">'+escHtml(role)+'</span>'+
    '</label>';
  }).join('')||'<div style="padding:16px;text-align:center;color:#90a4ae;font-size:13px">No members found</div>';
}

function _dispatchCrewCheck(cb){
  var name=cb.getAttribute('data-name'); var row=cb.closest('label');
  if(cb.checked){ if(_dcrewSel.indexOf(name)<0)_dcrewSel.push(name); if(row)row.style.background='#e3f2fd'; }
  else { _dcrewSel=_dcrewSel.filter(function(n){return n!==name;}); if(row)row.style.background=''; }
}

function filterDispatchCrew(val){
  // preserve current checkbox state across a filter/search re-render
  document.querySelectorAll('#dcrew-modal-list input[type="checkbox"]').forEach(function(cb){
    var n=cb.getAttribute('data-name');
    if(cb.checked && _dcrewSel.indexOf(n)<0)_dcrewSel.push(n);
    if(!cb.checked)_dcrewSel=_dcrewSel.filter(function(x){return x!==n;});
  });
  _renderDispatchCrewList(_dcrewSel, val);
}

function selectAllDispatchCrew(){
  document.querySelectorAll('#dcrew-modal-list input[type="checkbox"]').forEach(function(cb){
    cb.checked=true; var n=cb.getAttribute('data-name'); if(_dcrewSel.indexOf(n)<0)_dcrewSel.push(n);
    var row=cb.closest('label'); if(row)row.style.background='#e3f2fd';
  });
}

function clearAllDispatchCrew(){
  _dcrewSel=[];
  document.querySelectorAll('#dcrew-modal-list input[type="checkbox"]').forEach(function(cb){
    cb.checked=false; var row=cb.closest('label'); if(row)row.style.background='';
  });
}

function saveDispatchCrewPicker(){
  // capture final checkbox state
  document.querySelectorAll('#dcrew-modal-list input[type="checkbox"]').forEach(function(cb){
    var n=cb.getAttribute('data-name');
    if(cb.checked && _dcrewSel.indexOf(n)<0)_dcrewSel.push(n);
    if(!cb.checked)_dcrewSel=_dcrewSel.filter(function(x){return x!==n;});
  });
  var jobId=_dcrewJobId;
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;}));
  if(!job){ closeModal('modal-dispatch-crew'); return; }
  var before=getJobCrew(job).map(function(c){return c.techName;});
  var sel=_dcrewSel.slice();
  // additions (first one onto an empty crew becomes lead; otherwise helper)
  sel.forEach(function(name){ if(before.indexOf(name)<0){ addCrewMember(job,name,getJobCrew(job).length===0?'lead':'helper'); } });
  // removals (removeCrewMember reassigns lead if the lead was dropped)
  before.forEach(function(name){ if(sel.indexOf(name)<0){ removeCrewMember(job,name); } });
  _saveJobToWO(job);   // persist crew → assigned_techs + push to cloud
  saveDB();
  closeModal('modal-dispatch-crew');
  renderDispatchBoard(); openDispatchDetail(jobId);
  var n=getJobCrew(job).length;
  showToast('Crew updated — '+n+' member'+(n===1?'':'s')+' on this job','success');
}

async function dispatchRemoveCrew(jobId,techName){
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  if(!(await showConfirm('Remove '+techName+' from this job?', { title:'Remove', okLabel:'Remove', danger:true }))) return;   // r370: in-app dialog
  removeCrewMember(job,techName);
  _saveJobToWO(job);
  saveDB();renderDispatchBoard();openDispatchDetail(jobId);
  showToast(escHtml(techName)+' removed','info');
}

function dispatchSetLead(jobId,techName){
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  setCrewLead(job,techName);
  _saveJobToWO(job);
  saveDB();renderDispatchBoard();openDispatchDetail(jobId);
  showToast(escHtml(techName)+' is now the crew Lead','success');
}

function dispatchSetStatus(jobId,status){
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  job.status=status;
  if(typeof _saveJobToWO==='function') _saveJobToWO(job);  // persist to the WO record (+cloud) for WO-backed jobs
  saveDB();renderDispatchBoard();openDispatchDetail(jobId);
  // No toast: the status bubble + selected button hold the choice, no pop-up-and-disappear.
}

function closeDispatchDetail(){var p=document.getElementById('dispatch-detail-panel');if(p)p.style.display='none';}

function scheduleWO(woId) {
  // Schedule an active WO to today's date at 8:00 AM
  var wo = (DB.workOrders||[]).find(function(w){ return w.id===woId; });
  if (!wo) return;
  var dateEl = document.getElementById('dispatch-date');
  var boardDate = dateEl ? dateEl.value : getTodayISO();
  wo.scheduledDate = boardDate;
  wo.scheduledTime = wo.scheduledTime || '08:00';
  saveDB();
  renderDispatchBoard();
  showToast('Scheduled for '+boardDate, 'success', 2000);
}

function rescheduleJobFromDetail(jobId){
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  var d=(document.getElementById('dsp-new-date')||{}).value||'';
  var t=(document.getElementById('dsp-new-time')||{}).value||'';
  var dur=parseFloat((document.getElementById('dsp-new-dur')||{}).value||job.estLaborHours||4);
  if(d) job.scheduledDate=d;if(t) job.scheduledTime=t;if(dur){job.estLaborHours=dur;job.scheduledDuration=dur;}
  _saveJobToWO(job);
  saveDB();closeDispatchDetail();
  // #3 (Dawn): FOLLOW the job to its new date so it never "disappears" after rescheduling. Without
  // this the board stayed on the OLD date and the job — now dated elsewhere, with a tech — matched
  // neither the day's rows (scheduledDate===boardDate) nor the backlog pool (has a date), so it
  // vanished from view and looked inaccessible. Mirrors scheduleJobFromModal, which already does this.
  if(d){ var _de=document.getElementById('dispatch-date'); if(_de) _de.value=d; }
  renderDispatchBoard();showToast('Rescheduled — board moved to '+(d||'the new date'),'success');
}

function updateNowLine(){
  var line=document.getElementById('dispatch-now-line');
  var wrap=document.getElementById('dispatch-board-wrap');
  if(!line||!wrap) return;
  var now=new Date();
  var nowMins=now.getHours()*60+now.getMinutes()-DISPATCH_START_HOUR*60;
  if(nowMins<0||nowMins>DISPATCH_MINS_TOTAL){line.style.display='none';return;}
  var pct=nowMins/DISPATCH_MINS_TOTAL;
  var labelW=200;
  var timelineW=Math.max(wrap.clientWidth-labelW, wrap.scrollWidth-labelW);
  line.style.display='block';
  line.style.left=(labelW+pct*timelineW)+'px';
}

// ResizeObserver — reposition NOW line when board is resized (window resize, panel open/close)
var _dispatchResizeObserver = null;
function attachDispatchResizeObserver() {
  var wrap = document.getElementById('dispatch-board-wrap');
  if (!wrap || !window.ResizeObserver) return;
  if (_dispatchResizeObserver) _dispatchResizeObserver.disconnect();
  _dispatchResizeObserver = new ResizeObserver(function(){
    var page = document.getElementById('page-dispatch');
    if (page && page.classList.contains('active')) updateNowLine();
  });
  _dispatchResizeObserver.observe(wrap);
}

function openScheduleJobModal(jobId){
  var sel=document.getElementById('sj-job-select');
  if(sel){sel.innerHTML='<option value="">— Select a job —</option>'+(typeof _getActiveWOsAsJobs==='function'?_getActiveWOsAsJobs():(DB.jobs||[])).filter(function(j){return j.status!=='Complete'&&j.status!=='Closed';}).map(function(j){return '<option value="'+j.id+'"'+(j.id===jobId?' selected':'')+'>'+(j.woNumber?escHtml(j.woNumber)+' — ':'')+escHtml(j.name)+'</option>';}).join('');if(jobId){sel.value=jobId;onScheduleJobSelect(jobId);}}
  var techSel=document.getElementById('sj-tech');
  if(techSel) techSel.innerHTML='<option value="">— Unassigned —</option>'+(DB.team||[]).map(function(m){return '<option value="'+escHtml(m.name)+'">'+escHtml(m.name)+'</option>';}).join('');
  var dateEl=document.getElementById('dispatch-date');
  var sjDate=document.getElementById('sj-date');
  if(sjDate) sjDate.value=dateEl?dateEl.value:getTodayISO();
  openModal('modal-schedule-job');
}

function onScheduleJobSelect(jobId){
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;}));
  var prev=document.getElementById('sj-job-preview');
  if(!prev) return;
  if(!job){prev.style.display='none';return;}
  var crew=getJobCrew(job);
  prev.style.display='block';
  prev.innerHTML='<div style="font-weight:700">'+escHtml(job.name||'')+'</div>'+
    '<div style="color:#546e7a">'+escHtml(job.customer||'')+(job.address?' · '+escHtml(job.address):'')+' </div>'+
    '<div style="color:#1565c0;margin-top:4px">Est: '+(job.estLaborHours||'?')+'hrs · $'+(job.estTotal||0).toLocaleString()+'</div>'+
    (crew.length?'<div style="color:#546e7a;font-size:11px;margin-top:2px">Crew: '+crew.map(function(c){return escHtml(c.techName+(c.role==='lead'?' ♛':''));}).join(', ')+'</div>':'');
  var techSel=document.getElementById('sj-tech');
  var lead=getJobLead(job);
  if(techSel&&lead) techSel.value=lead;
  var durEl=document.getElementById('sj-duration');
  if(durEl&&job.estLaborHours) durEl.value=job.estLaborHours;
}

function saveScheduledJob(){if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   /* r561: never "saved" on an out-of-date build */ 
  var jobId=(document.getElementById('sj-job-select')||{}).value||'';
  var date=(document.getElementById('sj-date')||{}).value||'';
  var time=(document.getElementById('sj-start-time')||{}).value||'08:00';
  var dur=parseFloat((document.getElementById('sj-duration')||{}).value||4);
  var tech=(document.getElementById('sj-tech')||{}).value||'';
  var notes=(document.getElementById('sj-notes')||{}).value||'';
  if(!jobId){showToast('Please select a job','error');return;}
  if(!date){showToast('Please select a date','error');return;}
  var job=(typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;})); if(!job) return;
  job.scheduledDate=date;job.scheduledTime=time;job.estLaborHours=dur;job.scheduledDuration=dur;
  _saveJobToWO(job);
  if(notes) job.dispatchNotes=notes;
  if(!job.status||job.status==='') job.status='Scheduled';
  if(tech){if(!isCrewMember(job,tech)) addCrewMember(job,tech,'lead'); else setCrewLead(job,tech);}
  _saveJobToWO(job);
  saveDB();closeModal('modal-schedule-job');
  var dateEl=document.getElementById('dispatch-date');
  if(dateEl) dateEl.value=date;
  renderDispatchBoard();
  showToast('Job scheduled'+(tech?' → '+tech:''),'success');
}

function timeStrToMins(str){
  if(!str) return DISPATCH_START_HOUR*60;
  var p=str.split(':');
  return parseInt(p[0])*60+(parseInt(p[1])||0);
}

// ── TOUCH DRAG POLYFILL ──
// Makes drag-and-drop work on iOS Safari and Android Chrome
var _touchDragJobId = null;
var _touchGhost     = null;
var _touchDragSrc   = null;

function attachTouchDrag() {
  // Attach to pool cards
  document.querySelectorAll('.dispatch-pool-card[data-job-id]').forEach(function(el){
    el.removeEventListener('touchstart', _onTouchStart);
    el.addEventListener('touchstart', _onTouchStart, {passive:false});
  });
  // Attach to job blocks on board
  document.querySelectorAll('.dispatch-job-block[data-job-id]').forEach(function(el){
    el.removeEventListener('touchstart', _onTouchStart);
    el.addEventListener('touchstart', _onTouchStart, {passive:false});
  });
}

function _onTouchStart(e) {
  var el = e.currentTarget;
  _touchDragJobId = el.getAttribute('data-job-id');
  _touchDragSrc = el.classList.contains('dispatch-pool-card') ? 'pool' : 'board';
  if (!_touchDragJobId) return;

  var job = (typeof _findJobOrWO==="function"?_findJobOrWO(_touchDragJobId):(DB.jobs||[]).find(function(j){return j.id===_touchDragJobId;}));
  if (!job) return;

  e.preventDefault();

  // Create ghost element
  _touchGhost = document.createElement('div');
  _touchGhost.className = 'dispatch-touch-ghost';
  var color = getJobColor(job.id);
  _touchGhost.style.background = color.bg;
  _touchGhost.textContent = (job.name||'').slice(0,25);
  document.body.appendChild(_touchGhost);

  var touch = e.touches[0];
  _touchGhost.style.left = touch.clientX + 'px';
  _touchGhost.style.top  = touch.clientY + 'px';

  el.style.opacity = '0.4';

  document.addEventListener('touchmove',  _onTouchMove,  {passive:false});
  document.addEventListener('touchend',   _onTouchEnd,   {passive:false});
  document.addEventListener('touchcancel',_onTouchCancel,{passive:false});
}

function _onTouchMove(e) {
  e.preventDefault();
  if (!_touchGhost) return;
  var touch = e.touches[0];
  _touchGhost.style.left = touch.clientX + 'px';
  _touchGhost.style.top  = touch.clientY + 'px';

  // Highlight drop target
  document.querySelectorAll('.dispatch-tech-timeline').forEach(function(el){el.classList.remove('drag-over');});
  var target = document.elementFromPoint(touch.clientX, touch.clientY);
  var timeline = target ? target.closest('.dispatch-tech-timeline') : null;
  if (timeline) timeline.classList.add('drag-over');
}

function _onTouchEnd(e) {
  if (!_touchGhost || !_touchDragJobId) { _cleanTouchDrag(); return; }
  var touch = e.changedTouches[0];
  var target = document.elementFromPoint(touch.clientX, touch.clientY);
  var timeline = target ? target.closest('.dispatch-tech-timeline') : null;

  if (timeline) {
    var techName = timeline.getAttribute('data-tech');
    var rect = timeline.getBoundingClientRect();
    var xPct = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
    var dropMins = Math.round(xPct * DISPATCH_MINS_TOTAL / 30) * 30;
    var dropHour = DISPATCH_START_HOUR + Math.floor(dropMins/60);
    var dropMin  = dropMins % 60;
    var dropTime = String(dropHour).padStart(2,'0')+':'+String(dropMin).padStart(2,'0');
    var dateEl   = document.getElementById('dispatch-date');
    var boardDate= dateEl ? dateEl.value : getTodayISO();

    var job = (typeof _findJobOrWO==="function"?_findJobOrWO(_touchDragJobId):(DB.jobs||[]).find(function(j){return j.id===_touchDragJobId;}));
    if (job && techName) {
      var already = isCrewMember(job, techName);
      if (!already) {
        var crew = getJobCrew(job);
        addCrewMember(job, techName, crew.length===0?'lead':'helper');
      }
      job.scheduledDate = boardDate;
      job.scheduledTime = dropTime;
      if (!job.status) job.status = 'Scheduled';
      _saveJobToWO(job);
      saveDB();
      renderDispatchBoard();
      showToast(already?'Rescheduled to '+dropTime:escHtml(techName)+' added to '+escHtml(job.name||''), 'success');
    }
  }

  _cleanTouchDrag();
}

function _onTouchCancel() { _cleanTouchDrag(); }

function _cleanTouchDrag() {
  if (_touchGhost) { _touchGhost.remove(); _touchGhost=null; }
  _touchDragJobId=null; _touchDragSrc=null;
  document.querySelectorAll('.dispatch-pool-card,.dispatch-job-block').forEach(function(el){el.style.opacity='1';});
  document.querySelectorAll('.dispatch-tech-timeline').forEach(function(el){el.classList.remove('drag-over');});
  document.removeEventListener('touchmove',  _onTouchMove);
  document.removeEventListener('touchend',   _onTouchEnd);
  document.removeEventListener('touchcancel',_onTouchCancel);
}

// ── DISPATCH SMS ──
// Manual "send/resend dispatch text" button on a job card. Sends via ClickSend —
// the same working path as the automatic assignment alerts (see sendSMS() in
// worktracking.js). This deliberately does NOT consult wo.smsNotified, because
// the user is explicitly asking to (re)send this text right now.
// Shared builder so EVERY dispatch/assignment text reads identically — the auto
// crew-add alert (_saveJobToWO), the Work Order team modal (saveTeamModal), and the
// manual 💬 button all call this. f: {customer, jobName, woNumber, address, date, time, note}
function _fmtSMSDate(dstr){
  if(!dstr) return '';
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(dstr))){
    try{ return new Date(dstr+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}); }catch(e){}
  }
  return String(dstr);
}
function buildDispatchSMS(f){
  f=f||{};
  var co=(typeof coLabel==='function'?coLabel():'');
  var who=f.customer?(f.customer+(f.jobName?' — '+f.jobName:'')):(f.jobName||'Job');
  var lines=[(co?co+' ':'')+'Dispatch: '+who+(f.woNumber?' (WO #'+f.woNumber+')':'')];
  if(f.address) lines.push('📍 '+f.address);
  var ds=_fmtSMSDate(f.date);
  if(ds) lines.push('🗓 '+ds+(f.time?' at '+f.time:''));
  else if(f.time) lines.push('🗓 '+f.time);
  if(f.note){ var nt=(typeof stripHtmlToText==='function'?stripHtmlToText(f.note):String(f.note)).trim(); if(nt) lines.push('Note: '+nt.substring(0,120)); }
  lines.push('Reply STOP to opt out.');
  return lines.join('\n');
}

async function dispatchSendSMS(techName, jobId) {
  var job = (typeof _findJobOrWO==="function"?_findJobOrWO(jobId):(DB.jobs||[]).find(function(j){return j.id===jobId;}));
  var tech = (DB.team||[]).find(function(m){return m.name===techName;});
  if (!job||!tech||!tech.phone) {
    showToast('No phone number on file for '+techName,'warning');
    return;
  }
  if (tech.smsEnabled === false) {
    showToast(techName+' has SMS notifications turned off','warning');
    return;
  }
  if (typeof sendSMS !== 'function') {
    showToast('SMS not available — check ClickSend settings','warning');
    return;
  }

  var _woMatch = (DB.workOrders||[]).find(function(w){ return w.id===job.id; });
  var msg = buildDispatchSMS({
    customer: job.customer,
    jobName:  job.name,
    woNumber: _woMatch ? (_woMatch.woNumber||'') : (job.num||''),
    address:  job.address,
    date:     job.scheduledDate,
    time:     job.scheduledTime,
    note:     job.dispatchNotes
  });

  if (!(await showConfirm('Send dispatch SMS to '+techName+' ('+tech.phone+')?\n\n"'+msg+'"', { title:'Send', okLabel:'Send' }))) return;   // r370: in-app dialog

  // Send via ClickSend (same working path as assignment alerts)
  showToast('Sending SMS to '+techName+'…','info',2000);
  sendSMS(tech.phone, msg).then(function(ok){
    if (ok) showToast('SMS sent to '+techName,'success',3000);
    else showToast('SMS failed — check ClickSend settings','error',5000);
  });
}

// ---- ROLE SYSTEM — dynamic, owner-editable ----

var BUILT_IN_ROLES = ['owner','manager','back_office','estimator','lead_tech','project_manager','helper_tech','subcontractor'];

var DEFAULT_ROLE_LABELS = {
  owner:'Owner', manager:'Manager', back_office:'Back Office',
  estimator:'Estimator', lead_tech:'Lead Tech',
  project_manager:'Project Manager',
  helper_tech:'Helper Tech', subcontractor:'Subcontractor'
};

// Dynamic — reads from DB.settings.customRoles + built-ins
function getRoles() {
  var custom = (DB.settings && DB.settings.customRoles) || [];
  var all = BUILT_IN_ROLES.slice();
  custom.forEach(function(r){ if (all.indexOf(r.id) < 0) all.push(r.id); });
  return all;
}

function getRoleLabel(roleId) {
  var custom = (DB.settings && DB.settings.customRoles) || [];
  var c = custom.find(function(r){ return r.id===roleId; });
  if (c) return c.label;
  return DEFAULT_ROLE_LABELS[roleId] || roleId;
}

function getRoleLabels() {
  var out = Object.assign({}, DEFAULT_ROLE_LABELS);
  ((DB.settings && DB.settings.customRoles)||[]).forEach(function(r){ out[r.id]=r.label; });
  return out;
}

// Keep ROLES and ROLE_LABELS as computed getters for backward compat
Object.defineProperty(window, 'ROLES', { get: function(){ return getRoles(); }, configurable:true });
Object.defineProperty(window, 'ROLE_LABELS', { get: function(){ return getRoleLabels(); }, configurable:true });

var PERM_DEFS = [
  {key:'quote.create',    label:'Create / Edit Quotes',       group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.view',      label:'View Quotes',                group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.approve',   label:'Approve Others\' Quotes (approver / backup)', group:'Quoting', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r526 Joe 12/17
  {key:'quote.delete',    label:'Delete Quotes',              group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.send',      label:'Send Quote to Customer',     group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.convert',   label:'Convert Quote to Job',       group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:1 /* r490 Joe 12/13 */,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.export',    label:'Export Quotes CSV',          group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.bypass',    label:'Bypass Margin Floor',        group:'Quoting',        fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.terms_admin',label:'Manage Proposal Clause Library',group:'Quoting',     fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'quote.switch_brand',label:'Switch Quote Brand (DCC ↔ TCSS)',group:'Quoting', fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'cust.view',       label:'View Customers & Contacts',  group:'CRM',            fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'cust.edit',       label:'Add / Edit Customers',       group:'CRM',            fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'cust.delete',     label:'Delete Customers',           group:'CRM',            fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // r376 (rule 70): hand a customer over to another person. Database-enforced by trg_b_guard_assigned_to (same default roles).
  {key:'cust.reassign',   label:'Reassign Customers to Another Person', group:'CRM', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'cust.move_company', label:'Move a Customer to the Other Company (new work only)', group:'CRM', fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r522
  // r376 (rule 70): a narrowing switch (restriction) — set per person under ⚙ Access. Takes effect when company filtering is
  // switched on (step 5); owners are never restricted.
  {key:'scope.own_only',  label:'Sees Only Customers, Contacts, Quotes & Leads Assigned to Them', group:'Data Scope', fixed:false, defaults:{owner:0,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // r415 (Joe D3): a record from ANOTHER company that a person can see through their own customer — may they change it?
  // Owners yes (capability); everyone else off unless switched on per person.
  {key:'scope.edit_other_co', label:'Edit Other-Company Records on Their Customers', group:'Data Scope', fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'contact.edit',    label:'Add / Edit Contacts',        group:'CRM',            fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  // r380 — Leads (Addendum 3 rule 71). Defaults MUST equal the database policy/guard arrays in r379 (Joe D3: owner + manager).
  {key:'lead.edit',       label:'Create & Edit Leads',        group:'Leads',          fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'lead.delete',     label:'Delete Leads',               group:'Leads',          fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'lead.reassign',   label:'Reassign Leads to Another Person', group:'Leads',    fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // r398 — techs give us leads (lead_submit_tech). Defaults MUST equal the database array in r398 (rule 70).
  {key:'lead.submit',     label:'Give Us a Lead (💡 My Leads)', group:'Leads',     fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:1,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  {key:'leads.config',    label:'Edit Lead Pipelines, Stages, Sources & Settings', group:'Leads', fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'job.create',      label:'Create / Edit Jobs',         group:'Jobs',           fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'job.delete',      label:'Delete Jobs',                group:'Jobs',           fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},

  // ── Work Order permissions ────────────────────────────────────────────────
  {key:'wo.create',        label:'Create New Work Orders',     group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wo.edit',          label:'Edit WO Details',            group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wo.company_on_convert', label:'Change the Company When Converting a Quote to a Work Order', group:'Work Orders', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r522
  {key:'wo.delete',        label:'Delete Work Orders',         group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'wo.view_financial',label:'View Rates & Financials',    group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wo.parts_manage',  label:'Manage WO Parts (add, price, PO, status, delete)', group:'Work Orders', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'wo.change_status', label:'Change WO Status (all)',      group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  // r54: field techs set only the mobile-flagged statuses (New → In Progress → … → Ready For Office-Review)
  // on jobs they're assigned to. Default on for lead + helper tech so the crew can move a job forward.
  {key:'wo.status_field',  label:'Set Field Statuses (mobile)',group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  // r54: reopen a CLOSED (locked) work order back into the active flow. Closed WOs are view-only for
  // everyone; only this permission can re-open one, and every re-open is logged.
  {key:'wo.reopen',        label:'Reopen Closed Work Order',   group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'wo.invoice',       label:'Create Invoices from WO',    group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'wo.internal_notes',label:'View/Edit WO Internal Notes (office)', group:'Work Orders', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wo.change_order',  label:'Create Change Orders',       group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wo.settings',      label:'Access WO Settings',         group:'Work Orders',    fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'wo.view_assigned_only',label:'See Only Assigned WOs',  group:'Work Orders',    fixed:false, defaults:{owner:0,manager:0,back_office:0,estimator:0,lead_tech:1,helper_tech:1,project_manager:0,subcontractor:1}},
  // r415 (permissions done right — MAP-permissions-done-right…2026-12-06; Joe's voice review): field work on WOs the person is
  // assigned to — notes, photos, checklist — without editing the job's details (wo.edit). Lead techs: field statuses only,
  // no parts (they set 'Part(s) Needed' + an internal comment), see only assigned WOs.
  {key:'wo.field',         label:'Field Work on Assigned WOs (notes, photos, checklist)', group:'Work Orders', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  // r417 (Joe 2026-12-06): techs add their OWN job expenses on WOs they're assigned to — its own switch so it can be turned off
  // per person without touching other field work. Editing / deleting an expense stays wo.edit (office).
  {key:'wo.expense_own',   label:'Add Own Expenses on Assigned WOs', group:'Work Orders', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  // (r138) PO approval routing — who can approve a Purchase Order that is at/over the approval
  // threshold so it can be sent to the vendor. Central matrix key (owner/manager default).
  {key:'po.approve',       label:'Approve Purchase Orders',    group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // (r143) Field techs submit packing slips / delivery photos against a PO from the field (job
  // delivery or vendor pickup). Lead + helper techs on by default, plus office.
  {key:'po.attach_field',  label:'Submit PO Packing Slips (field)', group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  // (r167) Who may RECEIVE a PO (record arrivals → moves stock + WO + status). Previously ungated
  // (anyone who could see the PO page could receive). Now a role toggle — office roles on by default.
  {key:'po.receive',       label:'Receive Purchase Orders',    group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // (r166) Reopen a received PO and put items back (un-receive / correct a receiving mistake). Touches
  // stock + PO status, so it's a controlled role toggle — office roles on by default.
  {key:'po.correct_receiving', label:'Reopen & Correct PO Receiving', group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // (r171) When "Tech packing slips require office review" is on, tech-submitted slips queue as pending.
  // This toggle governs who works that review inbox (attach to PO / reject) and who can flip the setting.
  {key:'po.review_slips',  label:'Review Tech Packing Slips',   group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // (r184) Edit/change POs. Seeing POs is gated by page.purchaseorders; this gates making CHANGES
  // (edit fields, add/remove items, Save, Email, create New PO, attach). OFF + page access = VIEW ONLY,
  // for upper management / sales who should see what's received but not change anything.
  {key:'po.edit',          label:'Edit / Change Purchase Orders', group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // r415: seeing POs = page.purchaseorders; these split create and delete from edit (po.edit).
  {key:'po.create',        label:'Create Purchase Orders',     group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'po.delete',        label:'Delete Purchase Orders',     group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // (r150) Request for Quote (RFQ → compare → PO). Office creates/manages; awarding and converting to
  // a PO are higher-trust steps (own keys so the owner can restrict them independently).
  {key:'rfq.manage',       label:'Create / Manage RFQs',       group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'rfq.award',        label:'Award RFQs',                 group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'rfq.convert',      label:'Convert RFQ to PO',          group:'Purchase Orders',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // r415: per-module edit / delete (seeing each module = its page.* key). TCSS defaults per Joe 2026-12-06; another company flips them.
  {key:'invoice.edit',     label:'Create / Edit Invoices',     group:'Invoices',       fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'invoice.void',     label:'Void Invoices',              group:'Invoices',       fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'vendor.edit',      label:'Add / Edit Vendors',         group:'Vendors',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'vendor.delete',    label:'Delete Vendors',             group:'Vendors',        fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'contract.edit',    label:'Create / Edit Legal Contracts', group:'Contracts',   fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'contract.delete',  label:'Delete Legal Contracts',     group:'Contracts',      fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'ms.edit',          label:'Create / Edit Managed Services', group:'Managed Services', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'ms.delete',        label:'Delete Managed Services',    group:'Managed Services', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'expense.edit',     label:'Edit / Approve Expenses (others)', group:'Expenses', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'wt.create',       label:'Create WT Projects',         group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wt.viewall',      label:'View All WT Projects',       group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wt.checkoff',     label:'Field Check-off Items',      group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:1}},
  {key:'wt.confirm',      label:'Confirm Check-offs',         group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},   // r662 (Joe 12/24 #2): the lead confirms; the office acknowledges — same list as app_wt_perm
  {key:'wt.acknowledge',  label:'Acknowledge Confirmed Work', group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},   // r662: office stamp — same list as app_wt_perm
  {key:'wt.reopen',       label:'Reopen Check-offs',          group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wt.rework',       label:'Log Reworks',                group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:1}},
  {key:'wt.close',        label:'Close / Reopen Projects',    group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},   // r671: same list as app_wt_perm
  {key:'wt.flags',        label:'Review Difficult Flags',     group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'wt.handout',      label:'Hand Out Work',              group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},   // r697 (Joe #2): give a tech a floor / unit / item — same list as app_wt_perm
  {key:'wt.leaderboard',  label:'View Leaderboard',           group:'Work Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'time.clock',      label:'Clock In / Out (own)',        group:'Time Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:1}},
  {key:'time.clockteam',  label:'Clock Team In / Out',         group:'Time Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'time.correct',    label:'Edit Time Corrections',       group:'Time Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  // r47: note editing split off from time.correct so "edit work notes" can be granted separately
  // from "correct the time numbers". Defaults mirror time.correct so behavior is unchanged until toggled.
  {key:'time.editnotes',  label:'Edit Work Notes',             group:'Time Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'time.approveflag',label:'Approve Lunch Flags',         group:'Time Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'time.viewall',    label:'View All Timesheets',         group:'Time Tracking',  fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'leave.request',   label:'Request Time Off',            group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  {key:'leave.approve',   label:'Approve Time Off',            group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  // r425 (Joe 2026-12-07): who sees "can't make it into work" reports — the office, PMs and lead techs (the Dispatch Board's people); grant it per person (e.g. a helper tech who runs the crew)
  {key:'absence.view',    label:"See Who's Out (absence reports)", group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  // Pay visibility (rates + paychecks) is intentionally OFF for back_office by default:
  // ordinary office staff (Dawn, Lisa, Evan) must not see pay rates or paycheck totals.
  // The payroll person (e.g. Victoria) gets these via a payroll-enabled role, not the
  // generic back_office role. Owner/manager keep it.
  {key:'payroll.view',    label:'View Payroll Summary',        group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'payroll.process', label:'Mark Payroll Processed',      group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // r48: reopening a day whose pay period is already marked processed is a privileged, audited action —
  // its own toggle, default owner-only, so finalized payroll data stays sealed unless deliberately granted.
  {key:'payroll.unlock',  label:'Unlock Processed Payroll',    group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'payroll.export',  label:'Export Payroll CSV',          group:'Leave & Payroll',fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'tool.edit',       label:'Add / Edit Tools',            group:'Tools',          fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'tool.checkout',   label:'Check Out / Return Tools',    group:'Tools',          fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:1}},
  {key:'tool.checkout_other',label:'Check Out / Return for Other People', group:'Tools', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'tool.transfer',   label:'Transfer Tools',              group:'Tools',          fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1 /* r492 Joe 12/13: helpers hand off too — the receiver still accepts */,project_manager:1,subcontractor:0}},
  {key:'tool.inspect',    label:'Inspect Returned Tools',      group:'Tools',          fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'rpt.quotes',      label:'Quoting / Pipeline Reports',  group:'Reports',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'rpt.job_profit',  label:'Job Profit Report (labor cost from pay rates)', group:'Reports', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r682: replaced rpt.jobs (Job Performance)
  {key:'rpt.tech',        label:'Tech Performance Reports',    group:'Reports',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'rpt.tools',       label:'Tool Utilization Reports',    group:'Reports',        fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'rpt.payroll',     label:'Payroll Reports',             group:'Reports',        fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'settings.team',   label:'Manage Team / Users',         group:'Settings',       fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'settings.margin', label:'Set Margin Floors',           group:'Settings',       fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'settings.catalog',label:'Edit Price Catalog',          group:'Settings',       fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r422: Joe 2026-12-07 — owner + manager by default; the database enforces this switch
  // r619 (Joe 12/21): owners change everything; Company Settings (default owner + manager) = every settings tab except
  // Time & Payroll and Roles; Payroll Settings (default owner + back office) = the Time & Payroll tab only; Roles &
  // Permissions = owner only by default. The database enforces the same keys (guard_company_settings_permissions).
  {key:'settings.company',label:'Company Settings (all but payroll)', group:'Settings', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'settings.payroll',label:'Payroll Settings (Time & Payroll)',   group:'Settings', fixed:false, defaults:{owner:1,manager:0,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'settings.roles',  label:'Roles & Permissions',                group:'Settings', fixed:true,  defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'notifications.manage',label:'Manage Notification Rules',group:'Settings',       fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'docs.view',         label:'View WO Documents',          group:'Documents',      fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,project_manager:1,helper_tech:1,subcontractor:1}},
  {key:'docs.upload',       label:'Upload Office Documents',     group:'Documents',      fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,project_manager:1,helper_tech:0,subcontractor:0}},
  {key:'docs.field.upload', label:'Upload Field Docs & Drawings',group:'Documents',      fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,project_manager:1,helper_tech:0,subcontractor:0}},
  {key:'docs.field.delete', label:'Delete Field Docs & Drawings',group:'Documents',      fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,project_manager:0,helper_tech:0,subcontractor:0}},

  {key:'vehicles.manage',       label:'Manage Vehicles & Attachments', group:'Vehicles', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,project_manager:1,helper_tech:0,subcontractor:0}},
  {key:'vehicles.report_issue', label:'Report a Vehicle Issue (field)', group:'Vehicles', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,project_manager:1,helper_tech:1,subcontractor:1}},
  {key:'vehicles.issues.manage',label:'Manage / Resolve Vehicle Issues',group:'Vehicles', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,project_manager:1,helper_tech:0,subcontractor:0}},

  // ── Inventory ───────────────────────────────────────────────────────────────
  {key:'inv.adjust',      label:'Adjust / Correct Stock Counts', group:'Inventory', fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'inventory.edit',   label:'Add / Edit Inventory Items & Locations', group:'Inventory', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'invoice.adjustmarkup', label:'Change Parts Markup at Invoice', group:'Inventory', fixed:false, defaults:{owner:1,manager:0,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},

  // ── Page Access — controls nav visibility ──────────────────────────────────
  {key:'page.qq',          label:'Quick Quote Page',      group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.quotes',      label:'Quotes Page',           group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.jobs',        label:'Active Jobs Page',      group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.dispatch',    label:'Dispatch Board',        group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.invoices',    label:'Invoices Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.workorders',  label:'Work Orders Page',      group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  {key:'page.vehicles',    label:'Vehicles Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.purchaseorders',label:'Purchase Orders Page',group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.rfq',         label:'Request for Quote Page',group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.vendors',     label:'Vendors Page',          group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.customers',   label:'Customers Page',        group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.contacts',    label:'Contacts Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.leads',       label:'Leads Page',            group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r380 (rule 71, Joe D3)
  {key:'page.team',        label:'Team Page',             group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.catalog',     label:'Price Catalog Page',    group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.templates',   label:'Job Templates Page',    group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.reports',     label:'Reports Page',          group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.auditlog',    label:'Audit Log Page',        group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:0,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'audit.view',       label:'See Audit Log & Status History', group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r432: who may READ the audit log (database enforces it)
  {key:'page.calendar',    label:'Calendar Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:1,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  {key:'page.inventory',   label:'Inventory Page',        group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.scanner',     label:'Scanner Page',          group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},   // r422: Joe 2026-12-07 — techs don't see catalog items for now; a company can switch the scanner on for its techs
  {key:'page.tools',       label:'Tools Page',            group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:0}},
  {key:'page.timeclock',   label:'Time Clock Page',       group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:1}},
  {key:'page.timesheet',   label:'Timesheets Page',       group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.worktracking',label:'Work Tracking Page',    group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:1,helper_tech:1,project_manager:1,subcontractor:1}},
  {key:'page.settings',    label:'Settings Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  // AZ-5: the nav map referenced these two but they were missing from PERM_DEFS, so
  // the Contracts and Managed Services pages were hidden from every non-owner role
  // and could not be granted. Add them with office-role defaults.
  {key:'page.contracts',   label:'Contracts Page',        group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:1,subcontractor:0}},
  {key:'page.recurring',   label:'Managed Services Page', group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.expenses',    label:'Expenses Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
  {key:'page.perdiem',     label:'Per-Diem Page',         group:'Page Access', fixed:false, defaults:{owner:1,manager:1,back_office:1,estimator:0,lead_tech:0,helper_tech:0,project_manager:0,subcontractor:0}},
];

function getPermMatrix() {
  var saved  = (DB.settings && DB.settings.rolePermissions) || {};
  var roles  = getRoles();
  var matrix = {};
  PERM_DEFS.forEach(function(p){
    matrix[p.key] = {};
    var isRestriction = RESTRICTION_PERMS.indexOf(p.key) >= 0;
    roles.forEach(function(r){
      if (r === 'owner' && !isRestriction) {
        // Owner gets all capability permissions automatically
        matrix[p.key][r] = true;
      } else if (p.fixed) {
        matrix[p.key][r] = p.defaults[r] ? true : false;
      } else {
        var isCustom   = BUILT_IN_ROLES.indexOf(r) < 0;
        var defaultVal = isCustom ? false : (p.defaults[r] ? true : false);
        matrix[p.key][r] = (saved[p.key] && saved[p.key][r] !== undefined)
          ? !!saved[p.key][r]
          : defaultVal;
      }
    });
  });
  return matrix;
}

// Restriction permissions — owner follows the matrix for these (defaults to OFF)
var RESTRICTION_PERMS = ['wo.view_assigned_only', 'scope.own_only'];   // r376: + own-only data scope

function hasPermission(permKey) {
  if (!_currentUser) return false;
  var role = _currentUser.role || 'helper_tech';
  // Per-user override wins over the role default (owner-granted exceptions):
  // Allow (true) grants beyond the role; Deny (false) revokes below it; absent = follow role.
  // Owner is exempt — always full access, never reduced by an override.
  if (role !== 'owner') {
    var ov = _currentUser.perm_overrides;
    if (ov && Object.prototype.hasOwnProperty.call(ov, permKey)) {
      return ov[permKey] === true;
    }
  }
  var matrix = getPermMatrix();
  if (!matrix[permKey]) return false;
  return matrix[permKey][role] === true;
}

// Single gate for compensation visibility (employee pay rates + paycheck totals).
// Anything that would reveal what a person is PAID must check this — the Team-page
// rate column, the team-member Hourly Rate field, payroll pages/reports. It is tied
// to payroll.view so it stays in one place: owner/manager/payroll-role = yes,
// generic back_office (Dawn/Lisa/Evan) = no.
function _canViewPay() {
  // r620 (Joe 12/21): MONEY — pay rates, estimated pay, referral bonus amounts — is for owners and the people whose login has
  // "Sees pay" turned on (User Login Access), nobody else. It no longer follows the "View Payroll Summary" permission, so
  // back office can run payroll without seeing what anyone makes. Same rule as the database's app_can_view_pay().
  if (typeof _currentUser === 'undefined' || !_currentUser) return false;
  return _currentUser.role === 'owner' || _currentUser.can_view_pay === true;
}
// r620: payroll WORK (the Payroll tab: hours, flags, processing, hour exports) = View Payroll Summary, or a pay viewer.
function _canWorkPayroll() {
  return _canViewPay() || !!(typeof hasPermission === 'function' && hasPermission('payroll.view'));
}

function renderPermissionsEditor() {
  var card = document.getElementById('role-permissions-card');
  if (!card) return;
  var role = _currentUser ? _currentUser.role : '';
  if (role !== 'owner') { card.style.display='none'; return; }
  card.style.display = 'block';

  var roles  = getRoles();
  var labels = getRoleLabels();
  var matrix = getPermMatrix();

  // ---- Role tab pills + Add Role button ----
  var tabsEl = document.getElementById('perm-role-tabs');
  if (tabsEl) {
    tabsEl.innerHTML =
      roles.map(function(r){
        var isBuiltIn = BUILT_IN_ROLES.indexOf(r) >= 0;
        var isOwner   = r === 'owner';
        return '<div style="display:inline-flex;align-items:center;gap:4px;background:#e3f2fd;border-radius:20px;padding:4px 12px;margin-right:6px;margin-bottom:6px">'+
          '<span style="font-size:12px;font-weight:700;color:#1565c0">'+escHtml(labels[r]||r)+'</span>'+
          (!isBuiltIn?'<button onclick="deleteCustomRole(\''+r+'\')" style="background:none;border:none;cursor:pointer;color:#c62828;font-size:14px;padding:0;line-height:1">×</button>':'')+
        '</div>';
      }).join('') +
      '<button onclick="openAddRoleModal()" style="background:#fff;border:1px dashed #1565c0;color:#1565c0;border-radius:20px;padding:4px 14px;font-size:12px;font-weight:700;cursor:pointer;margin-bottom:6px">+ Add Role</button>';
  }

  // ---- Permission grid ----
  var grid = document.getElementById('perm-grid');
  if (!grid) return;

  var html = '<div style="overflow-x:auto"><table class="perm-table" style="min-width:'+((roles.length+1)*120)+'px"><thead><tr>'+
    '<th style="text-align:left;min-width:200px;position:sticky;left:0;background:#f0f4f8;z-index:2">Permission</th>'+
    roles.map(function(r){
      return '<th style="min-width:100px;text-align:center">'+
        '<div style="font-weight:700;font-size:11px">'+escHtml(labels[r]||r)+'</div>'+
      '</th>';
    }).join('')+
  '</tr></thead><tbody>';

  var lastGroup = '';
  PERM_DEFS.forEach(function(p){
    if (p.group !== lastGroup) {
      lastGroup = p.group;
      html += '<tr class="perm-group-row"><td colspan="'+(roles.length+1)+'" style="position:sticky;left:0">'+escHtml(p.group)+'</td></tr>';
    }
    html += '<tr><td style="position:sticky;left:0;background:#fff;z-index:1">'+(p.fixed?'🔒 ':'')+escHtml(p.label)+(p.fixed?' <span style="font-size:10px;color:#90a4ae">(structural)</span>':'')+'</td>';
    roles.forEach(function(r){
      var val = matrix[p.key] ? matrix[p.key][r] : false;
      // Owner always on, always fixed
      if (r === 'owner') {
        html += '<td class="perm-center"><span style="color:#2e7d32;font-size:16px">✓</span></td>';
      } else if (p.fixed) {
        html += '<td class="perm-center"><span class="perm-fixed" style="color:'+(val?'#2e7d32':'#d0d0d0')+'">'+(val?'✓':'✗')+'</span></td>';
      } else {
        var tid = 'perm-'+p.key.replace(/\./g,'-')+'-'+r;
        html += '<td class="perm-center">'+
          '<label class="perm-toggle">'+
            '<input type="checkbox" id="'+tid+'" '+(val?'checked':'')+
            ' onchange="savePermChange(\''+p.key+'\',\''+r+'\',this.checked)">'+
            '<span class="perm-slider"></span>'+
          '</label>'+
        '</td>';
      }
    });
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  grid.innerHTML = html;
}

// AZ-4: the permission matrix decides who can do what, so editing it must be
// owner-only and must not be grantable THROUGH the matrix itself (circular). A hard
// owner check gates all four editors on the client; a DB trigger on company_settings
// (migration _11) enforces it server-side too, since _currentUser is reassignable.
function _canEditPermissions() {
  return !!(typeof _currentUser !== 'undefined' && _currentUser && _currentUser.role === 'owner');
}
function _denyPermEdit() {
  if (typeof showToast === 'function') showToast('Only the owner can change role permissions','error',3000);
  return false;
}

// ---- ADD CUSTOM ROLE ----
async function openAddRoleModal() {
  if (!_canEditPermissions()) return _denyPermEdit();
  var name = (await showPrompt('New role', 'New role name (e.g. "Field Supervisor"):', {}));   // r370: in-app dialog
  if (!name || !name.trim()) return;
  var id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_');
  if (getRoles().indexOf(id) >= 0) {
    showToast('A role with that name already exists','error'); return;
  }
  if (!DB.settings) DB.settings = {};
  if (!DB.settings.customRoles) DB.settings.customRoles = [];
  DB.settings.customRoles.push({ id: id, label: name.trim() });
  // Set all perms to off by default for new role
  if (!DB.settings.rolePermissions) DB.settings.rolePermissions = {};
  PERM_DEFS.forEach(function(p){
    if (!DB.settings.rolePermissions[p.key]) DB.settings.rolePermissions[p.key] = {};
    DB.settings.rolePermissions[p.key][id] = false;
  });
  saveDB();
  renderPermissionsEditor();
  showToast('"'+name.trim()+'" role created — set permissions below','success');
}

async function deleteCustomRole(roleId) {
  if (!_canEditPermissions()) return _denyPermEdit();
  if (BUILT_IN_ROLES.indexOf(roleId) >= 0) {
    showToast('Built-in roles cannot be deleted','error'); return;
  }
  var labels = getRoleLabels();
  if (!(await showConfirm('Delete role "'+labels[roleId]+'"? Team members assigned this role will need to be reassigned.', { title:'Delete', okLabel:'Delete', danger:true }))) return;   // r370: in-app dialog
  if (!DB.settings || !DB.settings.customRoles) return;
  DB.settings.customRoles = DB.settings.customRoles.filter(function(r){ return r.id !== roleId; });
  // r411: also clear the role's switch on every permission (they were left behind — prod kept ~100 for a deleted test role)
  var _rp = DB.settings.rolePermissions || {};
  Object.keys(_rp).forEach(function(k){
    if (_rp[k] && typeof _rp[k] === 'object' && Object.prototype.hasOwnProperty.call(_rp[k], roleId)) {
      delete _rp[k][roleId];
      if (!Object.keys(_rp[k]).length) delete _rp[k];
    }
  });
  saveDB();
  renderPermissionsEditor();
  showToast('Role deleted','info');
}

function savePermChange(permKey, role, value) {
  if (!_canEditPermissions()) return _denyPermEdit();
  if (!DB.settings) DB.settings={};
  if (!DB.settings.rolePermissions) DB.settings.rolePermissions={};
  if (!DB.settings.rolePermissions[permKey]) DB.settings.rolePermissions[permKey]={};
  var oldVal = DB.settings.rolePermissions[permKey][role];
  DB.settings.rolePermissions[permKey][role] = value;
  saveDB();
  if (typeof auditPermChange === 'function') auditPermChange(role, permKey, oldVal, value);
  showToast((ROLE_LABELS[role]||role)+': '+(value?'✓ Granted':'✗ Revoked'),'info',2000);
}

async function resetPermissionsToDefault() {
  if (!_canEditPermissions()) return _denyPermEdit();
  if (!(await showConfirm('Reset ALL permissions to factory defaults? This cannot be undone.', { title:'Reset', okLabel:'Reset', danger:true }))) return;   // r370: in-app dialog
  if (!DB.settings) DB.settings={};
  DB.settings.rolePermissions = {};
  saveDB();
  renderPermissionsEditor();
  showToast('Permissions reset to defaults','success');
}

function exportPermissionsDoc() {
  var matrix = getPermMatrix();
  var groups = {};
  PERM_DEFS.forEach(function(p){ if(!groups[p.group]) groups[p.group]=[]; groups[p.group].push(p); });
  var roleColors = {owner:'#1565c0',manager:'#2e7d32',back_office:'#e65100',estimator:'#6a1b9a',lead_tech:'#00695c',helper_tech:'#546e7a',subcontractor:'#ad1457'};

  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>TCSS ProBid — Role Permissions</title>'+
    '<style>body{font-family:Arial,sans-serif;margin:20px;font-size:12px}h1{color:#1565c0;margin-bottom:2px}h2{font-size:11px;color:#546e7a;font-weight:400;margin-top:0;margin-bottom:16px}'+
    'table{width:100%;border-collapse:collapse;margin-bottom:16px}th{background:#1565c0;color:#fff;padding:6px 10px;font-size:11px;text-align:center}th:first-child{text-align:left}'+
    'td{padding:5px 10px;border-bottom:1px solid #eee;font-size:11px}tr:hover td{background:#f8f9fa}'+
    '.grp td{background:#e3f0ff!important;font-weight:700;color:#1565c0;font-size:10px;text-transform:uppercase;letter-spacing:.5px}'+
    '.yes{color:#2e7d32;font-weight:700;text-align:center}.no{color:#d0d0d0;text-align:center}.fixed{color:#90a4ae;text-align:center}'+
    '.no-print{margin-bottom:16px}@media print{.no-print{display:none}@page{margin:10mm;size:landscape}}'+
    '</style></head><body>'+
    '<div class="no-print"><button onclick="window.print()" style="background:#1565c0;color:#fff;border:none;border-radius:6px;padding:8px 16px;font-size:13px;cursor:pointer;margin-right:8px">🖨 Print</button>'+
    '<button onclick="window.close()" style="border:1px solid #ddd;background:#fff;border-radius:6px;padding:8px 14px;font-size:13px;cursor:pointer">Close</button></div>'+
    '<h1>TCSS ProBid V9 — Role Permissions Reference</h1>'+
    '<h2>Generated '+new Date().toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'})+'  ·  Confidential — Internal Use Only</h2>'+
    '<table><thead><tr><th>Permission</th>'+
      ROLES.map(function(r){ return '<th style="background:'+roleColors[r]+'">'+ROLE_LABELS[r]+'</th>'; }).join('')+
    '</tr></thead><tbody>';

  Object.keys(groups).forEach(function(grp){
    html += '<tr class="grp"><td colspan="'+(ROLES.length+1)+'">'+grp+'</td></tr>';
    groups[grp].forEach(function(p){
      html += '<tr><td>'+(p.fixed?'🔒 ':'')+escHtml(p.label)+'</td>';
      ROLES.forEach(function(r){
        var val = matrix[p.key][r];
        html += p.fixed
          ? '<td class="fixed">'+(val?'●':'○')+'</td>'
          : '<td class="'+(val?'yes':'no')+'">'+(val?'✓':'✗')+'</td>';
      });
      html += '</tr>';
    });
  });
  html += '</tbody></table><p style="font-size:10px;color:#90a4ae">✓ Full Access  ✗ No Access  🔒 Structural (fixed)  ● Fixed On  ○ Fixed Off</p></body></html>';

  var win = window.open('','_blank','width=1100,height=750');
  if (win) { win.document.write(html); win.document.close(); setTimeout(function(){ win.print(); },500); }
  else showToast('Allow popups to export','warning');
}


// ============================================================
// MASTER SETTINGS
// ============================================================

// Settings sub-tabs that require a finer permission than merely reaching the
// Settings page (page.settings). Tabs not listed here are governed only by page
// access. Company + Roles/Permissions are company-admin functions (owner-only by
// default, customizable per tenant); Quoting margin floors need settings.margin.
// r619: every tab needs a permission (an unlisted tab used to be open to anyone who could open Settings). Time & Payroll =
// settings.payroll; Roles = settings.roles; the rest = settings.company, except margin floors and leads which keep theirs.
// Purchase Orders settings moved from po.review_slips to settings.company: the database only lets Company Settings change them.
var _MS_TAB_PERM = { company:'settings.company', workorders:'settings.company', purchaseorders:'settings.company', roles:'settings.roles',
  security:'settings.company', quoting:'settings.margin', managedservices:'settings.company', defaults:'settings.company',
  time:'settings.payroll', inventory:'settings.company', integrations:'settings.company', notifications:'settings.company', leads:'leads.config' };

// Hide settings sub-tab buttons the current user can't use, and return the first
// tab they ARE allowed to open (so we never land them on a forbidden default).
function _applyMsTabPerms() {
  var first = null;
  document.querySelectorAll('.ms-tab').forEach(function(b){
    // r656: a button that OPENS another page (Audit Log, Recycle Bin — r655) shows only to people who can open that page.
    // r655 shipped them with no data-tab, so this loop read "no rule = allowed" and showed them to back office.
    var go = b.getAttribute('data-go-page');
    if (go) { b.style.display = (typeof _canAccessPage === 'function' && _canAccessPage(go)) ? '' : 'none'; return; }
    var t = b.getAttribute('data-tab');
    var perm = _MS_TAB_PERM[t];
    var ok = !perm || typeof hasPermission!=='function' || hasPermission(perm);
    b.style.display = ok ? '' : 'none';
    if (ok && !first) first = t;
  });
  // r619: the Save Settings buttons only for people who can change at least one tab
  try { var _any = !!first; ['settings-save-top','settings-save-bottom'].forEach(function(id){ var e = document.getElementById(id); if (!e) return; if (e.dataset.pbDisp === undefined) e.dataset.pbDisp = e.style.display || ''; e.style.display = _any ? e.dataset.pbDisp : 'none'; }); } catch(e){}
  return first || 'company';
}

function switchMsTab(tab) {
  // r399: leaving the Leads tab with unsaved choices asks Save / Discard / Keep editing first
  // r401: leaving a tab with unsaved changes made ON that tab asks Save / Discard / Keep editing (all groups, Leads included)
  if (typeof settingsLeaveGuard === 'function' && typeof _sgActiveTab === 'function' && _sgActiveTab() !== 'ms-' + tab && !settingsLeaveGuard(function(){ switchMsTab(tab); }, _sgActiveTab())) return;
  // Guard: block switching to a settings section this user can't access.
  var _perm = _MS_TAB_PERM[tab];
  if (_perm && typeof hasPermission==='function' && !hasPermission(_perm)) {
    if (typeof showToast==='function') showToast('You do not have access to that settings section','error');
    return;
  }
  document.querySelectorAll('.ms-tab').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-tab')===tab);
  });
  document.querySelectorAll('.ms-section').forEach(function(s){
    s.classList.toggle('active', s.id==='ms-'+tab);
  });
  // Scroll settings page to top on every tab switch
  var page = document.getElementById('page-settings');
  if (page) page.scrollTop = 0;
  window.scrollTo(0,0);
  // Render tab content on first open
  if (tab==='workorders')      renderMsWOSettings();
  if (tab==='purchaseorders')  renderMsPOSettings();
  if (tab==='roles')           renderMsRolesTab();
  if (tab==='security')        { if (typeof loadAccessPolicy === 'function') loadAccessPolicy(); if (typeof loadSecuritySettings === 'function') loadSecuritySettings(); }
  if (tab==='quoting')         { setTimeout(function(){ renderMarginFloorsEditor(); renderMsPaymentTerms(); if(typeof loadTermsAdmin==='function') loadTermsAdmin(); }, 50); }
  if (tab==='defaults')        renderMsDefaults();
  if (tab==='inventory')       typeof renderLocationSettings === 'function' && renderLocationSettings();
  if (tab==='time')            typeof renderMsTimeSettings   === 'function' && renderMsTimeSettings();
  if (tab==='notifications')   typeof loadNotificationSettings === 'function' && loadNotificationSettings();
  if (tab==='leads')           typeof renderMsLeadsSettings === 'function' && renderMsLeadsSettings();   // r380
}

// ── Purchase Orders settings ───────────────────────────────────────────────────
// (r172) The "Tech packing slips require office review" toggle lives on this main Settings tab
// (moved here from the inbox modal). It reflects DB.settings.poSlipReview; the onchange handler
// (_togglePoSlipReview in purchaseorders.js) persists + syncs it and re-checks permission.
function renderMsPOSettings(){
  // (r174) 3-way picker: no-lookup takes precedence (stronger), else review, else off. This also
  // gracefully resolves any legacy state where both booleans were somehow set.
  var s = DB.settings || {};
  var mode = s.poSlipNoLookup ? 'nolookup' : (s.poSlipReview ? 'review' : 'off');
  var ids = { off:'ms-slipmode-off', review:'ms-slipmode-review', nolookup:'ms-slipmode-nolookup' };
  Object.keys(ids).forEach(function(k){ var r=document.getElementById(ids[k]); if(r) r.checked=(k===mode); });
}

// ── Defaults & Lists ─────────────────────────────────────────────────────────
// Default values for all customizable lists — used when DB.settings.lists is empty
var DEFAULT_LISTS = {
  contactRoles:    ['Owner','Facilities Manager','Property Manager','General Contractor','IT Director','Office Manager','Project Manager','Superintendent','Purchasing Agent','Operations Manager','Director of Facilities','Financial Manager','CEO','Other'],
  contactTypes:    ['Decision Maker','Billing Contact','Site Contact','Technical Contact','Other'],
  contactMethods:  ['Phone Call','Text Message','Email'],
  jobTypes:        ['New Construction','Remodel','Service Call','Upgrade','Addition','Change Order','Maintenance'],
  projectEnvs:     ['Office','Warehouse','Exterior Heavy','Mixed','High Complexity','Retail','Industrial','Healthcare','Education'],
  serviceTypes:    ['Onsite Service','Remote Support','Preventive Maintenance','Emergency Call','Inspection','Installation'],
  woPriorities:    ['Normal','Low','Urgent','Emergency']
};

function getList(key) {
  var lists = (DB.settings && DB.settings.lists) || {};
  return (lists[key] && lists[key].length) ? lists[key] : DEFAULT_LISTS[key] || [];
}

function saveList(key, arr) {
  if (!DB.settings) DB.settings = {};
  if (!DB.settings.lists) DB.settings.lists = {};
  DB.settings.lists[key] = arr.filter(function(v){ return v && v.trim(); });
  saveDB();
  _pushSettingsToSupabase();
}

function renderMsDefaults() {
  var body = document.getElementById('ms-defaults-body');
  if (!body) return;

  var SECTIONS = [
    { key:'contactRoles',   label:'Contact Title / Role',       desc:'Titles shown in the Title/Role dropdown when creating or editing contacts.' },
    { key:'contactTypes',   label:'Contact Type',               desc:'Contact categories — Decision Maker, Billing, Site, etc.' },
    { key:'contactMethods', label:'Best Contact Method',        desc:'Preferred contact method options for each contact.' },
    // r217: "Quote — Job Type" and "Quote — Project Environment" removed — they were DEAD. The quote's
    // Job Type dropdown is built from the Margin Floor list (populateJTDropdown → _getMFList), and the
    // Project Environment dropdown is the hardcoded ENV_PRESETS set. Neither read these lists, so editing
    // them did nothing. Manage job types in Settings → Quoting → Margin Floor Settings.
    { key:'serviceTypes',   label:'Work Order — Service Type',  desc:'Service type dropdown on Work Order forms.' },
    { key:'woPriorities',   label:'Work Order — Priority',      desc:'Priority levels for Work Orders.' }
  ];

  var html = '<div style="padding:4px 0 20px">' +
    '<div style="font-size:13px;color:#546e7a;margin-bottom:12px">Manage the options available in dropdowns throughout the app. Changes take effect immediately for all users.</div>' +
    '<div style="font-size:12px;color:#90a4ae;background:#f8fafc;border:1px solid #e0e7ef;border-radius:6px;padding:10px 14px;margin-bottom:20px">💳 <strong>Payment Terms</strong> are managed in the <strong>Quoting</strong> tab — they have their own drag-to-reorder editor there.</div>';

  SECTIONS.forEach(function(s) {
    html += '<div style="background:#fff;border:1px solid #e0e7ef;border-radius:10px;padding:18px 20px;margin-bottom:16px">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px">' +
        '<div style="font-size:14px;font-weight:700;color:#1f3b57">' + s.label + '</div>' +
        '<button onclick="resetList(\'' + s.key + '\')" style="font-size:11px;color:#90a4ae;background:none;border:none;cursor:pointer;padding:0" title="Reset to defaults">Reset defaults</button>' +
      '</div>' +
      '<div style="font-size:12px;color:#90a4ae;margin-bottom:12px">' + s.desc + '</div>' +
      '<div id="list-items-' + s.key + '" style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px"></div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        '<input id="list-new-' + s.key + '" placeholder="Add new option..." ' +
          'style="flex:1;padding:7px 10px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px" ' +
          'onkeydown="if(event.key===\'Enter\'){addListItem(\'' + s.key + '\');}">' +
        '<button onclick="addListItem(\'' + s.key + '\')" ' +
          'style="padding:7px 14px;background:#1565c0;color:#fff;border:none;border-radius:6px;font-size:13px;cursor:pointer;font-weight:600">+ Add</button>' +
      '</div>' +
    '</div>';
  });

  html += '</div>';
  body.innerHTML = html;

  // Render current items for each list
  SECTIONS.forEach(function(s) { renderListItems(s.key); });
}

function renderListItems(key) {
  var container = document.getElementById('list-items-' + key);
  if (!container) return;
  var items = getList(key);
  var lists = (DB.settings && DB.settings.lists) || {};
  var defaultVal = lists[key + '_default'] || '';

  container.innerHTML = items.map(function(item, idx) {
    var isDefault = item === defaultVal;
    return '<div class="dfl-row" draggable="true" data-key="'+key+'" data-idx="'+idx+'" '+
      'ondragstart="dflDragStart(event)" ondragover="dflDragOver(event)" ondrop="dflDrop(event,\''+key+'\')" ondragend="dflDragEnd()" '+
      'style="display:flex;align-items:center;gap:6px;padding:6px 10px;background:'+(isDefault?'#e8f4fd':'#f8fafc')+';border:1px solid '+(isDefault?'#1565c0':'#e0e7ef')+';border-radius:6px;cursor:grab;user-select:none">' +
      '<span style="color:#b0bec5;font-size:14px;cursor:grab" title="Drag to reorder">⠿</span>' +
      '<span style="flex:1;font-size:13px;color:#1f3b57">' + escHtml(item) + '</span>' +
      (isDefault
        ? '<span style="font-size:10px;font-weight:700;color:#1565c0;background:#dbeafe;padding:2px 7px;border-radius:10px">DEFAULT</span>'
        : '<button onclick="setListDefault(\''+key+'\',\''+escHtml(item).replace(/'/g,"\\'")+'\')" title="Set as default" '+
          'style="font-size:11px;color:#90a4ae;background:none;border:1px solid #e0e7ef;border-radius:4px;padding:2px 7px;cursor:pointer">Set default</button>'
      ) +
      '<button onclick="deleteListItem(\''+key+'\','+idx+')" title="Remove" '+
        'style="background:none;border:none;color:#f44336;cursor:pointer;font-size:16px;line-height:1;padding:0 4px">×</button>' +
    '</div>';
  }).join('');
}

// ── Drag-to-reorder ────────────────────────────────────────────────────────
var _dflDragIdx = null;
var _dflDragKey = null;

function dflDragStart(e) {
  _dflDragIdx = parseInt(e.currentTarget.dataset.idx);
  _dflDragKey = e.currentTarget.dataset.key;
  e.currentTarget.style.opacity = '0.4';
}
function dflDragOver(e) {
  e.preventDefault();
  e.currentTarget.style.borderColor = '#1565c0';
}
function dflDrop(e, key) {
  e.preventDefault();
  var targetIdx = parseInt(e.currentTarget.dataset.idx);
  e.currentTarget.style.borderColor = '';
  if (_dflDragKey !== key || _dflDragIdx === null || _dflDragIdx === targetIdx) return;
  var items = getList(key).slice();
  var moved = items.splice(_dflDragIdx, 1)[0];
  items.splice(targetIdx, 0, moved);
  saveList(key, items);
  renderListItems(key);
}
function dflDragEnd() {
  _dflDragIdx = null; _dflDragKey = null;
  document.querySelectorAll('.dfl-row').forEach(function(r){ r.style.opacity=''; r.style.borderColor=''; });
}

// ── Default item ───────────────────────────────────────────────────────────
function setListDefault(key, val) {
  if (!DB.settings) DB.settings = {};
  if (!DB.settings.lists) DB.settings.lists = {};
  // Toggle — clicking current default clears it
  if (DB.settings.lists[key + '_default'] === val) {
    delete DB.settings.lists[key + '_default'];
    showToast('Default cleared', 'info', 2000);
  } else {
    DB.settings.lists[key + '_default'] = val;
    showToast('"' + val + '" set as default', 'success', 2000);
  }
  saveDB();
  _pushSettingsToSupabase();
  renderListItems(key);
}

// Expose getListDefault for other parts of the app
function getListDefault(key) {
  var lists = (DB.settings && DB.settings.lists) || {};
  return lists[key + '_default'] || '';
}

function addListItem(key) {
  var input = document.getElementById('list-new-' + key);
  if (!input) return;
  var val = input.value.trim();
  if (!val) { showToast('Please enter a value', 'error', 2000); return; }
  var current = getList(key);
  if (current.indexOf(val) >= 0) { showToast('That option already exists', 'error', 2000); return; }
  current.push(val);
  saveList(key, current);
  input.value = '';
  renderListItems(key);
  showToast('"' + val + '" added', 'success', 2000);
}

function deleteListItem(key, idx) {
  var current = getList(key).slice();
  var removed = current.splice(idx, 1)[0];
  saveList(key, current);
  renderListItems(key);
  showToast('"' + removed + '" removed', 'info', 2000);
}

function resetList(key) {
  var btn = document.querySelector('[onclick="resetList(\''+key+'\')"]');
  if (!btn) return;
  if (btn.dataset.confirmPending === '1') {
    // Second click — confirmed
    btn.dataset.confirmPending = '';
    btn.textContent = 'Reset defaults';
    btn.style.color = '';
    if (!DB.settings.lists) DB.settings.lists = {};
    delete DB.settings.lists[key];
    delete DB.settings.lists[key + '_default'];
    saveDB();
    _pushSettingsToSupabase();
    renderListItems(key);
    showToast('Reset to defaults', 'success', 2000);
  } else {
    // First click — ask for confirmation inline
    btn.dataset.confirmPending = '1';
    btn.textContent = 'Click again to confirm reset';
    btn.style.color = '#f44336';
    setTimeout(function(){
      btn.dataset.confirmPending = '';
      btn.textContent = 'Reset defaults';
      btn.style.color = '';
    }, 3000);
  }
}

// ---- ROLES TAB ----
function renderMsRolesTab() {
  var el = document.getElementById('ms-roles-content');
  if (!el) return;
  // Move role-permissions-card into this tab and show it
  var card = document.getElementById('role-permissions-card');
  if (card) {
    card.style.display = 'block';
    el.appendChild(card);
    renderPermissionsEditor();
  }
}

// ---- WO SETTINGS TAB ----
function renderMsWOSettings() {
  renderMsWOStatuses();
  renderMsWOTypes();
  renderMsWOExpenses();
  renderMsWORates();
}

function renderMsWOStatuses() {
  var el = document.getElementById('ms-wo-statuses-section');
  if (!el) return;
  if (typeof _ensureWOHandoffSeed === 'function') _ensureWOHandoffSeed();   // r67: seed hand-off flag
  if (typeof _ensureWOAutoOpenSeed === 'function') _ensureWOAutoOpenSeed();   // r397: seed not-started / work-started flags
  if (typeof _ensureWOBuiltInSeed === 'function') _ensureWOBuiltInSeed();     // r443: New + In Progress built in
  if (typeof _ensureWOStatusSeedExtras === 'function') _ensureWOStatusSeedExtras();   // r73: seed Scheduled + On Hold
  var settings = DB.woSettings || {};
  var statuses = settings.statuses && settings.statuses.length ? settings.statuses : WO_STATUSES;

  el.innerHTML =
    '<div class="card">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">'+
      '<div class="card-title" style="margin:0">📋 Work Order Statuses</div>'+
      '<button class="btn btn-primary btn-sm" onclick="addMsWOStatus()">+ Add Status</button>'+
    '</div>'+
    '<p style="font-size:12px;color:#546e7a;margin-bottom:12px">'+
      '⣿ Drag the handle to reorder. '+
      'Open statuses allow time entries and field access. '+
      'Closed statuses lock the WO for billing.'+
    '</p>'+
    // r67 — company setting: hand-off hides a WO from field techs once they mark it a "Hand-off" status.
    '<div style="display:flex;align-items:flex-start;gap:10px;background:#f1f8ff;border:1px solid #d6e8fb;border-radius:8px;padding:10px 12px;margin-bottom:14px">'+
      '<label class="perm-toggle" style="margin-top:1px;flex-shrink:0">'+
        '<input type="checkbox" '+((settings.hideTechDone!==false)?'checked':'')+' onchange="updateWOHideTechDone(this.checked)">'+
        '<span class="perm-slider"></span>'+
      '</label>'+
      '<div style="font-size:12px;color:#37474f;line-height:1.5">'+
        '<strong>Remove handed-off work orders from field techs\' queues</strong><br>'+
        'When on, a work order disappears from a field tech\'s list and clock once they set it to a '+
        '<em>Hand-off</em> status (e.g. Ready for Review). The office moving it back to an active status '+
        'returns it. Mark which status(es) are hand-off points with the <strong>Hand-off</strong> column below.'+
      '</div>'+
    '</div>'+
    '<table id="wo-status-table" style="width:100%;border-collapse:collapse;font-size:13px">'+
    '<thead><tr style="background:#f0f4f8">'+
      '<th style="padding:8px 6px;width:24px"></th>'+
      '<th style="padding:8px 10px;text-align:left;font-size:11px;color:#546e7a;text-transform:uppercase;font-weight:700">Status Name</th>'+
      '<th style="padding:8px 10px;text-align:center;font-size:11px;color:#546e7a;text-transform:uppercase;font-weight:700">Color</th>'+
      '<th style="padding:8px 10px;text-align:center;font-size:11px;color:#546e7a;text-transform:uppercase;font-weight:700">Open</th>'+
      '<th style="padding:8px 10px;text-align:center;font-size:11px;color:#546e7a;text-transform:uppercase;font-weight:700">Tech Mobile</th>'+
      '<th style="padding:8px 10px;text-align:center;font-size:11px;color:#546e7a;text-transform:uppercase;font-weight:700" title="A WO here drops off field techs\' queues (hand-off to office)">Hand-off</th>'+
      '<th style="padding:8px 10px;text-align:center;font-size:11px;color:#546e7a;text-transform:uppercase;font-weight:700" title="Nothing on it yet — the first minute of time logged moves it to the Work-started status">Not started</th>'+
      '<th style="padding:8px 10px;width:32px"></th>'+
    '</tr></thead>'+
    '<tbody id="wo-status-tbody">'+
    statuses.map(function(s,i){
      var isOpen = s.open !== false;
      var _h = (typeof _normHex==='function' ? _normHex(s.color) : null) || '#dddddd';
      var _rgb = (typeof _hexToRgbStr==='function' ? _hexToRgbStr(_h) : '');
      return '<tr data-idx="'+i+'" style="border-bottom:1px solid #f0f4f8">'+
        '<td draggable="true" data-idx="'+i+'" '+
        'ondragstart="wsDragStart(event)" ondragend="wsDragEnd(event)" '+
        'style="padding:8px 6px;text-align:center;cursor:grab;color:#90a4ae;font-size:18px;user-select:none" title="Drag to reorder">⣿</td>'+
        '<td style="padding:8px 10px">'+
          '<div style="display:flex;align-items:center;gap:8px">'+
            '<div id="wsdot-'+i+'" style="width:12px;height:12px;border-radius:50%;background:'+_h+';border:1px solid rgba(0,0,0,.15);flex-shrink:0"></div>'+
            '<input value="'+escHtml(s.id)+'" onchange="updateWOStatusName('+i+',this.value)" style="flex:1;padding:5px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
          '</div>'+
        '</td>'+
        '<td style="padding:8px 10px">'+
          '<div style="display:flex;align-items:center;gap:8px;justify-content:center">'+
            '<input type="color" id="wspick-'+i+'" value="'+_h+'" onchange="updateWOStatusColorFromPicker('+i+',this.value)" title="Pick a color" style="width:34px;height:30px;border:none;border-radius:4px;cursor:pointer;padding:2px;flex-shrink:0">'+
            '<div style="display:flex;flex-direction:column;gap:1px;align-items:flex-start">'+
              '<input type="text" id="wshex-'+i+'" value="'+_h+'" maxlength="7" spellcheck="false" onchange="updateWOStatusColorFromHex('+i+',this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.blur();}" title="Type or paste a hex color, e.g. #2196f3" style="width:82px;padding:4px 6px;border:1px solid #e0e7ef;border-radius:5px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px">'+
              '<span id="wsrgb-'+i+'" style="font-size:10px;color:#90a4ae;font-family:ui-monospace,Menlo,Consolas,monospace;letter-spacing:.2px" title="RGB (reference)">'+_rgb+'</span>'+
            '</div>'+
          '</div>'+
        '</td>'+
        '<td style="padding:8px 10px;text-align:center">'+
          '<label class="perm-toggle" style="margin:0 auto">'+
            '<input type="checkbox" '+(isOpen?'checked':'')+(s.builtIn?' disabled title="Built in — always open"':'')+' onchange="updateWOStatusOpen('+i+',this.checked)">'+
            '<span class="perm-slider"></span>'+
          '</label>'+
        '</td>'+
        '<td style="padding:8px 10px;text-align:center">'+
          '<label class="perm-toggle" style="margin:0 auto">'+
            '<input type="checkbox" '+(s.mobile?'checked':'')+' onchange="updateWOStatusMobile('+i+',this.checked)">'+
            '<span class="perm-slider"></span>'+
          '</label>'+
        '</td>'+
        '<td style="padding:8px 10px;text-align:center">'+
          '<label class="perm-toggle" style="margin:0 auto">'+
            '<input type="checkbox" '+(s.techDone?'checked':'')+' onchange="updateWOStatusTechDone('+i+',this.checked)">'+
            '<span class="perm-slider"></span>'+
          '</label>'+
        '</td>'+
        '<td style="padding:8px 10px;text-align:center">'+
          '<label class="perm-toggle" style="margin:0 auto">'+
            '<input type="checkbox" '+(s.notStarted?'checked':'')+(s.builtIn?' disabled title="Built in"':'')+' onchange="updateWOStatusAutoOpen('+i+',\'notStarted\',this.checked)">'+
            '<span class="perm-slider"></span>'+
          '</label>'+
        '</td>'+
        '<td style="padding:8px 6px;text-align:center">'+
          (s.builtIn ? '<span title="Built in — can be renamed, not deleted" style="font-size:12px;color:#90a4ae">🔒</span>'
                     : '<button onclick="deleteMsWOStatus('+i+')" style="background:none;border:none;color:#c62828;cursor:pointer;font-size:16px;padding:0" title="Delete">×</button>')+
        '</td>'+
      '</tr>';
    }).join('')+
    '</tbody></table></div>';

  _initWOStatusDrag();
}

// ---- DRAG TO REORDER ----
var _wsDragSrcIdx = null;

function _initWOStatusDrag() {
  var tbody = document.getElementById('wo-status-tbody');
  if (!tbody) return;
  tbody.addEventListener('dragover', function(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    var tr = e.target.closest('tr');
    var rows = tbody.querySelectorAll('tr');
    rows.forEach(function(r){ r.style.borderTop = ''; });
    if (tr) tr.style.borderTop = '2px solid #1565c0';
  });
  tbody.addEventListener('drop', function(e) {
    e.preventDefault();
    var tr = e.target.closest('tr');
    if (!tr) return;
    var targetIdx = parseInt(tr.getAttribute('data-idx'));
    if (_wsDragSrcIdx === null || isNaN(targetIdx) || _wsDragSrcIdx === targetIdx) return;
    var statuses = _getMsStatuses();
    var moved = statuses.splice(_wsDragSrcIdx, 1)[0];
    statuses.splice(targetIdx, 0, moved);
    saveDB();
    showToast('Order saved ✓', 'success', 1500);
    renderMsWOStatuses();
  });
  tbody.addEventListener('dragleave', function(e) {
    if (!tbody.contains(e.relatedTarget)) {
      tbody.querySelectorAll('tr').forEach(function(r){ r.style.borderTop = ''; });
    }
  });
}

function wsDragStart(e) {
  _wsDragSrcIdx = parseInt(e.currentTarget.getAttribute('data-idx'));
  // Dim the whole row
  var row = e.currentTarget.closest('tr') || e.currentTarget.parentElement;
  if (row) row.style.opacity = '0.4';
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', _wsDragSrcIdx);
}



function wsDragEnd(e) {
  var row = e.currentTarget.closest('tr') || e.currentTarget.parentElement;
  if (row) row.style.opacity = '';
  var rows = document.querySelectorAll('#wo-status-tbody tr');
  rows.forEach(function(r){ r.style.borderTop = ''; r.style.opacity = ''; });
  _wsDragSrcIdx = null;
}

function _getMsStatuses() {
  if (!DB.woSettings) DB.woSettings = {};
  if (!DB.woSettings.statuses || !DB.woSettings.statuses.length) {
    DB.woSettings.statuses = WO_STATUSES.map(function(s){ return Object.assign({},s); });
  }
  return DB.woSettings.statuses;
}

// r443 (Joe 2026-12-08, choice A): renaming a status also moves the work orders on the old name to the new name
// (database function wo_rename_status — owners/managers; one audit line; no per-WO alerts). Before r443 a rename only
// changed this list and stranded every work order still on the old name.
async function updateWOStatusName(idx, val) {
  var s = _getMsStatuses(); if (!s[idx]) return;
  var oldId = String(s[idx].id||''), newId = String(val||'').trim();
  var back = function(){ try { renderMsWOStatuses(); } catch(e){} };
  if (!newId) { showToast('A status needs a name','warning'); return back(); }
  if (newId === oldId) return;
  if (s.some(function(x, j){ return j !== idx && x && String(x.id).trim().toLowerCase() === newId.toLowerCase(); })) { showToast('There is already a status called "'+newId+'"','warning'); return back(); }
  var local = (DB.workOrders||[]).filter(function(w){ return String(w.status||'').trim().toLowerCase() === oldId.trim().toLowerCase(); }).length;
  if (!(await showConfirm('Rename "'+oldId+'" to "'+newId+'"?\n\nEvery work order on "'+oldId+'" moves to "'+newId+'" too'+(local?' ('+local+' on this device)':'')+'. Nothing else about them changes.', { title:'Rename status', okLabel:'Rename' }))) return back();
  if (typeof _sb === 'undefined' || !_sb) { showToast('Renaming needs a connection — try again when online','error'); return back(); }
  var r; try { r = await _sb.rpc('wo_rename_status', { p_old: oldId, p_new: newId }); } catch(e){ r = { error: e }; }
  if (r.error) { showToast('Not renamed — '+((r.error&&r.error.message)||'the cloud refused'),'error'); return back(); }
  s[idx].id = newId;
  // carry this device's copies along, and mark the untouched ones as already saved (the cloud has the new name)
  (DB.workOrders||[]).forEach(function(w){
    if (String(w.status||'').trim().toLowerCase() !== oldId.trim().toLowerCase()) return;
    var wasSaved = w._synced === true && (typeof _officeDirty==='function') ? !_officeDirty('work_orders', w) : false;
    w.status = newId;
    if (wasSaved && typeof _markConfirmed==='function') { try { _markConfirmed('work_orders', w); } catch(e){} }
  });
  saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase();
  showToast('Renamed — '+(r.data||0)+' work order(s) moved to "'+newId+'"','success');
  back();
}
// ── WO status color helpers (r225) ────────────────────────────────────────
// Color is stored as a 6-digit hex string (e.g. "#2196f3"). Each Settings row shows a native
// picker + an EDITABLE hex field + a read-only RGB triplet, all kept in sync. Hex is the portable
// value Joe copies to replicate a status color elsewhere; RGB is shown beside it for reference.
function _normHex(v){
  if (v == null) return null;
  var h = String(v).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split('').map(function(c){ return c+c; }).join('');   // #abc -> #aabbcc
  if (/^[0-9a-fA-F]{6}$/.test(h)) return '#' + h.toLowerCase();
  return null;                                                                                 // invalid
}
function _hexToRgbStr(hex){
  var h = _normHex(hex); if (!h) return '';
  var n = parseInt(h.slice(1), 16);
  return ((n>>16)&255) + ', ' + ((n>>8)&255) + ', ' + (n&255);
}
// Single persist + in-place DOM sync (no full re-render, so an in-focus field keeps its caret).
function _applyWOStatusColor(idx, hex){
  var s = _getMsStatuses(); if (!s[idx]) return;
  s[idx].color = hex;
  saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase();
  var pick = document.getElementById('wspick-'+idx); if (pick && pick.value.toLowerCase() !== hex) pick.value = hex;
  var hx   = document.getElementById('wshex-'+idx);  if (hx && document.activeElement !== hx) hx.value = hex;
  var rg   = document.getElementById('wsrgb-'+idx);  if (rg) rg.textContent = _hexToRgbStr(hex);
  var dot  = document.getElementById('wsdot-'+idx);  if (dot) dot.style.background = hex;
}
function updateWOStatusColorFromPicker(idx, val){
  var hex = _normHex(val) || '#dddddd';
  _applyWOStatusColor(idx, hex);
  var hx = document.getElementById('wshex-'+idx); if (hx) hx.value = hex;   // mirror into the hex field
}
function updateWOStatusColorFromHex(idx, val){
  var hex = _normHex(val);
  var hx = document.getElementById('wshex-'+idx);
  if (!hex) {                                 // invalid entry → revert to the stored value, flash the border red
    var s = _getMsStatuses();
    var cur = (s[idx] && _normHex(s[idx].color)) || '#dddddd';
    if (hx) {
      hx.value = cur;
      hx.style.borderColor = '#c62828';
      setTimeout(function(){ try { hx.style.borderColor = '#e0e7ef'; } catch(e){} }, 900);
    }
    if (typeof showToast === 'function') showToast('Not a valid hex color', 'error', 1800);
    return;
  }
  if (hx) hx.value = hex;                      // normalize what they typed (adds #, lowercases, expands #abc)
  _applyWOStatusColor(idx, hex);
}
// Back-compat shim: any older caller (or an in-flight render) that still calls updateWOStatusColor.
function updateWOStatusColor(idx, val){ _applyWOStatusColor(idx, _normHex(val) || '#dddddd'); }
function updateWOStatusOpen(idx, val) {
  var s = _getMsStatuses(); if (!s[idx]) return;
  s[idx].open = val; saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase();
}
function updateWOStatusMobile(idx, val) {
  var s = _getMsStatuses(); if (!s[idx]) return;
  s[idx].mobile = val; saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase();
}
// r67 — mark a status as a field hand-off point (a WO here leaves field techs' queues when the company
// setting is on). Also stamp _handoffSeeded so the one-time name-based seed never overrides a manual choice.
function updateWOStatusTechDone(idx, val) {
  var s = _getMsStatuses(); if (!s[idx]) return;
  s[idx].techDone = !!val;
  if (!DB.woSettings) DB.woSettings = {};
  DB.woSettings._handoffSeeded = true;
  saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase();
  if (typeof renderWorkOrders === 'function') { try { renderWorkOrders(); } catch(e){} }
}
// r397 — "Not started" (nothing on it yet) / "Work started" (where the first logged minute moves it). One Work-started
// status: ticking one clears the others. The database rule reads these flags (fn_wo_auto_open). Stamps _autoOpenSeeded.
function updateWOStatusAutoOpen(idx, flag, val) {
  var s = _getMsStatuses(); if (!s[idx] || (flag !== 'notStarted' && flag !== 'workStarted')) return;
  if (s[idx].builtIn) { try { renderMsWOStatuses(); } catch(e){} return; }   // r443: built-in rows keep their flags
  if (flag === 'workStarted' && val) s.forEach(function(x, j){ if (j !== idx && x) x.workStarted = false; });
  s[idx][flag] = !!val;
  if (!DB.woSettings) DB.woSettings = {};
  DB.woSettings._autoOpenSeeded = true;
  saveDB(); if (typeof _pushSettingsToSupabase === 'function') _pushSettingsToSupabase();
  if (flag === 'workStarted' && typeof renderMsWOStatuses === 'function') { try { renderMsWOStatuses(); } catch(e){} }
}
// r67 — company master toggle: hide handed-off WOs from field techs (default on).
function updateWOHideTechDone(val) {
  if (!DB.woSettings) DB.woSettings = {};
  DB.woSettings.hideTechDone = !!val;
  saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase();
  if (typeof renderWorkOrders === 'function') { try { renderWorkOrders(); } catch(e){} }
}
async function addMsWOStatus() {
  var name = (await showPrompt('New status', 'New status name:', {})); if (!name||!name.trim()) return;   // r370: in-app dialog
  var s = _getMsStatuses();
  s.push({ id:name.trim(), color:'#ddd8d8', open:true, mobile:false });
  saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase(); renderMsWOStatuses();
}
async function deleteMsWOStatus(idx) {
  var s = _getMsStatuses();
  if (s[idx] && s[idx].builtIn) { showToast('"'+s[idx].id+'" is built in — it can be renamed, not deleted','warning'); return; }   // r443
  if (!(await showConfirm('Delete status "'+s[idx].id+'"?', { title:'Delete', okLabel:'Delete', danger:true }))) return;   // r370: in-app dialog
  s.splice(idx,1); saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase(); renderMsWOStatuses();
}

function renderMsWOTypes() {
  var el = document.getElementById('ms-wo-types-section');
  if (!el) return;
  var settings  = DB.woSettings || {};
  var types     = settings.serviceTypes || WO_SERVICE_TYPES || [];
  el.innerHTML =
    '<div class="card">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">'+
      '<div class="card-title" style="margin:0">🔧 Service Types</div>'+
      '<button class="btn btn-primary btn-sm" onclick="addMsWOType()">+ Add Type</button>'+
    '</div>'+
    '<div style="display:flex;flex-wrap:wrap;gap:8px">'+
      types.map(function(t,i){
        return '<div style="display:flex;align-items:center;gap:4px;background:#f0f4f8;border-radius:20px;padding:4px 10px">'+
          '<span style="font-size:12px;font-weight:600">'+escHtml(t)+'</span>'+
          '<button onclick="deleteMsWOType('+i+')" style="background:none;border:none;color:#c62828;cursor:pointer;font-size:14px;padding:0;line-height:1">×</button>'+
        '</div>';
      }).join('')+
    '</div></div>';
}
async function addMsWOType() {
  var v = (await showPrompt('New service type', 'New service type:', {})); if(!v||!v.trim()) return;   // r370: in-app dialog
  if (!DB.woSettings) DB.woSettings={};
  if (!DB.woSettings.serviceTypes) DB.woSettings.serviceTypes = (WO_SERVICE_TYPES||[]).slice();
  DB.woSettings.serviceTypes.push(v.trim()); saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase(); renderMsWOTypes();
}
function deleteMsWOType(idx) {
  if (!DB.woSettings||!DB.woSettings.serviceTypes) return;
  DB.woSettings.serviceTypes.splice(idx,1); saveDB(); if(typeof _pushSettingsToSupabase==='function')_pushSettingsToSupabase(); renderMsWOTypes();
}

// Canonical expense-category list. The expense-entry form (addWOExpense) and the Expenses
// Review page both read DB.woSettings.expenseCats — so THIS is the key we edit. (An older
// build wrote `expenseCategories`, which nothing read; we migrate those in on first render
// so nothing added there is lost.) Add / remove / reorder; order here = order in the dropdown.
function _msExpCats() {
  if (!DB.woSettings) DB.woSettings = {};
  if (!Array.isArray(DB.woSettings.expenseCats) || !DB.woSettings.expenseCats.length) {
    var seed = (Array.isArray(DB.woSettings.expenseCategories) && DB.woSettings.expenseCategories.length)
      ? DB.woSettings.expenseCategories
      : ((typeof WO_EXPENSE_CATS!=='undefined') ? WO_EXPENSE_CATS : []);
    DB.woSettings.expenseCats = seed.slice();
  }
  return DB.woSettings.expenseCats;
}
function _msExpCatsSave() {
  saveDB();
  if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  renderMsWOExpenses();
}
function renderMsWOExpenses() {
  var el = document.getElementById('ms-wo-expenses-section');
  if (!el) return;
  var cats = _msExpCats();
  el.innerHTML =
    '<div class="card">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">'+
      '<div class="card-title" style="margin:0">💸 Expense Categories</div>'+
    '</div>'+
    '<div style="font-size:12px;color:#90a4ae;margin-bottom:12px">These are the choices techs pick from when logging an expense. Order here is the order they appear.</div>'+
    '<div style="display:flex;flex-direction:column;gap:4px;max-width:440px">'+
      (cats.length ? cats.map(function(c,i){
        return '<div style="display:flex;align-items:center;gap:8px;background:#fff3e0;border:1px solid #ffe0b2;border-radius:8px;padding:6px 10px">'+
          '<span style="flex:1;font-size:13px;font-weight:600">'+escHtml(c)+'</span>'+
          '<button title="Move up" '+(i===0?'disabled':'')+' onclick="moveMsWOExpCat('+i+',-1)" style="background:none;border:none;cursor:'+(i===0?'default':'pointer')+';color:'+(i===0?'#e0e0e0':'#607d8b')+';font-size:14px;padding:0 2px">▲</button>'+
          '<button title="Move down" '+(i===cats.length-1?'disabled':'')+' onclick="moveMsWOExpCat('+i+',1)" style="background:none;border:none;cursor:'+(i===cats.length-1?'default':'pointer')+';color:'+(i===cats.length-1?'#e0e0e0':'#607d8b')+';font-size:14px;padding:0 2px">▼</button>'+
          '<button title="Remove" onclick="deleteMsWOExpCat('+i+')" style="background:none;border:none;color:#c62828;cursor:pointer;font-size:16px;padding:0 2px;line-height:1">×</button>'+
        '</div>';
      }).join('') : '<div style="font-size:12px;color:#b0bec5">No categories yet — add one below.</div>')+
    '</div>'+
    '<div style="display:flex;gap:8px;margin-top:12px;max-width:440px">'+
      '<input id="ms-new-exp-cat" type="text" placeholder="New category name" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addMsWOExpCat();}" style="flex:1;padding:7px 9px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px">'+
      '<button class="btn btn-primary btn-sm" onclick="addMsWOExpCat()">+ Add</button>'+
    '</div></div>';
}
function addMsWOExpCat() {
  var inp = document.getElementById('ms-new-exp-cat');
  var v = inp ? (inp.value||'') : '';
  if (!v.trim()) { if(inp) inp.focus(); return; }
  var cats = _msExpCats();
  if (cats.map(function(x){return x.toLowerCase();}).indexOf(v.trim().toLowerCase())>=0){
    if (typeof showToast==='function') showToast('That category already exists','info');
    if (inp) inp.value='';
    return;
  }
  cats.push(v.trim());
  _msExpCatsSave();
}
function moveMsWOExpCat(idx, dir) {
  var cats = _msExpCats();
  var j = idx + dir;
  if (j < 0 || j >= cats.length) return;
  var tmp = cats[idx]; cats[idx] = cats[j]; cats[j] = tmp;
  _msExpCatsSave();
}
function deleteMsWOExpCat(idx) {
  var cats = _msExpCats();
  if (idx<0 || idx>=cats.length) return;
  cats.splice(idx,1);
  _msExpCatsSave();
}

function renderMsWORates() {
  var el = document.getElementById('ms-wo-rates-section');
  if (!el) return;
  var s = DB.woSettings || {};
  el.innerHTML =
    '<div class="card">'+
    '<div class="card-title">⚙️ Default Rates</div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">'+
      '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">Default Labor Rate ($/hr)</label>'+
        '<input id="ms-default-labor" type="number" value="'+(s.defaultLaborRate||125)+'" style="width:100%;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;box-sizing:border-box" onchange="saveMsWORate(\'defaultLaborRate\',this.value)"></div>'+
      '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">Default OT Rate ($/hr)</label>'+
        '<input id="ms-default-ot" type="number" value="'+(s.defaultOTRate||187.50)+'" style="width:100%;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;box-sizing:border-box" onchange="saveMsWORate(\'defaultOTRate\',this.value)"></div>'+
      '<div><label style="font-size:12px;font-weight:700;color:#546e7a;display:block;margin-bottom:4px">Default Tax Rate (%)</label>'+
        '<input id="ms-default-tax" type="number" value="'+(s.defaultTaxRate||0)+'" style="width:100%;padding:8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;box-sizing:border-box" onchange="saveMsWORate(\'defaultTaxRate\',this.value)"></div>'+
    '</div></div>';
}
function saveMsWORate(key, val) {
  if (!DB.woSettings) DB.woSettings = {};
  DB.woSettings[key] = parseFloat(val)||0;
  saveDB();
  showToast('Rate saved ✓','success',2000);
}

// ============================================================
// PAYMENT TERMS — Master Settings
// ============================================================

var PAYMENT_TERMS_DEFAULT = [
  'Due on Receipt',
  'Net 15',
  'Net 30',
  'Net 45',
  'Net 60',
  '50% Down, Balance on Completion',
  '25% Down, Balance on Completion'
];

function getPaymentTermsList() {
  var saved = DB.settings && DB.settings.paymentTerms;
  return (saved && saved.length) ? saved : PAYMENT_TERMS_DEFAULT.slice();
}

// r401: typing edits a WORKING COPY (_ptDraft); Save Settings stores it, Discard drops it (it used to write straight into
// DB.settings.paymentTerms, so Discard could not undo it). Add / remove / reorder still store right away, as before.
var _ptDraft = null;
function _ptWork(){ if (!_ptDraft) _ptDraft = getPaymentTermsList().slice(); return _ptDraft; }
function ptDiscardDraft(){ _ptDraft = null; renderMsPaymentTerms(); }
function _ptCommit(terms){ if (!DB.settings) DB.settings = {}; DB.settings.paymentTerms = terms; _ptDraft = null; }
function renderMsPaymentTerms() {
  var el = document.getElementById('ms-payment-terms-section');
  if (!el) return;
  var terms = _ptDraft || getPaymentTermsList();

  el.innerHTML =
    '<div class="card">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">'+
      '<div class="card-title" style="margin:0">💳 Payment Terms</div>'+
      '<button class="btn btn-primary btn-sm" onclick="addPaymentTerm()">+ Add Term</button>'+
    '</div>'+
    '<p style="font-size:12px;color:#546e7a;margin-bottom:12px">Drag ⣿ to reorder. First item is the default for new customers and quotes.</p>'+
    '<table style="width:100%;border-collapse:collapse;font-size:13px">'+
    '<tbody id="pt-tbody">'+
    terms.map(function(t, i) {
      return '<tr data-pt-idx="'+i+'" style="border-bottom:1px solid #f0f4f8">'+
        '<td style="padding:6px 6px;cursor:grab;color:#90a4ae;font-size:18px;user-select:none;width:24px" '+
        'draggable="true" data-pt-idx="'+i+'" '+
        'ondragstart="ptDragStart(event)" ondragend="ptDragEnd(event)">⣿</td>'+
        '<td style="padding:6px 8px">'+
          '<input value="'+escHtml(t)+'" onchange="updatePaymentTerm('+i+',this.value)" '+
          'style="width:100%;padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px;box-sizing:border-box">'+
        '</td>'+
        '<td style="padding:6px 8px;width:32px;text-align:center">'+
          (i===0?'<span style="font-size:10px;color:#2e7d32;font-weight:700">DEFAULT</span>':
          '<button onclick="deletePaymentTerm('+i+')" style="background:none;border:none;color:#c62828;cursor:pointer;font-size:16px;padding:0">×</button>')+
        '</td>'+
      '</tr>';
    }).join('')+
    '</tbody></table>'+
    '<div style="margin-top:12px">'+
      '<span style="font-size:12px;color:#78909c">Saved with <b>💾 Save Settings</b> (top or bottom of the page).</span>'+   // r401
    '</div>'+
    '</div>';

  _initPtDrag();
}

var _ptDragSrcIdx = null;
function _initPtDrag() {
  var tbody = document.getElementById('pt-tbody');
  if (!tbody) return;
  tbody.addEventListener('dragover', function(e){
    e.preventDefault();
    var tr = e.target.closest('tr');
    tbody.querySelectorAll('tr').forEach(function(r){ r.style.borderTop=''; });
    if (tr) tr.style.borderTop = '2px solid #1565c0';
  });
  tbody.addEventListener('drop', function(e){
    e.preventDefault();
    var tr = e.target.closest('tr');
    if (!tr) return;
    var targetIdx = parseInt(tr.getAttribute('data-pt-idx'));
    if (_ptDragSrcIdx===null || isNaN(targetIdx) || _ptDragSrcIdx===targetIdx) return;
    var terms = _ptWork();
    var moved = terms.splice(_ptDragSrcIdx,1)[0];
    terms.splice(targetIdx,0,moved);
    _ptCommit(terms);
    saveDB(); renderMsPaymentTerms();
    showToast('Order saved ✓','success',1500);
  });
  tbody.addEventListener('dragleave', function(e){
    if (!tbody.contains(e.relatedTarget))
      tbody.querySelectorAll('tr').forEach(function(r){ r.style.borderTop=''; });
  });
}
function ptDragStart(e) {
  _ptDragSrcIdx = parseInt(e.currentTarget.getAttribute('data-pt-idx'));
  var row = e.currentTarget.closest('tr'); if(row) row.style.opacity='0.4';
  e.dataTransfer.effectAllowed='move';
}
function ptDragEnd(e) {
  var row = e.currentTarget.closest('tr'); if(row) row.style.opacity='';
  document.querySelectorAll('#pt-tbody tr').forEach(function(r){ r.style.borderTop=''; r.style.opacity=''; });
  _ptDragSrcIdx=null;
}
function updatePaymentTerm(idx, val) {
  var terms = _ptWork();   // r401: the working copy, never DB.settings — Save Settings stores it
  if (terms[idx]!==undefined) terms[idx]=val;
}
function addPaymentTerm() {
  var terms = _ptWork();
  terms.push('New Term');
  _ptCommit(terms);
  saveDB(); renderMsPaymentTerms();
  var rows = document.querySelectorAll('#pt-tbody tr');
  if (rows.length) { var inp=rows[rows.length-1].querySelector('input'); if(inp){inp.focus();inp.select();} }
}
async function deletePaymentTerm(idx) {
  var terms = _ptWork();
  if (!(await showConfirm('Remove "'+terms[idx]+'"?', { title:'Remove', okLabel:'Remove', danger:true }))) return;   // r370: in-app dialog
  terms.splice(idx,1);
  _ptCommit(terms);
  saveDB(); renderMsPaymentTerms();
}
function savePaymentTerms() {
  var terms = _ptWork();   // r401: the working copy (typing) + the boxes on screen
  var rows = document.querySelectorAll('#pt-tbody tr[data-pt-idx]');
  rows.forEach(function(row){
    var idx = parseInt(row.getAttribute('data-pt-idx'));
    var inp = row.querySelector('input');
    if (inp && terms[idx]!==undefined) terms[idx]=inp.value.trim()||terms[idx];
  });
  _ptCommit(terms);
  saveDB();
  // Refresh all payment terms dropdowns
  refreshAllPaymentTermsDropdowns();
  showToast('Payment terms saved ✓','success',2000);
}

function refreshAllPaymentTermsDropdowns() {
  var terms = getPaymentTermsList();
  var opts = '<option value="">— Select —</option>' +
    terms.map(function(t){ return '<option value="'+escHtml(t)+'">'+escHtml(t)+'</option>'; }).join('');
  ['qq-pt','m-cterms'].forEach(function(id){
    var el = document.getElementById(id);
    if (!el) return;
    var cur = el.value;
    el.innerHTML = opts;
    if (cur) el.value = cur;
  });
}
