import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccessors, openDb } from "../db/index.js";
import { createCodegenHandler } from "./codegen.js";

let dataDir;
let rawDb;
let db;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-codegen-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
});

afterEach(() => {
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const SPEC = {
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

function makeClient(content) {
  return {
    chat: {
      completions: {
        create: async () => ({
          choices: [{ message: { content } }],
          model: "mock-codegen"
        })
      }
    }
  };
}

describe("createCodegenHandler", () => {
  it("writes generated HTML under DATA_DIR/jobs/<id>/src/index.html", async () => {
    const html = `<!DOCTYPE html><html><head><script src="https://cdn.tailwindcss.com"></script></head><body><h1>Hello</h1></body></html>`;
    const job = db.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/dev/null",
      spec_json: JSON.stringify(SPEC)
    });
    const handler = createCodegenHandler({ db, dataDir, client: makeClient(html) });
    const outcome = await handler(job);
    expect(outcome).toBe("continue");

    const outPath = path.join(dataDir, "jobs", job.id, "src", "index.html");
    expect(fs.existsSync(outPath)).toBe(true);
    expect(fs.readFileSync(outPath, "utf8")).toContain("<!DOCTYPE html>");
    expect(db.listEventsForJob(job.id).some((e) => e.type === "codegen_complete")).toBe(true);
  });

  it("extracts HTML from a fenced model response", async () => {
    const content = "```html\n<!DOCTYPE html><html><body>x</body></html>\n```";
    const job = db.insertJob({
      id: "job-2",
      target_stack: "html",
      source_image_path: "/dev/null",
      spec_json: JSON.stringify(SPEC)
    });
    const handler = createCodegenHandler({ db, dataDir, client: makeClient(content) });
    await handler(job);
    const outPath = path.join(dataDir, "jobs", job.id, "src", "index.html");
    expect(fs.readFileSync(outPath, "utf8").trim()).toMatch(/^<!DOCTYPE html>/i);
  });
});
