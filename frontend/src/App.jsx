import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, MotionConfig, useScroll} from "motion/react";
import { LayoutDashboard, Users, Receipt, Gavel, Wallet, UserRound, ShieldCheck, Settings as Cog, CircleHelp, Bell, Search, Sun, Moon, Menu, PanelLeftClose, PanelLeftOpen, LogOut, Crown, Coins, ShieldAlert } from "lucide-react";
import { api } from "./api";
import Auth from "./Auth.jsx";
import Pages, { stepsOf, pctOf } from "./pages.jsx";
import { Logo, Ring2, Dropdown, spring } from "./ui.jsx";
import { getMode, setMode, resolve } from "./theme.js";

const NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, group: "Overview" },
  { id: "circles", label: "My Circles", icon: Users, group: "Overview" },
  { id: "contributions", label: "Contributions", icon: Receipt, group: "Money" },
  { id: "bids", label: "Bids & Auctions", icon: Gavel, group: "Money" },
  { id: "wallet", label: "Wallet & Payouts", icon: Wallet, group: "Money" },
  { id: "cryptowallet", label: "Crypto payments", icon: Coins, group: "Money" },
  { id: "profile", label: "Profile", icon: UserRound, group: "Account" },
  { id: "kyc", label: "KYC & Bank", icon: ShieldCheck, group: "Account" },
  { id: "settings", label: "Settings", icon: Cog, group: "Account" },
  { id: "help", label: "Help & Support", icon: CircleHelp, group: "Support" },
  { id: "admin", label: "Admin Console", icon: Crown, group: "Admin", admin: true },
  { id: "super", label: "Super Admin", icon: ShieldAlert, group: "Admin", super: true },
];
const NOTES = [["Welcome to Circle", "Finish your profile to get started."], ["Add bank details", "Needed before you can receive a payout."], ["Tip", "Press Ctrl+K to jump anywhere."]];

function ThemeToggle({ isDark, onToggle }) {
  return (
    <motion.button className="icon-btn" aria-label="Toggle light and dark theme" whileTap={{ scale: 0.88, rotate: 24 }} whileHover={{ scale: 1.08 }} onClick={onToggle}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={isDark ? "moon" : "sun"} initial={{ rotate: -100, scale: 0.2, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 100, scale: 0.2, opacity: 0 }} transition={{ duration: 0.3 }}>
          {isDark ? <Moon size={19} /> : <Sun size={19} />}</motion.span></AnimatePresence>
    </motion.button>);
}

function Sidebar({ nav, cur, go, collapsed, drawer, closeDrawer, pct }) {
  const groups = [...new Set(nav.map(n => n.group))];
  return (<>
    <AnimatePresence>{drawer && <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeDrawer} />}</AnimatePresence>
    <aside className={"side glass" + (drawer ? " open" : "")}>
      <div className="side-top"><Logo small={collapsed} /></div>
      <nav>{groups.map(g => (
        <div key={g}>{!collapsed && <small className="grp">{g}</small>}
          {nav.filter(n => n.group === g).map(n => (
            <motion.a key={n.id} className={"item" + (cur === n.id ? " act" : "")} onClick={() => go(n.id)} whileHover={{ x: collapsed ? 0 : 5 }} whileTap={{ scale: 0.97 }} title={n.label}>
              {cur === n.id && <motion.span layoutId="pill" className="pill" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
              <n.icon size={20} />{!collapsed && <span>{n.label}</span>}</motion.a>))}
        </div>))}</nav>
      {!collapsed && <motion.div className="setup lit" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} onClick={() => go("kyc")}>
        <Ring2 pct={pct} size={46} stroke={5} /><div><b>Finish setup</b><small>Add bank &amp; verify</small></div></motion.div>}
    </aside></>);
}

function Navbar({ nav, cur, go, user, isDark, mode, changeMode, onMenu, collapsed, onCollapse, onOut }) {
  // const { scrollY, scrollYProgress } = useScroll();
  // const h = useTransform(scrollY, [0, 80], [76, 58]);
  // const blur = useTransform(scrollY, [0, 80], [6, 26]);
  // const bf = useMotionTemplate`blur(${blur}px) saturate(180%)`;
  const { scrollYProgress } = useScroll();
  const [q, setQ] = useState(""), [focus, setFocus] = useState(false), input = useRef();
  useEffect(() => {
    const k = e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []);
  const hits = q ? nav.filter(n => n.label.toLowerCase().includes(q.toLowerCase())) : [];
  const initials = user.name.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <motion.header className="nav glass" style={{ height: 66 }}>
      <motion.div className="progress" style={{ scaleX: scrollYProgress }} />
      <button className="icon-btn only-m" onClick={onMenu} aria-label="Open menu"><Menu size={20} /></button>
      <button className="icon-btn only-d" onClick={onCollapse} aria-label="Collapse sidebar">{collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}</button>
      <div className="ttlwrap"><AnimatePresence mode="wait" initial={false}>
        <motion.h2 key={cur.id} className="ttl" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.2 }}>{cur.label}</motion.h2></AnimatePresence></div>
      <div className="grow" />
      <div className="searchwrap">
        <motion.label className="search" animate={{ width: focus ? 360 : 230 }} transition={spring}>
          <Search size={17} /><input ref={input} value={q} placeholder="Search…" onChange={e => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)} />
          {!focus && <kbd>Ctrl K</kbd>}</motion.label>
        <AnimatePresence>{focus && q && (
          <motion.div className="pop glass results" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {hits.length ? hits.map(n => <a key={n.id} onMouseDown={() => { go(n.id); setQ(""); }}><n.icon size={17} />{n.label}</a>) : <p className="empty">No matches</p>}</motion.div>)}</AnimatePresence>
      </div>
      <Dropdown width={320} button={(open, t) => (
        <motion.button className="icon-btn" onClick={t} aria-label="Notifications" whileTap={{ scale: 0.9 }}><Bell size={19} /><i className="dot" /></motion.button>)}>
        <h4>Notifications</h4>{NOTES.map(([t, d], i) => (
          <motion.div key={t} className="note" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }}><b>{t}</b><small>{d}</small></motion.div>))}
      </Dropdown>
      <ThemeToggle isDark={isDark} onToggle={e => changeMode(isDark ? "light" : "dark", e)} />
      <Dropdown width={230} button={(open, t) => (
        <motion.button className="avatar" onClick={t} whileTap={{ scale: 0.92 }} aria-label="Account menu"><span>{initials}</span></motion.button>)}>
        <div className="who"><b>{user.name}</b><small>{user.email}</small></div>
        <a onClick={() => go("profile")}><UserRound size={17} />Profile</a>
        <a onClick={() => go("settings")}><Cog size={17} />Settings</a>
        <a className="danger" onClick={onOut}><LogOut size={17} />Sign out</a>
      </Dropdown>
    </motion.header>);
}

function Shell({ user, onOut, theme, reduce, setReduce }) {
  const read = () => location.hash.replace(/^#\//, "") || "dashboard";
  const [route, setRoute] = useState(read), [collapsed, setCollapsed] = useState(false), [drawer, setDrawer] = useState(false);
  const [profile, setProfile] = useState(null), [circles, setCircles] = useState([]);
  const refresh = () => api("/profile").then(setProfile).catch(() => {});
  useEffect(() => {
    refresh(); api("/kitties").then(setCircles).catch(() => {});
    const h = () => setRoute(read()); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h);
  }, []);
  const go = id => { location.hash = "/" + id; setDrawer(false); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const nav = NAV.filter(n => (!n.admin || ["admin", "superadmin"].includes(user.role)) && (!n.super || user.role === "superadmin"));
  const cur = nav.find(n => n.id === route) || nav[0];
  const pct = profile ? pctOf(stepsOf(profile, circles)) : 0;
  const ctx = { user, profile, refresh, circles, setCircles, go, reduce, setReduce, ...theme };
  return (
    <div className={"shell" + (collapsed ? " slim" : "")}>
      <Sidebar nav={nav} cur={cur.id} go={go} collapsed={collapsed} drawer={drawer} closeDrawer={() => setDrawer(false)} pct={pct} />
      <div className="main">
        <Navbar nav={nav} cur={cur} go={go} user={user} {...theme} onMenu={() => setDrawer(true)} collapsed={collapsed} onCollapse={() => setCollapsed(c => !c)} onOut={onOut} />
        <AnimatePresence mode="wait">
          <motion.section key={cur.id} className="page" initial={{ opacity: 0, y: 20, filter: "blur(8px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -10, filter: "blur(4px)" }} transition={{ duration: 0.32 }}>
            {profile ? <Pages id={cur.id} ctx={ctx} /> : <div className="boot" />}</motion.section></AnimatePresence>
      </div>
    </div>);
}

export default function App() {
  const [user, setUser] = useState(undefined), [mode, setM] = useState(getMode());
  const [reduce, setReduce] = useState(() => { try { return localStorage.getItem("circle-reduce") === "1"; } catch { return false; } });
  useEffect(() => { if(location.hash.startsWith("#reset=") || new URLSearchParams(location.search).has("reset")){setUser(null);return;} api("/auth/me").then(setUser).catch(() => setUser(null)); }, []);
  useEffect(() => {
    document.documentElement.dataset.motion = reduce ? "reduced" : "";
    try { localStorage.setItem("circle-reduce", reduce ? "1" : "0"); } catch {}
  }, [reduce]);
  useEffect(() => { // cursor light: page-wide spotlight + per-card glow
    const mv = e => {
      const s = document.documentElement.style; s.setProperty("--cx", e.clientX + "px"); s.setProperty("--cy", e.clientY + "px");
      const el = e.target.closest?.(".lit");
      if (el) { const b = el.getBoundingClientRect(); el.style.setProperty("--mx", e.clientX - b.left + "px"); el.style.setProperty("--my", e.clientY - b.top + "px"); }
    };
    addEventListener("pointermove", mv, { passive: true }); return () => removeEventListener("pointermove", mv);
  }, []);
  const changeMode = (m, e) => { setM(m); setMode(m, e); };
  const isDark = resolve(mode) === "dark";
  const theme = { mode, isDark, changeMode };
  const out = async () => { await api("/auth/logout", {}).catch(() => {}); setUser(null); location.hash = ""; };
  return (
    <MotionConfig reducedMotion={reduce ? "always" : "user"}>
      <div className="spot" />
      {user === undefined ? <div className="boot" /> : user ? <Shell user={user} onOut={out} theme={theme} reduce={reduce} setReduce={setReduce} />
        : <><Auth onAuth={setUser} /><div className="floaty"><ThemeToggle isDark={isDark} onToggle={e => changeMode(isDark ? "light" : "dark", e)} /></div></>}
    </MotionConfig>);
}
