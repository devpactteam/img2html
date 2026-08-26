import fs from "node:fs";
import path from "node:path";
import { llmCall } from "../llm/index.js";
import { logger } from "../logger.js";

const SYSTEM_PROMPT = `You are an expert frontend engineer. Generate a complete, single-file HTML page from the given layout spec.

Rules:
- Use Tailwind CSS via the CDN script tag for styling.
- Recreate the layout described by the spec as faithfully as possible.
- Use the spec's typography and palette names as CSS custom properties on :root.
- Reference resolved asset files by their relative paths (e.g. "assets/logo.svg").
- Output ONLY an HTML document starting with <!DOCTYPE html> — no prose, no markdown fences.`;

function extractHtml(content) {
  const match = content.match(/<!DOCTYPE html>[\s\S]*<\/html>/i);
  return match ? match[0] : content;
}

/**
 * Creates the Stage C (codegen) handler. Sends the spec + resolved asset map
 * to MODEL_CODEGEN, writes the resulting HTML to
 * DATA_DIR/jobs/<id>/src/index.html.
 *
 * @param {object} deps
 * @param {ReturnType<import('../db/index.js').createAccessors>} deps.db
 * @param {string} deps.dataDir
 * @param {object} [deps.client] - injectable LLM client for tests
 * @returns {(job: object) => Promise<'continue'>}
 */
export function createCodegenHandler({ db, dataDir, client }) {
  return async function codegenHandler(job) {
    const startedAt = Date.now();
    logger.info({ jobId: job.id, stage: "codegen" }, "stage start");

    const spec = JSON.parse(job.spec_json || "{}");
    const assets = db.listAssetsForJob(job.id).map((asset) => ({
      name: asset.name,
      status: asset.status,
      path: asset.chosen_path
        ? path.relative(path.join(dataDir, "jobs", job.id, "src"), asset.chosen_path)
        : null
    }));

    const result = await llmCall({
      stage: "codegen",
      jobId: job.id,
      client,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `Generate HTML from this spec:\n${JSON.stringify(spec, null, 2)}\n\nResolved assets:\n${JSON.stringify(assets, null, 2)}`
        }
      ]
    });

    const html = extractHtml(result.content);
    const srcDir = path.join(dataDir, "jobs", job.id, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    const outPath = path.join(srcDir, "index.html");
    fs.writeFileSync(outPath, html);

    db.insertEvent({
      job_id: job.id,
      type: "codegen_complete",
      actor: "system",
      payload_json: JSON.stringify({ path: `src/index.html`, mode: result.mode })
    });

    const durationMs = Date.now() - startedAt;
    logger.info({ jobId: job.id, stage: "codegen", durationMs }, "stage end");
    return "continue";
  };
}
