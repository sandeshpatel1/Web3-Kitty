import test from "node:test";
import assert from "node:assert/strict";
import { encryptSecret, decryptSecret, maskSecret } from "./secrets.js";
import {
  isValidTreasuryForAdapter,
  sanitizeAdminGateway,
  sanitizePublicGateway,
  shouldExecuteRotationImmediately,
} from "./gatewayHelpers.js";

test("encrypts and decrypts gateway secrets with AES-256-GCM", () => {
  const env = { DATA_KEY: "a".repeat(64) };
  const secret = "https://polygon-mainnet.example/v2/secret-key";
  const enc = encryptSecret(secret, env);
  assert.ok(enc && enc.includes(":"));
  assert.ok(!enc.includes("secret-key"));
  assert.equal(decryptSecret(enc, env), secret);
  assert.equal(maskSecret(enc), "••••configured");
  assert.equal(maskSecret(null), "");
});

test("validates treasury addresses per adapter type and rejects zero address", () => {
  assert.equal(isValidTreasuryForAdapter("evm_erc20", "0x2701a45BA060d31784964739430C569Ea2A282B8"), true);
  assert.equal(isValidTreasuryForAdapter("evm_erc20", "0x0000000000000000000000000000000000000000"), false);
  assert.equal(isValidTreasuryForAdapter("evm_erc20", "not-an-address"), false);
  assert.equal(isValidTreasuryForAdapter("ton_native", "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c"), true);
  assert.equal(isValidTreasuryForAdapter("ton_native", "short"), false);
});

test("sanitizes gateway records so encrypted RPC URLs and secrets never leak", () => {
  const row = {
    gateway_key: "polygon-usdc",
    adapter_type: "evm_erc20",
    display_name: "Polygon PoS",
    enabled: 1,
    is_default: 1,
    is_testnet: 0,
    chain_id: 137,
    token_address: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
    token_symbol: "USDC",
    token_decimals: 6,
    min_confirmations: 128,
    active_treasury: "0x2701a45BA060d31784964739430C569Ea2A282B8",
    treasury_version: 2,
    rate_paise: 8500,
    kyc_required: 1,
    min_units: "1",
    max_units: "9000000000000000000",
    rpc_url_enc: "deadbeef:cafebabe:1234",
    secret_json_enc: "deadbeef:cafebabe:5678",
    explorer_url: "https://polygonscan.com/",
    sort_order: 1,
  };
  const pub = sanitizePublicGateway(row);
  assert.equal("rpc_url_enc" in pub, false);
  assert.equal("secret_json_enc" in pub, false);
  assert.equal("hasRpcUrl" in pub, false);
  assert.equal(pub.explorerUrl, "https://polygonscan.com");

  const admin = sanitizeAdminGateway(row);
  assert.equal("rpc_url_enc" in admin, false);
  assert.equal("secret_json_enc" in admin, false);
  assert.equal(admin.hasRpcUrl, true);
  assert.equal(admin.hasSecrets, true);
  assert.equal(admin.rpcMasked, "••••configured");
});

test("allows immediate treasury rotation on testnets and enforces timelock/approval on mainnet", () => {
  assert.equal(shouldExecuteRotationImmediately({ is_testnet: 1 }, 1), true);
  assert.equal(shouldExecuteRotationImmediately({ is_testnet: 0 }, 1), false);
  assert.equal(shouldExecuteRotationImmediately({ is_testnet: 0 }, 3), false);
});
