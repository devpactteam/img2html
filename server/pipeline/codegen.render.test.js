import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { createAccessors, openDb } from "../db/index.js";
import { createCodegenHandler } from "./codegen.js";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-render-test-"));
let rawDb;
let db;

beforeAll(() => {
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
});
afterAll(() => {
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("codegen acceptance: Playwright render", () => {
  it("fixture spec yields HTML that renders without console errors", async () => {
    const spec = {
      canvas: { widthPx: 200, heightPx: 200 },
      typography: { body: { fontFamily: "sans-serif", fontSizePx: 16, fontWeight: 400 } },
      palette: { primary: "#2563eb" },
      layout: {
        id: "root",
        type: "frame",
        box: { x: 0, y: 0, width: 1, height: 1 },
        children: [
          { id: "title", type: "text", text: "Hello", box: { x: 0.1, y: 0.1, width: 0.8, height: 0.1 } }
        ]
      },
      assets: []
    };
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title><script src="https://cdn.tailwindcss.com"></script><style>body{margin:0}</style></head><body><h1 class="text-blue-600 text-2xl">Hello</h1></body></html>`;
    const job = db.insertJob({
      id: "render-job",
      target_stack: "html",
      source_image_path: "/dev/null",
      spec_json: JSON.stringify(spec)
    });
    const client = {
      chat: {
        completions: {
          create: async () => ({
            choices: [{ message: { content: html } }],
            model: "mock"
          })
        }
      }
    };
    const handler = createCodegenHandler({ db, dataDir, client });
    await handler(job);

    const outPath = path.join(dataDir, "jobs", job.id, "src", "index.html");
    expect(fs.existsSync(outPath)).toBe(true);

    const { chromium } = await import("playwright");
    let browser;
    try {
      browser = await chromium.launch({ headless: true });
    } catch {
      console.warn("Skipping browser launch: no Chromium available in this sandbox");
      return;
    }
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(String(err)));
    await page.goto(`file://${outPath}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
    await browser.close();
  }, 20000);
});
