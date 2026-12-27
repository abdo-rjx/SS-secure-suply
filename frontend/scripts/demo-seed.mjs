// DEMO MODE seed (local only). Creates @demo.test accounts and fake data through
// the REAL API (Google-shaped tokens signed by the local test signer, wallet
// linking with real signatures) and REAL Anvil transactions. It never inserts
// chain data into the database by hand.
//
// Run by scripts/demo-mode.sh. Writes:
//   .demo/demo-accounts.json  (accounts + demo wallets for the "Démo" panel)
//   .demo/CODES.html          (codes + QR + expected verification result)
//   .demo/codes.json          (same, machine readable)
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

  async function loginAs(key) {
    const acc = A[key];
    const s = new Session();
    const res = await fetch(`${SIGNER}/token?email=${encodeURIComponent(acc.email)}`);
    if (!res.ok) throw new Error(`signer token for ${acc.email} -> ${res.status}`);
    const { id_token } = await res.json();
    const me = await s.request("POST", "/api/auth/google", { id_token }, { noCsrf: true });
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
  log("Admin login");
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

  // ------------------------------------------------------------ verifications
  log("attente de l'indexeur…");
  await new Promise((r) => setTimeout(r, 2500));

  const UNKNOWN_CODE = "00000000000000000000000000";
  const codeNotActivated = CA4.units[0].code;
  const codeOriginal = CA1.units[2].code;
  const codeSold = CA1.units[0].code;
  const codeBlocked = CA3.units[0].code;
  const codeCancelled = CM2.units[0].code;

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
    </section>`,
  )
  .join("\n")}
  </div>
  <footer>Données fictives de démonstration. Généré par scripts/demo-mode.sh — ne pas committer (.demo/ est ignoré).</footer>
</body>
</html>
`;
  fs.writeFileSync(path.join(DEMO_DIR, "CODES.html"), html);
  fs.writeFileSync(path.join(DEMO_DIR, "seed.done"), new Date().toISOString());
  console.log(
    `\nSeed démo terminé : ${written.length} comptes, ${cartonSeq} cartons, ${orderSeq} commandes, ${checks.length} codes vérifiés.`,
  );
  console.log(`  Comptes : ${path.join(DEMO_DIR, "demo-accounts.json")}`);
  console.log(`  Codes   : ${path.join(DEMO_DIR, "CODES.html")}`);
}

main().catch((err) => {
  console.error("SEED ERROR:", err?.message || err);
  if (err?.stack) console.error(err.stack);
  process.exit(1);
});
