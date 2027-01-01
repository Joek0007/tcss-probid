// r708 — Backtrack (Joe 12/30): last 15 records this person opened, newest first, one list on every device.
'use strict';
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r708 Backtrack ──');
const bt = require(path.join(__dirname, '..', 'js', 'backtrack.js'));
const at = i => new Date(Date.UTC(2026, 11, 30, 12, 0, i)).toISOString();

let L = [];
['a','b','c'].forEach((id, i) => { L = bt.btPush(L, { t:'quote', id, label:id, at: at(i) }); });
ok('newest first', L.map(x => x.id).join() === 'c,b,a');
L = bt.btPush(L, { t:'quote', id:'a', label:'a2', at: at(9) });
ok('opening the same record again moves it to the top, never listed twice', L.map(x => x.id).join() === 'a,c,b' && L[0].label === 'a2');
ok('same id under a different type is a different record', bt.btPush(L, { t:'wo', id:'a', at: at(10) }).length === 4);
ok('unknown type is ignored', bt.btPush(L, { t:'banana', id:'z', at: at(11) }).length === 3);
ok('blank id is ignored', bt.btPush(L, { t:'quote', id:'', at: at(11) }).length === 3);
let M = []; for (let i = 0; i < 20; i++) M = bt.btPush(M, { t:'wo', id:'w' + i, at: at(i) });
ok('keeps the newest 15 (Joe: 15)', bt.BT_MAX === 15 && M.length === 15 && M[0].id === 'w19' && M[14].id === 'w5');

const server = [{ t:'po', id:'p1', at: at(5), p:false }, { t:'quote', id:'q1', at: at(3), p:false }];
const local  = [{ t:'wo', id:'w1', at: at(7), p:true }, { t:'quote', id:'q1', at: at(8), p:true }, { t:'po', id:'old', at: at(1), p:false }];
const mg = bt.btMerge(server, local);
ok('merge: the server list plus this device\'s unsent opens, newest copy wins', mg.map(x => x.t + x.id).join() === 'quoteq1,wow1,pop1');
ok('merge: a sent local row the server no longer has is dropped (server is the truth)', !mg.some(x => x.id === 'old'));

const now = Date.parse(at(0)) + 0;
ok('time ago words', bt.btAgo(at(0), now + 20e3) === 'just now' && bt.btAgo(at(0), now + 12 * 60e3) === '12 min ago'
   && bt.btAgo(at(0), now + 3 * 3600e3) === '3 hr ago' && bt.btAgo(at(0), now + 2 * 86400e3) === '2 days ago');

ok('8 record types, each with an opener', Object.keys(bt.BT_TYPES).sort().join() === 'contact,customer,invoice,lead,po,quote,wo,wt'
   && Object.values(bt.BT_TYPES).every(T => typeof T.open === 'function' && T.icon && T.word));

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
const hooks = [['reports.js','quote'],['workorders.js','wo'],['purchaseorders.js','po'],['quotes.js','invoice'],['crm.js','customer'],['crm.js','contact'],['leads.js','lead'],['worktracking.js','wt']];
ok('every opener records the open (after the record is found)', hooks.every(([f, t]) => new RegExp("btRecord\\('" + t + "'").test(read(f))));
const W = read('workorders.js'); const wo = W.slice(W.indexOf('function openWorkOrder(id)'), W.indexOf('function openWorkOrder(id)') + 1500);
ok('WO: recorded only after the not-found return', wo.indexOf("btRecord('wo'") > wo.indexOf("showToast('Work order not found'"));
const B = read('backtrack.js');
ok('server write reads the row back (no error + no row = not saved)', /\.upsert\([\s\S]*?\.select\('id'\)[\s\S]*?r\.data\.length/.test(B));
ok('no write during View As (read-only)', /__PB_VIEW_AS/.test(B));
ok('a failed load never replaces the list', /if \(!r \|\| r\.error \|\| !Array\.isArray\(r\.data\)\) return;/.test(B));
// r730 (Joe 1/1): the icon is two solid footprints, right foot ahead, both leaning right, each a sole + big toe + 4 toes
ok('r730: footprint icon = one foot drawing used twice (left mirrored, right ahead)', /var _BT_FOOT = '<path d="M4\.2 14\.2/.test(B) && (B.match(/<ellipse/g)||[]).length === 1 && (B.match(/<circle cx=/g)||[]).length === 4 && /translate\(24 9\) scale\(-1 1\) rotate\(-12 11 20\)/.test(B) && /translate\(25 0\.5\) rotate\(12 11 20\)/.test(B));
ok('hover says "Backtrack — your last 15"; icon only', /b\.title = 'Backtrack — your last ' \+ BT_MAX \+ ' records'/.test(B) && /FEET_SVG/.test(B) && !/>Backtrack<\/button>/.test(B) && /^\s*b\.setAttribute\('aria-label'/m.test(B));
ok('labels are escaped before drawing', /_esc\(e\.label/.test(B) && /_esc\(e\.sub\)/.test(B));
const M8p = path.join(__dirname, '..', 'migrations', 'r708_user_recent_backtrack.sql');
if (fs.existsSync(M8p)) {   // rule 106: *.sql never ships, so CI's copy has none
  const M8 = fs.readFileSync(M8p, 'utf8');
  ok('table: own rows only, 15 kept by the server, anon shut out',
     (M8.match(/user_id = auth\.uid\(\)/g) || []).length >= 4 && /limit 15/.test(M8) && /revoke all on public\.user_recent from anon/.test(M8) && /security invoker/.test(M8));
}
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('loaded + tokens bumped', /js\/backtrack\.js\?v=r7(0[8-9]|[1-9]\d)/.test(IX) && ['reports','workorders','purchaseorders','quotes','crm','leads','worktracking'].every(f => new RegExp('js/' + f + '\\.js\\?v=r7(0[8-9]|[1-9]\\d)').test(IX)));
ok('dark mode styles for the button and list', /body\.dark-mode #bt-btn/.test(IX) && /body\.dark-mode #bt-panel/.test(IX));
const AT = fs.readFileSync(path.join(__dirname, 'security', 'attack_tests.pgsql'), 'utf8');
ok('attack case: nobody can write someone else\'s Backtrack', /'recent_as_other'/.test(AT));
console.log((fail ? '❌' : '✅') + ' r708: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
