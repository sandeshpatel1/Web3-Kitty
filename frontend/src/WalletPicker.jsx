import {useEffect,useState} from "react";
import {QRCodeSVG} from "qrcode.react";
import {listenWallets} from "./walletDiscovery";
import {connectWalletConnect,disconnectWalletConnect,getWalletConnectProjectId} from "./walletConnect";

const WC_KEY = "walletconnect";

export function useWallets(cfg){
  const [choices,setChoices]=useState([]);
  const [selectedKey,setSelectedKey]=useState(()=>sessionStorage.getItem("kitty.wallet") || "");
  const [wcProvider,setWcProvider]=useState(null);
  useEffect(()=>listenWallets(window,setChoices),[]);

  const projectId = getWalletConnectProjectId(cfg, import.meta.env);
  const wcConfigured = !!projectId;
  const allChoices = wcConfigured
    ? [...choices, { key: WC_KEY, label: "WalletConnect · QR / Mobile (300+ wallets)", provider: wcProvider, isWalletConnect: true }]
    : choices;

  const active = allChoices.find(c=>c.key===selectedKey) ?? allChoices[0];
  const isWalletConnect = !!active?.isWalletConnect;

  async function ensureWallet(targetCfg){
    if(!isWalletConnect) return active?.provider;
    const info = targetCfg || cfg;
    const provider = await connectWalletConnect({
      projectId: getWalletConnectProjectId(info, import.meta.env) || projectId,
      chainId: info?.chainId,
      chainName: info?.chainName,
      explorer: info?.explorer,
    });
    const onDisconnect = () => setWcProvider(null);
    provider?.once?.("disconnect", onDisconnect);
    setWcProvider(provider);
    return provider;
  }

  async function disconnectWallet(){
    if(isWalletConnect || wcProvider){
      await disconnectWalletConnect();
      setWcProvider(null);
    }
  }

  function picker(disabled){
    return <>
      {allChoices.length>0 && <label className="field"><span>Wallet connection method</span>
        <select disabled={disabled} value={active?.key || ""} onChange={e=>{
          const key = e.target.value;
          setSelectedKey(key);
          sessionStorage.setItem("kitty.wallet", key);
        }}>{allChoices.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}</select>
      </label>}
      {isWalletConnect && wcProvider && (
        <p className="mute sm">Mobile wallet connected via WalletConnect. <button type="button" className="btn ghost" style={{width:"auto",display:"inline-block",padding:"2px 10px",marginLeft:6}} disabled={disabled} onClick={disconnectWallet}>Disconnect</button></p>
      )}
      <details style={{marginBlock:12}} open={!allChoices.length}>
        <summary>Use another wallet</summary>
        {wcConfigured
          ? <p>Pick <b>WalletConnect · QR / Mobile</b> above to scan a QR code from MetaMask Mobile, Trust Wallet, Rainbow, Coinbase Wallet, Bitget, OKX, or 300+ other wallets—or enable a browser extension and reload.</p>
          : <p>Enable a browser extension for this site and reload. To enable QR pairing for 300+ mobile wallets, set <code>WALLETCONNECT_PROJECT_ID</code> in <code>backend/.env</code> (free at <a href="https://cloud.reown.com/" target="_blank" rel="noreferrer">cloud.reown.com</a>).</p>}
        <p><a href="https://web3.bitget.com/" target="_blank" rel="noreferrer">Bitget Wallet</a> · <a href="https://trustwallet.com/" target="_blank" rel="noreferrer">Trust Wallet</a> · <a href="https://rabby.io/" target="_blank" rel="noreferrer">Rabby</a> · <a href="https://metamask.io/" target="_blank" rel="noreferrer">MetaMask</a></p>
      </details>
    </>;
  }
  const canConnect = isWalletConnect ? wcConfigured : !!active?.provider;
  return {wallet:active?.provider,canConnect,isWalletConnect,wcConfigured,ensureWallet,disconnectWallet,picker};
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