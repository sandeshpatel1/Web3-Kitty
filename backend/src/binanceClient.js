import { createHmac, randomBytes } from "node:crypto";

export const configured = () => Boolean(process.env.BINANCE_PAY_ENABLED === "1" &&
  process.env.BINANCE_PAY_API_KEY && process.env.BINANCE_PAY_SECRET);

export async function requestPay(path, payload, send = fetch) {
  if (!configured()) throw Error("Merchant unavailable");
  const timestamp = String(Date.now()), nonce = randomBytes(16).toString("hex");
  const body = JSON.stringify(payload);
  const signature = createHmac("sha512", process.env.BINANCE_PAY_SECRET)
    .update([timestamp,nonce,body,""].join("\n")).digest("hex").toUpperCase();
  const response = await send("https://bpay.binanceapi.com/binancepay/openapi/" + path, {
    method:"POST", body, redirect:"error", signal:AbortSignal.timeout(10000),
    headers: {
      "Content-Type":"application/json", "BinancePay-Timestamp":timestamp,
      "BinancePay-Nonce":nonce, "BinancePay-Certificate-SN":process.env.BINANCE_PAY_API_KEY,
      "BinancePay-Signature":signature
    }
  });
  if (!response.ok) throw Error("Merchant unavailable");
  const result = await response.json();
  if (result.status !== "SUCCESS" || !result.data) throw Error("Merchant request declined");
  return result.data;
}

export function checkoutUrl(value) {
  const url = new URL(value);
  if (url.origin !== "https://pay.binance.com" || url.username || url.password || url.href.length > 2048)
    throw Error("Unexpected checkout URL");
  return url.href;
}

export function paymentStatus(order, data) {
  if (data.merchantTradeNo !== order.ref) throw Error("Order mismatch");
  if (["CANCELED","EXPIRED","ERROR"].includes(data.status)) return data.status;
  if (data.status !== "PAID") return "PENDING";
  const fee = String(data.orderAmount);
  if (data.currency !== "USDT" || !/^\d{1,12}(\.\d{1,2}0*)?$/.test(fee) ||
      Number(fee) !== Number(order.amount)) throw Error("Payment mismatch");
  return "PAID";
}
