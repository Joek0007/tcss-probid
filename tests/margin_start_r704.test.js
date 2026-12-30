// r704 — Joe + Eric 12/30: quotes showed "38 or 40" while every margin floor was 30 (Service Call 50). The code still held
// built-in floors (Remodel 40, Upgrade 38 …) used whenever the company's list hadn't reached the device. Now a floor comes only
// from the company's list, and a new quote's Job Type (which sets the margin) is outlined until someone picks it.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
console.log('r704 margin start + Job Type outline');
function grab(src, name) {
  const m = new RegExp('^(async )?function ' + name + '\\(', 'm').exec(src); if (!m) return '';
  let k = src.indexOf('{', m.index + m[0].length), depth = 0, q = null, esc = false;
  for (; k < src.length; k++) {
    const ch = src[k];
    if (q) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
    if (ch === '{') depth++; else if (ch === '}') { depth--; if (!depth) break; }
  }
  return src.slice(m.index, k + 1);
}
const C = R('js/core.js'), Q = R('js/quotes.js'), RP = R('js/reports.js'), W = R('js/worktracking.js');
const sb = { DB: { marginFloors: {}, settings: { targetMargin: 30 } }, document: { getElementById: () => null }, pct: x => x + '%', console };
vm.createContext(sb);
vm.runInContext(grab(C, 'marginFloorsReady') + grab(C, 'getMarginFloor') + grab(C, 'checkMarginFloor') + grab(W, 'qqFloorPct') + grab(W, 'qqFloorInMode') + grab(W, 'qqStartMargin') + grab(Q, 'qqJtNeedsLook'), sb);
const run = c => vm.runInContext(c, sb);

// floors not on the device yet (new login / new device / first seconds)
ok(run(`getMarginFloor('Remodel')`) === null && run(`getMarginFloor('Upgrade')`) === null, 'no company floors yet → no floor (was 40 for Remodel, 38 for Upgrade)');
run(`currentPricingMode = function(){ return 'margin'; }`);
ok(run(`qqStartMargin('Remodel')`) === 30, 'no floors yet → a new quote starts at the company Default Target Margin (30), not a built-in number');
ok(run(`checkMarginFloor(10, 'Remodel')`) === false, 'no floors yet → no "below the floor" badge (the server still decides at send time)');
// the company's floors
run(`DB.marginFloors = [{ jobType:'New Construction', floor:30 }, { jobType:'Remodel', floor:30 }, { jobType:'Upgrade', floor:30 }, { jobType:'Service Call', floor:50 }]`);
ok(run(`getMarginFloor('Remodel')`) === 30 && run(`getMarginFloor('Service Call')`) === 50, 'company floors: Remodel 30, Service Call 50 (Joe\'s prod settings)');
ok(run(`qqStartMargin('Service Call')`) === 50 && run(`qqStartMargin('Upgrade')`) === 30, 'a new quote starts at its job type\'s floor');
ok(run(`getMarginFloor('Addition')`) === null, 'a job type not in the company list has no floor (was a built-in 36)');
ok(!/MF_DEFAULTS\[/.test(C) && !/const MF_DEFAULTS/.test(C), 'the built-in floor numbers are gone from core.js');

// the save flag never does arithmetic on a missing floor
ok(/var _flr = getMarginFloor\(\(document\.getElementById\('qq-jt'\)\|\|\{\}\)\.value \|\| ''\); return \(lc && lc\.noMaterials\) \? lc\.below : \(\(\(_flr != null\) && totals\.achievedMarginPct < _flr - 0\.005\)/.test(RP), 'save: "below floor" only when a floor is known');
ok(/marginFloor: getMarginFloor\(\(document\.getElementById\('qq-jt'\)\|\|\{\}\)\.value \|\| ''\)/.test(RP), 'save: stores the floor (or nothing), never a made-up one');

// Job Type outline
sb.window = sb; sb._qqCurrentId = () => '';
run(`window._qqJtChecked = false`); ok(run('qqJtNeedsLook()') === true, 'new quote: Job Type needs a look');
run(`window._qqJtChecked = true`); ok(run('qqJtNeedsLook()') === false, 'after picking it: done');
run(`window._qqJtChecked = false; _qqCurrentId = function(){ return 'q1'; }`); ok(run('qqJtNeedsLook()') === false, 'an opened (saved) quote never shows it');
ok(/window\._qqJtChecked = false;/.test(grab(RP, 'clearQQ')), 'New Quote turns it on');
ok(/window\._qqJtChecked = true;   \/\/ r704: an opened quote/.test(RP), 'opening a quote turns it off');
ok(/e\.target\.id === 'qq-jt'\) \{ window\._qqJtChecked = true;/.test(W) && /e\.target\.id === 'qq-mk'\) \{ window\._qqJtChecked = true;/.test(W), 'picking the job type or setting the margin yourself clears it');
ok(/jtEl\.classList\.add\('qq-invalid'\)/.test(grab(Q, 'updateQQStage3UI')) && /Check the Job Type — it sets the starting margin/.test(grab(Q, 'updateQQStage3UI')), 'outlined like the required fields, and the help line says why');
ok(/populateJTDropdown\(\)/.test(grab(W, 'qqRefreshStartMargin')), 'when the floors arrive, the job type list becomes the company\'s');

// build
const ix = R('index.html'), sw = R('sw.js');
ok(['core', 'reports', 'quotes', 'worktracking'].every(f => new RegExp('js/' + f + '\\.js\\?v=r7(0[4-9]|[1-9]\\d)').test(ix)) && /APP_BUILD = 'v9 · r7(0[4-9]|[1-9]\d)'/.test(ix) && /SHELL_VERSION = 'r7(0[4-9]|[1-9]\d)'/.test(sw), 'build r704: 4 file tokens, APP_BUILD, SHELL_VERSION');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
