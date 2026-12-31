import test from "node:test";
import assert from "node:assert/strict";
import { buildExactUnits, buildPaymentLinks, matchTransferLog } from "./openPaymentHelpers.js";

test("buildExactUnits adds valid micro-unit fingerprint suffix", () => {
  assert.equal(buildExactUnits(10_000_000n, 4218n), 10_004_218n);
  assert.equal(buildExactUnits("25000000", 1), 25_000_001n);
  assert.equal(buildExactUnits(1_000_000n, 9999), 1_009_999n);
});

test("buildExactUnits rejects zero/negative amounts and out-of-range suffixes", () => {
  assert.throws(() => buildExactUnits(0n, 100), /greater than zero/i);
  assert.throws(() => buildExactUnits(-5n, 100), /greater than zero/i);
  assert.throws(() => buildExactUnits(1_000_000n, 0), /suffix/i);
  assert.throws(() => buildExactUnits(1_000_000n, 10000), /suffix/i);
});

test("buildPaymentLinks builds EIP-681 URI and cross-platform deep links for Polygon Amoy", () => {
  const token = "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582";
  const treasury = "0x2701a45BA060d31784964739430C569Ea2A282B8";
  const links = buildPaymentLinks({
    chainId: 80002,
    tokenAddress: token,
    treasury,
    exactUnits: 10_004_218n,
    decimals: 6,
  });

  assert.equal(links.amount, "10.004218");
  assert.equal(links.exactUnits, "10004218");
  assert.equal(links.eip681, `ethereum:${token}@80002/transfer?address=${treasury}&uint256=10004218`);
  assert.equal(links.metamask, `https://metamask.app.link/send/${token}@80002/transfer?address=${treasury}&uint256=10004218`);
  assert.ok(links.trustWallet.includes("coin=966"));
  assert.ok(links.trustWallet.includes(`address=${treasury}`));
  assert.ok(links.trustWallet.includes(`token_id=${token}`));
  assert.ok(links.trustWallet.includes("amount=10.004218"));
  assert.ok(links.coinbaseWallet.includes(`address=${treasury}`));
  assert.ok(links.coinbaseWallet.includes("chainId=80002"));
});

test("buildPaymentLinks uses coin=60 on non-Polygon EVM chains and encodes appUrl for Coinbase", () => {
  const links = buildPaymentLinks({
    chainId: 31337,
    tokenAddress: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    treasury: "0x2701a45BA060d31784964739430C569Ea2A282B8",
    exactUnits: "5000123",
    decimals: 6,
    appUrl: "https://kitty.example/cryptowallet",
  });
  assert.ok(links.trustWallet.includes("coin=60"));
  assert.equal(links.coinbaseWallet, "https://go.cb-w.com/dapp?cb_url=https%3A%2F%2Fkitty.example%2Fcryptowallet");
});

test("matchTransferLog matches exact treasury and micro-unit amount and rejects invalid transfers", () => {
  const treasury = "0x2701a45BA060d31784964739430C569Ea2A282B8";
  const sender = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
  const reqRow = { treasury, exact_units: "10004218" };

  assert.equal(
    matchTransferLog({ name: "Transfer", args: { from: sender, to: treasury.toLowerCase(), value: 10_004_218n } }, reqRow),
    true
  );
  // Reject non-Transfer event
  assert.equal(
    matchTransferLog({ name: "Approval", args: { from: sender, to: treasury, value: 10_004_218n } }, reqRow),
    false
  );
  // Reject self-transfer (from == treasury)
  assert.equal(
    matchTransferLog({ name: "Transfer", args: { from: treasury.toLowerCase(), to: treasury, value: 10_004_218n } }, reqRow),
    false
  );
  // Reject wrong recipient
  assert.equal(
    matchTransferLog({ name: "Transfer", args: { from: sender, to: "0x000000000000000000000000000000000000dead", value: 10_004_218n } }, reqRow),
    false
  );
  // Reject wrong amount (missing fingerprint)
  assert.equal(
    matchTransferLog({ name: "Transfer", args: { from: sender, to: treasury, value: 10_000_000n } }, reqRow),
    false
  );
});
