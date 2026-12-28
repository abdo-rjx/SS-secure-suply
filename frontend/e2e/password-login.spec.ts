import { expect, test } from "@playwright/test";
import fs from "node:fs";

// Real accounts created by scripts/seed-real.sh against the NORMAL dev stack
// (no demo mode). Skipped unless E2E_REAL_ACCOUNTS points to
// .dev/seed-real-accounts.json.
const ACCOUNTS_FILE = process.env.E2E_REAL_ACCOUNTS || "";
const EXPECT_NO_GOOGLE = process.env.E2E_EXPECT_NO_GOOGLE === "1";

interface RealAccount {
  key: string;
  email: string;
  password: string;
  role: "admin" | "cooperative" | "transporter" | "seller" | "client";
  roleLabel: string;
  name: string;
  businessName: string;
  publicId: string | null;
}

function loadAccounts(): RealAccount[] {
  if (!ACCOUNTS_FILE || !fs.existsSync(ACCOUNTS_FILE)) return [];
  const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
  return data.accounts as RealAccount[];
}

test.describe.configure({ mode: "serial" });

test("login page hides Google when VITE_GOOGLE_CLIENT_ID is empty", async ({ browser }) => {
  test.skip(!EXPECT_NO_GOOGLE, "set E2E_EXPECT_NO_GOOGLE=1 against a server built without Google");
  const accounts = loadAccounts();
  test.skip(accounts.length === 0, "E2E_REAL_ACCOUNTS is not set");
  const context = await browser.newContext({ locale: "fr-FR" });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Espace acteur" }).click();
  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(page.getByLabel("Mot de passe")).toBeVisible();
  await expect(page.getByTestId("google-signin")).toHaveCount(0);
  await expect(page.getByText("ou avec Google")).toHaveCount(0);
  // Password login still works without Google.
  const client = accounts.find((a) => a.role === "client");
  if (client) {
    await page.getByLabel("E-mail").fill(client.email);
    await page.getByLabel("Mot de passe").fill(client.password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await expect(page.getByText("Espace client", { exact: true })).toBeVisible({ timeout: 20_000 });
  }
  await context.close();
});

test("wrong password shows the generic error", async ({ browser }) => {
  const accounts = loadAccounts();
  test.skip(accounts.length === 0, "E2E_REAL_ACCOUNTS is not set");
  const account = accounts.find((a) => a.role === "client") || accounts[0];
  const context = await browser.newContext({ locale: "fr-FR" });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "Espace acteur" }).click();
  await page.getByLabel("E-mail").fill(account.email);
  await page.getByLabel("Mot de passe").fill("mauvais-mot-de-passe");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page.getByText("E-mail ou mot de passe incorrect.")).toBeVisible({
    timeout: 20_000,
  });
  await context.close();
});

const accounts = loadAccounts();
for (const account of accounts) {
  test(`normal mode: password login as ${account.role} (${account.email})`, async ({ browser }) => {
    test.skip(accounts.length === 0, "E2E_REAL_ACCOUNTS is not set");
    const context = await browser.newContext({ locale: "fr-FR" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByTestId("demo-banner")).toHaveCount(0);
    await expect(page.getByTestId("demo-toggle")).toHaveCount(0);
    await page.getByRole("button", { name: "Espace acteur" }).click();
    await page.getByLabel("E-mail").fill(account.email);
    await page.getByLabel("Mot de passe").fill(account.password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();

    if (account.role === "admin") {
      await expect(page.getByRole("heading", { name: "Demandes et contrat" })).toBeVisible({
        timeout: 20_000,
      });
    } else if (account.role === "client") {
      await expect(page.getByText("Espace client", { exact: true })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole("heading", { name: `Bonjour ${account.name}` })).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { name: account.businessName })).toBeVisible({
        timeout: 20_000,
      });
      if (account.publicId) {
        await expect(page.getByText(account.publicId).first()).toBeVisible();
      }
    }
    // Still no demo chrome after login.
    await expect(page.getByTestId("demo-banner")).toHaveCount(0);
    await expect(page.getByTestId("demo-toggle")).toHaveCount(0);
    await context.close();
  });
}
