import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mintSessionCookie } from "./auth-cookie";
import { runSeedScript, TEST_DATABASE_URL } from "./db-path";

function seedConnection(mode?: "hidden") {
  execFileSync("npx", ["tsx", path.join(__dirname, "seed-connection.ts"), ...(mode ? [mode] : [])], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}

test.describe("platform sync", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ context }) => {
    const profile = runSeedScript();
    await context.addCookies([await mintSessionCookie(profile)]);
  });

  test("not configured: dashboard degrades cleanly and offers no dead Connect button", async ({ page }) => {
    await page.goto("/dashboard/media-kit");
    await expect(page.getByRole("heading", { name: "Connect your accounts" })).toBeVisible();
    await expect(page.getByText("isn’t switched on for this site yet").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Connect Instagram/ })).toHaveCount(0);
    // Honest about what each platform does not give.
    await expect(page.getByText(/enter those by hand/)).toBeVisible();
  });

  test("OAuth callback refuses a missing/forged state and never connects", async ({ page }) => {
    await page.goto("/api/platforms/instagram/callback?code=abc&state=forged");
    await expect(page).toHaveURL(/\/dashboard\/media-kit\?platform=state/);
    await expect(page.getByText(/expired or didn.t match/)).toBeVisible();
    expect((await page.request.get("/api/platforms/nope/callback")).status()).toBe(404);
  });

  test("callback needs a signed-in user", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("http://localhost:3000/api/platforms/instagram/callback?code=a&state=b");
    await expect(page).toHaveURL(/\/login/);
    await ctx.close();
  });

  test("synced numbers show on the public kit, labelled with their source; manual entries win and stay labelled", async ({ page }) => {
    // Owner types countries by hand; Instagram also has countries.
    await page.goto("/dashboard/media-kit");
    await page.locator('input[name="countries_name_0"]').fill("New Zealand");
    await page.locator('input[name="countries_pct_0"]').fill("100");
    await page.getByRole("button", { name: /save/i }).first().click();
    await expect(page.getByText(/saved/i).first()).toBeVisible();

    seedConnection();
    await page.goto("/e2e-tester");
    await page.getByRole("link", { name: "Media kit" }).click();
    await expect(page.getByRole("heading", { name: "Instagram" })).toBeVisible();
    await expect(page.getByText("4.32K").or(page.getByText("4,321"))).toBeVisible();

    const countries = page.locator('section:has(> h3:text-is("Top countries"))');
    await expect(countries.getByText("New Zealand")).toBeVisible();
    await expect(countries.getByText("Source: Entered by the creator")).toBeVisible();
    await expect(page.getByText("Australia")).toHaveCount(0); // synced value never overrides the manual group

    const gender = page.locator('section:has(> h3:text-is("Gender"))');
    await expect(gender.getByText(/Source: Instagram, last 30 days · synced 20 Dec 2026/)).toBeVisible();
    const cities = page.locator('section:has(> h3:text-is("Top cities"))');
    await expect(cities.getByText("Sydney")).toBeVisible();
  });

  test("hiding a connection removes it from the public page", async ({ page }) => {
    seedConnection("hidden");
    await page.goto("/e2e-tester/media-kit");
    await expect(page.getByText(/hasn.t added a media kit yet/)).toBeVisible();
    await page.goto("/e2e-tester");
    await expect(page.getByRole("link", { name: "Media kit" })).toHaveCount(0);
  });

  test("no token material reaches the browser", async ({ page }) => {
    seedConnection();
    for (const url of ["/dashboard/media-kit", "/e2e-tester/media-kit"]) {
      const html = await (await page.request.get(url)).text();
      expect(html).not.toContain("v1.placeholder");
      expect(html).not.toContain("accessTokenEnc");
    }
  });
});
