import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { plainCase, ringCase } from "./fixtures";
import { expectNoAxeViolations, fontsReady, horizontalOverflow, watchProblems } from "./support";

const PAGES = [
  { path: "/", heading: "Desk" },
  { path: "/context", heading: "Road data" },
  { path: "/review", heading: "Review" },
  { path: "/triage", heading: "Triage" },
  { path: "/network", heading: "Network" },
  { path: "/screen", heading: "Screen" },
  { path: "/law", heading: "Law" },
  { path: "/evals", heading: "Evals" },
  { path: "/method", heading: "Method and limits" },
  { path: `/case/${ringCase.id}`, heading: ringCase.id },
  { path: `/case/${plainCase.id}`, heading: plainCase.id },
] as const;

const WIDTHS = [320, 375, 768, 1280, 1440] as const;

for (const { path, heading } of PAGES) {
  test.describe(path, () => {
    for (const width of WIDTHS) {
      test(`renders cleanly at ${width}px with no sideways scroll`, async ({ page }) => {
        const problems = watchProblems(page);
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path, { waitUntil: "networkidle" });
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await fontsReady(page);
        await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
        expect(problems).toEqual([]);
      });
    }

    for (const scheme of ["light", "dark"] as const) {
      test(`has no WCAG 2.2 AA violations in the ${scheme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path, { waitUntil: "networkidle" });
        await fontsReady(page);
        await expectNoAxeViolations(page);
      });
    }
  });
}

test("the desk comparison shows its baseline on a 320px phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/", { waitUntil: "networkidle" });
  await fontsReady(page);
  const region = page.getByRole("region", { name: "Measured results" });
  await expect(region.getByRole("columnheader", { name: "Plain baseline" })).toBeVisible();
  expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

test("the desk states the problem and labels its results as simulated", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByText("A claims handler has more motor claims than time.")).toBeVisible();
  const results = page.getByRole("region", { name: "What was measured" });
  await expect(results.getByRole("listitem")).toHaveCount(3);
  await expect(results).toContainText("simulated");
});

for (const { path } of PAGES) {
  test(`${path} gives each landmark its own name`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    const { violations } = await new AxeBuilder({ page }).withRules(["landmark-unique"]).analyze();
    expect(violations.flatMap((violation) => violation.nodes.map((node) => node.target))).toEqual([]);
  });
}
