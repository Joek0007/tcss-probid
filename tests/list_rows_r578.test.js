// r578: one list look — every page data table + card lists share line/stripe/hover in ONE style block
const assert=require('assert'),fs=require('fs');const H=fs.readFileSync(__dirname+'/../index.html','utf8');
const m=H.match(/<style id="list-rows-css">([\s\S]*?)<\/style>/); assert.ok(m,'list-rows-css block');
['.page table:has(> thead) > tbody > tr','#wo-list-body > .wo-list-row','#cust-tbl > .cust-card','#cont-tbl > .cont-card','#invp-list > div'].forEach(s=>assert.ok(m[1].includes(s),'covers '+s));
assert.ok(/\{background:#f6f8fb\}/.test(m[1])&&/:hover[^{]*\{background:#eaf2fc\}/.test(m[1]),'stripe + hover');
assert.ok(/body\.dark-mode/.test(m[1]),'dark mode');
assert.strictEqual((H.match(/id="list-rows-css"/g)||[]).length,1,'one block');
console.log('r578: list rows ok');
