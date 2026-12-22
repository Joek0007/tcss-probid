// r640 — labor below the standard rates needs approval on EVERY quote; a person's home company picks the new-quote letterhead.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const RP=fs.readFileSync('js/reports.js','utf8'), Q=fs.readFileSync('js/quotes.js','utf8'), W=fs.readFileSync('js/worktracking.js','utf8');
const expr = RP.match(/belowMarginFloor: (.+?),\s+\/\/ r638/)[1];
const lcSrc = Q.slice(Q.indexOf('function qqLaborCheck'), Q.indexOf("if (typeof window !== 'undefined') window.qqLaborCheck"));
function run(totals, lines, floor){
  const ctx = { lineItems: lines, totals, _qqBrand: ()=>'TCSS', getMarginFloor: ()=>floor, document:{ getElementById:()=>({value:'New Construction'}) },
    companyLaborRate:(b,c)=>({Standard:95,'Access control':125})[c] };
  vm.createContext(ctx); vm.runInContext(lcSrc, ctx); return vm.runInContext('(' + expr + ')', ctx);
}
const T=(o)=>Object.assign({ totalMaterialCost:650, materialSell:1000, achievedMarginPct:35, discountAmt:0, laborSell:380, sellBeforeTax:1380, totalSell:1476.6 }, o);
const L4=[{qty:1,lh:4,mc:650}];
ok('mixed, labor at standard, margin at floor → false', run(T({}), L4, 35) === false);
ok('mixed, labor at $90 → true', run(T({laborSell:360, sellBeforeTax:1360, totalSell:1455.2}), L4, 35) === true);
ok('mixed, labor higher → false', run(T({laborSell:500, sellBeforeTax:1500, totalSell:1605}), L4, 35) === false);
ok('mixed, labor fine but margin under floor → true', run(T({achievedMarginPct:27.8}), L4, 35) === true);
ok('calcTotals: mixed quote below = margin OR labor', /belowFloor = _mBelow \|\| _lc\.below;/.test(Q));
ok('editor message covers labor on any quote', /var laborBelow = !on && !!\(lc && lc\.below\);/.test(W));
// home-company default
const brandSrc = Q.slice(Q.indexOf('function _defaultBrandForUser'), Q.indexOf('window._defaultBrandForUser=_defaultBrandForUser;'));
function brand(home, email, list){
  const ctx={ DB:{settings:{dccBrand:{cname:'Davis Coastal Cabling LLC.', defaultForEmails:list||[]}}}, _currentUser:{email:email}, coMine:()=>({home:home}) };
  vm.createContext(ctx); vm.runInContext(brandSrc, ctx); return ctx._defaultBrandForUser();
}
ok('home DCC, no email (View As) → DCC', brand('DCC', null) === 'DCC');
ok('home DCC, email not on the list (Jordan) → DCC', brand('DCC', 'jordand@tcss.com', ['jordand@dccabling.com']) === 'DCC');
ok('home TCSS (Joe) → TCSS', brand('TCSS', 'joek@tcss.com') === 'TCSS');
ok('home TCSS but on the email list → DCC (list still works)', brand('TCSS', 'evanm@dccabling.com', ['evanm@dccabling.com']) === 'DCC');
ok('no second letterhead → TCSS', (function(){ const ctx={DB:{settings:{}}, _currentUser:{}, coMine:()=>({home:'DCC'})}; vm.createContext(ctx); vm.runInContext(brandSrc, ctx); return ctx._defaultBrandForUser(); })() === 'TCSS');
ok('new quote uses the shared default (and its rate follows the brand)', /var def = \(typeof window\._defaultBrandForUser==='function'\) \? window\._defaultBrandForUser\(\)/.test(RP) && /companyLaborRate\(def,'Standard'\)/.test(RP));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
