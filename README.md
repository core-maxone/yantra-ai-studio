# YANTRA · AI Studio

A local-first, multi-provider AI studio that runs as a single small Node.js server and a browser UI. Chat with OpenAI, Anthropic, Google AI Studio or OpenRouter models, generate images and videos, attach documents and images, index your local code projects for retrieval-augmented answers, and keep every session, setting and prompt in your browser's storage.

- **Zero npm dependencies** - the server uses only the Node.js standard library (`node:http`, `node:fs`, `node:dns`, ...).
- **Your API keys never touch the server's disk** - they are stored in the browser (`localStorage`) and forwarded per request.
- **Works offline as a PWA** - the app shell is cached by a service worker; the server is only needed for provider calls and local project access.

---

## Highlights

| Area | What you get |
| --- | --- |
| Chat | Streaming responses, markdown rendering, syntax-highlighted code blocks with copy buttons, regenerate / edit / delete last message, message attachments (images, PDFs via Anthropic/Google), per-message token and cost estimates |
| Providers | OpenAI, Anthropic, Google AI Studio, OpenRouter and any custom OpenAI-compatible endpoint - all from one model picker |
| Studios | Dedicated **Image studio** and **Video studio** with model capability detection, aspect-ratio presets and reference-image support |
| Projects | Register local folders, browse their file trees, preview files, and let the model edit files through the chat |
| Local RAG | A built-in TF-IDF index of your project with import-aware "related file" expansion - no embeddings service, no external database |
| Memory | Saved memories are injected into conversations (and can be switched off per device) |
| Council | Ask several models the same question, then let a judge model synthesize the answers |
| Batch | Run one prompt template over many files of a project at once |
| Canvas | A markdown/code artifact editor with live preview, version history and line diffs |
| Prompts | A reusable prompt library with `{{selection}}` placeholders |
| Power tools | Command palette (`Ctrl/⌘ K`), slash commands, themes, text-to-speech playback, conversation compression, JSON mode, provider web search, a safe calculator tool |
| Usage | Local usage meter, per-model breakdown and a configurable monthly estimate cap |
| Export | Export a session as Markdown/JSON, or all data at once; import it back |

---

## Architecture

```
┌───────────────────────── Browser ─────────────────────────┐
│  index.html + styles.css + advanced.css                    │
│  app.js        - session state, provider credentials,      │
│                  composer, model menu, usage accounting   │
│  advanced.js   - routing/pages, streaming UI, markdown,    │
│                  projects, RAG context, palette, themes   │
│  localStorage  - keys, sessions, prompts, memories,        │
│                  artifacts, settings (yantra_* keys)      │
└───────────────────────────┬───────────────────────────────┘
                            │ fetch (JSON / SSE)
┌───────────────────────────┴───────────────────────────────┐
│  server.js (Node 20+, no dependencies, 127.0.0.1:4173)     │
│  - static file server + CSP                                │
│  - provider adapters: OpenAI-compatible, Anthropic, Google │
│  - POST /api/chat, /api/chat/stream, /api/image, /api/video│
│  - POST /api/test  (validate a key before you save it)     │
│  - GET/POST /api/projects (register, browse, index, query) │
│  - GET /api/fs/*  (folder picker, localhost only)          │
│  - SSRF guard, path confinement, size limits              │
└───────────────────────────────────────────────────────────┘
                            │
                 Provider APIs (OpenAI, Anthropic,
                 Google, OpenRouter, your own endpoint)
```

The server never stores provider keys. Each request carries the key from the browser, the server calls the provider, and the response is streamed back to the page as server-sent events.

---

## Requirements

- **Node.js 20 or newer** (uses the global `fetch` and `AbortSignal.timeout`)
- A modern browser
- At least one provider API key (or a local OpenAI-compatible server, see `ALLOW_PRIVATE_ENDPOINTS`)

## Quick start

```bash
git clone https://github.com/core-maxone/yantra-ai-studio.git
cd yantra-ai-studio
npm start            # or: node server.js
```

Open <http://127.0.0.1:4173>, click **Connect a provider**, paste an API key, and start a session. There is nothing to install and no build step.

Run the test suite with:

```bash
npm test             # node --test tests.js
```

---

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4173` | HTTP port (the server always binds to `127.0.0.1`) |
| `YANTRA_PROJECTS_FILE` | `.yantra-projects.json` in the app folder | Where registered project roots are persisted (legacy `.askdo-projects.json` is read automatically) |
| `ALLOW_PRIVATE_ENDPOINTS` | unset | Set to `1` to allow custom API base URLs that resolve to private/local addresses (e.g. a local LLM server at `http://127.0.0.1:8080/v1`) |

## Supported providers and models

Configured in [`server.js`](server.js):

| Provider | Adapter | Built-in models |
| --- | --- | --- |
| OpenAI | OpenAI-compatible | `gpt-4.1`, `gpt-4.1-mini`, `gpt-4o-mini`, `o3-mini`, `gpt-image-1` |
| Anthropic | Anthropic Messages API | `claude-sonnet-4-5-20250929`, `claude-haiku-4-5-20251001`, `claude-opus-4-5-20251101` |
| Google AI Studio | Gemini API | `gemini-2.5-flash`, `gemini-2.5-pro`, `imagen-4.0-generate-001`, `veo-3.0-generate-001` |
| OpenRouter | OpenAI-compatible | `openai/gpt-4.1-mini`, `anthropic/claude-sonnet-4.5`, `google/gemini-2.5-flash` |
| Custom OpenAI-compatible | OpenAI / Anthropic / Google format | Any model id |

You can add or remove models per provider from the **Models** page in the app.

---

## HTTP API

All routes are served by `server.js`. Errors are returned as `{ "error": "..." }` with a meaningful status code.

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | `{ ok: true, providers: [...] }` |
| `POST` | `/api/test` | Validate a provider key/model before saving it |
| `POST` | `/api/chat` | One-shot chat completion: `{ provider, apiKey, model, messages, system?, temperature?, maxTokens?, webSearch?, enableTools?, jsonMode? }` |
| `POST` | `/api/chat/stream` | Same body, streamed as SSE (`delta`, `done`, `error` events) |
| `POST` | `/api/image` | Image generation: `{ provider, apiKey, model, prompt, size?, aspectRatio?, reference? }` |
| `POST` | `/api/video` | Video generation (Google/Veo): `{ provider, apiKey, model, prompt, aspectRatio?, reference? }` |
| `GET` | `/api/projects` | List registered project roots |
| `POST` | `/api/projects` | `{ path }` to register, `{ action: "remove", path }` to unregister |
| `GET` | `/api/projects/tree?root=&dir=` | Browse a registered project |
| `GET` | `/api/projects/file?root=&path=` | Read a text file (≤ 512 KB) |
| `POST` | `/api/projects` | `{ action: "index", root }` build the index, `{ action: "query", root, query, limit }` retrieve context, `{ action: "write", root, path, content }` save edits |
| `GET` | `/api/fs/roots` | Filesystem roots for the folder picker (**localhost only**) |
| `GET` | `/api/fs/list?path=` | List subfolders of a directory (**localhost only**) |

### Request limits

- JSON request bodies: 18 MB
- Provider calls: 180 s timeout
- Project files read/written by the API: 512 KB
- Downloaded generated video: 50 MB
- 1-60 chat messages per request, 12,000 characters per text part
- Images ≤ 12 MB (base64), PDFs ≤ 16 MB (base64, Anthropic/Google only)
- `maxTokens` 128-8192, `temperature` 0-1, system instructions ≤ 8,000 characters

---

## Local project indexing (RAG)

Register a folder under **Projects**, then attach it to a chat. The server:

1. Walks the tree (skipping `node_modules`, `.git`, `dist`, `build`, `.next`, `target`, `__pycache__`, virtualenvs, caches - max 2,000 files / 20 MB / 20,000 chunks).
2. Splits each text file into ~1,100-character chunks with 180-character overlap.
3. Builds a TF-IDF index (BM25-style scoring with log term frequency and inverse document frequency).
4. For a query, ranks chunks, picks up to 8 matching files, then follows `require` / `import` / `#include` references to add up to 3 related files.
5. Returns trimmed excerpts within a ~9,000-character budget, which the UI injects into the prompt as context.

The index is cached in memory for 5 minutes per project root. Binary files and files over 512 KB are skipped.

---

## Security model

- The server binds to `127.0.0.1` only, and serves files strictly from the app folder (`index.html` gets a strict Content-Security-Policy).
- **SSRF protection:** custom API base URLs are resolved via DNS and rejected if they point at loopback, private, link-local, reserved or metadata ranges, unless `ALLOW_PRIVATE_ENDPOINTS=1`.
- **Path confinement:** project reads and writes resolve symlinks with `realpath` and are rejected if they escape a registered root; unregistered roots are rejected entirely.
- Filesystem browsing endpoints are only available to requests from this machine.
- Provider keys are redacted from upstream error messages before they are returned to the browser.
- No provider key is ever written to disk; settings live in `localStorage` on the client.

## Data & privacy

Nothing is sent anywhere except the provider you choose, the prompts you send, and the files you attach. Everything else stays on your machine:

| Stored where | What |
| --- | --- |
| Browser `localStorage` (`yantra_*` keys) | provider keys, sessions, settings, prompt library, memories, canvas artifacts, usage estimates |
| `.yantra-projects.json` | paths of folders you registered as projects |
| Provider | your prompts and attachments, billed to your provider account |

Usage and cost figures shown in the app are local estimates; your provider's usage report is authoritative.

---

## Tests

`tests.js` uses the built-in `node:test` runner and covers:

- The arithmetic grammar used by the calculator tool (finite results only, rejects code and division by zero)
- The HTTP server: UI, manifest, service worker and icon are served; unconfigured AI requests are rejected; private custom endpoints are blocked
- Streaming endpoint validation before the SSE stream opens
- Projects API registration, tree browsing, file reads/writes and path-escape rejection
- RAG retrieval accuracy and related-file expansion
- Filesystem explorer behavior
- PDF rejection for OpenAI-compatible providers (before any network access)
- The `ALLOW_PRIVATE_ENDPOINTS` escape hatch

---

## Project structure

```
yantra-ai-studio/
├── server.js              # HTTP server, provider adapters, RAG index, security guards
├── index.html             # App shell
├── app.js                 # Sessions, credentials, composer, model menu, usage
├── advanced.js            # Pages, streaming, markdown, projects, palette, themes
├── styles.css             # Base design system
├── advanced.css           # Extra components and pages
├── sw.js                  # Service worker (offline app shell)
├── manifest.webmanifest   # PWA manifest
├── icon.svg               # App icon
├── tests.js               # node:test suite
└── package.json           # scripts: start, dev, test
```

## Limitations

- Single-user and local by design: no auth layer, no multi-tenant deployment. Keep it on your own machine.
- Sessions and keys live in one browser profile; clearing site data removes them.
- The RAG index is keyword-based (TF-IDF), not embeddings-based - great for code identifiers and exact terms, weaker for pure semantic similarity.
- Video generation is only available through Google-compatible models and can take minutes; the server polls the operation for up to ~3 minutes.

## License

No license has been declared for this repository yet. All rights reserved by the author unless a license is added.
