// The live layer on screen: the slot stream with proofs landing, and the hero striking for a real proof.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [w = 1400, h = 900, pre = '/home/claude/mine/shots/l'] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.goto('http://127.0.0.1:8994/', { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);
const seed = n => p.evaluate(n => fetch('/dev/seed?n=' + n), n);
await seed(2); await p.waitForTimeout(1700);
await p.screenshot({ path: `${pre}-hero.jpg`, type: 'jpeg', quality: 82 });
await p.evaluate(() => { const el = document.querySelector('.chain'); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 420); });
await p.waitForTimeout(800);
for (let i = 0; i < 6; i++) { await seed(1 + (i % 3)); await p.waitForTimeout(700); }
await p.waitForTimeout(500);
await p.screenshot({ path: `${pre}-chain.jpg`, type: 'jpeg', quality: 82 });
const st = await p.evaluate(() => ({ state: document.querySelector('#chainState').textContent, rate: document.querySelector('#chainRate').textContent, hero: document.querySelector('#slotNum').textContent, live: document.querySelector('#liveProofs').textContent }));
console.log(JSON.stringify({ st, errs }));
await b.close();
