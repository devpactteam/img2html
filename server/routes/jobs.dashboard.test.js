import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import FormData from "form-data";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir, rawDb, db, app;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-dashboard-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  const orchestrator = createOrchestrator({
    db,
    concurrency: 1,
    handlers: {
      spec: async () => "continue",
      assets: async () => "continue",
      codegen: async () => "continue",
      verify: async () => "continue"
    }
  });
  app = await buildApp({ db, orchestrator, dataDir });
});
afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("dashboard API", () => {
  it("uploads a job and exposes rounds", async () => {
    const form = new FormData();
    form.append("targetStack", "html");
    form.append("image", fs.readFileSync("server/test/fixtures/logo.png"), {
      filename: "logo.png",
      contentType: "image/png"
    });
    const res = await app.inject({ method: "POST", url: "/api/jobs", payload: form, headers: form.getHeaders() });
    expect(res.statusCode).toBe(201);
    const jobId = res.json().id;

    const roundsRes = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/rounds` });
    expect(roundsRes.statusCode).toBe(200);
    expect(Array.isArray(roundsRes.json())).toBe(true);

    const detail = await app.inject({ method: "GET", url: `/api/jobs/${jobId}` });
    expect(detail.json().status).toBe("done");
  });
});
