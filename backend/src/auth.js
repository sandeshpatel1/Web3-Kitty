import { Router } from "express";
import { z } from "zod";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { resetLink, redeem } from "./recovery.js";
import rateLimit from "express-rate-limit";
import { query } from "./db.js";
import { sendMail } from "./mailer.js";

const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, max: 30 });
const pw = z.string().min(10, "Use at least 10 characters").max(128)
  .refine(s => /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s), "Mix upper case, lower case and a number");
const cookieOpts = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7 * 864e5, path: "/" };
const sign = u => jwt.sign({ sub: u.id, role: u.role, ver: u.session_version ?? 0 }, process.env.JWT_SECRET, { expiresIn: "7d" });
const pub = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, kyc_status: u.kyc_status, role: u.role });
const audit = (req, uid, action) => query("INSERT INTO audit_log(user_id,action,ip) VALUES($1,$2,$3)", [uid, action, req.ip]).catch(() => {});
const bad = (res, e) => res.status(400).json({ error: e.issues?.[0]?.message || "Invalid input" });

export async function requireAuth(req, res, next) {
  try { req.user = jwt.verify(req.cookies.token, process.env.JWT_SECRET); }
  catch { return res.status(401).json({ error: "Not signed in" }); }
  const {rows:[user]}=await query("SELECT session_version,role FROM users WHERE id=$1",[req.user.sub]);
  if(!user || (req.user.ver ?? 0)!==user.session_version) return res.status(401).json({error:"Sign in again"});
  req.user.role=user.role;
  next();
}

r.post("/register", limiter, async (req, res) => {
  const p = z.object({
    name: z.string().trim().min(2, "Enter your full name").max(80),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
    dob: z.string().refine(d => (Date.now() - new Date(d)) / 3.156e10 >= 18, "You must be 18 or older"),
    password: pw,
    consent: z.literal(true, { errorMap: () => ({ message: "Please accept the terms to continue" }) }),
  }).safeParse(req.body);
  if (!p.success) return bad(res, p.error);
  const d = p.data;
  try {
    const { rows: [u] } = await query(
      "INSERT INTO users(name,email,phone,dob,password_hash) OUTPUT INSERTED.id,INSERTED.name,INSERTED.email,INSERTED.phone,INSERTED.kyc_status,INSERTED.role VALUES($1,$2,$3,$4,$5)",
      [d.name, d.email, d.phone, d.dob, await argon2.hash(d.password)]);
    audit(req, u.id, "register");
    res.cookie("token", sign(u), cookieOpts).status(201).json(pub(u));
  } catch (e) {
    const dup = [2627, 2601].includes(e.number) || [2627, 2601].includes(e.originalError?.number) || /duplicate key|UNIQUE KEY/i.test(e.message);
    if (!dup) console.error("register failed:", e);
    res.status(dup ? 409 : 500).json({ error: dup ? "Email or mobile already registered" : "Server error" });
  }
});

r.post("/login", limiter, async (req, res) => {
  const p = z.object({ email: z.string().toLowerCase().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Enter your email and password" });
  const { rows: [u] } = await query("SELECT id,name,email,phone,kyc_status,role,session_version,password_hash,failed_attempts,CASE WHEN locked_until>SYSUTCDATETIME() THEN 1 ELSE 0 END AS is_locked FROM users WHERE email=$1", [p.data.email]);
  const fail = () => res.status(401).json({ error: "Incorrect email or password" });
  if (!u) { await argon2.hash("timing"); return fail(); }
  if (u.is_locked)
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes or reset your password." });
  if (!(await argon2.verify(u.password_hash, p.data.password))) {
    await query(`UPDATE users SET locked_until=CASE WHEN failed_attempts+1>=5 THEN DATEADD(minute,15,SYSUTCDATETIME()) ELSE locked_until END,
      failed_attempts=CASE WHEN failed_attempts+1>=5 THEN 0 ELSE failed_attempts+1 END WHERE id=$1`, [u.id]);
    audit(req, u.id, "login_failed");
    return fail();
  }
  await query("UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=$1", [u.id]);
  audit(req, u.id, "login");
  res.cookie("token", sign(u), cookieOpts).json(pub(u));
});

r.post("/forgot", limiter, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const { rows: [u] } = await query("SELECT id FROM users WHERE email=$1", [email]);
  if(process.env.NODE_ENV==="production") return res.status(503).json({error:"Password recovery email delivery is not configured. Contact support."});
  if (u) {
    await sendMail(email, "Reset your Circle password", (await resetLink(u.id))+"\nValid for 30 minutes.");
    audit(req, u.id, "reset_requested");
  }
  res.json({ ok: true, local: process.env.NODE_ENV !== "production" });
});

r.post("/reset", limiter, async (req, res) => {
  const p = z.object({ token: z.string().length(64), password: pw }).safeParse(req.body);
  if (!p.success) return bad(res, p.error);
  const t=await redeem(p.data.token,await argon2.hash(p.data.password));
  if (!t) return res.status(400).json({ error: "This reset link is invalid or has expired" });
  res.clearCookie("token",{path:"/"});
  audit(req, t.user_id, "password_reset");
  res.json({ ok: true });
});

r.get("/me", requireAuth, async (req, res) => {
  const { rows: [u] } = await query("SELECT id,name,email,phone,kyc_status,role FROM users WHERE id=$1", [req.user.sub]);
  u ? res.json(pub(u)) : res.status(401).json({ error: "Not signed in" });
});
r.post("/logout", (_req, res) => res.clearCookie("token", { path: "/" }).json({ ok: true }));
r.post("/change-password", requireAuth, async (req, res) => {
  const p = z.object({ current: z.string().min(1, "Enter your current password"), password: pw }).safeParse(req.body);
  if (!p.success) return bad(res, p.error);
  const { rows: [u] } = await query("SELECT password_hash FROM users WHERE id=$1", [req.user.sub]);
  if (!u || !(await argon2.verify(u.password_hash, p.data.current))) return res.status(400).json({ error: "Current password is incorrect" });
  const {rows:[updated]}=await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    DECLARE @changed INT;
    UPDATE users SET password_hash=$1,session_version=session_version+1 WHERE id=$2 AND session_version=$3;
    SET @changed=@@ROWCOUNT;
    IF @changed=1 UPDATE password_resets SET used=1 WHERE user_id=$2;
    COMMIT; SELECT id,role,session_version FROM users WHERE id=$2 AND @changed=1;`,
    [await argon2.hash(p.data.password),req.user.sub,req.user.ver??0]);
  if(!updated) return res.status(409).json({error:"Sign in again"});
  res.cookie("token",sign(updated),cookieOpts);
  audit(req, req.user.sub, "password_changed");
  res.json({ ok: true });
});
export default r;
