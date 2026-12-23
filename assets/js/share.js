// A share card made in the browser from the miner's own numbers: a 1200 × 675 PNG and a post with the same facts.
const INK = '#F6F3FF', GREEN = '#14F195';
export async function shareCard({ proofs, points, best, rate, payout, D, hour }) {
  await document.fonts.load('700 80px D'); await document.fonts.load('italic 80px S'); await document.fonts.load('600 20px M');
  const W = 1200, H = 675, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(W * 0.68, H * 0.36, 40, W * 0.6, H * 0.5, W * 0.75);
  g.addColorStop(0, '#7451F3'); g.addColorStop(0.45, '#5B3BE6'); g.addColorStop(1, '#22105E');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // stippled grain
  for (let i = 0; i < 2600; i++) { x.globalAlpha = Math.random() * 0.22; x.fillStyle = INK; x.fillRect(Math.random() * W, Math.random() * H, 1.4, 1.4); }
  // the block, dotted, and cubes leaving it
  const bx = 930, by = 330, a = 120, h = a * 0.866;
  const edge = (p, q) => { for (let i = 0; i <= 18; i++) { x.globalAlpha = 0.85; x.fillRect(p[0] + (q[0] - p[0]) * i / 18 - 1, p[1] + (q[1] - p[1]) * i / 18 - 1, 2.4, 2.4); } };
  const T = [bx, by - a], R = [bx + h, by - a / 2], F = [bx, by], L = [bx - h, by - a / 2];
  x.fillStyle = INK; [[T, R], [R, F], [F, L], [L, T], [L, [L[0], L[1] + a]], [F, [F[0], F[1] + a]], [R, [R[0], R[1] + a]], [[L[0], L[1] + a], [F[0], F[1] + a]], [[F[0], F[1] + a], [R[0], R[1] + a]]].forEach(([p, q]) => edge(p, q));
  const cube = (cx, cy, s, col) => { const hh = s * 0.866; x.globalAlpha = 1; x.fillStyle = col; x.beginPath(); x.moveTo(cx, cy - s); x.lineTo(cx + hh, cy - s / 2); x.lineTo(cx, cy); x.lineTo(cx - hh, cy - s / 2); x.fill(); x.fillStyle = 'rgba(0,0,0,.25)'; x.beginPath(); x.moveTo(cx - hh, cy - s / 2); x.lineTo(cx, cy); x.lineTo(cx, cy + s); x.lineTo(cx - hh, cy + s / 2); x.fill(); x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + hh, cy - s / 2); x.lineTo(cx + hh, cy + s / 2); x.lineTo(cx, cy + s); x.fill(); };
  [[1060, 170, 26, GREEN], [1110, 250, 18, '#19D4C0'], [1020, 110, 14, '#4F8BFF'], [1135, 120, 12, GREEN], [990, 205, 20, '#19D4C0']].forEach(v => cube(...v));
  x.globalAlpha = 1;
  // words
  x.fillStyle = INK; x.font = '600 20px M'; x.fillText('MINE · SOLANA TESTNET', 72, 92);
  x.font = '700 78px D'; x.fillText(`${proofs.toLocaleString('en-US')} proof${proofs === 1 ? '' : 's'}`, 72, 210);
  x.font = 'italic 78px S'; x.fillText('mined on testnet.', 72, 292);
  x.font = '600 22px M'; x.fillStyle = 'rgba(246,243,255,.78)';
  const rows = [['BEST HASH', `${best} zero bits`], ['POINTS THIS ROUND', points.toLocaleString('en-US')], ['HASH RATE', rate], ['DIFFICULTY', String(D)]];
  rows.forEach(([k, v], i) => { const yy = 400 + i * 52; x.fillStyle = 'rgba(246,243,255,.55)'; x.font = '600 17px M'; x.fillText(k, 72, yy); x.fillStyle = i === 0 ? GREEN : INK; x.font = '600 26px M'; x.fillText(v, 330, yy); });
  x.fillStyle = 'rgba(246,243,255,.55)'; x.font = '500 17px M'; x.fillText(`paid to ${payout.slice(0, 4)}…${payout.slice(-4)} on mainnet every three minutes · round ${hour}`, 72, 630);
  return new Promise(r => c.toBlob(b => r({ blob: b, url: URL.createObjectURL(b) }), 'image/png'));
}
export function postText({ proofs, best, site }) {
  return `I mined ${proofs} proof${proofs === 1 ? '' : 's'} of $MINE on Solana's testnet from my browser. Best hash: ${best} zero bits.\n\nMine on testnet. Get paid on mainnet.\n${site}`;
}
