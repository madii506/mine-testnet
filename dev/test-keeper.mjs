// The keeper end to end against the local doubles (dev server with MOCK_KEEPER=1 on :8994):
// seal + pay one round, two racing runs (only one may seal), a second run (pays nothing twice), a dry run, the lock tidy.
import * as F from '../assets/js/minefmt.js';
const B = 'http://127.0.0.1:8994';
const j = async (u, o) => (await fetch(B + u, o)).json();
const rpc = async (method, params) => (await j('/rpc/mainnet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).result;
let fails = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// start in a fresh round so the seeded proofs cannot straddle a round boundary
const left = F.epochStart(F.epochOf(Date.now() / 1000) + 1) - Date.now() / 1000;
if (left < 75) { console.log(`waiting ${Math.ceil(left)} s for a fresh round`); await sleep(left * 1000 + 1500); }
const cfg = await j('/api/mine?a=cfg'), keeper = cfg.keeper, e = cfg.e;
ok(!!keeper && !!cfg.ca, `mock keeper ${keeper.slice(0, 6)}… and mint ${cfg.ca.slice(0, 6)}…`);
const seeded = await j('/dev/seed?n=14');
ok(seeded.made === 14 && F.epochOf(Date.now() / 1000) === e, `14 real proofs in round ${e} (${F.roundLabel(e)})`);
await sleep(1200);
const before = await j('/dev/tokens');
const dry = await j(`/dev/keeper?e=${e}&dry=1`);
ok(dry.dry && dry.sealed.includes(e) && dry.lines.some(l => /^DRY seal/.test(l)) && dry.lines.some(l => /^DRY pay .* part 1\//.test(l)), 'dry run builds the seal and the payout parts, sends nothing');
const sizes = dry.lines.map(l => /, (\d+) bytes$/.exec(l)).filter(Boolean).map(m => +m[1]);
ok(sizes.length && Math.max(...sizes) <= F.TX_LIMIT, `every transaction fits: largest ${Math.max(...sizes)} of ${F.TX_LIMIT} bytes`);

// two runs at once: the lock lets exactly one seal and pay
const race = await j(`/dev/keeper?e=${e}&runs=2`);
const sealedBy = race.filter(r => r.sealed.includes(e)).length, lostBy = race.filter(r => r.lost.includes(e)).length;
ok(sealedBy === 1 && lostBy === 1, `racing runs: ${sealedBy} sealed, ${lostBy} refused by the lock`);
const winner = race.find(r => r.sealed.includes(e));
ok(winner.paid.length === 1 && winner.paid[0].sent === winner.paid[0].parts, `winner paid ${winner.paid[0] ? winner.paid[0].recipients : 0} recipients in ${winner.paid[0] ? winner.paid[0].parts : 0} parts`);
ok(!race.some(r => r.error), 'no run errored ' + JSON.stringify(race.map(r => r.error || null)));

// the chain agrees: one seal for the round, every part once, and the tokens moved exactly once
await sleep(16000);                                                                                 // the API's ledger cache
const L = await j('/api/mine?a=ledger');
const seals = L.seals.filter(s => s.e === e), parts = L.payouts.filter(p => p.e === e);
ok(seals.length === 1, `ledger: one seal for round ${e}`);
ok(parts.length === winner.paid[0].parts && new Set(parts.map(p => p.part)).size === parts.length, `ledger: ${parts.length} payout parts, none twice`);
const board = await j(`/api/mine?a=board&e=${e}`);
ok(seals[0] && seals[0].hash === board.hash, 'the sealed board hash equals the API board hash');
const after = await j('/dev/tokens');
const src = Object.keys(before).find(a => BigInt(before[a]) > 0n);
const moved = BigInt(before[src]) - BigInt(after[src]), received = Object.entries(after).filter(([a]) => a !== src).reduce((x, [, v]) => x + BigInt(v), 0n);
ok(moved > 0n && moved === received, `tokens: ${moved} raw left the keeper, ${received} arrived`);
const plan = F.plan(board.rows, BigInt(seals[0].pot), 10n ** 6n);
ok(plan.pays.reduce((x, p) => x + p.amount, 0n) === moved, 'the amounts paid are exactly the published plan');

// a later run: nothing left to seal, nothing paid twice
const again = await j(`/dev/keeper?e=${e}&resume=0`);
ok(!again.sealed.includes(e) && again.resumed.length === 0 && !again.paid.length, 'a second run seals and pays nothing more');
const after2 = await j('/dev/tokens');
ok(after2[src] === after[src], 'keeper token balance unchanged by the second run');

// fifteen minutes on: the round's lock is emptied back into the keeper wallet
const lock = F.addressWithSeed(keeper, F.lockSeed(e), F.SYSTEM);
const held = await rpc('getAccountInfo', [lock, { encoding: 'base64' }]);
ok(held.value && held.value.lamports === F.RENT_SYSTEM, `lock ${lock.slice(0, 6)}… holds ${held.value ? held.value.lamports : 0} lamports`);
const later = await j(`/dev/keeper?e=${e + 5}`);
const gone = await rpc('getAccountInfo', [lock, { encoding: 'base64' }]);
ok(later.reclaimed >= 1 && !gone.value, `tidy: ${later.reclaimed} lock(s) returned; round ${e}'s lock is gone`);
console.log(fails ? `${fails} FAILED` : 'keeper: all ok');
process.exit(fails ? 1 : 0);
