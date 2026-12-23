// Every byte of a Solana transaction, labelled. Works for legacy and v0 messages; MINE proofs get their roles named.
import * as F from './minefmt.js';

const C = {
  count: '#8A7FC7', sig: '#9A5BFF', ver: '#7D6BE0', header: '#C3A6FF', key: '#4F8BFF', bh: '#19C9B6',
  ixmeta: '#3DAA6E', sysdata: '#14D98A', memo: '#2F8F6A', lookup: '#666',
};
const ROLE = { [F.TAG]: 'MINE tag', [F.SYSTEM]: 'System program', [F.MEMO]: 'Memo program' };

function cu16(b, p) { let v = 0, s = 0, x, start = p; do { x = b[p++]; v |= (x & 0x7f) << s; s += 7; } while (x & 0x80); return [v, p, start]; }

export function segments(bytes) {
  const b = bytes, out = [], add = (name, group, color, start, end, note = '') => out.push({ name, group, color, start, end, note });
  let [n, p, s0] = cu16(b, 0);
  add('Signature count', 'Signatures', C.count, s0, p, `${n}`);
  for (let i = 0; i < n; i++, p += 64) add(`Signature ${i + 1}`, 'Signatures', C.sig, p, p + 64, F.b58encode(b.subarray(p, p + 64)));
  const v0 = (b[p] & 0x80) !== 0;
  if (v0) { add('Version', 'Header', C.ver, p, p + 1, 'v0'); p++; }
  add('Header', 'Header', C.header, p, p + 3, `${b[p]} signer, ${b[p + 1]} read-only signed, ${b[p + 2]} read-only unsigned`); p += 3;
  let k; [k, p, s0] = cu16(b, p); add('Account count', 'Accounts', C.count, s0, p, `${k}`);
  const keys = [];
  for (let i = 0; i < k; i++, p += 32) { const a = F.b58encode(b.subarray(p, p + 32)); keys.push(a); add(`Account ${i}`, 'Accounts', C.key, p, p + 32, `${a}${ROLE[a] ? ' · ' + ROLE[a] : i === 0 ? ' · signer, fee payer' : ''}`); }
  add('Recent blockhash', 'Blockhash', C.bh, p, p + 32, `${F.b58encode(b.subarray(p, p + 32))} · the challenge`); p += 32;
  let m; [m, p, s0] = cu16(b, p); add('Instruction count', 'Instructions', C.count, s0, p, `${m}`);
  for (let i = 0; i < m; i++) {
    const prog = keys[b[p]], memo = prog === F.MEMO, grp = memo ? 'Memo' : prog === F.SYSTEM ? 'Transfer' : `Instruction ${i + 1}`;
    add(`Program index`, grp, C.ixmeta, p, p + 1, `${b[p]} → ${ROLE[prog] || prog}`); p++;
    let c; [c, p, s0] = cu16(b, p); add('Account index count', grp, C.ixmeta, s0, p, `${c}`);
    if (c) { add('Account indexes', grp, C.ixmeta, p, p + c, [...b.subarray(p, p + c)].join(', ')); p += c; }
    let d; [d, p, s0] = cu16(b, p); add('Data length', grp, C.ixmeta, s0, p, `${d} bytes`);
    const data = b.subarray(p, p + d);
    const note = memo ? new TextDecoder().decode(data) : prog === F.SYSTEM && d === 12 && data[0] === 2 ? `Transfer ${new DataView(data.buffer, data.byteOffset + 4, 8).getBigUint64(0, true)} lamports` : '';
    add('Data', grp, memo ? C.memo : C.sysdata, p, p + d, note); p += d;
  }
  if (v0 && p < b.length) add('Address table lookups', 'Lookups', C.lookup, p, b.length, '');
  return { segs: out, size: b.length, keys };
}

export function render(el, legendEl, bytes) {
  const { segs, size } = segments(bytes);
  const memoSeg = segs.find(s => s.group === 'Memo' && s.name === 'Data');
  let html = '';
  for (let i = 0; i < size; i++) {
    const s = segs.find(x => i >= x.start && i < x.end);
    const isMemo = s === memoSeg, ch = isMemo ? String.fromCharCode(bytes[i]) : bytes[i].toString(16).padStart(2, '0');
    html += `<span data-g="${s ? s.group : ''}" style="background:${s ? s.color : '#333'}" title="${s ? `${s.name} · byte ${i}${s.note ? ' · ' + s.note.replace(/"/g, '') : ''}` : ''}">${ch === ' ' ? '·' : ch.replace(/[<>&]/g, '')}</span>`;
  }
  el.innerHTML = html;
  const groups = [...new Set(segs.map(s => s.group))];
  legendEl.innerHTML = groups.map(g => { const s = segs.find(x => x.group === g && x.name !== 'Signature count' && !x.name.endsWith('count')) || segs.find(x => x.group === g); const n = segs.filter(x => x.group === g).reduce((a, x) => a + x.end - x.start, 0); return `<button type="button" data-g="${g}"><i style="background:${s.color}"></i>${g} · ${n} B</button>`; }).join('');
  legendEl.querySelectorAll('button').forEach(btn => {
    const on = () => { el.classList.add('focus'); legendEl.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === btn)); el.querySelectorAll('span').forEach(x => x.classList.toggle('hl', x.dataset.g === btn.dataset.g)); };
    const off = () => { el.classList.remove('focus'); btn.classList.remove('on'); };
    btn.addEventListener('mouseenter', on); btn.addEventListener('mouseleave', off); btn.addEventListener('focus', on); btn.addEventListener('blur', off);
  });
  return { size, segs };
}
