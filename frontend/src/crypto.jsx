import {LinkedWallet} from "./LinkedWallet";
import {useWallets,Destination} from "./WalletPicker";
import { connectWallet } from "./connectWallet.js";
import { BinancePay } from "./BinancePay";
import { Deposits } from "./Deposits";
import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { formatUnits, BrowserProvider, Contract, parseUnits } from "ethers";
import { Link2, Send, Droplets, ExternalLink, Wallet as WalletIcon } from "lucide-react";
import { api } from "./api";
import { spring, Field, Btn, Tilt, Note } from "./ui.jsx";

const ABI = ["function mint(address,uint256)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"];
const short = a => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "-");
const fmt = (u, d) => formatUnits(u,d);
const why = x => (x?.code === "ACTION_REJECTED" ? "You rejected the request in your wallet" : x?.shortMessage || x?.message || "Something went wrong");
const badge = s => ({ confirmed: "verified", failed: "rejected", rejected: "rejected" }[s] || "pending");
const sleep = ms => new Promise(r => setTimeout(r, ms));


export function CryptoWallet() {
  const [cfg, setCfg] = useState(null), [wallets, setWallets] = useState([]), [txs, setTxs] = useState([]);
  const [account, setAccount] = useState(""), [bal, setBal] = useState(null), [amount, setAmount] = useState("10");
  const [review, setReview] = useState(null), [hash, setHash] = useState("");
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const {wallet,canConnect,ensureWallet,picker}=useWallets(cfg);
  useEffect(() => {
    const reset = () => { setReview(null); setAccount(""); setBal(null); };
    reset();
    wallet?.on?.("accountsChanged", reset);
    wallet?.on?.("chainChanged", reset);
    return () => {
      wallet?.removeListener?.("accountsChanged", reset);
      wallet?.removeListener?.("chainChanged", reset);
    };
  }, [wallet]);
  async function signer() {
    const provider = new BrowserProvider(wallet);
    if ((await provider.getNetwork()).chainId !== BigInt(cfg.chainId)) throw Error("Reconnect on " + cfg.chainName);
    return provider.getSigner(account);
  }

  const loadAll = useCallback(() => Promise.all([api("/crypto/wallets").then(setWallets), api("/crypto/tx").then(setTxs)]).catch(x => setErr(x.message)), []);
  useEffect(() => { api("/crypto/config").then(setCfg).catch(x => setErr(x.message)); loadAll(); }, [loadAll]);

  // While anything is pending, ask the server to re-check it against the chain.
  useEffect(() => {
    const pending = txs.filter(t => t.status === "pending");
    if (!pending.length) return;
    const id = setInterval(async () => { for (const t of pending) await api("/crypto/tx", { txHash: t.tx_hash }).catch(() => {}); loadAll(); }, 7000);
    return () => clearInterval(id);
  }, [txs, loadAll]);

  const readBal = useCallback(async (a, activeProvider = wallet) => {
    if (!cfg || !a || !activeProvider) return;
    try { setBal(await new Contract(cfg.token, ABI, new BrowserProvider(activeProvider)).balanceOf(a)); } catch { /* wrong network or no token yet */ }
  }, [cfg, wallet]);

  const run = (label, fn) => async () => { setBusy(label); setErr(""); setMsg(""); try { await fn(); } catch (x) { setErr(why(x)); } setBusy(""); };
  const self = !!account && account===cfg?.treasury?.toLowerCase();
  const linked = !self && wallets.some(w => w.address === account);

  const connect = run("connect", async () => {
    const activeProvider = await ensureWallet(cfg);
    const address = await connectWallet(activeProvider, cfg);
    setAccount(address); readBal(address, activeProvider);
  });

  const link = run("link", async () => {
    const { message } = await api("/crypto/wallets/nonce", {});
    const s = await signer();
    if ((await s.getAddress()).toLowerCase() !== account) throw new Error("Your wallet switched accounts. Connect again.");
    const signature = await s.signMessage(message);
    await api("/crypto/wallets/link", { address: account, signature });
    setMsg("Wallet linked to your account"); await loadAll();
  });

  const faucet = run("faucet", async () => {
    const token = new Contract(cfg.token, ABI, await signer());
    const tx = await token.mint(account, parseUnits("1000", cfg.decimals));
    setMsg("Minting test tokens…"); await tx.wait(1);
    setMsg(`1,000 ${cfg.symbol} added to your wallet`); readBal(account);
  });

  async function submit(hash) { // the backend's RPC node can lag a few seconds behind the wallet's
    for (let i = 0; i < 6; i++) {
      try { return await api("/crypto/tx", { txHash: hash }); }
      catch (x) { if (!/not found/i.test(x.message) || i === 5) throw x; await sleep(3000); }
    }
  }
  const recover = run("recover", async () => {
    const result = await submit(hash.trim());
    setMsg(result.status + (result.reason ? " — " + result.reason : ""));
    await loadAll();
  });
  const preview = run("review", async () => {
    const units = parseUnits(String(amount), cfg.decimals);
    if (units <= 0n || units > 9000000000000000000n) throw Error("Enter a positive amount within the payment limit.");
    if (bal != null && units > bal) throw Error("Insufficient token balance.");
    setReview({account, amount});
  });
  const send = run("send", async () => {
    if (self || !review || !linked || review.account !== account || review.amount !== amount) throw Error("Review the payment again.");
    setReview(null);
    const current = await api("/crypto/config");
    if (!current.enabled || current.needsKyc || ["chainId","treasury","token","decimals"].some(k => current[k] !== cfg[k]))
      throw Error("Payment settings changed. Reload before continuing.");
    if (!(Number(amount) > 0)) throw new Error("Enter an amount");
    const token = new Contract(cfg.token, ABI, await signer());
    const units = parseUnits(String(amount), cfg.decimals);
    if (units > 9000000000000000000n) throw Error("Amount exceeds payment limit");
    const tx = await token.transfer(cfg.treasury, units);
    setHash(tx.hash); setAmount("");
    setMsg("Sent. Waiting for the network…"); await tx.wait(1);
    const r = await submit(tx.hash);
    setMsg(r.status === "confirmed" ? "Payment confirmed" : `Payment received by the network. ${r.reason || "Confirming…"}`);
    await loadAll(); readBal(account);
  });

  if (!cfg) return <><div className="pagehead"><h1>Crypto Wallet</h1></div><Note err={err} /></>;
  if (cfg.needsKyc) return <div className="pagehead"><h1>Crypto Wallet</h1><p>Complete KYC before sending any funds.</p></div>;
  return (<>
    <div className="pagehead"><h1>Crypto payments</h1><p>{cfg.chainName} · {cfg.symbol} · {cfg.minConf} confirmations</p>
      <p>{cfg.chainId === 137 ? "Polygon mainnet · Real funds" : [80002,11155111].includes(cfg.chainId) ? "Test network · Test tokens only" : "Check the network before sending"}</p>
    </div>
    {cfg.enabled && <LinkedWallet cfg={cfg} account={account} wallets={wallets} refreshHistory={loadAll} revision={String(bal)+":"+txs.length}/>}
    <details open={!wallets.length}>
      <summary>Manage wallets and standalone transfers</summary>
      <p>Standalone transfers do not pay your kitty or send TON.</p>
    <BinancePay />
    {cfg.enabled && <details className="glass card" style={{marginBottom:18}}>
      <summary>Pay by address or QR · Bitget Wallet and other EVM wallets</summary>
      <p>For a standalone transfer, use a linked wallet that supports {cfg.chainName}. To pay a cycle, use Contributions instead.</p>
      {!self && <Destination address={cfg.treasury} network={cfg.chainName} token={cfg.token} asset={cfg.symbol} sender={account || undefined}/> }
      <p>After sending, open “Already sent” below and enter the transaction hash.</p>
    </details>}
    {self && <p className="err">This is the treasury wallet. Switch to a different sender.</p>}
    {!cfg.enabled && <p className="err">On-chain transfers are disabled until the treasury is configured.</p>}
    <Note err={err} msg={msg} />
    {cfg.enabled && <div className="two">
      <Tilt className="glass card">
        <h3>1. Connect and link your wallet</h3>
        {picker(!!busy)}
        {!account ? <Btn disabled={!cfg.enabled || !canConnect || !!busy} onClick={connect}><WalletIcon size={17} /> {busy === "connect" ? "Opening wallet…" : "Connect wallet"}</Btn> : <>
          <div className="row-line"><b>Connected</b><span>{short(account)}</span></div>
          <div className="row-line"><b>{cfg.symbol} balance</b><span>{bal == null ? "-" : fmt(bal, cfg.decimals)}</span></div>
          <div className="row-line"><b>Linked to your account</b><span>{linked ? "Yes" : "Not yet"}</span></div>
          {!linked && !self && <><p className="mute sm">Sign a free message to prove this wallet is yours. No gas, no access to your funds.</p>
            <Btn disabled={busy === "link"} onClick={link}><Link2 size={17} /> {busy === "link" ? "Waiting for signature…" : "Link wallet"}</Btn></>}
        </>}
        {wallets.length > 0 && <p className="mute sm">Linked wallets: {wallets.map(w => short(w.address)).join(", ")}</p>}
      </Tilt>
      <Tilt className="glass card">
        <h3>2. Send a payment</h3>
        {cfg.testToken && <><p className="mute sm">Test network. You need a little {cfg.chainName} {[137,80002].includes(cfg.chainId) ? "POL" : "ETH"} for gas. Test tokens are free.</p>
          <Btn ghost disabled={!account || busy === "faucet"} onClick={faucet}><Droplets size={17} /> {busy === "faucet" ? "Minting…" : `Get 1,000 test ${cfg.symbol}`}</Btn></>}
        <div style={{ height: ".9rem" }} />
        <Field label={`Amount (${cfg.symbol})`} type="number" min="0" step="any" value={amount} onChange={e => { setReview(null); setAmount(e.target.value); }} hint={`Recipient: Circle treasury ${short(cfg.treasury)}`} />
        {review && review.account === account && linked ? <div style={{overflowWrap:"anywhere"}} aria-live="polite">
          <h3>Review {amount} {cfg.symbol} on {cfg.chainName}</h3>
          <p>From {account}</p><p>To {cfg.treasury}</p><p>Token {cfg.token}</p>
          <p>Check the network fee in your wallet. Confirmed transfers cannot be undone.</p>
          <Btn ghost disabled={!!busy} onClick={() => setReview(null)}>Cancel</Btn>
          <Btn disabled={!!busy} onClick={send}><Send size={17} />Confirm in wallet</Btn>
        </div> : <Btn disabled={!linked || !!busy} onClick={preview}>{busy === "send" ? "Processing…" : "Review payment"}</Btn>}
        {account && !linked && !self && <p className="mute sm">Link your wallet first. Payments from unlinked wallets are rejected.</p>}
      </Tilt>
    </div>
    }
    {cfg.enabled && cfg.exchangeEnabled && <Deposits cfg={cfg} />}
    </details>
    <div className="glass card scrollx" style={{ marginTop: "1.2rem" }}>
      <h3>Your {cfg.chainName} payments</h3>
      {cfg.enabled && <details open={!!hash}>
        <summary>Already sent from your linked wallet?</summary>
        <p>Check the original transaction hash before sending again. This check does not move funds.</p>
        <Field label="Transaction hash" value={hash} onChange={e => setHash(e.target.value)} />
        <Btn ghost disabled={!!busy || !hash.trim()} onClick={recover}>Check transaction</Btn>
      </details>}
      <table className="tbl"><thead><tr><th>When (UTC)</th><th>Transaction</th><th className="r">Amount</th><th>Status</th></tr></thead><tbody>
        {txs.map(t => (
          <motion.tr key={t.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={spring}>
            <td>{t.at}</td>
            <td><a href={`${cfg.explorer}/tx/${t.tx_hash}`} target="_blank" rel="noreferrer">{short(t.tx_hash)} <ExternalLink size={12} /></a></td>
            <td className="r">{t.amount_units != null ? fmt(t.amount_units, cfg.decimals) + " " + cfg.symbol : "-"}</td>
            <td><span className={"badge " + badge(t.status)} title={t.reason || ""}>{t.status}</span>{t.status !== "confirmed" && t.reason && <small className="mute"> {t.reason}</small>}</td>
          </motion.tr>))}
        {!txs.length && <tr><td colSpan="4" className="empty">No crypto transactions yet.</td></tr>}
      </tbody></table>
    </div>
  </>);
}
