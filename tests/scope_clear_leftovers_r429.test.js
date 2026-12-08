// r429 — clearing the quote's Scope of Work box really clears it. On Q-2067 (12/7) an invisible Word border container
// from a November paste survived Select-all + Delete, drew a navy line under the whole scope, could not be deleted, and
// the new paste went inside it. Now: an empty box holding leftover markup is wiped on input; a paste into an empty box,
// or over everything in it (Ctrl+A then Ctrl+V), starts from a truly empty box; a paste into the middle of real content
// still lands where the cursor is. Runs the REAL handlers from index.html + the real cleaner from quotes.js in Chromium.
const { chromium } = require('playwright');
const fs = require('fs');
const Q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const HTML = fs.readFileSync(__dirname + '/../index.html', 'utf8');
function cut(src, a0, b0){ const a = src.indexOf(a0), b = src.indexOf(b0, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + a0); return src.slice(a, b); }
const CLEANER = cut(Q, 'var _WL_GLYPH', '// Like cleanScopeHtml, but PRESERVES');
const HANDLERS = cut(HTML, 'function _qqNotesBlank(el){', '// Apply placeholder + rich-text editor styles via CSS');
const LEGACY = '<div style="mso-element:para-border-div;border:none;border-bottom:solid #1F3864 1.0pt;padding:0in 0in 2.0pt 0in"><p><b>SCOPE OF WORK</b></p><p>Old November scope text.</p></div>';
const NEWPASTE = '<p class=MsoNormal><b>SCOPE OF WORK</b></p><p class=MsoNormal>New December scope text.</p>';

let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }

(async () => {
  console.log('── r429 scope box: cleared really means cleared ──');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await page.setContent('<!doctype html><html><body><div id="qq-notes" contenteditable="true" oninput="qqNotesWipeLeftovers(this)" onpaste="qqNotesPaste(event)" style="width:700px;min-height:60px"></div></body></html>');
  await page.addScriptTag({ content: CLEANER + '\nwindow.cleanScopeHtml = cleanScopeHtml;\n' + HANDLERS + '\nwindow.qqNotesPaste = qqNotesPaste; window.qqNotesWipeLeftovers = qqNotesWipeLeftovers;' });
  const box = page.locator('#qq-notes');
  const load = () => page.evaluate(h => { document.getElementById('qq-notes').innerHTML = h; }, LEGACY);
  const state = () => page.evaluate(() => { const el = document.getElementById('qq-notes'); return { html: el.innerHTML, wrapper: !!el.querySelector('div[style*="border-bottom"]'), text: el.textContent }; });
  const paste = (html) => page.evaluate(h => { const el = document.getElementById('qq-notes'); const dt = new DataTransfer(); dt.setData('text/html', h); dt.setData('text/plain', 'x');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, html);
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

  // 1) Joe's exact steps: Ctrl+A, Delete, Backspace ×3 — the wrapper (the navy line) must go too
  await load(); await box.click(); await page.keyboard.press(mod + '+a'); await page.keyboard.press('Delete');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
  let s1 = await state();
  ok('Ctrl+A → Delete → Backspace leaves a truly empty box (old Word border container gone)', !s1.wrapper && s1.html.replace(/\s|<br>/g, '') === '', s1.html);
  await paste(NEWPASTE); s1 = await state();
  ok('…and the next paste is not wrapped in anything left over', !s1.wrapper && /New December scope text/.test(s1.text) && !/Old November/.test(s1.text), s1.html);

  // 2) Ctrl+A then paste straight over it (no Delete)
  await load(); await box.click(); await page.keyboard.press(mod + '+a'); await paste(NEWPASTE);
  const s2 = await state();
  ok('Ctrl+A then paste replaces everything, container included (no navy line)', !s2.wrapper && /New December/.test(s2.text) && !/Old November/.test(s2.text), s2.html);

  // 3) box that only holds leftover markup (looks empty) → paste starts clean
  await page.evaluate(() => { document.getElementById('qq-notes').innerHTML = '<div style="border-bottom:solid #1F3864 1.0pt"><p>&nbsp;</p></div>'; });
  await box.click(); await paste(NEWPASTE);
  const s3 = await state();
  ok('a box that only LOOKS empty is wiped before the paste', !s3.wrapper && /New December/.test(s3.text), s3.html);

  // 4) a paste into the middle of real content still lands at the cursor, nothing else touched
  await page.evaluate(() => { const el = document.getElementById('qq-notes'); el.innerHTML = '<p>First line.</p><p>Second line.</p>';
    el.focus(); const r = document.createRange(); r.setStart(el.lastChild.firstChild, 'Second line.'.length); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await paste('<p class=MsoNormal>Added text.</p>');
  const s4 = await state();
  ok('pasting into existing text keeps the existing text (only an empty / fully-selected box is wiped)', /First line\./.test(s4.text) && /Second line\./.test(s4.text) && /Added text\./.test(s4.text), s4.html);

  // 5) a box holding just a divider line or a table is NOT considered empty
  const keep = await page.evaluate(() => { const el = document.getElementById('qq-notes'); el.innerHTML = '<hr>'; qqNotesWipeLeftovers(el); const a = el.innerHTML;
    el.innerHTML = '<table><tr><td></td></tr></table>'; qqNotesWipeLeftovers(el); return [a, el.innerHTML]; });
  ok('a divider line or an empty table you put there on purpose is kept', keep[0] === '<hr>' && /<table>/.test(keep[1]), JSON.stringify(keep));

  ok('no script errors', errs.length === 0, errs.join(' | '));
  await browser.close();
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.log('  ✗ harness error: ' + e.message); process.exit(1); });
