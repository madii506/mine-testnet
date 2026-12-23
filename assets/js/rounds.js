// The 64 rounds of one SHA-256 compression, drawn from a real trace: eight 32-bit working variables as rows of bits,
// the message word and constant of each round, and the digest at the end with its leading zero bits.
const INK = '246,243,255', GREEN = '#14F195', TEAL = '#19D4C0', LAV = '#B9A8FF';
const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hx = v => (v >>> 0).toString(16).padStart(8, '0');

export function rounds(cv, ui) {
  const ctx = cv.getContext('2d');
  let T = null, step = 0, playing = false, last = 0, raf = 0, dpr = 1, W = 0, H = 0, D = 28;
  function size() { dpr = Math.min(2, devicePixelRatio || 1); const r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); draw(); }
  function bitsRow(x, y, cw, ch, v, prev, color, lead) {
    for (let k = 0; k < 32; k++) {
      const bit = (v >>> (31 - k)) & 1, changed = prev !== null && (((prev >>> (31 - k)) & 1) !== bit);
      ctx.globalAlpha = 1;
      ctx.fillStyle = lead !== undefined && k < lead ? GREEN : bit ? (color || `rgba(${INK},.88)`) : `rgba(${INK},.1)`;
      ctx.fillRect(x + k * cw + 1, y + 1, cw - 2, ch - 2);
      if (changed && !reduce) { ctx.globalAlpha = 0.5; ctx.strokeStyle = GREEN; ctx.lineWidth = 1; ctx.strokeRect(x + k * cw + 0.5, y + 0.5, cw - 1, ch - 1); }
    }
    ctx.globalAlpha = 1;
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const m = W < 560, label = m ? 18 : 26, hexw = m ? 0 : 92, cw = Math.floor((W - label - hexw - 8) / 32), ch = Math.max(9, Math.min(16, cw)), gx = label;
    ctx.font = `600 ${m ? 10 : 11}px M, monospace`; ctx.textBaseline = 'middle';
    if (!T) { ctx.fillStyle = `rgba(${INK},.55)`; ctx.fillText('Waiting for an input: fill the lab above, or replay a proof.', 0, H / 2); return; }
    const s = T.states[Math.min(step, 64)], prev = step > 0 ? T.states[step - 1] : null, done = step >= 64;
    let y = 0;
    NAMES.forEach((n, i) => {
      const fresh = step > 0 && !done && (i === 0 || i === 4), color = fresh ? (i === 0 ? LAV : TEAL) : null;
      ctx.fillStyle = fresh ? (i === 0 ? LAV : TEAL) : `rgba(${INK},.6)`; ctx.fillText(n, 2, y + ch / 2);
      bitsRow(gx, y, cw, ch, s[i], step > 0 && !done ? prev[i] : null, color);
      if (!m) { ctx.fillStyle = `rgba(${INK},.6)`; ctx.fillText(hx(s[i]), gx + cw * 32 + 10, y + ch / 2); }
      y += ch + 3;
    });
    y += 8;
    if (!done) {
      const t = Math.min(step, 63);
      ctx.fillStyle = `rgba(${INK},.6)`; ctx.fillText('W', 2, y + ch / 2); bitsRow(gx, y, cw, ch, T.W[t], null, `rgba(185,168,255,.8)`);
      if (!m) { ctx.fillText(hx(T.W[t]), gx + cw * 32 + 10, y + ch / 2); }
      y += ch + 3;
      ctx.fillText('K', 2, y + ch / 2); bitsRow(gx, y, cw, ch, T.K[t], null, `rgba(25,212,192,.75)`);
      if (!m) ctx.fillText(hx(T.K[t]), gx + cw * 32 + 10, y + ch / 2);
    } else {
      // the digest: midstate + final state, first word with its zero bits
      const z = (() => { for (let i = 0; i < 8; i++) if (T.digest[i] !== 0) return i * 32 + Math.clz32(T.digest[i]); return 256; })();
      ctx.fillStyle = GREEN; ctx.fillText('H', 2, y + ch / 2);
      bitsRow(gx, y, cw, ch, T.digest[0], null, `rgba(${INK},.92)`, Math.min(32, z));
      if (!m) { ctx.fillStyle = GREEN; ctx.fillText(hx(T.digest[0]), gx + cw * 32 + 10, y + ch / 2); }
      y += ch + 3;
      bitsRow(gx, y, cw, ch, T.digest[1], null, `rgba(${INK},.92)`, Math.max(0, Math.min(32, z - 32)));
      if (!m) { ctx.fillStyle = `rgba(${INK},.6)`; ctx.fillText(hx(T.digest[1]), gx + cw * 32 + 10, y + ch / 2); }
    }
    ui.onStep && ui.onStep(step, T, D);
  }
  function frame(now) {
    raf = 0; if (!playing) return;
    if (now - last > 85) { last = now; step++; if (step > 64) { step = 64; playing = false; ui.onPlay && ui.onPlay(false); } draw(); }
    raf = requestAnimationFrame(frame);
  }
  size(); addEventListener('resize', size);
  return {
    load(trace, difficulty) { T = trace; D = difficulty; step = 0; draw(); },
    play() { if (!T) return; if (step >= 64) step = 0; playing = true; ui.onPlay && ui.onPlay(true); if (!raf) raf = requestAnimationFrame(frame); },
    pause() { playing = false; ui.onPlay && ui.onPlay(false); },
    seek(n) { step = Math.max(0, Math.min(64, n | 0)); draw(); },
    get step() { return step; }, get loaded() { return !!T; }, get playing() { return playing; },
  };
}
