// r489: each company has its own fiscal year (Joe 12/13: TCSS ends Oct 31 → starts Nov; DCC ends Dec 31 → starts Jan).
// Revenue Won counts each quote from the start of ITS company's period.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r489 fiscal year per company ──');
const R=fs.readFileSync(path.join(__dirname,'../js/reports.js'),'utf8'), H=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),
      W=fs.readFileSync(path.join(__dirname,'../js/worktracking.js'),'utf8'), S=fs.readFileSync(path.join(__dirname,'../js/settingsave.js'),'utf8');
const src=R.slice(R.indexOf('function _fiscalStartMonth'), R.indexOf('\n}', R.indexOf('function _revWonPeriodStart'))+2);
function load(settings, reg, now){
  const RealDate=Date; class FakeDate extends RealDate{ constructor(...a){ if(!a.length) super(now); else super(...a);} static now(){ return new RealDate(now).getTime(); } }
  return new Function('DB','coRegistry','Date', src+'; return {_fiscalStartMonth,_quoteRevCo,_revWonPeriodStart};')({settings}, ()=>reg, FakeDate);
}
const reg=[{code:'TCSS'},{code:'DCC'}];
let m=load({fiscalYearStartMonth:11, fiscalYearStartByCo:{TCSS:11, DCC:1}}, reg, '2026-12-13T12:00:00');
ok('TCSS year to date starts Nov 1, 2026', m._revWonPeriodStart('ytd','TCSS').toDateString()==='Sun Nov 01 2026');
ok('DCC year to date starts Jan 1, 2026', m._revWonPeriodStart('ytd','DCC').toDateString()==='Thu Jan 01 2026');
ok('TCSS quarter starts Nov 1 (Nov–Jan)', m._revWonPeriodStart('quarter','TCSS').toDateString()==='Sun Nov 01 2026');
ok('DCC quarter starts Oct 1 (Oct–Dec)', m._revWonPeriodStart('quarter','DCC').toDateString()==='Thu Oct 01 2026');
ok('month is the same for everyone', m._revWonPeriodStart('month','DCC').toDateString()==='Tue Dec 01 2026');
m=load({fiscalYearStartMonth:11, fiscalYearStartByCo:{TCSS:11, DCC:1}}, reg, '2026-10-15T12:00:00');
ok('before Nov 1, TCSS year started last Nov', m._revWonPeriodStart('ytd','TCSS').toDateString()==='Sat Nov 01 2025');
m=load({fiscalYearStartMonth:11}, reg, '2026-12-13T12:00:00');
ok('company not listed → old single setting', m._fiscalStartMonth('DCC')===11 && m._fiscalStartMonth(null)===11);
ok('quote company = owner company, else a registered letterhead, else none', m._quoteRevCo({ownerCo:'DCC',brand:'TCSS'})==='DCC' && m._quoteRevCo({brand:'DCC'})==='DCC' && m._quoteRevCo({brand:'XYZ'})===null);
ok('dashboard counts each quote from its own company\'s start', /_revWonPeriodStart\(_rperiod, co\)/.test(R) && /id="ds-won-rev-co"/.test(H));
ok('Settings: one box per registered company, saved as fiscalYearStartByCo', /s-fiscal-co-/.test(W) && /fiscalYearStartByCo:\(function\(\)/.test(W) && /id="s-fiscal-cos"/.test(H) && !/id="s-fiscal-month"/.test(H));
ok('Save Settings notices a change in those boxes', /_sgPre\('s-fiscal-co-'\)/.test(S));
console.log((fail?'❌':'✅')+' fiscal year per company: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
