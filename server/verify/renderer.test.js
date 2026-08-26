import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { renderPage } from "./renderer.js";

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-renderer-test-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function makeBrowser(screenshotPath) {
  return {
    newPage: async () => ({
      goto: async () => {},
      screenshot: async ({ path }) => {
        fs.writeFileSync(path, Buffer.from("fake-png"));
        screenshotPath.push(path);
      },
      close: async () => {}
    }),
    close: async () => {}
  };
}

describe("renderPage", () => {
  it("takes a deterministic screenshot via an injected browser", async () => {
    const htmlPath = path.join(tmp, "index.html");
    fs.writeFileSync(htmlPath, "<!DOCTYPE html><html><body>hi</body></html>");
    const outPath = path.join(tmp, "shot.png");
    const calls = [];
    const browser = makeBrowser(calls);

    await renderPage({ htmlPath, width: 200, height: 100, outPath, browser });
    expect(fs.existsSync(outPath)).toBe(true);

    const outPath2 = path.join(tmp, "shot2.png");
    await renderPage({ htmlPath, width: 200, height: 100, outPath: outPath2, browser });
    expect(fs.readFileSync(outPath).equals(fs.readFileSync(outPath2))).toBe(true);
  });
});
