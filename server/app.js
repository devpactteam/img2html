import Fastify from "fastify";
import multipart from "@fastify/multipart";
import { logger } from "./logger.js";
import { registerJobRoutes } from "./routes/jobs.js";

/**
 * Builds a configured Fastify instance (no listening). Pipeline stage
 * handlers are injected via `deps.orchestrator`, keeping route wiring
 * independent of which stages are implemented yet.
 * @param {object} deps
 * @param {ReturnType<import('./db/index.js').createAccessors>} deps.db
 * @param {ReturnType<import('./orchestrator/index.js').createOrchestrator>} deps.orchestrator
 * @param {string} deps.dataDir
 */
export async function buildApp({ db, orchestrator, dataDir }) {
  const app = Fastify({ loggerInstance: logger });

  await app.register(multipart);

  app.get("/api/health", async () => ({ ok: true }));

  await app.register(registerJobRoutes, { db, orchestrator, dataDir });

  return app;
}
