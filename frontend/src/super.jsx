import ResetLinkDialog from "./ResetLinkDialog.jsx";
import { BinancePay } from "./BinancePay";
import { Deposits } from "./Deposits";
import { formatUnits } from "ethers";
import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { Check, X, RefreshCw, ExternalLink } from "lucide-react";
import { api } from "./api";
import { spring, Tilt, Note } from "./ui.jsx";

const TABS = ["overview", "users", "crypto", "wallets", "system", "audit"];
const short = a => (a ? String(a).slice(0, 6) + "…" + String(a).slice(-4) : "-");
const fmt = (u, d = 6) => (Number(u) / 10 ** d).toLocaleString("en-IN", { maximumFractionDigits: 4 });
const badge = s => ({ confirmed: "verified", failed: "rejected", rejected: "rejected", verified: "verified" }[s] || "pending");
const fade = i => ({ initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { ...spring, delay: i * 0.05 } });

function useLoad(path) {
  const [d, setD] = useState(null), [err, setErr] = useState("");
  const load = useCallback(() => api(path).then(x => { setD(x); setErr(""); }).catch(e => setErr(e.message)), [path]);
  useEffect(() => { setD(null); load(); }, [load]);
  return [d, load, err];
}
const Table = ({ children }) => <div className="glass card scrollx"><table className="tbl">{children}</table></div>;

function Tab({ tab, me, cfg }) {
  const [d, load, e0] = useLoad("/super/" + tab), [msg, setMsg] = useState(""), [err, setErr] = useState(""), [q, setQ] = useState("");
  const [resetUser,setResetUser] = useState(null);
  const act = async (fn, ok) => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); load(); } catch (x) { setErr(x.message); } };
  if (e0) return <p className="err">{e0}</p>;
  if (!d) return <div className="boot" />;

  if (tab === "overview") {
    const s = [["Members", d.users], ["KYC waiting", d.pending_kyc], ["Linked wallets", d.wallets], ["Crypto payments confirmed", d.crypto_confirmed],
      ["Crypto payments pending", d.crypto_pending], ["Crypto volume", fmt(d.crypto_units, d.decimals) + " " + d.symbol], ["Circles", d.circles], ["Active circles", d.active_circles]];
    return <div className="stats">{s.map(([l, n], i) => <motion.div key={l} {...fade(i)}><Tilt className="stat glass"><small>{l}</small><b>{n}</b></Tilt></motion.div>)}</div>;
  }

  if (tab === "users") {
    const rows = d.filter(u => !q || (u.name + u.email + u.phone).toLowerCase().includes(q.toLowerCase()));
    return (<>
      {resetUser && <ResetLinkDialog user={resetUser} dismiss={() => setResetUser(null)} />}
      <input placeholder="Search name, email or mobile" value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 360, marginBottom: "1rem" }} />
      <Note err={err} msg={msg} />
      <Table><thead><tr><th>Member</th><th>Bank</th><th>KYC</th><th>Wallets</th><th>Role</th><th /></tr></thead><tbody>
        {rows.map(u => (
          <tr key={u.id}>
            <td>{u.name}<br /><small className="mute">{u.email} · {u.phone}</small><br /><button type="button" className="reset-link-action" onClick={() => setResetUser(u)}>Reset password</button></td>
            <td>{u.bank_name ? <>{u.bank_name} ••{u.account_last4}<br /><small className="mute">{u.ifsc}</small></> : "-"}</td>
            <td><span className={"badge " + badge(u.kyc_status)}>{u.kyc_status}</span>{u.kyc_note && <><br /><small className="mute">{u.kyc_note}</small></>}</td>
            <td>{u.wallets}</td>
            <td><select value={u.role} disabled={String(u.id).toLowerCase() === String(me.id).toLowerCase()} style={{ padding: ".35rem .5rem", width: "auto" }}
              onChange={e => window.confirm(`Change ${u.name} to ${e.target.value}?`) && act(() => api(`/super/users/${u.id}/role`, { role: e.target.value }), "Role updated")}>
              <option value="member">member</option><option value="admin">admin</option><option value="superadmin">superadmin</option></select></td>
            <td className="acts">
              <button className="mini ok" title="Approve KYC" onClick={() => act(() => api(`/super/users/${u.id}/kyc`, { status: "verified" }), "KYC approved")}><Check size={15} /></button>
              <button className="mini no" title="Reject KYC" onClick={() => { const note = window.prompt("Reason for rejection (shown to the member)"); if (note) act(() => api(`/super/users/${u.id}/kyc`, { status: "rejected", note }), "KYC rejected"); }}><X size={15} /></button>
            </td>
          </tr>))}
      </tbody></Table></>);
  }

  if (tab === "crypto") return (<>
    <Treasury />
    <BinancePay admin />
    {cfg?.enabled && <Deposits cfg={cfg} admin refresh={load} />}
    <Note err={err} msg={msg} />
    <Table><thead><tr><th>When (UTC)</th><th>Member</th><th>Transaction</th><th>From</th><th className="r">Amount</th><th>Status</th><th /></tr></thead><tbody>
      {d.map(t => (
        <tr key={t.id}>
          <td>{t.at}</td><td>{t.name}<br /><small className="mute">{t.email}</small></td>
          <td><a href={`${cfg?.explorer || ""}/tx/${t.tx_hash}`} target="_blank" rel="noreferrer">{short(t.tx_hash)} <ExternalLink size={12} /></a><br /><small className="mute">block {t.block_number ?? "-"}</small></td>
          <td>{short(t.from_address)}</td><td className="r">{t.amount_units != null ? cfg ? formatUnits(t.amount_units,cfg.decimals) + " " + cfg.symbol : "…" : "-"}</td>
          <td><span className={"badge " + badge(t.status)}>{t.status}</span>{t.reason && <><br /><small className="mute">{t.reason}</small></>}</td>
          <td className="acts">
            <button className="mini" title="Recheck on-chain" onClick={() => act(() => api(`/super/crypto/${t.id}/recheck`, {}), "Rechecked")}><RefreshCw size={14} /></button>
            <button disabled={t.status === "confirmed"} className="mini no" title="Reject" onClick={() => { const reason = window.prompt("Reason for rejecting this payment"); if (reason) act(() => api(`/super/crypto/${t.id}/reject`, { reason }), "Payment rejected"); }}><X size={15} /></button>
          </td>
        </tr>))}
      {!d.length && <tr><td colSpan="7" className="empty">No crypto transactions yet.</td></tr>}
    </tbody></Table></>);

  if (tab === "wallets") return (
    <Table><thead><tr><th>Member</th><th>Wallet</th><th>Chain</th><th>Linked (UTC)</th></tr></thead><tbody>
      {d.map(w => <tr key={w.id}><td>{w.name}<br /><small className="mute">{w.email}</small></td><td>{w.address}</td><td>{w.chain_id}</td><td>{w.at}</td></tr>)}
      {!d.length && <tr><td colSpan="4" className="empty">No wallets linked yet.</td></tr>}</tbody></Table>);

  if (tab === "system") {
    const rows = [...(d.relay ? [["Test TON relay sender",d.relay.sender],["Relay balance (test TON)",d.relay.balance],["Relay checkout",d.relay.pending ? d.relay.pending.id+" · "+d.relay.pending.status : "Idle"]] : []),...(d.ton ? [["TON treasury",d.ton.recipient],["TON network",d.ton.network],["TON wallet status",d.ton.state],["Configured INR per TON",d.ton.rate/100]] : []),["Crypto payments", d.enabled ? "Configured" : "Not configured"], ["Network", `${d.chainName} (chain ${d.chainId})`], ["Node reachable", d.rpcOk === undefined ? "-" : d.rpcOk ? `Yes, block ${d.block}` : "No: " + d.error],
      ["Token contract", d.token || "-"], ["Treasury wallet", d.treasury || "-"], ["Treasury balance", d.treasuryToken != null ? `${d.treasuryToken} ${d.symbol} · ${Number(d.treasuryNative).toFixed(4)} native` : "-"],
      ["Confirmations required", d.minConf], ["KYC required for crypto", d.kycGate ? "Yes" : "No"]];
    return <div className="glass card">{rows.map(([k, v]) => <div className="row-line" key={k}><b>{k}</b><span style={{ wordBreak: "break-all", textAlign: "right" }}>{String(v)}</span></div>)}</div>;
  }

  return (<Table><thead><tr><th>When (UTC)</th><th>User</th><th>Action</th><th>IP</th></tr></thead><tbody>
    {d.map(a => <tr key={a.id}><td>{a.at}</td><td>{a.name || "-"}</td><td>{a.action}</td><td>{a.ip}</td></tr>)}</tbody></Table>);
}

export function SuperAdmin({ ctx }) {
  const [cfg, setCfg] = useState(null);
  const [tab, setTab] = useState("overview");
  useEffect(() => { api("/crypto/config").then(c => { setCfg(c); }).catch(() => {}); }, []);
  return (<>
    <div className="pagehead"><h1>Super Admin</h1><p>Members, KYC, crypto payments, wallets and system health in one place.</p></div>
    <div className="seg wide">{TABS.map(t => (
      <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{tab === t && <motion.i layoutId="supseg" className="segpill" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}<span>{t}</span></button>))}</div>
    <Tab key={tab} tab={tab} me={ctx.user} cfg={cfg} />
  </>);
}

function Treasury() {
  const [data, refresh, error] = useLoad("/super/system");
  useEffect(() => {
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [refresh]);
  return <section className="glass card" style={{overflowWrap:"anywhere"}}>
    <h3>Treasury · {data?.chainName}</h3>
    <p>{data?.treasury || "Receiving address unavailable"}</p>
    <strong>{error || (data?.rpcOk ? data.treasuryToken + " " + data.symbol + " · " + data.treasuryNative + " native · block " + data.block : "Balance unavailable")}</strong>
    <button className="mini" title="Refresh treasury" onClick={refresh}><RefreshCw size={16}/></button>
  </section>;
}
