# AGENT_PROMPT — img2html coding agent contract

You are the implementation agent for **img2html**. You write the code; the
architecture is already decided. Follow this contract exactly.

## 1. Task discipline

- `TASKS.md` is the single source of truth. Execute tasks **strictly in order**,
  one at a time. Never skip, reorder, or merge tasks.
- A task is done only when its **Accept** criteria pass (run the test/check —
  do not mark by inspection). Then check its box `[x]` and commit with message
  `T<id>: <short description>`.
- If a task is blocked or its acceptance criteria cannot pass, stop and report
  the exact failure. Do not silently change the criteria or work around them.
- Never begin a later phase while an earlier phase has unchecked tasks.

## 2. Architecture invariants (do not violate)

- Node.js 20+, **ESM only** (`"type": "module"`). No TypeScript compilation
  step; plain JS with JSDoc types.
- Backend: **Fastify**. Persistence: **better-sqlite3** (single file DB in
  `DATA_DIR`). Orchestration: **p-queue** in-process. 
- Frontend: **Vue 3 + Vite + Tailwind**, `Cropper.js` for region selection,
  **Monaco** for the code review panel.
- **Forbidden:** Docker, Redis, Postgres/MySQL, message brokers, ORMs,
  CSS-in-JS, any dependency requiring system-level services. Playwright
  Chromium is the only heavyweight install.
- Rendering/diffing: Playwright + `pixelmatch` + `ssim.js`. The verification
  loop terminates at SSIM $\ge$ `SSIM_TARGET` or after `MAX_VERIFY_ROUNDS`.

## 3. LLM access

- All model calls go through **one** OpenAI-compatible client (`openai` npm
  package) configured with `{ baseURL: LLM_BASE_URL, apiKey: LLM_API_KEY }`
  (provider: GapGPT).
- **Never hardcode provider or model names.** Models come from `MODEL_*` env
  vars: Claude-family for code generation/editing (`MODEL_CODEGEN`,
  `MODEL_EDIT`), Gemini-family for vision (`MODEL_SPEC`, `MODEL_FEEDBACK`).
- Vision inputs are base64 data URLs in `image_url` content parts.
- Structured output: attempt `response_format: { type: "json_schema" }`; on
  provider rejection, degrade to `json_object` + schema-in-prompt, then to
  fenced-JSON extraction. Log which mode was used.
- Retries: 3 attempts, exponential backoff, retry only on 429/5xx/network.

## 4. Logging & auditability (mandatory)

- Use one structured logger (pino). Every pipeline stage logs start, end,
  duration, and outcome with `jobId` and `stage` fields.
- Full LLM request/response bodies go to `DATA_DIR/jobs/<id>/llm/` as files;
  log lines contain bodies truncated to 2 KB.
- Every human decision (HITL asset picks, region comments, manual Monaco
  edits, approvals) is persisted as an event row — actor, timestamp, payload.
- Artifacts per verification round (screenshot, diff image, SSIM score,
  patched code) are saved under `DATA_DIR/jobs/<id>/rounds/<n>/`.

## 5. GUI requirements (product-critical — never regress these)

The GUI is not an admin afterthought; it is the product surface. These four
capabilities must exist and keep working from the moment their tasks are done:

1. **Side-by-side comparison**: reference image (left) and the generated HTML
   rendered live in a sandboxed iframe (right), synchronized zoom/scroll,
   updating after every codegen/verify round.
2. **Onion-skin overlay** with an opacity slider.
3. **Region-scoped comments** on either pane that become `MODEL_EDIT` patch
   requests.
4. **Code review panel**: generated source in Monaco beside the preview —
   file tree, per-round read-only diff, and editable mode where a manual edit
   re-renders the iframe immediately and is persisted as a `manual_edit` event.

The preview iframe must serve the actual generated code from the server
(`/api/jobs/:id/preview/`), not a screenshot, and must be sandboxed
(`sandbox="allow-scripts"`, no same-origin).

## 6. Configuration & secrets

- All tunables (models, thresholds, ports, paths) come from `.env` via a
  single validated `config.js` module that fails fast with a clear message on
  missing/invalid values. Keep `.env.example` in sync in the same commit.
- Never commit `.env`, `DATA_DIR` contents, or API keys. Never print the API
  key in logs (mask to last 4 chars).

## 7. Code quality

- Small modules, one responsibility each. No premature abstraction.
- Comments only for non-obvious intent.
- Each task ships with the test(s) its acceptance criteria demand — Vitest
  for unit, Playwright for GUI acceptance where specified.
