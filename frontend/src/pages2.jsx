import { Checkout } from "./Checkout.jsx";
import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Plus, Copy, Play, Gavel, Check, X, ShieldCheck } from "lucide-react";
import { api } from "./api";
import { spring, inr, useForm, Field, Btn, Tilt, Note } from "./ui.jsx";

function useLoad(path) {
  const [d, setD] = useState(null), [err, setErr] = useState("");
  const load = useCallback(() => api(path).then(x => { setD(x); setErr(""); }).catch(e => setErr(e.message)), [path]);
  useEffect(() => { setD(null); load(); }, [load]);
  return [d, load, err];
}
const head = (t, p) => <div className="pagehead"><h1>{t}</h1><p>{p}</p></div>;
const fade = i => ({ initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { ...spring, delay: i * 0.05 } });

export function Contributions() {
  const [rows, load, e0] = useLoad("/my/cycles"), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [selected,setSelected]=useState(null);
  const paid=useCallback(intent=>{
    setSelected(null); setMsg("Contribution recorded · "+intent.amount+" "+intent.asset+" · "+intent.id); load();
  },[load]);
  const pay=c=>{setErr("");setMsg("");setSelected(c)};
  if(selected) return <Checkout cycle={selected} paid={paid} close={()=>{setSelected(null);load()}} />;
  return (<>
    {head("Contributions", "Choose an unpaid cycle to review your payment or resume checkout.")}
    <Note err={err || e0} msg={msg} />
    {!rows ? <div className="boot" /> : !rows.length ? <p className="empty">Nothing due. Start a circle from My Circles.</p> :
      <div className="grid">{rows.map((c, i) => (
        <motion.div key={c.cycle_id} {...fade(i)}><Tilt className="glass kit">
          <h3>{c.name}</h3><small>Cycle {c.cycle_no} · due {c.due_date}</small><b>{inr(c.amount)}</b>
          <div className="meter"><motion.i initial={{ width: 0 }} animate={{ width: `${(c.paid_count / c.members) * 100}%` }} transition={{ duration: 0.8 }} /></div>
          <small className="gapt">{c.paid_count}/{c.members} members paid</small>
          <Btn disabled={c.i_paid > 0 || c.status !== "collecting"} onClick={() => pay(c)}>{c.i_paid > 0 ? "Paid ✓" : c.status === "collecting" ? "Pay now" : "Bidding open"}</Btn>
        </Tilt></motion.div>))}</div>}
  </>);
}

function BidCard({ c, reload, setErr, setMsg }) {
  const [v, setV] = useState(c.my_bid ?? 0);
  const pot = Number(c.amount) * Number(c.members), take = Math.floor(pot - Math.floor(pot * v / 100 / c.members) * c.members);
  const place = async () => { setErr(""); setMsg(""); try { await api(`/cycles/${c.cycle_id}/bid`, { discount_pct: v }); setMsg("Bid placed"); reload(); } catch (x) { setErr(x.message); } };
  const open = c.status === "bidding" && !c.has_won;
  return (
    <Tilt className="glass kit"><h3>{c.name}</h3><small>Cycle {c.cycle_no} · pot {inr(pot)}</small>
      {c.has_won ? <p className="empty">You have already received a payout in this circle.</p>
        : c.status !== "bidding" ? <p className="empty">Bidding opens when all {c.members} members have paid ({c.paid_count} so far).</p> : <>
          <label className="range"><span>Your discount <b>{v}%</b> (max {c.max_discount_pct}%)</span>
            <input type="range" min="0" max={c.max_discount_pct} value={v} onChange={e => setV(+e.target.value)} /></label>
          <small>If you win you receive about <b>{inr(take)}</b>. The discount is shared with everyone as dividend.</small>
          <small className="gapt">Highest bid so far: {c.top_bid ?? "none"}{c.top_bid != null && "%"}{c.my_bid != null && ` · yours: ${c.my_bid}%`}</small>
          <Btn disabled={!open} onClick={place}><Gavel size={17} /> Place bid</Btn></>}
    </Tilt>);
}
export function Bids() {
  const [rows, load, e0] = useLoad("/my/cycles"), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  return (<>
    {head("Bids & Auctions", "Highest discount wins the pot. Everyone shares the discount as dividend.")}
    <Note err={err || e0} msg={msg} />
    {!rows ? <div className="boot" /> : !rows.length ? <p className="empty">No active cycles yet.</p> :
      <div className="grid">{rows.map((c, i) => <motion.div key={c.cycle_id} {...fade(i)}><BidCard c={c} reload={load} setErr={setErr} setMsg={setMsg} /></motion.div>)}</div>}
  </>);
}

export function Wallet() {
  const [d] = useLoad("/wallet");
  if (!d) return <div className="boot" />;
  const net = d.received + d.dividends - d.contributed;
  const stats = [["Contributed", inr(d.contributed)], ["Payouts received", inr(d.received)], ["Dividends", inr(d.dividends)], ["Net position", (net < 0 ? "-" : "") + inr(Math.abs(net))]];
  return (<>
    {head("Wallet & Payouts", "Every rupee that moves is a ledger entry you can trace.")}
    <div className="stats">{stats.map(([l, n], i) => <motion.div key={l} {...fade(i)}><Tilt className="stat glass"><small>{l}</small><b>{n}</b></Tilt></motion.div>)}</div>
    <div className="glass card scrollx"><table className="tbl"><thead><tr><th>When (UTC)</th><th>Circle</th><th>Type</th><th className="r">Amount</th></tr></thead><tbody>
      {d.entries.map(e => { const out = e.entry_type === "contribution"; return (
        <tr key={e.id}><td>{e.at}</td><td>{e.circle}</td><td className="cap">{e.entry_type}</td><td className={"r " + (out ? "neg" : "pos")}>{out ? "-" : "+"}{inr(Math.abs(e.amount_paise))}</td></tr>); })}
      {!d.entries.length && <tr><td colSpan="4" className="empty">No transactions yet.</td></tr>}</tbody></table></div>
  </>);
}

function Detail({ id, ctx }) {
  const [d, load, e0] = useLoad(`/kitties/${id}`), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  if (!d) return <div className="glass card"><Note err={e0} /></div>;
  const { kitty: k, members, cycles } = d, mine = String(k.created_by).toLowerCase() === String(ctx.user.id).toLowerCase();
  const bidding = cycles.find(c => c.status === "bidding");
  const act = async (path, ok) => { setErr(""); setMsg(""); try { await api(path, {}); setMsg(ok); await load(); api("/kitties").then(ctx.setCircles); } catch (x) { setErr(x.message); } };
  return (
    <motion.div className="glass card detail" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}>
      <div className="between"><div><h2>{k.name}</h2><p className="mute">{inr(k.contribution_paise)} {k.frequency} · {members.length}/{k.max_members} members · {k.status}</p></div>
        <span className="chip code" onClick={() => navigator.clipboard?.writeText(k.code)}><Copy size={14} /> Invite code <b>{k.code}</b></span></div>
      <div className="chips left">{members.map(m => <span key={m.name + m.has_won} className={"chip" + (m.has_won ? " won" : "")}>{m.has_won && <Check size={13} />}{m.name}</span>)}</div>
      <Note err={err} msg={msg} />
      <div className="btnrow">
        {mine && k.status === "open" && <Btn onClick={() => act(`/kitties/${id}/start`, "Circle started. Cycle 1 is open for payments.")}><Play size={16} /> Start circle</Btn>}
        {bidding && (mine || ["admin", "superadmin"].includes(ctx.user.role)) && <Btn onClick={() => act(`/cycles/${bidding.id}/close`, "Cycle closed. Winner picked.")}><Gavel size={16} /> Close cycle {bidding.cycle_no} and pick winner</Btn>}
      </div>
      {!!cycles.length && <div className="scrollx"><table className="tbl"><thead><tr><th>#</th><th>Due</th><th>Status</th><th>Winner</th><th className="r">Discount</th><th className="r">Payout</th><th>On-chain</th></tr></thead><tbody>
        {cycles.map(c => <tr key={c.id}><td>{c.cycle_no}</td><td>{c.due_date}</td><td className="cap">{c.status}</td><td>{c.winner || "-"}</td><td className="r">{c.winning_discount_pct != null ? c.winning_discount_pct + "%" : "-"}</td>
          <td className="r">{c.payout_paise != null ? inr(c.payout_paise) : "-"}</td><td>{c.anchor_tx ? <span className="chip won"><ShieldCheck size={13} /> anchored</span> : "-"}</td></tr>)}</tbody></table></div>}
    </motion.div>);
}

export function CirclesPage({ ctx }) {
  const { circles, setCircles } = ctx;
  const [open, setOpen] = useState(false), [sel, setSel] = useState(null), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [code, setCode] = useState("");
  const [f, set] = useForm({ name: "", amount_rupees: "", frequency: "monthly", max_members: "10" });
  const reload = () => api("/kitties").then(setCircles);
  async function create(e) { e.preventDefault(); setErr(""); try { const k = await api("/kitties", f); await reload(); setOpen(false); setSel(k.id); } catch (x) { setErr(x.message); } }
  async function join(e) { e.preventDefault(); setErr(""); setMsg(""); try { await api("/kitties/join", { code }); setCode(""); setMsg("Joined the circle"); reload(); } catch (x) { setErr(x.message); } }
  return (<>
    <div className="between pagehead"><div><h1>My Circles</h1><p>Create or join a circle, then run it cycle by cycle.</p></div>
      <Btn onClick={() => setOpen(!open)}><Plus size={17} /> {open ? "Close" : "New circle"}</Btn></div>
    <form className="joinbar" onSubmit={join}><input placeholder="Have an invite code? e.g. 3F9A12BC" maxLength={8} value={code} onChange={e => setCode(e.target.value.toUpperCase())} /><Btn ghost disabled={code.length !== 8}>Join</Btn></form>
    <Note err={err} msg={msg} />
    <AnimatePresence>{open && (
      <motion.form className="glass card sheet" onSubmit={create} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring}>
        <Field label="Circle name" required value={f.name} onChange={set("name")} />
        <div className="row"><Field label="Contribution (₹)" type="number" min="100" required value={f.amount_rupees} onChange={set("amount_rupees")} />
          <Field label="Max members" type="number" min="2" max="60" required value={f.max_members} onChange={set("max_members")} /></div>
        <label className="field"><span>Frequency</span><select value={f.frequency} onChange={set("frequency")}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></label>
        <Btn>Create circle</Btn></motion.form>)}</AnimatePresence>
    {!circles.length && !open && <p className="empty">No circles yet. Create one, or join with an invite code.</p>}
    <div className="grid"><AnimatePresence>{circles.map((k, i) => (
      <motion.div key={k.id} layout {...fade(i)} onClick={() => setSel(sel === k.id ? null : k.id)} className={"pick" + (sel === k.id ? " on" : "")}>
        <Tilt className="glass kit"><h3>{k.name}</h3><b>{inr(k.contribution_paise)}</b><small>{k.frequency} · {k.members}/{k.max_members} members · {k.status}</small>
          <div className="meter"><motion.i initial={{ width: 0 }} animate={{ width: `${(k.members / k.max_members) * 100}%` }} transition={{ duration: 0.9 }} /></div></Tilt></motion.div>))}</AnimatePresence></div>
    <AnimatePresence mode="wait">{sel && <Detail key={sel} id={sel} ctx={ctx} />}</AnimatePresence>
  </>);
}

const TABS = [["overview", "stats"], ["members", "users"], ["circles", "circles"], ["audit", "audit"], ["chain", "verify"]];
function AdminTab({ tab }) {
  const [d, load, e0] = useLoad("/admin/" + TABS.find(t => t[0] === tab)[1]);
  const kyc = async (id, status) => { await api(`/admin/users/${id}/kyc`, { status }); load(); };
  if (e0) return <p className="err">{e0}</p>;
  if (!d) return <div className="boot" />;
  if (tab === "overview") {
    const s = [["Members", d.users], ["KYC pending", d.pending_kyc], ["Circles", d.circles], ["Active circles", d.active_circles], ["Total contributed", inr(d.contributed)], ["Ledger issues", d.ledger_issues]];
    return <div className="stats">{s.map(([l, n], i) => <motion.div key={l} {...fade(i)}><Tilt className="stat glass"><small>{l}</small><b>{n}</b></Tilt></motion.div>)}</div>;
  }
  if (tab === "members") return (
    <div className="glass card scrollx"><table className="tbl"><thead><tr><th>Name</th><th>Email / mobile</th><th>Bank</th><th>KYC</th><th /></tr></thead><tbody>
      {d.map(u => <tr key={u.id}><td>{u.name}{u.role === "admin" && <span className="chip won">admin</span>}</td><td>{u.email}<br /><small className="mute">{u.phone}</small></td>
        <td>{u.bank_name ? <>{u.bank_name} ••{u.account_last4}<br /><small className="mute">{u.ifsc}</small></> : "-"}</td><td><span className={"badge " + u.kyc_status}>{u.kyc_status}</span></td>
        <td className="acts"><button className="mini ok" title="Verify" onClick={() => kyc(u.id, "verified")}><Check size={15} /></button><button className="mini no" title="Reject" onClick={() => kyc(u.id, "rejected")}><X size={15} /></button></td></tr>)}</tbody></table></div>);
  if (tab === "circles") return (
    <div className="glass card scrollx"><table className="tbl"><thead><tr><th>Circle</th><th>Creator</th><th>Status</th><th className="r">Contribution</th><th className="r">Members</th></tr></thead><tbody>
      {d.map(c => <tr key={c.id}><td>{c.name}</td><td>{c.creator}</td><td className="cap">{c.status}</td><td className="r">{inr(c.contribution_paise)} {c.frequency}</td><td className="r">{c.members}/{c.max_members}</td></tr>)}</tbody></table></div>);
  if (tab === "audit") return (
    <div className="glass card scrollx"><table className="tbl"><thead><tr><th>When (UTC)</th><th>User</th><th>Action</th><th>IP</th></tr></thead><tbody>
      {d.map(a => <tr key={a.id}><td>{a.at}</td><td>{a.name || "-"}</td><td>{a.action}</td><td>{a.ip}</td></tr>)}</tbody></table></div>);
  return (<div className="glass card"><p className="mute sm">{d.chain ? "Each closed cycle is re-hashed from the database and compared with the hash stored on-chain. A MISMATCH means the ledger was edited after the fact." : "Chain anchoring is off. Set CHAIN_RPC_URL, ANCHOR_ADDRESS and ANCHOR_PRIVATE_KEY in backend/.env."}</p>
    <table className="tbl"><thead><tr><th>Circle</th><th>Cycle</th><th>Status</th></tr></thead><tbody>
      {d.cycles.map((c, i) => <tr key={i}><td>{c.circle}</td><td>{c.cycle}</td><td><span className={"badge " + (c.status === "verified" ? "verified" : c.status === "MISMATCH" ? "rejected" : "pending")}>{c.status}</span></td></tr>)}
      {!d.cycles.length && <tr><td colSpan="3" className="empty">No closed cycles yet.</td></tr>}</tbody></table></div>);
}
export function Admin() {
  const [tab, setTab] = useState("overview");
  return (<>
    {head("Admin Console", "Members, KYC review, circles, audit trail and on-chain ledger verification.")}
    <div className="seg wide">{TABS.map(([t]) => (
      <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{tab === t && <motion.i layoutId="admseg" className="segpill" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}<span>{t}</span></button>))}</div>
    <AnimatePresence mode="wait"><motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}><AdminTab tab={tab} /></motion.div></AnimatePresence>
  </>);
}
