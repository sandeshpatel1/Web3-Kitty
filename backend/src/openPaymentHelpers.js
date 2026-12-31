import { formatUnits } from "ethers";

/**
 * Computes a unique integer ERC-20 micro-unit suffix (1..9999) so an incoming
 * transfer from ANY wallet/platform/exchange can be auto-attributed to the right
 * payment request without requiring the sender to pre-link or sign via MetaMask.
 */
export function buildExactUnits(baseUnits, suffix) {
  const b = BigInt(baseUnits);
  const s = BigInt(suffix);
  if (b <= 0n) throw new Error("Amount must be greater than zero");
  if (s < 1n || s > 9999n) throw new Error("Invalid fingerprint suffix");
  return b + s;
}

/**
 * Builds standard EIP-681 ERC-20 payment request URI and cross-platform wallet deep links.
 * Pre-fills network, token contract, treasury recipient, and exact amount in mobile wallets.
 */
export function buildPaymentLinks({ chainId, tokenAddress, treasury, exactUnits, decimals, appUrl = "" }) {
  const cid = Number(chainId);
  const units = BigInt(exactUnits).toString();
  const amount = formatUnits(units, Number(decimals));
  const eip681 = `ethereum:${tokenAddress}@${cid}/transfer?address=${treasury}&uint256=${units}`;
  const metamask = `https://metamask.app.link/send/${tokenAddress}@${cid}/transfer?address=${treasury}&uint256=${units}`;
  // Trust Wallet deep link uses SLIP-44 coin id (966 = Polygon, 60 = Ethereum/EVM)
  const coin = [137, 80002].includes(cid) ? 966 : 60;
  const trustWallet = `https://link.trustwallet.com/send?coin=${coin}&address=${treasury}&token_id=${tokenAddress}&amount=${amount}`;
  const coinbaseWallet = appUrl
    ? `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(appUrl)}`
    : `https://go.cb-w.com/send?address=${treasury}&chainId=${cid}`;

  return {
    amount,
    exactUnits: units,
    eip681,
    metamask,
    trustWallet,
    coinbaseWallet,
  };
}

export function matchTransferLog(parsedLog, reqRow) {
  if (!parsedLog || parsedLog.name !== "Transfer") return false;
  const to = String(parsedLog.args?.to || "").toLowerCase();
  const from = String(parsedLog.args?.from || "").toLowerCase();
  const treasury = String(reqRow.treasury || "").toLowerCase();
  const value = BigInt(parsedLog.args?.value ?? 0n);
  if (to !== treasury || from === treasury) return false;
  return value === BigInt(reqRow.exact_units);
}
