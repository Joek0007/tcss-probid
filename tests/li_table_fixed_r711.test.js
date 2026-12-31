// r711 — Joe 12/30: "when you go to add a row… the whole thing expands… if it's got to be that width, it should start off that wide."
// The line items table has fixed columns, so it is the same width empty, with rows, or with a long description.
'use strict';
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r711 line items table keeps its width ──');
const IX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const tbl = (IX.match(/<table id="li-tb">[\s\S]*?<\/thead>/) || [''])[0];
const cols = (tbl.match(/<col[ >]/g) || []).length, ths = (tbl.match(/<th[ >]/g) || []).length;
ok('one <col> per header column (13)', cols === 13 && ths === 13);
ok('description column has no fixed width (takes the rest)', /<colgroup><col style="width:\d+px"><col>/.test(tbl));
ok('fixed layout, full width, a minimum width', /#li-tb\{table-layout:fixed;width:100%;min-width:\d+px\}/.test(IX));
ok('inputs never spill out of their cell', /#li-tb td>input\{max-width:100%;min-width:0!important;box-sizing:border-box\}/.test(IX));
ok('APP_BUILD and SHELL_VERSION ≥ r711', /APP_BUILD = 'v9 · r7(1[1-9]|[2-9]\d)'/.test(IX) && /SHELL_VERSION = 'r7(1[1-9]|[2-9]\d)'/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
console.log((fail ? '❌' : '✅') + ' r711: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
