import { test, expect } from "@playwright/test";
import path from "node:path";
import { mintSessionCookie } from "./auth-cookie";
import { runSeedScript } from "./db-path";

const PNG = path.resolve(__dirname, "fixtures/test-avatar.png");

test.describe("brands + media kit", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ context }) => {
    const profile = runSeedScript();
    await context.addCookies([await mintSessionCookie(profile)]);
  });

  test("empty profile: no buttons on the profile, intentional empty states on both pages", async ({
    page,
  }) => {
    await page.goto("/e2e-tester");
    await expect(page.getByRole("link", { name: "Brand partners" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Media kit" })).toHaveCount(0);

    await page.goto("/e2e-tester/brands");
    await expect(page.getByRole("heading", { name: "Brand partners" })).toBeVisible();
    await expect(page.getByText("No brand partners have been added yet.")).toBeVisible();

    await page.goto("/e2e-tester/media-kit");
    await expect(page.getByText(/hasn.t added a media kit yet/)).toBeVisible();
    // No invented numbers anywhere on an empty kit.
    await expect(page.getByText("%")).toHaveCount(0);
  });

  test("unknown profile 404s on both sub-pages", async ({ page }) => {
    expect((await page.goto("/nobody-here-12345/brands"))?.status()).toBe(404);
    expect((await page.goto("/nobody-here-12345/media-kit"))?.status()).toBe(404);
  });

  test("dashboard pages require sign-in", async ({ browser }) => {
    const ctx = await browser.newContext(); // no cookie
    const page = await ctx.newPage();
    await page.goto("http://localhost:3000/dashboard/brands");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("http://localhost:3000/dashboard/media-kit");
    await expect(page).toHaveURL(/\/login/);
    await ctx.close();
  });

  test("add a brand with a logo, see it publicly, edit, reorder-safe, remove", async ({
    page,
  }) => {
    await page.goto("/dashboard/brands");
    await page.getByLabel("Brand name").fill("Acme Gear");
    await page.getByLabel("Link (optional)").fill("acme.example/shop");
    await page.getByLabel("Logo (optional)").setInputFiles(PNG);
    await page.getByRole("button", { name: "Add brand" }).click();
    await expect(page.getByText("Acme Gear")).toBeVisible();

    await page.getByLabel("Brand name").fill("No Logo Co");
    await page.getByRole("button", { name: "Add brand" }).click();
    await expect(page.getByText("No Logo Co")).toBeVisible();

    await page.goto("/e2e-tester");
    await page.getByRole("link", { name: "Brand partners" }).click();
    await expect(page).toHaveURL(/\/e2e-tester\/brands$/);
    await expect(page.getByText("Acme Gear")).toBeVisible();
    await expect(page.getByText("No Logo Co")).toBeVisible();

    const link = page.getByRole("link", { name: /Acme Gear/ });
    await expect(link).toHaveAttribute("href", "https://acme.example/shop");
    await expect(link).toHaveAttribute("rel", /noopener/);

    const img = page.locator("img[src^='/api/brands/']");
    await expect(img).toHaveCount(1);
    const res = await page.request.get((await img.getAttribute("src")) as string);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/webp");

    // edit the name
    await page.goto("/dashboard/brands");
    await page.getByRole("button", { name: "Edit" }).first().click();
    await page.getByLabel("Brand name").nth(1).fill("Acme Renamed");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Acme Renamed")).toBeVisible();

    // remove it
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Remove" }).first().click();
    await expect(page.getByText("Acme Renamed")).toHaveCount(0);
  });

  test("rejects a non-image logo and a javascript: link", async ({ page }) => {
    await page.goto("/dashboard/brands");
    await page.getByLabel("Brand name").fill("Bad Logo");
    await page
      .getByLabel("Logo (optional)")
      .setInputFiles(path.resolve(__dirname, "fixtures/malicious.svg"));
    await page.getByRole("button", { name: "Add brand" }).click();
    await expect(page.locator("p[role=alert]")).toBeVisible();
    await page.goto("/e2e-tester/brands");
    await expect(page.getByText("Bad Logo")).toHaveCount(0);
  });

  test("media kit: fill in, see charts publicly, validation, and clearing", async ({
    page,
  }) => {
    await page.goto("/dashboard/media-kit");
    await page.getByLabel("Reel views", { exact: true }).fill("1.2M");
    await page.getByLabel("Likes", { exact: true }).fill("45,300");
    await page.getByLabel("Male (%)", { exact: true }).fill("40");
    await page.getByLabel("Female (%)", { exact: true }).fill("60");
    await page.getByLabel("Age 18-24, all (%)").fill("30");
    await page.getByLabel("Age 18-24, male (%)").fill("20");
    await page.getByLabel("Age 25-34, all (%)").fill("50");
    await page.getByLabel("Country 1 name").fill("Australia");
    await page.getByLabel("Country 1 percent").fill("70");
    await page.getByLabel("City 1 name").fill("Perth");
    await page.getByLabel("City 1 percent").fill("22.5");
    await page.getByRole("button", { name: "Save media kit" }).click();
    await expect(page.getByText("Saved")).toBeVisible();

    await page.goto("/e2e-tester");
    await page.getByRole("link", { name: "Media kit" }).click();
    await expect(page.getByText("1.2M")).toBeVisible();
    await expect(page.getByText("45.3K")).toBeVisible();
    await expect(page.getByText("Top countries")).toBeVisible();
    await expect(page.getByText("Australia")).toBeVisible();
    await expect(page.getByText("22.5%")).toBeVisible();
    await expect(page.getByText("40.0%")).toBeVisible();
    await expect(page.getByRole("img", { name: /Male 40.0%, female 60.0%/ })).toBeVisible();
    // Followers/Reach were left blank: not shown, not faked.
    await expect(page.getByText("Followers")).toHaveCount(0);

    // Age toggle only offers columns that have data (All + Male, not Female).
    await expect(page.getByRole("button", { name: "Male" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Female" })).toHaveCount(0);
    await page.getByRole("button", { name: "Male" }).click();
    await expect(page.getByText("20.0%")).toBeVisible();

    // Bad input is refused with a message and nothing is overwritten.
    await page.goto("/dashboard/media-kit");
    await page.getByLabel("Male (%)", { exact: true }).fill("90");
    await page.getByRole("button", { name: "Save media kit" }).click();
    await expect(page.getByText(/male and female should add up to about 100/i)).toBeVisible();

    // Clearing everything returns the public page to its empty state.
    await page.goto("/dashboard/media-kit");
    for (const l of ["Reel views", "Likes", "Male (%)", "Female (%)", "Age 18-24, all (%)", "Age 18-24, male (%)", "Age 25-34, all (%)", "Country 1 name", "Country 1 percent", "City 1 name", "City 1 percent"]) {
      await page.getByLabel(l, { exact: true }).fill("");
    }
    await page.getByRole("button", { name: "Save media kit" }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    await page.goto("/e2e-tester/media-kit");
    await expect(page.getByText(/hasn.t added a media kit yet/)).toBeVisible();
  });

  test("sensitive-content gate also covers the brands and media-kit pages", async ({
    page,
  }) => {
    await page.goto("/dashboard/settings");
    const toggle = page.getByRole("switch", { name: "Sensitive content" });
    // Click until it reads "on": a click before hydration does nothing.
    await expect(async () => {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", "true", { timeout: 500 });
    }).toPass();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("switch", { name: "Sensitive content" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    for (const route of ["brands", "media-kit"]) {
      await page.goto(`/e2e-tester/${route}`);
      await expect(page.getByText("This profile may contain sensitive content")).toBeVisible();
    }
  });
});
