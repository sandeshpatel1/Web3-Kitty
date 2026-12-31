import { useEffect, useState } from "react";
import { api } from "./api";
import { Btn, Field, Note } from "./ui.jsx";

export function BinancePay({ admin = false }) {
  const [data,setData] = useState(null), [amount,setAmount] = useState("");
  const [error,setError] = useState(""), [busy,setBusy] = useState(false);
  const [offline,setOffline] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const result = await api(admin ? "/super/binance" : "/binance");
        if (active) { setData(result); setOffline(false); }
      } catch { if (active) setOffline(true); }
    }
    refresh();
    const timer = setInterval(refresh,20000);
    return () => { active = false; clearInterval(timer); };
  },[admin]);

  async function pay() {
    setBusy(true); setError("");
    try {
      const {checkout} = await api("/binance",{amount});
      window.location.assign(checkout);
    } catch (e) { setError(e.message); setBusy(false); }
  }
  if (!data && !offline) return null;
  if (!admin && !offline && !data?.enabled && !data?.rows.length) return null;
  return <section className="glass card scrollx" style={{marginBlock:"1.2rem"}}>
    <h3>Binance Pay</h3>
    {offline && <p className="err">Could not refresh Binance Pay orders.</p>}
    {admin && <p>USDT payments settle in the Binance merchant account. The Polygon treasury balance excludes these orders.</p>}
    {data && !data.enabled && <p>Merchant checkout is disabled.</p>}
    {!admin && data?.enabled && <>
      <p>Complete payment on Binance, then return here to check its status.</p>
      <Field label="Amount (USDT)" type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} />
      <Btn disabled={busy || !amount} onClick={pay}>{busy ? "Opening Binance…" : "Pay with Binance Pay"}</Btn>
      <Note err={error} />
    </>}
    {data?.rows.length > 0 && <table className="tbl"><thead><tr>
      <th>Created (UTC)</th>{admin && <th>Member</th>}<th>Order</th><th>USDT</th><th>Status</th><th />
    </tr></thead><tbody>{data.rows.map(r => <tr key={r.ref}>
      <td>{r.created}</td>{admin && <td>{r.email}</td>}<td>{r.ref}</td><td>{r.amount}</td>
      <td><span className={"badge " + (r.status === "PAID" ? "verified" : r.status === "PENDING" ? "pending" : "rejected")}>{r.status}</span></td>
      <td>{r.checkout && data.enabled && <a href={r.checkout}>Resume checkout</a>}</td>
    </tr>)}</tbody></table>}
  </section>;
}
