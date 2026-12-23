// MINE keeper: seals every closed three-minute round on mainnet and pays it.
// Vercel Cron calls api/keeper.js every three minutes; scripts/keeper.mjs runs the same code by hand.
//
//   read   every testnet proof of each closed round that has no seal yet
//   check  recompute every hash; re-read a sample of each address's transactions in full; void liars
//   claim  creator fees (MINE_CLAIM=pumpportal), then buy $MINE with the SOL above the reserve (Jupiter)
//   lock   the seal transaction also creates the round's lock, an empty account at
//          createWithSeed(keeper, "mine:r<round>", System). Solana creates an account once, so if two runs race
//          for the same round the second seal fails and that run pays nothing.
//   seal   one memo per round on mainnet: board hash, pot, difficulty, next difficulty
//   pay    the deterministic plan, six transfers per transaction, each part tagged; parts already on chain are skipped
//   tidy   locks older than fifteen minutes are emptied back into the keeper wallet
//
// DRY (the default) does everything except send. The key is MINE_KEEPER_KEY, a secret only the operator sets.
import { Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, VersionedTransaction, ComputeBudgetProgram } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import * as F from '../assets/js/minefmt.js';

const clean = v => String(v ?? '').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LOCKED = /already in use|custom program error: 0x0\b|"Custom":0\b/;
const SOL_MINT = 'So11111111111111111111111111111111111111112';

export function config(env = process.env) {
  const raw = clean(env.MINE_KEEPER_KEY);
  let KEY = null;
  if (raw) KEY = Keypair.fromSecretKey(raw.startsWith('[') ? Uint8Array.from(JSON.parse(raw)) : F.b58decode(raw));
  const helius = clean(env.HELIUS_API_KEY);
  return {
    DRY: clean(env.DRY) !== '0',
    MAINNET: clean(env.MAINNET_RPC) || (helius ? `https://mainnet.helius-rpc.com/?api-key=${helius}` : 'https://api.mainnet-beta.solana.com'),
    TESTNET: clean(env.TESTNET_RPC) || F.TESTNET,
    CA: clean(env.MINE_CA),
    CLAIM: clean(env.MINE_CLAIM) || 'none',
    D0: Number(env.MINE_DIFFICULTY) || F.DIFFICULTY,
    START: clean(env.MINE_START_EPOCH) ? Number(env.MINE_START_EPOCH) : null,
    RESERVE: Math.round((Number(env.MINE_RESERVE_SOL) || 0.05) * 1e9),
    MIN_POT: Math.round((Number(env.MINE_MIN_POT_SOL) || 0.01) * 1e9),
    SLIPPAGE: Number(env.MINE_SLIPPAGE_BPS) || 300,
    SAMPLE: Number(env.MINE_SAMPLE) || 20,
    BACKLOG: Number(env.MINE_MAX_BACKLOG) || F.HISTORY,      // rounds a run looks back for unsealed ones (one hour)
    PER_RUN: Number(env.MINE_ROUNDS_PER_RUN) || 6,           // rounds sealed per run at most; the rest wait three minutes
    PRIORITY: Number(env.MINE_PRIORITY_MICROLAMPORTS) || 20000,
    MIN_PAYOUT: clean(env.MINE_MIN_PAYOUT),
    GRACE: Number(env.MINE_GRACE_SECONDS) || 25,             // seconds after a round closes before it is read
    RESUME_AFTER: Number(env.MINE_RESUME_AFTER) || 600,      // seconds a seal must be old before missing parts are re-sent
    KEY,
    KEEPER: KEY ? KEY.publicKey.toBase58() : clean(env.MINE_KEEPER_PUB) || null,
  };
}

// ---------------------------------------------------------------- RPC with retries (public RPCs: 40 calls per method per 10 s)
async function post(url, body) {
  for (let a = 0; a < 6; a++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: c.signal });
      if (r.status === 429 || r.status >= 500) { await sleep(700 * (a + 1)); continue; }
      return await r.json();
    } catch (e) { if (a === 5) throw e; await sleep(700 * (a + 1)); } finally { clearTimeout(t); }
  }
  throw new Error('RPC kept refusing: ' + new URL(url).host);
}
async function rpc(url, method, params) {
  const j = await post(url, { jsonrpc: '2.0', id: 1, method, params });
  if (j.error) { const logs = j.error.data && j.error.data.logs ? ' ' + j.error.data.logs.join(' | ') : ''; throw new Error(`${method}: ${j.error.message}${logs}`); }
  return j.result;
}
async function batch(url, calls) {
  const out = [];
  for (let i = 0; i < calls.length; i += 20) {
    const part = calls.slice(i, i + 20);
    const j = await post(url, part.map((c, k) => ({ jsonrpc: '2.0', id: k, method: c[0], params: c[1] })));
    (Array.isArray(j) ? j : [j]).sort((a, b) => a.id - b.id).forEach(x => out.push(x.error ? null : x.result));
    if (i + 20 < calls.length) await sleep(300);
  }
  return out;
}
async function sigs(url, address, stopBefore, max = 60) {
  const all = []; let before;
  for (let p = 0; p < max; p++) {
    const page = await rpc(url, 'getSignaturesForAddress', [address, { limit: 1000, commitment: 'confirmed', ...(before ? { before } : {}) }]);
    all.push(...page);
    if (page.length < 1000 || (page.length && page[page.length - 1].blockTime < stopBefore)) break;
    before = page[page.length - 1].signature;
    await sleep(250);
  }
  return all;
}

class Deadline extends Error {}

export async function runKeeper({ env = process.env, now: clock = Date.now() / 1000, sendForMs = 100_000, wait = true, log = console.log } = {}) {
  const C = config(env), started = Date.now(), lines = [];
  const say = (...a) => { const t = a.join(' '); lines.push(t); log(t); };
  if (!C.DRY && !C.KEY) throw new Error('MINE_KEEPER_KEY is not set; refusing to run outside DRY mode.');
  const keeperPk = C.KEEPER ? new PublicKey(C.KEEPER) : null;
  const summary = { at: new Date().toISOString(), dry: C.DRY, keeper: C.KEEPER, sealed: [], lost: [], paid: [], resumed: [], reclaimed: 0, skipped: [], lines };

  // read a round only once it has been closed for GRACE seconds, so proofs from its last slots have landed
  let t = clock, now = F.epochOf(t);
  const into = t - F.epochStart(now);
  if (into < C.GRACE) { if (wait) await sleep((C.GRACE - into) * 1000); t += C.GRACE - into; now = F.epochOf(t); }
  const last = now - 1, tick = now;

  // ---- mainnet: what this keeper has already written
  async function ledger() {
    if (!C.KEEPER) return { seals: [], pays: [] };
    const list = await sigs(C.MAINNET, F.PAYOUT_TAG, F.epochStart(last - 3 * C.BACKLOG), 6);
    const seals = [], pays = [];
    for (const s of list) {
      if (s.err) continue;
      for (const text of F.memoTexts(s.memo)) {
        const a = F.parseSeal(text), b = a ? null : F.parsePayout(text);
        if (a && a.len === F.EPOCH) seals.push({ ...a, sig: s.signature, t: s.blockTime });
        if (b) pays.push({ ...b, sig: s.signature });
      }
    }
    const txs = await batch(C.MAINNET, [...seals, ...pays].map(x => ['getTransaction', [x.sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]]));
    const signer = txs.map(x => { try { return x ? F.readTx(Buffer.from(x.transaction[0], 'base64')).signer : null; } catch { return null; } });
    return { seals: seals.filter((x, i) => signer[i] === C.KEEPER), pays: pays.filter((x, i) => signer[i + seals.length] === C.KEEPER) };
  }

  // ---- testnet: the board of one round
  async function boardOf(e, D, list) {
    const t0 = F.epochStart(e), t1 = t0 + F.EPOCH, proofs = [];
    for (const s of list) {
      if (s.err || !s.blockTime || s.blockTime < t0 || s.blockTime >= t1) continue;
      for (const text of F.memoTexts(s.memo)) { const c = F.checkMemo(text, D); if (c) { proofs.push({ ...c, sig: s.signature }); break; } }
    }
    // a full check of a sample per address: its highest proofs plus an even spread of the rest
    const by = new Map(); for (const p of proofs) { if (!by.has(p.payout)) by.set(p.payout, []); by.get(p.payout).push(p); }
    const pick = [];
    for (const [addr, ps] of by) {
      const sorted = [...ps].sort((a, b) => b.z - a.z), take = new Set(sorted.slice(0, Math.ceil(C.SAMPLE / 2)));
      for (let i = 0; take.size < Math.min(C.SAMPLE, ps.length) && i < 4 * C.SAMPLE + ps.length; i++) take.add(ps[Math.floor((i * ps.length) / C.SAMPLE) % ps.length]);
      for (const p of take) pick.push([addr, p]);
    }
    const txs = await batch(C.TESTNET, pick.map(([, p]) => ['getTransaction', [p.sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]]));
    const voided = new Set();
    txs.forEach((x, i) => {
      const [addr, p] = pick[i];
      if (!x) return;                                            // pruned or unavailable: no verdict either way
      const v = x.meta && x.meta.err ? { ok: false } : F.verifyProof(F.readTx(Buffer.from(x.transaction[0], 'base64')), D);
      if (!v.ok || v.hash !== p.hash) voided.add(addr);
    });
    const rows = F.tally(proofs.filter(p => !voided.has(p.payout)));
    return { e, D, rows, hash: F.boardHash(e, rows), proofs: rows.reduce((a, r) => a + r.proofs, 0), points: rows.reduce((a, r) => a + r.points, 0), voided: [...voided], checked: pick.length };
  }

  // ---- mainnet writes: build, size, sign, send, confirm by polling (no websockets needed)
  async function confirm(sig, lastValid) {
    for (let i = 0; i < 90; i++) {
      const st = (await rpc(C.MAINNET, 'getSignatureStatuses', [[sig]])).value[0];
      if (st) {
        if (st.err) throw new Error(`${sig} failed on chain: ${JSON.stringify(st.err)}`);
        if (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized') return;
      }
      if (lastValid) { const h = await rpc(C.MAINNET, 'getBlockHeight', [{ commitment: 'confirmed' }]); if (h > lastValid) throw new Error(`${sig} expired before it landed`); }
      await sleep(900);
    }
    throw new Error(`${sig} did not confirm in time`);
  }
  async function sendRaw(raw, lastValid) {
    const sig = await rpc(C.MAINNET, 'sendTransaction', [Buffer.from(raw).toString('base64'), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]);
    await confirm(sig, lastValid);
    return sig;
  }
  async function send(ixs, label) {
    // a compute limit drawn per transaction makes every run's transactions unique: two runs racing for a round can
    // never produce byte-identical seals (which Solana would treat as one transaction that both runs "sent")
    const units = 150_000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 50_000);
    const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: C.PRIORITY }), ...ixs);
    tx.feePayer = keeperPk;
    const bh = (await rpc(C.MAINNET, 'getLatestBlockhash', [{ commitment: 'confirmed' }])).value;
    tx.recentBlockhash = bh.blockhash;
    const size = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
    if (size > F.TX_LIMIT) throw new Error(`${label}: ${size} bytes is over the limit`);
    if (C.DRY) { say(`DRY ${label}: ${ixs.length} instructions, ${size} bytes`); return null; }
    if (Date.now() - started > sendForMs) throw new Deadline(label);
    tx.sign(C.KEY);
    const sig = await sendRaw(tx.serialize(), bh.lastValidBlockHeight);
    say(`${label}: ${sig} (${size} bytes)`);
    return sig;
  }
  const memoIx = text => new TransactionInstruction({ programId: new PublicKey(F.MEMO), keys: [], data: Buffer.from(text) });
  const tagIx = () => SystemProgram.transfer({ fromPubkey: keeperPk, toPubkey: new PublicKey(F.PAYOUT_TAG), lamports: 0 });
  const lockIx = seed => SystemProgram.createAccountWithSeed({ fromPubkey: keeperPk, basePubkey: keeperPk, seed, newAccountPubkey: new PublicKey(F.addressWithSeed(C.KEEPER, seed, F.SYSTEM)), lamports: F.RENT_SYSTEM, space: 0, programId: SystemProgram.programId });
  const unlockIx = (seed, lamports) => SystemProgram.transfer({ fromPubkey: new PublicKey(F.addressWithSeed(C.KEEPER, seed, F.SYSTEM)), basePubkey: keeperPk, toPubkey: keeperPk, lamports, seed, programId: SystemProgram.programId });

  async function claimFees() {
    if (C.CLAIM !== 'pumpportal' || C.DRY) { say(`claim: ${C.CLAIM}${C.DRY ? ' (dry)' : ''}`); return; }
    const r = await fetch('https://pumpportal.fun/api/trade-local', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ publicKey: C.KEEPER, action: 'collectCreatorFee', priorityFee: 0.000005, pool: 'pump' }) });
    if (r.status !== 200) { say('claim: PumpPortal answered', r.status, (await r.text()).slice(0, 160)); return; }
    const tx = VersionedTransaction.deserialize(new Uint8Array(await r.arrayBuffer()));
    tx.sign([C.KEY]);
    say('claim:', await sendRaw(tx.serialize(), null));
  }
  async function buy(lamports) {
    const q = await (await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${C.CA}&amount=${lamports}&slippageBps=${C.SLIPPAGE}`)).json();
    if (!q || q.error || !q.outAmount) throw new Error('Jupiter quote failed: ' + JSON.stringify(q).slice(0, 160));
    say(`buy: ${lamports / 1e9} SOL for about ${q.outAmount} raw $MINE (impact ${q.priceImpactPct})`);
    if (C.DRY) return;
    const s = await (await fetch('https://lite-api.jup.ag/swap/v1/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: C.KEEPER, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, prioritizationFeeLamports: 'auto' }) })).json();
    if (!s.swapTransaction) throw new Error('Jupiter swap failed: ' + JSON.stringify(s).slice(0, 160));
    const tx = VersionedTransaction.deserialize(Buffer.from(s.swapTransaction, 'base64'));
    tx.sign([C.KEY]);
    say('buy:', await sendRaw(tx.serialize(), s.lastValidBlockHeight || null));
  }

  async function pay(e, rows, hash, pot, minPay, mint, done) {
    const pl = F.plan(rows, pot, minPay), parts = F.parts(pl.pays);
    say(`pay ${e}: ${pl.pays.length} recipients in ${parts.length} parts · pot ${pot}`);
    const mintPk = new PublicKey(C.CA), src = getAssociatedTokenAddressSync(mintPk, keeperPk, true, mint.program);
    let sent = 0;
    for (let k = 0; k < parts.length; k++) {
      if (done.has(k + 1)) continue;
      const ixs = [];
      for (const p of parts[k]) {
        const to = new PublicKey(p.payout), ata = getAssociatedTokenAddressSync(mintPk, to, true, mint.program);
        ixs.push(createAssociatedTokenAccountIdempotentInstruction(keeperPk, ata, to, mintPk, mint.program));
        ixs.push(createTransferCheckedInstruction(src, mintPk, ata, keeperPk, p.amount, mint.decimals, [], mint.program));
      }
      ixs.push(memoIx(F.payoutMemo(e, k + 1, parts.length, hash)), tagIx());
      await send(ixs, `pay ${e} part ${k + 1}/${parts.length}`);
      sent++;
    }
    return { recipients: pl.pays.length, parts: parts.length, sent };
  }

  try {
    const L = await ledger();
    const sealed = new Map(L.seals.map(s => [s.e, s]));
    // the first run seals only the newest closed round (or from MINE_START_EPOCH); after that, every gap within the backlog
    const oldestSeal = L.seals.reduce((a, s) => Math.min(a, s.e), Infinity);
    const from = Math.max(C.START ?? (L.seals.length ? oldestSeal : last), last - C.BACKLOG + 1);
    const todo = []; for (let e = from; e <= last; e++) if (!sealed.has(e)) todo.push(e);
    if (env.MINE_FORCE_EPOCH) todo.splice(0, todo.length, Number(env.MINE_FORCE_EPOCH));   // re-run one round (use with DRY=1)
    const later = todo.splice(C.PER_RUN);                                                    // oldest first; the rest wait three minutes
    if (later.length) { summary.skipped = later; say(`backlog: ${later.length} newer rounds wait for the next run`); }
    const nowSec = t;
    const resume = L.seals.filter(s => s.e >= last - C.BACKLOG && s.t && nowSec - s.t >= C.RESUME_AFTER && BigInt(s.pot) > 0n).filter(s => {
      const got = new Set(L.pays.filter(p => p.e === s.e).map(p => p.part)), n = L.pays.find(p => p.e === s.e)?.parts;
      return n === undefined || got.size < n;
    });
    say(`round ${now} · ${todo.length} to seal · ${resume.length} to resume · ${C.DRY ? 'DRY' : 'LIVE'} · keeper ${C.KEEPER || '—'}`);

    let list = [];
    if (todo.length || resume.length) {
      const oldest = Math.min(...todo, ...resume.map(s => s.e));
      list = await sigs(C.TESTNET, F.TAG, F.epochStart(oldest));
      say(`testnet: ${list.length} tag signatures read back to round ${oldest}`);
    }

    const seals = [...L.seals], boards = [];
    for (const e of todo) {
      const D = F.difficultyFor(e, seals, C.D0), b = await boardOf(e, D, list);
      b.next = F.retarget(D, b.proofs);
      say(`board ${e} (${F.roundLabel(e)}): D ${D} · ${b.proofs} proofs · ${b.rows.length} miners · ${b.points} points · checked ${b.checked} · voided ${b.voided.length} · next ${b.next} · ${b.hash}`);
      boards.push(b); seals.push({ e, next: b.next, t: nowSec });     // written now: it sets no difficulty for rounds already begun
    }

    // ---- the pot: claim, buy, then everything in the keeper's token account is shared by the rounds being paid
    let mint = null, potRaw = 0n;
    if (C.CA && C.KEEPER) {
      const info = await rpc(C.MAINNET, 'getAccountInfo', [C.CA, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
      const parsed = info && info.value && info.value.data && info.value.data.parsed;
      if (!parsed || parsed.type !== 'mint') throw new Error(`MINE_CA ${C.CA} is not a token mint on mainnet`);
      mint = { decimals: parsed.info.decimals, program: info.value.owner === TOKEN_2022_PROGRAM_ID.toBase58() ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID };
      if (boards.some(b => b.points > 0)) {
        await claimFees().catch(e => say('claim failed:', e.message));
        const bal = (await rpc(C.MAINNET, 'getBalance', [C.KEEPER, { commitment: 'confirmed' }])).value;
        const recipients = new Set(boards.flatMap(b => F.plan(b.rows, 1n << 60n).pays.map(p => p.payout)));
        const atas = [...recipients].map(a => getAssociatedTokenAddressSync(new PublicKey(C.CA), new PublicKey(a), true, mint.program).toBase58());
        const exist = []; for (let i = 0; i < atas.length; i += 100) exist.push(...(await rpc(C.MAINNET, 'getMultipleAccounts', [atas.slice(i, i + 100), { encoding: 'base64', commitment: 'confirmed' }])).value);
        const fresh = exist.filter(x => !x).length, rent = fresh * F.RENT_TOKEN + boards.length * F.RENT_SYSTEM;
        const fees = (boards.length * 2 + Math.ceil(recipients.size / F.BATCH) + 4) * 30000, spend = bal - C.RESERVE - rent - fees;
        say(`pot: balance ${bal / 1e9} SOL · reserve ${C.RESERVE / 1e9} · rent ${rent / 1e9} (${fresh} new token accounts, ${boards.length} locks) · fees ${fees / 1e9} → spend ${Math.max(0, spend) / 1e9}`);
        if (spend >= C.MIN_POT) await buy(spend).catch(e => say('buy failed:', e.message));
      }
      const src = getAssociatedTokenAddressSync(new PublicKey(C.CA), keeperPk, true, mint.program).toBase58();
      const acc = await rpc(C.MAINNET, 'getTokenAccountBalance', [src, { commitment: 'confirmed' }]).catch(() => null);
      potRaw = acc && acc.value ? BigInt(acc.value.amount) : 0n;
      say(`pot: ${potRaw} raw $MINE in the keeper's token account`);
    }
    const minPay = BigInt(C.MIN_PAYOUT || (mint ? (10n ** BigInt(mint.decimals)).toString() : '1'));
    const paying = boards.filter(b => b.points > 0), share = paying.length ? potRaw / BigInt(paying.length) : 0n;

    // ---- lock and seal, then pay
    for (const b of boards) {
      const pot = b.points > 0 && mint ? share : 0n;
      const memo = F.sealMemo(b.e, { proofs: b.proofs, miners: b.rows.length, points: b.points, pot: pot.toString(), d: b.D, next: b.next, hash: b.hash });
      if (!C.KEEPER) { say(`seal ${b.e} (no keeper, not sent): ${memo}`); continue; }
      try { await send([lockIx(F.lockSeed(b.e)), memoIx(memo), tagIx()], `seal ${b.e}`); }
      catch (err) {
        if (err instanceof Deadline) throw err;
        if (LOCKED.test(err.message)) { say(`seal ${b.e}: another run holds this round's lock; it pays it`); summary.lost.push(b.e); continue; }
        throw err;
      }
      summary.sealed.push(b.e);
      if (pot > 0n) summary.paid.push({ e: b.e, ...(await pay(b.e, b.rows, b.hash, pot, minPay, mint, new Set())) });
    }

    // ---- resume: sealed rounds with parts missing, old enough that nothing from an earlier run is still in flight
    for (const s of resume) {
      if (!mint) break;
      const b = await boardOf(s.e, s.d, list);
      if (b.hash !== s.hash) { say(`resume ${s.e}: board hash changed (${b.hash} vs sealed ${s.hash}); skipping`); continue; }
      const got = new Set(L.pays.filter(p => p.e === s.e).map(p => p.part)), seed = F.resumeSeed(s.e, tick);
      try { await send([lockIx(seed), memoIx(`mine:resume e=${s.e}`), tagIx()], `resume lock ${s.e}`); }
      catch (err) { if (err instanceof Deadline) throw err; if (LOCKED.test(err.message)) { say(`resume ${s.e}: another run holds the lock`); continue; } throw err; }
      const r = await pay(s.e, b.rows, b.hash, BigInt(s.pot), minPay, mint, got);
      summary.resumed.push({ e: s.e, ...r });
      if (!C.DRY) await send([unlockIx(seed, F.RENT_SYSTEM)], `resume unlock ${s.e}`).catch(e => say('unlock failed:', e.message));
    }

    // ---- tidy: empty the locks of rounds 15 minutes to two hours old back into the keeper wallet
    if (C.KEEPER) {
      const seeds = []; for (let e = last - 40; e <= last - 5; e++) seeds.push(F.lockSeed(e));
      const addrs = seeds.map(sd => F.addressWithSeed(C.KEEPER, sd, F.SYSTEM));
      const accs = (await rpc(C.MAINNET, 'getMultipleAccounts', [addrs, { encoding: 'base64', commitment: 'confirmed' }])).value;
      const full = seeds.map((sd, i) => ({ sd, lamports: accs[i] ? accs[i].lamports : 0, owner: accs[i] ? accs[i].owner : null })).filter(x => x.lamports > 0 && x.owner === F.SYSTEM);
      for (let i = 0; i < full.length; i += 8) {
        const part = full.slice(i, i + 8);
        await send(part.map(x => unlockIx(x.sd, x.lamports)), `tidy ${part.length} locks`).catch(e => say('tidy failed:', e.message));
        summary.reclaimed += part.length;
      }
    }
  } catch (err) {
    if (err instanceof Deadline) say(`deadline: stopped before ${err.message}; the next run picks it up`);
    else { say('error:', err.message); summary.error = err.message; }
  }
  summary.ms = Date.now() - started;
  return summary;
}
