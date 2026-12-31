import { Address, Cell, loadTransaction } from "@ton/core";

export function tonConfig(env=process.env){
  try {
    const network=env.TON_NETWORK, rate=Number(env.TON_RATE_PAISE);
    if(!["testnet","mainnet"].includes(network) || !Number.isSafeInteger(rate) || rate<=0 || rate>2147483647) return null;
    const {address,isTestOnly}=Address.parseFriendly(env.TON_TREASURY_ADDRESS);
    if(isTestOnly !== (network==="testnet") || address.workChain!==0 || address.hash.every(b=>!b)) return null;
    return {network,rate,recipient:address.toString({bounceable:false,testOnly:isTestOnly})};
  }catch{return null}
}

export function readTonPayment(tx,recipient,i){
  const m=tx.inMessage, d=tx.description;
  if(d.type!=="generic" || d.aborted || d.destroyed || d.computePhase.type!=="vm" || !d.computePhase.success ||
    (d.actionPhase && !d.actionPhase.success) || m?.info.type!=="internal" || m.info.bounced ||
    !recipient.equals(m.info.dest) || recipient.equals(m.info.src) ||
    tx.address!==BigInt("0x"+recipient.hash.toString("hex")) ||
    m.info.value.coins!==BigInt(i.exact_units) || tx.now<Number(i.started) || tx.now>Number(i.deadline)) return false;
  const body=m.body.beginParse();
  return body.remainingBits===288 && body.remainingRefs===0 && body.loadUint(32)===0 && body.loadStringTail()===i.id;
}

export async function tonReceipts(config){
  const host=config.network==="testnet"?"testnet.toncenter.com":"toncenter.com";
  const headers=process.env.TONCENTER_API_KEY ? {"X-API-Key":process.env.TONCENTER_API_KEY} : {};
  const response=await fetch("https://"+host+"/api/v2/getTransactions?address="+config.recipient+"&limit=100",{headers,signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw Error("TON provider unavailable");
  const data=await response.json();
  if(!data.ok || !Array.isArray(data.result)) throw Error("Invalid TON response");
  const receipts=[];
  for(const item of data.result){
    try{
      const cell=Cell.fromBase64(item.data);
      receipts.push({tx:loadTransaction(cell.beginParse()),hash:cell.hash().toString("hex")});
    }catch{ /* Ignore unrelated unsupported message formats. */ }
  }
  return receipts;
}
export function matchTon(receipts,config,i){
  const address=Address.parse(config.recipient);
  return receipts.find(({tx})=>readTonPayment(tx,address,i));
}
export async function treasuryState(config, send=fetch){
  const host=config.network==="testnet"?"testnet.toncenter.com":"toncenter.com";
  const headers=process.env.TONCENTER_API_KEY ? {"X-API-Key":process.env.TONCENTER_API_KEY} : {};
  try{
    const response=await send("https://"+host+"/api/v2/getAddressInformation?address="+config.recipient,{headers,signal:AbortSignal.timeout(7000)});
    if(!response.ok) return "unavailable";
    const data=await response.json();
    return data.ok && ["active","uninitialized","frozen"].includes(data.result?.state) ? data.result.state : "unavailable";
  }catch{return "unavailable"}
}
