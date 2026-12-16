import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";

const r = Router();
r.use(requireAuth);

// Account numbers are stored AES-256-GCM encrypted (key = DATA_KEY). Only the last 4 digits are ever returned.
const key = () => process.env.DATA_KEY ? Buffer.from(process.env.DATA_KEY, "hex") : crypto.createHash("sha256").update(process.env.JWT_SECRET).digest();
const enc = t => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(t, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
};

r.get("/", async (req, res) => {
  const { rows: [u] } = await query(`SELECT id,name,email,phone,CONVERT(varchar(10),dob,23) AS dob,city,state,kyc_status,
    CONVERT(varchar(10),created_at,23) AS member_since FROM users WHERE id=$1`, [req.user.sub]);
  if (!u) return res.status(401).json({ error: "Not signed in" });
  const { rows: [b] } = await query("SELECT holder_name,bank_name,account_last4,ifsc,upi_id,status FROM bank_accounts WHERE user_id=$1", [req.user.sub]);
  res.json({ ...u, bank: b || null });
});

r.put("/", async (req, res) => {
  const p = z.object({
    name: z.string().trim().min(2, "Enter your full name").max(80),
    city: z.string().trim().max(80).optional().default(""),
    state: z.string().trim().max(80).optional().default(""),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message });
  await query("UPDATE users SET name=$1, city=$2, state=$3 WHERE id=$4", [p.data.name, p.data.city || null, p.data.state || null, req.user.sub]);
  res.json({ ok: true });
});

r.put("/bank", async (req, res) => {
  const p = z.object({
    holder_name: z.string().trim().min(2, "Enter the account holder name").max(80),
    bank_name: z.string().trim().min(2, "Enter the bank name").max(80),
    account_number: z.string().trim().regex(/^\d{9,18}$/, "Account number must be 9 to 18 digits"),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid 11-character IFSC code"),
    upi_id: z.string().trim().regex(/^([\w.\-]{2,}@[a-zA-Z]{2,})?$/, "Enter a valid UPI ID, e.g. name@bank").optional().default(""),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message });
  const d = p.data, last4 = d.account_number.slice(-4), e = enc(d.account_number), upi = d.upi_id || null;
  await query(`SET NOCOUNT ON;
    IF EXISTS(SELECT 1 FROM bank_accounts WHERE user_id=$1)
      UPDATE bank_accounts SET holder_name=$2,bank_name=$3,account_enc=$4,account_last4=$5,ifsc=$6,upi_id=$7,status='submitted',updated_at=SYSUTCDATETIME() WHERE user_id=$1
    ELSE
      INSERT INTO bank_accounts(user_id,holder_name,bank_name,account_enc,account_last4,ifsc,upi_id) VALUES($1,$2,$3,$4,$5,$6,$7);`,
    [req.user.sub, d.holder_name, d.bank_name, e, last4, d.ifsc, upi]);
  res.json({ ok: true });
});
export default r;
