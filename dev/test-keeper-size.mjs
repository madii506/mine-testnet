// The biggest payout transaction the keeper sends must fit Solana's 1,232-byte limit.
import { Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import * as F from '../assets/js/minefmt.js';
for (const prog of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
  const keeper = Keypair.generate(), mint = Keypair.generate().publicKey, src = getAssociatedTokenAddressSync(mint, keeper.publicKey, true, prog);
  const ixs = [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20000 })];
  for (let i = 0; i < F.BATCH; i++) {
    const to = Keypair.generate().publicKey, ata = getAssociatedTokenAddressSync(mint, to, true, prog);
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, ata, to, mint, prog));
    ixs.push(createTransferCheckedInstruction(src, mint, ata, keeper.publicKey, 123456789012n, 6, [], prog));
  }
  ixs.push(new TransactionInstruction({ programId: new PublicKey(F.MEMO), keys: [], data: Buffer.from(F.payoutMemo(499999, 40, 40, 'f'.repeat(64))) }));
  ixs.push(SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: new PublicKey(F.PAYOUT_TAG), lamports: 0 }));
  const tx = new Transaction().add(...ixs); tx.feePayer = keeper.publicKey; tx.recentBlockhash = F.b58encode(new Uint8Array(32).fill(7)); tx.sign(keeper);
  const n = tx.serialize().length;
  const seal = new Transaction().add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20000 }), new TransactionInstruction({ programId: new PublicKey(F.MEMO), keys: [], data: Buffer.from(F.sealMemo(499999, { proofs: 30000, miners: 240, points: 999999, pot: '999999999999999999', d: 40, next: 40, hash: 'f'.repeat(64) })) }), SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: new PublicKey(F.PAYOUT_TAG), lamports: 0 }));
  seal.feePayer = keeper.publicKey; seal.recentBlockhash = tx.recentBlockhash; seal.sign(keeper);
  console.log(prog.equals(TOKEN_PROGRAM_ID) ? 'token' : 'token-2022', 'payout tx', n, 'bytes · seal tx', seal.serialize().length, 'bytes', n <= 1232 ? 'OK' : 'TOO BIG');
}
