import { test, expect } from "@playwright/test";

test("unauthenticated visit redirects to login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Executive CarWash PR" })).toBeVisible();
  await expect(page.getByLabel("Passcode")).toBeVisible();
});

test("wrong passcode shows error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("wrongpassword");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page.getByText(/incorrect passcode/i)).toBeVisible();
});

test("correct passcode grants access to the dashboard", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Municipios" })).toBeVisible();
});
