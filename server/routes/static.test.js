import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir, rawDb, db, app;
let webDistExisted;
beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-static-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  app = await buildApp({ db, orchestrator: createOrchestrator({ db, handlers: {} }), dataDir });
});
afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("production static serving", () => {
  it("serves the built GUI from web/dist and falls back to index.html", async () => {
    const distExists = fs.existsSync("web/dist/index.html");
    expect(distExists).toBe(true);

    const index = await app.inject({ method: "GET", url: "/" });
    expect(index.statusCode).toBe(200);
    expect(index.headers["content-type"]).toContain("text/html");
    expect(index.body).toContain("<div id=\"app\">");

    const spa = await app.inject({ method: "GET", url: "/jobs/some-id" });
    expect(spa.statusCode).toBe(200);
    expect(spa.body).toContain("<div id=\"app\">");

    const asset = await app.inject({ method: "GET", url: "/api/nope" });
    expect(asset.statusCode).toBe(404);
  });
});
