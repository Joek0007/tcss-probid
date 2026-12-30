// r448 — proposal page breaks (Print + emailed PDF), "check before sending", small fixes, Phases locked on a closed WO.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const qsrc = R('js/quotes.js'), wosrc = R('js/workorders.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r448 proposal page breaks + check before sending + Phases lock ──');

const a = qsrc.indexOf('function _pbText('), b = qsrc.indexOf('async function _quoteCheckBeforeOut(');
const F = new Function(qsrc.slice(a, b) + '; return { _pbMarkScope, _pbKeepSmallSections, quotePreSendCheck };')();

// 1. marking a pasted Word scope
const word =
  '<div style="mso-element:para-border-div"><p class="MsoNormal"><b><span>SCOPE OF WORK</span></b></p></div>' +
  '<p class="MsoNormal">TCSS will furnish all labor and material.</p>' +
  '<p class="MsoNormal"><b><span>Warehouse Ceiling Drops (Project 1)</span></b></p>' +
  '<p class="MsoListParagraph">1.&nbsp; Furnish and install (6) Cat6 cable drops.</p>' +
  '<p class="MsoNormal"><b>Location: </b>Main plant, 100 Any St, Springfield, SC 29388</p>' +
  '<table width="624"><tr><td>Cameras</td><td>$ 4,300.00</td></tr><tr><td>Total</td><td>$ 9,000.00</td></tr></table>' +
  '<p>' + 'long text '.repeat(80) + '</p>';
const m = F._pbMarkScope(word);
const cls = re => (m.match(re) || [])[0] || '';
ok('Word heading box (bordered div around a bold line) → pb-head', /<div[^>]*class="pb-head"[^>]*>\s*<p[^>]*pb-head/.test(m));
ok('bold-only short paragraph → pb-head', /pb-head"><b><span>Warehouse Ceiling Drops/.test(m));
ok('Word numbered paragraph → pb-keep (never split)', /class="MsoListParagraph pb-keep"/.test(m));
ok('"Location:" line (part bold) is NOT a heading', /class="MsoNormal pb-keep"><b>Location/.test(m));
ok('a small pasted table stays together', /<table width="624" class="pb-keep">/.test(m));
ok('a very long paragraph is left free to flow', !/<p class="[^"]*">long text/.test(m));

// 2. small sections kept on one page, long ones not
const sec = t => '<div class="prop-section"><div class="prop-section-title">' + t + '</div><div class="scope-box">';
const small = sec('Assumptions') + '<ul><li>a</li><li>b</li></ul></div></div>';
const big = sec('Exclusions') + '<ul>' + '<li>x</li>'.repeat(14) + '</ul></div></div>';
const ks = F._pbKeepSmallSections(small + big);
ok('a short section gets pb-section', /prop-section pb-section"><div class="prop-section-title">Assumptions/.test(ks));
ok('a 14-item section does not', /<div class="prop-section"><div class="prop-section-title">Exclusions/.test(ks));

// 3. check before sending (synthetic quote shaped like the Q-2068 case)
const html =
  sec('Executive Summary').replace('scope-box', 'exec-box') + '<p>… installation of a 1-camera video surveillance system at Plant.</p></div></div>' +
  sec('Scope of Work') + F._pbMarkScope(
    '<p><b>SCOPE OF WORK</b></p><p><b>Location: </b>Main plant, 100 Any St, Springfield, SC 29388</p>' +
    '<p>5. Furnish and install (12) Cat6 cables to the camera locations.</p><p>6. Furnish and install (12) LTS cameras: (11) dome cameras and (1) panoramic camera.</p>' +
    '<p>Cable is priced on 125 ft for camera runs.</p><p><b>CLARIFICATIONS AND ASSUMPTIONS</b></p><p>1. x</p><p><b>EXCLUSIONS</b></p><p>1. y</p>') + '</div></div>' +
  sec('Assumptions') + '<ul><li>a</li></ul></div></div>' + sec('Exclusions') + '<ul><li>b</li></ul></div></div>' +
  sec('Terms &amp; Conditions') + '<ul><li>Payment terms: Net 30 from invoice date.</li></ul></div></div>';
const iss = F.quotePreSendCheck({ pt: 'Due on Receipt', adStreet: 'Riverton', adCity: 'Riverton', adState: '' }, html);
const has = re => iss.some(s => re.test(s));
ok('flags the doubled "Scope of Work" title', has(/starts with its own "Scope of Work"/));
ok('flags own Clarifications + standard Assumptions', has(/own Clarifications \/ Assumptions/));
ok('flags own Exclusions + standard Exclusions', has(/own Exclusions/));
ok('flags payment terms that disagree', has(/Payment terms are "Due on Receipt", but the proposal also says "Net 30"/));
ok('flags the summary camera count (12, not "125 ft")', has(/says 1 camera, but the scope mentions 12\./), iss.join(' | '));
ok('flags street = city', has(/street and city are both "Riverton"/));
ok('flags job site vs scope Location', has(/job site says Riverton, but the scope's Location says Springfield, SC/));
const clean = F.quotePreSendCheck({ pt: 'Net 30' }, sec('Executive Summary') + '<p>a 12-camera system</p></div></div>' + sec('Scope of Work') + '<p>(12) cameras</p></div></div>' + sec('Terms &amp; Conditions') + '<ul><li>Net 30</li></ul></div></div>');
ok('a clean proposal gives no warnings', clean.length === 0, clean.join(' | '));

// 4. wiring
ok('Print runs the check first and stops on "Go back"', /if \(!\(await _quoteCheckBeforeOut\(q, 'print'\)\)\) return;/.test(qsrc));
ok('Send runs the check first (fireEmailQuote is async)', /async function fireEmailQuote\(q\) \{\s*if \(!q\) return;\s*if \(!\(await _quoteCheckBeforeOut\(q, 'send'\)\)\) return;/.test(qsrc));
ok('the check can never block (errors → continue)', /catch\(e\) \{ return true; \}   \/\/ the check must never stop a send/.test(qsrc));
ok('Print gets a page footer with Page X of Y', /@bottom-center\{content:"' \+ _foot/.test(qsrc) && /counter\(pages\)/.test(qsrc));
ok('emailed PDF: blocks pushed off page lines before the picture', /_pdfPaginate\(el, pageDom, opts\)/.test(qsrc) && /pdf = await _pdfFromDiv\(div, \{ (repeatHeads:true, )?footer:/.test(qsrc));
ok('emailed PDF: page margins + footer per page', /pdf\.text\(\(foot \? foot \+ ' · ' : ''\) \+ 'Page '/.test(qsrc));
ok('print CSS: heading keeps with next, blocks never split, box edges on each page',
   /break-after:avoid;page-break-after:avoid/.test(qsrc) && /\.pb-keep,\.scope-box li/.test(qsrc) && /box-decoration-break:clone/.test(qsrc) && /orphans:3;widows:3/.test(qsrc));
ok('scope is marked at render', /_pbMarkScope\(sanitizeScopePreserve\(q\.notes\)\)/.test(qsrc));
ok('Acceptance block kept whole', /prop-section pb-section"><div class="prop-section-title">Acceptance/.test(qsrc));

ok('r449: emailed PDF never pushes a block inside the letterhead / two-column block', /opts\.skipInside === undefined \? '\.prop-header,\.prop-two-col'/.test(qsrc) && /el\.parentElement\.closest\(SKIP\)\) continue;/.test(qsrc));
ok('r449: a heading is pushed only for the block right after it', /if \(!\(nr\.top - prevBot < 60\)\) break;/.test(qsrc) && /var prevBot = r\.bottom;/.test(qsrc));
ok('r449: page height measured in the browser\'s own units (Text Size zoom)', /var rw = el\.getBoundingClientRect\(\)\.width \|\| 609;/.test(qsrc) && /canvas\.height \/ rh/.test(qsrc));

// 5. small fixes
ok('"mixed" summary wording reads as a sentence', /mixed:\s+\{ tone: 'with work coordinated across multiple functional areas'/.test(qsrc));
const sa = qsrc.indexOf('function quoteSiteAddress('), sb = qsrc.indexOf('\n}\n', sa) + 3;
const site = new Function(qsrc.slice(sa, sb) + '; return quoteSiteAddress;')();
ok('street equal to city shows once', site({ adStreet: 'Wilmington', adCity: 'Wilmington' }) === 'Wilmington', site({ adStreet: 'Wilmington', adCity: 'Wilmington' }));
ok('a normal address is unchanged', site({ adStreet: '1 Main St', adCity: 'Asheboro', adState: 'NC', adZip: '27205' }) === '1 Main St Asheboro, NC 27205');

// 5b. r449: the standard payment-terms clause follows the quote's Payment Terms; {company} = letterhead
const ta2 = qsrc.indexOf('function _termAlign('), tb2 = qsrc.indexOf('\n}\n', ta2) + 3;
const align = new Function(qsrc.slice(ta2, tb2) + '; return _termAlign;')();
ok('"Net 30 from invoice date." becomes the quote\'s terms, rest kept',
   align('Payment terms: Net 30 from invoice date. Retainage per the prime contract where applicable.', { pt: 'Due on Receipt' }, 'X') === 'Payment terms: Due on Receipt. Retainage per the prime contract where applicable.');
ok('no quote terms → clause unchanged', align('Payment terms: Net 30 from invoice date.', {}, 'X') === 'Payment terms: Net 30 from invoice date.');
ok('{company} filled from the letterhead', align('per {company}’s standard agreement.', {}, 'Davis Coastal Cabling') === 'per Davis Coastal Cabling’s standard agreement.');
ok('the core clause no longer names TCSS in code', !/Total Communications’ standard agreement/.test(R('js/worktracking.js')) && /\{company\}’s standard agreement/.test(R('js/worktracking.js')));
ok('the Terms section uses the aligned text', /_termAlign\(c\.text, q, cname\)/.test(qsrc));

// 6. Phases locked on a closed WO
const ta = wosrc.indexOf('function wtGetProjData('), tb = wosrc.indexOf('\n}\n', wosrc.indexOf('function renderWOTrackingTab(')) + 3;
function phases(locked, linked){
  const DB = { workOrders: [{ id: 'wo-1', wtProjectId: linked ? 'p1' : null }], wtProjects: [{ id: 'p1', name: 'Proj' }, { id: 'p2', name: 'Other' }], wtData: { p1: { items: [] } }, wtCheckoffs: [] };
  const fn = new Function('DB', 'document', '_isWOLocked', 'escHtml', 'WT', wosrc.slice(ta, tb) + '; return renderWOTrackingTab;')(
    DB, { getElementById: () => null }, () => locked, s => String(s), { data: { p1: { items: [], checkoffs: [] } } });   // r699: the job's data is in WT.data
  return fn('wo-1');
}
ok('closed + not linked: no Link / Create', !/woLinkWTProject|woCreateWTProject/.test(phases(true, false)) && /closed/.test(phases(true, false)));
ok('closed + linked: Open Project stays, no Unlink', /woOpenWTProject/.test(phases(true, true)) && !/woUnlinkWTProject/.test(phases(true, true)));
ok('open WO: Link / Create as before; no Unlink (r695: a project always has its work order)', /woLinkWTProject/.test(phases(false, false)) && !/woUnlinkWTProject/.test(phases(false, true)) && /woOpenWTProject/.test(phases(false, true)));
ok('link / create refuse on a closed WO', (wosrc.match(/_woChildWriteBlocked\(_woCurrentId, 'its project link'\)\) return;   \/\/ r448/g) || []).length === 2);
ok('r695: woUnlinkWTProject only explains, never writes', /function woUnlinkWTProject\(\) \{\n  showToast\(/.test(wosrc) && !/update\(\{ work_order_id: null \}\)/.test(wosrc));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
