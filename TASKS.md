# TASKS — img2html roadmap

Rules: execute in order, one task at a time, check `[x]` only after the
**Accept** criteria pass. See AGENT_PROMPT.md for the full contract.

---

## Phase 0 — Scaffolding

- [x] T0.1 Repo scaffold: ESM `package.json`, workspaces (`server/`, `web/`),
      pino logger, Vitest, `.gitignore`, `.env.example` with all variables from
      README.
      *Accept:* `npm install && npm test` runs (zero tests OK), `npm run dev`
      starts Fastify on `PORT` and Vite on 5173.

- [x] T0.2 `config.js`: loads/validates `.env` (required: `LLM_API_KEY`;
      defaults per README). Fails fast with named missing keys; masks the key
      in any output.
      *Accept:* unit tests — valid env loads, missing `LLM_API_KEY` throws with
      the variable name in the message, key never appears unmasked in logs.

- [ ] T0.3 SQLite schema via better-sqlite3: `jobs`, `events`, `rounds`,
      `assets`, `comments` tables + accessor module. WAL mode on.
      *Accept:* unit tests cover insert/read of each table; DB file lands in
      `DATA_DIR`.

- [ ] T0.4 `npm run doctor`: checks Node $\ge 20$, Chromium present, `DATA_DIR`
      writable, LLM key valid (1-token ping to `LLM_BASE_URL`), prints a
      pass/fail table, exit code reflects result.
      *Accept:* passes on a correctly configured machine; each induced failure
      (bad key, missing chromium) reports the specific check.

## Phase 1 — Core services

- [ ] T1.1 LLM client wrapper using the `openai` npm SDK configured with
      `{ baseURL: LLM_BASE_URL, apiKey: LLM_API_KEY }` (OpenAI-compatible,
      GapGPT). Single `llmCall({stage, messages, images?, jsonSchema?})`, model
      chosen per stage from env, retries with exponential backoff (3 attempts),
      full request/response logging (bodies truncated to 2 KB in logs, full
      bodies saved to `DATA_DIR/jobs/<id>/llm/`). Vision stages pass images as
      base64 data URLs in `image_url` content parts; structured-output
      degradation chain `json_schema → json_object → fenced-JSON` per
      AGENT_PROMPT §3.
      *Accept:* unit test with a mocked OpenAI client verifies retry + logging +
      that the configured base URL and per-stage model are used + degradation
      chain triggers on simulated rejection.

- [ ] T1.2 Job orchestrator: p-queue (concurrency from env, default 2), job
      state machine `created → spec → assets → codegen → verify →
      done/failed/awaiting_human`, every transition an event row. Jobs
      resumable after process restart from last completed stage.
      *Accept:* unit test drives a fake pipeline through all states; kill/renew
      test resumes from the correct stage.

- [ ] T1.3 REST + SSE API: `POST /api/jobs` (image upload, target stack),
      `GET /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/events` (SSE),
      artifact download routes.
      *Accept:* integration test uploads an image, receives job id, streams at
      least one SSE event.

## Phase 2 — Stage A: Spec extraction

- [ ] T2.1 Spec JSON schema (layout tree, grid, typography, palette, asset
      manifest) + validator.
      *Accept:* schema validates 3 hand-written fixture specs; rejects 3 broken ones.

- [ ] T2.2 Stage A implementation: image → `MODEL_SPEC` → validated spec JSON;
      invalid model output triggers one repair round with the validation errors.
      *Accept:* fixture image produces a valid spec end-to-end against the live
      API (manual check) and against a mocked client (CI).

## Phase 3 — Stage B: Asset resolution

- [ ] T3.1 Iconify search resolver for icons named in the asset manifest.
      *Accept:* unit test resolves "shopping cart icon" to an Iconify SVG.

- [ ] T3.2 Vectorizer via `imagetracerjs` for flat graphics + crop-fallback
      (cut region from reference) for photos/complex assets, with an automatic
      quality gate deciding vector vs crop.
      *Accept:* fixture logo vectorizes; fixture photo falls back to crop.

- [ ] T3.3 HITL pause: ambiguous assets set job to `awaiting_human`, persist
      candidates; `POST /api/jobs/:id/assets/:assetId/choose` resumes the job
      and records the decision event.
      *Accept:* integration test pauses on an ambiguous fixture and resumes on choice.

## Phase 4 — Stage C: Codegen

- [ ] T4.1 Tailwind-first HTML generation from spec via `MODEL_CODEGEN`,
      assets inlined/linked from Stage B output; output written to
      `DATA_DIR/jobs/<id>/src/`.
      *Accept:* fixture spec yields HTML that Playwright renders without
      console errors.

- [ ] T4.2 Transpile step to target stack (Vue SFC / Nuxt pages / plain CSS)
      as a second `MODEL_CODEGEN` pass with stack-specific system prompts;
      multi-file output supported.
      *Accept:* same fixture produces a valid Vue SFC that `vite build` compiles.

## Phase 5 — Stage D: Verification loop

- [ ] T5.1 Renderer: Playwright screenshots the generated page at the
      reference image's dimensions; normalization (scale, background).
      *Accept:* deterministic screenshot for a static fixture (two runs, zero diff).

- [ ] T5.2 Differ: `pixelmatch` diff image + `ssim.js` score per round, region
      extraction of worst-mismatch rectangles; artifacts saved under
      `rounds/<n>/`.
      *Accept:* unit test on a known-different fixture pair returns SSIM in the
      expected range and $\ge 1$ mismatch region.

- [ ] T5.3 Patch loop: mismatch region crops (reference + render) →
      `MODEL_FEEDBACK` → region-scoped patch instructions → `MODEL_CODEGEN`
      applies; loop until SSIM $\ge$ `SSIM_TARGET` or `MAX_VERIFY_ROUNDS`;
      each round logged with score progression.
      *Accept:* mocked-LLM test runs 2 rounds and stops at threshold; live
      smoke test on a simple fixture improves SSIM between rounds.

## Phase 6 — GUI

- [ ] T6.1 GUI shell + job dashboard: upload form (image + target stack), job
      list with per-stage status badges, live updates via SSE, SSIM
      progression chart per job.
      *Accept:* Playwright GUI test uploads a fixture and sees stage badges advance.

- [ ] T6.2 Preview hosting: server serves each job's current generated code at
      `/api/jobs/:id/preview/` (static, updated on every round/edit), consumed
      by a sandboxed iframe (`sandbox="allow-scripts"`).
      *Accept:* iframe renders the generated page; response headers confirm
      sandbox-safe serving; preview updates after a simulated new round.

- [ ] T6.3 **Side-by-side comparison view**: reference image left, live
      preview iframe right; synchronized zoom + scroll; round selector to view
      any historical round; updates automatically on new rounds via SSE.
      *Accept:* Playwright GUI test — both panes visible, zoom stays in sync,
      switching rounds swaps the preview content.

- [ ] T6.4 Onion-skin mode: overlay preview on reference with an opacity
      slider ($0$–$100\%$), toggle between side-by-side and overlay.
      *Accept:* GUI test toggles overlay and asserts opacity style changes.

- [ ] T6.5 Region comments: rectangle selection (Cropper.js) on either pane +
      comment box; submits a region-scoped `MODEL_EDIT` patch request; comment
      + resulting patch persisted and shown in the job timeline.
      *Accept:* mocked-LLM GUI test draws a region, submits a comment, sees a
      new round appear with the comment in the timeline.

- [ ] T6.6 **Code review panel (Monaco)**: file tree of generated sources,
      syntax highlighting, read-only diff view between any two rounds, and an
      edit mode — saving a manual edit re-renders the preview iframe
      immediately and persists a `manual_edit` event with the diff.
      *Accept:* GUI test edits a color in Monaco, sees the iframe update, and
      finds the `manual_edit` event via the API.

- [ ] T6.7 HITL asset resolution screen: candidate gallery (Iconify results /
      traced vector / crop), pick-one flow wired to T3.3 endpoint.
      *Accept:* GUI test resolves a paused fixture job and it proceeds.

## Phase 7 — Production

- [ ] T7.1 `npm run build`: Vite build served statically by Fastify;
      production error pages; graceful shutdown (finish in-flight round,
      persist state).
      *Accept:* production-mode smoke test — GUI loads from Fastify alone on
      `PORT`, SIGTERM mid-round resumes correctly on restart.

- [ ] T7.2 Deployment assets: systemd unit + Nginx config as in README,
      verified doc walkthrough on a clean Ubuntu VM.
      *Accept:* README steps executed top-to-bottom produce a working instance
      behind Nginx with live SSE.
