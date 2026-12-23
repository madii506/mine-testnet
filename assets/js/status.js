// /status : every dependency probed from this browser every ten seconds. Nothing is stored.
import * as F from './minefmt.js';
import { rpc } from './rpc.js';
import { $, shell, get, fmt } from './page.js';

shell();
const probes = [
  { id: 'rpc', name: 'Testnet RPC', what: 'getSlot over HTTPS: blockhashes and proofs go through here', run: async c => { const s = await rpc(c.rpc, 'getSlot', [{ commitment: 'processed' }]); return `slot ${fmt(s)}`; }, warn: 1500 },
  { id: 'ws', name: 'Testnet websocket', what: 'slotSubscribe: the live slots and proofs', run: c => wsProbe(c), warn: 2500 },
  { id: 'api', name: 'MINE API', what: 'the site’s reader, cfg', run: async () => { const c = await get('cfg'); return `difficulty ${c.D}`; }, warn: 1500 },
  { id: 'board', name: 'Board reader', what: 'this round’s board, built from testnet', run: async () => { const b = await get('board'); return `${fmt(b.counted)} proofs this round`; }, warn: 4000 },
  { id: 'net', name: 'Cluster numbers', what: 'testnet and mainnet: slot, TPS, release', run: async () => { const n = await get('net'); if (n.testnet.error) throw new Error(n.testnet.error); return `testnet ${n.testnet.version || ''} · mainnet ${n.mainnet.error ? 'no answer' : n.mainnet.version}`; }, warn: 3000 },
  { id: 'main', name: 'Mainnet reader', what: 'seals and payouts on mainnet', run: async () => { const l = await get('ledger'); return l.keeper ? `${fmt(l.seals.length)} seals` : 'keeper not set yet'; }, warn: 4000 },
  { id: 'keeper', name: 'Keeper', what: 'every three minutes: its newest seal should be under ten minutes old', run: async () => keeperProbe(), warn: Infinity },
  { id: 'vals', name: 'Validators', what: 'testnet’s vote accounts, summarised', run: async () => { const h = await get('health'); return `${fmt(h.current)} voting · ${fmt(h.delinquent)} late`; }, warn: 6000 },
];
let cfg = null;
async function wsProbe(c) {
  const raw = c.ws || F.TESTNET.replace(/^http/, 'ws'), url = raw.startsWith('/') ? location.origin.replace(/^http/, 'ws') + raw : raw;
  return new Promise((ok, no) => {
    const ws = new WebSocket(url), t = setTimeout(() => { try { ws.close(); } catch {} no(new Error('no slot within 8 s')); }, 8000);
    ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'slotSubscribe' }));
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.method === 'slotNotification') { clearTimeout(t); ws.close(); ok(`slot ${fmt(m.params.result.slot)}`); } };
    ws.onerror = () => { clearTimeout(t); no(new Error('could not connect')); };
  });
}
async function keeperProbe() {
  const l = await get('ledger');
  if (!l.keeper) { const e = new Error('not set yet'); e.idle = true; throw e; }
  if (!l.seals.length) { const e = new Error('no seals yet'); e.idle = true; throw e; }
  const newest = l.seals[0], age = Date.now() / 1000 - F.epochStart(newest.e + 1);
  if (age > 10 * 60) { const e = new Error(`newest seal is ${Math.round(age / 60)} min old`); e.warn = true; throw e; }
  return `round ${F.roundClock(newest.e)} sealed`;
}
const box = $('#probes');
box.innerHTML = probes.map(p => `<div class="probe" id="p-${p.id}"><div class="nm"><b>${p.name}</b><span>${p.what}</span></div><div class="ms">—</div><div class="st"><span class="pill">waiting</span></div><div class="hist2">${'<i></i>'.repeat(30)}</div></div>`).join('');
const hist = Object.fromEntries(probes.map(p => [p.id, []]));
async function round() {
  try { cfg = await get('cfg'); } catch { cfg = cfg || { rpc: F.TESTNET }; }
  const results = await Promise.all(probes.map(async p => {
    const t0 = performance.now();
    try { const d = await p.run(cfg); const ms = performance.now() - t0; return { p, ms, d, s: ms > p.warn ? 'warn' : 'ok' }; }
    catch (e) { return { p, ms: performance.now() - t0, d: e.message, s: e.idle ? 'idle' : e.warn ? 'warn' : 'down' }; }
  }));
  for (const r of results) {
    const el = $(`#p-${r.p.id}`), h = hist[r.p.id]; h.push(r); if (h.length > 30) h.shift();
    $('.ms', el).textContent = r.s === 'idle' ? '—' : `${Math.round(r.ms)} ms`;
    $('.pill', el).className = `pill ${r.s}`; $('.pill', el).textContent = { ok: 'operational', warn: 'slow', down: 'down', idle: 'not started' }[r.s];
    $('.nm span', el).textContent = `${r.p.what} · ${r.d}`;
    const bars = [...el.querySelectorAll('.hist2 i')], mx = Math.max(200, ...h.map(x => x.ms));
    bars.forEach((b, i) => { const x = h[h.length - 30 + i]; b.className = x ? (x.s === 'idle' ? '' : x.s) : ''; b.style.height = x ? `${20 + (Math.min(x.ms, mx) / mx) * 80}%` : '30%'; b.title = x ? `${Math.round(x.ms)} ms · ${x.d}` : ''; });
  }
  const down = results.filter(r => r.s === 'down').length, warn = results.filter(r => r.s === 'warn').length, o = $('#overall');
  o.className = 'overall ' + (down ? 'down' : warn ? 'warn' : 'ok');
  $('i', o).className = 'led ' + (down ? 'off' : 'on');
  $('span', o).textContent = down ? `${down} service${down > 1 ? 's' : ''} down` : warn ? `${warn} slow` : 'All systems operational';
  setTimeout(round, document.hidden ? 30000 : 10000);
}
round();
