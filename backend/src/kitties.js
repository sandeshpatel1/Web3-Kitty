import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
const r = Router();
r.use(requireAuth);
r.get("/", async (req, res) => {
  const { rows } = await query(`SELECT k.id,k.name,k.contribution_paise,k.frequency,k.max_members,k.status,k.created_by,LEFT(CONVERT(varchar(36),k.id),8) AS code, (SELECT count(*) FROM kitty_members m WHERE m.kitty_id=k.id) AS members
    FROM kitties k JOIN kitty_members km ON km.kitty_id=k.id WHERE km.user_id=$1 ORDER BY k.created_at DESC`, [req.user.sub]);
  res.json(rows);
});
r.post("/", async (req, res) => {
  const p = z.object({
    name: z.string().trim().min(3, "Give the circle a name").max(60),
    amount_rupees: z.coerce.number().int().min(100, "Minimum contribution is ₹100").max(1_000_000),
    frequency: z.enum(["monthly", "quarterly", "yearly"]),
    max_members: z.coerce.number().int().min(2, "At least 2 members").max(60),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message });
  const d = p.data;
  const id = crypto.randomUUID();
  const { rows: [k] } = await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    INSERT INTO kitties(id,name,created_by,contribution_paise,frequency,max_members) VALUES($1,$2,$3,$4,$5,$6);
    INSERT INTO kitty_members(kitty_id,user_id) VALUES($1,$3);
    COMMIT;
    SELECT id,name,contribution_paise,frequency,max_members,status,created_by,LEFT(CONVERT(varchar(36),id),8) AS code, 1 AS members FROM kitties WHERE id=$1;`,
    [id, d.name, req.user.sub, d.amount_rupees * 100, d.frequency, d.max_members]);
  res.status(201).json(k);
});
export default r;
