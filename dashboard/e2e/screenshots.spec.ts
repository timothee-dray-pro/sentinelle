/**
 * Documentation screenshots and demo GIF frames. Run against a fresh stack filled by scripts/demo.py:
 *   make demo-screenshots
 * Writes docs/screenshots/*.png and docs/demo/frames/*.png (assembled by scripts/make_gif.py).
 */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { accounts, login } from "./helpers";

const docs = resolve(import.meta.dirname, "../../docs");
const shots = resolve(docs, "screenshots");
const frames = resolve(docs, "demo/frames");

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
}

async function shoot(page: Page, name: string, fullPage = false) {
  await settle(page);
  await page.screenshot({ path: resolve(shots, `${name}.png`), fullPage });
}

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
});

test("captures d'écran des pages", async ({ page }) => {
  await page.goto("/login");
  await shoot(page, "01-connexion");
  await login(page, accounts.admin);
  await expect(page.getByRole("status").filter({ hasText: "En direct" })).toBeVisible();
  await shoot(page, "02-vue-ensemble", true);

  await page.goto("/incidents");
  await shoot(page, "03-incidents");
  await page.getByRole("table").getByRole("link").filter({ hasText: /Brute force SSH/ }).first().click();
  await shoot(page, "04-incident");
  await page.getByRole("link", { name: /Brute force SSH/ }).first().click();
  await expect(page.getByRole("heading", { name: /Score détaillé/ })).toBeVisible();
  await shoot(page, "05-alerte", true);

  await page.goto("/rules");
  await shoot(page, "06-regles");
  await page.goto("/rules/sql-injection");
  await expect(page.getByTestId("rule-valid")).toBeVisible();
  await shoot(page, "07-editeur-regle");
  const editor = page.getByLabel(/Source YAML/);
  const source = await editor.inputValue();
  await editor.fill(source.replace("severity: high", "severity: extreme"));
  await expect(page.getByTestId("rule-errors")).toBeVisible();
  await editor.evaluate((element) => element.parentElement?.scrollTo(0, 0));
  await shoot(page, "08-editeur-regle-erreur");

  await page.goto("/simulator");
  await shoot(page, "09-simulateur");
  await page.goto("/admin");
  await page.getByLabel("Nom de l'agent").fill("web-02");
  await page.getByRole("button", { name: "Générer une clé" }).click();
  await expect(page.getByTestId("one-time-key")).toBeVisible();
  await shoot(page, "10-administration");
  await page.getByRole("button", { name: "J'ai copié la clé" }).click();
  // The key shown in the screenshot must not stay valid.
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Révoquer la clé web-02" }).click();
  await expect(page.getByRole("table", { name: /Clés d'agent/ }).getByRole("row").filter({ hasText: "web-02" })).toContainText("Révoquée");

  // Dark mode
  await page.goto("/");
  await page.getByRole("button", { name: "Activer le mode sombre" }).click();
  await shoot(page, "11-vue-ensemble-sombre", true);
  await page.goto("/incidents");
  await shoot(page, "12-incidents-sombre");
  await page.getByRole("button", { name: "Activer le mode clair" }).click();
});

test("capture mobile 360 px", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const page = await context.newPage();
  await login(page, accounts.analyst);
  await shoot(page, "13-mobile-vue-ensemble");
  await page.getByRole("button", { name: "Menu" }).click();
  await shoot(page, "14-mobile-menu");
  await context.close();
});

test("images de la démonstration brute force → incident en direct", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const overview = await context.newPage();
  await login(overview, accounts.analyst);
  await settle(overview);
  let index = 0;
  const frame = async (page: Page, repeat = 1) => {
    const path = resolve(frames, `${String(index).padStart(3, "0")}.png`);
    await page.screenshot({ path });
    for (let i = 1; i < repeat; i += 1) {
      index += 1;
      await page.screenshot({ path: resolve(frames, `${String(index).padStart(3, "0")}.png`) });
    }
    index += 1;
  };

  await frame(overview, 4);
  const simulator = await context.newPage();
  await simulator.goto("/simulator");
  await settle(simulator);
  const card = simulator.getByTestId("scenario-brute-force");
  await card.getByLabel("Variante").selectOption("ssh");
  await card.getByRole("button", { name: /Lancer le scénario/ }).hover();
  await frame(simulator, 4);
  await card.getByRole("button", { name: /Lancer le scénario/ }).click();
  await expect(card.getByRole("status")).toBeVisible();
  await frame(simulator, 3);
  const ip = /depuis (203\.0\.113\.\d+)/.exec((await card.getByRole("status").textContent()) ?? "")?.[1] ?? "";

  await overview.bringToFront();
  const live = overview.getByTestId("live-feed").getByRole("link").filter({ hasText: ip }).first();
  for (let i = 0; i < 6 && !(await live.isVisible()); i += 1) {
    await frame(overview);
    await overview.waitForTimeout(200);
  }
  await expect(live).toBeVisible();
  await frame(overview, 6);
  await overview.getByTestId("open-incidents").getByRole("link").filter({ hasText: ip }).click();
  await settle(overview);
  await frame(overview, 5);
  await overview.getByRole("link", { name: /Brute force SSH/ }).first().click();
  await expect(overview.getByRole("heading", { name: /Score détaillé/ })).toBeVisible();
  await settle(overview);
  await frame(overview, 6);
  await context.close();
});
