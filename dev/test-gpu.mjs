// WebGPU miner in headless Chromium (SwiftShader): the self-test, then a short mining run re-checked on the CPU.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--disable-vulkan-surface'] });
const p = await b.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.goto('http://127.0.0.1:8994/404');
const r = await p.evaluate(async () => {
  const { gpuMiner } = await import('/assets/js/gpu.js');
  const { prover, zerosW } = await import('/assets/js/sha.js');
  const t0 = performance.now();
  const g = await gpuMiner();
  const setup = performance.now() - t0;
  const C = crypto.getRandomValues(new Uint8Array(32)), P = crypto.getRandomValues(new Uint8Array(32)), hi = 77;
  const D = 14; g.set(C, P, hi, D);
  let lo = 0, n = 0, hits = [], t1 = performance.now();
  while (performance.now() - t1 < 4000) { const r = await g.run(lo, 64, 16); hits.push(...r.found); lo += r.n; n += r.n; }
  const secs = (performance.now() - t1) / 1000, cpu = prover(C, P);
  const bad = hits.filter(h => zerosW(cpu(h.lo, hi)) !== h.z).length;
  return { setupMs: Math.round(setup), selfTest: g.selfTest, hashes: n, rate: Math.round(n / secs), hits: hits.length, expected: Math.round(n / 2 ** D), bad, adapter: g.adapter };
});
console.log(JSON.stringify(r), errs.length ? errs : '');
await b.close();
