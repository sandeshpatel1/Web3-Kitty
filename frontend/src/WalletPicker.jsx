import {useEffect,useState} from "react";
import {QRCodeSVG} from "qrcode.react";
import {listenWallets} from "./walletDiscovery";

export function useWallets(){
  const [choices,setChoices]=useState([]);
  const [selected,setSelected]=useState(null);
  const [preferred]=useState(()=>sessionStorage.getItem("kitty.wallet"));
  useEffect(()=>listenWallets(window,setChoices),[]);
  const active=choices.find(c=>c.provider===selected) ?? choices.find(c=>c.key===preferred) ?? choices[0];
  function picker(disabled){
    return <>
      {choices.length>0 && <label className="field"><span>Detected wallet apps</span>
        <select disabled={disabled} value={choices.indexOf(active)} onChange={e=>{
          const item=choices[Number(e.target.value)];
          setSelected(item.provider); sessionStorage.setItem("kitty.wallet",item.key);
        }}>{choices.map((c,i)=><option key={i} value={i}>{c.label}</option>)}</select>
      </label>}
      <details style={{marginBlock:12}} open={!choices.length}>
        <summary>Use another wallet</summary>
        <p>Enable the extension for this site, then reload. Only detected wallets appear above.</p>
        <p><a href="https://web3.bitget.com/" target="_blank" rel="noreferrer">Bitget Wallet</a> · <a href="https://trustwallet.com/" target="_blank" rel="noreferrer">Trust Wallet</a> · <a href="https://rabby.io/" target="_blank" rel="noreferrer">Rabby</a> · <a href="https://metamask.io/" target="_blank" rel="noreferrer">MetaMask</a></p>
      </details>
    </>;
  }
  return {wallet:active?.provider,picker};
}

export function Destination({address,network,asset,token,amount,sender,uri,memo}){
  const [notice,setNotice]=useState("");
  async function copy(value,label){
    try{await navigator.clipboard.writeText(value);setNotice(label+" copied");}
    catch{setNotice("Select and copy the address manually.");}
  }
  return <div style={{overflowWrap:"anywhere",marginBlock:14}}>
    <h3>{amount ? amount+" " : ""}{asset} · {network}</h3>
    <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:20}}>
      <QRCodeSVG value={uri || address} size={156} marginSize={4} title={uri?"TON transfer":"Treasury address only"}/>
      <div style={{flex:"1 1 220px",minWidth:0}}>
        <small>Recipient · Circle treasury</small>
        <p style={{userSelect:"all"}}>{address}</p>
        <button type="button" className="btn ghost" onClick={()=>copy(address,"Address")}>Copy address</button>
        {memo && <><p>Required comment: {memo}</p><button type="button" className="btn ghost" onClick={()=>copy(memo,"Comment")}>Copy comment</button></>}
        <small role="status"> {notice}</small>
      </div>
    </div>
    {sender && <p>Send from your linked wallet: {sender}</p>}
    {token && <><p>Token contract for verification only: {token}</p>
      <p>The QR contains only the recipient address. Select {asset} on {network} in your wallet. Do not send native coins or TON to this address.</p></>}
  </div>;
}