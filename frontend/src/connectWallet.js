import { getChainParams } from "./walletConnect.js";

// Ask extensions directly in case another wallet owns window.ethereum.
export function findWallet(browser) {
  let metamask;
  function announced({ detail }) {
    if (detail?.info?.rdns === "io.metamask" && typeof detail.provider?.request === "function") {
      metamask = detail.provider;
    }
  }
  browser.addEventListener("eip6963:announceProvider", announced);
  try {
    browser.dispatchEvent(new Event("eip6963:requestProvider"));
  } finally {
    browser.removeEventListener("eip6963:announceProvider", announced);
  }
  return metamask ?? browser.ethereum?.providers?.find(p => p?.isMetaMask) ?? browser.ethereum;
}

async function request(provider, method, params = []) {
  const interactive = method === "eth_requestAccounts" || method === "wallet_switchEthereumChain";
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(interactive
        ? "Wallet request timed out. Open your wallet, resolve any pending request and try again."
        : "Wallet is not responding. Restart the wallet extension and reload this page."
      )), interactive ? 60000 : 8000);
    });
    return await Promise.race([provider.request({ method, params }), timeout]);
  } catch (error) {
    const code = error?.code;
    let message = error?.message || String(error);
    if (code === 4001) message = "You rejected the request in your wallet.";
    if (code === -32002) message = "A request is already pending. Open your wallet and resolve it before retrying.";
    if (code === 4900) message = "Wallet disconnected. Reopen the extension and reload this page.";
    if (error?.cause?.message) message += " — " + error.cause.message;
    const label = code == null ? method : `${method} (${code})`;
    throw new Error(`${label} failed. ${message}`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

export async function connectWallet(provider, { chainId, chainName, explorer }) {
  if (typeof provider?.request !== "function") throw new Error("No wallet detected. Enable MetaMask or another EVM wallet, allow site access and reload this page.");

  let accounts = await request(provider, "eth_accounts");
  if (!accounts?.length) accounts = await request(provider, "eth_requestAccounts");
  if (!accounts?.[0]) throw new Error("Unlock your wallet and select an account.");

  if (Number(await request(provider, "eth_chainId")) !== chainId) {
    const targetHex = "0x" + chainId.toString(16);
    const guidance = `Switch your wallet to ${chainName} (chain ${chainId}) and connect again.`;
    try {
      await request(provider, "wallet_switchEthereumChain", [{ chainId: targetHex }]);
    } catch (error) {
      const code = error.cause?.code;
      if (code === 4902) {
        const params = getChainParams(chainId, { chainName, explorer });
        if (!params) throw new Error(`${error.message} ${guidance}`, { cause: error });
        try {
          await request(provider, "wallet_addEthereumChain", [params]);
          await request(provider, "wallet_switchEthereumChain", [{ chainId: targetHex }]);
        } catch (addError) {
          throw new Error(`${addError.message} ${guidance}`, { cause: addError });
        }
      } else if ([4200, -32601].includes(code)) {
        throw new Error(`${error.message} ${guidance}`, { cause: error });
      } else {
        throw error;
      }
    }
    if (Number(await request(provider, "eth_chainId")) !== chainId) throw new Error(guidance);
  }
  return accounts[0].toLowerCase();
}
