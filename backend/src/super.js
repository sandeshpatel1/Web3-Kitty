import {testRelay} from "./relay.js";
import {tonConfig,treasuryState} from "./ton.js";
import rateLimit from "express-rate-limit";
import argon2 from "argon2";
import { resetLink } from "./recovery.js";
import { orders } from "./binance.js";
import { Router } from "express";
import { z } from "zod";
import { ethers } from "ethers";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import { cfg, enabled, provider, readDeposit, refreshTx } from "./crypto.js";

const r = Router();
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const fail = (res, code, msg) => res.status(code).json({ error: msg });
const audit = (req, action) => query("INSERT INTO audit_log(user_id,action,ip) VALUES($1,$2,$3)", [req.user.sub, action, req.ip]).catch(() => {});

// Role is read from the database on every request, so demoting someone takes effect immediately.
r.use(requireAuth, async (req, res, next) => {
  const { rows: [u] } = await query("SELECT role FROM users WHERE id=$1", [req.user.sub]);
  u?.role === "superadmin" ? next() : fail(res, 403, "Super admins only");
});
r.param("id", (_q, res, next, v) => (/^[0-9a-f-]{36}$/i.test(v) ? next() : fail(res, 404, "Not found")));
r.param("tid", (_q, res, next, v) => (/^\d{1,18}$/.test(v) ? next() : fail(res, 404, "Not found")));

r.get("/overview", async (_q, res) => {
  const { rows: [o] } = await query(`SELECT (SELECT COUNT(*) FROM users) AS users,(SELECT COUNT(*) FROM users WHERE kyc_status='pending') AS pending_kyc,
    (SELECT COUNT(*) FROM wallets) AS wallets,(SELECT COUNT(*) FROM crypto_transactions WHERE chain_id=$1 AND token_address=$2 AND to_address=$3 AND status='confirmed') AS crypto_confirmed,
    (SELECT COUNT(*) FROM crypto_transactions WHERE chain_id=$1 AND token_address=$2 AND to_address=$3 AND status='pending') AS crypto_pending,
    (SELECT ISNULL(SUM(amount_units),0) FROM crypto_transactions WHERE chain_id=$1 AND token_address=$2 AND to_address=$3 AND status='confirmed') AS crypto_units,
    (SELECT COUNT(*) FROM kitties) AS circles,(SELECT COUNT(*) FROM kitties WHERE status='active') AS active_circles`, [cfg.chainId,cfg.token.toLowerCase(),cfg.treasury.toLowerCase()]);
  res.json({ ...o, decimals: cfg.decimals, symbol: cfg.symbol });
});

r.get("/users", async (_q, res) => res.json((await query(`SELECT u.id,u.name,u.email,u.phone,u.role,u.kyc_status,u.kyc_note,CONVERT(varchar(10),u.created_at,23) AS joined,
  b.bank_name,b.account_last4,b.ifsc,b.status AS bank_status,(SELECT COUNT(*) FROM wallets w WHERE w.user_id=u.id) AS wallets
  FROM users u LEFT JOIN bank_accounts b ON b.user_id=u.id ORDER BY u.created_at DESC`)).rows));

const resetLimit = rateLimit({
  windowMs: 15 * 60_000, max: 10, keyGenerator: req => req.user.sub,
  message: {error:"Too many reset attempts. Try again in 15 minutes."}
});

r.post("/users/:id/reset-link", resetLimit, async (req,res) => {
  res.set("Cache-Control","no-store");
  if (!z.string().uuid().safeParse(req.params.id).success) return fail(res,400,"Invalid user ID");
  const password = req.body?.password;
  if (typeof password !== "string" || !password || password.length > 128)
    return fail(res,400,"Enter your Super Admin password");
  const {rows:[actor]} = await query("SELECT password_hash FROM users WHERE id=$1 AND role='superadmin'",[req.user.sub]);
  if (!actor || !await argon2.verify(actor.password_hash,password))
    return fail(res,403,"Super Admin password incorrect");
  const link = await resetLink(req.params.id,{id:req.user.sub,version:req.user.ver ?? 0,ip:req.ip});
  if (!link) return fail(res,409,"Account or permissions changed. Refresh and try again.");
  res.json({link});
});

r.post("/users/:id/kyc", async (req, res) => {
  const p = z.object({ status: z.enum(["pending", "verified", "rejected"]), note: z.string().trim().max(200).optional() }).safeParse(req.body);
  if (!p.success) return fail(res, 400, "Invalid status");
  const bank = { verified: "verified", rejected: "rejected", pending: "submitted" }[p.data.status];
  await query("UPDATE users SET kyc_status=$1,kyc_note=$2 WHERE id=$3", [p.data.status, p.data.note || null, req.params.id]);
  await query("UPDATE bank_accounts SET status=$1 WHERE user_id=$2", [bank, req.params.id]);
  audit(req, `kyc_${p.data.status}:${req.params.id}`); res.json({ ok: true });
});

r.post("/users/:id/role", async (req, res) => {
  const p = z.object({ role: z.enum(["member", "admin", "superadmin"]) }).safeParse(req.body);
  if (!p.success) return fail(res, 400, "Invalid role");
  if (same(req.params.id, req.user.sub)) return fail(res, 400, "You cannot change your own role");
  await query("UPDATE users SET role=$1 WHERE id=$2", [p.data.role, req.params.id]);
  audit(req, `role_${p.data.role}:${req.params.id}`); res.json({ ok: true });
});

r.get("/crypto", async (_q, res) => res.json((await query(`SELECT TOP 200 t.id,t.tx_hash,t.status,t.reason,t.from_address,t.to_address,CONVERT(varchar(20),t.amount_units) AS amount_units,t.block_number,t.purpose,
  CONVERT(varchar(19),t.created_at,120) AS at,u.name,u.email FROM crypto_transactions t JOIN users u ON u.id=t.user_id WHERE t.chain_id=$1 AND t.token_address=$2 AND t.to_address=$3 ORDER BY t.id DESC`, [cfg.chainId,cfg.token.toLowerCase(),cfg.treasury.toLowerCase()])).rows
  .map(t => ({ ...t, tx_hash: String(t.tx_hash).trim() }))));

r.post("/crypto/:tid/recheck", async (req, res) => {
  const { rows: [t] } = await query("SELECT * FROM crypto_transactions WHERE id=$1", [req.params.tid]);
  if (!t || Number(t.chain_id)!==cfg.chainId || !same(t.token_address,cfg.token) || !same(t.to_address,cfg.treasury)) return fail(res, 404, "Transaction not found for this configuration");
  let out;
  try { out = await refreshTx(t); } catch { return fail(res, 503, "Could not reach the blockchain node"); }
  audit(req, `crypto_recheck:${t.id}`); res.json({ status: out.status, reason: out.reason });
});

r.post("/crypto/:tid/reject", async (req, res) => {
  const p = z.object({ reason: z.string().trim().min(3, "Give a reason").max(180) }).safeParse(req.body);
  if (!p.success) return fail(res, 400, p.error.issues[0].message);
  const { rows } = await query("UPDATE crypto_transactions SET status='rejected',reason=$1 OUTPUT inserted.id WHERE id=$2 AND status<>'confirmed'", ["Admin: " + p.data.reason, req.params.tid]);
  if (!rows.length) return fail(res, 409, "Transaction missing or already confirmed");
  audit(req, `crypto_reject:${req.params.tid}`); res.json({ ok: true });
});

r.get("/wallets", async (_q, res) => res.json((await query(`SELECT w.id,w.address,w.chain_id,CONVERT(varchar(19),w.linked_at,120) AS at,u.name,u.email
  FROM wallets w JOIN users u ON u.id=w.user_id ORDER BY w.id DESC`)).rows.map(w => ({ ...w, address: String(w.address).trim() }))));

r.get("/audit", async (_q, res) => res.json((await query(`SELECT TOP 200 a.id,a.action,a.ip,CONVERT(varchar(19),a.created_at,120) AS at,u.name
  FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC`)).rows));

r.get("/system", async (_q, res) => {
  const out = { enabled: enabled(), chainId: cfg.chainId, chainName: cfg.chainName, token: cfg.token, treasury: cfg.treasury, symbol: cfg.symbol, explorer: cfg.explorer, minConf: cfg.minConf, kycGate: process.env.REQUIRE_KYC_FOR_CRYPTO === "1" };
  if (provider && enabled()) {
    try {
      out.block = await provider.getBlockNumber();
      out.treasuryNative = ethers.formatEther(await provider.getBalance(cfg.treasury));
      const erc = new ethers.Contract(cfg.token, ["function balanceOf(address) view returns (uint256)"], provider);
      out.treasuryToken = ethers.formatUnits(await erc.balanceOf(cfg.treasury), cfg.decimals);
      out.rpcOk = true;
    } catch (x) { out.rpcOk = false; out.error = x.shortMessage || x.message; }
  }
  const ton=tonConfig();
  const relay=testRelay();
  if(relay){
    out.relay={sender:relay.sender};
    try {out.relay.balance=ethers.formatUnits(await relay.balance(),9)}catch{out.relay.balance="unavailable"}
    out.relay.pending=(await query("SELECT id,status,relay_started FROM payment_intents WHERE relay_reserved=1")).rows[0];
  }
  if(ton) out.ton={...ton,state:await treasuryState(ton)};
  res.json(out);
});
export default r;

r.get("/claims", async (_req, res) => {
  res.json((await query(`SELECT c.id,c.tx_hash,c.sender,CONVERT(varchar(20),c.units) AS units,u.email,
    CONVERT(varchar(19),c.created_at,120) AS at FROM deposit_claims c JOIN users u ON c.user_id=u.id
    WHERE c.status='review' AND c.chain_id=$1 AND c.token=$2 AND c.treasury=$3 ORDER BY c.id`,
    [cfg.chainId, cfg.token.toLowerCase(), cfg.treasury.toLowerCase()])).rows);
});

r.post("/claims/:tid", async (req, res) => {
  const decision = req.body?.decision;
  if (!["confirmed","rejected"].includes(decision)) return fail(res,400,"Invalid decision");
  const { rows: [c] } = await query(`SELECT *,CONVERT(varchar(20),units) AS exact_units FROM deposit_claims
    WHERE id=$1 AND status='review' AND chain_id=$2 AND token=$3 AND treasury=$4`,
    [req.params.tid, cfg.chainId, cfg.token.toLowerCase(), cfg.treasury.toLowerCase()]);
  if (!c) return fail(res,409,"Claim unavailable");
  let block = null;
  if (decision === "confirmed") {
    if (same(c.user_id, req.user.sub)) return fail(res,403,"Another administrator must review your payment");
    let d;
    try { d = await readDeposit(c.tx_hash); }
    catch { return fail(res,409,"Unable to verify withdrawal on-chain"); }
    if (d.sender !== c.sender || d.units !== c.exact_units) return fail(res,409,"Withdrawal changed");
    block = d.block;
  }
  // The unique transaction hash is the final guard against concurrent credits.
  const result = await query(`SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE deposit_claims SET status=$1,reviewer=$2,reviewed_at=SYSUTCDATETIME()
      WHERE id=$3 AND status='review' AND ($1='rejected' OR NOT EXISTS
        (SELECT 1 FROM crypto_transactions WITH (UPDLOCK,HOLDLOCK) WHERE tx_hash=$4));
    DECLARE @changed INT=@@ROWCOUNT;
    IF @changed=1 AND $1='confirmed'
    BEGIN
      INSERT INTO crypto_transactions(user_id,tx_hash,chain_id,from_address,to_address,token_address,amount_units,status,block_number,confirmed_at)
        SELECT user_id,tx_hash,chain_id,sender,treasury,token,units,'confirmed',$5,SYSUTCDATETIME() FROM deposit_claims WHERE id=$3;
      UPDATE deposit_claims SET status='rejected',reviewer=$2,reviewed_at=SYSUTCDATETIME() WHERE tx_hash=$4 AND status='review';
    END;
    COMMIT;
    SELECT @changed AS changed;`, [decision, req.user.sub, c.id, c.tx_hash, block]);
  if (!result.rows[0]?.changed) return fail(res,409,"Already processed. Refresh and check payment history.");
  audit(req, "deposit_" + decision + ":" + c.id);
  res.json({status:decision});
});
r.get("/binance", (req,res) => orders(req,res,true));
