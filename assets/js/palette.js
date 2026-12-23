// The command palette: ⌘K or / opens it. Type to filter; paste an address or a transaction signature to look it up.
import * as F from './minefmt.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function score(q, text) {
  if (!q) return 1;
  q = q.toLowerCase(); text = text.toLowerCase();
  if (text.includes(q)) return 100 - text.indexOf(q);
  let i = 0, s = 0, run = 0;
  for (const ch of text) { if (ch === q[i]) { i++; run++; s += run; } else run = 0; if (i === q.length) return s; }
  return 0;
}
const isSig = s => /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s) && (() => { try { return F.b58decode(s).length === 64; } catch { return false; } })();

export function palette(getCommands) {
  const root = document.createElement('div');
  root.className = 'pal'; root.hidden = true;
  root.innerHTML = `<div class="pal-box" role="dialog" aria-modal="true" aria-label="Commands">
    <input class="pal-in" type="text" spellcheck="false" autocomplete="off" placeholder="Go to, run, or paste an address or signature" aria-label="Command">
    <div class="pal-list" role="listbox"></div>
    <p class="pal-foot"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>↵</kbd> run <kbd>esc</kbd> close</p></div>`;
  document.body.append(root);
  const input = root.querySelector('.pal-in'), list = root.querySelector('.pal-list');
  let items = [], sel = 0, opener = null;
  function build() {
    const q = input.value.trim();
    let cmds = getCommands();
    const extra = [];
    if (F.isAddress(q)) extra.push({ group: 'Look up', label: `Miner ${q.slice(0, 6)}…${q.slice(-6)}`, hint: 'the last hour, round by round', run: () => { location.href = `/miner?addr=${q}`; } });
    if (isSig(q)) extra.push({ group: 'Look up', label: `Proof ${q.slice(0, 8)}…${q.slice(-8)}`, hint: 'verify and decode', run: () => { location.href = `/proof?sig=${q}`; } });
    items = [...extra, ...cmds.map(c => ({ ...c, s: score(q, `${c.group} ${c.label} ${c.hint || ''}`) })).filter(c => extra.length ? c.s > 0 && q.length < 30 : c.s > 0).sort((a, b) => (b.s || 0) - (a.s || 0))].slice(0, 40);
    if (!q) items.sort((a, b) => a.order - b.order);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    let g = null;
    list.innerHTML = items.length ? items.map((c, i) => { const head = c.group !== g ? `<p class="pal-g">${esc(c.group)}</p>` : ''; g = c.group; return `${head}<button type="button" role="option" class="pal-i${i === sel ? ' on' : ''}" data-i="${i}" aria-selected="${i === sel}"><span>${esc(c.label)}</span>${c.hint ? `<em>${esc(c.hint)}</em>` : ''}${c.key ? `<kbd>${esc(c.key)}</kbd>` : ''}</button>`; }).join('') : '<p class="pal-empty">Nothing matches. Paste a Solana address or a transaction signature to look it up.</p>';
  }
  function open() { opener = document.activeElement; root.hidden = false; input.value = ''; sel = 0; build(); requestAnimationFrame(() => { root.classList.add('on'); input.focus(); }); }
  function close() { root.classList.remove('on'); setTimeout(() => { root.hidden = true; }, 160); if (opener && opener.focus) opener.focus(); }
  function runAt(i) { const c = items[i]; if (!c) return; close(); setTimeout(() => c.run(), 60); }
  input.addEventListener('input', () => { sel = 0; build(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); build(); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); build(); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); runAt(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  list.addEventListener('click', e => { const b = e.target.closest('.pal-i'); if (b) runAt(Number(b.dataset.i)); });
  root.addEventListener('mousedown', e => { if (e.target === root) close(); });
  addEventListener('keydown', e => {
    const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); root.hidden ? open() : close(); return; }
    if (!root.hidden || typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); open(); return; }
    const c = getCommands().find(x => x.key && x.key.toLowerCase() === e.key.toLowerCase());
    if (c) { e.preventDefault(); c.run(); }
  });
  return { open, close };
}
