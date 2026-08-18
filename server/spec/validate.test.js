import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateSpec } from "./validate.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, "fixtures");

function loadFixture(name) {
  const raw = fs.readFileSync(path.join(FIXTURES_DIR, name), "utf8");
  return JSON.parse(raw);
}

describe("validateSpec", () => {
  it.each([
    "valid-landing.json",
    "valid-card-grid.json",
    "valid-form.json"
  ])("accepts fixture %s", (name) => {
    const spec = loadFixture(name);
    const result = validateSpec(spec);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it.each([
    "invalid-missing-required.json",
    "invalid-bad-color.json",
    "invalid-box-out-of-range.json"
  ])("rejects fixture %s with errors", (name) => {
    const spec = loadFixture(name);
    const result = validateSpec(spec);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
