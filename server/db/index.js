import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(__dirname, "schema.sql");

/**
 * Opens (creating if needed) the img2html SQLite database and applies the
 * schema. WAL mode is enabled for concurrent read/write safety.
 * @param {string} dataDir
 * @returns {import('better-sqlite3').Database}
 */
export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "img2html.db");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  const schema = fs.readFileSync(SCHEMA_PATH, "utf8");
  db.exec(schema);
  return db;
}

/**
 * Creates accessor functions bound to a given database instance.
 * @param {import('better-sqlite3').Database} db
 */
export function createAccessors(db) {
  return {
    // jobs
    insertJob(job) {
      db.prepare(
        `INSERT INTO jobs (id, status, target_stack, source_image_path, spec_json)
         VALUES (@id, @status, @target_stack, @source_image_path, @spec_json)`
      ).run({
        status: "created",
        spec_json: null,
        ...job
      });
      return this.getJob(job.id);
    },
    getJob(id) {
      return db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);
    },
    listJobs() {
      return db.prepare("SELECT * FROM jobs ORDER BY created_at DESC").all();
    },
    updateJobStatus(id, status) {
      db.prepare(
        `UPDATE jobs SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
      ).run(status, id);
      return this.getJob(id);
    },
    updateJobSpec(id, specJson) {
      db.prepare(
        `UPDATE jobs SET spec_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
      ).run(specJson, id);
      return this.getJob(id);
    },

    // events
    insertEvent(event) {
      const info = db
        .prepare(
          `INSERT INTO events (job_id, type, actor, payload_json)
           VALUES (@job_id, @type, @actor, @payload_json)`
        )
        .run({ payload_json: null, ...event });
      return this.getEvent(info.lastInsertRowid);
    },
    getEvent(id) {
      return db.prepare("SELECT * FROM events WHERE id = ?").get(id);
    },
    listEventsForJob(jobId) {
      return db
        .prepare("SELECT * FROM events WHERE job_id = ? ORDER BY id ASC")
        .all(jobId);
    },

    // rounds
    insertRound(round) {
      const info = db
        .prepare(
          `INSERT INTO rounds (job_id, round_number, ssim_score, screenshot_path, diff_image_path, code_path)
           VALUES (@job_id, @round_number, @ssim_score, @screenshot_path, @diff_image_path, @code_path)`
        )
        .run({
          ssim_score: null,
          screenshot_path: null,
          diff_image_path: null,
          code_path: null,
          ...round
        });
      return this.getRound(info.lastInsertRowid);
    },
    getRound(id) {
      return db.prepare("SELECT * FROM rounds WHERE id = ?").get(id);
    },
    listRoundsForJob(jobId) {
      return db
        .prepare(
          "SELECT * FROM rounds WHERE job_id = ? ORDER BY round_number ASC"
        )
        .all(jobId);
    },

    // assets
    insertAsset(asset) {
      db.prepare(
        `INSERT INTO assets (id, job_id, name, status, candidates_json, chosen_path)
         VALUES (@id, @job_id, @name, @status, @candidates_json, @chosen_path)`
      ).run({
        status: "pending",
        candidates_json: null,
        chosen_path: null,
        ...asset
      });
      return this.getAsset(asset.id);
    },
    getAsset(id) {
      return db.prepare("SELECT * FROM assets WHERE id = ?").get(id);
    },
    listAssetsForJob(jobId) {
      return db
        .prepare("SELECT * FROM assets WHERE job_id = ? ORDER BY created_at ASC")
        .all(jobId);
    },
    chooseAsset(id, chosenPath) {
      db.prepare(
        `UPDATE assets SET status = 'resolved', chosen_path = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
      ).run(chosenPath, id);
      return this.getAsset(id);
    },

    // comments
    insertComment(comment) {
      const info = db
        .prepare(
          `INSERT INTO comments (job_id, round_id, region_json, body)
           VALUES (@job_id, @round_id, @region_json, @body)`
        )
        .run({ round_id: null, ...comment });
      return this.getComment(info.lastInsertRowid);
    },
    getComment(id) {
      return db.prepare("SELECT * FROM comments WHERE id = ?").get(id);
    },
    listCommentsForJob(jobId) {
      return db
        .prepare("SELECT * FROM comments WHERE job_id = ? ORDER BY id ASC")
        .all(jobId);
    }
  };
}
