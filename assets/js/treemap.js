// A squarified treemap of the round: every payout address is a block sized by its points.
export function squarify(items, x, y, w, h) {
  const total = items.reduce((a, it) => a + it.v, 0), out = [];
  if (!total || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total, rest = items.map(it => ({ ...it, a: it.v * scale }));
  let row = [], X = x, Y = y, W = w, H = h;
  const worst = (r, side) => { const s = r.reduce((a, it) => a + it.a, 0), mx = Math.max(...r.map(it => it.a)), mn = Math.min(...r.map(it => it.a)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  const lay = r => {
    const s = r.reduce((a, it) => a + it.a, 0);
    if (W >= H) { const cw = s / H; let yy = Y; for (const it of r) { const hh = it.a / cw; out.push({ ...it, x: X, y: yy, w: cw, h: hh }); yy += hh; } X += cw; W -= cw; }
    else { const rh = s / W; let xx = X; for (const it of r) { const ww = it.a / rh; out.push({ ...it, x: xx, y: Y, w: ww, h: rh }); xx += ww; } Y += rh; H -= rh; }
  };
  for (const it of rest) {
    const side = Math.min(W, H);
    if (!row.length || worst([...row, it], side) <= worst(row, side)) row.push(it);
    else { lay(row); row = [it]; }
  }
  if (row.length) lay(row);
  return out;
}
export function treemap(el, rows, { you, max = 60 } = {}) {
  const r = el.getBoundingClientRect(), W = r.width, H = r.height;
  const top = rows.slice(0, max), rest = rows.slice(max).reduce((a, x) => a + x.points, 0);
  const items = top.map((x, i) => ({ k: x.payout, v: x.points, i })); if (rest) items.push({ k: '…', v: rest, i: max });
  const rects = squarify(items, 0, 0, W, H), total = rows.reduce((a, x) => a + x.points, 0), seen = new Set();
  for (const q of rects) {
    let b = el.querySelector(`[data-k="${CSS.escape(q.k)}"]`);
    if (!b) { b = document.createElement('div'); b.className = 'tm'; b.dataset.k = q.k; b.style.cssText = `left:${q.x + q.w / 2}px;top:${q.y + q.h / 2}px;width:0;height:0`; el.append(b); }
    seen.add(q.k);
    const share = (q.v / total) * 100, big = q.w > 86 && q.h > 34;
    b.classList.toggle('you', q.k === you); b.classList.toggle('rest', q.k === '…');
    b.style.setProperty('--h', String(Math.max(0, 1 - q.i / Math.max(8, top.length))));
    b.title = q.k === '…' ? `${rows.length - max} more addresses · ${share.toFixed(2)}%` : `${q.k} · ${q.v} points · ${share.toFixed(2)}%`;
    b.innerHTML = big ? `<span>${q.k === '…' ? `+${rows.length - max}` : q.k.slice(0, 4) + '…' + q.k.slice(-4)}</span><b>${share.toFixed(share < 10 ? 1 : 0)}%</b>` : '';
    requestAnimationFrame(() => { b.style.left = `${q.x}px`; b.style.top = `${q.y}px`; b.style.width = `${Math.max(0, q.w - 2)}px`; b.style.height = `${Math.max(0, q.h - 2)}px`; });
  }
  for (const b of [...el.children]) if (!seen.has(b.dataset.k)) b.remove();
}
