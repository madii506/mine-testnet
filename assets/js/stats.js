// /stats : four hours of boards, a per-minute chart, the top miners, and the difficulty steps from the seals.
import * as F from './minefmt.js';
import { Live } from './live.js';
import { $, shell, get, fmt, short, fmtRate, hourLabel } from './page.js';
import { skel } from './toast.js';

shell();
const skk = labels => labels.map(k => `<div><span>${k}</span><b><i class="sk" style="width:58%;height:20px;margin-top:2px"></i></b></div>`).join('');
$('#kpis').innerHTML = skk(['Proofs, 4 hours', 'Miners, 4 hours', 'Points, 4 hours', 'Difficulty now', 'Network now', 'Proofs, last minute']);
$('#hours').innerHTML = skel(4, [0.3, 0.14, 0.14, 0.14, 0.14, 0.14]); $('#topMiners').innerHTML = skel(5, [0.05, 0.6, 0.12, 0.12, 0.1]); $('#dsteps').innerHTML = skel(1, [0.2, 0.2, 0.2, 0.4]);
(async () => {
  const now = F.epochOf(Date.now() / 1000), boards = [];
  let cfg = null, ledger = null;
  try { cfg = await get('cfg'); } catch {}
  for (let e = now - 3; e <= now; e++) { try { boards.push(await get('board', `&e=${e}&full=1`)); } catch (err) { boards.push({ e, error: err.message, rows: [], minutes: new Array(60).fill(0), counted: 0, miners: 0, points: 0 }); } }
  try { ledger = await get('ledger'); } catch {}
  const all = new Map();
  for (const b of boards) for (const r of b.rows || []) { const x = all.get(r.payout) || { payout: r.payout, points: 0, proofs: 0, best: 0, hours: 0 }; x.points += r.points; x.proofs += r.proofs; x.best = Math.max(x.best, r.best); x.hours++; all.set(r.payout, x); }
  const proofs = boards.reduce((a, b) => a + (b.counted || 0), 0), cur = boards[3];
  const span = cur && cur.start ? Math.max(30, Date.now() / 1000 - cur.start) : 0;
  const rateNow = cur && cur.counted ? (cur.counted * 2 ** cur.D) / span : 0;
  const kpi = (k, v) => `<div><span>${k}</span><b id="${k.replace(/\W+/g, '')}">${v}</b></div>`;
  $('#kpis').innerHTML = kpi('Proofs, 4 hours', fmt(proofs)) + kpi('Miners, 4 hours', fmt(all.size)) + kpi('Points, 4 hours', fmt(boards.reduce((a, b) => a + (b.points || 0), 0))) + kpi('Difficulty now', cfg ? cfg.D : '—') + kpi('Network now', rateNow ? fmtRate(rateNow) : '—') + kpi('Proofs, last minute', '—');
  // per minute, 240 bars
  const mins = boards.flatMap((b, k) => (b.minutes || new Array(60).fill(0)).map(v => ({ v, k })));
  const mx = Math.max(1, ...mins.map(m => m.v)), curMin = Math.floor((Date.now() / 1000 - F.epochStart(now)) / 60);
  $('#pm').innerHTML = mins.map((m, i) => `<i class="h${m.k + 1}${m.k === 3 && i - 180 === curMin ? ' now' : ''}" title="${hourLabel(boards[m.k].e).slice(0, 5)} +${String(i % 60).padStart(2, '0')}′ · ${m.v} proofs"></i>`).join('');
  requestAnimationFrame(() => [...$('#pm').children].forEach((el, i) => { el.style.height = `${mins[i].v ? 4 + (mins[i].v / mx) * 96 : 1}%`; }));
  $('#pmX').innerHTML = boards.map(b => `<span>${hourLabel(b.e).slice(0, 5)}</span>`).join('');
  $('#pmMeta').textContent = `peak ${fmt(mx)} a minute`;
  const ph = innerWidth < 640;
  $('#hours').classList.add('sh'); $('#topMiners').classList.add('tops');
  $('#hours').innerHTML = `<div class="tr2 th"><span>Hour</span><span class="r">Proofs</span><span class="r hm">Miners</span><span class="r">Points</span><span class="r">D → next</span><span class="r hm">Network</span></div>` + [...boards].reverse().map(b => {
    const s = b.start ? Math.max(30, Math.min(Date.now() / 1000, b.end) - b.start) : 0, r = b.counted && s ? fmtRate((b.counted * 2 ** b.D) / s) : '—';
    return `<div class="tr2"><span>${ph ? hourLabel(b.e).slice(0, 5) : hourLabel(b.e)}${b.e === now ? ' <i class="opn">open</i>' : ''}</span><span class="r">${fmt(b.counted)}</span><span class="r hm">${fmt(b.miners)}</span><span class="r">${fmt(b.points)}</span><span class="r">${b.D ? `${b.D} → ${b.next}` : '—'}</span><span class="r hm">${b.error ? 'no answer' : r}</span></div>`;
  }).join('');
  const top = [...all.values()].sort((a, b) => b.points - a.points).slice(0, 10), tp = boards.reduce((a, b) => a + (b.points || 0), 0);
    $('#topMiners').innerHTML = top.length ? `<div class="tr2 th"><span>#</span><span>Payout</span><span class="r">Points</span><span class="r">Share</span><span class="r hm">Hours</span><span class="r hm">Best</span></div>` + top.map((x, i) => `<div class="tr2"><span>${i + 1}</span><a class="pa" href="/miner?addr=${x.payout}">${innerWidth < 640 ? short(x.payout, 6) : x.payout}</a><span class="r">${fmt(x.points)}</span><span class="r">${((x.points / tp) * 100).toFixed(1)}%</span><span class="r hm">${x.hours} of 4</span><span class="r hm">${x.best}</span></div>`).join('') : '<p class="empty">Nobody has mined in these four hours yet.</p>';
  $('#topMeta').textContent = all.size > 10 ? `top 10 of ${fmt(all.size)}` : '';
  const seals = ledger && ledger.seals ? [...ledger.seals].reverse().slice(-24) : [];
  $('#dsteps').innerHTML = seals.length ? seals.map(s => `<div class="sd"><b>${s.d} → ${s.next}</b>${hourLabel(s.e).slice(0, 5)} · ${fmt(s.proofs)} proofs</div>`).join('') : `<p class="empty">No seals yet. Each one fixes the next hour's difficulty; until the first, it is ${cfg ? cfg.D0 : F.DIFFICULTY}.</p>`;
  $('#dMeta').textContent = seals.length ? `${seals.length} sealed hours` : '';
  // live: proofs in the last minute
  const raw = (cfg && cfg.ws) || F.TESTNET.replace(/^http/, 'ws'), url = raw.startsWith('/') ? location.origin.replace(/^http/, 'ws') + raw : raw;
  const L = new Live(url, { difficulty: () => (cfg ? cfg.D : F.DIFFICULTY) }); L.start();
  setInterval(() => { const el = document.getElementById('Proofslastminute'); if (el) el.textContent = L.state === 'live' ? fmt(Math.round(L.rate(60000) * 60)) : '—'; }, 1000);
})();
