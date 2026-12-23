// QA: node dev/qa.mjs   (dev server on :8994). Fails loudly; prints one JSON line per viewport.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const B = 'http://127.0.0.1:8994';
let fails = 0; const bad = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const browser = await chromium.launch();
for (const [w, h] of [[1400, 900], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  const r = await page.goto(B + '/', { waitUntil: 'networkidle' });
  bad(r.status() === 200, 'index 200');
  bad((await page.title()) === 'MINE', 'title is MINE');
  const inputs = await page.$$eval('input:not([type=range])', els => els.map(e => [e.id, e.value]));
  bad(inputs.every(([, v]) => v === ''), 'no pre-filled inputs ' + JSON.stringify(inputs.filter(([, v]) => v)));
  bad(await page.$('link[rel=icon][href="/favicon.svg"]'), 'svg favicon');
  bad(await page.$('meta[property="og:image"]'), 'og image');
  // scroll through everything so reveals fire
  const H = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < H; y += Math.round(h * 0.7)) { await page.evaluate(y => window.scrollTo(0, y), y); await page.waitForTimeout(90); }
  await page.waitForTimeout(1200);
  const hidden = await page.$$eval('.rv', els => els.filter(e => getComputedStyle(e).opacity === '0').map(e => e.className + ' ' + (e.textContent || '').slice(0, 30)));
  bad(hidden.length === 0, 'reveals all visible ' + JSON.stringify(hidden.slice(0, 4)));
  const over = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth, out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('.tape,.sky,.grain,#dust,canvas,.strata,.sr,script,style') || el.matches('canvas')) continue;
      let sc = el.parentElement, inScroll = false; while (sc && sc !== document.body) { const o = getComputedStyle(sc).overflowX; if (o === 'auto' || o === 'scroll') { inScroll = true; break; } sc = sc.parentElement; } if (inScroll) continue;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if (r.right > vw + 1 || r.left < -1) out.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    }
    return { vw, out: out.slice(0, 6), docW: document.documentElement.scrollWidth };
  });
  bad(over.out.length === 0, `no element overflows at ${w}: ` + JSON.stringify(over.out));
  const anchors = await page.$$eval('a[href^="#"]', as => as.map(a => a.getAttribute('href')).filter(h => h.length > 1 && !document.querySelector(h)));
  bad(anchors.length === 0, 'anchors resolve ' + anchors);
  const text = await page.evaluate(() => document.body.innerText);
  bad(!/\b(demo|preview)\b/i.test(text), 'no demo/preview words');
  bad(!/\b(genuinely|honestly|straightforward)\b/i.test(text), 'no banned adverbs');
  const CF = await (await fetch(B + '/api/mine?a=cfg')).json();
  bad(CF.ca ? text.includes(CF.ca) : /The token is not live yet/.test(text), 'honest token state');
  const LG = await (await fetch(B + '/api/mine?a=ledger')).json();
  bad(LG.keeper ? (LG.seals.length ? (await page.$$('#ledger .lrow')).length >= LG.seals.length : /No seals yet/.test(text)) : /No payouts yet/.test(text), 'honest ledger state');
  bad(/not affiliated/i.test(await page.evaluate(() => document.querySelector('.faq').textContent)), 'non-affiliation line in the FAQ');
  await page.waitForFunction(() => /LIVE SLOTS/.test(document.querySelector('#chainState').textContent), null, { timeout: 8000 }).catch(() => {});
  bad(/LIVE SLOTS/.test(await page.textContent('#chainState')), 'testnet websocket live');
  bad((await page.textContent('#engCpu b')).length > 3, 'cpu engine label');
  const dupes = await page.evaluate(() => { const c = {}; document.querySelectorAll('[id]').forEach(e => { c[e.id] = (c[e.id] || 0) + 1; }); return Object.keys(c).filter(k => c[k] > 1); });
  bad(dupes.length === 0, 'no duplicate ids ' + dupes);
  // announcing something (a copy, a loaded blockhash) must never touch the Live level
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /^Copy$/.test(x.textContent.trim()) && x.offsetParent); if (b) b.click(); });
  await page.waitForTimeout(300);
  bad(await page.$('#live #lpList'), 'live level intact after an announcement');
  bad(errs.length === 0, `console errors at ${w}: ` + JSON.stringify(errs.slice(0, 5)));
  const errsBefore = errs.length;
  if (w === 1400) {
    const nav = await page.$eval('.nav nav', n => { const r = n.getBoundingClientRect(); return r.left + r.width / 2; });
    bad(Math.abs(nav - 700) < 3, 'nav centred ' + nav);
    // the lab hashes what node hashes
    await page.evaluate(() => window.scrollTo(0, document.querySelector('#lab').getBoundingClientRect().top + scrollY - 100));
    const C = 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi', P = 'AbXJwkD7cjVJbm1m1XQKxnS5bJ4nPZbQf4vZcN1i3pEw', N = '0011223344556677';
    await page.fill('#labC', C); await page.fill('#labP', P); await page.fill('#labN', N);
    const shown = (await page.textContent('#labOut .row:nth-child(2) .hx')).trim();
    const dec = s => { const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; let n = 0n; for (const c of s) n = n * 58n + BigInt(A.indexOf(c)); let h = n.toString(16); h = h.padStart(64, '0'); return Buffer.from(h, 'hex'); };
    const want = crypto.createHash('sha256').update(Buffer.concat([dec(C), dec(P), Buffer.from(N, 'hex')])).digest('hex');
    bad(shown === want, `lab hash matches node (${shown.slice(0, 16)} vs ${want.slice(0, 16)})`);
    await page.evaluate(() => fetch('/dev/seed?n=6')); await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, document.querySelector('#board').getBoundingClientRect().top + scrollY));
    await page.click('#rebuild');
    await page.waitForFunction(() => /MATCH|DIFFERENT|could not|not found/.test(document.querySelector('#rebuildOut').textContent), null, { timeout: 60000 });
    bad(/MATCH/.test(await page.textContent('#rebuildOut')), 'browser rebuild matches the API board');
    for (const a of ['cfg', 'net', 'feed', 'board', 'rounds', 'ledger', 'health', 'pot']) { const s = await page.evaluate(async a => (await fetch('/api/mine?a=' + a)).status, a); bad(s === 200, `api ${a} 200 (${s})`); }
    const s = await page.evaluate(async () => (await fetch('/api/mine?a=proof&sig=abc')).status); bad(s === 400, 'bad sig 400');
    const d = await page.goto(B + '/docs', { waitUntil: 'networkidle' }); bad(d.status() === 200 && (await page.title()) === 'MINE — docs', 'docs 200');
    const dd = await page.evaluate(() => { const c = {}; document.querySelectorAll('[id]').forEach(e => { c[e.id] = (c[e.id] || 0) + 1; }); return Object.keys(c).filter(k => c[k] > 1); }); bad(dd.length === 0, 'docs no duplicate ids ' + dd);
    await page.keyboard.press('Control+k'); await page.waitForTimeout(300); bad((await page.$$('.pal-i')).length >= 20, 'docs palette lists the sections');
    const f = await page.goto(B + '/no-such-level'); bad(f.status() === 404, '404 status');
    const kr = await fetch(B + '/api/keeper'); bad(kr.status === 200 || kr.status === 401 || kr.status === 503, `keeper route answers without running (${kr.status})`);
    for (const u of ['/manifest.webmanifest', '/robots.txt']) { const x = await fetch(B + u); bad(x.status === 200, `${u} 200`); }
  }
  // the inner pages
  const feed = await (await fetch(B + '/api/mine?a=feed')).json();
  const sig = feed.proofs[0] && feed.proofs[0].sig, addr = feed.proofs[0] && feed.proofs[0].payout;
  const inner = [];
  for (const [path, check] of [[`/proof?sig=${sig}`, 'proof'], [`/miner?addr=${addr}`, 'miner'], ['/stats', 'stats'], ['/status', 'status'], ['/proof', 'empty'], ['/miner', 'empty']]) {
    const pe = []; const q = await browser.newPage({ viewport: { width: w, height: h } });
    q.on('console', m => { if (m.type() === 'error') pe.push(m.text()); }); q.on('pageerror', e => pe.push('PAGEERROR ' + e.message));
    const rr = await q.goto(B + path, { waitUntil: 'networkidle' });
    bad(rr.status() === 200, `${path} 200`);
    bad(/^MINE — /.test(await q.title()), `${path} title`);
    bad(await q.$('link[rel=manifest]'), `${path} manifest link`);
    const iv = await q.$$eval('input:not([type=range])', els => els.map(e => e.value));
    bad(iv.every(v => v === ''), `${path} no pre-filled inputs`);
    if (check === 'proof') { await q.waitForSelector('.vbox.ok', { timeout: 15000 }).catch(() => {}); bad((await q.$$('.vbox.ok')).length === 2, `${path} both verdicts valid`); }
    if (check === 'miner') { await q.waitForSelector('#hours .tr2:not(.th)', { timeout: 15000 }).catch(() => {}); bad((await q.$$('#hours .tr2:not(.th)')).length >= 1 && (await q.$$('#bars .bar')).length === 20, `${path} rounds and twenty bars`); }
    if (check === 'stats') { await q.waitForSelector('#topMiners .tr2:not(.th)', { timeout: 15000 }).catch(() => {}); bad((await q.$$('#pm i')).length === 60 && (await q.$$('#hours .tr2:not(.th)')).length === 20, `${path} 60 minute bars, 20 rounds`); }
    if (check === 'status') { await q.waitForFunction(() => !/Probing/.test(document.querySelector('#overall').textContent), null, { timeout: 15000 }).catch(() => {}); bad(/operational/.test(await q.textContent('#overall')), `${path} all operational`); }
    await q.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 70)); } });
    await q.waitForTimeout(900);
    const ov = await q.evaluate(() => { const vw = document.documentElement.clientWidth, out = []; for (const el of document.querySelectorAll('body *')) { if (el.closest('.sky,.grain,#dust,canvas,.sr,script,style,.pal') || el.matches('canvas')) continue; const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; if (r.right > vw + 1 || r.left < -1) out.push(el.tagName + '.' + el.className); } return out.slice(0, 5); });
    bad(ov.length === 0, `${path} no overflow at ${w}: ${JSON.stringify(ov)}`);
    const hid = await q.$$eval('.rv', els => els.filter(e => getComputedStyle(e).opacity === '0' && !e.closest('.hide')).length);
    bad(hid === 0, `${path} reveals visible`);
    const tx = await q.evaluate(() => document.body.innerText);
    bad(!/\b(demo|preview|genuinely|honestly|straightforward)\b/i.test(tx), `${path} words`);
    await q.keyboard.press('Control+k'); await q.waitForTimeout(300);
    bad((await q.$$('.pal-i')).length === 7, `${path} palette lists the pages`);
    await q.keyboard.press('Escape');
    const dq = await q.evaluate(() => { const c = {}; document.querySelectorAll('[id]').forEach(e => { c[e.id] = (c[e.id] || 0) + 1; }); return Object.keys(c).filter(k => c[k] > 1); });
    bad(dq.length === 0, `${path} no duplicate ids ${dq}`);
    bad(pe.length === 0, `${path} console errors ${JSON.stringify(pe.slice(0, 3))}`);
    inner.push(path.split('?')[0]);
    await q.close();
  }
  console.log(JSON.stringify({ w, docW: over.docW, vw: over.vw, errs: errsBefore, inner }));
  await page.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'QA clean');
process.exit(fails ? 1 : 0);
