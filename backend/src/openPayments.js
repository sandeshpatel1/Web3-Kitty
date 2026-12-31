import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { ethers } from "ethers";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import {
  getActiveDefaultEvmGateway,
  getFreshProvider,
  getGatewayByKey,
  getGatewayRpcUrl,
} from "./gateways.js";
import { buildExactUnits, buildPaymentLinks, matchTransferLog } from "./openPaymentHelpers.js";

const IFACE = new ethers.Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const TOPIC = IFACE.getEvent("Transfer").topicHash;
const MAX_UNITS = 9_000_000_000_000_000_000n;
const r = Router();
const fail = (res, code, msg) => res.status(code).json({ error: msg });

function presentRequest(row) {
  const links = buildPaymentLinks({
    chainId: row.chain_id,
    tokenAddress: String(row.token_address).trim(),
    treasury: String(row.treasury).trim(),
    exactUnits: row.exact_units,
    decimals: row.token_decimals,
    appUrl: process.env.APP_URL || "",
  });
  return {
    id: String(row.id).trim(),
    gatewayKey: row.gateway_key,
    chainId: Number(row.chain_id),
    tokenAddress: String(row.token_address).trim(),
    tokenSymbol: row.token_symbol,
    tokenDecimals: Number(row.token_decimals),
    treasury: String(row.treasury).trim(),
    treasuryVersion: Number(row.treasury_version || 1),
    baseAmount: ethers.formatUnits(String(row.base_units), Number(row.token_decimals)),
    amount: links.amount,
    exactUnits: links.exactUnits,
    minConfirmations: Number(row.min_confirmations),
    confirmations: Number(row.confirmations || 0),
    status: row.status,
    txHash: row.tx_hash ? String(row.tx_hash).trim() : null,
    fromAddress: row.from_address ? String(row.from_address).trim() : null,
    blockNumber: row.block_number == null ? null : Number(row.block_number),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at || null,
    testSendAvailable: Number(row.chain_id) === 31337 && row.status === "awaiting",
    links,
  };
}

async function expireStale() {
  await query("UPDATE open_payment_requests SET status='expired' WHERE status='awaiting' AND expires_at < SYSUTCDATETIME()");
}

async function checkSingleRequest(row) {
  const gw = row.gateway_key ? await getGatewayByKey(row.gateway_key) : null;
  const rpc = gw ? getGatewayRpcUrl(gw) : process.env.CHAIN_RPC_URL;
  if (!rpc) return row;
  const provider = getFreshProvider(rpc, row.chain_id);
  const currentBlock = await provider.getBlockNumber();

  // Already detected on-chain — update confirmation count & finalize.
  if (row.tx_hash && row.status === "pending") {
    const receipt = await provider.getTransactionReceipt(String(row.tx_hash).trim());
    if (!receipt) return row;
    const conf = Math.max(1, currentBlock - receipt.blockNumber + 1);
    const done = conf >= Number(row.min_confirmations);
    const nextStatus = receipt.status !== 1 ? "expired" : (done ? "confirmed" : "pending");
    await query(
      `SET XACT_ABORT ON; BEGIN TRAN;
       UPDATE open_payment_requests
       SET confirmations=$1, status=$2, confirmed_at=CASE WHEN $2='confirmed' THEN SYSUTCDATETIME() ELSE confirmed_at END
       WHERE id=$3 AND status='pending';
       IF EXISTS(SELECT 1 FROM crypto_transactions WHERE tx_hash=$4)
         UPDATE crypto_transactions
         SET status=CASE WHEN $2='confirmed' THEN 'confirmed' ELSE 'pending' END,
             reason=CASE WHEN $2='confirmed' THEN NULL ELSE $5 END,
             confirmed_at=CASE WHEN $2='confirmed' THEN COALESCE(confirmed_at,SYSUTCDATETIME()) ELSE confirmed_at END
         WHERE tx_hash=$4 AND status<>'confirmed';
       COMMIT;`,
      [conf, nextStatus, row.id, String(row.tx_hash).trim().toLowerCase(), `${conf}/${row.min_confirmations} confirmations`]
    );
    const { rows: [fresh] } = await query("SELECT * FROM open_payment_requests WHERE id=$1", [row.id]);
    return fresh || row;
  }

  // Still awaiting — scan ERC-20 Transfer logs directed to this request's snapshotted treasury.
  if (row.status === "awaiting") {
    const fromBlock = Math.max(0, Number(row.start_block || 0));
    const toTopic = ethers.zeroPadValue(String(row.treasury).trim().toLowerCase(), 32);
    const logs = await provider.getLogs({
      address: String(row.token_address).trim(),
      topics: [TOPIC, null, toTopic],
      fromBlock,
      toBlock: currentBlock,
    });
    for (const log of logs) {
      let parsed;
      try { parsed = IFACE.parseLog(log); } catch { continue; }
      if (!matchTransferLog(parsed, row)) continue;
      const txHash = log.transactionHash.toLowerCase();
      const fromAddr = String(parsed.args.from).toLowerCase();
      const conf = Math.max(1, currentBlock - log.blockNumber + 1);
      const done = conf >= Number(row.min_confirmations);
      const nextStatus = done ? "confirmed" : "pending";
      const reason = done ? null : `${conf}/${row.min_confirmations} confirmations`;

      try {
        await query(
          `SET XACT_ABORT ON; BEGIN TRAN;
           UPDATE open_payment_requests
           SET tx_hash=$1, from_address=$2, block_number=$3, confirmations=$4, status=$5,
               confirmed_at=CASE WHEN $5='confirmed' THEN SYSUTCDATETIME() ELSE NULL END
           WHERE id=$6 AND status='awaiting'
             AND NOT EXISTS(SELECT 1 FROM crypto_transactions WHERE tx_hash=$1);
           IF @@ROWCOUNT = 1
             INSERT INTO crypto_transactions(
               user_id,tx_hash,chain_id,from_address,to_address,token_address,amount_units,
               status,reason,block_number,gateway_key,treasury_version,confirmed_at
             ) VALUES(
               $7,$1,$8,$2,$9,$10,$11,$5,$12,$3,$13,$14,
               CASE WHEN $5='confirmed' THEN SYSUTCDATETIME() ELSE NULL END
             );
           COMMIT;`,
          [
            txHash, fromAddr, log.blockNumber, conf, nextStatus, row.id,
            row.user_id, row.chain_id, String(row.treasury).trim().toLowerCase(),
            String(row.token_address).trim().toLowerCase(), String(row.exact_units),
            reason, row.gateway_key || null, Number(row.treasury_version || 1),
          ]
        );
      } catch { /* ignore unique collision if already claimed */ }
      break;
    }
    const { rows: [fresh] } = await query("SELECT * FROM open_payment_requests WHERE id=$1", [row.id]);
    return fresh || row;
  }
  return row;
}

r.use(requireAuth);

r.get("/", async (req, res) => {
  await expireStale();
  const { rows } = await query(
    "SELECT TOP 25 * FROM open_payment_requests WHERE user_id=$1 ORDER BY created_at DESC",
    [req.user.sub]
  );
  res.json(rows.map(presentRequest));
});

r.post("/", async (req, res) => {
  const p = z.object({
    amount: z.union([z.string(), z.number()]),
  }).safeParse(req.body);
  if (!p.success) return fail(res, 400, "Enter a valid amount");

  const { gateway: active, pausedAll } = await getActiveDefaultEvmGateway();
  if (pausedAll || !active || !active.enabled || !active.active_treasury || !active.token_address) {
    return fail(res, 503, pausedAll ? "Crypto payments are paused by Super Admin" : "Crypto gateway is not configured yet");
  }
  const decimals = Number(active.token_decimals || 6);
  let baseUnits;
  try {
    baseUnits = ethers.parseUnits(String(p.data.amount).trim(), decimals);
  } catch {
    return fail(res, 400, `Enter a valid ${active.token_symbol} amount`);
  }
  if (baseUnits <= 0n || baseUnits + 9999n > MAX_UNITS) {
    return fail(res, 400, "Amount is outside the supported range");
  }

  const rpc = getGatewayRpcUrl(active);
  if (!rpc) return fail(res, 503, "Gateway RPC unavailable");
  let startBlock = 0;
  try {
    startBlock = await getFreshProvider(rpc, active.chain_id).getBlockNumber();
  } catch {
    return fail(res, 503, "Could not reach blockchain node");
  }

  await expireStale();
  const id = crypto.randomBytes(16).toString("hex");
  // Pick a unique micro-amount fingerprint (1..9999 base units) so ANY wallet can pay hassle-free.
  let created = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const suffix = crypto.randomInt(100, 9999);
    const exactUnits = buildExactUnits(baseUnits, suffix);
    try {
      const { rows: [row] } = await query(
        `INSERT INTO open_payment_requests(
           id,user_id,gateway_key,chain_id,token_address,token_symbol,token_decimals,
           treasury,treasury_version,base_units,exact_units,start_block,min_confirmations,expires_at
         ) OUTPUT INSERTED.*
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,DATEADD(minute,20,SYSUTCDATETIME()))`,
        [
          id, req.user.sub, active.gateway_key, Number(active.chain_id),
          String(active.token_address).toLowerCase(), active.token_symbol, decimals,
          active.active_treasury, Number(active.treasury_version || 1),
          String(baseUnits), String(exactUnits), startBlock, Number(active.min_confirmations || 3),
        ]
      );
      created = row;
      break;
    } catch (e) {
      if (!/uq_open_req_amount|duplicate/i.test(e.message)) throw e;
    }
  }
  if (!created) return fail(res, 409, "Could not allocate a unique payment reference. Try again.");
  res.status(201).json(presentRequest(created));
});

r.get("/:id", async (req, res) => {
  if (!/^[a-f0-9]{32}$/.test(req.params.id)) return fail(res, 400, "Invalid request ID");
  await expireStale();
  let { rows: [row] } = await query(
    "SELECT * FROM open_payment_requests WHERE id=$1 AND user_id=$2",
    [req.params.id, req.user.sub]
  );
  if (!row) return fail(res, 404, "Payment request not found");
  if (row.status === "awaiting" || row.status === "pending") {
    try { row = await checkSingleRequest(row); } catch { /* return last known state */ }
  }
  res.json(presentRequest(row));
});

r.post("/:id/cancel", async (req, res) => {
  if (!/^[a-f0-9]{32}$/.test(req.params.id)) return fail(res, 400, "Invalid request ID");
  const { rows } = await query(
    "UPDATE open_payment_requests SET status='expired' OUTPUT INSERTED.id WHERE id=$1 AND user_id=$2 AND status='awaiting'",
    [req.params.id, req.user.sub]
  );
  if (!rows.length) return fail(res, 409, "Request cannot be cancelled");
  res.json({ ok: true });
});

// STRICTLY local Hardhat replica (chainId 31337) only — lets users test a real unlinked external wallet payment in 1 click.
r.post("/:id/test-send", async (req, res) => {
  if (process.env.NODE_ENV === "production") return fail(res, 403, "Disabled in production");
  if (!/^[a-f0-9]{32}$/.test(req.params.id)) return fail(res, 400, "Invalid request ID");
  const { rows: [row] } = await query(
    "SELECT * FROM open_payment_requests WHERE id=$1 AND user_id=$2 AND status='awaiting'",
    [req.params.id, req.user.sub]
  );
  if (!row) return fail(res, 404, "Awaiting request not found");
  if (Number(row.chain_id) !== 31337) {
    return fail(res, 403, "One-click test sender is only available on Local EVM (chain 31337)");
  }

  const gw = row.gateway_key ? await getGatewayByKey(row.gateway_key) : null;
  const rpc = gw ? getGatewayRpcUrl(gw) : process.env.CHAIN_RPC_URL;
  const provider = getFreshProvider(rpc, 31337);
  // Use Hardhat Account #2 (completely UNLINKED external wallet!) to prove zero MetaMask/linking is required.
  const external = await provider.getSigner(2);
  const externalAddr = await external.getAddress();
  const erc = new ethers.Contract(
    String(row.token_address).trim(),
    ["function mint(address,uint256)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"],
    external
  );
  const need = BigInt(row.exact_units);
  const cur = await erc.balanceOf(externalAddr);
  if (cur < need) {
    await (await erc.mint(externalAddr, need * 10n)).wait(1);
  }
  const tx = await erc.transfer(String(row.treasury).trim(), need);
  await tx.wait(1);
  // Mine remaining blocks so confirmation hits finality cleanly in local test mode.
  const remaining = Math.max(0, Number(row.min_confirmations) - 1);
  for (let i = 0; i < remaining; i++) await provider.send("evm_mine", []);

  const fresh = await checkSingleRequest(row);
  res.json(presentRequest(fresh));
});

export function startOpenRequestWatcher() {
  async function tick() {
    try {
      await expireStale();
      const { rows } = await query("SELECT * FROM open_payment_requests WHERE status IN('awaiting','pending')");
      for (const row of rows) {
        try { await checkSingleRequest(row); } catch { /* retry next tick */ }
      }
    } catch { /* ignore if migration not applied yet */ }
    finally { setTimeout(tick, 5000).unref(); }
  }
  tick();
}

export default r;
