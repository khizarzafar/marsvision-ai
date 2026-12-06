// MarsVision AI — README screenshots.
//
// Drives the locally installed Microsoft Edge (playwright-core, no browser download) through
// the running app and saves PNGs into ../docs/screenshots/. Run it with all three services up:
//
//   $env:SHOT_USER = "<a test username>"; $env:SHOT_PASSWORD = "<its password>"
//   node scripts/screenshots.mjs            # BASE_URL defaults to http://localhost:3000
//
// The login is read from environment variables so no password is ever written in this file.

import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const USER = process.env.SHOT_USER;
const PASSWORD = process.env.SHOT_PASSWORD;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../docs/screenshots");

if (!USER || !PASSWORD) {
  console.error("Set SHOT_USER and SHOT_PASSWORD (a test account) first.");
  process.exit(1);
}

async function login(page) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Username or email").fill(USER);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(`${BASE}/dashboard`);
}

async function shot(page, name, options = {}) {
  await page.waitForTimeout(800); // let reveal animations and charts settle
  // Hide the Next.js dev-mode badge (it lives in <nextjs-portal>); harmless in production.
  // The sticky navbar would be painted mid-page in a full-page capture, so un-stick it.
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; } .nav-shell, .workspace > :first-child { position: static !important; }",
  });
  await page.screenshot({ path: path.join(OUT, name), ...options });
  console.log("saved", name);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    // ---- desktop, dark theme --------------------------------------------------------
    const desk = await browser.newContext({
      viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce",
    });
    const page = await desk.newPage();

    await page.goto(BASE);
    await shot(page, "01-landing.png");

    await login(page);
    await page.getByRole("button", { name: /Sol 1794/ }).click();
    await page.getByRole("button", { name: "Analyse terrain" }).click();
    await page.getByText("Compared with the expert labels").waitFor({ timeout: 60_000 });
    await shot(page, "02-workspace-result.png", { fullPage: true });

    await page.goto(`${BASE}/dashboard/compare`);
    await page.getByRole("button", { name: /Sol 1794/ }).click();
    await page.getByRole("button", { name: "Compare all models" }).click();
    await page.getByText("Best match with the experts").waitFor({ timeout: 90_000 });
    await shot(page, "03-compare.png", { fullPage: true });

    await page.goto(`${BASE}/metrics`);
    await page.getByText("Confusion matrix").waitFor();
    await page.setViewportSize({ width: 1440, height: 1500 });
    await shot(page, "04-metrics.png");
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(`${BASE}/leaderboard`);
    await shot(page, "05-leaderboard.png", { fullPage: true });

    await page.goto(`${BASE}/pipeline`);
    await shot(page, "06-pipeline.png", { fullPage: true });
    await desk.close();

    // ---- phone, light theme -----------------------------------------------------------
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      colorScheme: "light", reducedMotion: "reduce",
    });
    const mobile = await phone.newPage();
    await login(mobile);
    await mobile.goto(`${BASE}/dashboard/history`);
    await mobile.getByText(/saved prediction/).waitFor();
    await shot(mobile, "07-history-phone-light.png");
    await phone.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
