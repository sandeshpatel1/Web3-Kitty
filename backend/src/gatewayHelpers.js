import { ethers } from "ethers";
import { maskSecret } from "./secrets.js";

export function isValidTreasuryForAdapter(adapterType, address) {
  const a = String(address || "").trim();
  if (!a) return false;
  if (adapterType === "evm_erc20") {
    return /^0x[0-9a-fA-F]{40}$/.test(a) && a.toLowerCase() !== ethers.ZeroAddress.toLowerCase();
  }
  if (adapterType === "ton_native") {
    return a.length >= 40 && a.length <= 68;
  }
  if (adapterType === "binance_pay") {
    return a.length >= 3 && a.length <= 120;
  }
  return a.length >= 10 && a.length <= 120;
}

export function sanitizePublicGateway(row) {
  return {
    gatewayKey: row.gateway_key,
    adapterType: row.adapter_type,
    displayName: row.display_name,
    enabled: !!row.enabled,
    isDefault: !!row.is_default,
    isTestnet: !!row.is_testnet,
    chainId: row.chain_id == null ? null : Number(row.chain_id),
    tokenAddress: row.token_address || "",
    tokenSymbol: row.token_symbol,
    tokenDecimals: Number(row.token_decimals),
    minConfirmations: Number(row.min_confirmations),
    treasury: row.active_treasury || "",
    treasuryVersion: Number(row.treasury_version || 1),
    ratePaise: row.rate_paise == null ? null : Number(row.rate_paise),
    kycRequired: !!row.kyc_required,
    minUnits: String(row.min_units ?? "1"),
    maxUnits: String(row.max_units ?? "9000000000000000000"),
    explorerUrl: (row.explorer_url || "").replace(/\/$/, ""),
    sortOrder: Number(row.sort_order ?? 10),
  };
}

export function sanitizeAdminGateway(row) {
  return {
    ...sanitizePublicGateway(row),
    hasRpcUrl: !!row.rpc_url_enc,
    rpcMasked: maskSecret(row.rpc_url_enc),
    hasSecrets: !!row.secret_json_enc,
    secretsMasked: maskSecret(row.secret_json_enc),
    updatedAt: row.updated_at,
  };
}

export function shouldExecuteRotationImmediately(gatewayRow) {
  // Testnets allow immediate activation for fast testing (still step-up authenticated + audited).
  if (gatewayRow.is_testnet) return true;
  // On mainnet: require dual approval or cooldown timelock!
  return false;
}
