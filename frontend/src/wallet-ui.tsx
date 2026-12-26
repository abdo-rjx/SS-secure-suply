import { useState } from "react";
import {
  useConnection,
  useConnect,
  usePublicClient,
  useSwitchChain,
  useWalletClient,
} from "wagmi";
import { traceabilityAbi } from "./abi";
import { anvilChain, CHAIN_ID, CONTRACT_ADDRESS, RPC_URL } from "./config";
import { Button, Notice, cx, shortHex } from "./ui";

export interface TxState {
  status: "idle" | "pending" | "confirmed" | "error";
  hash?: string;
  message?: string;
}

export interface ContractCall {
  functionName: string;
  args?: readonly unknown[];
}

const CONTRACT_ERROR_TEXT: Record<string, string> = {
  Unauthorized: "Votre portefeuille n'a pas le rôle requis pour cette action.",
  NotOrderSender: "Seul le fournisseur de cet ordre peut faire cette action.",
  NotOrderBuyer: "Seul l'acheteur de cet ordre peut faire cette action.",
  NotOrderTransporter: "Seul le transporteur de cet ordre peut faire cette action.",
  NotOrderParty: "Vous n'êtes pas une partie de cet ordre.",
  NotOriginCooperative: "Seule la coopérative d'origine peut résoudre ce litige.",
  InvalidOrderState: "Cet ordre n'est pas dans le bon état pour cette action.",
  InvalidCartonState: "Ce carton n'est pas dans le bon état pour cette action.",
  CartonNotOwned: "Ce carton ne vous appartient pas.",
  NotCartonOrigin: "Seule la coopérative d'origine peut annuler ce carton.",
  CartonNotActivated: "Ce carton n'est pas encore activé.",
  CartonNotOpened: "Ce carton doit d'abord être ouvert.",
  WrongCartonCount: "Sélectionnez exactement le nombre de cartons demandé.",
  CartonsDifferentOrigin: "Tous les cartons choisis doivent venir de la même coopérative.",
  NoRemovedParty: "Aucune partie de cet ordre n'est suspendue.",
  RoleMismatch:
    "Un portefeuille suspendu ne peut être réactivé qu'avec le même rôle qu'avant.",
  ActorAlreadyHasRole: "Ce portefeuille a déjà un rôle.",
  ActorNotFound: "Ce portefeuille n'a pas de rôle.",
  InvalidRecipient: "Le destinataire doit être un vendeur approuvé.",
  UnitAlreadyUsed: "Un des codes est déjà utilisé. Générez de nouveaux codes.",
  UnitNotOwned: "Cette unité ne vous appartient pas.",
  UnitAlreadySold: "Cette unité est déjà vendue.",
  OfferPending: "Une offre est déjà en attente pour cette unité.",
  NoOffer: "Aucune offre en attente pour cette unité.",
  NotOfferedTo: "Cette unité ne vous est pas proposée.",
  CannotOfferToSelf: "Vous ne pouvez pas vous proposer une unité à vous-même.",
  PlaceTooLong: "Le lieu doit faire 64 octets maximum.",
  StepTypeTooLong: "Le type d'étape doit faire 64 octets maximum.",
  InvalidQuantity: "Quantité invalide (1 à 10 cartons).",
  BuyerIsSender: "Vous ne pouvez pas commander vos propres cartons.",
  InvalidSender: "Le fournisseur choisi n'a pas de rôle valide.",
  InvalidTransporter: "Le transporteur choisi n'est pas approuvé.",
  InvalidBuyer: "L'acheteur n'a plus le rôle de vendeur.",
  InvalidUnitCount: "Un carton contient 1 à 10 unités.",
  OwnableUnauthorizedAccount: "Ce portefeuille n'est pas le propriétaire du contrat.",
};

function findErrorName(err: any): string | null {
  const candidates = [
    err?.name,
    err?.cause?.data?.errorName,
    err?.cause?.cause?.data?.errorName,
    err?.data?.errorName,
    err?.cause?.name,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && CONTRACT_ERROR_TEXT[c]) return c;
  }
  const text = `${err?.shortMessage ?? ""} ${err?.message ?? ""}`;
  for (const key of Object.keys(CONTRACT_ERROR_TEXT)) {
    if (text.includes(key)) return key;
  }
  return null;
}

export function friendlyWalletError(err: any): string {
  const code = err?.code ?? err?.cause?.code;
  const text = `${err?.shortMessage ?? ""} ${err?.message ?? ""}`.toLowerCase();
  if (code === 4001 || text.includes("user rejected") || text.includes("user denied")) {
    return "Signature ou transaction refusée dans MetaMask.";
  }
  const name = findErrorName(err);
  if (name) return CONTRACT_ERROR_TEXT[name];
  if (text.includes("chain") && text.includes("match")) {
    return "Mauvais réseau dans MetaMask. Choisissez Anvil (31337).";
  }
  if (text.includes("insufficient funds")) {
    return "Fonds insuffisants dans le compte MetaMask.";
  }
  if (err?.shortMessage) return err.shortMessage;
  if (err instanceof Error) return err.message;
  return "La transaction a échoué.";
}

export function useTx() {
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();
  const [state, setState] = useState<TxState>({ status: "idle" });

  async function send(call: ContractCall): Promise<`0x${string}` | null> {
    if (typeof window === "undefined" || !(window as any).ethereum) {
      setState({ status: "error", message: "MetaMask n'est pas installé." });
      return null;
    }
    if (!walletClient) {
      setState({
        status: "error",
        message: "Connectez MetaMask sur le bon réseau avant cette action.",
      });
      return null;
    }
    if (!CONTRACT_ADDRESS || CONTRACT_ADDRESS.length !== 42) {
      setState({ status: "error", message: "VITE_CONTRACT_ADDRESS n'est pas configuré." });
      return null;
    }
    try {
      try {
        const currentHex = await (window as any).ethereum.request({ method: "eth_chainId" });
        const currentId = Number.parseInt(String(currentHex), 16);
        if (currentId !== CHAIN_ID) {
          setState({
            status: "error",
            message: `Mauvais réseau dans MetaMask (${currentId}). Passez sur ${anvilChain.name} (${CHAIN_ID}).`,
          });
          return null;
        }
      } catch {
        // If the wallet cannot report its chain, let the write attempt report the error.
      }
      setState({ status: "pending", message: "Confirmez la transaction dans MetaMask…" });
      const hash = await walletClient.writeContract({
        address: CONTRACT_ADDRESS,
        abi: traceabilityAbi,
        functionName: call.functionName,
        args: call.args,
        chain: anvilChain,
        account: walletClient.account,
      } as any);
      setState({
        status: "pending",
        hash,
        message: "Transaction envoyée. Attente de confirmation…",
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        setState({ status: "error", hash, message: "La transaction a échoué on-chain." });
        return null;
      }
      setState({ status: "confirmed", hash, message: "Transaction confirmée on-chain." });
      return hash;
    } catch (err) {
      setState({ status: "error", message: friendlyWalletError(err) });
      return null;
    }
  }

  function reset() {
    setState({ status: "idle" });
  }

  return { state, send, reset };
}

export function useMetaMaskInstalled(): boolean {
  return typeof window !== "undefined" && !!(window as any).ethereum;
}

export function walletMatches(expected: string | null | undefined, actual: string | undefined) {
  if (!expected || !actual) return false;
  return expected.toLowerCase() === actual.toLowerCase();
}

async function addAnvilChain() {
  const ethereum = (window as any).ethereum;
  if (!ethereum) return;
  await ethereum.request({
    method: "wallet_addEthereumChain",
    params: [
      {
        chainId: `0x${CHAIN_ID.toString(16)}`,
        chainName: anvilChain.name,
        nativeCurrency: anvilChain.nativeCurrency,
        rpcUrls: [RPC_URL],
      },
    ],
  });
}

export function ConnectWallet({
  expectedAddress,
  ownerOnly,
}: {
  expectedAddress?: string | null;
  ownerOnly?: boolean;
}) {
  const installed = useMetaMaskInstalled();
  const { address, chainId, status } = useConnection();
  const { connectAsync, connectors } = useConnect();
  const switchChain = useSwitchChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const wrongChain = status === "connected" && chainId !== CHAIN_ID;
  const mismatch =
    status === "connected" && !!expectedAddress && !walletMatches(expectedAddress, address);

  async function connect() {
    setError(null);
    setBusy(true);
    try {
      const connector = connectors.find((c) => c.id === "injected") ?? connectors[0];
      if (!connector) throw new Error("Connecteur MetaMask introuvable.");
      await connectAsync({ connector });
    } catch (err: any) {
      setError(friendlyWalletError(err));
    } finally {
      setBusy(false);
    }
  }

  async function switchToAnvil() {
    setError(null);
    setBusy(true);
    try {
      await switchChain.mutateAsync({ chainId: CHAIN_ID });
    } catch {
      try {
        await addAnvilChain();
        await switchChain.mutateAsync({ chainId: CHAIN_ID });
      } catch (err: any) {
        setError(friendlyWalletError(err));
      }
    } finally {
      setBusy(false);
    }
  }

  if (!installed) {
    return (
      <Notice tone="warning">
        MetaMask n'est pas installé dans ce navigateur.{" "}
        <a
          className="underline"
          href="https://metamask.io/download/"
          target="_blank"
          rel="noreferrer"
        >
          Installer MetaMask
        </a>
        .
      </Notice>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {status === "connected" ? (
          <>
            <span className="rounded-full bg-[#0B1F1A]/10 px-3 py-1 font-mono text-xs dark:bg-[#F2E9D8]/15">
              {shortHex(address ?? "")}
            </span>
            {wrongChain ? (
              <Button variant="secondary" loading={busy} onClick={switchToAnvil}>
                Passer sur {anvilChain.name} ({CHAIN_ID})
              </Button>
            ) : (
              <span className="text-xs opacity-70">{anvilChain.name}</span>
            )}
          </>
        ) : (
          <Button variant="secondary" loading={busy} onClick={connect}>
            Connecter MetaMask
          </Button>
        )}
      </div>
      {wrongChain ? (
        <Notice tone="warning">
          Mauvais réseau dans MetaMask. Ce réseau doit être {anvilChain.name} ({CHAIN_ID}).
        </Notice>
      ) : null}
      {mismatch ? (
        <Notice tone="error">
          Le portefeuille connecté ({shortHex(address ?? "")}) n'est pas le portefeuille lié à ce
          compte ({shortHex(expectedAddress ?? "")}). Choisissez le bon compte dans MetaMask.
        </Notice>
      ) : null}
      {ownerOnly && status === "connected" && !wrongChain ? (
        <p className="text-xs opacity-70">
          Le compte connecté doit être le propriétaire du contrat (admin).
        </p>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

export function ThemeToggle({
  dark,
  onToggle,
}: {
  dark: boolean;
  onToggle: () => void;
}) {
  return (
    <Button variant="ghost" onClick={onToggle} aria-label="Changer le thème">
      <span className={cx("text-base leading-none")}>{dark ? "☀" : "☾"}</span>
      <span className="hidden sm:inline">{dark ? "Clair" : "Sombre"}</span>
    </Button>
  );
}

export function ContractAddressMissing() {
  return (
    <Notice tone="warning">
      VITE_CONTRACT_ADDRESS n'est pas configuré dans le fichier .env du frontend.
    </Notice>
  );
}
