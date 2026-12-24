import type { PublicClient } from "viem";
import { traceabilityAbi } from "./abi";
import { apiRequest, type ProductSheet } from "./api";
import { CONTRACT_ADDRESS } from "./config";

export const ROLE_LABEL: Record<string, string> = {
  cooperative: "Coopérative",
  transporter: "Transporteur",
  seller: "Vendeur",
};

export const ROLE_ENUM: Record<string, number> = {
  cooperative: 1,
  transporter: 2,
  seller: 3,
};

export const CARTON_STATE = [
  "En stock",
  "Réservé",
  "En transit",
  "Ouvert",
  "Bloqué",
  "Annulé",
];

export const ORDER_STATE = [
  "Demandée",
  "Acceptée",
  "Prêt pour enlèvement",
  "En transit",
  "En attente de réception",
  "Terminée",
  "Refusée",
  "Annulée",
  "Litige",
];

export function orderTurnLabel(state: number): string {
  switch (state) {
    case 0:
      return "En attente du vendeur (acheteur) ou du fournisseur";
    case 1:
      return "Au fournisseur : préparer et libérer pour l'enlèvement";
    case 2:
      return "Au transporteur : confirmer l'enlèvement";
    case 3:
      return "Au transporteur : ajouter les étapes et confirmer la livraison";
    case 4:
      return "À l'acheteur : confirmer la réception";
    case 5:
      return "Ordre terminé";
    case 6:
      return "Ordre refusé";
    case 7:
      return "Ordre annulé";
    case 8:
      return "Litige : la coopérative d'origine doit résoudre";
    default:
      return "";
  }
}

export interface CartonView {
  id: bigint;
  productHash: string;
  origin: string;
  owner: string;
  state: number;
  activated: boolean;
  unitHashes: string[];
}

export interface UnitView {
  hash: string;
  cartonId: bigint;
  owner: string;
  sold: boolean;
  offeredTo: string;
}

export interface OrderView {
  id: bigint;
  sender: string;
  transporter: string;
  buyer: string;
  origin: string;
  quantity: number;
  state: number;
  previousState: number;
  cartonIds: bigint[];
}

export interface ChainData {
  cartons: CartonView[];
  orders: OrderView[];
  units: Record<string, UnitView>;
  products: Record<string, ProductSheet | null>;
}

function pick(value: any, name: string, index: number): any {
  if (value == null) return undefined;
  if (Array.isArray(value)) return value[index];
  return value[name] ?? value[index];
}

function same(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

export function isSameAddress(a: string | undefined, b: string | undefined): boolean {
  return same(a, b);
}

async function readCarton(client: PublicClient, id: bigint): Promise<CartonView> {
  const raw = await client.readContract({
    address: CONTRACT_ADDRESS,
    abi: traceabilityAbi,
    functionName: "getCarton",
    args: [id],
  } as any);
  return {
    id: BigInt(pick(raw, "id", 0)),
    productHash: String(pick(raw, "productHash", 1)),
    origin: String(pick(raw, "origin", 2)),
    owner: String(pick(raw, "owner", 3)),
    state: Number(pick(raw, "state", 4)),
    activated: Boolean(pick(raw, "activated", 5)),
    unitHashes: Array.from((pick(raw, "unitHashes", 6) ?? []) as string[]).map(String),
  };
}

async function readOrder(client: PublicClient, id: bigint): Promise<OrderView> {
  const raw = await client.readContract({
    address: CONTRACT_ADDRESS,
    abi: traceabilityAbi,
    functionName: "getOrder",
    args: [id],
  } as any);
  return {
    id: BigInt(pick(raw, "id", 0)),
    sender: String(pick(raw, "sender", 1)),
    transporter: String(pick(raw, "transporter", 2)),
    buyer: String(pick(raw, "buyer", 3)),
    origin: String(pick(raw, "origin", 4)),
    quantity: Number(pick(raw, "quantity", 5)),
    state: Number(pick(raw, "state", 6)),
    previousState: Number(pick(raw, "previousState", 7)),
    cartonIds: Array.from((pick(raw, "cartonIds", 8) ?? []) as bigint[]).map((v) => BigInt(v)),
  };
}

async function readUnit(client: PublicClient, hash: string): Promise<UnitView> {
  try {
    const raw = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: traceabilityAbi,
      functionName: "units",
      args: [hash],
    } as any);
    return {
      hash,
      cartonId: BigInt(pick(raw, "cartonId", 0)),
      owner: String(pick(raw, "owner", 1)),
      sold: Boolean(pick(raw, "sold", 3)),
      offeredTo: String(pick(raw, "offeredTo", 4)),
    };
  } catch {
    // Public mapping getter has no `exists` check, but be defensive.
    return { hash, cartonId: 0n, owner: "0x0000000000000000000000000000000000000000", sold: false, offeredTo: "0x0000000000000000000000000000000000000000" };
  }
}

export async function loadChainData(client: PublicClient): Promise<ChainData> {
  if (!CONTRACT_ADDRESS || CONTRACT_ADDRESS.length !== 42) {
    throw new Error("VITE_CONTRACT_ADDRESS n'est pas configuré.");
  }
  const [cartonCountRaw, orderCountRaw] = await Promise.all([
    client.readContract({
      address: CONTRACT_ADDRESS,
      abi: traceabilityAbi,
      functionName: "cartonCount",
    } as any),
    client.readContract({
      address: CONTRACT_ADDRESS,
      abi: traceabilityAbi,
      functionName: "orderCount",
    } as any),
  ]);
  const cartonCount = Number(cartonCountRaw);
  const orderCount = Number(orderCountRaw);
  const cartonIds = Array.from({ length: cartonCount }, (_, i) => BigInt(i + 1));
  const orderIds = Array.from({ length: orderCount }, (_, i) => BigInt(i + 1));
  const [cartons, orders] = await Promise.all([
    Promise.all(cartonIds.map((id) => readCarton(client, id))),
    Promise.all(orderIds.map((id) => readOrder(client, id))),
  ]);

  // Only opened cartons can carry loose units and offers.
  const unitHashes = new Set<string>();
  for (const carton of cartons) {
    if (carton.state === 3) {
      for (const h of carton.unitHashes) unitHashes.add(h);
    }
  }
  const unitList = await Promise.all(
    Array.from(unitHashes).map((hash) => readUnit(client, hash)),
  );
  const units: Record<string, UnitView> = {};
  for (const unit of unitList) units[unit.hash.toLowerCase()] = unit;

  const hashes = Array.from(new Set(cartons.map((c) => c.productHash.toLowerCase())));
  const products: Record<string, ProductSheet | null> = {};
  await Promise.all(
    hashes.map(async (hash) => {
      try {
        products[hash] = await apiRequest<ProductSheet>(`/api/products/${hash}`);
      } catch {
        products[hash] = null;
      }
    }),
  );

  return { cartons, orders, units, products };
}

export function cartonLabel(carton: CartonView, data: ChainData): string {
  const product = data.products[carton.productHash.toLowerCase()];
  return product ? `${product.name} (carton #${carton.id})` : `Carton #${carton.id}`;
}
