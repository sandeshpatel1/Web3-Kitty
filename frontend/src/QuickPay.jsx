import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check, Copy, ExternalLink, Smartphone, Sparkles,
  Clock, CheckCircle2, XCircle, Zap, RefreshCw,
} from "lucide-react";
import { api } from "./api";
import { CryptoIcon } from "./CryptoIcons";
import { Note } from "./ui.jsx";

const PRESETS = ["5", "10", "25", "50"];
const short = a => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "-");

function CopyChip({ value, label = "Copy" }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="hx-copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setOk(true);
          setTimeout(() => setOk(false), 1400);
        } catch {}
      }}
    >
      {ok ? <Check size={12} /> : <Copy size={12} />}
      <span>{ok ? "Copied" : label}</span>
    </button>
  );
}

export function QuickPay({ cfg, onSettled }) {
  const [amount, setAmount] = useState("10");
  const [active, setActive] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const loadHistory = useCallback(() => {
    api("/crypto/requests").then(rows => {
      setHistory(rows);
      setActive(prev => {
        if (prev) {
          const match = rows.find(r => r.id === prev.id);
          return match || prev;
        }
        return rows.find(r => r.status === "awaiting" || r.status === "pending") || null;
      });
    }).catch(() => {});
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  // Auto-poll every 3 seconds while waiting for an incoming transfer from ANY wallet.
  useEffect(() => {
    if (!active || !["awaiting", "pending"].includes(active.status)) return;
    let live = true;
    const timer = setInterval(async () => {
      try {
        const fresh = await api(`/crypto/requests/${active.id}`);
        if (!live) return;
        setActive(fresh);
        if (fresh.status === "confirmed") {
          setMsg(`Payment auto-detected & confirmed! ${fresh.amount} ${fresh.tokenSymbol}`);
          loadHistory();
          onSettled?.();
        }
      } catch {}
    }, 3000);
    return () => { live = false; clearInterval(timer); };
  }, [active?.id, active?.status, loadHistory, onSettled]);

  async function create(e) {
    e?.preventDefault();
    setBusy(true); setErr(""); setMsg("");
    try {
      const req = await api("/crypto/requests", { amount });
      setActive(req);
      loadHistory();
      setMsg("Payment request ready! Scan the QR or open any wallet app—no linking needed.");
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }

  async function testExternalSend() {
    if (!active) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const fresh = await api(`/crypto/requests/${active.id}/test-send`, {});
      setActive(fresh);
      loadHistory();
      if (fresh.status === "confirmed") {
        setMsg(`Real unlinked external wallet payment confirmed (${fresh.amount} ${fresh.tokenSymbol})!`);
        onSettled?.();
      }
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelReq() {
    if (!active) return;
    setBusy(true); setErr("");
    try {
      await api(`/crypto/requests/${active.id}/cancel`, {});
      setActive(null);
      loadHistory();
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }

  const explorerTx = r => (r?.txHash && r.chainId !== 31337 && /^https?:\/\//.test(cfg?.explorer || "") ? `${cfg.explorer}/tx/${r.txHash}` : null);

  return (
    <div className={"hx-bento hx-bento-2" + (active ? " is-active" : "")}>
      {/* LEFT: Create or Active EIP-681 Request */}
      <section className="hx-card hx-card-glow">
        <div className="hx-card-head">
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
            <CryptoIcon symbol={cfg.symbol} size={28} />
            <div>
              <h3 style={{ margin: 0 }}>Quick Pay · Any Wallet</h3>
              <small className="mute">No MetaMask extension or signing required</small>
            </div>
          </div>
          <span className="hx-chip-drop"><Zap size={12} /> Auto-detect</span>
        </div>

        <Note err={err} msg={msg} />

        {!active ? (
          <form onSubmit={create} className="hx-form-box">
            <p className="mute" style={{ fontSize: ".88rem", margin: 0 }}>
              Generate a universal EIP-681 payment request with a unique micro-amount fingerprint. Pay from <b>Trust Wallet, MetaMask Mobile, Coinbase, Rainbow, Bitget, OKX, Binance, Ledger, or any friend's wallet</b> on any device—no wallet linking needed.
            </p>
            <div className="hx-amt-wrap">
              <input
                aria-label={`Quick Pay amount (${cfg.symbol})`}
                type="number"
                min="0.01"
                step="any"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder="10.00"
              />
              <span className="hx-chip-drop" style={{ border: 0 }}>{cfg.symbol}</span>
            </div>
            <div className="hx-presets">
              {PRESETS.map(p => (
                <button key={p} type="button" className={"hx-preset" + (amount === p ? " on" : "")} onClick={() => setAmount(p)}>
                  {p} {cfg.symbol}
                </button>
              ))}
            </div>
            <div className="hx-addr-wrap">
              <span>To: {cfg.treasury}</span>
              <CopyChip value={cfg.treasury} />
            </div>
            <button type="submit" className="hx-cta-btn" style={{ width: "100%", padding: ".8rem" }} disabled={busy || !amount || !cfg.enabled}>
              <Sparkles size={16} /> {busy ? "Creating request…" : `Initialize ${amount || "0"} ${cfg.symbol} Payment`}
            </button>
          </form>
        ) : (
          <div className="hx-form-box">
            <div className="hx-qr-grid" style={{ alignItems: "start" }}>
              <div className="hx-qr-frame">
                <QRCodeSVG value={active.links.eip681} size={172} marginSize={2} title="EIP-681 cross-platform payment QR" />
              </div>
              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: ".55rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: ".5rem", flexWrap: "wrap" }}>
                  <span className={"badge " + (active.status === "confirmed" ? "verified" : active.status === "expired" ? "rejected" : "pending")}>
                    {active.status === "confirmed" ? <CheckCircle2 size={13} /> : active.status === "expired" ? <XCircle size={13} /> : <Clock size={13} />}
                    {active.status === "awaiting" ? "Listening on-chain…" : active.status === "pending" ? `Confirming ${active.confirmations}/${active.minConfirmations}` : active.status}
                  </span>
                  <span className="mute" style={{ fontSize: ".76rem" }}>Chain {active.chainId}</span>
                </div>

                <div>
                  <small className="mute" style={{ display: "block", fontSize: ".74rem" }}>EXACT AMOUNT TO SEND (AUTO-MATCH FINGERPRINT)</small>
                  <div style={{ display: "flex", alignItems: "center", gap: ".5rem", flexWrap: "wrap" }}>
                    <b style={{ fontSize: "1.35rem", fontVariantNumeric: "tabular-nums" }}>{active.amount} {active.tokenSymbol}</b>
                    <CopyChip value={active.amount} label="Copy exact" />
                  </div>
                </div>

                <div className="hx-addr-wrap">
                  <span>{active.treasury}</span>
                  <CopyChip value={active.treasury} label="Copy" />
                </div>

                {active.status === "awaiting" && (
                  <div style={{ display: "flex", gap: ".45rem", flexWrap: "wrap", marginTop: ".25rem" }}>
                    <a className="hx-copy" href={active.links.metamask} target="_blank" rel="noreferrer"><Smartphone size={12} /> MetaMask</a>
                    <a className="hx-copy" href={active.links.trustWallet} target="_blank" rel="noreferrer"><Smartphone size={12} /> Trust Wallet</a>
                    <a className="hx-copy" href={active.links.coinbaseWallet} target="_blank" rel="noreferrer"><Smartphone size={12} /> Coinbase</a>
                    <CopyChip value={active.links.eip681} label="Copy URI" />
                  </div>
                )}

                {active.txHash && (
                  <div className="hx-addr-wrap">
                    <span>Tx: {short(active.txHash)} · from {short(active.fromAddress)}</span>
                    <div style={{ display: "flex", gap: ".35rem" }}>
                      <CopyChip value={active.txHash} label="Hash" />
                      {explorerTx(active) && <a className="hx-copy" href={explorerTx(active)} target="_blank" rel="noreferrer"><ExternalLink size={12} /></a>}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {active.testSendAvailable && (
              <button type="button" className="hx-cta-btn" style={{ width: "100%", padding: ".72rem" }} disabled={busy} onClick={testExternalSend}>
                <Zap size={15} /> {busy ? "Broadcasting from external wallet…" : "Simulate Unlinked External Wallet Payment (Local Test)"}
              </button>
            )}

            <div className="btnrow" style={{ marginTop: ".25rem" }}>
              <button type="button" className="hx-copy" style={{ flex: 1, justifyContent: "center", padding: ".6rem" }} onClick={() => { setActive(null); setMsg(""); setErr(""); }}>
                New Payment Request
              </button>
              {active.status === "awaiting" && (
                <button type="button" className="hx-copy" style={{ color: "var(--err)", padding: ".6rem 1rem" }} disabled={busy} onClick={cancelReq}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* RIGHT: Recent Quick Pay Requests + Cross-Platform Guide */}
      <section className="hx-card" style={{ display: "flex", flexDirection: "column", gap: ".9rem" }}>
        <div className="hx-card-head">
          <h3>Recent Requests</h3>
          <button type="button" className="hx-round-btn" onClick={loadHistory} aria-label="Refresh requests"><RefreshCw size={14} /></button>
        </div>
        <div className="hx-watch-list">
          {history.slice(0, 5).map(r => (
            <div key={r.id} className="hx-watch-row sa-click-row" onClick={() => setActive(r)}>
              <div className="hx-watch-left">
                <CryptoIcon symbol={r.tokenSymbol} size={28} />
                <div>
                  <b>{r.amount} {r.tokenSymbol}</b>
                  <small className="hx-mono">{r.txHash ? short(r.txHash) : `Ref ${r.id.slice(0, 8)}…`}</small>
                </div>
              </div>
              <div className="hx-watch-right">
                <b className={r.status === "confirmed" ? "hx-pos" : "mute"}>{r.status}</b>
                <small className="mute">{r.fromAddress ? `from ${short(r.fromAddress)}` : "any wallet"}</small>
              </div>
            </div>
          ))}
          {!history.length && (
            <p className="mute" style={{ fontSize: ".86rem" }}>
              No payment requests yet. Create one on the left to get an instant EIP-681 QR code and mobile wallet deep links.
            </p>
          )}
        </div>

        <div className="hx-callout" style={{ marginTop: "auto" }}>
          <Smartphone size={16} style={{ flex: "none", marginTop: 2 }} />
          <span><b>Works everywhere:</b> Send from Android, iOS, desktop, or any exchange. The backend watches incoming <code>Transfer</code> events every 5s and confirms automatically—no tx hash pasting required.</span>
        </div>
      </section>
    </div>
  );
}
