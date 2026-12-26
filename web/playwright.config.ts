import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * End-to-end tests run against the production build, because that is what ships: the strict
 * content security policy, prerendering and Cache Components only behave like production there.
 * The claims book comes from the fixtures, so the tests do not depend on the model stage having run.
 * A server already listening on the port is reused, which keeps reruns fast.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 45_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    reducedMotion: "reduce",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm build && pnpm exec next start -H 127.0.0.1 -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      CLAIMSCOPE_DATA_DIR: join(process.cwd(), "tests", "fixtures", "data"),
      // A throwaway review queue, open because this server listens on loopback only.
      CLAIMSCOPE_FEEDBACK_DIR: join(process.cwd(), "..", ".work", "e2e-feedback"),
      CLAIMSCOPE_OPEN_REVIEW: "1",
    },
  },
});
