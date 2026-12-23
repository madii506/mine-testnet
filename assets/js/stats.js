// /stats : the last hour, round by round: twenty three-minute rounds from one API call, the top miners,
// proofs per minute, and every difficulty step the seals recorded.
import * as F from './minefmt.js';
import { Live } from './live.js';
import { $, shell, get, fmt, short, fmtRate } from './page.js';
import { skel } from './toast.js';

shell();
const skk = labels => labels.map(k => `<div><span>${k}</span><b><i class="sk" style="width:58%;height:20px;margin-top:2px"></i></b></div>`).join('');
$('#kpis').innerHTML = skk(['Proofs, last hour', 'Miners, last hour', 'Points, last hour', 'Difficulty now', 'Network now', 'Proofs, last minute']);
$('#hours').innerHTML = skel(6, [0.3, 0.14, 0.14, 0.14, 0.14, 0.14]); $('#topMiners').innerHTML = skel(5, [0.05, 0.6, 0.12, 0.12, 0.1]); $('#dsteps').innerHTML = skel(1, [0.2, 0.2, 0.2, 0.4]);
(async () => {
  let cfg = null, R = null, ledger = null;
  try { cfg = await get('cfg'); } catch {}
  try { R = await get('rounds', `&n=${F.HISTORY}`); } catch (err) {
    $('#kpis').innerHTML = ''; $('#hours').innerHTML = `<p class="empty">The rounds could not be read: ${err.message}</p>`; $('#topMiners').innerHTML = ''; $('#dsteps').innerHTML = ''; return;
  }
  try { ledger = await get('ledger'); } catch {}
  const ph = innerWidth < 640, now = Date.now() / 1000, cur = R.rounds[0];
  const span = cur ? Math.max(20, Math.min(now, cur.start + F.EPOCH) - cur.start) : 0, rateNow = cur && cur.counted ? (cur.counted * 2 ** cur.D) / span : 0;
  const kpi = (k, v, id) => `<div><span>${k}</span><b${id ? ` id="${id}"` : ''}>${v}</b></div>`;
  $('#kpis').innerHTML = kpi('Proofs, last hour', fmt(R.proofs)) + kpi('Miners, last hour', fmt(R.miners)) + kpi('Points, last hour', fmt(R.points)) + kpi('Difficulty now', cfg ? cfg.D : cur ? cur.D : '—') + kpi('Network now', rateNow ? fmtRate(rateNow) : '—') + kpi('Proofs, last minute', '—', 'lastMin');
  // proofs per minute: sixty bars, three per round, rounds shaded alternately
  const pm = R.perMinute, mx = Math.max(1, ...pm), curMin = Math.floor((now - F.epochStart(R.first)) / 60);
  $('#pm').innerHTML = pm.map((v, i) => `<i class="r${Math.floor(i / 3) % 2}${i === curMin ? ' now' : ''}" title="${F.roundClock(R.first + Math.floor(i / 3))} +${i % 3}′ · ${v} proof${v === 1 ? '' : 's'}"></i>`).join('');
  requestAnimationFrame(() => [...$('#pm').children].forEach((el, i) => { el.style.height = `${pm[i] ? 4 + (pm[i] / mx) * 96 : 1}%`; }));
  $('#pmX').innerHTML = [0, 5, 10, 15].map(k => `<span>${F.roundClock(R.first + k)}</span>`).join('');
  $('#pmMeta').textContent = `peak ${fmt(mx)} a minute`;
  $('#hours').classList.add('sh'); $('#topMiners').classList.add('tops');
  $('#hours').innerHTML = `<div class="tr2 th"><span>Round</span><span class="r">Proofs</span><span class="r hm">Miners</span><span class="r">Points</span><span class="r">D → next</span><span class="r hm">Seal</span></div>` + R.rounds.map(r => {
    const seal = r.open ? 'open' : r.seal ? (r.seal.match ? 'sealed ✓' : 'sealed ≠') : 'not yet';
    return `<div class="tr2"><span>${ph ? F.roundClock(r.e) : F.roundLabel(r.e)}${r.open ? ' <i class="opn">open</i>' : ''}</span><span class="r">${fmt(r.counted)}</span><span class="r hm">${fmt(r.miners)}</span><span class="r">${fmt(r.points)}</span><span class="r">${r.D} → ${r.next}</span><span class="r hm">${seal}</span></div>`;
  }).join('');
  const tp = R.points || 1;
  $('#topMiners').innerHTML = R.top.length ? `<div class="tr2 th"><span>#</span><span>Payout</span><span class="r">Points</span><span class="r">Share</span><span class="r hm">Rounds</span><span class="r hm">Best</span></div>` + R.top.map((x, i) => `<div class="tr2"><span>${i + 1}</span><a class="pa" href="/miner?addr=${x.payout}">${ph ? short(x.payout, 6) : x.payout}</a><span class="r">${fmt(x.points)}</span><span class="r">${((x.points / tp) * 100).toFixed(1)}%</span><span class="r hm">${x.rounds} of ${R.n}</span><span class="r hm">${x.best}</span></div>`).join('') : '<p class="empty">Nobody has mined in the last hour yet.</p>';
  $('#topMeta').textContent = R.miners > 10 ? `top 10 of ${fmt(R.miners)}` : '';
  const seals = ledger && ledger.seals ? [...ledger.seals].slice(0, 20).reverse() : [];
  $('#dsteps').innerHTML = seals.length ? seals.map(s => `<div class="sd"><b>${s.d} → ${s.next}</b>${F.roundClock(s.e)} · ${fmt(s.proofs)} proofs</div>`).join('') : `<p class="empty">No seals yet. Each one fixes the difficulty two rounds later; until the first, it is ${cfg ? cfg.D0 : F.DIFFICULTY}.</p>`;
  $('#dMeta').textContent = seals.length ? `${seals.length} sealed rounds` : '';
  // live: proofs in the last minute, straight from the testnet websocket
  const raw = (cfg && cfg.ws) || F.TESTNET.replace(/^http/, 'ws'), url = raw.startsWith('/') ? location.origin.replace(/^http/, 'ws') + raw : raw;
  const L = new Live(url, { difficulty: () => (cfg ? cfg.D : F.DIFFICULTY) }); L.start();
  setInterval(() => { const el = $('#lastMin'); if (el) el.textContent = L.state === 'live' ? fmt(Math.round(L.rate(60000) * 60)) : '—'; }, 1000);
})();
