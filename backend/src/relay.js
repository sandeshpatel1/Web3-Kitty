import {WalletContractV5R1,TonClient} from "@ton/ton";
import {Address,internal,SendMode} from "@ton/core";
import {keyPairFromSeed} from "@ton/crypto";
import {tonConfig,tonReceipts,readTonPayment,treasuryState} from "./ton.js";

export function createRelay(seed,tc,client){
  if(tc?.network!=="testnet" || !Address.parseFriendly(tc.recipient).isTestOnly || !/^[a-f0-9]{64}$/.test(seed)) return null;
  const keys=keyPairFromSeed(Buffer.from(seed,"hex"));
  const wallet=WalletContractV5R1.create({publicKey:keys.publicKey,walletId:{
    networkGlobalId:-3,context:{walletVersion:"v5r1",workchain:0,subwalletNumber:0}
  }});
  const destination=Address.parse(tc.recipient);
  if(destination.equals(wallet.address)) return null;
  const sender=wallet.address.toString({testOnly:true,bounceable:false});
  const opened=client.open(wallet);
  return {
    sender, recipient:tc.recipient,rate:tc.rate,
    async balance(){return client.getBalance(wallet.address)},
    async send(id,nano){
      if(!/^[0-9a-f]{32}$/.test(id) || nano<=0n || nano>1000000000n) throw Error("Invalid relay payment");
      return opened.sendTransfer({secretKey:keys.secretKey,seqno:await opened.getSeqno(),
        sendMode:SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
        messages:[internal({to:destination,value:nano,bounce:true,body:id})]});
    }
  };
}

export function testRelay(){
  if(process.env.NODE_ENV==="production" || process.env.CHAIN_ID!=="11155111" ||
    process.env.TEST_TOKEN!=="1" || process.env.TOKEN_SYMBOL!=="mUSDC" || process.env.TOKEN_DECIMALS!=="6" ||
    !process.env.TON_RELAY_TEST_SEED) return null;
  return createRelay(process.env.TON_RELAY_TEST_SEED,tonConfig(),new TonClient({
    endpoint:"https://testnet.toncenter.com/api/v2/jsonRPC",apiKey:process.env.TONCENTER_API_KEY||undefined,timeout:10000
  }));
}

export async function relayBlocker(relay,nano){
  if(!relay || nano<=0n || nano>1000000000n) return "Test relay limit is 1 TON per checkout.";
  const state=await treasuryState(tonConfig());
  if(state!=="active") return "TON testnet treasury is "+state+". No payment requested.";
  try{
    if(await relay.balance()<nano+100000000n) return "Test relay needs more test TON. No payment requested.";
  }catch{return "Cannot verify the test relay balance. Try again later."}
}

export function receiptFor(i,receipts){
  const dest=Address.parse(i.ton_recipient), src=Address.parse(i.relay_sender);
  return receipts.find(({tx})=>tx.inMessage?.info.type==="internal" && src.equals(tx.inMessage.info.src) &&
    readTonPayment(tx,dest,{id:i.id,exact_units:i.relay_nano,started:i.broadcast_time,deadline:Number.MAX_SAFE_INTEGER}));
}

// Only run after rechecking the exact confirmed Sepolia transfer. A durable
// claim precedes signing. An uncertain broadcast must never trigger a resend.
export async function deliver(i,query,relay=testRelay(),load=tonReceipts){
  if(!relay || i.ton_network!=="testnet" || i.ton_recipient!==relay.recipient || i.relay_sender!==relay.sender ||
    i.chain_id!==11155111 || !i.relay_reserved || !i.tx_hash || i.status!=="verifying") return false;
  if(i.relay_receipt) return true;
  if(!i.relay_started){
    const claimed=await query(`UPDATE payment_intents SET relay_started=SYSUTCDATETIME() OUTPUT inserted.id
      WHERE id=$1 AND relay_reserved=1 AND status='verifying' AND relay_started IS NULL AND tx_hash=$2
      AND EXISTS(SELECT 1 FROM crypto_transactions t WHERE t.tx_hash=$2 AND t.status='confirmed'
      AND t.user_id=payment_intents.user_id AND t.amount_units=payment_intents.units AND t.purpose='test')
      AND EXISTS(SELECT 1 FROM users u WHERE u.id=payment_intents.user_id AND ($3=0 OR u.kyc_status='verified'))`,
      [i.id,i.tx_hash,Number(process.env.REQUIRE_KYC_FOR_CRYPTO==="1")]);
    if(claimed.rows.length) await relay.send(i.id,BigInt(i.relay_nano));
    return false;
  }
  const match=receiptFor(i,await load({recipient:relay.recipient,network:"testnet"}));
  if(!match){
    if(Date.now()/1000>Number(i.broadcast_time)+900)
      await query("UPDATE payment_intents SET status='review' WHERE id=$1 AND status='verifying' AND relay_receipt IS NULL",[i.id]);
    return false;
  }
  await query("UPDATE payment_intents SET relay_receipt=$1 WHERE id=$2 AND status='verifying' AND relay_receipt IS NULL",[match.hash,i.id]);
  return true;
}