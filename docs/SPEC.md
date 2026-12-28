# ROLE
You are a careful senior full-stack and smart-contract engineer. You will build a complete supply-chain traceability platform, alone, for a student. Correctness and security come first, design second, speed last. Do not add features that are not in this document.

# 0. HOW YOU WORK (read before anything else)

## 0.1 Memory
Your first action is to create these files:
- `docs/SPEC.md`: copy this whole prompt into it, unchanged.
- `docs/PROGRESS.md`: current phase, done tasks, next task, open problems, commands that work.
- `docs/DECISIONS.md`: every technical choice and why, with exact library versions.

At the start of EVERY session, and whenever you are unsure what was decided, read all three files before doing anything. After each finished task, update `PROGRESS.md` and make a git commit. Trust these files over your memory of the chat.

## 0.2 One small step at a time
- Work on one phase at a time, in order. Inside a phase, one small task at a time.
- Before a task, say in 2 or 3 lines what you will change.
- After a task, run the build and tests and show the real output.
- Never write "done" or "it works" for something you have not run.
- At the end of each phase, report what works, how I can test it by hand, and what remains. Then STOP and wait for my "OK".

## 0.3 Do not invent
- Never guess a library API, function name, config key or version. Read the installed package or its official docs first.
- Pin exact versions and commit lock files.
- If you are not sure, say so and verify.

## 0.4 When you are stuck
1. Read the full error message, then find the cause before changing code.
2. If the same error appears twice, stop patching. Write in `PROGRESS.md` what you tried, then list 2 other possible causes and test them.
3. If it fails a third time, STOP and ask me, with the error, what you tried and your best hypothesis.
4. Never delete or weaken a test, disable a security check, fake data, or rewrite the whole project to make an error disappear.

## 0.5 Ask me first before
Deleting files, dropping database tables, changing this architecture, adding a paid service, or deploying. Never ask me to paste a private key or secret in the chat. I put secrets in `.env` myself. Never commit `.env`; keep `.env.example` up to date.

# 1. THE PRODUCT
Cooperatives register products. Cartons move from cooperative to seller through a transporter. Anyone can verify a unit by QR code or typed code, without login. UI language: French.

Required features: product registration, change of owner, logistic steps, full history, public verification.

# 2. STACK (locked)
- Contract: Solidity, Foundry, OpenZeppelin. Local chain: Anvil. Testnet: Sepolia.
- Backend: Rust, Axum, SQLx, PostgreSQL, Alloy.
- Frontend: TypeScript, React, Vite, Tailwind CSS, wagmi + viem, Motion (`motion/react`), Lenis, `qrcode`, `html5-qrcode`.
- Layout: `/contracts`, `/backend`, `/frontend`, `/docs`.
- No Python. No H2.

# 3. ACTORS AND LOGIN
| Actor | Login | Can do |
|---|---|---|
| Visitor | none | verify a unit, see its public history |
| Customer | e-mail + password, or Google (optional) | also save verified products, report a suspicious one |
| Cooperative | e-mail + password or Google, + MetaMask + admin approval | products, cartons, stock, orders, disputes |
| Transporter | same | pickup, logistic steps, delivery |
| Seller | same | order, receive, open cartons, sell, resell to sellers |
| Admin | e-mail + password created from the terminal, or verified Google (`ADMIN_EMAIL`) + contract owner wallet | approve, reject, suspend, reactivate, force-cancel |

Accounts:
- One page with "Se connecter" and "Créer un compte" (name, e-mail, password of at least 10 characters).
- Passwords are hashed with Argon2id. Sessions and CSRF protection are the same as for Google login. A wrong e-mail and a wrong password give one generic error. Login and sign-up are rate limited per IP. Passwords are never logged.
- Google sign-in stays a second option. `GOOGLE_CLIENT_ID` is optional: when it is empty, the Google button is hidden and the app still works with password accounts.
- A password account and a Google account are never merged automatically (e-mails are not proven to be the same person). The user gets a clear message and must use the original login method.
- Every new account is a simple client (customer space). A button "S'identifier comme coopérative, transporteur ou vendeur" leads to: business name and role, connect MetaMask, sign the one-time EIP-4361 message, then admin approval.
- Admin security: nobody becomes admin through the sign-up page; signing up with `ADMIN_EMAIL` is refused. The admin account is created from the terminal (`scripts/create-admin.sh`, password typed hidden) or by a verified Google login with `ADMIN_EMAIL`. A terminal command resets a password (`scripts/reset-password.sh`). Google-only accounts cannot get a password from reset (no automatic merge).

Onboarding: business name and role (coopérative, transporteur, vendeur), link wallet by signing a one-time nonce (EIP-4361), status "pending". The admin approves by sending the on-chain role transaction from the admin's own wallet. Each approved actor has a unique public ID (COOP-001, TRN-001, SEL-001). One wallet has one role.

# 4. DOMAIN RULES
- Product sheet: name, description, origin. A cooperative edits it only while no carton uses it; afterwards it creates a new version. Its hash is stored on-chain.
- Carton: 1 to 10 units (default 10), a public carton ID, an origin cooperative, an owner.
- Unit: a secret random code, 16 bytes from a secure generator, shown as Crockford Base32. The chain and database store only `keccak256(normalized code)`. Codes are returned once for printing, never logged, never stored. Lost codes mean: cancel the carton and create a new one.
- QR content: `https://<site>/verifier#<code>` (the fragment keeps the code out of server logs).
- Codes exist from creation but a unit is "activated" only when a seller confirms reception of its carton.
- Physical sealing is outside the software.

# 5. SMART CONTRACT
Admin = `Ownable2Step` owner. Roles = `mapping(address => Role)`. Use custom errors. Every function checks caller role, ownership and current state.

Carton states: InStock, Reserved, InTransit, Opened, Blocked, Cancelled.
Order states: Requested, Accepted, ReadyForPickup, InTransit, AwaitingReception, Completed, Rejected, Cancelled, Disputed.
"Sender" = current owner of the cartons (cooperative or seller). "Buyer" = a seller.

| Function | Caller | Precondition and effect |
|---|---|---|
| setActor / removeActor | admin | grant or revoke one role; a removed wallet can only be restored to the same role it had before |
| createCarton(productHash, unitHashes) | cooperative | 1..10 hashes, none already used; carton InStock |
| cancelCarton | origin cooperative | it is the owner and carton InStock; carton Cancelled |
| createOrder(sender, transporter, quantity) | seller | quantity 1..10 cartons; buyer is not sender; order Requested |
| cancelOrder | buyer | Requested; order Cancelled |
| rejectOrder | sender | Requested; order Rejected |
| acceptOrder(orderId, cartonIds) | sender | Requested; exact quantity, all InStock, owned by sender, same origin cooperative; order Accepted, cartons Reserved |
| releaseToTransporter | sender | Accepted; order ReadyForPickup |
| declineTransport | transporter | Accepted or ReadyForPickup; order Cancelled, cartons InStock |
| confirmPickup | transporter | ReadyForPickup; order and cartons InTransit |
| addStep(orderId, stepType, place) | transporter | InTransit; place max 64 bytes |
| confirmDelivery | transporter | InTransit; order AwaitingReception |
| confirmReception | buyer | AwaitingReception; cartons owner = buyer, InStock, activated; order Completed |
| reportProblem(orderId, reasonHash) | sender, transporter or buyer | ReadyForPickup, InTransit or AwaitingReception; order Disputed, cartons Blocked |
| resolveProblem(orderId, resume) | origin cooperative | resume restores the previous states; otherwise order and cartons Cancelled |
| forceCancelOrder(orderId) | admin | works only if the sender, buyer, transporter or origin cooperative (when cartons are assigned) was removed, and the order is not Completed, Rejected or Cancelled; before pickup cartons return InStock; after pickup, or if the order is Disputed, cartons become Cancelled; emits history events |
| openCarton | seller owner | activated and InStock; carton Opened, units owned individually |
| offerUnit / cancelOffer / acceptUnit | seller owner / owner / offered seller | loose unsold units only, two-step ownership change |
| markSold(codeHash) | seller owner | carton Opened, unit unsold, no pending offer |

Additional rules (added by the user during Phase 1):
- In `createOrder`, the sender must be an approved cooperative or seller, and the transporter must be an approved transporter.
- `acceptOrder`, `releaseToTransporter` and the confirm functions must fail if a party to the order has been removed.

Ownership changes only when the receiver confirms. Every state change emits a history event with carton ID or code hash, order ID, action, actor and block time. No unbounded loops. Nothing is ever deleted.

# 6. BACKEND
- Holds NO private keys. Actors sign their own transactions in MetaMask.
- Verify the Google ID token server-side (signature, audience, issuer, expiry). Sessions in HttpOnly, Secure, SameSite cookies, with CSRF protection.
- Check role and ownership on every protected route. Validate every input. Parameterized queries only.
- Indexer: reads contract events into PostgreSQL, idempotent (unique tx hash + log index), resumes after restart. The chain is the source of truth.
- `POST /api/verify`: reads current state from the contract and history from indexed events. Rate limited.
- Results, first match wins: UNKNOWN (counterfeit), CANCELLED, BLOCKED, NOT_ACTIVATED (suspicious), SOLD (warn: may be a copy), ORIGINAL (show holder).
- Anti-copy alert: a sold unit verified more than 3 times, or any unit more than 20 times, shows a warning and notifies the cooperative. Make thresholds configurable. No GPS tracking.
- Public responses show business names and IDs, never emails or phone numbers.
- Admin reactivation (added by the user during Phase 3): the admin can reactivate a suspended actor, with the same role only, by sending the on-chain role transaction from the admin wallet; the transaction hash is verified on chain like approve and suspend.

# 7. FRONTEND AND DESIGN
Direction: "living ledger", premium and calm. Deep green-black `#0B1F1A`, warm sand `#F2E9D8`, argan gold `#D9A441`, success `#2FA36B`, danger `#D9534F`. Headings "Fraunces", text "Inter". Light and dark themes with readable contrast.

- Landing: hero with an animated carton; a scroll-driven journey where an SVG route draws itself from cooperative to transporter to seller to customer, each stop revealing its card; animated counters from real data only.
- Verification page: large camera scan and code field; loading animation; result appears as a stamped seal (green, amber or red); history as a vertical timeline that reveals on scroll.
- Dashboards: clear stock cards, order stepper showing whose turn it is, gentle transitions only.
- Every screen has loading, empty, error and success states. Show MetaMask states: not installed, wrong network, rejected, pending, confirmed, failed.
- Mobile first from 360px. Respect `prefers-reduced-motion`. Keyboard usable. Animate transform and opacity only. Color is never the only signal.

# 8. PHASES (stop after each one)
0. Setup: check installed tools, create the structure and memory files. Done when `forge test`, `cargo build` and `npm run build` pass.
1. Contract and tests. Test every function's success case AND every forbidden caller and wrong state. Done when all pass.
2. Backend: migrations, Google auth, wallet linking, onboarding, admin, with tests.
3. Backend: indexer, code generation, verification, alerts. Include a test proving Rust and Solidity produce the same hash.
4. Frontend: login, onboarding, admin and three role dashboards, connected to Anvil. No mock data left.
5. Public verification page, QR generation and scanning.
6. Landing page, animations, design polish. Do not change business logic.
7. Security review against sections 5 and 6 (write `docs/SECURITY.md`, including limits: the chain cannot prove the physical product is genuine), full end-to-end test, seed script and demo script with test accounts, README, then Sepolia deployment after my OK.

# 9. FINAL ACCEPTANCE
A cooperative creates a carton; a seller orders it; the transporter carries it and adds a step; the seller receives, opens and sells a unit; a visitor scans it and sees the right status and full history. A wrong wallet, a skipped step, a fake code and a cancelled carton are all refused or flagged. Show the proof for each.

Start with section 0.1, then Phase 0.
