import { API_URL } from "./config";

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const payload = (data ?? {}) as { error?: string; message?: string };
    const code = payload.message ?? payload.error ?? "request_failed";
    throw new ApiError(res.status, code, code);
  }
  return data as T;
}

export interface UserView {
  id: string;
  email: string;
  name: string | null;
  wallet_address: string | null;
  created_at: string;
}

export interface ActorView {
  id: number;
  user_id: string;
  role: "cooperative" | "transporter" | "seller";
  business_name: string;
  wallet_address: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  public_id: string | null;
  reject_reason: string | null;
  tx_hash: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

export interface AdminActorView extends ActorView {
  email: string;
}

export interface MeResponse {
  user: UserView;
  actor: ActorView | null;
  is_admin: boolean;
  csrf_token: string;
}

export interface ProductSheet {
  id: number;
  cooperative_address: string;
  name: string;
  description: string;
  origin: string;
  content_hash: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  used: boolean;
}

export interface PublicActor {
  public_id: string | null;
  role: "cooperative" | "transporter" | "seller";
  business_name: string;
  wallet_address: string;
}

export interface PublicBusiness {
  public_id: string | null;
  role: string;
  business_name: string;
  wallet_address: string;
}

export interface HistoryEntry {
  action: string;
  actor: string;
  tx_hash: string;
  block_number: number;
  log_index: number;
  timestamp: number;
}

export interface VerifyResponse {
  result: "ORIGINAL" | "SOLD" | "NOT_ACTIVATED" | "BLOCKED" | "CANCELLED" | "UNKNOWN";
  suspicious: boolean;
  warning: boolean;
  anti_copy_alert: boolean;
  code_hash: string;
  carton_id: string | null;
  activated: boolean | null;
  sold: boolean | null;
  origin: PublicBusiness | null;
  holder: PublicBusiness | null;
  history: HistoryEntry[];
}

export interface SavedProduct {
  id: number;
  code_hash: string;
  carton_id: number | null;
  created_at: string;
}

export interface CooperativeReport {
  id: number;
  code_hash: string;
  carton_id: number | null;
  message: string;
  created_at: string;
}

export interface CooperativeAlert {
  id: number;
  code_hash: string;
  carton_id: number | null;
  kind: string;
  created_at: string;
}

export const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: "Code invalide. Vérifiez les caractères et réessayez.",
  invalid_scan_id: "Identifiant de scan invalide.",
  invalid_message: "Message trop long (500 caractères maximum).",
  code_not_found: "Ce code n'existe pas sur la chaîne.",
  not_signed_in: "Vous n'êtes pas connecté.",
  session_expired: "Votre session a expiré. Reconnectez-vous.",
  csrf_failed: "Protection CSRF : rechargez la page et réessayez.",
  invalid_address: "Adresse de portefeuille invalide.",
  wallet_already_linked: "Un portefeuille est déjà lié à ce compte.",
  wallet_locked: "Ce compte a déjà un dossier actif. Le portefeuille est verrouillé.",
  wallet_taken: "Ce portefeuille est déjà lié à un autre compte.",
  nonce_missing_or_expired: "Le message a expiré. Recommencez la liaison du portefeuille.",
  invalid_signature: "Signature invalide.",
  invalid_role: "Rôle invalide.",
  invalid_business_name: "Nom d'activité invalide (1 à 120 caractères).",
  wallet_not_linked: "Liez d'abord votre portefeuille MetaMask.",
  already_applied: "Vous avez déjà envoyé un dossier d'inscription.",
  actor_required: "Votre dossier d'acteur doit être approuvé.",
  cooperative_only: "Cette action est réservée aux coopératives approuvées.",
  invalid_count: "Nombre de codes invalide (1 à 10).",
  invalid_name: "Nom de produit invalide (1 à 120 caractères).",
  invalid_description: "Description trop longue (2000 caractères maximum).",
  invalid_origin: "Origine invalide (1 à 120 caractères).",
  invalid_hash: "Hash invalide.",
  product_not_found: "Fiche produit introuvable.",
  invalid_product_id: "Identifiant de fiche produit invalide.",
  product_not_owner: "Cette fiche produit n'appartient pas à votre coopérative.",
  product_in_use:
    "Ce produit est déjà utilisé par un carton : il ne peut pas être supprimé. Utilisez « Archiver ».",
  carton_creation_pending:
    "Une création de carton est en cours pour ce produit. Attendez qu'elle se termine puis réessayez.",
  product_already_exists: "Une autre fiche de votre coopérative a déjà ce contenu.",
  admin_only: "Cette page est réservée à l'administrateur.",
  request_not_found: "Demande introuvable.",
  invalid_status: "Cette demande n'est pas dans le bon état.",
  invalid_tx_hash: "Hash de transaction invalide.",
  tx_hash_already_used: "Ce hash de transaction a déjà été utilisé.",
  chain_id_mismatch: "La transaction n'est pas sur le bon réseau (Anvil 31337).",
  tx_not_found: "Transaction introuvable sur la chaîne. Attendez la confirmation puis réessayez.",
  tx_failed: "La transaction a échoué on-chain.",
  tx_wrong_contract: "La transaction n'appelle pas le bon contrat.",
  tx_not_contract_owner: "La transaction n'a pas été envoyée par le propriétaire du contrat.",
  tx_mismatch: "La transaction ne correspond pas au portefeuille et au rôle de cette demande.",
  too_many_requests: "Trop de requêtes. Réessayez dans une minute.",
  id_token_required: "Jeton Google manquant.",
  invalid_reason: "Motif invalide.",
  invalid_credentials: "E-mail ou mot de passe incorrect.",
  invalid_password: "Le mot de passe doit contenir au moins 10 caractères.",
  invalid_email: "Adresse e-mail invalide.",
  invalid_user_name: "Nom invalide (1 à 120 caractères).",
  admin_signup_forbidden:
    "Cet e-mail est réservé à l'administrateur. Créez le compte admin depuis le terminal avec scripts/create-admin.sh.",
  email_already_registered: "Un compte existe déjà avec cet e-mail. Connectez-vous.",
  email_used_by_google:
    "Un compte existe déjà avec cet e-mail via Google. Connectez-vous avec Google : les comptes ne sont pas fusionnés automatiquement.",
  account_exists_with_password:
    "Un compte existe déjà avec cet e-mail par mot de passe. Connectez-vous avec votre mot de passe : les comptes ne sont pas fusionnés automatiquement.",
  email_used_by_other_account:
    "Cet e-mail est déjà utilisé par un autre compte. Utilisez la méthode de connexion d'origine.",
  google_not_configured: "La connexion Google n'est pas configurée sur ce serveur.",
};

export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    return ERROR_MESSAGES[err.code] ?? `Erreur : ${err.code}`;
  }
  if (err instanceof Error) return err.message;
  return "Erreur inattendue.";
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

export function shortAddress(address: string | null | undefined): string {
  if (!address) return "—";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
