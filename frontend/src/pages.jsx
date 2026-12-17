import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Receipt, Gavel, Wallet, CircleHelp, ShieldCheck, Landmark, Lock, Plus, CircleCheck, Circle as Dot, Sparkles } from "lucide-react";
import { api } from "./api";
import { spring, inr, useForm, Field, Btn, Tilt, Switch, Ring2 } from "./ui.jsx";
import { Contributions, Bids, Wallet as WalletPage, Admin, CirclesPage } from "./pages2.jsx";
import { CryptoWallet } from "./crypto.jsx";
import { SuperAdmin } from "./super.jsx";

export const stepsOf = (p, c) => [
  { id: "account", label: "Create your account", done: true, to: "profile" },
  { id: "profile", label: "Complete your profile", done: !!(p && p.city && p.state), to: "profile" },
  { id: "bank", label: "Add bank details", done: !!(p && p.bank), to: "kyc" },
  { id: "kyc", label: "Identity verification", done: p?.kyc_status === "verified", to: "kyc" },
  { id: "circle", label: "Create your first circle", done: c.length > 0, to: "circles" },
];
export const pctOf = s => Math.round((s.filter(x => x.done).length / s.length) * 100);

const Status = ({ kyc }) => <span className={"badge " + kyc}>{kyc === "verified" ? "Verified" : kyc === "rejected" ? "Rejected" : "Pending"}</span>;
const Note = ({ err, msg }) => (
  <AnimatePresence>{(err || msg) && (
    <motion.p key={err || msg} role="status" className={err ? "err" : "ok"} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>{err || msg}</motion.p>)}</AnimatePresence>);
const container = { hidden: {}, show: { transition: { staggerChildren: 0.07 } } };
const item = { hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0, transition: spring } };

function Dashboard({ ctx }) {
  const { user, profile: p, circles, go } = ctx;
  const steps = stepsOf(p, circles), pct = pctOf(steps);
  const monthly = circles.filter(k => k.frequency === "monthly").reduce((s, k) => s + Number(k.contribution_paise), 0);
  const stats = [["Active circles", circles.length], ["Monthly commitment", inr(monthly)], ["Setup progress", pct + "%"], ["Identity check", p.kyc_status]];
  return (
    <motion.div variants={container} initial="hidden" animate="show">
      <motion.header variants={item} className="hello">
        <h1>Hello, <span className="gt">{user.name.split(" ")[0]}</span></h1>
        <p>Here’s what’s happening across your circles.</p>
      </motion.header>
      <div className="stats">{stats.map(([l, n]) => (
        <motion.div variants={item} key={l}><Tilt className="stat glass"><small>{l}</small><b>{n}</b></Tilt></motion.div>))}</div>
      <div className="two">
        <motion.div variants={item}><Tilt className="glass card">
          <div className="between"><h3>Getting started</h3><Ring2 pct={pct} size={58} /></div>
          <ul className="checks">{steps.map((s, i) => (
            <motion.li key={s.id} className={s.done ? "done" : ""} onClick={() => go(s.to)} whileHover={{ x: 4 }} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + i * 0.07 }}>
              {s.done ? <CircleCheck size={19} /> : <Dot size={19} />}<span>{s.label}</span></motion.li>))}</ul>
        </Tilt></motion.div>
        <motion.div variants={item}><Tilt className="glass card">
          <div className="between"><h3>Your circles</h3><Btn onClick={() => go("circles")}>Open</Btn></div>
          {!circles.length ? <p className="empty">No circles yet. Create one and invite your people.</p>
            : circles.slice(0, 4).map(k => <div className="row-line" key={k.id}><b>{k.name}</b><span>{inr(k.contribution_paise)} · {k.frequency}</span></div>)}
        </Tilt></motion.div>
      </div>
    </motion.div>);
}

function Profile({ ctx }) {
  const { profile: p, refresh } = ctx;
  const [f, set] = useForm({ name: p.name, city: p.city || "", state: p.state || "" });
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const pct = pctOf(stepsOf(p, ctx.circles));
  async function save(e) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try { await api("/profile", f, "PUT"); await refresh(); setMsg("Profile saved"); } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (<>
    <div className="pagehead"><h1>Profile</h1><p>Your personal details and membership.</p></div>
    <div className="two prof">
      <Tilt className="glass card center">
        <div className="avatar big"><span>{p.name.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase()}</span></div>
        <h2>{p.name}</h2><p className="mute">{p.email}</p>
        <div className="chips"><Status kyc={p.kyc_status} /><span className="chip">Member since {p.member_since}</span></div>
        <Ring2 pct={pct} size={92} stroke={8} /><small className="mute">Setup progress</small>
      </Tilt>
      <form className="glass card" onSubmit={save}>
        <h3>Personal details</h3>
        <Field label="Full name" required value={f.name} onChange={set("name")} />
        <div className="row"><Field label="City" value={f.city} onChange={set("city")} /><Field label="State" value={f.state} onChange={set("state")} /></div>
        <div className="row"><Field label="Mobile" value={p.phone} disabled hint="Verified at sign-up" /><Field label="Date of birth" value={p.dob} disabled /></div>
        <Field label="Email" value={p.email} disabled />
        <Note err={err} msg={msg} /><Btn disabled={busy}>{busy ? "Saving…" : "Save changes"}</Btn>
      </form>
    </div>
  </>);
}

function Kyc({ ctx }) {
  const { profile: p, refresh } = ctx, b = p.bank;
  const [editing, setEditing] = useState(!b);
  const [f, set] = useForm({ holder_name: b?.holder_name || p.name, bank_name: b?.bank_name || "", account_number: "", confirm: "", ifsc: b?.ifsc || "", upi_id: b?.upi_id || "" });
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault(); setErr(""); setMsg("");
    if (f.account_number !== f.confirm) return setErr("Account numbers do not match");
    setBusy(true);
    try { const { confirm, ...body } = f; await api("/profile/bank", body, "PUT"); await refresh(); setEditing(false); setMsg("Bank details saved securely"); } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  const steps = [
    ["Account created", "Email and mobile registered", true],
    ["Bank details", b ? `Account ending ${b.account_last4} saved` : "Add the account you will receive payouts in", !!b],
    ["Identity verification", p.kyc_status === "verified" ? "Verified" : "Runs automatically once a KYC provider is connected", p.kyc_status === "verified"],
  ];
  return (<>
    <div className="pagehead"><h1>KYC & Bank</h1><p>Verify your identity and add the account where payouts are sent.</p></div>
    <div className="two prof">
      <div className="glass card"><h3>Verification steps</h3>
        <ol className="steps">{steps.map(([t, d, ok], i) => (
          <motion.li key={t} className={ok ? "ok" : ""} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.12 }}>
            <i>{ok ? <CircleCheck size={18} /> : i + 1}</i><div><b>{t}</b><small>{d}</small></div></motion.li>))}</ol>
        <p className="lock"><Lock size={15} /> Account numbers are encrypted (AES-256) before storage. We never ask for your bank password, card or PIN.</p>
      </div>
      <div>
        <AnimatePresence mode="wait" initial={false}>
          {!editing && b ? (
            <motion.div key="card" initial={{ opacity: 0, rotateX: -20, y: 20 }} animate={{ opacity: 1, rotateX: 0, y: 0 }} exit={{ opacity: 0, y: -12 }}>
              <Tilt className="bankcard"><div className="chip" /><div className="num">•••• •••• {b.account_last4}</div>
                <div className="meta"><div><small>Account holder</small><b>{b.holder_name}</b></div><div><small>IFSC</small><b>{b.ifsc}</b></div></div>
                <div className="bn"><Landmark size={16} /> {b.bank_name}</div><span className="shine" /></Tilt>
              <p className="mute sm">Status: <b>{b.status === "verified" ? "Verified" : "Submitted, awaiting verification"}</b>{b.upi_id ? ` · UPI ${b.upi_id}` : ""}</p>
              <Note msg={msg} /><Btn ghost onClick={() => setEditing(true)}>Edit bank details</Btn>
            </motion.div>
          ) : (
            <motion.form key="form" className="glass card" onSubmit={save} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
              <h3>Bank details</h3>
              <Field label="Account holder name" required value={f.holder_name} onChange={set("holder_name")} />
              <Field label="Bank name" required value={f.bank_name} onChange={set("bank_name")} />
              <div className="row"><Field label="Account number" inputMode="numeric" autoComplete="off" required value={f.account_number} onChange={set("account_number")} />
                <Field label="Confirm account number" inputMode="numeric" autoComplete="off" required value={f.confirm} onChange={set("confirm")} /></div>
              <div className="row"><Field label="IFSC code" maxLength={11} required value={f.ifsc} onChange={set("ifsc")} style={{ textTransform: "uppercase" }} />
                <Field label="UPI ID (optional)" placeholder="name@bank" value={f.upi_id} onChange={set("upi_id")} /></div>
              <Note err={err} /><div className="btnrow"><Btn disabled={busy}>{busy ? "Saving…" : "Save bank details"}</Btn>{b && <Btn type="button" ghost onClick={() => setEditing(false)}>Cancel</Btn>}</div>
            </motion.form>)}
        </AnimatePresence>
      </div>
    </div>
  </>);
}

function SettingsPage({ ctx }) {
  const { mode, changeMode, reduce, setReduce } = ctx;
  const read = () => { try { return JSON.parse(localStorage.getItem("circle-notif")) || { due: true, bids: true, news: false }; } catch { return { due: true, bids: true, news: false }; } };
  const [n, setN] = useState(read);
  const flip = k => v => { const x = { ...n, [k]: v }; setN(x); try { localStorage.setItem("circle-notif", JSON.stringify(x)); } catch {} };
  const [f, set] = useForm({ current: "", password: "" });
  const [err, setErr] = useState(""), [msg, setMsg] = useState("");
  async function change(e) {
    e.preventDefault(); setErr(""); setMsg("");
    try { await api("/auth/change-password", f); setMsg("Password updated"); } catch (x) { setErr(x.message); }
  }
  const rows = [["due", "Payment reminders", "Before each contribution is due"], ["bids", "Bidding alerts", "When a bidding round opens or closes"], ["news", "Product updates", "Occasional news about Circle"]];
  return (<>
    <div className="pagehead"><h1>Settings</h1><p>Appearance, notifications and security.</p></div>
    <div className="two">
      <div className="glass card"><h3>Appearance</h3>
        <div className="seg">{["light", "dark", "system"].map(m => (
          <button key={m} onClick={e => changeMode(m, e)} className={mode === m ? "on" : ""}>
            {mode === m && <motion.i layoutId="seg" className="segpill" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}<span>{m}</span></button>))}</div>
        <div className="setrow"><div><b>Reduce motion</b><small>Turns off tilt and heavy animations</small></div><Switch on={reduce} set={setReduce} /></div>
        <h3 className="gap">Notifications</h3>
        {rows.map(([k, t, d]) => <div className="setrow" key={k}><div><b>{t}</b><small>{d}</small></div><Switch on={n[k]} set={flip(k)} /></div>)}
      </div>
      <form className="glass card" onSubmit={change}><h3>Security</h3>
        <Field label="Current password" type="password" autoComplete="current-password" required value={f.current} onChange={set("current")} />
        <Field label="New password" type="password" autoComplete="new-password" minLength={10} required value={f.password} onChange={set("password")} hint="10+ characters with upper case, lower case and a number" />
        <Note err={err} msg={msg} /><Btn>Update password</Btn>
      </form>
    </div>
  </>);
}

const SOON = {
  contributions: [Receipt, "Contributions", "Pay each cycle with UPI AutoPay, see what’s due and download receipts."],
  bids: [Gavel, "Bids & Auctions", "Open a bidding round, place discounts and watch the winner get picked live."],
  wallet: [Wallet, "Wallet & Payouts", "Track balances, dividends and payouts to your verified bank account."],
  help: [CircleHelp, "Help & Support", "Guides, FAQs and a way to reach the team."],
};
function Soon({ id }) {
  const [Icon, title, text] = SOON[id] || SOON.help;
  return (
    <motion.div className="soon glass lit" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
      <motion.div className="soonicon" animate={{ y: [0, -8, 0] }} transition={{ duration: 3.5, repeat: Infinity, ease: "easeInOut" }}><Icon size={34} /></motion.div>
      <h2>{title}</h2><p>{text}</p><span className="chip"><Sparkles size={14} /> Coming in the next phase</span>
    </motion.div>);
}

export default function Pages({ id, ctx }) {
  const P = { dashboard: Dashboard, circles: CirclesPage, profile: Profile, kyc: Kyc, settings: SettingsPage, contributions: Contributions, bids: Bids, wallet: WalletPage, admin: Admin, cryptowallet: CryptoWallet, super: SuperAdmin }[id];
  return P ? <P ctx={ctx} /> : <Soon id={id} />;
}
