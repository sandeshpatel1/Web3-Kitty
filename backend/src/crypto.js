import { inspectDeposit } from "./deposit.js";
import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { ethers } from "ethers";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";

const e = process.env;
export const cfg = {
  rpc: e.CHAIN_RPC_URL || "", chainId: Number(e.CHAIN_ID || 11155111), chainName: e.CHAIN_NAME || "Sepolia",
  token: e.TOKEN_ADDRESS || "", treasury: e.TREASURY_ADDRESS || "", decimals: Number(e.TOKEN_DECIMALS || 6), symbol: e.TOKEN_SYMBOL || "mUSDC",
  explorer: (e.EXPLORER_URL || "https://sepolia.etherscan.io").replace(/\/$/, ""), minConf: Number(e.MIN_CONFIRMATIONS || 2),
  testToken: e.TEST_TOKEN !== "0", // true = token has a public mint() faucet (MockUSDC). Set TEST_TOKEN=0 on mainnet.
};
export const enabled = () => !!(cfg.rpc && Number.isSafeInteger(cfg.minConf) && cfg.minConf > 0 && cfg.treasury !== ethers.ZeroAddress && cfg.token !== ethers.ZeroAddress && ethers.isAddress(cfg.token) && ethers.isAddress(cfg.treasury));
export const provider = cfg.rpc ? new ethers.JsonRpcProvider(cfg.rpc, cfg.chainId) : null;

const exchangeEnabled = () => enabled() && !cfg.testToken && ![80002,11155111].includes(cfg.chainId);
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const fail = (res, code, msg) => res.status(code).json({ error: msg });
const audit = (req, action) => query("INSERT INTO audit_log(user_id,action,ip) VALUES($1,$2,$3)", [req.user.sub, action, req.ip]).catch(() => {});
const IFACE = new ethers.Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
const TOPIC = IFACE.getEvent("Transfer").topicHash;
const MAX_UNITS = 9_000_000_000_000_000_000n; // stays inside SQL BIGINT

// Reads the chain (never trusts the browser): the tx must be a token Transfer to the treasury, sent from a wallet this user has linked.
export async function verifyTx(hash, userId) {
  const receipt = await provider.getTransactionReceipt(hash);
  if (!receipt) {
    const t = await provider.getTransaction(hash);
    if (!t) return { status: "notfound" };
    return { status: "pending", reason: "Waiting to be mined", from: t.from.toLowerCase() };
  }
  const block = receipt.blockNumber;
  if (receipt.status !== 1) return { status: "failed", reason: "Transaction reverted on-chain", block, from: receipt.from.toLowerCase() };
  let hit = null;
  for (const l of receipt.logs) {
    if (l.address.toLowerCase() !== cfg.token.toLowerCase() || l.topics[0] !== TOPIC) continue;
    const p = IFACE.parseLog(l);
    if (p && same(p.args.to, cfg.treasury)) { hit = p; break; }
  }
  if (!hit) return { status: "rejected", reason: "No payment to the platform treasury in this transaction", block };
  const from = hit.args.from.toLowerCase(), amount = hit.args.value;
  if (same(from,cfg.treasury)) return {status:"rejected",reason:"Sender and treasury must differ",block,from};
  if (amount <= 0n || amount > MAX_UNITS) return { status: "rejected", reason: "Unsupported amount", block, from };
  const { rows } = await query("SELECT 1 AS x FROM wallets WHERE user_id=$1 AND address=$2", [userId, from]);
  if (!rows.length) return { status: "rejected", reason: "The sending wallet is not linked to this account. Link it, then submit again.", block, from, to: cfg.treasury.toLowerCase(), amount };
  const conf = await receipt.confirmations();
  if (conf < cfg.minConf) return { status: "pending", reason: `${conf}/${cfg.minConf} confirmations`, block, from, to: cfg.treasury.toLowerCase(), amount };
  return { status: "confirmed", block, from, to: cfg.treasury.toLowerCase(), amount };
}

async function persist(old, hash, uid, v) {
  if (old?.status === "confirmed") return old;
  if (old?.status === "rejected" && String(old.reason || "").startsWith("Admin:")) return old; // admin decisions stick
  const f = {
    status: v.status, reason: v.reason || null, from: v.from ?? old?.from_address ?? null, to: v.to ?? old?.to_address ?? null,
    amount: v.amount != null ? String(v.amount) : old?.amount_units ?? null, block: v.block ?? old?.block_number ?? null,
  };
  const done = v.status === "confirmed" ? "SYSUTCDATETIME()" : "NULL";
  if (old) await query(`UPDATE crypto_transactions SET status=$1,reason=$2,from_address=$3,to_address=$4,amount_units=$5,block_number=$6,confirmed_at=${done} WHERE id=$7 AND status<>'confirmed' AND (reason IS NULL OR reason NOT LIKE 'Admin:%')`,
    [f.status, f.reason, f.from, f.to, f.amount, f.block, old.id]);
  else await query(`INSERT INTO crypto_transactions(user_id,tx_hash,chain_id,from_address,to_address,token_address,amount_units,status,reason,block_number,confirmed_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${done})`, [uid, hash, cfg.chainId, f.from, f.to, cfg.token.toLowerCase(), f.amount, f.status, f.reason, f.block]);
  // A concurrent approval or admin rejection can prevent the update.
  if (old) return (await query("SELECT status,reason FROM crypto_transactions WHERE id=$1", [old.id])).rows[0];
  return { status: f.status, reason: f.reason };
}

// Used by the super admin "Recheck" button.
export async function refreshTx(t) {
  if (t.status === "confirmed" || t.reason?.startsWith("Admin:")) return { status:t.status, reason:t.reason };
  const hash = String(t.tx_hash).trim(), v = await verifyTx(hash, t.user_id);
  if (v.status === "notfound") return { status: t.status, reason: "Not found on the configured network" };
  return persist(t, hash, t.user_id, v);
}

const r = Router();
r.use(requireAuth);
const gate = async (req, res, next) => {
  if (!enabled()) return fail(res, 503, "Crypto payments are not configured yet");
  if (e.REQUIRE_KYC_FOR_CRYPTO === "1") {
    const { rows: [u] } = await query("SELECT kyc_status FROM users WHERE id=$1", [req.user.sub]);
    if (u?.kyc_status !== "verified") return fail(res, 403, "Complete KYC before using crypto payments");
  }
  next();
};
const signText = (uid, nonce) => `Link this wallet to your Circle account.\nAccount: ${uid}\nNonce: ${nonce}\nSigning is free and gives Circle no access to your funds.`;

r.get("/config", async (req, res) => {
  const needsKyc = e.REQUIRE_KYC_FOR_CRYPTO === "1" &&
    (await query("SELECT kyc_status FROM users WHERE id=$1", [req.user.sub])).rows[0]?.kyc_status !== "verified";
  res.json({ needsKyc, exchangeEnabled: exchangeEnabled(), minConf: cfg.minConf,
  enabled: enabled(), chainId: cfg.chainId, chainName: cfg.chainName, token: cfg.token, treasury: cfg.treasury,
  decimals: cfg.decimals, symbol: cfg.symbol, explorer: cfg.explorer, testToken: cfg.testToken,
  walletConnectProjectId: (e.WALLETCONNECT_PROJECT_ID || "").trim(),
  });
});

r.get("/balance/:address", gate, async (req,res)=>{
  res.set("Cache-Control","no-store");
  const address=req.params.address.toLowerCase();
  if(!ethers.isAddress(address)) return fail(res,400,"Invalid wallet address");
  const {rows}=await query("SELECT 1 AS ok FROM wallets WHERE user_id=$1 AND address=$2",[req.user.sub,address]);
  if(!rows.length) return fail(res,404,"Link this wallet first");
  try {
    const token=new ethers.Contract(cfg.token,["function balanceOf(address) view returns(uint256)"],provider);
    const block=await provider.getBlockNumber();
    const [units,native]=await Promise.all([token.balanceOf(address,{blockTag:block}),provider.getBalance(address,block)]);
    res.json({address,chainId:cfg.chainId,block,token:ethers.formatUnits(units,cfg.decimals),
      symbol:cfg.symbol,gas:ethers.formatEther(native),native:[137,80002].includes(cfg.chainId)?"POL":"ETH"});
  } catch {return fail(res,503,"Balance unavailable. Tap the wallet to retry.");}
});

r.get("/wallets", async (req, res) => {
  const { rows } = await query("SELECT address,chain_id,CONVERT(varchar(19),linked_at,120) AS at FROM wallets WHERE user_id=$1 ORDER BY id", [req.user.sub]);
  res.json(rows.map(w => ({ ...w, address: String(w.address).trim() })));
});

r.post("/wallets/nonce", gate, async (req, res) => {
  const nonce = crypto.randomBytes(16).toString("hex");
  await query(`SET NOCOUNT ON;
    IF EXISTS(SELECT 1 FROM wallet_nonces WHERE user_id=$1) UPDATE wallet_nonces SET nonce=$2,expires_at=DATEADD(minute,10,SYSUTCDATETIME()) WHERE user_id=$1
    ELSE INSERT INTO wallet_nonces(user_id,nonce,expires_at) VALUES($1,$2,DATEADD(minute,10,SYSUTCDATETIME()));`, [req.user.sub, nonce]);
  res.json({ message: signText(req.user.sub, nonce) });
});

r.post("/wallets/link", gate, async (req, res) => {
  const p = z.object({ address: z.string().regex(/^0x[0-9a-fA-F]{40}$/), signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) }).safeParse(req.body);
  if (!p.success) return fail(res, 400, "Invalid wallet or signature");
  const { rows: [n] } = await query("SELECT nonce FROM wallet_nonces WHERE user_id=$1 AND expires_at>SYSUTCDATETIME()", [req.user.sub]);
  if (!n) return fail(res, 400, "Signing request expired. Try again.");
  let signer;
  try { signer = ethers.verifyMessage(signText(req.user.sub, String(n.nonce).trim()), p.data.signature); } catch { return fail(res, 400, "Invalid signature"); }
  if (!same(signer, p.data.address)) return fail(res, 400, "Signature does not match this wallet");
  await query("DELETE FROM wallet_nonces WHERE user_id=$1", [req.user.sub]);
  try { await query("INSERT INTO wallets(user_id,address,chain_id) VALUES($1,$2,$3)", [req.user.sub, p.data.address.toLowerCase(), cfg.chainId]); }
  catch { return fail(res, 409, "This wallet is already linked to an account"); }
  audit(req, "wallet_linked"); res.json({ ok: true });
});

// Submit (or re-check) a transaction hash. Safe to call repeatedly; the browser polls this while a tx is pending.
r.post("/tx", gate, async (req, res) => {
  const p = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "Enter a valid transaction hash") }).safeParse(req.body);
  if (!p.success) return fail(res, 400, p.error.issues[0].message);
  const hash = p.data.txHash.toLowerCase();
  const { rows: [old] } = await query("SELECT * FROM crypto_transactions WHERE tx_hash=$1", [hash]);
  if (old && !same(old.user_id, req.user.sub)) return fail(res, 409, "This transaction was already submitted");
  if (old && (Number(old.chain_id) !== cfg.chainId || !same(old.token_address,cfg.token) || !same(old.to_address,cfg.treasury))) return fail(res,409,"Transaction belongs to another payment configuration");
  if (old?.status === "confirmed" || old?.reason?.startsWith("Admin:")) return res.json({ status:old.status, reason:old.reason });
  let v;
  try { v = await verifyTx(hash, req.user.sub); } catch { return fail(res, 503, "Could not reach the blockchain node. Try again shortly."); }
  if (v.status === "notfound") return fail(res, 404, "Transaction not found on the configured network yet. Wait a few seconds and try again.");
  if (!old && v.status !== "confirmed" && !(v.status === "pending" && v.amount)) return fail(res, 400, v.reason || "Wait for mining");
  const out = await persist(old, hash, req.user.sub, v);
  if (!old) audit(req, "crypto_tx_submitted");
  res.json({ status: out.status, reason: out.reason });
});

r.get("/tx", async (req, res) => {
  const { rows } = await query(`SELECT id,tx_hash,status,reason,from_address,to_address,CONVERT(varchar(20),amount_units) AS amount_units,block_number,purpose,CONVERT(varchar(19),created_at,120) AS at
    FROM crypto_transactions WHERE user_id=$1 AND chain_id=$2 AND token_address=$3 AND to_address=$4 ORDER BY id DESC`, [req.user.sub,cfg.chainId,cfg.token.toLowerCase(),cfg.treasury.toLowerCase()]);
  res.json(rows.map(t => ({ ...t, tx_hash: String(t.tx_hash).trim() })));
});
export async function readDeposit(hash) {
  if (!exchangeEnabled()) throw Error("Exchange payments unavailable");
  const receipt = await provider.getTransactionReceipt(hash);
  return inspectDeposit(receipt, cfg);
}

r.get("/claims", async (req, res) => {
  res.json((await query(`SELECT tx_hash,status,CONVERT(varchar(20),units) AS units FROM deposit_claims
    WHERE user_id=$1 AND chain_id=$2 AND token=$3 AND treasury=$4 ORDER BY id DESC`,
    [req.user.sub, cfg.chainId, cfg.token.toLowerCase(), cfg.treasury.toLowerCase()])).rows);
});

r.post("/claims", gate, async (req, res) => {
  const hash = String(req.body?.txHash || "").trim().toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(hash)) return fail(res, 400, "Enter the on-chain transaction hash.");
  let d;
  try { d = await readDeposit(hash); }
  catch (err) { return fail(res, 400, err.code ? "Network unavailable" : err.message); }
  const result = await query(`INSERT INTO deposit_claims(user_id,tx_hash,chain_id,token,treasury,units,sender)
    OUTPUT inserted.id SELECT $1,$2,$3,$4,$5,$6,$7
    WHERE NOT EXISTS(SELECT 1 FROM crypto_transactions WHERE tx_hash=$2)
    AND NOT EXISTS(SELECT 1 FROM deposit_claims WHERE tx_hash=$2 AND user_id=$1)
    AND NOT EXISTS(SELECT 1 FROM wallets WHERE address=$7)`,
    [req.user.sub, hash, cfg.chainId, cfg.token.toLowerCase(), cfg.treasury.toLowerCase(), d.units, d.sender]);
  if (!result.rows.length) return fail(res, 409, "Already submitted or sent from a linked wallet. Check your history.");
  audit(req, "deposit_claim:" + result.rows[0].id);
  res.json({ status: "review" });
});

export default r;
