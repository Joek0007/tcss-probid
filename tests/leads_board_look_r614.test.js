// r614 — Leads board look C (Joe picked it 12/20): stage $ strip lined up with the columns, navy column headers,
// stronger cards with the assigned person's initials, next step / no next step / lost reason as pills.
const fs = require('fs'), vm = require('vm');
const L = fs.readFileSync(__dirname + '/../js/leads.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r614 Leads board look ──');
// a one-line function is taken by its line only (so a neighbour can't override a stub)
const pick = n => { const i = L.indexOf('function ' + n + '('); const eol = L.indexOf('\n', i); const line = L.slice(i, eol); return /\}\s*$/.test(line) && !/\{\s*$/.test(line) ? line + '\n' : L.slice(i, L.indexOf('\n}\n', i) + 2); };
const ctx = { console, Date, Number, String, isFinite };
ctx._ld = { pipe: 'p1', reasons: [{ id: 'r1', label: 'Price' }], stages: [], q: '' };
ctx._ldcEsc = s => String(s == null ? '' : s);
ctx._ldCan = () => true; ctx._ldPerson = id => id ? 'Eric Test' : ''; ctx._ldToday = () => '2026-12-20';
ctx._ldDateLbl = d => d; ctx._ldTimeLbl = t => t; ctx._ldLinks = () => []; ctx._ldLinksHTML = () => '';
ctx._ldMoney = n => n ? '$' + Number(n).toLocaleString('en-US') : '';
vm.createContext(ctx);
vm.runInContext(L.slice(L.indexOf('var _LD_OPEN_COLORS'), L.indexOf('function _ldCardHTML(')) + pick('_ldCardHTML') + pick('_ldInitials') + pick('_ldNeedsReason') + pick('_ldLabel') +
  'var _LD_CLOSED_DAYS = 30;' + pick('_ldRecentClose') + pick('_ldBoardHTML'), ctx);
const st = [{ id: 'a', label: 'New', kind: 'open', sort_order: 1 }, { id: 'b', label: 'Quoted', kind: 'open', sort_order: 2 },
            { id: 'w', label: 'Won', kind: 'won', sort_order: 3 }, { id: 'x', label: 'Lost', kind: 'lost', sort_order: 4 }];
const now = new Date().toISOString();
const leads = [
  { id: 'L1', stage_id: 'a', status: 'open', title: 'Overdue one', est_value: 1000, assigned_to: 'u', next_action_date: '2026-12-18', next_action_note: 'Call Amy' },
  { id: 'L2', stage_id: 'a', status: 'open', title: 'Tomorrow one', est_value: 2000, next_action_date: '2026-12-21' },
  { id: 'L3', stage_id: 'b', status: 'open', title: 'Later one', est_value: 3000, next_action_date: '2026-12-28' },
  { id: 'L4', stage_id: 'b', status: 'open', title: 'No step', est_value: 500 },
  { id: 'L5', stage_id: 'x', status: 'lost', title: 'Lost one', est_value: 22000, lost_reason_id: 'r1', stage_changed_at: now, next_action_date: '2026-12-01' } ];
ctx._ldStagesOf = () => st; ctx._ldFiltered = () => leads;
const B = ctx._ldBoardHTML();
ok('one column per stage (drop targets kept)', (B.match(/class="ld-col"/g) || []).length === 4 && (B.match(/ondrop="ldDrop/g) || []).length === 4);
ok('one strip tile per stage, inside the same scroller as the columns', (B.match(/class="ld-strip-tile"/g) || []).length === 4 && B.indexOf('class="ld-strip"') > B.indexOf('class="ld-board"') && B.indexOf('class="ld-col"') > B.indexOf('class="ld-strip"'));
ok('strip totals = column totals ($3,000 New, $3,500 Quoted, $0 Won, $22,000 Lost)', /New<\/span><span[^>]*>\$3,000</.test(B) && /Quoted<\/span><span[^>]*>\$3,500</.test(B) && /Won<\/span><span[^>]*>\$0</.test(B) && /Lost<\/span><span[^>]*>\$22,000</.test(B));
ok('strip and columns share the same width', (B.match(/flex:0 0 240px/g) || []).length === 8);
ok('r617: column headers take their stage colour (no navy)', !/#1f3864/.test(B) && /class="ld-col-head" style="background:#eceff1;color:#263238;border-bottom:3px solid #78909c/.test(B) && /class="ld-col-head" style="background:#ffebee;[^"]*#c62828/.test(B));
ok('stage colours by kind/position: won green, lost red, open stages from the palette', /#2e7d32/.test(B) && /#c62828/.test(B) && /#78909c/.test(B) && /#1e88e5/.test(B));
const card = id => ctx._ldCardHTML(leads.find(l => l.id === id));
ok('overdue next step = red pill with "Overdue"', /background:#ffebee;color:#b71c1c[^>]*>Overdue · 2026-12-18 · Call Amy/.test(card('L1')));
ok('tomorrow = amber pill', /background:#fff3e0;color:#b45309[^>]*>2026-12-21/.test(card('L2')));
ok('later = blue pill', /background:#e8f0fe;color:#1557b0[^>]*>2026-12-28/.test(card('L3')));
ok('no next step = amber pill', /background:#fff3e0[^>]*>⚠ No next step/.test(card('L4')));
ok('lost with a reason = red pill naming it; no next step shown on a closed lead', /Lost — Price/.test(card('L5')) && !/2026-12-01/.test(card('L5')));
ok('assigned person shown as initials with the name on hover', /title="Assigned to Eric Test"[^>]*>ET</.test(card('L1')) && !/ld-card-who/.test(card('L2')));
ok('card: white, 12px corners, app shadow; still opens, drags and trashes', /border-radius:12px;[^"]*box-shadow:0 3px 10px rgba\(0,0,0,\.07\)/.test(card('L1')) && /onclick="ldOpen\('L1'\)"/.test(card('L1')) && /draggable="true"/.test(card('L1')) && /ldTrash\('L1'\)/.test(card('L1')));
ok('+ Add lead only on open columns, dashed', (B.match(/\+ Add lead/g) || []).length === 2 && /border:1px dashed #b0bec5/.test(B));
ok('r615: lanes stretch to the tallest column (whole lane takes a drop)', /class="ld-lanes" style="display:flex;gap:10px;align-items:stretch/.test(B));
ok('r616: the board slides when a card is held near its edge', /class="ld-board" ondragover="ldDragEdge\(event\)"/.test(B) && /function ldDragEdge\(ev\)/.test(L));
ok('r616: letting go anywhere clears the drag', /ondragend="ldDragEnd\(\)"/.test(card('L1')) && /function ldDragEnd\(\)\{ _ld\.dragId = null; \}/.test(L));
{ const c2 = { _ld: { dragId: 'L1' }, Math }; vm.createContext(c2); vm.runInContext(pick('ldDragEdge'), c2);
  const mk = (x) => ({ clientX: x, currentTarget: { scrollWidth: 2000, clientWidth: 1000, scrollLeft: 500, getBoundingClientRect: () => ({ left: 100, right: 1100, width: 1000 }) } });
  const e1 = mk(105); c2.ldDragEdge(e1); const e2 = mk(1095); c2.ldDragEdge(e2); const e3 = mk(600); c2.ldDragEdge(e3);
  ok('r616: near the left edge it slides left, near the right edge right, middle not at all', e1.currentTarget.scrollLeft < 500 && e2.currentTarget.scrollLeft > 500 && e3.currentTarget.scrollLeft === 500);
  c2._ld.dragId = null; const e4 = mk(105); c2.ldDragEdge(e4); ok('r616: nothing slides when no card is being dragged', e4.currentTarget.scrollLeft === 500); }
{ const sb = L.slice(L.indexOf('function _ldStageBar('), L.indexOf('function ldPickStage('));
  ok('r617: stage bar = each stage its own pastel, the current one the strong shade, white text', /c = _ldStageColorById\(o\.value\)/.test(sb) && /background:' \+ \(on \? c\[0\] : c\[1\]\)/.test(sb));
  ok('r617: stage names wrap instead of being cut off ("Walk-through")', /white-space:normal/.test(sb) && !/text-overflow:ellipsis/.test(sb)); }
{ const c3 = { _ld: { stages: st.map(x => Object.assign({ pipeline_id: 'p1', is_active: true }, x)) }, Math };
  c3._ldStage = id => c3._ld.stages.find(x => x.id === id); c3._ldStagesOf = (p) => c3._ld.stages.filter(x => x.pipeline_id === p);
  vm.createContext(c3); vm.runInContext(L.slice(L.indexOf('var _LD_OPEN_COLORS'), L.indexOf('function _ldAddDay(')), c3);
  ok('r617: window colours = board colours (New grey, Quoted blue, Won green, Lost red)', c3._ldStageColorById('a')[0] === '#78909c' && c3._ldStageColorById('b')[0] === '#1e88e5' && c3._ldStageColorById('w')[0] === '#2e7d32' && c3._ldStageColorById('x')[0] === '#c62828'); }
ok('toolbar sits in a white card', /class="ld-bar" style="[^"]*background:#fff;border-radius:12px/.test(L));
ok('no company named (rule 58)', !/['"](TCSS|DCC)['"]/.test(L));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
