import { test, expect } from "@playwright/test";
import { mintSessionCookie } from "./auth-cookie";
import { runSeedScript } from "./db-path";

const PAGES = ["/e2e-tester", "/e2e-tester/brands", "/e2e-tester/media-kit"];

test.describe("create-your-own footer", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ context }) => {
    const profile = runSeedScript();
    await context.addCookies([await mintSessionCookie(profile)]);
  });

  test("every public page ends with one small, muted link to the home page", async ({ page }) => {
    for (const url of PAGES) {
      await page.goto(url);
      const link = page.getByRole("link", { name: "Create your own page" });
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute("href", "/");
      await expect(link).toBeVisible();
      const s = await link.evaluate((el) => {
        const cs = getComputedStyle(el);
        const p = el.closest("[data-profile]")!;
        return { size: parseFloat(cs.fontSize), color: cs.color, muted: getComputedStyle(p).getPropertyValue("--pt-ink-muted").trim(), hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      });
      expect(s.size).toBeLessThanOrEqual(14); // small
      expect(s.hscroll).toBe(false);
      // It is the last thing on the page, below the content.
      const last = await page.evaluate(() => {
        const a = [...document.querySelectorAll("a")].filter((x) => x.offsetParent !== null);
        return a[a.length - 1].textContent;
      });
      expect(last).toBe("Create your own page");
    }
  });

  test("follows the theme's own muted ink", async ({ page }) => {
    await page.goto("/e2e-tester");
    const [linkColor, muted] = await page.getByRole("link", { name: "Create your own page" }).evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--pt-ink-muted)";
      el.closest("[data-profile]")!.appendChild(probe);
      const m = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(el).color, m];
    });
    expect(linkColor).toBe(muted);
  });

  test("sensitive-content gate hides it until the visitor continues", async ({ page }) => {
    await page.goto("/dashboard/settings");
    const toggle = page.getByRole("switch", { name: "Sensitive content" });
    await expect(async () => {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", "true", { timeout: 500 });
    }).toPass();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Saved")).toBeVisible();

    for (const url of PAGES) {
      // The first load right after saving can still see the old value.
      await expect(async () => {
        await page.goto(url);
        await expect(page.getByText("This profile may contain sensitive content")).toBeVisible({ timeout: 1000 });
      }, url).toPass();
      await expect(page.getByRole("link", { name: "Create your own page" })).toHaveCount(0);
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByRole("link", { name: "Create your own page" })).toBeVisible();
    }
  });

  test("the link lands on the existing landing page", async ({ page }) => {
    await page.goto("/e2e-tester");
    await page.getByRole("link", { name: "Create your own page" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
