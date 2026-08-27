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
    let targetStack;
    let upload;

    for await (const part of request.parts()) {
      if (part.type === "field") {
        if (part.fieldname === "targetStack") targetStack = part.value;
        continue;
      }

      if (part.fieldname !== "image" || upload) {
        part.file.resume();
        continue;
      }

      const jobId = randomUUID();
      const jobDir = path.join(dataDir, "jobs", jobId);
      fs.mkdirSync(jobDir, { recursive: true });

      const ext = path.extname(part.filename) || ".png";
      const sourceImagePath = path.join(jobDir, `source${ext}`);
      await pipeline(part.file, fs.createWriteStream(sourceImagePath));
      upload = { jobId, jobDir, sourceImagePath };
    }

    if (!upload) {
      return reply.code(400).send({ error: "image file is required (field 'image')" });
    }

    if (!targetStack || !TARGET_STACKS.has(targetStack)) {
      fs.rmSync(upload.jobDir, { recursive: true, force: true });
      return reply.code(400).send({
        error: `targetStack is required and must be one of: ${[...TARGET_STACKS].join(", ")}`
      });
    }

    const job = db.insertJob({
      id: upload.jobId,
      target_stack: targetStack,
      source_image_path: upload.sourceImagePath
    });
    db.insertEvent({
      job_id: upload.jobId,
      type: "job_created",
      actor: "user",
      payload_json: JSON.stringify({ targetStack })
    });

    orchestrator.enqueue(upload.jobId);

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

  app.post("/api/jobs/:id/assets/:assetId/choose", async (request, reply) => {
    const { id, assetId } = request.params;
    const job = db.getJob(id);
    if (!job) return reply.code(404).send({ error: "job not found" });

    const fullAssetId = assetId.includes(":") ? assetId : `${id}:${assetId}`;
    const asset = db.getAsset(fullAssetId);
    if (!asset || asset.job_id !== id) {
      return reply.code(404).send({ error: "asset not found" });
    }
    if (job.status !== "awaiting_human") {
      return reply.code(409).send({ error: "job is not awaiting a human decision" });
    }

    const choice = request.body?.iconifyId;
    if (!choice) {
      return reply.code(400).send({ error: "iconifyId is required" });
    }
    const candidates = JSON.parse(asset.candidates_json || "[]");
    if (!candidates.some((candidate) => candidate.id === choice)) {
      return reply.code(400).send({ error: "chosen iconifyId is not a candidate" });
    }

    const [prefix, name] = choice.split(":");
    const svgUrl = `https://api.iconify.design/${prefix}/${name}.svg`;
    const svgRes = await fetch(svgUrl);
    if (!svgRes.ok) {
      return reply.code(502).send({ error: `failed to fetch chosen icon: ${svgRes.status}` });
    }
    const svg = await svgRes.text();

    db.chooseAsset(fullAssetId, svg);
    db.insertEvent({
      job_id: id,
      type: "asset_chosen",
      actor: "user",
      payload_json: JSON.stringify({ assetId: fullAssetId, iconifyId: choice })
    });

    orchestrator.resume(id);
    return reply.code(200).send({ ok: true, assetId: fullAssetId, iconifyId: choice });
  });

  app.get("/api/jobs/:id/rounds", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    return db.listRoundsForJob(request.params.id);
  });

  app.post("/api/jobs/:id/comments", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    const { region, body } = request.body || {};
    if (!body) return reply.code(400).send({ error: "comment body is required" });
    if (!region || typeof region.x !== "number" || typeof region.y !== "number") {
      return reply.code(400).send({ error: "region {x,y,width,height} is required" });
    }
    const comment = db.insertComment({
      job_id: request.params.id,
      region_json: JSON.stringify(region),
      body
    });
    db.insertEvent({
      job_id: request.params.id,
      type: "region_comment",
      actor: "user",
      payload_json: JSON.stringify({ commentId: comment.id, region, body })
    });
    return reply.code(201).send(comment);
  });

  app.get("/api/jobs/:id/comments", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    return db.listCommentsForJob(request.params.id);
  });

  app.get("/api/jobs/:id/assets", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    return db.listAssetsForJob(request.params.id).map((asset) => {
      const { candidates_json, ...rest } = asset;
      return { ...rest, candidates: candidates_json ? JSON.parse(candidates_json) : [] };
    });
  });

  app.get("/api/jobs/:id/files", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });
    const srcDir = path.join(dataDir, "jobs", request.params.id, "src");
    const files = [];
    const walk = (dir, prefix = "") => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
        else files.push({ path: rel });
      }
    };
    walk(srcDir);
    return files;
  });

  app.get("/api/jobs/:id/preview/*", async (request, reply) => {
    const job = db.getJob(request.params.id);
    if (!job) return reply.code(404).send({ error: "job not found" });

    const relative = request.params["*"] || "index.html";
    const jobDir = path.join(dataDir, "jobs", request.params.id);
    let baseDir;
    if (relative.startsWith("assets/")) baseDir = jobDir;
    else baseDir = path.join(jobDir, "src");

    const resolved = path.resolve(baseDir, relative);
    if (!resolved.startsWith(path.resolve(baseDir) + path.sep)) {
      return reply.code(400).send({ error: "invalid preview path" });
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return reply.code(404).send({ error: "preview not found" });
    }

    const ext = path.extname(resolved).toLowerCase();
    const types = {
      ".html": "text/html",
      ".css": "text/css",
      ".js": "text/javascript",
      ".mjs": "text/javascript",
      ".vue": "text/plain",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".svg": "image/svg+xml"
    };
    reply.header("Content-Type", types[ext] || "application/octet-stream");
    reply.header("X-Frame-Options", "SAMEORIGIN");
    reply.header("Content-Security-Policy", "default-src 'self' data:; script-src 'self' 'unsafe-inline' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: https:");
    return reply.send(fs.createReadStream(resolved));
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
