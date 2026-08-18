import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { config, maskSecret } from "../config.js";
import { logger } from "../logger.js";

const TRUNCATE_BYTES = 2048;
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

const STAGE_MODELS = {
  spec: config.MODEL_SPEC,
  codegen: config.MODEL_CODEGEN,
  feedback: config.MODEL_FEEDBACK,
  edit: config.MODEL_EDIT
};

/**
 * Builds an OpenAI-compatible client. Exposed for test injection.
 * @returns {OpenAI}
 */
export function createClient() {
  return new OpenAI({ baseURL: config.LLM_BASE_URL, apiKey: config.LLM_API_KEY });
}

function truncate(value) {
  const str = typeof value === "string" ? value : JSON.stringify(value);
  if (Buffer.byteLength(str, "utf8") <= TRUNCATE_BYTES) return str;
  return `${str.slice(0, TRUNCATE_BYTES)}…(truncated)`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Persists the full request/response body to DATA_DIR/jobs/<id>/llm/.
 * @param {string} jobId
 * @param {string} stage
 * @param {string} suffix
 * @param {unknown} body
 */
function persistBody(jobId, stage, suffix, body) {
  if (!jobId) return;
  const dir = path.join(config.DATA_DIR, "jobs", jobId, "llm");
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${Date.now()}-${stage}-${suffix}.json`;
  fs.writeFileSync(path.join(dir, filename), JSON.stringify(body, null, 2));
}

/**
 * Wraps a chat message's images as base64 data URL image_url content parts
 * and appends them to the last user message.
 * @param {Array<object>} messages
 * @param {Array<{data: string, mimeType?: string}>} [images]
 */
function withImages(messages, images) {
  if (!images || images.length === 0) return messages;
  const cloned = messages.map((m) => ({ ...m }));
  const lastUserIndex = [...cloned].reverse().findIndex((m) => m.role === "user");
  const idx = lastUserIndex === -1 ? cloned.length - 1 : cloned.length - 1 - lastUserIndex;
  const baseContent =
    typeof cloned[idx].content === "string"
      ? [{ type: "text", text: cloned[idx].content }]
      : [...cloned[idx].content];
  const imageParts = images.map((img) => ({
    type: "image_url",
    image_url: {
      url: img.data.startsWith("data:")
        ? img.data
        : `data:${img.mimeType || "image/png"};base64,${img.data}`
    }
  }));
  cloned[idx] = { ...cloned[idx], content: [...baseContent, ...imageParts] };
  return cloned;
}

function extractFencedJson(text) {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = match ? match[1] : text;
  return JSON.parse(candidate);
}

/**
 * Calls the LLM for a given pipeline stage with retries, structured-output
 * degradation, and full request/response logging.
 * @param {object} params
 * @param {'spec'|'codegen'|'feedback'|'edit'} params.stage
 * @param {Array<object>} params.messages
 * @param {Array<{data: string, mimeType?: string}>} [params.images]
 * @param {object} [params.jsonSchema] - { name, schema }
 * @param {string} [params.jobId]
 * @param {OpenAI} [params.client] - injectable for tests
 * @returns {Promise<{content: string, json: object|undefined, mode: string, raw: object}>}
 */
export async function llmCall({ stage, messages, images, jsonSchema, jobId, client }) {
  const model = STAGE_MODELS[stage];
  if (!model) {
    throw new Error(`Unknown LLM stage: "${stage}"`);
  }

  const finalMessages = withImages(messages, images);
  const openaiClient = client || createClient();
  const modes = jsonSchema ? ["json_schema", "json_object", "fenced_json"] : [null];

  let lastError;
  for (const mode of modes) {
    try {
      return await callWithRetry({
        openaiClient,
        model,
        stage,
        jobId,
        finalMessages,
        jsonSchema,
        mode
      });
    } catch (err) {
      lastError = err;
      logger.warn(
        { stage, mode, err: err.message },
        "llm structured-output mode failed, trying next degradation"
      );
    }
  }
  throw lastError;
}

async function callWithRetry({ openaiClient, model, stage, jobId, finalMessages, jsonSchema, mode }) {
  const requestBody = buildRequestBody({ model, finalMessages, jsonSchema, mode });
  let attempt = 0;
  let delayMs = 500;
  while (attempt < MAX_ATTEMPTS) {
    attempt += 1;
    const startedAt = Date.now();
    try {
      logger.info(
        { stage, model, attempt, mode, request: truncate(requestBody) },
        "llm request"
      );
      const response = await openaiClient.chat.completions.create(requestBody);
      const durationMs = Date.now() - startedAt;
      persistBody(jobId, stage, `req-attempt${attempt}`, requestBody);
      persistBody(jobId, stage, `res-attempt${attempt}`, response);
      logger.info(
        { stage, model, attempt, mode, durationMs, response: truncate(response) },
        "llm response"
      );

      const content = response.choices?.[0]?.message?.content ?? "";
      let json;
      if (jsonSchema) {
        json = mode === "fenced_json" ? extractFencedJson(content) : JSON.parse(content);
      }
      return { content, json, mode: mode || "text", raw: response };
    } catch (err) {
      const status = err.status || err.response?.status;
      const retryable = RETRYABLE_STATUS.has(status) || !status;
      logger.warn(
        { stage, model, attempt, mode, status, err: err.message },
        "llm call failed"
      );
      if (!retryable || attempt >= MAX_ATTEMPTS) {
        throw err;
      }
      await sleep(delayMs);
      delayMs *= 2;
    }
  }
  throw new Error("llmCall: exhausted retries");
}

function buildRequestBody({ model, finalMessages, jsonSchema, mode }) {
  const body = { model, messages: finalMessages };
  if (!jsonSchema) return body;

  if (mode === "json_schema") {
    body.response_format = {
      type: "json_schema",
      json_schema: { name: jsonSchema.name, schema: jsonSchema.schema, strict: true }
    };
  } else if (mode === "json_object") {
    body.response_format = { type: "json_object" };
    body.messages = [
      ...finalMessages.slice(0, -1),
      {
        ...finalMessages[finalMessages.length - 1],
        content: `${flattenContent(finalMessages[finalMessages.length - 1].content)}\n\nRespond only with JSON matching this schema:\n${JSON.stringify(jsonSchema.schema)}`
      }
    ];
  } else {
    body.messages = [
      ...finalMessages.slice(0, -1),
      {
        ...finalMessages[finalMessages.length - 1],
        content: `${flattenContent(finalMessages[finalMessages.length - 1].content)}\n\nRespond with a single fenced \`\`\`json code block matching this schema:\n${JSON.stringify(jsonSchema.schema)}`
      }
    ];
  }
  return body;
}

function flattenContent(content) {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

export { maskSecret };
