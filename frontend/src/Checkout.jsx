import {useWallets,Destination} from "./WalletPicker";
import { useState, useEffect } from "react";
import { BrowserProvider, Contract } from "ethers";
import { api } from "./api";
import { connectWallet } from "./connectWallet";
import { Btn, Field, Note, inr } from "./ui";

const path = "/payment-intents";
export function Checkout({cycle,close,paid,initialIntent=null}) {
  const [options,setOptions]=useState(null), [intent,setIntent]=useState(initialIntent);
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [hash,setHash]=useState("");
  const [now,setNow]=useState(Date.now());
  const id=intent?.id;
  const [blocker,setBlocker]=useState("Checking TON availability…");
  useEffect(()=>{
    if(!intent?.relayTon || intent.status!=="open") return;
    let live=true;
    const check=()=>api(path+"/"+id).then(v=>{if(live){setBlocker(v.blocker||"");setIntent(v)}})
      .catch(()=>{if(live)setBlocker("Unable to check TON availability. Retrying…")});
    check();
    const t=setInterval(check,30000);
    return ()=>{live=false;clearInterval(t)};
  },[id,intent?.status,intent?.relayTon]);
  const [cryptoCfg,setCryptoCfg]=useState(null);
  const {canConnect,ensureWallet,picker}=useWallets(cryptoCfg);
  const [showQR,setShowQR]=useState(false);
  const [linked,setLinked]=useState([]), [source,setSource]=useState("");
  useEffect(()=>{api("/crypto/config").then(setCryptoCfg).catch(()=>{});api("/crypto/wallets").then(setLinked).catch(e=>setError(e.message))},[]);
  useEffect(()=>{
    let live=true;
    if(initialIntent)return;
    api(path).then(async data=>{
      const existing=data.rows.find(row=>row.cycle_id.toLowerCase()===cycle.cycle_id.toLowerCase());
      const saved=existing && await api(path+"/"+existing.id);
      if(live){ setOptions(data); if(saved) setIntent(saved); }
    }).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[cycle.cycle_id,initialIntent]);
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(intent?.status==="settled"){ paid(intent); return; }
    if(intent?.status!=="verifying") return;
    let live=true;
    const timer=setInterval(()=>api(path+"/"+id).then(v=>{if(live)setIntent(v)}).catch(e=>{if(live)setError(e.message)}),5000);
    return ()=>{live=false;clearInterval(timer)};
  },[id,intent?.status,paid]);
  const run=fn=>async()=>{
    setBusy(true); setError("");
    try { await fn(); } catch(e){ setError(e.shortMessage||e.message); }
    finally {setBusy(false)}
  };
  async function create(method,sender){
    if((method==="wallet" || method==="relay") && !sender){
      const cfg=cryptoCfg || await api("/crypto/config");
      const provider=await ensureWallet(cfg);
      sender=await connectWallet(provider,cfg);
    }
    setIntent(await api(path,{cycleId:cycle.cycle_id,method,sender}));
  }
  async function verify(value){
    setIntent(await api(path+"/"+id+"/verify",{hash:value}));
  }
  async function pay(manual=false){
    let signer;
    if(intent.method==="wallet" && !manual){
      const targetCfg={
        ...(cryptoCfg || {}),
        chainId:intent.chainId,
        chainName:intent.network || cryptoCfg?.chainName || "chain "+intent.chainId,
      };
      const provider=await ensureWallet(targetCfg);
      const sender=await connectWallet(provider,targetCfg);
      if(sender!==intent.sender) throw Error("Select the linked wallet shown in the quote.");
      signer=await new BrowserProvider(provider).getSigner(sender);
      if((await signer.provider.getNetwork()).chainId!==BigInt(intent.chainId)) throw Error("Check wallet network");
    }
    const started=await api(path+"/"+id+"/start",{});
    setIntent(started); setShowQR(manual);
    if(started.checkout){ window.location.assign(started.checkout);return; }
    if(manual || started.method==="ton") return;
    const token=new Contract(started.token,["function transfer(address,uint256) returns (bool)"],signer);
    const tx=await token.transfer(started.treasury,BigInt(started.units));
    setHash(tx.hash);
    await tx.wait(1);
    await verify(tx.hash);
  }
  const remaining=intent ? Math.max(0,Math.floor((intent.expires-now)/1000)) : 0;
  return <section className="glass card" style={{maxWidth:680,margin:"1rem auto",overflowWrap:"anywhere"}}>
    <small>CONTRIBUTION · CYCLE {cycle.cycle_no}</small>
    <h2>{cycle.name}</h2>
    <div className="row-line"><span>Amount due</span><b>{inr(cycle.amount)}</b></div>
    <Note err={error}/>
    {!intent && !options && !error && <p>Checking your balance due…</p>}
    {options && !intent && <>
      <h3>Choose how to pay</h3>
      {options.wallet && <><p>Link your wallet under Crypto payments first. You can review the quote before sending.</p>
        {picker(busy)}
        {options.relay && <div style={{marginBlock:16}}>
          <h3>Sepolia mUSDC → test TON</h3>
          <p>Your linked wallet sends mUSDC on Sepolia. A separately funded test wallet pays the TON treasury. Simulated rate, up to 1 test TON.</p>
          <Btn disabled={busy || !canConnect} onClick={run(()=>create("relay"))}>Quote cross-chain payment</Btn>
          {linked.length>0 && <Btn ghost disabled={busy || !source} onClick={run(()=>create("relay",source))}>Use sending address selected below</Btn>}
        </div>}
        <Btn disabled={busy || !canConnect} onClick={run(()=>create("wallet"))}>Get connected wallet quote</Btn>
        {linked.length>0 && <><label className="field"><span>Or pay by address from a linked wallet</span>
          <select disabled={busy} value={source} onChange={e=>setSource(e.target.value)}>
            <option value="">Choose the sending address</option>
            {linked.map(w=><option key={w.address} value={w.address}>{w.address}</option>)}
          </select></label>
          <Btn ghost disabled={!source || busy} onClick={run(()=>create("wallet",source))}>Get address payment quote</Btn></>}
      </>}
      {options.ton && <p>Native TON requires a TON wallet on {options.ton}. Use the cross-chain option to pay with Sepolia mUSDC.</p>}
      {options.ton ? <Btn disabled={busy} onClick={run(()=>create("ton"))}>Native TON · {options.ton}</Btn> :
        <p className="mute sm">TON unavailable · A separate TON treasury is required.</p>}
      {options.binance && <Btn disabled={busy} onClick={run(()=>create("binance"))}>Binance Pay · USDT</Btn>}
      {!options.ton && !options.wallet && !options.binance && <p>Checkout is unavailable. Contact the circle administrator.</p>}
    </>}
    {intent && <>
      <h3>{intent.amount} {intent.asset}</h3>
      <p>{intent.test?"Test network · Simulated rate":"Real funds"} · ₹{(intent.rate/100).toFixed(2)} per {intent.asset}</p>
      {intent.token && <><p>Chain {intent.chainId} · Token {intent.token}</p><p>From {intent.sender}</p><p>To {intent.treasury}</p></>}
      {intent.relayTon && <><h3>Receiver gets {intent.relayTon} test TON</h3>
        <p>TON testnet treasury · {intent.tonRecipient}</p>
        <p>Only send mUSDC to the Sepolia address shown above. The relay covers TON fees.</p>
        {intent.relayReceipt && <p>TON receipt · {intent.relayReceipt}</p>}</>}
      <small>Reference {id}</small>
      {intent.status==="open" && <>
        <p>{remaining ? "Quote expires in "+Math.floor(remaining/60)+"m "+remaining%60+"s" : "Quote expired. Start a new checkout."}</p>
        <p>Check the recipient and any fees before approving. Transfers cannot be reversed.</p>
        {intent.token && <>{picker(busy)}
          {!initialIntent && <Btn ghost disabled={busy || !remaining || !intent.available} onClick={run(()=>pay(true))}>Show address &amp; QR</Btn>}
        </>}
        {intent.relayTon && blocker && <p role="status" className="err">{blocker}</p>}
        <Btn disabled={busy || !remaining || !intent.available || !!(intent.relayTon && blocker) || (intent.token && !canConnect)} onClick={run(()=>pay())}>{intent.token?"Confirm in wallet":intent.method==="ton"?"Show TON transfer":"Continue to Binance"}</Btn>
      </>}
      {intent.status==="starting" && intent.token && <>
        {!showQR && remaining>0 && !busy && !hash && intent.available && <Btn ghost onClick={()=>setShowQR(true)}>Show address if you have not sent yet</Btn>}
        {showQR && remaining && intent.available && !hash && !busy ? <>
          <Destination address={intent.treasury} network={intent.network} asset={intent.asset} amount={intent.amount} token={intent.token} sender={intent.sender}/>
          <p>Send the exact amount once from the address above. Allow time for mining. Quote expires in {remaining}s.</p></> : null}
        {!remaining && <p>Quote expired. Only verify a transfer already mined during the quote.</p>}
        <p>Already sent? Verify the original transaction. Do not send again.</p>
        <Field label="Transaction hash" value={hash} onChange={e=>setHash(e.target.value)} />
        <Btn disabled={busy || !hash} onClick={run(()=>verify(hash))}>Check transfer</Btn>
      </>}
      {intent.method==="ton" && intent.status==="verifying" && intent.available && remaining>0 &&
        <><Destination address={intent.tonRecipient} network={"TON "+intent.network} asset="TON" amount={intent.amount} memo={id}
          uri={"ton://transfer/"+intent.tonRecipient+"?amount="+intent.units+"&text="+id+"&exp="+Math.floor(intent.expires/1000)}/>
          <p>Use a TON wallet. Send native TON once with the exact comment within {remaining}s. No jettons.</p></>}
      {intent.status==="verifying" && <p role="status">{intent.relayStarted ? "Sepolia confirmed. Checking TON delivery. Do not pay again." : "Awaiting payment confirmation. You can return here later."}</p>}
      {intent.checkout && <a href={intent.checkout}>Resume Binance checkout</a>}
      {intent.hash && <p>Transaction {intent.hash}</p>}
      {(intent.status==="review" || (intent.status==="starting" && !intent.token)) && <p>Contact support with this reference. Do not pay again.</p>}
      {["expired","failed"].includes(intent.status) && <p>Checkout {intent.status}. Return to contributions.</p>}
      {(intent.status==="open" || (intent.status==="starting" && intent.token && !hash)) &&
        <Btn ghost disabled={busy} onClick={run(async()=>{
          if(intent.status==="starting" && !window.confirm("Only cancel if no transfer was sent. Continue?")) return;
          await api(path+"/"+id+"/cancel",{}); close();
        })}>Cancel unpaid checkout</Btn>}
    </>}
    <div style={{marginTop:"1rem"}}><Btn ghost disabled={busy} onClick={close}>{initialIntent?"Back to wallet":"Back to contributions"}</Btn></div>
  </section>;
}