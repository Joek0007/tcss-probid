// r664 — Work Tracking progress report (MAP-r662-r663-work-tracking-stage-b-2026-12-25; looks approved on the canvas
// "Work Tracking Stage B looks"). ONE report for the customer and our team: Look A (one-page summary) or Look B (visual
// board), chosen per project (wt_projects.report_look, A by default) and flippable at print/email. The TEAM copy adds a
// dashed box (who checked off / confirmed this week, reworks, last office acknowledgement, hours actual vs budget) —
// hours never reach the customer copy (Joe 12/25: "that's more of an internal thing").
// Letterhead = the project's company (wt_projects.brand, from its work order) through _brandFor — never a hardwired company.
// The same HTML is the on-screen preview, the PDF and the emailed attachment.

var WT_RPT_PHASES = ['rough_in','devicing','testing'];   // r694: the verify steps are retired (the confirm is the verification)

// Everything the report shows, worked out from the project's own rows (no invented numbers).
function wtReportData(proj, d, opts) {
  if (typeof wtApplyWords === 'function') wtApplyWords();   // r698: the company's own step names
  opts = opts || {};
  d = d || {};
  var now = opts.now ? new Date(opts.now) : new Date();
  var weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
  var items = d.items || [], cos = d.checkoffs || [];
  // r694 (#9): "finished" = confirmed, or Done on a job with no confirm step — the same rule as the app (wtCoCounts)
  var confOn = (typeof wtConfirmOn === 'function') ? wtConfirmOn(proj) : true;
  var counts = function(c){ return !!c && (c.status === 'confirmed' || (!confOn && c.status === 'complete')); };
  var whenDone = function(c){ return (c.status === 'confirmed' ? c.confirmed_at : null) || (!confOn ? c.checked_at : null); };
  var isVer = function(ph){ return ph === 'rough_in_verify' || ph === 'final_verify'; };
  var conf = {};   // item|phase → finished check-off
  cos.forEach(function(c){ if (counts(c) && !isVer(c.phase)) conf[c.item_id + '|' + c.phase] = c; });
  var req = function(i){ return ((Array.isArray(i.phases_required) && i.phases_required.length) ? i.phases_required : WT_RPT_PHASES).filter(function(ph){ return !isVer(ph); }); };
  var phases = (typeof WT_PHASES !== 'undefined' ? WT_PHASES : WT_RPT_PHASES.map(function(id){ return { id:id, label:id, short:id }; }));
  // by phase
  var byPhase = phases.map(function(ph){
    var need = items.filter(function(i){ return req(i).indexOf(ph.id) >= 0; });
    var done = need.filter(function(i){ return !!conf[i.id + '|' + ph.id]; }).length;
    return { id:ph.id, label:ph.label, short:ph.short || ph.label, color:ph.color || '#1565c0', done:done, total:need.length, pct: need.length ? Math.round(done / need.length * 100) : 0 };
  });
  var total = byPhase.reduce(function(a,p){ return a + p.total; }, 0);
  var done = byPhase.reduce(function(a,p){ return a + p.done; }, 0);
  var weekDone = cos.filter(function(c){ var t = counts(c) && !isVer(c.phase) && whenDone(c); return t && t >= weekAgo; }).length;
  // place helpers
  var rooms = d.rooms || [], floors = d.floors || [], bldgs = d.buildings || [];
  var roomOf = {}; rooms.forEach(function(r){ roomOf[r.id] = r; });
  var floorOf = {}; floors.forEach(function(f){ floorOf[f.id] = f; });
  var bldgOf = {}; bldgs.forEach(function(b){ bldgOf[b.id] = b; });
  var placeKey = function(i){ var r = roomOf[i.room_id], f = r && floorOf[r.floor_id], b = bldgOf[i.building_id];
    return [b && b.name, f && f.name].filter(Boolean).join(' · ') || '—'; };
  // by building · floor (sorted as the project is laid out)
  var areaRows = [], areaIdx = {};
  bldgs.slice().sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); }).forEach(function(b){
    floors.filter(function(f){ return f.building_id === b.id; }).sort(function(a,c){ return (a.sort_order||0)-(c.sort_order||0); }).forEach(function(f){
      var key = b.name + ' · ' + f.name; areaIdx[key] = areaRows.length;
      areaRows.push({ label:key, buildingId:b.id, floorId:f.id, phase:{}, tot:0, dn:0 });
    });
  });
  items.forEach(function(i){
    var k = placeKey(i); if (areaIdx[k] == null) { areaIdx[k] = areaRows.length; areaRows.push({ label:k, phase:{}, tot:0, dn:0 }); }
    var row = areaRows[areaIdx[k]];
    req(i).forEach(function(ph){
      if (!row.phase[ph]) row.phase[ph] = { t:0, d:0 };
      row.phase[ph].t++; row.tot++;
      if (conf[i.id + '|' + ph]) { row.phase[ph].d++; row.dn++; }
    });
  });
  areaRows = areaRows.filter(function(r){ return r.tot > 0; }).map(function(r){
    var pp = {}; WT_RPT_PHASES.forEach(function(ph){ var x = r.phase[ph]; pp[ph] = x && x.t ? Math.round(x.d / x.t * 100) : null; });
    return { label:r.label, floorId:r.floorId, pct:pp, overall: r.tot ? Math.round(r.dn / r.tot * 100) : 0 };
  });
  // tiles (Look B): one per room/area, coloured by the furthest phase ALL its items have confirmed
  var tiles = [], tilesByFloor = {};
  rooms.slice().sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); }).forEach(function(r){
    var its = items.filter(function(i){ return i.room_id === r.id; });
    if (!its.length) return;
    var level = 0;
    for (var k = 0; k < WT_RPT_PHASES.length; k++) {
      var ph = WT_RPT_PHASES[k];
      var needing = its.filter(function(i){ return req(i).indexOf(ph) >= 0; });
      if (needing.length && needing.every(function(i){ return !!conf[i.id + '|' + ph]; })) level = k + 1; else break;
    }
    var f = floorOf[r.floor_id], b = bldgOf[r.building_id];
    var fk = [b && b.name, f && f.name].filter(Boolean).join(' · ') || '—';
    if (!tilesByFloor[fk]) { tilesByFloor[fk] = []; tiles.push({ label:fk, rooms:tilesByFloor[fk] }); }
    tilesByFloor[fk].push({ name: r.room_number || r.name || '', level: level, done: level === WT_RPT_PHASES.length });
  });
  var roomsDone = tiles.reduce(function(a,f){ return a + f.rooms.filter(function(x){ return x.done; }).length; }, 0);
  var roomsTotal = tiles.reduce(function(a,f){ return a + f.rooms.length; }, 0);
  // done this week: confirmed in the last 7 days, by place + phase
  var wk = {}, wkOrder = [];
  cos.forEach(function(c){
    var _t = counts(c) && !isVer(c.phase) && whenDone(c); if (!_t || _t < weekAgo) return;   // r694
    var it = items.find(function(i){ return i.id === c.item_id; }); if (!it) return;
    var ph = phases.find(function(p){ return p.id === c.phase; }) || { label:c.phase };
    var k = placeKey(it) + ' — ' + ph.label;
    if (!wk[k]) { wk[k] = 0; wkOrder.push(k); } wk[k]++;
  });
  var doneWeek = wkOrder.map(function(k){ return k + ' (' + wk[k] + ')'; });
  // open issues: open flags + open reworks.
  // r667 (Joe 12/25): the customer copy lists issues NOT caused by our own people (site issues / flags, reworks with an
  // external cause); a rework that is our fault (fault = original_tech) is internal = team copy only.
  var issues = [];
  var floorOf = {}; (d.floors || []).forEach(function(f){ floorOf[f.id] = f; });
  (d.flags || []).forEach(function(f){ if ((f.status || 'open') === 'resolved') return;
    var r = f.room_id && roomOf[f.room_id], fl = !r && f.floor_id && floorOf[f.floor_id];
    issues.push({ where: r ? (r.room_number || r.name) : (fl ? fl.name : ''), text: (f.title ? f.title + ' — ' : '') + (f.description || ''), internal: false }); });
  (d.reworks || []).forEach(function(w){ if ((w.status || 'open') === 'resolved') return;
    var it = items.find(function(i){ return i.id === w.item_id; }), r = it && roomOf[it.room_id];
    var ours = w.fault === 'original_tech';
    issues.push({ where: r ? (r.room_number || r.name) : '', text: (ours ? 'Rework (our fault): ' : 'Rework: ') + (w.description || ''), internal: ours }); });
  // team copy
  var who = {}, whoOrder = [];
  var bump = function(n, k){ if (!n) return; if (!who[n]) { who[n] = { name:n, checked:0, confirmed:0 }; whoOrder.push(n); } who[n][k]++; };
  cos.forEach(function(c){
    if (c.checked_at && c.checked_at >= weekAgo) (Array.isArray(c.checked_by) ? c.checked_by : []).forEach(function(t){ bump(t && t.user_name, 'checked'); });
    if (c.status === 'confirmed' && c.confirmed_at && c.confirmed_at >= weekAgo) bump(c.confirmed_by_name, 'confirmed');
  });
  var reworksWeek = (d.reworks || []).filter(function(w){ return w.created_at && w.created_at >= weekAgo; });
  var last = cos.reduce(function(a,c){ var t = c.updated_at || c.confirmed_at || c.checked_at; return (t && (!a || t > a)) ? t : a; }, null);
  var st = (typeof wtRollupStatus === 'function') ? wtRollupStatus(proj, { phases_total: total, phases_confirmed: done, phases_done: done, last_activity: last || proj.created_at }, now) : { key:'', label:'', pct: total ? Math.round(done/total*100) : 0 };
  var rr = opts.rollup || null;
  return {
    pct: total ? Math.round(done / total * 100) : 0, weekPct: total ? Math.round(weekDone / total * 100) : 0,
    total: total, done: done, itemCount: items.length, byPhase: byPhase, areaRows: areaRows, tiles: tiles,
    roomsDone: roomsDone, roomsTotal: roomsTotal, doneWeek: doneWeek, issues: issues, next: String(proj.next_steps || '').trim(),
    status: st, weeksLeft: (function(){ if (!proj.target_date) return null; var a = String(proj.target_date).slice(0,10).split('-');
      var t = new Date(+a[0], +a[1]-1, +a[2]).getTime(); return Math.max(0, Math.ceil((t - now.getTime()) / (7 * 86400000))); })(),
    team: { people: whoOrder.map(function(n){ return who[n]; }), reworks: reworksWeek.length,
            reworksTech: reworksWeek.filter(function(w){ return w.fault === 'original_tech'; }).length,
            lastAck: d.lastAck || null,
            actualHours: rr && rr.actual_hours != null ? Number(rr.actual_hours) : null,
            budgetHours: proj.budget_hours != null && proj.budget_hours !== '' ? Number(proj.budget_hours) : null },
    weekEnding: now
  };
}

function _wtRptE(x){ return String(x == null ? '' : x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _wtRptDate(x){
  if (!x) return 'Not set';
  var dt = (x instanceof Date) ? x : (function(){ var a = String(x).slice(0,10).split('-'); return new Date(+a[0], +a[1]-1, +a[2]); })();
  return dt.toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
}

// The report page itself (816 px wide = Letter at 96/in). look 'A' | 'B'; team true adds the dashed box.
function wtReportHTML(proj, rd, opts) {
  opts = opts || {}; proj = proj || {};
  var e = _wtRptE, co = opts.co || {}, team = !!opts.team, look = opts.look === 'B' ? 'B' : 'A';
  var INK = '#1b3a63', MUTED = '#4a5568', LINE = '#d9dee6', TXT = '#1a202c', FONT = 'Arial,Helvetica,sans-serif';
  var wo = opts.wo || null, woNum = wo && wo.woNumber ? wo.woNumber : '';
  var logo = co.logoDataUrl ? '<img src="' + co.logoDataUrl + '" alt="' + e(co.cname || '') + '" style="display:block;max-height:46px;max-width:230px;width:auto;height:auto">'
                            : '<div style="font-size:22px;font-weight:800;color:' + TXT + '">' + e(co.cname || '') + '</div>';
  var contact = [co.logoDataUrl ? e(co.cname || '') : '', e(co.caddr || ''), [e(co.cphone || ''), e(co.cemail || '')].filter(Boolean).join(' · ')].filter(Boolean).join('<br>');
  var lbl = 'font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:' + INK;
  var issues = (rd.issues || []).filter(function(i){ return team || !i.internal; });   // r667: our-fault reworks = team copy only
  var hours = '';
  if (team) {
    var a = rd.team.actualHours, b = rd.team.budgetHours;
    hours = (a == null && b == null) ? 'Hours: not available' :
      'Hours: <b' + (a != null && b != null && a > b ? ' style="color:#c62828"' : '') + '>' + (a == null ? '0' : a.toLocaleString()) + '</b>' + (b != null ? ' of ' + b.toLocaleString() + ' budgeted' : ' (no budget set)');
  }
  var teamBox = !team ? '' :
    '<div data-pb-keep style="border:1.5px dashed #9aa5b5;border-radius:6px;padding:10px 12px;font-size:11.5px;line-height:1.5;margin-top:14px">' +
      '<div style="display:flex;justify-content:space-between;gap:10px"><div style="' + lbl + '">Team copy only — who did what</div><div style="font-size:10.5px;color:#5b6575">left off the customer copy</div></div>' +
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 18px;margin-top:4px">' +
        (rd.team.people.length ? rd.team.people.map(function(p){ return '<div>' + e(p.name) + ' — ' + [p.checked ? p.checked + ' checked off' : '', p.confirmed ? p.confirmed + ' confirmed' : ''].filter(Boolean).join(' · ') + '</div>'; }).join('') : '<div>No check-offs this week</div>') +
        '<div>Reworks this week: ' + rd.team.reworks + (rd.team.reworks ? ' (' + rd.team.reworksTech + ' tech fault)' : '') + '</div>' +
        '<div>' + (rd.team.lastAck ? 'Office acknowledged ' + e(new Date(rd.team.lastAck.acked_at).toLocaleString('en-US', { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' })) + ' by ' + e(rd.team.lastAck.user_name || '') : 'Office has not acknowledged yet') + '</div>' +
        '<div>' + hours + '</div>' +
      '</div></div>';
  var issuesHTML = issues.length ? issues.slice(0, 6).map(function(i){ return '<div>' + (i.where ? '<b>' + e(i.where) + '</b> ' : '') + e(i.text) + '</div>'; }).join('') + (issues.length > 6 ? '<div>+ ' + (issues.length - 6) + ' more</div>' : '') : '<div style="color:#5b6575">None open</div>';
  var weekHTML = rd.doneWeek.length ? rd.doneWeek.slice(0, 6).map(function(x){ return '<div>' + e(x) + '</div>'; }).join('') + (rd.doneWeek.length > 6 ? '<div>+ ' + (rd.doneWeek.length - 6) + ' more</div>' : '') : '<div style="color:#5b6575">Nothing confirmed this week</div>';
  var nextHTML = rd.next ? e(rd.next).replace(/\n/g, '<br>') : '<div style="color:#5b6575">—</div>';
  var stLine = rd.status && rd.status.label ? rd.status.label : '';
  var footer = '<div style="border-top:1px solid ' + LINE + ';padding-top:8px;margin-top:18px;display:flex;justify-content:space-between;font-size:10.5px;color:#5b6575">' +
    '<div>' + e([co.cname, co.cphone, co.cemail].filter(Boolean).join(' · ')) + '</div><div>' + (team ? 'Team copy' : 'Progress report') + '</div></div>';
  var head = '<div style="font-size:12px;color:' + MUTED + ';line-height:1.6">Week ending <b style="color:' + TXT + '">' + e(_wtRptDate(rd.weekEnding)) + '</b>' +
    (woNum ? '<br>Work order <b style="color:' + TXT + '">' + e(woNum) + '</b>' : '') + '<br>Target finish <b style="color:' + TXT + '">' + e(_wtRptDate(proj.target_date)) + '</b></div>';

  if (look === 'B') {
    var C = ['#e2e6ec', '#e65100', '#1565c0', '#2e7d32'], F = ['#4a5568', '#ffffff', '#ffffff', '#ffffff'];   // r698: one colour per level (not started + each step's colour; green = all done) — was 6 colours left from the retired verify steps
    var stColor = rd.status && rd.status.key === 'behind' ? '#c62828' : (rd.status && rd.status.key === 'idle' ? '#8a5a00' : '#2e7d32');
    var kpi = function(l, v){ return '<div style="border:1px solid ' + LINE + ';border-radius:6px;padding:9px 12px"><div style="font-size:10px;font-weight:700;letter-spacing:.08em;color:#5b6575;text-transform:uppercase">' + l + '</div><div style="font-size:22px;font-weight:800;color:' + INK + '">' + v + '</div></div>'; };
    return '<div style="width:816px;box-sizing:border-box;font-family:' + FONT + ';color:' + TXT + ';background:#fff">' +
      '<div style="padding:24px 48px 18px;display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:4px solid ' + INK + '">' +
        '<div>' + logo + '<div style="font-size:11.5px;color:' + MUTED + ';line-height:1.5;margin-top:4px">' + contact + '</div></div>' +
        '<div style="text-align:right">' + head + '</div></div>' +
      '<div style="background:' + INK + ';color:#fff;padding:16px 48px;display:flex;justify-content:space-between;align-items:center;gap:16px">' +
        '<div><div style="font-size:22px;font-weight:800;line-height:1.2">' + e(proj.name || '') + '</div><div style="font-size:12px;opacity:.9">' + e([proj.customer_name, (proj.job_shape === 'commercial' ? 'Commercial' : 'Apartments')].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div style="text-align:right"><div style="font-size:46px;font-weight:800;line-height:1">' + rd.pct + '%</div>' +
          (stLine ? '<div style="display:inline-block;margin-top:4px;font-size:11.5px;font-weight:700;background:' + stColor + ';padding:3px 10px;border-radius:12px">' + e(stLine.toUpperCase()) + '</div>' : '') + '</div></div>' +
      '<div style="padding:18px 48px 26px">' +
        '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">' +
          kpi(proj.job_shape === 'commercial' ? 'Areas fully done' : 'Units fully done', rd.roomsDone + ' <span style="font-size:13px;color:#5b6575;font-weight:600">of ' + rd.roomsTotal + '</span>') +
          kpi('This week', '+' + rd.weekPct + '%') + kpi('Open issues', issues.length) + kpi('Weeks left', rd.weeksLeft == null ? '—' : rd.weeksLeft) +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:baseline;margin:16px 0 6px"><div style="' + lbl + '">Every ' + (proj.job_shape === 'commercial' ? 'area' : 'unit') + ' at a glance</div><div style="font-size:10.5px;color:#5b6575">color = furthest phase confirmed in every item</div></div>' +
        rd.tiles.map(function(f){
          return '<div data-pb-keep style="display:flex;gap:10px;align-items:flex-start;margin-bottom:4px"><div style="width:110px;font-size:11px;font-weight:600;color:' + MUTED + ';padding-top:6px">' + e(f.label) + '</div>' +
            '<div style="display:flex;gap:3px;flex-wrap:wrap;flex:1">' + f.rooms.map(function(r){
              return '<div style="min-width:40px;padding:0 4px;height:26px;border-radius:3px;background:' + C[r.level] + ';color:' + F[r.level] + ';font-size:9.5px;font-weight:700;display:flex;align-items:center;justify-content:center;box-sizing:border-box">' + e(r.name) + '</div>'; }).join('') + '</div></div>';
        }).join('') +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:10.5px;color:' + MUTED + ';margin:6px 0 14px">' +
          ['Not started'].concat((typeof WT_PHASES !== 'undefined' ? WT_PHASES : []).map(function(p){ return p.label; }))   /* r698: was a stale 6-colour key incl. the retired verify steps; squares have Not started + one level per step */.map(function(l, i){ return '<div style="display:flex;align-items:center;gap:5px"><div style="width:12px;height:12px;border-radius:2px;background:' + C[i] + '"></div>' + l + '</div>'; }).join('') + '</div>' +
        '<div data-pb-keep style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;font-size:11.5px;line-height:1.45">' +
          '<div style="background:#f1f5fb;border-radius:6px;padding:10px 12px"><div style="' + lbl + ';margin-bottom:4px">Done this week</div>' + weekHTML + '</div>' +
          '<div style="background:#fff7ed;border-radius:6px;padding:10px 12px"><div style="' + lbl + ';color:#9a3412;margin-bottom:4px">Needs attention</div>' + issuesHTML + '</div>' +
          '<div style="background:#f1f5fb;border-radius:6px;padding:10px 12px"><div style="' + lbl + ';margin-bottom:4px">Next week</div>' + nextHTML + '</div>' +
        '</div>' + teamBox + footer +
      '</div></div>';
  }
  // Look A — one-page summary
  var th = 'background:' + INK + ';color:#fff;font-size:10px;letter-spacing:.06em;text-transform:uppercase;padding:5px 8px';
  var td = 'padding:5px 8px;border-bottom:1px solid ' + LINE + ';font-size:11.5px';
  var pc = function(v){ return v == null ? '—' : v + '%'; };
  return '<div style="width:816px;box-sizing:border-box;padding:40px 48px 30px;font-family:' + FONT + ';color:' + TXT + ';background:#fff">' +
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px">' +
      '<div>' + logo + '<div style="font-size:11.5px;color:' + MUTED + ';line-height:1.5;margin-top:4px">' + contact + '</div></div>' +
      '<div style="text-align:right"><div style="font-size:20px;font-weight:800;letter-spacing:3px;color:' + INK + ';margin-bottom:6px">PROGRESS REPORT</div>' + head + '</div></div>' +
    '<div style="display:flex;gap:16px;margin-top:16px">' +
      '<div style="flex:1;border:1px solid ' + LINE + ';border-radius:6px;padding:12px 14px"><div style="font-size:10px;font-weight:700;letter-spacing:.08em;color:#5b6575;text-transform:uppercase">Project</div>' +
        '<div style="font-size:19px;font-weight:800;margin:2px 0">' + e(proj.name || '') + '</div><div style="font-size:12px;color:' + MUTED + '">' +
        e([proj.customer_name, (proj.job_shape === 'commercial' ? 'Commercial' : 'Apartments'), rd.itemCount + ' items'].filter(Boolean).join(' · ')) + '</div></div>' +
      '<div style="width:200px;background:' + INK + ';color:#fff;border-radius:6px;padding:12px 14px"><div style="font-size:10px;font-weight:700;letter-spacing:.08em;opacity:.85;text-transform:uppercase">Overall complete</div>' +
        '<div style="font-size:40px;font-weight:800;line-height:1">' + rd.pct + '%</div><div style="font-size:11.5px;opacity:.9">+' + rd.weekPct + '% this week' + (stLine ? ' · ' + e(stLine.toLowerCase()) : '') + '</div></div></div>' +
    '<div data-pb-keep style="margin-top:16px"><div style="' + lbl + ';margin-bottom:6px">By phase</div>' +
      rd.byPhase.map(function(p){
        return '<div style="display:flex;align-items:center;gap:12px;font-size:12px;margin-bottom:5px"><div style="width:160px">' + e(p.label) + '</div>' +
          '<div style="flex:1;height:10px;background:#edf0f4;border-radius:5px"><div style="width:' + p.pct + '%;height:10px;background:' + p.color + ';border-radius:5px"></div></div>' +
          '<div style="width:90px;text-align:right"><b>' + p.pct + '%</b> ' + p.done + ' of ' + p.total + '</div></div>';
      }).join('') +
      '<div style="font-size:10.5px;color:#5b6575">A phase counts once a lead tech has confirmed it.</div></div>' +
    '<div style="margin-top:14px"><div style="' + lbl + ';margin-bottom:6px">By building and floor</div>' +
      '<table style="width:100%;border-collapse:collapse"><thead><tr><th style="' + th + ';text-align:left;width:34%">Area</th>' +
        ['RI','RIV','D&amp;T','T&amp;L','FV','Overall'].map(function(h){ return '<th style="' + th + ';text-align:right">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
        (rd.areaRows.length ? rd.areaRows.map(function(r){
          return '<tr><td style="' + td + ';font-weight:600">' + e(r.label) + '</td>' + WT_RPT_PHASES.map(function(ph){ return '<td style="' + td + ';text-align:right">' + pc(r.pct[ph]) + '</td>'; }).join('') +
            '<td style="' + td + ';text-align:right;font-weight:700">' + r.overall + '%</td></tr>'; }).join('')
          : '<tr><td colspan="7" style="' + td + ';color:#5b6575">No items yet</td></tr>') +
      '</tbody></table></div>' +
    '<div data-pb-keep style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;font-size:11.5px;line-height:1.45;margin-top:16px">' +
      '<div><div style="' + lbl + ';margin-bottom:4px">Done this week</div>' + weekHTML + '</div>' +
      '<div><div style="' + lbl + ';margin-bottom:4px">Open issues (' + issues.length + ')</div>' + issuesHTML + '</div>' +
      '<div><div style="' + lbl + ';margin-bottom:4px">Next week</div>' + nextHTML + '</div></div>' +
    teamBox + footer + '</div>';
}

// ─── report screen ───────────────────────────────────────────────────────────
function wtReportState() {
  var p = WT.proj || {};
  if (!WT.rpt || WT.rpt.pid !== p.id) WT.rpt = { pid: p.id, look: p.report_look === 'B' ? 'B' : 'A', team: false };
  return WT.rpt;
}
function wtReportCo(proj) {
  return (typeof _brandFor === 'function') ? _brandFor({ brand: (proj && proj.brand) || '' }) : {};
}
function wtReportParts() {
  var p = WT.proj || {}, st = wtReportState();
  var wo = p.work_order_id ? (DB.workOrders || []).find(function(w){ return w.id === p.work_order_id; }) : null;
  var rd = wtReportData(p, wtProjData(), { rollup: (WT.rollup || {})[p.id] || null });
  var canTeam = typeof hasPermission !== 'function' || hasPermission('wt.viewall');
  var team = st.team && canTeam;
  return { p:p, wo:wo, rd:rd, co:wtReportCo(p), look:st.look, team:team, canTeam:canTeam };
}
function wtRenderProgressReport() {
  var el = document.getElementById('wt-report-content'); if (!el) return;
  var x = wtReportParts(), st = wtReportState();
  var canEdit = typeof wtCanManage !== 'function' || wtCanManage();
  var btn = function(on, label, js){ return '<button type="button" onclick="' + js + '" style="min-height:40px;padding:0 14px;font-size:13px;font-weight:700;border:2px solid ' + (on ? '#1565c0' : '#e0e0e0') + ';border-radius:8px;background:' + (on ? '#e3f2fd' : '#fff') + ';color:' + (on ? '#1565c0' : '#546e7a') + ';cursor:pointer">' + label + '</button>'; };
  el.innerHTML =
    '<div class="card" style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;font-weight:700;color:#546e7a">LOOK</span>' +
        btn(x.look === 'A', 'A — Summary', "wtReportSetLook('A')") + btn(x.look === 'B', 'B — Visual board', "wtReportSetLook('B')") +
        (x.canTeam ? '<span style="font-size:12px;font-weight:700;color:#546e7a;margin-left:10px">COPY</span>' +
          btn(!x.team, 'Customer', 'wtReportSetTeam(false)') + btn(x.team, 'Team (adds hours)', 'wtReportSetTeam(true)') : '') +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn btn-outline" style="min-height:40px" onclick="wtReportPrint()">🖨 Print / PDF</button>' +
        (wtReportCanEmail() ? '<button class="btn btn-primary" style="min-height:40px" onclick="wtReportEmailOpen()">📧 Email</button>' : '') +
      '</div></div>' +
    '<div class="card" style="margin-bottom:12px"><label class="wiz-label" for="wt-rpt-next">NEXT WEEK <span style="font-weight:400;text-transform:none">(shows on the report)</span></label>' +
      '<textarea id="wt-rpt-next" class="form-control" rows="3" ' + (canEdit ? '' : 'readonly ') + 'placeholder="What the crew does next">' + _wtRptE(x.p.next_steps || '') + '</textarea>' +
      (canEdit ? '<div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn btn-outline btn-sm" data-save-main onclick="wtReportSaveNext()">Save</button></div>' : '') + '</div>' +
    '<div style="overflow-x:auto;background:#e9edf2;border-radius:10px;padding:16px"><div id="wt-rpt-preview" style="margin:0 auto;width:816px;box-shadow:0 2px 10px rgba(0,0,0,.15)">' +
      wtReportHTML(x.p, x.rd, { look:x.look, team:x.team, co:x.co, wo:x.wo }) + _wtRptPlansNow(x.p) + '</div></div>';
  // r703: floor plan pages — drawn once with their dots, then the preview redraws
  if (typeof wtPlanReportPages === 'function' && (wtProjData().plans || []).length && !wtPlanReportReady(x.p, wtProjData()))
    wtPlanReportPages(x.p, wtProjData()).then(function(){ if (document.getElementById('wt-rpt-preview')) wtRenderProgressReport(); }).catch(function(){});
  if (x.team && !(WT.rollup || {})[x.p.id] && typeof wtLoadRollup === 'function')
    wtLoadRollup(true).then(function(m){ if (m && document.getElementById('wt-rpt-preview')) wtRenderProgressReport(); });
}
async function wtReportSetLook(look) {
  var st = wtReportState(); st.look = look === 'B' ? 'B' : 'A';
  wtRenderProgressReport();
  // the project remembers its look (Joe 12/25) — only someone who can change the project saves it
  if (WT.proj && WT.proj.report_look !== st.look && (typeof wtCanManage !== 'function' || wtCanManage())) {
    try {
      _wtMustChange(await _sb.from('wt_projects').update({ report_look: st.look }).eq('id', WT.proj.id).select('id'), 'the report look');
      WT.proj.report_look = st.look;
      var i = (DB.wtProjects || []).findIndex(function(p){ return p.id === WT.proj.id; }); if (i >= 0) { DB.wtProjects[i].report_look = st.look; saveDB(); }
    } catch(e) { showToast('Look not saved for this project: ' + (e.message || e), 'warning', 7000); }
  }
}
function wtReportSetTeam(on) { wtReportState().team = !!on; wtRenderProgressReport(); }
async function wtReportSaveNext() {
  if (typeof _wtDenyManage === 'function' && _wtDenyManage()) return;
  var v = ((document.getElementById('wt-rpt-next') || {}).value || '').trim();
  try {
    _wtMustChange(await _sb.from('wt_projects').update({ next_steps: v || null }).eq('id', WT.proj.id).select('id'), 'next week');
    WT.proj.next_steps = v || null;
    var i = (DB.wtProjects || []).findIndex(function(p){ return p.id === WT.proj.id; }); if (i >= 0) { DB.wtProjects[i].next_steps = v || null; saveDB(); }
    wtRenderProgressReport(); showToast('Next week saved', 'success');
  } catch(e) { showToast('Not saved: ' + (e.message || e), 'error', 8000); }
}
// r666 (live 12/25 9:59 PM Eastern): the attachment was named 2026-12-26 under a report saying "week ending Dec 25" —
// toISOString() is the UTC date. File names use the local date, the same day the report shows.
function _wtRptLocalYmd(d) { var p = function(n){ return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
// r666: who may email a progress report — the same rule as the server's app_send_allowed('wt_report') (live: a lead tech saw
// Email, filled it in, and would only be refused at Send).
function wtReportCanEmail() { return typeof hasPermission !== 'function' || hasPermission('wt.viewall') || hasPermission('wt.create'); }
function wtReportFileName(x) {
  var safe = function(s){ return String(s || '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ').trim(); };
  return (safe(x.p.name) || 'Project') + ' progress ' + _wtRptLocalYmd(new Date()) + (x.team ? ' team' : '') + '.pdf';
}
// r703: the floor plan pages ready for this job now ('' while they are still being drawn)
function _wtRptPlansNow(p) {
  if (typeof wtPlanReportReady !== 'function') return '';
  var pages = wtPlanReportReady(p, wtProjData());
  if (pages) return wtPlanReportHTML(pages);
  return (wtProjData().plans || []).length ? '<div data-wtp-rpt-wait style="width:816px;box-sizing:border-box;padding:16px 48px;font-family:Arial,sans-serif;font-size:12px;color:#5b6575;background:#fff">Drawing the floor plan pages…</div>' : '';
}
async function wtReportPdf(x) {
  if (typeof _invEnsurePdfLibs === 'function') await _invEnsurePdfLibs();
  var planPages = (typeof wtPlanReportPages === 'function') ? await wtPlanReportPages(x.p, wtProjData()) : [];   // r703
  var div = document.createElement('div');
  div.style.cssText = 'position:fixed;left:-9999px;top:0;width:816px;background:#fff';
  div.innerHTML = wtReportHTML(x.p, x.rd, { look:x.look, team:x.team, co:x.co, wo:x.wo }) + (planPages.length ? wtPlanReportHTML(planPages) : '');
  document.body.appendChild(div);
  try {
    await Promise.race([
      Promise.all(Array.prototype.map.call(div.querySelectorAll('img'), function(im){ return im.decode ? im.decode().catch(function(){}) : null; })),
      new Promise(function(r){ setTimeout(r, 4000); })
    ]);
    // r665 (live 12/25, staging): handing in div.firstChild drew a BLANK page — browserDraw moves the element it is given on
    // screen for the capture, and the inner page stayed inside the off-screen box. Hand in the box itself (as invoices do).
    return await _pdfFromDiv(div, { blocks:'tbody tr,[data-pb-keep]', heads:'', skipInside:'', browserDraw:true, format:'letter', mt:24, mb:36, sideMargin:0,
      footer: String((x.p.name || '') + ' · progress report') });
  } finally { if (div.parentNode) div.parentNode.removeChild(div); }
}
async function wtReportPrint() {
  var x = wtReportParts();
  var win = window.open('', '_blank');
  try { if (win) win.document.write('<p style="font-family:Arial,sans-serif;color:#555;padding:24px">Preparing the progress report…</p>'); } catch(_w){}
  try {
    var pdf = await wtReportPdf(x);
    var url = URL.createObjectURL(pdf.output('blob'));
    if (win) win.location.href = url; else window.open(url, '_blank');
  } catch(e) {
    try { if (win) win.close(); } catch(_c){}
    showToast('Could not build the report PDF: ' + (e && e.message || e), 'error', 7000);
  }
}
// Review & Send (like invoices): To from the work order's customer contact, BCC EMPTY, subject + short note, PDF attached.
function wtReportEmailOpen() {
  if (!wtReportCanEmail()) { showToast('You don\'t have permission to email progress reports', 'error'); return; }
  var x = wtReportParts();
  var cust = x.wo ? (DB.customers || []).find(function(c){ return c.id === x.wo.customerId || (c.name || '') === (x.wo.customerName || ''); }) : null;
  var custAddr = (cust && (cust.email || cust.invoicingEmail)) || '';
  // r671 (Story 10): the TEAM copy (internal hours) started with the CUSTOMER in To — one click from sending our hours
  // to the customer. Team copy: To starts empty, a warning line, and Send asks first if a customer address is in it.
  var to = x.team ? '' : custAddr;
  WT._rptCustAddrs = wtReportCustomerAddrs(x);
  var subj = (x.p.name || 'Project') + ' — progress report, week ending ' + _wtRptDate(new Date());
  var html = '<div class="modal-overlay open" id="wt-rpt-mail" style="z-index:10003"><div class="modal-box" style="max-width:560px">' +
    '<div class="modal-head"><h3>Email progress report</h3><button class="btn-icon" aria-label="Close" onclick="document.getElementById(\'wt-rpt-mail\').remove()">✕</button></div>' +
    '<div class="modal-body" style="display:flex;flex-direction:column;gap:10px">' +
      '<div style="font-size:12.5px;color:#546e7a">Look <b>' + x.look + '</b> · <b>' + (x.team ? 'Team copy (has hours — internal)' : 'Customer copy') + '</b> · from ' + _wtRptE((x.co && x.co.cname) || '') + '</div>' +
      (x.team ? '<div id="wtm-team-warn" style="background:#fff8e1;border:1px solid #f9a825;border-radius:8px;padding:8px 10px;font-size:12.5px;color:#5d4037;font-weight:600">Team copy — it shows hours and who did what. Send it to your own people, not the customer.</div>' : '') +
      '<div><label class="wiz-label" for="wtm-to">TO <span style="font-weight:400;text-transform:none">(separate with commas)</span></label><input id="wtm-to" class="form-control" value="' + _wtRptE(to) + '"></div>' +
      '<div><label class="wiz-label" for="wtm-cc">CC</label><input id="wtm-cc" class="form-control" value=""></div>' +
      '<div><label class="wiz-label" for="wtm-bcc">BCC</label><input id="wtm-bcc" class="form-control" value=""></div>' +
      '<div><label class="wiz-label" for="wtm-subj">SUBJECT</label><input id="wtm-subj" class="form-control" value="' + _wtRptE(subj) + '"></div>' +
      '<div><label class="wiz-label" for="wtm-note">MESSAGE</label><textarea id="wtm-note" class="form-control" rows="4">Hello,\n\nAttached is this week\'s progress report for ' + _wtRptE(x.p.name || 'the project') + '. It is ' + x.rd.pct + '% complete.\n</textarea></div>' +
      '<div style="font-size:12px;color:#546e7a">📎 ' + _wtRptE(wtReportFileName(x)) + '</div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn btn-outline" onclick="document.getElementById(\'wt-rpt-mail\').remove()">Cancel</button>' +
      '<button class="btn btn-primary" id="wtm-send" onclick="wtReportEmailSend()">Send</button></div>' +
    '</div></div></div>';
  var e0 = document.getElementById('wt-rpt-mail'); if (e0) e0.remove();
  document.body.insertAdjacentHTML('beforeend', html);
}
// r671: every address we know for this job's customer (work order customer + its contacts) — lower case
function wtReportCustomerAddrs(x) {
  var out = {};
  var add = function(a){ String(a||'').split(/[,;]+/).forEach(function(s){ s = s.trim().toLowerCase(); if (s) out[s] = 1; }); };
  var cust = x && x.wo ? (DB.customers || []).find(function(c){ return c.id === x.wo.customerId || (c.name || '') === (x.wo.customerName || ''); }) : null;
  if (cust) { add(cust.email); add(cust.invoicingEmail); add(cust.billingEmail); }
  if (cust) (DB.contacts || []).filter(function(k){ return k.customerId === cust.id || k.customer_id === cust.id; }).forEach(function(k){ add(k.email); });
  if (x && x.wo) { add(x.wo.contactEmail); add(x.wo.customerEmail); }
  return Object.keys(out);
}
function wtReportTeamCopyCustomerHits(team, addrs, custList) {
  if (!team) return [];
  var set = {}; (custList || []).forEach(function(a){ set[String(a).toLowerCase()] = 1; });
  return (addrs || []).filter(function(a){ return set[String(a).toLowerCase()]; });
}
function _wtSplitAddr(s) { return String(s || '').split(/[,;]+/).map(function(a){ return a.trim(); }).filter(Boolean); }
async function wtReportEmailSend() {
  var x = wtReportParts();
  var to = _wtSplitAddr((document.getElementById('wtm-to') || {}).value), cc = _wtSplitAddr((document.getElementById('wtm-cc') || {}).value), bcc = _wtSplitAddr((document.getElementById('wtm-bcc') || {}).value);
  var bad = to.concat(cc, bcc).filter(function(a){ return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a); });
  if (!to.length) { showToast('Add at least one address in To', 'warning'); return; }
  if (bad.length) { showToast('Check this address: ' + bad[0], 'warning'); return; }
  var hits = wtReportTeamCopyCustomerHits(x.team, to.concat(cc, bcc), WT._rptCustAddrs || wtReportCustomerAddrs(x));
  if (hits.length && !(await showConfirm('This is the TEAM copy — it shows hours and who did what. ' + hits.join(', ') + ' is the customer. Send it anyway?', { title:'Team copy to the customer?', okLabel:'Send anyway', danger:true }))) return;
  var subj = ((document.getElementById('wtm-subj') || {}).value || '').trim() || 'Progress report';
  var note = ((document.getElementById('wtm-note') || {}).value || '');
  var b = document.getElementById('wtm-send'); if (b) { b.disabled = true; b.textContent = 'Sending…'; }
  try {
    var mc = (typeof mailCfg === 'function') ? mailCfg() : {};
    if (mc.missing) throw new Error(mc.missing);
    var pdf = await wtReportPdf(x);
    var fd = new FormData();
    // r667 (Story 9): every company's report goes out under that company's name (TCSS reports came as "TCSS Invoicing" —
    // the mail default), on the verified sending address, with replies to the company's own email.
    if (x.co && x.co.cname && mc.fromAddr) { fd.append('from', String(x.co.cname).replace(/[<>"]/g, '') + ' <' + mc.fromAddr + '>'); if (x.co.cemail) fd.append('h:Reply-To', x.co.cemail); }
    else fd.append('from', mc.from);
    fd.append('to', to.join(','));
    if (cc.length) fd.append('cc', cc.join(','));
    if (bcc.length) fd.append('bcc', bcc.join(','));
    fd.append('subject', subj);
    fd.append('html', '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1a202c">' + _wtRptE(note).replace(/\n/g, '<br>') + '</div>');
    fd.append('attachment', new File([pdf.output('blob')], wtReportFileName(x), { type:'application/pdf' }));
    fd.append('o:tracking', 'yes'); fd.append('o:tracking-opens', 'yes');
    fd.append('v:probid_type', 'wt_report'); fd.append('v:probid_id', String(x.p.id || ''));
    var res = await mgSend(fd, 'wt_report');
    var data = await res.json().catch(function(){ return {}; });
    if (!res.ok) throw new Error(data.message || ('HTTP ' + res.status));
    var m = document.getElementById('wt-rpt-mail'); if (m) m.remove();
    showToast('✅ Progress report emailed to ' + to.concat(cc).join(', '), 'success', 6000);
  } catch(e) {
    showToast('NOT sent: ' + (e.message || e), 'error', 9000);
    if (b) { b.disabled = false; b.textContent = 'Send'; }
  }
}
