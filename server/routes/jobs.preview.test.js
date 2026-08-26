import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir, rawDb, db, app;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-preview-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  const orchestrator = createOrchestrator({ db, handlers: {}, concurrency: 1 });
  app = await buildApp({ db, orchestrator, dataDir });
});
afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("preview route", () => {
  it("serves generated HTML with sandbox-safe headers", async () => {
    const jobId = "preview-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });
    const srcDir = path.join(dataDir, "jobs", jobId, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(srcDir + "/index.html", "<!DOCTYPE html><html><body>hi</body></html>");

    const res = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/preview/` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["content-security-policy"]).toContain("default-src");
    expect(res.body).toContain("<html>");
  });

  it("updates preview content after a new round writes index.html", async () => {
    const jobId = "round-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });
    const srcDir = path.join(dataDir, "jobs", jobId, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(srcDir + "/index.html", "<html><body>v1</body></html>");

    const first = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/preview/` });
    expect(first.body).toContain("v1");

    fs.writeFileSync(srcDir + "/index.html", "<html><body>v2</body></html>");
    const second = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/preview/` });
    expect(second.body).toContain("v2");
  });

  it("blocks traversal outside the src dir", async () => {
    const jobId = "trav-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });
    const res = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/preview/..%2F..%2Fetc%2Fpasswd` });
    expect([400, 404]).toContain(res.statusCode);
  });

  it("404s for unknown job", async () => {
    const res = await app.inject({ method: "GET", url: "/api/jobs/nope/preview/" });
    expect(res.statusCode).toBe(404);
  });
});
