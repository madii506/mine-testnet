// The inner pages: proof, miner, stats, status.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [w = 1400, h = 900, pre = '/home/claude/mine/shots/pg'] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
const feed = await (await fetch('http://127.0.0.1:8994/api/mine?a=feed')).json();
const sig = feed.proofs[0].sig, addr = feed.proofs[0].payout;
const out = {};
for (const [name, url, wait] of [['proof', `/proof?sig=${sig}`, '#kv .row'], ['miner', `/miner?addr=${addr}`, '#hours .tr2'], ['stats', '/stats', '#hours .tr2'], ['status', '/status', '.pill.ok']]) {
  await p.goto('http://127.0.0.1:8994' + url, { waitUntil: 'networkidle' });
  await p.waitForSelector(wait, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(name === 'status' ? 2500 : 1800);
  await p.screenshot({ path: `${pre}-${name}.jpg`, type: 'jpeg', quality: 82 });
  if (name === 'proof') { await p.evaluate(() => window.scrollTo(0, 700)); await p.waitForTimeout(1200); await p.screenshot({ path: `${pre}-${name}2.jpg`, type: 'jpeg', quality: 82 }); out.proof = await p.$$eval('.vbox b', x => x.map(y => y.textContent)); }
  if (name === 'status') out.status = await p.textContent('#overall');
  if (name === 'stats') out.stats = await p.$$eval('#kpis b', x => x.map(y => y.textContent));
  if (name === 'miner') out.miner = await p.$$eval('#kpis b', x => x.map(y => y.textContent));
}
console.log(JSON.stringify({ out, errs: errs.slice(0, 6) }));
await b.close();
