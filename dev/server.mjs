// Local server: the static site, the REAL api/mine.js, and two RPC doubles (testnet and mainnet) it talks to.
//   PORT=8994 MINE_DIFFICULTY=20 node dev/server.mjs
//   /dev/fund?a=<address>&sol=1   stands in for faucet.solana.com
//   /dev/seed?n=40               mines n real proofs from a few local miners (low difficulty), for a populated board
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { cluster } from './mockrpc.mjs';
import * as F from '../assets/js/minefmt.js';
import { prover, zerosW } from '../assets/js/sha.js';
import { WebSocketServer } from 'ws';
const require = createRequire(import.meta.url);
const nacl = require('./nacl.cjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8994);
process.env.TESTNET_RPC = `http://127.0.0.1:${PORT}/rpc/testnet`;
process.env.MAINNET_RPC = `http://127.0.0.1:${PORT}/rpc/mainnet`;
process.env.MINE_BROWSER_RPC = '/rpc/testnet';
process.env.MINE_BROWSER_WS = '/ws/testnet';
process.env.MINE_DIFFICULTY ||= '20';
const testnet = cluster('testnet', { airdrop: process.env.MOCK_AIRDROP === '1', version: '3.1.4' });
const mainnet = cluster('mainnet', { slot0: 389_000_000, heightLag: 22_000_000, version: '3.0.11' });
// MOCK_KEEPER=1: a keeper key with SOL on the mainnet double, a $MINE mint, and the keeper's token account holding a pot.
// /dev/keeper runs the REAL keeper (api/_keeper.js) once against the doubles; ?ahead=1 treats the current round as closed.
let keeperKp = null;
if (process.env.MOCK_KEEPER === '1') {
  keeperKp = nacl.sign.keyPair();
  process.env.MINE_KEEPER_PUB = F.b58encode(keeperKp.publicKey);
  process.env.MINE_KEEPER_KEY = F.b58encode(keeperKp.secretKey);
  mainnet.fund(process.env.MINE_KEEPER_PUB, 1_234_000_000);
  const mint = F.b58encode(crypto.randomBytes(32));
  process.env.MINE_CA = mint;
  mainnet.mints.set(mint, { decimals: 6, supply: '1000000000000000', program: F.TOKEN });
  const { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } = await import('@solana/spl-token');
  const { PublicKey } = await import('@solana/web3.js');
  mainnet.tokens.set(getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(process.env.MINE_KEEPER_PUB), true, TOKEN_PROGRAM_ID).toBase58(), 5_000_000_000_000n);
}
const { default: api } = await import('../api/mine.js');
const CSP = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).headers[0].headers[0].value;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.txt': 'text/plain', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function seed(n) {
  const miners = Array.from({ length: 5 }, () => nacl.sign.keyPair());
  const payouts = Array.from({ length: 5 }, () => F.b58encode(crypto.randomBytes(32)));
  const D = Number(process.env.MINE_DIFFICULTY);
  let made = 0;
  for (let i = 0; i < n; i++) {
    const k = i % 5 === 4 ? 0 : i % 5, kp = miners[k], payout = payouts[k], miner = F.b58encode(kp.publicKey);
    if (!testnet.balances.has(miner)) testnet.fund(miner, 1e9);
    const bh = testnet.hashAt(testnet.height()), C = F.b58decode(bh), run = prover(C, F.b58decode(payout));
    const hi = crypto.randomBytes(4).readUInt32LE();
    for (let lo = 0; ; lo++) {
      const z = zerosW(run(lo, hi));
      if (z >= D) { testnet.submit(F.proofTx(miner, C, F.memoText(payout, F.nonceBytes(lo, hi), z, bh), m => nacl.sign.detached(m, kp.secretKey))); made++; break; }
    }
  }
  return { made };
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/rpc/')) {
    const c = u.pathname === '/rpc/testnet' ? testnet : mainnet;
    let body = ''; for await (const ch of req) body += ch;
    const out = await c.handle(JSON.parse(body || '{}'));
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out)); return;
  }
  if (u.pathname === '/dev/fund') { testnet.fund(u.searchParams.get('a'), Math.round(Number(u.searchParams.get('sol') || 1) * 1e9)); res.end('{"ok":true}'); return; }
  if (u.pathname === '/dev/seed') { const r = seed(Number(u.searchParams.get('n') || 30)); res.end(JSON.stringify(r)); return; }
  if (u.pathname === '/dev/tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(Object.fromEntries([...mainnet.tokens].map(([a, v]) => [a, v.toString()])))); return; }
  if (u.pathname === '/dev/keeper') {
    const { runKeeper } = await import('../api/_keeper.js');
    const ahead = Number(u.searchParams.get('ahead') || 0), times = Math.max(1, Number(u.searchParams.get('runs') || 1));
    const env = { ...process.env, DRY: u.searchParams.get('dry') === '1' ? '1' : '0', MINE_GRACE_SECONDS: '1', MINE_RESUME_AFTER: u.searchParams.get('resume') || '600' };
    const at = u.searchParams.has('e') ? F.epochStart(Number(u.searchParams.get('e')) + 1) + 2 : Date.now() / 1000 + ahead * F.EPOCH + 2;   // ?e=N: run as if round N just closed
    const out = await Promise.all(Array.from({ length: times }, () => runKeeper({ env, now: at, wait: false, log: () => {} })));
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(times > 1 ? out : out[0])); return;
  }
  res.setHeader('Content-Security-Policy', CSP);
  if (u.pathname === '/api/mine') {
    req.query = Object.fromEntries(u.searchParams);
    await api(req, res); return;
  }
  if (u.pathname === '/api/keeper') { const { default: k } = await import('../api/keeper.js'); await k(req, res); return; }
  let p = decodeURIComponent(u.pathname);
  if (p === '/') p = '/index.html';
  if (!path.extname(p) && fs.existsSync(path.join(ROOT, p + '.html'))) p += '.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, { 'content-type': TYPES['.html'] }); res.end(fs.existsSync(path.join(ROOT, '404.html')) ? fs.readFileSync(path.join(ROOT, '404.html')) : 'not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
// websocket double: slotSubscribe and logsSubscribe (mentions) on testnet
const wss = new WebSocketServer({ server, path: '/ws/testnet' });
wss.on('connection', ws => {
  const subs = new Map(); let nextId = 100;
  ws.on('message', buf => {
    let m; try { m = JSON.parse(buf); } catch { return; }
    const id = nextId++;
    if (m.method === 'slotSubscribe') subs.set(id, { kind: 'slot' });
    else if (m.method === 'logsSubscribe') subs.set(id, { kind: 'logs', mentions: m.params && m.params[0] && m.params[0].mentions || [] });
    else if (m.method === 'accountSubscribe') subs.set(id, { kind: 'account', address: m.params[0] });
    else return ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } }));
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: id }));
  });
  let last = testnet.slot();
  const tick = setInterval(() => {
    const s = testnet.slot();
    for (; last < s; last++) for (const [id, sub] of subs) if (sub.kind === 'slot') ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'slotNotification', params: { result: { parent: last, root: last - 32, slot: last + 1 }, subscription: id } }));
  }, 100);
  const off = tx => { for (const [id, sub] of subs) if (sub.kind === 'logs' && sub.mentions.some(a => tx.keys.includes(a))) ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'logsNotification', params: { result: { context: { slot: tx.slot }, value: { signature: tx.signature, err: null, logs: tx.logs } }, subscription: id } })); };
  testnet.onTx(off);
  testnet.onBalance((addr, lamports) => { for (const [id, sub] of subs) if (sub.kind === 'account' && sub.address === addr) ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'accountNotification', params: { result: { context: { slot: testnet.slot() }, value: { lamports, owner: '11111111111111111111111111111111', data: ['', 'base64'], executable: false, rentEpoch: 0 } }, subscription: id } })); });
  ws.on('close', () => clearInterval(tick));
});
server.listen(PORT, () => { console.log('MINE dev on', PORT, 'difficulty', process.env.MINE_DIFFICULTY, keeperKp ? 'mock keeper ' + process.env.MINE_KEEPER_PUB : ''); });
