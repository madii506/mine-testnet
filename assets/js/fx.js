// Small motion: sparks where you click, buttons that lean toward the cursor, numbers that flash when they change,
// list rows that glide to their new place.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let spawn = null;
export const burst = (x, y) => spawn && spawn(x, y, true);
export function sparks() {
  if (reduce) return;
  const cv = document.createElement('canvas'); cv.className = 'sparks'; cv.setAttribute('aria-hidden', 'true'); document.body.append(cv);
  const ctx = cv.getContext('2d'); let parts = [], raf = 0, dpr = 1;
  const size = () => { dpr = Math.min(1.5, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  size(); addEventListener('resize', size);
  const COL = ['#F6F3FF', '#14F195', '#19D4C0'];
  spawn = (x, y, big) => {
    for (let i = 0; i < (big ? 36 : 14); i++) { const a = -Math.PI * Math.random(), v = (big ? 220 : 120) + Math.random() * (big ? 420 : 260); parts.push({ x, y, vx: Math.cos(a) * v * (Math.random() < .5 ? -1 : 1), vy: Math.sin(a) * v, life: (big ? 0.8 : 0.45) + Math.random() * 0.4, t: 0, c: big ? (i % 2 ? '#14F195' : '#19D4C0') : COL[i % 3], s: big ? 2.5 + Math.random() * 3 : 1.5 + Math.random() * 1.8 }); }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  };
  addEventListener('pointerdown', e => { if (e.target.closest('input, textarea, select')) return; spawn(e.clientX, e.clientY, false); }, { passive: true });
  let last = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter(p => { p.t += dt; if (p.t > p.life) return false; p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt; ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, p.s, p.s); return true; });
    raf = parts.length ? requestAnimationFrame(frame) : 0;
    if (!raf) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
}
export function magnetic(sel) {
  if (reduce || !matchMedia('(pointer: fine)').matches) return;
  for (const el of document.querySelectorAll(sel)) {
    el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(); const dx = (e.clientX - r.left - r.width / 2) / r.width, dy = (e.clientY - r.top - r.height / 2) / r.height; el.style.transform = `translate(${dx * 8}px, ${dy * 6}px)`; });
    el.addEventListener('pointerleave', () => { el.style.transform = ''; });
  }
}
export function flash(el, text) {
  if (!el || el.textContent === text) return;
  el.textContent = text;
  if (reduce) return;
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
// FLIP: remember where rows were, then animate them from there after the DOM changed
export function flipStart(container, key = 'k') { const m = new Map(); for (const el of container.querySelectorAll(`[data-${key}]`)) m.set(el.dataset[key], el.getBoundingClientRect().top); return m; }
export function flipEnd(container, before, key = 'k') {
  if (reduce) return;
  for (const el of container.querySelectorAll(`[data-${key}]`)) {
    const was = before.get(el.dataset[key]);
    if (was === undefined) { el.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.2,.7,.2,1)' }); continue; }
    const dy = was - el.getBoundingClientRect().top;
    if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
}
