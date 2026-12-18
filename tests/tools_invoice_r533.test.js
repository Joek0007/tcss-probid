// r533 — hand-off + return windows show every piece with its photo; waiting-for-check-in is not "Available".
// r534 — invoice font back to Arial (Joe 12/17): the PDF drawing cannot use a web font, so Inter only showed on screen.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const T = R('js/tools.js'), Q = R('js/quotes.js'), H = R('index.html');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const src = T.slice(T.indexOf('function _toolPieceThumb('), T.indexOf('function checkinTool('));
const f = new Function('escHtml', 'photoThumb', src + '; return _toolReturnPiecesHtml;')(s => String(s), (u, l) => '<img src="' + u + '">');
const tool = { name: 'Kit', photoUrl: 'k.png', linkedGroups: [{ id: 'g1', photoUrl: 'b.png' }, { id: 'g2', photoUrl: '' }] };
const full = f(tool, { isGroupSplit: false, groupsIncluded: [{ groupId: 'g1', label: 'Battery', mode: 'required', included: true }, { groupId: 'g2', label: 'Case', mode: 'optional', included: true }] });
ok(/Bring back all 3 items/.test(full) && /k\.png/.test(full) && /b\.png/.test(full) && /📦/.test(full), 'full return lists tool + 2 parts with photos (placeholder when none)');
const split = f(tool, { isGroupSplit: true, groupsIncluded: [{ groupId: 'g2', label: 'Case', mode: 'optional', included: true }] });
ok(/Bring back all 1 item</.test(split) && !/Kit/.test(split), 'parts-only return lists only its parts');
ok(f({ name: 'Drill' }, { isGroupSplit: false, groupsIncluded: [] }) === '', 'a plain tool with no parts adds no list');
ok(/_toolReturnPiecesHtml\(tool, co\)/.test(T), 'Return window shows the pieces');
const tm = T.slice(T.indexOf('function openTransferModal('), T.indexOf('function openTransferModal(') + 4000);
ok(/_toolPieceThumb\(tool\.photoUrl,tool\.name,true\)/.test(tm) && /_toolPieceThumb\(\(\(tool\.linkedGroups/.test(tm), 'hand-off window shows tool + part photos');
ok(/\(!c\.returnedAt \|\| c\.status==='pending_verify'\) && !c\.isGroupSplit && c\.status!=='verified'/.test(T), 'All Tools finds a return waiting for check-in');
ok(/⏳ Waiting for check-in/.test(T), 'shown as Waiting for check-in');
ok(/FONT = 'Arial,Helvetica,sans-serif';   \/\/ r534/.test(Q), 'r534: invoice layout back to Arial');
ok(!/_invFontFaceCSS|_invFontsReady/.test(Q) && !/inter-latin/.test(H), 'r534: no Inter loading left');
console.log((fail ? '✗' : '✓') + ' tools_invoice_r533: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
