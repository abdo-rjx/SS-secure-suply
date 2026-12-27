import { expect, test, type Browser } from "@playwright/test";
import {
  ADDRESSES,
  ADMIN_EMAIL,
  KEYS,
  capture,
  googleLogin,
  openUser,
  type Session,
} from "./helpers";

test.describe.configure({ mode: "serial" });

const layoutIssues: string[] = [];
let browserRef: Browser;
let admin: Session;
let coop: Session;
let transporter: Session;
let seller: Session;
let customer: Session;
let visitor: Session;
let coopCodes: string[] = [];

test.beforeAll(async ({ browser }) => {
  browserRef = browser;
  admin = await openUser(browser, {
    email: ADMIN_EMAIL,
    name: "Admin Test",
    sub: "admin-sub",
    privateKey: KEYS.admin,
  });
  coop = await openUser(browser, {
    email: "coop@test.local",
    name: "Coop UI",
    sub: "coop-sub",
    privateKey: KEYS.coop,
  });
  transporter = await openUser(browser, {
    email: "transporter@test.local",
    name: "Transport UI",
    sub: "transporter-sub",
    privateKey: KEYS.transporter,
  });
  seller = await openUser(browser, {
    email: "seller@test.local",
    name: "Seller UI",
    sub: "seller-sub",
    privateKey: KEYS.seller,
  });
  customer = await openUser(browser, {
    email: "customer@test.local",
    name: "Customer UI",
    sub: "customer-sub",
    privateKey:
      "0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6" as `0x${string}`,
  });
  visitor = await openUser(
    browser,
    {
      email: "visitor@test.local",
      name: "Visitor UI",
      sub: "visitor-sub",
      privateKey: KEYS.admin,
    },
    { denyCamera: true },
  );
});

test.afterAll(async () => {
  for (const s of [admin, coop, transporter, seller, customer, visitor]) {
    await s?.context.close();
  }
  expect(layoutIssues, layoutIssues.join("\n")).toEqual([]);
});

test("landing page for a visitor", async () => {
  const { page } = visitor;
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /chaque carton laisse une trace/i }),
  ).toBeVisible();
  await expect(page.getByText("Le registre en direct")).toBeVisible();
  await expect(page.getByText("Le parcours d'un carton")).toBeVisible();
  await capture(page, "landing", layoutIssues);
});

test("login page opens from the landing page", async () => {
  const { page } = visitor;
  await page.goto("/");
  await page.getByRole("button", { name: "Espace acteur" }).click();
  await expect(
    page.getByRole("heading", { name: "Traçabilité de la coopérative au client" }),
  ).toBeVisible();
  await expect(page.getByTestId("google-signin")).toBeVisible();
  await capture(page, "login", layoutIssues);
  await page.getByRole("button", { name: "Retour à l'accueil" }).click();
  await expect(page.getByRole("button", { name: "Espace acteur" })).toBeVisible();
});

test("Google login for a customer opens the customer space", async () => {
  const { page } = customer;
  await googleLogin(page);
  await expect(page.getByText("Espace client", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bonjour Customer UI" })).toBeVisible();
  await capture(page, "customer-space", layoutIssues);
});

test("onboarding: wallet link, role request and pending status", async () => {
  const roles = [
    { session: coop, role: "cooperative", business: "Coop UI" },
    { session: transporter, role: "transporter", business: "Transport UI" },
    { session: seller, role: "seller", business: "Boutique UI" },
  ];
  for (const { session, role, business } of roles) {
    const { page } = session;
    await googleLogin(page);
    await expect(page.getByText("Espace client", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: "S'identifier comme coopérative, transporteur ou vendeur" })
      .click();
    await expect(
      page.getByRole("heading", { name: "S'identifier comme coopérative, transporteur ou vendeur" }),
    ).toBeVisible();
    if (role === "cooperative") await capture(page, "onboarding", layoutIssues);
    await page.locator(`label:has(input[value="${role}"])`).click();
    await page.getByPlaceholder("Ex. Coopérative Atlas").fill(business);
    await page.getByRole("button", { name: "Connecter MetaMask" }).click();
    await expect(page.getByRole("button", { name: "Connecter MetaMask" })).toBeHidden();
    await page.getByRole("button", { name: "Signer et lier mon portefeuille" }).click();
    await expect(page.getByText("Portefeuille lié :")).toBeVisible();
    if (role === "cooperative") await capture(page, "wallet-link", layoutIssues);
    await page.getByRole("button", { name: "Envoyer ma demande" }).click();
    await expect(page.getByText("Statut du dossier")).toBeVisible();
    await expect(page.getByText("en attente d'approbation par l'administrateur")).toBeVisible();
    if (role === "cooperative") await capture(page, "status-pending", layoutIssues);
  }
});

test("admin approves the three actor requests through MetaMask", async () => {
  const { page } = admin;
  await googleLogin(page);
  await expect(page.getByRole("heading", { name: "Demandes et contrat" })).toBeVisible();
  await page.getByRole("button", { name: "Connecter MetaMask" }).click();
  await expect(page.getByRole("button", { name: "Connecter MetaMask" })).toBeHidden();

  const names = ["Coop UI", "Transport UI", "Boutique UI"];
  for (const name of names) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible({
      timeout: 20_000,
    });
  }
  await capture(page, "admin-dashboard", layoutIssues);

  for (const name of names) {
    const card = page
      .locator("div[data-card]")
      .filter({ has: page.getByRole("heading", { name, exact: true }) })
      .filter({ has: page.getByRole("button", { name: /Approuver/ }) });
    await expect(card).toHaveCount(1);
    await card.getByRole("button", { name: /Approuver/ }).click();
    // The approved card leaves the "En attente" list after the chain tx and backend check.
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0, {
      timeout: 20_000,
    });
  }

  await page.getByRole("tab", { name: "Tous" }).click();
  for (const name of names) {
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText("COOP-001").first()).toBeVisible();
  await expect(page.getByText("TRN-001").first()).toBeVisible();
  await expect(page.getByText("SEL-001").first()).toBeVisible();
  await capture(page, "admin-all", layoutIssues);

  for (const [session, heading] of [
    [coop, "Tableau de bord coopérative"],
    [transporter, "Tableau de bord transporteur"],
    [seller, "Tableau de bord vendeur"],
  ] as const) {
    await session.page.getByRole("button", { name: "Actualiser mon statut" }).click();
    await expect(session.page.getByText(heading)).toBeVisible({ timeout: 20_000 });
  }
});

test("cooperative creates a product and a carton, and wrong wallet / rejected tx are refused", async () => {
  const { page, wallet } = coop;
  await expect(page.getByRole("heading", { name: "Coop UI" })).toBeVisible();

  await page.getByLabel("Nom du produit").fill("Huile d'argan UI");
  await page.getByLabel("Description").fill("Huile bio pressee a froid");
  await page.getByLabel("Origine").fill("Essaouira");
  await page.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByText("Fiche enregistrée : Huile d'argan UI")).toBeVisible();

  await page.getByLabel("Nombre d'unités").fill("2");
  await page.getByRole("button", { name: "Générer les codes et créer le carton" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.locator(".print-label")).toHaveCount(2);
  const codeTexts = await dialog.locator(".print-label p.font-mono").allTextContents();
  coopCodes = codeTexts.map((c) => c.trim());
  expect(coopCodes).toHaveLength(2);
  for (const code of coopCodes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  await expect(dialog.getByText(/Carton #1/).first()).toBeVisible({ timeout: 20_000 });
  await capture(page, "carton-codes-modal", layoutIssues, { fullPage: false });
  await dialog.getByRole("button", { name: "J'ai imprimé les codes" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: /Huile d'argan UI \(carton #1\)/ })).toBeVisible({
    timeout: 20_000,
  });
  await capture(page, "cooperative-dashboard", layoutIssues);

  // Wrong wallet: the connected wallet signs with the seller key instead of the cooperative key.
  wallet.setPrivateKey(KEYS.seller);
  await page.getByRole("button", { name: "Générer les codes et créer le carton" }).click();
  await expect(
    page.getByText("Votre portefeuille n'a pas le rôle requis pour cette action."),
  ).toBeVisible({ timeout: 20_000 });
  wallet.setPrivateKey(KEYS.coop);

  // Rejected transaction in the wallet.
  wallet.rejectNext = true;
  await page.getByRole("button", { name: "Générer les codes et créer le carton" }).click();
  await expect(page.getByText("Signature ou transaction refusée dans MetaMask.")).toBeVisible({
    timeout: 20_000,
  });
});

test("seller orders, cooperative accepts and releases, transporter picks up, adds a step and delivers", async () => {
  // Seller creates the order.
  {
    const { page } = seller;
    await expect(page.getByText("Tableau de bord vendeur", { exact: true })).toBeVisible();
    const senderSelect = page.getByLabel("Fournisseur");
    await expect(senderSelect.locator("option")).toHaveCount(2);
    await senderSelect.selectOption({ index: 1 });
    const transporterSelect = page.getByLabel("Transporteur");
    await expect(transporterSelect.locator("option")).toHaveCount(2);
    await transporterSelect.selectOption({ index: 1 });
    await page.getByRole("button", { name: "Créer la commande" }).click();
    await expect(page.getByRole("heading", { name: "Ordre #1" })).toBeVisible({
      timeout: 20_000,
    });
  }

  // Cooperative accepts the order with carton #1 and releases it.
  {
    const { page } = coop;
    await expect(page.getByRole("heading", { name: "Ordre #1" })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: "Accepter l'ordre" }).click();
    await expect(page.getByRole("button", { name: "Libérer pour l'enlèvement" })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: "Libérer pour l'enlèvement" }).click();
    await expect(page.getByText("Prêt pour enlèvement").first()).toBeVisible({
      timeout: 20_000,
    });
    await capture(page, "cooperative-with-order", layoutIssues);
  }

  // Transporter picks up, adds a logistic step and confirms delivery.
  {
    const { page } = transporter;
    await expect(page.getByRole("heading", { name: "Ordre #1" })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: "Confirmer l'enlèvement" }).click();
    await expect(page.getByRole("button", { name: "Confirmer la livraison" })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByLabel("Lieu").fill("Port de Casablanca");
    await page.getByRole("button", { name: "Ajouter l'étape" }).click();
    await expect(page.getByText("Transaction confirmée on-chain.").first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByLabel("Lieu")).toHaveValue("");
    await page.getByRole("button", { name: "Confirmer la livraison" }).click();
    await expect(page.getByText("En attente de réception").first()).toBeVisible({
      timeout: 20_000,
    });
    await capture(page, "transporter-dashboard", layoutIssues);
  }
});

test("seller confirms reception, opens the carton and sells a unit", async () => {
  const { page } = seller;
  page.on("dialog", (d) => void d.accept());
  await expect(page.getByRole("button", { name: "Confirmer la réception" })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Confirmer la réception" }).click();
  await expect(page.getByRole("button", { name: "Ouvrir le carton" })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Ouvrir le carton" }).click();
  await expect(page.getByRole("button", { name: "Marquer vendue" }).first()).toBeVisible({
    timeout: 20_000,
  });
  await capture(page, "seller-dashboard-open", layoutIssues);
  await page.getByRole("button", { name: "Marquer vendue" }).first().click();
  await expect(page.getByText("Vendue").first()).toBeVisible({ timeout: 20_000 });
  await capture(page, "seller-dashboard", layoutIssues);
});

test("public verification: fake code, sold unit, QR fragment and refused camera", async () => {
  const { page } = visitor;
  const codeInput = page.getByPlaceholder("Ex. 51PB1X9SFP0WC2JEJBBHPQX3WG");

  await page.goto("/verifier");
  await expect(
    page.getByRole("heading", { name: "Vérifier l'authenticité d'un produit" }),
  ).toBeVisible();
  await capture(page, "verifier-empty", layoutIssues);

  // Fake code -> UNKNOWN.
  await codeInput.fill("00000000000000000000000000");
  await page.getByRole("button", { name: "Vérifier", exact: true }).click();
  await expect(page.getByRole("img", { name: "Résultat : Code inconnu" })).toBeVisible({
    timeout: 20_000,
  });
  await capture(page, "verifier-unknown", layoutIssues);

  // Sold unit -> SOLD with history and public business names only.
  await page.getByRole("button", { name: "Nouvelle vérification" }).click();
  await codeInput.fill(coopCodes[0]);
  await page.getByRole("button", { name: "Vérifier", exact: true }).click();
  await expect(page.getByRole("img", { name: "Résultat : Déjà vendu" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Unité vendue", { exact: true })).toBeVisible();
  await expect(page.getByText("Coop UI", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Boutique UI", { exact: false }).first()).toBeVisible();
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toContain("coop@test.local");
  expect(bodyText).not.toContain("seller@test.local");
  await capture(page, "verifier-sold", layoutIssues);

  // QR URL form: /verifier#<code> removes the code from the address bar.
  // This is a same-document fragment navigation from the verifier page.
  await page.goto(`/verifier#${coopCodes[0]}`);
  await expect(page).not.toHaveURL(new RegExp(`#${coopCodes[0]}`), { timeout: 20_000 });
  await expect(page.getByRole("img", { name: "Résultat : Déjà vendu" })).toBeVisible({
    timeout: 20_000,
  });
  expect(page.url()).not.toContain(coopCodes[0]);
  expect(new URL(page.url()).hash).toBe("");

  // Refused camera -> French message, manual entry stays available.
  await page.getByRole("button", { name: "Nouvelle vérification" }).click();
  await page.getByRole("button", { name: "Ouvrir la caméra" }).click();
  await expect(
    page.getByText("Accès à la caméra refusé. Autorisez la caméra dans le navigateur ou saisissez le code à la main."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(codeInput).toBeVisible();
  await capture(page, "verifier-camera-refused", layoutIssues);
});

// Keep a reference so the browser is not flagged as unused.
void browserRef;
void ADDRESSES;
