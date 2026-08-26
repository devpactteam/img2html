import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { createAccessors, openDb } from "../db/index.js";
import { createTranspileHandler } from "./transpile.js";

let dataDir, rawDb, db;
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-transpile-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
});
afterEach(() => {
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function insertJob(stack, withHtml = true) {
  const jobId = `job-${stack}`;
  const jobDir = path.join(dataDir, "jobs", jobId);
  if (withHtml) {
    fs.mkdirSync(path.join(jobDir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(jobDir, "src", "index.html"),
      "<!DOCTYPE html><html><body><h1 class=\"text-2xl\">Hi</h1></body></html>"
    );
  }
  return db.insertJob({
    id: jobId,
    target_stack: stack,
    source_image_path: "/dev/null",
    spec_json: "{}"
  });
}

function makeClient(files) {
  return {
    chat: {
      completions: {
        create: async () => ({
          choices: [{ message: { content: JSON.stringify({ files }) } }],
          model: "mock"
        })
      }
    }
  };
}

describe("createTranspileHandler", () => {
  it("writes multi-file Vue SFC output", async () => {
    const job = insertJob("vue");
    const files = {
      "src/App.vue": "<template><h1>Hi</h1></template>\n<script setup></script>",
      "src/main.js": "import { createApp } from 'vue'\ncreateApp({}).mount('#app')"
    };
    const handler = createTranspileHandler({ db, dataDir, client: makeClient(files) });
    expect(await handler(job)).toBe("continue");

    const base = path.join(dataDir, "jobs", job.id, "src");
    expect(fs.existsSync(path.join(base, "src/App.vue"))).toBe(true);
    expect(fs.existsSync(path.join(base, "src/main.js"))).toBe(true);
    expect(
      db.listEventsForJob(job.id).some((e) => e.type === "transpile_complete")
    ).toBe(true);
  });

  it("skips transpile for target_stack html", async () => {
    const job = insertJob("html");
    const handler = createTranspileHandler({ db, dataDir, client: makeClient({}) });
    expect(await handler(job)).toBe("continue");
    expect(
      db.listEventsForJob(job.id).some((e) => e.type === "transpile_skipped")
    ).toBe(true);
  });

  it("rejects unsafe output paths", async () => {
    const job = insertJob("vue");
    const handler = createTranspileHandler({
      db,
      dataDir,
      client: makeClient({ "../../etc/passwd": "x" })
    });
    await expect(handler(job)).rejects.toThrow(/unsafe output path/);
  });
});
