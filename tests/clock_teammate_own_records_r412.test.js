// r412 (Dawn 2026-12-06 "clock a teammate … PT has no time showing … no option to tag them on a job … I hit start day
// at base by mistake"): technicians download their own day records + time entries; Clock a Teammate picks the work
// order and stamps the TEAMMATE's login (never the clicker's); the teammate's screen shows the crew-clock shift and
// counts it live; a mistaken Start Day can be undone for 5 minutes; plus r411 follow-ups (draft after save, blank rep,
// customer → letterhead on a new quote, Team list job title). Runs the real functions where self-contained.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const auth = R('js/auth.js'), field = R('js/field.js'), quotes = R('js/quotes.js'), reports = R('js/reports.js'), wt = R('js/worktracking.js'), html = R('index.html'), sw = R('sw.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
const grab = (src, re) => { const m = src.match(re); return m ? m[0] : ''; };
console.log('── r412 clock a teammate; a technician sees their own time ──');

// ── 1. technician downloads own records ──
ok('one shared work-day mapper (office + technician)', (auth.match(/function _mapWorkDayRow\(w\)\{/g)||[]).length === 1 && (/var _mappedWd = wdRows\.map\(_mapWorkDayRow\);/.test(auth) || /var _mappedWd = wdRows\.map\(function\(row\)\{[\s\S]{0,400}return _mapWorkDayRow\(row\);/.test(auth)));
ok('technicians run the own-records download after the office-only part', /\} \/\/ r409: end full-office pull \(part 3\)\n\s*\/\/ r412[^\n]*\n\s*if \(!_fullPull\) \{ try \{ await _pullMyTimeRecords\(delTime\); \}/.test(auth));
const pm = grab(auth, /async function _pullMyTimeRecords\(delTime\)\{[\s\S]*?\n\}/);
ok('own download = my name, last 60 days, plus my still-open entries', /\.from\('app_work_days'\)\.select\('\*'\)\.eq\('tech_name', me\)\.gte\('work_date', since\)/.test(pm) && /\.eq\('tech_name', me\)\.is\('end_time', null\)/.test(pm));
// run it with stand-ins
(async () => {
  const cloudWD = [{ id: 'wd-PT-1', tech_name: 'PT', work_date: '2099-01-02', total_paid_mins: 216 }];
  const cloudTE = [{ id: 'te-team-1', tech_name: 'PT', entry_date: '2099-01-02', end_time: '19:22' }];
  function q(rows){ const o = { _r: rows, select(){ return o; }, eq(){ return o; }, gte(){ return o; }, is(){ return o; }, then(f){ return Promise.resolve({ data: o._r, error: null }).then(f); } }; return o; }
  const sb = { from: t => q(t === 'app_work_days' ? cloudWD : cloudTE) };
  const DB = { workDays: [{ id: 'wd-old-local', techName: 'PT', date: '2099-01-01', _synced: false }, { id: 'wd-other', techName: 'Someone', date: '2099-01-02' }],
               timeEntries: [{ id: 'te-mine-unsent', techName: 'PT', _synced: false }, { id: 'te-mine-synced-gone', techName: 'PT', _synced: true }, { id: 'te-other', techName: 'Someone', _synced: true }] };
  const marked = [];
  const fn = new Function('_sb', '_currentUser', 'DB', '_mapWorkDayRow', '_mapTimeRow', '_keepCloudMissing', '_officeMarkSynced', pm + '; return _pullMyTimeRecords;')(
    sb, { full_name: 'PT', id: 'u1' }, DB, w => ({ id: w.id, techName: w.tech_name, date: w.work_date, totalPaidMins: w.total_paid_mins, _synced: true }),
    t => ({ id: t.id, techName: t.tech_name, date: t.entry_date, endTime: t.end_time }), (tb, w) => w._synced !== true, (tb, m) => marked.push(m.id));
  await fn([]);
  const wdIds = DB.workDays.map(w => w.id).sort().join(','), teIds = DB.timeEntries.map(t => t.id).sort().join(',');
  ok('own download: the crew-clock day record arrives; an unsent local day and other people\'s days are kept', wdIds === 'wd-PT-1,wd-old-local,wd-other', wdIds);
  ok('own download: the crew-clock entry arrives; an unsent entry is kept; a synced entry the cloud dropped goes; others untouched', teIds === 'te-mine-unsent,te-other,te-team-1', teIds);
  ok('downloaded rows are marked confirmed (never re-sent as changes)', marked.indexOf('wd-PT-1') >= 0 && marked.indexOf('te-team-1') >= 0);

  // ── 2. Clock a Teammate ──
  ok('Clock a Teammate has a work-order picker and requires a choice', /id="tc-team-job"/.test(field) && /Pick the work order \(or Office \/ Shop\) for '\+tech/.test(field));
  const ci = field.slice(field.indexOf('function teamClockIn(){'), field.indexOf('function teamClockOut(){'));
  ok('the shift carries the work order (or Office)', /woId:       _isOffice \? '' : String\(_job\),/.test(ci) && /jobId:      _isOffice \? 'office' : String\(_job\),/.test(ci) && /entryType:  _isOffice \? 'office' : 'work',/.test(ci));
  ok('the shift is stamped with the TEAMMATE\'s login (rule 90)', /userId:     _tcLoginIdFor\(tech\),/.test(ci));
  const rowSrc = grab(field, /function _timeEntryToRow\(e\) \{[\s\S]*?\n\}/);
  ok('row builder: an explicit userId (even null) is kept — only a missing key falls back to me', /user_id:        \(Object\.prototype\.hasOwnProperty\.call\(e, 'userId'\) \? \(e\.userId \|\| null\) : \(_currentUser \? _currentUser\.id : null\)\),/.test(rowSrc));
  const toRow = new Function('_currentUser', rowSrc + '; return _timeEntryToRow;')({ id: 'clicker', full_name: 'Dawn' });
  ok('…run: teammate with no login → null, teammate login kept, own entry → me', toRow({ id: 'a', userId: null }).user_id === null && toRow({ id: 'b', userId: 'pt-login' }).user_id === 'pt-login' && toRow({ id: 'c' }).user_id === 'clicker');
  const loginSrc = grab(field, /function _tcLoginIdFor\(name\)\{[\s\S]*?\n\}/);
  const tcLogin = new Function('_tcPeople', '_CO_PEOPLE', loginSrc + '; return _tcLoginIdFor;')([{ id: 'L1', full_name: 'Pretend Technician Dawn' }], null);
  ok('teammate login found by name (case/space-insensitive); unknown → null', tcLogin(' pretend technician dawn ') === 'L1' && tcLogin('Aron Smith') === null);

  // ── 3. the teammate's screen ──
  ok('the teammate\'s clock shows "You\'re on the clock … started by …"', /id="clock-team-banner"/.test(field) && /started by '\+escHtml\(_ts\.addedBy\|\|'a teammate'\)/.test(field));
  ok('starting their own day on top asks first', /already has you on the clock since '\+_tcFmt12\(_ts\.startTime\)/.test(field) && /okLabel:'Start my own day anyway'/.test(field));
  ok('My Hours counts the running crew-clock shift live', /if \(_ts && _ts\.date===todayS && _clockState\.status==='out'\) \{ var _n=new Date\(\); todayMins \+= /.test(field));
  const f12 = new Function(grab(field, /function _tcFmt12\(hhmm\)\{[\s\S]*?\n\}/) + '; return _tcFmt12;')();
  ok('times read 12-hour (15:46 → 3:46 PM, 00:05 → 12:05 AM)', f12('15:46') === '3:46 PM' && f12('00:05') === '12:05 AM' && f12('12:00') === '12:00 PM');

  // ── 4. undo a mistaken Start Day ──
  const leftSrc = grab(field, /function _undoStartLeftMs\(\)\{[\s\S]*?\n\}/);
  const mkLeft = st => new Function('_clockState', 'UNDO_START_MS', leftSrc + '; return _undoStartLeftMs;')(st, 5 * 60 * 1000)();
  ok('undo offered for 5 minutes at base, before any shift opens', mkLeft({ status: 'at_homebase', dayStart: new Date(Date.now() - 60000) }) > 0 && mkLeft({ status: 'at_homebase', dayStart: new Date(Date.now() - 6 * 60000) }) === 0
     && mkLeft({ status: 'at_homebase', sessionId: 's1', dayStart: new Date() }) === 0 && mkLeft({ status: 'office', dayStart: new Date() }) === 0);
  const un = grab(field, /async function undoStartDay\(\)\{[\s\S]*?\n\}/);
  ok('undo asks first, records a closing punch, closes the day line at 0 and resets the clock', /showConfirm\('Undo the Start Day you just pressed\?/.test(un) && /logTimeEvent\('day_end'[^)]*'Started by mistake — undone'\)/.test(un) && /_line\.totalMins = 0;/.test(un) && /_clockState\.status='out';/.test(un));
  ok('the button appears only inside the window', /\(_undoStartLeftMs\(\) > 0 \? '<button id="clock-undo-start"/.test(field));
  ok('a real Start Day later the same day reopens the undone line', /if \(existing && existing\.endTime && existing\.notes === 'Started by mistake — undone'\) \{/.test(field));

  // ── 5. r411 follow-ups ──
  ok('no draft is written for a saved quote (not dirty) and a pending draft save is cancelled on clear', /function saveQQDraft\(\)\{[\s\S]{0,400}if \(typeof _qqDirty !== 'undefined' && !_qqDirty\) return;/.test(quotes) && /function clearQQDraft\(\)\{\s*clearTimeout\(_qqDraftTimer\);/.test(quotes));
  ok('a new quote with a blank Sales Rep is saved with the signed-in person', /rep: \(document\.getElementById\('qq-rep'\)\|\|\{\}\)\.value \|\| \(existing \? '' : \(\(typeof _currentUser!=='undefined' && _currentUser && _currentUser\.full_name\) \|\| ''\)\),/.test(reports));
  const sc = wt.slice(wt.indexOf('function selectCustomer(id) {'), wt.indexOf('function selectCustomer(id) {') + 2500);
  ok('picking a customer on a NEW quote applies the customer\'s company letterhead (saved quotes untouched)', /if \(!_num && !_qid && cust\.ownerCo && _bs && _bs\.value !== cust\.ownerCo/.test(sc) && /_applyBrandPickerGate\(cust\.ownerCo\);/.test(sc));
  ok('Team list Title column shows the job title, not the access level', /escHtml\(t\.title\|\|''\)\+'<\/td>'\+   \/\* r412/.test(quotes));

  // ── helpers declared once (rule 69) ──
  const all = ['js/auth.js','js/core.js','js/field.js','js/quotes.js','js/reports.js','js/worktracking.js','js/workorders.js','js/dispatch.js'].map(R).join('\n');
  ok('new helpers declared once', ['_mapWorkDayRow','_pullMyTimeRecords','_tcFillJobs','_tcLoginIdFor','_undoStartLeftMs','_tcFmt12','undoStartDay'].every(n => (all.match(new RegExp('function ' + n + '\\(', 'g'))||[]).length === 1));

  // ── versions ──
  const _num = t => parseInt((t || '').replace(/\D/g, ''), 10) || 0;
  ok('SHELL_VERSION / APP_BUILD r412 or later', _num((sw.match(/var SHELL_VERSION = '(r\d+)';/)||[])[1]) >= 412 && _num((html.match(/window\.APP_BUILD = 'v9 · (r\d+)';/)||[])[1]) >= 412);
  ok('edited files carry ?v=r412 or later', ['auth','field','quotes','reports','worktracking'].every(f => _num((html.match(new RegExp('js/' + f + '\\.js\\?v=(r\\d+)'))||[])[1]) >= 412));
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.log('  ✗ crashed — ' + (e && e.message)); process.exit(1); });
