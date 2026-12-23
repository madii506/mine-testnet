# MINE

Mine on Solana's testnet. Get paid on mainnet.

The browser hashes live testnet blockhashes with the miner's mainnet payout address. A hash with enough leading
zero bits is sent as one testnet transaction (a 0-lamport transfer to the proofs tag plus a memo). Every three minutes a
keeper rebuilds the board from those transactions, seals it on mainnet and pays the pot in $MINE by points.
The full specification is on `/docs`.

Live: https://mine-testnet.vercel.app

## Layout

| Path | What |
|---|---|
| `index.html`, `docs.html`, `404.html` | the site (static, no build step) |
| `proof.html`, `miner.html`, `stats.html`, `status.html` | one proof (`?sig=`), one payout address (`?addr=`), the last hour of rounds charted, every dependency probed |
| `assets/js/page.js`, `proof.js`, `miner-page.js`, `stats.js`, `status.js` | the shell and scripts of those four pages (`assets/css/pages.css`) |
| `assets/js/sha.js` | SHA-256 and the 72-byte midstate prover |
| `assets/js/minefmt.js` | the format: tags, memo, transaction builder and reader, verification, board, retarget, payout plan |
| `assets/js/miner.js`, `miner-worker.js` | the browser miner (Web Workers, a testnet key made with tweetnacl) |
| `assets/js/sha4.js`, `sha4.wasm` | WebAssembly SIMD: four nonces per instruction (built by `dev/gen-simd.mjs`) |
| `assets/js/gpu.js` | WebGPU miner: generated WGSL, self-test against the CPU, every hit re-checked |
| `assets/js/live.js`, `stream.js` | testnet websockets (slots, proof logs, the miner's balance) and the live slot stream with leaders |
| `assets/js/decoder.js` | every byte of a transaction, labelled (the Decode button on the Live level) |
| `assets/js/fx.js`, `share.js` | small motion (sparks, magnetic buttons, flashes, FLIP) and the share card |
| `assets/js/rounds.js` | the 64 rounds of one SHA-256 compression, drawn from a real trace (`trace()` in `sha.js`) |
| `assets/js/treemap.js` | the board as a squarified treemap, one block per payout address |
| `assets/js/palette.js`, `toast.js` | the ⌘K command list (paste an address or a signature to open it) and quiet top-right notes plus loading skeletons |
| `scripts/mine-cli.mjs` | the command-line miner (no dependencies) |
| `assets/js/scene.js` | canvas scenes: the pickaxe, the strike, the dust |
| `api/mine.js` | Vercel function: `cfg`, `net`, `feed`, `board`, `proof`, `ledger`, `pot`, `health` — all read from public RPCs |
| `api/_keeper.js`, `api/keeper.js` | the keeper (DRY by default) and its route, called by Vercel Cron every three minutes |
| `scripts/keeper.mjs` | runs the same keeper once by hand (a dry rehearsal) |
| `.github/workflows/keeper.yml` | a manual dry rehearsal of the keeper (sends nothing, needs no secret) |
| `manifest.webmanifest`, `robots.txt` | install metadata and crawler rules |
| `dev/` | local server with testnet and mainnet RPC doubles, tests, screenshots |

## Run locally

```
npm install
PORT=8994 MINE_DIFFICULTY=20 node dev/server.mjs     # open http://127.0.0.1:8994
node dev/test-proof.mjs                              # format tests against web3.js and tweetnacl
node dev/test-keeper-size.mjs                        # the largest payout transaction fits 1,232 bytes
node dev/test-simd.mjs                               # SIMD agrees with the scalar prover on every nonce
node dev/test-gpu.mjs                                # WebGPU self-test and run (headless Chromium, SwiftShader)
node dev/qa.mjs                                      # every page at 1400 and 390: overflow, ids, words, verdicts, MATCH
node dev/flow.mjs                                    # mine → confirm → verify → share card → benchmark → rebuild
node dev/weeks.mjs                                   # palette, round view, lanes, toast, treemap
```

The local server runs the real `api/mine.js` against two RPC doubles that verify signatures, expire blockhashes
after 150 blocks and charge fees. `/dev/fund?a=<address>` stands in for the faucet; `/dev/seed?n=30` mines a few
real proofs from local miners; `MOCK_KEEPER=1` adds a keeper key with SOL, a $MINE mint and a pot on the mainnet double, and
`/dev/keeper?e=<round>` runs the real keeper once against the doubles (`node dev/test-keeper.mjs` tests it end to end).

## Deploy (Vercel)

Import the repository. Environment variables, all optional until launch:

| Variable | Meaning |
|---|---|
| `MINE_CA` | the $MINE mint; the token strip and Buy/Chart links appear when set |
| `MINE_X` | the X account (handle or URL) |
| `MINE_KEEPER_PUB` | the keeper's **public** key; only seals signed by it are shown |
| `MAINNET_RPC` | a mainnet RPC URL (recommended: a private one) |
| `TESTNET_RPC` | a testnet RPC for the API (default `https://api.testnet.solana.com`) |
| `MINE_BROWSER_RPC`, `MINE_BROWSER_WS` | the testnet RPC and websocket the page itself uses (defaults: the public testnet endpoints; must match the CSP in `vercel.json`) |
| `MINE_DIFFICULTY` | the launch difficulty (default 28) |
| `MINE_START_EPOCH` | the first paid round (`floor(unix / 180)`) |

The page talks to `https://api.testnet.solana.com` and `wss://api.testnet.solana.com` directly (blockhashes, proofs,
live slots and proof logs); they are the only external hosts in the page's Content-Security-Policy (`vercel.json`),
which also allows `wasm-unsafe-eval` for the SIMD miner.

## Command-line miner

```
node scripts/mine-cli.mjs --payout <mainnet address> --threads 8 --key mine-testnet-key.json
```

No dependencies. It makes the key file if missing (fund it at faucet.solana.com, testnet).

## The keeper (Vercel Cron, every three minutes)

`vercel.json` schedules `GET /api/keeper` every three minutes (`*/3 * * * *`, Pro plan). Each run reads the round that
closed 25 seconds earlier, seals it on mainnet and pays it. Set by the operator in the Vercel project, never committed:

- `MINE_KEEPER_KEY` (sensitive): the keeper wallet's secret key (base58 or JSON array). Its public key is derived
  from it for the site, so `MINE_KEEPER_PUB` is optional.
- `CRON_SECRET` (sensitive): 16+ random characters. Vercel sends it with every scheduled call; without it the
  route refuses to run a keeper that holds a key.
- `MAINNET_RPC` or `HELIUS_API_KEY`: a mainnet RPC (the public one rate-limits).
- `MINE_CA`, `MINE_CLAIM` (`pumpportal` for a pump.fun coin), `MINE_START_EPOCH`, `MINE_DIFFICULTY`, `MINE_MIN_PAYOUT`.
- `DRY`: leave unset (dry: builds and sizes every transaction, sends nothing) until the first seal should be
  written, then set `0`.

Two runs can never pay the same round: the seal transaction also creates the round's lock account
(`createWithSeed(keeper, "mine:r<round>", System)`), and Solana creates an account only once. Every transaction is
unique (a compute limit drawn per transaction), parts already on chain are never sent again, missing parts are
resumed only once a seal is ten minutes old, and locks are emptied back into the wallet after fifteen minutes.
The response of each run (a summary with every line it logged) is in the Vercel function logs.

`.github/workflows/keeper.yml` is a manual dry rehearsal of the same code: it sends nothing and needs no secret.

Not affiliated with Solana Labs, the Solana Foundation, Anza, toly or ORE.
