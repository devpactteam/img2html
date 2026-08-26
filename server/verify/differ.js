import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { logger } from "../logger.js";

const REGION_SIZE = 32;

async function toRaw(input, width, height) {
  return sharp(input)
    .resize(width, height, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
}

/**
 * Mean Structural Similarity between two flattened RGB buffers.
 * Windowless global approximation computed per channel and averaged.
 */
function computeSsim(a, b, width, height) {
  const N = width * height;
  const channels = 3;
  const results = [];
  for (let c = 0; c < channels; c++) {
    let meanA = 0, meanB = 0;
    for (let i = 0; i < N; i++) {
      meanA += a[i * channels + c];
      meanB += b[i * channels + c];
    }
    meanA /= N; meanB /= N;

    let varA = 0, varB = 0, cov = 0;
    for (let i = 0; i < N; i++) {
      const da = a[i * channels + c] - meanA;
      const db = b[i * channels + c] - meanB;
      varA += da * da;
      varB += db * db;
      cov += da * db;
    }
    varA /= N; varB /= N; cov /= N;

    const C1 = (0.01 * 255) ** 2;
    const C2 = (0.03 * 255) ** 2;
    results.push(
      ((2 * meanA * meanB + C1) * (2 * cov + C2)) /
      ((meanA ** 2 + meanB ** 2 + C1) * (varA + varB + C2))
    );
  }
  return results.reduce((sum, value) => sum + value, 0) / results.length;
}

/**
 * Compares two images at a normalized size, producing an SSIM score and
 * worst-mismatch region rectangles. Writes a normalized render + reference
 * plus a red-marked diff visualization under roundDir when provided.
 *
 * @param {object} params
 * @param {string|Buffer} params.reference
 * @param {string|Buffer} params.render
 * @param {number} params.width
 * @param {number} params.height
 * @param {string} [params.roundDir]
 * @returns {Promise<{ssim: number, diffPath: string|null, regions: Array<{x,y,width,height}>, mismatchedPixels: number}>}
 */
export async function diffImages({ reference, render, width, height, roundDir }) {
  const refRaw = await toRaw(reference, width, height);
  const rndRaw = await toRaw(render, width, height);

  const ssim = computeSsim(refRaw.data, rndRaw.data, width, height);

  const channels = 3;
  const mismatchPixels = [];
  const threshold = 30;
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    const dr = Math.abs(refRaw.data[s] - rndRaw.data[s]);
    const dg = Math.abs(refRaw.data[s + 1] - rndRaw.data[s + 1]);
    const db = Math.abs(refRaw.data[s + 2] - rndRaw.data[s + 2]);
    if ((dr + dg + db) / 3 > threshold) mismatchPixels.push(i);
  }

  let diffPath = null;
  if (roundDir && mismatchPixels.length > 0) {
    fs.mkdirSync(roundDir, { recursive: true });
    const out = Buffer.alloc(width * height * channels);
    for (let i = 0; i < width * height; i++) {
      const s = i * channels;
      if (mismatchPixels.includes(i)) {
        out[s] = 255; out[s + 1] = 0; out[s + 2] = 0;
      } else {
        out[s] = refRaw.data[s]; out[s + 1] = refRaw.data[s + 1]; out[s + 2] = refRaw.data[s + 2];
      }
    }
    diffPath = path.join(roundDir, "diff.png");
    await sharp(out, { raw: { width, height, channels } }).png().toFile(diffPath);
  }

  const regions = extractRegions(mismatchPixels, width);
  logger.info({ ssim, mismatchedPixels: mismatchPixels.length, regions: regions.length }, "diff complete");
  return { ssim, diffPath, regions, mismatchedPixels: mismatchPixels.length };
}

function extractRegions(pixels, width) {
  if (pixels.length === 0) return [];
  const cols = Math.ceil(width / REGION_SIZE);
  const counts = new Map();
  for (const index of pixels) {
    const x = index % width;
    const y = Math.floor(index / width);
    const cell = Math.floor(y / REGION_SIZE) * cols + Math.floor(x / REGION_SIZE);
    counts.set(cell, (counts.get(cell) || 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > REGION_SIZE * 0.1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([cell]) => ({
      x: (cell % cols) * REGION_SIZE,
      y: Math.floor(cell / cols) * REGION_SIZE,
      width: REGION_SIZE,
      height: REGION_SIZE
    }));
}
