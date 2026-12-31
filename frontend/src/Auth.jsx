import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { api } from "./api";
import { spring, useForm, Field, Btn, Logo } from "./ui.jsx";

function Ring() {
  return (<div className="ring" aria-hidden="true">
    <div className="orbit">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ "--a": `${i * 45}deg` }} />)}</div>
    <div className="pot"><small>This month's pot</small><b>₹1,00,000</b></div></div>);
}

export default function Auth({ onAuth }) {
  const token = new URLSearchParams(location.hash.slice(1)).get("reset") || new URLSearchParams(location.search).get("reset");
  const [view, setView] = useState(token ? "reset" : "login");
  const [v, set] = useForm({ name: "", email: "", phone: "", dob: "", password: "", consent: false });
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const go = x => { setView(x); setErr(""); setMsg(""); };
  const titles = { login: "Welcome back", register: "Create your account", forgot: "Reset your password", reset: "Choose a new password" };
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      if (view === "login") onAuth(await api("/auth/login", { email: v.email, password: v.password }));
      if (view === "register") onAuth(await api("/auth/register", v));
      if (view === "forgot") { const result=await api("/auth/forgot", { email: v.email }); setMsg(result.local ? "For a registered account, open the private link in the backend terminal within 30 minutes. Local mode does not send email." : "If that email is registered, check your inbox."); }
      if (view === "reset") { await api("/auth/reset", { token, password: v.password }); history.replaceState(null, "", "/"); go("login"); setMsg("Password updated. Sign in with your new password."); }
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (
    <main className="auth">
      <section className="hero"><span className="brand"><Logo /> Circle</span>
        <h1>Save together.<br />Borrow from the circle.</h1>
        <p>Contribute every cycle, bid for the pot when you need it, and share the discount with everyone.</p><Ring /></section>
      <motion.form className="card glass" onSubmit={submit} layout transition={spring}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={view} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ ...spring, duration: 0.3 }}>
            <h2>{titles[view]}</h2>
            {view === "register" && <><Field label="Full name" autoComplete="name" required value={v.name} onChange={set("name")} />
              <div className="row"><Field label="Mobile" inputMode="numeric" maxLength={10} autoComplete="tel-national" required value={v.phone} onChange={set("phone")} />
                <Field label="Date of birth" type="date" required value={v.dob} onChange={set("dob")} /></div></>}
            {view !== "reset" && <Field label="Email" type="email" autoComplete="email" required value={v.email} onChange={set("email")} />}
            {view === "reset" && <p>Use 10 or more characters with an uppercase letter, a lowercase letter and a number.</p>}
            {view !== "forgot" && <Field label={view === "reset" ? "New password" : "Password"} type="password" required minLength={view === "login" ? 1 : 10}
              autoComplete={view === "login" ? "current-password" : "new-password"} value={v.password} onChange={set("password")} />}
            {view === "register" && <label className="check"><input type="checkbox" checked={v.consent} onChange={set("consent")} />
              <span>I am 18+, and I agree to the terms and privacy policy.</span></label>}
            <AnimatePresence>{(err || msg) && <motion.p key={err || msg} role="status" className={err ? "err" : "ok"} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0 }}>{err || msg}</motion.p>}</AnimatePresence>
            <Btn disabled={busy}>{busy ? "One moment…" : { login: "Sign in", register: "Create account", forgot: "Request reset link", reset: "Update password" }[view]}</Btn>
            <nav className="links">
              {view === "login" && <><a onClick={() => go("forgot")}>Forgot password?</a><a onClick={() => go("register")}>Create account</a></>}
              {view !== "login" && <a onClick={() => go("login")}>Back to sign in</a>}
            </nav>
          </motion.div>
        </AnimatePresence>
      </motion.form>
    </main>);
}

