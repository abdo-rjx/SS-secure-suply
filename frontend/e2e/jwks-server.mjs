// Local test JWKS server used only by the Playwright E2E tests.
// Serves the public half of e2e/fixtures/test-rsa-key.pem.
import http from "node:http";
import fs from "node:fs";
import { createPublicKey } from "node:crypto";
import { fileURLToPath } from "node:url";

const pem = fs.readFileSync(fileURLToPath(new URL("./fixtures/test-rsa-key.pem", import.meta.url)));
const jwk = createPublicKey(pem).export({ format: "jwk" });
const body = JSON.stringify({
  keys: [
    {
      kty: "RSA",
      kid: "test-key",
      use: "sig",
      alg: "RS256",
      n: jwk.n,
      e: jwk.e,
    },
  ],
});
const port = Number(process.env.JWKS_PORT || 18082);
const server = http.createServer((req, res) => {
  if (req.url === "/.well-known/jwks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(body);
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});
server.listen(port, "127.0.0.1", () => {
  console.log(`test jwks listening on http://127.0.0.1:${port}/.well-known/jwks.json`);
});
