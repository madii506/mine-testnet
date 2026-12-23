// Canvas scenes: the stippled pickaxe on the surface, the scroll-driven strike, and the falling dust of the shaft.
// Geometry is the brand pickaxe: head band tips at (±330, 200), 84 units deep at the eye; socket; handle to y = 640.
const TIP_Y = 200, THICK = 84, INK = '246,243,255';
const SOL = ['#14F195', '#19D4C0', '#4F8BFF', '#9945FF'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = { out: t => 1 - (1 - t) ** 3, in: t => t * t, io: t => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2) };
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function pickPaths() {
  const c1 = (330 ** 2 + TIP_Y ** 2) / (2 * TIP_Y), r1 = c1;
  const c2 = (330 ** 2 + TIP_Y ** 2 - THICK ** 2) / (2 * (TIP_Y - THICK)), r2 = c2 - THICK;
  const a1 = Math.asin(330 / r1), a2 = Math.asin(330 / r2);
  const head = new Path2D();
  for (let i = 0; i <= 90; i++) { const f = -a1 + (2 * a1 * i) / 90; head.lineTo(r1 * Math.sin(f), c1 - r1 * Math.cos(f)); }
  for (let i = 0; i <= 40; i++) { const f = a2 - (2 * a2 * i) / 40; head.lineTo(r2 * Math.sin(f), c2 - r2 * Math.cos(f)); }
  head.closePath();
  const rr = (x0, y0, x1, y1, r) => { const p = new Path2D(); p.moveTo(x0 + r, y0); p.arcTo(x1, y0, x1, y1, r); p.arcTo(x1, y1, x0, y1, r); p.arcTo(x0, y1, x0, y0, r); p.arcTo(x0, y0, x1, y0, r); p.closePath(); return p; };
  return { head, sock: rr(-60, 52, 60, 150, 22), handle: rr(-40, 110, 40, 640, 40) };
}
// Stipple points: denser on the rim and toward the head's top edge, a highlight down the handle.
export function pickPoints(n, seed = 7) {
  const P = pickPaths(), c = document.createElement('canvas').getContext('2d');
  const inside = (x, y) => c.isPointInPath(P.head, x, y) || c.isPointInPath(P.sock, x, y) || c.isPointInPath(P.handle, x, y);
  const r = rng(seed), pts = [];
  let guard = 0;
  while (pts.length < n && guard++ < n * 60) {
    const x = -335 + r() * 670, y = -5 + r() * 650;
    if (!inside(x, y)) continue;
    let rim = 0;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (!inside(x + Math.cos(a) * 7, y + Math.sin(a) * 7)) { rim = 1; break; } }
    const inHead = c.isPointInPath(P.head, x, y), inSock = c.isPointInPath(P.sock, x, y);
    let d;
    if (rim) d = 0.95;
    else if (inHead) d = 0.12 + 0.42 * clamp(1 - y / TIP_Y) ** 0.8 * (0.75 + 0.25 * clamp(-x / 330, -1, 1));
    else if (inSock) d = 0.36;
    else d = 0.07 + 0.42 * Math.exp(-(((x + 14) / 26) ** 2));
    if (r() < d) pts.push({ hx: x, hy: y, rim, a: rim ? 0.95 : 0.45 + r() * 0.5, s: rim ? 1.7 : 1.2 + r() * 0.9 });
  }
  return pts;
}

// isometric cube: top, left and right faces of a cube of side a whose front-bottom... centred on (cx, cy)
function cubePts(cx, cy, a) {
  const h = a * 0.866;
  const T = [cx, cy - a], R = [cx + h, cy - a / 2], F = [cx, cy], L = [cx - h, cy - a / 2];
  return { T, R, F, L, Rb: [R[0], R[1] + a], Fb: [F[0], F[1] + a], Lb: [L[0], L[1] + a] };
}
function solidCube(ctx, cx, cy, a, color, alpha = 1) {
  const p = cubePts(cx, cy - a / 2, a);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(...p.T); ctx.lineTo(...p.R); ctx.lineTo(...p.F); ctx.lineTo(...p.L); ctx.fill();
  ctx.fillStyle = shade(color, -0.18); ctx.beginPath(); ctx.moveTo(...p.L); ctx.lineTo(...p.F); ctx.lineTo(...p.Fb); ctx.lineTo(...p.Lb); ctx.fill();
  ctx.fillStyle = shade(color, -0.38); ctx.beginPath(); ctx.moveTo(...p.F); ctx.lineTo(...p.R); ctx.lineTo(...p.Rb); ctx.lineTo(...p.Fb); ctx.fill();
  ctx.globalAlpha = 1;
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
// the dotted wireframe block: dots along the visible edges and a faint dotted fill
function blockDots(a, seed = 3) {
  const p = cubePts(0, 0, a), r = rng(seed), dots = [];
  const edge = (A, B, n, w) => { for (let i = 0; i <= n; i++) dots.push({ x: lerp(A[0], B[0], i / n), y: lerp(A[1], B[1], i / n), w, j: r() }); };
  const n = Math.max(6, Math.round(a / 7));
  edge(p.T, p.R, n, 1); edge(p.R, p.F, n, 1); edge(p.F, p.L, n, 1); edge(p.L, p.T, n, 1);
  edge(p.L, p.Lb, n, 1); edge(p.F, p.Fb, n, 1); edge(p.R, p.Rb, n, 1); edge(p.Lb, p.Fb, n, 1); edge(p.Fb, p.Rb, n, 1);
  const face = (A, B, C, D, k, w) => { for (let i = 0; i < k; i++) { const u = r(), v = r(); const x = lerp(lerp(A[0], B[0], u), lerp(D[0], C[0], u), v), y = lerp(lerp(A[1], B[1], u), lerp(D[1], C[1], u), v); dots.push({ x, y, w, j: r() }); } };
  const k = Math.round(a * 0.9);
  face(p.T, p.R, p.F, p.L, k, 0.5); face(p.L, p.F, p.Fb, p.Lb, k * 0.7, 0.32); face(p.F, p.R, p.Rb, p.Fb, k * 0.55, 0.22);
  return dots;
}

function fitCanvas(cv) {
  const dpr = Math.min(1.5, window.devicePixelRatio || 1), r = cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { W: r.width, H: r.height, dpr };
}
function onVisible(el, cb) {
  let vis = false;
  new IntersectionObserver(es => { for (const e of es) { vis = e.isIntersecting; cb(vis); } }, { rootMargin: '120px' }).observe(el);
  return () => vis;
}

// ---------------------------------------------------------------- the surface
export function hero(cv) {
  const ctx = cv.getContext('2d');
  const mobile = () => cv.clientWidth < 1000;
  let pts = pickPoints(mobile() ? 900 : 1500), G = null, mouse = { x: -1e4, y: -1e4 }, bursts = [], dust = [], t0 = performance.now(), last = t0, hit = -1, shake = 0, visible = true, raf = 0;
  let labels = [], pending = [], lastReal = 0;
  const block = blockDots(150);
  function layout() {
    const { W, H, dpr } = fitCanvas(cv), m = W < 1000;
    // desktop: the headline runs across the whole width, so the pickaxe sits lower, under it
    const s = m ? Math.min((H * 0.33) / 640, (W * 0.5) / 660) : Math.min((H * 0.46) / 640, (W * 0.28) / 660);
    const cx = m ? W * 0.42 : W * 0.7, cy = m ? H * 0.23 : H * 0.69;
    const pivot = { x: cx, y: cy + (640 - 320) * s };
    const tip = rot(330, 200, 0.42, s, pivot);
    G = { W, H, dpr, s, pivot, cube: { x: tip.x + 58 * s, y: tip.y + 84 * s, a: 150 * s } };
    for (const p of pts) if (p.x === undefined) { const w = rot(p.hx, p.hy, -0.05, s, pivot); p.x = w.x + (Math.random() - 0.5) * 300 * s; p.y = w.y + (Math.random() - 0.5) * 300 * s; p.vx = 0; p.vy = 0; }
  }
  function rot(x, y, th, s, pv) { const dx = x, dy = y - 640, c = Math.cos(th), n = Math.sin(th); return { x: pv.x + s * (dx * c - dy * n), y: pv.y + s * (dx * n + dy * c) }; }
  function angle(t) {
    const T = 5.4, u = (t % T);
    if (u < 2.7) return -0.05 + 0.03 * Math.sin((u / 2.7) * Math.PI * 2);
    if (u < 3.3) return lerp(-0.05, -0.36, ease.out((u - 2.7) / 0.6));
    if (u < 3.46) return lerp(-0.36, 0.42, ease.in((u - 3.3) / 0.16));
    if (u < 3.72) return 0.42 - 0.03 * Math.sin(((u - 3.46) / 0.26) * Math.PI);
    return lerp(0.42, -0.05, ease.io((u - 3.72) / 1.68));
  }
  function impact(real) {
    const { cube, s } = G, r = Math.random;
    shake = real ? 1.25 : 1;
    if (real) { labels.push({ text: real.text, sub: real.sub, x: cube.x - cube.a * 0.55, y: cube.y - cube.a * 2.05, t: 0, life: 2.8 }); }
    for (let i = 0; i < (real ? 22 : 16); i++) { const a = -Math.PI * (0.04 + r() * 0.46); const v = (200 + r() * 320) * s * 2; bursts.push({ k: 'cube', x: cube.x - cube.a * 0.2, y: cube.y - cube.a * 0.9, vx: Math.cos(a) * v * (0.5 + r()), vy: Math.sin(a) * v, a: (8 + r() * 14) * s * 1.6, c: real ? SOL[i % 2 ? 0 : 1] : SOL[i % 3], life: 1.6 + r() * 0.8, t: 0 }); }
    for (let i = 0; i < 26; i++) { const a = -Math.PI * (r() * 0.7); const v = (300 + r() * 600) * s * 1.6; bursts.push({ k: 'spark', x: cube.x - cube.a * 0.35, y: cube.y - cube.a * 0.95, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + r() * 0.4, t: 0 }); }
    for (let i = 0; i < 40; i++) { const a = -Math.PI * (r() * 1.1 - 0.05); const v = (40 + r() * 160) * s * 2; bursts.push({ k: 'dust', x: cube.x - cube.a * 0.2 + (r() - .5) * cube.a, y: cube.y - cube.a * 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.9 + r() * 1.2, t: 0, z: 1 + r() * 1.6 }); }
    for (const p of pts) if (p.hx > 150 && p.hy < 260) { p.vx += (Math.random() - 0.3) * 9; p.vy += (Math.random() - 0.5) * 9; }
  }
  function spawnDust() {
    const { W, H, cube } = G, r = Math.random, m = W < 1000;
    const sx = m ? -10 : W * 0.44 + r() * W * 0.06, sy = m ? cube.y - cube.a * (0.2 + r() * 1.2) : H * (0.2 + r() * 0.65);
    dust.push({ sx, sy, cx: lerp(sx, cube.x, 0.5) + (r() - 0.5) * 140, cy: lerp(sy, cube.y, 0.5) - 120 * r(), ex: cube.x + (r() - 0.5) * cube.a * 0.8, ey: cube.y - cube.a * (0.25 + r() * 0.6), t: 0, d: 1.8 + r() * 2.2, z: 0.8 + r() * 1.4 });
  }
  function frame(now) {
    raf = 0;
    if (!visible) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = (now - t0) / 1000, th = reduce ? -0.05 : angle(t);
    const u = t % 5.4;
    if (!reduce && u >= 3.46 && hit !== Math.floor(t / 5.4)) { hit = Math.floor(t / 5.4); impact(pending.shift()); }
    if (pending.length && (u < 2.7 || u > 4.2) && now - lastReal > 1400 && !reduce) { lastReal = now; t0 = now - (Math.floor(t / 5.4) + 1) * 5400 + 2700 - 5400; }
    const { W, H, dpr, s, pivot, cube } = G;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    shake *= 0.86; const sx = (Math.random() - 0.5) * 6 * shake, sy = (Math.random() - 0.5) * 6 * shake;
    ctx.translate(sx, sy);
    // testnet dust streaming into the block
    if (!reduce && dust.length < (W < 1000 ? 26 : 46) && Math.random() < 0.6) spawnDust();
    ctx.fillStyle = `rgb(${INK})`;
    dust = dust.filter(d => {
      d.t += dt / d.d; if (d.t >= 1) return false;
      const q = ease.io(d.t), x = (1 - q) ** 2 * d.sx + 2 * (1 - q) * q * d.cx + q * q * d.ex, y = (1 - q) ** 2 * d.sy + 2 * (1 - q) * q * d.cy + q * q * d.ey;
      ctx.globalAlpha = Math.min(1, d.t * 4) * (1 - d.t) * 0.9; ctx.fillRect(x, y, d.z, d.z); return true;
    });
    // the block (flashes on impact)
    const flash = clamp(shake * 1.4);
    for (const b of block) {
      const k = cube.a / 150, x = cube.x + b.x * k, y = cube.y - cube.a / 2 + b.y * k;
      const tw = 0.55 + 0.45 * Math.sin(t * 2 + b.j * 20);
      ctx.globalAlpha = Math.min(1, b.w * tw + flash * 0.6);
      ctx.fillStyle = flash > 0.3 && b.j < 0.35 ? SOL[0] : `rgb(${INK})`;
      const z = b.w === 1 ? 2 : 1.4; ctx.fillRect(x - z / 2, y - z / 2, z, z);
    }
    // the pickaxe: every dot springs to its place in the swinging shape
    const c = Math.cos(th), n = Math.sin(th);
    ctx.fillStyle = `rgb(${INK})`;
    for (const p of pts) {
      const dx = p.hx, dy = p.hy - 640, tx = pivot.x + s * (dx * c - dy * n), ty = pivot.y + s * (dx * n + dy * c);
      p.vx += (tx - p.x) * 0.2; p.vy += (ty - p.y) * 0.2;
      const mx = p.x - mouse.x, my = p.y - mouse.y, d2 = mx * mx + my * my;
      if (d2 < 9000) { const f = (1 - d2 / 9000) * 3.2; const d = Math.sqrt(d2) || 1; p.vx += (mx / d) * f; p.vy += (my / d) * f; }
      p.vx *= 0.68; p.vy *= 0.68; p.x += p.vx; p.y += p.vy;
      ctx.globalAlpha = p.a; ctx.fillRect(p.x, p.y, p.s, p.s);
    }
    // bursts
    bursts = bursts.filter(b => {
      b.t += dt; if (b.t > b.life) return false;
      b.vy += (b.k === 'dust' ? 60 : 900) * dt * (b.k === 'cube' ? 1.1 : 1); b.vx *= b.k === 'dust' ? 0.97 : 0.995; b.x += b.vx * dt; b.y += b.vy * dt;
      const life = 1 - b.t / b.life;
      if (b.k === 'cube') solidCube(ctx, b.x, b.y, b.a * (0.6 + 0.4 * life), b.c, Math.min(1, life * 1.6));
      else if (b.k === 'spark') { ctx.globalAlpha = life; ctx.strokeStyle = life > 0.5 ? `rgb(${INK})` : SOL[0]; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.025, b.y - b.vy * 0.025); ctx.stroke(); }
      else { ctx.globalAlpha = life * 0.7; ctx.fillStyle = `rgb(${INK})`; ctx.fillRect(b.x, b.y, b.z, b.z); }
      return true;
    });
    // labels of real proofs, rising from the block
    labels = labels.filter(l => {
      l.t += dt; if (l.t > l.life) return false;
      const k = l.t / l.life, y = l.y - 40 * ease.out(Math.min(1, k * 1.4));
      ctx.globalAlpha = Math.min(1, (1 - k) * 2.2); ctx.textAlign = 'center';
      ctx.fillStyle = SOL[0]; ctx.font = '700 15px M, monospace'; ctx.fillText(l.text, l.x, y);
      ctx.fillStyle = `rgba(${INK},.8)`; ctx.font = '500 11px M, monospace'; ctx.fillText(l.sub, l.x, y + 17);
      return true;
    });
    ctx.globalAlpha = 1;
    if (!reduce) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  layout();
  addEventListener('resize', () => { const m = mobile(); if ((pts.length > 1000) === m) pts = pickPoints(m ? 900 : 1500); layout(); kick(); });
  cv.parentElement.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
  cv.parentElement.addEventListener('pointerleave', () => { mouse.x = mouse.y = -1e4; });
  onVisible(cv, v => { visible = v; if (v) kick(); });
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; if (visible) kick(); });
  kick();
  if (reduce) setTimeout(kick, 400);
  return {
    // a real proof just landed on testnet: the next swing is its swing
    proof(p) { if (pending.length < 4) pending.push({ text: `z=${p.z} · +${p.points}`, sub: p.payout ? p.payout.slice(0, 4) + '…' + p.payout.slice(-4) : '' }); kick(); },
  };
}

// ---------------------------------------------------------------- the strike, scrubbed by scroll
// 1 a testnet block assembles · 2 real SHA-256s of the live challenge roll beside it · 3 the pickaxe strikes
// 4 the block breaks into cubes that fly to mainnet. hashOf(n) returns a real digest (hex) for nonce n.
export function strike(section, cv, { onStep, getChallenge, getD, hashOf, getFound }) {
  const ctx = cv.getContext('2d');
  const pts = pickPoints(innerWidth < 1000 ? 800 : 1300, 11);
  let G = null, visible = false, raf = 0, step = -1, fontReady = false, rolled = [], rolledAt = -1;
  const block = blockDots(150, 5), slot = blockDots(150, 9), r = rng(42);
  const cubes = Array.from({ length: 25 }, (_, i) => ({ c: SOL[i % 3], d: r() * 0.22, k: r() }));
  document.fonts && document.fonts.load('500 14px M').then(() => { fontReady = true; kick(); });
  function layout() {
    const { W, H, dpr } = fitCanvas(cv), m = W < 1000;
    const a = m ? Math.min(W * 0.2, H * 0.1) : Math.min(W * 0.1, H * 0.15);
    const left = { x: W * (m ? 0.32 : 0.34), y: H * (m ? 0.4 : 0.47), a }, right = { x: W * (m ? 0.76 : 0.84), y: left.y, a };
    const s = (a / 150) * 0.62, target = { x: left.x + 0.3 * a, y: left.y - 1.15 * a };
    G = { W, H, dpr, m, left, right, s, pivot: { x: target.x + 481 * s, y: target.y + 267 * s } };
  }
  function progress() { const b = section.getBoundingClientRect(), total = b.height - innerHeight; return clamp(-b.top / Math.max(1, total)); }
  function draw() {
    raf = 0;
    if (!G) return;
    const p = progress(), { W, H, dpr, m, left, right, s, pivot } = G;
    const st = p < 0.22 ? 0 : p < 0.46 ? 1 : p < 0.66 ? 2 : 3;
    if (st !== step) { step = st; onStep(st); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const D = getD(), A = clamp(p / 0.2), crack = clamp((p - 0.6) / 0.06), gone = clamp((p - 0.66) / 0.3), k = left.a / 150;
    // 1. the testnet block assembles from dust, then cracks
    block.forEach((b, i) => {
      const f = clamp(A * 1.3 - (i / block.length) * 0.3); if (f <= 0) return;
      const tx = left.x + b.x * k, ty = left.y - left.a / 2 + b.y * k;
      const ox = tx + (b.j - 0.5) * W * 0.5 * (1 - f), oy = ty - (1 - f) * H * 0.4 * b.j;
      const sh = (b.j - 0.5) * 70 * crack;
      ctx.globalAlpha = f * b.w * (1 - gone * 0.85);
      ctx.fillStyle = crack > 0.2 && b.j < 0.4 ? SOL[1] : `rgb(${INK})`;
      const z = b.w === 1 ? 2.2 : 1.5; ctx.fillRect(ox + sh, oy + sh * 0.4, z, z);
    });
    ctx.textAlign = 'center'; ctx.font = `500 ${m ? 10 : 12}px M, monospace`;
    ctx.globalAlpha = A * (1 - gone); ctx.fillStyle = `rgba(${INK},.75)`; ctx.fillText('TESTNET', left.x, left.y + left.a * 0.95);
    const ch = getChallenge();
    if (ch) { ctx.fillStyle = `rgba(${INK},.45)`; ctx.fillText(ch.slice(0, m ? 10 : 20) + '…', left.x, left.y + left.a * 0.95 + 17); }
    // 2. real hashes of the live challenge roll beside the block
    const B = clamp((p - 0.2) / 0.24) * (1 - clamp((p - 0.46) / 0.05));
    if (B > 0 && fontReady) {
      const rows = m ? 8 : 12, lh = m ? 16 : 21, fs = m ? 9.5 : 12.5;
      const x0 = m ? W * 0.08 : W * 0.5, y0 = m ? H * 0.1 : left.y - left.a * 1.35;
      const roll = Math.floor(clamp((p - 0.2) / 0.26) * 360);
      if (roll !== rolledAt) { rolledAt = roll; rolled = Array.from({ length: rows }, (_, i) => hashOf(roll * 7 + i)); }
      ctx.textAlign = 'left'; ctx.font = `500 ${fs}px M, monospace`;
      rolled.forEach((h, i) => {
        if (!h) return;
        const txt = h.slice(0, m ? 26 : 44); let zn = 0; while (txt[zn] === '0') zn++;
        ctx.globalAlpha = B * ((i + 2) / (rows + 1)); ctx.fillStyle = `rgba(${INK},.85)`; ctx.fillText(txt, x0, y0 + i * lh);
        if (zn) { ctx.fillStyle = SOL[0]; ctx.fillText('0'.repeat(zn), x0, y0 + i * lh); }
      });
      ctx.globalAlpha = B; ctx.fillStyle = `rgba(${INK},.6)`; ctx.font = `600 ${m ? 9.5 : 11}px M, monospace`;
      ctx.fillText(`SHA-256 · NONCE ${fmtN(roll * 7)} · NEED ${D} ZERO BITS`, x0, y0 - 24);
    }
    // 3. the pickaxe raises and strikes the block's top
    const C = clamp((p - 0.47) / 0.14);
    if (C > 0 && gone < 1) {
      const th = C < 0.72 ? lerp(-0.05, -0.42, ease.out(C / 0.72)) : lerp(-0.42, 0.42, ease.in((C - 0.72) / 0.28));
      const c = Math.cos(th), n = Math.sin(th), vis = Math.min(1, C * 5) * (1 - gone * 1.4);
      ctx.fillStyle = `rgb(${INK})`;
      for (const q of pts) {
        const dx = q.hx, dy = q.hy - 640, ox = s * (dx * c - dy * n), oy = s * (dx * n + dy * c);
        ctx.globalAlpha = Math.max(0, q.a * vis); ctx.fillRect(pivot.x - ox, pivot.y + oy, q.s, q.s);
      }
      const found = getFound();
      if (crack > 0 && found && fontReady) {
        ctx.globalAlpha = crack * (1 - gone); ctx.textAlign = 'center'; ctx.font = `600 ${m ? 9.5 : 12}px M, monospace`;
        const t = found.slice(0, m ? 22 : 40); let zn = 0; while (t[zn] === '0') zn++;
        ctx.fillStyle = `rgba(${INK},.9)`; ctx.fillText(t, left.x, left.y + left.a * 0.95 + 40);
      }
    }
    // 4. cubes fly to mainnet and stack in its slot
    const kr = right.a / 150;
    slot.forEach(b => {
      ctx.globalAlpha = (0.22 + 0.6 * gone) * b.w; ctx.fillStyle = gone > 0.92 && b.w === 1 ? SOL[0] : `rgb(${INK})`;
      const z = b.w === 1 ? 2 : 1.4; ctx.fillRect(right.x + b.x * kr - z / 2, right.y - right.a / 2 + b.y * kr - z / 2, z, z);
    });
    ctx.globalAlpha = 0.75; ctx.fillStyle = gone > 0.92 ? SOL[0] : `rgba(${INK},.7)`; ctx.textAlign = 'center'; ctx.font = `500 ${m ? 10 : 12}px M, monospace`;
    ctx.fillText('MAINNET', right.x, right.y + right.a * 0.95);
    if (crack > 0) {
      const sz = right.a * 0.2;
      cubes.forEach((q, i) => {
        const f = clamp((gone - q.d) / 0.7);
        const sx = left.x + (q.k - 0.5) * left.a * 0.8, sy = left.y - left.a * 0.6;
        const col = i % 5, row = Math.floor(i / 5);
        const ex = right.x + (col - 2) * sz * 0.87 + (row % 2) * sz * 0.43, ey = right.y + right.a * 0.3 - row * sz * 0.55;
        if (f <= 0) { solidCube(ctx, sx + (q.k - 0.5) * 34 * crack, sy - 26 * crack * q.k, sz * crack, q.c, crack); return; }
        const cx = lerp(sx, ex, 0.5), cy = Math.min(sy, ey) - H * (0.16 + q.k * 0.12), e = ease.io(f);
        const x = (1 - e) ** 2 * sx + 2 * (1 - e) * e * cx + e * e * ex, y = (1 - e) ** 2 * sy + 2 * (1 - e) * e * cy + e * e * ey;
        solidCube(ctx, x, y, sz, q.c, 1);
      });
    }
    ctx.globalAlpha = 1;
    if (visible) raf = requestAnimationFrame(draw);
  }
  const fmtN = n => n.toLocaleString('en-US');
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  layout();
  addEventListener('resize', () => { layout(); kick(); });
  onVisible(section, v => { visible = v; if (v) kick(); });
  addEventListener('scroll', kick, { passive: true });
}

// ---------------------------------------------------------------- the falling dust of the shaft
// Motes fall and drift against the scroll; stippled rock walls slide past at the edges; motes near the cursor catch
// the light like a headlamp; every live proof drops a green streak down the shaft.
let streakQ = null, hashQ = [];
export const dustStreak = () => { if (streakQ) streakQ.push(1); };
// real hashes for the falling hex veins: every proof that lands feeds its own digest into the background
export const dustHash = h => { if (h && hashQ.length < 24) hashQ.push(String(h)); };
const HEX = '0123456789abcdef';
function glyphAtlas(px, dpr) {
  const tints = [`rgba(${INK},1)`, '#B9A8FF', '#14F195', '#19D4C0'], w = Math.ceil(px * 0.72), h = Math.ceil(px * 1.2);
  const c = document.createElement('canvas'); c.width = Math.round(w * 16 * dpr); c.height = Math.round(h * tints.length * dpr);
  const x = c.getContext('2d'); x.scale(dpr, dpr); x.font = `600 ${px}px M, ui-monospace, monospace`; x.textBaseline = 'top'; x.textAlign = 'center';
  tints.forEach((t, r) => { x.fillStyle = t; for (let i = 0; i < 16; i++) x.fillText(HEX[i], i * w + w / 2, r * h + px * 0.1); });
  return { c, w, h, dpr };
}
function wallTile(w, h, seed) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), r = rng(seed), G = 24, grid = Array.from({ length: Math.ceil(h / G) + 2 }, () => Array.from({ length: Math.ceil(w / G) + 2 }, () => r()));
  const noise = (px, py) => { const gx = px / G, gy = py / G, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy, s = t => t * t * (3 - 2 * t);
    const a = grid[iy][ix], b = grid[iy][ix + 1], c2 = grid[iy + 1][ix], d = grid[iy + 1][ix + 1]; return lerp(lerp(a, b, s(fx)), lerp(c2, d, s(fx)), s(fy)); };
  x.fillStyle = `rgb(${INK})`;
  for (let i = 0; i < w * h * 0.16; i++) {
    const px = r() * w, py = r() * h, edge = Math.pow(1 - px / w, 2.2), n = noise(px, py), ridge = Math.abs(Math.sin(py / 37 + n * 5)) < 0.12 ? 0.5 : 0;
    if (r() < edge * (0.35 + 0.65 * n) + ridge * edge) { x.globalAlpha = 0.25 + 0.75 * r() * edge; const z = r() < 0.1 ? 2 : 1.2; x.fillRect(px, py, z, z); }
  }
  return c;
}
export function dust(cv) {
  const ctx = cv.getContext('2d');
  let motes = [], W = 0, H = 0, dpr = 1, last = 0, lastY = scrollY, raf = 0, on = !document.hidden, walls = null, streaks = [];
  let veins = [], gems = [], atlas = null, lastHash = '';
  const ptr = { x: -1e4, y: -1e4 };
  streakQ = [];
  addEventListener('pointermove', e => { ptr.x = e.clientX; ptr.y = e.clientY; }, { passive: true });
  document.addEventListener('pointerleave', () => { ptr.x = ptr.y = -1e4; });
  function size() {
    ({ W, H, dpr } = fitCanvas(cv));
    const n = Math.min(240, Math.round((W * H) / 8000));
    while (motes.length < n) motes.push(mk(true));
    motes.length = n;
    const ww = W < 700 ? 34 : W < 1240 ? 70 : 110;
    if (!walls || walls.w !== ww) walls = { w: ww, h: 1400, L: wallTile(ww, 1400, 5), R: wallTile(ww, 1400, 9) };
    atlas = glyphAtlas(W < 700 ? 12 : 14, dpr);
    const nv = Math.round(W / (W < 700 ? 110 : 68));
    while (veins.length < nv) veins.push(vein(true));
    veins.length = nv;
    const ng = W < 700 ? 6 : 12;
    while (gems.length < ng) gems.push(gem());
    gems.length = ng;
  }
  // a vein: a column of hex characters falling with a bright head and a fading tail; its characters churn
  function vein(any) {
    const len = 8 + Math.floor(Math.random() * 16), src = hashQ.length ? hashQ.shift() : '';
    const chars = Array.from({ length: len }, (_, i) => (src ? HEX.indexOf(src[i % src.length]) : Math.floor(Math.random() * 16)));
    const col = Math.round((Math.random() * (W - 40) + 20) / (atlas ? atlas.w * 1.6 : 14));
    return { x: col * (atlas ? atlas.w * 1.6 : 14), y: any ? Math.random() * H * 1.2 - H * 0.2 : -len * 18 - Math.random() * H * 0.4, v: 38 + Math.random() * 90, len, chars, real: !!src, a: 0.22 + Math.random() * 0.24 };
  }
  // a gem: a small cut crystal drifting in the dark, catching the headlamp
  function gem() {
    return { x: Math.random() * W, y: Math.random() * H, r: 3 + Math.random() * 6, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.5, vy: -(3 + Math.random() * 7), ph: Math.random() * 6.28, z: 0.4 + Math.random() * 0.9, t: Math.floor(Math.random() * 3) };
  }
  function mk(any) {
    return { x: Math.random() * W, y: any ? Math.random() * H : -4, v: 6 + Math.random() * 20, z: Math.random() < 0.15 ? 2 : 1 + Math.random() * 0.6, a: 0.12 + Math.random() * 0.4, ph: Math.random() * 6.28, g: 0 };
  }
  function frame(now) {
    raf = 0; if (!on) return;
    if (now - last < 40) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const dy = scrollY - lastY; lastY = scrollY;
    const depth = clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    // the shaft walls, sliding up as you go down
    if (walls) {
      const off = -((scrollY * 0.55) % walls.h);
      ctx.globalAlpha = 0.28 + depth * 0.32;
      for (let y = off; y < H; y += walls.h) {
        ctx.drawImage(walls.L, 0, y);
        ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(walls.R, 0, y); ctx.restore();
      }
    }
    // hex veins: real digests when proofs have landed, random ones otherwise; heads bright, tails fading, churning
    if (atlas) {
      const gw = atlas.w, gh = atlas.h, step = gh * 0.92, A = atlas.c, d = atlas.dpr;
      for (let i = 0; i < veins.length; i++) {
        const v = veins[i];
        v.y += v.v * dt - Math.max(-40, Math.min(40, dy)) * 0.18;
        for (let k = 0; k < v.chars.length; k++) if (Math.random() < 0.035) v.chars[k] = Math.floor(Math.random() * 16);
        for (let k = 0; k < v.len; k++) {
          const yy = v.y - k * step; if (yy < -gh || yy > H) continue;
          const top = yy < 96 ? (yy - 50) / 46 : 1; if (top <= 0) continue;   // keep the nav band clean
          const head = k === 0, tint = head ? (v.real ? 2 : 0) : v.real ? 3 : 1;
          ctx.globalAlpha = (head ? Math.min(0.9, v.a * 2.6) : v.a * (1 - k / v.len)) * (1 - depth * 0.25) * top;
          ctx.drawImage(A, v.chars[k] * gw * d, tint * gh * d, gw * d, gh * d, v.x, yy, gw, gh);
        }
        if (v.y - v.len * step > H + 10) veins[i] = vein(false);
        else if (v.y < -H) v.y += H * 1.6;                                     // pushed far up by a jump: wrap back in
      }
    }
    // gems: slow rise, slow spin, a glint when the headlamp passes
    for (const g of gems) {
      g.y += g.vy * dt - dy * 0.12 * g.z; g.rot += g.vr * dt; g.x += Math.sin(now / 2600 + g.ph) * 0.08;
      if (g.y < -20) { Object.assign(g, gem(), { y: H + 20 }); } if (g.y > H + 30) g.y = -20;
      const dx = g.x - ptr.x, dyy = g.y - ptr.y, lamp = Math.max(0, 1 - Math.sqrt(dx * dx + dyy * dyy) / 220), tw = 0.5 + 0.5 * Math.sin(now / 900 + g.ph);
      const col = g.t === 0 ? '185,168,255' : g.t === 1 ? '25,212,192' : '20,241,149', r = g.r * (1 + lamp * 0.5);
      const gt = g.y < 96 ? Math.max(0, (g.y - 50) / 46) : 1; if (gt <= 0) continue;
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.rot);
      ctx.globalAlpha = (0.16 + tw * 0.14 + lamp * 0.6) * gt; ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, -r * 1.35); ctx.lineTo(r, 0); ctx.lineTo(0, r * 1.35); ctx.lineTo(-r, 0); ctx.closePath(); ctx.stroke();
      ctx.globalAlpha *= 0.6; ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.moveTo(0, -r * 1.35); ctx.lineTo(r * 0.35, 0); ctx.lineTo(0, r * 1.35); ctx.stroke();
      if (lamp > 0.35) { ctx.globalAlpha = lamp * 0.9 * gt; ctx.fillStyle = `rgb(${INK})`; ctx.fillRect(-0.8, -r * 1.35 - 0.8, 1.6, 1.6); }
      ctx.restore();
    }
    if (Math.random() < 0.06 + depth * 0.18) { const m = motes[Math.floor(Math.random() * motes.length)]; if (m && !m.g) m.g = 1; }
    for (const m of motes) {
      m.y += m.v * dt - dy * 0.35 * (m.z / 2); m.x += Math.sin(now / 1400 + m.ph) * 0.12;
      if (m.y > H + 6) Object.assign(m, mk(false)); if (m.y < -8) m.y = H + 4;
      const dx = m.x - ptr.x, dyy = m.y - ptr.y, d2 = dx * dx + dyy * dyy, lamp = d2 < 28900 ? 1 - Math.sqrt(d2) / 170 : 0;
      if (m.g) {
        m.g -= dt / 1.4; const k = Math.sin(Math.max(0, m.g) * Math.PI);
        ctx.globalAlpha = 0.25 + 0.75 * k; ctx.fillStyle = depth > 0.5 ? SOL[0] : SOL[1];
        ctx.fillRect(m.x - 1, m.y - 1, 2.6, 2.6);
        if (m.g <= 0) m.g = 0;
      } else { ctx.globalAlpha = Math.min(1, m.a * (1 - depth * 0.35) * (1 + lamp * 2.4)); ctx.fillStyle = `rgb(${INK})`; const z = m.z + lamp * 0.9; ctx.fillRect(m.x, m.y, z, z); }
    }
    // a live proof: a green streak falls down the shaft
    while (streakQ.length) { streakQ.shift(); if (streaks.length < 12) streaks.push({ x: 40 + Math.random() * (W - 80), y: -60, v: 700 + Math.random() * 500 }); }
    streaks = streaks.filter(s => {
      s.y += s.v * dt; if (s.y > H + 120) return false;
      for (let k = 0; k < 12; k++) { ctx.globalAlpha = (1 - k / 12) * 0.85; ctx.fillStyle = k === 0 ? SOL[0] : SOL[1]; ctx.fillRect(s.x, s.y - k * 9, k === 0 ? 2.4 : 1.6, k === 0 ? 5 : 7); }
      return true;
    });
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  size(); addEventListener('resize', size);
  document.addEventListener('visibilitychange', () => { on = !document.hidden; if (on && !raf && !reduce) raf = requestAnimationFrame(frame); });
  if (reduce) { last = -1e9; on = true; frame(performance.now()); on = false; return; }
  raf = requestAnimationFrame(frame);
}
