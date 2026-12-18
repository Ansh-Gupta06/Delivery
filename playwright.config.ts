import { defineConfig } from "@playwright/test"

const baseURL = "http://localhost:3417"
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: {
    baseURL,
    channel: process.env.BROWSER_CHANNEL || "chrome",
    viewport: { width: 1440, height: 1024 },
  },
  webServer: {
    command: "npm start",
    url: baseURL,
    env: { PORT: "3417", APP_ORIGIN: baseURL, GEMINI_API_KEY: "" },
  },
})
