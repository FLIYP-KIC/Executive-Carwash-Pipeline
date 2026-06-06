import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
}

test("satellite toggle switches the basemap and keeps the map rendered", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");

  const btn = page.getByRole("button", { name: "Satellite" });
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute("aria-pressed", "false");

  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();

  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
});
