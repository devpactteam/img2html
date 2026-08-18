import fs from "node:fs";
import { llmCall } from "../llm/index.js";
import { logger } from "../logger.js";
import { specSchema } from "../spec/schema.js";
import { validateSpec } from "../spec/validate.js";

const SYSTEM_PROMPT = `You are an expert visual design analyzer. Extract a structured layout specification from the reference image.

Your output is a JSON spec describing:
- canvas: image dimensions in pixels
- layout: a tree of boxes (frames/text/images/icons/buttons/inputs/lists) with fractional coordinates (0-1 of canvas width/height)
- typography: named text styles (fontFamily, fontSizePx, fontWeight, lineHeight, letterSpacingPx)
- palette: named colors (hex: #rgb, #rrggbb, or #rrggbbaa)
- assets: a manifest of non-text visual items (icons/images/vectors) with kind and description

Box coordinates are fractional (0-1 range) of the canvas. For example, a box at canvas pixel (100, 50) on a 1000x500 canvas is {x: 0.1, y: 0.1}.
Every element must have a unique id. Text elements must include a "text" field with the visible text content.
For icons, images, and decorative graphics, add an asset entry with a descriptive name that Stage B will resolve.

Be precise, exhaustive, and output valid JSON only -- no prose, no markdown fences.`;

const JSON_SCHEMA = { name: "layoutSpec", schema: specSchema };

function guessMimeType(filePath) {
  const ext = filePath.split(".").pop().toLowerCase();
  const map = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp"
  };
  return map[ext] || "image/png";
}

/**
 * Creates the Stage A (spec extraction) orchestrator handler. Reads the
 * job's source image, calls MODEL_SPEC for a validated layout spec, and
 * persists it to `jobs.spec_json`. On schema-validation failure, attempts
 * one repair round by sending the validator's errors back to the model
 * before giving up.
 * @param {object} deps
 * @param {ReturnType<import('../db/index.js').createAccessors>} deps.db
 * @returns {(job: object) => Promise<'continue'>}
 */
export function createSpecHandler({ db }) {
  return async function specHandler(job) {
    logger.info({ jobId: job.id }, "stage A: spec extraction start");

    const imageBuffer = fs.readFileSync(job.source_image_path);
    const imageBase64 = imageBuffer.toString("base64");
    const mimeType = guessMimeType(job.source_image_path);
    const images = [{ data: imageBase64, mimeType }];

    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "Extract the layout spec from this image." }
    ];

    let result = await llmCall({
      stage: "spec",
      messages,
      images,
      jsonSchema: JSON_SCHEMA,
      jobId: job.id
    });

    let validation = validateSpec(result.json);
    if (!validation.valid) {
      logger.warn(
        { jobId: job.id, errors: validation.errors },
        "spec validation failed, attempting repair"
      );
      const repairMessages = [
        ...messages,
        { role: "assistant", content: result.content },
        {
          role: "user",
          content: `Validation errors:\n${validation.errors.join("\n")}\n\nFix the spec and output valid JSON only.`
        }
      ];
      result = await llmCall({
        stage: "spec",
        messages: repairMessages,
        images,
        jsonSchema: JSON_SCHEMA,
        jobId: job.id
      });
      validation = validateSpec(result.json);
      if (!validation.valid) {
        const errorMsg = `Spec validation failed after repair: ${validation.errors.join("; ")}`;
        logger.error({ jobId: job.id, errors: validation.errors }, errorMsg);
        throw new Error(errorMsg);
      }
    }

    db.updateJobSpec(job.id, JSON.stringify(result.json));
    db.insertEvent({
      job_id: job.id,
      type: "spec_extracted",
      actor: "system",
      payload_json: JSON.stringify({ mode: result.mode })
    });
    logger.info({ jobId: job.id }, "stage A: spec extraction complete");
    return "continue";
  };
}
