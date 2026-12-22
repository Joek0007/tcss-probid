// ============================================================
// r322 — PAYROLL ENGINE (pure, settings-driven, no DOM)
// One place for: company payroll settings, the holiday calendar + eligibility rule, pay periods,
// workweeks, duplicate-shift detection, and the weekly overtime math. The Payroll tab, My Hours,
// the All-Employees summary and the weekly payroll summary all read from here so every screen agrees.
//
// Rules (MAP-phase0-payroll-correctness-and-holiday-settings-2026-12-02):
//  * Overtime is per WORKWEEK (FLSA: no averaging across weeks), threshold a setting (default 40 h).
//  * Paid leave (holiday / PTO / vacation) does NOT count toward overtime unless `otCountsLeave`.
//  * A person may have several day records on one date (each clock-out writes one) — that is NOT a
//    duplicate. A duplicate is the SAME shift written twice (same shift start), or the same time-off
//    day approved twice. Duplicates are counted once and flagged for the office to resolve.
//  * Holidays come from Settings (seeded with common US holidays; nothing is hard-coded per company).
//    Weekend holidays can shift (Sat→Fri, Sun→Mon). Optional eligibility rule: must have worked the
//    nearest scheduled workday before AND after (approved PTO can count); a manager can grant it.
//  * All dates are LOCAL calendar dates (never toISOString(), which is UTC and flips after 7 PM ET).
// ============================================================

var PAYROLL_DEFAULT_HOLIDAYS = [
  { id:'h-newyear',      name:"New Year's Day",   type:'fixed',  month:1,  day:1,  paid:true, observed:true },
  { id:'h-goodfriday',   name:'Good Friday',      type:'easter', offset:-2,          paid:true, observed:true },
  { id:'h-memorial',     name:'Memorial Day',     type:'nth',    month:5,  weekday:1, n:-1, paid:true, observed:true },
  { id:'h-independence', name:'Independence Day', type:'fixed',  month:7,  day:4,  paid:true, observed:true },
  { id:'h-labor',        name:'Labor Day',        type:'nth',    month:9,  weekday:1, n:1,  paid:true, observed:true },
  { id:'h-thanksgiving', name:'Thanksgiving',     type:'nth',    month:11, weekday:4, n:4,  paid:true, observed:true },
  { id:'h-xmaseve',      name:'Christmas Eve',    type:'fixed',  month:12, day:24, paid:true, observed:true },
  { id:'h-xmas',         name:'Christmas Day',    type:'fixed',  month:12, day:25, paid:true, observed:true }
];

var PAYROLL_DEFAULTS = {
  workweekStart: 1,                       // 0=Sun … 6=Sat (default Monday)
  workdays: [1,2,3,4,5],                  // scheduled workdays (for the holiday before/after rule)
  periodFreq: 'biweekly',                 // 'weekly' | 'biweekly'
  periodAnchor: '2025-01-06',             // a workweek-start date that began a pay period
  otWeeklyMins: 2400,                     // 40 h
  otCountsLeave: false,                   // paid leave counts toward the OT threshold?
  holidayWeekend: 'nearest',              // 'nearest' (Sat→Fri, Sun→Mon) | 'skip' (weekend holiday not observed, no pay)
  holidayRequireAdjacent: true,           // must work nearest scheduled workday before AND after
  holidayPtoCounts: true,                 // approved PTO/vacation on those days counts as present
  holidayHours: 8,                        // default paid hours per holiday
  holidayExclude: [],                     // team member names that never get automatic holiday pay
  eodReminder: '16:45',                   // end-of-day clock-out reminder (HH:MM, local)
  basePickMins: 30,                       // r560: still "at base" with no job / office picked after this many minutes → a bar asks them to pick (0 = off)
  eodMinHours: 6,                         // r560: remind only someone on the clock at least this long, who clocked in before the reminder time (Joe 12/19)
  absenceLateAfter: '05:30',              // r426: a "can't make it in" report after this time (HH:MM, local) is marked a late notice (TCSS: 5:30 AM)
  autoStopHours: 24,                      // forgotten clock-out cap (hours) — capped + flagged
  noClock: [],                            // r506: people who don't use the time clock (owners / salaried) — never "not clocked in" (app + server)
  stillClockedIn: '19:00',                // r502: anyone still clocked in at this time gets a text + bell from the server (blank = off)
  timeZone: '',                           // r453: the company's time zone (IANA, e.g. America/New_York) — the server's 15-min clock check uses it; blank = this device's
  observedHolidays: [],                   // r453: observed holiday dates this year + 3, written on save, read by fn_clock_sweep (holiday rules are computed here, not in SQL)
  holidays: PAYROLL_DEFAULT_HOLIDAYS,
  // r323 — leave policy (was hard-coded; TCSS confirmed this is its policy 2026-12-03)
  dayHours: 8,                            // a standard paid day of vacation / PTO
  vacTiers: [ {years:1, days:5}, {years:2, days:10}, {years:10, days:15} ],   // days per year by years of service
  ptoHoursYear: 20,                       // PTO hours per year
  ptoWaitDays: 90,                        // PTO starts after this many days employed
  rolloverVac: false,                     // r330: unused vacation carries into the next year (off = forfeited Dec 31 — TCSS)
  rolloverPto: false,                     // r330: unused PTO carries into the next year (off = forfeited Dec 31 — TCSS)
  minLeaveHours: 2,                       // r332: smallest vacation/PTO block a person can request (TCSS: 2 h)
  partTime: [],                           // r332: names of part-time people — they earn no vacation/PTO (TCSS: full-time only)
  clockStart: {},                         // GPS step 4: { "<name>": 'base'|'site' } — where that person's paid time starts (Team → Edit; blank = Field Operations default)
  leaveStart: {}                          // { "<name>": { asOf:'YYYY-MM-DD', vacation:<hrs>, pto:<hrs> } } — balances copied from ADP / the spreadsheet
};

function _pd(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function _pdParse(s){ var p=String(s||'').split('-'); return new Date(+p[0], (+p[1]||1)-1, +p[2]||1); }
function _pdAdd(s, n){ var d=_pdParse(s); d.setDate(d.getDate()+n); return _pd(d); }
function _pdDow(s){ return _pdParse(s).getDay(); }

function payrollCfg(){
  var s = (typeof DB!=='undefined' && DB && DB.settings && DB.settings.payroll) || {};
  var c = {};
  for (var k in PAYROLL_DEFAULTS) c[k] = (s[k]!==undefined && s[k]!==null) ? s[k] : PAYROLL_DEFAULTS[k];
  if (!Array.isArray(c.holidays) || !c.holidays.length) c.holidays = PAYROLL_DEFAULT_HOLIDAYS;
  if (!Array.isArray(c.workdays) || !c.workdays.length) c.workdays = PAYROLL_DEFAULTS.workdays;
  if (!Array.isArray(c.holidayExclude)) c.holidayExclude = [];
  if (!Array.isArray(c.noClock)) c.noClock = [];   // r506
  c.workweekStart = parseInt(c.workweekStart,10); if (isNaN(c.workweekStart)) c.workweekStart = 1;
  c.otWeeklyMins = parseInt(c.otWeeklyMins,10) || 2400;
  c.holidayHours = parseFloat(c.holidayHours) || 0;
  c.autoStopHours = parseFloat(c.autoStopHours) || 24;
  if (!/^\d{1,2}:\d{2}$/.test(String(c.absenceLateAfter||''))) c.absenceLateAfter = PAYROLL_DEFAULTS.absenceLateAfter;
  if (c.stillClockedIn!=='' && !/^\d{1,2}:\d{2}$/.test(String(c.stillClockedIn||''))) c.stillClockedIn = PAYROLL_DEFAULTS.stillClockedIn;   // r502: '' = off
  if (c.periodFreq!=='weekly') c.periodFreq = 'biweekly';
  if (!Array.isArray(c.vacTiers)) c.vacTiers = PAYROLL_DEFAULTS.vacTiers;
  if (!c.leaveStart || typeof c.leaveStart!=='object') c.leaveStart = {};
  if (!c.clockStart || typeof c.clockStart!=='object' || Array.isArray(c.clockStart)) c.clockStart = {};   // GPS step 4
  c.dayHours = parseFloat(c.dayHours) || 8;
  c.ptoHoursYear = parseFloat(c.ptoHoursYear) || 0;
  c.ptoWaitDays = parseInt(c.ptoWaitDays,10) || 0;
  c.rolloverVac = c.rolloverVac===true; c.rolloverPto = c.rolloverPto===true;
  c.minLeaveHours = parseFloat(c.minLeaveHours); if (isNaN(c.minLeaveHours) || c.minLeaveHours<0) c.minLeaveHours = 2;
  if (!Array.isArray(c.partTime)) c.partTime = [];
  return c;
}

// ── Holidays ──────────────────────────────────────────────────────────────
function _easterSunday(y){
  var a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),
      h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),
      mo=Math.floor((h+l-7*m+114)/31),da=(h+l-7*m+114)%31+1;
  return new Date(y,mo-1,da);
}
function holidayActualDate(rule, y){
  if (!rule) return null;
  if (rule.type==='fixed') return new Date(y, (rule.month||1)-1, rule.day||1);
  if (rule.type==='easter'){ var e=_easterSunday(y); e.setDate(e.getDate()+(parseInt(rule.offset,10)||0)); return e; }
  if (rule.type==='nth'){
    var m=(rule.month||1)-1, wd=parseInt(rule.weekday,10)||0, n=parseInt(rule.n,10)||1, d;
    if (n<0){ d=new Date(y,m+1,0); while(d.getDay()!==wd) d.setDate(d.getDate()-1); }
    else { d=new Date(y,m,1); while(d.getDay()!==wd) d.setDate(d.getDate()+1); d.setDate(d.getDate()+(n-1)*7); if(d.getMonth()!==m) return null; }
    return d;
  }
  if (rule.type==='date' && rule.date){ var dd=_pdParse(rule.date); return dd.getFullYear()===y ? dd : null; }   // one-off date
  return null;
}
// Observed company holidays for a year: [{id,name,date (observed),actual,paid,hours,shifted}]
function companyHolidays(y, cfg){
  cfg = cfg || payrollCfg();
  var out=[], taken={};
  var rules=(cfg.holidays||[]).filter(function(r){ return r && r.observed!==false; });
  // unshifted (weekday) holidays claim their dates first, so a shifted one never lands on top of them
  var actuals=rules.map(function(r){ var d=holidayActualDate(r,y); return d?{r:r,d:d}:null; }).filter(Boolean);
  actuals.forEach(function(a){ var w=a.d.getDay(); if (!(cfg.holidayWeekend==='nearest' && (w===0||w===6))) taken[_pd(a.d)]=1; });
  actuals.forEach(function(a){
    var r=a.r, d=a.d, actual=_pd(d), obs=new Date(d.getTime());
    if (cfg.holidayWeekend==='skip' && (obs.getDay()===6 || obs.getDay()===0)) return;   // weekend holiday: no day off, no pay
    if (cfg.holidayWeekend==='nearest' && (obs.getDay()===6 || obs.getDay()===0)){
      var step = obs.getDay()===6 ? -1 : 1;                       // Sat → Friday, Sun → Monday
      obs.setDate(obs.getDate()+step);
      // already a holiday that day (e.g. Christmas on Sat with Christmas Eve on Fri) → keep moving the same way
      while (taken[_pd(obs)] || obs.getDay()===0 || obs.getDay()===6) obs.setDate(obs.getDate()+step);
      taken[_pd(obs)]=1;
    }
    out.push({ id:r.id||r.name, name:r.name||'Holiday', date:_pd(obs), actual:actual, shifted:_pd(obs)!==actual,
               paid:r.paid!==false, hours:(r.hours!=null && r.hours!=='' ? parseFloat(r.hours) : cfg.holidayHours) });
  });
  return out.sort(function(a,b){ return a.date<b.date?-1:a.date>b.date?1:0; });
}
function companyHolidaysInRange(from, to, cfg){
  cfg = cfg || payrollCfg();
  var y0=+from.slice(0,4), y1=+to.slice(0,4), out=[];
  for (var y=y0-1; y<=y1+1; y++) companyHolidays(y,cfg).forEach(function(h){ if(h.date>=from && h.date<=to) out.push(h); });
  return out;
}
function isCompanyHoliday(dateStr, cfg){
  return companyHolidaysInRange(dateStr, dateStr, cfg)[0] || null;
}

// ── Periods + workweeks ───────────────────────────────────────────────────
function workweekStartOf(dateStr, cfg){
  cfg = cfg || payrollCfg();
  var back = (_pdDow(dateStr) - cfg.workweekStart + 7) % 7;
  return _pdAdd(dateStr, -back);
}
// offset 0 = the period containing `today`, 1 = previous, …
function payPeriodByOffset(offset, cfg, today){
  cfg = cfg || payrollCfg();
  today = today || (typeof getTodayISO==='function' ? getTodayISO() : _pd(new Date()));
  var len = cfg.periodFreq==='weekly' ? 7 : 14;
  var anchor = workweekStartOf(cfg.periodAnchor || PAYROLL_DEFAULTS.periodAnchor, cfg);   // keep periods aligned to workweeks
  var diff = Math.round((_pdParse(today) - _pdParse(anchor)) / 86400000);
  var num = Math.floor(diff/len) - (offset||0);
  var startStr = _pdAdd(anchor, num*len), endStr = _pdAdd(startStr, len-1);
  return { start:_pdParse(startStr), end:_pdParse(endStr), startStr:startStr, endStr:endStr };
}

// ── Day records: minutes by bucket, shift identity, duplicates ────────────
function _wdLeave(d){
  var t=d.totalPaidMins||0;
  if (d.dayType==='vacation') return {vac:t,pto:0,hol:0};
  if (d.dayType==='pto')      return {vac:0,pto:t,hol:0};
  if (d.dayType==='holiday')  return {vac:0,pto:0,hol:t};
  return { vac:d.vacationMins||0, pto:d.ptoMins||0, hol:d.holidayMins||0 };   // manual-entry days carry components
}
function _wdWorked(d){
  if (d.dayType==='vacation' || d.dayType==='pto' || d.dayType==='holiday') return 0;
  var l=_wdLeave(d); return Math.max(0, (d.totalPaidMins||0) - l.vac - l.pto - l.hol);
}
function _wdTs(d){ var m=/^wd-(?:s-)?(\d{13})/.exec(d.id||''); return m ? +m[1] : Infinity; }
// The shift a clock record describes = the first punch after the previous day's end. (Before r322 a record's
// events accumulated every earlier shift of that day, so the record's OWN shift is the last segment.)
function _wdShiftStart(d){
  var ev=(d.events||[]).filter(function(e){ return e && e.time!=null; });
  if (!ev.length) return null;
  var end=ev.length;
  while (end>0 && ev[end-1].type==='day_end') end--;          // drop the record's own (possibly doubled) day_end
  if (end===0) end=ev.length;
  var prev=-1;
  for (var i=0;i<end;i++){ if (ev[i].type==='day_end') prev=i; }
  var first=ev[Math.min(prev+1, ev.length-1)];
  var t=(first.time instanceof Date) ? first.time.getTime() : new Date(first.time).getTime();
  return isNaN(t) ? null : t;
}
function _wdKeys(days){
  var keys={}, byId={};
  days.forEach(function(d){ byId[d.id]=d; });
  days.forEach(function(d){
    var id=d.id||'';
    if (/^wd-toff-/.test(id) || ((d.dayType==='vacation'||d.dayType==='pto') && !d.events)) { keys[id]='toff|'+d.techName+'|'+d.date+'|'+d.dayType; return; }
    if (d.dayType==='holiday' && /^wd-hol-/.test(id)) { keys[id]='hol|'+d.techName+'|'+d.date; return; }
    var ss=_wdShiftStart(d);
    if (ss!=null) { keys[id]='shift|'+d.techName+'|'+ss+'|'+d.date; return; }
    keys[id]='id|'+id;
  });
  // midnight-split continuations ("wd-<ts>-<n>", no events) inherit their base record's shift key
  days.forEach(function(d){
    var m=/^(wd-(?:s-)?[\w]+?)-(\d{1,2})$/.exec(d.id||'');
    if (m && (!d.events || !d.events.length) && byId[m[1]] && keys[m[1]] && keys[m[1]].indexOf('shift|')===0)
      keys[d.id]=keys[m[1]]+'#'+m[2];
  });
  return keys;
}
// Records for one tech in [from,to], with duplicates collapsed. A group is UNRESOLVED while more than one
// of its records still carries paid minutes; then only the earliest-written one is counted.
function payrollDays(allDays, techName, from, to){
  var mine=(allDays||[]).filter(function(d){ return d && d.techName===techName && d.date>=from && d.date<=to; });
  var keys=_wdKeys(mine), groups={};
  mine.forEach(function(d){ var k=keys[d.id]||('id|'+d.id); (groups[k]=groups[k]||[]).push(d); });
  var counted=[], dupGroups=[];
  Object.keys(groups).forEach(function(k){
    var g=groups[k].slice().sort(function(a,b){ return _wdTs(a)-_wdTs(b) || String(a.id).localeCompare(String(b.id)); });
    var live=g.filter(function(d){ return (d.totalPaidMins||0)>0; });
    if (live.length>1){
      dupGroups.push({ key:k, kind:k.indexOf('toff|')===0?'timeoff':'shift', date:g[0].date, records:live, kept:live[0] });
      counted.push(live[0]);
    } else { g.forEach(function(d){ counted.push(d); }); }
  });
  counted.sort(function(a,b){ return a.date<b.date?-1:a.date>b.date?1:0; });
  return { counted:counted, dupGroups:dupGroups };
}

// ── Holiday eligibility ───────────────────────────────────────────────────
function _isWorkday(dateStr, cfg, hols){
  if (cfg.workdays.indexOf(_pdDow(dateStr))<0) return false;
  return !hols.some(function(h){ return h.date===dateStr; });
}
function _nearestWorkday(dateStr, dir, cfg){
  var hols=companyHolidaysInRange(_pdAdd(dateStr,-20), _pdAdd(dateStr,20), cfg), d=dateStr;
  for (var i=0;i<14;i++){ d=_pdAdd(d,dir); if (_isWorkday(d,cfg,hols)) return d; }
  return null;
}
function _presentOn(allDays, techName, dateStr, cfg){
  var res=payrollDays(allDays, techName, dateStr, dateStr);
  return res.counted.some(function(d){
    if (_wdWorked(d)>0) return true;
    if (cfg.holidayPtoCounts){ var l=_wdLeave(d); if (l.vac>0 || l.pto>0) return true; }
    return false;
  });
}
// → {status:'paid'|'granted'|'pending'|'ineligible'|'excluded'|'unpaid', mins, before, after, missing:[dates]}
function holidayEligibility(allDays, techName, hol, cfg, today){
  cfg = cfg || payrollCfg();
  today = today || (typeof getTodayISO==='function' ? getTodayISO() : _pd(new Date()));
  var mins = Math.round((hol.hours||0)*60);
  if (!hol.paid || mins<=0) return { status:'unpaid', mins:0 };
  // already recorded in the day records (a granted override, or a manual "holiday" time entry) → never paid twice
  var explicit = (allDays||[]).find(function(d){ return d.techName===techName && d.date===hol.date && (d.totalPaidMins||0)>0 && (d.dayType==='holiday' || (d.holidayMins||0)>0); });
  if (explicit) return { status:'granted', mins:0, record:explicit };          // already in the day records (manual/override)
  if ((cfg.holidayExclude||[]).indexOf(techName)>=0) return { status:'excluded', mins:0 };
  if (!cfg.holidayRequireAdjacent) return { status:'paid', mins:mins };
  var before=_nearestWorkday(hol.date,-1,cfg), after=_nearestWorkday(hol.date,1,cfg);
  var missing=[];
  if (before && !_presentOn(allDays,techName,before,cfg)) missing.push(before);
  if (after && after>today) return { status:'pending', mins:0, before:before, after:after, missing:missing };
  if (after && !_presentOn(allDays,techName,after,cfg)) missing.push(after);
  return missing.length ? { status:'ineligible', mins:0, before:before, after:after, missing:missing }
                        : { status:'paid', mins:mins, before:before, after:after };
}

// ── The weekly payroll computation ─────────────────────────────────────────
// Returns per tech: { name, rate, weeks:[{start,end,workedMins,regMins,otMins,vacMins,ptoMins,holMins}],
//   totals:{…}, dupGroups, holidays:[{hol, elig}], days:[counted records] }
function computeTechPayroll(allDays, techName, period, cfg, today){
  cfg = cfg || payrollCfg();
  var from=period.startStr, to=period.endStr;
  var res=payrollDays(allDays, techName, from, to);
  var weeks=[], ws=workweekStartOf(from,cfg);
  while (ws<=to){ weeks.push({start:ws, end:_pdAdd(ws,6), workedMins:0, regMins:0, otMins:0, vacMins:0, ptoMins:0, holMins:0}); ws=_pdAdd(ws,7); }
  function wk(date){ for (var i=0;i<weeks.length;i++) if (date>=weeks[i].start && date<=weeks[i].end) return weeks[i]; return null; }
  res.counted.forEach(function(d){
    var w=wk(d.date); if(!w) return;
    var l=_wdLeave(d); w.workedMins+=_wdWorked(d); w.vacMins+=l.vac; w.ptoMins+=l.pto; w.holMins+=l.hol;
  });
  var hols=companyHolidaysInRange(from,to,cfg).map(function(h){
    var e=holidayEligibility(allDays, techName, h, cfg, today);
    if (e.status==='paid'){ var w=wk(h.date); if (w) w.holMins+=e.mins; }
    return { hol:h, elig:e };
  });
  var T={workedMins:0,regMins:0,otMins:0,vacMins:0,ptoMins:0,holMins:0};
  weeks.forEach(function(w){
    var basis = w.workedMins + (cfg.otCountsLeave ? (w.vacMins+w.ptoMins+w.holMins) : 0);
    w.otMins  = Math.min(w.workedMins, Math.max(0, basis - cfg.otWeeklyMins));
    w.regMins = w.workedMins - w.otMins;
    for (var k in T) T[k]+=w[k];
  });
  return { name:techName, weeks:weeks, totals:T, dupGroups:res.dupGroups, holidays:hols, days:res.counted };
}

// ── Leave balances + spreading a time-off request over its days (r323) ──────────
// Accrual (r332 — Joe 2026-12-03, "everything is accrual"): earned every completed two-week block since Jan 1.
//   vacation rate for a block = the service tier on JAN 1 of that year (an anniversary changes the rate from the
//   next Jan 1 — jump years 2 and 10 keep the old rate for the rest of that year); if that tier is 0 (not yet 1 year)
//   the tier on the block date, so accrual starts at the first anniversary (Nov 1 → about 2 months' worth).
//   PTO = ptoHoursYear / 26 per block once past the waiting period. Part-time people earn nothing.
// A starting balance copied from ADP / the spreadsheet ("as of" a date) replaces everything before that date.
function _leaveTierDays(hire, dateStr, cfg){
  var yrs = (_pdParse(dateStr) - hire)/86400000/365.25, perYear = 0;
  (cfg.vacTiers||[]).slice().sort(function(a,b){ return a.years-b.years; }).forEach(function(t){ if (yrs >= t.years) perYear = t.days; });
  return perYear;
}
function _leaveAccrualRate(member, type, dateStr, cfg){
  var hire = member && member.hireDate ? _pdParse(String(member.hireDate).slice(0,10)) : null;
  if (!hire) return 0;
  if ((cfg.partTime||[]).indexOf(member.name) >= 0) return 0;
  if (type==='vacation'){
    var perYear = _leaveTierDays(hire, dateStr.slice(0,4)+'-01-01', cfg);
    if (!perYear) perYear = _leaveTierDays(hire, dateStr, cfg);
    return perYear * cfg.dayHours / 26;
  }
  if (type==='pto') return ((_pdParse(dateStr) - hire)/86400000) >= cfg.ptoWaitDays ? cfg.ptoHoursYear / 26 : 0;
  return 0;
}
function _leaveAccruedBetween(member, type, fromStr, toStr, cfg){
  // completed 14-day blocks since Jan 1 of toStr's year, between the two dates — each at ITS OWN rate (r332: it used
  // the end date's rate for every block, so passing an anniversary credited the new rate back to Jan 1)
  var y0 = _pdParse(toStr.slice(0,4)+'-01-01');
  function blocks(ds){ return Math.floor((_pdParse(ds) - y0)/(86400000*14)); }
  var b0 = Math.max(0, blocks(fromStr)), b1 = blocks(toStr), sum = 0;
  for (var k = b0+1; k <= b1; k++) sum += _leaveAccrualRate(member, type, _pd(new Date(y0.getTime() + k*14*86400000 - 86400000)), cfg);
  return Math.round(sum * 10) / 10;
}
function leaveUsedHours(allDays, techName, type, fromStr, toStr){
  var r = payrollDays(allDays, techName, fromStr, toStr), m = 0;
  r.counted.forEach(function(d){ var l=_wdLeave(d); m += (type==='vacation' ? l.vac : l.pto); });
  return Math.round(m/60*100)/100;
}
// → { balance, accrued, used, start, asOf, from, hireMissing }
function leaveBalance(allDays, member, type, dateStr, cfg, opts){
  cfg = cfg || payrollCfg(); opts = opts || {};
  var name = member && member.name, yearStart = dateStr.slice(0,4)+'-01-01';
  var st = (cfg.leaveStart||{})[name], start = 0, from = yearStart, carried = 0;
  if (st && st.asOf && st.asOf.slice(0,4)===dateStr.slice(0,4) && st.asOf<=dateStr){
    start = parseFloat(st[type]) || 0; from = st.asOf;   // a starting balance copied from ADP already includes any carryover
  } else if ((type==='vacation' ? cfg.rolloverVac : cfg.rolloverPto) && (opts._depth||0) < 15) {
    // r330: roll over ON → last year's ending balance carries in. OFF (TCSS) → it is forfeited and Jan 1 starts at 0.
    // Carry only from years ProBid can actually see: back to the year of the starting balance copied from ADP.
    // (Before that, leave used lives in ADP — chaining to the hire date would assume none was ever taken.)
    var py = String(+dateStr.slice(0,4)-1);
    var stY = st && st.asOf ? st.asOf.slice(0,4) : null;
    if (stY && py >= stY) {
      carried = leaveBalance(allDays, member, type, py+'-12-31', cfg, { excludeIds:opts.excludeIds, _depth:(opts._depth||0)+1 }).balance;
      start = carried;
    }
  }
  var accrued = (from===yearStart) ? _leaveAccruedBetween(member, type, yearStart, dateStr, cfg) : _leaveAccruedBetween(member, type, from, dateStr, cfg);
  // used: paid leave on/after the start point (a starting balance already reflects what was used before it)
  var usedTo = opts.usedThrough || (dateStr.slice(0,4)+'-12-31');
  var used = leaveUsedHours((allDays||[]).filter(function(d){ return !opts.excludeIds || !opts.excludeIds[d.id]; }), name, type, from, usedTo);
  var bal = Math.round((start + accrued - used)*100)/100;
  // r332: the year's bank = what they'll have earned by Dec 31 (management may advance up to it)
  var yEnd = dateStr.slice(0,4)+'-12-31';
  var bank = Math.round((start + _leaveAccruedBetween(member, type, from, yEnd, cfg))*100)/100;
  var partTime = !!(member && (cfg.partTime||[]).indexOf(member.name) >= 0);
  return { balance: Math.max(0, bal), raw: bal, accrued: accrued, used: used, start: start, carried: carried, bank: bank,
           bankLeft: Math.max(0, Math.round((bank - used)*100)/100), partTime: partTime,
           asOf: (from===yearStart?null:from), from: from, hireMissing: !partTime && !(member && member.hireDate) && !(st && st.asOf) };
}
// Spread a request over its scheduled workdays (company holidays skipped — they are holidays, not leave).
// Paid hours = min(requested hours, balance); each day gets up to dayHours; anything beyond is UNPAID.
// → { days:[{date, mins, paid}], paidMins, unpaidDays, workdays }
function planTimeOff(req, balanceHrs, cfg){
  cfg = cfg || payrollCfg();
  var from=req.startDate, to=req.endDate && req.endDate>=req.startDate ? req.endDate : req.startDate;
  var hols = companyHolidaysInRange(from, to, cfg), dates=[];
  for (var d=from; d<=to && dates.length<366; d=_pdAdd(d,1)) if (_isWorkday(d,cfg,hols)) dates.push(d);
  if (!dates.length) dates=[from];                                  // a request for a non-workday still gets its one day
  var dayMins = Math.round(cfg.dayHours*60);
  var requested = (req.hours!=null && req.hours!=='') ? Math.round(parseFloat(req.hours)*60) : dates.length*dayMins;
  if (dates.length===1 && requested>0) dayMins = requested;          // a single (or half) day keeps its own hours
  var payable = (req.type==='vacation' || req.type==='pto') ? Math.min(requested, Math.max(0, Math.round((balanceHrs||0)*60))) : 0;
  var out=[], left=payable, unpaid=0;
  dates.forEach(function(dt){
    var m = Math.min(dayMins, left); left -= m;
    out.push({ date:dt, mins:m, paid:m>0, partial:m>0 && m<dayMins });
    if (m<dayMins) unpaid++;
  });
  return { days:out, paidMins:payable, unpaidDays:unpaid, workdays:dates.length };
}

// Weekly OT for an arbitrary list of already-filtered day records (My Hours / summaries).
function weeklyOvertimeMins(days, cfg){
  cfg = cfg || payrollCfg();
  var byWeek={};
  var keys=_wdKeys(days||[]), seen={};
  (days||[]).forEach(function(d){
    var k=keys[d.id]; if (k && k.indexOf('id|')!==0){ if (seen[k] && (d.totalPaidMins||0)>0 && (seen[k].totalPaidMins||0)>0) return; seen[k]=d; }
    var w=workweekStartOf(d.date,cfg); byWeek[w]=(byWeek[w]||0)+_wdWorked(d);
  });
  var ot=0; Object.keys(byWeek).forEach(function(w){ ot+=Math.max(0, byWeek[w]-cfg.otWeeklyMins); });
  return ot;
}

if (typeof window!=='undefined'){
  window.payrollCfg=payrollCfg; window.companyHolidays=companyHolidays; window.companyHolidaysInRange=companyHolidaysInRange;
  window.isCompanyHoliday=isCompanyHoliday; window.payPeriodByOffset=payPeriodByOffset; window.workweekStartOf=workweekStartOf;
  window.payrollDays=payrollDays; window.holidayEligibility=holidayEligibility; window.computeTechPayroll=computeTechPayroll;
  window.weeklyOvertimeMins=weeklyOvertimeMins; window.PAYROLL_DEFAULTS=PAYROLL_DEFAULTS; window._pd=_pd; window._pyAskText=_pyAskText; window._pyChoice=_pyChoice;
  window.leaveBalance=leaveBalance; window.planTimeOff=planTimeOff; window.leaveUsedHours=leaveUsedHours; window._wdWorked=_wdWorked; window._wdLeave=_wdLeave;
}
if (typeof module!=='undefined' && module.exports){
  module.exports={ _pyProcessedDrift:_pyProcessedDrift, _leaveAccrualRate:_leaveAccrualRate, _leaveAccruedBetween:_leaveAccruedBetween, PAYROLL_DEFAULTS:PAYROLL_DEFAULTS, payrollCfg:payrollCfg, holidayActualDate:holidayActualDate, companyHolidays:companyHolidays,
    companyHolidaysInRange:companyHolidaysInRange, payPeriodByOffset:payPeriodByOffset, workweekStartOf:workweekStartOf,
    payrollDays:payrollDays, holidayEligibility:holidayEligibility, computeTechPayroll:computeTechPayroll, weeklyOvertimeMins:weeklyOvertimeMins,
    _pd:_pd, _pdAdd:_pdAdd, _wdShiftStart:_wdShiftStart, _wdKeys:_wdKeys, leaveBalance:leaveBalance, planTimeOff:planTimeOff, leaveUsedHours:leaveUsedHours, _wdWorked:_wdWorked, _wdLeave:_wdLeave };
}

// ============================================================
// r322 — PAYROLL UI: Settings → Time & Payroll, the Payroll tab, the weekly summary for payroll entry
// ============================================================
var _MTS_DOW=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
var _MTS_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
var _mtsHolidays=null;   // working copy while the settings page is open
function _pyEsc(s){ return (typeof escHtml==='function') ? escHtml(s==null?'':String(s)) : String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function _pyHrs(m){ return ((m||0)/60).toFixed(2); }
function _pyFmtDate(s){ try { return (typeof formatDate==='function') ? formatDate(s) : s; } catch(e){ return s; } }
function _pyCanEdit(){
  if (typeof _currentUser!=='undefined' && _currentUser && _currentUser.role==='owner') return true;
  // r619 (Joe 12/21): changing payroll settings is its own permission, "Payroll Settings" (default owner + back office),
  // the same key the database checks. Before r619 it followed "can see pay".
  return (typeof hasPermission==='function') ? hasPermission('settings.payroll') : false;
}
// In-app prompt (styled like showConfirm) — never the native prompt(), which freezes the page.
function _pyAskText(title, message, placeholder){
  return new Promise(function(resolve){
    var id='py-ask-modal', prev=document.getElementById(id); if(prev) prev.remove();
    var html='<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:460px">'+
      '<div class="modal-head"><h3>'+_pyEsc(title)+'</h3><button class="btn-icon" data-ac="cancel" aria-label="Close">&#x2715;</button></div>'+
      '<div class="modal-body"><div style="font-size:14px;color:#334155;line-height:1.5;margin-bottom:10px">'+_pyEsc(message).replace(/\n/g,'<br>')+'</div>'+
      '<input id="py-ask-input" type="text" placeholder="'+_pyEsc(placeholder||'')+'" style="width:100%;padding:8px 10px;border:1px solid #cfd8dc;border-radius:8px;font-size:14px">'+
      '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px"><button class="btn btn-outline" data-ac="cancel">Cancel</button><button class="btn btn-primary" data-ac="ok">OK</button></div></div></div></div>';
    document.body.insertAdjacentHTML('beforeend',html);
    var el=document.getElementById(id), inp=document.getElementById('py-ask-input'), done=false;
    function fin(ok){ if(done) return; done=true; var v=inp?inp.value:''; document.removeEventListener('keydown',onKey,true); el.remove(); resolve(ok? v : null); }
    function onKey(e){ if(e.key==='Escape'){ e.stopPropagation(); fin(false); } else if(e.key==='Enter'){ e.stopPropagation(); fin(true); } }
    el.addEventListener('click',function(e){ var b=e.target.closest?e.target.closest('[data-ac]'):null; if(b) fin(b.getAttribute('data-ac')==='ok'); });
    document.addEventListener('keydown',onKey,true);
    setTimeout(function(){ if(inp) inp.focus(); },40);
  });
}
// r332: in-app choice dialog — buttons [{key,label,cls}], resolves the chosen key or null (Esc / ✕ / Cancel)
function _pyChoice(title, message, buttons){
  return new Promise(function(resolve){
    var id='py-choice-modal', prev=document.getElementById(id); if(prev) prev.remove();
    var btns=(buttons||[]).map(function(b){ return '<button class="btn '+(b.cls||'btn-outline')+'" data-ck="'+_pyEsc(b.key)+'">'+_pyEsc(b.label)+'</button>'; }).join('');
    var html='<div class="modal-overlay open" id="'+id+'" style="z-index:100000" data-no-backdrop-close="1"><div class="modal-box" style="max-width:520px">'+
      '<div class="modal-head"><h3>'+_pyEsc(title)+'</h3><button class="btn-icon" data-ck="" aria-label="Close">&#x2715;</button></div>'+
      '<div class="modal-body"><div style="font-size:14px;color:#334155;line-height:1.5;margin-bottom:6px">'+_pyEsc(message).replace(/\n/g,'<br>')+'</div>'+
      '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;margin-top:18px"><button class="btn btn-outline" data-ck="">Cancel</button>'+btns+'</div></div></div></div>';
    document.body.insertAdjacentHTML('beforeend',html);
    var el=document.getElementById(id), done=false;
    function fin(k){ if(done) return; done=true; document.removeEventListener('keydown',onKey,true); el.remove(); resolve(k||null); }
    function onKey(e){ if(e.key==='Escape'){ e.stopPropagation(); fin(null); } }
    el.addEventListener('click',function(e){ var b=e.target.closest?e.target.closest('[data-ck]'):null; if(b) fin(b.getAttribute('data-ck')); });
    document.addEventListener('keydown',onKey,true);
  });
}
function _pyConfirm(msg, opts){ return (typeof showConfirm==='function') ? showConfirm(msg, opts||{}) : Promise.resolve(window.confirm(msg)); }
function _mtsRuleText(r){
  if (r.type==='fixed') return _MTS_MON[(r.month||1)-1]+' '+(r.day||1);
  if (r.type==='easter') return (r.offset===-2?'Friday before Easter':((r.offset||0)+' days from Easter'));
  if (r.type==='nth') return ((parseInt(r.n,10)===-1)?'Last':['','1st','2nd','3rd','4th','5th'][r.n||1])+' '+_MTS_DOW[r.weekday||0]+' of '+_MTS_MON[(r.month||1)-1];
  if (r.type==='date') return r.date||'';
  return '';
}
function _mtsHolRowHTML(r, i, ro){
  var dis = ro?' disabled':'';
  function sel(name, opts, val){ return '<select data-h="'+i+'" data-f="'+name+'" onchange="mtsHolChange(this)"'+dis+' style="padding:4px;border:1px solid #e0e7ef;border-radius:6px;font-size:12px">'+
      opts.map(function(o){ return '<option value="'+o[0]+'"'+(String(o[0])===String(val)?' selected':'')+'>'+o[1]+'</option>'; }).join('')+'</select>'; }
  var months=_MTS_MON.map(function(m,ix){ return [ix+1,m]; });
  var when='';
  if (r.type==='fixed') when=sel('month',months,r.month)+' '+sel('day',Array.from({length:31},function(_,k){return [k+1,k+1];}),r.day);
  else if (r.type==='nth') when=sel('n',[[1,'1st'],[2,'2nd'],[3,'3rd'],[4,'4th'],[-1,'Last']],r.n)+' '+sel('weekday',_MTS_DOW.map(function(d,ix){return [ix,d];}),r.weekday)+' of '+sel('month',months,r.month);
  else if (r.type==='easter') when='<input type="number" data-h="'+i+'" data-f="offset" value="'+(r.offset||0)+'" onchange="mtsHolChange(this)"'+dis+' style="width:60px;padding:4px;border:1px solid #e0e7ef;border-radius:6px"> days from Easter (−2 = Good Friday)';
  else if (r.type==='date') when='<input type="date" data-h="'+i+'" data-f="date" value="'+_pyEsc(r.date||'')+'" onchange="mtsHolChange(this)"'+dis+' style="padding:4px;border:1px solid #e0e7ef;border-radius:6px">';
  var y=new Date().getFullYear(), cfgPrev=_mtsCollect(true), nxt=[];
  // preview with the WHOLE list, so a weekend holiday that would collide with another one shows its real day
  var all=(_mtsHolidays||[]).map(function(x,ix){ return Object.assign({},x,{id:'__'+ix, observed: ix===i ? true : x.observed}); });
  [y,y+1].forEach(function(yy){ var h=companyHolidays(yy, Object.assign({},cfgPrev,{holidays:all})).find(function(z){ return z.id==='__'+i; }); if(h) nxt.push(_pyFmtDate(h.date)+(h.shifted?' (observed)':'')); });
  return '<tr style="border-bottom:1px solid #f0f4f8">'+
    '<td style="padding:6px;text-align:center"><input type="checkbox" data-h="'+i+'" data-f="observed" onchange="mtsHolChange(this)"'+(r.observed!==false?' checked':'')+dis+' title="Observed (day off)"></td>'+
    '<td style="padding:6px"><input data-h="'+i+'" data-f="name" value="'+_pyEsc(r.name||'')+'" onchange="mtsHolChange(this)"'+dis+' style="width:150px;padding:4px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px"></td>'+
    '<td style="padding:6px;white-space:nowrap">'+sel('type',[['fixed','Same date'],['nth','Nth weekday'],['easter','Easter-based'],['date','One-time date']],r.type)+' '+when+'</td>'+
    '<td style="padding:6px;text-align:center"><input type="checkbox" data-h="'+i+'" data-f="paid" onchange="mtsHolChange(this)"'+(r.paid!==false?' checked':'')+dis+'></td>'+
    '<td style="padding:6px"><input type="number" step="0.25" min="0" data-h="'+i+'" data-f="hours" value="'+(r.hours!=null&&r.hours!==''?r.hours:'')+'" placeholder="default" onchange="mtsHolChange(this)"'+dis+' style="width:70px;padding:4px;border:1px solid #e0e7ef;border-radius:6px"></td>'+
    '<td style="padding:6px;font-size:11px;color:#607d8b">'+nxt.join('<br>')+'</td>'+
    '<td style="padding:6px">'+(ro?'':'<button class="btn btn-outline btn-sm" onclick="mtsRemoveHoliday('+i+')" title="Remove">✕</button>')+'</td>'+
  '</tr>';
}
function renderMsTimeSettings(){
  var el=document.getElementById('ms-time-content'); if(!el) return;
  var c=payrollCfg(), ro=!_pyCanEdit();
  _mtsHolidays=JSON.parse(JSON.stringify(c.holidays));
  var dis=ro?' disabled':'';
  var team=(typeof DB!=='undefined' && DB.team)||[];
  function row(label, inner, help){ return '<div style="display:grid;grid-template-columns:230px 1fr;gap:12px;align-items:start;padding:8px 0;border-bottom:1px solid #f3f5f8">'+
      '<div style="font-weight:700;font-size:13px;color:#37474f;padding-top:6px">'+label+'</div><div>'+inner+(help?'<div style="font-size:11px;color:#78909c;margin-top:4px">'+help+'</div>':'')+'</div></div>'; }
  var inp='padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px';
  el.innerHTML=
    '<style>#ms-time-content input[type=checkbox]{width:16px!important;height:16px!important;min-width:0!important;margin:0 6px 0 0;vertical-align:middle;display:inline-block}'+
    '#ms-time-content select,#ms-time-content input[type=date],#ms-time-content input[type=time]{width:auto!important;display:inline-block}'+
    '#ms-time-content label{display:inline-flex;align-items:center}#ms-time-content .mts-col label{display:flex}</style>'+
    (ro?'<div style="background:#fff8e1;border:1px solid #ffe082;border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:12px;color:#8d6e00">View only — the owner or someone allowed to see pay can change these.</div>':'')+
    '<div style="font-size:12px;font-weight:700;color:#5e35b1;text-transform:uppercase;letter-spacing:.5px;margin:4px 0">Workweek, pay period & overtime</div>'+
    row('Workweek starts on','<select id="mts-wwstart" style="'+inp+'"'+dis+'>'+_MTS_DOW.map(function(d,i){ return '<option value="'+i+'"'+(i===c.workweekStart?' selected':'')+'>'+d+'</option>'; }).join('')+'</select>','Weekly overtime is counted inside each workweek. Federal law does not allow averaging two weeks.')+
    row('Pay period','<select id="mts-freq" style="'+inp+'"'+dis+'><option value="weekly"'+(c.periodFreq==='weekly'?' selected':'')+'>Weekly</option><option value="biweekly"'+(c.periodFreq==='biweekly'?' selected':'')+'>Every two weeks</option></select> starting <input type="date" id="mts-anchor" value="'+_pyEsc(c.periodAnchor)+'" style="'+inp+'"'+dis+'>','Any past date that began a pay period. It is snapped to the workweek start day so periods always hold whole workweeks. (Semi-monthly is not supported yet.)')+
    row('Scheduled workdays',_MTS_DOW.map(function(d,i){ return '<label style="margin-right:10px;font-size:13px;white-space:nowrap"><input type="checkbox" class="mts-wd" value="'+i+'"'+(c.workdays.indexOf(i)>=0?' checked':'')+dis+'> '+d.slice(0,3)+'</label>'; }).join(''),'Used to find "the workday before and after" a holiday.')+
    row('Overtime after','<input type="number" id="mts-ot" min="0" step="0.5" value="'+(c.otWeeklyMins/60)+'" style="'+inp+';width:80px"'+dis+'> hours worked per workweek<br><label style="font-size:13px"><input type="checkbox" id="mts-otleave"'+(c.otCountsLeave?' checked':'')+dis+'> <span>Count paid holiday / PTO / vacation hours toward overtime</span></label>','Off is the federal baseline: paid time off is not "hours worked", so a 32-hour week plus an 8-hour holiday has no overtime.')+
    '<div style="font-size:12px;font-weight:700;color:#5e35b1;text-transform:uppercase;letter-spacing:.5px;margin:16px 0 4px">Holidays</div>'+
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="background:#f0f4f8;font-size:11px;color:#546e7a;text-transform:uppercase">'+
      '<th style="padding:6px">Observed</th><th style="padding:6px;text-align:left">Holiday</th><th style="padding:6px;text-align:left">When</th><th style="padding:6px">Paid</th><th style="padding:6px;text-align:left">Hours</th><th style="padding:6px;text-align:left">Next dates</th><th></th></tr></thead>'+
      '<tbody id="mts-hol-body">'+_mtsHolidays.map(function(r,i){ return _mtsHolRowHTML(r,i,ro); }).join('')+'</tbody></table></div>'+
    (ro?'':'<button class="btn btn-outline btn-sm" style="margin-top:8px" onclick="mtsAddHoliday()">+ Add holiday</button>')+
    row('Holiday on a weekend','<select id="mts-weekend" style="'+inp+'"'+dis+'><option value="nearest"'+(c.holidayWeekend==='nearest'?' selected':'')+'>Saturday → observed Friday, Sunday → observed Monday</option><option value="skip"'+(c.holidayWeekend==='skip'?' selected':'')+'>Not observed (no day off, no holiday pay)</option></select>')+
    row('Default holiday hours','<input type="number" id="mts-holhrs" min="0" step="0.25" value="'+c.holidayHours+'" style="'+inp+';width:80px"'+dis+'> hours','Used when a holiday row leaves Hours blank.')+
    row('Holiday pay rule','<label style="font-size:13px;display:flex"><input type="checkbox" id="mts-adj"'+(c.holidayRequireAdjacent?' checked':'')+dis+'> <span>Must work the nearest scheduled workday <strong>before and after</strong> the holiday</span></label>'+
        '<label style="font-size:13px;display:flex;margin-top:4px"><input type="checkbox" id="mts-ptocounts"'+(c.holidayPtoCounts?' checked':'')+dis+'> Approved vacation / PTO on those days counts as being there</label>',
        'Weekends and other holidays are skipped when finding the day before/after. Someone allowed to process payroll can grant holiday pay to a person who misses the rule; the grant is recorded with their name.')+
    row('Automatic holiday pay for','<div class="mts-col" style="columns:2;font-size:13px">'+team.slice().sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); }).map(function(m){
        var on=c.holidayExclude.indexOf(m.name)<0;
        return '<label style="display:block;white-space:nowrap"><input type="checkbox" class="mts-holemp" value="'+_pyEsc(m.name)+'"'+(on?' checked':'')+dis+'> '+_pyEsc(m.name)+' <span style="color:#90a4ae;font-size:11px">'+_pyEsc(m.role||'')+'</span></label>'; }).join('')+'</div>',
        'Untick test accounts, subcontractors and anyone not eligible for paid holidays.')+
    '<div style="font-size:12px;font-weight:700;color:#5e35b1;text-transform:uppercase;letter-spacing:.5px;margin:16px 0 4px">Vacation & PTO</div>'+
    row('Paid day of leave','<input type="number" id="mts-dayhrs" min="1" max="24" step="0.5" value="'+c.dayHours+'" style="'+inp+';width:80px"'+dis+'> hours','A multi-day request is spread over its scheduled workdays at this many hours a day (holidays skipped). Days the balance does not cover are recorded as unpaid.')+
    row('Vacation by years of service','<div id="mts-tiers">'+c.vacTiers.slice().sort(function(a,b){return a.years-b.years;}).map(function(t){
        return '<div style="margin-bottom:4px">After <input type="number" class="mts-tier-y" min="0" step="0.5" value="'+t.years+'" style="'+inp+';width:64px"'+dis+'> years: <input type="number" class="mts-tier-d" min="0" step="0.5" value="'+t.days+'" style="'+inp+';width:64px"'+dis+'> days per year'+(ro?'':' <button class="btn btn-outline btn-sm" style="padding:1px 8px" onclick="this.parentNode.remove()">✕</button>')+'</div>'; }).join('')+'</div>'+
        (ro?'':'<button class="btn btn-outline btn-sm" onclick="mtsAddTier()">+ Add tier</button>'),'Earned every two weeks from Jan 1.')+
    row('Year end','<label style="display:block"><input type="checkbox" id="mts-rollvac"'+(c.rolloverVac?' checked':'')+dis+'> Roll over unused <strong>vacation</strong> into the next year</label>'+
        '<label style="display:block"><input type="checkbox" id="mts-rollpto"'+(c.rolloverPto?' checked':'')+dis+'> Roll over unused <strong>PTO</strong> into the next year</label>',
        'Unticked = unused hours are forfeited on Dec 31 and everyone starts the new year at 0 plus what they earn. Ticked = the Dec 31 balance carries over, counted from each person\'s starting balance below (earlier years are in ADP, so ProBid can\'t carry them).')+
    row('Smallest time-off block','<input type="number" id="mts-minleave" min="0.25" max="24" step="0.25" value="'+c.minLeaveHours+'" style="'+inp+';width:80px"'+dis+'> hours','The least vacation or PTO a person can request at once. A request with Hours left blank is the full workdays in its range.')+
    row('PTO','<input type="number" id="mts-ptoyr" min="0" step="1" value="'+c.ptoHoursYear+'" style="'+inp+';width:80px"'+dis+'> hours per year, after <input type="number" id="mts-ptowait" min="0" step="1" value="'+c.ptoWaitDays+'" style="'+inp+';width:70px"'+dis+'> days employed')+
    row('Starting balances','<div style="font-size:12px;color:#607d8b;margin-bottom:6px">Copy each person\'s current balance from ADP / the spreadsheet with the date it was true. ProBid adds what they earn after that date and subtracts paid leave recorded after it. Leave blank to calculate from the hire date and Jan 1.</div>'+
        '<div style="overflow-x:auto"><table style="border-collapse:collapse;font-size:12px"><thead><tr style="background:#f0f4f8;color:#546e7a;text-transform:uppercase;font-size:10px">'+
        '<th style="padding:5px 8px;text-align:left">Person</th><th style="padding:5px 8px;text-align:left">Hire date</th><th style="padding:5px 8px" title="Part-time people earn no vacation or PTO">Part-time</th><th style="padding:5px 8px">Vacation hrs</th><th style="padding:5px 8px">PTO hrs</th><th style="padding:5px 8px">As of</th><th style="padding:5px 8px;text-align:right">Earned today of this year\'s bank (vac / PTO)</th></tr></thead><tbody>'+
        team.slice().sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); }).map(function(m){
          var st=c.leaveStart[m.name]||{}, today=(typeof getTodayISO==='function')?getTodayISO():_pd(new Date());
          var bv=leaveBalance(DB.workDays||[],m,'vacation',today,c), bp=leaveBalance(DB.workDays||[],m,'pto',today,c);
          return '<tr class="mts-ls" data-name="'+_pyEsc(m.name)+'" style="border-bottom:1px solid #f0f4f8"><td style="padding:4px 8px;white-space:nowrap">'+_pyEsc(m.name)+'</td>'+
            '<td style="padding:4px 8px;white-space:nowrap">'+(m.hireDate?_pyFmtDate(String(m.hireDate).slice(0,10)):'<span style="color:#c62828">missing</span>')+'</td>'+
            '<td style="padding:4px 8px;text-align:center"><input type="checkbox" class="mts-ls-pt"'+((c.partTime||[]).indexOf(m.name)>=0?' checked':'')+dis+'></td>'+
            '<td style="padding:4px 8px"><input type="number" step="0.25" class="mts-ls-v" value="'+(st.vacation!=null?st.vacation:'')+'" style="'+inp+';width:70px"'+dis+'></td>'+
            '<td style="padding:4px 8px"><input type="number" step="0.25" class="mts-ls-p" value="'+(st.pto!=null?st.pto:'')+'" style="'+inp+';width:70px"'+dis+'></td>'+
            '<td style="padding:4px 8px"><input type="date" class="mts-ls-d" value="'+_pyEsc(st.asOf||'')+'" style="'+inp+'"'+dis+'></td>'+
            '<td style="padding:4px 8px;text-align:right;white-space:nowrap">'+(bv.partTime?'<span style="color:#90a4ae">part-time</span>':bv.raw+' of '+bv.bank+' / '+bp.raw+' of '+bp.bank)+(bv.hireMissing?' <span style="color:#c62828" title="No hire date and no starting balance">⚠</span>':'')+'</td></tr>';
        }).join('')+'</tbody></table></div>','Hire dates are edited in Team.')+
    '<div style="font-size:12px;font-weight:700;color:#5e35b1;text-transform:uppercase;letter-spacing:.5px;margin:16px 0 4px">Time clock</div>'+
    row('End-of-day reminder','<input type="time" id="mts-eod" value="'+_pyEsc(c.eodReminder)+'" style="'+inp+'"'+dis+'>','Clocked-in users get a "don\'t forget to clock out" reminder at this time.')+
    row('Remind to pick a job after','<input type="number" id="mts-basepick" min="0" max="240" step="5" value="'+_pyEsc(c.basePickMins)+'" style="'+inp+';width:80px"'+dis+'> minutes at base','After Start Day the clock runs at the shop on purpose; if the person still hasn\'t picked a job or Work at the Office after this long, a bar on their phone asks them to. 0 = off.')+
        row('Remind only after','<input type="number" id="mts-eodmin" min="0" max="24" step="0.5" value="'+_pyEsc(c.eodMinHours)+'" style="'+inp+';width:80px"'+dis+'> hours on the clock','The reminder skips anyone on the clock less than this, and anyone who clocked in after the reminder time (a late shift). 0 = remind everyone who clocked in earlier.')+
    row('Absence late after','<input type="time" id="mts-abslate" value="'+_pyEsc(c.absenceLateAfter)+'" style="'+inp+'"'+dis+'>','A "can\'t make it in" report sent after this time is marked a late notice (the alert says so).')+
    row('Company time zone','<input type="text" id="mts-tz" value="'+_pyEsc(c.timeZone||'')+'" placeholder="'+_pyEsc(_mtsDeviceTZ())+'" list="mts-tz-list" style="'+inp+';width:220px"'+dis+'><datalist id="mts-tz-list">'+['America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','Pacific/Honolulu'].map(function(z){ return '<option value="'+z+'">'; }).join('')+'</datalist>','Used for the morning "you haven\'t clocked in" reminder, which is sent by the server even when the app is closed. Blank = this device\'s time zone.')+
    row('Still clocked in alert','<input type="time" id="mts-still" value="'+_pyEsc(c.stillClockedIn||'')+'" style="'+inp+'"'+dis+'>','Anyone still clocked in at this time gets a text and a bell — sent by the server even when the app is closed. Next time they open ProBid it asks what time they left. Leave blank to turn it off.')+
    row('Doesn\'t use the time clock','<div class="mts-col" style="columns:2;font-size:13px">'+team.slice().sort(function(a,b){ return (a.name||'').localeCompare(b.name||''); }).map(function(m){
        var on=c.noClock.indexOf(m.name)>=0;
        return '<label style="display:block;white-space:nowrap"><input type="checkbox" class="mts-noclock" value="'+_pyEsc(m.name)+'"'+(on?' checked':'')+dis+'> '+_pyEsc(m.name)+' <span style="color:#90a4ae;font-size:11px">'+_pyEsc(m.role||'')+'</span></label>'; }).join('')+'</div>',
        'Tick owners and salaried people who don\'t clock in. They never show as "No clock-in" in Exceptions, and get no "you haven\'t clocked in" reminder or office alert. They can still clock in if they want to.')+
    row('Forgotten clock-out cap','<input type="number" id="mts-autostop" min="1" max="24" step="1" value="'+c.autoStopHours+'" style="'+inp+';width:80px"'+dis+'> hours','A shift left running longer than this is cut off at this length and flagged for the office.')+
    (ro?'':'<div style="margin-top:14px;font-size:12px;color:#78909c">Saved with <b>💾 Save Settings</b> at the top or bottom of the page.</div>');   // r401: one Save Settings
}
function _mtsDeviceTZ(){ try{ return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'; }catch(e){ return 'America/New_York'; } }
function _mtsValidTZ(z){ if (!z) return false; try{ new Intl.DateTimeFormat('en-US',{timeZone:z}); return true; }catch(e){ return false; } }
function _mtsCollect(silent){
  function v(id,d){ var e=(typeof document!=='undefined')&&document.getElementById(id); return e? e.value : d; }
  function ck(id,d){ var e=(typeof document!=='undefined')&&document.getElementById(id); return e? !!e.checked : d; }
  var c=payrollCfg();
  var out={
    workweekStart: parseInt(v('mts-wwstart',c.workweekStart),10),
    periodFreq: v('mts-freq',c.periodFreq)==='weekly'?'weekly':'biweekly',
    periodAnchor: v('mts-anchor',c.periodAnchor)||c.periodAnchor,
    workdays: (typeof document!=='undefined' && document.querySelector && document.querySelector('.mts-wd')) ? Array.prototype.slice.call(document.querySelectorAll('.mts-wd')).filter(function(x){return x.checked;}).map(function(x){return parseInt(x.value,10);}) : c.workdays,
    otWeeklyMins: Math.round((parseFloat(v('mts-ot',c.otWeeklyMins/60))||40)*60),
    otCountsLeave: ck('mts-otleave',c.otCountsLeave),
    holidayWeekend: v('mts-weekend',c.holidayWeekend)==='skip'?'skip':'nearest',
    holidayHours: parseFloat(v('mts-holhrs',c.holidayHours))||0,
    holidayRequireAdjacent: ck('mts-adj',c.holidayRequireAdjacent),
    holidayPtoCounts: ck('mts-ptocounts',c.holidayPtoCounts),
    holidayExclude: (typeof document!=='undefined' && document.querySelector && document.querySelector('.mts-holemp')) ? Array.prototype.slice.call(document.querySelectorAll('.mts-holemp')).filter(function(x){return !x.checked;}).map(function(x){return x.value;}) : c.holidayExclude,
    eodReminder: v('mts-eod',c.eodReminder)||'16:45',
    basePickMins: (function(x){ x=parseFloat(x); return isNaN(x) ? 30 : Math.max(0, Math.min(240, x)); })(v('mts-basepick', c.basePickMins)),
    eodMinHours: (function(x){ x=parseFloat(x); return isNaN(x) ? 6 : Math.max(0, Math.min(24, x)); })(v('mts-eodmin', c.eodMinHours)),
    absenceLateAfter: v('mts-abslate',c.absenceLateAfter)||'05:30',
    autoStopHours: Math.max(1, Math.min(24, parseFloat(v('mts-autostop',c.autoStopHours))||24)),
    noClock: (typeof document!=='undefined' && document.querySelector && document.querySelector('.mts-noclock')) ? Array.prototype.slice.call(document.querySelectorAll('.mts-noclock')).filter(function(x){return x.checked;}).map(function(x){return x.value;}) : c.noClock,   // r506
    stillClockedIn: (function(){ var x=String(v('mts-still',c.stillClockedIn)||'').trim(); return /^\d{1,2}:\d{2}$/.test(x) ? x : ''; })(),   // r502: blank = off
    holidays: _mtsHolidays || c.holidays,
    dayHours: Math.max(1, parseFloat(v('mts-dayhrs',c.dayHours))||8),
    ptoHoursYear: Math.max(0, parseFloat(v('mts-ptoyr',c.ptoHoursYear))||0),
    ptoWaitDays: Math.max(0, parseInt(v('mts-ptowait',c.ptoWaitDays),10)||0),
    rolloverVac: ck('mts-rollvac',c.rolloverVac), rolloverPto: ck('mts-rollpto',c.rolloverPto),
    minLeaveHours: (function(){ var x=parseFloat(v('mts-minleave',c.minLeaveHours)); return isNaN(x)||x<0 ? c.minLeaveHours : x; })(),
    partTime: c.partTime,
    vacTiers: c.vacTiers, leaveStart: c.leaveStart,
    clockStart: c.clockStart,   // GPS step 4: set in Team → Edit — carried through a Time & Payroll save
    timeZone: (function(){ var z=String(v('mts-tz',c.timeZone)||'').trim(); return _mtsValidTZ(z) ? z : (_mtsValidTZ(c.timeZone) ? c.timeZone : _mtsDeviceTZ()); })()
  };
  // r453: the server's clock check skips holidays — it gets the observed dates (this year + 3) worked out here from the rules
  try {
    var _hc=Object.assign({}, c, out), _y0=new Date().getFullYear(), _od=[];
    for (var _yy=_y0; _yy<=_y0+3; _yy++) companyHolidays(_yy, _hc).forEach(function(h){ if (_od.indexOf(h.date)<0) _od.push(h.date); });
    out.observedHolidays=_od.sort();
  } catch(e){ out.observedHolidays=c.observedHolidays||[]; }
  if (typeof document!=='undefined' && document.getElementById && document.getElementById('mts-tiers')){
    var ys=document.querySelectorAll('.mts-tier-y'), ds=document.querySelectorAll('.mts-tier-d'), t=[];
    for (var i=0;i<ys.length;i++){ var yy=parseFloat(ys[i].value), dd=parseFloat(ds[i].value); if(!isNaN(yy) && !isNaN(dd)) t.push({years:yy,days:dd}); }
    out.vacTiers=t.sort(function(a,b){ return a.years-b.years; });
    var ls={}; Array.prototype.slice.call(document.querySelectorAll('.mts-ls')).forEach(function(tr){
      var n=tr.getAttribute('data-name'), vv=tr.querySelector('.mts-ls-v').value, pp=tr.querySelector('.mts-ls-p').value, dt=tr.querySelector('.mts-ls-d').value;
      if (dt && (vv!=='' || pp!=='')) ls[n]={ asOf:dt, vacation:vv===''?0:parseFloat(vv), pto:pp===''?0:parseFloat(pp) };
    });
    out.leaveStart=ls;
    var pt=[]; Array.prototype.slice.call(document.querySelectorAll('.mts-ls')).forEach(function(tr){ var x=tr.querySelector('.mts-ls-pt'); if (x && x.checked) pt.push(tr.getAttribute('data-name')); });
    out.partTime=pt;   // r332
  }
  return out;
}
function mtsHolChange(elm){
  var i=parseInt(elm.getAttribute('data-h'),10), f=elm.getAttribute('data-f'); var r=_mtsHolidays[i]; if(!r) return;
  if (elm.type==='checkbox') r[f]=!!elm.checked;
  else if (f==='name' || f==='date') r[f]=elm.value;
  else if (f==='type'){ r.type=elm.value; if(r.type==='fixed'){ r.month=r.month||1; r.day=r.day||1; } if(r.type==='nth'){ r.month=r.month||1; r.weekday=(r.weekday!=null?r.weekday:1); r.n=r.n||1; } if(r.type==='easter'){ r.offset=(r.offset!=null?r.offset:-2); } }
  else if (f==='hours') r.hours = elm.value==='' ? null : parseFloat(elm.value);
  else r[f]=parseInt(elm.value,10);
  var body=document.getElementById('mts-hol-body'); if(body) body.innerHTML=_mtsHolidays.map(function(x,ix){ return _mtsHolRowHTML(x,ix,false); }).join('');
}
function mtsAddTier(){ var box=document.getElementById('mts-tiers'); if(!box) return; var d=document.createElement('div'); d.style.marginBottom='4px';
  var inp='padding:6px 8px;border:1px solid #e0e7ef;border-radius:6px;font-size:13px';
  d.innerHTML='After <input type="number" class="mts-tier-y" min="0" step="0.5" value="" style="'+inp+';width:64px"> years: <input type="number" class="mts-tier-d" min="0" step="0.5" value="" style="'+inp+';width:64px"> days per year <button class="btn btn-outline btn-sm" style="padding:1px 8px" onclick="this.parentNode.remove()">✕</button>';
  box.appendChild(d); }
function mtsAddHoliday(){ _mtsHolidays.push({ id:'h-'+Date.now(), name:'New holiday', type:'fixed', month:1, day:1, paid:true, observed:true });
  var body=document.getElementById('mts-hol-body'); if(body) body.innerHTML=_mtsHolidays.map(function(x,ix){ return _mtsHolRowHTML(x,ix,false); }).join(''); }
async function mtsRemoveHoliday(i){ if(!(await _pyConfirm('Remove "'+(_mtsHolidays[i]&&_mtsHolidays[i].name)+'" from the holiday list? (Takes effect when you save.)',{title:'Remove holiday',okLabel:'Remove',danger:true}))) return; _mtsHolidays.splice(i,1);
  var body=document.getElementById('mts-hol-body'); if(body) body.innerHTML=_mtsHolidays.map(function(x,ix){ return _mtsHolRowHTML(x,ix,false); }).join(''); }
function saveMsTimeSettings(){
  if (!_pyCanEdit()){ showToast('You need the Payroll Settings permission to change these','error'); return; }
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open on another device — reload before saving.','error'); return; }
  var next=_mtsCollect();
  if (!next.workdays.length){ showToast('Pick at least one scheduled workday','error'); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.periodAnchor)){ showToast('Enter a pay period start date','error'); return; }
  var _noDate=Array.prototype.slice.call(document.querySelectorAll('.mts-ls')).filter(function(tr){ return !tr.querySelector('.mts-ls-d').value && (tr.querySelector('.mts-ls-v').value!=='' || tr.querySelector('.mts-ls-p').value!==''); });
  if (_noDate.length){ showToast('Add the "as of" date for '+_noDate[0].getAttribute('data-name')+'\'s starting balance','error'); return; }
  var prev=(DB.settings&&DB.settings.payroll)||null;
  DB.settings=Object.assign({}, DB.settings, { payroll: next });
  saveDB();
  if (typeof _pushSettingsToSupabase==='function') _pushSettingsToSupabase();
  if (typeof auditLog==='function') auditLog('payroll_settings_changed','setting','payroll',{old:prev,new:next,note:'Time & Payroll settings saved'});
  if (typeof scheduleEodReminder==='function' && typeof _clockState!=='undefined' && _clockState.status!=='out') scheduleEodReminder();
  renderMsTimeSettings();
  showToast('Time & Payroll settings saved','success');
}

// ── Payroll tab ───────────────────────────────────────────────────────────
function _pyPeriod(){
  var sel=document.getElementById('payroll-period-select');
  var off=sel ? ({current:0,prev1:1,prev2:2}[sel.value]||0) : 0;
  return payPeriodByOffset(off);
}
// r327: what changed since a person was marked processed (the log keeps the totals that were entered).
// Older log rows without totals can't be compared → [].
function _pyProcessedDrift(log, T){
  if (!log || log.regMins===undefined || !T) return [];
  var out=[], lab={regMins:'Regular',otMins:'Overtime',holMins:'Holiday',ptoMins:'PTO',vacMins:'Vacation'};
  Object.keys(lab).forEach(function(k){ var was=log[k]||0, now=T[k]||0; if (Math.abs(was-now)>=1) out.push(lab[k]+' '+_pyHrs(was)+' → '+_pyHrs(now)+' h'); });
  return out;
}
function _pyProcessed(techName, p){
  var log=(DB.payrollLog||[]).filter(function(x){ return x && x.tech===techName; });
  var exact=log.filter(function(x){ return x.ppStart===p.startStr && x.ppEnd===p.endStr; }).slice(-1)[0];
  if (exact) return exact;
  // r337: a period processed under a DIFFERENT pay-period setting (e.g. two-week Nov 23–Dec 6, now weekly Nov 23–29)
  // still counts — those days are sealed by date. Before r337 the card showed "not processed" and allowed processing
  // the same days again. Marked `other` so the totals comparison (a different date range) is not shown.
  var ov=log.filter(function(x){ return x.ppStart<=p.endStr && x.ppEnd>=p.startStr; }).slice(-1)[0];
  if (!ov) return null;
  var o={}; Object.keys(ov).forEach(function(k){ o[k]=ov[k]; }); o.other=true; return o;
}
function _pyTechList(p){
  var names={};
  (DB.team||[]).forEach(function(m){ if(m && m.name) names[m.name]=m; });
  (DB.workDays||[]).forEach(function(d){ if (d && d.techName && d.date>=p.startStr && d.date<=p.endStr && !names[d.techName]) names[d.techName]={name:d.techName,rate:0}; });
  return Object.keys(names).sort().map(function(n){ return names[n]; });
}
// r398 — REFERRAL BONUSES in payroll (Joe 2026-12-06: "automated … so people don't have to work hard to reconcile").
// payroll_referral_bonuses(period end) = each person's UNPAID, not-taken-back bonuses earned on or before the period's last
// day. Matched to a payroll person by login email first, then exact name — never guessed; a bonus that matches nobody is
// listed as a warning instead. Mark Processed marks exactly those bonuses paid (payroll_mark_bonuses_paid).
var _pyBon = { end: null, rows: [], loading: false, err: null };
async function _pyBonusLoad(p){
  if (typeof _sb === 'undefined' || !_sb) return;
  _pyBon.loading = true; _pyBon.end = p.endStr;
  try {
    var r = await _sb.rpc('payroll_referral_bonuses', { p_to: p.endStr });
    _pyBon.rows = r.error ? [] : (r.data || []); _pyBon.err = r.error ? (r.error.message || 'error') : null;
  } catch(e){ _pyBon.rows = []; _pyBon.err = String(e && e.message || e); }
  _pyBon.loading = false;
  if (typeof renderPayrollTab === 'function') renderPayrollTab();
}
function _pyBonusFor(m){
  if (!m || _pyBon.end == null) return null;
  var em = String(m.email || '').trim().toLowerCase(), nm = String(m.name || '').trim().toLowerCase();
  return _pyBon.rows.find(function(b){ return em && b.tech_email && String(b.tech_email).toLowerCase() === em; })
      || _pyBon.rows.find(function(b){ return nm && String(b.tech_name || '').trim().toLowerCase() === nm; }) || null;
}
function _pyUSD(n){ n = Number(n) || 0; return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
// Everything the Payroll tab, the weekly summary and the export need, for one period.
function buildPayroll(p, cfg, today){
  cfg=cfg||payrollCfg(); p=p||payPeriodByOffset(0,cfg,today);
  var flags=(DB.lunchFlags||[]).filter(function(f){ return f.status==='pending_review' && f.date>=p.startStr && f.date<=p.endStr; });
  return _pyTechList(p).map(function(m){
    var r=computeTechPayroll(DB.workDays||[], m.name, p, cfg, today);
    r.rate=parseFloat(m.rate)||0; r.member=m;
    r.lunchFlags=flags.filter(function(f){ return f.techName===m.name; });
    // approved time off / granted holidays are already approvals — only worked days need the office's approve & lock
    r.unlocked=r.days.filter(function(d){ return (d.totalPaidMins||0)>0 && !d.dayLocked && !(d.approved && (d.dayType==='vacation'||d.dayType==='pto'||d.dayType==='holiday')); });
    r.blockingDups=r.dupGroups.filter(function(g){ return g.kind==='shift'; });
    r.processed=_pyProcessed(m.name,p);
    r.bonus=(_pyBon.end===p.endStr) ? _pyBonusFor(m) : null;   // r398
    // someone with no hours at all in the period (an unused / test account) is left off the list — unless a bonus is due
    var T=r.totals; r.hasData = (T.workedMins+T.vacMins+T.ptoMins+T.holMins)>0 || r.dupGroups.length>0 || !!r.bonus;
    r.blocked = r.lunchFlags.length>0 || r.blockingDups.length>0 || r.unlocked.length>0;
    // r620: a referral bonus is money — someone who can't see pay can't put it on the paycheck, so they can't process this one
    r.needsPayViewer = !!r.bonus && !(typeof _canViewPay==='function' && _canViewPay());
    return r;
  }).filter(function(r){ return r.hasData; });
}
function renderPayrollTab(){
  var el=document.getElementById('ts-payroll-content'); if(!el) return;
  var lockEl=document.getElementById('ts-payroll-lock-warning');
  if (typeof geoFetchFlags==='function') geoFetchFlags();   // GPS step 3: redraws when the flagged punches arrive (throttled)
  // r620 (Joe 12/21): payroll WORK (hours, processing, exports of hours) = the payroll permissions; MONEY (rates, estimated pay,
  // bonus amounts) = owners + "Sees pay" only. Back office can run payroll without seeing what anyone makes.
  var canView=(typeof _canWorkPayroll==='function') ? _canWorkPayroll() : false;
  var canMoney=(typeof _canViewPay==='function') ? _canViewPay() : false;
  if (!canView){ el.innerHTML='<div style="color:#90a4ae;padding:20px;text-align:center">You do not have permission to view payroll.</div>'; return; }
  var pxBtn=document.getElementById('ts-payroll-export-btn');
  var canExport=(typeof hasPermission!=='function' || hasPermission('payroll.export'));
  if (pxBtn) pxBtn.style.display=canExport?'':'none';
  var canProcess=(typeof hasPermission!=='function' || hasPermission('payroll.process'));
  var canCorrect=(typeof hasPermission!=='function' || hasPermission('time.correct'));
  var cfg=payrollCfg(), p=_pyPeriod();
  if (_pyBon.end !== p.endStr && !_pyBon.loading) _pyBonusLoad(p);   // r398: fetch, then this redraws
  var list=buildPayroll(p,cfg);
  var _bonMatched = list.map(function(r){ return r.bonus; }).filter(Boolean);
  var _bonOrphans = (_pyBon.end===p.endStr ? _pyBon.rows : []).filter(function(b){ return _bonMatched.indexOf(b) < 0; });
  // r327: blocking is per person — name who is held up instead of saying payroll as a whole can't be processed
  if (lockEl){
    var _fl = list.filter(function(r){ return r.lunchFlags.length && !r.processed; }).map(function(r){ return r.name; });
    lockEl.style.display = _fl.length ? 'block' : 'none';
    if (_fl.length) lockEl.innerHTML = '🔒 '+_pyEsc(_fl.join(', '))+' can’t be processed until '+(_fl.length>1?'their':'the')+' lunch flag'+(_fl.length>1?'s are':' is')+' resolved in the ⚠ Exceptions tab. Everyone else can be processed.';
  }
  var head='<div style="font-size:12px;color:#546e7a;margin-bottom:6px"><strong>'+_pyFmtDate(p.startStr)+' — '+_pyFmtDate(p.endStr)+'</strong> · workweek starts '+_MTS_DOW[cfg.workweekStart]+
    ' · overtime after '+(cfg.otWeeklyMins/60)+' h worked per workweek'+(cfg.otCountsLeave?' (paid leave counts)':'')+
    ' · <a href="#" onclick="location.hash=\'#/settings\';setTimeout(function(){if(typeof switchMsTab===\'function\')switchMsTab(\'time\');},400);return false;">Time & Payroll settings</a></div>'+
    (canExport?'<div style="display:flex;gap:8px;margin-bottom:12px"><button class="btn btn-outline btn-sm" onclick="printPayrollWeekly()">🖨 Weekly summary (for payroll entry)</button><button class="btn btn-outline btn-sm" onclick="exportPayrollWeeklyCSV()">⬇ Weekly summary CSV</button></div>':'')+
    (_pyBon.err?'<div class="py-issue py-info" style="font-size:12px;padding:5px 8px;border-radius:6px;margin-bottom:8px;background:#fff8e1;color:#795548">ℹ Referral bonuses could not be loaded ('+_pyEsc(_pyBon.err)+') — reload before marking anyone processed.</div>':'')+
    _bonOrphans.map(function(b){ return '<div style="font-size:12px;padding:6px 8px;border-radius:6px;margin-bottom:8px;background:#ffebee;color:#b71c1c">⚠ '+_pyEsc(b.tech_name||'Someone')+' has '+(canMoney&&b.total!=null?_pyUSD(b.total)+' in ':'')+'referral bonuses ('+b.n+') but isn\'t matched to anyone on this payroll list (their team record\'s name or email doesn\'t match their login). Fix the team record so it is paid with their payroll.</div>'; }).join('');
  if (!list.length){ el.innerHTML=head+'<div style="color:#90a4ae;padding:20px;text-align:center">No hours or holidays in this pay period.</div>'; return; }
  el.innerHTML=head+list.map(function(r){
    var T=r.totals, rate=r.rate;
    var pay=(T.regMins/60*rate)+(T.otMins/60*rate*1.5)+((T.vacMins+T.ptoMins+T.holMins)/60*rate);
    var q=function(s){ return _pyEsc(s).replace(/'/g,"\\'"); };
    var wkRows=r.weeks.map(function(w){
      return '<tr><td style="padding:4px 8px">'+_pyFmtDate(w.start)+' – '+_pyFmtDate(w.end)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(w.regMins)+'</td>'+
        '<td style="padding:4px 8px;text-align:right;'+(w.otMins?'color:#e65100;font-weight:700':'')+'">'+_pyHrs(w.otMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(w.holMins)+'</td>'+
        '<td style="padding:4px 8px;text-align:right">'+_pyHrs(w.ptoMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(w.vacMins)+'</td>'+
        '<td style="padding:4px 8px;text-align:right;font-weight:700">'+_pyHrs(w.regMins+w.otMins+w.holMins+w.ptoMins+w.vacMins)+'</td></tr>';
    }).join('');
    var issues=[];
    r.lunchFlags.forEach(function(f){ issues.push('<div class="py-issue py-block">⛔ Lunch flag on '+_pyFmtDate(f.date)+' — resolve it in the ⚠ Exceptions tab.</div>'); });
    r.dupGroups.forEach(function(g){
      issues.push('<div class="py-issue '+(g.kind==='shift'?'py-block':'py-info')+'">'+(g.kind==='shift'?'⛔ The same shift was saved '+g.records.length+' times':'ℹ The same time off was recorded '+g.records.length+' times')+' on '+_pyFmtDate(g.date)+' — counted once ('+_pyHrs(g.kept.totalPaidMins)+' h). '+
        (canCorrect ? 'Keep: '+g.records.map(function(d){ return '<button class="btn btn-outline btn-sm" style="padding:1px 8px;font-size:11px" onclick="payrollKeepRecord(\''+q(r.name)+'\',\''+q(d.id)+'\',\''+q(g.key)+'\')">'+_pyHrs(d.totalPaidMins)+' h</button>'; }).join(' ')+' (the others are set to 0 h with an audit note)' : 'Someone allowed to correct time must pick which one to keep.')+'</div>');
    });
    // r535: a forgotten or runaway clock is visible here too (Exceptions only looks back a week or two; Story 5)
    (r.days||[]).forEach(function(d){
      if (!d || !((d.totalPaidMins||0)>0) || d.dayLocked) return;   // r538: once the office has locked the day it has been checked
      if (d.autoStopped) issues.push('<div class="py-issue py-info">⚠ '+_pyFmtDate(d.date)+' — the clock ran past '+(cfg.autoStopHours||24)+' h and was cut off ('+_pyHrs(d.totalPaidMins)+' h paid that day). Check the real hours in All Timesheets before approving.</div>');
      else if (d.forgotOut && !d.approved){
        var _fe=new Date(d.forgotOut.endAt||''), _ft=isNaN(_fe)?'':_fe.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
        issues.push('<div class="py-issue py-info">🕘 '+_pyFmtDate(d.date)+' — forgot to clock out; said they left at '+_pyEsc(_ft)+' ('+_pyHrs(d.totalPaidMins)+' h). Approving the day accepts that time.</div>');
      }
    });
    // GPS step 3: punches the server judged away from the job site / office, not yet reviewed (days approved/locked drop off)
    if (typeof geoOpenFlags==='function'){
      var _gf = geoOpenFlags(r.name, p.startStr, p.endStr), _go = _gf.filter(function(ev){ return ev.geo_result==='outside'; }).length;
      if (_gf.length) issues.push('<div class="py-issue py-info">📍 '+(_go ? _go+' punch'+(_go>1?'es':'')+' outside the job site' : '')+
        (_gf.length>_go ? (_go?' · ':'')+(_gf.length-_go)+' with a weak or missing location' : '')+' — see the ⚠ Exceptions tab.</div>');
    }
    r.holidays.forEach(function(h){
      var e=h.elig, nm=_pyEsc(h.hol.name)+' ('+_pyFmtDate(h.hol.date)+')';
      if (e.status==='paid') issues.push('<div class="py-issue py-ok">🎉 '+nm+' — '+_pyHrs(e.mins)+' h holiday pay'+(cfg.holidayRequireAdjacent?' (present '+_pyFmtDate(e.before)+' and '+_pyFmtDate(e.after)+(cfg.holidayPtoCounts?' — worked or approved leave':'')+')':'')+'</div>');
      else if (e.status==='granted') issues.push('<div class="py-issue py-ok">🎉 '+nm+' — holiday pay recorded'+(e.record&&e.record.approvedBy?' by '+_pyEsc(e.record.approvedBy):'')+'</div>');
      else if (e.status==='ineligible') issues.push('<div class="py-issue py-info">🚫 '+nm+' — no holiday pay: no hours on '+e.missing.map(_pyFmtDate).join(' and ')+'.'+(canProcess?' <button class="btn btn-outline btn-sm" style="padding:1px 8px;font-size:11px" onclick="payrollGrantHoliday(\''+q(r.name)+'\',\''+h.hol.date+'\',\''+q(h.hol.name)+'\','+Math.round((h.hol.hours||0)*60)+')">Grant holiday pay</button>':'')+'</div>');
      else if (e.status==='pending') issues.push('<div class="py-issue py-info">⏳ '+nm+' — holiday pay waits until '+_pyFmtDate(e.after)+' is worked.'+(canProcess?' <button class="btn btn-outline btn-sm" style="padding:1px 8px;font-size:11px" onclick="payrollGrantHoliday(\''+q(r.name)+'\',\''+h.hol.date+'\',\''+q(h.hol.name)+'\','+Math.round((h.hol.hours||0)*60)+')">Grant now</button>':'')+'</div>');
    });
    if (r.bonus && !canMoney) issues.push('<div class="py-issue py-block">💡 Referral bonus due ('+r.bonus.n+' lead'+(r.bonus.n>1?'s':'')+'). The amount is visible only to people who see pay — one of them adds it and marks this paycheck processed.</div>');
    else if (r.bonus) issues.push('<div class="py-issue py-ok">💡 Referral bonus: <strong>'+_pyUSD(r.bonus.total)+'</strong> ('+r.bonus.n+' lead'+(r.bonus.n>1?'s':'')+') — add it to this paycheck.'+(r.processed?' It was earned after this period was processed, so it will be marked paid with the next pay period.':' Marked paid when you mark this person processed.')+'</div>');
    if (r.unlocked.length) issues.push('<div class="py-issue py-block">⛔ '+r.unlocked.length+' day'+(r.unlocked.length>1?'s':'')+' not yet approved & locked.'+(canCorrect?' <button class="btn btn-outline btn-sm" style="padding:1px 8px;font-size:11px" onclick="payrollLockAllFor(\''+q(r.name)+'\')">Approve & lock all '+r.unlocked.length+'</button>':'')+' Review them in All Timesheets first.</div>');
    var action='';
    if (r.processed){
      action='<div style="margin-top:10px;font-size:12px;color:#2e7d32;font-weight:700">✓ Processed by '+_pyEsc(r.processed.processedBy||'')+' on '+_pyFmtDate((typeof coDayOf==='function') ? coDayOf(r.processed.processedAt) : String(r.processed.processedAt||'').slice(0,10))+
        (r.processed.other ? ' <span style="font-weight:400;color:#546e7a">(as part of the pay period '+_pyFmtDate(r.processed.ppStart)+' – '+_pyFmtDate(r.processed.ppEnd)+')</span>' : '')+'</div>';
      var _chg=r.processed.other ? [] : _pyProcessedDrift(r.processed, T);
      if (_chg.length) action+='<div class="py-issue py-block">⚠ Hours changed after this was processed — '+_chg.join(', ')+'. Correct it in the payroll system too.</div>';
    }
    else if (canProcess && r.needsPayViewer) action = '<button class="btn btn-sm" style="margin-top:10px;opacity:.5;cursor:not-allowed" disabled title="A referral bonus is due — someone who sees pay processes this one">✓ Mark Processed</button>';
    else if (canProcess) action = r.blocked
      ? '<button class="btn btn-sm" style="margin-top:10px;opacity:.5;cursor:not-allowed" disabled title="Clear the ⛔ items first">✓ Mark Processed</button>'
      : '<button class="btn btn-success btn-sm" style="margin-top:10px" onclick="markPayrollProcessed(\''+q(r.name)+'\',\''+p.startStr+'\',\''+p.endStr+'\')">✓ Mark Processed</button>';
    return '<div style="background:#f8f9fa;border-radius:10px;padding:14px;margin-bottom:10px">'+
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">'+
        '<div style="font-weight:700;font-size:14px">'+_pyEsc(r.name)+'</div>'+
        '<div style="font-size:12px;color:#546e7a">'+(!canMoney ? '' : rate>1?'$'+rate+'/hr · est. <strong style="color:#2e7d32;font-size:15px">$'+pay.toFixed(2)+'</strong>':'<span style="color:#c62828">Pay rate not set</span>')+'</div>'+
      '</div>'+
      '<table style="width:100%;border-collapse:collapse;font-size:12px;background:#fff;border-radius:6px"><thead><tr style="color:#78909c;font-size:10px;text-transform:uppercase">'+
        '<th style="padding:4px 8px;text-align:left">Workweek</th><th style="padding:4px 8px;text-align:right">Regular</th><th style="padding:4px 8px;text-align:right">Overtime</th><th style="padding:4px 8px;text-align:right">Holiday</th><th style="padding:4px 8px;text-align:right">PTO</th><th style="padding:4px 8px;text-align:right">Vacation</th><th style="padding:4px 8px;text-align:right">Total</th></tr></thead><tbody>'+wkRows+
        '<tr style="border-top:1px solid #e0e7ef;font-weight:700"><td style="padding:4px 8px">Period</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(T.regMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(T.otMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(T.holMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(T.ptoMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(T.vacMins)+'</td><td style="padding:4px 8px;text-align:right">'+_pyHrs(T.regMins+T.otMins+T.holMins+T.ptoMins+T.vacMins)+'</td></tr>'+
      '</tbody></table>'+
      (issues.length?'<div style="margin-top:8px">'+issues.join('')+'</div>':'')+action+
    '</div>';
  }).join('')+
  '<style>.py-issue{font-size:12px;padding:5px 8px;border-radius:6px;margin-top:4px}.py-block{background:#ffebee;color:#b71c1c}.py-info{background:#fff8e1;color:#795548}.py-ok{background:#e8f5e9;color:#2e7d32}</style>';
}
function markPayrollProcessed(techName, ppStart, ppEnd){
  if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   // r621: old build / View As → nothing changed, say so
  if (typeof _canWorkPayroll==='function' && !_canWorkPayroll()){ showToast('You do not have permission to process payroll','error'); return; }
  if (typeof hasPermission==='function' && !hasPermission('payroll.process')){ showToast('You do not have permission to mark payroll processed','error'); return; }
  var p={startStr:ppStart,endStr:ppEnd,start:_pdParse(ppStart),end:_pdParse(ppEnd)};
  var r=buildPayroll(p).find(function(x){ return x.name===techName; });
  if (r && r.needsPayViewer){ showToast(techName+' has a referral bonus due — someone who sees pay must process this paycheck','error'); return; }   // r620
  if (r && r.blocked){ showToast('Clear the ⛔ items for '+techName+' first (lunch flags, duplicate shifts, unlocked days)','error'); return; }
  if (_pyProcessed(techName,p)){ showToast(techName+' is already processed for this period','info'); return; }
  if (!DB.payrollLog) DB.payrollLog=[];
  var T=r?r.totals:{};
  DB.payrollLog.push({ tech:techName, ppStart:ppStart, ppEnd:ppEnd, processedAt:new Date().toISOString(), processedBy:(typeof _currentUser!=='undefined'&&_currentUser)?_currentUser.full_name:'Admin',
    regMins:T.regMins||0, otMins:T.otMins||0, holMins:T.holMins||0, ptoMins:T.ptoMins||0, vacMins:T.vacMins||0,
    referralBonus:(r&&r.bonus)?Number(r.bonus.total)||0:0 });
  saveDB();
  // r398: the referral bonuses shown on this card are paid with this paycheck
  if (r && r.bonus && r.bonus.ids && r.bonus.ids.length && typeof _sb !== 'undefined' && _sb) {
    _sb.rpc('payroll_mark_bonuses_paid', { p_ids: r.bonus.ids }).then(function(res){
      if (res.error) showToast('Payroll saved, but the referral bonus was NOT marked paid: '+(res.error.message||'error')+' — mark it in Leads → Reports.','error');
      else if (typeof auditLog==='function') auditLog('lead_bonus_paid','payroll',techName+'|'+ppStart,{tech:techName,ids:r.bonus.ids,total:r.bonus.total});
      _pyBon.end = null; renderPayrollTab();
    });
  }
  if (typeof auditLog==='function') auditLog('payroll_processed','payroll',techName+'|'+ppStart,{tech:techName,ppStart:ppStart,ppEnd:ppEnd,totals:T});
  renderPayrollTab();
  showToast(techName+' payroll marked as processed — those days are now sealed','success');
}
// Keep one record of a duplicate group; every other paid record in the group is corrected to 0 h (audited).
async function payrollKeepRecord(techName, keepId, groupKey){
  if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   // r621: old build / View As → nothing changed, say so
  if (typeof hasPermission==='function' && !hasPermission('time.correct')){ showToast('You do not have permission to correct time','error'); return; }
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open elsewhere — reload first.','error'); return; }
  var all=(DB.workDays||[]).filter(function(d){ return d.techName===techName; });
  var keys=_wdKeys(all), grp=all.filter(function(d){ return keys[d.id]===groupKey && (d.totalPaidMins||0)>0; });
  var keep=grp.find(function(d){ return d.id===keepId; }); if(!keep){ showToast('Record not found — refresh and try again','error'); return; }
  if (typeof _dayEditBlockMsg==='function'){ var b=_dayEditBlockMsg(techName, keep.date); if(b){ showToast(b,'error'); return; } }
  var others=grp.filter(function(d){ return d.id!==keepId; });
  if (!(await _pyConfirm('Keep the '+_pyHrs(keep.totalPaidMins)+' h record and set '+others.length+' duplicate'+(others.length>1?'s':'')+' to 0 h? The original numbers stay in the audit trail.',{title:'Resolve duplicate shift',okLabel:'Keep this one'}))) return;
  var who=(typeof _currentUser!=='undefined'&&_currentUser)?_currentUser.full_name:'Admin';
  others=others.map(function(o){ return (DB.workDays||[]).find(function(d){ return d.id===o.id; }) || o; });   // r537: the current copies, not those read before the question
  others.forEach(function(d){
    if (!Array.isArray(d.corrections)) d.corrections=[];
    d.corrections.push({ correctedAt:new Date().toISOString(), correctedBy:who, reason:'Duplicate of '+keepId+' — counted once (payroll)', original:{totalPaidMins:d.totalPaidMins,onsiteMins:d.onsiteMins,travelMins:d.travelMins,officeMins:d.officeMins,lunchMins:d.lunchMins} });
    d.totalPaidMins=0; d.onsiteMins=0; d.travelMins=0; d.officeMins=0; d.corrected=true; d.duplicateOf=keepId;
    if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(d);
  });
  saveDB();
  if (typeof auditLog==='function') auditLog('payroll_duplicate_resolved','workday',keepId,{tech:techName,zeroed:others.map(function(d){return d.id;})});
  renderPayrollTab();
  showToast('Duplicate resolved — '+others.length+' record'+(others.length>1?'s':'')+' set to 0 h','success');
}
async function payrollGrantHoliday(techName, date, name, mins){
  if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   // r621: old build / View As → nothing changed, say so
  if (typeof hasPermission==='function' && !hasPermission('payroll.process')){ showToast('Only someone allowed to process payroll can grant holiday pay','error'); return; }
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open elsewhere — reload first.','error'); return; }
  var reason=await _pyAskText('Grant holiday pay', 'Grant '+_pyHrs(mins)+' h holiday pay to '+techName+' for '+name+'?\nThe reason is recorded with your name.', 'Reason (required)');
  if (reason===null) return; reason=String(reason).trim(); if(!reason){ showToast('A reason is required','error'); return; }
  var who=(typeof _currentUser!=='undefined'&&_currentUser)?_currentUser.full_name:'Admin';
  var id='wd-hol-'+String(techName).replace(/[^A-Za-z0-9]/g,'')+'-'+date;
  var wd=(DB.workDays||[]).find(function(d){ return d.id===id; });
  if (!wd){ wd={ id:id, techName:techName, date:date }; (DB.workDays=DB.workDays||[]).push(wd); }
  wd.dayType='holiday'; wd.totalPaidMins=mins; wd.onsiteMins=0; wd.travelMins=0; wd.lunchMins=0; wd.breakMins=0;
  wd.jobName=name; wd.approved=true; wd.approvedBy=who;
  if (!Array.isArray(wd.corrections)) wd.corrections=[];
  wd.corrections.push({ correctedAt:new Date().toISOString(), correctedBy:who, reason:'Holiday pay granted ('+name+'): '+reason, original:null });
  saveDB();
  if (typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(wd);
  if (typeof auditLog==='function') auditLog('holiday_pay_granted','workday',id,{tech:techName,date:date,holiday:name,mins:mins,reason:reason});
  renderPayrollTab();
  showToast('Holiday pay granted to '+techName,'success');
}
async function payrollLockAllFor(techName){
  if (typeof _staleSaveStop==='function' && _staleSaveStop()) return;   // r621: old build / View As → nothing changed, say so
  if (typeof hasPermission==='function' && !hasPermission('time.correct')){ showToast('You do not have permission to lock timesheets','error'); return; }
  if (typeof _writesBlocked==='function' && _writesBlocked()){ showToast('A newer version is open elsewhere — reload first.','error'); return; }
  var p=_pyPeriod(), r=buildPayroll(p).find(function(x){ return x.name===techName; }); if(!r) return;
  if (!(await _pyConfirm('Approve & lock '+r.unlocked.length+' day record(s) for '+techName+' ('+_pyFmtDate(p.startStr)+' – '+_pyFmtDate(p.endStr)+')? Locked days can no longer be edited until unlocked.',{title:'Approve & lock',okLabel:'Approve & lock'}))) return;
  var actor=(typeof _lockActor==='function')?_lockActor():{name:'',canCorrect:true};
  // r537: a download can replace DB.workDays while the confirm is open — lock the records the page holds NOW, not the copies
  // read before the question (Story 5: the lock was saved from old copies and the page kept showing the days unlocked)
  var _now=buildPayroll(p).find(function(x){ return x.name===techName; }); if (_now) r=_now;
  var n=0;
  r.unlocked.forEach(function(d){ var res=(typeof _applyDayLock==='function')?_applyDayLock(d,'lock',actor,false):{ok:false}; if(res.ok){ n++; if(typeof _pushWorkDayToCloud==='function') _pushWorkDayToCloud(d); } });
  saveDB();
  renderPayrollTab();
  showToast(n+' day'+(n===1?'':'s')+' approved & locked for '+techName,'success');
}
function _pyWeeklyRows(p){
  var rows=[];
  buildPayroll(p).forEach(function(r){
    var first=true, st=r.processed?'Processed':(r.blocked?'Needs review':'Ready');
    var bon=(r.bonus && !r.processed) ? Number(r.bonus.total)||0 : 0;   // r398: shown once per person, on their first row
    var _bonTxt = function(){ return (typeof _canViewPay==='function' && _canViewPay()) ? bon.toFixed(2) : 'due (amount: pay viewers)'; };   // r620
    if (r.bonus && !r.processed && !bon) bon = -1;   // r620: amount hidden from this person, but the bonus is still due
    r.weeks.forEach(function(w){
      var tot=w.regMins+w.otMins+w.holMins+w.ptoMins+w.vacMins; if(!tot) return;
      rows.push({ name:r.name, week:w.start+' to '+w.end, reg:_pyHrs(w.regMins), ot:_pyHrs(w.otMins), hol:_pyHrs(w.holMins), pto:_pyHrs(w.ptoMins), vac:_pyHrs(w.vacMins), total:_pyHrs(tot),
        bonus: first && bon ? _bonTxt() : '', status: st });
      first=false;
    });
    if (first && bon) rows.push({ name:r.name, week:'(no hours)', reg:'0.00', ot:'0.00', hol:'0.00', pto:'0.00', vac:'0.00', total:'0.00', bonus:_bonTxt(), status:st });
  });
  return rows;
}
function exportPayrollWeeklyCSV(){
  if (typeof hasPermission==='function' && !hasPermission('payroll.export')){ showToast('You do not have permission to export payroll','error'); return; }
  var p=_pyPeriod(), rows=_pyWeeklyRows(p);
  var out=[['Employee','Workweek','Regular Hrs','Overtime Hrs','Holiday Hrs','PTO Hrs','Vacation Hrs','Total Hrs','Referral Bonus $','Status']].concat(rows.map(function(r){ return [r.name,r.week,r.reg,r.ot,r.hol,r.pto,r.vac,r.total,r.bonus,r.status]; }));
  var csv=out.map(function(r){ return r.map(function(c){ return '"'+String(c).replace(/"/g,'""')+'"'; }).join(','); }).join('\n');
  var blob=new Blob([csv],{type:'text/csv'}), a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='Payroll-weekly-'+p.startStr+'-to-'+p.endStr+'.csv'; a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); },1000);
  showToast('Weekly payroll summary exported','success');
}
function printPayrollWeekly(){
  if (typeof hasPermission==='function' && !hasPermission('payroll.export')){ showToast('You do not have permission to print payroll','error'); return; }
  var p=_pyPeriod(), rows=_pyWeeklyRows(p), co=(DB.settings&&DB.settings.cname)||'';
  var html='<!DOCTYPE html><html><head><title>Payroll '+p.startStr+' to '+p.endStr+'</title><style>body{font-family:Arial,sans-serif;font-size:12px;margin:24px}h1{font-size:16px;margin:0}table{border-collapse:collapse;width:100%;margin-top:12px}th,td{border:1px solid #cfd8dc;padding:5px 7px}th{background:#eceff1;text-align:left}td.n{text-align:right}tr.sep td{border-top:2px solid #607d8b}</style></head><body>'+
    '<h1>'+_pyEsc(co)+' — Payroll hours</h1><div>Pay period '+_pyFmtDate(p.startStr)+' – '+_pyFmtDate(p.endStr)+' · hours in decimals · printed '+new Date().toLocaleString()+'</div>'+
    '<table><thead><tr><th>Employee</th><th>Workweek</th><th>Regular</th><th>Overtime</th><th>Holiday</th><th>PTO</th><th>Vacation</th><th>Total</th><th>Referral bonus</th><th>Status</th></tr></thead><tbody>'+
    rows.map(function(r,i){ var sep=i>0&&rows[i-1].name!==r.name; return '<tr'+(sep?' class="sep"':'')+'><td>'+_pyEsc(r.name)+'</td><td>'+_pyEsc(r.week)+'</td><td class="n">'+r.reg+'</td><td class="n">'+r.ot+'</td><td class="n">'+r.hol+'</td><td class="n">'+r.pto+'</td><td class="n">'+r.vac+'</td><td class="n"><b>'+r.total+'</b></td><td class="n">'+(r.bonus?'$'+r.bonus:'')+'</td><td>'+r.status+'</td></tr>'; }).join('')+
    '</tbody></table></body></html>';
  var w=window.open('','_blank'); if(!w){ showToast('Allow pop-ups to print','error'); return; }
  w.document.open(); w.document.write(html); w.document.close(); setTimeout(function(){ try{ w.print(); }catch(e){} },300);
}
function exportPayrollCSV(){
  if (typeof _canWorkPayroll==='function' && !_canWorkPayroll()){ showToast('You do not have permission to export payroll','error'); return; }
  if (typeof hasPermission==='function' && !hasPermission('payroll.export')){ showToast('You do not have permission to export payroll','error'); return; }
  var p=_pyPeriod(), rows=[['Tech','Date','Total Paid Hrs','On Site Hrs','Travel Hrs','Vacation Hrs','PTO Hrs','Holiday Hrs','Day Type','Job','Record','Locked']];
  buildPayroll(p).forEach(function(r){
    r.days.forEach(function(d){ var l=_wdLeave(d);
      rows.push([d.techName,d.date,_pyHrs(d.totalPaidMins),_pyHrs(d.onsiteMins),_pyHrs(d.travelMins),_pyHrs(l.vac),_pyHrs(l.pto),_pyHrs(l.hol),d.dayType||'work',d.jobName||'',d.id,d.dayLocked?'yes':'no']); });
    r.holidays.forEach(function(h){ if(h.elig.status==='paid') rows.push([r.name,h.hol.date,_pyHrs(h.elig.mins),'0.00','0.00','0.00','0.00',_pyHrs(h.elig.mins),'holiday (auto)',h.hol.name,'','']); });
  });
  var csv=rows.map(function(r){ return r.map(function(c){ return '"'+String(c).replace(/"/g,'""')+'"'; }).join(','); }).join('\n');
  var blob=new Blob([csv],{type:'text/csv'}), a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='Payroll-detail-'+p.startStr+'-to-'+p.endStr+'.csv'; a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); },1000);
  showToast('Payroll detail exported','success');
}
// Back-compat names used elsewhere in the app
function getPayPeriodByOffset(offset){ var p=payPeriodByOffset(offset); return {start:p.start,end:p.end}; }
function isHoliday(dateStr){ return isCompanyHoliday(dateStr); }

if (typeof window!=='undefined'){
  window.renderMsTimeSettings=renderMsTimeSettings; window.saveMsTimeSettings=saveMsTimeSettings; window.mtsHolChange=mtsHolChange;
  window.mtsAddHoliday=mtsAddHoliday; window.mtsAddTier=mtsAddTier; window.mtsRemoveHoliday=mtsRemoveHoliday; window.renderPayrollTab=renderPayrollTab;
  window.markPayrollProcessed=markPayrollProcessed; window.payrollKeepRecord=payrollKeepRecord; window.payrollGrantHoliday=payrollGrantHoliday;
  window.payrollLockAllFor=payrollLockAllFor; window.exportPayrollWeeklyCSV=exportPayrollWeeklyCSV; window.printPayrollWeekly=printPayrollWeekly;
  window.exportPayrollCSV=exportPayrollCSV; window.buildPayroll=buildPayroll; window.getPayPeriodByOffset=getPayPeriodByOffset; window.isHoliday=isHoliday;
}
// Back-compat: the old hard-coded list's shape ({name,date}) — now read from Settings.
function getTCSSHolidays(year){ return companyHolidays(year||new Date().getFullYear()).map(function(h){ return {name:h.name,date:h.date}; }); }
if (typeof window!=='undefined') window.getTCSSHolidays=getTCSSHolidays;
