import {Blockchain} from "@ton/sandbox";
import {Address, toNano, SendMode} from "@ton/core";
import {randomBytes} from "node:crypto";
import {createRelay,receiptFor} from "./relay.js";
import {test} from "node:test";
import assert from "node:assert/strict";

test("testnet wallet signs and delivers exactly once to the intended TON account",async()=>{
 const chain=await Blockchain.create();
 const receiver=await chain.treasury("receiver");
 const sender=await chain.treasury("funding");
 const recipient=receiver.address.toString({bounceable:false,testOnly:true});
 const relay=createRelay(randomBytes(32).toString("hex"),{network:"testnet",recipient,rate:100000},{open:w=>chain.openContract(w)});
 await sender.send({to:Address.parse(relay.sender),value:toNano("2"),bounce:false,sendMode:SendMode.PAY_GAS_SEPARATELY});
 const id=randomBytes(16).toString("hex");
 const nano=toNano("0.1");
 const result=await relay.send(id,nano);
 const rows=result.transactions.map(tx=>({tx,hash:tx.hash().toString("hex")}));
 const item={id,relay_nano:String(nano),relay_sender:relay.sender,ton_recipient:recipient,broadcast_time:0};
 assert.ok(receiptFor(item,rows));
 assert.ok(!receiptFor({...item,id:"0".repeat(32)},rows));
 assert.ok(!receiptFor({...item,relay_sender:sender.address.toString()},rows));
 assert.ok(!receiptFor({...item,relay_nano:"1"},rows));
 await assert.rejects(relay.send(id,toNano("2")));
 assert.equal(createRelay("a".repeat(64),{network:"mainnet",recipient},{}),null);
});