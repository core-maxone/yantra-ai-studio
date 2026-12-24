const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 4173);
const MAX_JSON_BYTES = 18 * 1024 * 1024;
const API_TIMEOUT_MS = 180000;

const dns = require('node:dns').promises;
const net = require('node:net');
const { isIP } = net;
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const providers = {
  OpenAI: { type: 'openai', base: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o-mini', 'o3-mini', 'gpt-image-1'] },
  Anthropic: { type: 'anthropic', base: 'https://api.anthropic.com/v1', models: ['claude-sonnet-4-5-20250929', 'claude-haiku-4-5-20251001', 'claude-opus-4-5-20251101'] },
  'Google AI Studio': { type: 'google', base: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'imagen-4.0-generate-001', 'veo-3.0-generate-001'] },
  OpenRouter: { type: 'openai', base: 'https://openrouter.ai/api/v1', models: ['openai/gpt-4.1-mini', 'anthropic/claude-sonnet-4.5', 'google/gemini-2.5-flash'] },
  'Custom OpenAI-compatible': { type: 'openai', base: null, models: [] }
};
const PROJECTS_FILE = process.env.YANTRA_PROJECTS_FILE || path.join(ROOT, '.yantra-projects.json');
const LEGACY_PROJECTS_FILE = path.join(ROOT, '.askdo-projects.json');
const PROJECT_MAX_FILE_BYTES = 512 * 1024;
const SKIP_PROJECT_ENTRIES = new Set(['node_modules', '.git', '.svn', 'dist', 'build', '.next', '.nuxt', 'target', '__pycache__', '.venv', 'venv', '.cache', 'coverage']);
const RAG_MAX_FILES = 2000;
const RAG_MAX_BYTES = 20 * 1024 * 1024;
const RAG_MAX_CHUNKS = 20000;
const RAG_CHUNK_SIZE = 1100;
const RAG_CHUNK_OVERLAP = 180;
const RAG_TTL_MS = 5 * 60 * 1000;
const ragIndexCache = new Map();
const RAG_STOPWORDS = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'it', 'this', 'that', 'for', 'on', 'with', 'as', 'be', 'are', 'was', 'were', 'from', 'by', 'at', 'we', 'you', 'i', 'my', 'your', 'our', 'not', 'but', 'if', 'then', 'so', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'will', 'just', 'about', 'into', 'than', 'too', 'very', 'also', 'how', 'what', 'why', 'when', 'where', 'which', 'who', 'all', 'any', 'each', 'more', 'most', 'some', 'such', 'no', 'nor', 'only', 'own', 'same', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further', 'once', 'here', 'there']);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(data);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '', bytes = 0;
    req.on('data', chunk => { bytes += chunk.length; if (bytes > MAX_JSON_BYTES) { reject(new HttpError(413, 'Request exceeds the upload limit.')); req.destroy(); return; } body += chunk; });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new HttpError(400, 'Invalid JSON body.')); } });
    req.on('error', () => reject(new HttpError(400, 'Could not read the request.')));
  });
}
function blockedAddress(address) {
  if (isIP(address) === 4) {
    const [a,b]=address.split('.').map(Number);
    return a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===192&&b===0||a===198&&(b===18||b===19||b===51)||a===203&&b===0;
  }
  const ip=address.toLowerCase();
  if(ip==='::1'||ip==='::'||ip.startsWith('fc')||ip.startsWith('fd')||/^fe[89ab]/.test(ip)||ip.startsWith('ff'))return true;
  const mapped=ip.match(/::ffff:(\\d+\\.\\d+\\.\\d+\\.\\d+)$/);
  return mapped?blockedAddress(mapped[1]):false;
}
async function safeBase(value) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new HttpError(400, 'Enter a valid API base URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new HttpError(400, 'Use an HTTP(S) API base URL without credentials, query strings, or fragments.');
  if (process.env.ALLOW_PRIVATE_ENDPOINTS !== '1') {
    if (parsed.hostname.endsWith('.')) throw new HttpError(400, 'Trailing-dot hostnames are not allowed.');
    const host=parsed.hostname.toLowerCase();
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
      piece = parts.map(part => text.slice(part.start, part.end)).join('\n…\n');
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
async function providerFetch(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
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
async function chat(body, provider) {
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
  const open = () => res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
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
function serveFile(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const target = path.resolve(ROOT, relative);
  if (!target.startsWith(ROOT + path.sep)) return sendJson(res, 403, { error: 'Forbidden.' });
  fs.readFile(target, (error, data) => {
    if (error) return sendJson(res, 404, { error: 'Not found.' });
    res.writeHead(200, { 'content-type': mime[path.extname(target)] || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...(path.extname(target) === '.html' ? { 'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'" } : {}) });
    res.end(data);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'GET' && url.pathname === '/') return serveFile(req, res, 'home.html');
  if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true, providers: Object.keys(providers) });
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
      if (url.pathname === '/api/projects') {
        if (body.action === 'index') { const { root } = resolveProject(body.root, '.'); const index = buildRagIndex(root); return sendJson(res, 200, { root, files: index.files, chunks: index.chunks.length, bytes: index.bytes }); }
        if (body.action === 'query') { const { root } = resolveProject(body.root, '.'); return sendJson(res, 200, { root, ...queryRagIndex(root, String(body.query || ''), Number(body.limit) || 6) }); }
        if (body.action === 'write') {
          const { root, real } = resolveProject(body.root, body.path);
          if (!fs.statSync(real).isFile()) throw new HttpError(400, 'That path is not a file.');
          const content = typeof body.content === 'string' ? body.content : '';
          if (content.length > PROJECT_MAX_FILE_BYTES) throw new HttpError(413, 'Content is larger than 512 KB.');
          fs.writeFileSync(real, content);
          return sendJson(res, 200, { ok: true, path: path.relative(root, real).split(path.sep).join('/'), size: Buffer.byteLength(content) });
        }
        return sendJson(res, 200, { projects: body.action === 'remove' ? unregisterProject(body.path) : registerProject(body.path) });
      }
      const provider = await getProvider(body);
      if (url.pathname === '/api/chat/stream') { await streamChat(body, provider, res); return; }
      if (url.pathname === '/api/test') {
        if (provider.custom) { const available = await listModels(provider, true); return sendJson(res, 200, { ok: true, model: provider.model, models: available }); }
        if (provider.type === 'anthropic') { const result = await providerFetch(`${provider.base}/messages`, { method: 'POST', headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: provider.model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with OK.' }] }) }); return sendJson(res, 200, { ok: true, model: result.model, models: await listModels(provider) }); }
        if (provider.type === 'google') { const result = await providerFetch(`${provider.base}/models/${encodeURIComponent(provider.model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': provider.key, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with OK.' }] }], generationConfig: { maxOutputTokens: 16 } }) }); return sendJson(res, 200, { ok: true, model: provider.model, text: result.candidates?.[0]?.content?.parts?.[0]?.text || '', models: await listModels(provider) }); }
        const result = await providerFetch(`${provider.base}/models`, { headers: { authorization: `Bearer ${provider.key}` } });
        const available = Array.isArray(result.data) ? result.data.map(m => m.id).filter(Boolean) : [];
        return sendJson(res, 200, { ok: true, model: provider.model, models: available });
      }
      let result;
      if (url.pathname === '/api/chat') result = await chat(body, provider);
      else if (url.pathname === '/api/image') result = await image(body, provider);
      else if (url.pathname === '/api/video') result = await video(body, provider);
      else return sendJson(res, 404, { error: 'Unknown API route.' });
      return sendJson(res, 200, result);
    } catch (error) { return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Unexpected server error.' }); }
  }
  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return serveFile(req, res, url.pathname);
  return sendJson(res, 405, { error: 'Method not allowed.' });
});
server.listen(PORT, '127.0.0.1', () => console.log(`YANTRA running at http://127.0.0.1:${PORT}`));
