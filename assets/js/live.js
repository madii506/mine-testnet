// A live line to testnet: slotSubscribe for every slot as it is produced, logsSubscribe on the MINE tag for every
// proof as it lands. Proofs are read from the Memo program's log line and checked here, in the browser.
//   const L = new Live(url, { difficulty: () => D });  L.addEventListener('slot' | 'proof' | 'state', …);  L.start()
import * as F from './minefmt.js';

const MEMO_LOG = /^Program log: Memo \(len \d+\): (".*")$/;
export function proofFromLogs(logs) {
  for (const line of logs || []) {
    const m = MEMO_LOG.exec(line);
    if (!m) continue;
    try { const text = JSON.parse(m[1]); if (text.startsWith('mine:')) return text; } catch {}
  }
  return null;
}

export class Live extends EventTarget {
  constructor(url, { difficulty }) {
    super();
    this.url = url; this.D = difficulty; this.ws = null; this.subs = {}; this.state = 'idle'; this.tries = 0; this.timer = null;
    this.slots = []; this.proofs = []; this.seen = new Set(); this.hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.hiddenAt = Date.now(); this.idle = setTimeout(() => this.close('paused'), 60_000); }
      else { clearTimeout(this.idle); if (this.state === 'paused' || this.state === 'closed') this.start(); }
    });
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  set(state) { this.state = state; this.emit('state', state); }
  start() {
    if (this.ws && this.ws.readyState <= 1) return;
    let ws;
    try { ws = new WebSocket(this.url); } catch (e) { this.set('offline'); return this.retry(); }
    this.ws = ws; this.set('connecting');
    ws.onopen = () => {
      this.tries = 0; this.set('live');
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'slotSubscribe' }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'logsSubscribe', params: [{ mentions: [F.TAG] }, { commitment: 'confirmed' }] }));
      if (this.watched) this.subscribeAccount();
    };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.id === 1 || m.id === 2 || m.id === 3) { if (m.error) this.emit('warn', m.error.message); else this.subs[m.id] = m.result; return; }
      if (m.method === 'accountNotification') { const v = m.params.result.value; this.emit('account', { address: this.watched, lamports: v ? v.lamports : 0 }); return; }
      if (m.method === 'slotNotification') {
        const v = m.params.result, s = { slot: v.slot, parent: v.parent, root: v.root, t: performance.now() };
        this.slots.push(s); if (this.slots.length > 400) this.slots.shift();
        this.emit('slot', s);
      } else if (m.method === 'logsNotification') {
        const { context, value } = m.params.result;
        if (this.seen.has(value.signature)) return; this.seen.add(value.signature);
        const text = proofFromLogs(value.logs);
        const c = !value.err && text ? F.checkMemo(text, this.D()) : null;
        const p = { sig: value.signature, slot: context.slot, err: value.err, ok: !!c, ...(c || {}), t: Date.now() };
        this.proofs.push(p); if (this.proofs.length > 600) this.proofs.shift();
        this.emit('proof', p);
      }
    };
    ws.onclose = () => { if (this.state !== 'paused') { this.set('offline'); this.retry(); } };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  // watch one account (the miner's testnet key): its balance arrives the moment it changes
  watch(address) { if (this.watched === address) return; this.watched = address; this.subscribeAccount(); }
  subscribeAccount() { if (this.ws && this.ws.readyState === 1 && this.watched) this.ws.send(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'accountSubscribe', params: [this.watched, { encoding: 'base64', commitment: 'confirmed' }] })); }
  retry() { clearTimeout(this.timer); const wait = Math.min(30_000, 1500 * 2 ** this.tries++); this.timer = setTimeout(() => this.start(), wait); }
  close(state = 'closed') { this.set(state); try { this.ws && this.ws.close(); } catch {} this.ws = null; }
  // valid proofs per second over the last window
  rate(ms = 60_000) { const now = Date.now(); return this.proofs.filter(p => p.ok && now - p.t < ms).length / (ms / 1000); }
  slotRate() { const s = this.slots; if (s.length < 3) return 0; return (s.length - 1) / ((s[s.length - 1].t - s[0].t) / 1000); }
}
