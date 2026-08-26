import fs from "node:fs";
import path from "node:path";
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

  const webDist = path.resolve("web/dist");
  if (fs.existsSync(webDist)) {
    app.setNotFoundHandler(async (request, reply) => {
      if (request.raw.url.startsWith("/api/")) {
        return reply.code(404).send({ error: "not found" });
      }
      const assetPath = path.join(webDist, request.raw.url.replace(/^\/+/, ""));
      if (
        assetPath.startsWith(webDist) &&
        fs.existsSync(assetPath) &&
        fs.statSync(assetPath).isFile()
      ) {
        return reply.sendFile
          ? reply.sendFile(assetPath)
          : reply.type(guessType(assetPath)).send(fs.createReadStream(assetPath));
      }
      const indexFallback = path.join(webDist, "index.html");
      return reply
        .type("text/html")
        .send(fs.createReadStream(indexFallback));
    });
  }

  return app;
}

function guessType(filePath) {
  const map = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".json": "application/json"
  };
  return map[path.extname(filePath)] || "application/octet-stream";
}
