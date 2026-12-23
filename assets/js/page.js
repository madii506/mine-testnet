// Shared shell for the inner pages: the shaft's light and dust, sparks, the palette, the nav.
import * as F from './minefmt.js';
import { dust } from './scene.js';
import { sparks, magnetic } from './fx.js';
import { palette } from './palette.js';
export const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const n0 = new Intl.NumberFormat('en-US');
export const fmt = n => (n === null || n === undefined || Number.isNaN(n) ? '—' : n0.format(n));
export const short = (a, k = 4) => (a ? a.slice(0, k) + '…' + a.slice(-k) : '—');
export const big = n => (n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : fmt(Math.round(n)));
export function fmtRate(h) { if (!h) return '—'; for (const [l, v] of [['GH/s', 1e9], ['MH/s', 1e6], ['kH/s', 1e3]]) if (h >= v) return `${(h / v).toFixed(h / v >= 100 ? 0 : h / v >= 10 ? 1 : 2)} ${l}`; return `${Math.round(h)} H/s`; }
export const hourLabel = e => { const d = new Date(F.epochStart(e) * 1000), p = n => String(n).padStart(2, '0'); return `${p(d.getUTCHours())}:00–${p((d.getUTCHours() + 1) % 24)}:00 UTC`; };
export async function get(a, q = '') {
  const r = await fetch(`/api/mine?a=${a}${q}`, { cache: 'no-store' });
  const j = await r.json().catch(() => ({ error: `The API answered ${r.status}.` }));
  if (!r.ok || j.error) throw new Error(j.error || `The API answered ${r.status}.`);
  return j;
}
export function copy(text, el) { navigator.clipboard && navigator.clipboard.writeText(text).then(() => { if (el) { const t = el.textContent; el.textContent = 'Copied'; setTimeout(() => { el.textContent = t; }, 1200); } }); }
export function zeroHex(h, z) { const nib = Math.floor(z / 4); return `<span class="z">${h.slice(0, nib)}</span>${h.slice(nib)}`; }
export function shell() {
  if (reduce) document.documentElement.classList.add('no-motion');
  document.body.classList.remove('intro');
  dust($('#dust')); sparks(); magnetic('.btn');
  const pages = [['/', 'The shaft', 'the main page'], ['/#miner', 'Start mining', 'the miner'], ['/docs', 'Docs', 'the full specification'], ['/stats', 'Stats', 'four hours of proofs, charted'], ['/status', 'Status', 'every dependency, probed'], ['/proof', 'Proof explorer', 'verify and decode any proof'], ['/miner', 'Miner lookup', 'any payout address']];
  const pal = palette(() => pages.map(([href, label, hint], i) => ({ group: 'Pages', label, hint, order: i, run: () => { location.href = href; } })));
  const b = $('#palBtn'); if (b) b.addEventListener('click', () => pal.open());
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('vis'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px' });
  $$('.rv').forEach(e => (reduce ? e.classList.add('vis') : io.observe(e)));
  addEventListener('scroll', () => $('.nav').classList.toggle('solid', scrollY > 20), { passive: true });
}
export const params = () => Object.fromEntries(new URL(location.href).searchParams);
