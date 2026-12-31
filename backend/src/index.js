import "dotenv/config";
import "express-async-errors";
import intents, { startMatching } from "./intents.js";

import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import auth from "./auth.js";
import kitties from "./kitties.js";
import profile from "./profile.js";
import ledger from "./ledger.js";
import admin from "./admin.js";
import binance, { startOrderChecks } from "./binance.js";
import cryptoRoutes from "./crypto.js";
import superRoutes from "./super.js";
import openPayments, { startOpenRequestWatcher } from "./openPayments.js";
import { seedGateways, subscribeConfigEvents, loadRegistryState } from "./gateways.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin: process.env.APP_URL, credentials: true }));
app.use(express.json({ limit: "50kb" }));
app.use(cookieParser());
app.use(rateLimit({ windowMs: 60_000, max: 200 }));
app.get("/health", (_q, s) => s.json({ ok: true }));
app.get("/api/events/config", async (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  res.flushHeaders?.();
  try {
    const st = await loadRegistryState();
    res.write(`event: config\ndata: ${JSON.stringify({ configVersion: st.version, pausedAll: st.pausedAll })}\n\n`);
  } catch { /* ignore initial push error */ }
  const unsubscribe = subscribeConfigEvents(res);
  const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch { clearInterval(ping); } }, 25_000);
  ping.unref?.();
  req.on("close", () => { clearInterval(ping); unsubscribe(); });
});
app.use("/api/auth", auth);
app.use("/api/kitties", kitties);
app.use("/api/profile", profile);
app.use("/api/admin", admin);
app.use("/api/binance", binance);
app.use("/api/crypto/requests", openPayments);
app.use("/api/crypto", cryptoRoutes);
app.use("/api/super", superRoutes);
app.use("/api/payment-intents", intents);
app.use("/api", ledger);
app.use((err, _q, s, _n) => { console.error(err); s.status(500).json({ error: "Server error" }); });
await seedGateways().catch(err => console.warn("Gateway seed skipped:", err.message));
app.listen(process.env.PORT, () => console.log(`API on :${process.env.PORT}`));
startOrderChecks();
startMatching();
startOpenRequestWatcher();
