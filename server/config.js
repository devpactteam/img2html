import "dotenv/config";

/**
 * @typedef {Object} Config
 * @property {string} LLM_API_KEY
 * @property {string} LLM_BASE_URL
 * @property {string} MODEL_SPEC
 * @property {string} MODEL_CODEGEN
 * @property {string} MODEL_FEEDBACK
 * @property {string} MODEL_EDIT
 * @property {number} SSIM_TARGET
 * @property {number} MAX_VERIFY_ROUNDS
 * @property {string} DATA_DIR
 * @property {number} PORT
 * @property {string} PUBLIC_BASE_URL
 * @property {string} NODE_ENV
 */

const DEFAULTS = {
  LLM_BASE_URL: "https://api.gapgpt.app/v1",
  MODEL_SPEC: "gemini-2.5-pro",
  MODEL_CODEGEN: "claude-sonnet-4",
  MODEL_FEEDBACK: "gemini-2.5-pro",
  MODEL_EDIT: "claude-sonnet-4",
  SSIM_TARGET: "0.92",
  MAX_VERIFY_ROUNDS: "5",
  DATA_DIR: "./data",
  PORT: "8787",
  PUBLIC_BASE_URL: "http://localhost:8787",
  NODE_ENV: "development",
  QUEUE_CONCURRENCY: "2"
};

const REQUIRED = ["LLM_API_KEY"];

/**
 * Masks a secret, keeping only the last 4 characters visible.
 * @param {string} value
 * @returns {string}
 */
export function maskSecret(value) {
  if (!value) return "";
  if (value.length <= 4) return "*".repeat(value.length);
  return "*".repeat(value.length - 4) + value.slice(-4);
}

/**
 * Loads and validates configuration from the given environment object.
 * Fails fast (throws) listing any missing required variables by name.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Config}
 */
export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(", ")}`
    );
  }

  const merged = { ...DEFAULTS, ...env };

  const ssimTarget = Number(merged.SSIM_TARGET);
  if (Number.isNaN(ssimTarget) || ssimTarget < 0 || ssimTarget > 1) {
    throw new Error(
      `Invalid SSIM_TARGET: "${merged.SSIM_TARGET}" (must be a number between 0 and 1)`
    );
  }

  const maxVerifyRounds = Number(merged.MAX_VERIFY_ROUNDS);
  if (!Number.isInteger(maxVerifyRounds) || maxVerifyRounds < 1) {
    throw new Error(
      `Invalid MAX_VERIFY_ROUNDS: "${merged.MAX_VERIFY_ROUNDS}" (must be a positive integer)`
    );
  }

  const port = Number(merged.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      `Invalid PORT: "${merged.PORT}" (must be an integer between 1 and 65535)`
    );
  }

  const queueConcurrency = Number(merged.QUEUE_CONCURRENCY);
  if (!Number.isInteger(queueConcurrency) || queueConcurrency < 1) {
    throw new Error(
      `Invalid QUEUE_CONCURRENCY: "${merged.QUEUE_CONCURRENCY}" (must be a positive integer)`
    );
  }

  return {
    LLM_API_KEY: merged.LLM_API_KEY,
    LLM_BASE_URL: merged.LLM_BASE_URL,
    MODEL_SPEC: merged.MODEL_SPEC,
    MODEL_CODEGEN: merged.MODEL_CODEGEN,
    MODEL_FEEDBACK: merged.MODEL_FEEDBACK,
    MODEL_EDIT: merged.MODEL_EDIT,
    SSIM_TARGET: ssimTarget,
    MAX_VERIFY_ROUNDS: maxVerifyRounds,
    DATA_DIR: merged.DATA_DIR,
    PORT: port,
    PUBLIC_BASE_URL: merged.PUBLIC_BASE_URL,
    NODE_ENV: merged.NODE_ENV,
    QUEUE_CONCURRENCY: queueConcurrency
  };
}

export const config = loadConfig();
