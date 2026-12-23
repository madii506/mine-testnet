#!/usr/bin/env node
// MINE reference miner for the command line. No dependencies: Node's own ed25519 signs, worker threads hash with
// the same WebAssembly SIMD module the page uses, and proofs go straight to a testnet RPC.
//
//   node scripts/mine-cli.mjs --payout <mainnet address> [--threads 8] [--rpc https://api.testnet.solana.com]
//                             [--key mine-testnet-key.json] [--difficulty 28 | --api https://<site>/api/mine] [--seconds N]
//
// The key file is a solana-keygen style JSON array (64 bytes). It is created if missing. Fund it with testnet SOL
// at https://faucet.solana.com. It only ever needs testnet SOL; never send it anything on mainnet.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import * as F from '../assets/js/minefmt.js';
import { prover, zerosW, zeros } from '../assets/js/sha.js';
import { loadSimd, simdSupported } from '../assets/js/sha4.js';

const HERE = fileURLToPath(import.meta.url);
if (!isMainThread) {
  // ---------------------------------------------------------------- a hashing thread
  const simd = simdSupported() ? await loadSimd(fs.readFileSync(new URL('../assets/js/sha4.wasm', import.meta.url))) : null;
  let job = null;
  parentPort.on('message', m => { job = m; job.lo = 0; if (simd) simd.set(job.challenge, job.payout, job.hi, job.D); job.run = prover(job.challenge, job.payout); });
  for (;;) {
    if (!job) { await new Promise(r => setTimeout(r, 50)); continue; }
    const j = job, t0 = Date.now(); let n = 0;
    while (Date.now() - t0 < 250 && j === job) {
      if (simd) {
        const r = simd.run(j.lo, 65536);
        for (const f of r.found) if (zerosW(j.run(f.lo, j.hi)) === f.z) parentPort.postMessage({ id: j.id, found: { lo: f.lo, hi: j.hi, z: f.z } });
        j.lo += 65536; n += 65536;
      } else {
        for (let i = 0; i < 8192; i++, j.lo++) { const z = zerosW(j.run(j.lo, j.hi)); if (z >= j.D) parentPort.postMessage({ id: j.id, found: { lo: j.lo, hi: j.hi, z } }); }
        n += 8192;
      }
    }
    parentPort.postMessage({ n });
    await new Promise(r => setImmediate(r));
  }
} else {
  // ---------------------------------------------------------------- the controller
  const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
  const RPC = args.rpc || F.TESTNET, PAYOUT = args.payout, THREADS = Number(args.threads) || Math.max(1, os.cpus().length - 1);
  const KEYFILE = args.key || 'mine-testnet-key.json', SECONDS = Number(args.seconds) || 0;
  if (!F.isAddress(PAYOUT || '')) { console.error('Usage: node scripts/mine-cli.mjs --payout <mainnet address> [--threads N] [--rpc URL] [--key file]'); process.exit(1); }
  const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function rpc(method, params = []) {
    for (let a = 0; a < 5; a++) {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).catch(e => ({ ok: false, status: 0, e }));
      if (r.status === 429 || r.status >= 500 || r.status === 0) { await sleep(700 * (a + 1)); continue; }
      const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
    }
    throw new Error('the RPC keeps refusing');
  }
  // the testnet key: Node's ed25519 from the 32-byte seed
  let secret;
  if (fs.existsSync(KEYFILE)) secret = Uint8Array.from(JSON.parse(fs.readFileSync(KEYFILE, 'utf8')));
  else {
    const seed = crypto.randomBytes(32), pub = pubFromSeed(seed);
    secret = Uint8Array.from([...seed, ...pub]); fs.writeFileSync(KEYFILE, JSON.stringify([...secret]), { mode: 0o600 });
    say(`made a new testnet key in ${KEYFILE}`);
  }
  function pubFromSeed(seed) { return crypto.createPublicKey(priv(seed)).export({ format: 'der', type: 'spki' }).subarray(-32); }
  function priv(seed) { return crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seed)]), format: 'der', type: 'pkcs8' }); }
  const KEY = priv(secret.subarray(0, 32)), MINER = F.b58encode(pubFromSeed(secret.subarray(0, 32)));
  const sign = msg => new Uint8Array(crypto.sign(null, Buffer.from(msg), KEY));
  let D = Number(args.difficulty) || 0;
  if (!D && args.api) { try { D = (await (await fetch(args.api + '?a=cfg')).json()).D; } catch {} }
  if (!D) D = F.DIFFICULTY;
  say(`testnet key ${MINER} · payout ${PAYOUT} · difficulty ${D} · ${THREADS} threads · ${simdSupported() ? 'WebAssembly SIMD' : 'JavaScript'}`);
  // funds
  const T0 = Date.now();
  for (;;) {
    if (SECONDS && Date.now() - T0 > SECONDS * 1000) { say('stopped while waiting for testnet SOL'); process.exit(2); }
    const b = (await rpc('getBalance', [MINER, { commitment: 'confirmed' }])).value;
    if (b >= 2_000_000) { say(`balance ${(b / 1e9).toFixed(4)} testnet SOL`); break; }
    say(`waiting for testnet SOL: open https://faucet.solana.com, choose testnet, paste ${MINER}`);
    await sleep(SECONDS ? 1000 : 10_000);
  }
  // threads and jobs
  const workers = Array.from({ length: THREADS }, () => new Worker(HERE));
  let id = 0, job = null, total = 0, sent = 0, ok = 0, pts = 0;
  const jobs = new Map(), pending = new Map();
  async function challenge() {
    const r = await rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]);
    job = { id: ++id, blockhash: r.value.blockhash, bytes: F.b58decode(r.value.blockhash), t: Date.now() };
    jobs.set(job.id, job); for (const [k, v] of jobs) if (Date.now() - v.t > 120_000) jobs.delete(k);
    const his = crypto.getRandomValues(new Uint32Array(THREADS));
    workers.forEach((w, i) => w.postMessage({ id: job.id, challenge: job.bytes, payout: F.b58decode(PAYOUT), hi: his[i], D }));
  }
  for (const w of workers) w.on('message', async m => {
    if (m.n) { total += m.n; return; }
    const j = jobs.get(m.id); if (!j || Date.now() - j.t > 55_000) return;
    const nonce = F.nonceBytes(m.found.lo, m.found.hi), h = F.proofHash(j.bytes, F.b58decode(PAYOUT), nonce);
    if (zeros(h) !== m.found.z) return;                                   // re-check every result before signing
    const raw = F.proofTx(MINER, j.bytes, F.memoText(PAYOUT, nonce, m.found.z, j.blockhash), sign);
    try {
      const sig = await rpc('sendTransaction', [Buffer.from(raw).toString('base64'), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]);
      sent++; pending.set(sig, { z: m.found.z, points: F.points(m.found.z, D), t: Date.now() });
      say(`proof z=${m.found.z} +${F.points(m.found.z, D)} · ${sig.slice(0, 16)}…`);
    } catch (e) { say('send failed:', e.message.slice(0, 120)); }
  });
  await challenge();
  const t0 = Date.now(); let lastTotal = 0, lastT = Date.now();
  for (let tick = 0; ; tick++) {
    await sleep(1000);
    if (Date.now() - job.t > 30_000) await challenge().catch(e => say('blockhash:', e.message));
    if (pending.size && tick % 3 === 0) {
      const sigs = [...pending.keys()].slice(0, 200), st = await rpc('getSignatureStatuses', [sigs]).catch(() => null);
      if (st) st.value.forEach((s, i) => { const p = pending.get(sigs[i]); if (s && !s.err && s.confirmationStatus) { ok++; pts += p.points; pending.delete(sigs[i]); } else if (s && s.err || Date.now() - p.t > 90_000) pending.delete(sigs[i]); });
    }
    if (tick % 5 === 4) { const rate = (total - lastTotal) / ((Date.now() - lastT) / 1000); lastTotal = total; lastT = Date.now(); say(`${(rate / 1e6).toFixed(2)} MH/s · ${sent} sent · ${ok} confirmed · ${pts} points`); }
    if (SECONDS && Date.now() - t0 > SECONDS * 1000) { say(`done: ${sent} sent, ${ok} confirmed, ${pts} points`); process.exit(0); }
  }
}
