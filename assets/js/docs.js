// docs: live tags, the board recompute, API try buttons, scroll-spy, copy link
import * as F from './minefmt.js';
import { sha256, hex } from './sha.js';
import { palette } from './palette.js';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const say = t => { $('#say').textContent = t; };

// the tags, recomputed here
const p = F.addressWithSeed(F.SYSTEM, 'mine:proofs', F.MEMO), q = F.addressWithSeed(F.SYSTEM, 'mine:payouts', F.MEMO);
const ok = p === $('#tagProofs').textContent && q === $('#tagPayouts').textContent;
$('#derive').textContent = ok ? 'Recomputed in your browser just now: both addresses match sha256(System ‖ seed ‖ Memo).' : 'Recomputed in your browser: the addresses above do not match. Do not trust this page.';
$('#derive').classList.toggle('ok', ok);

// recompute the board
$('#tryBoard button').addEventListener('click', async e => {
  const out = $('#tryBoard .tryout'), b = e.currentTarget;
  b.disabled = true; out.textContent = 'Downloading the full board…';
  try {
    const r = await fetch('/api/mine?a=board&full=1', { cache: 'no-store' }); const j = await r.json();
    if (j.error) throw new Error(j.error);
    const text = F.boardText(j.e, j.rows), mine = hex(sha256(new TextEncoder().encode(text)));
    const same = mine === j.hash;
    out.innerHTML = `Round ${j.e} (${F.roundLabel(j.e)}) · ${j.rows.length} rows · ${j.counted} proofs<br>API hash&nbsp; ${j.hash}<br>your hash ${mine}<br><span class="${same ? 'ok' : 'no'}">${same ? 'MATCH: the board text hashes to the reported value.' : 'MISMATCH'}</span>`;
  } catch (err) { out.textContent = 'The board could not be read: ' + err.message; }
  b.disabled = false;
});

// try buttons
$$('[data-try]').forEach(btn => btn.addEventListener('click', async () => {
  const pre = $('#tryRes'); pre.classList.remove('hide'); pre.textContent = `GET /api/mine?a=${btn.dataset.try} …`;
  const t0 = performance.now();
  try {
    const r = await fetch(`/api/mine?a=${btn.dataset.try}`, { cache: 'no-store' });
    const j = await r.json();
    if (j.rows && j.rows.length > 8) j.rows = [...j.rows.slice(0, 8), `… ${j.rows.length - 8} more`];
    if (j.proofs && j.proofs.length > 6) j.proofs = [...j.proofs.slice(0, 6), `… ${j.proofs.length - 6} more`];
    if (j.rounds && j.rounds.length > 4) j.rounds = [...j.rounds.slice(0, 4), `… ${j.rounds.length - 4} more`];
    if (j.perMinute) j.perMinute = j.perMinute.join(' ');
    pre.textContent = `GET /api/mine?a=${btn.dataset.try}  ${r.status} · ${Math.round(performance.now() - t0)} ms\n\n` + JSON.stringify(j, null, 2);
  } catch (err) { pre.textContent = `GET /api/mine?a=${btn.dataset.try} failed: ${err.message}`; }
}));

// table of contents and scroll-spy
const secs = $$('.doc section'), toc = $('#toc');
secs.forEach(s => { const a = document.createElement('a'); a.href = '#' + s.id; a.textContent = $('.eyebrow', s).textContent.replace(/^\d+[a-z]?\s*\/\s*/, ''); toc.append(a); });
const links = [...$$('.dnav a'), ...$$('#toc a')];
const spy = () => {
  let cur = secs[0];
  for (const s of secs) if (s.getBoundingClientRect().top < 140) cur = s;
  links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + cur.id));
};
addEventListener('scroll', spy, { passive: true }); spy();
$$('.copylink').forEach(b => b.addEventListener('click', () => { const u = location.origin + location.pathname + b.dataset.href; navigator.clipboard && navigator.clipboard.writeText(u).then(() => say('Link copied.')); }));

// ⌘K: every section of the docs, then the pages
{
  const secs = $$('.dnav a[href^="#"]').map((a, i) => ({ group: 'Docs', label: a.textContent.trim(), hint: (document.querySelector(a.getAttribute('href') + ' p') || { textContent: '' }).textContent.trim().slice(0, 48), order: i, run: () => { const el = document.querySelector(a.getAttribute('href')); history.replaceState(null, '', a.getAttribute('href')); el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }));
  const pages = [['/', 'The shaft'], ['/#miner', 'Start mining'], ['/stats', 'Stats'], ['/status', 'Status'], ['/proof', 'Proof explorer'], ['/miner', 'Miner lookup']].map(([href, label], i) => ({ group: 'Pages', label, order: 100 + i, run: () => { location.href = href; } }));
  const pal = palette(() => [...secs, ...pages]);
  $('#palBtn').addEventListener('click', () => pal.open());
}
