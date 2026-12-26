// r664 — Work Tracking progress report (MAP-r662-r663; looks approved on the canvas). Runs the REAL report code on a
// real-shaped project; static checks only for placement and the SQL / edge function.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const rpt = R('js/wtreport.js'), wt = R('js/worktracking.js'), html = R('index.html'), rep = R('js/reports.js');
console.log('r664 Work Tracking progress report');
function grab(src, name) {
  const re = new RegExp('(async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src); if (!m) return '';
  const i = m.index; let d = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}
const ctx = { console, Date, Math, JSON, String, Number, Array, Object };
vm.createContext(ctx);
vm.runInContext('var WT_PHASES = ' + JSON.stringify([
  { id:'rough_in', label:'Rough-In', short:'RI', color:'#e65100' }, { id:'rough_in_verify', label:'Rough-In Verification', short:'RIV', color:'#f57c00' },
  { id:'devicing', label:'Devicing & Terminating', short:'D&T', color:'#1565c0' }, { id:'testing', label:'Testing & Labeling', short:'T&L', color:'#2e7d32' },
  { id:'final_verify', label:'Final Verification', short:'FV', color:'#6a1b9a' }]) + ';\n' + grab(wt, 'wtRollupStatus') + '\n' + rpt, ctx);
const now = '2027-01-20T15:00:00Z';
const proj = { id:'p1', name:'Riverside Ph 2', customer_name:'Sample Co', job_shape:'apartments', start_date:'2027-01-01', target_date:'2027-02-28', budget_hours:40, next_steps:'Finish Building B rough-in\nTest floor 1', created_at:'2027-01-01T00:00:00Z' };
const items = [{ id:'i1', room_id:'r1', building_id:'b1' }, { id:'i2', room_id:'r1', building_id:'b1' }, { id:'i3', room_id:'r2', building_id:'b1' }];
const C = (it, ph, st, extra) => Object.assign({ item_id:it, phase:ph, status:st, checked_by:[{ user_id:'t', user_name:'Test Tech' }], checked_at:'2027-01-18T10:00:00Z', updated_at:'2027-01-18T10:00:00Z' }, extra || {});
const d = { buildings:[{ id:'b1', name:'Bldg A', sort_order:0 }], floors:[{ id:'f1', name:'Floor 1', building_id:'b1', sort_order:0 }],
  rooms:[{ id:'r1', name:'101', room_number:'101', floor_id:'f1', building_id:'b1', sort_order:0 }, { id:'r2', name:'102', room_number:'102', floor_id:'f1', building_id:'b1', sort_order:1 }],
  items, checkoffs:[C('i1','rough_in','confirmed',{ confirmed_at:'2027-01-19T10:00:00Z', confirmed_by_name:'Lead Tech' }), C('i2','rough_in','confirmed',{ confirmed_at:'2027-01-02T10:00:00Z', confirmed_by_name:'Lead Tech' }), C('i3','rough_in','complete')],
  flags:[{ title:'Drywall closed', description:'GC to cut access', status:'open', room_id:'r2' }, { title:'old', status:'resolved' }],
  reworks:[{ description:'Re-terminate jack', status:'open', item_id:'i1', fault:'original_tech', created_at:'2027-01-19T00:00:00Z' }],
  lastAck:{ acked_at:'2027-01-19T21:10:00Z', user_name:'Test Office' } };
ctx.__a = [proj, d, now];
const rd = vm.runInContext('wtReportData(__a[0], __a[1], { now: __a[2], rollup: { actual_hours: 52.5 } })', ctx);
// numbers come from the rows
ok(rd.total === 15 && rd.done === 2 && rd.pct === 13, 'overall % = confirmed phases ÷ all phases (2 of 15 = 13%)');
ok(rd.byPhase[0].done === 2 && rd.byPhase[0].total === 3 && rd.byPhase[0].pct === 67 && rd.byPhase[2].done === 0, 'each phase counts only confirmed check-offs (a checked-off-but-unconfirmed item doesn\'t count)');
ok(rd.weekPct === 7 && rd.doneWeek.length === 1 && rd.doneWeek[0] === 'Bldg A · Floor 1 — Rough-In (1)', 'this week = confirmed in the last 7 days, by place and phase');
ok(rd.issues.length === 2 && /Drywall closed/.test(rd.issues[0].text) && rd.issues[0].where === '102' && /^Rework \(our fault\): /.test(rd.issues[1].text) && rd.issues[1].internal === true, 'open issues = open flags + open reworks (resolved left out), with their room');
ok(rd.next === 'Finish Building B rough-in\nTest floor 1', 'next week is the project\'s own typed note (never invented)');
ok(rd.tiles.length === 1 && rd.tiles[0].rooms[0].level === 1 && rd.tiles[0].rooms[1].level === 0 && rd.roomsDone === 0 && rd.roomsTotal === 2, 'tiles: a room\'s colour = the furthest phase EVERY item in it has confirmed');
ok(rd.areaRows.length === 1 && rd.areaRows[0].pct.rough_in === 67 && rd.areaRows[0].pct.devicing === 0 && rd.areaRows[0].overall === 13, 'building/floor table from the same rows');
ok(rd.team.actualHours === 52.5 && rd.team.budgetHours === 40 && rd.team.reworks === 1 && rd.team.reworksTech === 1, 'team numbers: hours actual vs budget, reworks this week');
ok(rd.team.people.some(p => p.name === 'Test Tech' && p.checked === 3) && rd.team.people.some(p => p.name === 'Lead Tech' && p.confirmed === 1), 'who checked off and who confirmed this week');
ok(rd.weeksLeft === 6, 'weeks left to the target finish');
// the page
const co = { cname:'Davis Coastal Cabling LLC', caddr:'1 Sample St', cphone:'910-000-0000', cemail:'office@example.com', _isDCC:true };
ctx.__r = [proj, rd, co];
const A = vm.runInContext('wtReportHTML(__r[0], __r[1], { look:"A", team:false, co:__r[2], wo:{ woNumber:"WO-1" } })', ctx);
const AT = vm.runInContext('wtReportHTML(__r[0], __r[1], { look:"A", team:true, co:__r[2], wo:{ woNumber:"WO-1" } })', ctx);
const B = vm.runInContext('wtReportHTML(__r[0], __r[1], { look:"B", team:false, co:__r[2] })', ctx);
const BT = vm.runInContext('wtReportHTML(__r[0], __r[1], { look:"B", team:true, co:__r[2] })', ctx);
ok(/PROGRESS REPORT/.test(A) && />13%</.test(A) && /By building and floor/.test(A) && /WO-1/.test(A) && !/Visual|at a glance/.test(A), 'Look A: summary with %, phases, area table, WO number');
ok(/at a glance/.test(B) && />101</.test(B) && /Units fully done/.test(B) && /Needs attention/.test(B), 'Look B: banner, key numbers, one tile per unit, needs attention');
ok(!/Team copy only/.test(A) && !/budgeted|Hours:/.test(A) && !/Team copy only/.test(B) && !/Hours:/.test(B), 'customer copy has NO team box and NO hours');
ok(/Team copy only/.test(AT) && /52\.5<\/b> of 40 budgeted/.test(AT) && /color:#c62828/.test(AT.slice(AT.indexOf('Hours:'))) && /Team copy only/.test(BT) && /budgeted/.test(BT), 'team copy adds who did what and hours (over budget shown red)');
ok(/Davis Coastal Cabling LLC/.test(A) && /Davis Coastal Cabling LLC/.test(B) && !/Total Communications/.test(A + B), 'letterhead = the project\'s company (DCC here), nothing hardwired');
ok(/width:816px/.test(A) && /width:816px/.test(B) && /data-pb-keep/.test(A) && /data-pb-keep/.test(B), 'Letter width, and sections kept whole across page breaks');
ctx.__x = [Object.assign({}, proj, { name:'<b>x</b>' }), rd, co];
ok(!/<b>x<\/b>/.test(vm.runInContext('wtReportHTML(__x[0], __x[1], { look:"A", co:__x[2] })', ctx)), 'text from the project is escaped');
// screen, PDF, email
ok(/<script src="js\/wtreport\.js\?v=r6\d\d"><\/script>/.test(html), 'the report script loads');
ok(/\['progress','weekly','leaderboard','rework_stats'\]/.test(wt) && /wtShowReport\('progress'\);/.test(grab(wt, 'wtRenderReportsView')) && /if \(type === 'progress'\)/.test(grab(wt, 'wtShowReport')), 'Progress report is the first report and opens by default');
ok(/report_look: st\.look/.test(grab(rpt, 'wtReportSetLook')) && /wtCanManage\(\)/.test(grab(rpt, 'wtReportSetLook')) && /_wtMustChange\(/.test(grab(rpt, 'wtReportSetLook')), 'the project remembers its look (checked on the server)');
ok(/hasPermission\('wt\.viewall'\)/.test(grab(rpt, 'wtReportParts')) && /var team = st\.team && canTeam/.test(grab(rpt, 'wtReportParts')), 'only people who see all projects can make the team copy');
ok(/_brandFor\(\{ brand: \(proj && proj\.brand\) \|\| '' \}\)/.test(grab(rpt, 'wtReportCo')), 'letterhead from the project\'s company');
ok(/_pdfFromDiv\(div, \{ blocks:'tbody tr,\[data-pb-keep\]'/.test(grab(rpt, 'wtReportPdf')) && !/_pdfFromDiv\(div\.firstChild/.test(rpt) && /format:'letter'/.test(grab(rpt, 'wtReportPdf')), 'the PDF is drawn from the on-screen box (r665: the inner page came out blank), Letter, whole blocks');
const eo = grab(rpt, 'wtReportEmailOpen'), es = grab(rpt, 'wtReportEmailSend');
ok(/id="wtm-bcc" class="form-control" value=""/.test(eo), 'email opens with BCC empty');
ok(/mgSend\(fd, 'wt_report'\)/.test(es) && /'v:probid_type', 'wt_report'/.test(es) && /attachment', new File\(\[pdf\.output\('blob'\)\]/.test(es) && /NOT sent: /.test(es), 'email goes through the server as wt_report with the PDF attached; a failure says NOT sent');
ok(/x\.co && x\.co\.cname && mc\.fromAddr/.test(es) && /h:Reply-To/.test(es), 'the report goes out under the project company\'s name with its reply-to (r667: every company, not only DCC)');
ok(/wtRollupRows\(vis\)\.filter\(function\(x\)\{ return !!x\.r; \}\)/.test(rep) && !/wtItemPct\(i\)===100/.test(rep.slice(rep.indexOf('Avg project %'), rep.indexOf('Avg project %') + 900)), 'the dashboard Avg Project % tile uses the roll-up (was 0% from empty data)');
// server
const sqlP = path.join(__dirname, '..', 'migrations', 'r664-wt-report-email.sql');
if (fs.existsSync(sqlP)) {
  const sql = fs.readFileSync(sqlP, 'utf8');
  ok(/when 'wt_report'  then public\.app_wt_perm\('wt\.viewall'\) or public\.app_wt_perm\('wt\.create'\)/.test(sql) && /when 'lead'       then/.test(sql) && /when 'sms_test'/.test(sql), 'send permission adds wt_report and keeps every existing purpose');
} else console.log('  (SQL not shipped — skipped)');
const ef = path.join(__dirname, '..', 'supabase', 'functions', 'send-mail', 'index.ts');
if (fs.existsSync(ef)) ok(/const PURPOSES = \["quote", "invoice", "ms_invoice", "po", "rfq", "lead", "wt_report"\]/.test(fs.readFileSync(ef, 'utf8')), 'send-mail accepts wt_report');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
