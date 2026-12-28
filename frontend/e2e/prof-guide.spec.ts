import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import { openUser, type Session } from "./helpers";

// Walks through every step of docs/GUIDE_PROF.md on the NORMAL site (no demo
// banner, no demo panel) seeded by scripts/seed-real.sh. Runs only when
// E2E_GUIDE_ACCOUNTS points to .dev/seed-real-accounts.json.
const ACCOUNTS_FILE = process.env.E2E_GUIDE_ACCOUNTS || "";
const API_URL = (process.env.E2E_API_URL || "").replace(/\/$/, "");

interface GuideAccount {
  key: string;
  email: string;
  password: string;
  role: string;
  businessName: string;
  publicId: string | null;
  privateKey: `0x${string}`;
  address: string;
}

function loadAccounts(): Record<string, GuideAccount> {
  if (!ACCOUNTS_FILE || !fs.existsSync(ACCOUNTS_FILE)) return {};
  const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
  const out: Record<string, GuideAccount> = {};
  for (const acc of data.accounts as GuideAccount[]) out[acc.key] = acc;
  return out;
}

const accounts = loadAccounts();
const skip = Object.keys(accounts).length === 0;

test.describe.configure({ mode: "serial" });
test.skip(skip, "E2E_GUIDE_ACCOUNTS is not set (run scripts/e2e-guide.sh)");

const NEW_ACTOR = {
  email: "coop-test@example.com",
  password: "GuideTest-2026!",
  name: "Coopérative Test Guide",
  businessName: "Coopérative Test Guide",
  privateKey:
    "0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6" as `0x${string}`,
};

async function openSession(
  browser: import("@playwright/test").Browser,
  account: { email: string; name: string; sub: string; privateKey: `0x${string}` },
): Promise<Session> {
  const session = await openUser(browser, account);
  session.page.on("dialog", (d) => void d.accept());
  return session;
}

async function passwordLogin(page: Page, email: string, password: string) {
  await page.goto("/");
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
  await expect(page.getByTestId("demo-toggle")).toHaveCount(0);
  await page.getByRole("button", { name: "Espace acteur" }).click();
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
}

async function connectWallet(page: Page) {
  const button = page.getByRole("button", { name: "Connecter MetaMask" });
  if ((await button.count()) > 0) {
    await button.first().click();
    await expect(button).toHaveCount(0, { timeout: 15_000 });
  }
}

async function logout(page: Page) {
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("button", { name: "Espace acteur" })).toBeVisible();
}

async function selectByText(page: Page, label: string, text: string) {
  const select = page.getByLabel(label);
  const value = await select.evaluate((el, wanted) => {
    const options = Array.from((el as HTMLSelectElement).options);
    return options.find((o) => (o.textContent ?? "").includes(wanted))?.value ?? "";
  }, text);
  expect(value, `option containing "${text}" in "${label}"`).not.toBe("");
  await select.selectOption(value);
}

async function addProduct(page: Page, name: string, description: string, origin: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Enregistrer la fiche" }) });
  await form.getByLabel("Nom du produit").fill(name);
  await form.getByLabel("Description").fill(description);
  await form.getByLabel("Origine").fill(origin);
  await form.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByText(`Fiche enregistrée : ${name}`)).toBeVisible({ timeout: 20_000 });
}

function productItem(page: Page, text: string) {
  return page.locator("li[data-product-id]").filter({ hasText: text });
}

let browserRef: import("@playwright/test").Browser;
const sessions: Record<string, Session> = {};

test.beforeAll(async ({ browser }) => {
  browserRef = browser;
  for (const key of ["coop1", "coop2", "trn1", "trn2", "sel1", "sel2", "admin"]) {
    const acc = accounts[key];
    sessions[key] = await openSession(browser, {
      email: acc.email,
      name: acc.businessName,
      sub: `guide-${key}`,
      privateKey: acc.privateKey,
    });
  }
});

test.afterAll(async () => {
  for (const s of Object.values(sessions)) await s?.context.close();
});

test("1. coopérative : ajouter, modifier, supprimer, archiver et restaurer un produit", async () => {
  const page = sessions.coop1.page;
  const coop = accounts.coop1;
  await passwordLogin(page, coop.email, coop.password);
  await expect(page.getByRole("heading", { name: "Coopérative Tafdna" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
  await connectWallet(page);

  // Add
  await addProduct(page, "Produit test Tafdna", "Produit créé pendant la démonstration", "Essaouira");
  await expect(productItem(page, "Produit test Tafdna").first()).toBeVisible();

  // Edit
  const item = productItem(page, "Produit test Tafdna").first();
  await item.getByRole("button", { name: "Modifier" }).click();
  await item.getByLabel("Nom du produit").fill("Produit test Tafdna modifié");
  await item.getByRole("button", { name: "Enregistrer les modifications" }).click();
  await expect(page.getByText("Fiche modifiée : Produit test Tafdna modifié.")).toBeVisible({
    timeout: 20_000,
  });
  const edited = productItem(page, "Produit test Tafdna modifié").first();
  await expect(edited).toBeVisible();

  // Delete an unused product (real delete, with confirmation)
  await edited.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByText(/Supprimer définitivement la fiche/)).toBeVisible();
  await edited.getByRole("button", { name: "Confirmer la suppression" }).click();
  await expect(page.getByText("Fiche supprimée : Produit test Tafdna modifié.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(productItem(page, "Produit test Tafdna")).toHaveCount(0);

  // A used product offers Archiver, not Supprimer
  const argan = productItem(page, "Huile d'argan démo").first();
  await expect(argan.getByText("Utilisé par un carton")).toBeVisible();
  await expect(argan.getByRole("button", { name: "Supprimer" })).toHaveCount(0);
  await argan.getByRole("button", { name: "Archiver" }).click();
  await expect(page.getByText(/Produit archivé : Huile d'argan démo/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Fiches archivées (1)")).toBeVisible();
  // Hidden from the new-carton select
  const productSelect = page.getByLabel("Fiche produit");
  const hasOption = await productSelect.evaluate(
    (el) => Array.from((el as HTMLSelectElement).options).some((o) => o.textContent?.includes("Huile d'argan démo")),
  );
  expect(hasOption).toBe(false);

  // Still resolvable by hash for verification and history
  if (API_URL) {
    const hash = await argan.locator("p.break-all").innerText();
    const res = await page.request.get(`${API_URL}/api/products/${hash.trim()}`);
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body.name).toBe("Huile d'argan démo");
    expect(body.archived_at).toBeTruthy();
  }

  // Restore
  const archivedItem = productItem(page, "Huile d'argan démo").filter({ hasText: "Archivé" }).first();
  await archivedItem.getByRole("button", { name: "Restaurer" }).click();
  await expect(page.getByText(/Produit restauré : Huile d'argan démo/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Fiches archivées (1)")).toHaveCount(0);
  const back = await productSelect.evaluate(
    (el) => Array.from((el as HTMLSelectElement).options).some((o) => o.textContent?.includes("Huile d'argan démo")),
  );
  expect(back).toBe(true);
});

test("2. créer un carton pour un nouveau produit", async () => {
  const page = sessions.coop1.page;
  await addProduct(page, "Carton test Tafdna", "Lot de démonstration", "Essaouira");
  await selectByText(page, "Fiche produit", "Carton test Tafdna");
  const countInput = page.getByLabel("Nombre d'unités");
  await countInput.fill("1");
  await page.getByRole("button", { name: "Générer les codes et créer le carton" }).click();
  await expect(
    page.getByRole("heading", { name: "Codes et QR à imprimer — affichés une seule fois" }),
  ).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "J'ai imprimé les codes" }).click();
  await expect(page.getByText(/Carton test Tafdna \(carton #\d+\)/).first()).toBeVisible({
    timeout: 20_000,
  });
  // The new product is now used: Archiver instead of Supprimer
  const item = productItem(page, "Carton test Tafdna").first();
  await expect(item.getByText("Utilisé par un carton")).toBeVisible();
  await expect(item.getByRole("button", { name: "Supprimer" })).toHaveCount(0);
});

let firstOrderNumber = 0;
let secondOrderNumber = 0;

test("3. nouvelle commande avec un autre fournisseur et un autre transporteur", async () => {
  const page = sessions.sel1.page;
  const sel1 = accounts.sel1;
  await passwordLogin(page, sel1.email, sel1.password);
  await expect(page.getByRole("heading", { name: "Boutique Argana" })).toBeVisible({
    timeout: 20_000,
  });
  await connectWallet(page);

  await selectByText(page, "Fournisseur", "Coopérative Aït Baamrane");
  await selectByText(page, "Transporteur", "Souss Logistique");
  await page.getByLabel("Nombre de cartons").fill("1");
  await page.getByRole("button", { name: "Créer la commande" }).click();

  const buyerSection = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Mes commandes (acheteur)" }) });
  const card = buyerSection
    .locator("div[data-card]")
    .filter({ has: page.getByRole("heading", { name: /^Ordre #\d+$/ }) })
    .filter({ hasText: "Souss Logistique" })
    .filter({ hasText: "Demandée" })
    .first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText("Coopérative Aït Baamrane").first()).toBeVisible();
  const title = await card.getByRole("heading", { name: /^Ordre #\d+$/ }).innerText();
  firstOrderNumber = Number(title.replace("Ordre #", ""));

  // The supplier accepts and releases the order.
  const coopPage = sessions.coop2.page;
  const coop = accounts.coop2;
  await passwordLogin(coopPage, coop.email, coop.password);
  await expect(coopPage.getByRole("heading", { name: "Coopérative Aït Baamrane" })).toBeVisible({
    timeout: 20_000,
  });
  await connectWallet(coopPage);
  const coopOrder = coopPage
    .locator("div[data-card]")
    .filter({ has: coopPage.getByRole("heading", { name: `Ordre #${firstOrderNumber}`, exact: true }) })
    .first();
  await expect(coopOrder).toBeVisible({ timeout: 30_000 });
  await coopOrder.locator('label:has-text("Safran démo") input[type="checkbox"]').check();
  await coopOrder.getByRole("button", { name: "Accepter l'ordre" }).click();
  await expect(coopOrder.getByRole("button", { name: "Libérer pour l'enlèvement" })).toBeVisible({
    timeout: 30_000,
  });
  await coopOrder.getByRole("button", { name: "Libérer pour l'enlèvement" }).click();
  await expect(coopOrder.getByText("Prêt pour enlèvement").first()).toBeVisible({
    timeout: 30_000,
  });
});

test("4. le transporteur refuse, puis nouvelle commande avec un autre transporteur", async () => {
  const trnPage = sessions.trn2.page;
  const trn = accounts.trn2;
  await passwordLogin(trnPage, trn.email, trn.password);
  await expect(trnPage.getByRole("heading", { name: "Souss Logistique" })).toBeVisible({
    timeout: 20_000,
  });
  await connectWallet(trnPage);
  const trnOrder = trnPage
    .locator("div[data-card]")
    .filter({ has: trnPage.getByRole("heading", { name: `Ordre #${firstOrderNumber}`, exact: true }) })
    .first();
  await expect(trnOrder).toBeVisible({ timeout: 30_000 });
  await trnOrder.getByRole("button", { name: "Refuser le transport" }).click();
  await expect(trnOrder.getByText("Annulée").first()).toBeVisible({ timeout: 30_000 });

  // Seller orders again with another transporter.
  const page = sessions.sel1.page;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Boutique Argana" })).toBeVisible({
    timeout: 20_000,
  });
  const buyerSection = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Mes commandes (acheteur)" }) });
  await expect(buyerSection.getByRole("heading", { name: /^Ordre #\d+$/ }).first()).toBeVisible({
    timeout: 30_000,
  });
  const headingsBefore = await buyerSection
    .getByRole("heading", { name: /^Ordre #\d+$/ })
    .allInnerTexts();
  await selectByText(page, "Fournisseur", "Coopérative Aït Baamrane");
  await selectByText(page, "Transporteur", "Atlas Fret Express");
  await page.getByLabel("Nombre de cartons").fill("1");
  await page.getByRole("button", { name: "Créer la commande" }).click();

  await expect
    .poll(
      async () =>
        (await buyerSection.getByRole("heading", { name: /^Ordre #\d+$/ }).allInnerTexts()).length,
      { timeout: 30_000 },
    )
    .toBeGreaterThan(headingsBefore.length);
  const headingsAfter = await buyerSection
    .getByRole("heading", { name: /^Ordre #\d+$/ })
    .allInnerTexts();
  const newTitle = headingsAfter.find((t) => !headingsBefore.includes(t));
  expect(newTitle, "new order title").toBeTruthy();
  secondOrderNumber = Number(String(newTitle).replace("Ordre #", ""));
  expect(secondOrderNumber).toBeGreaterThan(firstOrderNumber);
  const card = buyerSection
    .locator("div[data-card]")
    .filter({ has: page.getByRole("heading", { name: String(newTitle), exact: true }) })
    .first();
  await expect(card.getByText("Atlas Fret Express").first()).toBeVisible();
  await expect(card.getByText("Demandée", { exact: true }).first()).toBeVisible();
});

test("5. un vendeur revend une unité à un autre vendeur", async () => {
  const page = sessions.sel1.page;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Boutique Argana" })).toBeVisible({
    timeout: 20_000,
  });
  const carton = page
    .locator("div[data-card]")
    .filter({ has: page.getByRole("heading", { name: "Huile d'argan démo (carton #1)" }) })
    .first();
  await expect(carton).toBeVisible({ timeout: 20_000 });
  const availableUnit = carton.locator("li").filter({ hasText: "Disponible" }).filter({ hasText: "Offrir à un vendeur" }).first();
  await expect(availableUnit).toBeVisible();
  await selectByText(availableUnit, "Offrir à un vendeur", "Maison des Épices");
  await availableUnit.getByRole("button", { name: "Offrir l'unité" }).click();
  await expect(carton.getByText(/Offre →/).first()).toBeVisible({ timeout: 30_000 });

  const sel2Page = sessions.sel2.page;
  const sel2 = accounts.sel2;
  await passwordLogin(sel2Page, sel2.email, sel2.password);
  await expect(sel2Page.getByRole("heading", { name: "Maison des Épices" })).toBeVisible({
    timeout: 20_000,
  });
  await connectWallet(sel2Page);
  const offers = sel2Page
    .locator("section")
    .filter({ has: sel2Page.getByRole("heading", { name: "Unités offertes à vous" }) });
  await expect(offers.getByRole("button", { name: "Accepter l'unité" }).first()).toBeVisible({
    timeout: 20_000,
  });
  await offers.getByRole("button", { name: "Accepter l'unité" }).first().click();
  await expect(offers).toHaveCount(0, { timeout: 30_000 });
  // The accepted unit now shows in the buyer-seller's own cartons.
  const resold = sel2Page
    .locator("div[data-card]")
    .filter({ has: sel2Page.getByRole("heading", { name: "Huile d'argan démo (carton #1)" }) })
    .filter({ hasText: "Marquer vendue" })
    .first();
  await expect(resold).toBeVisible({ timeout: 30_000 });
});

test("6. admin approuve un nouvel acteur puis suspend un acteur", async () => {
  const actor = await openSession(browserRef, {
    email: NEW_ACTOR.email,
    name: NEW_ACTOR.name,
    sub: "guide-new-actor",
    privateKey: NEW_ACTOR.privateKey,
  });
  const page = actor.page;
  await page.goto("/");
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
  await page.getByRole("button", { name: "Espace acteur" }).click();
  await page.getByRole("tab", { name: "Créer un compte" }).click();
  await page.getByPlaceholder("Ex. Salma Bennani").fill(NEW_ACTOR.name);
  await page.getByLabel("E-mail").fill(NEW_ACTOR.email);
  await page.getByLabel("Mot de passe").fill(NEW_ACTOR.password);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByText("Espace client", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: `Bonjour ${NEW_ACTOR.name}` })).toBeVisible();

  await page
    .getByRole("button", { name: "S'identifier comme coopérative, transporteur ou vendeur" })
    .click();
  await page.locator('label:has(input[value="cooperative"])').click();
  await page.getByLabel("Nom de l'activité").fill(NEW_ACTOR.businessName);
  await connectWallet(page);
  await page.getByRole("button", { name: "Signer et lier mon portefeuille" }).click();
  await expect(page.getByText("Portefeuille lié :")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Envoyer ma demande" }).click();
  await expect(page.getByText("Statut du dossier")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("en attente d'approbation par l'administrateur")).toBeVisible();

  // Admin approves the pending request.
  const adminPage = sessions.admin.page;
  const admin = accounts.admin;
  await passwordLogin(adminPage, admin.email, admin.password);
  await expect(adminPage.getByRole("heading", { name: "Demandes et contrat" })).toBeVisible({
    timeout: 20_000,
  });
  await connectWallet(adminPage);
  const pendingCard = adminPage
    .locator("div[data-card]")
    .filter({ has: adminPage.getByRole("heading", { name: NEW_ACTOR.businessName, exact: true }) })
    .filter({ has: adminPage.getByRole("button", { name: /Approuver/ }) })
    .first();
  await expect(pendingCard).toBeVisible({ timeout: 20_000 });
  await pendingCard.getByRole("button", { name: /Approuver/ }).click();
  await expect(adminPage.getByText("Action enregistrée et transaction vérifiée on-chain.").first()).toBeVisible({
    timeout: 40_000,
  });
  await expect(pendingCard).toHaveCount(0, { timeout: 20_000 });

  await adminPage.getByRole("tab", { name: "Approuvés" }).click();
  const approvedCard = adminPage
    .locator("div[data-card]")
    .filter({ has: adminPage.getByRole("heading", { name: "Coopérative Test Guide", exact: true }) })
    .first();
  await expect(approvedCard).toBeVisible({ timeout: 20_000 });
  await expect(approvedCard.getByText("COOP-003").first()).toBeVisible();

  // Admin suspends an existing actor.
  const sellerCard = adminPage
    .locator("div[data-card]")
    .filter({ has: adminPage.getByRole("heading", { name: "Maison des Épices", exact: true }) })
    .filter({ has: adminPage.getByRole("button", { name: /Suspendre/ }) })
    .first();
  await expect(sellerCard).toBeVisible({ timeout: 20_000 });
  await sellerCard.getByRole("button", { name: /Suspendre/ }).click();
  await expect(adminPage.getByText("Action enregistrée et transaction vérifiée on-chain.").first()).toBeVisible({
    timeout: 40_000,
  });
  await expect(sellerCard).toHaveCount(0, { timeout: 20_000 });
  await adminPage.getByRole("tab", { name: "Suspendus" }).click();
  await expect(
    adminPage
      .locator("div[data-card]")
      .filter({ has: adminPage.getByRole("heading", { name: "Maison des Épices", exact: true }) })
      .first(),
  ).toBeVisible({ timeout: 20_000 });
  await actor.context.close();
});
