import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { logger } from "../logger.js";
import { resolveIconifyAsset } from "../assets/iconify.js";
import { resolveVectorOrCrop } from "../assets/vectorize.js";

/**
 * Assets below this Iconify candidate count are treated as ambiguous and
 * require a human pick before the job can continue.
 */
const AMBIGUOUS_CANDIDATE_COUNT = 3;

/**
 * Extracts a crop of the reference image for an asset with a fractional box.
 * Assets without a box fall back to the whole image.
 */
function boxOrFull(asset) {
  return asset.box || { x: 0, y: 0, width: 1, height: 1 };
}

async function extractRegion(sourceImagePath, box, outPath) {
  const meta = await sharp(sourceImagePath).metadata();
  const left = Math.round(box.x * meta.width);
  const top = Math.round(box.y * meta.height);
  const width = Math.round(box.width * meta.width);
  const height = Math.round(box.height * meta.height);
  await sharp(sourceImagePath)
    .extract({ left, top, width, height })
    .png()
    .toFile(outPath);
  return outPath;
}

/**
 * Creates the Stage B (asset resolution) handler. Reads the spec's asset
 * manifest, resolves each asset (Iconify for icons, vector-or-crop for
 * images/vectors), and pauses the job as awaiting_human when an icon has
 * too many plausible candidates.
 *
 * @param {object} deps
 * @param {ReturnType<import('../db/index.js').createAccessors>} deps.db
 * @param {string} deps.dataDir
 * @param {typeof fetch} [deps.fetchImpl] - injectable for tests
 * @returns {(job: object) => Promise<'continue'|'awaiting_human'>}
 */
export function createAssetsHandler({ db, dataDir, fetchImpl }) {
  return async function assetsHandler(job) {
    const startedAt = Date.now();
    logger.info({ jobId: job.id, stage: "assets" }, "stage start");

    const spec = JSON.parse(job.spec_json || "{}");
    const assets = spec.assets || [];
    const jobAssetDir = path.join(dataDir, "jobs", job.id, "assets");
    fs.mkdirSync(jobAssetDir, { recursive: true });

    const existing = new Map(
      db.listAssetsForJob(job.id).map((row) => [row.name, row])
    );

    for (const asset of assets) {
      const name = asset.description || asset.id;
      if (existing.get(name)?.status === "resolved") continue;

      if (asset.kind === "icon") {
        const result = await resolveIconifyAsset({
          description: asset.description || asset.id,
          fetchImpl
        });

        const candidates = result.candidates.map((iconifyId) => ({
          type: "iconify",
          id: iconifyId
        }));

        const isAmbiguous = candidates.length >= AMBIGUOUS_CANDIDATE_COUNT;
        db.insertAsset({
          id: `${job.id}:${asset.id}`,
          job_id: job.id,
          name,
          status: isAmbiguous ? "ambiguous" : "resolved",
          candidates_json: JSON.stringify(candidates),
          chosen_path: isAmbiguous ? null : result.svg
        });

        if (isAmbiguous) {
          const durationMs = Date.now() - startedAt;
          logger.warn(
            { jobId: job.id, stage: "assets", durationMs, assetId: asset.id },
            "ambiguous icon asset, pausing for human decision"
          );
          return "awaiting_human";
        }
        continue;
      }

      const source = await extractRegion(
        job.source_image_path,
        boxOrFull(asset),
        path.join(jobAssetDir, `${asset.id}-source.png`)
      );
      const result = await resolveVectorOrCrop({
        input: source,
        box: boxOrFull(asset),
        outDir: jobAssetDir,
        assetId: asset.id
      });
      db.insertAsset({
        id: `${job.id}:${asset.id}`,
        job_id: job.id,
        name,
        status: "resolved",
        candidates_json: JSON.stringify([{ type: result.kind, path: result.path }]),
        chosen_path: result.path
      });
    }

    db.insertEvent({
      job_id: job.id,
      type: "assets_resolved",
      actor: "system",
      payload_json: JSON.stringify({ count: assets.length })
    });
    const durationMs = Date.now() - startedAt;
    logger.info({ jobId: job.id, stage: "assets", durationMs }, "stage end");
    return "continue";
  };
}
