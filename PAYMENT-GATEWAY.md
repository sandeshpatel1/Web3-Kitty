# Phase 4 · Contribution checkout
Open http://localhost:5173 and sign in as a member of an active circle. Link a wallet in Crypto payments. Choose Contributions > Pay now for a collecting cycle. The backend calculates the obligation and locks a 15-minute quote. Reopening the same cycle resumes its active checkout. Use a separate test circle and database for test tokens. Sepolia and Amoy use a simulated 100 INR per token and post to the configured database, including the transition to bidding.

Only the Contributions checkout matches a payment automatically. Wallet checkout verifies a direct ERC-20 transfer from the linked address. Keep the tab open until the hash is submitted. If interrupted, reopen the cycle and paste the original hash. A transfer mined outside the window, a changed destination or an uncertain merchant order needs manual investigation. Never pay twice. Once attached, pending hashes are rechecked by the API every 15 seconds. Binance order polling runs separately.

For new installations run npm run migrate in backend. Existing local KittyDb already has schema_v5. For live use, configure WALLET_RATE_PAISE or BINANCE_RATE_PAISE as positive integer paise per whole token, separately by method. These are manual rates. Leaving a rate blank disables the corresponding live contribution method. Merchant checkout also requires approved merchant credentials. The server rounds up to the nearest base unit. No external pricing service is configured.

Local tests from backend with the API and Vite running on 4000 and 5173

    node src/checkCheckout.js
    node src/checkSettlement.js
    node src/checkWalletFlow.js

The checkout tests create and remove synthetic fixtures in local Sepolia development. Settlement checks roll back. Wallet flow uses a separate loopback server with simulated RPC responses. No transfer is signed. Production reconciliation, refunds and compliance checks remain separate work.

# Kitty Circle payment setup and gateway architecture

## Local verification

Use the F: checkout. Keep backend/.env private. Preserve DATA_KEY and JWT_SECRET. Start SQL Server. The local KittyDb has already been upgraded. For a fresh test database use a separate DB_NAME, run npm run migrate from backend and create a test login. Keep production and staging databases separate.

From the project root in PowerShell

    node --test backend/src/*.test.js frontend/test/*.test.js
    npm.cmd run build --prefix frontend
    npm.cmd run dev --prefix backend

In another terminal

    npm.cmd run dev --prefix frontend
    Invoke-RestMethod http://localhost:4000/health

Run the health check in a free terminal if Vite is running in the foreground. Open http://localhost:5173 in a wallet-enabled browser. Use APP_URL=http://localhost:5173. Restart the API after editing .env and reload the page. Keep only one entry per setting.

## Polygon Amoy first

Use two dedicated test addresses. A is the payer and B is the treasury. Set TREASURY_ADDRESS to B's public address only. Leave ANCHOR_ADDRESS and ANCHOR_PRIVATE_KEY empty in the test environment because anchoring shares CHAIN_RPC_URL. Finish pending tests before switching networks.

    CHAIN_ID=80002
    CHAIN_NAME=Polygon Amoy
    CHAIN_RPC_URL=https://polygon-amoy.drpc.org
    EXPLORER_URL=https://amoy.polygonscan.com
    TOKEN_ADDRESS=0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582
    TOKEN_SYMBOL=USDC
    TOKEN_DECIMALS=6
    MIN_CONFIRMATIONS=3
    TEST_TOKEN=0
    BINANCE_PAY_ENABLED=0
    WALLETCONNECT_PROJECT_ID=

`TEST_TOKEN` controls the mock mint button. Circle test USDC uses an external faucet. Three confirmations is a local test setting. Set `WALLETCONNECT_PROJECT_ID` to a free project ID from https://cloud.reown.com/ to enable QR pairing for 300+ mobile wallets alongside browser extensions (EIP-6963). Obtain test POL and test USDC for A. See https://docs.polygon.technology/pos/reference/rpc-endpoints and https://faucet.circle.com/ and https://faucet.polygon.technology/ and verify contract addresses at https://developers.circle.com/sdks/modular/web-sdk.

1. Sign in with a test member. If KYC is required, use an approved test account.
2. Open Money > Crypto payments. Confirm Amoy, connect A, link by signing the message, and review 0.10 test USDC. Check B, the token and network. Cancel first and confirm that no transfer occurred.
3. Review again, approve in the wallet and keep the page open. Verify the receipt on Amoy Polygonscan and the confirmed status in the app. If interrupted, use Already sent and the original hash. Never resend to fix a display problem.
4. Check that replaying that hash creates no second record, a different member cannot claim it, zero and excessive amounts fail, and disconnecting invalidates review. Check a second member sees only their own history.
5. Verify the superadmin Crypto page shows the same amount. History is scoped to the active chain, token and treasury. Standalone transfers do not post contributions or trigger payouts.

## Binance Pay

Apply at https://merchant.binance.com/en and disclose the pooled savings use case. Obtain written eligibility confirmation before processing funds. In merchant API management generate the identity key and secret. See https://developers.binance.com/en/docs/products/binance-pay-merchant/authentication. Store only in backend/.env locally or a secret manager in production.

    BINANCE_PAY_API_KEY=
    BINANCE_PAY_SECRET=
    BINANCE_PAY_ENABLED=0

Run the mock tests first. The current provider host is live even with Amoy selected. For sandbox testing obtain the merchant team's approved test host and credentials and implement a separate test adapter before enabling it. Do not put sandbox credentials on the live host. For authorized live operation set the flag to 1 and restart. The member enters USDT, opens hosted checkout and returns to the app. Check order ID, currency, exact amount and status against the merchant portal. A redirect is never proof. Check expired, canceled, mismatched and paid orders. Polling runs approximately every 20 seconds plus request time. Refunds require separate reconciliation.

## Production configuration reference only

Use a separate deployment, database, verified treasury and reliable RPC. Verify current native USDC and POL gas support before launch. Review finality settings with the provider.

    CHAIN_ID=137
    CHAIN_NAME=Polygon PoS
    CHAIN_RPC_URL=https://polygon.drpc.org
    EXPLORER_URL=https://polygonscan.com
    TOKEN_ADDRESS=0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359
    TOKEN_SYMBOL=USDC
    TOKEN_DECIMALS=6
    TEST_TOKEN=0
    MIN_CONFIRMATIONS=128
    REQUIRE_KYC_FOR_CRYPTO=1

Exchange claims require independent proof from authenticated withdrawal history and a separate reviewer. A public hash alone proves no ownership. Never enter a treasury signing key in the app.

## Production roadmap beyond the local implementation

Keep the current React, Express and SQL Server stack. Add a worker process and durable database queue. Treat each method as a separate adapter. Preserve original payment evidence.

1. Login and authorization. Verify session, membership, role and KYC server-side on every operation. Require MFA for admin decisions, secure cookies over TLS, CSRF controls, session revocation, and limits per account and IP.
2. POST /api/payment-intents accepts an obligation ID, method and idempotency key. Derive member from session and amount from the outstanding cycle. Store immutable asset, base units, network, recipient, quote expiry, user and obligation. Reject changed requests sharing a key. Never assume INR, USDC and USDT are interchangeable.
3. Persist a payment attempt before contacting a provider. Track merchant order reference or chain, transaction hash and log index with unique constraints. Use an invoice-specific reference or audited payment contract for automatic attribution. Shared treasury transfers need explicit matching and exceptions for ambiguous payments.
4. GET /api/payment-intents/:id returns only the owner's status and receipt. A background worker independently verifies token, payer, receiver, amount, finality and reorgs. For Binance verify signed callbacks, deduplicate events and query the merchant API. Reconcile pending attempts after downtime. Never rely on the browser remaining open.
5. In one SQL transaction lock the obligation, enforce unique settlement, write balanced ledger entries per asset, apply the contribution once and queue a receipt in an outbox. Separate payment confirmation from settlement. Route partial, late, duplicate and excess funds to review. Use compensating entries for refunds and reversals.
6. Reconcile daily against treasury transfers and merchant settlement reports. Restrict refunds and payouts to independent approvals and isolated signing. Monitor stale attempts, failed callbacks, fee differences and reconciliation breaks. Test concurrent submissions, worker crashes, forged callbacks, unauthorized access and backup recovery before launch.

Suggested states are created, awaiting_payment, verifying, confirmed and settled. Track expired, failed, needs_review, reversed and refunded separately. Phase 4 posts matched checkout contributions to the existing ledger. Complete provider underwriting and jurisdiction-specific compliance review before accepting real customer funds.
