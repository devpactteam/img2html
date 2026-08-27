import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FormData from "form-data";
import { buildApp } from "../app.js";
import { createAccessors, openDb } from "../db/index.js";
import { createOrchestrator } from "../orchestrator/index.js";

let dataDir;
let db;
let rawDb;
let app;

beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-routes-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);

  const handlers = {
    spec: async () => "continue",
    assets: async () => "continue",
    codegen: async () => "continue",
    verify: async () => "continue"
  };
  const orchestrator = createOrchestrator({ db, handlers, concurrency: 2 });

  app = await buildApp({ db, orchestrator, dataDir });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("GET /api/health", () => {
  it("returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

describe("POST /api/jobs", () => {
  it("uploads an image, returns a job id, and processes the pipeline", async () => {
    const form = new FormData();
    form.append("targetStack", "html");
    form.append("image", Buffer.from("fake-png-bytes"), {
      filename: "mock.png",
      contentType: "image/png"
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: form,
      headers: form.getHeaders()
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.id).toBeTruthy();
    expect(body.target_stack).toBe("html");

    const getRes = await app.inject({ method: "GET", url: `/api/jobs/${body.id}` });
    expect(getRes.statusCode).toBe(200);

    const listRes = await app.inject({ method: "GET", url: "/api/jobs" });
    expect(listRes.json()).toHaveLength(1);
  });

  it("accepts targetStack when it follows the image part", async () => {
    const form = new globalThis.FormData();
    form.append("image", new Blob([Buffer.alloc(88_000)], { type: "image/png" }), "mock.png");
    form.append("targetStack", "html");

    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const res = await fetch(`${address}/api/jobs`, { method: "POST", body: form });

    expect(res.status).toBe(201);
    expect((await res.json()).target_stack).toBe("html");
  });

  it("rejects an upload missing targetStack", async () => {
    const form = new FormData();
    form.append("image", Buffer.from("fake-png-bytes"), {
      filename: "mock.png",
      contentType: "image/png"
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: form,
      headers: form.getHeaders()
    });

    expect(res.statusCode).toBe(400);
  });
});

describe("GET /api/jobs/:id/events (SSE)", () => {
  it("streams at least one event after job creation", async () => {
    const form = new FormData();
    form.append("targetStack", "html");
    form.append("image", Buffer.from("fake-png-bytes"), {
      filename: "mock.png",
      contentType: "image/png"
    });

    const createRes = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: form,
      headers: form.getHeaders()
    });
    const jobId = createRes.json().id;

    // The SSE route keeps the response open indefinitely, so `app.inject()`
    // never resolves for it. Use a real listening server + fetch with an
    // AbortController so we can read a chunk and then disconnect, which is
    // faithful to how a real SSE client behaves.
    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const controller = new AbortController();

    try {
      const res = await fetch(`${address}/api/jobs/${jobId}/events`, {
        signal: controller.signal
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let received = "";
      while (!received.includes("event: job_created")) {
        const { value, done } = await reader.read();
        if (done) break;
        received += decoder.decode(value);
      }

      expect(received).toContain("event: job_created");
    } finally {
      controller.abort();
    }
  });

  it("404s for an unknown job", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/jobs/does-not-exist/events"
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("GET /api/jobs/:id/artifacts/*", () => {
  it("serves a file written under the job's data dir", async () => {
    const form = new FormData();
    form.append("targetStack", "html");
    form.append("image", Buffer.from("fake-png-bytes"), {
      filename: "mock.png",
      contentType: "image/png"
    });

    const createRes = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: form,
      headers: form.getHeaders()
    });
    const jobId = createRes.json().id;

    const jobDir = path.join(dataDir, "jobs", jobId);
    fs.writeFileSync(path.join(jobDir, "note.txt"), "hello artifact");

    const res = await app.inject({
      method: "GET",
      url: `/api/jobs/${jobId}/artifacts/note.txt`
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("hello artifact");
  });

  it("blocks path traversal outside the job dir", async () => {
    const form = new FormData();
    form.append("targetStack", "html");
    form.append("image", Buffer.from("fake-png-bytes"), {
      filename: "mock.png",
      contentType: "image/png"
    });

    const createRes = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: form,
      headers: form.getHeaders()
    });
    const jobId = createRes.json().id;

    const res = await app.inject({
      method: "GET",
      url: `/api/jobs/${jobId}/artifacts/..%2F..%2Fsecret.txt`
    });
    expect([400, 404]).toContain(res.statusCode);
  });
});
