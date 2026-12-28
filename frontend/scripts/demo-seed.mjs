// DEMO MODE seed (local only). Creates @demo.test accounts and fake data through
// the REAL API (signup + password login, wallet linking with real signatures)
// and REAL Anvil transactions. It never inserts chain data into the database by
// hand. Local Anvil wallets make automatic login in the "Démo" panel possible.
//
// Run by scripts/demo-mode.sh. Writes:
//   .demo/demo-accounts.json  (accounts, passwords + demo wallets for the "Démo" panel)
//   .demo/CODES.html          (codes + QR + expected verification result)
//   .demo/codes.json          (same, machine readable)
//   .demo/LIENS.html          (account links, passwords + verification links)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  http,
  keccak256,
  toBytes,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const API = (process.env.API_URL || "http://localhost:8081").replace(/\/$/, "");
const RPC = process.env.RPC_URL || "http://127.0.0.1:8546";
const SIGNER = (process.env.SIGNER_URL || "http://127.0.0.1:18093").replace(/\/$/, "");
const CONTRACT = process.env.CONTRACT_ADDRESS;
const SITE_URL = (process.env.SITE_URL || "http://localhost:5174").replace(/\/$/, "");
const DEMO_DIR = process.env.DEMO_DIR || path.join(ROOT, ".demo");
const MNEMONIC = "test test test test test test test test test test test junk";
const ROLE_ENUM = { cooperative: 1, transporter: 2, seller: 3 };

if (!CONTRACT) throw new Error("CONTRACT_ADDRESS is required");

const artifact = JSON.parse(
  fs.readFileSync(path.join(ROOT, "contracts/out/Traceability.sol/Traceability.json"), "utf8"),
);
const abi = artifact.abi;
const errorAbi = abi.filter((item) => item.type === "error");
const chain = {
  id: 31337,
  name: "Anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
};
const publicClient = createPublicClient({ chain, transport: http(RPC) });

const log = (...args) => console.log("  ", ...args);

async function sendTx(acc, functionName, args = []) {
  try {
    const sim = await publicClient.simulateContract({
      address: CONTRACT,
      abi,
      functionName,
      args,
      account: acc.account,
    });
    const hash = await acc.wallet.writeContract(sim.request);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 30_000 });
    if (receipt.status !== "success") throw new Error("receipt status not success");
    return hash;
  } catch (err) {
    let detail = err?.shortMessage || err?.message || String(err);
    const data = err?.cause?.data?.data || err?.data?.data || err?.data;
    if (typeof data === "string" && /^0x[0-9a-fA-F]+$/.test(data)) {
      try {
        detail += ` (${decodeErrorResult({ abi: errorAbi, data }).errorName})`;
      } catch {
        // keep original detail
      }
    }
    throw new Error(`${functionName}(${args.map((a) => String(a)).join(", ")}) failed: ${detail}`);
  }
}

class Session {
  constructor() {
    this.cookie = "";
    this.csrf = "";
  }
  async request(method, p, body, opts = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET" && this.csrf && !opts.noCsrf) headers["x-csrf-token"] = this.csrf;
    const res = await fetch(API + p, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of setCookies) {
      const pair = c.split(";")[0];
      if (pair.startsWith("sid=")) this.cookie = pair;
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      throw new Error(`${method} ${p} -> ${res.status} ${text}`);
    }
    return data;
  }
}

async function verifyCode(code, scanId) {
  const res = await fetch(`${API}/api/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, scan_id: scanId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`verify ${code} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  fs.mkdirSync(DEMO_DIR, { recursive: true });
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/demo/accounts.json"), "utf8"));
  const accounts = {};
  for (const item of spec) {
    const hd = mnemonicToAccount(MNEMONIC, { addressIndex: item.index });
    const privateKey = `0x${Buffer.from(hd.getHdKey().privateKey).toString("hex")}`;
    const acc = {
      ...item,
      address: hd.address,
      privateKey,
      account: hd,
      wallet: createWalletClient({ account: hd, chain, transport: http(RPC) }),
      status: "active",
      businessName: item.name,
    };
    accounts[item.key] = acc;
  }
  const A = accounts;

  const createdAccounts = new Set();

  async function loginAs(key) {
    const acc = A[key];
    if (key !== "admin" && !createdAccounts.has(key)) {
      // Real password account: POST /api/auth/signup (Argon2id), like a normal user.
      const signup = new Session();
      const created = await signup.request("POST", "/api/auth/signup", {
        name: acc.name,
        email: acc.email,
        password: acc.password,
      });
      if (created.actor !== null || created.is_admin !== false) {
        throw new Error(`new account ${key} must be a simple client`);
      }
      createdAccounts.add(key);
      log(`account created: ${acc.email} (${acc.roleLabel})`);
    }
    const s = new Session();
    const me = await s.request("POST", "/api/auth/login", { email: acc.email, password: acc.password });
    s.csrf = me.csrf_token;
    s.me = me;
    return s;
  }

  async function linkWallet(s, acc) {
    const nonce = await s.request("POST", "/api/wallet/nonce", { address: acc.address });
    const signature = await acc.account.signMessage({ message: nonce.message });
    await s.request("POST", "/api/wallet/verify", { address: acc.address, signature });
  }

  // ------------------------------------------------------------ admin + actors
  log("Admin password account (CLI manage create-admin) + login");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the admin account");
  execFileSync(
    path.join(ROOT, "backend/target/debug/manage"),
    ["create-admin", "--email", A.admin.email, "--name", A.admin.name, "--password-stdin"],
    { input: `${A.admin.password}\n`, env: process.env, stdio: ["pipe", "pipe", "inherit"] },
  );
  const admin = await loginAs("admin");
  const sessions = { admin };

  async function onboard(key) {
    const acc = A[key];
    const s = await loginAs(key);
    sessions[key] = s;
    await linkWallet(s, acc);
    const req = await s.request("POST", "/api/onboarding", {
      role: acc.role,
      business_name: acc.businessName,
    });
    const txHash = await sendTx(A.admin, "setActor", [acc.address, ROLE_ENUM[acc.role]]);
    const approved = await admin.request("POST", `/api/admin/requests/${req.id}/approve`, {
      tx_hash: txHash,
    });
    acc.publicId = approved.public_id;
    acc.status = "approved";
    log(`approved ${acc.businessName} (${acc.roleLabel} ${approved.public_id}) tx ${txHash.slice(0, 12)}…`);
  }

  async function onboardSuspended(key) {
    const acc = A[key];
    const s = await loginAs(key);
    sessions[key] = s;
    await linkWallet(s, acc);
    const req = await s.request("POST", "/api/onboarding", {
      role: acc.role,
      business_name: acc.businessName,
    });
    const tx1 = await sendTx(A.admin, "setActor", [acc.address, ROLE_ENUM[acc.role]]);
    const approved = await admin.request("POST", `/api/admin/requests/${req.id}/approve`, {
      tx_hash: tx1,
    });
    const tx2 = await sendTx(A.admin, "removeActor", [acc.address]);
    await admin.request("POST", `/api/admin/requests/${req.id}/suspend`, { tx_hash: tx2 });
    acc.publicId = approved.public_id;
    acc.status = "suspended";
    log(`suspended ${acc.businessName} (was ${approved.public_id})`);
  }

  async function onboardPending(key) {
    const acc = A[key];
    const s = await loginAs(key);
    sessions[key] = s;
    await linkWallet(s, acc);
    await s.request("POST", "/api/onboarding", { role: acc.role, business_name: acc.businessName });
    acc.status = "pending";
    log(`pending request ${acc.businessName}`);
  }

  async function createCustomer(key) {
    const acc = A[key];
    const s = await loginAs(key);
    sessions[key] = s;
    await linkWallet(s, acc);
    acc.status = "customer";
    log(`customer ${acc.name}`);
  }

  for (const k of ["coop1", "coop2", "coop3", "trn1", "trn2", "sel1", "sel2", "sel3"]) await onboard(k);
  await onboardSuspended("selSuspended");
  // Real-looking fake actors (names without « démo », emails @demo.test).
  for (const k of ["coop4", "coop5", "trn3", "trn4", "sel4", "sel5"]) await onboard(k);
  await createCustomer("cust1");
  await createCustomer("cust2");
  await onboardPending("pendingCoop");

  // ------------------------------------------------------------ product sheets
  async function createProduct(key, name, description, origin) {
    const sheet = await sessions[key].request("POST", "/api/products", {
      name,
      description,
      origin,
    });
    log(`product sheet: ${sheet.name} (${sheet.origin})`);
    return sheet;
  }
  const P_AR = await createProduct(
    "coop1",
    "Huile d'argan démo",
    "Huile d'argan pressée à froid (donnée fictive de démonstration).",
    "Essaouira",
  );
  const P_OL = await createProduct(
    "coop1",
    "Huile d'olive démo",
    "Huile d'olive vierge extra (donnée fictive de démonstration).",
    "Meknès",
  );
  const P_SA = await createProduct(
    "coop2",
    "Safran démo",
    "Safran en fils (donnée fictive de démonstration).",
    "Taliouine",
  );
  const P_MI = await createProduct(
    "coop3",
    "Miel démo",
    "Miel de montagne (donnée fictive de démonstration).",
    "Ifrane",
  );
  // Fake products of other types (different families: soap, fruit oil, dates, nuts, cereal, tea).
  const P_SV = await createProduct(
    "coop1",
    "Savon noir démo",
    "Savon noir à l'huile d'olive et à l'eucalyptus (donnée fictive de démonstration).",
    "Agadir",
  );
  const P_FB = await createProduct(
    "coop1",
    "Huile de figue de barbarie démo",
    "Huile de figue de barbarie pressée à froid (donnée fictive de démonstration).",
    "Souss-Massa",
  );
  const P_DA = await createProduct(
    "coop2",
    "Dattes Majhoul démo",
    "Dattes Majhoul moelleuses, récolte d'automne (donnée fictive de démonstration).",
    "Erfoud",
  );
  const P_AM = await createProduct(
    "coop2",
    "Amandes grillées démo",
    "Amandes grillées et salées (donnée fictive de démonstration).",
    "Tafraout",
  );
  const P_CO = await createProduct(
    "coop3",
    "Couscous d'orge démo",
    "Couscous d'orge roulé à la main (donnée fictive de démonstration).",
    "Azrou",
  );
  const P_TH = await createProduct(
    "coop3",
    "Thé à la menthe démo",
    "Thé vert à la menthe, boîte de 100 g (donnée fictive de démonstration).",
    "Oujda",
  );
  // Products of the real-looking fake cooperatives.
  const P_TF = await createProduct(
    "coop4",
    "Huile d'argan cosmétique démo",
    "Huile d'argan cosmétique pressée à froid, flacon 50 ml (donnée fictive de démonstration).",
    "Tiznit",
  );
  const P_AB = await createProduct(
    "coop5",
    "Huile d'olive de montagne démo",
    "Huile d'olive vierge extra de montagne (donnée fictive de démonstration).",
    "Sidi Ifni",
  );

  // ------------------------------------------------------------ chain actions
  let cartonSeq = 0;
  let orderSeq = 0;
  const cartons = {};

  async function newCarton(coopKey, product, count, label) {
    const s = sessions[coopKey];
    const gen = await s.request("POST", "/api/codes/generate", { count });
    await sendTx(A[coopKey], "createCarton", [product.content_hash, gen.hashes]);
    cartonSeq += 1;
    const carton = {
      id: cartonSeq,
      label,
      coopKey,
      product: product.name,
      units: gen.codes.map((code, i) => ({ index: i + 1, code, hash: gen.hashes[i] })),
    };
    cartons[label] = carton;
    log(`carton #${carton.id} ${product.name} (${count} unités) créé par ${A[coopKey].name}`);
    return carton;
  }

  async function newOrder(sellerKey, senderKey, transporterKey, qty = 1) {
    await sendTx(A[sellerKey], "createOrder", [A[senderKey].address, A[transporterKey].address, qty]);
    orderSeq += 1;
    return orderSeq;
  }

  // Cartons (each state of the contract will be present).
  const CA1 = await newCarton("coop1", P_AR, 3, "argan-vente"); // -> Completed + Opened
  const CA2 = await newCarton("coop1", P_AR, 2, "argan-pret"); // -> ReadyForPickup (Reserved)
  const CA3 = await newCarton("coop1", P_AR, 2, "argan-litige"); // -> Disputed (Blocked)
  const CA4 = await newCarton("coop1", P_AR, 2, "argan-stock"); // -> InStock (NOT_ACTIVATED)
  await newCarton("coop1", P_OL, 2, "olive-stock"); // olive stock
  const CS1 = await newCarton("coop2", P_SA, 2, "safran-accepte"); // -> Accepted (Reserved)
  const CS2 = await newCarton("coop2", P_SA, 2, "safran-livraison"); // -> AwaitingReception (InTransit)
  await newCarton("coop2", P_SA, 2, "safran-stock"); // safran stock pour accepter une commande
  const CM1 = await newCarton("coop3", P_MI, 3, "miel-transit"); // -> InTransit
  const CM2 = await newCarton("coop3", P_MI, 2, "miel-annule"); // -> Cancelled
  // Extra cartons for the other product types (one state per type).
  const CSA = await newCarton("coop1", P_SV, 2, "savon-stock"); // -> InStock (NOT_ACTIVATED)
  const CFB = await newCarton("coop1", P_FB, 2, "figue-litige"); // -> Disputed (BLOCKED)
  const CDA = await newCarton("coop2", P_DA, 3, "dattes-vente"); // -> Completed + Opened (SOLD + ORIGINAL)
  const CAM = await newCarton("coop2", P_AM, 2, "amandes-vente"); // -> Completed + Opened (ORIGINAL)
  const CCO = await newCarton("coop3", P_CO, 2, "couscous-annule"); // -> Cancelled
  const CTH = await newCarton("coop3", P_TH, 2, "the-transit"); // -> InTransit (NOT_ACTIVATED)
  // Cartons of the real-looking fake cooperatives.
  const CTF1 = await newCarton("coop4", P_TF, 2, "tafdna-vente"); // -> Completed + Opened (SOLD + ORIGINAL)
  await newCarton("coop4", P_TF, 2, "tafdna-stock"); // -> InStock (NOT_ACTIVATED)
  const CTF3 = await newCarton("coop4", P_TF, 1, "tafdna-pret"); // -> ReadyForPickup (Reserved)
  const CAB1 = await newCarton("coop5", P_AB, 2, "baamrane-transit"); // -> InTransit (NOT_ACTIVATED)
  await newCarton("coop5", P_AB, 2, "baamrane-stock"); // -> InStock (NOT_ACTIVATED)

  // Order #1 Requested (S2 -> C2, T1)
  await newOrder("sel2", "coop2", "trn1", 1);
  log(`ordre #${orderSeq} Demandée (Boutique Épices démo -> Coopérative Safran démo)`);

  // Order #2 Rejected
  {
    const id = await newOrder("sel1", "coop1", "trn1", 1);
    await sendTx(A.coop1, "rejectOrder", [id]);
    log(`ordre #${id} Refusée`);
  }

  // Order #3 Cancelled by buyer
  {
    const id = await newOrder("sel3", "coop1", "trn2", 1);
    await sendTx(A.sel3, "cancelOrder", [id]);
    log(`ordre #${id} Annulée`);
  }

  // Order #4 Accepted (S2 -> C2, T2) with safran carton CS1 (Reserved)
  {
    const id = await newOrder("sel2", "coop2", "trn2", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CS1.id)]]);
    log(`ordre #${id} Acceptée`);
  }

  // Order #5 ReadyForPickup (S1 -> C1, T1) with argan carton CA2 (Reserved)
  {
    const id = await newOrder("sel1", "coop1", "trn1", 1);
    await sendTx(A.coop1, "acceptOrder", [id, [BigInt(CA2.id)]]);
    await sendTx(A.coop1, "releaseToTransporter", [id]);
    log(`ordre #${id} Prêt pour enlèvement`);
  }

  // Order #6 InTransit (S3 -> C3, T2) with miel carton CM1 (InTransit)
  {
    const id = await newOrder("sel3", "coop3", "trn2", 1);
    await sendTx(A.coop3, "acceptOrder", [id, [BigInt(CM1.id)]]);
    await sendTx(A.coop3, "releaseToTransporter", [id]);
    await sendTx(A.trn2, "confirmPickup", [id]);
    await sendTx(A.trn2, "addStep", [id, "Transport", "Ifrane → Casablanca"]);
    log(`ordre #${id} En transit`);
  }

  // Order #7 AwaitingReception (S2 -> C2, T1) with safran carton CS2 (InTransit)
  {
    const id = await newOrder("sel2", "coop2", "trn1", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CS2.id)]]);
    await sendTx(A.coop2, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Contrôle qualité", "Taliouine"]);
    await sendTx(A.trn1, "confirmDelivery", [id]);
    log(`ordre #${id} En attente de réception`);
  }

  // Order #8 Completed (S1 -> C1, T1) with argan carton CA1, then opened and units.
  {
    const id = await newOrder("sel1", "coop1", "trn1", 1);
    await sendTx(A.coop1, "acceptOrder", [id, [BigInt(CA1.id)]]);
    await sendTx(A.coop1, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Transport", "Essaouira → Casablanca"]);
    await sendTx(A.trn1, "addStep", [id, "Livraison", "Dépôt Casablanca"]);
    await sendTx(A.trn1, "confirmDelivery", [id]);
    await sendTx(A.sel1, "confirmReception", [id]);
    log(`ordre #${id} Terminée`);
    await sendTx(A.sel1, "openCarton", [BigInt(CA1.id)]);
    log(`carton #${CA1.id} ouvert par ${A.sel1.name}`);
    // Unit 1: sold by sel1.
    await sendTx(A.sel1, "markSold", [CA1.units[0].hash]);
    // Unit 2: resale between sellers (sel1 -> sel2), still unsold.
    await sendTx(A.sel1, "offerUnit", [CA1.units[1].hash, A.sel2.address]);
    await sendTx(A.sel2, "acceptUnit", [CA1.units[1].hash]);
    // Unit 3: stays original, owned by sel1.
    log("unité 1 vendue par Boutique Argan démo, unité 2 revendue à Boutique Épices démo");
  }

  // Order #9 Disputed (S2 -> C1, T1) with argan carton CA3 -> Blocked.
  {
    const id = await newOrder("sel2", "coop1", "trn1", 1);
    await sendTx(A.coop1, "acceptOrder", [id, [BigInt(CA3.id)]]);
    await sendTx(A.coop1, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Transport", "Essaouira → Rabat"]);
    await sendTx(A.sel2, "reportProblem", [id, keccak256(toBytes("emballage abîmé (démo)"))]);
    log(`ordre #${id} Litige (carton #${CA3.id} bloqué)`);
  }

  // Cancelled carton CM2.
  await sendTx(A.coop3, "cancelCarton", [BigInt(CM2.id)]);
  log(`carton #${CM2.id} annulé`);

  // Cancelled carton CCO (couscous).
  await sendTx(A.coop3, "cancelCarton", [BigInt(CCO.id)]);
  log(`carton #${CCO.id} annulé`);

  // Order #10 Disputed (S2 -> C1, T1) with figue carton CFB -> Blocked.
  {
    const id = await newOrder("sel2", "coop1", "trn1", 1);
    await sendTx(A.coop1, "acceptOrder", [id, [BigInt(CFB.id)]]);
    await sendTx(A.coop1, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Transport", "Agadir → Rabat"]);
    await sendTx(A.sel2, "reportProblem", [id, keccak256(toBytes("bouteille cassée (démo)"))]);
    log(`ordre #${id} Litige (carton #${CFB.id} bloqué)`);
  }

  // Order #11 Completed (S2 -> C2, T2) with dattes carton CDA, opened, one unit sold, one resold.
  {
    const id = await newOrder("sel2", "coop2", "trn2", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CDA.id)]]);
    await sendTx(A.coop2, "releaseToTransporter", [id]);
    await sendTx(A.trn2, "confirmPickup", [id]);
    await sendTx(A.trn2, "addStep", [id, "Transport", "Erfoud → Casablanca"]);
    await sendTx(A.trn2, "addStep", [id, "Livraison", "Dépôt Casablanca"]);
    await sendTx(A.trn2, "confirmDelivery", [id]);
    await sendTx(A.sel2, "confirmReception", [id]);
    log(`ordre #${id} Terminée`);
    await sendTx(A.sel2, "openCarton", [BigInt(CDA.id)]);
    log(`carton #${CDA.id} ouvert par ${A.sel2.name}`);
    await sendTx(A.sel2, "markSold", [CDA.units[0].hash]);
    await sendTx(A.sel2, "offerUnit", [CDA.units[1].hash, A.sel1.address]);
    await sendTx(A.sel1, "acceptUnit", [CDA.units[1].hash]);
    log("dattes : unité 1 vendue par Boutique Épices démo, unité 2 revendue à Boutique Argan démo");
  }

  // Order #12 Completed (S1 -> C2, T1) with amandes carton CAM, opened, units stay unsold.
  {
    const id = await newOrder("sel1", "coop2", "trn1", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CAM.id)]]);
    await sendTx(A.coop2, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Transport", "Tafraout → Casablanca"]);
    await sendTx(A.trn1, "confirmDelivery", [id]);
    await sendTx(A.sel1, "confirmReception", [id]);
    log(`ordre #${id} Terminée`);
    await sendTx(A.sel1, "openCarton", [BigInt(CAM.id)]);
    log(`carton #${CAM.id} ouvert par ${A.sel1.name}`);
  }

  // Order #13 InTransit (S3 -> C3, T2) with thé carton CTH (InTransit).
  {
    const id = await newOrder("sel3", "coop3", "trn2", 1);
    await sendTx(A.coop3, "acceptOrder", [id, [BigInt(CTH.id)]]);
    await sendTx(A.coop3, "releaseToTransporter", [id]);
    await sendTx(A.trn2, "confirmPickup", [id]);
    await sendTx(A.trn2, "addStep", [id, "Transport", "Oujda → Rabat"]);
    log(`ordre #${id} En transit`);
  }

  // Order #14 Completed (Boutique Argana -> Coopérative Tafdna, Atlas Fret Express) with tafdna carton CTF1.
  {
    const id = await newOrder("sel4", "coop4", "trn3", 1);
    await sendTx(A.coop4, "acceptOrder", [id, [BigInt(CTF1.id)]]);
    await sendTx(A.coop4, "releaseToTransporter", [id]);
    await sendTx(A.trn3, "confirmPickup", [id]);
    await sendTx(A.trn3, "addStep", [id, "Transport", "Tiznit → Marrakech"]);
    await sendTx(A.trn3, "addStep", [id, "Livraison", "Dépôt Marrakech"]);
    await sendTx(A.trn3, "confirmDelivery", [id]);
    await sendTx(A.sel4, "confirmReception", [id]);
    log(`ordre #${id} Terminée`);
    await sendTx(A.sel4, "openCarton", [BigInt(CTF1.id)]);
    log(`carton #${CTF1.id} ouvert par ${A.sel4.name}`);
    await sendTx(A.sel4, "markSold", [CTF1.units[0].hash]);
    log("tafdna : unité 1 vendue par Boutique Argana, unité 2 encore disponible");
  }

  // Order #15 InTransit (Maison des Épices -> Coopérative Aït Baamrane, Souss Logistique) with baamrane carton CAB1.
  {
    const id = await newOrder("sel5", "coop5", "trn4", 1);
    await sendTx(A.coop5, "acceptOrder", [id, [BigInt(CAB1.id)]]);
    await sendTx(A.coop5, "releaseToTransporter", [id]);
    await sendTx(A.trn4, "confirmPickup", [id]);
    await sendTx(A.trn4, "addStep", [id, "Transport", "Sidi Ifni → Fès"]);
    log(`ordre #${id} En transit`);
  }

  // Order #16 ReadyForPickup (Boutique Argana -> Coopérative Tafdna, Atlas Fret Express) with tafdna carton CTF3.
  {
    const id = await newOrder("sel4", "coop4", "trn3", 1);
    await sendTx(A.coop4, "acceptOrder", [id, [BigInt(CTF3.id)]]);
    await sendTx(A.coop4, "releaseToTransporter", [id]);
    log(`ordre #${id} Prêt pour enlèvement`);
  }

  // ------------------------------------------------------------ verifications
  log("attente de l'indexeur…");
  await new Promise((r) => setTimeout(r, 2500));

  const UNKNOWN_CODE = "00000000000000000000000000";
  const codeNotActivated = CA4.units[0].code;
  const codeOriginal = CA1.units[2].code;
  const codeSold = CA1.units[0].code;
  const codeBlocked = CA3.units[0].code;
  const codeCancelled = CM2.units[0].code;
  const codeSavon = CSA.units[0].code;
  const codeFigue = CFB.units[0].code;
  const codeDattesSold = CDA.units[0].code;
  const codeDattesResold = CDA.units[1].code;
  const codeAmandes = CAM.units[0].code;
  const codeCouscous = CCO.units[0].code;
  const codeThe = CTH.units[0].code;
  const codeTafdnaSold = CTF1.units[0].code;
  const codeTafdnaOriginal = CTF1.units[1].code;
  const codeBaamrane = CAB1.units[0].code;

  const checks = [];
  async function expectVerify(label, code, expected, scanPrefix, scans = 1) {
    let last = null;
    for (let i = 1; i <= scans; i++) {
      last = await verifyCode(code, `demo-seed-${scanPrefix}-${i}-${Date.now()}`);
    }
    if (last.result !== expected) {
      throw new Error(`verify ${label}: expected ${expected}, got ${last.result}`);
    }
    checks.push({ label, code, expected, result: last.result, antiCopy: last.anti_copy_alert });
    log(`vérification ${label}: ${last.result}${last.anti_copy_alert ? " + alerte anti-copie" : ""}`);
    return last;
  }

  await expectVerify("UNKNOWN", UNKNOWN_CODE, "UNKNOWN", "unknown");
  await expectVerify("NOT_ACTIVATED", codeNotActivated, "NOT_ACTIVATED", "notactivated");
  await expectVerify("ORIGINAL", codeOriginal, "ORIGINAL", "original");
  const soldRes = await expectVerify("SOLD", codeSold, "SOLD", "sold", 4);
  if (!soldRes.anti_copy_alert) {
    throw new Error("SOLD code did not trigger the anti-copy alert after 4 scans");
  }
  await expectVerify("BLOCKED", codeBlocked, "BLOCKED", "blocked");
  await expectVerify("CANCELLED", codeCancelled, "CANCELLED", "cancelled");
  await expectVerify("NOT_ACTIVATED", codeSavon, "NOT_ACTIVATED", "savon");
  await expectVerify("BLOCKED", codeFigue, "BLOCKED", "figue");
  await expectVerify("SOLD", codeDattesSold, "SOLD", "dattes-sold");
  await expectVerify("ORIGINAL", codeDattesResold, "ORIGINAL", "dattes-resold");
  await expectVerify("ORIGINAL", codeAmandes, "ORIGINAL", "amandes");
  await expectVerify("CANCELLED", codeCouscous, "CANCELLED", "couscous");
  await expectVerify("NOT_ACTIVATED", codeThe, "NOT_ACTIVATED", "the");
  await expectVerify("SOLD", codeTafdnaSold, "SOLD", "tafdna-sold");
  await expectVerify("ORIGINAL", codeTafdnaOriginal, "ORIGINAL", "tafdna-original");
  await expectVerify("NOT_ACTIVATED", codeBaamrane, "NOT_ACTIVATED", "baamrane");

  // ------------------------------------------------------------ customer data
  await sessions.cust1.request("POST", "/api/customer/saved", { code_hash: CA1.units[2].hash });
  await sessions.cust2.request("POST", "/api/customer/saved", { code_hash: CA1.units[1].hash });
  await sessions.cust1.request("POST", "/api/reports", {
    code_hash: CA1.units[0].hash,
    message: "Code vu sur deux bouteilles différentes (signalement démo).",
  });
  await sessions.cust2.request("POST", "/api/reports", {
    code_hash: keccak256(toBytes(UNKNOWN_CODE)),
    message: "Étiquette d'une bouteille achetée au marché, code illisible (signalement démo).",
  });
  log("produits enregistrés et signalements créés pour les clients démo");

  // ------------------------------------------------------------ output files
  const written = spec.map((item) => {
    const acc = A[item.key];
    const roleLabel =
      acc.status === "suspended"
        ? "Vendeur (suspendu)"
        : acc.status === "pending"
          ? "Coopérative (en attente)"
          : acc.roleLabel;
    return {
      key: acc.key,
      email: acc.email,
      password: acc.password,
      name: acc.name,
      role: acc.role,
      roleLabel,
      status: acc.status,
      businessName: acc.businessName,
      publicId: acc.publicId || null,
      address: acc.address,
      privateKey: acc.privateKey,
    };
  });
  fs.writeFileSync(path.join(DEMO_DIR, "demo-accounts.json"), JSON.stringify(written, null, 2));

  const codeCards = [
    {
      expected: "UNKNOWN",
      label: "Code inconnu (contrefaçon probable)",
      code: UNKNOWN_CODE,
      note: "Ce code n'existe pas dans le registre.",
    },
    {
      expected: "NOT_ACTIVATED",
      label: "Non activé (résultat suspect)",
      code: codeNotActivated,
      note: `Unité du carton #${CA4.id} encore en stock chez ${A.coop1.name}, jamais reçu par un vendeur.`,
    },
    {
      expected: "ORIGINAL",
      label: "Authentique",
      code: codeOriginal,
      note: `Unité non vendue du carton #${CA1.id} ouvert par ${A.sel1.name}.`,
    },
    {
      expected: "SOLD",
      label: "Déjà vendu + alerte anti-copie",
      code: codeSold,
      note: `Unité vendue par ${A.sel1.name}, vérifiée 4 fois : l'alerte anti-copie est active chez la coopérative.`,
    },
    {
      expected: "BLOCKED",
      label: "Bloqué (litige)",
      code: codeBlocked,
      note: `Carton #${CA3.id} bloqué par un litige (ordre #9).`,
    },
    {
      expected: "CANCELLED",
      label: "Annulé",
      code: codeCancelled,
      note: `Carton #${CM2.id} annulé par ${A.coop3.name} avant toute vente.`,
    },
    {
      expected: "NOT_ACTIVATED",
      label: "Savon noir démo — Non activé (en stock)",
      code: codeSavon,
      note: `Unité du carton #${CSA.id} de savon noir encore en stock chez ${A.coop1.name}.`,
    },
    {
      expected: "BLOCKED",
      label: "Huile de figue de barbarie démo — Bloqué (litige)",
      code: codeFigue,
      note: `Carton #${CFB.id} bloqué par un litige (ordre #10).`,
    },
    {
      expected: "SOLD",
      label: "Dattes Majhoul démo — Déjà vendu",
      code: codeDattesSold,
      note: `Unité vendue par ${A.sel2.name} (carton #${CDA.id}).`,
    },
    {
      expected: "ORIGINAL",
      label: "Dattes Majhoul démo — Authentique (revendue)",
      code: codeDattesResold,
      note: `Unité revendue par ${A.sel2.name} à ${A.sel1.name}, pas encore vendue.`,
    },
    {
      expected: "ORIGINAL",
      label: "Amandes grillées démo — Authentique",
      code: codeAmandes,
      note: `Unité non vendue du carton #${CAM.id} ouvert par ${A.sel1.name}.`,
    },
    {
      expected: "CANCELLED",
      label: "Couscous d'orge démo — Annulé",
      code: codeCouscous,
      note: `Carton #${CCO.id} annulé par ${A.coop3.name} avant toute vente.`,
    },
    {
      expected: "NOT_ACTIVATED",
      label: "Thé à la menthe démo — Non activé (en transit)",
      code: codeThe,
      note: `Unité du carton #${CTH.id} en transit (ordre #13), pas encore reçue par ${A.sel3.name}.`,
    },
    {
      expected: "SOLD",
      label: "Huile d'argan cosmétique démo (Coopérative Tafdna) — Déjà vendu",
      code: codeTafdnaSold,
      note: `Unité vendue par ${A.sel4.name}, carton #${CTF1.id} de ${A.coop4.name}.`,
    },
    {
      expected: "ORIGINAL",
      label: "Huile d'argan cosmétique démo (Coopérative Tafdna) — Authentique",
      code: codeTafdnaOriginal,
      note: `Unité non vendue du carton #${CTF1.id} ouvert par ${A.sel4.name}.`,
    },
    {
      expected: "NOT_ACTIVATED",
      label: "Huile d'olive de montagne démo (Coopérative Aït Baamrane) — Non activé (en transit)",
      code: codeBaamrane,
      note: `Unité du carton #${CAB1.id} en transit (ordre #15), pas encore reçue par ${A.sel5.name}.`,
    },
  ];
  for (const card of codeCards) {
    card.qr = await QRCode.toDataURL(`${SITE_URL}/verifier#${card.code}`, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: "M",
    });
    card.verifyUrl = `${SITE_URL}/verifier#${card.code}`;
  }
  fs.writeFileSync(
    path.join(DEMO_DIR, "codes.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), codes: codeCards }, null, 2),
  );

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MODE DÉMO — codes à tester</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #FEFAE0; color: #283618; font-family: system-ui, sans-serif; line-height: 1.5; }
  h1 { font-size: 1.9rem; margin: 0 0 4px; }
  .banner { display: inline-block; background: #283618; color: #FEFAE0; padding: 4px 12px; font-weight: 700; letter-spacing: .04em; margin-bottom: 14px; }
  p.lead { max-width: 70ch; margin: 0 0 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; margin-top: 20px; }
  .card { background: #fff; border: 2px solid #283618; border-radius: 8px; padding: 16px; box-shadow: 6px 6px 0 #DDA15E; }
  .card h2 { margin: 0 0 2px; font-size: 1.15rem; }
  .expected { display: inline-block; font-family: ui-monospace, monospace; font-size: .8rem; background: #606C38; color: #FEFAE0; padding: 2px 8px; border-radius: 4px; margin-bottom: 8px; }
  .card img { display: block; margin: 10px auto; width: 190px; height: 190px; border: 1px solid #28361833; }
  code { display: block; font-family: ui-monospace, monospace; font-size: 1rem; font-weight: 700; letter-spacing: .06em; background: #FEFAE0; border: 1px dashed #28361866; padding: 8px; text-align: center; user-select: all; word-break: break-all; }
  .note { font-size: .88rem; margin: 8px 0 0; color: #4f5b2f; }
  a { color: #BC6C25; }
  footer { margin-top: 26px; font-size: .85rem; color: #4f5b2f; }
</style>
</head>
<body>
  <div class="banner">MODE DÉMO — données fictives</div>
  <h1>Codes à tester</h1>
  <p class="lead">Ouvrez <a href="${esc(SITE_URL)}/verifier">${esc(SITE_URL)}/verifier</a>, saisissez un code ci-dessous (ou scannez le QR avec un téléphone sur le même réseau). Chaque code donne le résultat attendu indiqué.</p>
  <div class="grid">
${codeCards
  .map(
    (c) => `    <section class="card">
      <h2>${esc(c.label)}</h2>
      <span class="expected">Résultat attendu : ${esc(c.expected)}</span>
      <img src="${c.qr}" alt="QR code pour ${esc(c.code)}">
      <code>${esc(c.code)}</code>
      <p class="note">${esc(c.note)}</p>
      <p><a href="${esc(c.verifyUrl)}">Ouvrir ce code dans le vérificateur →</a></p>
    </section>`,
  )
  .join("\n")}
  </div>
  <footer>Données fictives de démonstration. Généré par scripts/demo-mode.sh — ne pas committer (.demo/ est ignoré).</footer>
</body>
</html>
`;
  fs.writeFileSync(path.join(DEMO_DIR, "CODES.html"), html);

  // Links page: quick-login link for every account + direct verification links.
  const accountLinks = written.map((acc) => ({
    ...acc,
    appUrl: `${SITE_URL}/`,
    loginUrl: `${SITE_URL}/?demo=${encodeURIComponent(acc.key)}`,
  }));
  fs.writeFileSync(
    path.join(DEMO_DIR, "liens.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), siteUrl: SITE_URL, accounts: accountLinks, codes: codeCards.map((c) => ({ label: c.label, expected: c.expected, code: c.code, verifyUrl: c.verifyUrl })) }, null, 2),
  );
  const linksHtml = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MODE DÉMO — comptes et liens</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #FEFAE0; color: #283618; font-family: system-ui, sans-serif; line-height: 1.5; }
  h1 { font-size: 1.9rem; margin: 0 0 4px; }
  .banner { display: inline-block; background: #283618; color: #FEFAE0; padding: 4px 12px; font-weight: 700; letter-spacing: .04em; margin-bottom: 14px; }
  p.lead { max-width: 74ch; margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-top: 18px; background: #fff; border: 2px solid #283618; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #28361833; text-align: left; font-size: .92rem; vertical-align: top; }
  th { background: #283618; color: #FEFAE0; font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; }
  td code { font-family: ui-monospace, monospace; font-size: .82rem; word-break: break-all; }
  a.btn { display: inline-block; background: #BC6C25; color: #fff; text-decoration: none; font-weight: 700; padding: 5px 12px; border-radius: 6px; white-space: nowrap; }
  a { color: #BC6C25; }
  .links { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin-top: 14px; }
  .link-card { background: #fff; border: 2px solid #283618; border-radius: 8px; padding: 12px; box-shadow: 4px 4px 0 #DDA15E; }
  .link-card b { display: block; }
  .links .expected { font-family: ui-monospace, monospace; font-size: .78rem; color: #4f5b2f; }
  footer { margin-top: 26px; font-size: .85rem; color: #4f5b2f; }
</style>
</head>
<body>
  <div class="banner">MODE DÉMO — données fictives</div>
  <h1>Comptes et liens</h1>
  <p class="lead">Application : <a href="${esc(SITE_URL)}">${esc(SITE_URL)}</a>. Le lien « Ouvrir » connecte directement le compte choisi avec son portefeuille Anvil de test (même chose que le panneau Démo). Chaque compte a aussi un vrai mot de passe : bouton « Espace acteur » → « Se connecter » → e-mail + mot de passe. Les noms des nouveaux acteurs ressemblent à des noms réels, mais tout est fictif.</p>
  <table>
    <thead><tr><th>Compte</th><th>Rôle</th><th>Identifiant</th><th>E-mail</th><th>Mot de passe</th><th>Portefeuille</th><th>Lien</th></tr></thead>
    <tbody>
${accountLinks
  .map(
    (acc) => `      <tr><td><b>${esc(acc.name)}</b></td><td>${esc(acc.roleLabel)}</td><td>${esc(acc.publicId || "—")}</td><td><code>${esc(acc.email)}</code></td><td><code>${esc(acc.password)}</code></td><td><code>${esc(acc.address)}</code></td><td><a class="btn" href="${esc(acc.loginUrl)}">Ouvrir</a></td></tr>`,
  )
  .join("\n")}
    </tbody>
  </table>
  <h2>Liens de vérification</h2>
  <div class="links">
${codeCards
  .map(
    (c) => `    <div class="link-card"><b>${esc(c.label)}</b><span class="expected">Résultat attendu : ${esc(c.expected)}</span><p><a href="${esc(c.verifyUrl)}">Ouvrir dans le vérificateur →</a></p></div>`,
  )
  .join("\n")}
  </div>
  <footer>Données fictives de démonstration. Généré par scripts/demo-mode.sh — ne pas committer (.demo/ est ignoré).</footer>
</body>
</html>
`;
  fs.writeFileSync(path.join(DEMO_DIR, "LIENS.html"), linksHtml);
  fs.writeFileSync(path.join(DEMO_DIR, "seed.done"), new Date().toISOString());
  console.log(
    `\nSeed démo terminé : ${written.length} comptes, ${cartonSeq} cartons, ${orderSeq} commandes, ${checks.length} codes vérifiés.`,
  );
  console.log(`  Comptes : ${path.join(DEMO_DIR, "demo-accounts.json")}`);
  console.log(`  Codes   : ${path.join(DEMO_DIR, "CODES.html")}`);
  console.log(`  Liens   : ${path.join(DEMO_DIR, "LIENS.html")}`);
}

main().catch((err) => {
  console.error("SEED ERROR:", err?.message || err);
  if (err?.stack) console.error(err.stack);
  process.exit(1);
});
