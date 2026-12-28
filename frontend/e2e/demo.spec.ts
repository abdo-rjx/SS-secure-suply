import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// DEMO MODE walkthrough (optional): runs only when E2E_DEMO_URL is set, against
// `bash scripts/demo-mode.sh` (http://localhost:5174). No Google, no MetaMask:
// every login goes through the "Démo" panel and the real backend routes.
const DEMO_URL = process.env.E2E_DEMO_URL || "";
const ROOT = path.resolve(process.cwd(), "..");

test.describe.configure({ mode: "serial" });
test.skip(!DEMO_URL, "demo mode not running (set E2E_DEMO_URL=http://localhost:5174)");

async function openDemoAccount(page: Page, key: string) {
  await page.getByTestId("demo-toggle").click();
  const card = page.getByTestId(`demo-account-${key}`);
  await expect(card).toBeVisible();
  await card.click();
}

test("banner, panel and admin account open the admin dashboard", async ({ page }) => {
  await page.goto(DEMO_URL);
  await expect(page.getByTestId("demo-banner")).toHaveText("MODE DÉMO — données fictives");
  await page.getByTestId("demo-toggle").click();
  const coop = page.getByTestId("demo-account-coop1");
  await expect(coop).toContainText("Coopérative Argan démo");
  await expect(coop).toContainText("Coopérative");
  await expect(coop).toContainText("0x7099…79C8");
  await page.getByTestId("demo-account-admin").click();
  await expect(page.getByRole("heading", { name: "Demandes et contrat" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coopérative en attente démo" })).toBeVisible();
  await page.getByRole("tab", { name: "Suspendus" }).click();
  await expect(page.getByRole("heading", { name: "Boutique suspendue démo" })).toBeVisible();
});

test("cooperative, transporter and seller dashboards with matching wallets", async ({ page }) => {
  await page.goto(DEMO_URL);

  await openDemoAccount(page, "coop1");
  await expect(page.getByRole("heading", { name: "Coopérative Argan démo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connecter MetaMask" })).toHaveCount(0);
  await expect(page.getByText("Huile d'argan démo").first()).toBeVisible();
  // Anti-copy alert from the 4 scans of the sold unit.
  await expect(page.getByText("Unité vendue vérifiée trop de fois").first()).toBeVisible();
  await expect(page.getByText(/Alertes anti-copie \(\d+\)/)).toBeVisible();

  await openDemoAccount(page, "trn1");
  await expect(page.getByRole("heading", { name: "Transport Atlas démo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connecter MetaMask" })).toHaveCount(0);
  // Real transaction signed by the demo wallet: pickup of order #5 (ReadyForPickup).
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Confirmer l'enlèvement" }).first().click();
  await expect(page.getByText("Transaction confirmée on-chain.").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("En transit").first()).toBeVisible();

  await openDemoAccount(page, "sel1");
  await expect(page.getByRole("heading", { name: "Boutique Argan démo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connecter MetaMask" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Marquer vendue" }).first()).toBeVisible();
  await expect(page.getByText("Vendue").first()).toBeVisible();
});

test("cooperative accepts the pending order with a real transaction", async ({ page }) => {
  await page.goto(DEMO_URL);
  await openDemoAccount(page, "coop2");
  await expect(page.getByRole("heading", { name: "Coopérative Safran démo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ordre #1" })).toBeVisible();
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Accepter l'ordre" }).click();
  await expect(page.getByRole("button", { name: "Libérer pour l'enlèvement" })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Libérer pour l'enlèvement" }).click();
  await expect(page.getByText("Transaction confirmée on-chain.").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Prêt pour enlèvement").first()).toBeVisible();
});

test("customer space, pending and suspended accounts", async ({ page }) => {
  await page.goto(DEMO_URL);
  await openDemoAccount(page, "cust1");
  await expect(page.getByRole("heading", { name: "Bonjour Client Un démo" })).toBeVisible();
  await expect(page.getByText("Carton #1").first()).toBeVisible();

  await openDemoAccount(page, "pendingCoop");
  await expect(page.getByText("Statut du dossier")).toBeVisible();
  await expect(page.getByText("en attente d'approbation par l'administrateur")).toBeVisible();

  await openDemoAccount(page, "selSuspended");
  await expect(page.getByText("Statut du dossier")).toBeVisible();
  await expect(page.getByText("Votre compte est suspendu")).toBeVisible();
});

test("public verifier gives every expected result and accepts a report", async ({ page }) => {
  const codesPath = path.join(ROOT, ".demo/codes.json");
  test.skip(!fs.existsSync(codesPath), "missing .demo/codes.json");
  const { codes } = JSON.parse(fs.readFileSync(codesPath, "utf8")) as {
    codes: Array<{ expected: string; code: string }>;
  };
  const labels: Record<string, string> = {
    UNKNOWN: "Code inconnu",
    NOT_ACTIVATED: "Non activé",
    ORIGINAL: "Authentique",
    SOLD: "Déjà vendu",
    BLOCKED: "Bloqué",
    CANCELLED: "Annulé",
  };

  await page.goto(`${DEMO_URL}/verifier`);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  const input = page.getByPlaceholder("Ex. 51PB1X9SFP0WC2JEJBBHPQX3WG");

  for (const item of codes) {
    if (await page.getByRole("button", { name: "Nouvelle vérification" }).isVisible()) {
      await page.getByRole("button", { name: "Nouvelle vérification" }).click();
    }
    await input.fill(item.code);
    await page.getByRole("button", { name: "Vérifier", exact: true }).click();
    await expect(
      page.getByRole("img", { name: `Résultat : ${labels[item.expected]}` }),
    ).toBeVisible({ timeout: 20_000 });
  }

  // Report a suspicious product (real POST /api/reports).
  await page
    .getByPlaceholder("Ex. L'emballage semble recollé, code rayé…")
    .fill("Test Playwright : emballage suspect (démo).");
  await page.getByRole("button", { name: "Signaler ce produit comme suspect" }).click();
  await expect(page.getByText("Signalement envoyé")).toBeVisible({ timeout: 20_000 });
});
