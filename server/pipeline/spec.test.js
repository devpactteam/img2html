import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccessors, openDb } from "../db/index.js";

const llmCallMock = vi.fn();
vi.mock("../llm/index.js", () => ({
  llmCall: (...args) => llmCallMock(...args)
}));

const { createSpecHandler } = await import("./spec.js");

const VALID_SPEC = {
  canvas: { widthPx: 100, heightPx: 100 },
  layout: {
    id: "root",
    type: "frame",
    box: { x: 0, y: 0, width: 1, height: 1 },
    colorRef: "ink",
    typographyRef: "body",
    text: "hi"
  },
  typography: {
    body: { fontFamily: "Inter", fontSizePx: 16, fontWeight: 400 }
  },
  palette: { ink: "#000000" },
  assets: []
};

const INVALID_SPEC = { canvas: { widthPx: 100, heightPx: 100 } };

let dataDir;
let rawDb;
let db;
let imagePath;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-spec-test-"));
  rawDb = openDb(dataDir);
  db = createAccessors(rawDb);
  imagePath = path.join(dataDir, "source.png");
  fs.writeFileSync(imagePath, Buffer.from("fake-png-bytes"));
  db.insertJob({ id: "job-1", target_stack: "html", source_image_path: imagePath });
  llmCallMock.mockReset();
});

afterEach(() => {
  rawDb.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("createSpecHandler", () => {
  it("persists a valid spec on the first attempt", async () => {
    llmCallMock.mockResolvedValueOnce({
      content: JSON.stringify(VALID_SPEC),
      json: VALID_SPEC,
      mode: "json_schema",
      raw: {}
    });

    const handler = createSpecHandler({ db });
    const outcome = await handler(db.getJob("job-1"));

    expect(outcome).toBe("continue");
    expect(llmCallMock).toHaveBeenCalledTimes(1);

    const [callArgs] = llmCallMock.mock.calls[0];
    expect(callArgs.stage).toBe("spec");
    expect(callArgs.images[0].data).toBe(Buffer.from("fake-png-bytes").toString("base64"));
    expect(callArgs.jsonSchema.name).toBe("layoutSpec");

    const job = db.getJob("job-1");
    expect(JSON.parse(job.spec_json)).toEqual(VALID_SPEC);

    const events = db.listEventsForJob("job-1");
    expect(events.some((e) => e.type === "spec_extracted")).toBe(true);
  });

  it("attempts one repair round when the first response fails validation", async () => {
    llmCallMock
      .mockResolvedValueOnce({
        content: JSON.stringify(INVALID_SPEC),
        json: INVALID_SPEC,
        mode: "json_schema",
        raw: {}
      })
      .mockResolvedValueOnce({
        content: JSON.stringify(VALID_SPEC),
        json: VALID_SPEC,
        mode: "json_schema",
        raw: {}
      });

    const handler = createSpecHandler({ db });
    const outcome = await handler(db.getJob("job-1"));

    expect(outcome).toBe("continue");
    expect(llmCallMock).toHaveBeenCalledTimes(2);

    const repairArgs = llmCallMock.mock.calls[1][0];
    const lastMessage = repairArgs.messages[repairArgs.messages.length - 1];
    expect(lastMessage.content).toContain("Validation errors");

    const job = db.getJob("job-1");
    expect(JSON.parse(job.spec_json)).toEqual(VALID_SPEC);
  });

  it("throws when the spec is still invalid after the repair round", async () => {
    llmCallMock
      .mockResolvedValueOnce({
        content: JSON.stringify(INVALID_SPEC),
        json: INVALID_SPEC,
        mode: "json_schema",
        raw: {}
      })
      .mockResolvedValueOnce({
        content: JSON.stringify(INVALID_SPEC),
        json: INVALID_SPEC,
        mode: "json_schema",
        raw: {}
      });

    const handler = createSpecHandler({ db });
    await expect(handler(db.getJob("job-1"))).rejects.toThrow(/Spec validation failed after repair/);
    expect(llmCallMock).toHaveBeenCalledTimes(2);

    const job = db.getJob("job-1");
    expect(job.spec_json).toBeNull();
  });
});
