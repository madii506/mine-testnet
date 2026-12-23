// Node checks for the MINE format: SHA-256, the midstate prover, proof transactions (decoded by web3.js), verification.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { sha256, prover, zerosW, zeros, hexW, hex } from '../assets/js/sha.js';
import * as F from '../assets/js/minefmt.js';
const require = createRequire(import.meta.url);
const nacl = require('./nacl.cjs');
const web3 = require('/home/claude/l2b/site/node_modules/@solana/web3.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };

for (const n of [0, 1, 55, 56, 63, 64, 65, 72, 119, 128, 1000]) {
  const b = crypto.randomBytes(n);
  ok(hex(sha256(new Uint8Array(b))) === crypto.createHash('sha256').update(b).digest('hex'), 'sha256 len ' + n);
}
for (let t = 0; t < 200; t++) {
  const C = new Uint8Array(crypto.randomBytes(32)), P = new Uint8Array(crypto.randomBytes(32));
  const lo = crypto.randomBytes(4).readUInt32LE(), hi = crypto.randomBytes(4).readUInt32LE();
  const h = prover(C, P)(lo, hi), ref = F.proofHash(C, P, F.nonceBytes(lo, hi));
  ok(hexW(h) === hex(ref), 'prover matches sha256 #' + t);
  ok(zerosW(h) === zeros(ref), 'zeros match #' + t);
}
// mine a real proof at a low difficulty
const D = 14, kp = nacl.sign.keyPair(), miner = F.b58encode(kp.publicKey);
const payout = web3.Keypair.generate().publicKey.toBase58();
const C = new Uint8Array(crypto.randomBytes(32)), run = prover(C, F.b58decode(payout));
let lo = 0, z = 0; const hi = 7;
for (;; lo++) { z = zerosW(run(lo, hi)); if (z >= D) break; }
const memo = F.memoText(payout, F.nonceBytes(lo, hi), z, F.b58encode(C));
const raw = F.proofTx(miner, C, memo, m => nacl.sign.detached(m, kp.secretKey));
console.log('proof found: nonce lo', lo, 'zeros', z, 'tx bytes', raw.length, 'memo', memo);
const tx = web3.Transaction.from(Buffer.from(raw));
ok(tx.verifySignatures(), 'web3.js verifies the signature');
ok(tx.recentBlockhash === F.b58encode(C), 'blockhash');
ok(tx.feePayer.toBase58() === miner, 'fee payer');
const ix0 = tx.instructions[0], ix1 = tx.instructions[1];
ok(ix0.programId.toBase58() === F.SYSTEM && ix0.keys[1].pubkey.toBase58() === F.TAG && ix0.keys[1].isWritable && !ix0.keys[1].isSigner, 'transfer to the tag');
const dec = web3.SystemInstruction.decodeTransfer(ix0);
ok(dec.lamports === 0n || dec.lamports === 0 || Number(dec.lamports) === 0, 'zero lamports');
ok(ix1.programId.toBase58() === F.MEMO && ix1.keys.length === 0 && Buffer.from(ix1.data).toString() === memo, 'memo');
const v = F.verifyProof(F.readTx(raw), D);
ok(v.ok && v.payout === payout && v.z === z && v.points === 2 ** Math.min(z - D, 8), 'verifyProof ' + JSON.stringify(v));
// tampering
const bad = F.readTx(F.proofTx(miner, C, F.memoText(payout, F.nonceBytes(lo + 1, hi), z, F.b58encode(C)), m => nacl.sign.detached(m, kp.secretKey)));
const other = new Uint8Array(crypto.randomBytes(32));
const swapped = F.readTx(F.proofTx(miner, other, memo, m => nacl.sign.detached(m, kp.secretKey)));
ok(!F.verifyProof(swapped, D).ok, 'blockhash swap rejected: ' + F.verifyProof(swapped, D).reason);
ok(F.checkMemo(memo, D) && F.checkMemo(memo, D).z === z, 'light check passes');
ok(F.memoTexts('[3] abc; [' + memo.length + '] ' + memo).pop() === memo, 'memo field parse');
ok(!F.verifyProof(bad, D).ok, 'wrong nonce rejected: ' + F.verifyProof(bad, D).reason);
ok(!F.verifyProof(F.readTx(raw), 40).ok, 'under difficulty rejected');
ok(F.parseMemo('mine:1 ' + payout + ' 00 5') === null, 'bad memo rejected');
ok(F.DIFFICULTY === 28, 'difficulty 28');
// board
const rows = F.tally([{ payout, points: 2, z: 25, hash: 'a' }, { payout, points: 2, z: 25, hash: 'a' }, { payout: miner, points: 1, z: 24, hash: 'b' }]);
ok(rows.length === 2 && rows[0].payout === payout && rows[0].points === 2 && rows[0].proofs === 1, 'tally dedupes');
console.log('tag', F.TAG, 'payout tag', F.PAYOUT_TAG);
ok(new web3.PublicKey(F.TAG).toBase58() === F.TAG, 'tag is a valid key');
const ref = (await web3.PublicKey.createWithSeed(new web3.PublicKey(F.SYSTEM), 'mine:proofs', new web3.PublicKey(F.MEMO))).toBase58();
ok(ref === F.TAG, 'tag equals web3.js createWithSeed');
// retarget and plan
ok(F.retarget(28, 1500) === 28 && F.retarget(28, 6000) === 30 && F.retarget(28, 0) === 26 && F.retarget(40, 1e9) === 40 && F.retarget(28, 1e9) === 31 && F.retarget(29, 375) === 27, 'retarget toward 1,500 proofs a round');
ok(F.difficultyFor(10, [{ e: 8, next: 30 }, { e: 9, next: 27 }, { e: 10, next: 33 }]) === 30 && F.difficultyFor(5, []) === 28, 'difficultyFor: the seal two rounds back');
ok(F.difficultyFor(10, [{ e: 7, next: 29, t: 1 }, { e: 8, next: 30, t: F.epochStart(10) + 5 }]) === 29, 'difficultyFor: a seal written after the round began does not count');
const pl = F.plan([{ payout: 'a', points: 6 }, { payout: 'b', points: 3 }, { payout: 'c', points: 1 }], 1000n, 150n);
ok(pl.pays.length === 2 && pl.pays[0].amount === 666n && pl.pays[1].amount === 333n, 'plan drops dust and re-splits ' + JSON.stringify(pl.pays.map(p => String(p.amount))));
const seal = F.sealMemo(12, { proofs: 5, miners: 2, points: 9, pot: '1000', d: 28, next: 27, hash: 'ab'.repeat(32) });
ok(F.parseSeal(seal).next === 27 && F.parseSeal(seal).pot === '1000', 'seal round trip');
ok(F.parsePayout(F.payoutMemo(12, 1, 3, 'ab'.repeat(32))).parts === 3, 'payout memo round trip');
ok(seal.length < 566, 'seal fits a memo');
console.log(fails ? fails + ' FAILED' : 'all ok');
process.exit(fails ? 1 : 0);
