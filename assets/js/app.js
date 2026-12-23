// MINE: the page. Reads the API, drives the shaft, runs the lab, the miner, the board and the ledger.
import * as F from './minefmt.js';
import { sha256, hex, zeros, prover, zerosW, hexW } from './sha.js';
import { rpc, explorer, explorerAddr } from './rpc.js';
import { Miner } from './miner.js';
import { wallets, onWallets, addressFrom } from './wallet.js';
import { hero, strike, dust, dustStreak } from './scene.js';
import { rounds } from './rounds.js';
import { treemap } from './treemap.js';
import { palette } from './palette.js';
import { toast, skel } from './toast.js';
import { trace } from './sha.js';
import { Live } from './live.js';
import { slotStream } from './stream.js';
import { shareCard, postText } from './share.js';
import { sparks, magnetic, flash, flipStart, flipEnd, burst } from './fx.js';
import { simdSupported } from './sha4.js';
import { unb64 } from './rpc.js';
import { render as renderTx } from './decoder.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (reduce) document.documentElement.classList.add('no-motion');
const API = '/api/mine';
const S = { cfg: null, D: F.DIFFICULTY, net: null, netAt: 0, board: {}, sel: null, ledger: null, feed: [], lenis: null, chal: null, miner: null };
const n0 = new Intl.NumberFormat('en-US');
const fmt = n => (n === null || n === undefined || Number.isNaN(n) ? '—' : n0.format(n));
const short = (a, k = 4) => (a ? a.slice(0, k) + '…' + a.slice(-k) : '—');
const say = t => { $('#say').textContent = t; };
function fmtRate(h) {
  if (!h) return '—';
  const u = [['GH/s', 1e9], ['MH/s', 1e6], ['kH/s', 1e3]];
  for (const [l, v] of u) if (h >= v) return `${(h / v).toFixed(h / v >= 100 ? 0 : h / v >= 10 ? 1 : 2)}<small>${l}</small>`;
  return `${Math.round(h)}<small>H/s</small>`;
}
function fmtDur(s) {
  if (!isFinite(s) || s <= 0) return '—';
  if (s < 1) return `${Math.round(s * 1000)} ms`;
  if (s < 90) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  if (s < 5400) return `${(s / 60).toFixed(1)} min`;
  if (s < 172800) return `${(s / 3600).toFixed(1)} h`;
  return `${fmt(Math.round(s / 86400))} days`;
}
const big = n => (n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : fmt(Math.round(n)));
async function get(a, q = '') {
  const r = await fetch(`${API}?a=${a}${q}`, { cache: 'no-store' });
  const j = await r.json().catch(() => ({ error: `The API answered ${r.status}.` }));
  if (!r.ok || j.error) throw new Error(j.error || `The API answered ${r.status}.`);
  return j;
}
function copy(text, label = 'Copied') {
  navigator.clipboard && navigator.clipboard.writeText(text).then(() => say(label + '.'), () => say('Copy failed.'));
}
function zeroHex(h, z) {               // leading zero bits highlighted, whole nibbles
  const nib = Math.floor(z / 4);
  return `<span class="z">${h.slice(0, nib)}</span>${h.slice(nib)}`;
}

// ---------------------------------------------------------------- headings, reveals, smooth scroll
function splitHeadings() {
  for (const el of $$('.split')) {
    let i = 0;
    const walk = node => {
      for (const ch of [...node.childNodes]) {
        if (ch.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const part of ch.textContent.split(/(\s+)/)) {
            if (!part) continue;
            if (/^\s+$/.test(part)) { frag.append(' '); continue; }
            const w = document.createElement('span'); w.className = 'w';
            const s = document.createElement('span'); s.textContent = part; s.style.transitionDelay = `${Math.min(i++ * 55, 900)}ms`;
            w.append(s); frag.append(w);
          }
          ch.replaceWith(frag);
        } else if (ch.nodeType === 1 && ch.tagName !== 'BR') walk(ch);
      }
    };
    walk(el);
  }
}
function reveals() {
  const els = $$('.rv, .split');
  if (reduce || !('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('vis')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('vis'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach(e => io.observe(e));
  const sweep = () => { const h = innerHeight; for (const e of els) if (!e.classList.contains('vis') && e.getBoundingClientRect().top < h * 0.95) e.classList.add('vis'); };
  addEventListener('hashchange', () => setTimeout(sweep, 60));
  let t; addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(sweep, 140); }, { passive: true });
  setTimeout(sweep, 300);
}
async function smooth() {
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
    const id = a.getAttribute('href'); if (id.length < 2) return;
    const el = document.querySelector(id); if (!el) return;
    e.preventDefault();
    if (S.lenis) S.lenis.scrollTo(el, { offset: el.id === 'top' ? 0 : -10, duration: 1.4 });
    else el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    history.pushState(null, '', id);
  });
  if (reduce || !matchMedia('(pointer: fine)').matches) return;
  try {
    const { default: Lenis } = await import('./vendor/lenis.mjs');
    S.lenis = new Lenis({ autoRaf: true, lerp: 0.09, smoothWheel: true, allowNestedScroll: true });
  } catch {}
}

// ---------------------------------------------------------------- the shaft: depth, sky, rail, nav
const STOPS = [[0, [91, 59, 230]], [0.18, [79, 46, 214]], [0.38, [62, 36, 178]], [0.58, [44, 24, 132]], [0.78, [26, 14, 82]], [1, [13, 10, 31]]];
const BOTTOM = 1500;
function skyAt(p) {
  for (let i = 1; i < STOPS.length; i++) if (p <= STOPS[i][0]) {
    const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], t = (p - a) / (b - a);
    return ca.map((v, k) => Math.round(v + (cb[k] - v) * t));
  }
  return STOPS[STOPS.length - 1][1];
}
function navInd() {
  const ind = $('.nav-ind'), on = $('.nav a.on'), nav = $('.nav nav');
  if (!ind) return;
  if (!on) { ind.classList.remove('on'); return; }
  const r = on.getBoundingClientRect(), n = nav.getBoundingClientRect();
  ind.style.left = `${r.left - n.left + nav.scrollLeft + 12}px`; ind.style.width = `${Math.max(10, r.width - 24)}px`; ind.classList.add('on');
  if (innerWidth <= 760 && (r.left < n.left || r.right > n.right)) nav.scrollTo({ left: nav.scrollLeft + r.left - n.left - 40, behavior: reduce ? 'auto' : 'smooth' });
}
function shaft() {
  const levels = $$('[data-level]'), marks = $('#marks'), root = document.documentElement;
  let max = 1, railH = 1, mH = 1, tops = [];
  function measure() {
    max = Math.max(1, root.scrollHeight - innerHeight);
    railH = (marks.getBoundingClientRect().height || 1);
    mH = $('.shaft-m').getBoundingClientRect().height - 14;
    tops = levels.map(l => Math.min(1, Math.max(0, (l.offsetTop - 40) / max)));
    marks.innerHTML = '';
    levels.forEach((l, i) => {
      const li = document.createElement('li'); li.textContent = l.dataset.level; li.style.top = `${tops[i] * 100}%`; marks.append(li);
      const d = Math.round((tops[i] * BOTTOM) / 10) * 10, dm = $('.kicker .dm', l);
      if (dm) { dm.dataset.d = String(i === 0 ? 0 : d); if (!dm.dataset.done) dm.textContent = i === 0 ? '0 m' : `−${fmt(d)} m`; }
    });
    $$('.strata').forEach(s => { const d = Math.round((Math.min(1, s.offsetTop / max) * BOTTOM) / 10) * 10; s.dataset.depth = `−${fmt(d)} m`; });
    update();
  }
  let ticking = false, lastY = scrollY, swing = 0;
  function update() {
    ticking = false;
    const v = scrollY - lastY; lastY = scrollY;
    if (!reduce) { swing = Math.max(-14, Math.min(14, v * 0.12)); $('.cage').style.setProperty('--rot', `${swing.toFixed(1)}deg`); clearTimeout(update.t); update.t = setTimeout(() => $('.cage').style.setProperty('--rot', '0deg'), 120); }
    const p = Math.min(1, Math.max(0, scrollY / max));
    const c = skyAt(p);
    root.style.setProperty('--sky', `rgb(${c[0]},${c[1]},${c[2]})`);
    $('.cage').style.setProperty('--cy', `${p * (railH - 20)}px`);
    $('#cageM').style.setProperty('--cy', `${p * mH}px`);
    $('#depthNum').textContent = p < 0.002 ? '0' : `−${fmt(Math.round(p * BOTTOM))}`;
    let on = 0; tops.forEach((t, i) => { if (p + 0.01 >= t) on = i; });
    $$('li', marks).forEach((li, i) => li.classList.toggle('on', i === on));
    $('.nav').classList.toggle('solid', scrollY > 40);
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', measure);
  new ResizeObserver(() => measure()).observe(document.body);
  measure();
  // each level's depth counts up the first time its plate is seen
  if (!reduce) {
    const io2 = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return; io2.unobserve(e.target);
      const dm = e.target, target = Number(dm.dataset.d || 0), t0 = performance.now(); dm.dataset.done = '1';
      if (!target) return;
      const tick = now => { const k = Math.min(1, (now - t0) / 1000), v = Math.round(target * (1 - (1 - k) ** 3) / 10) * 10; dm.textContent = `−${fmt(v)} m`; if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }), { threshold: 1 });
    $$('.kicker .dm').forEach(d => io2.observe(d));
  }
  // nav: mark the section in view (only in-page links)
  const links = $$('.nav a').filter(a => a.getAttribute('href').startsWith('#'));
  const targets = links.map(a => $(a.getAttribute('href'))).filter(Boolean);
  const io = new IntersectionObserver(() => {
    let best = null, bestTop = -Infinity;
    for (const t of targets) { const r = t.getBoundingClientRect(); if (r.top < innerHeight * 0.45 && r.top > bestTop && r.bottom > 80) { best = t; bestTop = r.top; } }
    links.forEach(a => a.classList.toggle('on', best && a.getAttribute('href') === '#' + best.id));
    navInd();
  }, { threshold: [0, 0.2, 0.5, 1] });
  addEventListener('resize', navInd);
  targets.forEach(t => io.observe(t));
  addEventListener('scroll', () => io.takeRecords && io.takeRecords(), { passive: true });
}

// ---------------------------------------------------------------- live clusters
function netView() {
  const n = S.net, t = n && n.testnet, m = n && n.mainnet;
  const ok = t && !t.error;
  $('#slotChip .led').className = 'led ' + (ok ? 'on' : n ? 'off' : '');
  const put = (k, v) => { const el = $(`[data-k="${k}"]`); if (el) flash(el, v); };
  for (const [pre, c] of [['t', t], ['m', m]]) {
    const good = c && !c.error;
    put(`${pre}.slot`, good ? fmt(c.slot) : '—');
    put(`${pre}.height`, good ? fmt(c.height) : '—');
    put(`${pre}.tps`, good && c.tps ? fmt(c.tps) : '—');
    put(`${pre}.nonVoteTps`, good && c.nonVoteTps ? fmt(c.nonVoteTps) : '—');
    put(`${pre}.slotMs`, good && c.slotMs ? `${c.slotMs} ms` : '—');
    put(`${pre}.epoch`, good ? fmt(c.epoch) : '—');
    put(`${pre}.version`, good && c.version ? c.version : '—');
    const bar = $(`[data-bar="${pre}"]`); if (bar) bar.style.width = good ? `${((c.slotIndex / c.slotsInEpoch) * 100).toFixed(1)}%` : '0';
  }
  const note = $('#clNote');
  if (!n) note.textContent = 'Reading both clusters…';
  else if (!ok) note.textContent = `Testnet did not answer (${(t && t.error) || 'no reply'}). Retrying every few seconds.`;
  else note.textContent = `Live from both clusters' public RPCs. Transactions per second averaged over the last ${t.minutes || 30} minutes.${m && m.error ? ' Mainnet did not answer this time.' : ''}`;
}
async function pollNet() {
  try { S.net = await get('net'); S.netAt = Date.now(); } catch (e) { S.net = { testnet: { error: e.message }, mainnet: { error: e.message } }; }
  netView();
  setTimeout(pollNet, document.hidden ? 30000 : 8000);
}
function slotTicker() {
  const el = $('#slotNum');
  setInterval(() => {
    const t = S.net && S.net.testnet;
    if (S.wsSlot && S.live && S.live.state === 'live') { el.textContent = `SLOT ${fmt(S.wsSlot)} · LIVE`; return; }
    if (!t || t.error) { el.textContent = S.net ? 'offline' : 'connecting'; return; }
    const est = t.slot + Math.floor((Date.now() - S.netAt) / (t.slotMs || 400));
    el.textContent = `SLOT ${fmt(est)} · ${t.slotMs || 400} MS`;
  }, 200);
}

// ---------------------------------------------------------------- the lab: hash it yourself
function lab() {
  const C = $('#labC'), P = $('#labP'), N = $('#labN'), out = $('#labOut');
  const seek = $('#rndSeek'), playB = $('#rndPlay');
  const R = rounds($('#rndCv'), {
    onStep: (st, T, D) => {
      seek.value = String(st);
      const z = (() => { for (let i = 0; i < 8; i++) if (T.digest[i] !== 0) return i * 32 + Math.clz32(T.digest[i]); return 256; })();
      const src = $('#rnd').dataset.src ? `Replaying ${$('#rnd').dataset.src}. ` : '';
      $('#rndInfo').textContent = src + (st === 0 ? 'Round 0: the midstate, loaded once per challenge.' : st < 64 ? `Round ${st} of 64 · a and e take new values, the other six shift down a row.` : `Done. Midstate + final state = the hash: ${z} zero bits, ${z >= D ? 'a valid proof' : `${D - z} short of ${D}`}.`);
    },
    onPlay: on => { playB.textContent = on ? 'Pause' : 'Play'; },
  });
  S.rounds = R;
  playB.addEventListener('click', () => (R.playing ? R.pause() : R.play()));
  seek.addEventListener('input', () => { R.pause(); R.seek(Number(seek.value)); });
  const loadTrace = (c, p, n, play) => {
    const dv = new DataView(n.buffer, n.byteOffset, 8), t = trace(c, p, dv.getUint32(0, true), dv.getUint32(4, true));
    R.load(t, S.D); if (play) R.play(); else R.seek(64);
  };
  // while nobody has typed in the lab, the visualizer replays the newest proof that landed on testnet
  let auto = true, autoSig = null;
  const autoReplay = () => {
    if (!auto || R.playing) return;
    const p = (S.live && [...S.live.proofs].reverse().find(x => x.ok)) || S.feed.find(x => x.challenge && x.nonce);
    if (!p || p.sig === autoSig) return;
    try {
      const n = Uint8Array.from(p.nonce.match(/../g).map(h => parseInt(h, 16)));
      autoSig = p.sig; loadTrace(F.b58decode(p.challenge), F.b58decode(p.payout), n, !reduce);
      $('#rnd').dataset.src = `the newest proof on testnet, ${short(p.sig, 5)}`;
    } catch {}
  };
  S.autoReplay = autoReplay;
  new IntersectionObserver(es => es.forEach(e => { S.rndVisible = e.isIntersecting; if (e.isIntersecting) autoReplay(); }), { threshold: 0.35 }).observe($('#rnd'));
  [C, P, N].forEach(i => i.addEventListener('input', () => { auto = false; delete $('#rnd').dataset.src; }));
  const parse = () => {
    let c = null, p = null, n = null;
    try { const b = F.b58decode(C.value.trim()); if (b.length === 32) c = b; } catch {}
    try { const b = F.b58decode(P.value.trim()); if (b.length === 32) p = b; } catch {}
    const nv = N.value.trim().toLowerCase(); if (/^[0-9a-f]{16}$/.test(nv)) n = Uint8Array.from(nv.match(/../g).map(h => parseInt(h, 16)));
    C.classList.toggle('bad', !!C.value.trim() && !c); P.classList.toggle('bad', !!P.value.trim() && !p); N.classList.toggle('bad', !!N.value.trim() && !n);
    return { c, p, n };
  };
  function show({ c, p, n }, extra = '') {
    if (!c || !p || !n) { out.innerHTML = `<p class="muted">${!C.value && !P.value && !N.value ? 'Fill the three fields, or take the live blockhash and roll, and the hash is computed here in your browser.' : 'Waiting for a 32-byte challenge, a 32-byte payout and an 8-byte nonce.'}</p>`; return; }
    const pre = new Uint8Array(72); pre.set(c); pre.set(p, 32); pre.set(n, 64);
    loadTrace(c, p, n, show.play); show.play = false;
    const h = sha256(pre), z = zeros(h), hx = hex(h), D = S.D, pts = F.points(z, D);
    out.innerHTML = `
      <div class="row"><span>Preimage</span><div class="hx"><span class="c">${hex(c)}</span><span class="p">${hex(p)}</span><span class="o">${hex(n)}</span></div></div>
      <div class="row"><span>SHA-256</span><div class="hx">${zeroHex(hx, z)}</div></div>
      <div class="row"><span>Zero bits</span><div><b>${z}</b> of ${D} needed</div></div>
      <div class="row"><span>Verdict</span><div>${z >= D ? `<span class="verdict ok">VALID · ${pts} point${pts > 1 ? 's' : ''}</span>` : `<span class="verdict no">NOT YET · ${D - z} bit${D - z > 1 ? 's' : ''} short</span>`}</div></div>${extra}`;
  }
  const run = () => show(parse());
  [C, P, N].forEach(i => i.addEventListener('input', run));
  $('#labLive').addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Reading testnet…';
    try {
      const r = await rpc(S.cfg ? S.cfg.rpc : F.TESTNET, 'getLatestBlockhash', [{ commitment: 'confirmed' }]);
      C.value = r.value.blockhash; S.chal = r.value.blockhash; run(); say('Live blockhash loaded.');
      b.textContent = `Slot ${fmt(r.context.slot)} ✓`;
    } catch (err) { b.textContent = 'Testnet did not answer, try again'; }
    setTimeout(() => { b.disabled = false; b.textContent = 'Use the live blockhash'; }, 2600);
  });
  $('#labRoll').addEventListener('click', async e => {
    const { c, p } = parse();
    if (!c || !p) { out.innerHTML = '<p class="muted">Rolling needs a challenge and a payout first. Take the live blockhash and paste any address.</p>'; return; }
    const b = e.currentTarget; b.disabled = true;
    const run2 = prover(c, p), hi = crypto.getRandomValues(new Uint32Array(1))[0];
    let lo = 0, best = -1, bestLo = 0, n = 0; const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      for (let i = 0; i < 20000; i++, lo++) { const z = zerosW(run2(lo, hi)); if (z > best) { best = z; bestLo = lo; } }
      n += 20000; b.textContent = `${big(n)} tries…`;
      await new Promise(r => setTimeout(r, 0));
    }
    const secs = (performance.now() - t0) / 1000;
    N.value = hex(F.nonceBytes(bestLo, hi));
    show.play = true;
    show(parse(), `<div class="row"><span>Rolled</span><div>${fmt(n)} tries in ${secs.toFixed(1)} s on one thread: ${fmtRate(n / secs).replace(/<\/?small>/g, ' ')}. Best: ${best} zero bits.</div></div>`);
    b.disabled = false; b.textContent = 'Roll for 2 seconds';
  });
  $('#labReplay').addEventListener('click', () => {
    const p = S.live && [...S.live.proofs].reverse().find(x => x.ok);
    if (!p) { out.innerHTML = '<p class="muted">No proof has landed on testnet since this page opened. Start the miner, or wait for one.</p>'; return; }
    auto = false; delete $('#rnd').dataset.src;
    C.value = p.challenge; P.value = p.payout; N.value = p.nonce; show.play = true; run(); say('The latest proof from testnet is in the fields.');
  });
  $('#verify').addEventListener('submit', async e => {
    e.preventDefault();
    const sig = $('#vSig').value.trim(), o = $('#vOut');
    if (!sig) return;
    o.classList.remove('hide'); o.innerHTML = '<p class="muted">Reading the transaction from testnet, in this browser…</p>';
    let mineV = null;
    try {
      const r = await rpc(S.cfg ? S.cfg.rpc : F.TESTNET, 'getTransaction', [sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
      if (r) { const e = r.blockTime ? F.epochOf(r.blockTime) : null, D = (e !== null && S.board[e] && S.board[e].D) || S.D; mineV = r.meta && r.meta.err ? { ok: false, reason: 'failed on testnet' } : F.verifyProof(F.readTx(unb64(r.transaction[0])), D); mineV.D = D; }
    } catch (err) { mineV = { ok: false, reason: 'testnet did not answer this browser: ' + err.message }; }
    try {
      const v = await get('proof', `&sig=${encodeURIComponent(sig)}`);
      const rows = [
        ['This browser', mineV ? (mineV.ok ? `<span class="verdict ok">VALID · z=${mineV.z} ≥ ${mineV.D}</span> recomputed here from the raw transaction` : `<span class="verdict no">NOT A PROOF</span> ${mineV.reason || ''}`) : 'not found on testnet yet'],
        ['Server', v.ok ? `<span class="verdict ok">VALID · ${v.points} point${v.points > 1 ? 's' : ''}</span>` : `<span class="verdict no">NOT A PROOF</span> ${v.reason || ''}`],
        ['Transaction', `<a href="${explorer(v.sig, 'testnet')}" target="_blank" rel="noopener">${short(v.sig, 10)} ↗</a>`],
        ['Slot', `${fmt(v.slot)} · ${v.t ? new Date(v.t * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '—'}`],
        ['Hour', v.e === null ? '—' : `${fmt(v.e)} · difficulty ${v.D}`],
        ['Signer', v.signer || '—'],
        ['Blockhash', v.blockhash || '—'],
        ['Payout', v.payout || '—'],
        ['Nonce', v.nonce || '—'],
        ['SHA-256', v.hash ? `<span class="hx">${zeroHex(v.hash, v.z)}</span>` : '—'],
        ['Memo', v.memo ? v.memo.replace(/</g, '&lt;') : '—'],
        ['Size · fee', `${fmt(v.size)} bytes · ${fmt(v.fee)} lamports`],
      ];
      o.innerHTML = rows.map(([k, val]) => `<div class="row"><span>${k}</span><div>${val}</div></div>`).join('');
    } catch (err) { o.innerHTML = `<p class="muted">${err.message}</p>`; }
  });
}

// ---------------------------------------------------------------- the miner
function minerUI() {
  const m = new Miner({ rpcUrl: S.cfg ? S.cfg.rpc : F.TESTNET, difficulty: S.D });
  S.miner = m;
  const payout = $('#payout'), drill = $('#drill'), status = $('#rigStatus');
  if (m.payout) payout.value = m.payout;
  const setStatus = (t, k = '') => { status.textContent = t; status.className = 'rig-status ' + k; };
  const valid = () => { const ok = F.isAddress(payout.value.trim()); payout.classList.toggle('bad', !!payout.value.trim() && !ok); return ok; };
  payout.addEventListener('input', () => { if (valid()) { m.setPayout(payout.value.trim()); setStatus('Ready. Points go to this address.'); boardView(); } else if (payout.value.trim()) setStatus('That is not a Solana address yet.', 'warn'); else setStatus(''); });
  $('#thN').textContent = m.threads;
  $('#thMinus').addEventListener('click', () => m.setThreads(m.threads - 1));
  $('#thPlus').addEventListener('click', () => m.setThreads(m.threads + 1));
  m.addEventListener('threads', e => { $('#thN').textContent = e.detail; });
  const keyView = () => {
    if (!m.hasKey()) return;
    if (S.live) S.live.watch(m.address);
    $('#keyAddr').textContent = m.address; $('#keyCopy').classList.remove('hide');
    const l = $('#keyLink'); l.href = explorerAddr(m.address, 'testnet'); l.classList.remove('hide');
  };
  keyView();
  $('#keyCopy').addEventListener('click', () => copy(m.address, 'Testnet key address copied'));
  $('#fundCopy').addEventListener('click', () => copy(m.address, 'Testnet key address copied'));
  drill.addEventListener('click', async () => {
    if (m.running) { m.stop(); return; }
    if (!valid()) { payout.focus(); setStatus('Paste the mainnet address that should be paid first.', 'warn'); return; }
    m.setPayout(payout.value.trim());
    m.setDifficulty(S.D);
    keyView();
    drill.classList.add('busy');
    await m.start();
    drill.classList.remove('busy');
  });
  m.addEventListener('state', e => {
    const s = e.detail;
    drill.classList.toggle('on', s === 'mining' || s === 'funding' || s === 'needfunds');
    $('.drill-l').textContent = s === 'idle' ? 'Start mining' : s === 'mining' ? 'Stop mining' : 'Stop';
    $('#funds').classList.toggle('hide', s !== 'needfunds');
    payout.disabled = s !== 'idle';
    if (s !== 'idle') keyView();
    if (s === 'funding') setStatus('Checking the testnet key’s balance…');
    if (s === 'needfunds') { $('#fundAddr').textContent = m.address; setStatus('Waiting for testnet SOL.', 'warn'); }
    if (s === 'mining') setStatus(`Mining at difficulty ${m.D} on ${m.threads} thread${m.threads > 1 ? 's' : ''}.`, 'ok');
    if (s === 'idle') { setStatus(m.total ? `Stopped after ${fmt(m.total)} tries.` : ''); $('#gRate').innerHTML = '—'; $('#lanes').innerHTML = ''; }
  });
  m.addEventListener('log', e => { if (m.state !== 'mining' || e.detail.kind !== 'info') setStatus(e.detail.text, e.detail.kind === 'warn' ? 'warn' : e.detail.kind === 'ok' ? 'ok' : ''); });
  m.addEventListener('balance', e => { $('#keyBal').textContent = `${(e.detail / 1e9).toFixed(4)} testnet SOL`; });
  m.addEventListener('challenge', e => { S.chal = e.detail.blockhash; $('#sChal').textContent = e.detail.blockhash; $('#capHash').textContent = e.detail.blockhash; });
  m.addEventListener('best', e => { $('#sBest').innerHTML = zeroHex(e.detail.hash, e.detail.z); bitsView(e.detail.hash, e.detail.z, m.D); zmeterView(e.detail.z, m.D); });
  // engines
  const cpuChip = $('#engCpu'), gpuChip = $('#engGpu');
  $('b', cpuChip).textContent = simdSupported() ? 'SIMD ×4 ready' : 'JavaScript';
  if ('gpu' in navigator) gpuChip.classList.remove('hide');
  const engView = () => {
    const c = m.engine.cpu, g = m.engine.gpu;
    if (c) { $('b', cpuChip).textContent = c.engine === 'simd' ? 'WebAssembly SIMD ×4' : 'JavaScript'; cpuChip.classList.add('on'); }
    gpuChip.setAttribute('aria-pressed', String(m.gpuOn));
    gpuChip.classList.toggle('on', !!(g && g.state === 'on')); gpuChip.classList.toggle('test', !!(g && g.state === 'testing'));
    $('b', gpuChip).textContent = !m.gpuOn ? (g && g.error ? 'unavailable' : 'off') : !g ? 'on when mining' : g.state === 'testing' ? 'self-test…' : g.state === 'on' ? (g.detail || 'on') : 'off';
    if (g && g.error) gpuChip.title = g.error;
  };
  m.addEventListener('engine', engView); engView();
  gpuChip.addEventListener('click', () => { m.setGpu(!m.gpuOn); engView(); });
  zmeterView(0, m.D);
  const list = $('#proofList'), rows = new Map();
  const LIFE = 'mine:proofs';
  const life = (() => { try { return JSON.parse(localStorage.getItem(LIFE) || '[]'); } catch { return []; } })();
  const lifeView = () => { const best = life.reduce((a, p) => Math.max(a, p.z), 0); $('.proofs-h span').textContent = life.length ? `Your proofs · ${fmt(life.length)} confirmed in this browser · best ${best} bits` : 'Your proofs'; };
  lifeView();
  m.addEventListener('proof', e => {
    const p = e.detail;
    $('#proofEmpty') && $('#proofEmpty').remove();
    if (p.state === 'confirmed') {
      drill.classList.remove('hit'); void drill.offsetWidth; drill.classList.add('hit'); $('#shareBtn').classList.remove('hide');
      if (S.heroApi) S.heroApi.proof(p);
      const r = drill.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2);
      if (!life.some(x => x.sig === p.sig)) { life.push({ sig: p.sig, z: p.z, points: p.points, e: p.epoch }); if (life.length > 500) life.shift(); try { localStorage.setItem(LIFE, JSON.stringify(life)); } catch {} lifeView(); }
      if (!S.minerVisible) noteProof(p);
    }
    let row = rows.get(p.sig);
    if (!row) { row = document.createElement('div'); row.className = 'pr'; rows.set(p.sig, row); list.prepend(row); }
    row.innerHTML = `<span class="z">z=${p.z}${p.kind === 'gpu' ? '<em class="gk">GPU</em>' : ''}</span><span>+${p.points} pt${p.points > 1 ? 's' : ''}</span><span class="sig">${p.state === 'signed' ? short(p.sig, 8) : `<a href="${explorer(p.sig, 'testnet')}" target="_blank" rel="noopener">${short(p.sig, 8)} ↗</a>`}${p.error ? ` · ${p.error}` : ''}</span><span class="st ${p.state}">${p.state}</span><time>${new Date(p.t).toLocaleTimeString('en-GB', { hour12: false })}</time>`;
    if (p.size) $('#costBytes').textContent = fmt(p.size);
  });
  new IntersectionObserver(es => es.forEach(e => { S.minerVisible = e.isIntersecting; }), { threshold: 0.12 }).observe($('#miner'));
  let batch = null;
  function noteProof(p) {
    if (!batch) batch = { n: 0, pts: 0, best: 0, sig: null };
    batch.n++; batch.pts += p.points; batch.best = Math.max(batch.best, p.z); batch.sig = p.sig;
    const one = batch.n === 1, hourPts = m.proofs.filter(x => x.epoch === p.epoch && x.state === 'confirmed').reduce((a, x) => a + x.points, 0);
    toast({ key: 'proofs', kind: 'ok', title: one ? `Proof confirmed · z=${p.z} · +${p.points} point${p.points > 1 ? 's' : ''}` : `${batch.n} proofs confirmed · +${fmt(batch.pts)} points`, body: `${one ? '' : `best z=${batch.best} · `}${fmt(hourPts)} points this hour`, href: one ? `/proof?sig=${p.sig}` : '#miner' });
    clearTimeout(noteProof.t); noteProof.t = setTimeout(() => { batch = null; }, 5200);
  }
  const rain = hashRain($('#rain'), m);
  let last = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    if (now - last < 220) return; last = now;
    const running = m.running && m.state === 'mining';
    const r = m.rate();
    if (running) {
      const rg = m.rate('gpu'), rc = m.rate('cpu');
      $('#gRate').innerHTML = fmtRate(r) + (rg ? `<em class="split">CPU ${fmtRate(rc).replace(/<\/?small>/g, ' ')}· GPU ${fmtRate(rg).replace(/<\/?small>/g, ' ')}</em>` : '');
      $('#sNonce').textContent = `0x${(m.nonceHi >>> 0).toString(16).padStart(8, '0')} ${(m.nonce >>> 0).toString(16).padStart(8, '0')}`;
      const lr = m.laneRates(), mx = Math.max(1, ...lr.map(x => x.rate)), lanes = $('#lanes');
      if (lanes.childElementCount !== lr.length) lanes.innerHTML = lr.map(x => `<div class="lane${x.k === 'gpu' ? ' gpu' : ''}"><span>${x.k === 'gpu' ? 'GPU' : 'T' + (x.k + 1)}</span><i><em></em></i><b></b></div>`).join('');
      [...lanes.children].forEach((el, i) => { const x = lr[i]; if (!x) return; $('em', el).style.width = `${(x.rate / mx) * 100}%`; $('b', el).textContent = fmtRate(x.rate).replace(/<\/?small>/g, ' '); });
      $('#gTries').textContent = big(m.total);
      $('#gBest').textContent = m.best ? `${m.best} bits` : '—';
      $('#sHash').innerHTML = m.lastHash ? zeroHex(m.lastHash, 0) : '—';
      const j = m.jobs.get(m.job); if (j) $('#sAge').style.width = `${Math.min(100, ((Date.now() - j.t) / 30000) * 100)}%`;
      $('#gEta').textContent = r ? fmtDur(2 ** m.D / r) : '—';
      $('#capRate').textContent = r ? `${fmtRate(r).replace(/<\/?small>/g, ' ')}in this browser right now.` : 'Millions of SHA-256 a second.';
    }
    const e = F.epochOf(Date.now() / 1000);
    const mine = m.proofs.filter(p => p.epoch === e && p.state === 'confirmed');
    const sent = m.proofs.filter(p => p.state === 'sent').length, conf = m.proofs.filter(p => p.state === 'confirmed').length;
    if (m.proofs.length) $('#gProofs').innerHTML = `${conf}${sent ? `<small>+${sent}</small>` : ''}`;
    if (m.proofs.length) $('#gPts').textContent = fmt(mine.reduce((a, p) => a + p.points, 0));
    const lat = m.proofs.filter(p => p.confAt && p.sentAt).slice(0, 25).map(p => p.confAt - p.sentAt).sort((a, b) => a - b);
    if (lat.length) $('#gConf').textContent = fmtDur(lat[lat.length >> 1] / 1000);
    if (conf) $('#gFees').textContent = fmt(conf * F.BASE_FEE);
    $('#navMine').classList.toggle('on', running); $('#navRate').textContent = running && r ? fmtRate(r).replace(/<\/?small>/g, '').replace(' ', '') : '';
    S.rate = r;
    etaView();
  })(0);
  // benchmark: each engine for a moment, in its own thread
  $('#benchBtn').addEventListener('click', async e => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Measuring…';
    const res = {};
    for (const kind of ['js', 'simd', 'gpu']) {
      const row = $(`.br[data-e="${kind}"]`);
      if (kind === 'gpu' && !('gpu' in navigator)) { row.classList.add('off'); $('b', row).textContent = 'not in this browser'; continue; }
      row.classList.add('run'); $('b', row).textContent = '…';
      const w = new Worker(new URL('./miner-worker.js', import.meta.url), { type: 'module' });
      const r = await new Promise(ok => { w.onmessage = ev => { if (ev.data.bench) ok(ev.data.bench); }; w.postMessage({ cmd: 'bench', engine: kind }); setTimeout(() => ok({ kind, error: 'timed out' }), 20000); });
      w.terminate(); row.classList.remove('run');
      res[kind] = r;
      if (r.error) { row.classList.add('off'); $('b', row).textContent = r.error.length > 26 ? 'unavailable' : r.error; row.title = r.error; }
      else $('b', row).innerHTML = fmtRate(r.rate).replace(/<\/?small>/g, ' ');
      const max = Math.max(...Object.values(res).filter(x => x.rate).map(x => x.rate));
      for (const [k, x] of Object.entries(res)) if (x.rate) $(`.br[data-e="${k}"] em`).style.width = `${Math.max(3, (Math.log10(x.rate) - 4) / (Math.log10(max) - 4) * 100)}%`;
    }
    btn.disabled = false; btn.textContent = 'Benchmark again';
  });
  // share card from your own numbers
  $('#shareBtn').addEventListener('click', async () => {
    const e = F.epochOf(Date.now() / 1000), conf = life.length ? life : m.proofs.filter(p => p.state === 'confirmed').map(p => ({ ...p, e: p.epoch }));
    const facts = { proofs: conf.length, points: conf.filter(p => p.e === e).reduce((a, p) => a + p.points, 0), best: conf.reduce((a, p) => Math.max(a, p.z), 0), rate: fmtRate(m.rate() || S.rate).replace(/<\/?small>/g, ' '), payout: m.payout, D: m.D, hour: e };
    const { url } = await shareCard(facts);
    $('#shareImg').src = url; $('#shareDl').href = url; $('#share').classList.remove('hide');
    $('#shareX').href = 'https://x.com/intent/tweet?text=' + encodeURIComponent(postText({ ...facts, site: location.origin }));
  });
  // a connected wallet can fill the address (read only)
  const wb = $('#useWallet');
  const showW = () => wb.classList.toggle('hide', !wallets().length);
  onWallets(showW); showW(); setTimeout(showW, 1500);
  wb.addEventListener('click', async () => {
    const ws = wallets(); if (!ws.length) return;
    try { const a = await addressFrom(ws[0]); payout.value = a; payout.dispatchEvent(new Event('input')); say('Address read from ' + ws[0].name + '.'); }
    catch (e) { setStatus('The wallet did not share an address.', 'warn'); }
  });
}

// ---------------------------------------------------------------- the hashes this machine is computing, falling behind the rig
function hashRain(cv, m) {
  if (reduce) return;
  const ctx = cv.getContext('2d'); let cols = [], W = 0, H = 0, dpr = 1, visible = false, last = 0;
  const size = () => { dpr = Math.min(1.5, devicePixelRatio || 1); const r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; cols = Array.from({ length: Math.floor(W / 46) }, (_, i) => ({ x: i * 46 + 10, y: Math.random() * H, v: 40 + Math.random() * 90, s: '' })); };
  size(); addEventListener('resize', size);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(cv);
  (function frame(now) {
    requestAnimationFrame(frame);
    const on = visible && m.running && m.state === 'mining' && !document.hidden;
    cv.classList.toggle('on', on);
    if (!on || now - last < 50) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.font = '500 12px M, monospace'; ctx.textAlign = 'center';
    for (const c of cols) {
      c.y += c.v * dt;
      if (c.y > H + 260 || !c.s) { c.y = -Math.random() * 200; c.s = m.lastHash || ''; c.v = 40 + Math.random() * 90; }
      const s = c.s.slice(0, 18); let zn = 0; while (s[zn] === '0') zn++;
      for (let k = 0; k < s.length; k++) { const y = c.y - k * 14; if (y < -14 || y > H + 14) continue; ctx.globalAlpha = (k === 0 ? 0.55 : 0.32) * (1 - k / s.length); ctx.fillStyle = k < zn ? '#14F195' : '#F6F3FF'; ctx.fillText(s[s.length - 1 - k], c.x, y); }
    }
  })(0);
}

// ---------------------------------------------------------------- the 256 bits of the best hash, and the zero-bit meter
function bitsView(hash, z, D) {
  const cv = $('#bits'), x = cv.getContext('2d'), n = 16, c = cv.width / n;
  x.clearRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 256; i++) {
    const bit = (parseInt(hash[i >> 2], 16) >> (3 - (i & 3))) & 1, X = (i % n) * c, Y = Math.floor(i / n) * c;
    x.fillStyle = i < z ? (i < D ? '#14F195' : '#19D4C0') : bit ? 'rgba(246,243,255,.82)' : 'rgba(246,243,255,.12)';
    x.fillRect(X + 1, Y + 1, c - 2, c - 2);
  }
}
function zmeterView(z, D) {
  const el = $('#zmeter'), n = D + 6;
  if (el.childElementCount !== n) el.innerHTML = Array.from({ length: n }, () => '<i></i>').join('');
  [...el.children].forEach((i, k) => { i.className = (k < z ? (z >= D ? 'hit' : 'on') : '') + (k === D - 1 ? ' need' : ''); });
  el.title = `best ${z} of ${D} zero bits`;
}

// ---------------------------------------------------------------- live: testnet's slots and MINE's proofs over websockets
function liveUI() {
  const raw = (S.cfg && S.cfg.ws) || F.TESTNET.replace(/^http/, 'ws');
  const url = raw.startsWith('/') ? location.origin.replace(/^http/, 'ws') + raw : raw;
  const L = new Live(url, { difficulty: () => S.D });
  S.live = L;
  L.addEventListener('slot', e => { S.wsSlot = e.detail.slot; S.wsAt = performance.now(); });
  L.addEventListener('proof', e => {
    const p = e.detail; if (!p.ok) return;
    if (S.heroApi) S.heroApi.proof(p);
    lpAdd(p); dustStreak();
    bridgePulse();
    S.feed = [{ sig: p.sig, payout: p.payout, z: p.z, points: p.points, slot: p.slot, t: Math.floor(p.t / 1000), live: true, challenge: p.challenge, nonce: p.nonce }, ...S.feed.filter(f => f.sig !== p.sig)].slice(0, 40);
    tapeView(); boardSoon();
    if (S.rndVisible && S.autoReplay) S.autoReplay();
  });
  const view = () => {
    const on = L.state === 'live';
    $('#chainLed').className = 'led ' + (on ? 'on' : L.state === 'offline' ? 'off' : '');
    $('#chainState').textContent = on ? 'TESTNET · LIVE SLOTS' : L.state === 'offline' ? 'TESTNET STREAM OFFLINE · RETRYING' : 'CONNECTING TO TESTNET';
  };
  L.addEventListener('state', view); view();
  L.addEventListener('account', e => { if (S.miner && e.detail.address === S.miner.address) { S.miner.balance = e.detail.lamports; flash($('#keyBal'), `${(e.detail.lamports / 1e9).toFixed(6)} testnet SOL`); } });
  if (S.miner && S.miner.hasKey()) L.watch(S.miner.address);
  setInterval(() => {
    const on = L.state === 'live';
    $('#chainRate').textContent = on && L.slotRate() ? `· ${L.slotRate().toFixed(2)} SLOTS/S` : '';
    const perMin = Math.round(L.rate(60000) * 60);
    $('#liveProofs').textContent = on ? `· ${fmt(perMin)} PROOF${perMin === 1 ? '' : 'S'} / MIN` : '';
    netRow(); healthView(); lpAges();
  }, 1000);
  L.start();
  slotStream($('#slots'), L, { slotMs: () => (S.net && S.net.testnet && S.net.testnet.slotMs) || 400, leaderOf: s => H.leaders.get(s) });
  leaders(); rtt(); validators();
  $('#lpList').addEventListener('click', e => { const b = e.target.closest('button[data-sig]'); if (b) decode(b.dataset.sig); });
  $('#decClose').addEventListener('click', () => $('#dec').classList.add('hide'));
}
// ---------------------------------------------------------------- the live level
const lp = { rows: [] };
function lpAdd(p) {
  $('#lpEmpty') && $('#lpEmpty').remove();
  const row = document.createElement('div'); row.className = 'lp-row new'; row.dataset.t = String(p.t);
  row.innerHTML = `<span class="lage">now</span><span class="z">${p.z}</span><span>+${p.points}</span><span class="pa c4" title="${p.payout}">${p.payout}</span><span class="c5">${fmt(p.slot)}</span><span class="tx"><button type="button" data-sig="${p.sig}">Decode</button><a href="/proof?sig=${p.sig}">${short(p.sig, 5)}</a></span>`;
  $('#lpList').prepend(row); lp.rows.unshift(row);
  while (lp.rows.length > 12) lp.rows.pop().remove();
}
function lpAges() { const now = Date.now(); for (const r of lp.rows) { const s = Math.round((now - Number(r.dataset.t)) / 1000); $('.lage', r).textContent = s < 2 ? 'now' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`; } }
async function decode(sig) {
  const box = $('#dec'); box.classList.remove('hide');
  $('#decTitle').textContent = 'Reading the transaction from testnet…'; $('#decMeta').textContent = sig; $('#decBytes').innerHTML = ''; $('#decLegend').innerHTML = '';
  try {
    const r = await rpc(S.cfg ? S.cfg.rpc : F.TESTNET, 'getTransaction', [sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
    if (!r) throw new Error('testnet has not confirmed it yet');
    const bytes = unb64(r.transaction[0]), out = renderTx($('#decBytes'), $('#decLegend'), bytes);
    $('#decTitle').textContent = `${fmt(out.size)} bytes, every one of them`;
    $('#decMeta').textContent = `${short(sig, 8)} · slot ${fmt(r.slot)} · fee ${fmt(r.meta ? r.meta.fee : 0)} lamports · ${F.TX_LIMIT - out.size} bytes under the limit`;
  } catch (err) { $('#decTitle').textContent = 'Could not decode'; $('#decMeta').textContent = err.message; }
  if (S.lenis) S.lenis.scrollTo(box, { offset: -120, duration: 1 }); else box.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
}
const H = { leaders: new Map(), rtt: [] };
async function leaders() {
  if (!S.wsSlot) return setTimeout(leaders, 3000);
  try { const start = S.wsSlot - 40, list = await rpc(S.cfg ? S.cfg.rpc : F.TESTNET, 'getSlotLeaders', [start, 240]); list.forEach((id, i) => H.leaders.set(start + i, id)); for (const k of H.leaders.keys()) if (k < S.wsSlot - 400) H.leaders.delete(k); } catch {}
  setTimeout(leaders, document.hidden ? 60000 : 20000);
}
async function rtt() {
  try { const t0 = performance.now(); await rpc(S.cfg ? S.cfg.rpc : F.TESTNET, 'getSlot', [{ commitment: 'processed' }]); H.rtt.push(performance.now() - t0); if (H.rtt.length > 5) H.rtt.shift(); } catch {}
  setTimeout(rtt, document.hidden ? 60000 : 10000);
}
async function validators() {
  try { H.v = await get('health'); } catch (e) { H.v = { error: e.message }; }
  setTimeout(validators, 600000);
}
function healthView() {
  const L = S.live; if (!L) return;
  const s = L.slots, on = L.state === 'live';
  flash($('#hSlots'), on && L.slotRate() ? L.slotRate().toFixed(2) : '—');
  if (s.length > 20) {
    const span = s[s.length - 1].slot - s[0].slot, skipped = s.slice(1).reduce((a, x) => a + Math.max(0, x.slot - x.parent - 1), 0);
    flash($('#hSkip'), span > 0 ? `${((skipped / span) * 100).toFixed(1)}% · ${fmt(skipped)}` : '—');
  }
  const lead = H.leaders.get(S.wsSlot); $('#hLeader').textContent = lead ? short(lead, 5) : '—'; $('#hLeader').title = lead || '';
  if (H.rtt.length) { const v = [...H.rtt].sort((a, b) => a - b); flash($('#hRtt'), `${Math.round(v[v.length >> 1])} ms`); }
  if (H.v && !H.v.error) { $('#hVals').textContent = `${fmt(H.v.current)}${H.v.delinquent ? ` +${fmt(H.v.delinquent)} late` : ''}`; $('#hStake').textContent = `${big(H.v.stake / 1e9)} SOL`; }
  $('#navLed').className = 'led ' + (on ? 'on' : L.state === 'offline' ? 'off' : '');
}
let boardTimer = 0;
function boardSoon() { const e = F.epochOf(Date.now() / 1000); if (S.sel !== e || boardTimer) return; boardTimer = setTimeout(() => { boardTimer = 0; loadBoard(e); }, 4000); }
function bridgeNumbers() {
  const now = Date.now() / 1000, b = S.board[F.epochOf(now)], L = S.ledger;
  const nextRun = (F.epochStart(F.epochOf(now) + (now % 3600 < 300 ? 0 : 1)) + 300) - now;
  const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (b) { $('#fTestnet').textContent = `${fmt(b.counted)} proofs this hour`; $('#fBoard').textContent = b.counted ? `sha256 ${b.hash.slice(0, 10)}…` : 'empty so far'; $('#tlLive').textContent = b.counted ? `This hour so far: ${fmt(b.counted)} proofs from ${fmt(b.miners)} address${b.miners === 1 ? '' : 'es'}.` : ''; }
  $('#fKeeper').textContent = `next run in ${mmss(nextRun)}`;
  $('#potNext').textContent = mmss(nextRun);
  if (L && !L.error) $('#fMainnet').textContent = L.seals && L.seals.length ? `${fmt(L.seals.length)} seals` : 'no seals yet';
}
function netRow() {
  bridgeNumbers();
  const b = S.board[S.sel], now = Date.now() / 1000;
  if (b) {
    const span = Math.max(30, Math.min(now, b.end) - b.start);
    flash($('#nRate'), b.counted ? fmtRate((b.counted * 2 ** b.D) / span).replace(/<\/?small>/g, ' ').trim() : '—');
    const H = $('#hist');
    if (H.childElementCount !== 60) H.innerHTML = Array.from({ length: 60 }, () => '<i></i>').join('');
    const mx = Math.max(1, ...(b.minutes || [0])), cur = S.sel === F.epochOf(now) ? Math.floor((now - b.start) / 60) : 60;
    [...H.children].forEach((i, k) => { const v = (b.minutes || [])[k] || 0; i.style.height = `${v ? 8 + (v / mx) * 92 : 4}%`; i.className = k === cur ? 'now' : v ? 'past' : ''; i.title = `${String(k).padStart(2, '0')}′ · ${v} proof${v === 1 ? '' : 's'}`; });
  }
  const L = S.live, t = S.net && S.net.testnet;
  if (L && L.state === 'live') {
    const perSec = L.rate(60000);
    flash($('#nLive'), fmt(Math.round(perSec * 60)));
    $('#nShare').textContent = t && t.nonVoteTps ? `${((perSec / t.nonVoteTps) * 100).toFixed(perSec / t.nonVoteTps < 0.001 ? 3 : 2)}%` : '—';
  }
}
async function rebuild() {
  const out = $('#rebuildOut'), btn = $('#rebuild'), e = S.sel, url = S.cfg ? S.cfg.rpc : F.TESTNET;
  btn.disabled = true; out.textContent = 'Asking the API for its board and the newest signature it counted…';
  try {
    const b = await get('board', `&e=${e}&full=1`); S.board[e] = b; if (e === S.sel) boardView();
    const t0 = F.epochStart(e), t1 = t0 + F.EPOCH, D = b.D;
    // read the proofs tag ourselves, from the API's newest signature backwards, so both sides see the same set
    const list = []; let before, pages = 0, found = !b.boundary;
    for (;;) {
      const page = await rpc(url, 'getSignaturesForAddress', [F.TAG, { limit: 1000, commitment: 'confirmed', ...(before ? { before } : {}) }]);
      pages++;
      for (const s of page) { if (!found) { if (s.signature === b.boundary) found = true; else continue; } list.push(s); }
      out.textContent = `Read ${fmt(list.length)} signatures from testnet in ${pages} page${pages > 1 ? 's' : ''}…`;
      if (page.length < 1000 || (found && page.length && page[page.length - 1].blockTime < t0) || pages >= 80) break;
      before = page[page.length - 1].signature; await new Promise(r => setTimeout(r, 280));
    }
    const proofs = [];
    for (const s of list) {
      if (s.err || !s.blockTime || s.blockTime < t0 || s.blockTime >= t1) continue;
      for (const text of F.memoTexts(s.memo)) { const c = F.checkMemo(text, D); if (c) { proofs.push(c); break; } }
    }
    const rows = F.tally(proofs), hash = F.boardHash(e, rows), same = hash === b.hash;
    out.innerHTML = `Read by this browser from testnet: ${fmt(rows.reduce((a, r) => a + r.proofs, 0))} proofs · ${fmt(rows.length)} miners · difficulty ${D}<br>this browser&nbsp; ${hash}<br>the API&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ${b.hash}<br><span class="${same ? 'ok' : 'no'}">${same ? 'MATCH. The board on this page is the board on testnet.' : found ? 'DIFFERENT. This browser and the API disagree about this hour.' : 'The API\'s newest signature was not found; testnet moved too far. Run it again.'}</span>`;
  } catch (err) { out.textContent = 'Testnet could not be read from this browser: ' + err.message; }
  btn.disabled = false;
}

// ---------------------------------------------------------------- the board
function hourLabel(e) {
  const d = new Date(F.epochStart(e) * 1000), p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:00–${p((d.getUTCHours() + 1) % 24)}:00 UTC`;
}
function tabs() {
  const now = F.epochOf(Date.now() / 1000), box = $('#hourTabs');
  if (S.sel === null || S.sel > now || S.sel < now - 3) S.sel = now;
  box.innerHTML = '';
  for (let e = now; e >= now - 3; e--) {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(e === S.sel));
    const bb = S.board[e], n = bb ? ` · ${fmt(bb.counted)}` : '';
    b.textContent = (e === now ? `This hour · ${hourLabel(e)}` : hourLabel(e)) + n;
    if (!bb && e !== now && !(S.tabTried || (S.tabTried = new Set())).has(e)) { S.tabTried.add(e); get('board', `&e=${e}`).then(x => { S.board[e] = x; tabs(); }).catch(() => {}); }
    b.addEventListener('click', () => { S.sel = e; tabs(); loadBoard(e); });
    box.append(b);
  }
}
function boardView() {
  const b = S.board[S.sel], t = $('#boardTable'), now = F.epochOf(Date.now() / 1000), before = flipStart(t);
  const you = S.miner && F.isAddress(S.miner.payout) ? S.miner.payout : null;
  $('#bD').textContent = b ? b.D : S.sel === now ? S.D : '—';
  flash($('#bProofs'), b ? fmt(b.counted) : '—');
  flash($('#bMiners'), b ? fmt(b.miners) : '—');
  flash($('#bPoints'), b ? fmt(b.points) : '—');
  $('#bNext').textContent = b ? b.next : '—';
  if (!b) { t.innerHTML = S.boardErr ? `<p class="empty">The board could not be read: ${S.boardErr}</p>` : skel(6, [0.06, 0.6, 0.12, 0.12, 0.1, 0.08]); $('#bHash').textContent = ''; $('#tmap').classList.add('off'); return; }
  if (!b.rows.length) {
    t.innerHTML = `<p class="empty">${S.sel === now ? 'No proofs this hour yet. The first one on the board could be yours.' : 'Nobody mined in this hour.'}</p>`;
  } else {
    const head = '<div class="trow th" role="row"><span>#</span><span>Payout address</span><span class="num">Points</span><span class="num">Share</span><span class="num c5">Proofs</span><span class="num c6">Best</span></div>';
    t.innerHTML = head + b.rows.map((r, i) => {
      const share = b.points ? (r.points / b.points) * 100 : 0;
      return `<div class="trow${r.payout === you ? ' you' : ''}" role="row" data-k="${r.payout}"><span class="rk">${i + 1}</span><a class="pa" href="/miner?addr=${r.payout}" title="${r.payout}">${innerWidth < 640 ? short(r.payout, 6) : r.payout}</a><span class="num">${fmt(r.points)}</span><span class="num sh">${share.toFixed(share < 1 ? 2 : 1)}%<i style="width:${Math.max(2, share).toFixed(1)}%"></i></span><span class="num c5">${fmt(r.proofs)}</span><span class="num c6">${r.best}</span></div>`;
    }).join('') + (b.miners > b.rows.length ? `<p class="empty">and ${fmt(b.miners - b.rows.length)} more addresses.</p>` : '');
  }
  flipEnd(t, before); netRow();
  $('#tmap').classList.toggle('off', !b.rows.length);
  if (b.rows.length) treemap($('#tmap'), b.rows, { you }); else $('#tmap').innerHTML = '';
  const top = b.rows.find(r => r.best === b.best), mineIdx = you ? b.rows.findIndex(r => r.payout === you) : -1;
  $('#deep').innerHTML = (top ? `Deepest strike ${S.sel === now ? 'so far' : 'that hour'}: <b>${b.best} zero bits</b> by ${short(top.payout, 4)}` : '') + (mineIdx >= 0 ? ` · <span class="you">you are #${mineIdx + 1} of ${fmt(b.miners)} with ${((b.rows[mineIdx].points / b.points) * 100).toFixed(2)}% of the points</span>` : '');
  $('#bHash').innerHTML = `Board SHA-256 <b>${b.hash}</b>${b.complete ? '' : ' · still reading older proofs'} · <a class="txt" href="/docs#board">recompute it</a>`;
}
async function loadBoard(e) {
  try { S.board[e] = await get('board', `&e=${e}`); S.boardErr = null; } catch (err) { S.boardErr = err.message; }
  if (e === S.sel) boardView();
}
function boardClock() {
  setInterval(() => {
    const now = Date.now() / 1000, e = F.epochOf(now), left = F.epochStart(e + 1) - now;
    const mm = Math.floor(left / 60), ss = Math.floor(left % 60);
    $('#bLeft').textContent = S.sel === e ? `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : 'closed';
    if (S.lastE !== undefined && S.lastE !== e) {
      tabs(); loadBoard(e); refreshCfg();
      const done = S.board[S.lastE];
      toast({ key: 'hour', title: `${hourLabel(S.lastE)} closed`, body: `${done ? `${fmt(done.counted)} proofs from ${fmt(done.miners)} miners · ` : ''}the keeper seals it at five past`, href: '#board' });
    }
    S.lastE = e;
  }, 500);
  const poll = () => { const e = F.epochOf(Date.now() / 1000); if (S.sel === e) loadBoard(e); setTimeout(poll, document.hidden ? 60000 : 20000); };
  setTimeout(poll, 20000);
}
async function pollFeed() {
  try { const f = await get('feed'); S.feed = f.proofs; tapeView(); } catch { if (!S.feed.length) tapeView(true); }
  setTimeout(pollFeed, document.hidden ? 40000 : 7000);
}
function tapeView(err) {
  const el = $('#tapeIn');
  const items = S.feed.length
    ? S.feed.map(p => `<span><b>z=${p.z}</b>${short(p.payout)} · +${p.points} pt${p.points > 1 ? 's' : ''} · slot ${fmt(p.slot)}</span>`)
    : [`<span class="quiet">${err ? 'Testnet feed offline · retrying' : 'Waiting for the first proof on testnet'}</span>`, `<span class="quiet">Tag ${short(F.TAG, 6)} · every proof touches it</span>`, `<span class="quiet">Difficulty ${S.D} · ${fmt(2 ** S.D)} tries per proof on average</span>`];
  const html = items.join('');
  el.innerHTML = html + html + (items.length < 6 ? html + html : '');
}

// ---------------------------------------------------------------- the ledger and lookup
function ledgerView() {
  const L = S.ledger, el = $('#ledger');
  if (!L) { el.innerHTML = skel(3, [0.22, 0.5, 0.28]); return; }
  if (L.error) { el.innerHTML = `<p class="empty">Mainnet could not be read: ${L.error}</p>`; return; }
  const fmtLine = '<p class="fmt">Each seal is one memo on mainnet: <code>mine:seal e=&lt;hour&gt; proofs= miners= points= pot= d= next= board=&lt;sha256&gt;</code>, followed by transfers tagged <code>mine:payout e=&lt;hour&gt; part=k/n</code>.</p>';
  if (!L.keeper) { el.innerHTML = '<p class="empty">No payouts yet. The keeper\'s public key is published here before the first paid hour, and every seal it writes on mainnet appears in this list.</p>' + fmtLine; return; }
  if (!L.seals.length) { el.innerHTML = `<p class="empty">No seals yet. The keeper is <a class="txt" href="${explorerAddr(L.keeper, 'mainnet')}" target="_blank" rel="noopener">${short(L.keeper, 6)}</a>; its first seal appears here at the end of the first paid hour.</p>` + fmtLine; return; }
  const pays = new Map(); for (const p of L.payouts) { if (!pays.has(p.e)) pays.set(p.e, []); pays.get(p.e).push(p); }
  el.innerHTML = '<div class="lrow th"><span>Hour (UTC)</span><span>Proofs</span><span class="c3">Miners</span><span>Pot</span><span class="c5">Difficulty</span><span class="c6">Parts</span><span>Seal</span></div>' + L.seals.map(s => {
    const d = new Date(F.epochStart(s.e) * 1000), parts = pays.get(s.e) || [];
    const want = parts.length ? parts[0].parts : 0;
    return `<div class="lrow"><span>${d.toISOString().slice(5, 10)} ${String(d.getUTCHours()).padStart(2, '0')}:00</span><span>${fmt(s.proofs)}</span><span class="c3">${fmt(s.miners)}</span><span title="${s.pot} raw units">${S.cfg && S.cfg.decimals !== null && S.cfg.decimals !== undefined ? big(Number(s.pot) / 10 ** S.cfg.decimals) : big(Number(s.pot)) + ' raw'}</span><span class="c5">${s.d} → ${s.next}</span><span class="c6">${parts.length}/${want || '0'}</span><span><a href="${explorer(s.sig, 'mainnet')}" target="_blank" rel="noopener">${short(s.sig, 6)} ↗</a> <span class="hs">${s.hash.slice(0, 12)}…</span></span></div>`;
  }).join('');
}
async function pollLedger() {
  const before = S.ledger && S.ledger.seals && S.ledger.seals.length ? S.ledger.seals[0].e : null;
  try { S.ledger = await get('ledger'); } catch (e) { S.ledger = { error: e.message }; }
  const s = S.ledger && S.ledger.seals && S.ledger.seals[0];
  if (before !== null && s && s.e > before) toast({ key: 'seal', kind: 'main', title: `${hourLabel(s.e)} sealed on mainnet`, body: `${fmt(s.proofs)} proofs · ${fmt(s.miners)} miners · next difficulty ${s.next}`, href: explorer(s.sig, 'mainnet') });
  ledgerView(); setTimeout(pollLedger, 60000);
}
async function pollPot() {
  try { S.pot = await get('pot'); } catch (e) { S.pot = { error: e.message }; }
  potView(); setTimeout(pollPot, 30000);
}
function potView() {
  const P = S.pot;
  if (!P || P.error || !P.keeper) { $('#potKeeper').textContent = P && P.error ? 'mainnet did not answer' : 'not set yet'; ['#potSol', '#potMine'].forEach(id => { $(id).textContent = '—'; }); return; }
  $('#potKeeper').innerHTML = `<a href="${explorerAddr(P.keeper, 'mainnet')}" target="_blank" rel="noopener">${short(P.keeper, 5)} ↗</a>`;
  const usd = (n, px) => (px && n !== null ? `<small>≈ $${(n * px).toLocaleString('en-US', { maximumFractionDigits: 2 })}</small>` : '');
  $('#potSol').innerHTML = P.sol === null ? '—' : `${(P.sol / 1e9).toFixed(4)}${usd(P.sol / 1e9, P.price && P.price.sol)}`;
  $('#potMine').innerHTML = P.mine === null ? (P.ca ? '0' : '—') : `${P.mine.toLocaleString('en-US', { maximumFractionDigits: 2 })}${usd(P.mine, P.price && P.price.mine)}`;
}
function planPreview() {
  const inp = $('#potIn'), out = $('#planOut');
  const run = () => {
    const v = inp.value.trim().replace(/,/g, ''), b = S.board[F.epochOf(Date.now() / 1000)];
    if (!v) { out.innerHTML = ''; return; }
    if (!/^\d+(\.\d{0,6})?$/.test(v)) { out.innerHTML = '<p class="muted">A number of tokens, up to six decimals.</p>'; return; }
    if (!b) { out.innerHTML = '<p class="muted">The board is still loading.</p>'; return; }
    const [w, f = ''] = v.split('.'), raw = BigInt(w) * 1000000n + BigInt((f + '000000').slice(0, 6));
    const pl = F.plan(b.rows, raw, 1000000n), parts = F.parts(pl.pays);
    const tok = x => { const s = x.toString().padStart(7, '0'); return `${Number(s.slice(0, -6)).toLocaleString('en-US')}.${s.slice(-6)}`; };
    if (!pl.pays.length) { out.innerHTML = `<p class="muted">${b.rows.length ? 'Every share would be under one token, the minimum payout.' : 'Nobody has mined this hour yet, so there is no one to pay.'}</p>`; return; }
    out.innerHTML = `<div class="sum"><span><b>${fmt(pl.pays.length)}</b> recipients</span><span><b>${fmt(parts.length)}</b> transaction${parts.length > 1 ? 's' : ''}</span><span>up to <b>${(pl.pays.length * F.RENT_TOKEN / 1e9).toFixed(5)}</b> SOL of rent for new token accounts</span><span>${tok(raw - pl.pays.reduce((a, p) => a + p.amount, 0n))} left for the next pot</span></div>
      <div class="prow th"><span>#</span><span>Payout</span><span>$MINE</span><span>Part</span></div>` + pl.pays.slice(0, 12).map((p, i) => `<div class="prow"><span>${i + 1}</span><span title="${p.payout}">${p.payout}</span><span>${tok(p.amount)}</span><span>${Math.floor(i / F.BATCH) + 1} of ${parts.length}</span></div>`).join('') + (pl.pays.length > 12 ? `<p class="muted">and ${fmt(pl.pays.length - 12)} more.</p>` : '');
  };
  inp.addEventListener('input', run);
  S.planRun = run;
}
function lookup() {
  $('#check').addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('#cAddr').value.trim(), o = $('#cOut');
    o.classList.remove('hide');
    if (!F.isAddress(a)) { o.innerHTML = '<p class="muted">That is not a Solana address.</p>'; return; }
    o.innerHTML = '<p class="muted">Reading the last four hours…</p>';
    const now = F.epochOf(Date.now() / 1000), rows = [];
    for (let k = now; k >= now - 3; k--) {
      try {
        const b = S.board[k] && k !== now ? S.board[k] : await get('board', `&e=${k}`); S.board[k] = b;
        const i = b.rows.findIndex(r => r.payout === a);
        const r = i >= 0 ? b.rows[i] : null;
        const seal = S.ledger && S.ledger.seals ? S.ledger.seals.find(s => s.e === k) : null;
        let owed = '—';
        if (r && seal) { const pl = F.plan(b.rows, BigInt(seal.pot)); const p = pl.pays.find(x => x.payout === a); owed = p ? `${big(Number(p.amount))} raw units` : 'under the minimum'; }
        rows.push(`<div class="row"><span>${hourLabel(k)}</span><div>${r ? `#${i + 1} · ${fmt(r.points)} points of ${fmt(b.points)} (${((r.points / b.points) * 100).toFixed(2)}%) · ${fmt(r.proofs)} proofs · best ${r.best} bits${seal ? ` · plan: ${owed}` : k === now ? ' · hour still open' : ' · not sealed yet'}` : 'no proofs'}</div></div>`);
      } catch (err) { rows.push(`<div class="row"><span>${hourLabel(k)}</span><div>${err.message}</div></div>`); }
    }
    o.innerHTML = rows.join('');
  });
}

// ---------------------------------------------------------------- cost, retarget, token
function etaView() {
  const D = S.D, el = $('#etaRows');
  const rates = [['A phone', 2e6], ['A laptop', 2e7], ['A gaming GPU', 2e9], ['A rack of GPUs', 2e11]];
  if (S.rate) rates.splice(0, 0, ['This browser', S.rate]);
  const key = rates.map(r => r[1].toFixed(0)).join(',') + D;
  if (el.dataset.key === key) return; el.dataset.key = key;
  const tmax = Math.log10(2 ** D / 1e6), tmin = Math.log10(2 ** D / 1e12);
  el.innerHTML = rates.map(([l, r]) => {
    const t = 2 ** D / r, w = Math.max(3, Math.min(100, ((Math.log10(t) - tmin) / (tmax - tmin)) * 100));
    return `<div class="er${l === 'This browser' ? ' you' : ''}"><span>${l} · ${fmtRate(r).replace(/<\/?small>/g, ' ')}</span><i><em style="width:${w}%"></em></i><b>${fmtDur(t)}</b></div>`;
  }).join('');
}
function retargetViz() {
  const el = $('#rtViz'), D = S.D;
  const ratios = [['÷8', -3], ['÷4', -2], ['÷2', -1], ['×1', 0], ['×2', 1], ['×4', 2], ['×8', 3]];
  el.innerHTML = ratios.map(([l, k]) => { const d = Math.max(F.D_MIN, Math.min(F.D_MAX, D + k)); return `<i class="${k === 0 ? 'd' : ''}" data-d="${d}" style="height:${20 + (d - (D - 4)) * 13}%" title="proofs ${l} target → difficulty ${d}"></i>`; }).join('');
  el.setAttribute('data-caption', 'proofs vs target → next difficulty');
}
const words = n => (n >= 1e9 ? `${Math.round(n / 1e8) / 10} billion` : n >= 1e6 ? `${Math.round(n / 1e6)} million` : fmt(n));
function dvs() {
  $$('.dv').forEach(e => { e.textContent = S.D; });
  $('#capOdds').textContent = words(2 ** S.D);
  $('#costTries').textContent = fmt(2 ** S.D);
  $('#rtTarget').textContent = fmt(F.TARGET); $('#rtStep').textContent = F.STEP; $('#rtMin').textContent = F.D_MIN; $('#rtMax').textContent = F.D_MAX;
  retargetViz(); etaView();
}
function token() {
  const c = S.cfg;
  $('#ca').classList.toggle('wait', !(c && c.ca));
  if (!c || !c.ca) return;
  $('#caWait').classList.add('hide'); $('#caLive').classList.remove('hide');
  $('#caAddr').textContent = c.ca;
  $('#caCopy').addEventListener('click', () => copy(c.ca, 'Token address copied'));
  $('#caBuy').href = `https://jup.ag/swap/SOL-${c.ca}`;
  $('#caChart').href = `https://dexscreener.com/solana/${c.ca}`;
  if (c.x) { const x = $('#caX'); x.href = c.x.startsWith('http') ? c.x : `https://x.com/${c.x.replace(/^@/, '')}`; x.classList.remove('hide'); }
}
async function refreshCfg() {
  try { S.cfg = await get('cfg'); S.D = S.cfg.D; } catch { /* keep the last known */ }
  dvs();
  if (S.miner) S.miner.setDifficulty(S.D);
}
function sampleSize() {
  const r = () => F.b58encode(crypto.getRandomValues(new Uint8Array(32)));
  const raw = F.proofTx(r(), F.b58decode(r()), F.memoText(r(), new Uint8Array(8), S.D, r()), () => new Uint8Array(64));
  $('#costBytes').textContent = `≈ ${raw.length}`;
}

// ---------------------------------------------------------------- count-ups on the cost figures
function countUps() {
  if (reduce || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; io.unobserve(e.target);
    const el = e.target, final = el.textContent, m = /^([^\d]*)([\d,]+(?:\.\d+)?)(.*)$/.exec(final);
    if (!m) return;
    const target = Number(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length, t0 = performance.now(), dur = 1100;
    const tick = now => {
      const k = Math.min(1, (now - t0) / dur), v = target * (1 - (1 - k) ** 3);
      el.textContent = k < 1 ? m[1] + (dec ? v.toFixed(dec) : fmt(Math.round(v))) + m[3] : el.dataset.final || final;
      if (k < 1) requestAnimationFrame(tick);
    };
    el.dataset.final = final; requestAnimationFrame(tick);
  }), { threshold: 0.6 });
  $$('.cost b, .hour-stats b').forEach(b => { if (/\d/.test(b.textContent)) io.observe(b); });
}

// ---------------------------------------------------------------- boot
function motion() {
  // the cage is lowered into the shaft once, then the page is the shaft
  requestAnimationFrame(() => setTimeout(() => { document.body.classList.remove('intro'); }, reduce ? 0 : 180));
  // strata drift a little against the scroll
  const st = $$('.strata');
  if (!reduce) addEventListener('scroll', () => { for (const s of st) { const r = s.getBoundingClientRect(); if (r.bottom < -50 || r.top > innerHeight + 50) continue; s.style.setProperty('--py', `${((r.top - innerHeight / 2) * -0.08).toFixed(1)}px`); } }, { passive: true });
  // FAQ answers slide open
  for (const d of $$('.faq details')) d.addEventListener('toggle', () => { if (d.open && !reduce) $('p', d).animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' }); });
}
// a live proof runs along the bridge diagram, testnet to mainnet
function bridgePulse() {
  const g = $('#flowLive'); if (!g || reduce) return;
  const ns = 'http://www.w3.org/2000/svg', c = document.createElementNS(ns, 'circle'), m = document.createElementNS(ns, 'animateMotion');
  c.setAttribute('r', '6'); c.setAttribute('class', 'live');
  m.setAttribute('dur', '1.8s'); m.setAttribute('begin', 'indefinite'); m.setAttribute('fill', 'freeze'); m.setAttribute('path', 'M105 110 H890');
  c.append(m); g.append(c); m.beginElement();
  setTimeout(() => c.remove(), 1900);
}
function commands() {
  const go = id => () => { const el = $(id); if (!el) return; if (S.lenis) S.lenis.scrollTo(el, { offset: -10, duration: 1.2 }); else el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); };
  const then = (id, fn) => () => { go(id)(); setTimeout(fn, reduce ? 50 : 900); };
  const m = S.miner, sec = [['#ask', 'The story', 'toly asked for it'], ['#testnet', 'Testnet', 'the cluster, live numbers'], ['#live', 'Live', 'slots, leaders, proofs'], ['#proof', 'The proof', '72 bytes, the lab, 64 rounds'], ['#strike', 'The strike', 'one proof, start to payout'], ['#miner', 'The miner', 'start, threads, GPU'], ['#board', 'The board', 'this hour and the three before'], ['#bridge', 'No bridge', 'the keeper, step by step'], ['#payouts', 'Payouts', 'seals, the pot, the plan'], ['#cost', 'Costs', 'lamports, bytes, tries'], ['#token', 'The token', 'the address, the pot'], ['#trust', 'What you trust', 'and where it would fail'], ['#faq', 'Questions', 'the bottom of the shaft']];
  const out = sec.map(([id, label, hint], i) => ({ group: 'Go to', label, hint, run: go(id), order: i }));
  out.push({ group: 'Actions', label: m && m.running ? 'Stop mining' : 'Start mining', hint: m && F.isAddress(m.payout) ? `to ${short(m.payout)}` : 'needs a payout address', key: 'M', run: then('#miner', () => $('#drill').click()), order: 20 });
  if ('gpu' in navigator) out.push({ group: 'Actions', label: m && m.gpuOn ? 'Turn the GPU off' : 'Turn the GPU on', hint: 'WebGPU, self-tested', key: 'G', run: () => $('#engGpu').click(), order: 21 });
  out.push({ group: 'Actions', label: 'Benchmark this device', hint: 'JavaScript, SIMD, GPU', run: then('#bench', () => $('#benchBtn').click()), order: 22 });
  out.push({ group: 'Actions', label: 'Rebuild this hour from testnet', hint: 'in this browser', run: then('#board', () => $('#rebuild').click()), order: 23 });
  out.push({ group: 'Actions', label: 'Replay the latest proof', hint: 'in the lab, with its rounds', run: then('#lab', () => $('#labReplay').click()), order: 24 });
  if (m && m.hasKey()) out.push({ group: 'Actions', label: 'Copy the testnet key address', hint: short(m.address), run: () => copy(m.address, 'Testnet key address copied'), order: 25 });
  out.push({ group: 'Actions', label: 'Copy the proofs tag', hint: short(F.TAG), run: () => copy(F.TAG, 'Proofs tag copied'), order: 26 });
  for (const [href, label, hint, i] of [['/docs', 'Docs', 'the full specification', 30], ['/stats', 'Stats', 'four hours of proofs, charted', 31], ['/status', 'Status', 'every dependency, probed', 32], ['/proof', 'Proof explorer', 'verify and decode any proof', 33], ['/miner', 'Miner lookup', 'any payout address', 34]]) out.push({ group: 'Pages', label, hint, run: () => { location.href = href; }, order: i });
  return out;
}
async function boot() {
  splitHeadings(); reveals(); smooth(); motion();
  let tmT = 0;
  addEventListener('resize', () => { clearTimeout(tmT); tmT = setTimeout(() => { const b = S.board[S.sel]; if (b && b.rows.length) treemap($('#tmap'), b.rows, { you: S.miner && F.isAddress(S.miner.payout) ? S.miner.payout : null }); }, 220); });
  const pal = palette(commands); $('#palBtn').addEventListener('click', () => pal.open());
  dust($('#dust'));
  S.heroApi = hero($('#hero'));
  sparks(); magnetic('.btn, .drill');
  shaft();
  try { S.cfg = await get('cfg'); S.D = S.cfg.D; } catch (e) { S.cfgErr = e.message; }
  dvs(); token(); sampleSize(); countUps();
  const zeroPay = new Uint8Array(32);
  let hc = null, hcFor = null;
  strike($('#strike'), $('#strikeCv'), {
    onStep: i => $$('#caps li').forEach((li, k) => li.classList.toggle('on', k === i)),
    getChallenge: () => S.chal, getD: () => S.D,
    hashOf: n => {                                    // a real SHA-256 of (live challenge ‖ your payout or zeros ‖ nonce n)
      if (!S.chal) return null;
      const pay = S.miner && F.isAddress(S.miner.payout) ? S.miner.payout : null;
      if (hcFor !== S.chal + pay) { hcFor = S.chal + pay; hc = prover(F.b58decode(S.chal), pay ? F.b58decode(pay) : zeroPay); }
      return hexW(hc(n, 0));
    },
    getFound: () => { const p = S.miner && S.miner.proofs.find(x => x.state === 'confirmed'); return p ? p.hash : null; },
  });
  netView(); pollNet(); slotTicker();
  lab();
  const start = () => minerUI();
  if (window.nacl) start(); else addEventListener('load', start, { once: true });
  tabs(); loadBoard(S.sel); boardClock(); pollFeed(); tapeView();
  pollLedger(); lookup(); planPreview(); pollPot();
  liveUI();
  $('#rebuild').addEventListener('click', rebuild);
  // a fresh blockhash for the strike scene's label, read once
  rpc(S.cfg ? S.cfg.rpc : F.TESTNET, 'getLatestBlockhash', [{ commitment: 'confirmed' }]).then(r => { if (!S.chal) { S.chal = r.value.blockhash; $('#capHash').textContent = r.value.blockhash; } }).catch(() => {});
}
boot();
