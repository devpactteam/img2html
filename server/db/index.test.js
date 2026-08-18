import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccessors, openDb } from "./index.js";

let dataDir;
let db;
let accessors;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-db-test-"));
  db = openDb(dataDir);
  accessors = createAccessors(db);
});

afterEach(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("openDb", () => {
  it("creates the DB file inside DATA_DIR with WAL mode enabled", () => {
    expect(fs.existsSync(path.join(dataDir, "img2html.db"))).toBe(true);
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
  });
});

describe("jobs", () => {
  it("inserts and reads a job", () => {
    accessors.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/tmp/img.png"
    });
    const job = accessors.getJob("job-1");
    expect(job.id).toBe("job-1");
    expect(job.status).toBe("created");
    expect(job.target_stack).toBe("html");
  });

  it("lists jobs and updates status", () => {
    accessors.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/tmp/img.png"
    });
    const updated = accessors.updateJobStatus("job-1", "spec");
    expect(updated.status).toBe("spec");
    expect(accessors.listJobs()).toHaveLength(1);
  });
});

describe("events", () => {
  it("inserts and lists events for a job", () => {
    accessors.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/tmp/img.png"
    });
    accessors.insertEvent({
      job_id: "job-1",
      type: "stage_start",
      actor: "system",
      payload_json: JSON.stringify({ stage: "spec" })
    });
    const events = accessors.listEventsForJob("job-1");
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("stage_start");
  });
});

describe("rounds", () => {
  it("inserts and lists rounds for a job", () => {
    accessors.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/tmp/img.png"
    });
    accessors.insertRound({
      job_id: "job-1",
      round_number: 1,
      ssim_score: 0.87
    });
    const rounds = accessors.listRoundsForJob("job-1");
    expect(rounds).toHaveLength(1);
    expect(rounds[0].ssim_score).toBeCloseTo(0.87);
  });
});

describe("assets", () => {
  it("inserts, reads, and resolves an asset", () => {
    accessors.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/tmp/img.png"
    });
    accessors.insertAsset({
      id: "asset-1",
      job_id: "job-1",
      name: "shopping cart icon",
      candidates_json: JSON.stringify(["a.svg", "b.svg"])
    });
    expect(accessors.getAsset("asset-1").status).toBe("pending");
    const resolved = accessors.chooseAsset("asset-1", "a.svg");
    expect(resolved.status).toBe("resolved");
    expect(resolved.chosen_path).toBe("a.svg");
    expect(accessors.listAssetsForJob("job-1")).toHaveLength(1);
  });
});

describe("comments", () => {
  it("inserts and lists comments for a job", () => {
    accessors.insertJob({
      id: "job-1",
      target_stack: "html",
      source_image_path: "/tmp/img.png"
    });
    accessors.insertComment({
      job_id: "job-1",
      region_json: JSON.stringify({ x: 0, y: 0, w: 10, h: 10 }),
      body: "this button should be blue"
    });
    const comments = accessors.listCommentsForJob("job-1");
    expect(comments).toHaveLength(1);
    expect(comments[0].body).toBe("this button should be blue");
  });
});
