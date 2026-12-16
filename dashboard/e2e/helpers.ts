import { expect, type Page } from "@playwright/test";

// Local demo accounts from .env.example (override with E2E_* variables).
export const accounts = {
  admin: { email: process.env.E2E_ADMIN_EMAIL ?? "admin@example.com", password: process.env.E2E_ADMIN_PASSWORD ?? "Demo-Admin-Password-2026" },
  analyst: { email: process.env.E2E_ANALYST_EMAIL ?? "analyste@example.com", password: process.env.E2E_ANALYST_PASSWORD ?? "Demo-Analyst-Password-2026" },
  reader: { email: process.env.E2E_READER_EMAIL ?? "lecteur@example.com", password: process.env.E2E_READER_PASSWORD ?? "Demo-Reader-Password-2026" },
};

export async function login(page: Page, account: { email: string; password: string }): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(account.email);
  await page.getByLabel("Mot de passe").fill(account.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Vue d'ensemble" })).toBeVisible();
}
