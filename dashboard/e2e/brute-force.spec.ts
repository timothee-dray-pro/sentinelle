import { expect, test } from "@playwright/test";
import { accounts, login } from "./helpers";

test("lancer le scénario brute force → l'incident apparaît en direct", async ({ browser }) => {
  // Two tabs of the same analyst session: one watches the overview, the other launches the scenario.
  const context = await browser.newContext();
  const overview = await context.newPage();
  await login(overview, accounts.analyst);
  await expect(overview.getByRole("status").filter({ hasText: "En direct" })).toBeVisible();

  const simulator = await context.newPage();
  await simulator.goto("/simulator");
  const card = simulator.getByTestId("scenario-brute-force");
  await card.getByLabel("Variante").selectOption("ssh");
  const launchedAt = Date.now();
  await card.getByRole("button", { name: /Lancer le scénario/ }).click();
  const confirmation = card.getByRole("status");
  await expect(confirmation).toContainText("lignes écrites depuis 203.0.113.");
  const attackerIp = /depuis (203\.0\.113\.\d+)/.exec((await confirmation.textContent()) ?? "")?.[1];
  expect(attackerIp).toBeDefined();

  // No reload: the alert and the incident must arrive over the WebSocket.
  const liveAlert = overview.getByTestId("live-feed").getByRole("link").filter({ hasText: attackerIp ?? "" }).first();
  await expect(liveAlert).toBeVisible();
  await expect(liveAlert).toContainText("Brute force");
  await expect(liveAlert).toContainText("Nouveau");
  await expect(overview.getByTestId("open-incidents").getByRole("link").filter({ hasText: attackerIp ?? "" })).toBeVisible();
  test.info().annotations.push({ type: "latency", description: `${Date.now() - launchedAt} ms entre le clic et l'affichage (écriture, agent, détection, WebSocket)` });

  // The incident groups the alert and links to the alert detail with its MITRE technique.
  await overview.getByTestId("open-incidents").getByRole("link").filter({ hasText: attackerIp ?? "" }).click();
  await expect(overview.getByRole("heading", { name: /alerte.* regroupée/ })).toBeVisible();
  await overview.getByRole("link", { name: /Brute force SSH/ }).first().click();
  await expect(overview.getByRole("link", { name: /T1110/ })).toHaveAttribute("href", "https://attack.mitre.org/techniques/T1110/");
  await expect(overview.getByRole("heading", { name: /Score détaillé/ })).toBeVisible();
  await expect(overview.getByRole("heading", { name: /Événements sources/ })).toBeVisible();
  await context.close();
});

test("un analyste change le statut d'un incident", async ({ page }) => {
  await login(page, accounts.analyst);
  await page.goto("/incidents?status=open");
  await page.getByRole("table").getByRole("link").first().click();
  await page.getByLabel("Nouveau statut").selectOption("in_progress");
  await page.getByLabel("Commentaire (journal d'audit)").fill("Prise en charge par le test E2E");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(page.getByText("Statut mis à jour.")).toBeVisible();
});

test("un lecteur ne peut ni modifier un incident ni ouvrir l'administration", async ({ page }) => {
  await login(page, accounts.reader);
  await expect(page.getByRole("link", { name: "Administration" })).toHaveCount(0);
  await page.goto("/incidents");
  await page.getByRole("table").getByRole("link").first().click();
  await expect(page.getByText("Le rôle Lecteur ne permet pas de modifier le statut.")).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toContainText("réservée au rôle Administrateur");
});

test("la clé d'agent n'est affichée qu'une seule fois", async ({ page }) => {
  await login(page, accounts.admin);
  await page.goto("/admin");
  const name = `e2e-${Date.now()}`;
  await page.getByLabel("Nom de l'agent").fill(name);
  await page.getByRole("button", { name: "Générer une clé" }).click();
  const dialog = page.getByTestId("one-time-key");
  await expect(dialog.getByLabel("Clé d'agent")).toHaveValue(/^snt_[A-Za-z0-9]{8}_/);
  await dialog.getByRole("button", { name: "J'ai copié la clé" }).click();
  await expect(page.getByTestId("one-time-key")).toHaveCount(0);
  await page.reload();
  const row = page.getByRole("table", { name: /Clés d'agent/ }).getByRole("row").filter({ hasText: name });
  await expect(row).toContainText(/snt_[A-Za-z0-9]{8}_…/);
  await expect(page.locator("body")).not.toContainText(/snt_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{20,}/);
  page.once("dialog", (dialog) => void dialog.accept());
  await row.getByRole("button", { name: /Révoquer/ }).click();
  await expect(row).toContainText("Révoquée");
});

test("l'éditeur de règles valide le YAML en temps réel", async ({ page }) => {
  await login(page, accounts.admin);
  await page.goto("/rules/brute-force");
  const editor = page.getByLabel(/Source YAML/);
  await expect(page.getByTestId("rule-valid")).toBeVisible();
  const original = await editor.inputValue();
  await editor.fill(original.replace("threshold: 10", "threshold: -3"));
  await expect(page.getByTestId("rule-errors")).toContainText("threshold");
  await editor.fill(original.replace("severity: high", "severity: high\n  bad: [indent"));
  await expect(page.getByTestId("rule-errors")).toContainText("ligne");
  await editor.fill(original);
  await expect(page.getByTestId("rule-valid")).toBeVisible();
});
