import { useCallback, useEffect, useState } from "react";
import { usePublicClient } from "wagmi";
import { CONTRACT_ADDRESS } from "./config";
import { loadChainData, type ChainData } from "./chain";
import { apiRequest, type PublicActor } from "./api";

export function useChainData(pollMs = 5000) {
  const publicClient = usePublicClient();
  const [data, setData] = useState<ChainData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!publicClient) return;
    if (!CONTRACT_ADDRESS || CONTRACT_ADDRESS.length !== 42) {
      setError("VITE_CONTRACT_ADDRESS n'est pas configuré.");
      setLoading(false);
      return;
    }
    try {
      const next = await loadChainData(publicClient);
      setData(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de lire la chaîne Anvil.");
    } finally {
      setLoading(false);
    }
  }, [publicClient]);

  useEffect(() => {
    refresh();
    if (pollMs <= 0) return;
    const timer = window.setInterval(refresh, pollMs);
    return () => window.clearInterval(timer);
  }, [refresh, pollMs]);

  return { data, loading, error, refresh };
}

export function useActors() {
  const [actors, setActors] = useState<PublicActor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await apiRequest<{ actors: PublicActor[] }>("/api/actors");
      setActors(res.actors);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger les acteurs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { actors, loading, error, refresh };
}

export function actorName(actors: PublicActor[], address: string | null | undefined): string {
  if (!address) return "—";
  const found = actors.find((a) => a.wallet_address.toLowerCase() === address.toLowerCase());
  if (!found) return `${address.slice(0, 6)}…${address.slice(-4)}`;
  return found.public_id ? `${found.business_name} (${found.public_id})` : found.business_name;
}
