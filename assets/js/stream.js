// The slot stream: testnet's slots as they are produced, one block each, flowing left. A slot that carried MINE
// proofs turns solid green, stacked once per proof. Gaps in slot numbers are skipped slots and stay hollow.
const INK = '246,243,255', GREEN = '#14F195', TEAL = '#19D4C0';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = v => Math.round(v * (1 + k));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function iso(ctx, x, y, a, fill, stroke, alpha) {
  const h = a * 0.866, T = [x, y - a], R = [x + h, y - a / 2], F = [x, y], L = [x - h, y - a / 2];
  ctx.globalAlpha = alpha;
  if (fill) {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(...T); ctx.lineTo(...R); ctx.lineTo(...F); ctx.lineTo(...L); ctx.fill();
    ctx.fillStyle = shade(fill, -0.22); ctx.beginPath(); ctx.moveTo(...L); ctx.lineTo(...F); ctx.lineTo(F[0], F[1] + a); ctx.lineTo(L[0], L[1] + a); ctx.fill();
    ctx.fillStyle = shade(fill, -0.45); ctx.beginPath(); ctx.moveTo(...F); ctx.lineTo(...R); ctx.lineTo(R[0], R[1] + a); ctx.lineTo(F[0], F[1] + a); ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(...T); ctx.lineTo(...R); ctx.lineTo(...F); ctx.lineTo(...L); ctx.closePath();
    ctx.moveTo(...L); ctx.lineTo(L[0], L[1] + a); ctx.lineTo(F[0], F[1] + a); ctx.lineTo(R[0], R[1] + a); ctx.lineTo(...R);
    ctx.moveTo(...F); ctx.lineTo(F[0], F[1] + a); ctx.stroke();
  }
}

export function slotStream(cv, live, { slotMs = () => 400, leaderOf = () => null } = {}) {
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, raf = 0, visible = false, latest = null, tLatest = 0;
  const proofsAt = new Map();          // slot -> count of valid proofs
  const pops = [];                     // recent arrivals for a little animation
  live.addEventListener('slot', e => { if (latest === null || e.detail.slot > latest) { latest = e.detail.slot; tLatest = performance.now(); } kick(); });
  live.addEventListener('proof', e => { const p = e.detail; if (!p.ok) return; proofsAt.set(p.slot, (proofsAt.get(p.slot) || 0) + 1); pops.push({ slot: p.slot, t: performance.now() }); kick(); });
  function size() {
    dpr = Math.min(1.5, devicePixelRatio || 1); const r = cv.getBoundingClientRect(); W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  function draw() {
    raf = 0; if (!visible) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const m = W < 700, S = m ? 22 : 28, a = m ? 8 : 10, base = H * 0.62, right = W - (m ? 54 : 120);
    ctx.font = `500 ${m ? 9 : 10}px M, monospace`; ctx.textAlign = 'center';
    if (latest === null) {
      ctx.globalAlpha = 0.6; ctx.fillStyle = `rgb(${INK})`; ctx.fillText(live.state === 'offline' ? 'TESTNET STREAM OFFLINE · RETRYING' : 'CONNECTING TO TESTNET…', W / 2, base);
      ctx.globalAlpha = 1; return;
    }
    const now = performance.now(), frac = reduce ? 0 : Math.min(1.2, (now - tLatest) / slotMs());
    const have = new Set(live.slots.map(s => s.slot)), n = Math.ceil(right / S) + 2;
    // baseline
    ctx.globalAlpha = 0.18; ctx.fillStyle = `rgb(${INK})`; ctx.fillRect(0, base + a + 6, right + 8, 1);
    for (let k = 0; k < n; k++) {
      const slot = latest - k, x = right - (k + frac) * S;
      if (x < -S) break;
      const fade = Math.min(1, x / (W * 0.25));
      const cnt = proofsAt.get(slot) || 0, seen = have.has(slot) || k === 0;
      if (cnt) {
        for (let j = 0; j < Math.min(cnt, 4); j++) iso(ctx, x, base - j * a * 1.05, a, j % 2 ? TEAL : GREEN, null, fade);
        if (cnt > 4) { ctx.globalAlpha = fade; ctx.fillStyle = GREEN; ctx.fillText(`×${cnt}`, x, base - 4 * a * 1.05 - a - 4); }
      } else iso(ctx, x, base, a, null, seen ? `rgba(${INK},.85)` : `rgba(${INK},.25)`, fade * (seen ? 0.7 : 0.35));
      if (slot % 10 === 0) { ctx.globalAlpha = fade * 0.55; ctx.fillStyle = `rgb(${INK})`; ctx.fillText(String(slot).slice(-6), x, base + a + 22); }
      const lead = leaderOf(slot), prev = leaderOf(slot - 1);
      if (lead && lead !== prev && !m) { ctx.globalAlpha = fade * 0.5; ctx.fillStyle = '#B9A8FF'; ctx.fillRect(x - S / 2 + 2, base - a * 2.6, 1, a * 1.1); ctx.textAlign = 'left'; ctx.fillText(lead.slice(0, 4), x - S / 2 + 6, base - a * 2.05); ctx.textAlign = 'center'; }
    }
    // arrivals: a ring that expands where a proof landed
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i], k = latest - p.slot, age = (now - p.t) / 900;
      if (age > 1) { pops.splice(i, 1); continue; }
      const x = right - (k + frac) * S;
      ctx.globalAlpha = (1 - age) * 0.9; ctx.strokeStyle = GREEN; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, base - a / 2, a + age * 26, 0, Math.PI * 2); ctx.stroke();
    }
    // the head of the chain
    ctx.globalAlpha = 1; ctx.fillStyle = GREEN; ctx.fillRect(right + S * 0.9, base - a * 1.6, 2, a * 3);
    ctx.textAlign = 'left'; ctx.fillStyle = `rgb(${INK})`; ctx.font = `600 ${m ? 9 : 11}px M, monospace`;
    if (!m) { ctx.fillText('SLOT', right + S * 0.9 + 10, base - a * 0.6); ctx.fillText(latest.toLocaleString('en-US'), right + S * 0.9 + 10, base + a * 0.9); }
    ctx.globalAlpha = 1;
    if (!reduce) raf = requestAnimationFrame(draw);
  }
  const kick = () => { if (!raf && visible) raf = requestAnimationFrame(draw); };
  size(); addEventListener('resize', () => { size(); kick(); });
  new IntersectionObserver(es => { visible = es[0].isIntersecting; kick(); }, { rootMargin: '100px' }).observe(cv);
  document.addEventListener('visibilitychange', kick);
}
