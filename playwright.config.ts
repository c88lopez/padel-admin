import { defineConfig, devices } from "@playwright/test"
import {
  COMMUNICATIONS_API_KEY,
  COMMUNICATIONS_EVENTS_SECRET,
  FAKE_COMMUNICATIONS_URL,
  PLATFORM_API_KEY,
} from "./e2e/helpers"

// E2E runs on its own port + database so it never touches your dev server (3003)
// or dev DB. The app reads `DATABASE_URL` from the environment (injected below),
// which wins over `.env`, so the E2E server talks to a disposable database.
// The app serves each organization on its own subdomain of APP_BASE_URL's host
// (the bare host is a 404), so the suite runs in the default organization.
// Chromium and Node both resolve *.localhost to loopback.
const PORT = 3100
const APP_BASE_URL = `http://localhost:${PORT}`
const baseURL = `http://default.localhost:${PORT}`

// CI sets DATABASE_URL to its throwaway Postgres service. Locally it's only
// E2E_DATABASE_URL (`make test-e2e` sets it to the cluster's padel_admin_e2e,
// which `pretest:e2e*` wipes): never DATABASE_URL, which `bun run` loads from
// `.env` and points at the real database.
const DATABASE_URL = process.env.CI
  ? process.env.DATABASE_URL
  : process.env.E2E_DATABASE_URL
if (!DATABASE_URL) {
  throw new Error(
    "E2E needs E2E_DATABASE_URL (run `make test-e2e`, with `make tunnel` up)"
  )
}

// A fixed secret keeps E2E sessions self-consistent and independent of `.env`
// (password hashing doesn't depend on it, so the seeded admin still logs in).
const BETTER_AUTH_SECRET =
  process.env.BETTER_AUTH_SECRET ?? "e2e-secret-not-for-production"

// E2E tests drive the real app (SSR + Postgres + Better Auth). Playwright starts a
// dedicated *production* server (`vite build` + Nitro node output). Using the prod
// build instead of a second Vite dev server avoids the full-reload loop that two
// concurrent dev servers cause (see CLAUDE.md), and is closer to real prod.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Cap local parallelism: all workers share one app server, so too many
  // concurrent contexts slow responses and cause UI races.
  workers: process.env.CI ? 1 : 4,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }], ["list"]]
    : [["list"]],
  use: {
    baseURL,
    locale: "en-US",
    timezoneId: "Europe/Madrid",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    // Logs in once and saves the session; other specs reuse it.
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.auth/admin.json",
      },
      dependencies: ["setup"],
    },
  ],
  webServer: [
    // A stand-in for the communications service (WhatsApp), which the app
    // calls; specs read what it got and play Meta's part through it.
    {
      command: "bun e2e/fake-communications.ts",
      url: `${FAKE_COMMUNICATIONS_URL}/healthz`,
      reuseExistingServer: !process.env.CI,
      env: {
        PORT: new URL(FAKE_COMMUNICATIONS_URL).port,
        API_KEY: COMMUNICATIONS_API_KEY,
      },
    },
    {
      command: "bun run build && node .output/server/index.mjs",
      // The probes answer on any host.
      url: `${APP_BASE_URL}/api/healthz`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        PORT: String(PORT),
        DATABASE_URL,
        APP_BASE_URL,
        BETTER_AUTH_SECRET,
        PLATFORM_API_KEY,
        COMMUNICATIONS_URL: FAKE_COMMUNICATIONS_URL,
        COMMUNICATIONS_API_KEY,
        COMMUNICATIONS_EVENTS_SECRET,
        // Bun loads .env, and the server inherits it: keep the customer
        // assistant off, so inbound messages never reach a real model.
        AI_GATEWAY_API_KEY: "",
      },
    },
  ],
})
