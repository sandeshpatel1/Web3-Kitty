import { Router } from "express";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import { cyclePayload } from "./ledger.js";
import { hashOf, onChainHash, chainOn } from "./chain.js";

const r = Router();
r.use(requireAuth, async (req, res, next) => {
  const { rows: [u] } = await query("SELECT role FROM users WHERE id=$1", [req.user.sub]);
  ["admin", "superadmin"].includes(u?.role) ? next() : res.status(403).json({ error: "Admins only" });
});
r.param("id", (req, res, next, v) => (/^[0-9a-f-]{36}$/i.test(v) ? next() : res.status(404).json({ error: "Not found" })));

r.get("/stats", async (_q, res) => res.json((await query(`SELECT (SELECT COUNT(*) FROM users) AS users,(SELECT COUNT(*) FROM users WHERE kyc_status='pending') AS pending_kyc,
  (SELECT COUNT(*) FROM kitties) AS circles,(SELECT COUNT(*) FROM kitties WHERE status='active') AS active_circles,
  (SELECT ISNULL(SUM(amount_paise),0) FROM ledger_entries WHERE entry_type='contribution') AS contributed,
  (SELECT COUNT(*) FROM (SELECT e.cycle_id FROM ledger_entries e JOIN cycles c ON c.id=e.cycle_id WHERE c.status='closed' GROUP BY e.cycle_id HAVING SUM(e.amount_paise)<>0) x) AS ledger_issues`)).rows[0]));
r.get("/users", async (_q, res) => res.json((await query(`SELECT u.id,u.name,u.email,u.phone,u.role,u.kyc_status,CONVERT(varchar(10),u.created_at,23) AS joined,
  b.bank_name,b.account_last4,b.ifsc,b.status AS bank_status FROM users u LEFT JOIN bank_accounts b ON b.user_id=u.id ORDER BY u.created_at DESC`)).rows));
r.post("/users/:id/kyc", async (req, res) => {
  const s = req.body.status;
  if (!["pending", "verified", "rejected"].includes(s)) return res.status(400).json({ error: "Invalid status" });
  await query("UPDATE users SET kyc_status=$1 WHERE id=$2; UPDATE bank_accounts SET status=CASE WHEN $3='verified' THEN 'verified' WHEN $4='rejected' THEN 'rejected' ELSE 'submitted' END WHERE user_id=$5", [s, req.params.id, s, s, req.params.id]);
  await query("INSERT INTO audit_log(user_id,action,ip) VALUES($1,$2,$3)", [req.user.sub, `kyc_${s}:${req.params.id}`, req.ip]);
  res.json({ ok: true });
});
r.get("/circles", async (_q, res) => res.json((await query(`SELECT k.id,k.name,k.status,k.frequency,k.contribution_paise,(SELECT COUNT(*) FROM kitty_members m WHERE m.kitty_id=k.id) AS members,k.max_members,u.name AS creator
  FROM kitties k JOIN users u ON u.id=k.created_by ORDER BY k.created_at DESC`)).rows));
r.get("/audit", async (_q, res) => res.json((await query(`SELECT TOP 100 a.id,a.action,a.ip,CONVERT(varchar(19),a.created_at,120) AS at,u.name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC`)).rows));
// Recomputes each closed cycle's hash from the database and compares it with the on-chain anchor: detects tampering.
r.get("/verify", async (_q, res) => {
  const { rows } = await query(`SELECT TOP 50 c.id,k.name,c.cycle_no,c.anchor_hash,c.anchor_tx FROM cycles c JOIN kitties k ON k.id=c.kitty_id WHERE c.status='closed' ORDER BY c.cycle_no DESC`);
  const out = [];
  for (const c of rows) {
    const p = await cyclePayload(c.id), local = hashOf(p);
    let status = "not anchored";
    if (c.anchor_hash || chainOn()) {
      const chain = await onChainHash(p).catch(() => null);
      status = !chain && !c.anchor_hash ? "not anchored" : chain && chain === local && c.anchor_hash === local ? "verified" : !chain ? "chain unreachable" : "MISMATCH";
    }
    out.push({ circle: c.name, cycle: c.cycle_no, status, tx: c.anchor_tx });
  }
  res.json({ chain: chainOn(), cycles: out });
});
export default r;
