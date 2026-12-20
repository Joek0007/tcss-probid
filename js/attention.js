// ============================================================================
// r499 — "Needs your attention": ONE list at the top of the dashboard for everything waiting on the signed-in
// person (Joe 2026-12-16). Each source decides who sees it (the central permission matrix) and what its lines are;
// every line opens the item. A new approval type = one more attnRegister({...}) — nothing else changes.
// The card lives in #dash-waiting-on-me (r469); qaRenderWaitingOnMe() now draws this whole list.
// ============================================================================
(function(){
  var SOURCES = [];
  function _esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function _can(k){ return (typeof hasPermission !== 'function') || hasPermission(k); }
  function _day(iso){
    if (!iso) return '';
    var p = String(iso).slice(0,10).split('-'); if (p.length < 3) return String(iso);
    return new Date(+p[0], +p[1]-1, +p[2]).toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
  }
  function _goTs(tab){ try{ goPage('timesheet'); }catch(e){} setTimeout(function(){ try{ switchTsTab(tab); }catch(e){} }, 300); }

  // src = { key, title, tone, visible(), items() → [{ title, sub, right, btn, open() }] }
  function attnRegister(src){ SOURCES = SOURCES.filter(function(s){ return s.key !== src.key; }); SOURCES.push(src); }

  // ---- 1. Quotes (internal approval) — the r469 card's three groups ----
  attnRegister({ key:'quotes', title:'Quotes', visible:function(){ return typeof qaWaitingItems === 'function'; },
    items:function(){
      var it = qaWaitingItems(), out = [];
      var fmt = function(q){ try{ return (typeof qaTotal==='function' && typeof qaFmt==='function') ? qaFmt(qaTotal(q)) : ''; }catch(e){ return ''; } };
      var add = function(list, tone, btn){ list.forEach(function(x){
        var q = x.q || {}, ia = q.ia || {};
        out.push({ title:(q.num||'')+' · '+(q.cn||''), right:fmt(q), btn:btn, tone:tone,
          sub: tone==='approve' ? 'Waiting for your approval — asked by '+(ia.requestedName||'the rep')+(x.backup?' (you are the backup)':'')+(ia.note?' — “'+ia.note+'”':'')
             : tone==='returned' ? 'Sent back to you by '+(ia.decidedName||'the approver')+(ia.note?' — “'+ia.note+'”':'')
             : 'Approved by '+(ia.decidedName||'the approver')+' — ready to send',
          open:function(){ if (typeof qaOpenFromNotif==='function') qaOpenFromNotif(q.id); } });
      }); };
      add(it.approve||[], 'approve', 'Review'); add(it.returned||[], 'returned', 'Fix'); add(it.ready||[], 'ready', 'Open');
      return out;
    } });

  // ---- 2. Time off waiting for approval ----
  attnRegister({ key:'timeoff', title:'Time off to approve', visible:function(){ return _can('leave.approve'); },
    items:function(){
      var all = (typeof DB !== 'undefined' && DB.timeOffRequests) || [];
      var lab = { vacation:'Vacation', pto:'PTO', unpaid:'Unpaid' };
      return all.filter(function(r){ return r && !r.deleted && r.status === 'pending'; })
        .sort(function(a,b){ return String(a.startDate).localeCompare(String(b.startDate)); })
        .map(function(r){
          var dup = (typeof _torOverlaps === 'function') ? _torOverlaps(r, ['approved','pending']) : [];
          var past = (r.endDate||r.startDate||'') < ((typeof getTodayISO==='function') ? getTodayISO() : '');
          return { title:r.techName||'', btn:'Review',
            sub:(lab[r.type]||r.type||'Time off')+' · '+_day(r.startDate)+(r.endDate && r.endDate!==r.startDate ? ' – '+_day(r.endDate) : '')+(r.hours ? ' · '+r.hours+' h' : '')+
                (past ? ' · ⚠ these dates have passed' : '')+(dup.length ? ' · ⚠ overlaps another request for the same days' : ''),
            open:function(){ _goTs('time-off'); } };
        });
    } });

  // ---- 3. Clock exceptions (Timesheets → ⚠ Exceptions) ----
  attnRegister({ key:'clockexc', title:'Clock exceptions', visible:function(){ return typeof clockExceptionsList === 'function' && (_can('time.correct') || _can('time.viewall')); },
    items:function(){
      var list = []; try{ list = clockExceptionsList() || []; }catch(e){ return []; }
      try{ if (typeof geoFetchFlags==='function') geoFetchFlags(); }catch(e){}   // r547: the location flags are downloaded here too (they were only fetched by Timesheets/Payroll, so the dashboard never counted them); throttled to once a minute, redraws this list when they arrive
      var out = [], n = { missing:0, running:0, autostop:0, forgot:0, geo:0, geohotel:0 }, names = { missing:{}, running:{}, autostop:{}, forgot:{}, geo:{}, geohotel:{} };   // GPS step 4: + new hotel points   // r538: forgotten clock-outs were dropped · GPS step 3: geo
      list.forEach(function(x){
        if (x.kind === 'request') {
          var r = x.req || {};
          out.push({ title:x.name||'', btn:'Review', sub:(r.kind==='geo' ? 'Wants to clock away from the job site' : 'Forgot-to-clock request')+' · '+_day(x.date)+(r.reason ? ' — “'+r.reason+'”' : ''), open:function(){ _goTs('flags'); } });
        } else if (x.kind === 'geo' && x.ev && x.ev.geo_new_base) { n.geohotel++; names.geohotel[x.name||''] = 1; }   // GPS step 4
        else if (n[x.kind] !== undefined) { n[x.kind]++; names[x.kind][x.name||''] = 1; }
      });
      var grp = function(k, label){ if (!n[k]) return; var who = Object.keys(names[k]).filter(Boolean);
        out.push({ title:n[k]+' '+label, btn:'Open', sub:who.slice(0,4).join(', ')+(who.length>4 ? ' +'+(who.length-4)+' more' : ''), open:function(){ _goTs('flags'); } }); };
      grp('missing', n.missing===1 ? 'day with no clock-in (last 7 days)' : 'days with no clock-in (last 7 days)');
      grp('running', n.running===1 ? 'clock still running' : 'clocks still running');
      grp('autostop', n.autostop===1 ? 'clock auto-stopped' : 'clocks auto-stopped');
      grp('forgot', n.forgot===1 ? 'forgotten clock-out to check' : 'forgotten clock-outs to check');
      grp('geo', n.geo===1 ? 'location flag to check' : 'location flags to check');   // r547: covers away from the job / office / hotel, weak and no location   // GPS step 3
      grp('geohotel', n.geohotel===1 ? 'new hotel point to check' : 'new hotel points to check');   // GPS step 4 (Joe 12/18)
      // r538: open lunch flags hold payroll — they belong on this list too (Story 5)
      if (_can('time.approveflag')){
        var lf = ((typeof DB!=='undefined' && DB.lunchFlags)||[]).filter(function(f){ return f && f.status==='pending_review'; });
        if (lf.length){ var lw={}; lf.forEach(function(f){ lw[f.techName||'']=1; }); var lwn=Object.keys(lw).filter(Boolean);
          out.push({ title:lf.length+' lunch flag'+(lf.length===1?'':'s')+' to resolve', btn:'Open', sub:lwn.slice(0,4).join(', ')+(lwn.length>4?' +'+(lwn.length-4)+' more':''), open:function(){ _goTs('flags'); } }); }
      }
      return out;
    } });

  // ---- 4. Not clocked in yet today (server rule fn_clock_not_in, after the reminder time) ----
  var _notIn = null, _notInAt = 0, _notInBusy = false;
  function _fetchNotIn(){
    if (_notInBusy || Date.now() - _notInAt < 60000 || typeof _sb === 'undefined' || !_sb) return;
    _notInBusy = true; _notInAt = Date.now();
    _sb.rpc('app_attention_not_in').then(function(res){
      _notInBusy = false;
      if (res && !res.error && Array.isArray(res.data)) { _notIn = res.data; attnRender(true); }
    }, function(){ _notInBusy = false; });
  }
  attnRegister({ key:'notin', title:'Not clocked in yet today', visible:function(){ return _can('time.viewall'); },
    items:function(){
      _fetchNotIn();
      return (_notIn || []).map(function(p){
        return { title:p.full_name||'', btn:'Timesheets', sub:'No punch received yet today — a phone that was offline may still send one', open:function(){ _goTs('all-timesheets'); } };
      });
    } });

  // ---- 5. r608 (Joe 12/20): lead follow-ups — MY open leads whose next step is due today or overdue ----
  var _ldDue = null, _ldDueAt = 0, _ldDueBusy = false;
  function _fetchLeadDue(){
    if (_ldDueBusy || Date.now() - _ldDueAt < 60000 || typeof _sb === 'undefined' || !_sb || typeof _currentUser === 'undefined' || !_currentUser) return;
    _ldDueBusy = true; _ldDueAt = Date.now();
    var today = (typeof getTodayISO === 'function') ? getTodayISO() : new Date().toISOString().slice(0,10);
    _sb.from('leads').select('id,title,company_name,contact_name,contact_phone,next_action_date,next_action_time,next_action_note')
      .eq('assigned_to', _currentUser.id).eq('status', 'open').is('deleted_at', null).lte('next_action_date', today)
      .order('next_action_date', { ascending: true }).limit(50)
      .then(function(res){ _ldDueBusy = false; if (res && !res.error && Array.isArray(res.data)) { _ldDue = res.data; attnRender(true); } }, function(){ _ldDueBusy = false; });
  }
  if (typeof window !== 'undefined') window.attnLeadsChanged = function(){ _ldDueAt = 0; };   // a lead save makes the next dashboard draw re-read
  attnRegister({ key:'leaddue', title:'Lead follow-ups due', visible:function(){ return _can('page.leads'); },
    items:function(){
      _fetchLeadDue();
      var today = (typeof getTodayISO === 'function') ? getTodayISO() : new Date().toISOString().slice(0,10);
      return (_ldDue || []).map(function(l){
        var late = l.next_action_date < today;
        var t = ''; if (l.next_action_time) { var p = String(l.next_action_time).split(':'), h = +p[0]; t = ' ' + ((h % 12) || 12) + ':' + (p[1] || '00') + (h < 12 ? ' AM' : ' PM'); }
        return { title:l.title || l.company_name || 'Lead', tone: late ? 'returned' : '', btn:'Open',
          sub:(late ? 'OVERDUE — was due ' + _day(l.next_action_date) : 'Due today' + t) + (l.next_action_note ? ' — ' + l.next_action_note : '') +
              ((l.contact_name || l.contact_phone) ? ' · ' + [l.contact_name, l.contact_phone].filter(Boolean).join(' ') : ''),
          open:function(){ try{ goPage('leads'); }catch(e){} setTimeout(function(){ if (typeof ldOpenFromNotif === 'function') ldOpenFromNotif(l.id); }, 400); } };
      });
    } });

  function attnItems(){
    var groups = [];
    SOURCES.forEach(function(s){
      try{ if (!s.visible()) return; var it = s.items() || []; if (it.length) groups.push({ src:s, items:it }); }catch(e){ console.warn('[attention]', s.key, e && e.message); }
    });
    return groups;
  }

  function attnRender(noFetch){
    try{ if (typeof _torRenderBadge === 'function') _torRenderBadge(); }catch(e){}
    // r502 (Joe 12/16: a request denied in the database still showed Pending — the badge said 2, the open list 3): an open
    // Time Off or Exceptions tab redraws with each download, unless a window is open on top of it.
    try{
      var _busy = !!document.querySelector('.modal-overlay.open, #forgot-out-modal');
      var _to = document.getElementById('ts-time-off');
      if (!_busy && _to && _to.classList.contains('active') && typeof renderTimeOffTab === 'function') renderTimeOffTab();
      var _ex = document.getElementById('ts-flags');
      if (!_busy && _ex && _ex.classList.contains('active') && typeof renderClockExceptions === 'function') renderClockExceptions(true);
    }catch(e){}
    var el = document.getElementById('dash-waiting-on-me'); if (!el) return;
    var groups = attnItems(), total = groups.reduce(function(n,g){ return n + g.items.length; }, 0);
    if (!total) { el.style.display = 'none'; el.innerHTML = ''; return; }
    var tone = { approve:'#f57f17', returned:'#c62828', ready:'#2e7d32' };
    var h = '<div class="dash-card" id="attn-card" style="border:1px solid #ffcc80;background:#fffaf2"><div class="dash-card-head"><div class="dash-card-title">⚡ Needs your attention ' +
      '<span style="display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:#e65100;color:#fff;font-size:11px;margin-left:4px;vertical-align:middle">' + total + '</span></div></div>';
    var idx = 0, handlers = [];
    groups.forEach(function(g, gi){
      h += '<div style="font-size:12px;font-weight:700;color:#37474f;margin:' + (gi ? '12px' : '2px') + ' 0 2px">' + _esc(g.src.title) + ' (' + g.items.length + ')</div>';
      g.items.forEach(function(x){
        handlers.push(x.open);
        h += '<div data-attn-row="' + g.src.key + '" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:8px 0;border-bottom:1px solid #f1e4d0">' +
          '<div style="min-width:0;flex:1 1 200px"><b style="color:' + (tone[x.tone] || '#1565c0') + '">' + _esc(x.title) + '</b>' +
          '<div style="font-size:11.5px;color:#546e7a">' + _esc(x.sub || '') + '</div></div>' +
          (x.right ? '<div style="font-weight:700;white-space:nowrap">' + _esc(x.right) + '</div>' : '') +
          '<button class="btn btn-primary btn-sm" data-attn-open="' + (idx++) + '">' + _esc(x.btn || 'Open') + '</button></div>';
      });
    });
    el.style.display = ''; el.innerHTML = h + '</div>';
    el.querySelectorAll('[data-attn-open]').forEach(function(b){
      b.addEventListener('click', function(){ var f = handlers[+b.getAttribute('data-attn-open')]; try{ if (typeof f === 'function') f(); }catch(e){} });
    });
  }

  var api = { attnRegister:attnRegister, attnItems:attnItems, attnRender:attnRender };
  if (typeof window !== 'undefined') Object.keys(api).forEach(function(k){ window[k] = api[k]; });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
