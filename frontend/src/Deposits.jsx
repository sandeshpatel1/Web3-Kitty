import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatUnits } from "ethers";
import { api } from "./api";
import { Field, Btn, Note } from "./ui.jsx";

export function Deposits({ cfg, admin = false, refresh }) {
  const path = admin ? "/super/claims" : "/crypto/claims";
  const [rows, setRows] = useState([]), [hash, setHash] = useState("");
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    const reload = () => api(path).then(setRows).catch(e => setErr(e.message));
    reload();
    const timer = setInterval(reload, 20000);
    return () => clearInterval(timer);
  }, [path]);

  async function run(fn) {
    setBusy(true); setErr(""); setMsg("");
    try { await fn(); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  function review(row, decision) {
    const prompt = decision === "confirmed"
      ? "Have you independently verified the exchange withdrawal belongs to " + row.email + "? Approval rejects competing claims."
      : "Reject this withdrawal claim?";
    if (window.confirm(prompt)) run(async () => {
      await api(path + "/" + row.id, { decision });
      setRows(await api(path)); refresh();
    });
  }
  return <section className="glass card" style={{marginBlock:"1.2rem",overflowWrap:"anywhere"}}>
    <h3>{admin ? "Exchange withdrawals awaiting review" : "Pay from Binance or another exchange"}</h3>
    {admin ? <p>Verify ownership using independent exchange records. A public transaction hash alone proves no ownership.</p> : <>
      <p>Withdraw only {cfg.symbol} on {cfg.chainName} (chain {cfg.chainId}). Check the amount after withdrawal fees. The QR contains only the receiving address.</p>
      <QRCodeSVG value={cfg.treasury} size={156} marginSize={4} title="Treasury address" />
      <p><strong>{cfg.treasury}</strong></p>
      <Btn ghost disabled={busy} onClick={() => run(async () => {
        await navigator.clipboard.writeText(cfg.treasury); setMsg("Address copied");
      })}>Copy address</Btn>
      <p className="mute sm">Token contract · {cfg.token}</p>
      <p>After confirmation, paste the on-chain transaction hash. Keep your withdrawal receipt for ownership review.</p>
      <Field label="Transaction hash (0x…)" value={hash} onChange={e => setHash(e.target.value)} />
      <Btn disabled={busy || !hash.trim()} onClick={() => run(async () => {
        await api(path, { txHash:hash }); setHash(""); setMsg("Submitted for review"); setRows(await api(path));
      })}>Submit withdrawal</Btn>
    </>}
    <Note err={err} msg={msg} />
    {admin && !rows.length && !err && <p>No withdrawals awaiting review.</p>}
    {rows.map(r => <div key={r.id || r.tx_hash} style={{marginTop:16}}>
      {admin && <p>{r.email} · {r.at} UTC · From {r.sender}</p>}
      <strong>{formatUnits(r.units,cfg.decimals)} {cfg.symbol} · {r.status || "review"}</strong>
      <p><a href={cfg.explorer + "/tx/" + r.tx_hash} target="_blank" rel="noreferrer">{r.tx_hash}</a></p>
      {admin && <><Btn disabled={busy} onClick={() => review(r,"confirmed")}>Approve</Btn>
        <Btn ghost disabled={busy} onClick={() => review(r,"rejected")}>Reject</Btn></>}
    </div>)}
  </section>;
}
