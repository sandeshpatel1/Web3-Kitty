import {test} from "node:test";
import assert from "node:assert/strict";
import {listenWallets} from "../src/walletDiscovery.js";
test("discovers Bitget alongside MetaMask without duplicating providers and removes listeners",()=>{
 const browser=new EventTarget(), mask={request(){},isMetaMask:true}, bitget={request(){}};
 browser.bitkeep={ethereum:bitget};
 browser.ethereum=mask;
 const announce=(provider,name)=>browser.dispatchEvent(new CustomEvent("eip6963:announceProvider",{detail:{provider,info:{name}}}));
 browser.addEventListener("eip6963:requestProvider",()=>announce(mask,"MetaMask"));
 let list=[];
 const stop=listenWallets(browser,items=>{list=items});
 assert.deepEqual(list.map(c=>c.label),["MetaMask","Bitget Wallet"]);
 assert.equal(list[1].provider,bitget);
 announce(bitget,"Duplicate");
 announce({request(){}},"Rabby");
 stop();
 announce({request(){}},"Late");
 assert.equal(list.length,3);
});
test("no extensions means no simulated providers",()=>{
 let list=[];
 listenWallets(new EventTarget(),items=>{list=items})();
 assert.deepEqual(list,[]);
});