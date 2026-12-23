// The MINE format, shared by the page, the API and the keeper.
//
//   A proof is one Solana TESTNET transaction with two instructions:
//     1. System transfer of 0 lamports from the miner to the MINE tag, so any RPC can list every proof;
//     2. Memo "mine:1 <payout> <nonce> <zeros> <challenge>".
//   The challenge is the transaction's own recent blockhash, repeated in the memo so the proof can be checked from the
//   memo alone (getSignaturesForAddress returns memos); fetching the transaction confirms the two match. The hash is
//     SHA-256( blockhash 32 ‖ payout 32 ‖ nonce 8 )
//   and the proof counts when its leading zero bits reach the difficulty D.
//   Points = 2^min(zeros − D, 8). Rounds are three minutes: round e covers unix time [180·e, 180·(e+1)).
//   Payouts on MAINNET carry a memo and touch the payout tag.
import { sha256, zeros, hex, unhex } from './sha.js';

export const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
export const SYSTEM = '11111111111111111111111111111111';
export const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const VERSION = 1, DIFFICULTY = 28, POINT_CAP = 8, EPOCH = 180, BASE_FEE = 5000, TX_LIMIT = 1232;   // EPOCH: one round, in seconds
export const D_MIN = 26, D_MAX = 40, TARGET = 1500, STEP = 3;    // difficulty retargets every round toward TARGET proofs
export const BATCH = 6, MAX_RECIPIENTS = 240;                    // payout transfers per transaction, recipients per round
export const HISTORY = 20;                                       // rounds the API serves boards for: the last hour
export const RENT_SYSTEM = 890880, RENT_TOKEN = 2039280;       // rent-exempt minimums: empty system account, token account
export const TESTNET = 'https://api.testnet.solana.com';

// ---- base58 (Bitcoin alphabet)
const ALPH = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const MAP = new Int8Array(128).fill(-1); for (let i = 0; i < ALPH.length; i++) MAP[ALPH.charCodeAt(i)] = i;
export function b58encode(src) {
  if (!src.length) return '';
  let z = 0; while (z < src.length && src[z] === 0) z++;
  const size = (((src.length - z) * 138) / 100 + 1) >>> 0, b58 = new Uint8Array(size);
  let length = 0;
  for (let i = z; i < src.length; i++) {
    let carry = src[i], k = 0;
    for (let it = size - 1; (carry !== 0 || k < length) && it >= 0; it--, k++) { carry += 256 * b58[it]; b58[it] = carry % 58; carry = (carry / 58) | 0; }
    length = k;
  }
  let it = size - length; while (it !== size && b58[it] === 0) it++;
  let s = '1'.repeat(z); for (; it < size; it++) s += ALPH[b58[it]];
  return s;
}
export function b58decode(str) {
  if (!str.length) return new Uint8Array(0);
  let z = 0; while (z < str.length && str[z] === '1') z++;
  const size = (((str.length - z) * 733) / 1000 + 1) >>> 0, b256 = new Uint8Array(size);
  let length = 0;
  for (let i = z; i < str.length; i++) {
    const c = str.charCodeAt(i), v = c < 128 ? MAP[c] : -1;
    if (v < 0) throw new Error('Not base58: ' + str[i]);
    let carry = v, k = 0;
    for (let it = size - 1; (carry !== 0 || k < length) && it >= 0; it--, k++) { carry += 58 * b256[it]; b256[it] = carry % 256; carry = (carry / 256) | 0; }
    length = k;
  }
  let it = size - length; while (it !== size && b256[it] === 0) it++;
  const out = new Uint8Array(z + (size - it)); out.set(b256.subarray(it), z);
  return out;
}
export function isAddress(s) { try { return typeof s === 'string' && s.length >= 32 && s.length <= 44 && b58decode(s).length === 32; } catch { return false; } }
const utf8 = s => new TextEncoder().encode(s);
const cat = (...parts) => { const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };

// Solana's createWithSeed: sha256(base ‖ seed ‖ owner). Nobody holds a key for these addresses.
export function addressWithSeed(base, seed, owner) {
  if (utf8(seed).length > 32) throw new Error('A seed is at most 32 bytes.');
  return b58encode(sha256(cat(b58decode(base), utf8(seed), b58decode(owner))));
}
export const TAG = addressWithSeed(SYSTEM, 'mine:proofs', MEMO);        // every testnet proof touches this
export const PAYOUT_TAG = addressWithSeed(SYSTEM, 'mine:payouts', MEMO); // every mainnet payout touches this

// ---- proofs
export function nonceBytes(lo, hi) { const b = new Uint8Array(8); const v = new DataView(b.buffer); v.setUint32(0, lo >>> 0, true); v.setUint32(4, hi >>> 0, true); return b; }
export function proofHash(challenge, payout, nonce) { return sha256(cat(challenge, payout, nonce)); }
export const points = (z, D = DIFFICULTY) => (z < D ? 0 : 2 ** Math.min(z - D, POINT_CAP));
export const memoText = (payout, nonce, z, challenge) => `mine:${VERSION} ${payout} ${hex(nonce)} ${z} ${challenge}`;
const B58 = '[1-9A-HJ-NP-Za-km-z]';
const MEMO_RE = new RegExp(`^mine:(\\d+) (${B58}{32,44}) ([0-9a-f]{16}) (\\d{1,3}) (${B58}{32,44})$`);
export function parseMemo(text) {
  const m = MEMO_RE.exec(text);
  if (!m || Number(m[1]) !== VERSION || !isAddress(m[2]) || !isAddress(m[5])) return null;
  return { version: Number(m[1]), payout: m[2], nonce: unhex(m[3]), z: Number(m[4]), challenge: m[5] };
}
// RPC memo field: "[len] text; [len] text" -> the texts
export function memoTexts(field) {
  if (!field) return [];
  const out = []; let p = 0;
  while (p < field.length) {
    const m = /^\[(\d+)\] /.exec(field.slice(p));
    if (!m) { out.push(field.slice(p)); break; }
    const len = Number(m[1]), start = p + m[0].length;
    out.push(field.slice(start, start + len)); p = start + len;
    if (field.startsWith('; ', p)) p += 2;
  }
  return out;
}
// The light check, from a memo alone: the hash and its zero bits. Returns null or { payout, z, points, hash, challenge }.
export function checkMemo(text, D = DIFFICULTY) {
  const m = parseMemo(text); if (!m) return null;
  const h = proofHash(b58decode(m.challenge), b58decode(m.payout), m.nonce), z = zeros(h);
  if (z !== m.z || z < D) return null;
  return { payout: m.payout, z, points: points(z, D), hash: hex(h), challenge: m.challenge, nonce: hex(m.nonce) };
}

// ---- rounds (three minutes each, aligned to the UTC clock: :00, :03, :06 …)
export const epochOf = unix => Math.floor(unix / EPOCH);
export const epochStart = e => e * EPOCH;
const hm = t => new Date(t * 1000).toISOString().slice(11, 16);
export const roundClock = e => hm(epochStart(e));                                   // "18:03"
export const roundLabel = e => `${hm(epochStart(e))}–${hm(epochStart(e + 1))} UTC`;  // "18:03–18:06 UTC"
export function epochLabel(e) { return new Date(epochStart(e) * 1000).toISOString().slice(0, 10) + ' ' + roundLabel(e); }
// The keeper's lock for a round: an empty system account at createWithSeed(keeper, lockSeed(e), System).
// Creating it is part of the seal transaction, and Solana refuses to create an account twice,
// so two keeper runs can never both seal (and pay) the same round.
export const lockSeed = e => `mine:r${e}`;
export const resumeSeed = (e, tick) => `mine:q${e}.${tick}`;

// ---- transactions (legacy message, one signer)
function cu16(n) { const o = []; do { let b = n & 0x7f; n >>= 7; if (n) b |= 0x80; o.push(b); } while (n); return Uint8Array.from(o); }
function rcu16(b, p) { let v = 0, s = 0, x; do { x = b[p++]; v |= (x & 0x7f) << s; s += 7; } while (x & 0x80); return [v, p]; }

// The message of a proof transaction. Keys: miner (signer, writable), tag (writable), System, Memo.
export function proofMessage(miner, blockhash, memo, tag = TAG) {
  const keys = [b58decode(miner), b58decode(tag), b58decode(SYSTEM), b58decode(MEMO)];
  const transfer = cat(Uint8Array.of(2, 0, 0, 0), new Uint8Array(8));                   // System Transfer, 0 lamports
  const text = utf8(memo);
  return cat(
    Uint8Array.of(1, 0, 2), cu16(keys.length), ...keys, typeof blockhash === 'string' ? b58decode(blockhash) : blockhash,
    cu16(2),
    Uint8Array.of(2), cu16(2), Uint8Array.of(0, 1), cu16(transfer.length), transfer,
    Uint8Array.of(3), cu16(0), cu16(text.length), text,
  );
}
// sign: (message) => 64-byte ed25519 signature (tweetnacl in the browser, web3.js in the keeper)
export function proofTx(miner, blockhash, memo, sign, tag = TAG) {
  const msg = proofMessage(miner, blockhash, memo, tag);
  return cat(cu16(1), sign(msg), msg);
}

// Reads a legacy or v0 transaction: signatures, keys, blockhash, instructions (programs and accounts resolved).
export function readTx(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let [n, p] = rcu16(b, 0);
  const sigs = [];
  for (let i = 0; i < n; i++, p += 64) sigs.push(b.subarray(p, p + 64));
  const versioned = (b[p] & 0x80) !== 0; if (versioned) p++;
  const header = [b[p], b[p + 1], b[p + 2]]; p += 3;
  [n, p] = rcu16(b, p);
  const keys = [];
  for (let i = 0; i < n; i++, p += 32) keys.push(b58encode(b.subarray(p, p + 32)));
  const blockhash = b.subarray(p, p + 32); p += 32;
  [n, p] = rcu16(b, p);
  const ixs = [];
  for (let i = 0; i < n; i++) {
    const prog = b[p++]; let c;
    [c, p] = rcu16(b, p); const acc = [];
    for (let k = 0; k < c; k++) acc.push(keys[b[p++]] || null);
    [c, p] = rcu16(b, p);
    ixs.push({ program: keys[prog] || null, accounts: acc, data: b.subarray(p, p + c) }); p += c;
  }
  return { signature: sigs[0] ? b58encode(sigs[0]) : null, signer: keys[0] || null, header, keys, blockhash, ixs, versioned, size: b.length };
}

// Checks one proof transaction. Returns { ok, reason, payout, z, points, hash, nonce, miner }.
export function verifyProof(tx, D = DIFFICULTY) {
  const memo = tx.ixs.find(ix => ix.program === MEMO);
  if (!memo) return { ok: false, reason: 'no memo' };
  const tagged = tx.ixs.some(ix => ix.program === SYSTEM && ix.accounts[1] === TAG && ix.data.length === 12 && ix.data[0] === 2);
  if (!tagged) return { ok: false, reason: 'not tagged' };
  let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(memo.data); } catch { return { ok: false, reason: 'memo is not text' }; }
  const m = parseMemo(text);
  if (!m) return { ok: false, reason: 'memo is not a MINE proof' };
  if (m.challenge !== b58encode(tx.blockhash)) return { ok: false, reason: 'the memo names a different blockhash than the transaction used' };
  const h = proofHash(tx.blockhash, b58decode(m.payout), m.nonce), z = zeros(h);
  if (z !== m.z) return { ok: false, reason: `claims ${m.z} zero bits, hash has ${z}` };
  if (z < D) return { ok: false, reason: `${z} zero bits, under the difficulty of ${D}` };
  return { ok: true, payout: m.payout, z, points: points(z, D), hash: hex(h), nonce: hex(m.nonce), miner: tx.signer, challenge: m.challenge };
}

// ---- the board of an epoch: one line per payout address, sorted by points, then address.
export function tally(proofs) {
  const by = new Map(), seen = new Set();
  for (const p of proofs) {
    if (seen.has(p.hash)) continue; seen.add(p.hash);
    const r = by.get(p.payout) || { payout: p.payout, points: 0, proofs: 0, best: 0 };
    r.points += p.points; r.proofs += 1; r.best = Math.max(r.best, p.z); by.set(p.payout, r);
  }
  return [...by.values()].sort((a, b) => b.points - a.points || (a.payout < b.payout ? -1 : 1));
}
export const boardText = (e, rows) => [`mine:board e=${e} len=${EPOCH}`, ...rows.map(r => `${r.payout} ${r.points} ${r.proofs}`)].join('\n');
export const boardHash = (e, rows) => hex(sha256(utf8(boardText(e, rows))));

// ---- difficulty: each round's seal fixes the next round's difficulty, like a retarget
export function retarget(D, proofs, target = TARGET) {
  const step = proofs > 0 ? Math.round(Math.log2(proofs / target)) : -STEP;
  return Math.max(D_MIN, Math.min(D_MAX, D + Math.max(-STEP, Math.min(STEP, step))));
}
// The difficulty of round e: the "next" of the newest seal for round e−2 or earlier that was already on chain when
// round e began (seals carry their block time t), else the launch difficulty. Round e−1 is still being sealed when
// round e starts, and e−2's seal was written a whole round earlier, so miners, the API and the keeper agree on D
// from the first second of the round, and a seal written late (after downtime) never changes a round already begun.
export function difficultyFor(e, seals, D0 = DIFFICULTY) {
  let best = null;
  for (const s of seals) if (s.e <= e - 2 && (s.t === undefined || s.t === null || s.t < epochStart(e)) && (!best || s.e > best.e)) best = s;
  return best ? best.next : D0;
}

// ---- the payout plan of an epoch: deterministic from the board and the pot, so anyone can recompute it.
// Top MAX_RECIPIENTS rows by points; shares under minPay are dropped and the pot is re-split among the rest.
export function plan(rows, pot, minPay = 1n) {
  pot = BigInt(pot); minPay = BigInt(minPay);
  let take = rows.slice(0, MAX_RECIPIENTS).filter(r => r.points > 0);
  for (;;) {
    const total = take.reduce((a, r) => a + BigInt(r.points), 0n);
    if (!total || !pot) return { total: 0n, pays: [] };
    const pays = take.map(r => ({ payout: r.payout, points: r.points, amount: (pot * BigInt(r.points)) / total }));
    const small = pays.filter(p => p.amount < minPay);
    if (!small.length) return { total, pays };
    const drop = new Set(small.map(p => p.payout));
    take = take.filter(r => !drop.has(r.payout));
  }
}
export const parts = pays => { const o = []; for (let i = 0; i < pays.length; i += BATCH) o.push(pays.slice(i, i + BATCH)); return o; };

// ---- memos on mainnet. The seal is written before the transfers, so a keeper that stops halfway can finish
// the same plan later without paying anyone twice.
export const payoutMemo = (e, part, n, hash) => `mine:payout e=${e} part=${part}/${n} board=${hash.slice(0, 16)}`;
export function parsePayout(text) {
  const m = /^mine:payout e=(\d+) part=(\d+)\/(\d+) board=([0-9a-f]{16})$/.exec(text);
  return m ? { e: +m[1], part: +m[2], parts: +m[3], board: m[4] } : null;
}
export const sealMemo = (e, s) => `mine:seal e=${e} len=${EPOCH} proofs=${s.proofs} miners=${s.miners} points=${s.points} pot=${s.pot} d=${s.d} next=${s.next} board=${s.hash}`;
export function parseSeal(text) {
  const m = /^mine:seal e=(\d+)(?: len=(\d+))? proofs=(\d+) miners=(\d+) points=(\d+) pot=(\d+) d=(\d+) next=(\d+) board=([0-9a-f]{64})$/.exec(text);
  return m ? { e: +m[1], len: m[2] ? +m[2] : 3600, proofs: +m[3], miners: +m[4], points: +m[5], pot: m[6], d: +m[7], next: +m[8], hash: m[9] } : null;
}
export const short = a => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
