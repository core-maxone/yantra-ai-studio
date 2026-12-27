# YANTRA · AI Studio

A local-first, multi-provider AI studio delivered as a single small Node.js server and a browser UI. Use it four ways from one codebase:

- **YANTRA Hosted** - sign up, get a credit balance, and run an admin-managed catalog of hosted models without pasting a single provider key.
- **Third-Party API** - bring your own OpenAI, Anthropic, Google AI Studio, OpenRouter or custom OpenAI-compatible key. Keys stay in the browser.
- **Local Hosting** - run everything on your own box: Ollama, vLLM and ComfyUI engines, a model hub, API keys, sleep/wake and metrics, all managed from the Self-Host console.
- **Cloud Self-Hosting** - point the same UI at a remote YANTRA server you run, using its URL + API key.

It is still **zero npm dependencies** - the server uses only the Node.js standard library (`node:http`, `node:fs`, `node:crypto`, ...), works offline as a PWA, and stores nothing you did not ask it to.

---

## Highlights

| Area | What you get |
| --- | --- |
| Setup modes | Hosted (`/yh/...`), third-party (`/tpa/...`), local (`/lh/...`), cloud (`/csh/...`). One app shell, four workflows |
| Chat | Streaming responses, markdown, syntax-highlighted code with copy, regenerate / edit / delete last message, attachments (images, PDFs via Anthropic/Google), per-message token + cost estimates |
| Providers | OpenAI, Anthropic, Google AI Studio, OpenRouter and any custom OpenAI-compatible endpoint; per-modality provider selection (chat, image, video) |
| Studios | Dedicated **Image** and **Video** studios with model capability detection, aspect-ratio presets and reference images |
| Accounts | Email + password accounts (scrypt), server-side sessions in HttpOnly cookies, signup, login, forgot/reset password, change password, session list/revoke, delete account, roles (`admin`, `user`, `viewer`) |
| Credits | Per-account credit balance, transaction history, credit packs, welcome credits on signup, server-side charging for hosted chat/image/video models |
| Admin console | User management (create, role, status, reset password, adjust credits, delete), hosted provider management with key masking, hosted model catalog + pricing |
| Hosted catalog | Admins register providers (OpenAI / Anthropic / Google-compatible) and publish models with per-1k-token / per-image / per-second credit pricing |
| Self-Host console | Engine status for Ollama, vLLM and ComfyUI; hardware report (GPU via `nvidia-smi`, RAM, disk, models folder); model hub (download files, Ollama pull, load/unload/delete); API keys; settings; sleep/wake + auto-sleep; generation metrics |
| MCP | MCP client for stdio and Streamable HTTP servers (tools, resources, prompts, approvals, auto-start/restart, per-server allow/deny), and a YANTRA MCP server (`node server.js --mcp`) exposing self-host tools |
| Projects | Register local folders, browse trees, preview and write files from chat |
| Local RAG | Built-in TF-IDF index with import-aware related-file expansion - no embeddings service, no external database |
| Memory | Saved memories injected into conversations (switch off per device) |
| Council | Ask several models the same question, then let a judge model synthesize the answers |
| Batch | Run one prompt template over many project files at once |
| Agent | Give a task and let the agent inspect files, edit them, run commands in the project, and report a summary — with per-step review and saved run history |
| Canvas | Markdown/code artifact editor with live preview, version history and line diffs |
| Prompts | Reusable prompt library with `{{selection}}` placeholders |
| Power tools | Command palette (`Ctrl/⌘ K`), slash commands, themes, voice dictation, text-to-speech, conversation compression, JSON mode, provider web search, safe calculator tool |
| Usage | Local usage meter, per-model breakdown and a configurable monthly estimate cap |
| Export | Export a session as Markdown/JSON, or all data at once; import it back |

---

## Quick start

Requirements: **Node.js 20 or newer** (global `fetch`, `AbortSignal.timeout`) and a modern browser.

```bash
git clone https://github.com/core-maxone/yantra-ai-studio.git
cd yantra-ai-studio
npm start            # or: node server.js
```

Open <http://127.0.0.1:4173>. There is nothing to install and no build step.

### Desktop / installed app

YANTRA is a PWA: in Chrome, Edge, Firefox or any Chromium browser, open the URL above and choose **Install app** from the browser menu to get a standalone window with its own icon on Windows, Linux and Android (macOS Safari does not support PWA installs).

#### Native desktop app (Electron)

The same app can be packaged as a native desktop application for Windows, macOS and Linux. The Electron shell starts the bundled Node server on a free local port, opens a native window, and stores user data (accounts, credits, sessions, downloaded models) in the OS app-data folder (`%APPDATA%\YANTRA AI Studio\data` on Windows, `~/Library/Application Support/YANTRA AI Studio/data` on macOS, `~/.config/YANTRA AI Studio/data` on Linux).

Run it from source (after `npm install`):

```bash
npm run electron
```

Build installers for the current OS:

```bash
npm run dist:win      # Windows: NSIS installer + portable .exe
npm run dist:mac      # macOS: .dmg + .zip (x64 and arm64; must run on macOS)
npm run dist:linux    # Linux: AppImage + .deb (must run on Linux)
npm run dist          # whichever targets match the current OS
```

Artifacts land in `dist/`:

| OS | Files |
| --- | --- |
| Windows | `YANTRA-AI-Studio-1.0.0-x64.exe` (installer) and `YANTRA-AI-Studio-1.0.0-portable.exe` |
| macOS | `YANTRA-AI-Studio-1.0.0-x64.dmg`, `YANTRA-AI-Studio-1.0.0-arm64.dmg`, `.zip` equivalents |
| Linux | `YANTRA-AI-Studio-1.0.0-x86_64.AppImage` and `YANTRA-AI-Studio-1.0.0-amd64.deb` |

Builds are unsigned by default. To sign, configure the electron-builder env vars (`CSC_LINK` / `CSC_KEY_PASSWORD` for Windows/macOS, `APPLE_ID` etc. for notarization) or import a certificate.

**CI builds for all three OSes:** `.github/workflows/build-desktop.yml` runs the build matrix on `windows-latest`, `macos-latest` and `ubuntu-latest` (trigger on a `v*` tag or manually) and uploads the artifacts.

For a one-command desktop experience without Electron:

```bash
npm run desktop      # or: node desktop.js
```

This starts the server with data stored in `~/.yantra` and opens the app in your default browser. Press `Ctrl+C` in the terminal to stop it.

Sign up from the UI — the first account becomes `admin` when no legacy admin password is configured — or seed an admin with environment variables (see [Configuration](#configuration)).

### Run the tests

```bash
npm test             # node --test tests.js
```

### Run the MCP server (stdio)

YANTRA can expose its Self-Host tools as an MCP server, for use from any MCP client:

```bash
node server.js --mcp
```

The stdio server speaks JSON-RPC `initialize`, `tools/list` and `tools/call` and exposes:

| Tool | Purpose |
| --- | --- |
| `yantra_health` | Server health, sleep state, connected MCP servers |
| `yantra_engines` | Probe Ollama / vLLM / ComfyUI and list their models |
| `yantra_hardware` | GPU (via `nvidia-smi`), RAM, disk and models-folder usage |
| `yantra_list_models` | Local model files and known Ollama models |
| `yantra_load_model` | Register a local model file or load an Ollama model |
| `yantra_unload_model` | Unload a model loaded through YANTRA |

---

## Setup modes

The four modes are prefixes in the SPA router and each enables a different feature set:

| Mode | Prefix | Name | Enabled pages |
| --- | --- | --- | --- |
| Hosted | `/yh/` | YANTRA Hosted | home, setup, chat, image, video, agent, prompts, projects, memory, council, batch, canvas, account, admin, login, signup |
| Third-party | `/tpa/` | Third Party API | home, setup, chat, image, video, models, usage, agent, prompts, projects, memory, council, batch, canvas, account, login, signup |
| Local | `/lh/` | Local Hosting | all of the above plus Self-Host console and MCP servers |
| Cloud | `/csh/` | Cloud Self-Hosting | Local pages plus the Cloud server configuration page |

- **Hosted**: users sign up, receive credits, and choose from the admin-published model catalog. No provider key is needed in the browser.
- **Third-party**: your provider keys live in `localStorage` (`yantra_key_*`) and are forwarded per request.
- **Local**: the Self-Host console manages local engines (Ollama, vLLM, ComfyUI), the model hub and API keys.
- **Cloud**: the UI talks to a remote YANTRA server. Configure the base URL and API key on the Cloud page; the client transparently prefixes `/api/` calls with the remote base URL and sends `Authorization: Bearer <key>`.

Routes are `/yh/chat/`, `/tpa/chat/`, `/lh/selfhost/`, `/csh/cloud/`, `/admin/`, `/account/`, etc. Static SPA routes and setup prefixes all serve `index.html`.

---

## Accounts, credits and admin

- Passwords are hashed with `scrypt` (16-byte random salt, 64-byte key) and compared in constant time.
- Sessions are opaque 32-byte tokens; only their SHA-256 is stored (`.yantra-sessions.json`). Cookies are `HttpOnly; SameSite=Lax; Path=/` and `Secure` behind TLS (`x-forwarded-proto: https`). TTL: 30 days.
- `POST /api/auth/signup` creates an account. The first account becomes `admin` unless a legacy admin password or seeded admin exists. A **50-credit** welcome credit is granted once.
- Roles: `admin` (full access), `user` (generation + own keys), `viewer` (read-only; cannot manage API keys).
- `POST /api/auth/forgot-password` issues a 1-hour reset token. There is no mail service: the token is returned as `devResetToken` only when `YANTRA_DEV_RESET_TOKEN=1` (dev/test). Otherwise reset-password requires the token out-of-band.
- Rate limiting: signup 10/h, login 20/15m, forgot 10/h, reset 10/h, legacy admin setup 5/h.
- Admin endpoints: `/api/admin/users*`, `/api/admin/hosted*`.
- Credits live in `.yantra-credits.json`, keyed by user, API key, or `local`. Hosted generation charges the account server-side: chat is per-1k input/output tokens, image per image, video per second, then returns a `billing` object in the SSE `done` event.
  - `/api/credits/purchase` adds a pack to the balance **without a payment processor** - it is a simulated top-up.
  - `/api/credits/usage` deducts a client-reported amount; the server also charges hosted models authoritatively.

---

## Self-Host console (local and cloud modes)

The Self-Host console talks to three local engines via environment-configured URLs:

| Engine | Default URL | Env override |
| --- | --- | --- |
| Ollama | `http://localhost:11434` | `YANTRA_OLLAMA_URL` |
| vLLM | `http://localhost:8000` | `YANTRA_VLLM_URL` |
| ComfyUI | `http://localhost:8188` | `YANTRA_COMFYUI_URL` |

Endpoints (all under `/api/selfhost/`):

- `GET status` - engine probe, sleep state, idle countdown, public settings
- `GET hardware`, `GET metrics` - GPU/RAM/disk report and generation metrics
- `GET models`, `POST models/pull|load|unload|delete`, `POST download` - model hub jobs (downloads are size-capped by `YANTRA_MAX_DOWNLOAD_MB`, default 50)
- `GET|POST settings` - `requireAuth`, `autoSleep`, `idleMinutes` (1-1440), `autoUnloadMinutes` (0-1440)
- `POST sleep`, `POST wake` - manual sleep/wake; generation returns `503` while asleep
- `POST engines/restart` - one-click restart when `YANTRA_RESTART_OLLAMA_CMD` / `_VLLM_CMD` / `_COMFYUI_CMD` is set
- `GET|POST keys`, `POST keys/revoke` - local API keys (`yant_...`) with roles; only the SHA-256 is stored
- `GET auth/status`, `POST auth/setup|login|logout` - legacy single-admin password

Guardrails: when accounts or an admin password exist, self-host admin actions require an admin session or an admin API key; with `requireAuth` set, reads require any authenticated session. When nothing is configured the server stays open on localhost.

---

## MCP integration

Configure servers on the **MCP servers** page:

- Transports: `stdio` (command, args, env, cwd) and Streamable `http` (URL, headers).
- Each server has approval policy `auto` / `ask` / `block`, optional `autoStart` and `autoRestart`, and per-tool allow/deny lists.
- Secrets in `env` and `headers` are masked in API responses; blank edits keep existing values.
- Endpoints: `GET|POST /api/mcp/servers`, `POST /api/mcp/servers/remove`, `POST /api/mcp/connect|disconnect|call`, `POST /api/mcp/resources/read`, `POST /api/mcp/prompts/get`, `GET /api/mcp/approvals`, `POST /api/mcp/approvals/decide`.
- When MCP tools are attached to a chat, the server runs the tool loop and requests approval for `ask` tools before executing.

---

## Configuration

All variables are optional. Defaults are safe for local use.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address (set `0.0.0.0` in a container or behind a reverse proxy) |
| `PORT` | `4173` | HTTP port |
| `YANTRA_DATA_DIR` | app folder | Directory for all `.yantra-*.json` state files and the `models/` folder |
| `YANTRA_ALLOWED_ORIGINS` | unset | Comma-separated exact origins allowed to call `/api/*` cross-origin |
| `YANTRA_ALLOWED_HOSTS` | unset | Comma-separated extra hostnames allowed in the `Host` header (DNS-rebinding protection) |
| `ALLOW_PRIVATE_ENDPOINTS` | unset | `1` allows custom provider/engine URLs that resolve to private/loopback addresses |
| `YANTRA_MAX_DOWNLOAD_MB` | `50` | Max size of a model file download |
| `YANTRA_MODELS_DIR` | `<data>/models` | Where downloaded model files are stored |
| `YANTRA_AGENT_SHELL` | unset (enabled) | Set `0` to disable agent shell commands in `POST /api/projects` with `{ action: "run" }` |
| `YANTRA_AGENT_ALLOW_REMOTE` | unset | Set `1` to allow agent commands from callers other than this computer |
| `YANTRA_ADMIN_EMAIL`, `YANTRA_ADMIN_PASSWORD`, `YANTRA_ADMIN_NAME` | unset | Seed an initial admin account on boot |
| `YANTRA_DEV_RESET_TOKEN` | unset | `1` returns `devResetToken` from forgot-password (development only) |
| `YANTRA_PROJECTS_FILE` | `<data>/.yantra-projects.json` | Registered project roots |
| `YANTRA_USERS_FILE`, `YANTRA_AUTH_FILE`, `YANTRA_SESSIONS_FILE` | `<data>/.yantra-users.json`, `.yantra-auth.json`, `.yantra-sessions.json` | Account, legacy admin and session stores |
| `YANTRA_CREDITS_FILE`, `YANTRA_HOSTED_FILE` | `<data>/.yantra-credits.json`, `.yantra-hosted.json` | Credits and hosted catalog |
| `YANTRA_KEYS_FILE`, `YANTRA_SELFHOST_SETTINGS_FILE`, `YANTRA_MODEL_REGISTRY_FILE`, `YANTRA_MCP_FILE` | `<data>/.yantra-keys.json`, `.yantra-selfhost-settings.json`, `.yantra-models.json`, `.yantra-mcp-servers.json` | API keys, self-host settings, model registry, MCP servers |
| `YANTRA_OLLAMA_URL`, `YANTRA_VLLM_URL`, `YANTRA_COMFYUI_URL` | localhost defaults above | Engine URLs |
| `YANTRA_RESTART_OLLAMA_CMD`, `YANTRA_RESTART_VLLM_CMD`, `YANTRA_RESTART_COMFYUI_CMD` | unset | Shell command for one-click engine restart (admin only) |

State files are written atomically with mode `0600` (best effort on Windows). `YANTRA_DATA_DIR` is the recommended way to keep state outside the repo and mounts cleanly in Docker.

### Deploying as a shared / cloud server

1. Pick a strong admin seed: `YANTRA_ADMIN_EMAIL`, `YANTRA_ADMIN_PASSWORD` (the account is created at boot if missing).
2. Bind behind TLS: `HOST=0.0.0.0`, terminate TLS at a reverse proxy, forward `X-Forwarded-Proto: https` so cookies get `Secure`.
3. List your public origin in `YANTRA_ALLOWED_ORIGINS` and your hostname(s) in `YANTRA_ALLOWED_HOSTS`.
4. Set `YANTRA_DATA_DIR` to a persistent volume.
5. Log in as admin and configure hosted providers and models under `/admin/`.

---

## Architecture

```
┌───────────────────────── Browser ─────────────────────────┐
│  index.html + styles.css + advanced.css + manifest         │
│  app.js        - session state, provider credentials,      │
│                  composer, model menu, usage accounting    │
│  advanced.js   - setup modes + routing, hosted catalog,    │
│                  self-host console, admin, MCP, markdown,  │
│                  projects, RAG context, palette, themes    │
│  localStorage  - keys, sessions, prompts, memories,        │
│                  artifacts, settings (yantra_* keys)       │
│  sw.js         - offline app-shell cache                   │
└───────────────────────────┬───────────────────────────────┘
                            │ fetch (JSON / SSE)
┌───────────────────────────┴───────────────────────────────┐
│  server.js (Node 20+, no dependencies, 127.0.0.1:4173)     │
│  - static server + SPA fallback + CSP + security headers   │
│  - provider adapters: OpenAI-compatible, Anthropic, Google │
│  - /api/chat, /api/chat/stream, /api/image, /api/video     │
│  - /api/auth/*, /api/admin/*, /api/credits/*, /api/hosted/*│
│  - /api/selfhost/*, /api/mcp/*, /api/projects*, /api/fs/*  │
│  - SSRF guard, path confinement, origin/host checks        │
│  --mcp  → stdio MCP server exposing self-host tools        │
└───────────────────────────────────────────────────────────┘
                            │
                 Provider APIs, local engines
                 (Ollama, vLLM, ComfyUI), MCP servers
```

All state is JSON files in the data directory (or custom paths). The server validates `Origin` and `Host` on every request; requests from disallowed origins to `/api/*` or `POST` get `403`, while `OPTIONS /api/*` returns `204` with CORS headers.

---

## Supported providers and models (third-party mode)

Configured in [`server.js`](server.js); add or remove models per provider on the **Models** page:

| Provider | Adapter | Built-in models |
| --- | --- | --- |
| OpenAI | OpenAI-compatible | `gpt-4.1`, `gpt-4.1-mini`, `gpt-4o-mini`, `o3-mini`, `gpt-image-1` |
| Anthropic | Anthropic Messages API | `claude-sonnet-4-5-20250929`, `claude-haiku-4-5-20251001`, `claude-opus-4-5-20251101` |
| Google AI Studio | Gemini API | `gemini-2.5-flash`, `gemini-2.5-pro`, `imagen-4.0-generate-001`, `veo-3.0-generate-001` |
| OpenRouter | OpenAI-compatible | `openai/gpt-4.1-mini`, `anthropic/claude-sonnet-4.5`, `google/gemini-2.5-flash` |
| Custom OpenAI-compatible | OpenAI / Anthropic / Google format | Any model id |

Per-modality provider choices are remembered in `localStorage` (`yantra_chatProvider`, `yantra_imageProvider`, `yantra_videoProvider`).

## HTTP API

All routes are served by `server.js`. Errors are returned as `{ "error": "..." }` with a meaningful status code.

### Generation (third-party mode)

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | `{ ok, providers, selfhost: { asleep, engines } }` |
| `POST` | `/api/test` | Validate a provider key/model before saving it |
| `POST` | `/api/chat` | One-shot completion: `{ provider, apiKey, model, messages, system?, temperature?, maxTokens?, webSearch?, enableTools?, jsonMode? }` |
| `POST` | `/api/chat/stream` | Same body, streamed as SSE (`delta`, `done`, `error`, `status`) |
| `POST` | `/api/image` | Image generation: `{ provider, apiKey, model, prompt, size?, aspectRatio?, reference? }` |
| `POST` | `/api/video` | Video generation (Google/Veo): `{ provider, apiKey, model, prompt, aspectRatio?, reference? }` |
| `POST` | `/api/credits/usage` | Report local usage against a credit account |

Hosted models are selected by `hostedModelId` instead of `provider`/`apiKey`. In hosted mode a welcome trial balance is created on demand; responses include `billing`.

### Accounts and auth

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/auth/me` | Current auth state and public user |
| `GET` | `/api/auth/sessions` | List (masked) active sessions for the current account |
| `POST` | `/api/auth/signup` | `{ name, email, password }` → account + session + welcome credits |
| `POST` | `/api/auth/login` | `{ email, password }` |
| `POST` | `/api/auth/logout` | Clear session |
| `POST` | `/api/auth/forgot-password` | `{ email }`; returns `devResetToken` only if `YANTRA_DEV_RESET_TOKEN=1` |
| `POST` | `/api/auth/reset-password` | `{ token, newPassword }` |
| `POST` | `/api/auth/update-profile` | `{ name }` |
| `POST` | `/api/auth/change-password` | `{ currentPassword, newPassword }` (revokes other sessions) |
| `POST` | `/api/auth/delete-account` | `{ password }` |
| `POST` | `/api/auth/sessions/revoke` | `{ id }` session prefix |

### Credits and hosted catalog

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/credits/account` | Balance, packages, recent transactions |
| `POST` | `/api/credits/purchase` | `{ packageId, paymentLast4? }` simulated top-up |
| `GET` | `/api/hosted/catalog` | Enabled providers and models with pricing |

### Admin

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/admin/users` | Users + stats |
| `POST` | `/api/admin/users` | Create user `{ name, email, password, role? }` |
| `POST` | `/api/admin/users/update` | `{ id, role?, status? }` |
| `POST` | `/api/admin/users/reset-password` | `{ id }` → temporary password |
| `POST` | `/api/admin/users/credits` | `{ id, amountCredits, reason? }` |
| `POST` | `/api/admin/users/delete` | `{ id }` |
| `GET` | `/api/admin/hosted` | Providers (keys masked) and models |
| `POST` | `/api/admin/hosted/providers` | Add provider `{ name, type, baseUrl?, apiKey?, enabled? }` |
| `POST` | `/api/admin/hosted/providers/update` | Update / toggle / rotate key |
| `POST` | `/api/admin/hosted/providers/delete` | Remove provider and its models |
| `POST` | `/api/admin/hosted/models` | Add model `{ name, modelId, providerId, kind, description?, pricing, enabled? }` |
| `POST` | `/api/admin/hosted/models/update` | Update pricing / toggle |
| `POST` | `/api/admin/hosted/models/delete` | Remove model |

### Self-host

See [Self-Host console](#self-host-console-local-and-cloud-modes) for the full route list.

### MCP

See [MCP integration](#mcp-integration).

### Projects and filesystem

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/projects` | List registered project roots |
| `POST` | `/api/projects` | `{ path }` register; `{ action: "remove", path }` unregister; `{ action: "index", root }`; `{ action: "query", root, query, limit }`; `{ action: "write", root, path, content, create? }` write or create a file inside a registered project; `{ action: "run", root, command, timeoutMs? }` run a shell command inside a registered project root |
| `GET` | `/api/projects/tree?root=&dir=` | Browse a registered project |
| `GET` | `/api/projects/file?root=&path=` | Read a text file (≤ 512 KB) |
| `GET` | `/api/fs/roots` | Filesystem roots for the picker (**localhost only**) |
| `GET` | `/api/fs/list?path=` | List subfolders (**localhost only**) |

### Request limits

- JSON request bodies: 18 MB
- Provider calls: 180 s timeout
- Project files read/written by the API: 512 KB
- Generated video download: 50 MB (or `YANTRA_MAX_DOWNLOAD_MB`)
- Model hub downloads: `YANTRA_MAX_DOWNLOAD_MB` (default 50 MB)
- 1-60 chat messages per request, 12,000 characters per text part
- Images ≤ 12 MB (base64), PDFs ≤ 16 MB (base64, Anthropic/Google only)
- `maxTokens` 128-8192, `temperature` 0-1, system instructions ≤ 8,000 characters

---

## Local project indexing (RAG)

Register a folder under **Projects**, then attach it to a chat. The server:

1. Walks the tree (skipping `node_modules`, `.git`, `dist`, `build`, `.next`, `target`, `__pycache__`, virtualenvs, caches - max 2,000 files / 20 MB / 20,000 chunks).
2. Splits each text file into ~1,100-character chunks with 180-character overlap.
3. Builds a TF-IDF index (BM25-style scoring with log term frequency and inverse document frequency).
4. Ranks chunks for a query, picks up to 8 matching files, then follows `require` / `import` / `#include` references to add up to 3 related files.
5. Returns trimmed excerpts within a ~9,000-character budget for prompt injection.

The index is cached in memory for 5 minutes per project root. Binary files and files over 512 KB are skipped.

---

## Security model

- **Origin / Host checks:** cross-origin `POST` and `/api/*` requests require an allow-listed `Origin` or same host; DNS-rebinding protection rejects unknown `Host` headers unless listed in `YANTRA_ALLOWED_HOSTS`.
- **Auth:** scrypt password hashes, hashed session keys, `HttpOnly` + `SameSite=Lax` cookies (plus `Secure` behind TLS), per-IP rate limits, session revocation on password change/reset.
- **API keys:** stored only as SHA-256; plaintext shown once on creation; secrets in MCP configs are masked in responses.
- **SSRF protection:** custom API base URLs and model-download URLs are resolved and rejected if they point at loopback, private, link-local, reserved or metadata ranges, unless `ALLOW_PRIVATE_ENDPOINTS=1` for provider endpoints.
- **Path confinement:** project reads and writes resolve symlinks with `realpath` and are rejected if they escape a registered root; unregistered roots are rejected entirely. Model file names are rejected if they contain path separators.
- **Agent command confinement:** `POST /api/projects` with `{ action: "run" }` executes a shell command inside a registered project root only. Command length is capped, output is truncated, and by default callers must originate from this computer (`127.0.0.1`); set `YANTRA_AGENT_ALLOW_REMOTE=1` to allow remote callers, or `YANTRA_AGENT_SHELL=0` to disable agent commands entirely.
- **Local-only endpoints:** filesystem browsing (`/api/fs/*`) is only available to direct loopback requests with no proxy-forwarding headers.
- **Headers:** strict CSP on HTML, `x-content-type-options: nosniff`, `frame-ancestors 'none'`.
- **Third-party mode privacy:** provider keys stay in browser `localStorage` and are forwarded per request; in hosted mode keys live in `.yantra-hosted.json` (0600) on the server.
- Provider keys are redacted from upstream error messages before being returned to the browser.

## Data & privacy

| Stored where | What |
| --- | --- |
| Browser `localStorage` (`yantra_*` keys) | third-party provider keys, sessions, settings, prompt library, memories, canvas artifacts, usage estimates, setup mode, per-modality provider choice |
| Data directory (`.yantra-*.json`) | accounts, sessions, credits, hosted catalog, API keys, MCP configs, model registry, self-host settings, registered project paths |
| `models/` (or `YANTRA_MODELS_DIR`) | downloaded model files |
| Provider | your prompts and attachments, billed to your provider account (or to credits in hosted mode) |

Usage and cost figures in the app are local estimates; your provider's usage report (or the server credit ledger) is authoritative.

---

## Tests

`tests.js` uses the built-in `node:test` runner and covers 12 suites:

- Arithmetic grammar used by the calculator tool (finite results only, rejects code and division by zero)
- HTTP server: UI, manifest, service worker and icon are served; unconfigured AI requests are rejected; private custom endpoints are blocked
- Streaming endpoint validation before the SSE stream opens
- Projects API registration, tree browsing, file reads/writes and path-escape rejection
- RAG retrieval accuracy and related-file expansion
- Filesystem explorer behavior for local requests
- PDF rejection for OpenAI-compatible providers before any network access
- `ALLOW_PRIVATE_ENDPOINTS` escape hatch
- Custom model ID validation
- Self-host console APIs: engines, hardware, model hub, auth, keys, guardrails
- MCP client: stdio/HTTP connect, chat tool loop with approvals, and `--mcp` server mode
- User accounts: signup/login, per-user credits, admin management, password reset

---

## Project structure

```
yantra-ai-studio/
├── server.js              # HTTP server, adapters, auth, credits, self-host, MCP, RAG, guards
├── index.html             # App shell
├── app.js                 # Sessions, credentials, composer, model menu, usage
├── advanced.js            # Modes/routing, hosted, self-host, admin, MCP, markdown, projects
├── migrate.js             # One-time localStorage key migration
├── styles.css             # Base design system
├── advanced.css           # Extra components and pages
├── sw.js                  # Service worker (offline app shell)
├── manifest.webmanifest   # PWA manifest
├── icon.svg               # App icon
├── icons/                 # PWA PNG icons (192, 512, maskable)
├── electron.js            # Electron desktop shell (starts server, opens window)
├── desktop.js             # Lightweight launcher (starts server, opens browser)
├── build/                 # Desktop app icons (icon.png, icon.ico)
├── .github/workflows/     # CI matrix that builds Windows/macOS/Linux apps
├── tests.js               # node:test suite
└── package.json           # scripts: start, dev, desktop, electron, dist*, test
```

Runtime files created next to the app unless `YANTRA_DATA_DIR` is set: `.yantra-auth.json`, `.yantra-users.json`, `.yantra-sessions.json`, `.yantra-credits.json`, `.yantra-hosted.json`, `.yantra-keys.json`, `.yantra-mcp-servers.json`, `.yantra-models.json`, `.yantra-selfhost-settings.json`, `.yantra-projects.json`, and `models/`. They are git-ignored.

## Limitations

- **Credit purchases are simulated.** `/api/credits/purchase` adds a pack to the balance; no payment processor is wired in.
- **Password reset has no email delivery.** The reset token is only surfaced to the client when `YANTRA_DEV_RESET_TOKEN=1`; otherwise an admin must reset passwords from the Admin console.
- **Self-host sleep state is in memory.** `POST /api/selfhost/sleep` pauses generation until wake or restart; it does not stop the OS process.
- **The RAG index is keyword-based (TF-IDF)**, not embeddings-based - strong for code identifiers and exact terms, weaker for pure semantic similarity.
- **Video generation** is only available through Google-compatible models and can take minutes; the server polls for up to ~3 minutes.
- **Sessions and third-party keys live in one browser profile**; clearing site data removes them.
- **Model downloads and engine restarts** require the engine/commands to be reachable on the server host and are sized/limited by the env vars above.
- **Agent commands** run shell commands inside registered project roots on the server host. Output is capped at 64 KB per call and each command times out after up to 3 minutes; set `YANTRA_AGENT_SHELL=0` to disable them entirely.

## License

No license has been declared for this repository yet. All rights reserved by the author unless a license is added.
