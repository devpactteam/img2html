import fs from "node:fs";
import path from "node:path";
import { logger } from "../logger.js";

/**
 * Renders a generated HTML file to a PNG screenshot at the reference
 * image's dimensions using Playwright (Chromium).
 *
 * @param {object} params
 * @param {string} params.htmlPath - absolute path to generated index.html
 * @param {number} params.width
 * @param {number} params.height
 * @param {string} params.outPath - screenshot output path
 * @param {import('playwright').Browser} [params.browser] - injectable for tests
 * @returns {Promise<{path: string}>}
 */
export async function renderPage({ htmlPath, width, height, outPath, browser: provided }) {
  const { chromium } = await import("playwright");
  const browser = provided || (await chromium.launch({ headless: true }));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1
    });
    await page.goto(`file://${htmlPath}`, { waitUntil: "networkidle" });
    await page.screenshot({ path: outPath, fullPage: false });
    logger.info({ htmlPath, outPath, width, height }, "render complete");
    return { path: outPath };
  } finally {
    if (!provided) await browser.close();
  }
}
