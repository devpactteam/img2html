import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator, nextStage } from "./index.js";

let dataDir;
let db;
let accessors;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-orch-test-"));
  db = openDb(dataDir);
  accessors = createAccessors(db);
  accessors.insertJob({
    id: "job-1",
    target_stack: "html",
    source_image_path: "/tmp/img.png"
  });
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("nextStage", () => {
  it("walks the full pipeline in order", () => {
    expect(nextStage("created")).toBe("spec");
    expect(nextStage("spec")).toBe("assets");
    expect(nextStage("assets")).toBe("codegen");
    expect(nextStage("codegen")).toBe("verify");
    expect(nextStage("verify")).toBeNull();
  });
});

describe("createOrchestrator", () => {
  it("drives a job through created -> spec -> assets -> codegen -> verify -> done", async () => {
    const seenStages = [];
    const handlers = {
      spec: async () => { seenStages.push("spec"); },
      assets: async () => { seenStages.push("assets"); },
      codegen: async () => { seenStages.push("codegen"); },
      verify: async () => { seenStages.push("verify"); }
    };

    const orchestrator = createOrchestrator({ db: accessors, handlers, concurrency: 2 });
    await orchestrator.enqueue("job-1");

    expect(seenStages).toEqual(["spec", "assets", "codegen", "verify"]);
    expect(accessors.getJob("job-1").status).toBe("done");

    const events = accessors.listEventsForJob("job-1");
    const statuses = events.map((e) => JSON.parse(e.payload_json).status);
    expect(statuses).toEqual(["spec", "assets", "codegen", "verify", "done"]);
  });

  it("pauses at awaiting_human when a handler returns that outcome", async () => {
    const handlers = {
      spec: async () => "continue",
      assets: async () => "awaiting_human",
      codegen: async () => { throw new Error("should not run"); },
      verify: async () => { throw new Error("should not run"); }
    };

    const orchestrator = createOrchestrator({ db: accessors, handlers, concurrency: 2 });
    await orchestrator.enqueue("job-1");

    expect(accessors.getJob("job-1").status).toBe("awaiting_human");
  });

  it("marks the job failed and stops when a handler throws", async () => {
    const handlers = {
      spec: async () => "continue",
      assets: async () => { throw new Error("boom"); },
      codegen: async () => { throw new Error("should not run"); },
      verify: async () => { throw new Error("should not run"); }
    };

    const orchestrator = createOrchestrator({ db: accessors, handlers, concurrency: 2 });
    await orchestrator.enqueue("job-1");

    expect(accessors.getJob("job-1").status).toBe("failed");
  });

  it("resumes a job from its last stage after a simulated process restart", async () => {
    let assetsCalls = 0;
    const firstRunHandlers = {
      spec: async () => "continue",
      assets: async () => {
        assetsCalls += 1;
        throw new Error("simulated crash mid-assets");
      },
      codegen: async () => "continue",
      verify: async () => "continue"
    };

    const firstOrchestrator = createOrchestrator({
      db: accessors,
      handlers: firstRunHandlers,
      concurrency: 2
    });
    await firstOrchestrator.enqueue("job-1");

    // Simulate the crash being recorded as "assets" (not failed) because the
    // process died before the failure transition was persisted.
    db.prepare("UPDATE jobs SET status = ? WHERE id = ?").run("assets", "job-1");

    const seenOnResume = [];
    const resumeHandlers = {
      spec: async () => { seenOnResume.push("spec"); },
      assets: async () => { seenOnResume.push("assets"); },
      codegen: async () => { seenOnResume.push("codegen"); },
      verify: async () => { seenOnResume.push("verify"); }
    };

    const resumedOrchestrator = createOrchestrator({
      db: accessors,
      handlers: resumeHandlers,
      concurrency: 2
    });
    const resumedIds = resumedOrchestrator.resumeAll();
    expect(resumedIds).toEqual(["job-1"]);
    await resumedOrchestrator.queue.onIdle();

    expect(seenOnResume).toEqual(["assets", "codegen", "verify"]);
    expect(accessors.getJob("job-1").status).toBe("done");
  });
});
