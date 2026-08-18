import "dotenv/config";
import Fastify from "fastify";
import { logger } from "./logger.js";

const port = Number(process.env.PORT) || 8787;

const app = Fastify({ loggerInstance: logger });

app.get("/api/health", async () => ({ ok: true }));

app
  .listen({ port, host: "0.0.0.0" })
  .then(() => {
    logger.info({ port }, "img2html server listening");
  })
  .catch((err) => {
    logger.error({ err }, "failed to start server");
    process.exit(1);
  });
