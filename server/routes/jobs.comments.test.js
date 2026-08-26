import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir, rawDb, db, app;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-comments-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  app = await buildApp({ db, orchestrator: createOrchestrator({ db, handlers: {} }), dataDir });
});
afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("region comments", () => {
  it("persists a region comment and event", async () => {
    const jobId = "comment-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });

    const res = await app.inject({
      method: "POST",
      url: `/api/jobs/${jobId}/comments`,
      payload: { region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, body: "make this blue" }
    });
    expect(res.statusCode).toBe(201);
    const comment = res.json();
    expect(comment.body).toBe("make this blue");

    const list = await app.inject({ method: "GET", url: `/api/jobs/${jobId}/comments` });
    expect(list.json()).toHaveLength(1);

    const events = db.listEventsForJob(jobId).filter((e) => e.type === "region_comment");
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0].payload_json).commentId).toBe(comment.id);
  });

  it("rejects missing body or region", async () => {
    const jobId = "bad-job";
    db.insertJob({ id: jobId, target_stack: "html", source_image_path: "/dev/null" });
    const res = await app.inject({
      method: "POST",
      url: `/api/jobs/${jobId}/comments`,
      payload: { region: { x: 0, y: 0, width: 0.1, height: 0.1 } }
    });
    expect(res.statusCode).toBe(400);
  });
});
