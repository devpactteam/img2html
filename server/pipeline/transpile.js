import fs from "node:fs";
import path from "node:path";
import { llmCall } from "../llm/index.js";
import { logger } from "../logger.js";

const STACK_PROMPTS = {
  vue: `Transpile the given HTML page into a Vue 3 single-file component project.
Output a JSON object: { "files": { "<relative-path>": "<file-content>" } }.
Required files: src/App.vue (or pages/index.vue for Nuxt-style), src/main.js, vite.config.js, package.json.
Move inline styles into the SFC <style> block; keep Tailwind classes as-is.`,
  nuxt: `Transpile the given HTML page into a Nuxt 3 project.
Output a JSON object: { "files": { "<relative-path>": "<file-content>" } }.
Required files: app.vue or pages/index.vue, nuxt.config.ts-free (use plain JS), package.json.`,
  css: `Transpile the given HTML page into a plain HTML + CSS project with NO Tailwind CDN script.
Replace all Tailwind utility classes with equivalent plain CSS in styles.css.
Output a JSON object: { "files": { "index.html": "...", "styles.css": "..." } }.`
};

function extractJson(content) {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : content;
  return JSON.parse(candidate);
}

/**
 * Creates the transpile handler: a second MODEL_CODEGEN pass that converts
 * the Stage C HTML output into the job's target stack (Vue SFC / Nuxt /
 * plain CSS), supporting multi-file output.
 *
 * @param {object} deps
 * @param {ReturnType<import('../db/index.js').createAccessors>} deps.db
 * @param {string} deps.dataDir
 * @param {object} [deps.client] - injectable LLM client for tests
 * @returns {(job: object) => Promise<'continue'>}
 */
export function createTranspileHandler({ db, dataDir, client }) {
  return async function transpileHandler(job) {
    const startedAt = Date.now();
    logger.info({ jobId: job.id, stage: "codegen", phase: "transpile" }, "stage start");

    const srcDir = path.join(dataDir, "jobs", job.id, "src");
    const htmlPath = path.join(srcDir, "index.html");
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`transpile: source HTML not found at ${htmlPath}`);
    }

    const stack = job.target_stack || "html";
    if (stack === "html") {
      db.insertEvent({
        job_id: job.id,
        type: "transpile_skipped",
        actor: "system",
        payload_json: JSON.stringify({ stack })
      });
      return "continue";
    }

    const systemPrompt = STACK_PROMPTS[stack] || STACK_PROMPTS.vue;
    const result = await llmCall({
      stage: "codegen",
      jobId: job.id,
      client,
      jsonSchema: {
        name: "transpiledFiles",
        schema: {
          type: "object",
          required: ["files"],
          properties: {
            files: {
              type: "object",
              additionalProperties: { type: "string" }
            }
          }
        }
      },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Transpile this HTML to ${stack}:\n${fs.readFileSync(htmlPath, "utf8")}` }
      ]
    });

    const parsed = extractJson(result.content);
    const files = parsed.files || {};
    const entries = Object.entries(files);
    if (entries.length === 0) throw new Error("transpile: model returned no files");

    for (const [relativePath, content] of entries) {
      const outPath = path.resolve(srcDir, relativePath);
      if (!outPath.startsWith(srcDir + path.sep)) {
        throw new Error(`transpile: unsafe output path "${relativePath}"`);
      }
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, content);
    }

    db.insertEvent({
      job_id: job.id,
      type: "transpile_complete",
      actor: "system",
      payload_json: JSON.stringify({ stack, files: entries.map(([name]) => name) })
    });

    const durationMs = Date.now() - startedAt;
    logger.info({ jobId: job.id, stage: "codegen", phase: "transpile", durationMs }, "stage end");
    return "continue";
  };
}
