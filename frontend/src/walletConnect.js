const KNOWN_CHAINS = {
  137: {
    chainName: "Polygon PoS",
    nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
    rpcUrls: ["https://polygon.drpc.org", "https://polygon-rpc.com"],
    blockExplorerUrls: ["https://polygonscan.com"],
  },
  80002: {
    chainName: "Polygon Amoy",
    nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
    rpcUrls: ["https://rpc-amoy.polygon.technology", "https://polygon-amoy.drpc.org"],
    blockExplorerUrls: ["https://amoy.polygonscan.com"],
  },
  11155111: {
    chainName: "Sepolia",
    nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
    blockExplorerUrls: ["https://sepolia.etherscan.io"],
  },
};

export function getChainParams(chainId, fallback = {}) {
  const id = Number(chainId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const known = KNOWN_CHAINS[id];
  if (!known) return null;
  return {
    chainId: "0x" + id.toString(16),
    chainName: fallback.chainName || known.chainName,
    nativeCurrency: known.nativeCurrency,
    rpcUrls: known.rpcUrls,
    blockExplorerUrls: fallback.explorer ? [fallback.explorer] : known.blockExplorerUrls,
  };
}

export function getWalletConnectProjectId(cfg, viteEnv) {
  const fromCfg = String(cfg?.walletConnectProjectId || "").trim();
  if (fromCfg) return fromCfg;
  const fromEnv = String(viteEnv?.VITE_WALLETCONNECT_PROJECT_ID || "").trim();
  return fromEnv;
}

let cached = null; // { key, provider }

const defaultLoader = () => import("@walletconnect/ethereum-provider");

export async function connectWalletConnect(
  { projectId, chainId, chainName, explorer, origin },
  loadModule = defaultLoader
) {
  const pid = String(projectId || "").trim();
  if (!pid) {
    throw new Error("WalletConnect is not configured. Set WALLETCONNECT_PROJECT_ID in backend/.env (from cloud.reown.com).");
  }
  const id = Number(chainId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("Invalid network chain ID for WalletConnect.");
  }
  const key = `${pid}:${id}`;
  let provider = cached?.key === key ? cached.provider : null;
  if (!provider) {
    if (cached?.provider) {
      await disconnectWalletConnect();
    }
    const mod = await loadModule();
    const EthereumProvider = mod.EthereumProvider || mod.default?.EthereumProvider || mod.default;
    if (typeof EthereumProvider?.init !== "function") {
      throw new Error("WalletConnect provider failed to load.");
    }
    const params = getChainParams(id, { chainName, explorer });
    const rpcMap = params?.rpcUrls?.[0] ? { [id]: params.rpcUrls[0] } : undefined;
    const siteUrl = origin || (typeof window !== "undefined" ? window.location.origin : "http://localhost:5173");
    provider = await EthereumProvider.init({
      projectId: pid,
      optionalChains: [id],
      optionalMethods: [
        "eth_sendTransaction",
        "personal_sign",
        "wallet_switchEthereumChain",
        "wallet_addEthereumChain",
      ],
      showQrModal: true,
      ...(rpcMap ? { rpcMap } : {}),
      metadata: {
        name: "Circle",
        description: "Peer-to-peer circle payments",
        url: siteUrl,
        icons: [],
      },
    });
    cached = { key, provider };
  }
  if (!provider.session) {
    try {
      await provider.connect({ optionalChains: [id] });
    } catch (error) {
      if (cached?.provider === provider && !provider.session) {
        cached = null;
      }
      throw error;
    }
  }
  return provider;
}

export async function disconnectWalletConnect() {
  const provider = cached?.provider;
  cached = null;
  if (provider?.disconnect) {
    try { await provider.disconnect(); } catch { /* ignore disconnect cleanup errors */ }
  }
}

export function resetWalletConnectCache() {
  cached = null;
}
