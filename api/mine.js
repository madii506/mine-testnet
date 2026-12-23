// MINE API (Vercel, Node 22). Every number it serves is read from Solana; nothing is stored here.
//   ?a=cfg          tags, this round's difficulty, the round length, token, keeper public key, the RPC miners use
//   ?a=net          testnet's live numbers (slot, height, TPS, slot time, version) beside mainnet's
//   ?a=feed         the newest proofs on testnet, each checked from its memo
//   ?a=board&e=N    one round's board (three minutes): payout addresses with points, proofs and best zeros, and its hash
//   ?a=rounds&n=20  the last n rounds side by side, proofs per minute, the top miners (&addr= adds one address's rows)
//   ?a=proof&sig=S  one proof, re-read from testnet in full and verified byte by byte
//   ?a=ledger       seals and payout transfers on mainnet, signer-checked against the keeper key
import * as F from '../assets/js/minefmt.js';

const env = process.env;
const clean = v => String(v || '').trim();
const TESTNET = clean(env.TESTNET_RPC) || F.TESTNET;
const MAINNETS = [clean(env.MAINNET_RPC), env.HELIUS_API_KEY ? `https://mainnet.helius-rpc.com/?api-key=${clean(env.HELIUS_API_KEY)}` : '', 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].filter(Boolean);
const BROWSER_RPC = clean(env.MINE_BROWSER_RPC) || F.TESTNET;
const BROWSER_WS = clean(env.MINE_BROWSER_WS) || BROWSER_RPC.replace(/^http/, 'ws');
const D0 = Number(env.MINE_DIFFICULTY) || F.DIFFICULTY;
const CA = clean(env.MINE_CA), X = clean(env.MINE_X);
// the keeper's public key: MINE_KEEPER_PUB, or the public half of MINE_KEEPER_KEY (an ed25519 secret key ends with it)
const KEEPER = clean(env.MINE_KEEPER_PUB) || (() => {
  const raw = clean(env.MINE_KEEPER_KEY); if (!raw) return null;
  try { const b = raw.startsWith('[') ? Uint8Array.from(JSON.parse(raw)) : F.b58decode(raw); return b.length === 64 ? F.b58encode(b.subarray(32)) : null; } catch { return null; }
})();
const MIN_PAYOUT = clean(env.MINE_MIN_PAYOUT);
const START = env.MINE_START_EPOCH ? Number(env.MINE_START_EPOCH) : null;
const MAX_PAGES = Number(env.MINE_MAX_PAGES) || 40;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- RPC with retries (the public endpoints allow 40 calls of one method per 10 s per IP)
async function call(url, body, tries = 4) {
  for (let a = 0; a < tries; a++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: c.signal });
      if (r.status === 429 || r.status >= 500) { await sleep(600 * (a + 1) + Math.random() * 300); continue; }
      if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
      return await r.json();
    } catch (e) {
      if (a === tries - 1) throw e.name === 'AbortError' ? new Error(`${new URL(url).host} timed out`) : e;
      await sleep(400 * (a + 1));
    } finally { clearTimeout(t); }
  }
  throw new Error(`${new URL(url).host} is rate limiting`);
}
async function rpc(url, method, params = []) {
  const j = await call(url, { jsonrpc: '2.0', id: 1, method, params });
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
async function batch(url, calls) {
  if (!calls.length) return [];
  const j = await call(url, calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c[0], params: c[1] })));
  return (Array.isArray(j) ? j : [j]).sort((a, b) => a.id - b.id).map(x => (x.error ? { error: x.error.message } : x.result));
}
async function mainnet(method, params) {
  let err;
  for (const u of MAINNETS) { try { return await rpc(u, method, params); } catch (e) { err = e; } }
  throw err;
}
async function mainnetBatch(calls) {
  let err;
  for (const u of MAINNETS) { try { return await batch(u, calls); } catch (e) { err = e; } }
  throw err;
}

// ---- small in-memory cache (warm instances reuse it)
const memo = new Map();
async function cached(key, ttl, fn) {
  const hit = memo.get(key), now = Date.now();
  if (hit && now - hit.t < ttl) return hit.p;
  const p = fn().catch(e => { memo.delete(key); throw e; });
  memo.set(key, { t: now, p });
  return p;
}

// ---- seals: written by the keeper on mainnet; only transactions signed by the keeper key count
const verified = new Map();     // signature -> signer (immutable once final)
async function signers(sigs) {
  const need = sigs.filter(s => !verified.has(s));
  for (let i = 0; i < need.length; i += 20) {
    const part = need.slice(i, i + 20);
    const out = await mainnetBatch(part.map(s => ['getTransaction', [s, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]]));
    out.forEach((r, k) => {
      if (!r || r.error || !r.transaction) return;
      try { verified.set(part[k], F.readTx(Buffer.from(r.transaction[0], 'base64')).signer); } catch {}
    });
  }
  return sigs.map(s => verified.get(s) || null);
}
const ledger = () => cached('ledger', 15_000, async () => {
  if (!KEEPER) return { keeper: null, seals: [], payouts: [] };
  const list = await mainnet('getSignaturesForAddress', [F.PAYOUT_TAG, { limit: 1000, commitment: 'confirmed' }]);
  const seals = [], payouts = [];
  for (const s of list) {
    if (s.err) continue;
    for (const text of F.memoTexts(s.memo)) {
      const seal = F.parseSeal(text), pay = seal ? null : F.parsePayout(text);
      if (seal && seal.len === F.EPOCH) seals.push({ ...seal, sig: s.signature, t: s.blockTime, slot: s.slot });
      if (pay) payouts.push({ ...pay, sig: s.signature, t: s.blockTime, slot: s.slot });
    }
  }
  const sealSigners = await signers(seals.slice(0, 80).map(s => s.sig));
  const okSeals = seals.slice(0, 80).filter((s, i) => sealSigners[i] === KEEPER);
  const paySigners = await signers(payouts.slice(0, 240).map(p => p.sig));
  const okPays = payouts.slice(0, 240).filter((p, i) => paySigners[i] === KEEPER);
  const byE = new Map();
  for (const s of okSeals) if (!byE.has(s.e)) byE.set(s.e, s);           // one seal per round (the keeper's lock allows one)
  return { keeper: KEEPER, seals: [...byE.values()].sort((a, b) => b.e - a.e), payouts: okPays };
});
async function difficulty(e) {
  try { return F.difficultyFor(e, (await ledger()).seals, D0); } catch { return D0; }
}

// ---- proofs: one rolling window of tag signatures, newest first, parsed as they arrive
const win = { list: [], newest: null, oldest: null, oldestT: Infinity, reachedEnd: false };
const parse = s => {
  if (s.err || !s.blockTime) return null;
  for (const text of F.memoTexts(s.memo)) { const m = F.parseMemo(text); if (m) return { sig: s.signature, slot: s.slot, t: s.blockTime, text }; }
  return null;
};
async function pageTag(opts) {
  return rpc(TESTNET, 'getSignaturesForAddress', [F.TAG, { limit: 1000, commitment: 'confirmed', ...opts }]);
}
async function refresh() {
  const until = win.newest, fresh = [];
  let before, pages = 0, full = false;
  for (;;) {
    const page = await pageTag({ ...(until ? { until } : {}), ...(before ? { before } : {}) });
    pages++; fresh.push(...page); full = page.length === 1000;
    if (!full || pages >= MAX_PAGES) break;
    before = page[page.length - 1].signature;
  }
  if (fresh.length) {
    const parsed = fresh.map(parse).filter(Boolean), last = fresh[fresh.length - 1];
    if (!until || full) {                                   // first fill, or too much arrived at once: restart the window
      win.list = until && full ? parsed : parsed.concat(win.list);
      win.oldest = last.signature; win.oldestT = last.blockTime || win.oldestT; win.reachedEnd = !full;
    } else win.list = parsed.concat(win.list);
    win.newest = fresh[0].signature;
  } else if (!win.newest) win.reachedEnd = true;
  const keep = Date.now() / 1000 - (F.HISTORY + 5) * F.EPOCH;          // keep a little over an hour of rounds in memory
  if (win.list.length && win.list[win.list.length - 1].t < keep) {
    win.list = win.list.filter(p => p.t >= keep);
    const tail = win.list[win.list.length - 1];
    if (tail) { win.oldest = tail.sig; win.oldestT = tail.t; win.reachedEnd = false; }
  }
}
async function reachBack(t0) {
  let pages = 0;
  while (!win.reachedEnd && win.oldestT >= t0 && pages < MAX_PAGES) {
    const page = await pageTag({ before: win.oldest });
    pages++;
    if (!page.length) { win.reachedEnd = true; break; }
    win.list.push(...page.map(parse).filter(Boolean));
    win.oldest = page[page.length - 1].signature; win.oldestT = page[page.length - 1].blockTime || win.oldestT;
    if (page.length < 1000) win.reachedEnd = true;
  }
  return win.reachedEnd || win.oldestT < t0;
}
const scan = () => cached('scan', 4_000, refresh);

function check(p, D) {
  if (p.ok !== undefined && p.D === D) return p.ok;
  const c = F.checkMemo(p.text, D);
  p.D = D; p.ok = c;
  return c;
}
// the difficulty a round was mined at: its own seal's d once sealed, else the rule in minefmt.js
async function difficultyOf(e) {
  try { const L = await ledger(), s = L.seals.find(x => x.e === e); return s ? s.d : F.difficultyFor(e, L.seals, D0); } catch { return D0; }
}
async function board(e, full) {
  await scan();
  const t0 = F.epochStart(e), t1 = t0 + F.EPOCH, D = await difficultyOf(e);
  const complete = await reachBack(t0);
  const proofs = [];
  for (const p of win.list) {
    if (p.t < t0 || p.t >= t1) continue;
    const c = check(p, D);
    if (c) proofs.push({ ...c, sig: p.sig, t: p.t, slot: p.slot });
  }
  const rows = F.tally(proofs), hash = F.boardHash(e, rows);
  const slices = new Array(F.EPOCH / 10).fill(0); for (const p of proofs) slices[Math.min(slices.length - 1, Math.floor((p.t - t0) / 10))]++;   // ten-second slices
  const points = rows.reduce((a, r) => a + r.points, 0), counted = rows.reduce((a, r) => a + r.proofs, 0);
  return {
    e, start: t0, end: t1, D, now: Math.floor(Date.now() / 1000), boundary: win.newest, complete, counted, miners: rows.length, points,
    best: rows.reduce((a, r) => Math.max(a, r.best), 0), hash, next: F.retarget(D, counted),
    rows: full ? rows : rows.slice(0, 100), slices,
    recent: proofs.slice(0, 30).map(p => ({ sig: p.sig, payout: p.payout, z: p.z, points: p.points, t: p.t })),
  };
}

// ---- the last n rounds side by side (the stats and miner pages): one scan of the window, one pass per round
async function rounds(n, addr) {
  await scan();
  const now = F.epochOf(Date.now() / 1000), first = now - n + 1, t0 = F.epochStart(first);
  const complete = await reachBack(t0);
  let seals = []; try { seals = (await ledger()).seals; } catch {}
  const sealed = new Map(seals.map(s => [s.e, s]));
  const perMinute = new Array(n * F.EPOCH / 60).fill(0), all = new Map(), out = [];
  let decimals = null; try { const m = await mintInfo(); decimals = m ? m.decimals : null; } catch {}
  const minPay = BigInt(MIN_PAYOUT || (decimals !== null ? (10n ** BigInt(decimals)).toString() : '1'));
  for (let e = first; e <= now; e++) {
    const s0 = sealed.get(e), D = s0 ? s0.d : F.difficultyFor(e, seals, D0), a = F.epochStart(e), b = a + F.EPOCH, proofs = [];
    for (const p of win.list) {
      if (p.t < a || p.t >= b) continue;
      const c = check(p, D);
      if (c) { proofs.push(c); perMinute[Math.min(perMinute.length - 1, Math.floor((p.t - t0) / 60))]++; }
    }
    const rows = F.tally(proofs), points = rows.reduce((x, r) => x + r.points, 0), counted = rows.reduce((x, r) => x + r.proofs, 0);
    for (const r of rows) { const x = all.get(r.payout) || { payout: r.payout, points: 0, proofs: 0, best: 0, rounds: 0 }; x.points += r.points; x.proofs += r.proofs; x.best = Math.max(x.best, r.best); x.rounds++; all.set(r.payout, x); }
    const s = sealed.get(e), item = { e, start: a, D, next: F.retarget(D, counted), counted, miners: rows.length, points, best: rows.reduce((x, r) => Math.max(x, r.best), 0), hash: F.boardHash(e, rows), open: e === now, seal: s ? { sig: s.sig, pot: s.pot, hash: s.hash, match: s.hash === F.boardHash(e, rows) } : null };
    if (addr) {
      const i = rows.findIndex(r => r.payout === addr);
      item.you = i < 0 ? null : { rank: i + 1, ...rows[i] };
      if (item.you && s && BigInt(s.pot) > 0n) { const pay = F.plan(rows, BigInt(s.pot), minPay).pays.find(x => x.payout === addr); item.you.amount = pay ? pay.amount.toString() : '0'; }
    }
    out.push(item);
  }
  const top = [...all.values()].sort((x, y) => y.points - x.points || (x.payout < y.payout ? -1 : 1)).slice(0, 10);
  return { now, n, first, round: F.EPOCH, complete, decimals, rounds: out.reverse(), perMinute, miners: all.size, top, proofs: out.reduce((x, r) => x + r.counted, 0), points: out.reduce((x, r) => x + r.points, 0) };
}

// ---- one proof, verified in full from the raw transaction
async function proof(sig) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig || '')) return { error: 'That is not a transaction signature.', status: 400 };
  const r = await rpc(TESTNET, 'getTransaction', [sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
  if (!r) return { error: 'Testnet has no transaction with that signature (or it has not confirmed yet).', status: 404 };
  const raw = Buffer.from(r.transaction[0], 'base64'), tx = F.readTx(raw);
  const e = r.blockTime ? F.epochOf(r.blockTime) : null, D = e === null ? D0 : await difficultyOf(e);
  const v = r.meta && r.meta.err ? { ok: false, reason: 'the transaction failed on testnet' } : F.verifyProof(tx, D);
  const memoIx = tx.ixs.find(ix => ix.program === F.MEMO);
  let text = null; try { text = memoIx ? new TextDecoder().decode(memoIx.data) : null; } catch {}
  const m = text ? F.parseMemo(text) : null;
  return {
    sig, ok: v.ok, reason: v.reason || null, slot: r.slot, t: r.blockTime, e, D, fee: r.meta ? r.meta.fee : null, size: raw.length,
    signer: tx.signer, blockhash: F.b58encode(tx.blockhash), memo: text, programs: tx.ixs.map(ix => ix.program),
    payout: m ? m.payout : null, nonce: m ? Buffer.from(m.nonce).toString('hex') : null,
    z: v.z ?? null, points: v.points ?? 0, hash: v.hash || null,
    preimage: m ? Buffer.concat([Buffer.from(tx.blockhash), Buffer.from(F.b58decode(m.payout)), Buffer.from(m.nonce)]).toString('hex') : null,
  };
}

// ---- testnet beside mainnet
function perf(samples) {
  const s = (samples || []).filter(x => x.samplePeriodSecs > 0);
  const secs = s.reduce((a, x) => a + x.samplePeriodSecs, 0), slots = s.reduce((a, x) => a + x.numSlots, 0);
  const txs = s.reduce((a, x) => a + x.numTransactions, 0), nonVote = s.reduce((a, x) => a + (x.numNonVoteTransactions || 0), 0);
  return secs ? { tps: Math.round(txs / secs), nonVoteTps: Math.round(nonVote / secs), slotMs: Math.round((secs * 1000 / slots) * 10) / 10, minutes: Math.round(secs / 60) } : null;
}
const net = () => cached('net', 8_000, async () => {
  const q = [['getEpochInfo', [{ commitment: 'confirmed' }]], ['getRecentPerformanceSamples', [30]], ['getVersion', []]];
  const [t, m] = await Promise.allSettled([batch(TESTNET, q), mainnetBatch(q)]);
  const shape = r => {
    if (r.status !== 'fulfilled') return { error: String(r.reason && r.reason.message || r.reason) };
    const [ep, ps, v] = r.value;
    if (!ep || ep.error) return { error: (ep && ep.error) || 'no answer' };
    return { slot: ep.absoluteSlot, height: ep.blockHeight, epoch: ep.epoch, slotIndex: ep.slotIndex, slotsInEpoch: ep.slotsInEpoch, txCount: ep.transactionCount ?? null, ...(perf(ps) || {}), version: v && v['solana-core'] || null, featureSet: v && v['feature-set'] || null };
  };
  return { at: Date.now(), testnet: shape(t), mainnet: shape(m) };
});

// the keeper wallet on mainnet: what the next round can pay
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const pot = () => cached('pot', 30_000, async () => {
  if (!KEEPER) return { keeper: null };
  const calls = [['getBalance', [KEEPER, { commitment: 'confirmed' }]]];
  if (CA) calls.push(['getTokenAccountsByOwner', [KEEPER, { mint: CA }, { encoding: 'jsonParsed', commitment: 'confirmed' }]]);
  const [bal, toks] = await mainnetBatch(calls);
  const mine = CA && toks && toks.value ? toks.value.reduce((x, t) => x + Number(t.account.data.parsed.info.tokenAmount.uiAmount || 0), 0) : null;
  let price = null;
  if (CA) { try { const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${CA},${SOL_MINT}`); const j = await r.json(); price = { mine: j[CA] ? j[CA].usdPrice ?? null : null, sol: j[SOL_MINT] ? j[SOL_MINT].usdPrice ?? null : null }; } catch {} }
  return { at: Date.now(), keeper: KEEPER, sol: bal && bal.value !== undefined ? bal.value : null, mine, price, ca: CA || null };
});

// testnet's validators, summarised (the full list is large; it is read at most every ten minutes)
const health = () => cached('health', 600_000, async () => {
  const v = await rpc(TESTNET, 'getVoteAccounts', [{ commitment: 'confirmed', keepUnstakedDelinquents: false }]);
  const sum = xs => xs.reduce((a, x) => a + Number(x.activatedStake || 0), 0);
  return { at: Date.now(), current: v.current.length, delinquent: v.delinquent.length, stake: sum(v.current) + sum(v.delinquent), currentStake: sum(v.current) };
});

const mintInfo = () => cached('mint', 86_400_000, async () => {
  if (!CA) return null;
  const r = await mainnet('getAccountInfo', [CA, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  const info = r && r.value && r.value.data && r.value.data.parsed && r.value.data.parsed.info;
  return info ? { decimals: info.decimals, supply: info.supply } : null;
});
const cfg = async () => {
  const e = F.epochOf(Date.now() / 1000);
  let mint = null; try { mint = await mintInfo(); } catch {}
  return {
    version: F.VERSION, tag: F.TAG, payoutTag: F.PAYOUT_TAG, memo: F.MEMO, system: F.SYSTEM, epoch: F.EPOCH, round: F.EPOCH, history: F.HISTORY, e,
    D: await difficulty(e), D0, dMin: F.D_MIN, dMax: F.D_MAX, target: F.TARGET, cap: F.POINT_CAP, batch: F.BATCH, maxRecipients: F.MAX_RECIPIENTS,
    baseFee: F.BASE_FEE, rentFloor: F.RENT_SYSTEM, rentToken: F.RENT_TOKEN, txLimit: F.TX_LIMIT,
    rpc: BROWSER_RPC, ws: BROWSER_WS, ca: CA, decimals: mint ? mint.decimals : null, x: X, keeper: KEEPER, start: START,
  };
};

const ACTIONS = {
  cfg: async () => [await cfg(), 30],
  net: async () => [await net(), 8],
  feed: async () => {
    await scan();
    const e = F.epochOf(Date.now() / 1000), D = await difficulty(e);
    const out = [];
    for (const p of win.list) { if (out.length >= 40) break; const c = check(p, F.epochOf(p.t) === e ? D : await difficulty(F.epochOf(p.t))); if (c) out.push({ sig: p.sig, payout: c.payout, z: c.z, points: c.points, t: p.t, slot: p.slot, challenge: c.challenge, nonce: c.nonce }); }
    return [{ at: Date.now(), D, e, proofs: out }, 4];
  },
  board: async q => {
    const now = F.epochOf(Date.now() / 1000), e = q.e === undefined || q.e === '' ? now : Number(q.e);
    if (!Number.isInteger(e) || e > now || e < now - (F.HISTORY - 1)) return [{ error: `Boards are served for this round and the ${F.HISTORY - 1} before it (one hour). Older rounds are sealed on mainnet.`, status: 400 }, 30];
    const b = await board(e, q.full === '1');
    return [b, e === now ? 5 : b.complete ? 600 : 20];
  },
  rounds: async q => {
    const n = Math.max(1, Math.min(F.HISTORY, Number(q.n) || F.HISTORY)), addr = q.addr ? String(q.addr).trim() : '';
    if (addr && !F.isAddress(addr)) return [{ error: 'That is not a Solana address.', status: 400 }, 60];
    return [await rounds(n, addr || null), 6];
  },
  proof: async q => { const p = await proof(String(q.sig || '').trim()); return [p, p.error ? 10 : 86400]; },
  ledger: async () => [await ledger(), 45],
  health: async () => [await health(), 600],
  pot: async () => [await pot(), 30],
};

export default async function handler(req, res) {
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const fn = ACTIONS[q.a || 'cfg'];
  res.setHeader('content-type', 'application/json; charset=utf-8');
  if (!fn) { res.statusCode = 404; res.end(JSON.stringify({ error: 'Unknown action.' })); return; }
  try {
    const [out, ttl] = await fn(q);
    res.statusCode = out.error ? out.status || 400 : 200;
    res.setHeader('cache-control', out.error ? 'no-store' : `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${ttl * 4}`);
    res.end(JSON.stringify(out.error ? { error: out.error } : out));
  } catch (e) {
    res.statusCode = 502; res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify({ error: String(e && e.message || e) }));
  }
}
export const config = { maxDuration: 60 };
