import { buildApp } from "./app.js";
import { config, maskSecret } from "./config.js";
import { createAccessors, openDb } from "./db/index.js";
import { logger } from "./logger.js";
import { createOrchestrator } from "./orchestrator/index.js";

const rawDb = openDb(config.DATA_DIR);
const db = createAccessors(rawDb);

// Stage handlers are stubbed until their pipeline tasks (Phase 2+) land;
// each currently no-ops so the state machine can be exercised end-to-end.
const handlers = {
  spec: async () => "continue",
  assets: async () => "continue",
  codegen: async () => "continue",
  verify: async () => "continue"
};

const orchestrator = createOrchestrator({ db, handlers });
orchestrator.resumeAll();

const app = await buildApp({ db, orchestrator, dataDir: config.DATA_DIR });

app
  .listen({ port: config.PORT, host: "0.0.0.0" })
  .then(() => {
    logger.info(
      { port: config.PORT, llmApiKey: maskSecret(config.LLM_API_KEY) },
      "img2html server listening"
    );
  })
  .catch((err) => {
    logger.error({ err }, "failed to start server");
    process.exit(1);
  });
