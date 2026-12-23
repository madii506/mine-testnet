// The Live level with proofs landing, a decoded transaction, the plan preview, and the nav.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [w = 1400, h = 900, pre = '/home/claude/mine/shots/v'] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.goto('http://127.0.0.1:8994/', { waitUntil: 'networkidle' });
await p.waitForTimeout(1200);
await p.evaluate(() => window.scrollTo(0, document.querySelector('#live').getBoundingClientRect().top + scrollY - 10));
for (let i = 0; i < 6; i++) { await p.evaluate(() => fetch('/dev/seed?n=2')); await p.waitForTimeout(800); }
await p.waitForTimeout(1500);
await p.screenshot({ path: `${pre}-live.jpg`, type: 'jpeg', quality: 82 });
await p.click('#lpList button[data-sig]');
await p.waitForFunction(() => /bytes, every one/.test(document.querySelector('#decTitle').textContent), null, { timeout: 15000 });
await p.waitForTimeout(1200);
await p.mouse.move(5, 5);
await p.waitForTimeout(400);
await p.screenshot({ path: `${pre}-decoder.jpg`, type: 'jpeg', quality: 82 });
const dec = await p.evaluate(() => ({ title: document.querySelector('#decTitle').textContent, meta: document.querySelector('#decMeta').textContent, legend: [...document.querySelectorAll('#decLegend button')].map(b => b.textContent), cells: document.querySelectorAll('#decBytes span').length }));
await p.evaluate(() => window.scrollTo(0, document.querySelector('#planx').getBoundingClientRect().top + scrollY - 300));
await p.fill('#potIn', '25000.5'); await p.waitForTimeout(700);
await p.screenshot({ path: `${pre}-plan.jpg`, type: 'jpeg', quality: 82 });
const plan = await p.textContent('#planOut .sum');
const health = await p.evaluate(() => [...document.querySelectorAll('#health b')].map(b => b.textContent));
console.log(JSON.stringify({ dec, plan, health, errs }));
await b.close();
