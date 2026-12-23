// The SIMD miner must agree with the scalar prover on every nonce, and should be faster.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { prover, zerosW } from '../assets/js/sha.js';
import { loadSimd, simdSupported } from '../assets/js/sha4.js';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
ok(simdSupported(), 'SIMD detected');
const S = await loadSimd(fs.readFileSync(new URL('../assets/js/sha4.wasm', import.meta.url)));
for (const D of [8, 12, 31, 32, 33]) {
  for (let t = 0; t < 4; t++) {
    const C = new Uint8Array(crypto.randomBytes(32)), P = new Uint8Array(crypto.randomBytes(32)), hi = crypto.randomBytes(4).readUInt32LE();
    const lo0 = crypto.randomBytes(4).readUInt32LE() & 0x7ffffff0, n = 4096; // multiple of 8
    S.set(C, P, hi, D);
    const r = S.run(lo0, n), run = prover(C, P);
    const want = []; let minH0 = 0xffffffff, minLo = 0;
    for (let i = 0; i < n; i++) {
      const h = run(lo0 + i, hi), z = zerosW(h);
      if (z >= D) want.push({ lo: lo0 + i, z });
      if ((h[0] >>> 0) < minH0) { minH0 = h[0] >>> 0; minLo = lo0 + i; }
    }
    const got = r.found.sort((a, b) => a.lo - b.lo);
    ok(JSON.stringify(got.slice(0, 64)) === JSON.stringify(want.slice(0, 64)), `D=${D} found ${got.length} vs ${want.length}`);
    ok(r.bestH0 === minH0 && r.bestLo === minLo, `D=${D} best ${r.bestH0}/${r.bestLo} vs ${minH0}/${minLo}`);
  }
}
// speed
const C = new Uint8Array(32).fill(3), P = new Uint8Array(32).fill(5);
S.set(C, P, 9, 40);
let n = 0, t0 = performance.now();
while (performance.now() - t0 < 2000) { S.run(n, 65536); n += 65536; }
const simd = n / ((performance.now() - t0) / 1000);
const run = prover(C, P); n = 0; t0 = performance.now();
while (performance.now() - t0 < 2000) { for (let i = 0; i < 65536; i++) zerosW(run(n++, 9)); }
const js = n / ((performance.now() - t0) / 1000);
console.log(`SIMD ${(simd / 1e6).toFixed(2)} MH/s · JS ${(js / 1e6).toFixed(2)} MH/s · ${(simd / js).toFixed(1)}x`);
console.log(fails ? fails + ' FAILED' : 'all ok');
process.exit(fails ? 1 : 0);
