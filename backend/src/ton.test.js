import {test} from "node:test";
import assert from "node:assert/strict";
import {Address, beginCell} from "@ton/core";
import {treasuryState,tonConfig,readTonPayment} from "./ton.js";
const dest=new Address(0,Buffer.alloc(32,1)),src=new Address(0,Buffer.alloc(32,2));
test("TON needs an explicit network, rate and matching address",()=>{
 assert.equal(tonConfig({}),null);
 const env={TON_RATE_PAISE:"100",TON_TREASURY_ADDRESS:dest.toString({testOnly:true}),TON_NETWORK:"mainnet"};
 assert.equal(tonConfig(env),null);
 assert.equal(tonConfig({...env,TON_NETWORK:"testnet"}).network,"testnet");
});
test("only successful native TON with exact memo, destination, time and amount qualifies",()=>{
 const i={id:"f".repeat(32),started:20,deadline:40,exact_units:"100"};
 const tx={address:BigInt("0x"+dest.hash.toString("hex")),now:30,
  description:{type:"generic",computePhase:{type:"vm",success:true}},
  inMessage:{info:{type:"internal",src,dest,value:{coins:100n}},body:beginCell().storeUint(0,32).storeStringTail(i.id).endCell()}};
 assert.ok(readTonPayment(tx,dest,i));
 assert.ok(!readTonPayment(tx,dest,{...i,id:"b".repeat(32)}));
 assert.ok(!readTonPayment({...tx,now:42},dest,i));
 assert.ok(!readTonPayment({...tx,description:{...tx.description,aborted:true}},dest,i));
 for(const change of [{src:dest},{dest:src},{bounced:true},{value:{coins:99n}}])
  assert.ok(!readTonPayment({...tx,inMessage:{...tx.inMessage,info:{...tx.inMessage.info,...change}}},dest,i));
});
test("testnet checkout checks the treasury and fails closed on provider errors",async()=>{
 const config={network:"testnet",recipient:"example"};
 for(const state of ["active","uninitialized","frozen"]){
  const check=await treasuryState(config,async url=>{
   assert.equal(new URL(url).hostname,"testnet.toncenter.com");
   return {ok:true,json:async()=>({ok:true,result:{state}})};
  });
  assert.equal(check,state);
 }
 assert.equal(await treasuryState(config,async()=>{throw Error()}),"unavailable");
});
