import {useCallback,useEffect,useState} from "react";
import {Wallet,RefreshCw} from "lucide-react";
import {api} from "./api";
import {Btn,Note,inr} from "./ui";
import {Checkout} from "./Checkout";

const short=a=>a.slice(0,6)+"…"+a.slice(-4);
export function LinkedWallet({wallets,account,cfg,refreshHistory,revision}){
  const [chosen,select]=useState(""),[balance,setBalance]=useState(null);
  const [cycles,setCycles]=useState([]),[checkout,setCheckout]=useState(null);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [error,setError]=useState(""),[balanceError,setBalanceError]=useState("");
  const [notice,setNotice]=useState(""),[tick,refresh]=useState(0);
  const address=wallets.find(w=>w.address===chosen)?.address || wallets.find(w=>w.address===account)?.address || wallets[0]?.address;
  const reload=()=>refresh(x=>x+1);
  useEffect(()=>{select("")},[account]);
  useEffect(()=>{
    if(!address)return;
    let live=true;
    setLoading(true); setBalanceError("");
    api("/crypto/balance/"+address).then(data=>{if(live)setBalance(data)})
      .catch(e=>{if(live){setBalance(null);setBalanceError(e.message)}})
      .finally(()=>{if(live)setLoading(false)});
    const interval=setInterval(()=>{if(!document.hidden)reload()},45000);
    return ()=>{live=false;clearInterval(interval)};
  },[address,tick,revision]);
  useEffect(()=>{
    let live=true;
    if(cfg.chainId===11155111)api("/my/cycles").then(rows=>{
      if(live)setCycles(rows.filter(c=>!Number(c.i_paid) && c.status==="collecting"));
    }).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[cfg.chainId,checkout]);
  const paid=useCallback(i=>{
    setCheckout(null);setNotice("Contribution recorded · "+i.amount+" "+i.asset+" → "+i.relayTon+" test TON");
    reload();refreshHistory();
  },[refreshHistory]);

  async function start(c){
    setBusy(true);setError("");setNotice("");
    try{
      const path="/payment-intents";
      const options=await api(path);
      if(!options.relay)throw Error("Test TON checkout is unavailable.");
      const row=options.rows.find(r=>r.cycle_id.toLowerCase()===c.cycle_id.toLowerCase());
      let intent=row && await api(path+"/"+row.id);
      if(intent && !intent.relayTon){
        if(intent.status!=="open")throw Error("You already started a different payment for this cycle. Check its status in Contributions before paying again.");
        if(!window.confirm("Replace your unused "+intent.asset+" quote with a TON checkout? Only continue if you have not sent funds."))return;
        await api(path+"/"+row.id+"/cancel",{});
        intent=null;
      }
      if(!intent)intent=await api(path,{cycleId:c.cycle_id,method:"relay",sender:address});
      if(!intent.relayTon)throw Error("A different checkout is already open. Review it in Contributions.");
      setCheckout({cycle:c,intent});
    }catch(e){setError(e.message)} finally{setBusy(false)}
  }
  if(!address)return null;
  const b=balance?.address===address && balance.chainId===cfg.chainId ? balance:null;
  return <section className="glass card" style={{marginBottom:18}}>
    <div style={{display:"flex",gap:16,alignItems:"center",flexWrap:"wrap"}}>
      <button className="btn ghost" style={{width:"auto",margin:0}} title="Refresh linked wallet balance" aria-label="Refresh linked wallet balance" onClick={reload} disabled={loading}>
        <Wallet size={22}/><RefreshCw size={14}/>
      </button>
      <div style={{flex:"1 1 180px"}} aria-live="polite">
        <small>Linked wallet · {cfg.chainName} · {short(address)}</small>
        <h2>{b ? b.token+" "+b.symbol : loading?"Checking balance…":"Balance unavailable"}</h2>
        {b && <small>{b.gas} {b.native} for gas · {loading?"Refreshing…":"Block "+b.block}</small>}
      </div>
      {wallets.length>1 && <select aria-label="Linked address" style={{width:"auto"}} disabled={!!checkout||busy} value={address} onChange={e=>select(e.target.value)}>
        {wallets.map(w=><option key={w.address} value={w.address}>{short(w.address)}</option>)}
      </select>}
    </div>
    <Note err={balanceError||error} msg={notice}/>
    {checkout ? <Checkout cycle={checkout.cycle} initialIntent={checkout.intent} close={()=>{setCheckout(null);reload()}} paid={paid}/> :
      cycles.map(c=><div key={c.cycle_id} className="row-line" style={{flexWrap:"wrap",gap:12}}>
        <div><b>{c.name}</b><p className="mute sm">Cycle {c.cycle_no} · {cfg.symbol} → Super Admin test TON</p></div>
        <Btn style={{width:"auto",margin:0}} disabled={busy} onClick={()=>start(c)}>Review {inr(c.amount)} payment</Btn>
      </div>)}
  </section>;
}