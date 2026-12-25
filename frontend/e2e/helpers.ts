import type { Browser, BrowserContext, Page } from "@playwright/test";
import { createSign } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createWalletClient,
  decodeErrorResult,
  defineChain,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

export const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:5173";
export const RPC_URL = process.env.E2E_RPC_URL || "http://127.0.0.1:18546";
export const CONTRACT_ADDRESS = (process.env.E2E_CONTRACT_ADDRESS || "") as Address;
export const GOOGLE_CLIENT_ID =
  process.env.E2E_GOOGLE_CLIENT_ID || "test-client-id.apps.googleusercontent.com";
export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "admin@test.local";
const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOTS_DIR || path.resolve(process.cwd(), "../docs/screenshots");

// Public Anvil default keys (local test chain only).
export const KEYS = {
  admin: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex,
  coop: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex,
  transporter: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as Hex,
  seller: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6" as Hex,
} as const;

export const ADDRESSES = {
  admin: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  coop: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  transporter: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  seller: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
} as const;

export interface TestUser {
  email: string;
  name: string;
  sub: string;
  privateKey: Hex;
}

const keyPem = fs.readFileSync(
  fileURLToPath(new URL("./fixtures/test-rsa-key.pem", import.meta.url)),
);

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64url");
}

/** Locally sign a Google-shaped ID token with the test RSA key. Test only. */
export function googleToken(user: TestUser): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-key" }));
  const payload = b64url(
    JSON.stringify({
      iss: "https://accounts.google.com",
      aud: GOOGLE_CLIENT_ID,
      sub: user.sub,
      email: user.email,
      email_verified: true,
      name: user.name,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  signer.end();
  return `${header}.${payload}.${signer.sign(keyPem).toString("base64url")}`;
}

/** Fake Google Identity Services script: renders a button that returns the test token. */
function fakeGisScript(token: string): string {
  return `(() => {
    const token = ${JSON.stringify(token)};
    window.google = { accounts: { id: {
      initialize(cfg) { window.__googleCallback = cfg && cfg.callback; },
      renderButton(el) {
        el.innerHTML = "";
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("data-testid", "google-signin");
        b.textContent = "Se connecter avec Google (test)";
        b.style.cssText = "min-height:42px;padding:0 18px;border-radius:999px;border:1px solid #0B1F1A;background:#fff;color:#0B1F1A;font:500 14px Inter,sans-serif;cursor:pointer;";
        b.addEventListener("click", () => {
          if (window.__googleCallback) window.__googleCallback({ credential: token });
        });
        el.appendChild(b);
      },
      disableAutoSelect() {},
    } } };
  })();`;
}

/** Injected EIP-1193 provider that forwards every call to the Node test wallet. */
function providerInit() {
  const listeners: Record<string, Set<(arg: unknown) => void>> = {};
  const provider: any = {
    isMetaMask: true,
    isConnected: () => true,
    on(event: string, handler: (arg: unknown) => void) {
      (listeners[event] ||= new Set()).add(handler);
      return provider;
    },
    removeListener(event: string, handler: (arg: unknown) => void) {
      listeners[event]?.delete(handler);
      return provider;
    },
    async request(args: { method: string; params?: unknown[] }) {
      const res = await (window as any).__walletRpc(args.method, args.params || []);
      if (res && res.ok) return res.result;
      const err: any = new Error(res?.error?.message || "wallet error");
      err.code = res?.error?.code ?? -32603;
      if (res?.error?.name) err.name = res.error.name;
      if (res?.error?.data) err.data = res.error.data;
      throw err;
    },
  };
  Object.defineProperty(window, "ethereum", { value: provider, configurable: true });
}

const anvilChain = defineChain({
  id: 31337,
  name: "Anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

function loadErrorAbi(): Abi {
  try {
    const artifactPath = path.resolve(
      process.cwd(),
      "../contracts/out/Traceability.sol/Traceability.json",
    );
    const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
    return (artifact.abi as Abi).filter((item: any) => item.type === "error");
  } catch {
    return [];
  }
}

const ERROR_ABI = loadErrorAbi();

async function rpc(method: string, params: unknown[]): Promise<any> {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return res.json();
}

/** Local MetaMask stand-in: keeps a private key in Node and signs/broadcasts requests. */
export class TestWallet {
  account: PrivateKeyAccount;
  rejectNext = false;

  constructor(privateKey: Hex) {
    this.account = privateKeyToAccount(privateKey);
  }

  setPrivateKey(privateKey: Hex) {
    this.account = privateKeyToAccount(privateKey);
  }

  get address(): string {
    return this.account.address;
  }

  async handle(method: string, params: unknown[]): Promise<any> {
    try {
      const result = await this.dispatch(method, params || []);
      return { ok: true, result };
    } catch (err: any) {
      return {
        ok: false,
        error: {
          code: err?.code ?? -32603,
          message: err?.message ?? String(err),
          name: err?.name,
          data: err?.data,
        },
      };
    }
  }

  private async dispatch(method: string, params: any[]): Promise<unknown> {
    switch (method) {
      case "eth_requestAccounts":
      case "eth_accounts":
        return [this.account.address];
      case "eth_chainId":
        return "0x7a69";
      case "net_version":
        return "31337";
      case "wallet_switchEthereumChain":
      case "wallet_addEthereumChain":
        return null;
      case "personal_sign": {
        const [first, second] = params;
        const secondIsAddress =
          typeof second === "string" && /^0x[0-9a-fA-F]{40}$/.test(second);
        const msg = secondIsAddress ? first : second;
        const addr = secondIsAddress ? second : first;
        if (String(addr).toLowerCase() !== this.account.address.toLowerCase()) {
          const err: any = new Error("personal_sign account mismatch");
          err.code = -32603;
          throw err;
        }
        if (typeof msg === "string" && msg.startsWith("0x")) {
          return this.account.signMessage({ message: { raw: msg as Hex } });
        }
        return this.account.signMessage({ message: String(msg) });
      }
      case "eth_sendTransaction":
        return this.sendTransaction(params[0]);
      case "eth_estimateGas":
        return "0x30d40";
      default: {
        const res = await rpc(method, params);
        if (res.error) {
          const err: any = new Error(res.error.message);
          err.code = res.error.code;
          err.data = res.error.data;
          throw err;
        }
        return res.result;
      }
    }
  }

  private async sendTransaction(tx: any): Promise<string> {
    if (this.rejectNext) {
      this.rejectNext = false;
      const err: any = new Error("User rejected the request.");
      err.code = 4001;
      throw err;
    }
    // Preflight call: surfaces the contract custom error name to the UI.
    const call = await rpc("eth_call", [
      {
        from: this.account.address,
        to: tx.to,
        data: tx.data ?? "0x",
        value: tx.value ?? "0x0",
      },
      "latest",
    ]);
    if (call.error) {
      const data =
        typeof call.error.data === "string" ? call.error.data : call.error.data?.data;
      let name = "Revert";
      let message = call.error.message || "execution reverted";
      if (typeof data === "string" && /^0x[0-9a-fA-F]+$/.test(data)) {
        try {
          const decoded = decodeErrorResult({ abi: ERROR_ABI, data: data as Hex });
          name = decoded.errorName;
          message = `execution reverted: ${decoded.errorName}`;
        } catch {
          // Unknown revert payload; keep the generic error.
        }
      }
      const err: any = new Error(message);
      err.name = name;
      err.code = -32603;
      err.data = data;
      throw err;
    }
    const wallet = createWalletClient({
      account: this.account,
      chain: anvilChain,
      transport: http(RPC_URL),
    });
    return wallet.sendTransaction({
      to: tx.to,
      data: tx.data,
      value: tx.value ? BigInt(tx.value) : undefined,
      gas: 1_000_000n,
    });
  }
}

export interface Session {
  context: BrowserContext;
  page: Page;
  wallet: TestWallet;
  user: TestUser;
}

export async function openUser(
  browser: Browser,
  user: TestUser,
  opts: { denyCamera?: boolean } = {},
): Promise<Session> {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    locale: "fr-FR",
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem("theme", "light");
    } catch {
      // ignore
    }
  });
  const token = googleToken(user);
  await context.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: fakeGisScript(token),
    }),
  );
  const wallet = new TestWallet(user.privateKey);
  await context.exposeBinding("__walletRpc", async (_source, method: string, params: any[]) =>
    wallet.handle(method, params),
  );
  await context.addInitScript(providerInit);
  if (opts.denyCamera) {
    await context.addInitScript(() => {
      const deny = async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      };
      try {
        Object.defineProperty(navigator, "mediaDevices", {
          value: { getUserMedia: deny, enumerateDevices: async () => [] },
          configurable: true,
        });
      } catch {
        // ignore
      }
    });
  }
  const page = await context.newPage();
  return { context, page, wallet, user };
}

export async function googleLogin(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Espace acteur" }).click();
  await page.getByTestId("google-signin").click();
}

/** Screenshot a page at 360 px and desktop, light and dark. */
export async function capture(
  page: Page,
  name: string,
  issues: string[],
  opts: { fullPage?: boolean } = {},
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const fullPage = opts.fullPage ?? true;
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    for (const dark of [false, true]) {
      await page.evaluate((isDark) => {
        document.documentElement.classList.toggle("dark", isDark);
        try {
          localStorage.setItem("theme", isDark ? "dark" : "light");
        } catch {
          // ignore
        }
      }, dark);
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      if (overflow > 1) {
        const msg = `horizontal overflow ${overflow}px: ${name} ${width}px ${dark ? "dark" : "light"}`;
        issues.push(msg);
        console.log(`[layout] ${msg}`);
      }
      const clippedHeader = await page.evaluate(() =>
        Array.from(document.querySelectorAll("header *"))
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.right > window.innerWidth + 1;
          })
          .map((el) => `${el.tagName}:${(el.textContent ?? "").trim().slice(0, 30)}`),
      );
      if (clippedHeader.length > 0) {
        const msg = `clipped header ${clippedHeader.join(", ")}: ${name} ${width}px ${dark ? "dark" : "light"}`;
        issues.push(msg);
        console.log(`[layout] ${msg}`);
      }
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${name}-${width}-${dark ? "dark" : "light"}.png`),
        fullPage,
      });
    }
  }
  await page.evaluate(() => {
    document.documentElement.classList.remove("dark");
    try {
      localStorage.setItem("theme", "light");
    } catch {
      // ignore
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log(`[screenshot] ${name} (360 + 1440, light + dark)`);
}
