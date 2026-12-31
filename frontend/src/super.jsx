import ResetLinkDialog from "./ResetLinkDialog.jsx";
import { BinancePay } from "./BinancePay";
import { Deposits } from "./Deposits";
import { CryptoIcon } from "./CryptoIcons";
import { formatUnits } from "ethers";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import {
  Check, X, RefreshCw, ExternalLink, ShieldAlert, Plus,
  Power, ArrowRightLeft, Copy, Download, Activity, Layers,
  KeyRound, Scale, ScrollText, Users, LayoutDashboard, Wallet,
} from "lucide-react";
import { api } from "./api";
import { Btn, Field, Note } from "./ui.jsx";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "transactions", label: "Transactions", icon: ArrowRightLeft },
  { id: "gateways", label: "Gateways", icon: Layers },
  { id: "treasury", label: "Treasury", icon: KeyRound },
  { id: "users", label: "Users & KYC", icon: Users },
  { id: "reconciliation", label: "Reconciliation", icon: Scale },
  { id: "audit", label: "Security Audit", icon: ScrollText },
];

const short = a => (a ? String(a).slice(0, 6) + "…" + String(a).slice(-4) : "-");
const fmt = (u, d = 6) => {
  try { return formatUnits(String(u ?? "0"), Number(d)); } catch { return "0"; }
};
const badge = s => ({ confirmed: "verified", executed: "verified", matched: "verified", online: "verified", failed: "rejected", rejected: "rejected", cancelled: "rejected", variance: "rejected", offline: "rejected", verified: "verified" }[s] || "pending");

function useLoad(path) {
  const [d, setD] = useState(null), [err, setErr] = useState("");
  const load = useCallback(() => api(path).then(x => { setD(x); setErr(""); }).catch(e => setErr(e.message)), [path]);
  useEffect(() => { setD(null); load(); }, [load]);
  return [d, load, err];
}

function CopyMini({ value }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="hx-copy"
      onClick={async e => {
        e.stopPropagation();
        try { await navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1400); } catch {}
      }}
    >
      {ok ? <Check size={11} /> : <Copy size={11} />}
      <span>{ok ? "Copied" : "Copy"}</span>
    </button>
  );
}

function StepUpModal({ title, description, diff, submitLabel = "Confirm action", children, onSubmit, onClose }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function handle(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      await onSubmit(password);
      onClose();
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="sa-modal-back" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <form className="sa-modal" onClick={e => e.stopPropagation()} onSubmit={handle}>
        <h3>{title}</h3>
        <p className="mute" style={{ fontSize: ".88rem" }}>{description}</p>
        {diff && (
          <div className="sa-diff">
            <div className="old">− {diff.old}</div>
            <div className="new">+ {diff.new}</div>
          </div>
        )}
        {children}
        <Field label="Super Admin password (step-up verification)" type="password" value={password} onChange={e => setPassword(e.target.value)} autoFocus required />
        <Note err={err} />
        <div className="btnrow" style={{ marginTop: ".5rem" }}>
          <Btn ghost type="button" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={busy || !password}>{busy ? "Verifying…" : submitLabel}</Btn>
        </div>
      </form>
    </div>
  );
}

function OverviewTab({ data, onJump }) {
  const totalFormatted = fmt(data.crypto_units, data.decimals);
  return (
    <div className="hx-bento">
      <div className="hx-col-left">
        <div className="hx-card hx-card-glow sa-anim">
          <div className="hx-holding-top">
            <span>Confirmed Volume</span>
            <span className="hx-chip-drop">v{data.treasuryVersion} · {data.configVersion}</span>
          </div>
          <div className="hx-holding-val">
            {totalFormatted} <span style={{ fontSize: "1.1rem", color: "var(--a2)", fontWeight: 600 }}>{data.symbol}</span>
          </div>
          <div className="hx-holding-sub">
            <span className="hx-pos">{data.crypto_confirmed} confirmed</span>
            <span>·</span>
            <span>{data.crypto_pending} pending</span>
          </div>
          <div className="hx-addr-wrap" style={{ marginTop: "1.1rem" }}>
            <span>Treasury: {short(data.treasury)}</span>
            {data.treasury && <CopyMini value={data.treasury} />}
          </div>
        </div>

        <div className="hx-card hx-card-glow hx-cta sa-anim">
          <ShieldAlert size={22} style={{ color: data.pending_rotations > 0 ? "var(--warn)" : "var(--a2)" }} />
          <h3>{data.pending_rotations > 0 ? `${data.pending_rotations} Pending Rotation` : "Treasury & Security"}</h3>
          <p>{data.pausedAll ? "All gateways are currently PAUSED." : `${data.enabledGateways} of ${data.totalGateways} gateways active. ${data.pending_claims} exchange claims awaiting review.`}</p>
          <button type="button" className="hx-cta-btn" onClick={() => onJump("treasury")}>
            <KeyRound size={15} /> Manage Treasury
          </button>
        </div>
      </div>

      <div className="hx-card sa-anim">
        <div className="hx-card-head">
          <h3>Operational Queue</h3>
          <span className={"badge " + (data.pausedAll ? "rejected" : "verified")}>{data.pausedAll ? "PAUSED" : "LIVE"}</span>
        </div>
        <div className="hx-watch-list">
          <div className="hx-watch-row sa-click-row" onClick={() => onJump("transactions")}>
            <div className="hx-watch-left"><CryptoIcon symbol={data.symbol} size={30} /><div><b>Crypto Transactions</b><small>{data.chainName}</small></div></div>
            <div className="hx-watch-right"><b>{data.crypto_confirmed + data.crypto_pending}</b><small className="hx-pos">{data.crypto_pending} pending</small></div>
          </div>
          <div className="hx-watch-row sa-click-row" onClick={() => onJump("treasury")}>
            <div className="hx-watch-left"><CryptoIcon symbol="POL" size={30} /><div><b>Treasury Rotations</b><small>Timelock / step-up gated</small></div></div>
            <div className="hx-watch-right"><b>{data.pending_rotations}</b><small className="mute">pending</small></div>
          </div>
          <div className="hx-watch-row sa-click-row" onClick={() => onJump("users")}>
            <div className="hx-watch-left"><CryptoIcon symbol="ETH" size={30} /><div><b>KYC Reviews</b><small>Member onboarding</small></div></div>
            <div className="hx-watch-right"><b>{data.pending_kyc}</b><small className="mute">waiting</small></div>
          </div>
          <div className="hx-watch-row sa-click-row" onClick={() => onJump("gateways")}>
            <div className="hx-watch-left"><CryptoIcon symbol="USDT" size={30} /><div><b>Gateways Online</b><small>Multi-rail adapter registry</small></div></div>
            <div className="hx-watch-right"><b>{data.enabledGateways}/{data.totalGateways}</b><small className="hx-pos">configured</small></div>
          </div>
        </div>
      </div>

      <div className="hx-card hx-col-port sa-anim">
        <div className="hx-card-head">
          <h3>Platform Metrics</h3>
          <Activity size={16} style={{ color: "var(--a2)" }} />
        </div>
        <div className="hx-port-grid">
          <div className="hx-asset-tile" style={{ "--tile-accent": "#e9c7dc" }}>
            <div className="hx-tile-val"><b>{data.users}</b><small className="mute">Total accounts</small></div>
            <div className="hx-tile-foot"><Users size={20} style={{ color: "var(--a2)" }} /><span className="hx-tile-sym">Members</span></div>
          </div>
          <div className="hx-asset-tile" style={{ "--tile-accent": "#2775CA" }}>
            <div className="hx-tile-val"><b>{data.wallets}</b><small className="hx-pos">EIP-191 verified</small></div>
            <div className="hx-tile-foot"><Wallet size={20} style={{ color: "#60a5fa" }} /><span className="hx-tile-sym">Wallets</span></div>
          </div>
          <div className="hx-asset-tile" style={{ "--tile-accent": "#5dd69c" }}>
            <div className="hx-tile-val"><b>{data.active_circles}</b><small className="mute">of {data.circles} circles</small></div>
            <div className="hx-tile-foot"><Layers size={20} style={{ color: "var(--ok)" }} /><span className="hx-tile-sym">Active Circles</span></div>
          </div>
          <div className="hx-asset-tile" style={{ "--tile-accent": "#f5c156" }}>
            <div className="hx-tile-val"><b>{data.pending_claims}</b><small className="mute">Exchange review</small></div>
            <div className="hx-tile-foot"><Scale size={20} style={{ color: "var(--warn)" }} /><span className="hx-tile-sym">Claims</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TransactionsTab({ cfg }) {
  const [rows, load, err] = useLoad("/super/transactions");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [gw, setGw] = useState("");
  const [selected, setSelected] = useState(null);
  const [msg, setMsg] = useState("");
  const [actErr, setActErr] = useState("");

  const gateways = [...new Set((rows || []).map(r => r.gateway_key).filter(Boolean))];
  const filtered = (rows || []).filter(t => {
    if (status && t.status !== status) return false;
    if (gw && t.gateway_key !== gw) return false;
    if (q && !`${t.tx_hash} ${t.name} ${t.email} ${t.from_address} ${t.to_address}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  const recheck = async t => {
    setActErr(""); setMsg("");
    try {
      const r = await api(`/super/crypto/${t.id}/recheck`, {});
      setMsg(`Rechecked: ${r.status}${r.reason ? " — " + r.reason : ""}`);
      load();
      setSelected(null);
    } catch (e) { setActErr(e.message); }
  };

  const reject = async t => {
    const reason = window.prompt("Reason for rejecting this payment");
    if (!reason) return;
    setActErr(""); setMsg("");
    try {
      await api(`/super/crypto/${t.id}/reject`, { reason });
      setMsg("Payment rejected");
      load();
      setSelected(null);
    } catch (e) { setActErr(e.message); }
  };

  const explorerTx = t => (Number(t.chain_id) !== 31337 && /^https?:\/\//.test(t.explorer_url || cfg?.explorer || "") ? `${(t.explorer_url || cfg.explorer).replace(/\/$/, "")}/tx/${t.tx_hash}` : null);

  return (
    <>
      <div className="hx-card sa-anim">
        <div className="sa-filter-bar">
          <input placeholder="Search hash, address, member or email…" value={q} onChange={e => setQ(e.target.value)} />
          <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter status">
            <option value="">All statuses</option>
            <option value="confirmed">confirmed</option>
            <option value="pending">pending</option>
            <option value="rejected">rejected</option>
            <option value="failed">failed</option>
          </select>
          {gateways.length > 0 && (
            <select value={gw} onChange={e => setGw(e.target.value)} aria-label="Filter gateway">
              <option value="">All gateways</option>
              {gateways.map(g => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
          <button type="button" className="hx-copy" onClick={load}><RefreshCw size={13} /> Refresh</button>
          <a className="hx-copy" href="/api/super/transactions?format=csv" download="crypto-transactions.csv"><Download size={13} /> CSV</a>
        </div>
        <Note err={err || actErr} msg={msg} />
        <div tabIndex={0} role="region" aria-label="Cross-gateway transactions" className="cw-table-wrap">
          <table className="cw-table">
            <thead>
              <tr><th>Date (UTC)</th><th>Member</th><th>Transaction</th><th>Treasury</th><th className="r">Amount</th><th>Status</th></tr>
            </thead>
            <tbody>
              {filtered.map(t => (
                <tr key={t.id} className="sa-click-row" onClick={() => setSelected(t)}>
                  <th>{t.at}</th>
                  <td>{t.name}<br /><small className="mute">{t.email}</small></td>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: ".45rem" }}>
                      <CryptoIcon symbol={t.token_symbol} size={20} />
                      <span className="hx-mono">{short(t.tx_hash)}</span>
                      <CopyMini value={t.tx_hash} />
                    </div>
                    <small className="mute">block {t.block_number ?? "-"} · {t.gateway_key || `chain ${t.chain_id}`}</small>
                  </td>
                  <td>
                    <span className="hx-mono">{short(t.to_address)}</span>
                    {t.is_historical_treasury && <><br /><span className="badge pending" style={{ fontSize: ".68rem" }}>old treasury</span></>}
                  </td>
                  <td className="r"><b>{t.amount_units != null ? `${fmt(t.amount_units, t.token_decimals)} ${t.token_symbol}` : "-"}</b></td>
                  <td><span className={"badge " + badge(t.status)}>{t.status}</span></td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={6} className="empty" style={{ textAlign: "center", padding: "1.4rem" }}>No matching transactions.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {cfg?.enabled && <div style={{ marginTop: "1.1rem" }}><Deposits cfg={cfg} admin refresh={load} /></div>}
      <BinancePay admin />

      {selected && (
        <div className="sa-modal-back" role="dialog" aria-modal="true" aria-label="Transaction forensic details" onClick={() => setSelected(null)}>
          <div className="sa-modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: ".75rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
                <CryptoIcon symbol={selected.token_symbol} size={26} />
                <h3 style={{ margin: 0 }}>Transaction #{selected.id}</h3>
              </div>
              <button type="button" className="hx-round-btn" onClick={() => setSelected(null)} aria-label="Close"><X size={15} /></button>
            </div>
            <div className="row-line"><span>Status</span><span className={"badge " + badge(selected.status)}>{selected.status}</span></div>
            <div className="row-line"><span>Member</span><span>{selected.name} ({selected.kyc_status})</span></div>
            <div className="row-line"><span>Amount</span><b>{fmt(selected.amount_units, selected.token_decimals)} {selected.token_symbol}</b></div>
            <div className="row-line"><span>Gateway / Chain</span><span>{selected.gateway_key || "env"} · {selected.chain_id}</span></div>
            <div className="row-line"><span>Block</span><span>{selected.block_number ?? "-"}</span></div>
            <div className="row-line"><span>From</span><span className="hx-mono">{selected.from_address}</span></div>
            <div className="row-line"><span>To (Snapshot)</span><span className="hx-mono">{selected.to_address}</span></div>
            <div className="row-line"><span>Tx Hash</span><span className="hx-mono">{selected.tx_hash}</span></div>
            {selected.is_historical_treasury && (
              <div className="hx-callout"><span>This payment settled into a previous treasury address (v{selected.treasury_version || 1}). Rechecks always validate against the snapshotted recipient.</span></div>
            )}
            <div className="sa-actions" style={{ marginTop: "1rem" }}>
              {explorerTx(selected) && <a className="btn ghost" style={{ width: "auto" }} href={explorerTx(selected)} target="_blank" rel="noreferrer">Explorer <ExternalLink size={14} /></a>}
              <Btn ghost style={{ width: "auto" }} onClick={() => recheck(selected)}><RefreshCw size={14} /> Recheck</Btn>
              {selected.status !== "confirmed" && <Btn ghost style={{ width: "auto", color: "var(--err)" }} onClick={() => reject(selected)}><X size={14} /> Reject</Btn>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function GatewaysTab({ onConfigChanged }) {
  const [data, load, err] = useLoad("/super/gateways");
  const [msg, setMsg] = useState(""), [actErr, setActErr] = useState("");
  const [modal, setModal] = useState(null); // { type: "add" | "toggle" | "default", gw? }
  const [form, setForm] = useState({ gatewayKey: "", displayName: "", adapterType: "evm_erc20", chainId: "8453", rpcUrl: "", tokenAddress: "", treasury: "", minConfirmations: "12", ratePaise: "8500", isTestnet: false });

  const testRpc = async key => {
    setMsg(""); setActErr("");
    try {
      const r = await api(`/super/gateways/${key}/test`, {});
      setMsg(r.health.healthy ? `${key}: online · block ${r.health.block} (${r.health.latencyMs} ms)` : `${key}: ${r.health.error || r.health.status}`);
      load();
    } catch (e) { setActErr(e.message); }
  };

  return (
    <>
      <div className="hx-card-head sa-anim">
        <div>
          <h3 style={{ margin: 0 }}>Crypto Gateways</h3>
          <small className="mute">Config v{data?.configVersion || "-"} · Add EVM chains, toggle rails, and validate RPC health live.</small>
        </div>
        <button type="button" className="hx-cta-btn" onClick={() => setModal({ type: "add" })}><Plus size={15} /> Add Gateway</button>
      </div>
      <Note err={err || actErr} msg={msg} />
      <div className="sa-gw-grid">
        {(data?.gateways || []).map(g => (
          <div key={g.gatewayKey} className="hx-card sa-gw-card sa-anim">
            <div className="sa-gw-top">
              <div className="sa-gw-id">
                <CryptoIcon symbol={g.tokenSymbol} size={34} />
                <div>
                  <b>{g.displayName}</b>
                  <small>{g.gatewayKey} · {g.adapterType}{g.chainId ? ` · #${g.chainId}` : ""}</small>
                </div>
              </div>
              <span className={"badge " + (g.enabled ? "verified" : "pending")}>{g.enabled ? "enabled" : "paused"}</span>
            </div>

            <div className="row-line" style={{ fontSize: ".83rem" }}><span>Treasury</span><span className="hx-mono">{g.treasury ? short(g.treasury) + ` (v${g.treasuryVersion})` : "Not set"}</span></div>
            <div className="row-line" style={{ fontSize: ".83rem" }}><span>Health</span><span className={g.health?.healthy ? "hx-pos" : "mute"}>{g.health?.healthy ? `Block ${g.health.block} (${g.health.latencyMs}ms)` : g.health?.status || "offline"}</span></div>
            <div className="row-line" style={{ fontSize: ".83rem" }}><span>Balance</span><b>{g.health?.tokenBalance != null ? `${g.health.tokenBalance} ${g.tokenSymbol}` : "-"}</b></div>
            <div className="row-line" style={{ fontSize: ".83rem" }}><span>Confirmed</span><span>{g.stats?.confirmedCount || 0} txs · {fmt(g.stats?.confirmedUnits || "0", g.tokenDecimals)} {g.tokenSymbol}</span></div>

            <div className="sa-actions">
              <button type="button" className="hx-copy" onClick={() => testRpc(g.gatewayKey)}><RefreshCw size={12} /> Test RPC</button>
              <button type="button" className="hx-copy" onClick={() => setModal({ type: "toggle", gw: g })}>
                <Power size={12} /> {g.enabled ? "Pause" : "Enable"}
              </button>
              {g.adapterType === "evm_erc20" && !g.isDefault && (
                <button type="button" className="hx-copy" onClick={() => setModal({ type: "default", gw: g })}>Set Default</button>
              )}
              {g.isDefault && <span className="badge verified" style={{ fontSize: ".7rem" }}>default</span>}
            </div>
          </div>
        ))}
      </div>

      {modal?.type === "toggle" && (
        <StepUpModal
          title={`${modal.gw.enabled ? "Pause" : "Enable"} ${modal.gw.displayName}`}
          description="This updates the live gateway registry and notifies all connected users immediately."
          submitLabel={modal.gw.enabled ? "Pause Gateway" : "Enable Gateway"}
          onClose={() => setModal(null)}
          onSubmit={async password => {
            await api(`/super/gateways/${modal.gw.gatewayKey}`, { enabled: !modal.gw.enabled, password }, "PATCH");
            setMsg(`${modal.gw.displayName} ${modal.gw.enabled ? "paused" : "enabled"}`);
            load(); onConfigChanged?.();
          }}
        />
      )}

      {modal?.type === "default" && (
        <StepUpModal
          title={`Set ${modal.gw.displayName} as default`}
          description="New member wallet sessions and quotes will default to this network and treasury."
          submitLabel="Set Default"
          onClose={() => setModal(null)}
          onSubmit={async password => {
            await api(`/super/gateways/${modal.gw.gatewayKey}`, { isDefault: true, password }, "PATCH");
            setMsg(`${modal.gw.displayName} is now the default EVM gateway`);
            load(); onConfigChanged?.();
          }}
        />
      )}

      {modal?.type === "add" && (
        <StepUpModal
          title="Add New Crypto Gateway"
          description="Add any EVM ERC-20 chain (Base, Arbitrum, BSC, Optimism) with zero code deploy. RPC URL is encrypted with AES-256-GCM."
          submitLabel="Validate & Add"
          onClose={() => setModal(null)}
          onSubmit={async password => {
            await api("/super/gateways", {
              ...form,
              chainId: form.adapterType === "evm_erc20" ? Number(form.chainId) : undefined,
              minConfirmations: Number(form.minConfirmations || 3),
              ratePaise: form.ratePaise ? Number(form.ratePaise) : null,
              rpcUrl: form.rpcUrl || undefined,
              tokenAddress: form.tokenAddress || undefined,
              treasury: form.treasury || undefined,
              password,
            });
            setMsg(`Gateway ${form.gatewayKey} created`);
            load(); onConfigChanged?.();
          }}
        >
          <Field label="Gateway key (slug)" placeholder="base-usdc" value={form.gatewayKey} onChange={e => setForm({ ...form, gatewayKey: e.target.value })} required />
          <Field label="Display name" placeholder="Base USDC" value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} required />
          <div className="row">
            <Field label="Chain ID" type="number" value={form.chainId} onChange={e => setForm({ ...form, chainId: e.target.value })} required />
            <Field label="Min confirmations" type="number" value={form.minConfirmations} onChange={e => setForm({ ...form, minConfirmations: e.target.value })} required />
          </div>
          <Field label="RPC URL (encrypted at rest)" placeholder="https://mainnet.base.org" value={form.rpcUrl} onChange={e => setForm({ ...form, rpcUrl: e.target.value })} />
          <Field label="ERC-20 Token contract" placeholder="0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" value={form.tokenAddress} onChange={e => setForm({ ...form, tokenAddress: e.target.value })} required />
          <Field label="Treasury receiving address (public only)" placeholder="0x..." value={form.treasury} onChange={e => setForm({ ...form, treasury: e.target.value })} />
        </StepUpModal>
      )}
    </>
  );
}

function TreasuryTab({ onConfigChanged }) {
  const [gwData, loadGw, err] = useLoad("/super/gateways");
  const [rotations, loadRot] = useLoad("/super/rotations");
  const [history, loadHist] = useLoad("/super/treasury-history");
  const [rotateGw, setRotateGw] = useState(null);
  const [newAddress, setNewAddress] = useState("");
  const [reason, setReason] = useState("");
  const [approveRot, setApproveRot] = useState(null);
  const [msg, setMsg] = useState(""), [actErr, setActErr] = useState("");

  const reloadAll = () => { loadGw(); loadRot(); loadHist(); onConfigChanged?.(); };
  const pendingRots = (rotations || []).filter(r => r.status === "pending");

  return (
    <>
      <Note err={err || actErr} msg={msg} />
      {pendingRots.length > 0 && (
        <div className="hx-card hx-card-glow sa-anim" style={{ marginBottom: "1rem" }}>
          <h3 style={{ marginBottom: ".75rem" }}>Pending Mainnet Rotations ({pendingRots.length})</h3>
          {pendingRots.map(r => (
            <div key={r.id} className="hx-watch-row">
              <div>
                <b>{r.gateway_key}: <span className="hx-mono">{short(r.old_treasury)} → {short(r.new_treasury)}</span></b>
                <small className="mute" style={{ display: "block" }}>{r.reason} · execute after {r.execute_after} UTC</small>
              </div>
              <div className="sa-actions">
                <button type="button" className="hx-copy" onClick={() => setApproveRot(r)}>Approve</button>
                <button type="button" className="hx-copy" style={{ color: "var(--err)" }} onClick={async () => {
                  await api(`/super/rotations/${r.id}/cancel`, {});
                  setMsg("Rotation cancelled"); reloadAll();
                }}>Cancel</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="sa-gw-grid" style={{ marginBottom: "1.1rem" }}>
        {(gwData?.gateways || []).map(g => (
          <div key={g.gatewayKey} className="hx-card sa-gw-card sa-anim">
            <div className="sa-gw-top">
              <div className="sa-gw-id">
                <CryptoIcon symbol={g.tokenSymbol} size={32} />
                <div><b>{g.displayName}</b><small>Treasury v{g.treasuryVersion} · {g.isTestnet ? "Instant testnet rotate" : "30m timelock / dual approval"}</small></div>
              </div>
              <span className="hx-chip-drop">v{g.treasuryVersion}</span>
            </div>
            <div className="hx-addr-wrap">
              <span>{g.treasury || "Not configured"}</span>
              {g.treasury && <CopyMini value={g.treasury} />}
            </div>
            <div className="row-line" style={{ fontSize: ".83rem" }}><span>On-chain balance</span><b>{g.health?.tokenBalance != null ? `${g.health.tokenBalance} ${g.tokenSymbol}` : "-"}</b></div>
            <button type="button" className="hx-cta-btn" onClick={() => { setRotateGw(g); setNewAddress(""); setReason(""); }}>
              <KeyRound size={14} /> Rotate Treasury Address
            </button>
          </div>
        ))}
      </div>

      <div className="hx-card sa-anim">
        <h3 style={{ marginBottom: ".5rem" }}>Treasury Version History</h3>
        <div tabIndex={0} role="region" aria-label="Treasury history" className="cw-table-wrap">
          <table className="cw-table">
            <thead><tr><th>Gateway</th><th>Version</th><th>Address</th><th>Reason</th><th>Effective (UTC)</th><th>Status</th></tr></thead>
            <tbody>
              {(history || []).map(h => (
                <tr key={h.id}>
                  <td>{h.gateway_key}</td>
                  <td>v{h.version}</td>
                  <td><span className="hx-mono">{h.address}</span> <CopyMini value={h.address} /></td>
                  <td>{h.reason || "-"}</td>
                  <th>{h.effective_from}</th>
                  <td><span className={"badge " + (h.retired_at ? "pending" : "verified")}>{h.retired_at ? "retired" : "active"}</span></td>
                </tr>
              ))}
              {!history?.length && <tr><td colSpan={6} className="empty">No treasury history yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {rotateGw && (
        <StepUpModal
          title={`Rotate ${rotateGw.displayName} Treasury`}
          description={rotateGw.isTestnet ? "Testnet: updates live immediately for all connected users via SSE. Existing pending transfers keep verifying against the old address." : "Mainnet: queues a pending rotation with a 30-minute cooldown (or second Super Admin approval)."}
          diff={{ old: rotateGw.treasury || "(none)", new: newAddress || "(enter new address)" }}
          submitLabel={rotateGw.isTestnet ? "Rotate Now" : "Queue Rotation"}
          onClose={() => setRotateGw(null)}
          onSubmit={async password => {
            const res = await api(`/super/gateways/${rotateGw.gatewayKey}/treasury/rotate`, { newAddress, reason, password });
            setMsg(res.mode === "executed" ? `Treasury rotated to v${res.treasuryVersion} (${short(res.treasury)}) — users notified live!` : `Rotation queued (execute after ${res.executeAfter} UTC)`);
            reloadAll();
          }}
        >
          <Field label="New public treasury address" placeholder="0x..." value={newAddress} onChange={e => setNewAddress(e.target.value)} required />
          <Field label="Reason (recorded in immutable audit log)" placeholder="e.g. Moving to hardware multisig Safe" value={reason} onChange={e => setReason(e.target.value)} required />
        </StepUpModal>
      )}

      {approveRot && (
        <StepUpModal
          title={`Approve ${approveRot.gateway_key} rotation`}
          description="Executing this switches the live receiving treasury for all future checkouts."
          diff={{ old: approveRot.old_treasury || "(none)", new: approveRot.new_treasury }}
          submitLabel="Approve & Execute"
          onClose={() => setApproveRot(null)}
          onSubmit={async password => {
            const res = await api(`/super/rotations/${approveRot.id}/approve`, { password });
            setMsg(`Rotation executed: v${res.treasuryVersion}`);
            reloadAll();
          }}
        />
      )}
    </>
  );
}

function UsersTab({ me }) {
  const [d, load, err] = useLoad("/super/users");
  const [wallets] = useLoad("/super/wallets");
  const [q, setQ] = useState(""), [msg, setMsg] = useState(""), [actErr, setActErr] = useState("");
  const [resetUser, setResetUser] = useState(null);
  const act = async (fn, ok) => { setActErr(""); setMsg(""); try { await fn(); setMsg(ok); load(); } catch (x) { setActErr(x.message); } };
  const rows = (d || []).filter(u => !q || (u.name + u.email + u.phone).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      {resetUser && <ResetLinkDialog user={resetUser} dismiss={() => setResetUser(null)} />}
      <div className="hx-card sa-anim" style={{ marginBottom: "1rem" }}>
        <div className="sa-filter-bar"><input placeholder="Search name, email or mobile…" value={q} onChange={e => setQ(e.target.value)} /></div>
        <Note err={err || actErr} msg={msg} />
        <div className="cw-table-wrap">
          <table className="cw-table">
            <thead><tr><th>Member</th><th>Bank</th><th>KYC</th><th>Wallets</th><th>Role</th><th /></tr></thead>
            <tbody>
              {rows.map(u => (
                <tr key={u.id}>
                  <td>{u.name}<br /><small className="mute">{u.email} · {u.phone}</small><br /><button type="button" className="reset-link-action" onClick={() => setResetUser(u)}>Reset password</button></td>
                  <td>{u.bank_name ? <>{u.bank_name} ••{u.account_last4}</> : "-"}</td>
                  <td><span className={"badge " + badge(u.kyc_status)}>{u.kyc_status}</span></td>
                  <td>{u.wallets}</td>
                  <td>
                    <select value={u.role} disabled={String(u.id).toLowerCase() === String(me.id).toLowerCase()} style={{ padding: ".35rem .5rem", width: "auto" }}
                      onChange={e => window.confirm(`Change ${u.name} to ${e.target.value}?`) && act(() => api(`/super/users/${u.id}/role`, { role: e.target.value }), "Role updated")}>
                      <option value="member">member</option><option value="admin">admin</option><option value="superadmin">superadmin</option>
                    </select>
                  </td>
                  <td className="acts">
                    <button className="mini ok" title="Approve KYC" onClick={() => act(() => api(`/super/users/${u.id}/kyc`, { status: "verified" }), "KYC approved")}><Check size={15} /></button>
                    <button className="mini no" title="Reject KYC" onClick={() => { const note = window.prompt("Reason for rejection"); if (note) act(() => api(`/super/users/${u.id}/kyc`, { status: "rejected", note }), "KYC rejected"); }}><X size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="hx-card sa-anim">
        <h3 style={{ marginBottom: ".5rem" }}>Linked Member Wallets</h3>
        <div className="cw-table-wrap">
          <table className="cw-table">
            <thead><tr><th>Member</th><th>Wallet Address</th><th>Chain</th><th>Linked (UTC)</th></tr></thead>
            <tbody>
              {(wallets || []).map(w => (
                <tr key={w.id}><td>{w.name}<br /><small className="mute">{w.email}</small></td><td className="hx-mono">{w.address}</td><td>{w.chain_id}</td><th>{w.at}</th></tr>
              ))}
              {!wallets?.length && <tr><td colSpan={4} className="empty">No wallets linked yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function ReconciliationTab() {
  const [rows, load, err] = useLoad("/super/reconciliation");
  return (
    <div className="hx-card sa-anim">
      <div className="hx-card-head">
        <div><h3 style={{ margin: 0 }}>On-Chain Reconciliation</h3><small className="mute">Compares DB confirmed totals against live treasury token balances.</small></div>
        <button type="button" className="hx-copy" onClick={load}><RefreshCw size={12} /> Recalculate</button>
      </div>
      <Note err={err} />
      <div className="cw-table-wrap">
        <table className="cw-table">
          <thead><tr><th>Gateway</th><th>Treasury</th><th className="r">Txs</th><th className="r">DB Confirmed</th><th className="r">On-Chain</th><th className="r">Delta</th><th>Status</th></tr></thead>
          <tbody>
            {(rows || []).map(r => (
              <tr key={r.gatewayKey}>
                <td><b>{r.displayName}</b><br /><small className="mute">{r.gatewayKey}</small></td>
                <td><span className="hx-mono">{r.treasury ? `${short(r.treasury)} (v${r.treasuryVersion})` : "-"}</span></td>
                <td className="r">{r.txCount}</td>
                <td className="r">{r.dbConfirmed} {r.symbol}</td>
                <td className="r">{r.onChainBalance != null ? `${r.onChainBalance} ${r.symbol}` : "-"}</td>
                <td className="r">{r.delta != null ? `${r.delta} ${r.symbol}` : "-"}</td>
                <td><span className={"badge " + badge(r.status)}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AuditTab() {
  const [events, , err] = useLoad("/super/security-events");
  return (
    <div className="hx-card sa-anim">
      <h3 style={{ marginBottom: ".5rem" }}>Immutable Security Audit Log</h3>
      <Note err={err} />
      <div className="cw-table-wrap">
        <table className="cw-table">
          <thead><tr><th>When (UTC)</th><th>Actor</th><th>Action</th><th>Gateway</th><th>Details</th><th>IP</th></tr></thead>
          <tbody>
            {(events || []).map(e => (
              <tr key={e.id}>
                <th>{e.at}</th>
                <td>{e.email || e.name || "-"}</td>
                <td><span className="badge verified">{e.action}</span></td>
                <td>{e.gateway_key || "-"}</td>
                <td className="hx-mono" style={{ fontSize: ".74rem", maxWidth: 260 }}>{e.after_json || "-"}</td>
                <td className="mute">{e.ip || "-"}</td>
              </tr>
            ))}
            {!events?.length && <tr><td colSpan={6} className="empty">No security events logged yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SuperAdmin({ ctx }) {
  const rootRef = useRef(null);
  const [tab, setTab] = useState("overview");
  const [cfg, setCfg] = useState(null);
  const [overview, loadOverview] = useLoad("/super/overview");
  const [pauseModal, setPauseModal] = useState(false);

  const reloadCfg = useCallback(() => {
    api("/crypto/config").then(setCfg).catch(() => {});
    loadOverview();
  }, [loadOverview]);

  useEffect(() => { api("/crypto/config").then(setCfg).catch(() => {}); }, []);

  useLayoutEffect(() => {
    if (!rootRef.current) return;
    const ctxGsap = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(".sa-anim", { y: 16, opacity: 0.2 }, { y: 0, opacity: 1, duration: 0.45, stagger: 0.05, ease: "power3.out", clearProps: "transform" });
      });
    }, rootRef);
    return () => ctxGsap.revert();
  }, [tab]);

  return (
    <div ref={rootRef} className="hx-root">
      <header className="hx-topbar">
        <div className="hx-greeting">
          <h1>Super Admin <span>Control Center</span></h1>
          <p>Cross-gateway transactions, treasury rotation, live health, and security audit trail.</p>
        </div>
        {overview && (
          <button
            type="button"
            className={"sa-kill" + (overview.pausedAll ? " paused" : "")}
            onClick={() => setPauseModal(true)}
          >
            <Power size={15} /> {overview.pausedAll ? "Resume All Gateways" : "Pause All Gateways"}
          </button>
        )}
      </header>

      <div className="hx-navrow">
        <div role="tablist" aria-label="Super Admin sections" className="hx-pills">
          {TABS.map(t => {
            const Icon = t.icon;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="hx-pill" onClick={() => setTab(t.id)}>
                <Icon size={14} /><span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === "overview" && overview && <OverviewTab data={overview} onJump={setTab} />}
      {tab === "overview" && !overview && <div className="boot" />}
      {tab === "transactions" && <TransactionsTab cfg={cfg} />}
      {tab === "gateways" && <GatewaysTab onConfigChanged={reloadCfg} />}
      {tab === "treasury" && <TreasuryTab onConfigChanged={reloadCfg} />}
      {tab === "users" && <UsersTab me={ctx.user} />}
      {tab === "reconciliation" && <ReconciliationTab />}
      {tab === "audit" && <AuditTab />}

      {pauseModal && overview && (
        <StepUpModal
          title={overview.pausedAll ? "Resume all crypto gateways?" : "Emergency pause all crypto gateways?"}
          description={overview.pausedAll ? "Members will be able to create new checkouts and submit transfers again immediately." : "Stops all new crypto quotes and wallet submissions immediately. Previously broadcast transactions continue confirming normally."}
          submitLabel={overview.pausedAll ? "Resume Gateways" : "Pause All Now"}
          onClose={() => setPauseModal(false)}
          onSubmit={async password => {
            await api("/super/pause-all", { paused: !overview.pausedAll, password });
            reloadCfg();
          }}
        />
      )}
    </div>
  );
}
