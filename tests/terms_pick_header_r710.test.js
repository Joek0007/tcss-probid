// r710 — Joe 12/30: (1) clicking a Proposal Terms system no longer drops every clause in blind; a pick
// list opens and only the ticked clauses are added on Accept. (2) Line items header: one line, steel blue,
// each label over its column.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r710 terms pick list + line items header ──');
const Q = fs.readFileSync(path.join(__dirname, '..', 'js', 'quotes.js'), 'utf8');
const grab = name => (Q.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}')) || [''])[0];
const LIB = [
  { id:'cam-1', card:'assumptions', sys:'Cameras', text:'Camera A' },
  { id:'cam-2', card:'exclusions',  sys:'Cameras', text:'Camera B' },
  { id:'cam-3', card:'terms',       sys:'Cameras', text:'Camera C' },
  { id:'osp-1', card:'exclusions',  sys:'Outside Plant', text:'OSP A' } ];
const ctx = { TERM_CARDS:['assumptions','exclusions','terms'], termSystemClauses: s => LIB.filter(l => l.sys === s) };
vm.createContext(ctx); vm.runInContext(grab('qtApplySystemPick'), ctx);
const fresh = () => ({ assumptions:[{ text:'tmpl', source:'template' }], exclusions:[], terms:[{ text:'core', source:'core', locked:true }] });

let it = fresh();
let keep = ctx.qtApplySystemPick(it, 'Cameras', ['cam-2']);
ok('pick 1 of 3 → only that one added', it.exclusions.length === 1 && it.exclusions[0].libId === 'cam-2' && it.assumptions.length === 1 && it.terms.length === 1);
ok('system stays on when something was picked', keep === true);
ok('added clause marked as from the system', it.exclusions[0].source === 'system' && it.exclusions[0].sys === 'Cameras');

it = fresh();
keep = ctx.qtApplySystemPick(it, 'Cameras', []);
ok('Accept with nothing ticked → nothing added, system off', keep === false && it.exclusions.length === 0 && it.assumptions.length === 1);

it = fresh(); ctx.qtApplySystemPick(it, 'Cameras', ['cam-1','cam-2','cam-3']);
ctx.qtApplySystemPick(it, 'Cameras', ['cam-1','cam-2','cam-3']);
ok('picking again does not double up', it.assumptions.length === 2 && it.exclusions.length === 1 && it.terms.length === 2);

keep = ctx.qtApplySystemPick(it, 'Cameras', ['cam-3']);
ok('un-ticking takes those off, keeps the rest', it.assumptions.length === 1 && it.exclusions.length === 0 && it.terms.some(t => t.libId === 'cam-3') && keep === true);
ok('template and locked core terms untouched', it.assumptions[0].source === 'template' && it.terms[0].locked === true);

it = fresh(); it.exclusions.push({ text:'Camera B', source:'library', libId:'cam-2' });
ctx.qtApplySystemPick(it, 'Cameras', []);
ok('a clause added from the library is not removed by the system pick', it.exclusions.length === 1 && it.exclusions[0].source === 'library');

it = fresh(); ctx.qtApplySystemPick(it, 'Cameras', ['cam-2']); ctx.qtApplySystemPick(it, 'Outside Plant', ['osp-1']);
ctx.qtApplySystemPick(it, 'Outside Plant', []);
ok('one system does not touch another', it.exclusions.length === 1 && it.exclusions[0].libId === 'cam-2');

const tog = grab('qtToggleSystem');
ok('clicking a system chip opens the pick list (no blind add)', /qtPickSystem\(sys\)/.test(tog) && !/termAttachSystem/.test(tog));
const pick = grab('qtPickSystem');
ok('pick list: Accept / Cancel / Select all / Clear all, Escape closes', /data-qp="ok">Accept/.test(pick) && /data-qp="cancel">Cancel/.test(pick) && /Select all/.test(pick) && /Clear all/.test(pick) && /Escape/.test(pick));
ok('pick list shows full clause text, escaped', /escHtml\(l\.text\)/.test(pick) && !/qtShort\(l\.text\)/.test(pick));
ok('already-on-quote clauses shown ticked and locked', /Already on this quote/i.test(pick) && /disabled/.test(pick));
ok('r715: clauses grouped under one heading per section (Assumptions, Exclusions, Terms)', /qt-pick-group">'\+cardTitle\[card\]/.test(pick) && /TERM_CARDS\.map\(function\(card\)/.test(pick));
ok('Cancel adds nothing (only ok applies)', /a === 'cancel'\)\{ close\(\); return; \}/.test(pick));

const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
ok('header labels one line: Hrs / Unit Sell / Mat Total / Labor Total', /<th title="Labor hours per unit">Hrs<\/th>/.test(IX) && />Unit Sell<\/th>/.test(IX) && />Mat Total<\/th>/.test(IX) && />Labor Total<\/th>/.test(IX));
ok('still 13 header columns (matches 13 row cells)', ((IX.match(/<table id="li-tb">[\s\S]*?<\/thead>/) || [''])[0].match(/<th[ >]/g) || []).length === 13);
ok('steel blue, no wrap, dark-mode rule', /#li-tb thead th\{background:#5b7fa8;color:#fff;[^}]*white-space:nowrap/.test(IX) && /body\.dark-mode #li-tb thead th\{/.test(IX));
ok('quotes.js token ≥ r710', /js\/quotes\.js\?v=r7(1\d|[2-9]\d)/.test(IX));
console.log((fail ? '❌' : '✅') + ' r710: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
