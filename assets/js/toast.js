// Quiet notes in the top-right corner, for things that happen while you are looking somewhere else.
// One note per key: a second event with the same key updates the note instead of stacking a new one.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let box = null;
function root() {
  if (box) return box;
  box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('aria-live', 'polite');
  document.body.append(box); return box;
}
export function toast({ title, body = '', href = '', kind = '', key = '', ttl = 5200 }) {
  const b = root();
  let el = key ? b.querySelector(`[data-key="${CSS.escape(key)}"]`) : null;
  const fresh = !el;
  if (fresh) {
    while (b.childElementCount >= 3) b.firstElementChild.remove();
    el = document.createElement(href ? 'a' : 'div');
    if (key) el.dataset.key = key;
    b.append(el);
  }
  el.className = `toast ${kind}${fresh ? '' : ' on bump'}`;
  if (href) { el.href = href; if (/^https?:/.test(href)) { el.target = '_blank'; el.rel = 'noopener'; } }
  el.innerHTML = `<i class="tled"></i><div><b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}</div><em class="tbar" style="animation-duration:${ttl}ms"></em>`;
  if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  clearTimeout(el._t); let left = ttl, t0 = performance.now();
  const close = () => { el.classList.remove('on'); el.classList.add('out'); setTimeout(() => el.remove(), 320); };
  el._t = setTimeout(close, ttl);
  el.onmouseenter = () => { clearTimeout(el._t); left -= performance.now() - t0; el.classList.add('hold'); };
  el.onmouseleave = () => { t0 = performance.now(); el._t = setTimeout(close, Math.max(1400, left)); el.classList.remove('hold'); };
  return el;
}
// a block of shimmering rows to stand in while something is read
export function skel(rows = 5, cols = [0.08, 0.5, 0.14, 0.14, 0.14]) {
  return `<div class="skrows" aria-hidden="true">${Array.from({ length: rows }, (_, r) => `<div class="skr" style="grid-template-columns:${cols.map(c => `minmax(0,${c}fr)`).join(' ')}">${cols.map((c, i) => `<i class="sk" style="width:${i === 1 ? 70 + ((r * 37) % 30) : 40 + ((r * 13 + i * 29) % 55)}%;${i > 1 ? 'justify-self:end' : ''}"></i>`).join('')}</div>`).join('')}</div>`;
}
