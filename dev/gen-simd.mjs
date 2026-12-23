// Generates the MINE SIMD miner with G interleaved groups of four lanes (G=2: eight nonces per pass).
// Memory layout (bytes):
//   0..31  midstate words (native i32)   32 hi (host u32)   36 D   40 thr0   44 thr1   48 mode (0: D<=32, 1: D>32)
//   64     best h0 (smallest)            68 its nonce lo     128.. found (lo, z) pairs, up to 64
// usage: node gen2.mjs [G] [out.wasm]
import fs from 'node:fs';
import wabtInit from 'wabt';
const G = Number(process.argv[2] || 1), OUT = process.argv[3] || new URL('../assets/js/sha4.wasm', import.meta.url).pathname;
const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const i32 = v => (v | 0);
const splat = v => `(v128.const i32x4 ${i32(v)} ${i32(v)} ${i32(v)} ${i32(v)})`;
const g = n => `(local.get $${n})`;
const rotr = (x, n) => `(v128.or (i32x4.shr_u ${x} (i32.const ${n})) (i32x4.shl ${x} (i32.const ${32 - n})))`;
const xor3 = (a, b, c) => `(v128.xor (v128.xor ${a} ${b}) ${c})`;
const add = (...xs) => xs.reduce((a, b) => `(i32x4.add ${a} ${b})`);
const CONST = { 2: 0x80000000, 15: 576 }; for (let t = 3; t <= 14; t++) CONST[t] = 0;
const isZero = k => k < 16 && CONST[k] === 0;
const names = Array.from({ length: G }, (_, i) => 'ABCD'[i]);
const W = (t, S) => (t < 16 && CONST[t] !== undefined ? splat(CONST[t]) : g('w' + (t % 16) + S));
const s0 = x => `(v128.xor (v128.xor ${rotr(x, 7)} ${rotr(x, 18)}) (i32x4.shr_u ${x} (i32.const 3)))`;
const s1 = x => `(v128.xor (v128.xor ${rotr(x, 17)} ${rotr(x, 19)}) (i32x4.shr_u ${x} (i32.const 10)))`;
const R = Object.fromEntries(names.map(S => [S, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']]));
let body = '';
for (let t = 0; t < 64; t++) {
  for (const S of names) if (t >= 16) {
    const terms = [s1(W(t - 2, S))];
    if (!isZero(t - 7)) terms.push(W(t - 7, S));
    if (!isZero(t - 15)) terms.push(s0(W(t - 15, S)));
    if (!isZero(t - 16)) terms.push(W(t - 16, S));
    body += `(local.set $w${t % 16}${S} ${add(...terms)})\n`;
  }
  for (const S of names) {
    const r = R[S], [a, b, c, d, e, f, gg, h] = r.map(n => g(n + S));
    const wt = t >= 16 ? g('w' + (t % 16) + S) : (CONST[t] === 0 ? null : W(t, S));
    const t1 = [h, xor3(rotr(e, 6), rotr(e, 11), rotr(e, 25)), `(v128.bitselect ${f} ${gg} ${e})`, splat(K[t])];
    if (wt) t1.push(wt);
    body += `(local.set $t1${S} ${add(...t1)})\n`;
    body += `(local.set $t2${S} ${add(xor3(rotr(a, 2), rotr(a, 13), rotr(a, 22)), `(v128.bitselect ${c} ${a} (v128.xor ${a} ${b}))`)})\n`;
    body += `(local.set $${r[3]}${S} (i32x4.add ${d} ${g('t1' + S)}))\n`;
    body += `(local.set $${r[7]}${S} (i32x4.add ${g('t1' + S)} ${g('t2' + S)}))\n`;
    R[S] = [r[7], r[0], r[1], r[2], r[3], r[4], r[5], r[6]];
  }
}
const setup = names.map((S, k) => `
      (local.set $lv${S} (i32x4.add (local.get $lov) (v128.const i32x4 ${4 * k} ${4 * k} ${4 * k} ${4 * k})))
      (local.set $w0${S} (i8x16.shuffle 3 2 1 0 7 6 5 4 11 10 9 8 15 14 13 12 (local.get $lv${S}) (local.get $lv${S})))
      (local.set $w1${S} (local.get $w1c))
      ${['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x, i) => `(local.set $${x}${S} (local.get $m${i}))`).join(' ')}`).join('');
const check = S => `
      (local.set $h0 (i32x4.add (local.get $m0) (local.get $${R[S][0]}${S})))
      (local.set $h1 (i32x4.add (local.get $m1) (local.get $${R[S][1]}${S})))
      (local.set $mask (v128.or (v128.and (i32x4.lt_u (local.get $h0) (local.get $thr0)) (local.get $modeA))
                                (v128.and (v128.and (i32x4.eq (local.get $h0) (v128.const i32x4 0 0 0 0)) (i32x4.lt_u (local.get $h1) (local.get $thr1))) (local.get $modeB))))
      (if (v128.any_true (local.get $mask)) (then
        ${[0, 1, 2, 3].map(l => `(if (i32x4.extract_lane ${l} (local.get $mask)) (then
          (local.set $x0 (i32x4.extract_lane ${l} (local.get $h0))) (local.set $x1 (i32x4.extract_lane ${l} (local.get $h1)))
          (local.set $z (if (result i32) (local.get $x0) (then (i32.clz (local.get $x0))) (else (i32.add (i32.const 32) (i32.clz (local.get $x1))))))
          (if (i32.lt_u (local.get $cnt) (i32.const 64)) (then
            (i32.store offset=128 (i32.shl (local.get $cnt) (i32.const 3)) (i32x4.extract_lane ${l} (local.get $lv${S})))
            (i32.store offset=132 (i32.shl (local.get $cnt) (i32.const 3)) (local.get $z))
            (local.set $cnt (i32.add (local.get $cnt) (i32.const 1)))))))`).join('\n        ')}))
      (local.set $mask (i32x4.lt_u (local.get $h0) (local.get $bestv)))
      (local.set $bestv (v128.bitselect (local.get $h0) (local.get $bestv) (local.get $mask)))
      (local.set $bestlo (v128.bitselect (local.get $lv${S}) (local.get $bestlo) (local.get $mask)))`;
const vlocals = [...names.flatMap(S => [...'abcdefgh'.split(''), 't1', 't2', 'lv', ...Array.from({ length: 16 }, (_, i) => 'w' + i)].map(v => v + S)),
  'm0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'lov', 'h0', 'h1', 'w1c', 'thr0', 'thr1', 'modeA', 'modeB', 'bestv', 'bestlo', 'mask'];
const wat = `(module
  (memory (export "mem") 1)
  (func $bswap (param $x i32) (result i32)
    (i32.or (i32.or (i32.shl (local.get $x) (i32.const 24)) (i32.and (i32.shl (local.get $x) (i32.const 8)) (i32.const 0xff0000)))
            (i32.or (i32.and (i32.shr_u (local.get $x) (i32.const 8)) (i32.const 0xff00)) (i32.shr_u (local.get $x) (i32.const 24)))))
  (func (export "lanes") (result i32) (i32.const ${4 * G}))
  (func (export "run") (param $lo i32) (param $n i32) (result i32)
    (local $i i32) (local $cnt i32) (local $x0 i32) (local $x1 i32) (local $z i32) (local $l i32)
    ${vlocals.map(v => `(local $${v} v128)`).join(' ')}
    ${[0, 1, 2, 3, 4, 5, 6, 7].map(k => `(local.set $m${k} (i32x4.splat (i32.load offset=${k * 4} (i32.const 0))))`).join(' ')}
    (local.set $w1c (i32x4.splat (call $bswap (i32.load offset=32 (i32.const 0)))))
    (local.set $thr0 (i32x4.splat (i32.load offset=40 (i32.const 0))))
    (local.set $thr1 (i32x4.splat (i32.load offset=44 (i32.const 0))))
    (local.set $modeB (i32x4.splat (i32.sub (i32.const 0) (i32.load offset=48 (i32.const 0)))))
    (local.set $modeA (v128.not (local.get $modeB)))
    (local.set $bestv (v128.const i32x4 -1 -1 -1 -1))
    (local.set $lov (i32x4.add (i32x4.splat (local.get $lo)) (v128.const i32x4 0 1 2 3)))
    (local.set $bestlo (local.get $lov))
    (local.set $cnt (i32.const 0))
    (loop $L
      ${setup}
      ${body}
      ${names.map(check).join('\n')}
      (local.set $lov (i32x4.add (local.get $lov) (v128.const i32x4 ${4 * G} ${4 * G} ${4 * G} ${4 * G})))
      (local.set $i (i32.add (local.get $i) (i32.const ${4 * G})))
      (br_if $L (i32.lt_u (local.get $i) (local.get $n))))
    (local.set $x0 (i32x4.extract_lane 0 (local.get $bestv))) (local.set $l (i32x4.extract_lane 0 (local.get $bestlo)))
    ${[1, 2, 3].map(l => `(if (i32.lt_u (i32x4.extract_lane ${l} (local.get $bestv)) (local.get $x0)) (then (local.set $x0 (i32x4.extract_lane ${l} (local.get $bestv))) (local.set $l (i32x4.extract_lane ${l} (local.get $bestlo)))))`).join('\n    ')}
    (i32.store offset=64 (i32.const 0) (local.get $x0))
    (i32.store offset=68 (i32.const 0) (local.get $l))
    (local.get $cnt))
)`;
const wabt = await wabtInit();
const mod = wabt.parseWat('sha4.wat', wat, { simd: true });
mod.validate();
const { buffer } = mod.toBinary({});
fs.writeFileSync(OUT, Buffer.from(buffer));
console.log(`G=${G}: ${4 * G} nonces per pass · wasm ${buffer.length} bytes → ${OUT}`);
