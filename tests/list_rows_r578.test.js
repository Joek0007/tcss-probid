// r578: one list look — every page data table + card lists share line/stripe/hover in ONE style block
const assert=require('assert'),fs=require('fs');const H=fs.readFileSync(__dirname+'/../index.html','utf8');
const m=H.match(/<style id="list-rows-css">([\s\S]*?)<\/style>/); assert.ok(m,'list-rows-css block');
['.page table:has(> thead) > tbody > tr','#wo-list-body > .wo-list-row','.page .cust-card','#cont-tbl > .cont-card','#invp-list > div'].forEach(s=>assert.ok(m[1].includes(s),'covers '+s));
assert.ok(/\{background:#f3f6fa\}/.test(m[1])&&/:hover[^{]*\{background:#d3e5fd!important;box-shadow:inset 4px 0 0 #1565c0\}/.test(m[1]),'stripe + hover');
assert.ok(/body\.dark-mode/.test(m[1]),'dark mode');
assert.strictEqual((H.match(/id="list-rows-css"/g)||[]).length,1,'one block');
console.log('r578: list rows ok');
// r579: vendors, purchase orders, contracts join; no inline hover backgrounds on those list rows
['#vendor-list-body > .ven-row','#po-list-body > .po-row','.page .contract-row'].forEach(s=>assert.ok(m[1].includes(s),'covers '+s));
const PO=fs.readFileSync(__dirname+'/../js/purchaseorders.js','utf8'), CT=fs.readFileSync(__dirname+'/../js/contracts.js','utf8'), QT=fs.readFileSync(__dirname+'/../js/quotes.js','utf8');
assert.ok(/class="ven-row"/.test(PO) && /class="po-row"/.test(PO), 'vendor + PO rows classed');
assert.ok(!/onmouseover="this\.style\.background/.test(PO), 'PO/vendor rows: no inline hover');
assert.ok(!/class="contract-row"[^\n]*onmouseover/.test(CT), 'contract rows: no inline hover');
console.log('r579: vendors/POs/contracts ok');
// r581: one hover everywhere — no script paints WO rows; table cells don't cover the row's hover
const WO=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
assert.ok(!/row\.style\.background = '#f0f4ff'/.test(WO), 'WO list hover not set by script');
assert.ok(/tr:hover > td\{background:transparent\}/.test(m[1]), 'cells transparent on hover');
console.log('r581: one hover ok');
// r582: quote age key + row note; hover wins over the age tint
assert.ok(/id="q-age-key"/.test(H) && /30\+ days — follow up/.test(H), 'quote age key');
const RP=fs.readFileSync(__dirname+'/../js/reports.js','utf8');
assert.ok(/rowTip = 'Open '\+ageInfo\.days/.test(RP) && /title="'\+escHtml\(rowTip\)/.test(RP), 'quote row note');
assert.ok(/tbody > tr:hover,[^{]*\{background:#d3e5fd!important/.test(H), 'hover beats age tint');
console.log('r582: quote age key ok');
// r583: card-list hover beats the stripe (nth-child(of) outranks :hover)
assert.ok(/#wo-list-body > \.wo-list-row:hover,[^{]*\{background:#d3e5fd!important/.test(m[1]), 'card hover wins over stripe');
console.log('r583: striped rows turn blue too');
// r584: managed services rows join; no whole-row yellow / inline hover
const RC=fs.readFileSync(__dirname+'/../js/recurring.js','utf8');
assert.ok(m[1].split('rc-list-row').length-1>=8, 'managed services in the shared look');
assert.ok(!/row\.onmouseover = function\(\)\{ this\.style\.background='#f0f4ff'/.test(RC) && !/cursor:pointer;background:'\+\(dnb\?'#fffde7'/.test(RC), 'no yellow rows / inline hover');
console.log('r584: managed services ok');
