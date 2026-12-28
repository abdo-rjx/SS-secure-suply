// Local DEMO token signer + demo account directory. Listens on 127.0.0.1 only.
// Reuses the Playwright test RSA key (frontend/e2e/fixtures/test-rsa-key.pem) to
// issue Google-shaped ID tokens accepted by the LOCAL backend (test JWKS).
// It is started by scripts/demo-mode.sh and is never used in production.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createSign } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = Number(process.env.SIGNER_PORT || 18093);
const CLIENT_ID = process.env.DEMO_GOOGLE_CLIENT_ID || "demo-client-id.apps.googleusercontent.com";
const SPEC_FILE = process.env.DEMO_ACCOUNTS_SPEC || path.join(ROOT, "scripts/demo/accounts.json");
const ACCOUNTS_FILE = process.env.DEMO_ACCOUNTS_FILE || path.join(ROOT, ".demo/demo-accounts.json");
const KEY_FILE = path.join(ROOT, "frontend/e2e/fixtures/test-rsa-key.pem");

const keyPem = fs.readFileSync(KEY_FILE);
const spec = JSON.parse(fs.readFileSync(SPEC_FILE, "utf8"));

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

function signToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-key" }));
  const payload = b64url(
    JSON.stringify({
      iss: "https://accounts.google.com",
      aud: CLIENT_ID,
      sub: `demo-sub-${account.key}`,
      email: account.email,
      email_verified: true,
      name: account.name,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  return `${header}.${payload}.${signer.sign(keyPem).toString("base64url")}`;
}

function cors(res, origin) {
  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Vary", "Origin");
}

function json(res, status, body, origin) {
  cors(res, origin);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  if (req.method === "OPTIONS") {
    cors(res, origin);
    res.writeHead(204);
    res.end();
    return;
  }
  if (url.pathname === "/token") {
    const email = (url.searchParams.get("email") || "").trim().toLowerCase();
    const account = spec.find((a) => a.email === email);
    if (!account) {
      json(res, 404, { error: "unknown_demo_account" }, origin);
      return;
    }
    json(res, 200, { id_token: signToken(account) }, origin);
    return;
  }
  if (url.pathname === "/accounts") {
    let accounts = null;
    try {
      accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
    } catch {
      json(res, 503, { error: "demo_seed_not_ready" }, origin);
      return;
    }
    // Only accounts created by the seed, with the public panel fields.
    const list = accounts.map((a) => ({
      key: a.key,
      email: a.email,
      name: a.name,
      role: a.role,
      roleLabel: a.roleLabel,
      status: a.status,
      businessName: a.businessName || a.name,
      address: a.address,
      privateKey: a.privateKey,
      password: a.password || null,
    }));
    json(res, 200, { accounts: list }, origin);
    return;
  }
  json(res, 404, { error: "not_found" }, origin);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`demo signer listening on http://127.0.0.1:${PORT} (127.0.0.1 only)`);
});
