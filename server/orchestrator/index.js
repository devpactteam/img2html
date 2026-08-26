import PQueue from "p-queue";
import { config } from "../config.js";
import { logger } from "../logger.js";

export const STAGE_ORDER = ["spec", "assets", "codegen", "verify"];
export const TERMINAL_STATES = new Set(["done", "failed"]);
export const PAUSED_STATES = new Set(["awaiting_human"]);

/**
 * Returns the stage that follows `fromStage` in the pipeline.
 * @param {string} fromStage - one of "created" or a STAGE_ORDER entry.
 * @returns {string|null}
 */
export function nextStage(fromStage) {
  if (fromStage === "created") return STAGE_ORDER[0];
  const idx = STAGE_ORDER.indexOf(fromStage);
  if (idx === -1 || idx === STAGE_ORDER.length - 1) return null;
  return STAGE_ORDER[idx + 1];
}

/**
 * Creates a job orchestrator bound to a DB accessor set and a map of stage
 * handlers: { spec, assets, codegen, verify } each `(job) => Promise<void>`.
 * Handlers are responsible for their own side effects; the orchestrator only
 * owns state transitions, event logging, and concurrency.
 * @param {object} params
 * @param {ReturnType<import('../db/index.js').createAccessors>} params.db
 * @param {Record<string, (job: object) => Promise<'continue'|'awaiting_human'|'failed'>>} params.handlers
 * @param {number} [params.concurrency]
 */
export function createOrchestrator({ db, handlers, concurrency = config.QUEUE_CONCURRENCY }) {
  const queue = new PQueue({ concurrency });

  function transition(jobId, status, actor = "system", payload) {
    db.updateJobStatus(jobId, status);
    db.insertEvent({
      job_id: jobId,
      type: "stage_transition",
      actor,
      payload_json: JSON.stringify({ status, ...payload })
    });
  }

  async function runStages(jobId) {
    let job = db.getJob(jobId);
    if (!job) return;
    if (TERMINAL_STATES.has(job.status) || PAUSED_STATES.has(job.status)) return;

    let stage = job.status === "created" ? nextStage("created") : job.status;

    while (stage) {
      const handler = handlers[stage];
      if (!handler) {
        throw new Error(`No handler registered for stage "${stage}"`);
      }

      transition(jobId, stage, "system", { stage });
      logger.info({ jobId, stage }, "stage start");
      const startedAt = Date.now();

      let outcome;
      try {
        outcome = (await handler(db.getJob(jobId))) || "continue";
      } catch (err) {
        logger.error({ jobId, stage, err: err.message }, "stage failed");
        transition(jobId, "failed", "system", { stage, error: err.message });
        return;
      }

      const durationMs = Date.now() - startedAt;
      logger.info({ jobId, stage, durationMs, outcome }, "stage end");

      if (outcome === "awaiting_human") {
        transition(jobId, "awaiting_human", "system", { stage });
        return;
      }
      if (outcome === "failed") {
        transition(jobId, "failed", "system", { stage });
        return;
      }

      stage = nextStage(stage);
    }

    transition(jobId, "done", "system");
  }

  function enqueue(jobId) {
    return queue.add(() => runStages(jobId));
  }

  /**
   * Resumes every job left in a non-terminal, non-paused state (e.g. after a
   * process restart) by re-enqueuing it from its last completed stage.
   */
  function resumeAll() {
    const jobs = db.listJobs();
    const resumable = jobs.filter(
      (job) => !TERMINAL_STATES.has(job.status) && !PAUSED_STATES.has(job.status)
    );
    for (const job of resumable) {
      logger.info({ jobId: job.id, status: job.status }, "resuming job");
      enqueue(job.id);
    }
    return resumable.map((job) => job.id);
  }

  /**
   * Resumes a single paused (awaiting_human) job, e.g. after a human decision.
   * Restores the paused stage from the last awaiting_human transition event so
   * runStages continues from where the pipeline paused.
   * @param {string} jobId
   */
  function resume(jobId) {
    const job = db.getJob(jobId);
    if (!job || !PAUSED_STATES.has(job.status)) return Promise.resolve();

    const pauseEvent = db
      .listEventsForJob(jobId)
      .reverse()
      .find((event) => event.type === "stage_transition" && event.payload_json?.includes('"awaiting_human"'));
    let pausedStage = null;
    if (pauseEvent) {
      try {
        pausedStage = JSON.parse(pauseEvent.payload_json).stage || null;
      } catch {
        pausedStage = null;
      }
    }
    db.updateJobStatus(jobId, pausedStage || "assets");
    return enqueue(jobId);
  }

  return { enqueue, resume, resumeAll, queue };
}
