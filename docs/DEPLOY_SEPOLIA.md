# SEPOLIA DEPLOYMENT STEPS (prepared, NOT executed)

Preparation only. No contract was deployed to Sepolia and no key was requested in chat.
Run these steps yourself when you are ready.

## 1. Prerequisites

- An RPC URL for Sepolia (your own provider URL, kept in your shell or `.env`).
- A dedicated deployer/admin wallet with Sepolia ETH. Its private key stays in your
  environment or hardware wallet; never in the repository or chat.
- The same wallet must be the contract `owner()` after deployment (it is the `Ownable2Step`
  owner and the admin).
- Pick the `ADMIN_EMAIL` Google account for the admin UI.
- A Google OAuth client ID whose authorized JavaScript origin is your public frontend URL.

## 2. Deploy the contract

```bash
export PATH="$HOME/.foundry/bin:$PATH"
export SEPOLIA_RPC_URL="https://<your-sepolia-rpc>"
export ADMIN_ADDRESS="0x<your admin wallet address>"
cd contracts

# Dry run first (no --broadcast)
forge create src/Traceability.sol:Traceability \
  --rpc-url "$SEPOLIA_RPC_URL" \
  --private-key "$DEPLOYER_PRIVATE_KEY" \
  --constructor-args "$ADMIN_ADDRESS" \
  --broadcast \
  --verify \
  --etherscan-api-key "$ETHERSCAN_API_KEY"
```

Record the `Deployed to` address and the transaction hash. If `--verify` fails, re-run
verification separately with `forge verify-contract <address> src/Traceability.sol:Traceability`.

## 3. Environment (`.env`, never committed)

Backend:
```
DATABASE_URL=postgres://<user>:<pass>@<host>:5432/traceability
APP_ENV=production
GOOGLE_CLIENT_ID=<google client id>
ADMIN_EMAIL=<admin google email>
RPC_URL=$SEPOLIA_RPC_URL
CHAIN_ID=11155111
CONTRACT_ADDRESS=<deployed address>
SITE_URL=https://<your frontend domain>
COOKIE_SECURE=true
PORT=8080
INDEXER_START_BLOCK=<deployment block number>
VERIFY_SOLD_THRESHOLD=3
VERIFY_ANY_THRESHOLD=20
VERIFY_RATE_LIMIT=30
INDEXER_POLL_INTERVAL_MS=2000
INDEXER_BATCH_SIZE=500
```

Frontend build variables:
```
VITE_API_URL=https://<your api domain>
VITE_RPC_URL=$SEPOLIA_RPC_URL
VITE_CHAIN_ID=11155111
VITE_CONTRACT_ADDRESS=<deployed address>
VITE_GOOGLE_CLIENT_ID=<google client id>
VITE_SITE_URL=https://<your frontend domain>
```

## 4. Before going live

- Keep `APP_ENV=production` (also the default when unset): the backend refuses any
  non-default `GOOGLE_JWKS_URL` in production mode (a test JWKS is rejected at startup).
- `COOKIE_SECURE=true` and HTTPS on both frontend and API; frontend and API on the same
  site (or same parent domain) so session cookies are sent.
- Set `INDEXER_START_BLOCK` to the deployment block so the indexer does not scan from 0.
- Add the frontend origin to the Google OAuth client (Authorized JavaScript origins).
- Run `/api/health` and check the indexer starts (`backend/target/release/backend`).
- Note: `frontend/src/config.ts` defines the chain with `VITE_CHAIN_ID`, `VITE_RPC_URL` and
  the name from env (`Chain 11155111`); the wallet "add chain" button uses the same values.
  Use the real Sepolia chain parameters in MetaMask (chain id 11155111) and confirm the
  switch flow before the demo.
- Re-check `docs/SECURITY.md` known limits (in-memory rate limit, no CSP, admin key safety).
