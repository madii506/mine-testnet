// A small Solana RPC double for local work (the sandbox cannot reach Solana). Signatures are really verified
// with tweetnacl, blockhashes really expire after 150 blocks, and fees and rent are really charged.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as F from '../assets/js/minefmt.js';
const require = createRequire(import.meta.url);
const nacl = require('./nacl.cjs');

export function cluster(name, { slot0 = 361_000_000, heightLag = 14_000_000, airdrop = false, version = '3.1.4' } = {}) {
  const T0 = Date.now(), SLOT_MS = 400;
  const balances = new Map(), txs = new Map(), byAddr = new Map(), hashes = new Map(), listeners = new Set();
  const slot = () => slot0 + Math.floor((Date.now() - T0) / SLOT_MS);
  const height = () => slot() - heightLag;
  const hashAt = h => { if (!hashes.has(h)) hashes.set(h, F.b58encode(crypto.createHash('sha256').update(name + ':' + h).digest())); return hashes.get(h); };
  const valid = bh => { const h = height(); for (let k = h; k >= h - 150; k--) if (hashAt(k) === bh) return true; return false; };
  const balL = new Set(), tell = a => balL.forEach(f => f(a, balances.get(a) || 0));
  const fund = (addr, lamports) => { balances.set(addr, (balances.get(addr) || 0) + lamports); tell(addr); };
  function record(sig, keys, entry) {
    txs.set(sig, entry);
    for (const k of new Set(keys)) { if (!byAddr.has(k)) byAddr.set(k, []); byAddr.get(k).unshift(sig); }
  }
  const memoField = texts => texts.length ? texts.map(t => `[${Buffer.byteLength(t)}] ${t}`).join('; ') : null;
  function submit(raw) {
    const tx = F.readTx(raw), n = raw[0], msg = raw.subarray(1 + 64 * n);
    for (let i = 0; i < n; i++) if (!nacl.sign.detached.verify(msg, raw.subarray(1 + 64 * i, 65 + 64 * i), F.b58decode(tx.keys[i]))) throw rpcErr(-32003, 'Transaction signature verification failure');
    if (raw.length > F.TX_LIMIT) throw rpcErr(-32602, 'transaction too large');
    if (!valid(F.b58encode(tx.blockhash))) throw rpcErr(-32002, 'Transaction simulation failed: Blockhash not found');
    const payer = tx.signer, fee = 5000 * n, bal = balances.get(payer);
    if (bal === undefined) throw rpcErr(-32002, 'Transaction simulation failed: Attempt to debit an account but found no record of a prior credit.');
    if (bal < fee) throw rpcErr(-32002, 'Transaction simulation failed: insufficient funds for fee');
    if (bal - fee !== 0 && bal - fee < F.RENT_SYSTEM) throw rpcErr(-32002, 'Transaction simulation failed: Transaction results in an account (0) with insufficient funds for rent');
    if (txs.has(tx.signature)) throw rpcErr(-32002, 'Transaction simulation failed: This transaction has already been processed');
    balances.set(payer, bal - fee); setTimeout(() => tell(payer), 420);
    const texts = tx.ixs.filter(ix => ix.program === F.MEMO).map(ix => Buffer.from(ix.data).toString());
    const entry = { slot: slot() + 1, blockTime: Math.floor(Date.now() / 1000), raw: Buffer.from(raw), memo: memoField(texts), fee };
    record(tx.signature, tx.keys, entry);
    const logs = [];
    for (const ix of tx.ixs) {
      logs.push(`Program ${ix.program} invoke [1]`);
      if (ix.program === F.MEMO) { const t = Buffer.from(ix.data).toString(); logs.push(`Program log: Memo (len ${Buffer.byteLength(t)}): ${JSON.stringify(t)}`, `Program ${ix.program} consumed 7319 of 200000 compute units`); }
      logs.push(`Program ${ix.program} success`);
    }
    setTimeout(() => listeners.forEach(f => f({ signature: tx.signature, keys: tx.keys, slot: entry.slot, logs })), 450);
    return tx.signature;
  }
  const rpcErr = (code, message) => Object.assign(new Error(message), { code });
  const methods = {
    getSlot: () => slot(),
    getBlockHeight: () => height(),
    getLatestBlockhash: () => ({ context: { slot: slot() }, value: { blockhash: hashAt(height()), lastValidBlockHeight: height() + 150 } }),
    isBlockhashValid: ([bh]) => ({ context: { slot: slot() }, value: valid(bh) }),
    getBalance: ([a]) => ({ context: { slot: slot() }, value: balances.get(a) || 0 }),
    requestAirdrop: ([a, l]) => {
      if (!airdrop) throw rpcErr(-32600, 'airdrop request failed. This can happen when the rate limit is reached.');
      fund(a, l); const sig = F.b58encode(crypto.randomBytes(64));
      txs.set(sig, { slot: slot() + 1, blockTime: Math.floor(Date.now() / 1000), raw: null, memo: null, fee: 0 }); return sig;
    },
    sendTransaction: ([b64]) => submit(new Uint8Array(Buffer.from(b64, 'base64'))),
    getSignatureStatuses: ([sigs]) => ({ context: { slot: slot() }, value: sigs.map(s => { const t = txs.get(s); if (!t) return null; const conf = slot() - t.slot; return conf < 0 ? null : { slot: t.slot, confirmations: conf > 31 ? null : conf, err: null, confirmationStatus: conf > 31 ? 'finalized' : 'confirmed' }; }) }),
    getSignaturesForAddress: ([a, o = {}]) => {
      let list = (byAddr.get(a) || []).filter(s => txs.get(s).slot <= slot());
      if (o.before) { const i = list.indexOf(o.before); list = i < 0 ? [] : list.slice(i + 1); }
      if (o.until) { const i = list.indexOf(o.until); if (i >= 0) list = list.slice(0, i); }
      return list.slice(0, o.limit || 1000).map(s => { const t = txs.get(s); return { signature: s, slot: t.slot, err: null, memo: t.memo, blockTime: t.blockTime, confirmationStatus: 'confirmed' }; });
    },
    getTransaction: ([s]) => { const t = txs.get(s); if (!t || !t.raw || t.slot > slot()) return null; return { slot: t.slot, blockTime: t.blockTime, transaction: [t.raw.toString('base64'), 'base64'], meta: { err: null, fee: t.fee }, version: 'legacy' }; },
    getEpochInfo: () => { const s = slot(); return { absoluteSlot: s, blockHeight: height(), epoch: Math.floor(s / 432000), slotIndex: s % 432000, slotsInEpoch: 432000, transactionCount: 400_000_000_000 + (s - slot0) * 2100 }; },
    getRecentPerformanceSamples: ([n = 30]) => Array.from({ length: n }, (_, i) => ({ slot: slot() - i * 150, numSlots: 148 + (i % 4), numTransactions: 150 * (name === 'mainnet' ? 4100 : 2600) + i * 900, numNonVoteTransactions: 150 * (name === 'mainnet' ? 1300 : 140) + i * 300, samplePeriodSecs: 60 })),
    getVersion: () => ({ 'solana-core': version, 'feature-set': name === 'mainnet' ? 3294202862 : 1081765049 }),
    getHealth: () => 'ok',
    getTokenAccountsByOwner: () => ({ context: { slot: slot() }, value: [] }),
    getVoteAccounts: () => { const mk = (i, d) => ({ votePubkey: F.b58encode(crypto.createHash('sha256').update('v' + i).digest()), nodePubkey: F.b58encode(crypto.createHash('sha256').update('n' + i).digest()), activatedStake: (1 + (i * 7919) % 97) * 1e13, delinquent: d }); return { current: Array.from({ length: 42 }, (_, i) => mk(i, false)), delinquent: Array.from({ length: 3 }, (_, i) => mk(100 + i, true)) }; },
    getSlotLeaders: ([start, limit]) => Array.from({ length: limit }, (_, i) => F.b58encode(crypto.createHash('sha256').update('n' + (Math.floor((start + i) / 4) % 42)).digest())),
  };
  async function handle(body) {
    const one = async q => {
      try {
        if (!methods[q.method]) throw rpcErr(-32601, 'Method not found');
        return { jsonrpc: '2.0', id: q.id, result: await methods[q.method](q.params || []) };
      } catch (e) { return { jsonrpc: '2.0', id: q.id, error: { code: e.code || -32603, message: e.message } }; }
    };
    return Array.isArray(body) ? Promise.all(body.map(one)) : one(body);
  }
  return { handle, fund, submit, slot, height, hashAt, balances, txs, record, memoField, onTx: f => listeners.add(f), onBalance: f => balL.add(f) };
}
