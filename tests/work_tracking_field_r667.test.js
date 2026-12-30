// r667 — Work Tracking field-test fixes (MAP-r667, Story 9). Runs the real functions where they are pure; static checks
// for wiring. Each check names the live finding it guards.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const wt = R('js/worktracking.js'), rpt = R('js/wtreport.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name) {
  const m = new RegExp('(async\\s+)?function ' + name + '\\s*\\(').exec(src); if (!m) return '';
  let d = 0, j = src.indexOf('{', m.index);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(m.index, k + 1); } }
  return '';
}
console.log('r667 Work Tracking field fixes');
const perms = {}; let me = 'u-helper';
const ctx = { console, Date, Math, JSON, String, Number, Array, Object, hasPermission: k => !!perms[k], escHtml: s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c])),
  wtCurrentUserId: () => me };
vm.createContext(ctx);
['wtIsMyCheckoff','wtCanUndoCheckoff','wtRejectedNoteHTML','wtFieldSearchText','_wtSortKeys','wtRenumberForFloor','_wtFloorNum','_wtCopyRoomsTo'].forEach(n => {
  const src = grab(wt, n); if (!src) { ok(false, 'function ' + n + ' exists'); return; } vm.runInContext(src, ctx); });

// 1. Undo rule (server hole: anyone could delete anyone's check-off)
const helperCo = { status:'complete', checked_by:[{ user_id:'u-helper', user_name:'TCSS Tech #1' }] };
const leadCo = { status:'complete', checked_by:[{ user_id:'u-lead', user_name:'Test Tech' }] };
ok(ctx.wtCanUndoCheckoff(helperCo) === true, 'a tech can undo his own unconfirmed check-off');
ok(ctx.wtCanUndoCheckoff(leadCo) === false, 'a tech can NOT undo someone else\'s check-off');
ok(ctx.wtCanUndoCheckoff(Object.assign({}, helperCo, { status:'confirmed' })) === false, 'not even his own once it is confirmed');
perms['wt.reopen'] = true; ok(ctx.wtCanUndoCheckoff(Object.assign({}, leadCo, { status:'confirmed' })) === true, 'managers (wt.reopen) can'); delete perms['wt.reopen'];
const big = grab(wt, 'wtBigPhaseButton');
ok(/if \(!wtCanUndoCheckoff\(co\)\)/.test(big) && /escHtml\(wtWord\('done'\)\)\+' · '\+escHtml\(who\)/.test(big), 'Field View shows Undo only when allowed; others\' work shows "Done · name" (r692 wording, r698 company word)');
ok(/!wtCanUndoCheckoff\(wtGetCheckoff\(itemId, phId\)\)/.test(grab(wt, 'wtUndoComplete')), 'Undo itself refuses the same way');

// 2. Sent-back reason shown
const rej = { status:'rejected', rejected_by_name:'Test Tech', rejected_at:'2026-12-26T03:29:07Z', rejection_reason:'Coax not pulled to box, redo' };
const note = ctx.wtRejectedNoteHTML(rej);
ok(/Sent back by Test Tech/.test(note) && /Coax not pulled to box, redo/.test(note), 'the sent-back note shows who and why');
ok(ctx.wtRejectedNoteHTML(helperCo) === '', 'no note on work that isn\'t sent back');
ok(/wtRejectedNoteHTML\(co\) \+ '<button/.test(big) && /if \(co && co.status==='rejected'\) existingCheckers \+= wtRejectedNoteHTML\(co\)/.test(wt), 'shown on the Field View row and in the check-off window');
ok(ctx.wtRejectedNoteHTML(Object.assign({}, rej, { rejection_reason:'<b>x</b>' })).indexOf('<b>x</b>') < 0, 'reason text is escaped');

// 3. Search by unit number
const d = { rooms:[{ id:'r202', room_number:'202', name:'202', floor_id:'f2' }], floors:[{ id:'f2', name:'Floor 2' }], buildings:[{ id:'b1', name:'Bldg A' }] };
const item = { name:'Cat6 Outlet — Dual — Living Room', room_id:'r202', building_id:'b1' };
const t = ctx.wtFieldSearchText(d, item);
ok(t.indexOf('202') >= 0 && t.indexOf('floor 2') >= 0 && t.indexOf('bldg a') >= 0 && t.indexOf('cat6') >= 0, 'search text covers unit number, floor, building and item');
ok(/wtFieldSearchText\(d, i\)\.indexOf\(search\) < 0/.test(grab(wt, 'wtRenderFieldItems')), 'Field View filters on it');

// 4. Order: Floor 1 before Floor 2, units by number
const floors = [{ id:'f2', sort_order:1, floor_number:2, name:'Floor 2' }, { id:'f1', sort_order:0, floor_number:1, name:'Floor 1' }];
ok(JSON.stringify(ctx._wtSortKeys(['f2','f1'], floors, 'floor_number')) === '["f1","f2"]', 'floors sorted by plan order');
const rooms = [{ id:'a', room_number:'110' }, { id:'b', room_number:'102' }, { id:'c', room_number:'101' }];
ok(JSON.stringify(ctx._wtSortKeys(['a','b','c'], rooms, 'room_number')) === '["c","b","a"]', 'units sorted by number (101, 102, 110)');
const fv = grab(wt, 'wtRenderFieldItems');
ok(/_wtSortKeys\(Object\.keys\(bldgMap\), d\.buildings\)/.test(fv) && /_wtSortKeys\(Object\.keys\(bldgMap\[bId\]\), d\.floors, 'floor_number'\)/.test(fv) && /_wtSortKeys\(Object\.keys\(bldgMap\[bId\]\[fId\]\), d\.rooms, 'room_number'\)/.test(fv), 'Field View uses the order for buildings, floors and units');

// 5. Copy Floor renumbers, keeps types
ok(ctx.wtRenumberForFloor('101', 1, 2) === '201' && ctx.wtRenumberForFloor('106', 1, 3) === '306', '101 → 201, 106 → 306');
ok(ctx.wtRenumberForFloor('1203', 12, 13) === '1303' && ctx.wtRenumberForFloor('A101', 1, 2) === 'A201', 'two-digit floors and letter prefixes');
ok(ctx.wtRenumberForFloor('Lobby', 1, 2) === 'Lobby' && ctx.wtRenumberForFloor('305', 1, 2) === '305' && ctx.wtRenumberForFloor('12', 1, 2) === '12', 'names and numbers that don\'t carry the floor stay as they are');
const copied = ctx._wtCopyRoomsTo([{ id:'x', number:'101', unitType:'1BR' }, { id:'y', number:'104', unitType:'2BR' }], 1, 2, true);
ok(copied[0].number === '201' && copied[0].unitType === '1BR' && copied[1].number === '204' && copied[1].unitType === '2BR' && copied[0].id !== 'x', 'copied floor: new numbers, same unit types, new ids');
ok(ctx._wtCopyRoomsTo([{ id:'x', number:'101' }], 1, 2, false)[0].number === '101', 'untick the box = copy numbers exactly');
ok(/_wtRenumberBoxHTML\('cp-renum'\)/.test(wt) && /_wtRenumberBoxHTML\('abw-cp-renum'\)/.test(wt) && /_wtCopyRoomsTo\(srcRooms, srcNum, n, renum\)/.test(grab(wt, 'wtWizDoCopyFloor')) && /_wtCopyRoomsTo\(srcRooms, srcNum, n, renum\)/.test(grab(wt, 'wtAbwDoCopyFloor')), 'both Copy Floor windows (new project + add building) renumber');

// 6. Report Issue floor + unit
const af = grab(wt, 'wtAddFlag'), sf = grab(wt, 'wtSubmitFlag');
ok(/id="flag-floor"/.test(af) && /id="flag-room"/.test(af) && typeof grab(wt, 'wtFlagLocChanged') === 'string' && grab(wt, 'wtFlagLocChanged').length > 0, 'Report Issue has building → floor → unit picks');
ok(/floor_id:\s+floorId\|\|null/.test(sf) && /roomId = \(document\.getElementById\('flag-room'\)\|\|\{\}\)\.value/.test(sf), 'the flag saves floor_id and room_id');

// 7. Percent = confirmed only
ok(/return wtCoCounts\(co\);/.test(grab(wt, 'wtItemPct')) && /return wtCoCounts\(co\);/.test(grab(wt, 'wtPhasePct')), 'project screen % uses the one counting rule (r694 wtCoCounts: confirmed, or Done with no confirm step — same as list and report)');

// 8. Confirm closes the sent-back rework on screen too
ok(/rw\.checkoff_id === co\.id && rw\.status !== 'resolved'\) rw\.status = 'resolved'/.test(grab(wt, 'wtConfirmCheckoff_silent')), 'confirming marks that check-off\'s rework resolved on screen (server does the same)');

// 9. Report: customer copy = not our fault; team = all
vm.runInContext('var WT_PHASES=' + JSON.stringify([{ id:'rough_in', label:'Rough-In' }]) + ';\n' + grab(wt, 'wtRollupStatus') + '\n' + rpt, ctx);
const proj = { name:'P', job_shape:'apartments', created_at:'2027-01-01' };
const dd = { buildings:[{ id:'b1', name:'Bldg A' }], floors:[{ id:'f1', name:'Floor 2', building_id:'b1' }], rooms:[{ id:'r1', room_number:'203', floor_id:'f1', building_id:'b1' }],
  items:[{ id:'i1', room_id:'r1', building_id:'b1' }], checkoffs:[],
  flags:[{ title:'Drywall closed', description:'GC closed wall', status:'open', floor_id:'f1' }],
  reworks:[{ description:'Coax not pulled', status:'open', item_id:'i1', fault:'original_tech' }, { description:'Other trade cut cable', status:'open', item_id:'i1', fault:'external' }, { description:'old', status:'resolved', fault:'external' }] };
ctx.__a = [proj, dd];
const rd = vm.runInContext('wtReportData(__a[0], __a[1], { now:"2027-01-10T12:00:00Z" })', ctx);
ok(rd.issues.length === 3 && rd.issues.filter(i => i.internal).length === 1, 'issues know which are ours (fault = original_tech)');
ok(rd.issues[0].where === 'Floor 2', 'a flag with only a floor shows the floor');
ctx.__b = [proj, rd];
const cust = vm.runInContext('wtReportHTML(__b[0], __b[1], { look:"A", team:false, co:{ cname:"Co" } })', ctx);
const team = vm.runInContext('wtReportHTML(__b[0], __b[1], { look:"A", team:true, co:{ cname:"Co" } })', ctx);
const custB = vm.runInContext('wtReportHTML(__b[0], __b[1], { look:"B", team:false, co:{ cname:"Co" } })', ctx);
ok(!/Coax not pulled/.test(cust) && /Other trade cut cable/.test(cust) && /Drywall closed/.test(cust) && />Open issues \(2\)</.test(cust), 'customer copy: site issues + outside-cause reworks, NOT our-fault reworks (count 2)');
ok(/Rework \(our fault\): Coax not pulled/.test(team) && />Open issues \(3\)</.test(team), 'team copy: every open issue (3), ours labelled');
ok(!/Coax not pulled/.test(custB) && />2</.test(custB.slice(custB.indexOf('Open issues'), custB.indexOf('Open issues') + 400)), 'Look B customer copy follows the same rule (key number = 2)');

// 10. From name = company for every company
const es = grab(rpt, 'wtReportEmailSend');
ok(/if \(x\.co && x\.co\.cname && mc\.fromAddr\) \{ fd\.append\('from', String\(x\.co\.cname\)/.test(es) && !/_isDCC/.test(es), 'report From = the project company\'s name for TCSS and DCC alike, Reply-To = company email');

// server rule shipped
const sqlP = path.join(__dirname, '..', 'migrations', 'r667-wt-checkoff-guard.sql');
if (fs.existsSync(sqlP)) {
  const sql = fs.readFileSync(sqlP, 'utf8');
  ok(/before update or delete on public\.wt_checkoffs/.test(sql) && /mgr or \(mine and old\.status is distinct from 'confirmed'\)/.test(sql) && /app_wt_perm\('wt\.reopen'\)/.test(sql), 'server: only your own unconfirmed check-off can be undone (managers by the matrix)');
  ok(/where checkoff_id = new\.id and status is distinct from 'resolved'/.test(sql), 'server: confirming closes that check-off\'s rework');
} else console.log('  (SQL not shipped — skipped)');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
