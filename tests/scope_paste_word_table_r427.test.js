// r427 — pasting a Word scope of work into the quote's Scope of Work box keeps its TABLE (rows × columns, full width,
// column widths, right-aligned amounts, bold totals), its numbered lists with Word's own numbers (a list that runs on
// across headings keeps 3., 4. …), and drops Word's leftover marker characters. Before r427 the paste cleaner had no
// rule for tables: every cell became its own line, so a 2-column price table came out stacked (Joe, Q-2067, 12/7).
// Fixture = the Aegis Q-2067 Rev 12/7/26 Word document rebuilt in Word's clipboard HTML format (MsoNormal / MsoList
// paragraphs with <![if !supportLists]> markers, MsoTableGrid with td width) — a reconstruction, not a captured clipboard.
const { chromium } = require('playwright');
const fs = require('fs');
const Q = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const HTML = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const FIX = fs.readFileSync(__dirname + '/fixtures/aegis_q2067_word_paste.html', 'utf8');

function cut(src, startMark, endMark){ const a = src.indexOf(startMark), b = src.indexOf(endMark, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + startMark); return src.slice(a, b); }
const CLEANER = cut(Q, 'var _WL_GLYPH', '// Like cleanScopeHtml, but PRESERVES');
const PASTE = cut(HTML, 'function _qqNotesBlank(el){', '// Apply placeholder + rich-text editor styles via CSS');   // r429: helpers sit just above qqNotesPaste

let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }

(async () => {
  console.log('── r427 Word scope paste keeps tables + numbering ──');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e).split('\n')[0]));
  await page.setContent('<!doctype html><html><body><div id="qq-notes" contenteditable="true" style="width:800px"></div></body></html>');
  await page.addScriptTag({ content: CLEANER + '\nwindow.cleanScopeHtml = cleanScopeHtml;\n' + PASTE + '\nwindow.qqNotesPaste = qqNotesPaste;' });

  // paste through the REAL handler, the way the browser delivers a Word paste
  const r = await page.evaluate((fx) => {
    const el = document.getElementById('qq-notes'); el.focus();
    const dt = new DataTransfer(); dt.setData('text/html', fx); dt.setData('text/plain', 'x');
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    qqNotesPaste(ev);
    const t = el.querySelector('table');
    const rows = t ? [...t.querySelectorAll('tr')] : [];
    const cols = t ? [...t.querySelectorAll('col')].map(c => c.style.width) : [];
    const ols = [...el.querySelectorAll('ol')].map(o => ({ start: o.getAttribute('start') || '1', n: o.children.length, first: (o.children[0] || {}).textContent }));
    return {
      prevented: ev.defaultPrevented,
      tables: el.querySelectorAll('table').length,
      rows: rows.length,
      cells: rows.map(r => r.querySelectorAll('td,th').length),
      firstRow: rows[0] ? [...rows[0].cells].map(c => c.textContent.trim()) : [],
      lastRow: rows[5] ? [...rows[5].cells].map(c => c.textContent.trim()) : [],
      lastBold: rows[5] ? !!rows[5].querySelector('strong') : false,
      tableWidth: t ? t.getBoundingClientRect().width : 0, boxWidth: el.getBoundingClientRect().width,
      cellSideBySide: rows[0] ? rows[0].cells[0].getBoundingClientRect().top === rows[0].cells[1].getBoundingClientRect().top : false,
      cols, ols,
      leftoverMarkers: /(^|\n)\s*[·•●]\s/.test(el.innerText) || /\[if !supportLists\]|mso-|MsoNormal|<o:p>/i.test(el.innerHTML),
      headings: ['SCOPE OF WORK','Data Outlets','PRICING','CLARIFICATIONS AND ASSUMPTIONS','EXCLUSIONS','ACCEPTANCE'].every(h => [...el.querySelectorAll('strong')].some(s => s.textContent.trim().startsWith(h))),
      rightAligned: rows.some(r => r.cells[1] && r.cells[1].style.textAlign === 'right'),
      html: el.innerHTML
    };
  }, FIX);

  ok('the paste is handled by the scope box (not the raw browser paste)', r.prevented);
  ok('the pricing table survives as ONE table', r.tables === 1, 'tables=' + r.tables);
  ok('6 rows × 2 columns, like the Word document', r.rows === 6 && r.cells.every(n => n === 2), JSON.stringify(r.cells));
  ok('cells sit side by side (description | amount), not stacked', r.cellSideBySide && r.firstRow[0].startsWith('Accepted proposal') && r.firstRow[1] === '$12,430.00', JSON.stringify(r.firstRow));
  ok('the table goes all the way across the box', r.tableWidth >= r.boxWidth - 2, r.tableWidth + ' of ' + r.boxWidth);
  ok('column widths follow Word (about 73% / 27%)', r.cols.length === 2 && Math.abs(parseFloat(r.cols[0]) - 73.2) < 1, JSON.stringify(r.cols));
  ok('revised total row kept, bold', r.lastRow[0].startsWith('REVISED TOTAL') && r.lastRow[1] === '$14,524.41' && r.lastBold, JSON.stringify(r.lastRow));
  ok('Word right-alignment of an amount is kept', r.rightAligned);
  ok('headings kept bold (Scope of Work, Data Outlets, Pricing, Clarifications, Exclusions, Acceptance)', r.headings);
  const sow = r.ols.filter(o => /Furnish|Terminate|Install|Camera|Aim|All cable|Test all|Mobilization|Daily/.test(o.first));
  ok('Scope of Work numbering runs on across headings like Word (1, 3, 5, 7 … not 1, 1, 1)', sow.length >= 6 && sow[0].start === '1' && sow[1].start === '3' && sow[2].start === '5', JSON.stringify(sow.map(o => o.start)));
  ok('Clarifications = one numbered list of 23, Exclusions = one numbered list of 16', r.ols.some(o => o.n === 23 && o.start === '1') && r.ols.some(o => o.n === 16 && o.start === '1'), JSON.stringify(r.ols.map(o => o.n + '@' + o.start)));
  ok('no Word leftovers (marker numbers / dots, supportLists, mso styles, MsoNormal, <o:p>)', !r.leftoverMarkers && !/>\s*\d{1,2}\.\s*(&nbsp;|\s)/.test(r.html.replace(/<ol[^>]*>/g,'')));
  ok('no script errors', errs.length === 0, errs.join(' | '));

  // a pasted table with merged cells keeps the merge; junk attributes never pass
  const m = await page.evaluate(() => cleanScopeHtml('<table onclick="x()"><tr><td colspan=2 style="background:url(javascript:alert(1));width:9in">A</td></tr><tr><td width=100>B</td><td width=300 style="background-color:#ffff00">C</td></tr></table>'));
  ok('merged cells keep colspan; highlight kept; scripts / urls / fixed widths dropped', /colspan="2"/.test(m) && /background-color:(#ffff00|rgb\(255, 255, 0\))/i.test(m) && !/onclick|javascript|9in/i.test(m) && /<col style="width:25%"><col style="width:75%">/.test(m), m);

  await browser.close();
  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.log('  ✗ harness error: ' + e.message); process.exit(1); });
