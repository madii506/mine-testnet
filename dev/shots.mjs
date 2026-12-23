// Screenshots of the local site: node dev/shots.mjs [width] [height] [out-prefix] [anchors...]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [w = 1400, h = 900, pre = '/home/claude/mine/shots/s', ...anchors] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const errs = [];
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
await page.goto('http://127.0.0.1:8994/', { waitUntil: 'networkidle' });
await page.waitForTimeout(2600);
await page.screenshot({ path: `${pre}-0.jpg`, quality: 80, type: 'jpeg' });
let i = 1;
for (const a of anchors) {
  if (a.startsWith('y=')) await page.evaluate(y => window.scrollTo(0, y), +a.slice(2));
  else if (a.includes('@')) await page.evaluate(([id, f]) => { const el = document.querySelector(id); const top = el.getBoundingClientRect().top + scrollY; window.scrollTo(0, top + f * (el.offsetHeight - innerHeight)); }, a.split('@').map((v, i) => i ? +v : v));
  else await page.evaluate(id => { const el = document.querySelector(id); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 10); }, a);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${pre}-${i++}.jpg`, quality: 80, type: 'jpeg' });
}
console.log(JSON.stringify({ errs: errs.slice(0, 12) }));
await browser.close();
