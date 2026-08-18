import { describe, expect, it } from "vitest";
import { loadConfig, maskSecret } from "./config.js";

const baseEnv = {
  LLM_API_KEY: "sk-super-secret-key-1234"
};

describe("loadConfig", () => {
  it("loads a valid env and applies defaults", () => {
    const cfg = loadConfig(baseEnv);
    expect(cfg.LLM_API_KEY).toBe("sk-super-secret-key-1234");
    expect(cfg.LLM_BASE_URL).toBe("https://api.gapgpt.app/v1");
    expect(cfg.MODEL_SPEC).toBe("gemini-2.5-pro");
    expect(cfg.MODEL_CODEGEN).toBe("claude-sonnet-4");
    expect(cfg.SSIM_TARGET).toBe(0.92);
    expect(cfg.MAX_VERIFY_ROUNDS).toBe(5);
    expect(cfg.PORT).toBe(8787);
    expect(cfg.DATA_DIR).toBe("./data");
    expect(cfg.QUEUE_CONCURRENCY).toBe(2);
  });

  it("throws naming the missing variable when LLM_API_KEY is absent", () => {
    expect(() => loadConfig({})).toThrowError(/LLM_API_KEY/);
  });

  it("rejects an out-of-range SSIM_TARGET", () => {
    expect(() =>
      loadConfig({ ...baseEnv, SSIM_TARGET: "1.5" })
    ).toThrowError(/SSIM_TARGET/);
  });

  it("rejects a non-integer MAX_VERIFY_ROUNDS", () => {
    expect(() =>
      loadConfig({ ...baseEnv, MAX_VERIFY_ROUNDS: "abc" })
    ).toThrowError(/MAX_VERIFY_ROUNDS/);
  });

  it("respects overrides for defaulted values", () => {
    const cfg = loadConfig({ ...baseEnv, PORT: "9000" });
    expect(cfg.PORT).toBe(9000);
  });
});

describe("maskSecret", () => {
  it("keeps only the last 4 characters visible", () => {
    const key = "sk-super-secret-key-1234";
    expect(maskSecret(key)).toBe("*".repeat(key.length - 4) + "1234");
  });

  it("fully masks short secrets", () => {
    expect(maskSecret("abc")).toBe("***");
  });

  it("never leaks the raw key in the masked output", () => {
    const key = "sk-super-secret-key-1234";
    expect(maskSecret(key)).not.toContain(key);
  });
});
