// r511 — found by the r510 live check: (1) Save PDF said "PDF maker still loading" because the
// libraries are loaded on first use; (2) Print/PDF/Email read the saved row, so an unsaved stage
// change was missing from the sheet. Both now handled before the sheet is built.
const fs = require('fs'), path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', 'js', 'leads.js'), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
ok(/async function _ldPdfLibs\(\)/.test(s), 'PDF libraries have a loader');
ok(/html2canvas\/1\.4\.1\/html2canvas\.min\.js/.test(s) && /jspdf\/2\.5\.1\/jspdf\.umd\.min\.js/.test(s), 'loader uses the same library versions as the proposal email');
const pdf = s.slice(s.indexOf('async function _ldSheetPdf'), s.indexOf('async function _ldSheetPdf') + 600);
ok(/await _ldPdfLibs\(\)/.test(pdf), 'Save PDF / email PDF loads the libraries first');
ok(!/still loading/.test(pdf), 'no more "still loading" dead end');
ok(/async function _ldSaveOpenFirst\(id\)/.test(s), 'save-open-window-first helper exists');
ok(/ldSave\(id, \{ keepOpen: true \}\)/.test(s.slice(s.indexOf('async function _ldSaveOpenFirst'))), 'helper saves and keeps the window open');
const data = s.slice(s.indexOf('async function _ldSheetData'), s.indexOf('async function _ldSheetData') + 200);
ok(/_ldSaveOpenFirst\(id\)/.test(data), 'Print and Save PDF save the open lead first');
const em = s.slice(s.indexOf('async function ldSheetEmail'), s.indexOf('async function ldSheetEmail') + 200);
ok(/_ldSaveOpenFirst\(id\)/.test(em), 'Email saves the open lead first');
ok(/ldLoadActivities\(id\)/.test(s.slice(s.indexOf('async function _ldSaveOpenFirst'), s.indexOf('async function _ldSaveOpenFirst')+500)), 'r512: open window timeline redraws after the save-first');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
