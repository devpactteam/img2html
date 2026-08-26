import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir, rawDb, db, app;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-files-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  app = await buildApp({ db, orchestrator: createOrchestrator({ db, handlers: {} }), dataDir });
});
afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("GET /api/jobs/:id/files", () => {
  it("lists generated source files", async () => {
    const jobId = "files-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });
    const srcDir = path.join(dataDir, "jobs", jobId, "src");
    fs.mkdirSync(path.join(srcDir, "components"), { recursive: true });
    fs.writeFileSync(srcDir + "/index.html", "<html></html>");
    fs.writeFileSync(srcDir + "/components/App.vue", "<template/>");

    const res = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/files` });
    expect(res.statusCode).toBe(200);
    const files = res.json().map((file) => file.path).sort();
    expect(files).toEqual(["components/App.vue", "index.html"]);
  });

  it("404s for unknown job", async () => {
    const res = await app.inject({ method: "GET", url: "/api/jobs/nope/files" });
    expect(res.statusCode).toBe(404);
  });
});
