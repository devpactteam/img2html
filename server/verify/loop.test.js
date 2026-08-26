import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { createAccessors, openDb } from "../db/index.js";
import { runVerifyLoop } from "./loop.js";

let dataDir, rawDb, db, sourcePath;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-loop-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  await sharp({ create: { width: 100, height: 100, channels: 3, background: "#ffffff" } })
    .png()
    .toFile(path.join(dataDir, "source.png"));
  sourcePath = path.join(dataDir, "source.png");
});
afterEach(() => {
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function makeBrowser() {
  return {
    newPage: async () => ({
      goto: async () => {},
      screenshot: async ({ path }) => fs.writeFileSync(path, fs.readFileSync(sourcePath)),
      close: async () => {}
    }),
    close: async () => {}
  };
}

function makeClient() {
  return {
    chat: {
      completions: {
        create: async () => ({
          choices: [{ message: { content: "<!DOCTYPE html><html><body>patched</body></html>" } }],
          model: "mock"
        })
      }
    }
  };
}

describe("runVerifyLoop", () => {
  it("runs 2 rounds and stops at threshold with mocked deps", async () => {
    const jobId = "loop-job";
    const jobDir = path.join(dataDir, "jobs", jobId);
    fs.mkdirSync(path.join(jobDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(jobDir, "src", "index.html"), "<!DOCTYPE html><html><body></body></html>");
    const spec = { canvas: { widthPx: 100, heightPx: 100 } };
    const job = db.insertJob({
      id: jobId,
      target_stack: "html",
      source_image_path: path.join(dataDir, "source.png"),
      spec_json: JSON.stringify(spec)
    });

    const scores = [0.5, 0.95];
    let call = 0;
    const diffImpl = async () => ({
      ssim: scores[Math.min(call++, scores.length - 1)],
      diffPath: null,
      regions: [{ x: 0, y: 0, width: 32, height: 32 }],
      mismatchedPixels: 10
    });

    const outcome = await runVerifyLoop({
      db,
      dataDir,
      job,
      browser: makeBrowser(),
      client: makeClient(),
      diffImpl,
      ssimTarget: 0.92,
      maxRounds: 5
    });

    expect(outcome).toBe("continue");
    const rounds = db.listRoundsForJob(jobId);
    expect(rounds).toHaveLength(2);
    expect(rounds[1].ssim_score).toBeGreaterThanOrEqual(0.92);
    const events = db.listEventsForJob(jobId).filter((e) => e.type === "verify_round");
    expect(events).toHaveLength(2);
    expect(db.listEventsForJob(jobId).some((e) => e.type === "verify_complete")).toBe(true);
  });
});
