import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
}

test("parcels map shows the legend", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await expect(page.getByRole("button", { name: /^Legend/ })).toBeVisible();
  await expect(page.getByText("Parcel score")).toBeVisible();
});

test("scoring reference dialog opens and closes", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await page.getByRole("button", { name: /what do the scores mean/i }).click();
  await expect(
    page.getByRole("heading", { name: /scoring & zoning reference/i })
  ).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(
    page.getByRole("heading", { name: /scoring & zoning reference/i })
  ).toHaveCount(0);
});

test("applying a municipio filter updates the URL", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  const sidebar = page.getByRole("complementary", { name: "Parcel filters" });
  await sidebar.getByRole("checkbox").first().check();
  await sidebar.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/municipios=/);
});

test("clear resets filters", async ({ page }) => {
  await login(page);
  await page.goto("/parcels?municipios=DORADO");
  const sidebar = page.getByRole("complementary", { name: "Parcel filters" });
  await sidebar.getByRole("button", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/parcels$/);
});
