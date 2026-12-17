import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import { anchorCycle } from "./chain.js";

const r = Router();
r.use(requireAuth);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
for (const p of ["id", "cid"]) r.param(p, (req, res, next, v) => (UUID.test(v) ? next() : res.status(404).json({ error: "Not found" })));
const fail = (res, code, msg) => res.status(code).json({ error: msg });
const audit = (req, action) => query("INSERT INTO audit_log(user_id,action,ip) VALUES($1,$2,$3)", [req.user.sub, action, req.ip]).catch(() => {});
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const isAdmin = async uid => ["admin", "superadmin"].includes((await query("SELECT role FROM users WHERE id=$1", [uid])).rows[0]?.role);
const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };
const ERR = { not_collecting: "This cycle is not collecting payments", not_bidding: "Bidding is not open for this cycle", not_member: "You are not a member of this circle",
  already_paid: "You have already paid this cycle", already_won: "You have already received a payout", too_high: "That discount is above the circle limit" };

// Deterministic summary of a closed cycle: this is what gets hashed and anchored on-chain.
export async function cyclePayload(cid) {
  const { rows: [c] } = await query("SELECT CONVERT(varchar(36),kitty_id) AS k, cycle_no AS n, CONVERT(varchar(36),winner_id) AS w, winning_discount_pct AS d, payout_paise AS p FROM cycles WHERE id=$1", [cid]);
  const { rows: e } = await query("SELECT CONVERT(varchar(36),user_id) AS u, entry_type AS t, amount_paise AS a FROM ledger_entries WHERE cycle_id=$1 ORDER BY id", [cid]);
  return { k: c.k, n: Number(c.n), w: c.w, d: Number(c.d), p: Number(c.p), e: e.map(x => [x.u, x.t, Number(x.a)]) };
}

r.post("/kitties/join", async (req, res) => {
  const code = String(req.body.code || "").trim().toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(code)) return fail(res, 400, "Enter the 8-character invite code");
  const { rows: [k] } = await query("SELECT id,max_members,status,(SELECT COUNT(*) FROM kitty_members m WHERE m.kitty_id=kitties.id) AS n FROM kitties WHERE LEFT(CONVERT(varchar(36),id),8)=$1", [code]);
  if (!k) return fail(res, 404, "No circle found for that code");
  if (k.status !== "open") return fail(res, 400, "This circle has already started");
  if (Number(k.n) >= Number(k.max_members)) return fail(res, 400, "This circle is full");
  try { await query("INSERT INTO kitty_members(kitty_id,user_id) VALUES($1,$2)", [k.id, req.user.sub]); } catch { return fail(res, 409, "You are already in this circle"); }
  audit(req, "join_circle"); res.json({ ok: true });
});

r.post("/kitties/:id/start", async (req, res) => {
  const { rows: [k] } = await query("SELECT id,created_by,status,frequency,(SELECT COUNT(*) FROM kitty_members m WHERE m.kitty_id=kitties.id) AS n FROM kitties WHERE id=$1", [req.params.id]);
  if (!k) return fail(res, 404, "Circle not found");
  if (!same(k.created_by, req.user.sub)) return fail(res, 403, "Only the creator can start the circle");
  if (k.status !== "open") return fail(res, 400, "This circle has already started");
  const n = Number(k.n); if (n < 2) return fail(res, 400, "Add at least 2 members first");
  const dates = Array.from({ length: n }, (_, i) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + MONTHS[k.frequency] * (i + 1)); return d.toISOString().slice(0, 10); });
  const rows = dates.map((_, i) => `($1,${i + 1},$${i + 2},'${i ? "scheduled" : "collecting"}')`).join(",");
  await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    UPDATE kitties SET status='active', max_members=${n} WHERE id=$1 AND status='open';
    INSERT INTO cycles(kitty_id,cycle_no,due_date,status) VALUES ${rows}; COMMIT;`, [k.id, ...dates]);
  audit(req, "start_circle"); res.json({ ok: true, cycles: n });
});

r.get("/kitties/:id", async (req, res) => {
  const { rows: [m] } = await query("SELECT 1 AS x FROM kitty_members WHERE kitty_id=$1 AND user_id=$2", [req.params.id, req.user.sub]);
  if (!m && !(await isAdmin(req.user.sub))) return fail(res, 404, "Circle not found");
  const { rows: [kitty] } = await query("SELECT id,name,created_by,contribution_paise,frequency,max_members,max_discount_pct,status,LEFT(CONVERT(varchar(36),id),8) AS code FROM kitties WHERE id=$1", [req.params.id]);
  if (!kitty) return fail(res, 404, "Circle not found");
  const { rows: members } = await query("SELECT u.name,m.has_won FROM kitty_members m JOIN users u ON u.id=m.user_id WHERE m.kitty_id=$1 ORDER BY m.joined_at", [req.params.id]);
  const { rows: cycles } = await query(`SELECT c.id,c.cycle_no,CONVERT(varchar(10),c.due_date,23) AS due_date,c.status,u.name AS winner,c.winning_discount_pct,c.payout_paise,c.anchor_tx
    FROM cycles c LEFT JOIN users u ON u.id=c.winner_id WHERE c.kitty_id=$1 ORDER BY c.cycle_no`, [req.params.id]);
  res.json({ kitty, members, cycles });
});

r.get("/my/cycles", async (req, res) => {
  const { rows } = await query(`SELECT k.id AS kitty_id,k.name,k.contribution_paise AS amount,k.max_discount_pct,k.max_members AS members,c.id AS cycle_id,c.cycle_no,
    CONVERT(varchar(10),c.due_date,23) AS due_date,c.status,
    (SELECT COUNT(*) FROM contributions x WHERE x.cycle_id=c.id) AS paid_count,
    (SELECT COUNT(*) FROM contributions x WHERE x.cycle_id=c.id AND x.user_id=$1) AS i_paid,
    m.has_won,(SELECT discount_pct FROM bids b WHERE b.cycle_id=c.id AND b.user_id=$1) AS my_bid,(SELECT MAX(discount_pct) FROM bids b WHERE b.cycle_id=c.id) AS top_bid
    FROM kitties k JOIN kitty_members m ON m.kitty_id=k.id AND m.user_id=$1 JOIN cycles c ON c.kitty_id=k.id AND c.status IN('collecting','bidding')
    WHERE k.status='active' ORDER BY c.due_date`, [req.user.sub]);
  res.json(rows);
});

// TEST MODE: records the payment in the ledger. In production this runs from a payment-gateway webhook instead.
r.post("/cycles/:cid/contribute", async (req, res) => {
  const { rows: [o] } = await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    DECLARE @k UNIQUEIDENTIFIER,@st VARCHAR(12),@c BIGINT,@n INT,@paid INT;
    SELECT @k=kitty_id,@st=status FROM cycles WITH (UPDLOCK) WHERE id=$1;
    IF @st IS NULL OR @st<>'collecting' BEGIN ROLLBACK; SELECT 'not_collecting' AS err; RETURN; END
    IF NOT EXISTS(SELECT 1 FROM kitty_members WHERE kitty_id=@k AND user_id=$2) BEGIN ROLLBACK; SELECT 'not_member' AS err; RETURN; END
    IF EXISTS(SELECT 1 FROM contributions WHERE cycle_id=$1 AND user_id=$2) BEGIN ROLLBACK; SELECT 'already_paid' AS err; RETURN; END
    SELECT @c=contribution_paise FROM kitties WHERE id=@k;
    INSERT INTO contributions(cycle_id,user_id,amount_paise,idempotency_key) VALUES($1,$2,@c,$3);
    INSERT INTO ledger_entries(kitty_id,cycle_id,user_id,entry_type,amount_paise) VALUES(@k,$1,$2,'contribution',@c);
    SELECT @n=COUNT(*) FROM kitty_members WHERE kitty_id=@k; SELECT @paid=COUNT(*) FROM contributions WHERE cycle_id=$1;
    IF @paid>=@n UPDATE cycles SET status='bidding' WHERE id=$1;
    COMMIT; SELECT 'ok' AS result,@paid AS paid,@n AS total;`, [req.params.cid, req.user.sub, crypto.randomUUID()]);
  if (o?.err) return fail(res, 400, ERR[o.err]);
  audit(req, "contribute"); res.json(o);
});

r.post("/cycles/:cid/bid", async (req, res) => {
  const p = z.object({ discount_pct: z.coerce.number().int().min(0) }).safeParse(req.body);
  if (!p.success) return fail(res, 400, "Enter a whole-number discount");
  const { rows: [o] } = await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    DECLARE @k UNIQUEIDENTIFIER,@st VARCHAR(12),@max INT,@won BIT;
    SELECT @k=kitty_id,@st=status FROM cycles WITH (UPDLOCK) WHERE id=$1;
    IF @st IS NULL OR @st<>'bidding' BEGIN ROLLBACK; SELECT 'not_bidding' AS err; RETURN; END
    SELECT @max=max_discount_pct FROM kitties WHERE id=@k;
    SELECT @won=has_won FROM kitty_members WHERE kitty_id=@k AND user_id=$2;
    IF @won IS NULL BEGIN ROLLBACK; SELECT 'not_member' AS err; RETURN; END
    IF @won=1 BEGIN ROLLBACK; SELECT 'already_won' AS err; RETURN; END
    IF $3>@max BEGIN ROLLBACK; SELECT 'too_high' AS err; RETURN; END
    IF EXISTS(SELECT 1 FROM bids WHERE cycle_id=$1 AND user_id=$2) UPDATE bids SET discount_pct=$3,created_at=SYSUTCDATETIME() WHERE cycle_id=$1 AND user_id=$2 AND discount_pct<$3
    ELSE INSERT INTO bids(cycle_id,user_id,discount_pct) VALUES($1,$2,$3);
    COMMIT; SELECT 'ok' AS result;`, [req.params.cid, req.user.sub, p.data.discount_pct]);
  if (o?.err) return fail(res, 400, ERR[o.err]);
  audit(req, "bid"); res.json(o);
});

// Winner = highest discount (earliest bid wins ties). No bids => a random eligible member, 0% discount.
// Discount is shared equally by all members as dividend, so the pot always nets to exactly zero.
r.post("/cycles/:cid/close", async (req, res) => {
  const { rows: [c] } = await query("SELECT k.created_by FROM cycles c JOIN kitties k ON k.id=c.kitty_id WHERE c.id=$1", [req.params.cid]);
  if (!c) return fail(res, 404, "Cycle not found");
  if (!same(c.created_by, req.user.sub) && !(await isAdmin(req.user.sub))) return fail(res, 403, "Only the circle creator or an admin can close a cycle");
  const { rows: [o] } = await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    DECLARE @k UNIQUEIDENTIFIER,@st VARCHAR(12),@no INT,@n INT,@c BIGINT,@pot BIGINT,@w UNIQUEIDENTIFIER,@d INT,@disc BIGINT,@div BIGINT,@pay BIGINT;
    SELECT @k=kitty_id,@st=status,@no=cycle_no FROM cycles WITH (UPDLOCK) WHERE id=$1;
    IF @st IS NULL OR @st<>'bidding' BEGIN ROLLBACK; SELECT 'not_bidding' AS err; RETURN; END
    SELECT @n=COUNT(*) FROM kitty_members WHERE kitty_id=@k; SELECT @c=contribution_paise FROM kitties WHERE id=@k; SET @pot=@c*@n;
    SELECT TOP 1 @w=b.user_id,@d=b.discount_pct FROM bids b JOIN kitty_members m ON m.kitty_id=@k AND m.user_id=b.user_id AND m.has_won=0 WHERE b.cycle_id=$1 ORDER BY b.discount_pct DESC,b.created_at ASC;
    IF @w IS NULL SELECT TOP 1 @w=user_id FROM kitty_members WHERE kitty_id=@k AND has_won=0 ORDER BY NEWID();
    SET @d=ISNULL(@d,0); SET @disc=(@pot*@d)/100; SET @div=@disc/@n; SET @pay=@pot-@div*@n;
    UPDATE cycles SET status='closed',winner_id=@w,winning_discount_pct=@d,payout_paise=@pay WHERE id=$1;
    UPDATE kitty_members SET has_won=1 WHERE kitty_id=@k AND user_id=@w;
    INSERT INTO ledger_entries(kitty_id,cycle_id,user_id,entry_type,amount_paise) VALUES(@k,$1,@w,'payout',-@pay);
    IF @div>0 INSERT INTO ledger_entries(kitty_id,cycle_id,user_id,entry_type,amount_paise) SELECT @k,$1,user_id,'dividend',-@div FROM kitty_members WHERE kitty_id=@k;
    UPDATE cycles SET status='collecting' WHERE kitty_id=@k AND cycle_no=@no+1;
    IF NOT EXISTS(SELECT 1 FROM cycles WHERE kitty_id=@k AND status<>'closed') UPDATE kitties SET status='completed' WHERE id=@k;
    COMMIT; SELECT 'ok' AS result,@d AS discount,@pay AS payout,@div AS dividend;`, [req.params.cid]);
  if (o?.err) return fail(res, 400, ERR[o.err]);
  audit(req, "close_cycle"); res.json(o);
  (async () => { const a = await anchorCycle(await cyclePayload(req.params.cid)); if (a) await query("UPDATE cycles SET anchor_hash=$1,anchor_tx=$2 WHERE id=$3", [a.hash, a.tx, req.params.cid]); })().catch(() => {});
});

r.get("/wallet", async (req, res) => {
  const { rows: entries } = await query(`SELECT TOP 100 e.id,e.entry_type,e.amount_paise,k.name AS circle,CONVERT(varchar(19),e.created_at,120) AS at
    FROM ledger_entries e JOIN kitties k ON k.id=e.kitty_id WHERE e.user_id=$1 ORDER BY e.id DESC`, [req.user.sub]);
  const { rows: t } = await query("SELECT entry_type,SUM(amount_paise) AS total FROM ledger_entries WHERE user_id=$1 GROUP BY entry_type", [req.user.sub]);
  const g = k => Number(t.find(x => x.entry_type === k)?.total || 0);
  res.json({ contributed: g("contribution"), received: -g("payout"), dividends: -g("dividend"), entries });
});
export default r;
