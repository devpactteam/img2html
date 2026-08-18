# img2html

Convert a design image (mockup, screenshot, or photo of a sketch) into
production-ready web code — Tailwind HTML, Vue 3, Nuxt, or plain CSS — using an
AI pipeline that iterates until the rendered result visually matches the
reference image.

---

## How it works — the 4-stage pipeline

 image ──► A. Spec Extraction ──► B. Asset Resolution ──► C. Codegen ──► D. Verification Loop ──► final code
                (vision LLM)        (icons/vectors/crops)     (code LLM)      (render + diff + patch)

| Stage | What happens | Model |
|---|---|---|
| **A — Spec** | The vision model analyzes the image and emits a structured JSON layout spec (sections, grids, typography, colors, assets). | `MODEL_SPEC` |
| **B — Assets** | Icons resolved via Iconify search; simple graphics vectorized with `imagetracerjs`; complex assets cropped from the reference image as a fallback. Ambiguous cases go to a human-in-the-loop (HITL) resolution screen in the GUI. | — |
| **C — Codegen** | The code model generates Tailwind-first HTML from the spec, then transpiles to the target stack (Vue / Nuxt / CSS). | `MODEL_CODEGEN` |
| **D — Verify** | Playwright renders the code; `pixelmatch` + `ssim.js` diff it against the reference. Mismatched regions are cropped and sent back to the model with region-scoped instructions until SSIM $\ge$ `SSIM_TARGET` or `MAX_VERIFY_ROUNDS` is reached. | `MODEL_FEEDBACK` |

## GUI

The web GUI (Vue 3 + Vite + Tailwind) is the primary way to run and review jobs:

- **Side-by-side comparison view** — the reference image on the left, the
  generated page rendered live in a sandboxed iframe on the right, with
  synchronized scroll and zoom. This view is available from the first codegen
  round onward and updates after every verification round.
- **Onion-skin mode** — an opacity slider overlays the live preview on top of
  the reference image for pixel-level alignment checks.
- **Region comments** — draw a rectangle on either pane and attach an
  instruction ("this button should be blue", "wrong font here"). Comments are
  sent as region-scoped patch requests to `MODEL_EDIT`.
- **Code review panel** — the full generated source is shown in a Monaco
  editor next to the preview: file tree for multi-file outputs (Vue/Nuxt),
  syntax highlighting, read-only diff view between verification rounds, and
  manual edits that re-render the preview instantly.
- **HITL asset resolution** — when Stage B is unsure about an asset, the job
  pauses and the GUI shows candidates (Iconify matches, traced vector, crop)
  for the user to pick.
- **Job dashboard** — job list, per-stage status, SSIM progression chart, and
  full event log per job.

## Requirements

- Ubuntu 22.04+ (or any modern Linux), 2 GB RAM minimum
- Node.js 20+
- An OpenAI-compatible LLM API key (GapGPT — the only paid dependency)
- Chromium for Playwright (installed by one command, see below)

No Docker, no Redis, no system databases — persistence is `better-sqlite3`,
queueing is in-process `p-queue`.

## Quick start (development)

bash
git clone <repo> img2html && cd img2html
npm install
npx playwright install --with-deps chromium
cp .env.example .env   # then edit: at minimum set LLM_API_KEY
npm run doctor         # checks node version, chromium, data dir, LLM key valid (1-token ping)
npm run dev            # Fastify API + Vite dev server

Open `http://localhost:5173`, upload an image, pick a target stack, run the job.

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `LLM_API_KEY` | **yes** | — | API key for your OpenAI-compatible provider (GapGPT) |
| `LLM_BASE_URL` | no | `https://api.gapgpt.app/v1` | OpenAI-compatible base URL |
| `MODEL_SPEC` | no | `gemini-2.5-pro` | Stage A vision model (quality ceiling) |
| `MODEL_CODEGEN` | no | `claude-sonnet-4` | Stage C code model |
| `MODEL_FEEDBACK` | no | `gemini-2.5-pro` | Stage D diff-crop vision model |
| `MODEL_EDIT` | no | `claude-sonnet-4` | Interactive edit / region-comment requests |
| `SSIM_TARGET` | no | `0.92` | Verification success threshold ($0$–$1$) |
| `MAX_VERIFY_ROUNDS` | no | `5` | Max automatic patch rounds in Stage D |
| `DATA_DIR` | no | `./data` | SQLite DB, job artifacts, LLM logs |
| `PORT` | no | `8787` | Fastify port |
| `PUBLIC_BASE_URL` | no | `http://localhost:8787` | Used in links and the preview iframe origin |
| `NODE_ENV` | no | `development` | `production` on servers |

## Project layout


img2html/
├── server/            # Fastify API, pipeline stages, LLM client, job store
│   ├── pipeline/      # stageA-spec.js, stageB-assets.js, stageC-codegen.js, stageD-verify.js
│   ├── llm/           # OpenAI-compatible client wrapper
│   ├── db/            # better-sqlite3 schema + accessors
│   └── routes/        # REST + SSE endpoints
├── web/               # Vue 3 + Vite + Tailwind GUI
│   └── src/views/     # Dashboard, CompareView (side-by-side), CodeReview, HitlAssets
├── data/              # runtime artifacts (gitignored)
├── TASKS.md           # phased roadmap — the agent's single source of truth
├── AGENT_PROMPT.md    # behavior contract for the coding agent
└── README.md

## Deployment (production, Ubuntu + systemd + Nginx)

bash
# as a dedicated user, e.g. img2html
cd /opt/img2html
npm ci --omit=dev
npx playwright install --with-deps chromium
npm run build          # builds the Vue GUI into server-served static files
nano .env              # set LLM_API_KEY, NODE_ENV=production, PUBLIC_BASE_URL

`/etc/systemd/system/img2html.service`:

ini
[Unit]
Description=img2html
After=network.target

[Service]
User=img2html
WorkingDirectory=/opt/img2html
EnvironmentFile=/opt/img2html/.env
ExecStart=/usr/bin/node server/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target

Nginx reverse proxy (SSE needs buffering off):

nginx
server {
    server_name img2html.example.com;
    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_buffering off;          # required for live job events (SSE)
        proxy_read_timeout 3600s;
    }
}

bash
sudo systemctl enable --now img2html
npm run doctor   # verify everything on the server too

## Operational notes

- Every LLM request/response is persisted under `DATA_DIR/jobs/<id>/llm/`.
- Every stage transition, verification round, human decision, and manual code
  edit is an event row in SQLite — jobs are fully auditable and resumable.
- Model IDs live only in `.env`; if GapGPT renames a model, no code changes.
