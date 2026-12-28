// DEMO MODE only ("Démo" panel + wallet). Loaded lazily by App.tsx only when
// VITE_DEMO_MODE === "true". The production build never imports this file.
//
// - Accounts and test wallets come from the local signer (127.0.0.1 only).
// - Login goes through the real POST /api/auth/login route (email + password
//   of the demo seed account) or, as a fallback, POST /api/auth/google with an
//   ID token signed by the local test signer.
// - The injected wallet signs locally with the matching Anvil test key and
//   sends real transactions to Anvil (chain id 31337). No backend bypass.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConnect, useConnection, useDisconnect } from "wagmi";
import {
  createWalletClient,
  decodeErrorResult,
  http,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { traceabilityAbi } from "../abi";
import { API_URL, RPC_URL } from "../config";
import { apiRequest, setCsrfToken, type MeResponse } from "../api";

const SIGNER_URL = (
  (import.meta.env.VITE_DEMO_SIGNER_URL as string | undefined) || "http://127.0.0.1:18093"
).replace(/\/$/, "");

interface DemoAccount {
  key: string;
  email: string;
  name: string;
  role: string;
  roleLabel: string;
  status: string;
  businessName: string;
  publicId: string | null;
  address: string;
  privateKey: Hex;
  password?: string | null;
}

const demoChain = {
  id: 31337,
  name: "Anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const ERROR_ABI = traceabilityAbi.filter((item: any) => item.type === "error");

type Listener = (arg: unknown) => void;

/** Minimal EIP-1193 provider backed by one Anvil test wallet. */
class DemoWalletProvider {
  private account: PrivateKeyAccount;
  private listeners: Record<string, Set<Listener>> = {};
  readonly isMetaMask = true;

  constructor(privateKey: Hex) {
    this.account = privateKeyToAccount(privateKey);
  }

  async setPrivateKey(privateKey: Hex) {
    this.account = privateKeyToAccount(privateKey);
    await this.emit("accountsChanged", [this.account.address]);
  }

  isConnected() {
    return true;
  }

  on(event: string, handler: Listener) {
    (this.listeners[event] ||= new Set()).add(handler);
    return this;
  }

  removeListener(event: string, handler: Listener) {
    this.listeners[event]?.delete(handler);
    return this;
  }

  private async emit(event: string, arg: unknown) {
    await Promise.all(Array.from(this.listeners[event] ?? []).map((h) => h(arg)));
  }

  private async rpc(method: string, params: unknown[]) {
    const res = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
    });
    return (await res.json()) as { result?: unknown; error?: any };
  }

  private async sendTransaction(tx: any): Promise<string> {
    // Preflight call: surfaces the contract error name to the UI (same as MetaMask).
    const call = await this.rpc("eth_call", [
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
          const decoded = decodeErrorResult({ abi: ERROR_ABI as any, data: data as Hex });
          name = decoded.errorName;
          message = `execution reverted: ${name}`;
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
      chain: demoChain,
      transport: http(RPC_URL),
    });
    return wallet.sendTransaction({
      to: tx.to,
      data: tx.data,
      value: tx.value ? BigInt(tx.value) : undefined,
      gas: 1_000_000n,
    });
  }

  async request(args: { method: string; params?: any[] }): Promise<unknown> {
    const params = args.params || [];
    switch (args.method) {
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
        const res = await this.rpc(args.method, params);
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
}

let walletProvider: DemoWalletProvider | null = null;

function installWallet(privateKey: Hex) {
  if (!walletProvider) {
    walletProvider = new DemoWalletProvider(privateKey);
    Object.defineProperty(window, "ethereum", { value: walletProvider, configurable: true });
    return walletProvider;
  }
  void walletProvider.setPrivateKey(privateKey);
  Object.defineProperty(window, "ethereum", { value: walletProvider, configurable: true });
  return walletProvider;
}

export function shortAddress(address: string): string {
  if (!address) return "—";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function DemoBanner() {
  return (
    <div
      data-testid="demo-banner"
      role="status"
      className="sticky top-0 z-[90] w-full bg-[#283618] px-3 py-1.5 text-center text-[13px] font-bold tracking-[0.06em] text-[#FEFAE0] sm:text-sm"
    >
      MODE DÉMO — données fictives
    </div>
  );
}

export function DemoChrome({ onLoggedIn }: { onLoggedIn: (me: MeResponse) => void }) {
  return (
    <>
      <DemoBanner />
      <DemoPanel onLoggedIn={onLoggedIn} />
    </>
  );
}

export function DemoPanel({ onLoggedIn }: { onLoggedIn: (me: MeResponse) => void }) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<DemoAccount[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const { connectors, connectAsync } = useConnect();
  const { disconnectAsync } = useDisconnect();
  const { address } = useConnection();
  const loadingRef = useRef(false);

  const loadAccounts = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoadError(null);
    try {
      const res = await fetch(`${SIGNER_URL}/accounts`);
      if (!res.ok) throw new Error(`signer ${res.status}`);
      const data = (await res.json()) as { accounts: DemoAccount[] };
      setAccounts(data.accounts);
    } catch {
      setLoadError(
        "Le serveur de démonstration local ne répond pas. Lancez : bash scripts/demo-mode.sh",
      );
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (open) void loadAccounts();
  }, [open, loadAccounts]);

  // Direct link: /?demo=<key> logs in as that demo account (panneau Démo equivalent).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("demo")) void loadAccounts();
  }, [loadAccounts]);

  const connector = useMemo(
    () => connectors.find((c) => c.id === "injected") ?? connectors[0],
    [connectors],
  );

  async function loginAs(account: DemoAccount) {
    setBusyKey(account.key);
    setError(null);
    try {
      installWallet(account.privateKey);
      // The wallet is connected for the whole demo session; reconnect so wagmi
      // picks up the new address of the same provider.
      try {
        await disconnectAsync();
      } catch {
        // not connected yet
      }
      if (!connector) throw new Error("Connecteur portefeuille indisponible.");
      await connectAsync({ connector });

      let me: MeResponse;
      if (account.password) {
        // Real password login (Argon2id account created by the demo seed).
        me = await apiRequest<MeResponse>("/api/auth/login", {
          method: "POST",
          body: { email: account.email, password: account.password },
        });
      } else {
        const tokenRes = await fetch(`${SIGNER_URL}/token?email=${encodeURIComponent(account.email)}`);
        if (!tokenRes.ok) throw new Error("Jeton de démonstration indisponible.");
        const { id_token } = (await tokenRes.json()) as { id_token: string };
        // Real backend login route, same as the Google button.
        me = await apiRequest<MeResponse>("/api/auth/google", {
          method: "POST",
          body: { id_token },
        });
      }
      setCsrfToken(me.csrf_token);
      setActiveKey(account.key);
      onLoggedIn(me);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connexion de démonstration impossible.");
    } finally {
      setBusyKey(null);
    }
  }

  const autoLoginRef = useRef(false);
  useEffect(() => {
    if (autoLoginRef.current || !accounts) return;
    const key = new URLSearchParams(window.location.search).get("demo");
    if (!key) return;
    const account = accounts.find((a) => a.key === key);
    if (!account) return;
    autoLoginRef.current = true;
    window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    void loginAs(account);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  return (
    <>
      <button
        type="button"
        data-testid="demo-toggle"
        aria-label="Ouvrir le panneau Démo"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-4 right-4 z-[95] rounded-lg border border-[#283618] bg-[#BC6C25] px-4 py-2.5 text-sm font-bold text-white shadow-[3px_3px_0_#283618] transition-all duration-200 hover:bg-[#DDA15E] hover:text-[#283618]"
      >
        Démo
      </button>

      {open ? (
        <aside
          aria-label="Panneau Démo"
          data-testid="demo-panel"
          className="fixed bottom-16 right-4 z-[96] flex max-h-[70vh] w-[min(92vw,340px)] flex-col overflow-hidden rounded-lg border-2 border-[#283618] bg-[#FEFAE0] text-[#283618] shadow-[6px_6px_0_#283618]"
        >
          <div className="flex items-start justify-between gap-2 border-b-2 border-[#283618] bg-[#283618] px-3 py-2 text-[#FEFAE0]">
            <div>
              <p className="text-sm font-bold leading-tight">Comptes de démonstration</p>
              <p className="text-[11px] opacity-80">Cliquez un compte : session + portefeuille Anvil</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fermer le panneau Démo"
              className="rounded px-1 text-base leading-none hover:bg-white/15"
            >
              ✕
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {loadError ? (
              <p role="alert" className="p-2 text-sm text-[#BC6C25]">
                {loadError}
              </p>
            ) : null}
            {!accounts && !loadError ? (
              <p className="p-2 text-sm">Chargement des comptes…</p>
            ) : null}
            <ul className="space-y-1.5">
              {(accounts ?? []).map((account) => {
                const isCurrent =
                  (activeKey === account.key) ||
                  (!activeKey && !!address && address.toLowerCase() === account.address.toLowerCase());
                return (
                  <li key={account.key}>
                    <button
                      type="button"
                      data-testid={`demo-account-${account.key}`}
                      disabled={busyKey !== null}
                      onClick={() => void loginAs(account)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 disabled:opacity-60 ${
                        isCurrent
                          ? "border-[#606C38] bg-[#606C38]/15"
                          : "border-[#283618]/20 bg-white hover:border-[#283618] hover:bg-[#F5EFC9]"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{account.name}</span>
                        <span className="block text-[11px] text-[#59652f]">
                          {account.roleLabel}
                          {account.publicId ? ` · ${account.publicId}` : ""}
                        </span>
                        <span className="block font-mono text-[10.5px] text-[#59652f]">
                          {shortAddress(account.address)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] font-semibold text-[#BC6C25]">
                        {busyKey === account.key ? "…" : isCurrent ? "Actif" : "Ouvrir"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {error ? (
              <p role="alert" data-testid="demo-error" className="mt-2 rounded border border-[#BC6C25] bg-[#BC6C25]/10 p-2 text-xs">
                {error}
              </p>
            ) : null}
          </div>

          <div className="border-t border-[#283618]/20 px-3 py-2 text-[11px] text-[#59652f]">
            Données fictives · API {API_URL} · Anvil 31337
            {address ? (
              <span className="mt-0.5 block font-mono">Portefeuille connecté : {shortAddress(address)}</span>
            ) : null}
          </div>
        </aside>
      ) : null}
    </>
  );
}
