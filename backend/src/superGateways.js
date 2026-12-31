import { Router } from "express";
import { z } from "zod";
import argon2 from "argon2";
import { ethers } from "ethers";
import { query } from "./db.js";
import { encryptSecret } from "./secrets.js";
import {
  bumpConfigVersion,
  checkGatewayHealth,
  getGatewayByKey,
  invalidateGatewayCache,
  isValidTreasuryForAdapter,
  loadRegistryState,
  recordSecurityEvent,
  sanitizeAdminGateway,
  shouldExecuteRotationImmediately,
  validateEvmGatewayLive,
} from "./gateways.js";

const r = Router();
const fail = (res, code, msg) => res.status(code).json({ error: msg });
const same = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();

async function verifyStepUp(req, res) {
  const password = req.body?.password;
  if (typeof password !== "string" || !password || password.length > 128) {
    fail(res, 400, "Enter your Super Admin password to confirm");
    return false;
  }
  const { rows: [actor] } = await query(
    "SELECT password_hash FROM users WHERE id=$1 AND role='superadmin'",
    [req.user.sub]
  );
  if (!actor || !(await argon2.verify(actor.password_hash, password))) {
    fail(res, 403, "Super Admin password incorrect");
    return false;
  }
  return true;
}

r.get("/gateways", async (_req, res) => {
  const { version, pausedAll, gateways } = await loadRegistryState(true);
  const { rows: counts } = await query(
    `SELECT gateway_key, to_address, chain_id, token_address,
            SUM(CASE WHEN status='confirmed' THEN 1 ELSE 0 END) AS confirmed_count,
            SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending_count,
            ISNULL(SUM(CASE WHEN status='confirmed' THEN amount_units ELSE 0 END), 0) AS confirmed_units
     FROM crypto_transactions
     GROUP BY gateway_key, to_address, chain_id, token_address`
  );
  const out = await Promise.all(
    gateways.map(async row => {
      const health = await checkGatewayHealth(row);
      const matching = counts.filter(
        c => c.gateway_key === row.gateway_key ||
          (row.chain_id != null && Number(c.chain_id) === Number(row.chain_id) && same(c.token_address, row.token_address))
      );
      const confirmedCount = matching.reduce((s, c) => s + Number(c.confirmed_count || 0), 0);
      const pendingCount = matching.reduce((s, c) => s + Number(c.pending_count || 0), 0);
      const confirmedUnits = matching.reduce((s, c) => s + BigInt(c.confirmed_units || 0), 0n).toString();
      return {
        ...sanitizeAdminGateway(row),
        health,
        stats: { confirmedCount, pendingCount, confirmedUnits },
      };
    })
  );
  res.json({ configVersion: version, pausedAll, gateways: out });
});

r.post("/gateways/:key/test", async (req, res) => {
  const gw = await getGatewayByKey(req.params.key);
  if (!gw) return fail(res, 404, "Gateway not found");
  const health = await checkGatewayHealth(gw);
  res.json({ gatewayKey: gw.gateway_key, health });
});

r.post("/gateways", async (req, res) => {
  if (!(await verifyStepUp(req, res))) return;
  const parsed = z.object({
    gatewayKey: z.string().regex(/^[a-z0-9][a-z0-9-]{2,38}$/, "Use lowercase letters, numbers, and hyphens"),
    adapterType: z.enum(["evm_erc20", "ton_native", "binance_pay"]).default("evm_erc20"),
    displayName: z.string().trim().min(2).max(80),
    isTestnet: z.boolean().default(true),
    chainId: z.number().int().positive().optional(),
    rpcUrl: z.string().trim().url().optional(),
    tokenAddress: z.string().trim().optional(),
    tokenSymbol: z.string().trim().min(2).max(16).optional(),
    tokenDecimals: z.number().int().min(0).max(18).optional(),
    treasury: z.string().trim().optional(),
    minConfirmations: z.number().int().min(1).max(500).default(3),
    ratePaise: z.number().int().positive().max(2147483647).nullable().optional(),
    kycRequired: z.boolean().default(false),
    explorerUrl: z.string().trim().max(255).optional(),
    enabled: z.boolean().default(false),
  }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0].message);
  const d = parsed.data;

  if (d.treasury && !isValidTreasuryForAdapter(d.adapterType, d.treasury)) {
    return fail(res, 400, "Invalid treasury address format for this gateway type");
  }

  let symbol = d.tokenSymbol || (d.adapterType === "ton_native" ? "TON" : d.adapterType === "binance_pay" ? "USDT" : "USDC");
  let decimals = d.tokenDecimals ?? (d.adapterType === "ton_native" ? 9 : d.adapterType === "binance_pay" ? 2 : 6);

  if (d.adapterType === "evm_erc20") {
    if (!d.chainId || !d.tokenAddress || !ethers.isAddress(d.tokenAddress)) {
      return fail(res, 400, "EVM gateways require valid chainId and tokenAddress");
    }
    if (d.rpcUrl) {
      try {
        const meta = await validateEvmGatewayLive({ rpcUrl: d.rpcUrl, chainId: d.chainId, tokenAddress: d.tokenAddress });
        symbol = meta.symbol;
        decimals = meta.decimals;
      } catch (e) {
        return fail(res, 400, "Live RPC/ERC-20 check failed: " + (e.shortMessage || e.message));
      }
    }
    if (d.enabled && (!d.rpcUrl || !d.treasury)) {
      return fail(res, 400, "To enable an EVM gateway immediately, provide both RPC URL and treasury address");
    }
  }

  const rpcEnc = d.rpcUrl ? encryptSecret(d.rpcUrl) : null;
  try {
    await query(
      `INSERT INTO payment_gateways(
        gateway_key,adapter_type,display_name,enabled,is_default,is_testnet,
        chain_id,token_address,token_symbol,token_decimals,min_confirmations,
        active_treasury,treasury_version,rate_paise,kyc_required,rpc_url_enc,explorer_url,sort_order
      ) VALUES($1,$2,$3,$4,0,$5,$6,$7,$8,$9,$10,$11,1,$12,$13,$14,$15,20)`,
      [
        d.gatewayKey, d.adapterType, d.displayName, d.enabled ? 1 : 0, d.isTestnet ? 1 : 0,
        d.chainId ?? null, d.tokenAddress ?? null, symbol, decimals, d.minConfirmations,
        d.treasury || null, d.ratePaise ?? null, d.kycRequired ? 1 : 0, rpcEnc, d.explorerUrl || "",
      ]
    );
    if (d.treasury) {
      await query(
        `INSERT INTO treasury_versions(gateway_key,version,address,changed_by,approved_by,reason)
         VALUES($1,1,$2,$3,$3,'Gateway created')`,
        [d.gatewayKey, d.treasury, req.user.sub]
      );
    }
  } catch (e) {
    if (/PRIMARY KEY|duplicate/i.test(e.message)) return fail(res, 409, "Gateway key already exists");
    return fail(res, 500, "Failed to create gateway");
  }

  const state = await bumpConfigVersion({ action: "gateway_created", gatewayKey: d.gatewayKey });
  await recordSecurityEvent(req, "gateway_created", d.gatewayKey, null, {
    adapterType: d.adapterType, displayName: d.displayName, chainId: d.chainId, symbol, decimals, enabled: d.enabled,
  });
  res.status(201).json({ ok: true, gatewayKey: d.gatewayKey, configVersion: state.configVersion });
});

r.patch("/gateways/:key", async (req, res) => {
  if (!(await verifyStepUp(req, res))) return;
  const existing = await getGatewayByKey(req.params.key);
  if (!existing) return fail(res, 404, "Gateway not found");

  const parsed = z.object({
    enabled: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    displayName: z.string().trim().min(2).max(80).optional(),
    minConfirmations: z.number().int().min(1).max(500).optional(),
    ratePaise: z.number().int().positive().max(2147483647).nullable().optional(),
    kycRequired: z.boolean().optional(),
    explorerUrl: z.string().trim().max(255).optional(),
    rpcUrl: z.string().trim().url().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0].message);
  const d = parsed.data;

  const nextEnabled = d.enabled ?? !!existing.enabled;
  if (nextEnabled && existing.adapter_type === "evm_erc20" && !existing.active_treasury) {
    return fail(res, 400, "Set a treasury address before enabling this gateway");
  }

  const rpcEnc = d.rpcUrl ? encryptSecret(d.rpcUrl) : existing.rpc_url_enc;
  const before = sanitizeAdminGateway(existing);

  if (d.isDefault && existing.adapter_type === "evm_erc20") {
    await query("UPDATE payment_gateways SET is_default=0 WHERE adapter_type='evm_erc20'");
  }
  await query(
    `UPDATE payment_gateways
     SET enabled=$1, is_default=$2, display_name=$3, min_confirmations=$4,
         rate_paise=$5, kyc_required=$6, explorer_url=$7, rpc_url_enc=$8, updated_at=SYSUTCDATETIME()
     WHERE gateway_key=$9`,
    [
      nextEnabled ? 1 : 0,
      d.isDefault === undefined ? (existing.is_default ? 1 : 0) : (d.isDefault ? 1 : 0),
      d.displayName ?? existing.display_name,
      d.minConfirmations ?? existing.min_confirmations,
      d.ratePaise === undefined ? existing.rate_paise : d.ratePaise,
      d.kycRequired === undefined ? (existing.kyc_required ? 1 : 0) : (d.kycRequired ? 1 : 0),
      d.explorerUrl ?? existing.explorer_url,
      rpcEnc,
      existing.gateway_key,
    ]
  );

  invalidateGatewayCache();
  const updated = await getGatewayByKey(existing.gateway_key);
  const state = await bumpConfigVersion({ action: "gateway_updated", gatewayKey: existing.gateway_key });
  await recordSecurityEvent(req, "gateway_updated", existing.gateway_key, before, sanitizeAdminGateway(updated));
  res.json({ ok: true, configVersion: state.configVersion, gateway: sanitizeAdminGateway(updated) });
});

r.post("/pause-all", async (req, res) => {
  if (!(await verifyStepUp(req, res))) return;
  const paused = !!req.body?.paused;
  const { rows: [prev] } = await query("SELECT paused_all FROM platform_state WHERE id=1");
  await query("UPDATE platform_state SET paused_all=$1 WHERE id=1", [paused ? 1 : 0]);
  const state = await bumpConfigVersion({ action: paused ? "emergency_pause_all" : "resume_all" });
  await recordSecurityEvent(req, paused ? "emergency_pause_all" : "resume_all", null, { pausedAll: !!prev?.paused_all }, { pausedAll: paused });
  res.json({ ok: true, pausedAll: paused, configVersion: state.configVersion });
});

r.post("/gateways/:key/treasury/rotate", async (req, res) => {
  if (!(await verifyStepUp(req, res))) return;
  const gw = await getGatewayByKey(req.params.key);
  if (!gw) return fail(res, 404, "Gateway not found");

  const parsed = z.object({
    newAddress: z.string().trim().min(3).max(120),
    reason: z.string().trim().min(5, "Give a brief reason for rotating the treasury").max(240),
  }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0].message);
  const { newAddress, reason } = parsed.data;

  if (!isValidTreasuryForAdapter(gw.adapter_type, newAddress)) {
    return fail(res, 400, "Invalid treasury address format (cannot be zero address)");
  }
  if (same(gw.active_treasury, newAddress)) {
    return fail(res, 400, "New treasury address matches the current active address");
  }
  if (gw.adapter_type === "evm_erc20") {
    const { rows: dup } = await query("SELECT 1 AS x FROM wallets WHERE address=$1", [newAddress.toLowerCase()]);
    if (dup.length) return fail(res, 409, "Treasury address cannot be a member's linked wallet");
  }

  const { rows: [saCount] } = await query("SELECT COUNT(*) AS n FROM users WHERE role='superadmin'");
  const immediate = shouldExecuteRotationImmediately(gw, Number(saCount?.n || 1));
  const cooldownMin = immediate ? 0 : 30;

  if (immediate) {
    const nextVersion = Number(gw.treasury_version || 1) + 1;
    await query(
      `SET XACT_ABORT ON; BEGIN TRAN;
       INSERT INTO gateway_rotation_requests(gateway_key,old_treasury,new_treasury,reason,requested_by,approved_by,status,execute_after,applied_at)
         VALUES($1,$2,$3,$4,$5,$5,'executed',SYSUTCDATETIME(),SYSUTCDATETIME());
       UPDATE treasury_versions SET retired_at=SYSUTCDATETIME() WHERE gateway_key=$1 AND retired_at IS NULL;
       INSERT INTO treasury_versions(gateway_key,version,address,changed_by,approved_by,reason)
         VALUES($1,$6,$3,$5,$5,$4);
       UPDATE payment_gateways SET active_treasury=$3, treasury_version=$6, updated_at=SYSUTCDATETIME() WHERE gateway_key=$1;
       COMMIT;`,
      [gw.gateway_key, gw.active_treasury || null, newAddress, reason, req.user.sub, nextVersion]
    );
    const state = await bumpConfigVersion({
      action: "treasury_rotated",
      gatewayKey: gw.gateway_key,
      treasuryVersion: nextVersion,
      treasury: newAddress,
    });
    await recordSecurityEvent(req, "treasury_rotated", gw.gateway_key, { treasury: gw.active_treasury, version: gw.treasury_version }, { treasury: newAddress, version: nextVersion, reason });
    return res.json({ ok: true, mode: "executed", treasuryVersion: nextVersion, treasury: newAddress, configVersion: state.configVersion });
  }

  // Mainnet: queue pending rotation with mandatory 30-min timelock (or second-superadmin approval).
  const { rows: [rot] } = await query(
    `INSERT INTO gateway_rotation_requests(gateway_key,old_treasury,new_treasury,reason,requested_by,status,execute_after)
     OUTPUT INSERTED.id, CONVERT(varchar(19),INSERTED.execute_after,120) AS execute_after
     VALUES($1,$2,$3,$4,$5,'pending',DATEADD(minute,$6,SYSUTCDATETIME()))`,
    [gw.gateway_key, gw.active_treasury || null, newAddress, reason, req.user.sub, cooldownMin]
  );
  await recordSecurityEvent(req, "treasury_rotation_requested", gw.gateway_key, { treasury: gw.active_treasury }, { requestId: rot.id, newTreasury: newAddress, reason, executeAfter: rot.execute_after });
  res.status(202).json({ ok: true, mode: "pending", requestId: rot.id, executeAfter: rot.execute_after });
});

r.get("/rotations", async (_req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.gateway_key, r.old_treasury, r.new_treasury, r.reason, r.status,
            CONVERT(varchar(19),r.execute_after,120) AS execute_after,
            CONVERT(varchar(19),r.created_at,120) AS created_at,
            CONVERT(varchar(19),r.applied_at,120) AS applied_at,
            u1.email AS requested_by_email, u2.email AS approved_by_email
     FROM gateway_rotation_requests r
     JOIN users u1 ON u1.id=r.requested_by
     LEFT JOIN users u2 ON u2.id=r.approved_by
     ORDER BY r.created_at DESC`
  );
  res.json(rows);
});

r.post("/rotations/:rid/approve", async (req, res) => {
  if (!(await verifyStepUp(req, res))) return;
  const { rows: [rot] } = await query("SELECT * FROM gateway_rotation_requests WHERE id=$1 AND status='pending'", [req.params.rid]);
  if (!rot) return fail(res, 404, "Pending rotation request not found");

  const { rows: [saCount] } = await query("SELECT COUNT(*) AS n FROM users WHERE role='superadmin'");
  const hasSecondAdmin = Number(saCount?.n || 1) >= 2;
  const isSelf = same(rot.requested_by, req.user.sub);
  const cooldownPassed = new Date(rot.execute_after).getTime() <= Date.now();
  if (hasSecondAdmin && isSelf && !cooldownPassed) {
    return fail(res, 403, "Mainnet rotation requires a second Super Admin approval or waiting until the cooldown expires");
  }
  if (!hasSecondAdmin && !cooldownPassed) {
    return fail(res, 409, "Cooldown period has not elapsed yet");
  }

  const gw = await getGatewayByKey(rot.gateway_key);
  const nextVersion = Number(gw?.treasury_version || 1) + 1;
  await query(
    `SET XACT_ABORT ON; BEGIN TRAN;
     UPDATE gateway_rotation_requests SET status='executed', approved_by=$1, applied_at=SYSUTCDATETIME() WHERE id=$2 AND status='pending';
     UPDATE treasury_versions SET retired_at=SYSUTCDATETIME() WHERE gateway_key=$3 AND retired_at IS NULL;
     INSERT INTO treasury_versions(gateway_key,version,address,changed_by,approved_by,reason)
       VALUES($3,$4,$5,$6,$1,$7);
     UPDATE payment_gateways SET active_treasury=$5, treasury_version=$4, updated_at=SYSUTCDATETIME() WHERE gateway_key=$3;
     COMMIT;`,
    [req.user.sub, rot.id, rot.gateway_key, nextVersion, rot.new_treasury, rot.requested_by, rot.reason]
  );

  const state = await bumpConfigVersion({
    action: "treasury_rotated",
    gatewayKey: rot.gateway_key,
    treasuryVersion: nextVersion,
    treasury: rot.new_treasury,
  });
  await recordSecurityEvent(req, "treasury_rotation_approved", rot.gateway_key, { treasury: rot.old_treasury }, { requestId: rot.id, treasury: rot.new_treasury, version: nextVersion });
  res.json({ ok: true, treasuryVersion: nextVersion, treasury: rot.new_treasury, configVersion: state.configVersion });
});

r.post("/rotations/:rid/cancel", async (req, res) => {
  const { rows } = await query(
    `UPDATE gateway_rotation_requests SET status='cancelled', approved_by=$1 OUTPUT INSERTED.gateway_key
     WHERE id=$2 AND status='pending'`,
    [req.user.sub, req.params.rid]
  );
  if (!rows.length) return fail(res, 404, "Pending rotation request not found");
  await recordSecurityEvent(req, "treasury_rotation_cancelled", rows[0].gateway_key, { requestId: req.params.rid }, { status: "cancelled" });
  res.json({ ok: true });
});

r.get("/treasury-history", async (_req, res) => {
  const { rows } = await query(
    `SELECT tv.id, tv.gateway_key, tv.version, tv.address, tv.reason,
            CONVERT(varchar(19),tv.effective_from,120) AS effective_from,
            CONVERT(varchar(19),tv.retired_at,120) AS retired_at,
            u1.email AS changed_by_email, u2.email AS approved_by_email
     FROM treasury_versions tv
     LEFT JOIN users u1 ON u1.id=tv.changed_by
     LEFT JOIN users u2 ON u2.id=tv.approved_by
     ORDER BY tv.effective_from DESC, tv.id DESC`
  );
  res.json(rows);
});

r.get("/transactions", async (req, res) => {
  const status = String(req.query.status || "").trim();
  const gatewayKey = String(req.query.gatewayKey || "").trim();
  const q = String(req.query.q || "").trim().toLowerCase();
  const { rows } = await query(
    `SELECT TOP 300 t.id, t.tx_hash, t.status, t.reason, t.from_address, t.to_address, t.token_address,
            t.chain_id, t.gateway_key, t.treasury_version, t.block_number, t.purpose,
            CONVERT(varchar(20),t.amount_units) AS amount_units,
            CONVERT(varchar(19),t.created_at,120) AS at,
            CONVERT(varchar(19),t.confirmed_at,120) AS confirmed_at,
            u.name, u.email, u.kyc_status,
            g.token_symbol, g.token_decimals, g.display_name, g.explorer_url, g.active_treasury
     FROM crypto_transactions t
     JOIN users u ON u.id=t.user_id
     LEFT JOIN payment_gateways g ON g.gateway_key=t.gateway_key
     ORDER BY t.id DESC`
  );
  const filtered = rows
    .map(t => ({
      ...t,
      tx_hash: String(t.tx_hash || "").trim(),
      from_address: String(t.from_address || "").trim(),
      to_address: String(t.to_address || "").trim(),
      token_symbol: t.token_symbol || "USDC",
      token_decimals: Number(t.token_decimals ?? 6),
      is_historical_treasury: !!(t.active_treasury && !same(t.to_address, t.active_treasury)),
    }))
    .filter(t => (!status || t.status === status))
    .filter(t => (!gatewayKey || t.gateway_key === gatewayKey))
    .filter(t => (!q || `${t.tx_hash} ${t.from_address} ${t.to_address} ${t.name} ${t.email}`.toLowerCase().includes(q)));

  if (req.query.format === "csv") {
    const csvEscape = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["id", "date_utc", "gateway", "chain_id", "tx_hash", "member", "email", "from", "to", "amount_units", "symbol", "block", "status"].join(",");
    const body = filtered.map(t => [t.id, t.at, t.gateway_key || "", t.chain_id, t.tx_hash, t.name, t.email, t.from_address, t.to_address, t.amount_units, t.token_symbol, t.block_number, t.status].map(csvEscape).join(",")).join("\n");
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="crypto-transactions.csv"');
    return res.send(header + "\n" + body);
  }
  res.json(filtered);
});

r.get("/reconciliation", async (_req, res) => {
  const { gateways } = await loadRegistryState(true);
  const { rows: totals } = await query(
    `SELECT gateway_key, chain_id, token_address, to_address,
            COUNT(*) AS tx_count,
            ISNULL(SUM(amount_units), 0) AS db_confirmed_units
     FROM crypto_transactions
     WHERE status='confirmed'
     GROUP BY gateway_key, chain_id, token_address, to_address`
  );
  const report = await Promise.all(
    gateways.filter(g => g.adapter_type === "evm_erc20").map(async gw => {
      const health = await checkGatewayHealth(gw);
      const matching = totals.filter(
        t => t.gateway_key === gw.gateway_key ||
          (Number(t.chain_id) === Number(gw.chain_id) && same(t.token_address, gw.token_address))
      );
      const dbUnits = matching.reduce((s, t) => s + BigInt(t.db_confirmed_units || 0), 0n);
      const txCount = matching.reduce((s, t) => s + Number(t.tx_count || 0), 0);
      const dbFormatted = ethers.formatUnits(dbUnits, Number(gw.token_decimals));
      const chainNum = health.tokenBalance != null ? Number(health.tokenBalance) : null;
      const dbNum = Number(dbFormatted);
      const delta = chainNum == null ? null : Number((chainNum - dbNum).toFixed(6));
      return {
        gatewayKey: gw.gateway_key,
        displayName: gw.display_name,
        symbol: gw.token_symbol,
        treasury: gw.active_treasury,
        treasuryVersion: Number(gw.treasury_version || 1),
        txCount,
        dbConfirmed: dbFormatted,
        onChainBalance: health.tokenBalance,
        delta,
        status: delta == null ? "offline" : Math.abs(delta) < 0.000001 ? "matched" : "variance",
        error: health.error || null,
      };
    })
  );
  res.json(report);
});

r.get("/security-events", async (_req, res) => {
  const { rows } = await query(
    `SELECT TOP 200 e.id, e.action, e.gateway_key, e.before_json, e.after_json, e.ip,
            CONVERT(varchar(19),e.created_at,120) AS at, u.name, u.email
     FROM admin_security_events e
     LEFT JOIN users u ON u.id=e.actor_id
     ORDER BY e.id DESC`
  );
  res.json(rows);
});

export default r;
