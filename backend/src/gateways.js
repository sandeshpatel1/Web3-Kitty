import { ethers } from "ethers";
import { query } from "./db.js";
import { encryptSecret, decryptSecret } from "./secrets.js";
import {
  isValidTreasuryForAdapter,
  sanitizePublicGateway,
  sanitizeAdminGateway,
  shouldExecuteRotationImmediately,
} from "./gatewayHelpers.js";

export {
  isValidTreasuryForAdapter,
  sanitizePublicGateway,
  sanitizeAdminGateway,
  shouldExecuteRotationImmediately,
};

const ERC20_META = [
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
];

const sseClients = new Set();
const providerPool = new Map(); // `${chainId}:${rpcUrl}` -> JsonRpcProvider
let cache = null; // { version, state, gateways, fetchedAt }

export function subscribeConfigEvents(res) {
  sseClients.add(res);
  return () => sseClients.delete(res);
}

export function broadcastConfigChange(payload) {
  const data = `event: config\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try { res.write(data); } catch { sseClients.delete(res); }
  }
}

export function invalidateGatewayCache() {
  cache = null;
}

export function getFreshProvider(rpcUrl, chainId) {
  if (!rpcUrl) return null;
  const key = `${chainId}:${rpcUrl}`;
  if (!providerPool.has(key)) {
    const p = new ethers.JsonRpcProvider(rpcUrl, Number(chainId), {
      staticNetwork: true,
      cacheTimeout: -1, // disable stale block caching so confirmations update immediately
    });
    providerPool.set(key, p);
  }
  return providerPool.get(key);
}

export function getGatewayRpcUrl(row) {
  if (row?.rpc_url_enc) {
    try { return decryptSecret(row.rpc_url_enc); } catch { return ""; }
  }
  return process.env.CHAIN_RPC_URL || "";
}

export async function recordSecurityEvent(req, action, gatewayKey = null, beforeObj = null, afterObj = null) {
  try {
    await query(
      `INSERT INTO admin_security_events(actor_id,action,gateway_key,before_json,after_json,ip,user_agent)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        req?.user?.sub || null,
        String(action).slice(0, 64),
        gatewayKey ? String(gatewayKey).slice(0, 40) : null,
        beforeObj == null ? null : JSON.stringify(beforeObj),
        afterObj == null ? null : JSON.stringify(afterObj),
        req?.ip || null,
        String(req?.headers?.["user-agent"] || "").slice(0, 255) || null,
      ]
    );
  } catch { /* never crash primary flow on audit write issue */ }
}

export async function bumpConfigVersion(reasonPayload = {}) {
  const { rows: [st] } = await query(
    `UPDATE platform_state SET config_version = config_version + 1, updated_at = SYSUTCDATETIME()
     OUTPUT INSERTED.config_version, INSERTED.paused_all WHERE id = 1`
  );
  invalidateGatewayCache();
  const payload = {
    configVersion: Number(st?.config_version || 1),
    pausedAll: !!st?.paused_all,
    at: new Date().toISOString(),
    ...reasonPayload,
  };
  broadcastConfigChange(payload);
  return payload;
}

export async function seedGateways(env = process.env) {
  const existing = (await query("SELECT COUNT(*) AS n FROM payment_gateways")).rows[0]?.n || 0;
  if (Number(existing) > 0) return;

  const chainId = Number(env.CHAIN_ID || 80002);
  const key = chainId === 137 ? "polygon-usdc" : chainId === 31337 ? "local-evm-usdc" : chainId === 11155111 ? "sepolia-musdc" : "amoy-usdc";
  const isTestnet = chainId !== 137;
  const treasury = ethers.isAddress(env.TREASURY_ADDRESS || "") ? env.TREASURY_ADDRESS : null;
  const rpcEnc = env.CHAIN_RPC_URL ? encryptSecret(env.CHAIN_RPC_URL, env) : null;

  await query(
    `INSERT INTO payment_gateways(
      gateway_key,adapter_type,display_name,enabled,is_default,is_testnet,
      chain_id,token_address,token_symbol,token_decimals,min_confirmations,
      active_treasury,treasury_version,rate_paise,kyc_required,rpc_url_enc,explorer_url,sort_order
    ) VALUES($1,'evm_erc20',$2,$3,1,$4,$5,$6,$7,$8,$9,$10,1,$11,$12,$13,$14,1)`,
    [
      key,
      env.CHAIN_NAME || (chainId === 137 ? "Polygon PoS" : chainId === 31337 ? "Local EVM (Amoy Replica)" : "Polygon Amoy"),
      treasury && env.TOKEN_ADDRESS ? 1 : 0,
      isTestnet ? 1 : 0,
      chainId,
      env.TOKEN_ADDRESS || null,
      env.TOKEN_SYMBOL || "USDC",
      Number(env.TOKEN_DECIMALS || 6),
      Number(env.MIN_CONFIRMATIONS || (isTestnet ? 3 : 128)),
      treasury,
      env.WALLET_RATE_PAISE ? Number(env.WALLET_RATE_PAISE) : (isTestnet ? 10000 : null),
      env.REQUIRE_KYC_FOR_CRYPTO === "1" ? 1 : 0,
      rpcEnc,
      env.EXPLORER_URL || (chainId === 137 ? "https://polygonscan.com" : "https://amoy.polygonscan.com"),
    ]
  );

  if (treasury) {
    await query(
      `INSERT INTO treasury_versions(gateway_key,version,address,reason)
       VALUES($1,1,$2,'Initial seed from backend/.env')`,
      [key, treasury]
    );
  }

  // Seed Polygon PoS / Amoy companion & optional rails as ready-to-configure templates
  const templates = [
    ...(key !== "polygon-usdc" ? [{
      key: "polygon-usdc", type: "evm_erc20", name: "Polygon PoS", testnet: 0, chainId: 137,
      token: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", symbol: "USDC", decimals: 6, conf: 128,
      explorer: "https://polygonscan.com", order: 2,
    }] : []),
    ...(key !== "amoy-usdc" ? [{
      key: "amoy-usdc", type: "evm_erc20", name: "Polygon Amoy", testnet: 1, chainId: 80002,
      token: "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582", symbol: "USDC", decimals: 6, conf: 3,
      explorer: "https://amoy.polygonscan.com", order: 3,
    }] : []),
    {
      key: "ton-native", type: "ton_native", name: "TON Network", testnet: env.TON_NETWORK === "mainnet" ? 0 : 1,
      chainId: null, token: null, symbol: "TON", decimals: 9, conf: 1,
      treasury: env.TON_TREASURY_ADDRESS || null,
      rate: env.TON_RATE_PAISE ? Number(env.TON_RATE_PAISE) : null,
      explorer: "https://tonscan.org", order: 4,
    },
    {
      key: "binance-pay", type: "binance_pay", name: "Binance Pay", testnet: 0,
      chainId: null, token: null, symbol: "USDT", decimals: 2, conf: 1,
      treasury: null,
      rate: env.BINANCE_RATE_PAISE ? Number(env.BINANCE_RATE_PAISE) : null,
      explorer: "", order: 5,
    },
  ];

  for (const t of templates) {
    await query(
      `IF NOT EXISTS(SELECT 1 FROM payment_gateways WHERE gateway_key=$1)
       INSERT INTO payment_gateways(
         gateway_key,adapter_type,display_name,enabled,is_default,is_testnet,
         chain_id,token_address,token_symbol,token_decimals,min_confirmations,
         active_treasury,treasury_version,rate_paise,kyc_required,explorer_url,sort_order
       ) VALUES($1,$2,$3,0,0,$4,$5,$6,$7,$8,$9,$10,1,$11,0,$12,$13)`,
      [t.key, t.type, t.name, t.testnet, t.chainId, t.token, t.symbol, t.decimals, t.conf, t.treasury || null, t.rate || null, t.explorer, t.order]
    );
  }
}

export async function loadRegistryState(force = false) {
  if (!force && cache && Date.now() - cache.fetchedAt < 5000) return cache;
  const [{ rows: [state] }, { rows: gateways }] = await Promise.all([
    query("SELECT config_version, paused_all, updated_at FROM platform_state WHERE id=1"),
    query("SELECT * FROM payment_gateways ORDER BY is_default DESC, sort_order ASC, gateway_key ASC"),
  ]);
  cache = {
    version: Number(state?.config_version || 1),
    pausedAll: !!state?.paused_all,
    gateways,
    fetchedAt: Date.now(),
  };
  return cache;
}

export async function getGatewayByKey(key) {
  const { gateways } = await loadRegistryState();
  return gateways.find(g => g.gateway_key === key) || null;
}

export async function getActiveDefaultEvmGateway() {
  const { pausedAll, gateways } = await loadRegistryState();
  const evm = gateways.filter(g => g.adapter_type === "evm_erc20");
  const picked = evm.find(g => g.is_default && g.enabled) || evm.find(g => g.is_default) || evm.find(g => g.enabled) || evm[0] || null;
  return { gateway: picked, pausedAll };
}

export async function checkGatewayHealth(row) {
  if (row.adapter_type !== "evm_erc20") {
    return {
      healthy: !!row.enabled,
      status: row.enabled ? "configured" : "disabled",
      tokenBalance: null,
      nativeBalance: null,
      block: null,
      latencyMs: null,
    };
  }
  const rpcUrl = getGatewayRpcUrl(row);
  if (!rpcUrl || !row.token_address || !row.active_treasury) {
    return { healthy: false, status: "unconfigured", error: "Missing RPC URL, token, or treasury address" };
  }
  const start = Date.now();
  try {
    const provider = getFreshProvider(rpcUrl, row.chain_id);
    const block = await provider.getBlockNumber();
    const erc = new ethers.Contract(row.token_address, ERC20_META, provider);
    const [rawToken, rawNative] = await Promise.all([
      erc.balanceOf(row.active_treasury, { blockTag: block }),
      provider.getBalance(row.active_treasury, block),
    ]);
    return {
      healthy: true,
      status: "online",
      block,
      latencyMs: Date.now() - start,
      tokenBalance: ethers.formatUnits(rawToken, Number(row.token_decimals)),
      nativeBalance: ethers.formatEther(rawNative),
      nativeSymbol: [137, 80002].includes(Number(row.chain_id)) ? "POL" : "ETH",
    };
  } catch (e) {
    return {
      healthy: false,
      status: "unreachable",
      latencyMs: Date.now() - start,
      error: e.shortMessage || e.message || "RPC error",
    };
  }
}

export async function validateEvmGatewayLive({ rpcUrl, chainId, tokenAddress }) {
  const provider = new ethers.JsonRpcProvider(rpcUrl, Number(chainId), { staticNetwork: true, cacheTimeout: -1 });
  try {
    const net = await provider.getNetwork();
    if (Number(net.chainId) !== Number(chainId)) {
      throw new Error(`RPC returned chain ${net.chainId}, expected ${chainId}`);
    }
    const erc = new ethers.Contract(tokenAddress, ERC20_META, provider);
    const [symbol, decimals, block] = await Promise.all([
      erc.symbol(),
      erc.decimals(),
      provider.getBlockNumber(),
    ]);
    return { symbol: String(symbol), decimals: Number(decimals), block };
  } finally {
    try { provider.destroy(); } catch { /* ignore */ }
  }
}

export async function buildPublicCryptoConfig(userId) {
  const { version, pausedAll, gateways } = await loadRegistryState();
  const { gateway: active } = await getActiveDefaultEvmGateway();

  const kycGateEnv = process.env.REQUIRE_KYC_FOR_CRYPTO === "1";
  const kycRequired = kycGateEnv || !!active?.kyc_required;
  let needsKyc = false;
  if (kycRequired && userId) {
    const { rows: [u] } = await query("SELECT kyc_status FROM users WHERE id=$1", [userId]);
    needsKyc = u?.kyc_status !== "verified";
  }

  const treasury = active?.active_treasury || process.env.TREASURY_ADDRESS || "";
  const token = active?.token_address || process.env.TOKEN_ADDRESS || "";
  const chainId = Number(active?.chain_id || process.env.CHAIN_ID || 80002);
  const enabled = !pausedAll && !!active?.enabled && ethers.isAddress(treasury) && ethers.isAddress(token) && treasury !== ethers.ZeroAddress;
  const testToken = chainId === 31337 ? true : process.env.TEST_TOKEN === "1";

  return {
    configVersion: version,
    pausedAll,
    gatewayKey: active?.gateway_key || null,
    treasuryVersion: Number(active?.treasury_version || 1),
    needsKyc,
    exchangeEnabled: enabled && !testToken && ![80002, 11155111, 31337].includes(chainId),
    minConf: Number(active?.min_confirmations || process.env.MIN_CONFIRMATIONS || 3),
    enabled,
    chainId,
    chainName: active?.display_name || process.env.CHAIN_NAME || "Polygon Amoy",
    token,
    treasury,
    decimals: Number(active?.token_decimals || process.env.TOKEN_DECIMALS || 6),
    symbol: active?.token_symbol || process.env.TOKEN_SYMBOL || "USDC",
    explorer: (active?.explorer_url || process.env.EXPLORER_URL || "https://amoy.polygonscan.com").replace(/\/$/, ""),
    testToken,
    walletConnectProjectId: (process.env.WALLETCONNECT_PROJECT_ID || "").trim(),
    gateways: gateways.filter(g => g.enabled && !pausedAll).map(sanitizePublicGateway),
  };
}
