// /miner?addr=… : one payout address across the four hours the API keeps, plus its proofs landing right now.
import * as F from './minefmt.js';
import { explorer, explorerAddr } from './rpc.js';
import { Live } from './live.js';
import { $, shell, get, fmt, short, copy, hourLabel, big, params } from './page.js';
import { skel } from './toast.js';

shell();
const addr = (params().addr || '').trim();
$('#find').addEventListener('submit', e => { e.preventDefault(); const v = $('#q').value.trim(); if (F.isAddress(v)) location.href = `/miner?addr=${v}`; else $('#msg').textContent = 'That is not a Solana address.'; });
if (!addr) $('#msg').textContent = 'Paste a payout address to see its last four hours on the board.';
else if (!F.isAddress(addr)) $('#msg').textContent = 'That is not a Solana address.';
else run();

async function run() {
  $('#out').classList.remove('hide');
  $('#title').innerHTML = `${short(addr, 6)},<br><em>hour by hour.</em>`;
  $('#kpis').innerHTML = ['Points, 4 hours', 'Proofs, 4 hours', 'Best hash', 'Hours mined', 'Rank this hour', 'Difficulty now'].map(k => `<div><span>${k}</span><b><i class="sk" style="width:58%;height:20px;margin-top:2px"></i></b></div>`).join('');
  $('#hours').innerHTML = skel(4, [0.3, 0.12, 0.12, 0.12, 0.12, 0.1, 0.22]);
  $('#bars').innerHTML = '<div class="bar zero"><i style="height:30%"></i><span>—</span></div>'.repeat(4);
  const now = F.epochOf(Date.now() / 1000), hours = [];
  let cfg = null, ledger = null;
  try { cfg = await get('cfg'); } catch {}
  try { ledger = await get('ledger'); } catch {}
  for (let e = now; e >= now - 3; e--) {
    try { const b = await get('board', `&e=${e}&full=1`); const i = b.rows.findIndex(r => r.payout === addr); hours.push({ e, b, i, r: i >= 0 ? b.rows[i] : null }); }
    catch (err) { hours.push({ e, err: err.message }); }
  }
  $('#msg').textContent = '';
  $('#out').classList.remove('hide');
  $('#title').innerHTML = `${short(addr, 6)},<br><em>hour by hour.</em>`;
  document.title = `MINE — miner ${short(addr, 4)}`;
  const mine = hours.filter(h => h.r), pts = mine.reduce((a, h) => a + h.r.points, 0), prs = mine.reduce((a, h) => a + h.r.proofs, 0), best = mine.reduce((a, h) => Math.max(a, h.r.best), 0);
  const cur = hours[0], rank = cur && cur.r ? `#${cur.i + 1} of ${fmt(cur.b.miners)}` : '—';
  $('#kpis').innerHTML = [['Points, 4 hours', fmt(pts)], ['Proofs, 4 hours', fmt(prs)], ['Best hash', best ? `${best} bits` : '—'], ['Hours mined', `${mine.length} of 4`], ['Rank this hour', rank], ['Difficulty now', cfg ? cfg.D : '—']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  const mx = Math.max(1, ...hours.map(h => (h.r ? h.r.points : 0)));
  $('#bars').innerHTML = [...hours].reverse().map(h => `<div class="bar${h.r ? '' : ' zero'}"><i data-v="${h.r ? fmt(h.r.points) : '0'}"></i><span>${hourLabel(h.e).slice(0, 5)}</span></div>`).join('');
  requestAnimationFrame(() => [...hours].reverse().forEach((h, k) => { $(`#bars .bar:nth-child(${k + 1}) i`).style.height = `${h.r ? 8 + (h.r.points / mx) * 88 : 3}%`; }));
  $('#chartMeta').textContent = 'the current hour is still open';
  const sealOf = e => (ledger && ledger.seals ? ledger.seals.find(s => s.e === e) : null);
  const dec = cfg && cfg.decimals !== null && cfg.decimals !== undefined ? cfg.decimals : null;
  const ph = innerWidth < 640;
  $('#hours').classList.add('mh');
  $('#hours').innerHTML = '<div class="tr2 th"><span>Hour</span><span class="r hm">Rank</span><span class="r">Points</span><span class="r hm">Share</span><span class="r">Proofs</span><span class="r hm">Best</span><span class="r">Planned payout</span></div>' + hours.map(h => {
    if (h.err) return `<div class="tr2 err"><span>${ph ? hourLabel(h.e).slice(0, 5) : hourLabel(h.e)}</span><span>${h.err}</span></div>`;
    const s = sealOf(h.e); let plan = h.e === now ? 'hour open' : s ? 'under the minimum' : 'not sealed';
    if (h.r && s) { const p = F.plan(h.b.rows, BigInt(s.pot), dec !== null ? 10n ** BigInt(dec) : 1n).pays.find(x => x.payout === addr); if (p) plan = dec !== null ? `${(Number(p.amount) / 10 ** dec).toLocaleString('en-US', { maximumFractionDigits: 4 })} $MINE` : `${big(Number(p.amount))} raw`; }
    return `<div class="tr2"><span>${ph ? hourLabel(h.e).slice(0, 5) : hourLabel(h.e)}${h.e === now ? ' <i class="opn">open</i>' : ''}</span><span class="r hm">${h.r ? '#' + (h.i + 1) : '—'}</span><span class="r">${h.r ? fmt(h.r.points) : '—'}</span><span class="r hm">${h.r && h.b.points ? ((h.r.points / h.b.points) * 100).toFixed(2) + '%' : '—'}</span><span class="r">${h.r ? fmt(h.r.proofs) : '—'}</span><span class="r hm">${h.r ? h.r.best : '—'}</span><span class="r">${h.r ? plan : '—'}</span></div>`;
  }).join('');
  $('#exLink').href = explorerAddr(addr, 'mainnet');
  $('#copyLink').addEventListener('click', e => copy(location.href, e.currentTarget));
  // proofs from this address, as they land
  const raw = (cfg && cfg.ws) || F.TESTNET.replace(/^http/, 'ws'), url = raw.startsWith('/') ? location.origin.replace(/^http/, 'ws') + raw : raw;
  const L = new Live(url, { difficulty: () => (cfg ? cfg.D : F.DIFFICULTY) });
  let n = 0;
  L.addEventListener('state', () => { if (!n) $('#liveMeta').textContent = L.state === 'live' ? 'listening to testnet: nothing from this address yet' : L.state === 'offline' ? 'testnet stream offline, retrying' : 'connecting…'; });
  L.addEventListener('proof', e => {
    const p = e.detail; if (!p.ok || p.payout !== addr) return;
    n++; $('#liveMeta').textContent = `${n} since this page opened`;
    const row = document.createElement('div'); row.className = 'mr';
    row.innerHTML = `<span>${new Date().toLocaleTimeString('en-GB', { hour12: false })}</span><span class="z">z=${p.z}</span><span>+${p.points}</span><a href="/proof?sig=${p.sig}">${short(p.sig, 8)}</a>`;
    $('#liveList').prepend(row); while ($('#liveList').childElementCount > 10) $('#liveList').lastChild.remove();
  });
  L.start();
}
