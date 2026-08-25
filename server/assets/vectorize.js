import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import ImageTracer from "imagetracerjs";
import { logger } from "../logger.js";

/**
 * Maximum number of distinct colors an asset image may contain before it is
 * considered a photo / complex graphic and falls back to crop instead of
 * vectorization.
 */
const COLOR_COUNT_THRESHOLD = 32;

/**
 * Returns imagetracer options tuned for flat graphics: fewer colors, smooth
 * curves. Based on the "curvy" preset with a small palette ceiling.
 */
function vectorizeOptions() {
  return {
    ...ImageTracer.optionpresets.curvy,
    numbercolors: 8
  };
}

/**
 * Estimates the number of distinct colors in an RGBA image buffer. Downsamples
 * large images first for speed, then counts unique RGB tuples.
 * @param {sharp.Sharp} pipeline
 * @returns {Promise<number>}
 */
async function estimateColorCount(pipeline) {
  const { data, info } = await pipeline
    .clone()
    .resize(64, 64, { fit: "inside" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const colors = new Set();
  const step = info.channels;
  for (let i = 0; i < data.length; i += step) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = step === 4 ? data[i + 3] : 255;
    if (a < 16) continue;
    colors.add(((r & 0xF0) << 16) | ((g & 0xF0) << 8) | (b & 0xF0));
  }
  return colors.size;
}

/**
 * Loads an image with sharp, applies an alpha-flattening background (white)
 * and normalizes to RGBA raw pixels.
 * @param {string|Buffer} input
 * @returns {Promise<sharp.Sharp>}
 */
function loadImagePipeline(input) {
  return sharp(input).removeAlpha().flatten({ background: "#ffffff" });
}

/**
 * Quality gate: decides whether an asset is "flat" enough to vectorize or is
 * a photo/complex graphic that should fall back to a cropped raster.
 * @param {string|Buffer} input
 * @returns {Promise<{vectorize: boolean, colorCount: number}>}
 */
export async function decideVectorize(input) {
  const pipeline = loadImagePipeline(input);
  const colorCount = await estimateColorCount(pipeline);
  return { vectorize: colorCount <= COLOR_COUNT_THRESHOLD, colorCount };
}

/**
 * Traces an image into an SVG string using imagetracerjs. Reads RGBA raw
 * pixels via sharp (avoids the browser-only `Image` global imagetracer's
 * `imageToSVG` relies on).
 * @param {string|Buffer} input
 * @param {object} [options] - imagetracer options (defaults to a flat-graphics preset)
 * @returns {Promise<string>} SVG markup
 */
export async function vectorizeImage(input, options) {
  const pipeline = loadImagePipeline(input);
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  const imgd = { width: info.width, height: info.height, data };
  const svg = ImageTracer.imagedataToSVG(imgd, options || vectorizeOptions());
  return svg;
}

/**
 * Crops a rectangular region out of the reference image and writes it as a
 * PNG. `box` is fractional (0-1) of the source dimensions, matching the spec
 * schema's coordinate system.
 * @param {string|Buffer} input
 * @param {{x: number, y: number, width: number, height: number}} box - fractional coords
 * @param {string} outPath
 * @returns {Promise<{path: string, width: number, height: number}>}
 */
export async function cropAsset(input, box, outPath) {
  const meta = await sharp(input).metadata();
  const left = Math.round(box.x * meta.width);
  const top = Math.round(box.y * meta.height);
  const width = Math.round(box.width * meta.width);
  const height = Math.round(box.height * meta.height);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const info = await sharp(input)
    .extract({ left, top, width, height })
    .png()
    .toFile(outPath);
  return { path: outPath, width: info.width, height: info.height };
}

/**
 * Resolves an asset to either a traced SVG (flat graphics) or a cropped PNG
 * (photos / complex assets), applying the automatic quality gate. Writes the
 * resulting file to `outDir` and returns its path and kind.
 * @param {object} params
 * @param {string|Buffer} params.input - source image path or buffer
 * @param {{x: number, y: number, width: number, height: number}} [params.box] - fractional crop region
 * @param {string} params.outDir - directory to write the asset file into
 * @param {string} params.assetId - used to name the output file
 * @returns {Promise<{kind: 'vector'|'image', path: string, colorCount: number, svg?: string}>}
 */
export async function resolveVectorOrCrop({ input, box, outDir, assetId }) {
  fs.mkdirSync(outDir, { recursive: true });
  const gate = await decideVectorize(input);
  logger.info({ assetId, ...gate }, "asset quality gate");

  if (gate.vectorize) {
    const svg = await vectorizeImage(input);
    const outPath = path.join(outDir, `${assetId}.svg`);
    fs.writeFileSync(outPath, svg);
    return { kind: "vector", path: outPath, colorCount: gate.colorCount, svg };
  }

  const outPath = path.join(outDir, `${assetId}.png`);
  await cropAsset(input, box || { x: 0, y: 0, width: 1, height: 1 }, outPath);
  return { kind: "image", path: outPath, colorCount: gate.colorCount };
}
