// r553 — the customer approval page lists the quote's items again (portal_get_quote returned '[]' for every quote without a
// stored proposal copy: 15 of 18 sent/approved prod quotes showed no items). Items carry safe fields only; comment lines
// are headings; "see scope above" only when a scope is shown.
const fs = require('fs'), path = require('path');
const P = fs.readFileSync(path.join(__dirname, '..', 'portal.html'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
console.log('── r553 approval page items ──');
ok(/if \(li\.is_comment\) \{ itemsHtml \+= '<tr><td colspan="4"/.test(P), 'a comment line shows as a heading row (no quantity)');
ok(/\(typeof scopeHtml!=='undefined' && scopeHtml\) \? 'See scope of work above for full project details\.' : 'The full details are in the proposal document you received\.'/.test(P), '"see scope above" only when a scope is shown');
const sqlPath = path.join(__dirname, '..', 'migrations', 'r553-portal-line-items.sql');
if (fs.existsSync(sqlPath)) {
  const S = fs.readFileSync(sqlPath, 'utf8');
  const fn = S.slice(S.indexOf('CREATE OR REPLACE'), S.indexOf('-- Check'));
  ok(/'quote_line_items', v_items\)/.test(fn) && !/'quote_line_items', '\[\]'::jsonb/.test(fn), 'the server returns the item list (not an empty list)');
  const built = fn.match(/jsonb_build_object\('description'[^;]*?'sort_order', [a-z.]+\)/g) || [];
  ok(built.length === 2 && built.every(b => !/mc|lh|material_cost|unit_sell|total_sell|labor|rate/.test(b)), 'items carry description / category / qty / unit / comment only — never cost, labor or price');
  ok(/r\.snapshot->'items'/.test(fn), 'a sent revision shows its own frozen items (not later unsent edits)');
} else console.log('  (SQL file not in this copy — database checks skipped)');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
