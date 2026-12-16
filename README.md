# Circle
Run (needs Node 20+, Docker):
1. Have SQL Server running locally with Windows Authentication, then run database/setup_kittydb.sql once in SSMS. backend/.env is preconfigured (no sa/password)
2. `cd backend && cp .env.example .env && npm i && npm run migrate && npm run dev`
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
