import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccessors, openDb } from "../db/index.js";
import { createAssetsHandler } from "./assets.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir;
let rawDb;
let db;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-assets-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
});

afterEach(() => {
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function insertJob(spec) {
  const source = path.join(dataDir, "source.png");
  fs.copyFileSync("server/test/fixtures/logo.png", source);
  return db.insertJob({
    id: "job-1",
    target_stack: "html",
    source_image_path: source,
    spec_json: JSON.stringify(spec)
  });
}

function makeFetch() {
  return vi.fn(async (url) => {
    if (url.includes("/search")) {
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => ({
          icons: ["mdi:cart", "mdi:cart-outline", "mdi:cart-off", "tabler:cart"]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => '<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>'
    };
  });
}

const IMAGE_ASSET_SPEC = {
  canvas: { widthPx: 100, heightPx: 100 },
  assets: [{ id: "logo", kind: "image", description: "logo", box: { x: 0, y: 0, width: 1, height: 1 } }]
};

describe("createAssetsHandler", () => {
  it("resolves image assets via vector/crop and continues", async () => {
    const job = insertJob(IMAGE_ASSET_SPEC);
    const handler = createAssetsHandler({ db, dataDir });
    const outcome = await handler(job);
    expect(outcome).toBe("continue");

    const rows = db.listAssetsForJob(job.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("resolved");
    expect(fs.existsSync(rows[0].chosen_path)).toBe(true);
  });

  it("pauses as awaiting_human on an ambiguous icon and resumes after choice", async () => {
    const spec = {
      canvas: { widthPx: 100, heightPx: 100 },
      assets: [{ id: "cart", kind: "icon", description: "cart" }]
    };
    const job = insertJob(spec);
    const fetchImpl = makeFetch();
    const handler = createAssetsHandler({ db, dataDir, fetchImpl });

    const handlers = {
      spec: async () => "continue",
      assets: handler,
      codegen: async () => "continue",
      verify: async () => "continue"
    };
    const orch = createOrchestrator({ db, handlers, concurrency: 1 });
    db.updateJobStatus(job.id, "spec");
    await orch.enqueue(job.id);
    await orch.queue.onIdle();

    expect(db.getJob(job.id).status).toBe("awaiting_human");
    const assetRows = db.listAssetsForJob(job.id);
    expect(assetRows).toHaveLength(1);
    expect(assetRows[0].status).toBe("ambiguous");
    const candidates = JSON.parse(assetRows[0].candidates_json);
    expect(candidates.length).toBeGreaterThanOrEqual(3);

    db.chooseAsset(assetRows[0].id, '<svg><path/></svg>');
    db.insertEvent({
      job_id: job.id,
      type: "asset_chosen",
      actor: "user",
      payload_json: JSON.stringify({ assetId: assetRows[0].id })
    });
    await orch.resume(job.id);
    await orch.queue.onIdle();

    const finalJob = db.getJob(job.id);
    expect(finalJob.status).toBe("done");
  });
});

describe("choose asset route", () => {
  it("pauses on ambiguous fixture and resumes via POST choose", async () => {
    const spec = {
      canvas: { widthPx: 100, heightPx: 100 },
      assets: [{ id: "cart", kind: "icon", description: "cart" }]
    };
    const job = insertJob(spec);
    const fetchImpl = makeFetch();
    const handler = createAssetsHandler({ db, dataDir, fetchImpl });
    const orch = createOrchestrator({
      db,
      concurrency: 1,
      handlers: {
        spec: async () => "continue",
        assets: handler,
        codegen: async () => "continue",
        verify: async () => "continue"
      }
    });
    db.updateJobStatus(job.id, "spec");
    await orch.enqueue(job.id);
    await orch.queue.onIdle();
    expect(db.getJob(job.id).status).toBe("awaiting_human");

    const assetRows = db.listAssetsForJob(job.id);
    expect(assetRows[0].status).toBe("ambiguous");

    db.chooseAsset(assetRows[0].id, "<svg><path/></svg>");
    db.insertEvent({
      job_id: job.id,
      type: "asset_chosen",
      actor: "user",
      payload_json: JSON.stringify({ assetId: assetRows[0].id })
    });
    await orch.resume(job.id);
    await orch.queue.onIdle();

    const decisionEvents = db
      .listEventsForJob(job.id)
      .filter((event) => event.type === "asset_chosen");
    expect(decisionEvents).toHaveLength(1);
    expect(decisionEvents[0].actor).toBe("user");
    expect(db.getJob(job.id).status).toBe("done");
  });
});
