# Circle
Run (needs Node 20+, Docker):
1. Have SQL Server running locally with Windows Authentication, then run database/setup_kittydb.sql once in SSMS. backend/.env is preconfigured (no sa/password)
2. `cd backend && cp -n .env.example .env && npm i && npm run migrate && npm run dev`
3. `cd frontend && npm i && npm run dev` then open http://localhost:3000
Password-reset emails print the link in the backend terminal until you plug in SMTP (src/mailer.js).
Included: register (name, email, mobile, DOB 18+, consent), login, lockout after 5 bad tries, forgot/reset password (hashed one-time tokens, 30 min), httpOnly cookie sessions, audit log, kitty create/list, animated dashboard.
Next: bidding + ledger transactions, KYC provider, payment gateway (UPI AutoPay), Hardhat/Solidity in /contracts.

Upgrade from an earlier build: run database/upgrade_v2.sql once in SSMS, then `npm i` in backend and frontend.
New: member profile, bank details (AES-256-GCM encrypted), KYC steps, sidebar, dynamic navbar, light/dark ripple toggle, settings, change password.

## v3: bidding, ledger, admin, web3
- DB: run database/upgrade_v3.sql in SSMS. Make yourself admin: UPDATE users SET role='admin' WHERE email='you@example.com'
- Contracts: cd contracts && npm i && npx hardhat test   (6 tests). Local chain: npx hardhat node, then in another terminal: npm run deploy
- Put the printed ANCHOR_ADDRESS, CHAIN_RPC_URL and ANCHOR_PRIVATE_KEY in backend/.env to anchor every closed cycle on-chain; Admin Console > chain verifies the database against it.

## Treasury payments and exchange withdrawals

Run `npm ci` in both frontend and backend. Run `npm run migrate` in backend against your SQL Server before restarting the API. The v4 schema adds deposit_claims. Use an existing trusted superadmin account.

Set CHAIN_RPC_URL, CHAIN_ID, CHAIN_NAME, EXPLORER_URL, TOKEN_ADDRESS, TOKEN_SYMBOL, TOKEN_DECIMALS, TREASURY_ADDRESS and MIN_CONFIRMATIONS in backend/.env. Use one matching network and standard ERC-20 per deployment. Verify token decimals and address independently. Never enter a treasury private key. The template uses native Polygon USDC on mainnet. For Sepolia replace all network and token fields and use TEST_TOKEN=1 for MockUSDC. TEST_TOKEN=0 enables exchange withdrawals, so verify that your exchange supports the exact network and token first. Set REQUIRE_KYC_FOR_CRYPTO=1 to require verification.

- Crypto Wallet supports injected EVM providers including EIP-6963 and wallet in-app browsers. Sign to link an account before paying.
- For Binance or another exchange use an on-chain withdrawal, then submit its confirmed hash. This is separate from Binance Pay. The QR encodes only the destination. Maximum accepted amount is 9,000,000,000,000,000,000 base units. Multiple transfers to the treasury in one transaction require separate investigation.
- Super Admin → Crypto shows read-only treasury balances and review requests. Independently verify claimant identity and authenticated exchange withdrawal records before approval. If ownership is uncertain, leave the claim unresolved. Confirmation records a crypto payment only. It does not settle a kitty contribution or initiate a payout.
- Test with `node --test src/deposit.test.js` from backend. Before launch, exercise approval, rejection and competing claims using a staging database and test chain with the faucet UI disabled.

## Payment setup

The local backend/.env is ignored by Git. For another checkout copy backend/.env.example once, supply unique JWT_SECRET and DATA_KEY values, and preserve existing encryption keys on upgrades. Run npm run migrate from backend and restart the server after changes.

1. For direct transfers, set TREASURY_ADDRESS to a public Polygon PoS address you control. Check native USDC against Circle's contract list before using real funds. Avoid USDC.e, TON and other networks. Use POL for gas. Consider a hardware-backed treasury. Test with a small transfer first.
2. For hosted Binance Pay, obtain approved merchant credentials for your business. Set BINANCE_PAY_API_KEY to the Binance Pay API identity key, BINANCE_PAY_SECRET to its secret, and BINANCE_PAY_ENABLED=1. Keep both server-side. Confirm account eligibility, allowed currency and goods classification with Binance before launch.
3. The server signs v3 order creation and queries v2 order status while running. Check the latest merchant API documentation and verify checkout, expiration and a paid order in staging before enabling production. No webhook is required by this implementation. Pending orders retry after errors. The history shows the latest 100 orders and records initial payment status only. Reconcile refunds and settlement separately in Binance. No automatic transfer to Polygon occurs.

## Contribution checkout
See [Phase 4 setup](PAYMENT-GATEWAY.md). Use Contributions for automatically matched payments. Standalone wallet transfers remain separate.
