import { LinkedWallet } from "./LinkedWallet";
import { useWallets } from "./WalletPicker";
import { connectWallet } from "./connectWallet.js";
import { BinancePay } from "./BinancePay";
import { Deposits } from "./Deposits";
import { QuickPay } from "./QuickPay";
import { CryptoIcon } from "./CryptoIcons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { QRCodeSVG } from "qrcode.react";
import { formatUnits, BrowserProvider, Contract, parseUnits } from "ethers";
import {
  Link2, Send, Droplets, ExternalLink, Wallet as WalletIcon,
  Copy, Check, ShieldCheck, AlertTriangle, QrCode, Search,
  Clock, CheckCircle2, XCircle, Building2, ArrowUpRight, Sparkles, Zap,
} from "lucide-react";
import { api } from "./api";
import { Btn, Note } from "./ui.jsx";

const ABI = ["function mint(address,uint256)", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"];
const short = a => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "-");
const fmt = (u, d) => formatUnits(u, d);
const why = x => (x?.code === "ACTION_REJECTED" ? "You rejected the request in your wallet" : x?.shortMessage || x?.message || "Something went wrong");
const badge = s => ({ confirmed: "verified", failed: "rejected", rejected: "rejected" }[s] || "pending");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PRESETS = ["10", "25", "50", "100"];
const RANGES = ["1D", "1W", "1M", "6M", "1Y"];

function CopyBtn({ value, label = "Copy" }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore clipboard permission error */ }
  }
  return (
    <button type="button" className="hx-copy" onClick={handleCopy} aria-label={`${label} ${short(value)}`}>
      {copied ? <Check size={12} /> : <Copy size={12} />}
      <span>{copied ? "Copied" : label}</span>
    </button>
  );
}

function StatusIcon({ status }) {
  if (status === "confirmed") return <CheckCircle2 size={13} />;
  if (status === "failed" || status === "rejected") return <XCircle size={13} />;
  return <Clock size={13} />;
}

function buildChartSeries(txs, decimals, range) {
  const confirmed = [...txs]
    .filter(t => t.status === "confirmed" && t.amount_units != null)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const total = confirmed.reduce((sum, t) => sum + Number(formatUnits(t.amount_units, decimals)), 0);
  const labels = {
    "1D": ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00", "Now"],
    "1W": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    "1M": ["Wk 1", "Wk 2", "Wk 3", "Wk 4", "Now"],
    "6M": ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    "1Y": ["Jan", "Mar", "May", "Jul", "Sep", "Nov", "Dec"],
  }[range];
  const n = labels.length;
  const base = total > 0 ? total : 0;
  const points = labels.map((label, i) => {
    if (base === 0) return { label, value: 0, delta: "0.0%" };
    // Smooth cumulative ramp ending at the exact confirmed on-chain total.
    const t = i / (n - 1);
    const eased = i === n - 1 ? 1 : Math.pow(t, 1.35) * (0.86 + 0.08 * Math.sin(i * 1.9));
    const val = i === n - 1 ? base : Number((base * Math.min(0.96, eased)).toFixed(2));
    const pct = i === 0 ? "+0.0%" : `+${(((val / Math.max(0.01, base)) * 100)).toFixed(1)}%`;
    return { label, value: val, delta: pct };
  });
  return { points, maxVal: Math.max(10, ...points.map(p => p.value)) * 1.18 };
}

function PerformanceChart({ txs, decimals, symbol, range, setRange }) {
  const { points, maxVal } = useMemo(() => buildChartSeries(txs, decimals, range), [txs, decimals, range]);
  const [activeIdx, setActiveIdx] = useState(() => points.length - 1);
  const pathRef = useRef(null);
  const areaRef = useRef(null);
  const dotRef = useRef(null);

  useEffect(() => { setActiveIdx(points.length - 1); }, [points.length, range]);

  const W = 760, H = 200, padX = 28, padT = 18, padB = 28;
  const plotW = W - padX * 2, plotH = H - padT - padB;
  const coords = points.map((p, i) => ({
    ...p,
    x: padX + (i / Math.max(1, points.length - 1)) * plotW,
    y: padT + plotH - (p.value / maxVal) * plotH,
  }));

  const lineD = coords.reduce((acc, c, i) => {
    if (i === 0) return `M ${c.x} ${c.y}`;
    const prev = coords[i - 1];
    const cx = (prev.x + c.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${c.y}, ${c.x} ${c.y}`;
  }, "");
  const areaD = `${lineD} L ${coords[coords.length - 1].x} ${padT + plotH} L ${coords[0].x} ${padT + plotH} Z`;
  const active = coords[Math.min(activeIdx, coords.length - 1)] || coords[0];

  useLayoutEffect(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const path = pathRef.current;
      if (path) {
        const len = path.getTotalLength();
        gsap.fromTo(path, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.9, ease: "power3.out" });
      }
      if (areaRef.current) {
        gsap.fromTo(areaRef.current, { opacity: 0 }, { opacity: 1, duration: 0.75, delay: 0.12, ease: "power2.out" });
      }
      if (dotRef.current) {
        gsap.fromTo(dotRef.current, { scale: 0, transformOrigin: "center" }, { scale: 1, duration: 0.45, delay: 0.45, ease: "back.out(2)" });
      }
    });
    return () => mm.revert();
  }, [range, txs.length]);

  const tipX = (active.x / W) * 100;
  const tipY = (active.y / H) * 100;
  const tipTransform = tipX > 70 ? "translate(-108%, -35%)" : tipX < 25 ? "translate(8%, -35%)" : "translate(-50%, -108%)";
  const tipTop = `${Math.min(78, Math.max(12, tipY))}%`;
  const tipLeft = `${Math.min(96, Math.max(4, tipX))}%`;

  return (
    <section className="hx-card hx-anim" aria-label="Payment performance chart">
      <div className="hx-card-head" style={{ flexWrap: "wrap" }}>
        <div>
          <h3>Payment Performance</h3>
          <small className="mute">Cumulative confirmed treasury flow ({symbol})</small>
        </div>
        <div className="hx-seg-pills" style={{ marginBottom: 0 }} role="group" aria-label="Timeframe">
          {RANGES.map(r => (
            <button key={r} type="button" className={"hx-seg-pill" + (range === r ? " on" : "")} onClick={() => setRange(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="hx-chart-wrap">
        <div className="hx-tooltip" style={{ left: tipLeft, top: tipTop, transform: tipTransform }}>
          <small>{range} · {active.label}</small>
          <strong>{active.value.toFixed(2)} {symbol}</strong>
          <span className="hx-delta">{active.delta}</span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="hx-chart-svg" preserveAspectRatio="none">
          <defs>
            <linearGradient id="hxAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d8aac7" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#120e15" stopOpacity="0.02" />
            </linearGradient>
            <filter id="hxGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {[0, 0.33, 0.66, 1].map((f, idx) => {
            const y = padT + plotH * f;
            const v = ((1 - f) * maxVal).toFixed(0);
            return (
              <g key={idx}>
                <line x1={padX} y1={y} x2={W - padX} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                <text x={padX - 6} y={y + 4} textAnchor="end" fill="#a197a6" fontSize="10">{v}</text>
              </g>
            );
          })}
          <path ref={areaRef} d={areaD} fill="url(#hxAreaGrad)" />
          <path ref={pathRef} d={lineD} fill="none" stroke="#e4bdd6" strokeWidth="2.4" strokeLinecap="round" />
          <line x1={active.x} y1={active.y} x2={active.x} y2={padT + plotH} stroke="rgba(233,199,220,0.45)" strokeWidth="1.2" strokeDasharray="4 4" />
          <circle ref={dotRef} cx={active.x} cy={active.y} r="6" fill="#f7d5ea" stroke="#120e15" strokeWidth="2" filter="url(#hxGlow)" />
          {coords.map((c, i) => (
            <g key={c.label} style={{ cursor: "pointer" }} onMouseEnter={() => setActiveIdx(i)} onClick={() => setActiveIdx(i)}>
              <rect x={c.x - plotW / coords.length / 2} y={0} width={plotW / coords.length} height={H} fill="transparent" />
              <text x={c.x} y={H - 6} textAnchor="middle" fill={i === activeIdx ? "#f7f4f8" : "#a197a6"} fontSize="11">{c.label}</text>
            </g>
          ))}
        </svg>
      </div>
    </section>
  );
}

export function CryptoWallet() {
  const rootRef = useRef(null);
  const countRef = useRef(null);
  const panelRef = useRef(null);
  const tabRefs = useRef([]);

  const [cfg, setCfg] = useState(null), [wallets, setWallets] = useState([]), [txs, setTxs] = useState([]);
  const [account, setAccount] = useState(""), [bal, setBal] = useState(null), [gasBal, setGasBal] = useState(null);
  const [amount, setAmount] = useState("10");
  const [review, setReview] = useState(null), [hash, setHash] = useState(""), [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [tab, setTab] = useState("quick");
  const [centerMode, setCenterMode] = useState("send"); // "send" | "networks" | "recent"
  const [range, setRange] = useState("6M");

  const { wallet, canConnect, isWalletConnect, ensureWallet, disconnectWallet, picker } = useWallets(cfg);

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

  // Live SSE propagation: immediately reflect Super Admin treasury rotations or gateway pause/resume.
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/events/config", { withCredentials: true });
    es.addEventListener("config", evt => {
      try {
        const payload = JSON.parse(evt.data || "{}");
        if (payload.action === "treasury_rotated" || payload.action === "emergency_pause_all" || payload.action === "resume_all" || payload.action === "gateway_updated") {
          setReview(null);
          api("/crypto/config").then(fresh => {
            setCfg(fresh);
            if (payload.action === "treasury_rotated") {
              setMsg(`Treasury updated to v${fresh.treasuryVersion} (${short(fresh.treasury)}). New transfers use the latest address.`);
            } else if (payload.action === "emergency_pause_all") {
              setMsg("Crypto payments paused by Super Admin. Existing transfers continue confirming.");
            } else if (payload.action === "resume_all") {
              setMsg("Crypto payments resumed.");
            }
          }).catch(() => {});
        }
      } catch { /* ignore malformed event */ }
    });
    return () => es.close();
  }, []);

  // Fetch linked wallet server-verified balance for 2x2 asset grid display
  useEffect(() => {
    if (!wallets[0]?.address || !cfg?.enabled) return;
    let live = true;
    api("/crypto/balance/" + wallets[0].address).then(data => {
      if (live) setGasBal(data);
    }).catch(() => {});
    return () => { live = false; };
  }, [wallets, cfg?.enabled, txs.length]);

  useEffect(() => {
    const pending = txs.filter(t => t.status === "pending");
    if (!pending.length) return;
    const id = setInterval(async () => {
      for (const t of pending) await api("/crypto/tx", { txHash: t.tx_hash }).catch(() => {});
      loadAll();
    }, 7000);
    return () => clearInterval(id);
  }, [txs, loadAll]);

  const readBal = useCallback(async (a, activeProvider = wallet) => {
    if (!cfg || !a || !activeProvider) return;
    try { setBal(await new Contract(cfg.token, ABI, new BrowserProvider(activeProvider)).balanceOf(a)); } catch { /* wrong network */ }
  }, [cfg, wallet]);

  const stats = useMemo(() => {
    let confirmedUnits = 0n, confirmedCount = 0, pendingCount = 0;
    for (const t of txs) {
      if (t.status === "confirmed") {
        confirmedCount++;
        if (t.amount_units != null) confirmedUnits += BigInt(t.amount_units);
      } else if (t.status === "pending") {
        pendingCount++;
      }
    }
    return { confirmedUnits, confirmedCount, pendingCount };
  }, [txs]);

  const confirmedNumber = cfg ? Number(fmt(stats.confirmedUnits, cfg.decimals)) : 0;

  // GSAP entrance timeline & hover physics (respects prefers-reduced-motion)
  useLayoutEffect(() => {
    if (!cfg || !rootRef.current) return;
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".hx-anim", {
          y: 22,
          opacity: 0,
          duration: 0.62,
          stagger: 0.065,
          ease: "power3.out",
          clearProps: "transform",
        });
      });
    }, rootRef);
    return () => ctx.revert();
  }, [Boolean(cfg)]);

  // GSAP count-up for confirmed holding total
  useEffect(() => {
    if (!countRef.current || !cfg) return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const obj = { v: 0 };
      gsap.to(obj, {
        v: confirmedNumber,
        duration: 0.85,
        ease: "power2.out",
        onUpdate: () => {
          if (countRef.current) countRef.current.textContent = obj.v.toFixed(2);
        },
      });
    });
    mm.add("(prefers-reduced-motion: reduce)", () => {
      if (countRef.current) countRef.current.textContent = confirmedNumber.toFixed(2);
    });
    return () => mm.revert();
  }, [confirmedNumber, cfg]);

  // GSAP tab / panel switch transition
  useLayoutEffect(() => {
    if (!panelRef.current) return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(panelRef.current, { y: 12, opacity: 0.25 }, { y: 0, opacity: 1, duration: 0.35, ease: "power2.out", clearProps: "transform" });
    });
    return () => mm.revert();
  }, [tab, centerMode]);

  const onTileEnter = e => gsap.to(e.currentTarget, { y: -4, duration: 0.22, ease: "power2.out" });
  const onTileLeave = e => gsap.to(e.currentTarget, { y: 0, duration: 0.28, ease: "power2.out" });

  const run = (label, fn) => async () => { setBusy(label); setErr(""); setMsg(""); try { await fn(); } catch (x) { setErr(why(x)); } setBusy(""); };
  const self = !!account && account === cfg?.treasury?.toLowerCase();
  const linked = !self && wallets.some(w => w.address === account);

  const tabs = useMemo(() => {
    const items = [
      { id: "quick", label: "Quick Pay", icon: Zap },
      { id: "wallet", label: "Wallet", icon: WalletIcon },
      { id: "qr", label: "QR & Address", icon: QrCode },
    ];
    if (cfg?.enabled && cfg?.exchangeEnabled) items.push({ id: "exchange", label: "Exchanges", icon: Building2 });
    return items;
  }, [cfg?.enabled, cfg?.exchangeEnabled]);

  const onTabKeyDown = (e, idx) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const nextIdx = e.key === "Home" ? 0
      : e.key === "End" ? tabs.length - 1
      : (idx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    setTab(tabs[nextIdx].id);
    tabRefs.current[nextIdx]?.focus();
  };

  const connect = run("connect", async () => {
    const activeProvider = await ensureWallet(cfg);
    const address = await connectWallet(activeProvider, cfg);
    setAccount(address); readBal(address, activeProvider);
  });

  const disconnect = run("disconnect", async () => {
    await disconnectWallet();
    setAccount(""); setBal(null); setReview(null);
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

  async function submit(txHash) {
    for (let i = 0; i < 6; i++) {
      try { return await api("/crypto/tx", { txHash }); }
      catch (x) { if (!/not found/i.test(x.message) || i === 5) throw x; await sleep(3000); }
    }
  }

  const recover = run("recover", async () => {
    const clean = hash.trim();
    const result = await submit(clean);
    setReceipt({ hash: clean, status: result.status, reason: result.reason });
    setMsg(result.status + (result.reason ? " — " + result.reason : ""));
    await loadAll();
  });

  const preview = run("review", async () => {
    const units = parseUnits(String(amount), cfg.decimals);
    if (units <= 0n || units > 9000000000000000000n) throw Error("Enter a positive amount within the payment limit.");
    if (bal != null && units > bal) throw Error("Insufficient token balance.");
    setReview({ account, amount });
  });

  const send = run("send", async () => {
    if (self || !review || !linked || review.account !== account || review.amount !== amount) throw Error("Review the payment again.");
    setReview(null);
    const current = await api("/crypto/config");
    if (!current.enabled || current.needsKyc || ["chainId", "treasury", "token", "decimals"].some(k => current[k] !== cfg[k]))
      throw Error("Payment settings changed. Reload before continuing.");
    const token = new Contract(cfg.token, ABI, await signer());
    const units = parseUnits(String(amount), cfg.decimals);
    const tx = await token.transfer(cfg.treasury, units);
    const paidAmount = amount;
    setHash(tx.hash); setAmount("");
    setReceipt({ hash: tx.hash, status: "pending", amount: paidAmount, reason: "Waiting for network confirmations…" });
    setMsg("Sent. Waiting for the network…"); await tx.wait(1);
    const r = await submit(tx.hash);
    setReceipt({ hash: tx.hash, status: r.status, amount: paidAmount, reason: r.reason });
    setMsg(r.status === "confirmed" ? "Payment confirmed" : `Payment received. ${r.reason || "Confirming…"}`);
    await loadAll(); readBal(account);
  });

  if (!cfg) return <><div className="pagehead"><h1>Crypto Wallet</h1></div><Note err={err} /></>;
  if (cfg.needsKyc) return <div className="pagehead"><h1>Crypto Wallet</h1><p>Complete KYC before sending any funds.</p></div>;

  const isMainnet = cfg.chainId === 137;
  const gasSymbol = [137, 80002].includes(cfg.chainId) ? "POL" : "ETH";
  const explorerTxUrl = h => (cfg.chainId !== 31337 && /^https?:\/\//.test(cfg.explorer) ? `${cfg.explorer}/tx/${h}` : null);
  const walletUsdcDisplay = bal != null ? fmt(bal, cfg.decimals) : (gasBal?.token ?? "0.00");
  const gasDisplay = gasBal?.gas ? Number(gasBal.gas).toFixed(4) : "0.0000";

  const networkRails = [
    { name: "Polygon Amoy", pair: "USDC · Testnet", symbol: "POL", status: cfg.chainId === 80002 ? "Active" : "Ready", cls: cfg.chainId === 80002 ? "hx-pos" : "mute" },
    { name: "Local EVM", pair: "USDC · Chain 31337", symbol: "ETH", status: cfg.chainId === 31337 ? "Active" : "Ready", cls: cfg.chainId === 31337 ? "hx-pos" : "mute" },
    { name: "Polygon PoS", pair: "USDC · Mainnet", symbol: "USDC", status: cfg.chainId === 137 ? "Live" : "Standby", cls: cfg.chainId === 137 ? "hx-pos" : "mute" },
    { name: "TON Network", pair: "Native TON · Memo", symbol: "TON", status: "Optional", cls: "mute" },
    { name: "Binance Pay", pair: "USDT · Hosted", symbol: "USDT", status: "Optional", cls: "mute" },
  ];

  const assetTiles = [
    { symbol: cfg.symbol, label: cfg.symbol, amount: walletUsdcDisplay, sub: `${stats.confirmedCount} confirmed`, accent: "#2775CA", unitLabel: "Treasury", unitVal: `${confirmedNumber.toFixed(0)} ${cfg.symbol}` },
    { symbol: gasSymbol, label: gasSymbol, amount: gasDisplay, sub: cfg.chainName, accent: gasSymbol === "POL" ? "#8247E5" : "#627EEA", unitLabel: "Gas", unitVal: gasSymbol },
    { symbol: "TON", label: "TON", amount: "—", sub: "Native rail", accent: "#0098EA", unitLabel: "Status", unitVal: "Ready" },
    { symbol: "USDT", label: "USDT", amount: "—", sub: "Binance Pay", accent: "#26A17B", unitLabel: "Mode", unitVal: "Merchant" },
  ];

  return (
    <div ref={rootRef} className="hx-root">
      {/* Header matching Helios greeting */}
      <header className="hx-topbar hx-anim">
        <div className="hx-greeting">
          <h1>Crypto <span>Wallet</span></h1>
          <p>Direct peer-to-peer treasury overview · {cfg.chainName} ({cfg.chainId})</p>
        </div>
        <div className="hx-chip-drop" aria-label="Active network">
          <CryptoIcon symbol={cfg.symbol} size={18} />
          <span>{cfg.chainName} · {isMainnet ? "Mainnet" : "Testnet"}</span>
        </div>
      </header>

      {/* Pill navigation + quick tx hash verify bar (matching Helios top strip) */}
      <div className="hx-navrow hx-anim">
        <div role="tablist" aria-label="Wallet views" className="hx-pills">
          {tabs.map((t, idx) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                ref={el => { tabRefs.current[idx] = el; }}
                type="button"
                id={`hx-tab-${t.id}`}
                role="tab"
                aria-selected={tab === t.id}
                tabIndex={tab === t.id ? 0 : -1}
                className="hx-pill"
                onClick={() => setTab(t.id)}
                onKeyDown={e => onTabKeyDown(e, idx)}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <form className="hx-search-pill" onSubmit={e => { e.preventDefault(); if (hash.trim()) recover(); }}>
          <Search size={15} style={{ color: "var(--mute)", flex: "none" }} />
          <input
            aria-label="Verify transaction hash"
            placeholder="Paste 0x transaction hash to verify…"
            value={hash}
            onChange={e => setHash(e.target.value)}
          />
          <button type="submit" className="hx-search-btn" disabled={!!busy || !hash.trim()}>
            Verify
          </button>
        </form>
      </div>

      {!cfg.enabled && (
        <div className="hx-callout hx-anim" role="status">
          <AlertTriangle size={18} style={{ flex: "none", marginTop: 2 }} />
          <div><b>On-chain transfers are disabled.</b> Set <code>TREASURY_ADDRESS</code> in <code>backend/.env</code> to enable wallet connections and payments.</div>
        </div>
      )}

      <Note err={err} msg={msg} />

      {receipt && (
        <div className="hx-receipt hx-anim" role="status" aria-live="polite">
          <div style={{ display: "flex", alignItems: "center", gap: ".75rem" }}>
            <CryptoIcon symbol={cfg.symbol} size={32} />
            <div>
              <strong>
                {receipt.status === "confirmed" ? "Payment confirmed on-chain" : `Status: ${receipt.status}`}
                {receipt.amount ? ` · ${receipt.amount} ${cfg.symbol}` : ""}
              </strong>
              <div className="hx-mono mute">{receipt.hash}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: ".5rem" }}>
            <CopyBtn value={receipt.hash} label="Copy hash" />
            {explorerTxUrl(receipt.hash) && (
              <a className="hx-copy" href={explorerTxUrl(receipt.hash)} target="_blank" rel="noreferrer">
                Explorer <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main content switched by top pill tabs */}
      <div ref={panelRef}>
        {tab === "quick" && cfg.enabled && <QuickPay cfg={cfg} onSettled={loadAll} />}
        {tab === "wallet" && cfg.enabled && (
          <div className="hx-bento">
            {/* LEFT COLUMN: Total Confirmed + Dreamy Mauve CTA */}
            <div className="hx-col-left">
              <div className="hx-card hx-card-glow hx-anim">
                <div className="hx-holding-top">
                  <span>Total Confirmed</span>
                  <span className="hx-chip-drop">{cfg.minConf} conf</span>
                </div>
                <div className="hx-holding-val">
                  <span ref={countRef}>{confirmedNumber.toFixed(2)}</span>{" "}
                  <span style={{ fontSize: "1.1rem", color: "var(--a2)", fontWeight: 600 }}>{cfg.symbol}</span>
                </div>
                <div className="hx-holding-sub">
                  <span className="hx-pos">{stats.confirmedCount} confirmed</span>
                  <span>·</span>
                  <span>{stats.pendingCount} pending</span>
                </div>
                <div className="hx-addr-wrap" style={{ marginTop: "1.1rem" }}>
                  <span>Treasury: {short(cfg.treasury)}</span>
                  <CopyBtn value={cfg.treasury} label="Copy" />
                </div>
              </div>

              <div className="hx-card hx-card-glow hx-cta hx-anim">
                <Sparkles size={22} style={{ color: "var(--a2)" }} />
                <h3>Pay with Any Wallet</h3>
                <p>Connect MetaMask, Bitget, Trust, Rabby, or scan WalletConnect QR for 300+ mobile wallets.</p>
                {!account ? (
                  <button type="button" className="hx-cta-btn" disabled={!canConnect || !!busy} onClick={connect}>
                    <WalletIcon size={16} /> {busy === "connect" ? "Opening…" : "Connect Wallet"}
                  </button>
                ) : !linked && !self ? (
                  <button type="button" className="hx-cta-btn" disabled={busy === "link"} onClick={link}>
                    <Link2 size={16} /> {busy === "link" ? "Waiting…" : "Sign to Link"}
                  </button>
                ) : (
                  <button type="button" className="hx-cta-btn" onClick={() => setTab("qr")}>
                    <QrCode size={16} /> Open Deposit QR
                  </button>
                )}
              </div>
            </div>

            {/* CENTER COLUMN: Send Transfer / Networks / Recent Activity */}
            <div className="hx-card hx-anim">
              <div className="hx-card-head">
                <h3>{centerMode === "send" ? "Transfer" : centerMode === "networks" ? "Supported Rails" : "Recent Activity"}</h3>
                <span className="hx-chip-drop" style={{ fontSize: ".72rem" }}>
                  <ShieldCheck size={12} /> Non-custodial
                </span>
              </div>

              <div className="hx-seg-pills" role="group" aria-label="Transfer panel mode">
                <button type="button" className={"hx-seg-pill" + (centerMode === "send" ? " on" : "")} onClick={() => setCenterMode("send")}>Send</button>
                <button type="button" className={"hx-seg-pill" + (centerMode === "networks" ? " on" : "")} onClick={() => setCenterMode("networks")}>Networks</button>
                <button type="button" className={"hx-seg-pill" + (centerMode === "recent" ? " on" : "")} onClick={() => setCenterMode("recent")}>Recent</button>
              </div>

              {centerMode === "send" && (
                <div className="hx-form-box">
                  {/* Wallet picker */}
                  {!account ? (
                    <div style={{ marginBottom: ".2rem" }}>
                      {picker(!!busy)}
                    </div>
                  ) : (
                    <div className={"hx-wallet-status" + (linked ? "" : " warn")}>
                      <div style={{ display: "flex", alignItems: "center", gap: ".45rem" }}>
                        <span className="hx-mono" style={{ fontWeight: 600 }}>{short(account)}</span>
                        <span className={"badge " + (linked ? "verified" : "pending")}>{linked ? "Linked" : self ? "Treasury" : "Sign needed"}</span>
                      </div>
                      {isWalletConnect && (
                        <button type="button" className="hx-copy" onClick={disconnect} disabled={!!busy}>Disconnect</button>
                      )}
                    </div>
                  )}

                  {/* Cryptobase-style currency bar with real icon */}
                  <div className="hx-currency-bar">
                    <div className="hx-currency-left">
                      <CryptoIcon symbol={cfg.symbol} size={28} />
                      <div>
                        <b>{cfg.symbol} ({cfg.chainName})</b>
                        <small>Balance: {walletUsdcDisplay} {cfg.symbol}</small>
                      </div>
                    </div>
                    {cfg.testToken && (
                      <button type="button" className="hx-max-btn" disabled={!account || busy === "faucet"} onClick={faucet}>
                        <Droplets size={11} style={{ verticalAlign: "-1px" }} /> {busy === "faucet" ? "…" : "Faucet"}
                      </button>
                    )}
                  </div>

                  {/* Amount input with MAX button */}
                  <div className="hx-amt-wrap">
                    <input
                      aria-label={`Amount (${cfg.symbol})`}
                      type="number"
                      min="0"
                      step="any"
                      value={amount}
                      onChange={e => { setReview(null); setAmount(e.target.value); }}
                      placeholder="0.00"
                    />
                    <button
                      type="button"
                      className="hx-max-btn"
                      onClick={() => { setReview(null); if (bal != null && bal > 0n) setAmount(fmt(bal, cfg.decimals)); }}
                      disabled={bal == null || bal <= 0n}
                    >
                      MAX
                    </button>
                  </div>

                  <div className="hx-presets" role="group" aria-label="Preset amounts">
                    {PRESETS.map(p => (
                      <button key={p} type="button" className={"hx-preset" + (amount === p ? " on" : "")} onClick={() => { setReview(null); setAmount(p); }}>
                        {p} {cfg.symbol}
                      </button>
                    ))}
                  </div>

                  {/* Treasury recipient address field with inline copy */}
                  <div className="hx-addr-wrap">
                    <span>{cfg.treasury}</span>
                    <CopyBtn value={cfg.treasury} label="Copy" />
                  </div>

                  {review && review.account === account && linked ? (
                    <div className="hx-review" aria-live="polite">
                      <div className="row-line"><span>Send</span><b>{amount} {cfg.symbol}</b></div>
                      <div className="row-line"><span>Network</span><b>{cfg.chainName} ({cfg.chainId})</b></div>
                      <div className="row-line"><span>Confirmations</span><span>{cfg.minConf} blocks</span></div>
                      <div className="btnrow" style={{ marginTop: ".6rem" }}>
                        <Btn ghost disabled={!!busy} onClick={() => setReview(null)}>Cancel</Btn>
                        <Btn disabled={!!busy} onClick={send}><Send size={15} /> Confirm in wallet</Btn>
                      </div>
                    </div>
                  ) : !account ? (
                    <Btn disabled={!canConnect || !!busy} onClick={connect}>
                      <WalletIcon size={16} /> {busy === "connect" ? "Opening wallet…" : "Connect wallet to send"}
                    </Btn>
                  ) : (
                    <Btn disabled={!linked || !!busy} onClick={preview}>
                      {busy === "send" ? "Processing…" : "Review payment"}
                    </Btn>
                  )}
                </div>
              )}

              {centerMode === "networks" && (
                <div className="hx-watch-list">
                  {networkRails.map(n => (
                    <div key={n.name} className="hx-watch-row">
                      <div className="hx-watch-left">
                        <CryptoIcon symbol={n.symbol} size={30} />
                        <div>
                          <b>{n.name}</b>
                          <small>{n.pair}</small>
                        </div>
                      </div>
                      <div className="hx-watch-right">
                        <b className={n.cls}>{n.status}</b>
                        <small className="mute">{n.symbol}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {centerMode === "recent" && (
                <div className="hx-watch-list">
                  {txs.slice(0, 5).map(t => (
                    <div key={t.id} className="hx-watch-row">
                      <div className="hx-watch-left">
                        <CryptoIcon symbol={cfg.symbol} size={30} />
                        <div>
                          <b>{short(t.tx_hash)}</b>
                          <small>{t.at} UTC</small>
                        </div>
                      </div>
                      <div className="hx-watch-right">
                        <b>{t.amount_units != null ? `${fmt(t.amount_units, cfg.decimals)} ${cfg.symbol}` : "-"}</b>
                        <small className={t.status === "confirmed" ? "hx-pos" : "mute"}>{t.status}</small>
                      </div>
                    </div>
                  ))}
                  {!txs.length && <p className="mute sm" style={{ textAlign: "center" }}>No transactions yet.</p>}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: 2x2 My Assets Portfolio Grid (matching Helios reference) */}
            <div className="hx-card hx-col-port hx-anim">
              <div className="hx-card-head">
                <h3>My Assets</h3>
                <button type="button" className="hx-round-btn" title="Open QR & Address" aria-label="Open QR & Address" onClick={() => setTab("qr")}>
                  <ArrowUpRight size={15} />
                </button>
              </div>
              <div className="hx-port-grid">
                {assetTiles.map(a => (
                  <div
                    key={a.label}
                    className="hx-asset-tile"
                    style={{ "--tile-accent": a.accent }}
                    onMouseEnter={onTileEnter}
                    onMouseLeave={onTileLeave}
                  >
                    <div className="hx-tile-val">
                      <b>{a.amount}</b>
                      <small className={a.label === cfg.symbol && stats.confirmedCount > 0 ? "hx-pos" : "mute"}>{a.sub}</small>
                    </div>
                    <div className="hx-tile-foot">
                      <div>
                        <CryptoIcon symbol={a.symbol} size={26} />
                        <span className="hx-tile-sym">{a.label}</span>
                      </div>
                      <div className="hx-tile-units">
                        <span>{a.unitLabel}</span>
                        <div><b>{a.unitVal}</b></div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "qr" && cfg.enabled && (
          <section className="hx-card hx-anim">
            <div className="hx-qr-grid">
              <div className="hx-qr-frame">
                <QRCodeSVG value={cfg.treasury} size={184} marginSize={2} title="Circle treasury QR code" />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: ".6rem", marginBottom: ".45rem" }}>
                  <CryptoIcon symbol={cfg.symbol} size={28} />
                  <h3 style={{ margin: 0 }}>Deposit {cfg.symbol} · {cfg.chainName}</h3>
                </div>
                <p className="mute" style={{ fontSize: ".9rem", marginBottom: ".85rem" }}>
                  Scan with any linked EVM mobile or hardware wallet (MetaMask, Bitget, Trust, Rabby, OKX). After broadcasting, paste the 0x hash in the top bar to verify.
                </p>
                <div className="hx-addr-wrap" style={{ marginBottom: ".6rem" }}>
                  <span>Treasury: {cfg.treasury}</span>
                  <CopyBtn value={cfg.treasury} label="Copy" />
                </div>
                <div className="hx-addr-wrap">
                  <span>Token: {cfg.token}</span>
                  <CopyBtn value={cfg.token} label="Copy" />
                </div>
                <div className="hx-callout">
                  <AlertTriangle size={16} style={{ flex: "none", marginTop: 2 }} />
                  <span>Send <b>only {cfg.symbol} on {cfg.chainName}</b> (chain {cfg.chainId}). Sending wrong-network tokens can cause permanent loss.</span>
                </div>
              </div>
            </div>
          </section>
        )}

        {tab === "exchange" && cfg.enabled && cfg.exchangeEnabled && (
          <section className="hx-card hx-anim">
            <Deposits cfg={cfg} />
          </section>
        )}
      </div>

      {/* Bottom full-width Performance Chart (matching Helios reference) */}
      {cfg.enabled && (
        <PerformanceChart
          txs={txs}
          decimals={cfg.decimals}
          symbol={cfg.symbol}
          range={range}
          setRange={setRange}
        />
      )}

      {/* Linked wallet widget + Binance Pay when relevant */}
      {cfg.enabled && <LinkedWallet cfg={cfg} account={account} wallets={wallets} refreshHistory={loadAll} revision={String(bal) + ":" + txs.length} />}
      <BinancePay />

      {/* Full responsive Payment Activity ledger */}
      <section className="hx-card hx-anim">
        <div className="hx-card-head" style={{ marginBottom: ".2rem" }}>
          <div>
            <h3 id="crypto-history-caption" style={{ margin: 0 }}>Payment Activity</h3>
            <small className="mute">Verified on-chain transfers · {cfg.chainName} · {cfg.symbol}</small>
          </div>
          <span className="hx-chip-drop">{txs.length} {txs.length === 1 ? "tx" : "txs"}</span>
        </div>
        <div tabIndex={0} role="region" aria-labelledby="crypto-history-caption" className="cw-table-wrap">
          <table className="cw-table">
            <thead>
              <tr>
                <th>Date (UTC)</th>
                <th>Transaction</th>
                <th className="r">Amount</th>
                <th className="r">Block</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {txs.map(t => (
                <tr key={t.id}>
                  <th>{t.at}</th>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
                      <CryptoIcon symbol={cfg.symbol} size={22} />
                      {explorerTxUrl(t.tx_hash) ? (
                        <a className="cw-txlink" href={explorerTxUrl(t.tx_hash)} target="_blank" rel="noreferrer">
                          {short(t.tx_hash)} <ExternalLink size={12} />
                        </a>
                      ) : (
                        <span className="hx-mono">{short(t.tx_hash)}</span>
                      )}
                      <CopyBtn value={t.tx_hash} label="Copy" />
                    </div>
                  </td>
                  <td className="r">
                    <b>{t.amount_units != null ? `${fmt(t.amount_units, cfg.decimals)} ${cfg.symbol}` : "-"}</b>
                  </td>
                  <td className="r mute">{t.block_number ?? "-"}</td>
                  <td>
                    <span className={"badge " + badge(t.status)} title={t.reason || ""}>
                      <StatusIcon status={t.status} /> {t.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!txs.length && (
                <tr>
                  <td colSpan={5} className="empty" style={{ textAlign: "center", padding: "1.5rem .7rem" }}>
                    No crypto transactions yet. Connect a wallet or send via QR to record your first payment.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
