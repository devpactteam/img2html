import { buildApp } from "./app.js";
import { config, maskSecret } from "./config.js";
import { createAccessors, openDb } from "./db/index.js";
import { logger } from "./logger.js";
import { createOrchestrator } from "./orchestrator/index.js";
import { createSpecHandler } from "./pipeline/spec.js";
import { createAssetsHandler } from "./pipeline/assets.js";
import { createCodegenHandler } from "./pipeline/codegen.js";
import { createTranspileHandler } from "./pipeline/transpile.js";
import { runVerifyLoop } from "./verify/loop.js";

const rawDb = openDb(config.DATA_DIR);
const db = createAccessors(rawDb);

const handlers = {
  spec: createSpecHandler({ db }),
  assets: createAssetsHandler({ db, dataDir: config.DATA_DIR }),
  codegen: async (job) => {
    const codegen = createCodegenHandler({ db, dataDir: config.DATA_DIR });
    const outcome = await codegen(job);
    if (outcome !== "continue") return outcome;
    const transpile = createTranspileHandler({ db, dataDir: config.DATA_DIR });
    return transpile(job);
  },
  verify: async (job) =>
    runVerifyLoop({
      db,
      dataDir: config.DATA_DIR,
      job,
      ssimTarget: config.SSIM_TARGET,
      maxRounds: config.MAX_VERIFY_ROUNDS
    })
};

const orchestrator = createOrchestrator({ db, handlers });
orchestrator.resumeAll();

const app = await buildApp({ db, orchestrator, dataDir: config.DATA_DIR });

let shuttingDown = false;

async function start() {
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
  logger.info(
    { port: config.PORT, llmApiKey: maskSecret(config.LLM_API_KEY) },
    "img2html server listening"
  );
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "graceful shutdown starting");
  try {
    await orchestrator.queue.onIdle();
    logger.info({}, "in-flight work drained");
  } catch (err) {
    logger.error({ err }, "error draining queue");
  }
  await app.close();
  logger.info({}, "graceful shutdown complete");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

start().catch((err) => {
  logger.error({ err }, "failed to start server");
  process.exit(1);
});
