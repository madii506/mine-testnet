// Run the keeper once, by hand. The live keeper is api/keeper.js, called by Vercel Cron every three minutes;
// this runs the same code (api/_keeper.js).
//   DRY=1 MINE_KEEPER_PUB=<keeper public key> node scripts/keeper.mjs     rehearse: read, check, build, size, send nothing
import fs from 'node:fs';
import { runKeeper } from '../api/_keeper.js';
const out = await runKeeper({ wait: false });
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/summary.json', JSON.stringify(out, null, 2));
if (out.error) process.exit(1);
