import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { BrowserProvider, Contract, parseUnits } from "ethers";
import { Link2, Send, Droplets, ExternalLink, Wallet as WalletIcon } from "lucide-react";
import { api } from "./api";
import { spring, Field, Btn, Tilt, Note } from "./ui.jsx";

const ABI = ["function mint(address,uint256)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"];
const short = a => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "-");
const fmt = (u, d) => (Number(u) / 10 ** d).toLocaleString("en-IN", { maximumFractionDigits: 4 });
const why = x => (x?.code === "ACTION_REJECTED" ? "You rejected the request in your wallet" : x?.shortMessage || x?.message || "Something went wrong");
const badge = s => ({ confirmed: "verified", failed: "rejected", rejected: "rejected" }[s] || "pending");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const signer = () => new BrowserProvider(window.ethereum).getSigner();

export function CryptoWallet() {
  const [cfg, setCfg] = useState(null), [wallets, setWallets] = useState([]), [txs, setTxs] = useState([]);
  const [account, setAccount] = useState(""), [bal, setBal] = useState(null), [amount, setAmount] = useState("10");
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");

  const loadAll = useCallback(() => Promise.all([api("/crypto/wallets").then(setWallets), api("/crypto/tx").then(setTxs)]).catch(x => setErr(x.message)), []);
  useEffect(() => { api("/crypto/config").then(setCfg).catch(x => setErr(x.message)); loadAll(); }, [loadAll]);

  // While anything is pending, ask the server to re-check it against the chain.
  useEffect(() => {
    const pending = txs.filter(t => t.status === "pending");
    if (!pending.length) return;
    const id = setInterval(async () => { for (const t of pending) await api("/crypto/tx", { txHash: t.tx_hash }).catch(() => {}); loadAll(); }, 7000);
    return () => clearInterval(id);
  }, [txs, loadAll]);

  const readBal = useCallback(async a => {
    if (!cfg || !a || !window.ethereum) return;
    try { setBal(await new Contract(cfg.token, ABI, new BrowserProvider(window.ethereum)).balanceOf(a)); } catch { /* wrong network or no token yet */ }
  }, [cfg]);

  const run = (label, fn) => async () => { setBusy(label); setErr(""); setMsg(""); try { await fn(); } catch (x) { setErr(why(x)); } setBusy(""); };
  const linked = wallets.some(w => w.address === account);

  const connect = run("connect", async () => {
    if (!window.ethereum) throw new Error("No wallet found. Install MetaMask (or another EVM wallet) and reload this page.");
    const [a] = await new BrowserProvider(window.ethereum).send("eth_requestAccounts", []);
    try { await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x" + cfg.chainId.toString(16) }] }); }
    catch { throw new Error(`Switch your wallet to ${cfg.chainName} (chain ${cfg.chainId}) and connect again`); }
    setAccount(a.toLowerCase()); readBal(a);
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
  const send = run("send", async () => {
    if (!(Number(amount) > 0)) throw new Error("Enter an amount");
    const token = new Contract(cfg.token, ABI, await signer());
    const tx = await token.transfer(cfg.treasury, parseUnits(String(amount), cfg.decimals));
    setMsg("Sent. Waiting for the network…"); await tx.wait(1);
    const r = await submit(tx.hash);
    setMsg(r.status === "confirmed" ? "Payment confirmed" : `Payment received by the network. ${r.reason || "Confirming…"}`);
    await loadAll(); readBal(account);
  });

  if (!cfg) return <><div className="pagehead"><h1>Crypto Wallet</h1></div><Note err={err} /></>;
  return (<>
    <div className="pagehead"><h1>Crypto Wallet</h1><p>Pay in {cfg.symbol} from your own wallet on {cfg.chainName}. Circle never holds your keys.</p></div>
    {!cfg.enabled && <p className="err">Crypto payments are not configured yet. Ask an admin to set the chain in backend/.env.</p>}
    <Note err={err} msg={msg} />
    <div className="two">
      <Tilt className="glass card">
        <h3>1. Connect and link your wallet</h3>
        {!account ? <Btn disabled={!cfg.enabled || busy === "connect"} onClick={connect}><WalletIcon size={17} /> {busy === "connect" ? "Opening wallet…" : "Connect wallet"}</Btn> : <>
          <div className="row-line"><b>Connected</b><span>{short(account)}</span></div>
          <div className="row-line"><b>{cfg.symbol} balance</b><span>{bal == null ? "-" : fmt(bal, cfg.decimals)}</span></div>
          <div className="row-line"><b>Linked to your account</b><span>{linked ? "Yes" : "Not yet"}</span></div>
          {!linked && <><p className="mute sm">Sign a free message to prove this wallet is yours. No gas, no access to your funds.</p>
            <Btn disabled={busy === "link"} onClick={link}><Link2 size={17} /> {busy === "link" ? "Waiting for signature…" : "Link wallet"}</Btn></>}
        </>}
        {wallets.length > 0 && <p className="mute sm">Linked wallets: {wallets.map(w => short(w.address)).join(", ")}</p>}
      </Tilt>
      <Tilt className="glass card">
        <h3>2. Send a payment</h3>
        {cfg.testToken && <><p className="mute sm">Test network. You need a little {cfg.chainName} ETH for gas. Test tokens are free.</p>
          <Btn ghost disabled={!account || busy === "faucet"} onClick={faucet}><Droplets size={17} /> {busy === "faucet" ? "Minting…" : `Get 1,000 test ${cfg.symbol}`}</Btn></>}
        <div style={{ height: ".9rem" }} />
        <Field label={`Amount (${cfg.symbol})`} type="number" min="0" step="any" value={amount} onChange={e => setAmount(e.target.value)} hint={`Goes to the Circle treasury ${short(cfg.treasury)}`} />
        <Btn disabled={!linked || busy === "send"} onClick={send}><Send size={17} /> {busy === "send" ? "Confirm in your wallet…" : "Send payment"}</Btn>
        {account && !linked && <p className="mute sm">Link your wallet first. Payments from unlinked wallets are rejected.</p>}
      </Tilt>
    </div>
    <div className="glass card scrollx" style={{ marginTop: "1.2rem" }}>
      <h3>Your crypto transactions</h3>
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
