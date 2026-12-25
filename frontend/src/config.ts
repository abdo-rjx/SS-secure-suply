import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { defineChain } from "viem";

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8080").replace(
  /\/$/,
  "",
);
export const RPC_URL = import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545";
export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 31337);
export const CONTRACT_ADDRESS = (import.meta.env.VITE_CONTRACT_ADDRESS || "") as `0x${string}`;
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
// Public site URL used inside QR codes: SITE_URL/verifier#<code>.
export const SITE_URL = (
  import.meta.env.VITE_SITE_URL || (typeof window !== "undefined" ? window.location.origin : "")
).replace(/\/$/, "");

export function verifierUrl(code: string): string {
  return `${SITE_URL}/verifier#${code}`;
}

export function wandChainName(): string {
  return `${CHAIN_ID === 31337 ? "Anvil" : "Réseau"} (${CHAIN_ID})`;
}

export const anvilChain = defineChain({
  id: CHAIN_ID,
  name: CHAIN_ID === 31337 ? "Anvil" : `Chain ${CHAIN_ID}`,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

export const wagmiConfig = createConfig({
  chains: [anvilChain],
  connectors: [injected({ shimDisconnect: true })],
  transports: { [anvilChain.id]: http(RPC_URL) },
  multiInjectedProviderDiscovery: false,
});
