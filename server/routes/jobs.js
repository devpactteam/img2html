import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";

const TARGET_STACKS = new Set(["html", "vue", "nuxt", "css"]);

/**
 * Registers job REST + SSE routes.
 * @param {import('fastify').FastifyInstance} app
 * @param {object} deps
 * @param {ReturnType<import('../db/index.js').createAccessors>} deps.db
 * @param {ReturnType<import('../orchestrator/index.js').createOrchestrator>} deps.orchestrator
 * @param {string} deps.dataDir
 */
export async function registerJobRoutes(app, { db, orchestrator, dataDir }) {
  app.post("/api/jobs", async (request, reply) => {
    const data = await request.file();
    if (!data) {
      return reply.code(400).send({ error: "image file is required (field 'image')" });
    }

    const targetStack = data.fields?.targetStack?.value;
    if (!targetStack || !TARGET_STACKS.has(targetStack)) {
      return reply.code(400).send({
        error: `targetStack is required and must be one of: ${[...TARGET_STACKS].join(", ")}`
      });
    }

    const jobId = randomUUID();
    const jobDir = path.join(dataDir, "jobs", jobId);
    fs.mkdirSync(jobDir, { recursive: true });

    const ext = path.extname(data.filename) || ".png";
    const sourceImagePath = path.join(jobDir, `source${ext}`);
    await pipeline(data.file, fs.createWriteStream(sourceImagePath));

    const job = db.insertJob({
      id: jobId,
      target_stack: targetStack,
      source_image_path: sourceImagePath
    });
    db.insertEvent({
      job_id: jobId,
      type: "job_created",
      actor: "user",
      payload_json: JSON.stringify({ targetStack })
    });

    orchestrator.enqueue(jobId);

    return reply.code(201).send(job);
  });

  app.get("/api/jobs", async () => {
    return db.listJobs();
  });

  app.get("/api/jobs/:id", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    return job;
  });

  app.get("/api/jobs/:id/events", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });

    let lastEventId = 0;
    const sendExisting = () => {
      const events = db.listEventsForJob(request.params.id);
      for (const event of events) {
        if (event.id <= lastEventId) continue;
        reply.raw.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${event.payload_json ?? "{}"}\n\n`);
        lastEventId = event.id;
      }
    };

    sendExisting();
    const interval = setInterval(sendExisting, 500);

    request.raw.on("close", () => {
      clearInterval(interval);
    });
  });

  app.get("/api/jobs/:id/artifacts/*", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });

    const relative = request.params["*"];
    const jobDir = path.join(dataDir, "jobs", request.params.id);
    const resolved = path.resolve(jobDir, relative);

    if (!resolved.startsWith(path.resolve(jobDir))) {
      return reply.code(400).send({ error: "invalid artifact path" });
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return reply.code(404).send({ error: "artifact not found" });
    }

    return reply.send(fs.createReadStream(resolved));
  });
}
