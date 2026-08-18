#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { loadConfig, maskSecret } from "../config.js";
import { logger } from "../logger.js";

/**
 * @typedef {Object} CheckResult
 * @property {string} name
 * @property {boolean} pass
 * @property {string} detail
 */

/** @returns {CheckResult} */
function checkNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  return {
    name: "Node.js >= 20",
    pass: major >= 20,
    detail: `found v${process.versions.node}`
  };
}

/** @returns {Promise<CheckResult>} */
async function checkChromium() {
  try {
    const { chromium } = await import("playwright");
    const executablePath = chromium.executablePath();
    const pass = Boolean(executablePath) && fs.existsSync(executablePath);
    return {
      name: "Chromium (Playwright) present",
      pass,
      detail: pass
        ? executablePath
        : `not found at ${executablePath || "(unknown path)"}; run "npx playwright install --with-deps chromium"`
    };
  } catch (err) {
    return {
      name: "Chromium (Playwright) present",
      pass: false,
      detail: `playwright not resolvable: ${err.message}`
    };
  }
}

/** @returns {CheckResult} */
function checkDataDirWritable(dataDir) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const probePath = path.join(dataDir, `.doctor-probe-${process.pid}`);
    fs.writeFileSync(probePath, "ok");
    fs.rmSync(probePath);
    return { name: "DATA_DIR writable", pass: true, detail: dataDir };
  } catch (err) {
    return {
      name: "DATA_DIR writable",
      pass: false,
      detail: `${dataDir}: ${err.message}`
    };
  }
}

/** @returns {Promise<CheckResult>} */
async function checkLlmKey(cfg) {
  const masked = maskSecret(cfg.LLM_API_KEY);
  try {
    const { default: OpenAI } = await import("openai");
    const client = new OpenAI({
      baseURL: cfg.LLM_BASE_URL,
      apiKey: cfg.LLM_API_KEY
    });
    await client.chat.completions.create({
      model: cfg.MODEL_EDIT,
      max_tokens: 1,
      messages: [{ role: "user", content: "ping" }]
    });
    return {
      name: "LLM_API_KEY valid",
      pass: true,
      detail: `1-token ping to ${cfg.LLM_BASE_URL} succeeded (key ${masked})`
    };
  } catch (err) {
    return {
      name: "LLM_API_KEY valid",
      pass: false,
      detail: `ping to ${cfg.LLM_BASE_URL} failed (key ${masked}): ${err.message}`
    };
  }
}

function printTable(results) {
  const nameWidth = Math.max(...results.map((r) => r.name.length), 20);
  for (const r of results) {
    const status = r.pass ? "PASS" : "FAIL";
    logger.info(`[${status}] ${r.name.padEnd(nameWidth)} ${r.detail}`);
  }
}

async function main() {
  const results = [checkNodeVersion()];

  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    results.push({
      name: "Config valid",
      pass: false,
      detail: err.message
    });
    printTable(results);
    process.exitCode = 1;
    return;
  }

  results.push(checkDataDirWritable(cfg.DATA_DIR));
  results.push(await checkChromium());
  results.push(await checkLlmKey(cfg));

  printTable(results);

  const allPass = results.every((r) => r.pass);
  process.exitCode = allPass ? 0 : 1;
}

main();
