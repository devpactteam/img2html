import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { llmCall } from "../llm/index.js";
import { logger } from "../logger.js";
import { renderPage } from "./renderer.js";
import { diffImages } from "./differ.js";

/**
 * Verification patch loop. For each round:
 *  1. Render current HTML
 *  2. Diff against the reference screenshot
 *  3. If SSIM >= target or max rounds reached, stop
 *  4. Extract worst-region crops, send to MODEL_FEEDBACK for patch
 *     instructions, then MODEL_CODEGEN applies them
 *
 * @param {object} params
 * @param {ReturnType<import('../db/index.js').createAccessors>} params.db
 * @param {string} params.dataDir
 * @param {object} job
 * @param {object} [params.browser]
 * @param {object} [params.client]
 * @param {number} [params.ssimTarget]
 * @param {number} [params.maxRounds]
 * @returns {Promise<'continue'>}
 */
export async function runVerifyLoop({ db, dataDir, job, browser, client, diffImpl, ssimTarget = 0.92, maxRounds = 5 }) {
  const startedAt = Date.now();
  logger.info({ jobId: job.id, stage: "verify" }, "stage start");

  const spec = JSON.parse(job.spec_json || "{}");
  const width = spec.canvas?.widthPx || 1024;
  const height = spec.canvas?.heightPx || 768;
  const jobDir = path.join(dataDir, "jobs", job.id);
  const htmlPath = path.join(jobDir, "src", "index.html");

  let lastScore = 0;
  for (let round = 1; round <= maxRounds; round++) {
    const roundDir = path.join(jobDir, "rounds", String(round));
    fs.mkdirSync(roundDir, { recursive: true });

    await renderPage({ htmlPath, width, height, outPath: path.join(roundDir, "render.png"), browser });
    const diff = await (diffImpl || diffImages)({
      reference: job.source_image_path,
      render: path.join(roundDir, "render.png"),
      width,
      height,
      roundDir
    });
    lastScore = diff.ssim;

    db.insertRound({
      job_id: job.id,
      round_number: round,
      ssim_score: diff.ssim,
      screenshot_path: path.join(roundDir, "render.png"),
      diff_image_path: diff.diffPath,
      code_path: htmlPath
    });
    db.insertEvent({
      job_id: job.id,
      type: "verify_round",
      actor: "system",
      payload_json: JSON.stringify({ round, ssim: diff.ssim, regions: diff.regions.length })
    });

    if (diff.ssim >= ssimTarget) break;
    if (round >= maxRounds) break;

    // Extract region crops for feedback
    const crops = await extractCrops(job.source_image_path, path.join(roundDir, "render.png"), diff.regions, roundDir);

    const feedback = await llmCall({
      stage: "feedback",
      jobId: job.id,
      client,
      images: crops.map((crop) => ({ data: crop.base64, mimeType: "image/png" })),
      messages: [
        { role: "system", content: "You are a visual diff analyst. Given reference and render crops of the worst-mismatch regions, produce concise, region-scoped patch instructions." },
        { role: "user", content: `Current SSIM: ${diff.ssim.toFixed(4)} (target ${ssimTarget}). Regions:\n${JSON.stringify(diff.regions)}` }
      ]
    });

    const currentHtml = fs.readFileSync(htmlPath, "utf8");
    const patched = await llmCall({
      stage: "codegen",
      jobId: job.id,
      client,
      messages: [
        { role: "system", content: "You are an expert frontend engineer. Apply the patch instructions to the HTML. Output ONLY the complete updated HTML document." },
        {
          role: "user",
          content: `Patch instructions:\n${feedback.content}\n\nCurrent HTML:\n${currentHtml}`
        }
      ]
    });
    fs.writeFileSync(htmlPath, patched.content);
  }

  db.insertEvent({
    job_id: job.id,
    type: "verify_complete",
    actor: "system",
    payload_json: JSON.stringify({ ssim: lastScore })
  });
  const durationMs = Date.now() - startedAt;
  logger.info({ jobId: job.id, stage: "verify", durationMs, ssim: lastScore }, "stage end");
  return "continue";
}

async function extractCrops(referencePath, renderPath, regions, roundDir) {
  const crops = [];
  for (let i = 0; i < regions.length; i++) {
    const region = regions[i];
    const refOut = path.join(roundDir, `region-${i}-ref.png`);
    const rndOut = path.join(roundDir, `region-${i}-render.png`);
    await sharp(referencePath).extract({ left: region.x, top: region.y, width: region.width, height: region.height }).png().toFile(refOut);
    await sharp(renderPath).extract({ left: region.x, top: region.y, width: region.width, height: region.height }).png().toFile(rndOut);
    for (const file of [refOut, rndOut]) {
      crops.push({ base64: fs.readFileSync(file).toString("base64"), path: file });
    }
  }
  return crops;
}
