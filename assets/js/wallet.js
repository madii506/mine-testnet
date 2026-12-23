// Reads a public address from an installed Solana wallet (Wallet Standard). Nothing is ever signed with it:
// the mainnet wallet only receives payouts. Mining is signed by a separate testnet key made in this browser.
const found = new Map();
const api = {
  register(...ws) {
    for (const w of ws) {
      const solana = (w.chains || []).some(c => String(c).startsWith('solana:'));
      if (solana && w.features && w.features['standard:connect'] && !found.has(w.name)) found.set(w.name, w);
    }
    listeners.forEach(f => f());
    return () => {};
  },
  get: () => [...found.values()],
  on: () => () => {},
};
const listeners = new Set();
try { window.addEventListener('wallet-standard:register-wallet', ({ detail }) => { try { detail(api); } catch {} }); } catch {}
try { window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api })); } catch {}

export const wallets = () => api.get();
export const onWallets = f => { listeners.add(f); return () => listeners.delete(f); };
export async function addressFrom(w) {
  const r = await w.features['standard:connect'].connect();
  const acc = (r && r.accounts && r.accounts[0]) || (w.accounts && w.accounts[0]);
  if (!acc) throw new Error('The wallet returned no account.');
  return acc.address;
}
