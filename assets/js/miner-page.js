// /miner?addr=… : one payout address over the last hour, round by round (twenty three-minute rounds), with what each
// sealed round paid it, plus its proofs landing right now.
import * as F from './minefmt.js';
import { explorerAddr } from './rpc.js';
import { Live } from './live.js';
import { $, shell, get, fmt, short, copy, big, params } from './page.js';
import { skel } from './toast.js';

shell();
const addr = (params().addr || '').trim();
$('#find').addEventListener('submit', e => { e.preventDefault(); const v = $('#q').value.trim(); if (F.isAddress(v)) location.href = `/miner?addr=${v}`; else $('#msg').textContent = 'That is not a Solana address.'; });
if (!addr) $('#msg').textContent = 'Paste a payout address to see its last hour on the board, round by round.';
else if (!F.isAddress(addr)) $('#msg').textContent = 'That is not a Solana address.';
else run();

async function run() {
  $('#out').classList.remove('hide');
  $('#title').innerHTML = `${short(addr, 6)},<br><em>round by round.</em>`;
  $('#kpis').innerHTML = ['Points, last hour', 'Proofs, last hour', 'Best hash', 'Rounds mined', 'Rank this round', 'Paid, last hour'].map(k => `<div><span>${k}</span><b><i class="sk" style="width:58%;height:20px;margin-top:2px"></i></b></div>`).join('');
  $('#hours').innerHTML = skel(4, [0.3, 0.12, 0.12, 0.12, 0.12, 0.1, 0.22]);
  $('#bars').innerHTML = '<div class="bar zero"><i style="height:30%"></i><span>—</span></div>'.repeat(5);
  let cfg = null, R = null;
  try { cfg = await get('cfg'); } catch {}
  try { R = await get('rounds', `&n=${F.HISTORY}&addr=${addr}`); } catch (err) { $('#out').classList.add('hide'); $('#msg').textContent = 'The rounds could not be read: ' + err.message; return; }
  $('#msg').textContent = '';
  document.title = `MINE — miner ${short(addr, 4)}`;
  const dec = R.decimals !== null && R.decimals !== undefined ? R.decimals : cfg && cfg.decimals !== null && cfg.decimals !== undefined ? cfg.decimals : null;
  const tok = raw => (dec !== null ? `${(Number(raw) / 10 ** dec).toLocaleString('en-US', { maximumFractionDigits: 4 })} $MINE` : `${big(Number(raw))} raw`);
  const mine = R.rounds.filter(r => r.you), pts = mine.reduce((a, r) => a + r.you.points, 0), prs = mine.reduce((a, r) => a + r.you.proofs, 0), best = mine.reduce((a, r) => Math.max(a, r.you.best), 0);
  const paid = mine.reduce((a, r) => a + BigInt(r.you.amount || '0'), 0n), cur = R.rounds[0];
  $('#kpis').innerHTML = [['Points, last hour', fmt(pts)], ['Proofs, last hour', fmt(prs)], ['Best hash', best ? `${best} bits` : '—'], ['Rounds mined', `${mine.length} of ${R.n}`], ['Rank this round', cur && cur.you ? `#${cur.you.rank} of ${fmt(cur.miners)}` : '—'], ['Paid, last hour', paid > 0n ? (dec !== null ? `${big(Number(paid) / 10 ** dec)} $MINE` : `${big(Number(paid))} raw`) : '—']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  // twenty bars, oldest on the left, the open round on the right
  const seq = [...R.rounds].reverse(), mx = Math.max(1, ...seq.map(r => (r.you ? r.you.points : 0)));
  $('#bars').classList.add('many');
  $('#bars').innerHTML = seq.map((r, k) => `<div class="bar${r.you ? '' : ' zero'}"><i data-v="${r.you ? fmt(r.you.points) : ''}"></i><span>${k % 5 === 0 || k === seq.length - 1 ? F.roundClock(r.e) : ''}</span></div>`).join('');
  requestAnimationFrame(() => seq.forEach((r, k) => { $(`#bars .bar:nth-child(${k + 1}) i`).style.height = `${r.you ? 8 + (r.you.points / mx) * 88 : 3}%`; }));
  $('#chartMeta').textContent = 'the newest round is still open';
  const ph = innerWidth < 640;
  $('#hours').classList.add('mh');
  const shown = R.rounds.filter(r => r.you || r.open);
  $('#hours').innerHTML = '<div class="tr2 th"><span>Round</span><span class="r hm">Rank</span><span class="r">Points</span><span class="r hm">Share</span><span class="r">Proofs</span><span class="r hm">Best</span><span class="r">Paid</span></div>' + shown.map(r => {
    const y = r.you, got = r.open ? 'round open' : !r.seal ? 'not sealed yet' : y && y.amount !== undefined ? (y.amount === '0' ? 'under the minimum' : tok(y.amount)) : y ? 'no pot' : '—';
    return `<div class="tr2"><span>${ph ? F.roundClock(r.e) : F.roundLabel(r.e)}${r.open ? ' <i class="opn">open</i>' : ''}</span><span class="r hm">${y ? '#' + y.rank : '—'}</span><span class="r">${y ? fmt(y.points) : '—'}</span><span class="r hm">${y && r.points ? ((y.points / r.points) * 100).toFixed(2) + '%' : '—'}</span><span class="r">${y ? fmt(y.proofs) : '—'}</span><span class="r hm">${y ? y.best : '—'}</span><span class="r">${y ? got : '—'}</span></div>`;
  }).join('') + (mine.length ? '' : `<p class="empty">No proofs from this address in the last ${R.n} rounds.</p>`);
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
