import { randomBytes } from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import { configured, requestPay, paymentStatus, checkoutUrl } from "./binanceClient.js";

const router = Router();
router.use(requireAuth);

export async function orders(req, res, admin = false) {
  const { rows } = await query(`SELECT TOP 100 b.ref,CONVERT(varchar(24),b.amount) AS amount,b.status,
    CONVERT(varchar(19),b.created_at,120) AS created,CONVERT(varchar(19),b.checked_at,120) AS checked,
    ${admin ? "u.email" : "CASE WHEN b.status='PENDING' THEN b.checkout END AS checkout"}
    FROM binance_orders b JOIN users u ON b.user_id=u.id
    ${admin ? "" : "WHERE b.user_id=$1"} ORDER BY b.created_at DESC`, admin ? [] : [req.user.sub]);
  res.json({ enabled:configured(), rows });
}
router.get("/", (req,res) => orders(req,res));
router.post("/", rateLimit({windowMs:60000,max:5}), async (req,res) => {
  if (!configured()) return res.status(503).json({error:"Binance Pay unavailable"});
  const amount = req.body?.amount;
  if (typeof amount !== "string" || !/^\d{1,7}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0)
    return res.status(400).json({error:"Enter a positive USDT amount with up to two decimal places."});
  if (process.env.REQUIRE_KYC_FOR_CRYPTO === "1") {
    const {rows} = await query("SELECT kyc_status FROM users WHERE id=$1",[req.user.sub]);
    if (rows[0]?.kyc_status !== "verified") return res.status(403).json({error:"Complete KYC first"});
  }
  const ref = randomBytes(16).toString("hex");
  let checkout;
  try {
    const result = await requestPay("v3/order", {
      env:{terminalType:"WEB"}, merchantTradeNo:ref, orderAmount:Number(amount), currency:"USDT",
      description:"Circle payment", goodsDetails:[{goodsType:"02",goodsCategory:"Z000",
        referenceGoodsId:ref,goodsName:"Circle payment"}]
    });
    checkout = checkoutUrl(result.checkoutUrl);
  } catch {
    return res.status(502).json({error:"Binance Pay could not start checkout. Check merchant configuration."});
  }
  await query("INSERT INTO binance_orders(ref,user_id,amount,checkout) VALUES($1,$2,$3,$4)",
    [ref,req.user.sub,amount,checkout]);
  res.json({checkout});
});

// Only authenticated server-to-server queries can mark an order paid.
export function startOrderChecks() {
  if (!configured()) return;
  async function check() {
    try {
      const {rows} = await query(`SELECT TOP 20 ref,CONVERT(varchar(24),amount) AS amount FROM binance_orders
        WHERE status='PENDING' ORDER BY checked_at,created_at`);
      for (const row of rows) {
        let status = "PENDING";
        try {
          status = paymentStatus(row, await requestPay("v2/order/query",{merchantTradeNo:row.ref}));
        } catch {
          console.warn("Binance Pay verification failed",row.ref);
        }
        await query(`UPDATE binance_orders SET status=$1,checked_at=SYSUTCDATETIME(),
          paid_at=CASE WHEN $1='PAID' THEN SYSUTCDATETIME() END WHERE ref=$2 AND status='PENDING'`,
          [status,row.ref]);
      }
    } catch { console.warn("Unable to refresh Binance Pay orders"); }
    finally { setTimeout(check,20000).unref(); }
  }
  check();
}
export default router;
