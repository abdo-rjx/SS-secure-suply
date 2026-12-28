// Seed the NORMAL local database (no demo mode, no demo banner, no demo panel).
// Run by scripts/seed-real.sh while the normal stack (scripts/dev.sh) is up.
//
// Accounts are created through POST /api/auth/signup (Argon2id passwords), then
// logged in through POST /api/auth/login. Wallets are linked by signing the real
// EIP-4361 nonce message. Products, cartons, orders and disputes go through the
// real API and real Anvil transactions signed by the user accounts. The admin
// account was created by scripts/create-admin.sh and logs in by password.
//
// Writes:
//   .dev/ACCOUNTS.md               (gitignored) accounts, passwords, Anvil keys, codes
//   .dev/seed-real-accounts.json   (gitignored) machine-readable accounts for Playwright
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
const API = (process.env.API_URL || "http://127.0.0.1:8080").replace(/\/$/, "");
const RPC = process.env.RPC_URL || "http://127.0.0.1:8545";
const CONTRACT = process.env.CONTRACT_ADDRESS;
const SITE_URL = (process.env.SITE_URL || "http://localhost:5173").replace(/\/$/, "");
const DEV_DIR = process.env.DEV_DIR || path.join(ROOT, ".dev");
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const MNEMONIC = "test test test test test test test test test test test junk";
const ROLE_ENUM = { cooperative: 1, transporter: 2, seller: 3 };

if (!CONTRACT) throw new Error("CONTRACT_ADDRESS is required");
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");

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

function randomPassword() {
  let out = "";
  while (out.length < 20) out += crypto.randomBytes(15).toString("base64url");
  return out.slice(0, 20);
}

const ACCOUNT_SPEC = [
  {
    key: "coop1",
    index: 1,
    role: "cooperative",
    roleLabel: "Coopérative",
    name: "Coopérative Tafdna",
    businessName: "Coopérative Tafdna",
    email: "tafdna@example.com",
  },
  {
    key: "coop2",
    index: 2,
    role: "cooperative",
    roleLabel: "Coopérative",
    name: "Coopérative Aït Baamrane",
    businessName: "Coopérative Aït Baamrane",
    email: "ait-baamrane@example.com",
  },
  {
    key: "trn1",
    index: 3,
    role: "transporter",
    roleLabel: "Transporteur",
    name: "Atlas Fret Express",
    businessName: "Atlas Fret Express",
    email: "atlas-fret@example.com",
  },
  {
    key: "trn2",
    index: 4,
    role: "transporter",
    roleLabel: "Transporteur",
    name: "Souss Logistique",
    businessName: "Souss Logistique",
    email: "souss-logistique@example.com",
  },
  {
    key: "sel1",
    index: 5,
    role: "seller",
    roleLabel: "Vendeur",
    name: "Boutique Argana",
    businessName: "Boutique Argana",
    email: "boutique-argana@example.com",
  },
  {
    key: "sel2",
    index: 6,
    role: "seller",
    roleLabel: "Vendeur",
    name: "Maison des Épices",
    businessName: "Maison des Épices",
    email: "maison-epices@example.com",
  },
  {
    key: "client1",
    index: 7,
    role: "client",
    roleLabel: "Client",
    name: "Salma Bennani",
    businessName: "Salma Bennani",
    email: "salma.bennani@example.com",
  },
  {
    key: "client2",
    index: 8,
    role: "client",
    roleLabel: "Client",
    name: "Youssef El Amrani",
    businessName: "Youssef El Amrani",
    email: "youssef.elamrani@example.com",
  },
];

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
  async request(method, p, body) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET" && this.csrf) headers["x-csrf-token"] = this.csrf;
    const res = await fetch(API + p, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of setCookies) {
      const pair = c.split(";")[0];
      if (pair.startsWith("sid=")) this.cookie = pair;
      if (pair.startsWith("csrf=")) this.csrf = pair.split("=")[1];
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
    if (data && data.csrf_token) this.csrf = data.csrf_token;
    return data;
  }
}

async function loginWithPassword(email, password) {
  const s = new Session();
  const me = await s.request("POST", "/api/auth/login", { email, password });
  s.me = me;
  return s;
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
  fs.mkdirSync(DEV_DIR, { recursive: true });
  const A = {};

  for (const item of ACCOUNT_SPEC) {
    const hd = mnemonicToAccount(MNEMONIC, { addressIndex: item.index });
    const privateKey = `0x${Buffer.from(hd.getHdKey().privateKey).toString("hex")}`;
    A[item.key] = {
      ...item,
      password: randomPassword(),
      address: hd.address,
      privateKey,
      account: hd,
      wallet: createWalletClient({ account: hd, chain, transport: http(RPC) }),
      status: "client",
      publicId: null,
    };
  }
  const adminHd = mnemonicToAccount(MNEMONIC, { addressIndex: 0 });
  const adminAcc = {
    key: "admin",
    index: 0,
    role: "admin",
    roleLabel: "Administrateur",
    name: "Administrateur",
    businessName: "Administrateur",
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    address: adminHd.address,
    privateKey: `0x${Buffer.from(adminHd.getHdKey().privateKey).toString("hex")}`,
    account: adminHd,
    wallet: createWalletClient({ account: adminHd, chain, transport: http(RPC) }),
  };
  A.admin = adminAcc;

  // ------------------------------------------------------------ admin login
  log(`Admin password login (${ADMIN_EMAIL})`);
  const admin = await loginWithPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
  if (!admin.me.is_admin) throw new Error("Admin account is not recognized as admin");
  const sessions = { admin };

  // ------------------------------------------------------------ signup + login + link + onboard
  async function createAccount(key) {
    const acc = A[key];
    const signup = new Session();
    const created = await signup.request("POST", "/api/auth/signup", {
      name: acc.name,
      email: acc.email,
      password: acc.password,
    });
    if (created.actor !== null || created.is_admin !== false) {
      throw new Error(`new account ${key} must be a simple client`);
    }
    // Prove the password works through the real login route.
    const s = await loginWithPassword(acc.email, acc.password);
    if (s.me.user.id !== created.user.id) throw new Error(`login mismatch for ${key}`);
    sessions[key] = s;
    acc.userId = s.me.user.id;
    log(`account created + password login: ${acc.email} (${acc.roleLabel})`);
    return s;
  }

  async function linkWallet(s, acc) {
    const nonce = await s.request("POST", "/api/wallet/nonce", { address: acc.address });
    const signature = await acc.account.signMessage({ message: nonce.message });
    await s.request("POST", "/api/wallet/verify", { address: acc.address, signature });
  }

  async function onboardActor(key) {
    const acc = A[key];
    const s = sessions[key];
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
    log(
      `actor approved: ${acc.businessName} (${acc.roleLabel} ${approved.public_id}) tx ${txHash.slice(0, 12)}…`,
    );
  }

  for (const key of ["coop1", "coop2", "trn1", "trn2", "sel1", "sel2"]) {
    await createAccount(key);
  }
  for (const key of ["client1", "client2"]) {
    await createAccount(key);
    log(`client ready: ${A[key].name}`);
  }
  for (const key of ["coop1", "coop2", "trn1", "trn2", "sel1", "sel2"]) {
    await onboardActor(key);
  }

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
    "Huile d'argan pressée à froid à partir d'amandes récoltées à la main autour d'Essaouira. Une production artisanale de la coopérative Tafdna, en petites séries, sans additif ni raffinage. Bouteille en verre ambré, à conserver à l'abri de la lumière.",
    "Essaouira",
  );
  const P_OL = await createProduct(
    "coop1",
    "Huile d'olive démo",
    "Huile d'olive vierge extra issue d'olives cueillies à la main dans la région de Meknès et pressées à froid le jour même. Son goût fruité et légèrement poivré accompagne les salades, le pain et les plats mijotés.",
    "Meknès",
  );
  const P_SA = await createProduct(
    "coop2",
    "Safran démo",
    "Safran en fils rouges récolté à l'aube dans la région de Taliouine, séché puis conditionné à la main par la coopérative Aït Baamrane. Un arôme puissant et une couleur intense pour les plats, les pâtisseries et les infusions.",
    "Taliouine",
  );
  const P_MI = await createProduct(
    "coop2",
    "Miel démo",
    "Miel toutes fleurs récolté au printemps dans le Moyen Atlas autour d'Ifrane. Non chauffé et non filtré finement, il garde les arômes des plantes sauvages de la montagne. Pot en verre de 500 g.",
    "Ifrane",
  );

  // ------------------------------------------------------------ chain actions
  let cartonSeq = 0;
  let orderSeq = 0;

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
    log(`carton #${carton.id} ${product.name} (${count} unités) créé par ${A[coopKey].businessName}`);
    return carton;
  }

  async function newOrder(sellerKey, senderKey, transporterKey, qty = 1) {
    await sendTx(A[sellerKey], "createOrder", [
      A[senderKey].address,
      A[transporterKey].address,
      qty,
    ]);
    orderSeq += 1;
    return orderSeq;
  }

  const CA1 = await newCarton("coop1", P_AR, 3, "argan-vente");
  const CA2 = await newCarton("coop1", P_AR, 2, "argan-pret");
  const CA3 = await newCarton("coop1", P_AR, 2, "argan-litige");
  const CA4 = await newCarton("coop1", P_AR, 2, "argan-stock");
  const CO1 = await newCarton("coop1", P_OL, 2, "olive-stock");
  const CS1 = await newCarton("coop2", P_SA, 2, "safran-accepte");
  const CS2 = await newCarton("coop2", P_SA, 2, "safran-livraison");
  const CS3 = await newCarton("coop2", P_SA, 2, "safran-stock");
  const CM1 = await newCarton("coop2", P_MI, 2, "miel-transit");
  const CM2 = await newCarton("coop2", P_MI, 2, "miel-annule");

  // Order #1 Requested
  await newOrder("sel2", "coop2", "trn1", 1);
  log(`ordre #${orderSeq} Demandée`);

  // Order #2 Rejected
  {
    const id = await newOrder("sel1", "coop1", "trn1", 1);
    await sendTx(A.coop1, "rejectOrder", [id]);
    log(`ordre #${id} Refusée`);
  }

  // Order #3 Cancelled by buyer
  {
    const id = await newOrder("sel2", "coop1", "trn2", 1);
    await sendTx(A.sel2, "cancelOrder", [id]);
    log(`ordre #${id} Annulée`);
  }

  // Order #4 Accepted (safran carton CS1 -> Reserved)
  {
    const id = await newOrder("sel2", "coop2", "trn2", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CS1.id)]]);
    log(`ordre #${id} Acceptée`);
  }

  // Order #5 ReadyForPickup (argan carton CA2 -> Reserved)
  {
    const id = await newOrder("sel1", "coop1", "trn1", 1);
    await sendTx(A.coop1, "acceptOrder", [id, [BigInt(CA2.id)]]);
    await sendTx(A.coop1, "releaseToTransporter", [id]);
    log(`ordre #${id} Prêt pour enlèvement`);
  }

  // Order #6 InTransit (miel carton CM1)
  {
    const id = await newOrder("sel2", "coop2", "trn2", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CM1.id)]]);
    await sendTx(A.coop2, "releaseToTransporter", [id]);
    await sendTx(A.trn2, "confirmPickup", [id]);
    await sendTx(A.trn2, "addStep", [id, "Transport", "Ifrane → Casablanca"]);
    log(`ordre #${id} En transit`);
  }

  // Order #7 AwaitingReception (safran carton CS2)
  {
    const id = await newOrder("sel1", "coop2", "trn1", 1);
    await sendTx(A.coop2, "acceptOrder", [id, [BigInt(CS2.id)]]);
    await sendTx(A.coop2, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Contrôle qualité", "Taliouine"]);
    await sendTx(A.trn1, "confirmDelivery", [id]);
    log(`ordre #${id} En attente de réception`);
  }

  // Order #8 Completed (argan carton CA1), opened, units sold and resold.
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
    log(`carton #${CA1.id} ouvert par ${A.sel1.businessName}`);
    // Unit 1: sold by sel1.
    await sendTx(A.sel1, "markSold", [CA1.units[0].hash]);
    // Unit 2: resold to sel2, then sold by sel2.
    await sendTx(A.sel1, "offerUnit", [CA1.units[1].hash, A.sel2.address]);
    await sendTx(A.sel2, "acceptUnit", [CA1.units[1].hash]);
    await sendTx(A.sel2, "markSold", [CA1.units[1].hash]);
    // Unit 3: unsold, still owned by sel1.
    log("unités 1 et 2 vendues (unité 2 revendue à Maison des Épices), unité 3 non vendue");
  }

  // Order #9 Disputed (argan carton CA3 -> Blocked)
  {
    const id = await newOrder("sel2", "coop1", "trn1", 1);
    await sendTx(A.coop1, "acceptOrder", [id, [BigInt(CA3.id)]]);
    await sendTx(A.coop1, "releaseToTransporter", [id]);
    await sendTx(A.trn1, "confirmPickup", [id]);
    await sendTx(A.trn1, "addStep", [id, "Transport", "Essaouira → Rabat"]);
    await sendTx(
      A.sel2,
      "reportProblem",
      [id, keccak256(toBytes("Emballage abîmé et une bouteille manquante à la réception"))],
    );
    log(`ordre #${id} Litige (carton #${CA3.id} bloqué)`);
  }

  // Cancelled carton CM2.
  await sendTx(A.coop2, "cancelCarton", [BigInt(CM2.id)]);
  log(`carton #${CM2.id} annulé`);

  // ------------------------------------------------------------ customer data
  await sessions.client1.request("POST", "/api/customer/saved", {
    code_hash: CA1.units[2].hash,
  });
  await sessions.client1.request("POST", "/api/customer/saved", {
    code_hash: CA1.units[0].hash,
  });
  await sessions.client2.request("POST", "/api/customer/saved", {
    code_hash: CA1.units[1].hash,
  });
  await sessions.client2.request("POST", "/api/reports", {
    code_hash: CA1.units[0].hash,
    message: "Même code vu sur deux bouteilles différentes au marché de Casablanca.",
  });
  log("produits enregistrés et signalement créés pour les clients");

  // ------------------------------------------------------------ verification checks
  log("attente de l'indexeur…");
  await new Promise((r) => setTimeout(r, 3500));

  const UNKNOWN_CODE = "00000000000000000000000000";
  const codeOriginal = CA1.units[2].code;
  const codeSold = CA1.units[0].code;
  const codeSoldResale = CA1.units[1].code;
  const codeNotActivated = CA4.units[0].code;
  const codeBlocked = CA3.units[0].code;
  const codeCancelled = CM2.units[0].code;

  const checks = [];
  async function expectVerify(label, code, expected, scanPrefix) {
    let last = null;
    for (let attempt = 0; attempt < 20; attempt++) {
      last = await verifyCode(code, `real-seed-${scanPrefix}-${Date.now()}`);
      if (last.result === expected) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!last || last.result !== expected) {
      throw new Error(`verify ${label}: expected ${expected}, got ${last && last.result}`);
    }
    checks.push({ label, code, expected, result: last.result });
    log(`vérification ${label}: ${last.result}`);
    return last;
  }

  await expectVerify("UNKNOWN", UNKNOWN_CODE, "UNKNOWN", "unknown");
  await expectVerify("NOT_ACTIVATED", codeNotActivated, "NOT_ACTIVATED", "notactivated");
  await expectVerify("ORIGINAL", codeOriginal, "ORIGINAL", "original");
  const soldRes = await expectVerify("SOLD", codeSold, "SOLD", "sold");
  await expectVerify("SOLD (revente)", codeSoldResale, "SOLD", "sold-resale");
  await expectVerify("BLOCKED", codeBlocked, "BLOCKED", "blocked");
  await expectVerify("CANCELLED", codeCancelled, "CANCELLED", "cancelled");

  // The history must come from the indexer (complete timeline for the sold unit).
  let soldHistory = soldRes.history || [];
  for (let attempt = 0; attempt < 20 && soldHistory.length < 3; attempt++) {
    await new Promise((r) => setTimeout(r, 500));
    soldHistory = (await verifyCode(codeSold, `real-seed-history-${Date.now()}`)).history || [];
  }
  if (soldHistory.length < 3) {
    throw new Error(`indexer history incomplete for sold unit (${soldHistory.length} entries)`);
  }
  const historyActions = soldHistory.map((h) => h.action);
  for (const expectedAction of ["CARTON_CREATED", "CARTON_OPENED", "UNIT_SOLD"]) {
    if (!historyActions.includes(expectedAction)) {
      throw new Error(`history of sold unit misses ${expectedAction}: ${historyActions.join(", ")}`);
    }
  }
  log(`historique complet indexé (${soldHistory.length} entrées pour l'unité vendue)`);

  // ------------------------------------------------------------ output for Playwright
  const outputAccounts = [];
  const mdRows = [];
  for (const acc of [adminAcc, ...ACCOUNT_SPEC.map((item) => A[item.key])]) {
    outputAccounts.push({
      key: acc.key,
      email: acc.email,
      password: acc.password,
      role: acc.role,
      roleLabel: acc.roleLabel,
      name: acc.name,
      businessName: acc.businessName,
      publicId: acc.publicId || null,
      index: acc.index,
      address: acc.address,
      privateKey: acc.privateKey,
    });
    mdRows.push(
      `| ${acc.roleLabel} | ${acc.businessName} | \`${acc.email}\` | \`${acc.password}\` | ${acc.publicId || "—"} | Compte ${acc.index} | \`${acc.address}\` | \`${acc.privateKey}\` |`,
    );
  }
  fs.writeFileSync(
    path.join(DEV_DIR, "seed-real-accounts.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), accounts: outputAccounts }, null, 2),
  );

  const codeRows = [
    ["Code inconnu (contrefaçon probable)", UNKNOWN_CODE, "UNKNOWN", "N'existe pas dans le registre."],
    [
      "Unité non activée",
      codeNotActivated,
      "NOT_ACTIVATED",
      `Carton #${CA4.id} encore en stock chez Coopérative Tafdna, jamais reçu par un vendeur.`,
    ],
    [
      "Unité authentique non vendue",
      codeOriginal,
      "ORIGINAL",
      `Carton #${CA1.id} ouvert par Boutique Argana.`,
    ],
    [
      "Unité vendue",
      codeSold,
      "SOLD",
      `Vendue par Boutique Argana (carton #${CA1.id}).`,
    ],
    [
      "Unité revendue puis vendue",
      codeSoldResale,
      "SOLD",
      `Revendue à Maison des Épices puis vendue (carton #${CA1.id}).`,
    ],
    [
      "Carton bloqué par un litige",
      codeBlocked,
      "BLOCKED",
      `Carton #${CA3.id}, litige sur l'ordre #9.`,
    ],
    [
      "Carton annulé",
      codeCancelled,
      "CANCELLED",
      `Carton #${CM2.id} annulé par Coopérative Aït Baamrane.`,
    ],
  ];

  const md = `# Comptes de test — base normale (hors mode démo)

Généré par \`bash scripts/seed-real.sh\` le ${new Date().toISOString()}.
Fichier dans \`.dev/\` (ignoré par git). Aucun bandeau ni panneau démo : le mode démo reste séparé dans \`.demo/\`.

> Les clés privées ci-dessous sont les comptes de test publics d'Anvil (chaîne locale 31337 uniquement).
> Ne les utilisez jamais sur un vrai réseau.

## Connexion

Ouvrir ${SITE_URL}, cliquer « Espace acteur », puis « Se connecter » avec l'e-mail et le mot de passe.
L'admin peut aussi se connecter avec Google si \`GOOGLE_CLIENT_ID\` est configuré et que l'e-mail est vérifié.

Le compte admin a été créé depuis le terminal avec \`bash scripts/create-admin.sh\` (mot de passe Argon2id, saisi masqué ou généré par ce script). Le formulaire « Créer un compte » refuse \`ADMIN_EMAIL\`.
Pour changer un mot de passe : \`bash scripts/reset-password.sh email@example.com\`.

## Comptes

| Rôle | Nom / activité | E-mail | Mot de passe | ID public | Compte Anvil (MetaMask) | Adresse | Clé privée à importer |
| --- | --- | --- | --- | --- | --- | --- | --- |
${mdRows.join("\n")}

Comptes MetaMask à importer : l'admin est le Compte 0 (propriétaire du contrat), chaque acteur et client utilise son compte Anvil indiqué. Les adresses de test viennent de la phrase mnémonique Anvil standard.

## Codes à tester (page /verifier)

| Cas | Code | Résultat attendu | Note |
| --- | --- | --- | --- |
${codeRows.map(([label, code, expected, note]) => `| ${label} | \`${code}\` | **${expected}** | ${note} |`).join("\n")}

Vérifié par le seed via \`POST /api/verify\` : ${checks.map((c) => `${c.label}=${c.result}`).join(", ")}.

## Données créées

- 4 fiches produits : Huile d'argan démo, Huile d'olive démo (Coopérative Tafdna), Safran démo, Miel démo (Coopérative Aït Baamrane), avec descriptions en français. Noms identiques au seed démo.
- ${cartonSeq} cartons dans tous les états (en stock, réservé, en transit, ouvert, bloqué, annulé) et ${orderSeq} ordres dans tous les états (Demandée, Refusée, Annulée, Acceptée, Prêt pour enlèvement, En transit, En attente de réception, Terminée, Litige).
- 2 unités vendues (dont une revendue entre vendeurs), 1 litige, historique indexé complet.
- 2 produits enregistrés et 1 signalement par les clients.
`;

  fs.writeFileSync(path.join(DEV_DIR, "ACCOUNTS.md"), md);
  console.log(
    `\nSeed réel terminé : ${outputAccounts.length} comptes (admin + 8), ${cartonSeq} cartons, ${orderSeq} ordres, ${checks.length} codes vérifiés.`,
  );
  console.log(`  Comptes : ${path.join(DEV_DIR, "ACCOUNTS.md")}`);
  console.log("  Mode normal : aucun bandeau ni panneau démo.");
}

main().catch((err) => {
  console.error("SEED ERROR:", err?.message || err);
  if (err?.stack) console.error(err.stack);
  process.exit(1);
});
