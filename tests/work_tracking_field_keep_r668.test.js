// r668 — Field View keeps the search text and scroll spot when the same screen redraws (Story 9 rerun leftover).
const fs = require('fs'), path = require('path');
const wt = fs.readFileSync(path.join(__dirname, '..', 'js', 'worktracking.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(name) { const m = new RegExp('function ' + name + '\\s*\\(').exec(wt); if (!m) return ''; let d = 0, j = wt.indexOf('{', m.index);
  for (let k = j; k < wt.length; k++) { if (wt[k] === '{') d++; else if (wt[k] === '}') { d--; if (!d) return wt.slice(m.index, k + 1); } } return ''; }
console.log('r668 Field View keeps search + scroll');
const fv = grab('wtRenderFieldView');
ok(/var _wasField = WT\.view === 'field';/.test(fv) && fv.indexOf('_wasField = WT.view') < fv.indexOf("WT.view = 'field'"), 'knows whether it is redrawing the same screen (checked before the view is set)');
ok(/value="'\+escHtml\(_wasField \? \(WT\.fieldSearch\|\|''\) : ''\)\+'"/.test(fv) && /oninput="WT\.fieldSearch=this\.value;wtRenderFieldItems\(\)"/.test(fv), 'the search box keeps what was typed (escaped) and remembers each keystroke');
ok(/if \(!_wasField\) WT\.fieldSearch = '';\n  wtRenderFieldItems\(\);\n  if \(_keep\) _wtFieldScrollRestore\(_keep\);/.test(fv), 'opening Field View fresh starts with an empty search; a redraw puts the scroll back after the list is drawn');
// run the scroll helpers on fake elements
const vm = require('vm');
const main = { scrollHeight: 2000, clientHeight: 800, scrollTop: 640, parentElement: null };
const pane = { scrollHeight: 3000, clientHeight: 900, scrollTop: 1200, parentElement: null }; main.parentElement = pane;
const body = {}; pane.parentElement = body;
const root = { scrollHeight: 900, clientHeight: 900, scrollTop: 0 };
const ctx = { document: { body, scrollingElement: root, documentElement: root, getElementById: () => main } }; vm.createContext(ctx);
vm.runInContext(grab('_wtFieldScrollSave') + '\n' + grab('_wtFieldScrollRestore'), ctx);
const saved = ctx._wtFieldScrollSave();
main.scrollTop = 0; pane.scrollTop = 0;
ctx._wtFieldScrollRestore(saved);
ok(main.scrollTop === 640 && pane.scrollTop === 1200, 'every scrolling box (content pane and inner list) goes back to where it was');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
