// MINE keeper. Run five minutes past every hour (see .github/workflows/keeper.yml).
//
//   read   every testnet proof of each closed hour that has no seal yet
//   check  recompute every hash; re-read a sample of each address's transactions in full; void liars
//   claim  creator fees (MINE_CLAIM=pumpportal), then buy $MINE with the SOL above the reserve (Jupiter)
//   seal   one memo per hour on mainnet: board hash, pot, difficulty, next difficulty
//   pay    the deterministic plan, six transfers per transaction, each part tagged
//
// DRY=1 (the default) does everything except send. The key is MINE_KEEPER_KEY, a secret only the operator sets.
import fs from 'node:fs';
import {
  Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, VersionedTransaction, ComputeBudgetProgram,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getMint, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
} from '@solana/spl-token';
import * as F from '../assets/js/minefmt.js';

const env = process.env, clean = v => String(v || '').trim();
const DRY = clean(env.DRY) !== '0';
const MAINNET = clean(env.MAINNET_RPC) || 'https://api.mainnet-beta.solana.com';
const TESTNET = clean(env.TESTNET_RPC) || F.TESTNET;
const CA = clean(env.MINE_CA);
const CLAIM = clean(env.MINE_CLAIM) || 'none';
const D0 = Number(env.MINE_DIFFICULTY) || F.DIFFICULTY;
const START = env.MINE_START_EPOCH ? Number(env.MINE_START_EPOCH) : null;
const RESERVE = Math.round((Number(env.MINE_RESERVE_SOL) || 0.05) * 1e9);
const MIN_POT = Math.round((Number(env.MINE_MIN_POT_SOL) || 0.01) * 1e9);
const SLIPPAGE = Number(env.MINE_SLIPPAGE_BPS) || 300;
const SAMPLE = Number(env.MINE_SAMPLE) || 20;
const BACKLOG = Number(env.MINE_MAX_BACKLOG) || 3;
const PRIORITY = Number(env.MINE_PRIORITY_MICROLAMPORTS) || 20000;
const OUT = 'out';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function loadKey() {
  const raw = clean(env.MINE_KEEPER_KEY);
  if (!raw) return null;
  const bytes = raw.startsWith('[') ? Uint8Array.from(JSON.parse(raw)) : F.b58decode(raw);
  return Keypair.fromSecretKey(bytes);
}
const KEY = loadKey();
const KEEPER = KEY ? KEY.publicKey.toBase58() : clean(env.MINE_KEEPER_PUB) || null;
if (!DRY && !KEY) { console.error('MINE_KEEPER_KEY is not set; refusing to run outside DRY mode.'); process.exit(1); }
const main = new Connection(MAINNET, 'confirmed');

// ---------------------------------------------------------------- RPC helpers with pacing (public RPCs: 40 calls/method/10 s)
async function call(url, body) {
  for (let a = 0; a < 6; a++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (r.status === 429 || r.status >= 500) { await sleep(800 * (a + 1)); continue; }
      return await r.json();
    } catch (e) { if (a === 5) throw e; await sleep(800 * (a + 1)); }
  }
  throw new Error('RPC kept refusing: ' + new URL(url).host);
}
async function rpc(url, method, params) { const j = await call(url, { jsonrpc: '2.0', id: 1, method, params }); if (j.error) throw new Error(`${method}: ${j.error.message}`); return j.result; }
async function batch(url, calls) {
  const out = [];
  for (let i = 0; i < calls.length; i += 20) {
    const part = calls.slice(i, i + 20);
    const j = await call(url, part.map((c, k) => ({ jsonrpc: '2.0', id: k, method: c[0], params: c[1] })));
    (Array.isArray(j) ? j : [j]).sort((a, b) => a.id - b.id).forEach(x => out.push(x.error ? null : x.result));
    await sleep(350);
  }
  return out;
}
async function sigs(url, address, stopBefore, max = 400) {
  const all = []; let before;
  for (let p = 0; p < max; p++) {
    const page = await rpc(url, 'getSignaturesForAddress', [address, { limit: 1000, commitment: 'confirmed', ...(before ? { before } : {}) }]);
    all.push(...page);
    if (page.length < 1000 || (page.length && page[page.length - 1].blockTime < stopBefore)) break;
    before = page[page.length - 1].signature;
    await sleep(260);
  }
  return all;
}

// ---------------------------------------------------------------- mainnet: seals and payouts written by this keeper
async function ledger() {
  const list = await sigs(MAINNET, F.PAYOUT_TAG, 0, 5);
  const seals = [], pays = [];
  for (const s of list) {
    if (s.err) continue;
    for (const t of F.memoTexts(s.memo)) {
      const a = F.parseSeal(t), b = a ? null : F.parsePayout(t);
      if (a) seals.push({ ...a, sig: s.signature }); if (b) pays.push({ ...b, sig: s.signature });
    }
  }
  const txs = await batch(MAINNET, [...seals, ...pays].map(x => ['getTransaction', [x.sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]]));
  const signer = txs.map(t => { try { return t ? F.readTx(Buffer.from(t.transaction[0], 'base64')).signer : null; } catch { return null; } });
  const mine = (x, i) => signer[i] === KEEPER;
  return { seals: seals.filter(mine), pays: pays.filter((x, i) => mine(x, i + seals.length)) };
}

// ---------------------------------------------------------------- testnet: the board of one hour
async function boardOf(e, D, list) {
  const t0 = F.epochStart(e), t1 = t0 + F.EPOCH, proofs = [];
  for (const s of list) {
    if (s.err || !s.blockTime || s.blockTime < t0 || s.blockTime >= t1) continue;
    for (const t of F.memoTexts(s.memo)) { const c = F.checkMemo(t, D); if (c) { proofs.push({ ...c, sig: s.signature }); break; } }
  }
  // full check of a sample per address: the highest-z proofs plus an even spread of the rest
  const by = new Map(); for (const p of proofs) { if (!by.has(p.payout)) by.set(p.payout, []); by.get(p.payout).push(p); }
  const pick = [];
  for (const [addr, ps] of by) {
    const sorted = [...ps].sort((a, b) => b.z - a.z), take = new Set(sorted.slice(0, Math.ceil(SAMPLE / 2)));
    for (let i = 0; take.size < Math.min(SAMPLE, ps.length) && i < 4 * SAMPLE + ps.length; i++) take.add(ps[Math.floor((i * ps.length) / SAMPLE) % ps.length]);
    for (const p of take) pick.push([addr, p]);
  }
  const txs = await batch(TESTNET, pick.map(([, p]) => ['getTransaction', [p.sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]]));
  const voided = new Set();
  txs.forEach((t, i) => {
    const [addr, p] = pick[i];
    if (!t) return;                                                    // pruned or unavailable: no verdict either way
    const v = t.meta && t.meta.err ? { ok: false } : F.verifyProof(F.readTx(Buffer.from(t.transaction[0], 'base64')), D);
    if (!v.ok || v.hash !== p.hash) voided.add(addr);
  });
  const kept = proofs.filter(p => !voided.has(p.payout));
  const rows = F.tally(kept);
  return { e, D, rows, hash: F.boardHash(e, rows), text: F.boardText(e, rows), proofs: rows.reduce((a, r) => a + r.proofs, 0), points: rows.reduce((a, r) => a + r.points, 0), voided: [...voided], checked: pick.length };
}

// ---------------------------------------------------------------- mainnet writes
async function send(ixs, label) {
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY }), ...ixs);
  tx.feePayer = new PublicKey(KEEPER);
  const { blockhash, lastValidBlockHeight } = await main.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  const size = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
  if (DRY) { log(`DRY ${label}: ${ixs.length} instructions, ${size} bytes`); return null; }
  tx.sign(KEY);
  const sig = await main.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
  await main.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  log(`${label}: ${sig}`);
  return sig;
}
const memoIx = text => new TransactionInstruction({ programId: new PublicKey(F.MEMO), keys: [], data: Buffer.from(text) });
const tagIx = () => SystemProgram.transfer({ fromPubkey: new PublicKey(KEEPER), toPubkey: new PublicKey(F.PAYOUT_TAG), lamports: 0 });

async function claimFees() {
  if (CLAIM !== 'pumpportal' || DRY) { log(`claim: ${CLAIM}${DRY ? ' (dry)' : ''}`); return; }
  const r = await fetch('https://pumpportal.fun/api/trade-local', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ publicKey: KEEPER, action: 'collectCreatorFee', priorityFee: 0.000005, pool: 'pump' }) });
  if (r.status !== 200) { log('claim: PumpPortal answered', r.status, (await r.text()).slice(0, 200)); return; }
  const tx = VersionedTransaction.deserialize(new Uint8Array(await r.arrayBuffer()));
  tx.sign([KEY]);
  const sig = await main.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
  await main.confirmTransaction(sig, 'confirmed');
  log('claim:', sig);
}
async function buy(lamports) {
  const q = await (await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=${CA}&amount=${lamports}&slippageBps=${SLIPPAGE}`)).json();
  if (!q || q.error || !q.outAmount) throw new Error('Jupiter quote failed: ' + JSON.stringify(q).slice(0, 200));
  log(`buy: ${lamports / 1e9} SOL → about ${q.outAmount} raw $MINE (impact ${q.priceImpactPct})`);
  if (DRY) return;
  const s = await (await fetch('https://lite-api.jup.ag/swap/v1/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteResponse: q, userPublicKey: KEEPER, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, prioritizationFeeLamports: 'auto' }) })).json();
  if (!s.swapTransaction) throw new Error('Jupiter swap failed: ' + JSON.stringify(s).slice(0, 200));
  const tx = VersionedTransaction.deserialize(Buffer.from(s.swapTransaction, 'base64'));
  tx.sign([KEY]);
  const sig = await main.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
  await main.confirmTransaction(sig, 'confirmed');
  log('buy:', sig);
}

// ---------------------------------------------------------------- the run
async function run() {
  fs.mkdirSync(`${OUT}/boards`, { recursive: true });
  if (!KEEPER) { log('No keeper key or MINE_KEEPER_PUB: computing boards only.'); }
  const now = F.epochOf(Date.now() / 1000), last = now - 1;
  const L = KEEPER ? await ledger() : { seals: [], pays: [] };
  const sealed = new Map(L.seals.map(s => [s.e, s]));
  const newest = L.seals.reduce((a, s) => Math.max(a, s.e), -1);
  const from = Math.max(START ?? last, newest + 1, last - BACKLOG + 1);
  const todo = []; for (let e = from; e <= last; e++) if (!sealed.has(e)) todo.push(e);
  if (env.MINE_FORCE_EPOCH) todo.splice(0, todo.length, Number(env.MINE_FORCE_EPOCH));   // re-run one hour (use with DRY=1)
  const resume = L.seals.filter(s => s.e >= now - 6).filter(s => { const got = new Set(L.pays.filter(p => p.e === s.e).map(p => p.part)); const n = L.pays.find(p => p.e === s.e)?.parts; return BigInt(s.pot) > 0n && (n === undefined || got.size < n); });
  log(`hour ${now} · ${todo.length} to seal · ${resume.length} to resume · ${DRY ? 'DRY' : 'LIVE'} · keeper ${KEEPER || '—'}`);
  const oldest = Math.min(...todo, ...resume.map(s => s.e), last);
  const list = await sigs(TESTNET, F.TAG, F.epochStart(oldest));
  log(`testnet: ${list.length} tag signatures read back to hour ${oldest}`);

  const seals = [...L.seals];
  const boards = [];
  for (const e of todo) {
    const D = F.difficultyFor(e, seals, D0), b = await boardOf(e, D, list);
    b.next = F.retarget(D, b.proofs);
    fs.writeFileSync(`${OUT}/boards/${e}.txt`, b.text);
    log(`board ${e}: D ${D} · ${b.proofs} proofs · ${b.rows.length} miners · ${b.points} points · checked ${b.checked} · voided ${b.voided.length} · next ${b.next} · ${b.hash}`);
    boards.push(b); seals.push({ e, next: b.next });
  }

  // the pot
  let mint = null, decimals = 0, tokenProgram = TOKEN_PROGRAM_ID, potRaw = 0n;
  if (CA && KEEPER) {
    const info = await main.getAccountInfo(new PublicKey(CA));
    tokenProgram = info && info.owner.equals(TOKEN_2022_PROGRAM_ID) ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
    mint = await getMint(main, new PublicKey(CA), 'confirmed', tokenProgram); decimals = mint.decimals;
    if (boards.some(b => b.points > 0)) {
      await claimFees().catch(e => log('claim failed:', e.message));
      const bal = await main.getBalance(new PublicKey(KEEPER), 'confirmed');
      const recipients = new Set(boards.flatMap(b => F.plan(b.rows, 1n << 60n).pays.map(p => p.payout)));
      const atas = [...recipients].map(a => getAssociatedTokenAddressSync(new PublicKey(CA), new PublicKey(a), true, tokenProgram));
      const exist = []; for (let i = 0; i < atas.length; i += 100) exist.push(...(await main.getMultipleAccountsInfo(atas.slice(i, i + 100))));
      const rent = exist.filter(x => !x).length * F.RENT_TOKEN, fees = (boards.length * 2 + Math.ceil(recipients.size / F.BATCH) + 2) * 30000;
      const spend = bal - RESERVE - rent - fees;
      log(`pot: balance ${bal / 1e9} SOL · reserve ${RESERVE / 1e9} · rent for ${exist.filter(x => !x).length} new accounts ${rent / 1e9} · fees ${fees / 1e9} → spend ${Math.max(0, spend) / 1e9}`);
      if (spend >= MIN_POT) await buy(spend).catch(e => log('buy failed:', e.message));
    }
    const src = getAssociatedTokenAddressSync(new PublicKey(CA), new PublicKey(KEEPER), true, tokenProgram);
    const acc = await main.getTokenAccountBalance(src).catch(() => null);
    potRaw = acc ? BigInt(acc.value.amount) : 0n;
    log(`pot: ${potRaw} raw $MINE in the keeper wallet`);
  }
  const minPay = BigInt(clean(env.MINE_MIN_PAYOUT) || (10n ** BigInt(decimals)).toString());
  const paying = boards.filter(b => b.points > 0);
  const share = paying.length ? potRaw / BigInt(paying.length) : 0n;

  // seal, then pay
  for (const b of boards) {
    const pot = b.points > 0 ? share : 0n;
    const memo = F.sealMemo(b.e, { proofs: b.proofs, miners: b.rows.length, points: b.points, pot: pot.toString(), d: b.D, next: b.next, hash: b.hash });
    if (KEEPER) await send([memoIx(memo), tagIx()], `seal ${b.e}`);
    else log(`seal ${b.e} (not sent): ${memo}`);
    if (pot > 0n && mint) await pay(b.e, b.rows, b.hash, pot, minPay, decimals, tokenProgram, new Set());
  }
  for (const s of resume) {
    if (!mint) break;
    const D = s.d, b = await boardOf(s.e, D, list);
    if (b.hash !== s.hash) { log(`resume ${s.e}: board hash changed (${b.hash} vs sealed ${s.hash}); testnet history differs, skipping`); continue; }
    const got = new Set(L.pays.filter(p => p.e === s.e).map(p => p.part));
    if (!F.plan(b.rows, BigInt(s.pot), minPay).pays.length) continue;
    await pay(s.e, b.rows, b.hash, BigInt(s.pot), minPay, decimals, tokenProgram, got);
  }
  fs.writeFileSync(`${OUT}/summary.json`, JSON.stringify({ at: new Date().toISOString(), dry: DRY, keeper: KEEPER, boards: boards.map(({ text, ...b }) => b), resumed: resume.map(s => s.e), pot: potRaw.toString() }, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
}

async function pay(e, rows, hash, pot, minPay, decimals, tokenProgram, done) {
  const pl = F.plan(rows, pot, minPay), parts = F.parts(pl.pays);
  log(`pay ${e}: ${pl.pays.length} recipients in ${parts.length} parts · pot ${pot}`);
  const mintPk = new PublicKey(CA), owner = new PublicKey(KEEPER), src = getAssociatedTokenAddressSync(mintPk, owner, true, tokenProgram);
  for (let k = 0; k < parts.length; k++) {
    if (done.has(k + 1)) continue;
    const ixs = [];
    for (const p of parts[k]) {
      const to = new PublicKey(p.payout), ata = getAssociatedTokenAddressSync(mintPk, to, true, tokenProgram);
      ixs.push(createAssociatedTokenAccountIdempotentInstruction(owner, ata, to, mintPk, tokenProgram));
      ixs.push(createTransferCheckedInstruction(src, mintPk, ata, owner, p.amount, decimals, [], tokenProgram));
    }
    ixs.push(memoIx(F.payoutMemo(e, k + 1, parts.length, hash)), tagIx());
    await send(ixs, `pay ${e} part ${k + 1}/${parts.length}`);
  }
}

run().catch(e => { console.error(e); process.exit(1); });
