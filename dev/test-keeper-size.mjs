// The biggest transactions the keeper sends must fit Solana's 1,232-byte limit: a payout part with six transfers,
// and the seal with its lock (createAccountWithSeed), both with the compute-limit and compute-price instructions.
import { Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import * as F from '../assets/js/minefmt.js';
for (const prog of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
  const keeper = Keypair.generate(), mint = Keypair.generate().publicKey, src = getAssociatedTokenAddressSync(mint, keeper.publicKey, true, prog);
  const cu = () => [ComputeBudgetProgram.setComputeUnitLimit({ units: 199999 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20000 })];
  const ixs = cu();
  for (let i = 0; i < F.BATCH; i++) {
    const to = Keypair.generate().publicKey, ata = getAssociatedTokenAddressSync(mint, to, true, prog);
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, ata, to, mint, prog));
    ixs.push(createTransferCheckedInstruction(src, mint, ata, keeper.publicKey, 123456789012n, 6, [], prog));
  }
  ixs.push(new TransactionInstruction({ programId: new PublicKey(F.MEMO), keys: [], data: Buffer.from(F.payoutMemo(99999999, 40, 40, 'f'.repeat(64))) }));
  ixs.push(SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: new PublicKey(F.PAYOUT_TAG), lamports: 0 }));
  const tx = new Transaction().add(...ixs); tx.feePayer = keeper.publicKey; tx.recentBlockhash = F.b58encode(new Uint8Array(32).fill(7)); tx.sign(keeper);
  const n = tx.serialize().length;
  const seed = F.lockSeed(99999999), lock = SystemProgram.createAccountWithSeed({ fromPubkey: keeper.publicKey, basePubkey: keeper.publicKey, seed, newAccountPubkey: new PublicKey(F.addressWithSeed(keeper.publicKey.toBase58(), seed, F.SYSTEM)), lamports: F.RENT_SYSTEM, space: 0, programId: SystemProgram.programId });
  const seal = new Transaction().add(...cu(), lock, new TransactionInstruction({ programId: new PublicKey(F.MEMO), keys: [], data: Buffer.from(F.sealMemo(99999999, { proofs: 999999, miners: 240, points: 9999999, pot: '999999999999999999', d: 40, next: 40, hash: 'f'.repeat(64) })) }), SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: new PublicKey(F.PAYOUT_TAG), lamports: 0 }));
  seal.feePayer = keeper.publicKey; seal.recentBlockhash = tx.recentBlockhash; seal.sign(keeper);
  const m = seal.serialize().length;
  console.log(prog.equals(TOKEN_PROGRAM_ID) ? 'token' : 'token-2022', 'payout tx', n, 'bytes · seal tx with lock', m, 'bytes', n <= 1232 && m <= 1232 ? 'OK' : 'TOO BIG');
  if (n > 1232 || m > 1232) process.exitCode = 1;
}
