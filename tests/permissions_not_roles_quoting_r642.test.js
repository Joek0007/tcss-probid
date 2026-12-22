// r642 — a lead tech granted quoting gets the menu items and the data (quotes, catalog, templates, floors): decided by the
// permission matrix, not the role. And a margin exactly at the floor is not "below" (same tolerance as the database).
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const H=fs.readFileSync('index.html','utf8'), A=fs.readFileSync('js/auth.js','utf8'), C=fs.readFileSync('js/core.js','utf8'), RP=fs.readFileSync('js/reports.js','utf8');
ok('no role CSS hides a permission-gated menu item', !/body\.role-(lead|helper)-tech \.nav-item\[data-page="(qq|quotes|catalog|templates|reports|customers|contacts|settings|invoices|timesheet|team|purchaseorders|rfq|vendors|scanner|auditlog|dispatch|jobs|inventory)"\]/.test(H));
ok('pay column + recycle bin still role-hidden', /body\.role-lead-tech \.team-rate-col/.test(H) && /body\.role-lead-tech\s+\.nav-item\[data-page="recyclebin"\]/.test(H));
ok('quotes download follows quote.view / quote.create', /var _quotePull = _fullPull \|\| _hp\('quote\.view'\) \|\| _hp\('quote\.create'\);/.test(A) && /if \(_quotePull\) \{ \/\/ r409/.test(A));
ok('catalog / templates / floors download follows the quoting or catalog permission', /var _refPull = _quotePull \|\| _hp\('page\.catalog'\) \|\| _hp\('page\.templates'\);/.test(A) && /if \(_refPull\) \{ \/\/ r409/.test(A));
// run the real floor badge check
const src = C.slice(C.indexOf('function checkMarginFloor'), C.indexOf('// r401: typing edits a WORKING COPY'));
const el={ style:{}, classList:{ add(){}, remove(){} } };
const ctx={ getMarginFloor:()=>35, pct:x=>x.toFixed(1)+'%', document:{ getElementById:()=>el } }; vm.createContext(ctx); vm.runInContext(src, ctx);
ok('34.99999…% at a 35% floor → not below', ctx.checkMarginFloor(34.99999999999999,'New Construction') === false);
ok('34.9% at a 35% floor → below', ctx.checkMarginFloor(34.9,'New Construction') === true);
ok('getQData uses the same tolerance', /getMarginFloor\(\(document\.getElementById\('qq-jt'\)\|\|\{\}\)\.value \|\| 'New Construction'\) - 0\.005\)/.test(RP));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
