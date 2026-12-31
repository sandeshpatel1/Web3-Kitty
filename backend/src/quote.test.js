import test from "node:test";
import assert from "node:assert/strict";
import {quote,matches} from "./quote.js";
test("quotes round up once in integer base units",()=>{
 assert.equal(quote(10000,10000,6),"1000000");
 assert.equal(quote(10000,8500,2),"118");
 assert.equal(quote(10000,8500,6),"1176471");
 for(const rate of [0,-1,1.1,NaN]) assert.throws(()=>quote(10000,rate,6));
});
test("only exact sender, treasury, units and window match",()=>{
 const i={sender:"a",treasury:"b",exact_units:"9007199254740993",started:20,deadline:30};
 const v={from:"a",to:"b",amount:9007199254740993n};
 assert.ok(matches(i,v,21));
 for(const patch of [{from:"c"},{to:"d"},{amount:9007199254740992n}]) assert.ok(!matches(i,{...v,...patch},21));
 for(const t of [19,31]) assert.ok(!matches(i,v,t));
});