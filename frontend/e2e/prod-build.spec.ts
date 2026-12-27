import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Safety test: a PRODUCTION build (no VITE_DEMO_MODE) must contain no demo panel,
// no test key and no test wallet. It builds frontend/ and searches dist/.
const FRONTEND = path.resolve(process.cwd());
const DIST = path.join(FRONTEND, "dist");

const FORBIDDEN_IN_PROD = [
  "MODE DÉMO",
  "données fictives",
  "VITE_DEMO_MODE",
  "VITE_DEMO_SIGNER_URL",
  "demo.test",
  "@demo.test",
  "demo-accounts",
  "demo-signer",
  "Ouvrir le panneau Démo",
  "Panneau Démo",
  "test-rsa-key",
  "PRIVATE KEY",
  // Anvil test wallets (admin + 4 first accounts).
  "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "18093",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

test("production build contains no demo panel, test key or test wallet", async () => {
  test.setTimeout(180_000);
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VITE_DEMO_MODE;
  delete env.VITE_DEMO_SIGNER_URL;
  env.NODE_ENV = "production";
  execFileSync(path.join(FRONTEND, "node_modules/.bin/vite"), ["build"], {
    cwd: FRONTEND,
    env,
    stdio: "pipe",
  });

  expect(fs.existsSync(DIST)).toBe(true);
  const files = walk(DIST).filter((f) => /\.(js|mjs|css|html|json|txt|map)$/.test(f));
  expect(files.length).toBeGreaterThan(0);

  const hits: string[] = [];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const marker of FORBIDDEN_IN_PROD) {
      if (text.includes(marker)) hits.push(`${path.relative(DIST, file)}: ${marker}`);
    }
  }
  // No demo chunk was emitted either.
  const demoFiles = walk(DIST).filter((f) => /demo/i.test(path.relative(DIST, f)));
  expect(demoFiles, `demo files in dist: ${demoFiles.join(", ")}`).toEqual([]);
  expect(hits, hits.join("\n")).toEqual([]);
});
