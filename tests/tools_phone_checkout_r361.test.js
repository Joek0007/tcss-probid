// r361 — Dawn 2026-12-04 (phone, Tools): "didn't we use to be able to select this and check out?" Measured at 390 px:
// table 1,081 px wide inside a 305 px card with overflow:hidden → Check Out (x≈806) clipped and unreachable by swipe.
// Fix: cards holding a table scroll sideways; tapping a tool's tag/name runs the row's main action.
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const tools = fs.readFileSync(__dirname + '/../js/tools.js', 'utf8');
const wt = fs.readFileSync(__dirname + '/../js/worktracking.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
console.log('── r361 tools: Check Out reachable on a phone ──');
ok('cards that hold a table scroll sideways (beats inline overflow:hidden)', /\.card:has\(> table\)\{overflow-x:auto!important/.test(html));
ok('Tools list table is a direct child of its card', /<div class="card" style="padding:0;overflow:hidden">\s*<table><thead><tr id="tool-thead-row">/.test(html));
ok('Inventory table is a direct child of its card', /id="inv-table-card"[^>]*>\s*<table>/.test(html));
ok('tag + name cells carry the row action (_tap on both)', (tools.match(/'<td'\+_tap\+/g) || []).length === 2);
ok('available → checkoutTool, out → checkinTool, pending verify / transfer → no tap action',
   /isPV \|\| isPendingTr( \|\| \(isOut && !_toolCanActOn\(co\)\))? \? '' : \(isOut \? ' class="tool-tap" data-action="checkinTool" data-id="'\+co\.id\+'"/.test(tools) && /data-action="checkoutTool" data-id="'\+t\.id\+'" title="Tap to check out"/.test(tools));
ok('the shared [data-action] handler routes both actions', /case 'checkoutTool':\s*checkoutTool\(id\)/.test(wt) && /case 'checkinTool':\s*checkinTool\(id\)/.test(wt) && /closest\('\[data-action\]'\)/.test(wt));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
