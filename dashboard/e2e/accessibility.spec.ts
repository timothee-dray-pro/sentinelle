import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { accounts, login } from "./helpers";

async function audit(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${label}: ${v.id} (${v.nodes.length})`)).toEqual([]);
}

for (const theme of ["light", "dark"] as const) {
  test(`aucune violation WCAG AA grave, thème ${theme} @mobile`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("sentinelle.theme", value), theme);
    await page.goto("/login");
    await audit(page, "login");
    await login(page, accounts.admin);
    await page.waitForLoadState("networkidle");
    await audit(page, "overview");
    for (const path of ["/incidents", "/rules", "/rules/sql-injection", "/simulator", "/admin"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await audit(page, path);
    }
    await page.goto("/incidents");
    await page.getByRole("table").getByRole("link").first().click();
    await page.getByRole("link", { name: /—|Brute|Scan|Injection|Traversée|Requête|Connexion|Password/ }).first().waitFor();
    await audit(page, "incident");
  });
}

test("navigable au clavier : lien d'évitement puis navigation @mobile", async ({ page }) => {
  await login(page, accounts.analyst);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Aller au contenu" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#contenu")).toBeFocused();
});

test("aucun défilement horizontal à 360 px @mobile", async ({ page }) => {
  await login(page, accounts.analyst);
  for (const path of ["/", "/incidents", "/rules", "/simulator"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
