import Fastify from "fastify";
import { config, maskSecret } from "./config.js";
import { logger } from "./logger.js";

const app = Fastify({ loggerInstance: logger });

app.get("/api/health", async () => ({ ok: true }));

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
