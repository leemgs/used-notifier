const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const source = readFileSync(require('node:path').join(__dirname,'../../docs/assets/dashboard.js'),'utf8');
test('site meters show open and total issue counts, not listing counts', async()=>{
  const elements = new Map();
  const doc = { getElementById(id) {
    if (!elements.has(id)) elements.set(id,{});
    return elements.get(id);
  }};
  const items = [
    {site:'a', state:'open', count:5, createdAt:'2026-12-01T00:00:00Z', keyword:'one'},
    {site:'a', state:'closed', count:8, createdAt:'2026-12-02T00:00:00Z', keyword:'two'}
  ];
  vm.runInNewContext(source,{document:doc, GHData:{
    SITES:[{key:'a',name:'A'},{key:'b',name:'B'}],
    escapeHtml:x=>String(x),fetchWatches:async()=>({watches:[]}),
    fetchIssues:async()=>items,fmtRelative:x=>x,fmtDate:x=>x,issueCardHtml:()=>'<p>item</p>'
  }});
  await new Promise(setImmediate);
  const out=elements.get('site-breakdown').innerHTML;
  assert.match(out, /<meter class="site-ratio" min="0" max="2" value="1"/);
  assert.equal((out.match(/<meter/g)||[]).length,1);
  assert.match(out,/비율 없음 \(전체 0건\)/);
  assert.equal(elements.get('stat-items').textContent,13);
});
