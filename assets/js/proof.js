// /proof?sig=… : one proof, read from testnet and verified here, every byte labelled, its 64 rounds replayed.
import * as F from './minefmt.js';
import { hex, trace } from './sha.js';
import { rpc, unb64, explorer } from './rpc.js';
import { render as renderTx } from './decoder.js';
import { rounds } from './rounds.js';
import { $, shell, get, fmt, short, copy, zeroHex, params } from './page.js';
import { skel } from './toast.js';

shell();
const q = params().sig || '';
$('#q').value = '';
$('#find').addEventListener('submit', e => { e.preventDefault(); const v = $('#q').value.trim(); if (v) location.href = `/proof?sig=${encodeURIComponent(v)}`; });
if (q) run(q.trim()); else $('#msg').textContent = 'Paste a testnet transaction signature to check it. Every proof on the Live level links here.';

async function run(sig) {
  const msg = $('#msg'); msg.textContent = '';
  $('#out').classList.remove('hide');
  $('#verdicts').innerHTML = ['This browser', 'The API'].map(k => `<div class="vbox"><span>${k}</span><b><i class="sk" style="width:46%;height:24px"></i></b><p><i class="sk" style="width:80%"></i></p></div>`).join('');
  $('#kv').innerHTML = skel(7, [0.16, 0.84]);
  const fail = text => { $('#out').classList.add('hide'); msg.textContent = text; };
  let cfg = null; try { cfg = await get('cfg'); } catch {}
  const url = cfg ? cfg.rpc : F.TESTNET;
  let r;
  try { r = await rpc(url, 'getTransaction', [sig, { encoding: 'base64', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]); }
  catch (e) { fail('Testnet did not answer this browser: ' + e.message); return; }
  if (!r) { fail('Testnet has no transaction with that signature, or it has not confirmed yet.'); return; }
  msg.textContent = '';
  const bytes = unb64(r.transaction[0]), tx = F.readTx(bytes), e = r.blockTime ? F.epochOf(r.blockTime) : null;
  let D = cfg ? cfg.D : F.DIFFICULTY;
  try { if (e !== null) { const b = await get('board', `&e=${e}`); D = b.D; } } catch {}
  const v = r.meta && r.meta.err ? { ok: false, reason: 'the transaction failed on testnet' } : F.verifyProof(tx, D);
  let server = null; try { server = await get('proof', `&sig=${encodeURIComponent(sig)}`); } catch (err) { server = { error: err.message }; }
  const memoIx = tx.ixs.find(ix => ix.program === F.MEMO), text = memoIx ? new TextDecoder().decode(memoIx.data) : null, m = text ? F.parseMemo(text) : null;
  $('#out').classList.remove('hide');
  $('#verdicts').innerHTML = `
    <div class="vbox ${v.ok ? 'ok' : 'no'}"><span>This browser</span><b>${v.ok ? `Valid · ${v.points} point${v.points > 1 ? 's' : ''}` : 'Not a proof'}</b><p>${v.ok ? `${v.z} zero bits, difficulty ${D}. Recomputed here from the raw transaction.` : v.reason || ''}</p></div>
    <div class="vbox ${server && server.ok ? 'ok' : 'no'}"><span>The API</span><b>${server && !server.error ? (server.ok ? 'Valid' : 'Not a proof') : 'No answer'}</b><p>${server && server.error ? server.error : 'The same check, run by the site’s server.'}</p></div>`;
  const rows = [
    ['Signature', `${sig}`], ['Slot', `${fmt(r.slot)}${r.blockTime ? ' · ' + new Date(r.blockTime * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : ''}`],
    ['Round', e === null ? '—' : `${F.roundLabel(e)} · difficulty ${D}`], ['Payout', m ? `<a href="/miner?addr=${m.payout}">${m.payout}</a>` : '—'],
    ['Testnet key', tx.signer || '—'], ['Challenge', F.b58encode(tx.blockhash)], ['Nonce', m ? hex(m.nonce) : '—'],
    ['SHA-256', v.ok ? `<span class="hx">${zeroHex(v.hash, v.z)}</span>` : '—'], ['Memo', text ? text.replace(/</g, '&lt;') : '—'],
    ['Size · fee', `${fmt(bytes.length)} bytes · ${fmt(r.meta ? r.meta.fee : null)} lamports`],
  ];
  $('#kv').innerHTML = rows.map(([k, x]) => `<div class="row"><span>${k}</span><div>${x}</div></div>`).join('');
  const out = renderTx($('#decBytes'), $('#decLegend'), bytes);
  $('#bytesMeta').textContent = `${fmt(out.size)} bytes · ${F.TX_LIMIT - out.size} under the limit`;
  if (m) {
    const seek = $('#rndSeek'), play = $('#rndPlay');
    const R = rounds($('#rndCv'), {
      onStep: st => { seek.value = String(st); $('#rndInfo').textContent = st === 0 ? 'Round 0: the midstate of the challenge and the payout.' : st < 64 ? `Round ${st} of 64` : `Done: this is the proof's hash. ${v.ok ? v.z + ' zero bits.' : ''}`; },
      onPlay: on => { play.textContent = on ? 'Pause' : 'Play'; },
    });
    const dv = new DataView(m.nonce.buffer, m.nonce.byteOffset, 8);
    R.load(trace(tx.blockhash, F.b58decode(m.payout), dv.getUint32(0, true), dv.getUint32(4, true)), D);
    R.play();
    play.addEventListener('click', () => (R.playing ? R.pause() : R.play()));
    seek.addEventListener('input', () => { R.pause(); R.seek(Number(seek.value)); });
    $('#minerLink').href = `/miner?addr=${m.payout}`;
  } else { $('#rnd').classList.add('hide'); $('#minerLink').classList.add('hide'); }
  $('#exLink').href = explorer(sig, 'testnet');
  $('#copyLink').addEventListener('click', e2 => copy(location.href, e2.currentTarget));
  document.title = `MINE — proof ${short(sig, 6)}`;
}
