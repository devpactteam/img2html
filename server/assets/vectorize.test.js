import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decideVectorize, vectorizeImage, cropAsset, resolveVectorOrCrop } from "./vectorize.js";

const LOGO = path.resolve("server/test/fixtures/logo.png");
const PHOTO = path.resolve("server/test/fixtures/photo.jpg");

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-vector-test-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("decideVectorize", () => {
  it("flags the flat logo as vectorizable", async () => {
    const gate = await decideVectorize(LOGO);
    expect(gate.vectorize).toBe(true);
    expect(gate.colorCount).toBeLessThan(32);
  });

  it("flags the photo as not vectorizable", async () => {
    const gate = await decideVectorize(PHOTO);
    expect(gate.vectorize).toBe(false);
    expect(gate.colorCount).toBeGreaterThan(32);
  });
});

describe("vectorizeImage", () => {
  it("produces an SVG from the flat logo fixture", async () => {
    const svg = await vectorizeImage(LOGO);
    expect(svg.trim().startsWith("<svg")).toBe(true);
    expect(svg).toContain("<path");
  });
});

describe("cropAsset", () => {
  it("cuts a fractional region to a PNG file", async () => {
    const outPath = path.join(tmp, "crop.png");
    const result = await cropAsset(LOGO, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, outPath);
    expect(fs.existsSync(result.path)).toBe(true);
    expect(result.width).toBe(100);
    expect(result.height).toBe(100);
  });
});

describe("resolveVectorOrCrop", () => {
  it("vectorizes the flat logo fixture", async () => {
    const result = await resolveVectorOrCrop({
      input: LOGO,
      outDir: tmp,
      assetId: "logo-asset"
    });
    expect(result.kind).toBe("vector");
    expect(result.path).toBe(path.join(tmp, "logo-asset.svg"));
    expect(fs.existsSync(result.path)).toBe(true);
    const content = fs.readFileSync(result.path, "utf8");
    expect(content.trim().startsWith("<svg")).toBe(true);
  });

  it("falls back to a crop for the photo fixture", async () => {
    const result = await resolveVectorOrCrop({
      input: PHOTO,
      box: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      outDir: tmp,
      assetId: "photo-asset"
    });
    expect(result.kind).toBe("image");
    expect(result.path).toBe(path.join(tmp, "photo-asset.png"));
    expect(fs.existsSync(result.path)).toBe(true);
  });
});
