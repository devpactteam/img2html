import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir, rawDb, db, app;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-assets-route-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  app = await buildApp({ db, orchestrator: createOrchestrator({ db, handlers: {} }), dataDir });
});
afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("GET /api/jobs/:id/assets", () => {
  it("lists assets with parsed candidates", async () => {
    const jobId = "assets-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });
    db.insertAsset({
      id: `${jobId}:icon-1`,
      job_id: jobId,
      name: "cart",
      status: "ambiguous",
      candidates_json: JSON.stringify([{ type: "iconify", id: "mdi:cart" }])
    });

    const res = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/assets` });
    expect(res.statusCode).toBe(200);
    const assets = res.json();
    expect(assets).toHaveLength(1);
    expect(assets[0].candidates[0].id).toBe("mdi:cart");
    expect(assets[0].candidates_json).toBeUndefined();
  });

  it("404s for unknown job", async () => {
    const res = await app.inject({ method: "GET", url: "/api/jobs/nope/assets" });
    expect(res.statusCode).toBe(404);
  });
});
