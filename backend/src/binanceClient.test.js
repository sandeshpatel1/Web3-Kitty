import test from "node:test";
import assert from "node:assert/strict";
import { checkoutUrl, paymentStatus, requestPay } from "./binanceClient.js";

const order = {ref:"abc",amount:"10.50"};
const paid = {merchantTradeNo:"abc",currency:"USDT",orderAmount:"10.50000000",status:"PAID"};
test("only matching paid orders settle", () => {
  assert.equal(paymentStatus(order,paid),"PAID");
  for (const patch of [{currency:"ETH"},{merchantTradeNo:"def"},{orderAmount:undefined,totalFee:"10.50"},{orderAmount:10},{orderAmount:"10.501"}])
    assert.throws(() => paymentStatus(order,{...paid,...patch}));
  assert.equal(paymentStatus(order,{...paid,status:"INITIAL"}),"PENDING");
  assert.equal(paymentStatus(order,{...paid,status:"EXPIRED"}),"EXPIRED");
});
test("only trusted Binance checkout URLs", () => {
  assert.equal(checkoutUrl("https://pay.binance.com/a"),"https://pay.binance.com/a");
  assert.throws(() => checkoutUrl("https://pay.binance.com.example.org"));
  assert.throws(() => checkoutUrl("http://pay.binance.com"));
});
test("signed merchant requests fail closed", async () => {
  process.env.BINANCE_PAY_ENABLED="0";
  await assert.rejects(requestPay("v3/order",{}));
  Object.assign(process.env,{BINANCE_PAY_ENABLED:"1",BINANCE_PAY_API_KEY:"test",BINANCE_PAY_SECRET:"dummy"});
  const data = await requestPay("v2/order/query",{merchantTradeNo:order.ref},async (url,opts) => {
    assert.equal(url,"https://bpay.binanceapi.com/binancepay/openapi/v2/order/query");
    assert.match(opts.headers["BinancePay-Signature"],/^[A-F0-9]{128}$/);
    assert.equal(JSON.parse(opts.body).merchantTradeNo,order.ref);
    return {ok:true,json:async () => ({status:"SUCCESS",data:paid})};
  });
  assert.deepEqual(data,paid);
  await assert.rejects(requestPay("v3/order",{},async () => ({ok:false})));
});
