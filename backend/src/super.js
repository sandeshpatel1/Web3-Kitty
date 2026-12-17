import { Router } from "express";
import { z } from "zod";
import { ethers } from "ethers";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import { cfg, enabled, provider, refreshTx } from "./crypto.js";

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
    (SELECT COUNT(*) FROM wallets) AS wallets,(SELECT COUNT(*) FROM crypto_transactions WHERE status='confirmed') AS crypto_confirmed,
    (SELECT COUNT(*) FROM crypto_transactions WHERE status='pending') AS crypto_pending,
    (SELECT ISNULL(SUM(amount_units),0) FROM crypto_transactions WHERE status='confirmed') AS crypto_units,
    (SELECT COUNT(*) FROM kitties) AS circles,(SELECT COUNT(*) FROM kitties WHERE status='active') AS active_circles`);
  res.json({ ...o, decimals: cfg.decimals, symbol: cfg.symbol });
});

r.get("/users", async (_q, res) => res.json((await query(`SELECT u.id,u.name,u.email,u.phone,u.role,u.kyc_status,u.kyc_note,CONVERT(varchar(10),u.created_at,23) AS joined,
  b.bank_name,b.account_last4,b.ifsc,b.status AS bank_status,(SELECT COUNT(*) FROM wallets w WHERE w.user_id=u.id) AS wallets
  FROM users u LEFT JOIN bank_accounts b ON b.user_id=u.id ORDER BY u.created_at DESC`)).rows));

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

r.get("/crypto", async (_q, res) => res.json((await query(`SELECT TOP 200 t.id,t.tx_hash,t.status,t.reason,t.from_address,t.to_address,t.amount_units,t.block_number,t.purpose,
  CONVERT(varchar(19),t.created_at,120) AS at,u.name,u.email FROM crypto_transactions t JOIN users u ON u.id=t.user_id ORDER BY t.id DESC`)).rows
  .map(t => ({ ...t, tx_hash: String(t.tx_hash).trim() }))));

r.post("/crypto/:tid/recheck", async (req, res) => {
  const { rows: [t] } = await query("SELECT * FROM crypto_transactions WHERE id=$1", [req.params.tid]);
  if (!t) return fail(res, 404, "Transaction not found");
  let out;
  try { out = await refreshTx(t); } catch { return fail(res, 503, "Could not reach the blockchain node"); }
  audit(req, `crypto_recheck:${t.id}`); res.json({ status: out.status, reason: out.reason });
});

r.post("/crypto/:tid/reject", async (req, res) => {
  const p = z.object({ reason: z.string().trim().min(3, "Give a reason").max(180) }).safeParse(req.body);
  if (!p.success) return fail(res, 400, p.error.issues[0].message);
  await query("UPDATE crypto_transactions SET status='rejected',reason=$1 WHERE id=$2", ["Admin: " + p.data.reason, req.params.tid]);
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
  res.json(out);
});
export default r;
