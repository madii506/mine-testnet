// Full-page captures of the inner pages at one width.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [w = 1400, h = 900, pre = '/home/claude/mine/shots/pf'] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
const feed = await (await fetch('http://127.0.0.1:8994/api/mine?a=feed')).json();
const sig = feed.proofs[0].sig, addr = feed.proofs[0].payout;
const over = [];
for (const [name, url, wait] of [['proof', `/proof?sig=${sig}`, '#kv .row'], ['miner', `/miner?addr=${addr}`, '#hours .tr2'], ['stats', '/stats', '#hours .tr2'], ['status', '/status', '.pill.ok'], ['proof-empty', '/proof', '#msg'], ['miner-bad', '/miner?addr=nope', '#msg']]) {
  await p.goto('http://127.0.0.1:8994' + url, { waitUntil: 'networkidle' });
  await p.waitForSelector(wait, { timeout: 20000 }).catch(() => {});
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, 0); });
  await p.waitForTimeout(name.startsWith('status') ? 2500 : 2200);
  over.push([name, await p.evaluate(() => { const vw = document.documentElement.clientWidth, bad = []; for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (r.width && (r.right > vw + 1 || r.left < -1) && !el.closest('.nav,canvas,#dust,.grain') && !el.matches('.grain,.sky')) bad.push((el.id || el.className || el.tagName) + ':' + Math.round(r.right)); } return bad.slice(0, 6); })]);
  await p.screenshot({ path: `${pre}-${w}-${name}.jpg`, type: 'jpeg', quality: 80, fullPage: true });
}
console.log(JSON.stringify({ over, errs: errs.slice(0, 6) }));
await b.close();
