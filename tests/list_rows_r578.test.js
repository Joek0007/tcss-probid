// r578: one list look — every page data table + card lists share line/stripe/hover in ONE style block
const assert=require('assert'),fs=require('fs');const H=fs.readFileSync(__dirname+'/../index.html','utf8');
const m=H.match(/<style id="list-rows-css">([\s\S]*?)<\/style>/); assert.ok(m,'list-rows-css block');
['.page table:has(> thead) > tbody > tr','#wo-list-body > .wo-list-row','#cust-tbl > .cust-card','#cont-tbl > .cont-card','#invp-list > div'].forEach(s=>assert.ok(m[1].includes(s),'covers '+s));
assert.ok(/\{background:#eef2f7\}/.test(m[1])&&/:hover[^{]*\{background:#dbe9fb\}/.test(m[1]),'stripe + hover');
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
