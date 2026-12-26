// r663 — fixes from the r662 live run on staging (2026-12-25 ~9:25 PM).
const fs = require('fs'), path = require('path');
const wt = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
console.log('r663 Work Tracking fixes from the r662 live run');
function grab(src, name) {
  const re = new RegExp('(async\\s+)?function ' + name + '\\s*\\(');
  const m = re.exec(src); if (!m) return '';
  const i = m.index; let d = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}
// live: Test Office (wt.acknowledge, no wt.confirm) had no button to reach the Acknowledge panel
const dash = grab(wt, 'wtRenderDashboard');
ok(/hasPermission\('wt\.confirm'\)\|\|hasPermission\('wt\.acknowledge'\)\) \? '<button class="btn btn-outline btn-sm" onclick="wtNav\(\\'confirm\\'\)">/.test(dash), 'the office (acknowledge only) gets the button to the Confirm / Acknowledge screen');
ok(/'Acknowledge':'Confirm'/.test(dash), 'it reads "Acknowledge" for someone who can only acknowledge');
// live: project names showed in capitals (the app's th style)
ok(/'<th scope="row" style="'\+td\+';text-align:left;text-transform:none;letter-spacing:normal;font-weight:400">/.test(grab(wt, 'wtRenderProjectList')), 'project names keep their own letter case in the list');
// live: review said "2 rooms" and the created message "2 rooms" on a Commercial project
ok(/\(isCom\?' area':' room'\)/.test(grab(wt, 'wtWizStep5')), 'the review says areas on a Commercial project');
ok(/\(proj\.job_shape==='commercial'\?' areas, ':' rooms, '\)/.test(grab(wt, 'wtCreateProject')), 'the created message says areas on a Commercial project');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
