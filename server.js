const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

try {
  const envFile = path.join(__dirname, '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]] !== undefined) continue;
      let value = match[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      process.env[match[1]] = value;
    }
  }
} catch { /* .env is optional */ }
const ROOT = __dirname;
const DATA_DIR = path.resolve(process.env.YANTRA_DATA_DIR || ROOT);
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
const MAX_JSON_BYTES = 18 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = Math.max(1, Number(process.env.YANTRA_MAX_DOWNLOAD_MB) || 50) * 1024 * 1024;
const API_TIMEOUT_MS = 180000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ALLOWED_ORIGINS = new Set(String(process.env.YANTRA_ALLOWED_ORIGINS || '').split(',').map(value => value.trim().replace(/\/+$/, '')).filter(Boolean));
const ALLOWED_HOSTS = new Set(String(process.env.YANTRA_ALLOWED_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
function dataPath(name) { return path.join(DATA_DIR, name); }

const dns = require('node:dns').promises;
const net = require('node:net');
const crypto = require('node:crypto');
const { execFile, exec, spawn } = require('node:child_process');
const { isIP } = net;
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const providers = {
  OpenAI: { type: 'openai', base: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o-mini', 'o3-mini', 'gpt-image-1'] },
  Anthropic: { type: 'anthropic', base: 'https://api.anthropic.com/v1', models: ['claude-sonnet-4-5-20250929', 'claude-haiku-4-5-20251001', 'claude-opus-4-5-20251101'] },
  'Google AI Studio': { type: 'google', base: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'imagen-4.0-generate-001', 'veo-3.0-generate-001'] },
  OpenRouter: { type: 'openai', base: 'https://openrouter.ai/api/v1', models: ['openai/gpt-4.1-mini', 'anthropic/claude-sonnet-4.5', 'google/gemini-2.5-flash'] },
  'Custom OpenAI-compatible': { type: 'openai', base: null, models: [] }
};
const PROJECTS_FILE = process.env.YANTRA_PROJECTS_FILE || dataPath('.yantra-projects.json');
const LEGACY_PROJECTS_FILE = path.join(ROOT, '.askdo-projects.json');
const PROJECT_MAX_FILE_BYTES = 512 * 1024;
const AGENT_SHELL_ENABLED = process.env.YANTRA_AGENT_SHELL !== '0';
const AGENT_ALLOW_REMOTE = process.env.YANTRA_AGENT_ALLOW_REMOTE === '1';
const AGENT_MAX_COMMAND_CHARS = 2000;
const AGENT_MAX_OUTPUT_BYTES = 64 * 1024;
const AGENT_DEFAULT_TIMEOUT_MS = 60000;
const SKIP_PROJECT_ENTRIES = new Set(['node_modules', '.git', '.svn', 'dist', 'build', '.next', '.nuxt', 'target', '__pycache__', '.venv', 'venv', '.cache', 'coverage']);
const RAG_MAX_FILES = 2000;
const RAG_MAX_BYTES = 20 * 1024 * 1024;
const RAG_MAX_CHUNKS = 20000;
const RAG_CHUNK_SIZE = 1100;
const RAG_CHUNK_OVERLAP = 180;
const RAG_TTL_MS = 5 * 60 * 1000;
const MODELS_DIR = process.env.YANTRA_MODELS_DIR || dataPath('models');
const AUTH_FILE = process.env.YANTRA_AUTH_FILE || dataPath('.yantra-auth.json');
const KEYS_FILE = process.env.YANTRA_KEYS_FILE || dataPath('.yantra-keys.json');
const SELFHOST_SETTINGS_FILE = process.env.YANTRA_SELFHOST_SETTINGS_FILE || dataPath('.yantra-selfhost-settings.json');
const MODEL_REGISTRY_FILE = process.env.YANTRA_MODEL_REGISTRY_FILE || dataPath('.yantra-models.json');
const ENGINE_URLS = { ollama: (process.env.YANTRA_OLLAMA_URL || 'http://localhost:11434').replace(/\/+$/, ''), vllm: (process.env.YANTRA_VLLM_URL || 'http://localhost:8000').replace(/\/+$/, ''), comfyui: (process.env.YANTRA_COMFYUI_URL || 'http://localhost:8188').replace(/\/+$/, '') };
const MODEL_FILE_EXTS = new Set(['.gguf', '.safetensors', '.bin', '.pt', '.pth', '.onnx']);
const ragIndexCache = new Map();
const RAG_STOPWORDS = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'it', 'this', 'that', 'for', 'on', 'with', 'as', 'be', 'are', 'was', 'were', 'from', 'by', 'at', 'we', 'you', 'i', 'my', 'your', 'our', 'not', 'but', 'if', 'then', 'so', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'will', 'just', 'about', 'into', 'than', 'too', 'very', 'also', 'how', 'what', 'why', 'when', 'where', 'which', 'who', 'all', 'any', 'each', 'more', 'most', 'some', 'such', 'no', 'nor', 'only', 'own', 'same', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further', 'once', 'here', 'there']);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function securityHeaders(extra = {}) {
  return { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=()', ...extra };
}
function sendJson(res, status, body) {
  if (res.headersSent) { try { res.end(); } catch { /* closed */ } return; }
  const data = JSON.stringify(body);
  const headers = securityHeaders({ 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), 'cache-control': 'no-store' });
  if (res._corsOrigin) {
    headers['access-control-allow-origin'] = res._corsOrigin;
    headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
    headers['access-control-allow-headers'] = 'content-type,authorization,x-api-key,mcp-session-id';
    headers['access-control-expose-headers'] = 'mcp-session-id';
    headers.vary = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(data);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0, tooLarge = false;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_JSON_BYTES) { tooLarge = true; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new HttpError(413, 'Request exceeds the upload limit.'));
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return reject(new HttpError(400, 'JSON body must be an object.'));
        resolve(parsed);
      } catch (error) { reject(error instanceof HttpError ? error : new HttpError(400, 'Invalid JSON body.')); }
    });
    req.on('error', () => reject(new HttpError(400, 'Could not read the request.')));
  });
}
function blockedAddress(address) {
  if (isIP(address) === 4) {
    const [a,b]=address.split('.').map(Number);
    return a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===192&&b===0||a===198&&(b===18||b===19||b===51)||a===203&&b===0;
  }
  const ip=address.toLowerCase().replace(/^\[|\]$/g,'').split('%')[0];
  if(ip==='::1'||ip==='::'||ip.startsWith('fc')||ip.startsWith('fd')||/^fe[89ab]/.test(ip)||ip.startsWith('ff'))return true;
  if(ip.startsWith('::ffff:')) {
    const mapped=ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if(mapped)return blockedAddress(mapped[1]);
    const hex=ip.match(/::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if(hex){const hi=parseInt(hex[1],16),lo=parseInt(hex[2],16);return blockedAddress(`${hi>>8}.${hi&255}.${lo>>8}.${lo&255}`);}
    return true;
  }
  if(/^::(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4}$/.test(ip))return true;
  return false;
}
async function safeBase(value) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new HttpError(400, 'Enter a valid API base URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new HttpError(400, 'Use an HTTP(S) API base URL without credentials, query strings, or fragments.');
  if (process.env.ALLOW_PRIVATE_ENDPOINTS !== '1') {
    if (parsed.hostname.endsWith('.')) throw new HttpError(400, 'Trailing-dot hostnames are not allowed.');
    const host=parsed.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal'))throw new HttpError(400,'Private and local API endpoints are not allowed.');
    const literal=isIP(host);
    let addresses=[];
    if(literal)addresses=[{address:host}];
    else{try{addresses=await dns.lookup(host,{all:true,verbatim:true})}catch{throw new HttpError(400,'Custom API hostname could not be resolved.')}}
    if(!addresses.length||addresses.some(item=>blockedAddress(item.address)))throw new HttpError(400,'Custom API endpoint resolves to a private, reserved, or local address.');
  }
  return parsed.origin+parsed.pathname.replace(/\/+$/,'');
}
function readProjectRoots() {
  for (const file of [PROJECTS_FILE, LEGACY_PROJECTS_FILE]) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(data) ? data.filter(item => typeof item === 'string') : [];
    } catch { /* try the next file */ }
  }
  return [];
}
function writeProjectRoots(roots) {
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(roots, null, 2));
}
function registerProject(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1024) throw new HttpError(400, 'Enter a folder path.');
  let real;
  try { real = fs.realpathSync(value.trim()); } catch { throw new HttpError(400, 'That folder does not exist.'); }
  if (!fs.statSync(real).isDirectory()) throw new HttpError(400, 'That path is not a folder.');
  const roots = readProjectRoots();
  if (!roots.includes(real)) roots.unshift(real);
  writeProjectRoots(roots.slice(0, 20));
  return readProjectRoots();
}
function unregisterProject(value) {
  const target = path.resolve(String(value || ''));
  writeProjectRoots(readProjectRoots().filter(root => path.resolve(root) !== target));
  return readProjectRoots();
}
function resolveProject(rootValue, relativeValue) {
  const root = readProjectRoots().find(item => path.resolve(item) === path.resolve(String(rootValue || '')));
  if (!root) throw new HttpError(403, 'That project is not registered.');
  const target = path.resolve(root, String(relativeValue || '.'));
  let real;
  try { real = fs.realpathSync(target); } catch { throw new HttpError(404, 'That path does not exist.'); }
  if (real !== root && !real.startsWith(root + path.sep)) throw new HttpError(403, 'That path is outside the project folder.');
  return { root, real };
}
function projectRelative(root, target) {
  return path.relative(root, target).split(path.sep).join('/');
}
function writeProjectFile(rootValue, relativeValue, content, create) {
  const root = readProjectRoots().find(item => path.resolve(item) === path.resolve(String(rootValue || '')));
  if (!root) throw new HttpError(403, 'That project is not registered.');
  if (typeof relativeValue !== 'string' || !relativeValue.trim()) throw new HttpError(400, 'Enter a file path.');
  const target = path.resolve(root, relativeValue);
  if (target === root || !target.startsWith(root + path.sep)) throw new HttpError(403, 'That path is outside the project folder.');
  let real;
  if (fs.existsSync(target)) {
    real = fs.realpathSync(target);
    if (real !== root && !real.startsWith(root + path.sep)) throw new HttpError(403, 'That path is outside the project folder.');
    if (!fs.statSync(real).isFile()) throw new HttpError(400, 'That path is not a file.');
  } else {
    if (!create) throw new HttpError(404, 'That path does not exist.');
    const parent = path.dirname(target);
    let parentReal;
    try { parentReal = fs.realpathSync(parent); } catch { throw new HttpError(404, 'The parent folder does not exist.'); }
    if (parentReal !== root && !parentReal.startsWith(root + path.sep)) throw new HttpError(403, 'That path is outside the project folder.');
    if (!fs.statSync(parentReal).isDirectory()) throw new HttpError(400, 'The parent path is not a folder.');
    real = target;
  }
  const text = typeof content === 'string' ? content : '';
  if (text.length > PROJECT_MAX_FILE_BYTES) throw new HttpError(413, 'Content is larger than 512 KB.');
  const existed = fs.existsSync(target);
  fs.writeFileSync(real, text);
  return { ok: true, path: projectRelative(root, real), size: Buffer.byteLength(text), created: !existed };
}
function agentRunCommand(rootValue, command, timeoutMs, remote) {
  if (!AGENT_SHELL_ENABLED) throw new HttpError(403, 'Agent shell commands are disabled (YANTRA_AGENT_SHELL=0).');
  if (remote && !AGENT_ALLOW_REMOTE) throw new HttpError(403, 'Agent commands only run from this computer. Set YANTRA_AGENT_ALLOW_REMOTE=1 to allow remote callers.');
  const { root, real } = resolveProject(rootValue, '.');
  if (!fs.statSync(real).isDirectory()) throw new HttpError(400, 'That path is not a folder.');
  const text = typeof command === 'string' ? command.trim() : '';
  if (!text) throw new HttpError(400, 'Enter a command to run.');
  if (text.length > AGENT_MAX_COMMAND_CHARS) throw new HttpError(413, `Commands are limited to ${AGENT_MAX_COMMAND_CHARS} characters.`);
  const timeout = Math.min(180000, Math.max(1000, Number(timeoutMs) || AGENT_DEFAULT_TIMEOUT_MS));
  const started = Date.now();
  return new Promise(resolve => {
    exec(text, { cwd: real, timeout, maxBuffer: AGENT_MAX_OUTPUT_BYTES, windowsHide: true, env: { ...process.env } }, (error, stdout, stderr) => {
      let truncated = false;
      const clip = value => {
        const out = String(value || '');
        if (out.length <= AGENT_MAX_OUTPUT_BYTES) return out;
        truncated = true;
        return out.slice(0, AGENT_MAX_OUTPUT_BYTES);
      };
      resolve({
        ok: !error,
        code: typeof error?.code === 'number' ? error.code : error ? 1 : 0,
        timedOut: Boolean(error?.killed),
        stdout: clip(stdout),
        stderr: clip(stderr),
        truncated,
        durationMs: Date.now() - started
      });
    });
  });
}
function projectTree(url) {
  const { root, real } = resolveProject(url.searchParams.get('root'), url.searchParams.get('dir'));
  if (!fs.statSync(real).isDirectory()) throw new HttpError(400, 'That path is not a folder.');
  const entries = fs.readdirSync(real, { withFileTypes: true })
    .filter(entry => !SKIP_PROJECT_ENTRIES.has(entry.name))
    .map(entry => {
      let size = 0;
      try { size = entry.isFile() ? fs.statSync(path.join(real, entry.name)).size : 0; } catch { size = 0; }
      return { name: entry.name, type: entry.isDirectory() ? 'dir' : 'file', size };
    })
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
    .slice(0, 400);
  return { root, dir: path.relative(root, real) || '.', entries };
}
function projectFile(url) {
  const { root, real } = resolveProject(url.searchParams.get('root'), url.searchParams.get('path'));
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw new HttpError(400, 'That path is not a file.');
  if (stat.size > PROJECT_MAX_FILE_BYTES) throw new HttpError(413, 'File is larger than 512 KB.');
  const buffer = fs.readFileSync(real);
  if (buffer.includes(0)) throw new HttpError(415, 'This looks like a binary file.');
  return { name: path.basename(real), path: path.relative(root, real).split(path.sep).join('/'), size: stat.size, content: buffer.toString('utf8') };
}
function fsRoots() {
  const roots = [];
  const home = os.homedir();
  if (home) roots.push({ name: 'Home', path: home });
  if (process.platform === 'win32') {
    for (let code = 65; code <= 90; code += 1) {
      const drive = `${String.fromCharCode(code)}:\\`;
      try { if (fs.existsSync(drive)) roots.push({ name: drive, path: drive }); } catch { /* unavailable drive */ }
    }
  } else {
    roots.push({ name: '/', path: '/' });
  }
  roots.push({ name: 'App folder', path: ROOT });
  return roots;
}
function fsList(pathValue) {
  if (typeof pathValue !== 'string' || !pathValue.trim()) throw new HttpError(400, 'Enter a folder path.');
  let real;
  try { real = fs.realpathSync(pathValue.trim()); } catch { throw new HttpError(404, 'That folder does not exist.'); }
  if (!fs.statSync(real).isDirectory()) throw new HttpError(400, 'That path is not a folder.');
  const entries = [];
  let dirents;
  try { dirents = fs.readdirSync(real, { withFileTypes: true }); } catch { throw new HttpError(403, 'That folder cannot be opened.'); }
  for (const entry of dirents) {
    if (!entry.isDirectory()) continue;
    entries.push({ name: entry.name, path: path.join(real, entry.name) });
    if (entries.length >= 500) break;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const parent = path.dirname(real);
  return { path: real, parent: parent !== real ? parent : null, entries };
}
function ragTokens(text) {
  const matches = String(text || '').toLowerCase().match(/[a-z0-9_]{2,}/g) || [];
  return matches.filter(token => !RAG_STOPWORDS.has(token));
}
function ragChunks(text) {
  const ranges = [];
  let start = 0;
  while (start < text.length && ranges.length < 400) {
    let end = Math.min(text.length, start + RAG_CHUNK_SIZE);
    if (end < text.length) {
      const lineBreak = text.lastIndexOf('\n', end);
      if (lineBreak > start + RAG_CHUNK_SIZE / 2) end = lineBreak;
    }
    ranges.push({ start, end });
    if (end >= text.length) break;
    start = Math.max(end - RAG_CHUNK_OVERLAP, start + 1);
  }
  return ranges;
}
function buildRagIndex(root) {
  const cached = ragIndexCache.get(root);
  if (cached && Date.now() - cached.builtAt < RAG_TTL_MS) return cached;
  const texts = new Map();
  let bytes = 0;
  const queue = [root];
  while (queue.length && texts.size < RAG_MAX_FILES) {
    const dir = queue.shift();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (SKIP_PROJECT_ENTRIES.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { queue.push(full); continue; }
      if (!entry.isFile()) continue;
      let stat;
      try { stat = fs.statSync(full); } catch { continue; }
      if (!stat.size || stat.size > PROJECT_MAX_FILE_BYTES || bytes + stat.size > RAG_MAX_BYTES) continue;
      let buffer;
      try { buffer = fs.readFileSync(full); } catch { continue; }
      if (buffer.includes(0)) continue;
      bytes += stat.size;
      texts.set(path.relative(root, full).split(path.sep).join('/'), buffer.toString('utf8'));
      if (texts.size >= RAG_MAX_FILES) break;
    }
  }
  const chunks = [];
  const df = new Map();
  for (const [file, text] of texts) {
    for (const range of ragChunks(text)) {
      if (chunks.length >= RAG_MAX_CHUNKS) break;
      const tf = new Map();
      for (const token of ragTokens(text.slice(range.start, range.end))) tf.set(token, (tf.get(token) || 0) + 1);
      for (const token of new Set(ragTokens(file))) tf.set(token, (tf.get(token) || 0) + 0.6);
      for (const token of tf.keys()) df.set(token, (df.get(token) || 0) + 1);
      chunks.push({ file, start: range.start, end: range.end, tf });
    }
  }
  const index = { builtAt: Date.now(), files: texts.size, bytes, texts, chunks, df };
  if (ragIndexCache.size >= 4) ragIndexCache.delete(ragIndexCache.keys().next().value);
  ragIndexCache.set(root, index);
  return index;
}
const RAG_REFERENCE_PATTERNS = [
  /require\(\s*['"]([^'"]+)['"]\s*\)/g,
  /(?:^|\n)\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /(?:^|\n)\s*export\s+[^'"]*?\s+from\s+['"]([^'"]+)['"]/g,
  /#include\s+"([^"]+)"/g,
  /(?:^|\n)\s*from\s+([\w.]+)\s+import/g,
  /(?:^|\n)\s*import\s+([\w.]+)/g,
];
function fileReferences(text) {
  const found = new Set();
  for (const pattern of RAG_REFERENCE_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text))) found.add(match[1]);
  }
  return found;
}
function resolveReference(reference, fromFile, known) {
  const ref = String(reference || '').replace(/[?#].*$/, '').trim();
  if (!ref || ref.length > 200) return null;
  const candidates = new Set();
  if (ref.startsWith('.') || ref.startsWith('/')) {
    const target = path.posix.normalize(ref.startsWith('/') ? ref.slice(1) : path.posix.join(path.posix.dirname(fromFile), ref));
    candidates.add(target);
  } else {
    candidates.add(ref.replace(/^[@~]\//, ''));
    candidates.add(ref.replace(/\./g, '/'));
  }
  const extensions = ['', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs', '.java', '.rb', '.php', '.cs', '.json', '.md', '.vue', '.svelte', '/index.js', '/index.ts'];
  const expanded = new Set();
  for (const candidate of candidates) for (const extension of extensions) expanded.add(candidate + extension);
  for (const candidate of expanded) {
    if (known.has(candidate)) return candidate;
    for (const file of known) if (file.endsWith('/' + candidate)) return file;
  }
  const base = path.posix.basename(ref).replace(/\.[^.]+$/, '');
  const matches = [...known].filter(file => path.posix.basename(file).replace(/\.[^.]+$/, '') === base);
  return matches.length === 1 ? matches[0] : null;
}
function queryRagIndex(root, query, limit) {
  const index = buildRagIndex(root);
  const tokens = [...new Set(ragTokens(query))].slice(0, 24);
  const maxFiles = Math.max(1, Math.min(8, Number(limit) || 4));
  if (!tokens.length) return { files: index.files, chunks: [] };
  const total = Math.max(1, index.chunks.length);
  const byFile = new Map();
  for (const chunk of index.chunks) {
    let score = 0;
    for (const token of tokens) {
      const tf = chunk.tf.get(token);
      if (!tf) continue;
      const df = index.df.get(token) || 1;
      score += (1 + Math.log(tf)) * Math.log(1 + total / df);
    }
    if (score <= 0) continue;
    let entry = byFile.get(chunk.file);
    if (!entry) { entry = { file: chunk.file, score: 0, parts: [] }; byFile.set(chunk.file, entry); }
    entry.score += score;
    entry.parts.push({ start: chunk.start, end: chunk.end, score });
  }
  const ranked = [...byFile.values()].sort((a, b) => b.score - a.score);
  const picked = [];
  const pickedSet = new Set();
  const addFile = (file, reason) => {
    if (pickedSet.has(file) || !index.texts.has(file)) return false;
    pickedSet.add(file);
    picked.push({ file, reason });
    return true;
  };
  for (const entry of ranked.slice(0, maxFiles)) addFile(entry.file, 'match');
  if (!picked.length) return { files: index.files, chunks: [] };
  const known = new Set(index.texts.keys());
  let related = 0;
  for (const { file } of [...picked]) {
    if (related >= 3) break;
    for (const reference of [...fileReferences(index.texts.get(file) || '')].slice(0, 30)) {
      if (related >= 3) break;
      const resolved = resolveReference(reference, file, known);
      if (resolved && addFile(resolved, 'related')) related += 1;
    }
  }
  const chunks = [];
  let budget = 9000;
  for (const { file, reason } of picked) {
    const text = index.texts.get(file);
    if (!text || budget <= 200) break;
    let piece = '';
    if (reason === 'related') piece = text.length <= 2200 ? text : text.slice(0, 1600);
    else if (text.length <= 3200) piece = text;
    else {
      const parts = byFile.get(file).parts.sort((a, b) => b.score - a.score).slice(0, 3);
      piece = parts.map(part => text.slice(part.start, part.end)).join('\nâ€¦\n');
    }
    if (piece.length > budget) piece = piece.slice(0, budget);
    budget -= piece.length;
    chunks.push({ file, text: piece, reason, score: Math.round((byFile.get(file)?.score || 0) * 100) / 100 });
  }
  return { files: index.files, chunks };
}
async function getProvider(body) {
  if (typeof body.provider !== 'string' || !body.provider.trim()) throw new HttpError(400, 'Choose a supported provider.');
  const entry = providers[body.provider];
  const key = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  // Allow empty key for local providers with ALLOW_PRIVATE_ENDPOINTS=1 or when baseUrl points to localhost
  const isLocalPreset = ['Ollama (local)', 'LM Studio (local)'].includes(body.provider);
  const isLocalUrl = body.baseUrl && /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(body.baseUrl);
  const allowEmptyKey = isLocalPreset || (process.env.ALLOW_PRIVATE_ENDPOINTS === '1' && isLocalUrl);
  if (!allowEmptyKey && (!key || key.length > 1024 || /[\r\n]/.test(key))) throw new HttpError(400, 'Enter a valid provider API key.');
  const custom = !entry || entry.base === null;
  const type = custom ? (['openai', 'anthropic', 'google'].includes(body.format) ? body.format : 'openai') : entry.type;
  const base = custom ? await safeBase(body.baseUrl || '') : entry.base;
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (!model || model.length > 200 || /[\r\n]/.test(model)) throw new HttpError(400, 'Enter a valid model name.');
  if (!custom && entry.models.length && !entry.models.includes(model)) throw new HttpError(400, 'That model is not enabled for this provider.');
  if (custom && !/^[a-zA-Z0-9._:/-]+$/.test(model)) throw new HttpError(400, 'Use a model name containing only letters, numbers, periods, underscores, colons, slashes, or hyphens.');
  return { type, base, models: custom ? [] : entry.models, custom, providerName: body.provider, key, model };
}
async function listModels(provider, strict = false) {
  try {
    if (provider.type === 'anthropic') {
      const data = await providerFetch(`${provider.base}/models?limit=1000`, { headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01' } });
      return Array.isArray(data.data) ? data.data.map(m => m.id).filter(Boolean) : [];
    }
    if (provider.type === 'google') {
      const data = await providerFetch(`${provider.base}/models?pageSize=1000`, { headers: { 'x-goog-api-key': provider.key } });
      return Array.isArray(data.models) ? data.models.map(m => String(m.name || '').replace(/^models\//, '')).filter(Boolean) : [];
    }
    const data = await providerFetch(`${provider.base}/models`, { headers: { authorization: `Bearer ${provider.key}` } });
    return Array.isArray(data.data) ? data.data.map(m => m.id).filter(Boolean) : [];
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}
async function providerFetch(url, options = {}, timeoutMs = API_TIMEOUT_MS) {
  const controller = new AbortController();
  const limit = Math.max(1000, Math.min(API_TIMEOUT_MS, Number(timeoutMs) || API_TIMEOUT_MS));
  const timeout = setTimeout(() => controller.abort(), limit);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, redirect: 'error' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.error?.message || data?.message || `Provider returned HTTP ${response.status}.`;
      throw new HttpError(502, String(message).replace(/(?:sk|rk|AIza)[-_][A-Za-z0-9_-]{12,}/g, '[redacted key]').slice(0, 900));
    }
    return data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.name === 'AbortError') throw new HttpError(504, 'Provider request timed out.');
    throw new HttpError(502, `Could not connect to provider: ${error.message}`);
  } finally { clearTimeout(timeout); }
}
function usageOpenAI(data) { return { input: Number(data?.usage?.prompt_tokens) || 0, output: Number(data?.usage?.completion_tokens) || 0 }; }
function usageAnthropic(data) { return { input: Number(data?.usage?.input_tokens) || 0, output: Number(data?.usage?.output_tokens) || 0 }; }
function textParts(parts) { return (parts || []).map(p => p.type === 'text' ? p.text : p.type === 'document' ? '[Attached document]' : '[Attached image]'); }
function openAIContentPart(p) {
  if (p.type === 'text') return { type: 'text', text: p.text };
  if (p.type === 'document') throw new HttpError(400, 'PDF attachments are not supported by OpenAI-compatible providers. Use an Anthropic- or Google-compatible model.');
  return { type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.data}` } };
}
function cleanMessages(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length || messages.length > 60) throw new HttpError(400, 'Send 1 to 60 messages.');
  return messages.map(m => {
    if (!['user', 'assistant'].includes(m.role) || !Array.isArray(m.content)) throw new HttpError(400, 'Invalid chat message.');
    const content = m.content.map(p => {
      if (p.type === 'text') return { type: 'text', text: String(p.text || '').slice(0, 12000) };
      if (p.type === 'image' && typeof p.data === 'string' && typeof p.mime === 'string' && /^image\/(png|jpeg|webp|gif)$/.test(p.mime) && p.data.length <= 12 * 1024 * 1024) return { type: 'image', data: p.data, mime: p.mime };
      if (p.type === 'document' && p.mime === 'application/pdf' && typeof p.data === 'string' && p.data.length <= 16 * 1024 * 1024) return { type: 'document', data: p.data, mime: p.mime };
      throw new HttpError(400, 'Unsupported chat content.');
    });
    return { role: m.role, content };
  });
}
const MCP_CHAT_MAX_ROUNDS = 4;
const MCP_CHAT_MAX_CALLS = 8;
const MCP_CHAT_BUDGET_MS = 60000;
const MCP_TOOL_TIMEOUT_MS = 30000;
const MCP_FINAL_TIMEOUT_MS = 60000;
function mcpActivityLabel(entry, args) {
  const tool = String(entry?.tool || '');
  if (tool === 'search_web_pages') {
    const query = String(args?.query || '').trim().replace(/\s+/g, ' ').slice(0, 70);
    return query ? `Searching the web for "${query}"...` : 'Searching the web...';
  }
  if (tool === 'fetch_page_content') {
    const urls = Array.isArray(args?.urls) ? args.urls : (args?.url ? [args.url] : []);
    return urls.length > 1 ? `Reading ${urls.length} pages...` : 'Reading page content...';
  }
  if (tool === 'get_billing') return 'Checking tool usage...';
  return `Running ${tool || 'tool'} on ${entry?.serverName || 'MCP'}...`;
}
async function chatWithMcp(body, provider, entries, onStatus) {
  const clean = cleanMessages(body);
  const maxTokens = Math.max(128, Math.min(8192, Math.floor(Number(body.maxTokens) || 2048)));
  const temperature = Math.max(0, Math.min(1, Number(body.temperature ?? .7)));
  const baseSystem = typeof body.system === 'string' ? body.system.slice(0, 7400) : '';
  const system = `${baseSystem ? `${baseSystem}\n\n` : ''}MCP tools are available. Use them only when needed for the user's request. After receiving tool results, answer the user directly and do not repeat the same tool call.`.slice(0, 8000);
  const usage = { input: 0, output: 0 };
  let model = provider.model;
  const addUsage = u => { usage.input += Number(u?.input) || 0; usage.output += Number(u?.output) || 0; };
  const deadline = Date.now() + MCP_CHAT_BUDGET_MS;
  let toolCallsUsed = 0;
  const status = text => { if (!onStatus) return; try { onStatus(text); } catch { /* client disconnected */ } };
  const modelTimeout = () => Math.max(10000, Math.min(API_TIMEOUT_MS, deadline - Date.now()));
  const runBatch = async requests => {
    const labels = [...new Set(requests.map(req => req.entry ? mcpActivityLabel(req.entry, req.args) : 'Calling an unknown tool...'))];
    status(labels.join(' / ') || 'Running tools...');
    let executed = 0;
    const results = await Promise.all(requests.map(async req => {
      if (!req.entry) return `Error: unknown tool ${req.unknown || ''}`;
      if (toolCallsUsed >= MCP_CHAT_MAX_CALLS || Date.now() >= deadline) return 'Error: tool call skipped because the tool limit or time budget was reached. Answer with what you already have.';
      toolCallsUsed += 1;
      executed += 1;
      return executeMcpTool(req.entry, req.args, { deadline });
    }));
    return { results, executed };
  };
  if (provider.type === 'anthropic') {
    const messages = clean.map(m => ({ role: m.role, content: m.content.map(p => p.type === 'text' ? { type: 'text', text: p.text } : p.type === 'document' ? { type: 'document', source: { type: 'base64', media_type: p.mime, data: p.data } } : { type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } }) }));
    const tools = entries.map(e => ({ name: e.callName, description: e.description, input_schema: e.inputSchema }));
    for (let iter = 0; iter < MCP_CHAT_MAX_ROUNDS && Date.now() < deadline; iter += 1) {
      status(iter === 0 ? 'Thinking about your request...' : 'Reviewing results...');
      const data = await providerFetch(`${provider.base}/messages`, { method: 'POST', headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, max_tokens: maxTokens, temperature, tools, ...(system ? { system } : {}), messages }) }, modelTimeout());
      addUsage(usageAnthropic(data));
      model = data.model || model;
      const toolUses = (data.content || []).filter(b => b.type === 'tool_use');
      if (!toolUses.length) return { text: (data.content || []).filter(b => b.type === 'text').map(b => b.text).join(''), usage, model };
      const calls = toolUses.slice(0, 5);
      messages.push({ role: 'assistant', content: (data.content || []).filter(b => b.type !== 'tool_use' || calls.includes(b)) });
      const { results, executed } = await runBatch(calls.map(call => ({ entry: entries.find(e => e.callName === call.name), args: call.input || {}, unknown: call.name })));
      messages.push({ role: 'user', content: results.map((content, idx) => ({ type: 'tool_result', tool_use_id: calls[idx].id, content })) });
      if (!executed) break;
    }
    status('Writing answer...');
    const data = await providerFetch(`${provider.base}/messages`, { method: 'POST', headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, max_tokens: maxTokens, temperature, ...(system ? { system } : {}), messages }) }, MCP_FINAL_TIMEOUT_MS);
    addUsage(usageAnthropic(data));
    return { text: (data.content || []).filter(b => b.type === 'text').map(b => b.text).join(''), usage, model: data.model || model };
  }
  if (provider.type === 'google') {
    const contents = clean.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: m.content.map(p => p.type === 'text' ? { text: p.text } : { inline_data: { mime_type: p.mime, data: p.data } }) }));
    if (system) contents.unshift({ role: 'user', parts: [{ text: `System instructions: ${system}` }] });
    const tools = [{ functionDeclarations: entries.map(e => ({ name: e.callName, description: e.description, parameters: e.inputSchema })) }];
    for (let iter = 0; iter < MCP_CHAT_MAX_ROUNDS && Date.now() < deadline; iter += 1) {
      status(iter === 0 ? 'Thinking about your request...' : 'Reviewing results...');
      const data = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ contents, tools, generationConfig: { maxOutputTokens: maxTokens, temperature } }) }, modelTimeout());
      const meta = data.usageMetadata || {};
      addUsage({ input: Number(meta.promptTokenCount) || 0, output: Number(meta.candidatesTokenCount) || 0 });
      const parts = data.candidates?.[0]?.content?.parts || [];
      const calls = parts.filter(p => p.functionCall).slice(0, 5);
      if (!calls.length) return { text: parts.map(p => p.text || '').join(''), usage, model };
      contents.push({ role: 'model', parts: parts.filter(p => !p.functionCall || calls.includes(p)) });
      const { results, executed } = await runBatch(calls.map(part => ({ entry: entries.find(e => e.callName === part.functionCall.name), args: part.functionCall.args || {}, unknown: part.functionCall.name })));
      contents.push({ role: 'user', parts: results.map((content, idx) => ({ functionResponse: { name: calls[idx].functionCall.name, response: { output: content } } })) });
      if (!executed) break;
    }
    status('Writing answer...');
    const data = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ contents, generationConfig: { maxOutputTokens: maxTokens, temperature } }) }, MCP_FINAL_TIMEOUT_MS);
    const meta = data.usageMetadata || {};
    addUsage({ input: Number(meta.promptTokenCount) || 0, output: Number(meta.candidatesTokenCount) || 0 });
    return { text: (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join(''), usage, model };
  }
  const messagesOut = clean.map(m => ({ role: m.role, content: m.content.length === 1 && m.content[0].type === 'text' ? m.content[0].text : m.content.map(p => openAIContentPart(p)) }));
  if (system) messagesOut.unshift({ role: 'system', content: system });
  const tools = entries.map(e => ({ type: 'function', function: { name: e.callName, description: e.description, parameters: e.inputSchema } }));
  for (let iter = 0; iter < MCP_CHAT_MAX_ROUNDS && Date.now() < deadline; iter += 1) {
    status(iter === 0 ? 'Thinking about your request...' : 'Reviewing results...');
    const data = await providerFetch(`${provider.base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, messages: messagesOut, max_tokens: maxTokens, temperature, tools, ...(body.jsonMode === true ? { response_format: { type: 'json_object' } } : {}) }) }, modelTimeout());
    addUsage(usageOpenAI(data));
    model = data.model || model;
    const message = data.choices?.[0]?.message || {};
    if (!Array.isArray(message.tool_calls) || !message.tool_calls.length) return { text: message.content || '', usage, model };
    const calls = message.tool_calls.slice(0, 5);
    messagesOut.push({ role: 'assistant', content: null, tool_calls: calls });
    const requests = calls.map(call => {
      let args = {};
      try { args = JSON.parse(call.function?.arguments || '{}'); } catch { args = {}; }
      return { entry: entries.find(e => e.callName === call.function?.name), args, unknown: call.function?.name };
    });
    const { results, executed } = await runBatch(requests);
    results.forEach((content, idx) => messagesOut.push({ role: 'tool', tool_call_id: calls[idx].id, content }));
    if (!executed) break;
  }
  status('Writing answer...');
  const finalData = await providerFetch(`${provider.base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, messages: messagesOut, max_tokens: maxTokens, temperature }) }, MCP_FINAL_TIMEOUT_MS);
  addUsage(usageOpenAI(finalData));
  return { text: finalData.choices?.[0]?.message?.content || '', usage, model: finalData.model || model };
}
async function chat(body, provider, onStatus) {
  const mcpEntries = resolveMcpTools(body);
  if (mcpEntries.length) return chatWithMcp(body, provider, mcpEntries, onStatus);
  const clean = cleanMessages(body);
  const maxTokens = Math.max(128, Math.min(8192, Math.floor(Number(body.maxTokens) || 2048)));
  const temperature = Math.max(0, Math.min(1, Number(body.temperature ?? .7)));
  const system = typeof body.system === 'string' ? body.system.slice(0, 8000) : '';
  if (provider.type === 'anthropic') {
    const data = await providerFetch(`${provider.base}/messages`, { method: 'POST', headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, max_tokens: maxTokens, temperature, ...(body.webSearch === true ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] } : {}), ...(system ? { system } : {}), messages: clean.map(m => ({ role: m.role, content: m.content.map(p => p.type === 'text' ? { type: 'text', text: p.text } : p.type === 'document' ? { type: 'document', source: { type: 'base64', media_type: p.mime, data: p.data } } : { type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } }) })) }) });
    return { text: (data.content || []).filter(p => p.type === 'text').map(p => p.text).join(''), usage: usageAnthropic(data), model: data.model || provider.model };
  }
  if (provider.type === 'google') {
    const contents = clean.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: m.content.map(p => p.type === 'text' ? { text: p.text } : { inline_data: { mime_type: p.mime, data: p.data } }) }));
    if (system) contents.unshift({ role: 'user', parts: [{ text: `System instructions: ${system}` }] });
    const data = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ contents, ...(body.webSearch === true ? { tools: [{ google_search: {} }] } : {}), generationConfig: { maxOutputTokens: maxTokens, temperature } }) });
    const meta = data.usageMetadata || {};
    return { text: (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join(''), usage: { input: Number(meta.promptTokenCount) || 0, output: Number(meta.candidatesTokenCount) || 0 }, model: provider.model };
  }
  const messagesOut = clean.map(m => ({ role: m.role, content: m.content.length === 1 && m.content[0].type === 'text' ? m.content[0].text : m.content.map(p => openAIContentPart(p)) }));
  if (system) messagesOut.unshift({ role: 'system', content: system });
  const request = { model: provider.model, messages: messagesOut, max_tokens: maxTokens, temperature };
  if (body.jsonMode === true) request.response_format = { type: 'json_object' };
  if (body.webSearch === true) request.tools = [{ type: 'web_search_options', search_context_size: 'medium' }];
  if (body.enableTools === true && body.webSearch !== true) request.tools = [{ type: 'function', function: { name: 'calculate', description: 'Perform basic arithmetic expression evaluation.', parameters: { type: 'object', properties: { expression: { type: 'string', description: 'Arithmetic using numbers and +, -, *, /, parentheses' } }, required: ['expression'], additionalProperties: false } } }];
  const data = await providerFetch(`${provider.base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' }, body: JSON.stringify(request) });
  const message = data.choices?.[0]?.message || {};
  if (Array.isArray(message.tool_calls) && request.tools?.length && body.webSearch !== true) {
    const completed = [];
    for (const call of message.tool_calls.slice(0, 3)) {
      let answer = 'Unsupported tool request.';
      if (call.function?.name === 'calculate') {
        try { answer = JSON.stringify({ result: evaluateArithmetic(JSON.parse(call.function.arguments || '{}').expression) }); }
        catch { answer = JSON.stringify({ error: 'Expression is invalid or outside the supported arithmetic subset.' }); }
      }
      completed.push({ role: 'tool', tool_call_id: call.id, content: answer });
    }
    const final = await providerFetch(`${provider.base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...request, messages: [...messagesOut, { role: 'assistant', content: null, tool_calls: message.tool_calls.slice(0, 3) }, ...completed] }) });
    return { text: final.choices?.[0]?.message?.content || '', usage: { input: usageOpenAI(data).input + usageOpenAI(final).input, output: usageOpenAI(data).output + usageOpenAI(final).output }, model: final.model || provider.model };
  }
  return { text: message.content || '', usage: usageOpenAI(data), model: data.model || provider.model };
}
function evaluateArithmetic(source) {
  const tokens = String(source || '').replace(/\s+/g, '');
  if (!tokens || tokens.length > 200 || /[^0-9+*/().-]/.test(tokens)) throw new Error('Unsupported expression');
  let index = 0;
  function expression() {
    let value = term();
    while (tokens[index] === '+' || tokens[index] === '-') { const op = tokens[index++]; const rhs = term(); value = op === '+' ? value + rhs : value - rhs; }
    return value;
  }
  function term() {
    let value = factor();
    while (tokens[index] === '*' || tokens[index] === '/') { const op = tokens[index++]; const rhs = factor(); value = op === '*' ? value * rhs : value / rhs; }
    return value;
  }
  function factor() {
    let sign = 1;
    while (tokens[index] === '+' || tokens[index] === '-') { if (tokens[index++] === '-') sign *= -1; }
    let value;
    if (tokens[index] === '(') { index++; value = expression(); if (tokens[index++] !== ')') throw new Error('Missing close parenthesis'); }
    else { const start = index; while (/[0-9.]/.test(tokens[index] || '') && index < tokens.length) index++; if (start === index) throw new Error('Expected number'); value = Number(tokens.slice(start, index)); }
    return sign * value;
  }
  const value = expression();
  if (index !== tokens.length || !Number.isFinite(value)) throw new Error('Invalid arithmetic');
  return value;
}
async function image(body, provider) {
  const prompt = String(body.prompt || '').trim();
  if (!prompt || prompt.length > 5000) throw new HttpError(400, 'Enter an image prompt up to 5,000 characters.');
  if (provider.type === 'anthropic') throw new HttpError(400, 'Anthropic does not offer image generation through this app. Use an OpenAI- or Google-compatible provider.');
  if (provider.type === 'openai') {
    const payload = { model: provider.model, prompt, n: 1, size: ['1024x1024', '1536x1024', '1024x1536'].includes(body.size) ? body.size : '1024x1024' };
    if (body.reference && (provider.providerName !== 'OpenAI' || provider.model === 'gpt-image-1')) { payload.image = `data:${body.reference.mime};base64,${body.reference.data}`; }
    const data = await providerFetch(`${provider.base}/images/generations`, { method: 'POST', headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    const result = data.data?.[0];
    if (result?.b64_json) return { images: [{ data: result.b64_json, mime: 'image/png' }], usage: { input: 0, output: 1 }, model: provider.model };
    if (result?.url) return { images: [{ url: result.url, mime: 'image/png' }], usage: { input: 0, output: 1 }, model: provider.model };
    throw new HttpError(502, 'The image provider returned no image.');
  }
  if (provider.type === 'google') {
    if (body.reference) throw new HttpError(400, 'Reference images are not supported for Google image generation. Use an OpenAI-compatible image model instead.');
    const data = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:predict`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: body.aspectRatio || '1:1' } }) });
    const result = data.predictions?.[0];
    if (result?.bytesBase64Encoded) return { images: [{ data: result.bytesBase64Encoded, mime: result.mimeType || 'image/png' }], usage: { input: 0, output: 1 }, model: provider.model };
    throw new HttpError(502, 'The image provider returned no image.');
  }
  throw new HttpError(400, 'This provider does not support image generation.');
}
async function video(body, provider) {
  const prompt = String(body.prompt || '').trim();
  if (!prompt || prompt.length > 5000) throw new HttpError(400, 'Enter a video prompt up to 5,000 characters.');
  if (provider.type !== 'google') throw new HttpError(400, 'Video generation is available for Google-compatible providers (for example Veo on Google AI Studio).');
  const instance = { prompt };
  if (body.reference) instance.image = { bytesBase64Encoded: body.reference.data, mimeType: body.reference.mime };
  const payload = { instances: [instance], parameters: { aspectRatio: body.aspectRatio === '9:16' ? '9:16' : '16:9', sampleCount: 1 } };
  let data = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:predictLongRunning`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  if (!data.name) throw new HttpError(502, 'The video provider did not return an operation ID.');
  const operationPath = data.name.split('/').map(encodeURIComponent).join('/');
  for (let attempt = 0; attempt < 36; attempt++) {
    if (data.done) break;
    await new Promise(resolve => setTimeout(resolve, 5000));
    data = await providerFetch(`${provider.base}/${operationPath}`,{headers:{'x-goog-api-key':provider.key}});
  }
  if (!data.done) throw new HttpError(504, 'Video generation is still processing. Retry later; no placeholder video was created.');
  if (data.error) throw new HttpError(502, String(data.error.message || 'Video generation failed.').slice(0, 900));
  const result = data.response?.generateVideoResponse?.generatedSamples?.[0]?.video || data.response?.generatedSamples?.[0]?.video;
  const uri = result?.uri || result?.videoUri;
  if (!uri) throw new HttpError(502, 'The video provider finished without a downloadable video.');
  const fetched = await fetch(uri, { headers: { 'x-goog-api-key': provider.key }, redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!fetched.ok) throw new HttpError(502, `Could not download generated video (HTTP ${fetched.status}).`);
  const videoBuffer = Buffer.from(await fetched.arrayBuffer());
  if (!videoBuffer.length || videoBuffer.length > 50 * 1024 * 1024) throw new HttpError(502, 'Generated video is empty or exceeds the 50 MB response limit.');
  return { video: { data: videoBuffer.toString('base64'), mime: fetched.headers.get('content-type')?.split(';')[0] || 'video/mp4' }, usage: { input: 0, output: 1 }, model: provider.model };
}
function sseWrite(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* client disconnected */ }
}
async function providerStream(url, options, onEvent, onOpen) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, redirect: 'error' });
    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => ({}));
      const message = data?.error?.message || data?.message || `Provider returned HTTP ${response.status}.`;
      throw new HttpError(502, String(message).replace(/(?:sk|rk|AIza)[-_][A-Za-z0-9_-]{12,}/g, '[redacted key]').slice(0, 900));
    }
    if (onOpen) onOpen();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        let event = 'message', data = '';
        for (const line of raw.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (data) onEvent(event, data);
      }
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.name === 'AbortError') throw new HttpError(504, 'Provider request timed out.');
    throw new HttpError(502, `Could not connect to provider: ${error.message}`);
  } finally { clearTimeout(timeout); }
}
async function streamChat(body, provider, res) {
  const clean = cleanMessages(body);
  const maxTokens = Math.max(128, Math.min(8192, Math.floor(Number(body.maxTokens) || 2048)));
  const temperature = Math.max(0, Math.min(1, Number(body.temperature ?? .7)));
  const system = typeof body.system === 'string' ? body.system.slice(0, 8000) : '';
  let input = 0, output = 0, model = provider.model;
  if (Array.isArray(body.mcpTools) && body.mcpTools.length) {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
    try {
      const result = await chat(body, provider, text => sseWrite(res, 'status', { text }));
      sseWrite(res, 'delta', { text: result.text });
      sseWrite(res, 'done', { usage: result.usage, model: result.model });
    } catch (error) {
      sseWrite(res, 'error', { error: error?.status ? error.message : (error?.message || 'Chat failed.') });
    }
    res.end();
    return;
  }
  const open = () => res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
  const parse = raw => { try { return JSON.parse(raw); } catch { return null; } };
  try {
    if (provider.type === 'anthropic') {
      const payload = { model: provider.model, max_tokens: maxTokens, temperature, stream: true, ...(system ? { system } : {}), messages: clean.map(m => ({ role: m.role, content: m.content.map(p => p.type === 'text' ? { type: 'text', text: p.text } : p.type === 'document' ? { type: 'document', source: { type: 'base64', media_type: p.mime, data: p.data } } : { type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } }) })) };
      await providerStream(`${provider.base}/messages`, { method: 'POST', headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(payload) }, (event, raw) => {
        const data = parse(raw); if (!data) return;
        if (event === 'message_start') { input = Number(data.message?.usage?.input_tokens) || input; model = data.message?.model || model; }
        else if (event === 'content_block_delta' && data.delta?.type === 'text_delta') sseWrite(res, 'delta', { text: data.delta.text });
        else if (event === 'message_delta') { output = Number(data.usage?.output_tokens) || output; }
        else if (event === 'error') throw new HttpError(502, String(data.error?.message || 'Provider stream failed.').slice(0, 900));
      }, open);
    } else if (provider.type === 'google') {
      const contents = clean.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: m.content.map(p => p.type === 'text' ? { text: p.text } : { inline_data: { mime_type: p.mime, data: p.data } }) }));
      if (system) contents.unshift({ role: 'user', parts: [{ text: `System instructions: ${system}` }] });
      await providerStream(`${provider.base}/models/${encodeURIComponent(provider.model)}:streamGenerateContent?alt=sse`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ contents, generationConfig: { maxOutputTokens: maxTokens, temperature } }) }, (event, raw) => {
        const data = parse(raw); if (!data) return;
        for (const part of data.candidates?.[0]?.content?.parts || []) if (part.text) sseWrite(res, 'delta', { text: part.text });
        const meta = data.usageMetadata;
        if (meta) { input = Number(meta.promptTokenCount) || input; output = Number(meta.candidatesTokenCount) || output; }
      }, open);
    } else {
      const messagesOut = clean.map(m => ({ role: m.role, content: m.content.length === 1 && m.content[0].type === 'text' ? m.content[0].text : m.content.map(p => openAIContentPart(p)) }));
      if (system) messagesOut.unshift({ role: 'system', content: system });
      const request = { model: provider.model, messages: messagesOut, max_tokens: maxTokens, temperature, stream: true };
      if (provider.providerName === 'OpenAI' || provider.providerName === 'OpenRouter') request.stream_options = { include_usage: true };
      await providerStream(`${provider.base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${provider.key}`, 'content-type': 'application/json' }, body: JSON.stringify(request) }, (event, raw) => {
        if (raw === '[DONE]') return;
        const data = parse(raw); if (!data) return;
        const delta = data.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) sseWrite(res, 'delta', { text: delta });
        if (data.usage) { input = Number(data.usage.prompt_tokens) || input; output = Number(data.usage.completion_tokens) || output; }
        if (data.model) model = data.model;
        if (data.error) throw new HttpError(502, String(data.error.message || 'Provider stream failed.').slice(0, 900));
      }, open);
    }
    sseWrite(res, 'done', { usage: { input, output }, model });
    res.end();
  } catch (error) {
    if (!res.headersSent) throw error;
    sseWrite(res, 'error', { error: error.message || 'Stream failed.' });
    res.end();
  }
}
function readJsonFile(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) ?? fallback; } catch { return fallback; } }
function writeJsonFile(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(temp, file);
    try { fs.chmodSync(file, 0o600); } catch { /* best effort on Windows */ }
  } catch { /* storage unavailable */ }
}
let authRecord = readJsonFile(AUTH_FILE, null);
const USERS_FILE = process.env.YANTRA_USERS_FILE || dataPath('.yantra-users.json');
let users = readJsonFile(USERS_FILE, []);
if (!Array.isArray(users)) users = [];
function saveUsers() { writeJsonFile(USERS_FILE, users); }
function findUserByEmail(email) { const clean = String(email || '').trim().toLowerCase(); return users.find(u => u.email === clean) || null; }
function findUserById(id) { return users.find(u => u.id === id) || null; }
function publicUser(u) { return u ? { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null, creditsBalance: creditAccountFor(`user:${u.id}`).balanceCredits } : null; }
function createUserRecord({ name, email, password, role }) {
  const user = { id: `usr-${crypto.randomBytes(8).toString('hex')}`, name: String(name || '').trim().slice(0, 80) || 'User', email: String(email || '').trim().toLowerCase(), ...hashPassword(password), role: role === 'admin' ? 'admin' : 'user', status: 'active', createdAt: Date.now(), lastLoginAt: null, resetTokenHash: null, resetTokenExpiresAt: null };
  users.push(user);
  saveUsers();
  creditAccountFor(`user:${user.id}`);
  return user;
}
if (process.env.YANTRA_ADMIN_EMAIL && process.env.YANTRA_ADMIN_PASSWORD && !findUserByEmail(process.env.YANTRA_ADMIN_EMAIL)) {
  try { createUserRecord({ name: process.env.YANTRA_ADMIN_NAME || 'Admin', email: process.env.YANTRA_ADMIN_EMAIL, password: process.env.YANTRA_ADMIN_PASSWORD, role: 'admin' }); } catch { /* seed failed; signup can still create the first admin */ }
}
let apiKeys = readJsonFile(KEYS_FILE, []);
if (!Array.isArray(apiKeys)) apiKeys = [];
let modelRegistry = readJsonFile(MODEL_REGISTRY_FILE, {});
if (!modelRegistry || typeof modelRegistry !== 'object' || Array.isArray(modelRegistry)) modelRegistry = {};
let selfhostSettings = { requireAuth: false, autoSleep: false, idleMinutes: 30, autoUnloadMinutes: 15, ...readJsonFile(SELFHOST_SETTINGS_FILE, {}) };
function saveSelfhostSettings() { writeJsonFile(SELFHOST_SETTINGS_FILE, selfhostSettings); }
function saveApiKeys() { writeJsonFile(KEYS_FILE, apiKeys); }
function saveRegistry() { writeJsonFile(MODEL_REGISTRY_FILE, modelRegistry); }
const SESSIONS_FILE = process.env.YANTRA_SESSIONS_FILE || dataPath('.yantra-sessions.json');
function sessionKey(token) { return crypto.createHash('sha256').update(String(token || '')).digest('hex'); }
const adminSessions = new Map();
{
  const stored = readJsonFile(SESSIONS_FILE, {});
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [key, session] of Object.entries(stored)) {
      if (session && typeof session === 'object' && /^[0-9a-f]{64}$/.test(key) && Date.now() - Number(session.createdAt || 0) < SESSION_TTL_MS) adminSessions.set(key, session);
    }
  }
}
function saveSessions() { writeJsonFile(SESSIONS_FILE, Object.fromEntries(adminSessions)); }
function deleteSession(key) { if (adminSessions.delete(key)) { saveSessions(); return true; } return false; }
function cookieOptions(req, maxAge) {
  const secure = Boolean(req.socket?.encrypted) || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https';
  return `HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
function startSession(req, res, fields) {
  const token = crypto.randomBytes(32).toString('hex');
  const key = sessionKey(token);
  adminSessions.set(key, { ...fields, createdAt: Date.now(), ip: String(req.socket?.remoteAddress || ''), ua: String(req.headers['user-agent'] || '').slice(0, 140) });
  saveSessions();
  const options = cookieOptions(req, Math.floor(SESSION_TTL_MS / 1000));
  res.setHeader('set-cookie', [`yantra_session=${token}; ${options}`, `yantra_admin=${token}; ${options}`]);
  return token;
}
function clearRequestSessions(req, res) {
  const cookies = parseCookies(req);
  let changed = false;
  for (const name of ['yantra_session', 'yantra_admin']) { const token = cookies[name]; if (token && adminSessions.delete(sessionKey(token))) changed = true; }
  if (changed) saveSessions();
  const options = cookieOptions(req, 0);
  res.setHeader('set-cookie', [`yantra_session=; ${options}`, `yantra_admin=; ${options}`]);
}
function hashPassword(password) { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') }; }
function verifyPassword(password, record) { try { return crypto.timingSafeEqual(crypto.scryptSync(password, record.salt, 64), Buffer.from(record.hash, 'hex')); } catch { return false; } }
function parseCookies(req) { const out = {}; String(req.headers.cookie || '').split(';').forEach(part => { const idx = part.indexOf('='); if (idx > 0) { try { out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim()); } catch { /* ignore */ } } }); return out; }
function findApiKey(plaintext) {
  if (!plaintext) return null;
  const hash = crypto.createHash('sha256').update(plaintext).digest('hex');
  const record = apiKeys.find(key => !key.revoked && key.hash === hash);
  if (!record) return null;
  if (!record.lastUsedAt || Date.now() - record.lastUsedAt > 60000) { record.lastUsedAt = Date.now(); saveApiKeys(); }
  return record;
}
function currentAuth(req) {
  const cookies = parseCookies(req);
  for (const name of ['yantra_session', 'yantra_admin']) {
    const token = cookies[name];
    const key = token ? sessionKey(token) : '';
    if (token && adminSessions.has(key)) {
      const session = adminSessions.get(key);
      if (Date.now() - Number(session.createdAt || 0) >= SESSION_TTL_MS) { deleteSession(key); continue; }
      if (session.userId) {
        const user = findUserById(session.userId);
        if (!user || user.status !== 'active') { deleteSession(key); continue; }
        return { role: user.role || 'user', via: 'session', userId: user.id, email: user.email, legacy: false, sessionToken: key };
      }
      return { role: session.role || 'user', via: 'session', userId: null, email: session.email || null, legacy: Boolean(session.legacy), sessionToken: key };
    }
  }
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const record = findApiKey(bearer || String(req.headers['x-api-key'] || '').trim());
  if (record) return { role: record.role || 'user', via: 'api-key', keyId: record.id, userId: record.ownerId || null };
  return null;
}
function authIsConfigured() { return Boolean((authRecord && authRecord.hash) || users.length); }
const rateBuckets = new Map();
function rateLimit(req, res, bucket, limit, windowMs) {
  const now = Date.now();
  const key = `${bucket}:${String(req.socket?.remoteAddress || 'unknown')}`;
  const entry = rateBuckets.get(key);
  if (!entry || now >= entry.resetAt) { rateBuckets.set(key, { count: 1, resetAt: now + windowMs }); if (rateBuckets.size > 5000) for (const [k, v] of rateBuckets) if (now >= v.resetAt) rateBuckets.delete(k); return false; }
  entry.count += 1;
  if (entry.count <= limit) return false;
  res.setHeader('retry-after', String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
  sendJson(res, 429, { error: 'Too many attempts. Please wait a few minutes and try again.' });
  return true;
}
function guardAdminUser(req, res) {
  if (!authIsConfigured()) return true;
  const auth = currentAuth(req);
  if (auth?.role === 'admin') return true;
  if (auth) { sendJson(res, 403, { error: 'Admin account required.' }); return false; }
  sendJson(res, 401, { error: 'Authentication required.' });
  return false;
}
function guardSelfhost(req, res, mode = 'admin') {
  if (!authIsConfigured() && !selfhostSettings.requireAuth) return true;
  const auth = currentAuth(req);
  if (mode === 'admin' && auth?.role === 'admin') return true;
  if (mode === 'authed' && auth && ['admin', 'user'].includes(auth.role)) return true;
  sendJson(res, 401, { error: 'Authentication required. Log in on the Self-Host page or use a local API key.' });
  return false;
}
const jobs = new Map();
let jobSeq = 0;
let activeGenerations = 0;
const genMetrics = { total: 0, lastChatSec: null, lastImageSec: null, lastVideoSec: null, lastTokensPerSec: null, lastAt: null };
let serverAsleep = false;
let sleptAt = null;
let lastActivityAt = Date.now();
function touchActivity() { lastActivityAt = Date.now(); }
function startJob(type, label) { const job = { id: `job-${++jobSeq}-${Date.now().toString(36)}`, type, label, status: 'running', progress: 0, bytes: 0, total: null, startedAt: Date.now(), endedAt: null, error: null }; jobs.set(job.id, job); return job; }
function finishJob(job, error) { job.status = error ? 'failed' : 'done'; if (!error) job.progress = 100; job.endedAt = Date.now(); if (error) job.error = String(error.message || error).slice(0, 300); }
function recordGeneration(kind, startedAt, result) {
  const seconds = Math.max(0.001, (Date.now() - startedAt) / 1000);
  genMetrics.total += 1;
  genMetrics.lastAt = Date.now();
  if (kind === 'chat') { genMetrics.lastChatSec = seconds; const out = Number(result?.usage?.output) || 0; if (out > 0) genMetrics.lastTokensPerSec = Math.round((out / seconds) * 10) / 10; }
  else if (kind === 'image') genMetrics.lastImageSec = seconds;
  else if (kind === 'video') genMetrics.lastVideoSec = seconds;
  touchActivity();
}
const idleTimer = setInterval(() => {
  if (selfhostSettings.autoSleep && !serverAsleep && Date.now() - lastActivityAt > Math.max(1, Number(selfhostSettings.idleMinutes) || 30) * 60000) { serverAsleep = true; sleptAt = Date.now(); }
}, 15000);
if (idleTimer.unref) idleTimer.unref();
async function engineFetch(url, timeoutMs = 1500) { return fetch(url, { signal: AbortSignal.timeout(timeoutMs) }); }
async function probeEngine(name) {
  const base = ENGINE_URLS[name];
  const started = Date.now();
  try {
    if (name === 'ollama') {
      const res = await engineFetch(`${base}/api/tags`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      let loaded = new Set();
      try { const ps = await engineFetch(`${base}/api/ps`, 1000); if (ps.ok) loaded = new Set(((await ps.json()).models || []).map(m => m.name)); } catch { /* ps optional */ }
      return { name, url: base, running: true, latencyMs: Date.now() - started, models: (data.models || []).map(m => ({ name: m.name, size: m.size || null, loaded: loaded.has(m.name) })) };
    }
    if (name === 'vllm') {
      const res = await engineFetch(`${base}/v1/models`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return { name, url: base, running: true, latencyMs: Date.now() - started, models: (data.data || []).map(m => ({ name: m.id, loaded: true })) };
    }
    const res = await engineFetch(`${base}/system_stats`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { name, url: base, running: true, latencyMs: Date.now() - started, detail: data.devices ? `${data.devices.length} device(s)` : 'responding', models: [] };
  } catch (error) {
    return { name, url: base, running: false, latencyMs: Date.now() - started, error: String(error.message || error).slice(0, 160), models: [] };
  }
}
async function engineStatus() {
  const [ollama, vllm, comfyui] = await Promise.all([probeEngine('ollama'), probeEngine('vllm'), probeEngine('comfyui')]);
  return { ollama, vllm, comfyui, checkedAt: Date.now() };
}
function gpuInfo() {
  return new Promise(resolve => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { timeout: 2000 }, (error, stdout) => {
      if (error || !stdout) return resolve(null);
      const parts = String(stdout).trim().split('\n')[0].split(',').map(s => s.trim());
      if (parts.length < 5) return resolve(null);
      resolve({ name: parts[0], usedMiB: Number(parts[1]) || 0, totalMiB: Number(parts[2]) || 0, utilPct: Number(parts[3]) || 0, tempC: Number(parts[4]) || 0, source: 'nvidia-smi' });
    });
  });
}
function modelDirStats() {
  let bytes = 0, count = 0;
  try {
    for (const entry of fs.readdirSync(MODELS_DIR, { withFileTypes: true })) {
      if (!entry.isFile() || !MODEL_FILE_EXTS.has(path.extname(entry.name).toLowerCase())) continue;
      try { bytes += fs.statSync(path.join(MODELS_DIR, entry.name)).size; count += 1; } catch { /* skip */ }
    }
  } catch { /* dir may not exist yet */ }
  return { dir: MODELS_DIR, bytes, count };
}
async function hardwareInfo() {
  const gpu = await gpuInfo();
  let disk = null;
  try { const st = fs.statfsSync(fs.existsSync(MODELS_DIR) ? MODELS_DIR : ROOT); disk = { total: st.blocks * st.bsize, free: st.bavail * st.bsize, used: (st.blocks - st.bfree) * st.bsize }; } catch { disk = null; }
  const totalRam = os.totalmem();
  return { gpu, ram: { total: totalRam, free: os.freemem(), used: totalRam - os.freemem() }, disk, models: modelDirStats(), cpuCount: os.cpus().length, uptimeSec: Math.round(os.uptime()), at: Date.now() };
}
function listLocalModelFiles() {
  try { fs.mkdirSync(MODELS_DIR, { recursive: true }); } catch { /* ignore */ }
  let entries = [];
  try { entries = fs.readdirSync(MODELS_DIR, { withFileTypes: true }); } catch { return []; }
  return entries.filter(e => e.isFile() && MODEL_FILE_EXTS.has(path.extname(e.name).toLowerCase())).map(entry => {
    let size = 0;
    try { size = fs.statSync(path.join(MODELS_DIR, entry.name)).size; } catch { /* ignore */ }
    const reg = modelRegistry[entry.name] || {};
    return { name: entry.name, file: entry.name, engine: 'file', format: path.extname(entry.name).slice(1).toLowerCase(), size, loaded: Boolean(reg.loaded), loadedAt: reg.loadedAt || null, autoUnloadMinutes: reg.autoUnloadMinutes ?? null, source: reg.source || null };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
const loadTimers = new Map();
function scheduleAutoUnload(name) {
  if (loadTimers.has(name)) { clearTimeout(loadTimers.get(name)); loadTimers.delete(name); }
  const reg = modelRegistry[name];
  const minutes = Number(reg?.autoUnloadMinutes ?? selfhostSettings.autoUnloadMinutes);
  if (!reg?.loaded || !minutes || minutes <= 0) return;
  loadTimers.set(name, setTimeout(() => { unloadModel(name).catch(() => {}); }, minutes * 60000));
  if (loadTimers.get(name).unref) loadTimers.get(name).unref();
}
async function ollamaControl(name, keepAlive) {
  const res = await fetch(`${ENGINE_URLS.ollama}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name, prompt: '', stream: false, keep_alive: keepAlive }), signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}.`);
  return res.json().catch(() => ({}));
}
async function loadModel(name, autoUnloadMinutes) {
  const clean = String(name || '').trim();
  if (!clean) throw new HttpError(400, 'Enter a model name.');
  const localPath = path.join(MODELS_DIR, clean);
  const isFile = path.basename(clean) === clean && fs.existsSync(localPath) && fs.statSync(localPath).isFile();
  const mins = autoUnloadMinutes === undefined ? undefined : Math.max(0, Math.min(1440, Number(autoUnloadMinutes) || 0));
  if (isFile) {
    modelRegistry[clean] = { ...(modelRegistry[clean] || {}), name: clean, file: clean, engine: 'file', format: path.extname(clean).slice(1).toLowerCase(), size: fs.statSync(localPath).size, loaded: true, loadedAt: Date.now(), ...(mins === undefined ? {} : { autoUnloadMinutes: mins }) };
    saveRegistry();
    scheduleAutoUnload(clean);
    return { ok: true, name: clean, loaded: true, engine: 'file', note: 'File model registered as loaded. Actual GPU memory is managed by your inference engine (Ollama/vLLM/ComfyUI).' };
  }
  await ollamaControl(clean, mins && mins > 0 ? `${mins}m` : -1);
  modelRegistry[clean] = { ...(modelRegistry[clean] || {}), name: clean, engine: 'ollama', format: 'ollama', loaded: true, loadedAt: Date.now(), ...(mins === undefined ? {} : { autoUnloadMinutes: mins }) };
  saveRegistry();
  scheduleAutoUnload(clean);
  return { ok: true, name: clean, loaded: true, engine: 'ollama' };
}
async function unloadModel(name) {
  const clean = String(name || '').trim();
  if (loadTimers.has(clean)) { clearTimeout(loadTimers.get(clean)); loadTimers.delete(clean); }
  if (modelRegistry[clean]) { modelRegistry[clean].loaded = false; delete modelRegistry[clean].loadedAt; saveRegistry(); }
  try { await ollamaControl(clean, 0); } catch { /* file models / offline engines need no call */ }
  return { ok: true, name: clean, loaded: false };
}
function sanitizeModelFilename(rawName) {
  const clean = String(rawName || '').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return clean && clean !== '.' && clean !== '..' ? clean : 'model.gguf';
}
async function validateDownloadUrl(raw) {
  let url;
  try { url = new URL(String(raw || '')); } catch { throw new HttpError(400, 'Enter a valid download URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new HttpError(400, 'Download URL must be a plain http(s) URL.');
  if (url.hostname === 'huggingface.co') url.pathname = url.pathname.replace('/blob/', '/resolve/');
  const origin = await safeBase(`${url.origin}${url.pathname}`);
  return `${origin}${url.search}`;
}
async function startDownload(rawUrl) {
  let current = await validateDownloadUrl(rawUrl);
  let url = new URL(current);
  let filename = 'model.gguf';
  try { filename = sanitizeModelFilename(decodeURIComponent(path.basename(url.pathname))); } catch { /* keep default */ }
  if (!MODEL_FILE_EXTS.has(path.extname(filename).toLowerCase())) throw new HttpError(400, 'Only .gguf, .safetensors, .bin, .pt, .pth or .onnx model files can be downloaded.');
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const dest = path.join(MODELS_DIR, filename);
  const partial = `${dest}.${Date.now()}.part`;
  const job = startJob('download', filename);
  (async () => {
    const stream = fs.createWriteStream(partial);
    try {
      let res = null;
      for (let hop = 0; hop <= 5; hop += 1) {
        res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(10 * 60 * 1000) });
        if (![301, 302, 303, 307, 308].includes(res.status)) break;
        const location = res.headers.get('location');
        if (!location) throw new Error('Download redirect had no destination.');
        if (hop === 5) throw new Error('Too many download redirects.');
        current = await validateDownloadUrl(new URL(location, current).href);
      }
      if (!res || !res.ok || !res.body) throw new Error(`Download failed (HTTP ${res?.status || 0}).`);
      const declared = Number(res.headers.get('content-length')) || 0;
      if (declared > MAX_DOWNLOAD_BYTES) throw new Error(`Model file exceeds the ${Math.round(MAX_DOWNLOAD_BYTES / 1048576)} MB download limit.`);
      job.total = declared || null;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        job.bytes += value.length;
        if (job.bytes > MAX_DOWNLOAD_BYTES) throw new Error(`Model file exceeds the ${Math.round(MAX_DOWNLOAD_BYTES / 1048576)} MB download limit.`);
        if (!stream.write(Buffer.from(value))) await new Promise(r => stream.once('drain', r));
        if (job.total) job.progress = Math.min(99, Math.round((job.bytes / job.total) * 100));
      }
      await new Promise((resolve, reject) => { stream.end(resolve); stream.on('error', reject); });
      fs.renameSync(partial, dest);
      const size = fs.statSync(dest).size;
      modelRegistry[filename] = { name: filename, file: filename, engine: 'file', format: path.extname(filename).slice(1).toLowerCase(), size, source: current, loaded: false, addedAt: Date.now() };
      saveRegistry();
      finishJob(job);
    } catch (error) {
      try { stream.destroy(); } catch { /* ignore */ }
      try { fs.unlinkSync(partial); } catch { /* ignore */ }
      finishJob(job, error);
    }
  })();
  return job;
}
async function startOllamaPull(model) {
  const clean = String(model || '').trim();
  if (!clean) throw new HttpError(400, 'Enter an Ollama model name (e.g. llama3.1:8b).');
  const job = startJob('ollama-pull', clean);
  (async () => {
    try {
      const res = await fetch(`${ENGINE_URLS.ollama}/api/pull`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: clean, stream: true }) });
      if (!res.ok || !res.body) throw new Error(`Ollama pull failed (HTTP ${res.status}). Is Ollama running?`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const consume = line => { try { const d = JSON.parse(line); if (d.total && d.completed) { job.total = d.total; job.bytes = d.completed; job.progress = Math.min(99, Math.round((d.completed / d.total) * 100)); } if (d.status) job.label = `${clean} â€” ${d.status}`; if (d.error) throw new Error(String(d.error)); } catch (e) { if (e.message && !e.message.startsWith('Unexpected')) throw e; } };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, idx).trim(); buffer = buffer.slice(idx + 1); if (line) consume(line); }
      }
      modelRegistry[clean] = { ...(modelRegistry[clean] || {}), name: clean, engine: 'ollama', format: 'ollama', loaded: false, addedAt: Date.now() };
      saveRegistry();
      finishJob(job);
    } catch (error) { finishJob(job, error); }
  })();
  return job;
}
function selfhostPublicSettings() {
  return { requireAuth: Boolean(selfhostSettings.requireAuth), autoSleep: Boolean(selfhostSettings.autoSleep), idleMinutes: Number(selfhostSettings.idleMinutes) || 30, autoUnloadMinutes: Number(selfhostSettings.autoUnloadMinutes) || 15 };
}
function sleepCountdownSec() {
  if (serverAsleep) return 0;
  if (!selfhostSettings.autoSleep) return null;
  return Math.max(0, Math.round((Math.max(1, Number(selfhostSettings.idleMinutes) || 30) * 60000 - (Date.now() - lastActivityAt)) / 1000));
}
async function handleSelfhostGet(req, res, url) {
  const pathName = url.pathname;
  if (pathName === '/api/selfhost/status') {
    if (!guardSelfhost(req, res, 'authed')) return;
    const engines = await engineStatus();
    return sendJson(res, 200, { ...engines, asleep: serverAsleep, sleptAt, lastActivityAt, sleepInSec: sleepCountdownSec(), settings: selfhostPublicSettings() });
  }
  if (pathName === '/api/selfhost/hardware') {
    if (!guardSelfhost(req, res, 'authed')) return;
    return sendJson(res, 200, await hardwareInfo());
  }
  if (pathName === '/api/selfhost/models') {
    if (!guardSelfhost(req, res, 'authed')) return;
    const ollama = await probeEngine('ollama');
    return sendJson(res, 200, { files: listLocalModelFiles(), ollamaModels: ollama.running ? ollama.models : [], ollamaRunning: ollama.running, engines: ENGINE_URLS });
  }
  if (pathName === '/api/selfhost/metrics') {
    if (!guardSelfhost(req, res, 'authed')) return;
    const runningJobs = [...jobs.values()].filter(j => j.status === 'running');
    return sendJson(res, 200, { activeGenerations, queue: { active: activeGenerations + runningJobs.length, pending: 0, runningJobs: runningJobs.length }, jobs: [...jobs.values()].slice(-12).reverse(), speeds: { tokensPerSec: genMetrics.lastTokensPerSec, lastChatSec: genMetrics.lastChatSec, lastImageSec: genMetrics.lastImageSec, lastVideoSec: genMetrics.lastVideoSec }, totalGenerations: genMetrics.total, lastAt: genMetrics.lastAt, asleep: serverAsleep, sleepInSec: sleepCountdownSec(), lastActivityAt });
  }
  if (pathName === '/api/selfhost/settings') {
    if (!guardSelfhost(req, res, 'authed')) return;
    return sendJson(res, 200, selfhostPublicSettings());
  }
  if (pathName === '/api/selfhost/keys') {
    const auth = currentAuth(req);
    if (authIsConfigured() && !auth) return sendJson(res, 401, { error: 'Authentication required.' });
    const visible = (!authIsConfigured() || auth?.role === 'admin') ? apiKeys : apiKeys.filter(k => k.ownerId && k.ownerId === auth.userId);
    return sendJson(res, 200, { keys: visible.map(k => ({ id: k.id, name: k.name, role: k.role, prefix: k.prefix, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt || null, revoked: Boolean(k.revoked) })) });
  }
  if (pathName === '/api/selfhost/auth/status') {
    const auth = currentAuth(req);
    const user = auth?.userId ? publicUser(findUserById(auth.userId)) : null;
    return sendJson(res, 200, { configured: authIsConfigured(), authenticated: Boolean(auth), role: auth?.role || null, via: auth?.via || null, requireAuth: Boolean(selfhostSettings.requireAuth), user, legacyAdmin: Boolean(auth?.legacy) });
  }
  return sendJson(res, 404, { error: 'Unknown self-host route.' });
}
async function handleSelfhostPost(req, res, url, body) {
  const pathName = url.pathname;
  if (pathName === '/api/selfhost/auth/setup') {
    if (rateLimit(req, res, 'setup', 5, 60 * 60 * 1000)) return;
    if (authIsConfigured()) return sendJson(res, 409, { error: 'Admin password is already configured.' });
    const password = String(body.password || '');
    if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    authRecord = { ...hashPassword(password), createdAt: Date.now() };
    writeJsonFile(AUTH_FILE, authRecord);
    startSession(req, res, { role: 'admin', legacy: true, userId: null, email: null });
    return sendJson(res, 200, { ok: true, authenticated: true, role: 'admin' });
  }
  if (pathName === '/api/selfhost/auth/login') {
    if (rateLimit(req, res, 'legacy-login', 20, 15 * 60 * 1000)) return;
    if (!authIsConfigured()) return sendJson(res, 400, { error: 'No admin password configured yet. Use setup first.' });
    if (!verifyPassword(String(body.password || ''), authRecord)) return sendJson(res, 401, { error: 'Incorrect password.' });
    startSession(req, res, { role: 'admin', legacy: true, userId: null, email: null });
    return sendJson(res, 200, { ok: true, authenticated: true, role: 'admin' });
  }
  if (pathName === '/api/selfhost/auth/logout') {
    clearRequestSessions(req, res);
    return sendJson(res, 200, { ok: true });
  }
  if (pathName === '/api/selfhost/wake') {
    if (!guardSelfhost(req, res, 'authed')) return;
    serverAsleep = false; sleptAt = null; touchActivity();
    return sendJson(res, 200, { ok: true, asleep: false });
  }
  if (pathName === '/api/selfhost/keys' || pathName === '/api/selfhost/keys/revoke') {
    const keyAuth = currentAuth(req);
    const isAdmin = !authIsConfigured() || keyAuth?.role === 'admin';
    if (authIsConfigured() && !keyAuth) return sendJson(res, 401, { error: 'Authentication required.' });
    if (keyAuth?.role === 'viewer') return sendJson(res, 403, { error: 'Viewer accounts cannot manage API keys.' });
    if (pathName === '/api/selfhost/keys') {
      const name = String(body.name || 'API key').slice(0, 80) || 'API key';
      let role = ['admin', 'user', 'viewer'].includes(body.role) ? body.role : 'user';
      if (!isAdmin && role === 'admin') role = 'user';
      const plaintext = `yant_${crypto.randomBytes(24).toString('hex')}`;
      const record = { id: `key-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`, name, role, prefix: plaintext.slice(0, 10) + 'â€¦', hash: crypto.createHash('sha256').update(plaintext).digest('hex'), createdAt: Date.now(), lastUsedAt: null, revoked: false, ownerId: keyAuth?.userId || null };
      apiKeys.push(record);
      saveApiKeys();
      return sendJson(res, 201, { ok: true, key: plaintext, record: { id: record.id, name: record.name, role: record.role, prefix: record.prefix, createdAt: record.createdAt } });
    }
    const record = apiKeys.find(k => k.id === String(body.id || ''));
    if (!record) return sendJson(res, 404, { error: 'Key not found.' });
    if (!isAdmin && record.ownerId !== keyAuth?.userId) return sendJson(res, 403, { error: 'You can only revoke your own API keys.' });
    record.revoked = true;
    saveApiKeys();
    return sendJson(res, 200, { ok: true, id: record.id });
  }
  if (!guardSelfhost(req, res, 'admin')) return;
  if (pathName === '/api/selfhost/download') { const job = await startDownload(body.url); return sendJson(res, 202, { ok: true, job }); }
  if (pathName === '/api/selfhost/models/pull') { const job = await startOllamaPull(body.model); return sendJson(res, 202, { ok: true, job }); }
  if (pathName === '/api/selfhost/models/load') { return sendJson(res, 200, await loadModel(body.name, body.autoUnloadMinutes)); }
  if (pathName === '/api/selfhost/models/unload') { return sendJson(res, 200, await unloadModel(body.name)); }
  if (pathName === '/api/selfhost/models/delete') {
    const name = String(body.name || '').trim();
    if (!name) return sendJson(res, 400, { error: 'Enter a model name.' });
    if (body.engine === 'ollama') {
      const res2 = await fetch(`${ENGINE_URLS.ollama}/api/delete`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => null);
      if (!res2 || !res2.ok) return sendJson(res, 502, { error: 'Ollama could not delete that model (is Ollama running?).' });
    } else {
      if (path.basename(name) !== name) return sendJson(res, 400, { error: 'Invalid model file name.' });
      const target = path.join(MODELS_DIR, name);
      if (!fs.existsSync(target)) return sendJson(res, 404, { error: 'Model file not found.' });
      if (loadTimers.has(name)) { clearTimeout(loadTimers.get(name)); loadTimers.delete(name); }
      fs.unlinkSync(target);
    }
    delete modelRegistry[name];
    saveRegistry();
    return sendJson(res, 200, { ok: true, name });
  }
  if (pathName === '/api/selfhost/engines/restart') {
    const name = String(body.name || '').toLowerCase();
    const commands = { ollama: process.env.YANTRA_RESTART_OLLAMA_CMD, vllm: process.env.YANTRA_RESTART_VLLM_CMD, comfyui: process.env.YANTRA_RESTART_COMFYUI_CMD };
    const command = commands[name];
    if (!ENGINE_URLS[name]) return sendJson(res, 400, { error: 'Unknown engine.' });
    if (!command) return sendJson(res, 501, { error: `No restart command configured for ${name}. Set YANTRA_RESTART_${name.toUpperCase()}_CMD on the server to enable one-click restart.` });
    const output = await new Promise(resolve => exec(command, { timeout: 20000 }, (error, stdout, stderr) => resolve({ error: error ? String(error.message || error) : null, stdout: String(stdout || '').slice(-800), stderr: String(stderr || '').slice(-800) })));
    return sendJson(res, output.error ? 502 : 200, { ok: !output.error, name, ...output });
  }
  if (pathName === '/api/selfhost/settings') {
    const next = { ...selfhostSettings };
    if (typeof body.requireAuth === 'boolean') {
      if (body.requireAuth && !authIsConfigured()) return sendJson(res, 400, { error: 'Set an admin password before requiring authentication.' });
      next.requireAuth = body.requireAuth;
    }
    if (typeof body.autoSleep === 'boolean') next.autoSleep = body.autoSleep;
    if (body.idleMinutes !== undefined) next.idleMinutes = Math.max(1, Math.min(1440, Number(body.idleMinutes) || 30));
    if (body.autoUnloadMinutes !== undefined) next.autoUnloadMinutes = Math.max(0, Math.min(1440, Number(body.autoUnloadMinutes) || 0));
    selfhostSettings = next;
    saveSelfhostSettings();
    return sendJson(res, 200, selfhostPublicSettings());
  }
  if (pathName === '/api/selfhost/sleep') {
    serverAsleep = true; sleptAt = Date.now();
    return sendJson(res, 200, { ok: true, asleep: true, sleptAt });
  }
  return sendJson(res, 404, { error: 'Unknown self-host route.' });
}
const CREDITS_FILE = process.env.YANTRA_CREDITS_FILE || dataPath('.yantra-credits.json');
const HOSTED_FILE = process.env.YANTRA_HOSTED_FILE || dataPath('.yantra-hosted.json');
const CREDIT_PACKAGES = [
  { id: 'starter', name: 'Starter', priceUsd: 5, credits: 500, bonusCredits: 0, blurb: 'Try it out' },
  { id: 'creator', name: 'Creator', priceUsd: 10, credits: 1100, bonusCredits: 100, blurb: 'Most popular' },
  { id: 'pro', name: 'Pro', priceUsd: 25, credits: 2750, bonusCredits: 250, blurb: 'For builders' },
  { id: 'studio', name: 'Studio', priceUsd: 50, credits: 6000, bonusCredits: 1000, blurb: 'Best value' },
  { id: 'scale', name: 'Scale', priceUsd: 100, credits: 13000, bonusCredits: 3000, blurb: 'Teams & heavy use' }
];
let hostedStore = readJsonFile(HOSTED_FILE, null);
if (!hostedStore || typeof hostedStore !== 'object') hostedStore = { providers: [], models: [] };
if (!Array.isArray(hostedStore.providers)) hostedStore.providers = [];
if (!Array.isArray(hostedStore.models)) hostedStore.models = [];
function saveHosted() { writeJsonFile(HOSTED_FILE, hostedStore); }
function normalizeHostedProvider(input, existing = {}) {
  const type = ['openai','anthropic','google'].includes(input.type) ? input.type : (existing.type || 'openai');
  const base = String(input.baseUrl ?? existing.baseUrl ?? '').trim().replace(/\/+$/, '');
  return {
    id: existing.id || `hp-${crypto.randomBytes(5).toString('hex')}`,
    name: String(input.name || existing.name || 'Provider').slice(0, 80),
    type,
    baseUrl: base,
    apiKey: String(input.apiKey ?? existing.apiKey ?? '').trim(),
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : (existing.enabled !== false),
    createdAt: existing.createdAt || Date.now()
  };
}
function normalizeHostedModel(input, existing = {}) {
  const kind = ['chat','image','video'].includes(input.kind) ? input.kind : (existing.kind || 'chat');
  const n = v => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.round(x * 10000) / 10000 : 0; };
  const pricing = input.pricing && typeof input.pricing === 'object' ? input.pricing : (existing.pricing || {});
  return {
    id: existing.id || `hm-${crypto.randomBytes(5).toString('hex')}`,
    name: String(input.name || existing.name || 'Model').slice(0, 100),
    modelId: String(input.modelId || existing.modelId || '').trim().slice(0, 200),
    providerId: String(input.providerId || existing.providerId || '').trim(),
    kind,
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : (existing.enabled !== false),
    description: String(input.description || existing.description || '').slice(0, 200),
    pricing: {
      creditsPer1kInputTokens: n(pricing.creditsPer1kInputTokens ?? existing.pricing?.creditsPer1kInputTokens),
      creditsPer1kOutputTokens: n(pricing.creditsPer1kOutputTokens ?? existing.pricing?.creditsPer1kOutputTokens),
      creditsPerImage: n(pricing.creditsPerImage ?? existing.pricing?.creditsPerImage),
      creditsPerSecond: n(pricing.creditsPerSecond ?? existing.pricing?.creditsPerSecond)
    },
    createdAt: existing.createdAt || Date.now()
  };
}
function hostedPublicCatalog() {
  const providers = hostedStore.providers.filter(p => p.enabled).map(p => ({ id: p.id, name: p.name, type: p.type }));
  const providerIds = new Set(providers.map(p => p.id));
  const models = hostedStore.models.filter(m => m.enabled && providerIds.has(m.providerId)).map(m => ({
    id: m.id, name: m.name, modelId: m.modelId, providerId: m.providerId, kind: m.kind, description: m.description, pricing: m.pricing,
    providerName: providers.find(p => p.id === m.providerId)?.name || ''
  }));
  return { providers, models };
}
function hostedModelById(id) { return hostedStore.models.find(m => m.id === id) || null; }
function hostedProviderById(id) { return hostedStore.providers.find(p => p.id === id) || null; }
function hostedProviderForModel(model) {
  const hp = hostedProviderById(model.providerId);
  if (!hp || !hp.enabled) throw new HttpError(400, 'Hosted provider is unavailable.');
  if (!hp.apiKey) throw new HttpError(503, 'Hosted provider is not configured by admin.');
  const base = hp.baseUrl || (hp.type === 'openai' ? 'https://api.openai.com/v1' : hp.type === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://generativelanguage.googleapis.com/v1beta');
  return { type: hp.type, base, models: [], custom: true, providerName: `YANTRA Hosted / ${hp.name}`, key: hp.apiKey, model: model.modelId, hosted: true, hostedModel: model, hostedProvider: hp };
}
function chargeHostedCredits(req, model, usage, meta = {}) {
  const key = creditAccountKey(req);
  const account = creditAccountFor(key);
  let credits = 0;
  if (model.kind === 'chat') {
    const inTok = Math.max(0, Number(usage?.input) || 0);
    const outTok = Math.max(0, Number(usage?.output) || 0);
    credits = Math.ceil((inTok / 1000) * (Number(model.pricing.creditsPer1kInputTokens) || 0) + (outTok / 1000) * (Number(model.pricing.creditsPer1kOutputTokens) || 0));
  } else if (model.kind === 'image') {
    credits = Math.ceil(Number(model.pricing.creditsPerImage) || 0) * Math.max(1, Number(meta.images) || 1);
  } else if (model.kind === 'video') {
    credits = Math.ceil((Number(meta.seconds) || 0) * (Number(model.pricing.creditsPerSecond) || 0));
    if (!credits) credits = Math.ceil(Number(model.pricing.creditsPerSecond) || 0); // minimum 1 second-equivalent if configured
  }
  credits = Math.max(0, credits);
  if (credits > 0) {
    if (account.balanceCredits < credits) throw new HttpError(402, `Not enough credits. This needs ${credits} credits but your balance is ${account.balanceCredits}. Buy credits or use your free trial balance.`);
    account.balanceCredits -= credits;
    account.transactions.push({ id: `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, type: 'usage', credits: -credits, amountUsd: credits / 100, balanceAfter: account.balanceCredits, label: String(meta.label || model.name).slice(0, 80), kind: model.kind, hostedModelId: model.id, at: Date.now() });
    saveCredits();
  }
  return { chargedCredits: credits, balanceCredits: account.balanceCredits, balanceUsd: Math.round(account.balanceCredits) / 100 };
}
const MCP_FILE = process.env.YANTRA_MCP_FILE || dataPath('.yantra-mcp-servers.json');
let mcpServers = readJsonFile(MCP_FILE, []);
if (!Array.isArray(mcpServers)) mcpServers = [];
function saveMcpServers() { writeJsonFile(MCP_FILE, mcpServers); }
const mcpConnections = new Map();
function mcpRec(id) { return mcpServers.find(s => s.id === id); }
function mcpConn(id) {
  if (!mcpConnections.has(id)) mcpConnections.set(id, { id, status: 'disconnected', proc: null, pending: new Map(), buffer: '', seq: 0, tools: [], resources: [], prompts: [], serverInfo: null, protocolVersion: null, sessionId: null, lastError: null, connectedAt: null, restartAttempts: 0, stderrTail: '' });
  return mcpConnections.get(id);
}
const MCP_SECRET_MASK = '••••••••';
function maskSecretMap(map) { const out = {}; for (const key of Object.keys(map || {})) out[key] = MCP_SECRET_MASK; return out; }
function mergeSecretMap(input, existing) {
  const out = { ...(existing || {}) };
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const [key, raw] of Object.entries(input)) {
      if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,80}$/.test(key)) continue;
      const value = String(raw ?? '').slice(0, 8192);
      if (value === MCP_SECRET_MASK) continue;
      if (value === '') delete out[key]; else out[key] = value;
    }
  }
  return out;
}
function mcpPublic(rec) {
  const conn = mcpConn(rec.id);
  return { ...rec, env: maskSecretMap(rec.env), headers: maskSecretMap(rec.headers), status: conn.status, connected: conn.status === 'connected', tools: conn.tools, resources: conn.resources, prompts: conn.prompts, serverInfo: conn.serverInfo, protocolVersion: conn.protocolVersion, lastError: conn.lastError, connectedAt: conn.connectedAt };
}
function normalizeMcpServer(input, existing = {}) {
  return {
    ...existing,
    id: existing.id || `mcp-${crypto.randomBytes(6).toString('hex')}`,
    name: String(input.name || existing.name || 'MCP server').slice(0, 80),
    transport: input.transport === 'http' ? 'http' : 'stdio',
    command: String(input.command ?? existing.command ?? '').trim(),
    args: Array.isArray(input.args) ? input.args.map(String) : String(input.args ?? existing.args?.join('\n') ?? '').split('\n').map(s => s.trim()).filter(Boolean),
    env: mergeSecretMap(input.env, existing.env),
    cwd: String(input.cwd ?? existing.cwd ?? '').trim(),
    url: String(input.url ?? existing.url ?? '').trim().replace(/\/+$/, ''),
    headers: mergeSecretMap(input.headers, existing.headers),
    timeoutSec: Math.max(5, Math.min(600, Number(input.timeoutSec ?? existing.timeoutSec) || 30)),
    approval: ['auto', 'ask', 'block'].includes(input.approval) ? input.approval : (existing.approval || 'ask'),
    autoStart: Boolean(input.autoStart),
    autoRestart: Boolean(input.autoRestart),
    toolsAllow: Array.isArray(input.toolsAllow) ? input.toolsAllow.map(String) : [],
    toolsDeny: Array.isArray(input.toolsDeny) ? input.toolsDeny.map(String) : [],
    createdAt: existing.createdAt || Date.now()
  };
}
function mcpWrite(conn, payload) { if (conn.proc?.stdin && !conn.proc.stdin.destroyed) conn.proc.stdin.write(JSON.stringify(payload) + '\n'); }
async function mcpHttpRpc(conn, payload, timeoutMs) {
  const rec = mcpRec(conn.id);
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(rec?.headers || {}), ...(conn.sessionId ? { 'mcp-session-id': conn.sessionId } : {}), ...(conn.protocolVersion ? { 'mcp-protocol-version': conn.protocolVersion } : {}) };
  const limit = Math.max(1000, Math.min((rec.timeoutSec || 30) * 1000, Number(timeoutMs) || (rec.timeoutSec || 30) * 1000));
  let res;
  try { res = await fetch(rec.url, { method: 'POST', headers, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(limit) }); }
  catch (error) { throw new Error(`MCP HTTP request failed: ${error.name === 'TimeoutError' ? `timed out after ${Math.round(limit / 1000)}s` : error.message}`); }
  const sid = res.headers.get('mcp-session-id');
  if (sid) conn.sessionId = sid;
  const declared = Number(res.headers.get('content-length')) || 0;
  if (declared > 4 * 1024 * 1024) throw new Error('MCP HTTP response exceeded the 4 MB limit.');
  const text = await res.text();
  if (Buffer.byteLength(text) > 4 * 1024 * 1024) throw new Error('MCP HTTP response exceeded the 4 MB limit.');
  if (res.status === 202) return null;
  if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${text.slice(0, 200)}`);
  let parsed = null;
  if (text.trim()) {
    if (String(res.headers.get('content-type') || '').includes('text/event-stream')) {
      const lines = text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).filter(Boolean);
      for (const line of lines) { try { const d = JSON.parse(line); if (!payload.id || d.id === payload.id) parsed = d; } catch { /* skip */ } }
      if (!parsed && lines.length) { try { parsed = JSON.parse(lines[lines.length - 1]); } catch { /* skip */ } }
    } else {
      try { parsed = JSON.parse(text); } catch { throw new Error('MCP HTTP returned a non-JSON response.'); }
    }
  }
  if (parsed?.error) throw new Error(`MCP error ${parsed.error.code}: ${parsed.error.message}`);
  return parsed?.result ?? null;
}
function mcpRequest(conn, method, params = {}, timeoutMs) {
  const rec = mcpRec(conn.id);
  const id = ++conn.seq;
  if (rec?.transport === 'http') return mcpHttpRpc(conn, { jsonrpc: '2.0', id, method, params }, timeoutMs);
  return new Promise((resolve, reject) => {
    if (!conn.proc) return reject(new Error('MCP server is not connected.'));
    const limit = timeoutMs || ((rec?.timeoutSec || 30) * 1000);
    const timer = setTimeout(() => { conn.pending.delete(id); reject(new Error(`MCP ${method} timed out.`)); }, limit);
    conn.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    mcpWrite(conn, { jsonrpc: '2.0', id, method, params });
  });
}
async function mcpNotify(conn, method, params = {}) {
  const rec = mcpRec(conn.id);
  if (rec?.transport === 'http') { try { await mcpHttpRpc(conn, { jsonrpc: '2.0', method, params }); } catch { /* notifications are fire-and-forget */ } return; }
  mcpWrite(conn, { jsonrpc: '2.0', method, params });
}
function mcpHandleData(conn, chunk) {
  conn.buffer += chunk.toString('utf8');
  let idx;
  while ((idx = conn.buffer.indexOf('\n')) >= 0) {
    const line = conn.buffer.slice(0, idx).trim();
    conn.buffer = conn.buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.method && msg.id !== undefined) {
      if (msg.method === 'ping') mcpWrite(conn, { jsonrpc: '2.0', id: msg.id, result: {} });
      else if (msg.method === 'roots/list') mcpWrite(conn, { jsonrpc: '2.0', id: msg.id, result: { roots: [] } });
      else mcpWrite(conn, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Client does not support ${msg.method}.` } });
      continue;
    }
    if (msg.id !== undefined && conn.pending.has(msg.id)) {
      const pending = conn.pending.get(msg.id);
      conn.pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
      else pending.resolve(msg.result);
    }
  }
}
async function mcpListAll(conn, method) {
  const key = method.split('/')[0];
  const out = [];
  let cursor = null;
  for (let page = 0; page < 20; page += 1) {
    const result = await mcpRequest(conn, method, cursor ? { cursor } : {});
    out.push(...(result?.[key] || []));
    cursor = result?.nextCursor;
    if (!cursor) break;
  }
  return out;
}
function spawnMcpStdio(rec) {
  const opts = { cwd: rec.cwd || undefined, env: { ...process.env, ...(rec.env || {}) }, stdio: ['pipe', 'pipe', 'pipe'] };
  if (process.platform === 'win32') {
    // npm/pnpm shims (npx.cmd etc.) cannot be spawned without a shell on modern Node.
    const quote = value => {
      const text = String(value);
      return /[\s"&|<>^%()]/.test(text) ? `"${text.replace(/"/g, '\\"')}"` : text;
    };
    const line = [rec.command, ...(rec.args || [])].map(quote).join(' ');
    return spawn(line, [], { ...opts, shell: true });
  }
  return spawn(rec.command, rec.args || [], opts);
}
async function connectMcpServer(id) {
  const rec = mcpRec(id);
  if (!rec) throw new HttpError(404, 'MCP server not found.');
  const conn = mcpConn(id);
  if (conn.status === 'connected') return mcpPublic(rec);
  conn.status = 'connecting';
  conn.lastError = null;
  try {
    if (rec.transport === 'http') rec.url = await validateDownloadUrl(rec.url);
    if (rec.transport === 'stdio') {
      if (!rec.command) throw new Error('No command configured for this MCP server.');
      const proc = spawnMcpStdio(rec);
      conn.proc = proc;
      conn.buffer = '';
      proc.stdout.on('data', chunk => mcpHandleData(conn, chunk));
      proc.stderr.on('data', chunk => { conn.stderrTail = String(conn.stderrTail + chunk.toString('utf8')).slice(-2000); });
      proc.on('error', error => { conn.lastError = String(error.message || error).slice(0, 400); });
      proc.on('exit', code => {
        if (conn.proc !== proc) return;
        const wasConnected = conn.status === 'connected';
        conn.proc = null;
        conn.status = 'disconnected';
        conn.sessionId = null;
        for (const [, pending] of conn.pending) pending.reject(new Error('MCP server process exited.'));
        conn.pending.clear();
        if (wasConnected && rec.autoRestart && conn.restartAttempts < 5) {
          conn.restartAttempts += 1;
          conn.lastError = `Process exited (code ${code}). Restarting (${conn.restartAttempts}/5)â€¦`;
          setTimeout(() => connectMcpServer(id).catch(() => {}), 1500);
        }
      });
    }
    const init = await mcpRequest(conn, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'yantra', version: '1.0.0' } }, 45000);
    conn.protocolVersion = init?.protocolVersion || null;
    conn.serverInfo = init?.serverInfo || null;
    await mcpNotify(conn, 'notifications/initialized', {});
    conn.tools = await mcpListAll(conn, 'tools/list').catch(() => []);
    conn.resources = await mcpListAll(conn, 'resources/list').catch(() => []);
    conn.prompts = await mcpListAll(conn, 'prompts/list').catch(() => []);
    conn.status = 'connected';
    conn.connectedAt = Date.now();
    conn.restartAttempts = 0;
    conn.lastError = null;
    return mcpPublic(rec);
  } catch (error) {
    conn.status = 'error';
    conn.lastError = String(error.message || error).slice(0, 400) + (conn.stderrTail ? ` | stderr: ${conn.stderrTail.trim().slice(-300)}` : '');
    if (conn.proc) { try { conn.proc.kill(); } catch { /* ignore */ } conn.proc = null; }
    throw error instanceof HttpError ? error : new HttpError(502, conn.lastError || String(error.message || error));
  }
}
function disconnectMcpServer(id) {
  const conn = mcpConn(id);
  conn.restartAttempts = 0;
  if (conn.proc) { const proc = conn.proc; conn.proc = null; try { proc.kill(); } catch { /* ignore */ } }
  for (const [, pending] of conn.pending) pending.reject(new Error('MCP server disconnected.'));
  conn.pending.clear();
  conn.status = 'disconnected';
  conn.sessionId = null;
  const rec = mcpRec(id);
  return rec ? mcpPublic(rec) : null;
}
async function callMcpTool(serverId, tool, args, timeoutMs) {
  if (!mcpRec(serverId)) throw new HttpError(404, 'MCP server not found.');
  const conn = mcpConn(serverId);
  if (conn.status !== 'connected') throw new HttpError(409, 'MCP server is not connected. Connect it first.');
  return mcpRequest(conn, 'tools/call', { name: tool, arguments: args || {} }, timeoutMs);
}
const mcpApprovals = new Map();
let mcpApprovalSeq = 0;
function requestMcpApproval(entry, args) {
  return new Promise(resolve => {
    const id = `appr-${++mcpApprovalSeq}-${Date.now().toString(36)}`;
    mcpApprovals.set(id, { id, serverId: entry.serverId, serverName: entry.serverName, tool: entry.tool, args, createdAt: Date.now(), resolve });
    setTimeout(() => { if (mcpApprovals.delete(id)) resolve('deny'); }, 120000);
  });
}
function cleanToolSchema(schema) {
  const out = { ...(schema && typeof schema === 'object' ? schema : { type: 'object', properties: {} }) };
  delete out.$schema;
  delete out.$id;
  delete out.title;
  if (out.type === undefined) out.type = 'object';
  if (out.type === 'object' && !out.properties) out.properties = {};
  return out;
}
function resolveMcpTools(body) {
  const requested = Array.isArray(body?.mcpTools) ? body.mcpTools : [];
  const entries = [];
  requested.slice(0, 32).forEach((item, i) => {
    const rec = mcpRec(item.serverId);
    if (!rec) return;
    const conn = mcpConn(rec.id);
    if (conn.status !== 'connected') return;
    const toolName = String(item.tool || '');
    const tool = (conn.tools || []).find(t => t.name === toolName);
    if (!tool) return;
    if (rec.approval === 'block') return;
    if (Array.isArray(rec.toolsDeny) && rec.toolsDeny.includes(toolName)) return;
    if (Array.isArray(rec.toolsAllow) && rec.toolsAllow.length && !rec.toolsAllow.includes(toolName)) return;
    entries.push({ callName: `mcp_${i}`, serverId: rec.id, serverName: rec.name, tool: toolName, description: String(tool.description || '').slice(0, 1024), inputSchema: cleanToolSchema(tool.inputSchema), approval: rec.approval || 'ask' });
  });
  return entries;
}
function mcpResultText(result) {
  const content = result?.content;
  if (Array.isArray(content)) return content.map(p => p.type === 'text' ? p.text : p.type === 'image' ? `[image: ${p.mimeType || 'binary'}]` : `[${p.type || 'output'}]`).join('\n').slice(0, 12000) || '(empty result)';
  if (result?.structuredContent) return JSON.stringify(result.structuredContent).slice(0, 12000);
  return JSON.stringify(result ?? {}).slice(0, 12000);
}
async function executeMcpTool(entry, args, opts = {}) {
  if (entry.approval === 'ask') {
    const decision = await requestMcpApproval(entry, args);
    if (decision !== 'allow') return '[Tool call denied by the user.]';
  }
  const rec = mcpRec(entry.serverId);
  const baseLimit = Math.min((rec?.timeoutSec || 30) * 1000, MCP_TOOL_TIMEOUT_MS);
  const remaining = opts.deadline ? opts.deadline - Date.now() : baseLimit;
  const limit = Math.max(1000, Math.min(baseLimit, remaining));
  try { return mcpResultText(await callMcpTool(entry.serverId, entry.tool, args || {}, limit)); }
  catch (error) {
    const message = /timeout|timed out|aborted/i.test(String(error.message || '')) ? `timed out after ${Math.round(limit / 1000)}s` : (error.message || error);
    return `Error calling MCP tool ${entry.tool}: ${message}`;
  }
}
async function handleMcpGet(req, res, url) {
  if (url.pathname === '/api/mcp/servers') {
    if (!guardSelfhost(req, res, 'authed')) return;
    return sendJson(res, 200, { servers: mcpServers.map(mcpPublic) });
  }
  if (url.pathname === '/api/mcp/approvals') {
    if (!guardSelfhost(req, res, 'authed')) return;
    return sendJson(res, 200, { approvals: [...mcpApprovals.values()].map(({ resolve, ...rest }) => rest) });
  }
  return sendJson(res, 404, { error: 'Unknown MCP route.' });
}
async function handleMcpPost(req, res, url, body) {
  const pathName = url.pathname;
  if (pathName === '/api/mcp/approvals/decide') {
    if (!guardSelfhost(req, res, 'admin')) return;
    const record = mcpApprovals.get(String(body.id || ''));
    if (!record) return sendJson(res, 404, { error: 'Approval request not found (it may have expired).' });
    mcpApprovals.delete(record.id);
    record.resolve(body.allow ? 'allow' : 'deny');
    return sendJson(res, 200, { ok: true, id: record.id });
  }
  if (!guardSelfhost(req, res, 'admin')) return;
  if (pathName === '/api/mcp/servers') {
    const existing = body.id ? mcpRec(body.id) : null;
    const rec = normalizeMcpServer(body, existing || {});
    if (rec.transport === 'stdio' && !rec.command) return sendJson(res, 400, { error: 'Enter a command for stdio servers (e.g. npx -y @modelcontextprotocol/server-filesystem).' });
    if (rec.transport === 'http') {
      try { rec.url = await validateDownloadUrl(rec.url); } catch (error) { return sendJson(res, error.status || 400, { error: error.message }); }
    }
    if (existing) { if (mcpConn(existing.id).status === 'connected') disconnectMcpServer(existing.id); Object.assign(existing, rec); }
    else mcpServers.push(rec);
    saveMcpServers();
    return sendJson(res, 200, { server: mcpPublic(mcpRec(rec.id)) });
  }
  if (pathName === '/api/mcp/servers/remove') {
    const id = String(body.id || '');
    disconnectMcpServer(id);
    mcpServers = mcpServers.filter(s => s.id !== id);
    mcpConnections.delete(id);
    saveMcpServers();
    return sendJson(res, 200, { ok: true, id });
  }
  if (pathName === '/api/mcp/connect') return sendJson(res, 200, { server: await connectMcpServer(body.id) });
  if (pathName === '/api/mcp/disconnect') return sendJson(res, 200, { server: disconnectMcpServer(body.id) });
  if (pathName === '/api/mcp/call') {
    const rec = mcpRec(body.serverId);
    if (!rec) return sendJson(res, 404, { error: 'MCP server not found.' });
    if (rec.approval === 'block') return sendJson(res, 403, { error: 'This server is set to block tool calls.' });
    if (rec.approval === 'ask' && req.headers['x-yantra-approved'] !== '1') {
      const decision = await requestMcpApproval({ serverId: rec.id, serverName: rec.name, tool: String(body.tool || '') }, body.args || {});
      if (decision !== 'allow') return sendJson(res, 403, { error: 'Tool call was not approved.' });
    }
    const result = await callMcpTool(body.serverId, String(body.tool || ''), body.args || {});
    return sendJson(res, 200, { result, text: mcpResultText(result) });
  }
  if (pathName === '/api/mcp/resources/read') {
    const conn = mcpConn(body.serverId);
    if (conn.status !== 'connected') return sendJson(res, 409, { error: 'MCP server is not connected.' });
    return sendJson(res, 200, { result: await mcpRequest(conn, 'resources/read', { uri: String(body.uri || '') }) });
  }
  if (pathName === '/api/mcp/prompts/get') {
    const conn = mcpConn(body.serverId);
    if (conn.status !== 'connected') return sendJson(res, 409, { error: 'MCP server is not connected.' });
    return sendJson(res, 200, { result: await mcpRequest(conn, 'prompts/get', { name: String(body.name || ''), arguments: body.arguments || {} }) });
  }
  return sendJson(res, 404, { error: 'Unknown MCP route.' });
}
const MCP_SELF_TOOLS = [
  { name: 'yantra_health', description: 'Check YANTRA health, sleep state, and connected MCP servers.', inputSchema: { type: 'object', properties: {} } },
  { name: 'yantra_engines', description: 'Probe local inference engines (Ollama, vLLM, ComfyUI) and list their models.', inputSchema: { type: 'object', properties: {} } },
  { name: 'yantra_hardware', description: 'Report GPU (via nvidia-smi), system RAM, disk, and models folder usage.', inputSchema: { type: 'object', properties: {} } },
  { name: 'yantra_list_models', description: 'List local model files and Ollama models known to YANTRA.', inputSchema: { type: 'object', properties: {} } },
  { name: 'yantra_load_model', description: 'Load a local file model (registers it) or an Ollama model (loads it into memory).', inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Model file name or Ollama model name' } }, required: ['name'] } },
  { name: 'yantra_unload_model', description: 'Unload a model previously loaded through YANTRA.', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } }
];
async function callMcpSelfTool(name, args) {
  if (name === 'yantra_health') return { asleep: serverAsleep, engines: Object.keys(ENGINE_URLS), mcpServers: mcpServers.length, connectedMcp: mcpServers.filter(s => mcpConn(s.id).status === 'connected').map(s => s.name), at: new Date().toISOString() };
  if (name === 'yantra_engines') return engineStatus();
  if (name === 'yantra_hardware') return hardwareInfo();
  if (name === 'yantra_list_models') { const ollama = await probeEngine('ollama'); return { files: listLocalModelFiles(), ollamaModels: ollama.running ? ollama.models : [], ollamaRunning: ollama.running }; }
  if (name === 'yantra_load_model') return loadModel(args.name);
  if (name === 'yantra_unload_model') return unloadModel(args.name);
  throw new Error(`Unknown tool ${name}.`);
}
function runMcpStdioServer() {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', async chunk => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      let reply = null;
      try {
        if (msg.method === 'initialize') reply = { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'yantra', version: '1.0.0' } } };
        else if (msg.method === 'ping') reply = { jsonrpc: '2.0', id: msg.id, result: {} };
        else if (msg.method === 'tools/list') reply = { jsonrpc: '2.0', id: msg.id, result: { tools: MCP_SELF_TOOLS } };
        else if (msg.method === 'tools/call') {
          const out = await callMcpSelfTool(msg.params?.name, msg.params?.arguments || {});
          reply = { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out } };
        } else if (msg.id !== undefined) reply = { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not supported: ${msg.method}` } };
      } catch (error) {
        if (msg.id !== undefined) reply = { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `Error: ${error.message || error}` }], isError: true } };
      }
      if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
    }
  });
}
function emptyCreditsAccount() { return { balanceCredits: 0, transactions: [] }; }
function welcomeCreditsAccount() { return { balanceCredits: 50, transactions: [{ id: `txn-${Date.now()}`, type: 'welcome', credits: 50, amountUsd: 0, balanceAfter: 50, label: 'Welcome credits (signup)', at: Date.now() }] }; }
let creditsStore = readJsonFile(CREDITS_FILE, null);
if (!creditsStore || typeof creditsStore !== 'object' || !creditsStore.accounts || typeof creditsStore.accounts !== 'object') {
  const legacy = creditsStore && typeof creditsStore.balanceCredits === 'number' && Array.isArray(creditsStore.transactions) ? { balanceCredits: creditsStore.balanceCredits, transactions: creditsStore.transactions } : emptyCreditsAccount();
  creditsStore = { accounts: { local: legacy } };
  writeJsonFile(CREDITS_FILE, creditsStore);
}
function saveCredits() { writeJsonFile(CREDITS_FILE, creditsStore); }
function creditAccountFor(key) {
  if (!creditsStore.accounts[key]) { creditsStore.accounts[key] = emptyCreditsAccount(); saveCredits(); }
  return creditsStore.accounts[key];
}
function creditAccountKey(req) {
  const auth = currentAuth(req);
  if (auth?.userId) return `user:${auth.userId}`;
  if (auth?.keyId) return `key:${auth.keyId}`;
  return 'local';
}
function creditPublic(key) {
  const acc = creditAccountFor(key);
  return { balanceCredits: acc.balanceCredits, balanceUsd: Math.round(acc.balanceCredits) / 100, packages: CREDIT_PACKAGES, transactions: [...acc.transactions].slice(-30).reverse() };
}
async function handleCreditsGet(req, res, url) {
  if (url.pathname === '/api/credits/account') {
    if (!guardSelfhost(req, res, 'authed')) return;
    return sendJson(res, 200, creditPublic(creditAccountKey(req)));
  }
  return sendJson(res, 404, { error: 'Unknown credits route.' });
}
async function handleHostedGet(req, res, url) {
  if (url.pathname === '/api/hosted/catalog') {
    return sendJson(res, 200, hostedPublicCatalog());
  }
  return sendJson(res, 404, { error: 'Unknown hosted route.' });
}
async function handleHostedPost(req, res, url, body) {
  // reserved for future hosted actions
  return sendJson(res, 404, { error: 'Unknown hosted route.' });
}
async function handleCreditsPost(req, res, url, body) {
  const pathName = url.pathname;
  const key = creditAccountKey(req);
  const account = creditAccountFor(key);
  if (pathName === '/api/credits/purchase') {
    if (!guardSelfhost(req, res, 'authed')) return;
    const pack = CREDIT_PACKAGES.find(p => p.id === String(body.packageId || ''));
    if (!pack) return sendJson(res, 400, { error: 'Unknown credit package.' });
    const last4 = String(body.paymentLast4 || '').replace(/\D/g, '').slice(-4);
    account.balanceCredits += pack.credits;
    account.transactions.push({ id: `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, type: 'purchase', credits: pack.credits, amountUsd: pack.priceUsd, balanceAfter: account.balanceCredits, label: `${pack.name} pack`, packageId: pack.id, ...(last4 ? { paymentLast4: last4 } : {}), at: Date.now() });
    saveCredits();
    return sendJson(res, 200, { ok: true, ...creditPublic(key) });
  }
  if (pathName === '/api/credits/usage') {
    if (!guardSelfhost(req, res, 'authed')) return;
    const amountUsd = Math.max(0, Number(body.amountUsd) || 0);
    const requested = Math.ceil(amountUsd * 100);
    if (!requested) return sendJson(res, 200, { ok: true, ...creditPublic(key) });
    const deducted = Math.min(requested, account.balanceCredits);
    account.balanceCredits -= deducted;
    account.transactions.push({ id: `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, type: 'usage', credits: -deducted, amountUsd, balanceAfter: account.balanceCredits, label: String(body.label || body.kind || 'usage').slice(0, 80), kind: String(body.kind || 'chat').slice(0, 40), at: Date.now() });
    saveCredits();
    return sendJson(res, 200, { ok: true, requestedCredits: requested, chargedCredits: deducted, ...creditPublic(key) });
  }
  return sendJson(res, 404, { error: 'Unknown credits route.' });
}
function validateAccountEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim()); }
function revokeUserSessions(userId) { let changed = false; for (const [key, session] of [...adminSessions.entries()]) if (session.userId === userId) { adminSessions.delete(key); changed = true; } if (changed) saveSessions(); }
async function handleAuthGet(req, res, url) {
  if (url.pathname === '/api/auth/me') {
    const auth = currentAuth(req);
    const user = auth?.userId ? publicUser(findUserById(auth.userId)) : null;
    return sendJson(res, 200, { authenticated: Boolean(auth), role: auth?.role || null, via: auth?.via || null, legacyAdmin: Boolean(auth?.legacy), configured: authIsConfigured(), user });
  }
  if (url.pathname === '/api/auth/sessions') {
    const auth = currentAuth(req);
    if (!auth) return sendJson(res, 401, { error: 'Authentication required.' });
    const mine = [...adminSessions.entries()].filter(([, s]) => auth.legacy ? Boolean(s.legacy) : s.userId === auth.userId).map(([key, s]) => ({ id: key.slice(0, 12), createdAt: s.createdAt, ip: s.ip || '', ua: s.ua || '', current: key === auth.sessionToken }));
    return sendJson(res, 200, { sessions: mine });
  }
  return sendJson(res, 404, { error: 'Unknown auth route.' });
}
async function handleAuthPost(req, res, url, body) {
  const pathName = url.pathname;
  if (pathName === '/api/auth/signup') {
    if (rateLimit(req, res, 'signup', 10, 60 * 60 * 1000)) return;
    const name = String(body.name || '').trim().slice(0, 80);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!name) return sendJson(res, 400, { error: 'Enter your name.' });
    if (!validateAccountEmail(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
    if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    if (findUserByEmail(email)) return sendJson(res, 409, { error: 'An account with this email already exists. Log in instead.' });
    const legacyConfigured = Boolean(authRecord && authRecord.hash);
    const user = createUserRecord({ name, email, password, role: users.length === 0 && !legacyConfigured ? 'admin' : 'user' });
    user.lastLoginAt = Date.now();
    saveUsers();
    const acc = creditAccountFor(`user:${user.id}`);
    if (acc.balanceCredits === 0 && !acc.transactions.some(t => t.type === 'welcome')) {
      acc.balanceCredits = 50;
      acc.transactions.push({ id: `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, type: 'welcome', credits: 50, amountUsd: 0, balanceAfter: 50, label: 'Welcome credits (signup)', at: Date.now() });
      saveCredits();
    }
    startSession(req, res, { userId: user.id, email: user.email, role: user.role, legacy: false });
    return sendJson(res, 201, { ok: true, user: publicUser(user) });
  }
  if (pathName === '/api/auth/login') {
    if (rateLimit(req, res, 'login', 20, 15 * 60 * 1000)) return;
    const user = findUserByEmail(body.email);
    if (!user || user.status !== 'active' || !verifyPassword(String(body.password || ''), user)) return sendJson(res, 401, { error: 'Invalid email or password.' });
    user.lastLoginAt = Date.now();
    saveUsers();
    startSession(req, res, { userId: user.id, email: user.email, role: user.role, legacy: false });
    return sendJson(res, 200, { ok: true, user: publicUser(user) });
  }
  if (pathName === '/api/auth/logout') { clearRequestSessions(req, res); return sendJson(res, 200, { ok: true }); }
  if (pathName === '/api/auth/forgot-password') {
    if (rateLimit(req, res, 'forgot', 10, 60 * 60 * 1000)) return;
    const user = findUserByEmail(body.email);
    if (user && user.status === 'active') {
      const token = crypto.randomBytes(24).toString('hex');
      user.resetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
      user.resetTokenExpiresAt = Date.now() + 3600000;
      saveUsers();
      if (process.env.YANTRA_DEV_RESET_TOKEN === '1') return sendJson(res, 200, { ok: true, devResetToken: token });
    }
    return sendJson(res, 200, { ok: true });
  }
  if (pathName === '/api/auth/reset-password') {
    if (rateLimit(req, res, 'reset', 10, 60 * 60 * 1000)) return;
    const hash = crypto.createHash('sha256').update(String(body.token || '')).digest('hex');
    const user = users.find(u => u.resetTokenHash === hash && u.resetTokenExpiresAt > Date.now());
    if (!user) return sendJson(res, 400, { error: 'Reset link is invalid or expired. Request a new one.' });
    const password = String(body.newPassword || '');
    if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    Object.assign(user, hashPassword(password));
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    saveUsers();
    revokeUserSessions(user.id);
    return sendJson(res, 200, { ok: true });
  }
  const auth = currentAuth(req);
  if (!auth?.userId) return sendJson(res, 401, { error: 'Authentication required.' });
  const me = findUserById(auth.userId);
  if (!me) return sendJson(res, 401, { error: 'Account no longer exists.' });
  if (pathName === '/api/auth/update-profile') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return sendJson(res, 400, { error: 'Enter your name.' });
    me.name = name;
    saveUsers();
    return sendJson(res, 200, { ok: true, user: publicUser(me) });
  }
  if (pathName === '/api/auth/change-password') {
    if (!verifyPassword(String(body.currentPassword || ''), me)) return sendJson(res, 401, { error: 'Current password is incorrect.' });
    const password = String(body.newPassword || '');
    if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    Object.assign(me, hashPassword(password));
    saveUsers();
    revokeUserSessions(me.id);
    startSession(req, res, { userId: me.id, email: me.email, role: me.role, legacy: false });
    return sendJson(res, 200, { ok: true });
  }
  if (pathName === '/api/auth/delete-account') {
    if (!verifyPassword(String(body.password || ''), me)) return sendJson(res, 401, { error: 'Incorrect password.' });
    if (me.role === 'admin' && users.filter(u => u.role === 'admin' && u.status === 'active').length <= 1) return sendJson(res, 400, { error: 'You are the last admin. Promote another user first.' });
    users = users.filter(u => u.id !== me.id);
    saveUsers();
    delete creditsStore.accounts[`user:${me.id}`];
    saveCredits();
    revokeUserSessions(me.id);
    clearRequestSessions(req, res);
    return sendJson(res, 200, { ok: true });
  }
  if (pathName === '/api/auth/sessions/revoke') {
    const prefix = String(body.id || '');
    let changed = false;
    for (const [key, session] of [...adminSessions.entries()]) if (key.startsWith(prefix) && session.userId === auth.userId) { adminSessions.delete(key); changed = true; }
    if (changed) saveSessions();
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { error: 'Unknown auth route.' });
}
async function handleAdminGet(req, res, url) {
  if (url.pathname === '/api/admin/users') {
    if (!guardAdminUser(req, res)) return;
    const now = Date.now();
    const stats = { totalUsers: users.length, admins: users.filter(u => u.role === 'admin').length, activeUsers: users.filter(u => u.status === 'active').length, signups7d: users.filter(u => now - u.createdAt < 7 * 86400000).length, creditsOutstanding: users.reduce((n, u) => n + creditAccountFor(`user:${u.id}`).balanceCredits, 0), activeSessions: adminSessions.size };
    return sendJson(res, 200, { users: users.map(publicUser), stats });
  }
  if (url.pathname === '/api/admin/hosted') {
    if (!guardAdminUser(req, res)) return;
    return sendJson(res, 200, { providers: hostedStore.providers.map(p => ({ ...p, apiKey: p.apiKey ? `****${p.apiKey.slice(-4)}` : '', hasKey: Boolean(p.apiKey) })), models: hostedStore.models });
  }
  return sendJson(res, 404, { error: 'Unknown admin route.' });
}
async function handleAdminPost(req, res, url, body) {
  if (!guardAdminUser(req, res)) return;
  const pathName = url.pathname;
  if (pathName === '/api/admin/hosted/providers') {
    const provider = normalizeHostedProvider(body || {});
    if (!provider.name) return sendJson(res, 400, { error: 'Provider name is required.' });
    hostedStore.providers.push(provider); saveHosted();
    return sendJson(res, 201, { ok: true, provider: { ...provider, apiKey: provider.apiKey ? `****${provider.apiKey.slice(-4)}` : '', hasKey: Boolean(provider.apiKey) } });
  }
  if (pathName === '/api/admin/hosted/providers/update') {
    const existing = hostedStore.providers.find(p => p.id === body.id);
    if (!existing) return sendJson(res, 404, { error: 'Provider not found.' });
    const next = normalizeHostedProvider({ ...existing, ...body, apiKey: body.apiKey === undefined || body.apiKey === '' ? existing.apiKey : body.apiKey }, existing);
    Object.assign(existing, next); saveHosted();
    return sendJson(res, 200, { ok: true, provider: { ...existing, apiKey: existing.apiKey ? `****${existing.apiKey.slice(-4)}` : '', hasKey: Boolean(existing.apiKey) } });
  }
  if (pathName === '/api/admin/hosted/providers/delete') {
    const before = hostedStore.providers.length;
    hostedStore.providers = hostedStore.providers.filter(p => p.id !== body.id);
    hostedStore.models = hostedStore.models.filter(m => m.providerId !== body.id);
    if (hostedStore.providers.length === before) return sendJson(res, 404, { error: 'Provider not found.' });
    saveHosted(); return sendJson(res, 200, { ok: true });
  }
  if (pathName === '/api/admin/hosted/models') {
    const model = normalizeHostedModel(body || {});
    if (!model.name || !model.modelId || !model.providerId) return sendJson(res, 400, { error: 'Model name, model id, and provider are required.' });
    if (!hostedProviderById(model.providerId)) return sendJson(res, 400, { error: 'Provider not found.' });
    hostedStore.models.push(model); saveHosted();
    return sendJson(res, 201, { ok: true, model });
  }
  if (pathName === '/api/admin/hosted/models/update') {
    const existing = hostedStore.models.find(m => m.id === body.id);
    if (!existing) return sendJson(res, 404, { error: 'Model not found.' });
    const next = normalizeHostedModel({ ...existing, ...body, pricing: { ...(existing.pricing || {}), ...(body.pricing || {}) } }, existing);
    if (!hostedProviderById(next.providerId)) return sendJson(res, 400, { error: 'Provider not found.' });
    Object.assign(existing, next); saveHosted();
    return sendJson(res, 200, { ok: true, model: existing });
  }
  if (pathName === '/api/admin/hosted/models/delete') {
    const before = hostedStore.models.length;
    hostedStore.models = hostedStore.models.filter(m => m.id !== body.id);
    if (hostedStore.models.length === before) return sendJson(res, 404, { error: 'Model not found.' });
    saveHosted(); return sendJson(res, 200, { ok: true });
  }
  if (pathName === '/api/admin/users') {
    const name = String(body.name || '').trim().slice(0, 80);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!name || !validateAccountEmail(email)) return sendJson(res, 400, { error: 'Enter a name and a valid email.' });
    if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    if (findUserByEmail(email)) return sendJson(res, 409, { error: 'An account with this email already exists.' });
    const user = createUserRecord({ name, email, password, role: body.role === 'admin' ? 'admin' : 'user' });
    return sendJson(res, 201, { ok: true, user: publicUser(user) });
  }
  const target = body.id ? findUserById(body.id) : null;
  if (!target) return sendJson(res, 404, { error: 'User not found.' });
  const activeAdmins = () => users.filter(u => u.role === 'admin' && u.status === 'active').length;
  if (pathName === '/api/admin/users/update') {
    if (body.name) target.name = String(body.name).trim().slice(0, 80) || target.name;
    if (body.role === 'admin' || body.role === 'user') {
      if (target.role === 'admin' && body.role !== 'admin' && activeAdmins() <= 1) return sendJson(res, 400, { error: 'Cannot demote the last admin.' });
      target.role = body.role;
    }
    if (body.status === 'active' || body.status === 'suspended') {
      if (target.status === 'active' && body.status === 'suspended' && target.role === 'admin' && activeAdmins() <= 1) return sendJson(res, 400, { error: 'Cannot suspend the last admin.' });
      target.status = body.status;
      if (body.status === 'suspended') revokeUserSessions(target.id);
    }
    saveUsers();
    return sendJson(res, 200, { ok: true, user: publicUser(target) });
  }
  if (pathName === '/api/admin/users/reset-password') {
    let temp = String(body.password || '').trim();
    if (temp && temp.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
    if (!temp) temp = crypto.randomBytes(9).toString('base64url').slice(0, 14);
    Object.assign(target, hashPassword(temp));
    target.resetTokenHash = null;
    target.resetTokenExpiresAt = null;
    saveUsers();
    revokeUserSessions(target.id);
    return sendJson(res, 200, { ok: true, temporaryPassword: temp, user: publicUser(target) });
  }
  if (pathName === '/api/admin/users/credits') {
    const amount = Math.round(Number(body.amountCredits) || 0);
    if (!amount) return sendJson(res, 400, { error: 'Enter a non-zero credit amount.' });
    const account = creditAccountFor(`user:${target.id}`);
    account.balanceCredits = Math.max(0, account.balanceCredits + amount);
    account.transactions.push({ id: `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, type: 'adjustment', credits: amount, amountUsd: amount / 100, balanceAfter: account.balanceCredits, label: String(body.reason || 'Admin adjustment').slice(0, 80), at: Date.now() });
    saveCredits();
    return sendJson(res, 200, { ok: true, user: publicUser(target) });
  }
  if (pathName === '/api/admin/users/delete') {
    const auth = currentAuth(req);
    if (target.id === auth?.userId) return sendJson(res, 400, { error: 'You cannot delete your own account here. Use Account â†’ Delete account.' });
    if (target.role === 'admin' && users.filter(u => u.role === 'admin').length <= 1) return sendJson(res, 400, { error: 'Cannot delete the last admin.' });
    users = users.filter(u => u.id !== target.id);
    saveUsers();
    delete creditsStore.accounts[`user:${target.id}`];
    saveCredits();
    revokeUserSessions(target.id);
    return sendJson(res, 200, { ok: true, id: target.id });
  }
  return sendJson(res, 404, { error: 'Unknown admin route.' });
}
const PUBLIC_FILES = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/styles.css', 'styles.css'], ['/advanced.css', 'advanced.css'],
  ['/app.js', 'app.js'], ['/advanced.js', 'advanced.js'], ['/migrate.js', 'migrate.js'], ['/sw.js', 'sw.js'],
  ['/manifest.webmanifest', 'manifest.webmanifest'], ['/icon.svg', 'icon.svg'],
  ['/icons/icon-192.png', 'icons/icon-192.png'], ['/icons/icon-512.png', 'icons/icon-512.png'], ['/icons/icon-512-maskable.png', 'icons/icon-512-maskable.png']
]);
const SPA_ROUTES = new Set(['home','chat','image','video','selfhost','cloud','mcp','login','signup','account','admin','usage','models','prompts','projects','memory','council','batch','canvas']);
const SETUP_PREFIXES = new Set(['yh','tpa','lh','csh']);
function serveFile(req, res, pathname) {
  const clean = pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const first = clean.split('/')[0];
  const isSpa = SPA_ROUTES.has(clean) || clean.startsWith('chat/') || SETUP_PREFIXES.has(first);
  const fileName = PUBLIC_FILES.get(pathname) || (isSpa ? 'index.html' : null);
  if (!fileName) return sendJson(res, 404, { error: 'Not found.' });
  const target = path.join(ROOT, fileName);
  fs.readFile(target, (error, data) => {
    if (error) return sendJson(res, 404, { error: 'Not found.' });
    const ext = path.extname(target);
    const headers = securityHeaders({
      'content-type': mime[ext] || 'application/octet-stream',
      'content-length': data.length,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff'
    });
    if (ext === '.html') headers['content-security-policy'] = "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self' https: http:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
    res.writeHead(200, headers);
    res.end(data);
  });
}
function isLoopback(address) { return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(address || '')); }
function isLocalDirect(req) {
  const headers = req.headers;
  return isLoopback(req.socket?.remoteAddress) && !headers['x-forwarded-for'] && !headers['x-forwarded-host'] && !headers.forwarded && !headers['cf-connecting-ip'];
}
function hostnameOf(hostHeader) {
  const value = String(hostHeader || '').trim().toLowerCase();
  if (!value) return '';
  if (value.startsWith('[')) { const end = value.indexOf(']'); return end > 0 ? value.slice(1, end) : value; }
  return value.split(':')[0];
}
function hostAllowed(req) {
  const host = hostnameOf(req.headers.host);
  if (!host) return false;
  return isLoopback(host) || host === 'localhost' || ALLOWED_HOSTS.has(host) || ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase());
}
function originSame(req, origin) { return origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`; }
function guardLocalOrAdmin(req, res) {
  if (isLocalDirect(req)) return true;
  const auth = currentAuth(req);
  if (auth?.role === 'admin') return true;
  sendJson(res, auth ? 403 : 401, { error: auth ? 'Admin access required for this endpoint.' : 'Authentication required.' });
  return false;
}
async function handleRequest(req, res) {
  if (!hostAllowed(req)) return sendJson(res, 403, { error: 'Host is not allowed.' });
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return sendJson(res, 400, { error: 'Invalid request URL.' }); }
  const origin = req.headers.origin ? String(req.headers.origin).replace(/\/+$/, '') : '';
  const sameOrigin = origin ? originSame(req, origin) : false;
  const corsOk = Boolean(origin && (sameOrigin || origin === 'null' || ALLOWED_ORIGINS.has(origin)));
  if (origin && corsOk) res._corsOrigin = sameOrigin ? origin : (ALLOWED_ORIGINS.has(origin) ? origin : '*');
  if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
    const headers = securityHeaders({ 'access-control-allow-origin': res._corsOrigin || '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization,x-api-key,x-yantra-approved,mcp-session-id,last-event-id', 'access-control-expose-headers': 'mcp-session-id', 'access-control-max-age': '86400', 'content-length': '0', vary: 'Origin' });
    res.writeHead(204, headers);
    res.end();
    return;
  }
  if (origin && !corsOk && (req.method === 'POST' || url.pathname.startsWith('/api/'))) {
    res._corsOrigin = '*';
    return sendJson(res, 403, { error: 'Origin is not allowed.' });
  }
  if (req.method === 'GET' && url.pathname === '/') {
    const sessionId = url.searchParams.get('id');
    if (sessionId) {
      const modeParam = (url.searchParams.get('setup') || url.searchParams.get('mode') || '').toLowerCase();
      const pfxMap = { hosted: 'yh', 'third-party': 'tpa', local: 'lh', cloud: 'csh', yh: 'yh', tpa: 'tpa', lh: 'lh', csh: 'csh' };
      const pfx = pfxMap[modeParam] || 'yh';
      res.writeHead(302, { 'Location': `/${pfx}/chat/${encodeURIComponent(sessionId)}/` });
      res.end();
      return;
    }
    return serveFile(req, res, '/');
  }
  if (req.method === 'GET' && (url.pathname === '/home.html' || url.pathname === '/index.html')) {
    if (url.pathname === '/home.html') { res.writeHead(302, { 'Location': '/yh/' }); res.end(); return; }
    return serveFile(req, res, '/index.html');
  }
  if (req.method === 'GET' && url.pathname === '/self-host.html') { res.writeHead(302, { 'Location': '/lh/' }); res.end(); return; }
  if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true, providers: Object.keys(providers), selfhost: { asleep: serverAsleep, engines: Object.keys(ENGINE_URLS) } });
  if (req.method === 'GET' && url.pathname.startsWith('/api/selfhost/')) {
    try { return await handleSelfhostGet(req, res, url); } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Self-host request failed.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/mcp/')) {
    try { return await handleMcpGet(req, res, url); } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'MCP request failed.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/credits/')) {
    try { return await handleCreditsGet(req, res, url); } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Credits request failed.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/hosted/')) {
    try { return await handleHostedGet(req, res, url); } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Hosted request failed.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/auth/')) {
    try { return await handleAuthGet(req, res, url); } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Auth request failed.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/admin/')) {
    try { return await handleAdminGet(req, res, url); } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Admin request failed.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/fs/')) {
    const remote = req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return sendJson(res, 403, { error: 'Filesystem browsing is only available from this computer.' });
    try {
      if (url.pathname === '/api/fs/roots') return sendJson(res, 200, { roots: fsRoots() });
      if (url.pathname === '/api/fs/list') return sendJson(res, 200, fsList(url.searchParams.get('path')));
      return sendJson(res, 404, { error: 'Unknown filesystem route.' });
    } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Could not read that folder.' }); }
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/projects')) {
    try {
      if (url.pathname === '/api/projects') return sendJson(res, 200, { projects: readProjectRoots() });
      if (url.pathname === '/api/projects/tree') return sendJson(res, 200, projectTree(url));
      if (url.pathname === '/api/projects/file') return sendJson(res, 200, projectFile(url));
      return sendJson(res, 404, { error: 'Unknown projects route.' });
    } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Project read failed.' }); }
  }
  if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
    try {
      const body = await readJson(req);
      if (url.pathname.startsWith('/api/selfhost/')) { await handleSelfhostPost(req, res, url, body); return; }
      if (url.pathname.startsWith('/api/mcp/')) { await handleMcpPost(req, res, url, body); return; }
      if (url.pathname.startsWith('/api/credits/')) { await handleCreditsPost(req, res, url, body); return; }
      if (url.pathname.startsWith('/api/hosted/')) { await handleHostedPost(req, res, url, body); return; }
      if (url.pathname.startsWith('/api/auth/')) { await handleAuthPost(req, res, url, body); return; }
      if (url.pathname.startsWith('/api/admin/')) { await handleAdminPost(req, res, url, body); return; }
      if (url.pathname === '/api/projects') {
        if (body.action === 'index') { const { root } = resolveProject(body.root, '.'); const index = buildRagIndex(root); return sendJson(res, 200, { root, files: index.files, chunks: index.chunks.length, bytes: index.bytes }); }
        if (body.action === 'query') { const { root } = resolveProject(body.root, '.'); return sendJson(res, 200, { root, ...queryRagIndex(root, String(body.query || ''), Number(body.limit) || 6) }); }
        if (body.action === 'write') return sendJson(res, 200, writeProjectFile(body.root, body.path, body.content, body.create === true));
        if (body.action === 'run') {
          const remote = !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '');
          return sendJson(res, 200, await agentRunCommand(body.root, body.command, body.timeoutMs, remote));
        }
        return sendJson(res, 200, { projects: body.action === 'remove' ? unregisterProject(body.path) : registerProject(body.path) });
      }
      const isGeneration = ['/api/chat', '/api/chat/stream', '/api/image', '/api/video', '/api/test'].includes(url.pathname);
      if (isGeneration && serverAsleep) return sendJson(res, 503, { error: 'Self-host server is asleep (auto-sleep). Wake it from the Self-Host console.' });
      if (isGeneration && selfhostSettings.requireAuth) {
        const auth = currentAuth(req);
        if (!auth) return sendJson(res, 401, { error: 'Authentication required. Log in or send a local API key (Authorization: Bearer â€¦).' });
        if (auth.role === 'viewer') return sendJson(res, 403, { error: 'Viewer API keys cannot run generations.' });
      }
      let hostedModel = null;
      if (isGeneration && body && body.hostedModelId) {
        const auth = currentAuth(req);
        if (!auth || !auth.userId) return sendJson(res, 401, { error: 'Log in to use YANTRA hosted models.' });
        hostedModel = hostedModelById(String(body.hostedModelId));
        if (!hostedModel || !hostedModel.enabled) return sendJson(res, 404, { error: 'Hosted model not found or disabled.' });
        const expectedKind = url.pathname.includes('image') ? 'image' : url.pathname.includes('video') ? 'video' : 'chat';
        if (hostedModel.kind !== expectedKind) return sendJson(res, 400, { error: `Selected model is not a ${expectedKind} model.` });
        const acc = creditAccountFor(creditAccountKey(req));
        if (acc.balanceCredits <= 0) return sendJson(res, 402, { error: 'Your credit balance is 0. Buy credits or use your signup trial to continue.' });
      }
      const provider = hostedModel ? hostedProviderForModel(hostedModel) : await getProvider(body);
      if (url.pathname === '/api/chat/stream') {
        activeGenerations += 1;
        const streamStarted = Date.now();
        try {
          if (hostedModel) {
            const result = await chat(body, provider);
            const charge = chargeHostedCredits(req, hostedModel, result.usage, { label: hostedModel.name });
            res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
            sseWrite(res, 'delta', { text: result.text });
            sseWrite(res, 'done', { usage: result.usage, model: result.model, billing: { hosted: true, creditsCharged: charge.chargedCredits, balanceCredits: charge.balanceCredits, balanceUsd: charge.balanceUsd } });
            res.end();
          } else {
            await streamChat(body, provider, res);
          }
        } finally { activeGenerations -= 1; genMetrics.total += 1; genMetrics.lastChatSec = Math.round(((Date.now() - streamStarted) / 1000) * 10) / 10; genMetrics.lastAt = Date.now(); touchActivity(); }
        return;
      }
      if (url.pathname === '/api/test') {
        if (provider.custom) { const available = await listModels(provider, true); return sendJson(res, 200, { ok: true, model: provider.model, models: available }); }
        if (provider.type === 'anthropic') { const result = await providerFetch(`${provider.base}/messages`, { method: 'POST', headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with OK.' }] }) }); return sendJson(res, 200, { ok: true, model: result.model, models: await listModels(provider) }); }
        if (provider.type === 'google') { const result = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with OK.' }] }], generationConfig: { maxOutputTokens: 16 } }) }); return sendJson(res, 200, { ok: true, model: provider.model, text: result.candidates?.[0]?.content?.parts?.[0]?.text || '', models: await listModels(provider) }); }
        const result = await providerFetch(`${provider.base}/models`, { headers: { authorization: `Bearer ${provider.key}` } });
        const available = Array.isArray(result.data) ? result.data.map(m => m.id).filter(Boolean) : [];
        return sendJson(res, 200, { ok: true, model: provider.model, models: available });
      }
      let result;
      const genKind = url.pathname === '/api/chat' ? 'chat' : url.pathname === '/api/image' ? 'image' : url.pathname === '/api/video' ? 'video' : null;
      const genStarted = Date.now();
      if (genKind) activeGenerations += 1;
      try {
        if (url.pathname === '/api/chat') result = await chat(body, provider);
        else if (url.pathname === '/api/image') result = await image(body, provider);
        else if (url.pathname === '/api/video') result = await video(body, provider);
        else return sendJson(res, 404, { error: 'Unknown API route.' });
      } finally {
        if (genKind) { activeGenerations -= 1; if (result) recordGeneration(genKind, genStarted, result); }
      }
      if (hostedModel) {
        const charge = chargeHostedCredits(req, hostedModel, result.usage, {
          label: hostedModel.name,
          images: result.images?.length || 1,
          seconds: Math.max(1, Math.round((Date.now() - genStarted) / 1000))
        });
        result.billing = {
          hosted: true,
          creditsCharged: charge.chargedCredits,
          balanceCredits: charge.balanceCredits,
          balanceUsd: charge.balanceUsd,
          modelId: hostedModel.id,
          pricing: hostedModel.pricing
        };
      }
      return sendJson(res, 200, result);
    } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Unexpected server error.' }); }
  }
  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
    const pathname = url.pathname;
    return serveFile(req, res, pathname);
  }
  return sendJson(res, 405, { error: 'Method not allowed.' });
}
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch(error => {
    if (!res.headersSent) sendJson(res, error?.status || 500, { error: error?.status ? error.message : 'Unexpected server error.' });
    else { try { res.end(); } catch { /* closed */ } }
  });
});
if (process.argv.includes('--mcp')) {
  runMcpStdioServer();
} else {
  server.listen(PORT, HOST, () => console.log(`YANTRA running at http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT} (bound to ${HOST})`));
  server.on('error', error => { console.error(`YANTRA failed to start: ${error.message}`); process.exitCode = 1; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1500).unref(); });
  setTimeout(() => { for (const rec of mcpServers) if (rec.autoStart) connectMcpServer(rec.id).catch(() => {}); }, 800);
}
