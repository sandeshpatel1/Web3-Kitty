import test from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { inspectDeposit } from "./deposit.js";

const abi = new Interface(["event Transfer(address indexed from,address indexed to,uint256 value)"]);
const sender = "0x" + "12".repeat(20);
const cfg = {token:"0x" + "34".repeat(20), treasury:"0x" + "56".repeat(20), minConf:3};
const log = (units, to=cfg.treasury) => ({
  address:cfg.token, ...abi.encodeEventLog("Transfer",[sender,to,units])
});
const receipt = {status:1, confirmations: async () => 3, blockNumber:42, logs:[log(9007199254740993n)]};
test("preserves exact withdrawal units",async () => {
  assert.deepEqual(await inspectDeposit(receipt,cfg),{sender,units:"9007199254740993",block:42});
});
for (const [name,patch] of Object.entries({
  reverted:{status:0}, pending:{confirmations:async () => 2},
  wrongToken:{logs:[{...log(5),address:sender}]}, wrongRecipient:{logs:[log(5,sender)]},
  ambiguous:{logs:[log(1),log(2)]}, zero:{logs:[log(0)]}, overflow:{logs:[log(10n**19n)]}
})) test("rejects " + name, () => assert.rejects(inspectDeposit({...receipt,...patch},cfg)));

test("treasury cannot claim transfers to itself",async()=>{
 const event=abi.encodeEventLog("Transfer",[cfg.treasury,cfg.treasury,1n]);
 await assert.rejects(inspectDeposit({...receipt,logs:[{address:cfg.token,...event}]},cfg),/itself/);
});
