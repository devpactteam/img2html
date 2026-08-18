import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../config.js", async () => {
  const actual = await vi.importActual("../config.js");
  return {
    ...actual,
    config: {
      ...actual.config,
      LLM_BASE_URL: "https://mock.gapgpt.test/v1",
      LLM_API_KEY: "sk-mock-key-9999",
      MODEL_SPEC: "mock-vision",
      MODEL_CODEGEN: "mock-code",
      MODEL_FEEDBACK: "mock-vision-feedback",
      MODEL_EDIT: "mock-code-edit",
      DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "img2html-llm-test-"))
    }
  };
});

const { llmCall, createClient } = await import("./index.js");
const { config } = await import("../config.js");

function makeFakeClient(createImpl) {
  return { chat: { completions: { create: createImpl } } };
}

describe("createClient", () => {
  it("uses the configured base URL and API key", () => {
    const client = createClient();
    expect(client.baseURL).toBe(config.LLM_BASE_URL);
  });
});

describe("llmCall", () => {
  it("uses the per-stage model from config", async () => {
    let receivedModel;
    const client = makeFakeClient(async (body) => {
      receivedModel = body.model;
      return { choices: [{ message: { content: "hello" } }] };
    });

    await llmCall({ stage: "codegen", messages: [{ role: "user", content: "hi" }], client });
    expect(receivedModel).toBe(config.MODEL_CODEGEN);
  });

  it("retries on 429/5xx up to 3 attempts then succeeds", async () => {
    let calls = 0;
    const client = makeFakeClient(async () => {
      calls += 1;
      if (calls < 3) {
        const err = new Error("rate limited");
        err.status = 429;
        throw err;
      }
      return { choices: [{ message: { content: "ok" } }] };
    });

    const result = await llmCall({
      stage: "spec",
      messages: [{ role: "user", content: "hi" }],
      client
    });
    expect(calls).toBe(3);
    expect(result.content).toBe("ok");
  });

  it("does not retry non-retryable errors", async () => {
    let calls = 0;
    const client = makeFakeClient(async () => {
      calls += 1;
      const err = new Error("bad request");
      err.status = 400;
      throw err;
    });

    await expect(
      llmCall({ stage: "spec", messages: [{ role: "user", content: "hi" }], client })
    ).rejects.toThrow("bad request");
    expect(calls).toBe(1);
  });

  it("degrades json_schema -> json_object -> fenced_json on provider rejection", async () => {
    const seenModes = [];
    const client = makeFakeClient(async (body) => {
      if (body.response_format?.type === "json_schema") {
        seenModes.push("json_schema");
        const err = new Error("json_schema not supported");
        err.status = 400;
        throw err;
      }
      if (body.response_format?.type === "json_object") {
        seenModes.push("json_object");
        const err = new Error("json_object not supported");
        err.status = 400;
        throw err;
      }
      seenModes.push("fenced_json");
      return {
        choices: [{ message: { content: "```json\n{\"ok\":true}\n```" } }]
      };
    });

    const result = await llmCall({
      stage: "spec",
      messages: [{ role: "user", content: "hi" }],
      jsonSchema: { name: "Test", schema: { type: "object" } },
      client
    });

    expect(seenModes).toEqual(["json_schema", "json_object", "fenced_json"]);
    expect(result.mode).toBe("fenced_json");
    expect(result.json).toEqual({ ok: true });
  });

  it("passes images as base64 data URLs in image_url content parts", async () => {
    let receivedMessages;
    const client = makeFakeClient(async (body) => {
      receivedMessages = body.messages;
      return { choices: [{ message: { content: "seen" } }] };
    });

    await llmCall({
      stage: "spec",
      messages: [{ role: "user", content: "describe this" }],
      images: [{ data: "AAAA", mimeType: "image/png" }],
      client
    });

    const lastMessage = receivedMessages[receivedMessages.length - 1];
    const imagePart = lastMessage.content.find((p) => p.type === "image_url");
    expect(imagePart.image_url.url).toBe("data:image/png;base64,AAAA");
  });

  it("persists full request/response bodies under DATA_DIR/jobs/<id>/llm/", async () => {
    const client = makeFakeClient(async () => ({
      choices: [{ message: { content: "ok" } }]
    }));

    await llmCall({
      stage: "spec",
      messages: [{ role: "user", content: "hi" }],
      jobId: "job-abc",
      client
    });

    const llmDir = path.join(config.DATA_DIR, "jobs", "job-abc", "llm");
    const files = fs.readdirSync(llmDir);
    expect(files.length).toBeGreaterThanOrEqual(2);
  });

  it("throws on an unknown stage", async () => {
    await expect(
      llmCall({ stage: "bogus", messages: [], client: makeFakeClient(async () => ({})) })
    ).rejects.toThrow(/Unknown LLM stage/);
  });
});

afterEach(() => {
  vi.clearAllMocks();
});
