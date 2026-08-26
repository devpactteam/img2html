import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { diffImages } from "./differ.js";

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "img2html-differ-test-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function solidPng(file, color) {
  await sharp({
    create: { width: 100, height: 100, channels: 3, background: color }
  }).png().toFile(file);
}

describe("diffImages", () => {
  it("returns SSIM in expected range and >=1 mismatch region for different fixtures", async () => {
    const ref = path.join(tmp, "ref.png");
    const rnd = path.join(tmp, "render.png");
    await solidPng(ref, "#ffffff");
    await sharp({
      create: { width: 100, height: 100, channels: 3, background: "#ffffff" }
    }).composite([{
      input: await sharp({
        create: { width: 40, height: 40, channels: 3, background: "#000000" }
      }).png().toBuffer(),
      left: 30, top: 30
    }]).png().toFile(rnd);

    const result = await diffImages({
      reference: ref,
      render: rnd,
      width: 100,
      height: 100,
      roundDir: tmp
    });

    expect(result.ssim).toBeGreaterThan(0.0);
    expect(result.ssim).toBeLessThan(1);
    expect(result.regions.length).toBeGreaterThanOrEqual(1);
    expect(fs.existsSync(result.diffPath)).toBe(true);
  });

  it("returns SSIM 1 and zero regions for identical images", async () => {
    const ref = path.join(tmp, "same.png");
    await solidPng(ref, "#ff0000");
    const result = await diffImages({
      reference: ref,
      render: ref,
      width: 100,
      height: 100,
      roundDir: tmp
    });
    expect(result.ssim).toBeCloseTo(1, 5);
    expect(result.regions).toEqual([]);
  });
});
