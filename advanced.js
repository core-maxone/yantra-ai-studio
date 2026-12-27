(() => {
  'use strict';

  const $adv = (selector, root = document) => root.querySelector(selector);

  const SETUP_FEATURES = {
    hosted: ['home', 'setup-landing', 'chat', 'image', 'video', 'agent', 'prompts', 'projects', 'memory', 'council', 'batch', 'canvas', 'account', 'admin', 'login', 'signup'],
    'third-party': ['home', 'setup-landing', 'chat', 'image', 'video', 'agent', 'models', 'usage', 'prompts', 'projects', 'memory', 'council', 'batch', 'canvas', 'account', 'login', 'signup'],
    local: ['home', 'setup-landing', 'chat', 'image', 'video', 'agent', 'selfhost', 'mcp', 'models', 'usage', 'prompts', 'projects', 'memory', 'council', 'batch', 'canvas', 'account', 'login', 'signup'],
    cloud: ['home', 'setup-landing', 'chat', 'image', 'video', 'agent', 'cloud', 'selfhost', 'mcp', 'models', 'usage', 'prompts', 'projects', 'memory', 'council', 'batch', 'canvas', 'account', 'login', 'signup']
  };
  const SETUP_NAMES = { hosted: 'YANTRA Hosted', 'third-party': 'Third Party API', local: 'Local Hosting', cloud: 'Cloud Self-Hosting' };
  const ROUTE_LABELS = { home: 'Home', chat: 'Chat', image: 'Image studio', video: 'Video studio', selfhost: 'Self-Host console', cloud: 'Cloud server', mcp: 'MCP servers', usage: 'Usage', models: 'Models', prompts: 'Prompt library', projects: 'Projects', memory: 'Memory', council: 'Council', batch: 'Batch', canvas: 'Canvas', agent: 'Agent', account: 'Account', admin: 'Admin console' };
  function featureAllowed(route, modeOverride) {
    const mode = modeOverride || localStorage.getItem('yantra_setup_mode') || 'hosted';
    return (SETUP_FEATURES[mode] || SETUP_FEATURES.hosted).includes(route);
  }

  function yantraRemote() {
    try {
      if (localStorage.getItem('yantra_setup_mode') !== 'cloud') return null;
      const parsed = JSON.parse(localStorage.getItem('yantra_remote_host') || 'null');
      return parsed?.baseUrl ? parsed : null;
    } catch { return null; }
  }
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const remote = yantraRemote();
    if (!remote) return nativeFetch(input, init);
    const url = typeof input === 'string' ? input : null;
    if (!url || !url.startsWith('/api/')) return nativeFetch(input, init);
    const headers = new Headers(init.headers || {});
    if (remote.apiKey && !headers.has('authorization')) headers.set('authorization', `Bearer ${remote.apiKey}`);
    return nativeFetch(remote.baseUrl.replace(/\/+$/, '') + url, { ...init, credentials: init.credentials || 'include', headers });
  };

  function inlineMarkdown(escaped) {
    const codes = [];
    let text = escaped.replace(/`([^`\n]+)`/g, (_, code) => {
      codes.push(code);
      return `\u0001${codes.length - 1}\u0001`;
    });
    text = text
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return text.replace(/\u0001(\d+)\u0001/g, (_, index) => `<code>${codes[Number(index)]}</code>`);
  }

  function appendCodeBlock(fragment, lang, code) {
    const wrap = document.createElement('div');
    wrap.className = 'code-block';
    const head = document.createElement('div');
    head.className = 'code-head';
    const label = document.createElement('span');
    label.textContent = lang || 'code';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        copy.textContent = 'Copied';
        setTimeout(() => { copy.textContent = 'Copy'; }, 1200);
      } catch { toast('Clipboard permission denied'); }
    };
    head.append(label, copy);
    const pre = document.createElement('pre');
    const el = document.createElement('code');
    el.textContent = code;
    pre.append(el);
    wrap.append(head, pre);
    fragment.append(wrap);
  }

  function appendMarkdownText(fragment, raw) {
    if (!raw) return;
    const lines = raw.split('\n');
    let paragraph = [];
    let list = null;
    let listTag = '';
    const flushParagraph = () => {
      if (!paragraph.length) return;
      const p = document.createElement('p');
      p.innerHTML = inlineMarkdown(esc(paragraph.join('\n'))).replace(/\n/g, '<br>');
      fragment.append(p);
      paragraph = [];
    };
    const flushList = () => { if (list) { fragment.append(list); list = null; } };
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { flushParagraph(); flushList(); continue; }
      const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        flushParagraph(); flushList();
        const h = document.createElement('h' + Math.min(6, heading[1].length + 2));
        h.innerHTML = inlineMarkdown(esc(heading[2]));
        fragment.append(h);
        continue;
      }
      const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
      const ordered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (bullet || ordered) {
        flushParagraph();
        const tag = bullet ? 'ul' : 'ol';
        if (!list || listTag !== tag) { flushList(); list = document.createElement(tag); listTag = tag; }
        const li = document.createElement('li');
        li.innerHTML = inlineMarkdown(esc((bullet || ordered)[1]));
        list.append(li);
        continue;
      }
      if (/^>\s?/.test(trimmed)) {
        flushParagraph(); flushList();
        const quote = document.createElement('blockquote');
        quote.innerHTML = inlineMarkdown(esc(trimmed.replace(/^>\s?/, '')));
        fragment.append(quote);
        continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        flushParagraph(); flushList();
        fragment.append(document.createElement('hr'));
        continue;
      }
      flushList();
      paragraph.push(line);
    }
    flushParagraph();
    flushList();
  }

  function markdownToFragment(source) {
    const fragment = document.createDocumentFragment();
    const fence = /```([\w+#.-]*)[^\n]*\n?([\s\S]*?)(?:```|$)/g;
    let last = 0;
    let match;
    while ((match = fence.exec(source))) {
      appendMarkdownText(fragment, source.slice(last, match.index));
      appendCodeBlock(fragment, match[1], match[2].replace(/\n$/, ''));
      last = fence.lastIndex;
      if (fence.lastIndex === match.index) fence.lastIndex += 1;
    }
    appendMarkdownText(fragment, source.slice(last));
    return fragment;
  }

  function relativeTime(timestamp) {
    const diff = Date.now() - timestamp;
    if (diff < 60000) return 'Just now';
    const minutes = Math.round(diff / 60000);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.round(hours / 24)}d ago`;
  }

  function regenerateLast() {
    if (busy) return;
    const session = sessions[activeSessionId];
    if (!session) return;
    const messages = session.messages;
    while (messages.length && messages[messages.length - 1].role !== 'user') messages.pop();
    const lastUser = messages.pop();
    persistSessions();
    renderConversation();
    if (!lastUser) return;
    $('#promptInput').value = lastUser.content || '';
    streamSend();
  }

  function editLast() {
    if (busy) return;
    const session = sessions[activeSessionId];
    if (!session) return;
    const messages = session.messages;
    while (messages.length && messages[messages.length - 1].role !== 'user') messages.pop();
    const lastUser = messages.pop();
    persistSessions();
    renderConversation();
    if (!lastUser) return;
    const input = $('#promptInput');
    input.value = lastUser.content || '';
    input.focus();
  }

  function deleteLastAssistant() {
    const session = sessions[activeSessionId];
    const messages = session?.messages || [];
    if (messages[messages.length - 1]?.role !== 'assistant') return;
    messages.pop();
    persistSessions();
    renderConversation();
    toast('Response deleted');
  }

  function actionButton(label, title, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action-button';
    button.textContent = label;
    button.title = title;
    button.onclick = handler;
    return button;
  }

  function enhanceMessage(row, content) {
    const tools = row.querySelector('.message-tools');
    if (!tools) return;
    const cost = tools.querySelector('.cost-label');
    tools.insertBefore(actionButton('⌘ Remember', 'Save this answer to memory', () => {
      memories.unshift({ id: crypto.randomUUID(), text: content.slice(0, 800), createdAt: Date.now(), pinned: false });
      saveMemories();
      toast('Saved to memory');
    }), cost || null);
    const session = sessions[activeSessionId];
    const messages = session?.messages || [];
    const last = messages[messages.length - 1];
    const isLastAssistant = last && last.role === 'assistant' && last.content === content;
    if (!isLastAssistant) return;
    tools.insertBefore(actionButton('↻ Regenerate', 'Generate this answer again', regenerateLast), cost || null);
    tools.insertBefore(actionButton('✎ Edit', 'Edit the last prompt and resend it', editLast), cost || null);
    tools.insertBefore(actionButton('✕ Delete', 'Delete this response', deleteLastAssistant), cost || null);
  }

  let speakNext = false;
  const originalAppendMessage = appendMessage;
  window.appendMessage = function advancedAppendMessage(role, content, meta = {}) {
    originalAppendMessage(role, content, meta);
    const row = $('#conversation')?.lastElementChild;
    if (!row) return;
    if (role === 'assistant') {
      const text = row.querySelector('.assistant-text');
      if (text) {
        text.replaceChildren(markdownToFragment(content));
        text.classList.add('markdown');
      }
      const time = row.querySelector('.meta-time');
      if (time && meta.time) time.textContent = relativeTime(meta.time);
      enhanceMessage(row, content);
      if (speakNext) { speakNext = false; if (localStorage.getItem('yantra_speak') === '1') speakText(content); }
    }
  };

  const THEME_KEY = 'yantra_theme';
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  function currentTheme() { return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'; }
  function applyTheme(theme, persist) {
    document.documentElement.dataset.theme = theme;
    if (themeMeta) themeMeta.content = theme === 'light' ? '#f2f3ef' : '#101214';
    const button = $('#themeToggle');
    if (button) {
      button.textContent = theme === 'light' ? '◑' : '◐';
      button.title = theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
      button.setAttribute('aria-pressed', String(theme === 'light'));
    }
    if (persist) localStorage.setItem(THEME_KEY, theme);
  }
  function toggleTheme() { applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true); }
  // Self-hosted provider configuration
  (function initTheme() {
    const stored = localStorage.getItem(THEME_KEY);
    const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)')?.matches;
    applyTheme(stored || (prefersLight ? 'light' : 'dark'), false);
  })();
  const themeButton = document.createElement('button');
  themeButton.type = 'button';
  themeButton.id = 'themeToggle';
  themeButton.className = 'icon-button theme-toggle';
  themeButton.onclick = toggleTheme;
  $('.top-actions')?.prepend(themeButton);
  applyTheme(currentTheme(), false);

  function scrollIfNearBottom(threshold = 160) {
    const convo = $('#conversation');
    if (!convo) return;
    if (convo.scrollHeight - convo.scrollTop - convo.clientHeight < threshold) convo.scrollTop = convo.scrollHeight;
  }

  function createStreamRow(modelName) {
    const convo = $('#conversation');
    const row = document.createElement('div');
    row.className = 'assistant-row streaming-row';
    const avatar = document.createElement('div');
    avatar.className = 'assistant-avatar';
    avatar.innerHTML = 'y<span>.</span>';
    const content = document.createElement('div');
    content.className = 'assistant-content';
    const header = document.createElement('div');
    header.className = 'assistant-meta';
    const brand = document.createElement('strong');
    brand.textContent = 'YANTRA';
    const dot = document.createElement('span');
    dot.className = 'meta-dot';
    const name = document.createElement('span');
    name.textContent = modelName || 'AI model';
    const time = document.createElement('span');
    time.className = 'meta-time';
    time.textContent = 'Streaming';
    header.append(brand, dot, name, time);
    const status = document.createElement('div');
    status.className = 'stream-status';
    status.hidden = true;
    const text = document.createElement('div');
    text.className = 'assistant-text streaming-text';
    const streamText = document.createElement('span');
    streamText.className = 'stream-text';
    const cursor = document.createElement('span');
    cursor.className = 'stream-cursor';
    text.append(streamText, cursor);
    content.append(header, status, text);
    row.append(avatar, content);
    convo.append(row);
    convo.scrollTop = convo.scrollHeight;
    return { row, text, streamText, time, status };
  }

  async function streamChatRequest(body, signal, onDelta, onStatus) {
    if (body && mcpChatAllowed()) {
      try {
        if (!mcpToolCache.length) await refreshMcpToolCache();
        if (mcpToolCache.length) body = { ...body, mcpTools: mcpToolCache };
      } catch { /* send without MCP tools */ }
    }
    const response = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => ({}));
      throw Error(data.error || `Request failed (${response.status}).`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const result = { text: '', usage: null, model: null, billing: null, status: '' };
    let failure = null;
    const dispatch = raw => {
      let event = 'message';
      let data = '';
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) return;
      let parsed;
      try { parsed = JSON.parse(data); } catch { return; }
      if (event === 'delta' && parsed.text) {
        result.text += parsed.text;
        onDelta(parsed.text, result.text);
      } else if (event === 'status' && parsed.text) {
        result.status = parsed.text;
        if (onStatus) onStatus(parsed.text);
      } else if (event === 'done') {
        result.usage = parsed.usage;
        result.model = parsed.model;
        result.billing = parsed.billing;
      } else if (event === 'error') {
        failure = Error(parsed.error || 'Stream failed.');
      }
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        dispatch(buffer.slice(0, index));
        buffer = buffer.slice(index + 2);
      }
    }
    if (buffer.trim()) dispatch(buffer);
    if (failure) throw failure;
    return result;
  }

  async function streamSend() {
    if (busy) return;
    const input = $('#promptInput');
    const text = input.value.trim();
    if (!text && !referenceImage && !attachedFiles.length) return;
    const hostedMode = Boolean(window.getSetupMode && window.getSetupMode() === 'hosted');
    const hostedChatModel = hostedMode && typeof window.getSelectedHostedModel === 'function' ? window.getSelectedHostedModel('chat') : null;
    const modelName = hostedMode ? hostedChatModel?.name : selectedModel?.name;
    if (hostedMode) {
      if (!window.currentUser) { navigateTo('login'); toast('Log in to use YANTRA hosted models. 50 free credits on signup.'); return; }
      if (!hostedChatModel) { toast('No hosted chat model configured by admin yet.'); return; }
    } else if (!selectedModel) {
      $('#providerModal').classList.add('open');
      toast('Connect a provider key first');
      return;
    }
    if (!hostedMode && selectedModel.model.includes('veo')) { toast('Use Veo 3 from Video studio.'); return; }
    if (!hostedMode && (selectedModel.model.includes('image') || selectedModel.model.includes('imagen'))) { toast('Use image models from Image studio.'); return; }
    const settings = readSettings();
    if (totalUsage >= monthlyCap) {
      toast('Monthly estimate cap reached. Raise the cap in settings to continue.');
      $('#settingsPanel').classList.add('open');
      return;
    }
    const webOn = $('#webSearchToggle').getAttribute('aria-pressed') === 'true';
    const compare = $('#compareToggle').getAttribute('aria-pressed') === 'true';
    const jsonOn = $('#jsonModeToggle').getAttribute('aria-pressed') === 'true';
    const toolsOn = $('#toolsToggle').getAttribute('aria-pressed') === 'true';
    const looksCurrent = value => /\b(latest|current|currently|today|tonight|news|recent|recently|this (week|month|year)|yesterday|tomorrow|live|breaking|episode|price|stock|score|match|winner|who won|released?|release date|updated?|happening|2026)\b/i.test(value);
    const mcpOn = mcpChatAllowed();
    if (!webOn && text && !mcpOn && localStorage.getItem('yantra_auto_web') !== '0' && looksCurrent(text)) {
      $('#webSearchToggle').click();
    }
    let ragContext = '';
    if (attachedProject?.root && text) {
      try {
        const retrieved = await projectRequest({ action: 'query', root: attachedProject.root, query: text, limit: 6 });
        if (retrieved.chunks?.length) {
          ragContext = `Project context from ${projectLabel(attachedProject.root)} (retrieved from ${retrieved.files} indexed files):\n\n${retrieved.chunks.map(chunk => `--- ${chunk.file}${chunk.reason === 'related' ? ' (related)' : ''} ---\n${chunk.text}`).join('\n\n')}\n\n`;
        }
      } catch (error) { toast(`Project retrieval failed: ${error.message}`); }
    }
    if (compare || jsonOn || toolsOn || $('#webSearchToggle').getAttribute('aria-pressed') === 'true') {
      const attachedText = attachedFiles.filter(file => file.kind === 'text').map(file => `File: ${file.name}\n\n${file.text}\n\n`).join('');
      pendingExtraContext = ragContext + attachedText;
      try { send(); } finally { pendingExtraContext = ''; }
      return;
    }

    busy = true;
    const controller = new AbortController();
    activeController = controller;
    $('#cancelGeneration').hidden = false;
    const sendButton = $('#sendButton');
    sendButton.disabled = false;
    sendButton.dataset.state = 'streaming';
    sendButton.textContent = '■';
    sendButton.setAttribute('aria-label', 'Stop generating');
    if (!activeSessionId) newSession();
    if (attachedProject?.root) sessions[activeSessionId].projectRoot = attachedProject.root;
    const hasFiles = attachedFiles.length > 0;
    const parts = imagePromptParts(text || (hasFiles ? 'Review the attached files.' : 'Describe this image.'));
    for (const file of attachedFiles) {
      if (file.kind === 'text') parts.push({ type: 'text', text: `File: ${file.name}\n\`\`\`\n${file.text}\n\`\`\`\n` });
      else parts.push({ type: file.kind, mime: file.mime, data: file.data });
    }
    if (ragContext) parts.unshift({ type: 'text', text: ragContext });
    const userText = text || (hasFiles ? `Attached ${attachedFiles.length} file${attachedFiles.length === 1 ? '' : 's'}` : 'What is in this image?');
    const reference = referenceImage;
    const attachments = [...attachedFiles];
    persistMessage('user', userText, { image: reference?.url });
    appendMessage('user', userText, { image: reference?.url });
    input.value = '';
    input.style.height = '';
    $('#attachmentPreview').replaceChildren();
    $('#attachmentPreview').classList.remove('has-items');
    referenceImage = null;
    attachedFiles = [];
    renderFileChips();
    estVisible();
    const contextCount = Number(sessions[activeSessionId]?.settings?.contextWindow || $('#contextWindow').value || 20);
    const messages = sessions[activeSessionId].messages
      .filter(m => m.role === 'user' || m.role === 'assistant')
      .slice(-contextCount)
      .map((m, index, array) => ({
        role: m.role,
        content: m.role === 'user' && index === array.length - 1 ? parts : [{ type: 'text', text: m.content }],
      }));
    const node = createStreamRow(modelName);
    try {
      const streamBody = apiBody({ messages, temperature: settings.temperature, maxTokens: settings.maxTokens, system: settings.system });
      const streamCredential = hostedMode ? null : selectedCredential();
      if (streamCredential?.format) streamBody.format = streamCredential.format;
      const attempts = [streamBody];
      if (!hostedMode && localStorage.getItem('yantra_fallback') !== '0') {
        const alternative = allModels().find(item => item.model !== selectedModel.model && !isNonChatModel(item.model));
        const alternativeCredential = alternative && getProviders().find(provider => provider.name === alternative.provider);
        if (alternative && alternativeCredential) {
          attempts.push({ ...streamBody, provider: alternative.provider, model: alternative.model, apiKey: alternativeCredential.key, ...(alternativeCredential.baseUrl ? { baseUrl: alternativeCredential.baseUrl } : {}), ...(alternativeCredential.format ? { format: alternativeCredential.format } : {}) });
        }
      }
      let result = null;
      for (let attempt = 0; attempt < attempts.length; attempt += 1) {
        try {
          if (attempt > 0) { node.streamText.textContent = ''; node.time.textContent = 'Retrying with fallback…'; }
          result = await streamChatRequest(
            attempts[attempt],
            controller.signal,
            (chunk) => {
              if (node.status) node.status.hidden = true;
              node.streamText.textContent += chunk;
              scrollIfNearBottom();
            },
            (status) => {
              if (!node.status || !status) return;
              node.status.hidden = false;
              node.status.textContent = status;
              scrollIfNearBottom();
            },
          );
          break;
        } catch (error) {
          if (controller.signal.aborted || attempt === attempts.length - 1) throw error;
        }
      }
      if (!result.text) throw Error('Provider returned an empty response.');
      if (result.billing && typeof syncHostedBalance === 'function') syncHostedBalance(result.billing);
      const cost = hostedMode ? 0 : addUsage({ usage: result.usage || {} });
      const info = {
        model: modelName,
        inputTokens: result.usage?.input || 0,
        outputTokens: result.usage?.output || 0,
        cost,
      };
      persistMessage('assistant', result.text, info);
      node.row.remove();
      speakNext = true;
      appendMessage('assistant', result.text, info);
      updateMeter();
    } catch (error) {
      const partial = node.streamText.textContent.trim();
      node.row.remove();
      if (reference) referenceImage = reference;
      if (attachments.length) { attachedFiles = attachments; renderFileChips(); }
      if (error.name === 'AbortError' && partial) {
        persistMessage('assistant', partial, { model: modelName, interrupted: true });
        appendMessage('assistant', partial, { model: modelName });
        toast('Generation stopped. Partial response kept.');
      } else {
        const errorEl = document.createElement('div');
        errorEl.className = 'request-error';
        errorEl.textContent = error.name === 'AbortError' ? 'Generation stopped.' : `Request failed: ${error.message}`;
        $('#conversation').append(errorEl);
        toast(error.message);
      }
    } finally {
      busy = false;
      activeController = null;
      const sendButton = $('#sendButton');
      sendButton.disabled = false;
      delete sendButton.dataset.state;
      sendButton.textContent = '↑';
      sendButton.setAttribute('aria-label', 'Send message');
      $('#cancelGeneration').hidden = true;
      $('#conversation').scrollTop = $('#conversation').scrollHeight;
    }
  }

  $('#sendButton').onclick = () => {
    if (busy && activeController) { activeController.abort(); return; }
    streamSend();
  };

  const meter = document.createElement('span');
  meter.className = 'context-meter';
  meter.id = 'contextMeter';
  $('#contextNote')?.after(meter);
  function updateMeter() {
    const messages = sessions[activeSessionId]?.messages || [];
    const tokens = messages.reduce((total, message) => total + Math.ceil((message.content || '').length / 4), 0);
    meter.textContent = messages.length ? `· ${messages.length} messages · ~${tokens.toLocaleString()} tokens` : '';
  }
  const originalRenderConversation = renderConversation;
  window.renderConversation = function advancedRenderConversation() {
    originalRenderConversation();
    updateMeter();
    enhanceEmptyState();
  };

  const starterPrompts = [
    ['Summarize', 'Summarize the following text in five bullet points:\n\n'],
    ['Explain', 'Explain this concept like I am five:\n\n'],
    ['Write code', 'Write a function that '],
    ['Brainstorm', 'Brainstorm ten ideas for '],
    ['Review', 'Review this and list concrete improvements:\n\n'],
  ];
  function enhanceEmptyState() {
    const empty = $('#conversation .empty-chat');
    if (!empty || empty.querySelector('.starter-row')) return;
    const row = document.createElement('div');
    row.className = 'starter-row';
    for (const [label, prompt] of starterPrompts) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'starter-chip';
      chip.textContent = label;
      chip.onclick = () => {
        const input = $('#promptInput');
        input.value = prompt;
        input.focus();
        input.dispatchEvent(new Event('input'));
      };
      row.append(chip);
    }
    empty.append(row);
  }

  const tokenCount = document.createElement('span');
  tokenCount.id = 'composerTokenCount';
  tokenCount.className = 'token-count';
  $('.composer-right')?.prepend(tokenCount);
  function refreshTokenCount() {
    const value = $('#promptInput').value.trim();
    tokenCount.textContent = value ? `~${Math.max(1, Math.ceil(value.length / 4))} tokens` : '';
  }
  $('#promptInput').addEventListener('input', refreshTokenCount);
  refreshTokenCount();
  const disclaimer = $('.composer-disclaimer');
  if (disclaimer) {
    const hint = document.createElement('span');
    hint.className = 'composer-hint';
    hint.textContent = ' · Enter to send · Shift+Enter for a new line';
    disclaimer.append(hint);
  }

  let attachedProject = null;
  const projectRequest = body => fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async response => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || `Request failed (${response.status}).`);
    return data;
  });
  const projectLabel = root => String(root).split(/[\\/]/).filter(Boolean).pop() || String(root);
  const projectContext = document.createElement('div');
  projectContext.id = 'projectContext';
  projectContext.className = 'project-context';
  projectContext.hidden = true;
  $('#promptInput')?.before(projectContext);

  const folderWrap = document.createElement('div');
  folderWrap.className = 'model-picker-wrap folder-wrap';
  const folderButton = document.createElement('button');
  folderButton.type = 'button';
  folderButton.className = 'tool-button';
  folderButton.id = 'folderButton';
  folderButton.title = 'Attach a project folder for retrieval';
  folderButton.setAttribute('aria-expanded', 'false');
  folderButton.innerHTML = '<span>▣</span> <span>Folder</span>';
  const folderMenu = document.createElement('div');
  folderMenu.className = 'model-menu folder-menu';
  folderMenu.id = 'folderMenu';
  const folderSearch = document.createElement('input');
  folderSearch.type = 'search';
  folderSearch.className = 'model-search';
  folderSearch.placeholder = 'Filter projects…';
  folderSearch.setAttribute('aria-label', 'Filter projects');
  const folderItems = document.createElement('div');
  folderItems.className = 'folder-items';
  const manageProjects = document.createElement('button');
  manageProjects.type = 'button';
  manageProjects.className = 'folder-manage';
  manageProjects.textContent = 'Manage projects…';
  folderMenu.append(folderSearch, folderItems, manageProjects);
  folderWrap.append(folderButton, folderMenu);
  var mcpToolCache = [];
  function mcpChatAllowed() {
    return localStorage.getItem('yantra_mcp_enabled') === 'true' && (typeof window.featureAllowed !== 'function' || window.featureAllowed('mcp'));
  }
  const mcpQuickWrap = document.createElement('div');
  mcpQuickWrap.className = 'model-picker-wrap';
  mcpQuickWrap.id = 'mcpQuickWrap';
  const mcpToggleButton = document.createElement('button');
  mcpToggleButton.type = 'button';
  mcpToggleButton.className = 'tool-button';
  mcpToggleButton.id = 'mcpToggle';
  mcpToggleButton.title = 'MCP servers — connect servers and let the model use their tools in chat';
  mcpToggleButton.setAttribute('aria-expanded', 'false');
  mcpToggleButton.innerHTML = '<span>⧉</span> <span>MCP</span>';
  const mcpQuickMenu = document.createElement('div');
  mcpQuickMenu.className = 'model-menu mcp-quick-menu';
  mcpQuickMenu.id = 'mcpQuickMenu';
  mcpQuickMenu.innerHTML = '<div class="mcp-quick-head"><span>MCP servers</span><label><input type="checkbox" id="mcpQuickEnabled"> Tools in chat</label></div><div id="mcpQuickList"><p class="no-models">Loading…</p></div><a class="mcp-quick-foot" href="/mcp">Open MCP page →</a>';
  mcpQuickWrap.append(mcpToggleButton, mcpQuickMenu);
  const syncMcpToggle = () => {
    const on = localStorage.getItem('yantra_mcp_enabled') === 'true';
    mcpToggleButton.setAttribute('aria-pressed', String(on));
    mcpToggleButton.classList.toggle('active', on);
    const checkbox = mcpQuickMenu.querySelector('#mcpQuickEnabled');
    if (checkbox) checkbox.checked = on;
  };
  async function renderMcpQuickList() {
    const box = mcpQuickMenu.querySelector('#mcpQuickList');
    if (!box) return;
    try {
      const data = await selfhostFetch('/api/mcp/servers');
      const servers = data.servers || [];
      box.innerHTML = servers.length ? servers.map(s => `
        <div class="mcp-quick-row">
          <span class="engine-dot ${s.status === 'connected' ? 'on' : ''}"></span>
          <span class="mcp-quick-copy"><strong>${esc(s.name)}</strong><small>${s.status === 'connected' ? `${(s.tools || []).length} tools · ${esc(s.approval || 'ask')}` : esc(s.status)}</small></span>
          ${s.status === 'connected' ? `<button type="button" class="sh-btn" data-mcp-quick-disconnect="${esc(s.id)}">Disconnect</button>` : `<button type="button" class="sh-btn sh-btn-primary" data-mcp-quick-connect="${esc(s.id)}">Connect</button>`}
        </div>`).join('') : '<p class="no-models">No MCP servers yet. Add Keenable Web Search or any stdio/HTTP server on the MCP page.</p>';
    } catch {
      box.innerHTML = '<p class="no-models">MCP API unavailable — is the server running?</p>';
    }
  }
  syncMcpToggle();
  mcpToggleButton.onclick = async () => {
    const open = !mcpQuickMenu.classList.contains('open');
    mcpQuickMenu.classList.toggle('open', open);
    mcpToggleButton.setAttribute('aria-expanded', String(open));
    if (open) { syncMcpToggle(); await renderMcpQuickList(); }
  };
  mcpQuickMenu.querySelector('#mcpQuickEnabled').onchange = async event => {
    localStorage.setItem('yantra_mcp_enabled', String(event.target.checked));
    syncMcpToggle();
    if (event.target.checked) {
      await refreshMcpToolCache().catch(() => {});
      toast(mcpToolCache.length ? `MCP enabled — ${mcpToolCache.length} tool(s) available to the model` : 'MCP enabled, but no MCP servers are connected yet.');
    } else toast('MCP tools disabled for chat');
  };
  mcpQuickMenu.addEventListener('click', async event => {
    const connectBtn = event.target.closest('[data-mcp-quick-connect]');
    const disconnectBtn = event.target.closest('[data-mcp-quick-disconnect]');
    const target = connectBtn || disconnectBtn;
    if (!target) return;
    target.disabled = true;
    try {
      if (connectBtn) await selfhostFetch('/api/mcp/connect', { method: 'POST', body: JSON.stringify({ id: connectBtn.dataset.mcpQuickConnect }) });
      else await selfhostFetch('/api/mcp/disconnect', { method: 'POST', body: JSON.stringify({ id: disconnectBtn.dataset.mcpQuickDisconnect }) });
      await refreshMcpToolCache().catch(() => {});
    } catch (error) { toast(error.message); }
    await renderMcpQuickList();
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('#mcpQuickWrap')) { mcpQuickMenu.classList.remove('open'); mcpToggleButton.setAttribute('aria-expanded', 'false'); }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { mcpQuickMenu.classList.remove('open'); mcpToggleButton.setAttribute('aria-expanded', 'false'); }
  });
  $('.tool-divider')?.before(folderWrap);
  folderWrap.before(mcpQuickWrap);
  setInterval(() => { pollMcpApprovals().catch(() => {}); }, 2000);

  function closeFolderMenu() {
    folderMenu.classList.remove('open');
    folderButton.setAttribute('aria-expanded', 'false');
  }
  folderButton.onclick = async () => {
    const open = !folderMenu.classList.contains('open');
    folderMenu.classList.toggle('open', open);
    folderButton.setAttribute('aria-expanded', String(open));
    if (open) {
      folderSearch.value = '';
      await renderFolderItems('');
      folderSearch.focus();
    }
  };
  document.addEventListener('click', event => { if (!event.target.closest('.folder-wrap')) closeFolderMenu(); });
  document.addEventListener('click', event => {
    const opts = $('#advancedOptions');
    if (opts && !opts.hidden && !event.target.closest('#moreComposerOptions') && !event.target.closest('#advancedOptions')) {
      opts.hidden = true;
      $('#moreComposerOptions')?.setAttribute('aria-expanded', 'false');
    }
    if (event.target.closest('#moreComposerOptions') || event.target.closest('#folderButton')) {
      $('#modelMenu')?.classList.remove('open');
    }
  });
  folderSearch.addEventListener('input', () => renderFolderItems(folderSearch.value.trim().toLowerCase()));
  manageProjects.onclick = () => { closeFolderMenu(); navigateTo('projects'); };

  async function renderFolderItems(query) {
    folderItems.replaceChildren();
    let projects = [];
    try { projects = (await (await fetch('/api/projects')).json()).projects || []; } catch { projects = []; }
    projects = projects.filter(root => !query || root.toLowerCase().includes(query));
    if (!projects.length) {
      const empty = document.createElement('p');
      empty.className = 'no-models';
      empty.textContent = 'No projects registered yet. Add one on the Projects page.';
      folderItems.append(empty);
      return;
    }
    for (const root of projects) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `model-option${attachedProject?.root === root ? ' selected' : ''}`;
      const copy = document.createElement('span');
      copy.className = 'option-copy';
      const strong = document.createElement('strong');
      strong.textContent = projectLabel(root);
      const small = document.createElement('small');
      small.textContent = root;
      copy.append(strong, small);
      const tag = document.createElement('span');
      tag.className = 'option-cost';
      tag.textContent = attachedProject?.root === root ? 'Attached' : 'Attach';
      item.append(copy, tag);
      item.onclick = () => { closeFolderMenu(); attachProject(root); };
      folderItems.append(item);
    }
  }

  function renderProjectContext(statusText) {
    folderButton.classList.toggle('active', Boolean(attachedProject));
    projectContext.replaceChildren();
    if (!attachedProject) { projectContext.hidden = true; return; }
    projectContext.hidden = false;
    const icon = document.createElement('span');
    icon.className = 'project-context-icon';
    icon.textContent = '▣';
    const strong = document.createElement('strong');
    strong.textContent = projectLabel(attachedProject.root);
    const meta = document.createElement('span');
    meta.className = 'project-context-meta';
    meta.textContent = statusText || (attachedProject.chunks != null ? `${attachedProject.files} files · ${attachedProject.chunks} chunks indexed` : 'Attached');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'project-context-remove';
    remove.title = 'Detach project';
    remove.setAttribute('aria-label', 'Detach project');
    remove.textContent = '×';
    remove.onclick = () => clearProjectContext();
    projectContext.append(icon, strong, meta, remove);
  }
  async function attachProject(root, options = {}) {
    attachedProject = { root };
    renderProjectContext('Indexing project…');
    if (activeSessionId && sessions[activeSessionId]) {
      sessions[activeSessionId].projectRoot = root;
      persistSessions();
    }
    try {
      const info = await projectRequest({ action: 'index', root });
      if (attachedProject?.root !== root) return;
      attachedProject = { root, files: info.files, chunks: info.chunks };
      renderProjectContext();
      if (!options.silent) toast(`${projectLabel(root)} attached · ${info.files} files indexed`);
    } catch (error) {
      if (attachedProject?.root !== root) return;
      attachedProject = null;
      renderProjectContext();
      toast(`Could not index project: ${error.message}`);
    }
  }
  function clearProjectContext(options = {}) {
    attachedProject = null;
    renderProjectContext();
    if (options.persist !== false && activeSessionId && sessions[activeSessionId]?.projectRoot) {
      delete sessions[activeSessionId].projectRoot;
      persistSessions();
    }
  }
  const originalLoadSession = loadSession;
  window.loadSession = function advancedLoadSession(id) {
    originalLoadSession(id);
    const root = sessions[activeSessionId]?.projectRoot;
    if (root) attachProject(root, { silent: true });
    else clearProjectContext({ persist: false });
  };
  const bootProjectRoot = sessions[activeSessionId]?.projectRoot;
  if (bootProjectRoot) attachProject(bootProjectRoot, { silent: true });

  const slashInput = $('#promptInput');
  const slashCommands = [
    { name: '/new', description: 'Start a new session', run: () => newSession() },
    { name: '/clear', description: 'Clear all conversations', run: () => { if (confirm('Clear all conversations?')) clearHistory(); } },
    { name: '/model', description: 'Choose a model', run: () => { $('#modelMenu').classList.add('open'); } },
    { name: '/models', description: 'Browse all models', feature: 'models', run: () => { navigateTo('models'); } },
    { name: '/folder', description: 'Attach a project folder', run: () => { folderMenu.classList.add('open'); folderButton.setAttribute('aria-expanded', 'true'); renderFolderItems(''); } },
    { name: '/projects', description: 'Open the Projects page', feature: 'projects', run: () => { navigateTo('projects'); } },
    { name: '/prompts', description: 'Open the Prompts page', feature: 'prompts', run: () => { navigateTo('prompts'); } },
    { name: '/usage', description: 'Open the Usage page', feature: 'usage', run: () => { navigateTo('usage'); } },
    { name: '/image', description: 'Open the Image studio', run: () => { navigateTo('image'); } },
    { name: '/video', description: 'Open the Video studio', run: () => { navigateTo('video'); } },
    { name: '/settings', description: 'Open the settings sidebar', run: () => { $('#settingsPanel').classList.add('open'); } },
    { name: '/theme', description: 'Toggle light/dark theme', run: () => toggleTheme() },
    { name: '/web', description: 'Toggle provider web search', feature: 'models', run: () => { $('#webSearchToggle').click(); } },
    { name: '/compress', description: 'Summarize this chat to save context', run: () => compressConversation() },
    { name: '/memory', description: 'Open the Memory page', feature: 'memory', run: () => { navigateTo('memory'); } },
    { name: '/council', description: 'Ask several models at once', feature: 'council', run: () => { navigateTo('council'); } },
    { name: '/agent', description: 'Run a multi-step agent inside a project', feature: 'agent', run: () => { navigateTo('agent'); } },
    { name: '/export', description: 'Export the current chat', run: () => exportCurrent() },
    { name: '/import', description: 'Import chats from a file', run: () => $('#importChatsFile').click() },
    { name: '/compare', description: 'Compare two models', feature: 'models', run: () => $('#compareToggle').click() },
    { name: '/mcp', description: 'Open MCP servers page', feature: 'mcp', run: () => { navigateTo('mcp'); } },
    { name: '/keenable', description: 'Connect Keenable web search (MCP)', feature: 'mcp', run: () => connectKeenableMcp().then(s => toast(`Keenable connected — ${(s.tools || []).length} tools available`)).catch(e => toast(/method not allowed/i.test(e.message) ? 'Server process is outdated — restart it with “npm start”, then try again.' : e.message)) },
    { name: '/mcptoggle', description: 'Toggle MCP tools in chat', feature: 'mcp', run: () => toggleMcpChat() },
    { name: '/stop', description: 'Stop the current generation', run: () => { if (activeController) activeController.abort(); } },
    { name: '/help', description: 'Show all commands', run: () => { slashInput.value = '/'; slashInput.dispatchEvent(new Event('input')); } },
  ];
  const slashMenu = document.createElement('div');
  slashMenu.className = 'slash-menu';
  slashMenu.id = 'slashMenu';
  slashMenu.hidden = true;
  const slashList = document.createElement('div');
  slashList.className = 'slash-items';
  const slashHint = document.createElement('div');
  slashHint.className = 'slash-hint';
  slashHint.textContent = '↑↓ navigate · Enter run · Tab complete · Esc close';
  slashMenu.append(slashList, slashHint);
  $('.composer')?.prepend(slashMenu);
  let slashItems = [];
  let slashActive = 0;
  function hideSlash() { slashMenu.hidden = true; slashItems = []; }
  function updateSlashActive() {
    slashList.querySelectorAll('.slash-item').forEach((item, index) => item.classList.toggle('active', index === slashActive));
    slashList.querySelector('.slash-item.active')?.scrollIntoView({ block: 'nearest' });
  }
  function renderSlash(query) {
    slashItems = slashCommands.filter(command => (!command.feature || featureAllowed(command.feature)) && (command.name.slice(1).startsWith(query) || command.name.slice(1).includes(query)));
    slashActive = Math.min(slashActive, Math.max(0, slashItems.length - 1));
    slashList.replaceChildren();
    slashItems.forEach((command, index) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `slash-item${index === slashActive ? ' active' : ''}`;
      const name = document.createElement('strong');
      name.textContent = command.name;
      const description = document.createElement('span');
      description.textContent = command.description;
      item.append(name, description);
      item.onmouseenter = () => { slashActive = index; updateSlashActive(); };
      item.onclick = () => { slashActive = index; runSlash(); };
      slashList.append(item);
    });
    slashMenu.hidden = !slashItems.length;
  }
  function moveSlash(step) { if (!slashItems.length) return; slashActive = (slashActive + step + slashItems.length) % slashItems.length; updateSlashActive(); }
  function completeSlash() {
    const command = slashItems[slashActive];
    if (!command) return;
    slashInput.value = `${command.name} `;
    hideSlash();
    slashInput.focus();
  }
  function runSlash() {
    const command = slashItems[slashActive];
    if (!command) return;
    slashInput.value = '';
    slashInput.style.height = '';
    hideSlash();
    command.run();
    slashInput.dispatchEvent(new Event('input'));
  }
  slashInput.addEventListener('input', () => {
    const value = slashInput.value;
    if (!value.startsWith('/') || value.includes('\n') || /\s/.test(value.slice(1))) { hideSlash(); return; }
    slashActive = 0;
    renderSlash(value.slice(1).toLowerCase());
  });

  let sessionFilter = '';
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'session-search';
  searchInput.placeholder = 'Search sessions…';
  searchInput.setAttribute('aria-label', 'Search sessions');
  $('.history-list')?.before(searchInput);
  searchInput.addEventListener('input', () => {
    sessionFilter = searchInput.value.trim().toLowerCase();
    renderHistory();
  });
  const originalRenderHistory = renderHistory;
  window.renderHistory = function advancedRenderHistory() {
    originalRenderHistory();
    document.querySelectorAll('#historyList [data-session]').forEach(item => {
      const id = item.dataset.session;
      const remove = document.createElement('span');
      remove.className = 'history-delete';
      remove.setAttribute('role', 'button');
      remove.setAttribute('tabindex', '0');
      remove.setAttribute('aria-label', 'Delete chat');
      remove.title = 'Delete this chat';
      remove.textContent = '×';
      const deleteChat = event => {
        event.stopPropagation();
        event.preventDefault();
        const session = sessions[id];
        if (!session || !confirm(`Delete "${session.title}"?`)) return;
        delete sessions[id];
        if (activeSessionId === id) activeSessionId = Object.values(sessions).sort((a, b) => b.updated - a.updated)[0]?.id || null;
        persistSessions();
        renderConversation();
        renderHistory();
        toast('Conversation deleted');
      };
      remove.addEventListener('click', deleteChat);
      remove.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') deleteChat(event);
      });
      item.append(remove);
      item.style.display = !sessionFilter || item.textContent.toLowerCase().includes(sessionFilter) ? '' : 'none';
    });
  };

  const dropOverlay = document.createElement('div');
  dropOverlay.className = 'drop-overlay';
  const dropCard = document.createElement('div');
  dropCard.className = 'drop-card';
  dropCard.textContent = 'Drop an image to attach it';
  dropOverlay.append(dropCard);
  document.body.append(dropOverlay);
  let dragDepth = 0;
  const hasFiles = event => Array.from(event.dataTransfer?.items || []).some(item => item.kind === 'file');
  window.addEventListener('dragenter', event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    dropOverlay.classList.add('show');
  });
  window.addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropOverlay.classList.remove('show');
  });
  window.addEventListener('drop', event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove('show');
    const file = Array.from(event.dataTransfer.files)[0];
    if (file) showReference(file);
  });
  document.addEventListener('paste', event => {
    const file = Array.from(event.clipboardData?.files || [])[0];
    if (!file || !file.type.startsWith('image/')) return;
    event.preventDefault();
    showReference(file);
  });

  const promptInput = $('#promptInput');
  const autoGrow = () => {
    promptInput.style.height = 'auto';
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 240)}px`;
  };
  promptInput.addEventListener('input', autoGrow);
  autoGrow();

  const jumpButton = document.createElement('button');
  jumpButton.type = 'button';
  jumpButton.className = 'jump-to-bottom';
  jumpButton.textContent = '↓';
  jumpButton.title = 'Jump to the latest message';
  jumpButton.hidden = true;
  $('#workspace')?.append(jumpButton);
  jumpButton.onclick = () => $('#conversation').scrollTo({ top: $('#conversation').scrollHeight, behavior: 'smooth' });
  $('#conversation')?.addEventListener('scroll', () => {
    const convo = $('#conversation');
    jumpButton.hidden = convo.scrollHeight - convo.scrollTop - convo.clientHeight < 160;
  });

  function exportMarkdown() {
    const session = sessions[activeSessionId];
    if (!session) { toast('Select a chat to export'); return; }
    const body = session.messages
      .map(message => `**${message.role === 'user' ? 'You' : 'YANTRA'}**\n\n${message.content}\n`)
      .join('\n');
    const blob = new Blob([`# ${session.title}\n\n${body}`], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `yantra-${session.title.replace(/[^a-z0-9-_]+/gi, '-').slice(0, 40) || 'chat'}.md`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openAnalytics() {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop open';
    const card = document.createElement('div');
    card.className = 'provider-modal';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'modal-close';
    close.textContent = '×';
    close.onclick = () => backdrop.remove();
    const title = document.createElement('h2');
    title.textContent = 'Usage breakdown';
    const description = document.createElement('p');
    description.textContent = 'Estimated spend per model on this device. Provider usage reports are authoritative.';
    const list = document.createElement('div');
    list.className = 'analytics-list';
    const entries = collectUsage().totals;
    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'command-empty';
      empty.textContent = 'No usage recorded yet.';
      list.append(empty);
    }
    for (const [name, cost] of entries) {
      const row = document.createElement('div');
      row.className = 'analytics-row';
      const label = document.createElement('span');
      label.textContent = name;
      const amount = document.createElement('span');
      amount.textContent = `$${cost.toFixed(4)}`;
      row.append(label, amount);
      list.append(row);
    }
    const total = document.createElement('div');
    total.className = 'analytics-row total-row';
    const totalLabel = document.createElement('span');
    totalLabel.textContent = 'Total';
    const totalAmount = document.createElement('span');
    totalAmount.textContent = `$${entries.reduce((sum, [, cost]) => sum + cost, 0).toFixed(4)}`;
    total.append(totalLabel, totalAmount);
    card.append(close, title, description, list, total);
    backdrop.append(card);
    document.body.append(backdrop);
    backdrop.addEventListener('click', event => { if (event.target === backdrop) backdrop.remove(); });
    close.focus();
  }

  const palette = document.createElement('div');
  palette.className = 'command-backdrop';
  palette.hidden = true;
  palette.innerHTML = '<div class="command-panel" role="dialog" aria-modal="true" aria-label="Command palette"><input id="commandInput" type="text" placeholder="Search commands and sessions…" autocomplete="off" spellcheck="false" aria-label="Search commands" /><div class="command-results" id="commandResults"></div></div>';
  document.body.append(palette);
  const commandInput = $('#commandInput');
  const commandResults = $('#commandResults');
  let paletteItems = [];
  let paletteActive = 0;

  const commands = () => [
    { label: 'New session', hint: 'Ctrl Shift N', run: () => newSession() },
    { label: 'Toggle theme', hint: 'Ctrl Shift T', run: toggleTheme },
    { label: 'Connect a provider', feature: 'models', run: () => $('#providerModal').classList.add('open') },
    { label: 'Open settings panel', run: () => $('#settingsPanel').classList.add('open') },
    { label: 'Open models page', feature: 'models', run: () => { navigateTo('models'); } },
    { label: 'Open prompts page', feature: 'prompts', run: () => { navigateTo('prompts'); } },
    { label: 'Open projects page', feature: 'projects', run: () => { navigateTo('projects'); } },
    { label: 'Open MCP servers', hint: '/mcp', feature: 'mcp', run: () => { navigateTo('mcp'); } },
    { label: 'Toggle MCP tools in chat', hint: '/mcptoggle', feature: 'mcp', run: () => toggleMcpChat() },
    { label: 'Connect Keenable web search', hint: '/keenable', feature: 'mcp', run: () => connectKeenableMcp().then(s => toast(`Keenable connected — ${(s.tools || []).length} tools available`)).catch(e => toast(/method not allowed/i.test(e.message) ? 'Server process is outdated — restart it with “npm start”, then try again.' : e.message)) },
    { label: 'Switch to chat', run: () => setMode('chat') },
    { label: 'Switch to image studio', run: () => setMode('image') },
    { label: 'Switch to video studio', run: () => setMode('video') },
    { label: 'Export all chats (JSON)', run: () => exportAll() },
    { label: 'Export current chat (Markdown)', run: exportMarkdown },
    { label: 'Delete current conversation', run: () => deleteCurrent() },
    { label: 'Usage breakdown', feature: 'usage', run: () => { navigateTo('usage'); } },
    { label: 'Clear local YANTRA data…', run: () => $('#clearAllData').click() },
  ];

  function fuzzyScore(query, text) {
    if (!query) return 1;
    const q = query.toLowerCase();
    const t = text.toLowerCase();
    let qi = 0;
    let score = 0;
    let last = -1;
    for (let i = 0; i < t.length && qi < q.length; i += 1) {
      if (t[i] === q[qi]) {
        score += last === i - 1 ? 2 : 1;
        last = i;
        qi += 1;
      }
    }
    return qi === q.length ? score : 0;
  }

  function runPaletteItem(item) {
    closePalette();
    Promise.resolve()
      .then(() => item.run())
      .catch(error => toast(error.message));
  }

  function renderPalette(query) {
    const sessionItems = Object.values(sessions)
      .sort((a, b) => (b.updated || 0) - (a.updated || 0))
      .map(session => ({ label: session.title || 'Untitled', hint: 'Chat', run: () => loadSession(session.id) }));
    const scored = [...commands(), ...sessionItems]
      .filter(item => !item.feature || featureAllowed(item.feature))
      .map(item => ({ item, score: fuzzyScore(query, item.label) }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map(entry => entry.item);
    paletteItems = scored;
    if (paletteActive >= scored.length) paletteActive = 0;
    commandResults.replaceChildren();
    if (!scored.length) {
      const empty = document.createElement('div');
      empty.className = 'command-empty';
      empty.textContent = 'No matching commands or chats.';
      commandResults.append(empty);
      return;
    }
    scored.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `command-item${index === paletteActive ? ' active' : ''}`;
      const label = document.createElement('span');
      label.textContent = item.label;
      button.append(label);
      if (item.hint) {
        const hint = document.createElement('span');
        hint.className = 'hint';
        hint.textContent = item.hint;
        button.append(hint);
      }
      button.onmouseenter = () => { paletteActive = index; renderPaletteActive(); };
      button.onclick = () => runPaletteItem(item);
      commandResults.append(button);
    });
  }

  function renderPaletteActive() {
    commandResults.querySelectorAll('.command-item').forEach((button, index) => {
      button.classList.toggle('active', index === paletteActive);
    });
    commandResults.querySelector('.command-item.active')?.scrollIntoView({ block: 'nearest' });
  }

  function openPalette() {
    palette.hidden = false;
    commandInput.value = '';
    paletteActive = 0;
    renderPalette('');
    commandInput.focus();
  }
  function closePalette() { palette.hidden = true; }
  function togglePalette() { palette.hidden ? openPalette() : closePalette(); }

  commandInput.addEventListener('input', () => { paletteActive = 0; renderPalette(commandInput.value.trim()); });
  commandInput.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      paletteActive = Math.min(paletteItems.length - 1, paletteActive + 1);
      renderPaletteActive();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      paletteActive = Math.max(0, paletteActive - 1);
      renderPaletteActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = paletteItems[paletteActive];
      if (item) runPaletteItem(item);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    }
    event.stopPropagation();
  });
  palette.addEventListener('click', event => { if (event.target === palette) closePalette(); });

  const providerBadges = {
    OpenAI: ['◎', 'logo-openai'],
    Anthropic: ['✳', 'logo-anthropic'],
    'Google AI Studio': ['✦', 'logo-google'],
    OpenRouter: ['◈', 'logo-google'],
    'Custom OpenAI-compatible': ['◈', 'logo-google'],
  };
  function prettyModelName(id) {
    for (const entries of Object.values(catalog)) {
      const known = entries.find(entry => entry[0] === id);
      if (known) return known[1];
    }
    return String(id).replace(/^models\//, '').split('/').pop()
      .split(/[-_]/).filter(Boolean)
      .map(part => /^gpt$/i.test(part) ? 'GPT' : /^o\d$/i.test(part) ? part.toUpperCase() : /^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  function isNonChatModel(id) {
    return /embed|whisper|tts|audio|moderation|transcribe|speech|dall-e|image|imagen|veo|video|sora|rerank|guard/i.test(String(id));
  }

  const providerPresets = {
    'xAI (Grok)': { base: 'https://api.x.ai/v1', models: [['grok-4', 'Grok 4'], ['grok-3', 'Grok 3'], ['grok-3-mini', 'Grok 3 mini'], ['grok-2-vision-1212', 'Grok 2 Vision']] },
    DeepSeek: { base: 'https://api.deepseek.com/v1', models: [['deepseek-chat', 'DeepSeek Chat'], ['deepseek-reasoner', 'DeepSeek Reasoner']] },
    Mistral: { base: 'https://api.mistral.ai/v1', models: [['mistral-large-latest', 'Mistral Large'], ['mistral-small-latest', 'Mistral Small'], ['pixtral-large-latest', 'Pixtral Large'], ['codestral-latest', 'Codestral']] },
    Groq: { base: 'https://api.groq.com/openai/v1', models: [['llama-3.3-70b-versatile', 'Llama 3.3 70B'], ['llama-3.1-8b-instant', 'Llama 3.1 8B'], ['gemma2-9b-it', 'Gemma 2 9B']] },
    'Together AI': { base: 'https://api.together.xyz/v1', models: [['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Llama 3.3 70B Turbo'], ['Qwen/Qwen2.5-72B-Instruct-Turbo', 'Qwen 2.5 72B Turbo']] },
    Perplexity: { base: 'https://api.perplexity.ai', models: [['sonar', 'Sonar'], ['sonar-pro', 'Sonar Pro'], ['sonar-reasoning', 'Sonar Reasoning']] },
    Cohere: { base: 'https://api.cohere.ai/compatibility/v1', models: [['command-a-03-2025', 'Command A'], ['command-r-plus-08-2024', 'Command R+']] },
    Fireworks: { base: 'https://api.fireworks.ai/inference/v1', models: [['accounts/fireworks/models/llama-v3p3-70b-instruct', 'Llama 3.3 70B']] },
    Cerebras: { base: 'https://api.cerebras.ai/v1', models: [['llama-3.3-70b', 'Llama 3.3 70B'], ['llama3.1-8b', 'Llama 3.1 8B']] },
    Moonshot: { base: 'https://api.moonshot.ai/v1', models: [['kimi-k2-0905-preview', 'Kimi K2'], ['moonshot-v1-128k', 'Moonshot 128k']] },
    'Z.ai (GLM)': { base: 'https://api.z.ai/api/paas/v4', models: [['glm-4.6', 'GLM-4.6'], ['glm-4.5-air', 'GLM-4.5 Air']] },
    'Alibaba (Qwen)': { base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', models: [['qwen-max', 'Qwen Max'], ['qwen-plus', 'Qwen Plus'], ['qwen-vl-plus', 'Qwen VL Plus']] },
    MiniMax: { base: 'https://api.minimax.io/v1', models: [['MiniMax-M2', 'MiniMax M2'], ['abab6.5s-chat', 'abab 6.5s']] },
    'Ollama (local)': { base: 'http://localhost:11434/v1', models: [['llama3.2', 'Llama 3.2'], ['qwen2.5', 'Qwen 2.5']], local: true },
    'LM Studio (local)': { base: 'http://localhost:1234/v1', models: [['local-model', 'Local model']], local: true },
    // Additional free-tier providers (API keys required, most have rate limits)
    'Hugging Face Inference API': { base: 'https://api-inference.huggingface.io/v1', models: [['mistralai/Mistral-7B-Instruct-v0.2', 'Mistral-7B Instruct'], ['google/gemma-2b-it', 'Gemma 2B']] },
    'OpenRouter': { base: 'https://openrouter.ai/api/v1', models: [['google/gemini-2.0-flash-001', 'Gemini 2.0 Flash'], ['meta-llama/llama-3.1-8b-instruct', 'Llama 3.1 8B Instruct']] },
  };
  for (const [name, preset] of Object.entries(providerPresets)) {
    if (!catalog[name]) catalog[name] = preset.models.map(([id, label]) => [id, label, '◈', 'logo-google']);
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    $('#providerSelect')?.append(option);
  }

  function syncCustomProviderFields() {
    const select = $('#providerSelect');
    const custom = select.value === 'Custom OpenAI-compatible';
    const preset = providerPresets[select.value];
    const baseField = $('#customBaseUrl');
    const baseLabel = $('#baseUrlLabel');
    let note = $('#presetNote');
    if (custom) {
      if (baseLabel) { baseLabel.hidden = false; baseLabel.textContent = 'Compatible API base URL'; }
      if (baseField) baseField.hidden = false;
      note?.remove();
    } else if (preset) {
      if (baseLabel) { baseLabel.hidden = false; baseLabel.textContent = 'API base URL'; }
      if (baseField) { baseField.hidden = false; baseField.value = preset.base; }
      if (!note) {
        note = document.createElement('span');
        note.id = 'presetNote';
        note.className = 'preset-note';
      }
      if (baseField) baseField.after(note);
      note.textContent = preset.local ? 'Local endpoints need the server started with ALLOW_PRIVATE_ENDPOINTS=1.' : '';
      note.hidden = !preset.local;
    } else {
      note?.remove();
      if (baseLabel) baseLabel.hidden = true;
      if (baseField) { baseField.hidden = true; baseField.value = ''; }
    }
    if (!custom) {
      for (const selector of ['#customFormat', '#customFormatLabel', '#customProviderName', '#customProviderNameLabel']) $(selector)?.remove();
      return;
    }
    if (!$('#customProviderName')) {
      const nameLabel = document.createElement('label');
      nameLabel.id = 'customProviderNameLabel';
      nameLabel.htmlFor = 'customProviderName';
      nameLabel.textContent = 'Provider name';
      const nameInput = document.createElement('input');
      nameInput.id = 'customProviderName';
      nameInput.type = 'text';
      nameInput.autocomplete = 'off';
      nameInput.placeholder = 'e.g. Groq, Together, My gateway';
      const formatLabel = document.createElement('label');
      formatLabel.id = 'customFormatLabel';
      formatLabel.htmlFor = 'customFormat';
      formatLabel.textContent = 'API format';
      const format = document.createElement('select');
      format.id = 'customFormat';
      [['openai', 'OpenAI-compatible'], ['anthropic', 'Anthropic-compatible'], ['google', 'Google-compatible']].forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        format.append(option);
      });
      select.after(nameLabel, nameInput, formatLabel, format);
    } else {
      select.after($('#customProviderNameLabel'), $('#customProviderName'), $('#customFormatLabel'), $('#customFormat'));
    }
    const modelLabel = $('#customModelLabel');
    if (modelLabel) modelLabel.textContent = 'Model names (comma separated)';
    const modelInput = $('#customModel');
    if (modelInput) modelInput.placeholder = 'e.g. my-chat-model, my-vision-model';
  }
  $('#providerSelect').addEventListener('change', syncCustomProviderFields);
  syncCustomProviderFields();

  const originalApi = api;
  window.api = async function advancedApi(path, body, signal) {
    if (body && body.provider && !body.format) {
      const credential = getProviders().find(provider => provider.name === body.provider);
      if (credential?.format) body = { ...body, format: credential.format };
    }
    if (body && (path === '/api/chat' || path === '/api/chat/stream') && mcpChatAllowed()) {
      try {
        if (!mcpToolCache.length) await refreshMcpToolCache();
        if (mcpToolCache.length) body = { ...body, mcpTools: mcpToolCache };
      } catch { /* MCP unavailable; send without tools */ }
    }
    try {
      return await originalApi(path, body, signal);
    } catch (error) {
      if (path !== '/api/chat' || body?.webSearch !== true) throw error;
      const result = await originalApi(path, { ...body, webSearch: false }, signal);
      toast('Web search is not available for this model - answered without it');
      return result;
    }
  };

  const providerStatus = document.createElement('div');
  providerStatus.id = 'providerTestStatus';
  providerStatus.className = 'provider-test-status';
  providerStatus.setAttribute('role', 'status');
  const saveAnyway = document.createElement('button');
  saveAnyway.type = 'button';
  saveAnyway.id = 'saveProviderAnyway';
  saveAnyway.className = 'modal-secondary';
  saveAnyway.textContent = 'Save without verifying';
  saveAnyway.hidden = true;
  $('#saveProvider').after(providerStatus, saveAnyway);

  function storeProvider(displayName, key, baseUrl, format, icon, cls, models) {
    const connected = getProviders().filter(provider => provider.name !== displayName);
    connected.push({ name: displayName, key, baseUrl, ...(format ? { format } : {}), icon, cls, models });
    localStorage.setItem('yantra_providers', JSON.stringify(connected));
    renderProviders();
    if (!activeSessionId) newSession();
  }

  $('#saveProvider').onclick = async () => {
    const name = $('#providerSelect').value;
    const key = $('#apiKeyInput').value.trim();
    const baseUrl = $('#customBaseUrl').value.trim();
    const custom = name === 'Custom OpenAI-compatible';
    const customModel = $('#customModel')?.value.trim();
    const customName = $('#customProviderName')?.value.trim();
    const customFormat = $('#customFormat')?.value || 'openai';
    const displayName = custom ? customName : name;
    const customModels = (customModel || '').split(/[,\n]/).map(value => value.trim()).filter(Boolean);
    const report = (text, kind) => { providerStatus.textContent = text; providerStatus.dataset.kind = kind || ''; };
    saveAnyway.hidden = true;
    const isLocalProvider = providerPresets[name]?.local === true;
    const preset = providerPresets[name];
    // For self-hosted: show helpful guidance
    if (isLocalProvider) {
      if (!baseUrl && name !== 'Ollama (local)' && name !== 'LM Studio (local)') {
        report('For self-hosted providers, enter your local server URL (e.g., http://localhost:8080/v1)', 'info');
      } else if (!baseUrl && (name === 'Ollama (local)' || name === 'LM Studio (local)')) {
        report('Using default preset URL. Start your local server first.', 'info');
      }
    }
    if (!key && !isLocalProvider) { report('Enter the provider API key.', 'error'); toast('Enter the provider API key'); return; }
    if (custom && (!customName || !baseUrl || !customModels.length)) { report('Enter a provider name, base URL and at least one model.', 'error'); toast('Fill in provider name, base URL and models'); return; }
    if (custom && ['OpenAI', 'Anthropic', 'Google AI Studio', 'OpenRouter', 'Custom OpenAI-compatible'].includes(customName)) { report('Choose a different provider name.', 'error'); toast('Choose a different provider name'); return; }
    const [icon, cls] = providerBadges[name] || ['◈', 'logo-google'];
    const candidate = custom
      ? { provider: name, model: customModels[0], apiKey: key, baseUrl, format: customFormat }
      : { provider: name, model: catalog[name]?.[0]?.[0], apiKey: key, ...(providerPresets[name] && baseUrl ? { baseUrl } : {}) };
    const button = $('#saveProvider');
    button.disabled = true;
    button.textContent = 'Testing provider key…';
    report('Testing key and listing models…', 'pending');
    try {
      const checked = await api('/api/test', candidate);
      const listed = Array.isArray(checked.models) ? checked.models.filter(id => typeof id === 'string' && id) : [];
      const fallback = custom ? customModels : (catalog[name] || []).map(entry => entry[0]);
      const ids = [...new Set([...customModels, ...(listed.length ? listed : fallback)])].slice(0, 300);
      const models = ids.map(id => ({ id, name: prettyModelName(id), icon, cls }));
      if (!models.length) throw Error('No usable models were reported by this provider.');
      storeProvider(displayName, key, baseUrl, custom ? customFormat : '', icon, cls, models);
      $('#apiKeyInput').value = '';
      $('#customBaseUrl').value = '';
      if ($('#customProviderName')) $('#customProviderName').value = '';
      if ($('#customModel')) $('#customModel').value = '';
      $('#providerModal').classList.remove('open');
      report('', '');
      toast(`${displayName} connected · ${models.length} models available`);
    } catch (error) {
      report(`${error.message} You can fix the details and retry, or save the provider unverified.`, 'error');
      toast(`Key test failed: ${error.message}`);
      if (custom) {
        saveAnyway.hidden = false;
        saveAnyway.onclick = () => {
          const models = customModels.map(id => ({ id, name: prettyModelName(id), icon, cls }));
          storeProvider(displayName, key, baseUrl, customFormat, icon, cls, models);
          $('#providerModal').classList.remove('open');
          toast(`${displayName} saved · ${models.length} unverified models`);
        };
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Test and save key';
    }
  };
  $('#providerModal').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    if (event.target instanceof HTMLTextAreaElement) return;
    if (event.target.id === 'saveProvider' || event.target.id === 'saveProviderAnyway') return;
    event.preventDefault();
    $('#saveProvider').click();
  });

  let modelMenuQuery = '';
  function enhanceModelMenu() {
    const menu = $('#modelMenu');
    if (!menu) return;
    menu.querySelectorAll('.model-search').forEach(node => node.remove());
    const options = [...menu.querySelectorAll('.model-option')];
    if (!options.length) return;
    const models = allModels();
    const providerList = getProviders();
    options.forEach((option, index) => { option.dataset.modelId = models[index]?.model || ''; option.dataset.provider = models[index]?.provider || ''; });
    const empty = document.createElement('p');
    empty.className = 'no-models';
    empty.textContent = 'No matching models.';
    const apply = query => {
      let visible = 0;
      const caps = loadJSON('yantra_model_caps', {});
      options.forEach(option => {
        const provider = providerList.find(item => item.name === option.dataset.provider);
        const override = caps[`${option.dataset.provider}|${option.dataset.modelId}`]?.chat;
        const chatCapable = override ?? (provider ? modelCapabilities(option.dataset.modelId, provider).chat : true);
        const hidden = !chatCapable || (query && !option.textContent.toLowerCase().includes(query));
        option.style.display = hidden ? 'none' : '';
        if (!hidden) visible += 1;
      });
      empty.style.display = visible ? 'none' : 'block';
    };
    if (options.length > 8) {
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'model-search';
      search.placeholder = `Filter ${options.length} models…`;
      search.value = modelMenuQuery;
      search.setAttribute('aria-label', 'Filter models');
      search.addEventListener('input', () => { modelMenuQuery = search.value.trim().toLowerCase(); apply(modelMenuQuery); });
      search.addEventListener('keydown', event => event.stopPropagation());
      menu.prepend(search);
      apply(modelMenuQuery);
    } else {
      apply('');
    }
    menu.append(empty);
  }
  const originalRenderModels = renderModels;
  window.renderModels = function advancedRenderModels() {
    originalRenderModels();
    enhanceModelMenu();
  };
  $('#modelButton')?.addEventListener('click', () => {
    if ($('#modelMenu')?.classList.contains('open')) enhanceModelMenu();
  });

  const originalRenderProviders = renderProviders;
  window.renderProviders = function advancedRenderProviders() {
    originalRenderProviders();
    if (selectedModel && selectedModel.model == null && selectedModel.id) selectedModel = { ...selectedModel, model: selectedModel.id };
    document.querySelectorAll('#providerList .provider-card').forEach(card => {
      const name = card.dataset.provider;
      const remove = card.querySelector('[data-remove]');
      if (!remove) return;
      const refresh = document.createElement('button');
      refresh.type = 'button';
      refresh.className = 'provider-refresh';
      refresh.title = `Refresh the model list for ${name}`;
      refresh.textContent = '↻';
      refresh.onclick = async event => {
        event.stopPropagation();
        const credential = getProviders().find(provider => provider.name === name);
        if (!credential) return;
        refresh.disabled = true;
        refresh.textContent = '…';
        try {
          const checked = await api('/api/test', { provider: name, model: credential.models[0]?.id || 'model', apiKey: credential.key, ...(credential.baseUrl ? { baseUrl: credential.baseUrl } : {}), ...(credential.format ? { format: credential.format } : {}) });
          const listed = Array.isArray(checked.models) ? checked.models.filter(id => typeof id === 'string' && id) : [];
          if (!listed.length) { toast(`${name} did not report any models`); return; }
          const models = listed.slice(0, 300).map(id => ({ id, name: prettyModelName(id), icon: credential.icon, cls: credential.cls }));
          localStorage.setItem('yantra_providers', JSON.stringify(getProviders().map(provider => provider.name === name ? { ...provider, models } : provider)));
          if (selectedModel?.provider === name) selectedModel = { provider: name, ...models[0], detail: 'Connected · provider billing applies' };
          renderProviders();
          toast(`${name} · ${models.length} models refreshed`);
        } catch (error) {
          toast(`Refresh failed: ${error.message}`);
        } finally {
          refresh.disabled = false;
          refresh.textContent = '↻';
        }
      };
      remove.before(refresh);
    });
  };

  const studioOutputState = { image: [], video: [] };
  const studioIdeas = {
    image: [
      'A neon-lit Tokyo alley in the rain, cinematic wide shot, reflections everywhere',
      'Isometric tiny greenhouse on a floating island, soft pastel light, whimsical',
      'Studio portrait of an astronaut calmly sipping coffee, dramatic rim lighting',
      'Macro photo of a dew-covered spider web at sunrise, shallow depth of field',
      'Retro-futuristic travel poster for Mars, bold shapes, warm gradient sky',
    ],
    video: [
      'Slow drone shot over a misty mountain lake at sunrise, gentle movement',
      'A paper boat sailing down a rainy city street, macro lens, cinematic',
      'Timelapse of clouds rolling over a desert canyon, golden hour',
      'Close-up of coffee being poured into a glass cup, slow motion, warm light',
      'A lantern floating up into a night sky full of stars, dreamy atmosphere',
    ],
  };
  const imageModelPattern = /image|imagen|dall-e|flux|diffusion|stable|sd\d|midjourney|kandinsky|playground/i;
  const videoModelPattern = /veo|sora|video|kling|runway|luma|pika/i;

  function sizeForRatio(ratio) {
    if (ratio === '1:1') return '1024x1024';
    if (['9:16', '3:4', '2:3'].includes(ratio)) return '1024x1536';
    return '1536x1024';
  }

  function advancedRenderStudio() {
    const image = mode === 'image';
    const hostedMode = Boolean(window.getSetupMode && window.getSetupMode() === 'hosted');
    const pattern = image ? imageModelPattern : videoModelPattern;
    const outputKey = image ? 'image' : 'video';
    $('#composerWrap').style.display = 'none';
    $('#conversation').style.display = 'none';
    const jumpButton = $('.jump-to-bottom');
    if (jumpButton) jumpButton.hidden = true;
    $('.studio-view')?.remove();
    const view = document.createElement('div');
    view.className = 'studio-view';
    view.id = 'studioView';
    view.innerHTML = `
      <div class="studio-heading">
        <div>
          <span class="studio-kicker">Create</span>
          <h1>${image ? 'Image studio' : 'Video studio'}</h1>
          <p>${hostedMode ? 'Admin-managed YANTRA hosted generation. Credits are deducted from your account.' : 'Describe it, choose a provider, generate. Your provider bills you directly.'}</p>
        </div>
        <span class="studio-tag">${image ? 'Image generation' : 'Video generation'}</span>
      </div>
      <div class="studio-grid">
        <div class="studio-controls">
          <div class="studio-field">
            <label for="studioProvider">Provider</label>
            <select id="studioProvider" ${hostedMode ? 'hidden' : ''}></select>
          </div>
          <div class="studio-row">
            <div class="studio-field"><label for="studioModel">${hostedMode ? 'Hosted model' : 'Model'}</label><select id="studioModel"></select></div>
            <div class="studio-field"><label for="studioRatio">Aspect ratio</label><select id="studioRatio"></select></div>
          </div>
          <div class="studio-field">
            <label for="studioPrompt">Describe what you want to make</label>
            <textarea id="studioPrompt" rows="4" placeholder="${image ? 'Describe the image you want to generate…' : 'Describe the video you want to generate…'}"></textarea>
            <div class="studio-prompt-foot"><span id="studioPromptCount">0 characters</span><button type="button" id="studioIdea">Surprise me</button></div>
          </div>
          <div class="studio-field">
            <label>Reference image <span class="studio-optional">(optional)</span></label>
            <div class="studio-reference" id="studioReference">
              <span class="studio-ref-icon">▧</span>
              <img id="studioRefThumb" class="studio-ref-thumb" hidden alt="Reference image" />
              <span id="referenceLabel">No reference attached</span>
              <button type="button" id="studioAttach">Choose</button>
              <button type="button" id="studioClearRef" hidden>Clear</button>
            </div>
          </div>
          <div class="studio-field">
            <label>Billing</label>
            <div class="studio-reference"><span>＄</span><span>${hostedMode ? 'Credits are deducted from your YANTRA Hosted balance using admin pricing.' : 'Charged by your chosen AI provider. Check their pricing and balance.'}</span></div>
          </div>
          <div class="studio-footer">
            <p class="studio-hint" id="studioHint"></p>
            <div class="studio-actions">
              <button class="studio-submit" id="generateButton">Generate ${image ? 'image' : 'video'} · real API</button>
              <button class="studio-stop" id="studioStop" hidden>Stop</button>
            </div>
          </div>
        </div>
        <div class="studio-output" id="studioOutput"></div>
      </div>`;
    $('#workspace').insertBefore(view, $('#composerWrap'));

    const providerSelect = $('#studioProvider');
    const modelSelect = $('#studioModel');
    const ratioSelect = $('#studioRatio');
    const promptEl = $('#studioPrompt');
    const promptCount = $('#studioPromptCount');
    const generateButton = $('#generateButton');
    const stopButton = $('#studioStop');
    const hint = $('#studioHint');
    const output = $('#studioOutput');
    const refThumb = $('#studioRefThumb');
    const refLabel = $('#referenceLabel');
    const clearRef = $('#studioClearRef');
    const refInput = document.createElement('input');
    refInput.type = 'file';
    refInput.id = 'studioImageInput';
    refInput.accept = 'image/png,image/jpeg,image/webp,image/gif';
    refInput.hidden = true;
    view.append(refInput);
    let studioReference = referenceImage ? { ...referenceImage } : null;

    (image ? ['1:1', '16:9', '9:16', '4:3', '3:4'] : ['16:9', '9:16']).forEach(ratio => ratioSelect.append(new Option(ratio, ratio)));
    ratioSelect.value = image ? '1:1' : '16:9';

    function connectedProviders() {
      return getProviders().filter(provider => provider.models?.length);
    }
    function hostedModels() {
      return (hostedCatalog.models || []).filter(m => m.kind === outputKey && m.enabled !== false);
    }
    function currentProvider() {
      if (hostedMode) return hostedModels().length ? { name: 'YANTRA Hosted', models: hostedModels() } : null;
      return connectedProviders().find(provider => provider.name === providerSelect.value);
    }
    function currentHostedModel() {
      if (!hostedMode) return null;
      const list = hostedModels();
      const chosen = modelSelect.value;
      return list.find(m => m.id === chosen) || list[0] || null;
    }
    function syncReference() {
      if (studioReference) {
        refThumb.src = studioReference.url;
        refThumb.hidden = false;
        refLabel.textContent = 'Reference attached';
        clearRef.hidden = false;
      } else {
        refThumb.hidden = true;
        refThumb.removeAttribute('src');
        refLabel.textContent = 'No reference attached';
        clearRef.hidden = true;
      }
    }
    function fillModels() {
      const provider = currentProvider();
      const models = hostedMode ? (provider?.models || []) : [...(provider?.models || [])].filter(model => modelCapabilities(model.id, provider)[outputKey]);
      const previous = modelSelect.value;
      if (!hostedMode) models.sort((a, b) => Number(pattern.test(b.id)) - Number(pattern.test(a.id)));
      modelSelect.replaceChildren();
      for (const model of models) modelSelect.append(new Option(hostedMode ? hostedModelLabel(model) : model.name, model.id));
      if (models.some(model => model.id === previous)) modelSelect.value = previous;
      modelSelect.disabled = !models.length;
      syncCapability();
    }
    function syncCapability() {
      const provider = currentProvider();
      const modelId = modelSelect.value;
      const anthropicLike = !hostedMode && provider && (provider.name === 'Anthropic' || provider.format === 'anthropic');
      const likely = !hostedMode && modelId && pattern.test(modelId);
      generateButton.disabled = Boolean(busy) || !provider || !modelId || Boolean(anthropicLike);
      hint.dataset.kind = 'capability';
      if (hostedMode) hint.textContent = hostedModels().length ? 'Credits are deducted from your YANTRA Hosted balance.' : 'Ask an admin to configure a hosted ' + outputKey + ' model.';
      else if (!connectedProviders().length) hint.textContent = 'Connect a provider to start generating.';
      else if (anthropicLike) hint.textContent = `This provider does not support ${image ? 'image' : 'video'} generation. Choose another provider.`;
      else if (modelId && !likely) hint.textContent = `Heads up: "${modelId}" may not be a ${image ? 'image' : 'video'} model. If generation fails, try another model.`;
      else hint.textContent = image ? 'Tip: mention style, lighting and composition for better results.' : 'Tip: video generation can take a few minutes. Keep this tab open.';
    }
    function fillProviders() {
      if (hostedMode) {
        const list = hostedModels();
        providerSelect.replaceChildren(new Option(list.length ? 'YANTRA Hosted' : 'No hosted ' + outputKey + ' model configured', ''));
        fillModels();
        return;
      }
      const providers = connectedProviders().filter(provider => provider.models.some(model => modelCapabilities(model.id, provider)[outputKey]));
      providerSelect.replaceChildren();
      if (!providers.length) {
        providerSelect.append(new Option(`No ${image ? 'image' : 'video'}-capable provider connected`, ''));
        fillModels();
        return;
      }
      for (const provider of providers) providerSelect.append(new Option(provider.name, provider.name));
      const preferred = providers.find(provider => provider.models.some(model => pattern.test(model.id))) || providers[0];
      providerSelect.value = preferred.name;
      fillModels();
    }

    providerSelect.onchange = fillModels;
    promptEl.addEventListener('input', () => {
      const value = promptEl.value;
      promptCount.textContent = `${value.length} characters · ~${Math.ceil(value.length / 4)} tokens`;
    });
    $('#studioIdea').onclick = () => {
      const ideas = studioIdeas[outputKey];
      promptEl.value = ideas[Math.floor(Math.random() * ideas.length)];
      promptEl.dispatchEvent(new Event('input'));
      promptEl.focus();
    };
    $('#studioAttach').onclick = () => refInput.click();
    refInput.onchange = () => {
      const file = refInput.files?.[0];
      refInput.value = '';
      if (!file) return;
      fileData(file).then(data => { studioReference = data; syncReference(); }).catch(error => toast(error.message));
    };
    clearRef.onclick = () => { studioReference = null; syncReference(); };
    stopButton.onclick = () => { if (activeController) activeController.abort(); };

    function emptyOutput() {
      const wrap = document.createElement('div');
      wrap.className = 'output-empty';
      const symbol = document.createElement('div');
      symbol.className = 'output-symbol';
      symbol.textContent = image ? '▧' : '▷';
      const strong = document.createElement('strong');
      strong.textContent = 'Real generation output';
      const p = document.createElement('p');
      p.textContent = hostedMode ? (hostedModels().length ? 'Generated media will appear here.' : 'Ask an admin to configure a hosted model to begin.') : (connectedProviders().length ? 'Generated media will appear here.' : 'Connect and test a provider key to begin.');
      wrap.append(symbol, strong, p);
      return wrap;
    }
    function renderOutput() {
      const items = studioOutputState[outputKey];
      if (!items.length) {
        output.classList.remove('has-results');
        output.replaceChildren(emptyOutput());
        return;
      }
      output.classList.add('has-results');
      const list = document.createElement('div');
      list.className = 'output-history';
      for (const item of items) list.append(renderOutputItem(item));
      output.replaceChildren(list);
    }
    function renderOutputItem(item) {
      const card = document.createElement('div');
      card.className = 'output-item';
      let media;
      if (item.kind === 'image') {
        media = document.createElement('img');
        media.alt = 'AI-generated image';
      } else {
        media = document.createElement('video');
        media.controls = true;
        media.playsInline = true;
      }
      media.className = 'output-media';
      media.src = item.src;
      const meta = document.createElement('div');
      meta.className = 'output-meta';
      const title = document.createElement('strong');
      title.textContent = item.model;
      const time = document.createElement('span');
      time.textContent = new Date(item.time).toLocaleTimeString();
      meta.append(title, time);
      const prompt = document.createElement('p');
      prompt.className = 'output-prompt';
      prompt.textContent = item.prompt;
      const actions = document.createElement('div');
      actions.className = 'output-actions';
      const download = document.createElement('a');
      download.href = item.src;
      download.download = item.filename;
      download.textContent = 'Download';
      actions.append(download);
      if (item.kind === 'image' && item.data) {
        const use = document.createElement('button');
        use.type = 'button';
        use.textContent = 'Use as reference';
        use.onclick = () => { studioReference = { mime: item.mime, data: item.data, url: item.src }; syncReference(); toast('Reference image updated'); };
        actions.append(use);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.onclick = () => {
        const index = studioOutputState[outputKey].indexOf(item);
        if (index >= 0) studioOutputState[outputKey].splice(index, 1);
        renderOutput();
      };
      actions.append(remove);
      card.append(media, meta, prompt, actions);
      return card;
    }
    function showGenerating() {
      output.classList.remove('has-results');
      const wrap = document.createElement('div');
      wrap.className = 'output-empty studio-generating';
      const symbol = document.createElement('div');
      symbol.className = 'output-symbol shimmer';
      symbol.textContent = image ? '▧' : '▷';
      const strong = document.createElement('strong');
      strong.textContent = 'Waiting for provider output';
      const p = document.createElement('p');
      p.id = 'studioElapsed';
      p.textContent = 'This can take several minutes for video.';
      wrap.append(symbol, strong, p);
      output.replaceChildren(wrap);
    }
    function resultItem(result, model, prompt) {
      if (image) {
        const first = result.images?.[0];
        if (!first) throw Error('Provider returned no image.');
        const src = first.data ? `data:${first.mime};base64,${first.data}` : first.url;
        return { kind: 'image', src, data: first.data || null, mime: first.mime || 'image/png', model: `${hostedMode ? 'YANTRA Hosted' : providerSelect.value} · ${model.name}`, prompt, time: Date.now(), filename: 'yantra-image.png' };
      }
      if (!result.video?.data) throw Error('Provider returned no playable video.');
      return { kind: 'video', src: `data:${result.video.mime};base64,${result.video.data}`, model: `${hostedMode ? 'YANTRA Hosted' : providerSelect.value} · ${model.name}`, prompt, time: Date.now(), filename: 'yantra-video.mp4' };
    }

    async function runStudio() {
      if (busy) return;
      const prompt = promptEl.value.trim();
      if (!prompt) { toast('Add a prompt before generating'); promptEl.focus(); return; }
      if (hostedMode && !window.currentUser) { navigateTo('login'); toast('Log in to use YANTRA hosted models. 50 free credits on signup.'); return; }
      const provider = currentProvider();
      const model = hostedMode ? currentHostedModel() : provider?.models.find(entry => entry.id === modelSelect.value);
      if (!provider || !model) { toast(hostedMode ? 'No hosted ' + outputKey + ' model configured by admin yet.' : 'Connect a provider and choose a model'); return; }
      if (!hostedMode) selectedModel = { provider: provider.name, ...model, detail: 'Connected AI provider billing applies' };
      busy = true;
      const controller = new AbortController();
      activeController = controller;
      generateButton.disabled = true;
      stopButton.hidden = false;
      showGenerating();
      const started = Date.now();
      const timer = setInterval(() => {
        const elapsed = Math.round((Date.now() - started) / 1000);
        hint.textContent = `Generating for ${elapsed}s…`;
        const node = $('#studioElapsed');
        if (node) node.textContent = `Generating… ${elapsed}s elapsed. Video can take a few minutes.`;
      }, 500);
      try {
        const common = {
          prompt,
          aspectRatio: ratioSelect.value,
          ...(image ? { size: sizeForRatio(ratioSelect.value) } : {}),
          ...(studioReference ? { reference: { mime: studioReference.mime, data: studioReference.data } } : {}),
        };
        const body = hostedMode ? apiBody(common) : {
          provider: provider.name,
          model: model.id,
          apiKey: provider.key,
          ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
          ...common,
        };
        const result = await api(image ? '/api/image' : '/api/video', body, controller.signal);
        if (result.billing && typeof syncHostedBalance === 'function') syncHostedBalance(result.billing);
        if (!hostedMode) addUsage(result);
        studioOutputState[outputKey].unshift(resultItem(result, model, prompt));
        if (studioOutputState[outputKey].length > 6) studioOutputState[outputKey].pop();
        renderOutput();
        hint.textContent = `Done in ${Math.round((Date.now() - started) / 1000)}s. ${image ? 'Image' : 'Video'} added to the output.`;
        toast(hostedMode ? 'Generation complete. Hosted credits deducted.' : 'Generation complete. Provider usage is billed directly.');
      } catch (error) {
        if (controller.signal.aborted) {
          hint.textContent = 'Generation stopped.';
          toast('Generation stopped');
        } else {
          hint.textContent = error.message;
          hint.dataset.kind = 'error';
          toast(error.message);
        }
        renderOutput();
      } finally {
        clearInterval(timer);
        busy = false;
        activeController = null;
        generateButton.disabled = false;
        stopButton.hidden = true;
      }
    }
    generateButton.onclick = runStudio;
    view.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        runStudio();
      }
    });

    syncReference();
    fillProviders();
    renderOutput();
  }
  window.renderStudio = advancedRenderStudio;

  function collectUsage() {
    const totals = {};
    let cost = 0, messages = 0, sessionsCount = 0, input = 0, output = 0;
    const list = [];
    for (const session of Object.values(sessions)) {
      sessionsCount += 1;
      let sessionCost = 0;
      for (const message of session.messages || []) {
        messages += 1;
        input += Number(message.meta?.inputTokens) || 0;
        output += Number(message.meta?.outputTokens) || 0;
        const amount = Number(message.meta?.cost) || 0;
        if (amount) {
          const key = message.meta?.model || 'Unknown model';
          totals[key] = (totals[key] || 0) + amount;
          sessionCost += amount;
          cost += amount;
        }
      }
      list.push({ id: session.id, title: session.title || 'Untitled', updated: session.updated || 0, cost: sessionCost });
    }
    list.sort((a, b) => b.updated - a.updated);
    return { totals: Object.entries(totals).sort((a, b) => b[1] - a[1]), cost, messages, sessionsCount, input, output, list };
  }

  function renderUsagePage() {
    const jump = $('.jump-to-bottom');
    if (jump) jump.hidden = true;
    $('#composerWrap').style.display = 'none';
    $('#conversation').style.display = 'none';
    $('.studio-view')?.remove();
    $('#topMode').textContent = 'Usage';
    const data = collectUsage();
    const view = document.createElement('div');
    view.className = 'studio-view usage-view';
    const heading = document.createElement('div');
    heading.className = 'studio-heading';
    heading.innerHTML = '<div><span class="studio-kicker">Insights</span><h1>Usage</h1><p>Estimated spend and activity stored on this device. Provider reports are authoritative.</p></div><span class="studio-tag">Local estimates</span>';
    const stats = document.createElement('div');
    stats.className = 'usage-stats';
    const stat = (label, value) => {
      const card = document.createElement('div');
      card.className = 'usage-stat';
      const strong = document.createElement('strong');
      strong.textContent = value;
      const span = document.createElement('span');
      span.textContent = label;
      card.append(strong, span);
      return card;
    };
    stats.append(
      stat('Estimated spend', `$${data.cost.toFixed(4)}`),
      stat('Sessions', data.sessionsCount.toLocaleString()),
      stat('Messages', data.messages.toLocaleString()),
      stat('Tokens in / out', `${data.input.toLocaleString()} / ${data.output.toLocaleString()}`),
    );
    const modelsSection = document.createElement('section');
    modelsSection.className = 'usage-section';
    const modelsTitle = document.createElement('h2');
    modelsTitle.textContent = 'Spend by model';
    modelsSection.append(modelsTitle);
    const modelsList = document.createElement('div');
    modelsList.className = 'analytics-list';
    if (!data.totals.length) {
      const empty = document.createElement('div');
      empty.className = 'command-empty';
      empty.textContent = 'No usage recorded yet.';
      modelsList.append(empty);
    }
    for (const [name, amount] of data.totals) {
      const row = document.createElement('div');
      row.className = 'analytics-row';
      const label = document.createElement('span');
      label.textContent = name;
      const value = document.createElement('span');
      value.textContent = `$${amount.toFixed(4)}`;
      row.append(label, value);
      modelsList.append(row);
    }
    modelsSection.append(modelsList);
    const sessionsSection = document.createElement('section');
    sessionsSection.className = 'usage-section';
    const sessionsTitle = document.createElement('h2');
    sessionsTitle.textContent = 'Recent sessions';
    sessionsSection.append(sessionsTitle);
    const sessionList = document.createElement('div');
    sessionList.className = 'usage-sessions';
    if (!data.list.length) {
      const empty = document.createElement('div');
      empty.className = 'command-empty';
      empty.textContent = 'No sessions yet. Start a chat.';
      sessionList.append(empty);
    }
    for (const item of data.list.slice(0, 12)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'usage-session-row';
      const title = document.createElement('span');
      title.textContent = item.title;
      const meta = document.createElement('span');
      meta.className = 'usage-session-meta';
      meta.textContent = `${relativeTime(item.updated || Date.now())} · $${item.cost.toFixed(4)}`;
      row.append(title, meta);
      row.onclick = () => { loadSession(item.id); navigateTo('chat'); };
      sessionList.append(row);
    }
    sessionsSection.append(sessionList);
    view.append(heading, stats, modelsSection, sessionsSection);
    $('#workspace').insertBefore(view, $('#composerWrap'));
  }

  function preparePage(title) {
    const jump = $('.jump-to-bottom');
    if (jump) jump.hidden = true;
    $('#composerWrap').style.display = 'none';
    $('#conversation').style.display = 'none';
    $('.studio-view')?.remove();
    $('#topMode').textContent = title;
    const view = document.createElement('div');
    view.className = 'studio-view usage-view';
    $('#workspace').insertBefore(view, $('#composerWrap'));
    return view;
  }
  function pageHeading(kickerText, titleText, descriptionText, tagText) {
    const heading = document.createElement('div');
    heading.className = 'studio-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('span');
    kicker.className = 'studio-kicker';
    kicker.textContent = kickerText;
    const title = document.createElement('h1');
    title.textContent = titleText;
    const description = document.createElement('p');
    description.textContent = descriptionText;
    copy.append(kicker, title, description);
    const tag = document.createElement('span');
    tag.className = 'studio-tag';
    tag.textContent = tagText;
    heading.append(copy, tag);
    return heading;
  }

  function providerType(provider) {
    if (provider?.format) return provider.format;
    if (provider?.name === 'Anthropic') return 'anthropic';
    if (provider?.name === 'Google AI Studio') return 'google';
    return 'openai';
  }
  function modelCapabilities(modelId, provider) {
    const type = providerType(provider);
    const id = String(modelId || '');
    const overrides = loadJSON('yantra_model_caps', {})[`${provider?.name}|${id}`] || {};
    return {
      chat: overrides.chat ?? !isNonChatModel(id),
      image: overrides.image ?? (type !== 'anthropic' && imageModelPattern.test(id)),
      video: overrides.video ?? (type === 'google' && videoModelPattern.test(id)),
    };
  }
  async function refreshProviderModels(providerName) {
    const credential = getProviders().find(provider => provider.name === providerName);
    if (!credential) return { ok: false, error: 'Provider is not connected' };
    try {
      const checked = await api('/api/test', { provider: providerName, model: credential.models[0]?.id || 'model', apiKey: credential.key, ...(credential.baseUrl ? { baseUrl: credential.baseUrl } : {}), ...(credential.format ? { format: credential.format } : {}) });
      const listed = Array.isArray(checked.models) ? checked.models.filter(id => typeof id === 'string' && id) : [];
      if (!listed.length) return { ok: false, error: 'Provider did not report any models' };
      const providers = getProviders();
      const provider = providers.find(item => item.name === providerName);
      const known = new Set(provider.models.map(model => model.id));
      const added = listed.filter(id => !known.has(id));
      for (const id of added) provider.models.push({ id, name: prettyModelName(id), icon: provider.icon, cls: provider.cls });
      provider.models = provider.models.slice(0, 300);
      localStorage.setItem('yantra_providers', JSON.stringify(providers));
      renderProviders();
      return { ok: true, added: added.length, total: provider.models.length };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
  function toggleModelCapability(providerName, modelId, capability) {
    const caps = loadJSON('yantra_model_caps', {});
    const key = `${providerName}|${modelId}`;
    const provider = getProviders().find(item => item.name === providerName);
    const current = modelCapabilities(modelId, provider)[capability];
    caps[key] = { ...caps[key], [capability]: !current };
    localStorage.setItem('yantra_model_caps', JSON.stringify(caps));
  }
  function removeModelFromProvider(providerName, modelId) {
    const providers = getProviders();
    const provider = providers.find(item => item.name === providerName);
    if (!provider) return;
    provider.models = provider.models.filter(model => model.id !== modelId);
    localStorage.setItem('yantra_providers', JSON.stringify(providers));
    if (selectedModel?.provider === providerName && selectedModel.model === modelId) selectedModel = null;
    renderProviders();
    toast(`${modelId} removed from ${providerName}`);
  }
  function addModelToProvider(providerName, modelId) {
    const providers = getProviders();
    const provider = providers.find(item => item.name === providerName);
    if (!provider) return;
    if (provider.models.some(model => model.id === modelId)) { toast('That model is already connected'); return; }
    provider.models.push({ id: modelId, name: prettyModelName(modelId), icon: provider.icon, cls: provider.cls });
    localStorage.setItem('yantra_providers', JSON.stringify(providers));
    renderProviders();
    toast(`${modelId} added to ${providerName}`);
  }

  function renderModelsPage() {
    const view = preparePage('Models');
    const providers = getProviders();
    const total = providers.reduce((sum, provider) => sum + (provider.models?.length || 0), 0);
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'session-search models-search';
    search.placeholder = 'Search models or providers…';
    search.setAttribute('aria-label', 'Search models');
    const list = document.createElement('div');
    list.className = 'models-list';
    function renderList(query) {
      list.replaceChildren();
      let shown = 0;
      for (const provider of providers) {
        const models = (provider.models || []).filter(model => !query || `${model.name} ${model.id} ${provider.name}`.toLowerCase().includes(query));
        if (!models.length) continue;
        shown += models.length;
        const section = document.createElement('section');
        section.className = 'usage-section';
        const headerRow = document.createElement('div');
        headerRow.className = 'models-provider-head';
        const sectionTitle = document.createElement('h2');
        sectionTitle.textContent = `${provider.name} · ${models.length}`;
        const refresh = document.createElement('button');
        refresh.type = 'button';
        refresh.className = 'provider-refresh';
        refresh.textContent = '↻';
        refresh.title = `Reload models from ${provider.name}`;
        refresh.setAttribute('aria-label', `Reload models from ${provider.name}`);
        refresh.onclick = async () => {
          refresh.disabled = true;
          refresh.textContent = '…';
          const outcome = await refreshProviderModels(provider.name);
          if (!outcome.ok) {
            refresh.disabled = false;
            refresh.textContent = '↻';
            toast(`Refresh failed: ${outcome.error}`);
            return;
          }
          toast(`${outcome.added} new model${outcome.added === 1 ? '' : 's'} · ${outcome.total} total`);
          renderModelsPage();
        };
        headerRow.append(sectionTitle, refresh);
        const addRow = document.createElement('form');
        addRow.className = 'model-add';
        const addInput = document.createElement('input');
        addInput.placeholder = `Add a model to ${provider.name}…`;
        const addButton = document.createElement('button');
        addButton.type = 'submit';
        addButton.textContent = '＋';
        addButton.title = 'Add this model to the provider';
        addRow.append(addInput, addButton);
        addRow.addEventListener('submit', event => {
          event.preventDefault();
          const id = addInput.value.trim();
          if (!id) return;
          if (provider.models.some(model => model.id === id)) { toast('That model is already connected'); return; }
          addModelToProvider(provider.name, id);
          provider.models.push({ id, name: prettyModelName(id), icon: provider.icon, cls: provider.cls });
          addInput.value = '';
          renderList(search.value.trim().toLowerCase());
        });
        section.append(headerRow, addRow);
        const rows = document.createElement('div');
        rows.className = 'models-rows';
        for (const model of models) {
          const row = document.createElement('div');
          row.className = 'model-row';
          row.tabIndex = 0;
          row.setAttribute('role', 'button');
          row.title = 'Use this model in chat';
          const openChat = () => {
            selectModel({ provider: provider.name, ...model, detail: 'Connected · provider billing applies' });
            navigateTo('chat');
          };
          row.onclick = openChat;
          row.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openChat(); } };
          const copy = document.createElement('span');
          copy.className = 'model-row-copy';
          const strong = document.createElement('strong');
          strong.textContent = model.name;
          const small = document.createElement('small');
          small.textContent = model.id;
          copy.append(strong, small);
          const capabilities = modelCapabilities(model.id, provider);
          const ticks = document.createElement('span');
          ticks.className = 'model-ticks';
          for (const [capability, label] of [['chat', 'Chat'], ['image', 'Image'], ['video', 'Video']]) {
            const tick = document.createElement('button');
            tick.type = 'button';
            tick.className = `model-tick${capabilities[capability] ? ' ticked' : ''}`;
            tick.textContent = `${capabilities[capability] ? '✓' : '·'} ${label}`;
            tick.title = capabilities[capability] ? `Enabled for the ${label} studio - click to disable` : `Disabled for the ${label} studio - click to enable`;
            tick.setAttribute('aria-pressed', String(capabilities[capability]));
            tick.onclick = event => {
              event.stopPropagation();
              toggleModelCapability(provider.name, model.id, capability);
              renderList(query);
            };
            ticks.append(tick);
          }
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'model-remove';
          remove.textContent = '×';
          remove.title = 'Remove this model from the provider';
          remove.setAttribute('aria-label', `Remove ${model.name}`);
          remove.onclick = event => {
            event.stopPropagation();
            if (!confirm(`Remove ${model.name} from ${provider.name}?`)) return;
            removeModelFromProvider(provider.name, model.id);
            provider.models = provider.models.filter(item => item.id !== model.id);
            renderList(query);
          };
          row.append(copy, ticks, remove);
          rows.append(row);
        }
        section.append(rows);
        list.append(section);
      }
      if (!shown) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = providers.length ? 'No models match your search.' : 'Connect a provider to see its models.';
        list.append(empty);
      }
    }
    search.addEventListener('input', () => renderList(search.value.trim().toLowerCase()));
    view.append(pageHeading('Workspace', 'Models', `${total} models across ${providers.length} provider${providers.length === 1 ? '' : 's'}. Pick one to use in chat.`, 'Connected'), search, list);
    renderList('');
  }

  function renderPromptsPage() {
    const view = preparePage('Prompts');
    let editingIndex = null;
    const form = document.createElement('form');
    form.className = 'prompt-form';
    const titleInput = document.createElement('input');
    titleInput.id = 'pagePromptTitle';
    titleInput.placeholder = 'Prompt name';
    titleInput.maxLength = 80;
    const contentInput = document.createElement('textarea');
    contentInput.id = 'pagePromptContent';
    contentInput.placeholder = 'Write your reusable prompt… Add {{selection}} to insert highlighted text.';
    const actions = document.createElement('div');
    actions.className = 'prompt-form-actions';
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = 'Save prompt';
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.textContent = 'Clear';
    actions.append(submit, clear);
    form.append(titleInput, contentInput, actions);
    const list = document.createElement('div');
    list.className = 'prompt-rows';
    function renderList() {
      list.replaceChildren();
      if (!promptLibrary.length) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = 'No saved prompts yet.';
        list.append(empty);
        return;
      }
      promptLibrary.forEach((prompt, index) => {
        const row = document.createElement('div');
        row.className = 'prompt-row';
        const copy = document.createElement('div');
        copy.className = 'prompt-row-copy';
        const strong = document.createElement('strong');
        strong.textContent = prompt.title;
        const small = document.createElement('small');
        small.textContent = prompt.content.slice(0, 90);
        copy.append(strong, small);
        const use = document.createElement('button');
        use.type = 'button';
        use.textContent = 'Use';
        use.onclick = () => {
          const input = $('#promptInput');
          input.value = prompt.content;
          navigateTo('chat');
          input.focus();
          input.dispatchEvent(new Event('input'));
        };
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.textContent = 'Edit';
        edit.onclick = () => {
          editingIndex = index;
          titleInput.value = prompt.title;
          contentInput.value = prompt.content;
          titleInput.focus();
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.onclick = () => {
          if (!confirm(`Delete "${prompt.title}"?`)) return;
          promptLibrary.splice(index, 1);
          savePromptLibrary();
          renderList();
        };
        const council = document.createElement('button');
        council.type = 'button';
        council.textContent = 'Council';
        council.onclick = () => { councilDraft = prompt.content; navigateTo('council'); };
        row.append(copy, use, council, edit, remove);
        list.append(row);
      });
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      const title = titleInput.value.trim();
      const content = contentInput.value.trim();
      if (!title || !content) { toast('Enter a prompt name and text'); return; }
      const item = { title: title.slice(0, 80), content: content.slice(0, 4000) };
      if (editingIndex === null) promptLibrary.unshift(item);
      else promptLibrary[editingIndex] = item;
      editingIndex = null;
      savePromptLibrary();
      renderList();
      titleInput.value = '';
      contentInput.value = '';
      toast('Prompt saved');
    });
    clear.onclick = () => { editingIndex = null; titleInput.value = ''; contentInput.value = ''; };
    view.append(pageHeading('Library', 'Prompts', 'Reusable instructions you can drop into any chat.', 'Local'), form, list);
    renderList();
  }

  function renderProjectsPage() {
    const view = preparePage('Projects');
    const addForm = document.createElement('form');
    addForm.className = 'prompt-form project-add';
    const pathInput = document.createElement('input');
    pathInput.id = 'projectPath';
    pathInput.placeholder = 'Folder path, e.g. C:\\Users\\you\\code\\my-app';
    pathInput.autocomplete = 'off';
    const addButton = document.createElement('button');
    addButton.type = 'submit';
    addButton.textContent = 'Add project';
    const browseButton = document.createElement('button');
    browseButton.type = 'button';
    browseButton.className = 'project-browse';
    browseButton.textContent = 'Browse…';
    browseButton.onclick = () => openFolderExplorer(pathInput.value.trim() || localStorage.getItem('yantra_last_browse') || '', value => {
      pathInput.value = value;
      localStorage.setItem('yantra_last_browse', value);
      pathInput.focus();
    });
    addForm.append(pathInput, browseButton, addButton);

    async function openFolderExplorer(startPath, onPick) {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop open folder-explorer';
      backdrop.innerHTML = '<div class="provider-modal folder-explorer-panel"><button type="button" class="modal-close" aria-label="Close">×</button><h2>Choose a folder</h2><p>Browse folders on this computer and use one as a project.</p><div class="explorer-toolbar"><button type="button" class="explorer-up" title="Parent folder" aria-label="Parent folder">↑</button><select class="explorer-roots" aria-label="Quick locations"></select></div><div class="explorer-path"></div><div class="explorer-list"></div><div class="explorer-actions"><button type="button" class="explorer-cancel">Cancel</button><button type="button" class="explorer-pick">Use this folder</button></div></div>';
      document.body.append(backdrop);
      const list = backdrop.querySelector('.explorer-list');
      const pathLabel = backdrop.querySelector('.explorer-path');
      const rootsSelect = backdrop.querySelector('.explorer-roots');
      const upButton = backdrop.querySelector('.explorer-up');
      const pickButton = backdrop.querySelector('.explorer-pick');
      let current = '';
      let parentPath = null;
      const close = () => backdrop.remove();
      backdrop.querySelector('.modal-close').onclick = close;
      backdrop.querySelector('.explorer-cancel').onclick = close;
      backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
      function showMessage(text) {
        list.replaceChildren();
        const node = document.createElement('div');
        node.className = 'command-empty';
        node.textContent = text;
        list.append(node);
      }
      async function load(target) {
        showMessage('Loading…');
        try {
          const response = await fetch(`/api/fs/list?path=${encodeURIComponent(target)}`);
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw Error(data.error || `Request failed (${response.status}).`);
          current = data.path;
          parentPath = data.parent;
          pathLabel.textContent = current;
          upButton.disabled = !parentPath;
          list.replaceChildren();
          if (!data.entries.length) showMessage('No subfolders here.');
          for (const entry of data.entries) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'explorer-row';
            row.textContent = `▸ ${entry.name}`;
            row.onclick = () => load(entry.path);
            list.append(row);
          }
        } catch (error) { showMessage(error.message); }
      }
      upButton.onclick = () => { if (parentPath) load(parentPath); };
      pickButton.onclick = () => { if (!current) { toast('Open a folder first'); return; } onPick(current); close(); };
      try {
        const roots = await (await fetch('/api/fs/roots')).json();
        for (const root of roots.roots || []) rootsSelect.append(new Option(root.name, root.path));
        rootsSelect.onchange = () => load(rootsSelect.value);
        await load(startPath || rootsSelect.value || '');
      } catch (error) { toast(error.message); showMessage(error.message); }
    }
    const layout = document.createElement('div');
    layout.className = 'projects-layout';
    const treePane = document.createElement('div');
    treePane.className = 'projects-tree';
    const previewPane = document.createElement('div');
    previewPane.className = 'projects-preview';
    layout.append(treePane, previewPane);
    const explainer = document.createElement('section');
    explainer.className = 'rag-explainer';
    const explainerTitle = document.createElement('h2');
    explainerTitle.textContent = 'How project context works';
    const explainerText = document.createElement('p');
    explainerText.textContent = 'When you attach a folder in chat, YANTRA indexes it on this computer. Each message sends only the most relevant files - the best-matching files plus the files they import or reference - not the entire project. To work on one specific file, open it here and choose "Send to chat".';
    explainer.append(explainerTitle, explainerText);
    view.append(pageHeading('Workspace', 'Projects', 'Browse folders on this computer and pull files into your chat.', 'Local files'), addForm, layout, explainer);

    const request = (url, options) => fetch(url, options).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || `Request failed (${response.status}).`);
      return data;
    });
    function emptyPreview() {
      previewPane.replaceChildren();
      const empty = document.createElement('div');
      empty.className = 'command-empty';
      empty.textContent = 'Pick a file to preview it here.';
      previewPane.append(empty);
    }
    function renderPreview(root, data) {
      previewPane.replaceChildren();
      const head = document.createElement('div');
      head.className = 'preview-head';
      const title = document.createElement('strong');
      title.textContent = data.name;
      const meta = document.createElement('span');
      meta.textContent = `${data.path} · ${data.size < 1024 ? `${data.size} B` : `${(data.size / 1024).toFixed(1)} KB`}`;
      head.append(title, meta);
      const actions = document.createElement('div');
      actions.className = 'output-actions preview-actions';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = 'Copy';
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(data.content); toast('File copied'); } catch { toast('Clipboard permission denied'); }
      };
      const send = document.createElement('button');
      send.type = 'button';
      send.textContent = 'Send to chat';
      send.onclick = () => {
        const input = $('#promptInput');
        input.value = `File: ${data.path}\n\n\`\`\`\n${data.content.slice(0, 12000)}\n\`\`\`\n\n`;
        navigateTo('chat');
        input.focus();
        input.dispatchEvent(new Event('input'));
      };
      actions.append(copy, send);
      const editRow = document.createElement('div');
      editRow.className = 'preview-edit';
      const editInput = document.createElement('input');
      editInput.placeholder = 'Ask AI to change this file…';
      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.textContent = 'Preview edit';
      editRow.append(editInput, editButton);
      const diffPane = document.createElement('div');
      diffPane.className = 'preview-diff';
      editButton.onclick = () => aiEditFile(root, data, editInput.value.trim(), diffPane);
      const pre = document.createElement('pre');
      pre.className = 'preview-code';
      const code = document.createElement('code');
      code.textContent = data.content;
      pre.append(code);
      previewPane.append(head, actions, editRow, diffPane, pre);
    }
    async function aiEditFile(root, data, instruction, diffPane) {
      if (!instruction) { toast('Describe the change you want'); return; }
      if (!selectedModel) { $('#providerModal').classList.add('open'); toast('Connect a provider key first'); return; }
      diffPane.replaceChildren();
      const status = document.createElement('div');
      status.className = 'command-empty';
      status.textContent = 'Asking the model for an edit…';
      diffPane.append(status);
      try {
        const result = await api('/api/chat', apiBody({ messages: [{ role: 'user', content: [{ type: 'text', text: `You are editing a file. Return ONLY the complete updated file content - no markdown fences, no explanation.\n\nFile: ${data.path}\n\n---\n${data.content}\n---\n\nRequested change: ${instruction}` }] }], temperature: 0.2, maxTokens: 4096 }));
        let next = result.text || '';
        const fence = next.match(/^```[\w.-]*\n([\s\S]*?)\n```\s*$/);
        if (fence) next = fence[1];
        if (!next.trim()) throw Error('The model returned no content.');
        if (next === data.content) { diffPane.replaceChildren(); toast('The model made no changes'); return; }
        renderDiff(diffPane, data, next, root);
      } catch (error) {
        diffPane.replaceChildren();
        const fail = document.createElement('div');
        fail.className = 'request-error';
        fail.textContent = error.message;
        diffPane.append(fail);
      }
    }
    function renderDiff(diffPane, data, next, root) {
      diffPane.replaceChildren();
      const head = document.createElement('div');
      head.className = 'diff-head';
      const label = document.createElement('span');
      label.textContent = 'Proposed changes';
      const accept = document.createElement('button');
      accept.type = 'button';
      accept.textContent = 'Accept & save';
      const discard = document.createElement('button');
      discard.type = 'button';
      discard.textContent = 'Discard';
      head.append(label, discard, accept);
      const pre = document.createElement('pre');
      pre.className = 'diff-view';
      for (const row of lineDiff(data.content, next)) {
        const line = document.createElement('div');
        line.className = `diff-line diff-${row.type}`;
        line.textContent = `${row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '} ${row.text}`;
        pre.append(line);
      }
      accept.onclick = async () => {
        accept.disabled = true;
        accept.textContent = 'Saving…';
        try {
          await request('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'write', root, path: data.path, content: next }) });
          toast('File saved');
          renderPreview(root, await request(`/api/projects/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(data.path)}`));
        } catch (error) {
          accept.disabled = false;
          accept.textContent = 'Accept & save';
          toast(error.message);
        }
      };
      discard.onclick = () => diffPane.replaceChildren();
      diffPane.append(head, pre);
    }
    async function openFile(root, relativePath) {
      try { renderPreview(root, await request(`/api/projects/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(relativePath)}`)); }
      catch (error) { toast(error.message); }
    }
    async function loadDir(root, container, dir) {
      const data = await request(`/api/projects/tree?root=${encodeURIComponent(root)}&dir=${encodeURIComponent(dir)}`);
      container.replaceChildren();
      for (const entry of data.entries) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `tree-row ${entry.type === 'dir' ? 'tree-dir' : 'tree-file'}`;
        row.textContent = `${entry.type === 'dir' ? '▸' : '·'} ${entry.name}`;
        const relative = dir === '.' ? entry.name : `${dir}/${entry.name}`;
        if (entry.type === 'dir') {
          const children = document.createElement('div');
          children.className = 'tree-children';
          children.hidden = true;
          row.onclick = async () => {
            if (children.hidden && !children.dataset.loaded) {
              try { await loadDir(root, children, relative); children.dataset.loaded = '1'; } catch (error) { toast(error.message); return; }
            }
            children.hidden = !children.hidden;
            row.textContent = `${children.hidden ? '▸' : '▾'} ${entry.name}`;
          };
          container.append(row, children);
        } else {
          row.onclick = () => openFile(root, relative);
          container.append(row);
        }
      }
      if (!data.entries.length) {
        const empty = document.createElement('div');
        empty.className = 'tree-empty';
        empty.textContent = 'Empty folder';
        container.append(empty);
      }
    }
    async function loadProjects() {
      try {
        const data = await request('/api/projects');
        treePane.replaceChildren();
        if (!data.projects.length) {
          const empty = document.createElement('div');
          empty.className = 'command-empty';
          empty.textContent = 'No projects yet. Add a folder path above.';
          treePane.append(empty);
          return;
        }
        for (const root of data.projects) {
          const section = document.createElement('section');
          section.className = 'project-section';
          const head = document.createElement('div');
          head.className = 'project-head';
          const name = document.createElement('strong');
          name.textContent = root.split(/[\\/]/).filter(Boolean).pop() || root;
          const pathLabel = document.createElement('span');
          pathLabel.textContent = root;
          const attach = document.createElement('button');
          attach.type = 'button';
          attach.textContent = 'Attach to chat';
          attach.onclick = () => { attachProject(root); navigateTo('chat'); };
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = 'Remove';
          remove.onclick = async () => {
            if (!confirm(`Remove ${root} from projects?`)) return;
            try { await request('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'remove', path: root }) }); loadProjects(); }
            catch (error) { toast(error.message); }
          };
          head.append(name, pathLabel, attach, remove);
          const tree = document.createElement('div');
          tree.className = 'tree';
          section.append(head, tree);
          treePane.append(section);
          try { await loadDir(root, tree, '.'); } catch (error) { toast(error.message); }
        }
      } catch (error) { toast(error.message); }
    }
    addForm.addEventListener('submit', async event => {
      event.preventDefault();
      const value = pathInput.value.trim();
      if (!value) { toast('Enter a folder path'); return; }
      try {
        await request('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: value }) });
        pathInput.value = '';
        toast('Project added');
        loadProjects();
      } catch (error) { toast(error.message); }
    });
    emptyPreview();
    loadProjects();
  }

  const friendlyFetchError = error => (/^networkerror|failed to fetch|load failed|network request failed/i.test(String(error?.message || '')) || error?.name === 'TypeError')
    ? 'Could not reach the server. Check that the server is running, then try again.'
    : (error?.message || 'Request failed.');
  const selfhostFetch = async (path, options = {}) => {
    let res;
    try {
      res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...options });
    } catch (error) { throw new Error(friendlyFetchError(error)); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  };
  const shFmtBytes = bytes => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = n / 1024;
    let unit = units[0];
    for (let i = 1; i < units.length && value >= 1024; i += 1) { value /= 1024; unit = units[i]; }
    return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${unit}`;
  };
  let selfhostPollTimer = null;
  function stopSelfhostPolling() {
    if (selfhostPollTimer) { clearInterval(selfhostPollTimer); selfhostPollTimer = null; }
  }
  function prepareStudioView(viewClass) {
    const jump = $('.jump-to-bottom');
    if (jump) jump.hidden = true;
    stopSelfhostPolling();
    $('#composerWrap').style.display = 'none';
    $('#conversation').style.display = 'none';
    $('.studio-view')?.remove();
    $('#workspace')?.classList.remove('mode-image', 'mode-video');
    const view = document.createElement('div');
    view.className = `studio-view ${viewClass}`;
    view.id = 'studioView';
    $('#workspace').insertBefore(view, $('#composerWrap'));
    return view;
  }

  function renderHomePage() {
    const view = prepareStudioView('home-view');
    $('#topMode').textContent = 'Home';
    const mode = localStorage.getItem('yantra_setup_mode') || 'hosted';
    const allowed = new Set(SETUP_FEATURES[mode] || SETUP_FEATURES.hosted);
    const can = r => allowed.has(r);
    const heroCopy = {
      hosted: 'Chat, create images and video with models managed by your YANTRA admin. No API keys needed — credits apply.',
      'third-party': 'Chat, create images and video with your own provider keys. Billing goes directly to your provider.',
      local: 'Run everything on this machine: chat, image and video with local engines, plus the Self-Host console.',
      cloud: 'Drive your remote YANTRA server from here: chat, studios, MCP tools, and the Self-Host console.'
    }[mode] || 'Chat, create images and video, and run your AI stack your way.';
    const actionDefs = [['chat', 'New chat', '/chat', 'primary'], ['image', 'Image studio', '/image', ''], ['video', 'Video studio', '/video', ''], ['selfhost', 'Self-Host console', '/selfhost', ''], ['cloud', 'Cloud server', '/cloud', ''], ['models', 'Models', '/models', ''], ['mcp', 'MCP servers', '/mcp', '']];
    const actions = actionDefs.filter(([r]) => can(r));
    const chats = Object.values(sessions).sort((a, b) => b.updated - a.updated).slice(0, 8);
    const libraryDefs = [['agent', 'Agent'], ['projects', 'Projects'], ['prompts', 'Prompt library'], ['models', 'Models'], ['usage', 'Usage'], ['mcp', 'MCP servers'], ['memory', 'Memory'], ['council', 'Council'], ['batch', 'Batch'], ['canvas', 'Canvas']];
    const libraryLinks = libraryDefs.filter(([r]) => can(r));
    const showEngines = can('selfhost');
    const showMcp = can('mcp');
    const showSide = showEngines || showMcp || libraryLinks.length > 0;
    view.innerHTML = `
      <div class="home-hero">
        <span class="home-kicker">YANTRA · ${esc(SETUP_NAMES[mode] || 'Workspace')}</span>
        <h1>Your AI workspace</h1>
        <p>${esc(heroCopy)}</p>
        <div class="home-actions">
          ${actions.map(([, label, href, cls]) => `<a class="home-action ${cls}" href="${href}">${label}</a>`).join('')}
        </div>
      </div>
            <div class="setup-cards">
        <section class="setup-card" data-setup-card="hosted">
          <span class="setup-active">Active</span><span class="setup-num">SETUP 01</span>
          <h2>YANTRA Hosted</h2>
          <p>Use models managed by your YANTRA admin. No API keys needed. Log in required. Pay with credits (50 free on signup).</p>
          <p class="setup-status" id="setupStatusHosted">Checking hosted models...</p>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" data-setup-enter="hosted" data-setup-label="Use hosted models">Use hosted models</button></div>
        </section>
        <section class="setup-card" data-setup-card="third-party">
          <span class="setup-active">Active</span><span class="setup-num">SETUP 02</span>
          <h2>Third Party API</h2>
          <p>OpenAI, Anthropic, Google, OpenRouter and any OpenAI-compatible API. Keys stay in this browser and billing goes to the provider.</p>
          <p class="setup-status" id="setupStatusThirdParty">Checking providers?</p>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" data-setup-enter="third-party" data-setup-label="Open workspace">Open workspace</button></div>
        </section>
        <section class="setup-card" data-setup-card="local">
          <span class="setup-active">Active</span><span class="setup-num">SETUP 03</span>
          <h2>Local Hosting</h2>
          <p>Run everything on this machine: Ollama, LM Studio, vLLM and ComfyUI, plus this server?s hardware and model console.</p>
          <p class="setup-status" id="setupStatusLocal">Checking local engines?</p>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" data-setup-enter="local" data-setup-label="Open Self-Host console">Open Self-Host console</button></div>
        </section>
        <section class="setup-card" data-setup-card="cloud">
          <span class="setup-active">Active</span><span class="setup-num">SETUP 04</span>
          <h2>Cloud Self Hosting</h2>
          <p>Your own GPU server anywhere: point this app at a remote YANTRA, Ollama, or vLLM endpoint and drive it from here.</p>
          <p class="setup-status" id="setupStatusCloud">Checking?</p>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" data-setup-enter="cloud" data-setup-label="Configure cloud server">Configure cloud server</button></div>
        </section>
      </div>
        </section>
      </div>
      <div class="home-grid">
        <section class="home-card">
          <h2>Recent chats</h2>
          ${chats.length ? chats.map(c => `<a class="home-chat" href="/chat/${esc(c.id)}"><span>${esc(c.title || 'Untitled chat')}</span><small>${(c.messages || []).length} messages · ${new Date(c.updated).toLocaleDateString()}</small></a>`).join('') : '<p class="home-empty">No chats yet. Start your first conversation.</p>'}
        </section>
        ${showSide ? `<section class="home-card">
          ${showEngines ? `<h2>Local engines</h2><div id="homeEngines"><p class="home-empty">Checking engines…</p></div>` : ''}
          ${showMcp ? `<h2 class="${showEngines ? 'home-sub' : ''}">MCP tools</h2><div id="homeMcp"><p class="home-empty">Checking MCP servers…</p></div>` : ''}
          ${libraryLinks.length ? `<h2 class="${(showEngines || showMcp) ? 'home-sub' : ''}">Library</h2><div class="home-links">${libraryLinks.map(([r, label]) => `<a href="/${r}">${label}</a>`).join('')}</div>` : ''}
        </section>` : ''}
      </div>`;
    view.querySelectorAll('[data-setup-enter]').forEach(btn => { btn.onclick = () => enterSetup(btn.dataset.setupEnter); });
    setSetupMode(mode);
    const tpStatus = view.querySelector('#setupStatusThirdParty');
    if (tpStatus) { const n = getProviders().length; tpStatus.textContent = n ? `${n} provider(s) connected — ready to chat` : 'No provider connected yet — add a key in the workspace'; }
    const cloudStatus = view.querySelector('#setupStatusCloud');
    if (cloudStatus) { const r = yantraRemote(); const modeNow = localStorage.getItem('yantra_setup_mode'); cloudStatus.textContent = modeNow === 'cloud' && r ? `Connected to ${r.baseUrl}` : (r ? `Saved: ${r.baseUrl} (not active)` : 'Not connected — add a remote server'); }
    if (showEngines) selfhostFetch('/api/selfhost/status').then(status => {
      const box = view.querySelector('#homeEngines');
      if (!box) return;
      const rows = [['Ollama', status.ollama], ['vLLM', status.vllm], ['ComfyUI', status.comfyui]];
      box.innerHTML = rows.map(([name, engine]) => `<div class="home-engine"><span class="engine-dot ${engine.running ? 'on' : 'off'}"></span><strong>${name}</strong><span>${engine.running ? `${engine.latencyMs} ms` : 'not running'}</span></div>`).join('') + (status.asleep ? '<p class="home-empty">Server is asleep — wake it in the <a href="/selfhost">Self-Host console</a>.</p>' : '');
      const localStatus = view.querySelector('#setupStatusLocal');
      if (localStatus) { const running = [status.ollama, status.vllm, status.comfyui].filter(e => e?.running).length; localStatus.textContent = running ? `${running}/3 local engines running` : 'No local engines running — start Ollama, vLLM, or ComfyUI'; }
    }).catch(() => {
      const box = view.querySelector('#homeEngines');
      if (box) box.innerHTML = '<p class="home-empty">Engine status unavailable — sign in on the <a href="/selfhost">Self-Host console</a> or check the server is running (<code>npm start</code>).</p>';
    });
    if (showMcp) selfhostFetch('/api/mcp/servers').then(data => {
      const box = view.querySelector('#homeMcp');
      if (!box) return;
      const servers = data.servers || [];
      const connected = servers.filter(s => s.status === 'connected');
      const tools = connected.reduce((n, s) => n + (s.tools?.length || 0), 0);
      const keenable = servers.find(s => s.name === 'Keenable Web Search');
      box.innerHTML = `<div class="home-engine"><span class="engine-dot ${connected.length ? 'on' : ''}"></span><strong>${connected.length}/${servers.length} connected</strong><span>${tools} tools</span></div>` + (keenable ? `<div class="home-engine"><span class="engine-dot ${keenable.status === 'connected' ? 'on' : ''}"></span><strong>Keenable</strong><span>${esc(keenable.status)}</span></div>` : '') + '<p class="home-empty">Manage servers and tools on the <a href="/mcp">MCP page</a>.</p>';
    }).catch(() => { const box = view.querySelector('#homeMcp'); if (box) box.innerHTML = '<p class="home-empty">MCP status unavailable.</p>'; });
  }

  const SETUP_LANDINGS = {
    hosted: {
      code: 'yh', kicker: 'YANTRA HOSTED', title: 'Models managed for you.',
      desc: 'Use AI models provided and priced by your YANTRA admin. No API keys, no provider setup. Log in to start with 50 free credits.',
      accent: 'lime',
      actions: [['New chat', '/yh/chat/', 'primary'], ['Image studio', '/yh/image/', ''], ['Video studio', '/yh/video/', '']],
      features: [['Admin-managed models', 'Curated chat, image and video models maintained by your administrator.'], ['Transparent credits', 'Pay per token, per image, or per video second. See your live balance.'], ['No keys to manage', 'Everything runs behind your account sign-in.']]
    },
    'third-party': {
      code: 'tpa', kicker: 'THIRD PARTY API', title: 'Bring your own keys.',
      desc: 'Connect OpenAI, Anthropic, Google, OpenRouter, or any OpenAI-compatible endpoint. Keys stay in this browser; billing goes directly to your provider.',
      accent: 'violet',
      actions: [['New chat', '/tpa/chat/', 'primary'], ['Image studio', '/tpa/image/', ''], ['Video studio', '/tpa/video/', '']],
      features: [['Direct provider billing', 'No credits or markup. Your key, your provider, your rates.'], ['Any compatible API', 'OpenAI-compatible custom base URLs with exact model names.'], ['Keys stay local', 'Credentials never leave your browser.'],]
    },
    local: {
      code: 'lh', kicker: 'LOCAL HOSTING', title: 'Run it on your own hardware.',
      desc: 'Ollama, LM Studio, vLLM, and ComfyUI on this machine or server. Full hardware telemetry, model downloads, and local API keys.',
      accent: 'cyan',
      actions: [['Self-Host console', '/lh/selfhost/', 'primary'], ['New chat', '/lh/chat/', ''], ['Image studio', '/lh/image/', ''], ['Video studio', '/lh/video/', '']],
      features: [['Local engines', 'Manage Ollama, vLLM, and ComfyUI status and restarts.'], ['Hardware telemetry', 'GPU/VRAM/CPU gauges and live generation metrics.'], ['Model hub', 'Pull, load, unload, and delete models from one place.']]
    },
    cloud: {
      code: 'csh', kicker: 'CLOUD SELF-HOSTING', title: 'Your GPU server, anywhere.',
      desc: 'Point this workspace at a remote YANTRA, Ollama, or vLLM server and drive it securely from any browser.',
      accent: 'blue',
      actions: [['Configure remote', '/csh/cloud/', 'primary'], ['New chat', '/csh/chat/', ''], ['Image studio', '/csh/image/', ''], ['Video studio', '/csh/video/', '']],
      features: [['Remote endpoint', 'Connect over HTTPS with an optional bearer key.'], ['Live status', 'Test reachability, auth, and available models.'], ['Same workspace', 'Chat, image, and video all follow your remote server.']]
    }
  };
  function renderSetupLandingPage() {
    const mode = localStorage.getItem('yantra_setup_mode') || 'hosted';
    const cfg = SETUP_LANDINGS[mode] || SETUP_LANDINGS.hosted;
    const view = prepareStudioView(`setup-landing-${cfg.code}`);
    $('#topMode').textContent = cfg.kicker;
    const badge = cfg.code === 'yh' ? (currentUser ? 'signed in' : 'login required')
      : cfg.code === 'tpa' ? `${getProviders().length} provider(s)`
      : cfg.code === 'csh' ? (yantraRemote() ? 'remote saved' : 'not connected')
      : 'local engines';
    view.innerHTML = `
      <div class="setup-landing setup-landing--${cfg.accent}" data-setup-landing="${cfg.code}">
        <div class="setup-landing-glow"></div>
        <div class="setup-landing-inner">
          <div class="setup-landing-top">
            <span class="setup-landing-kicker">${cfg.kicker}</span>
            <span class="setup-landing-badge">${badge}</span>
          </div>
          <h1>${cfg.title}</h1>
          <p class="setup-landing-desc">${cfg.desc}</p>
          <div class="setup-landing-actions">
            ${cfg.actions.map(([label, href, cls]) => `<a class="setup-landing-btn ${cls}" href="${href}">${label}</a>`).join('')}
          </div>
          ${mode === 'hosted' && !currentUser ? '<div class="setup-landing-notice">Not signed in yet? <a href="/login">Log in</a> or <a href="/signup">create an account</a> to get 50 free credits.</div>' : ''}
          <div class="setup-landing-features">
            ${cfg.features.map(([title, body]) => `<div class="setup-landing-feature"><strong>${title}</strong><p>${body}</p></div>`).join('')}
          </div>
          <div class="setup-landing-foot">
            <span>Switch setup</span>
            ${Object.entries(SETUP_LANDINGS).map(([key, val]) => `<button type="button" class="setup-landing-switch ${key===mode?'active':''}" data-setup-enter="${key}" data-setup-label="${val.kicker}">${val.kicker}</button>`).join('')}
          </div>
        </div>
      </div>`;
    view.querySelectorAll('[data-setup-enter]').forEach(btn => { btn.onclick = () => enterSetup(btn.dataset.setupEnter); });
    setSetupMode(mode, true);
  }

  function renderSelfhostGate(view) {
    stopSelfhostPolling();
    view.innerHTML = `
      <div class="sh-pagehead"><div><span class="sh-kicker">Self-Host Console</span><h1>Sign in required</h1><p>An admin password protects this console. Enter it to manage models, API keys, and scaling.</p></div><span class="studio-tag">locked</span></div>
      <form class="sh-card sh-gate" id="shGateForm">
        <label for="shGatePw">Admin password</label>
        <input id="shGatePw" type="password" autocomplete="current-password" placeholder="Admin password">
        <button type="submit" class="sh-btn sh-btn-primary">Log in</button>
        <p class="sh-hint">When authentication is required, generation endpoints also accept local API keys via <code>Authorization: Bearer …</code>. Or <a href="/login">sign in with your account</a>.</p>
      </form>`;
    view.querySelector('#shGateForm').onsubmit = async event => {
      event.preventDefault();
      try {
        await selfhostFetch('/api/selfhost/auth/login', { method: 'POST', body: JSON.stringify({ password: view.querySelector('#shGatePw').value }) });
        toast('Signed in to the Self-Host console');
        renderSelfhostPage();
      } catch (error) { toast(error.message); }
    };
    view.querySelector('#shGatePw')?.focus();
  }

  function shGauge(label, pct, text) {
    const safe = Math.max(0, Math.min(100, Number(pct) || 0));
    return `<div class="sh-gauge"><div class="sh-gauge-head"><span>${label}</span><strong>${text}</strong></div><div class="sh-bar"><span style="width:${safe}%"></span></div></div>`;
  }
  function renderSelfhostEngines(view, status) {
    const box = view.querySelector('#shEngines');
    if (!box || !status) return;
    const hints = { ollama: 'Start it with: ollama serve', vllm: 'Start your vLLM OpenAI server', comfyui: 'Start ComfyUI (usually --listen)' };
    box.innerHTML = [['ollama', 'Ollama', status.ollama], ['vllm', 'vLLM', status.vllm], ['comfyui', 'ComfyUI', status.comfyui]].map(([key, label, engine]) => `
      <div class="sh-engine">
        <div class="sh-engine-head"><span class="engine-dot ${engine.running ? 'on' : 'off'}"></span><strong>${label}</strong><span class="sh-engine-state">${engine.running ? 'running' : 'offline'}</span></div>
        <span class="sh-mono">${esc(engine.url)}</span>
        <span class="sh-engine-meta">${engine.running ? `${engine.latencyMs} ms · ${(engine.models || []).length} model(s)` : esc(engine.error || hints[key] || '')}</span>
        <button type="button" class="sh-btn" data-sh-engine="${key}">Restart</button>
      </div>`).join('');
  }
  function renderSelfhostHardware(view, hw) {
    const box = view.querySelector('#shHardware');
    if (!box || !hw) return;
    const gpu = hw.gpu;
    const gpuBlock = gpu ? `
      <div class="sh-hw-name">${esc(gpu.name)}</div>
      ${shGauge('VRAM', gpu.totalMiB ? (gpu.usedMiB / gpu.totalMiB) * 100 : 0, `${shFmtBytes(gpu.usedMiB * 1048576)} / ${shFmtBytes(gpu.totalMiB * 1048576)}`)}
      ${shGauge('GPU load', gpu.utilPct, `${gpu.utilPct}%`)}
      <div class="sh-minirow"><span>Temperature</span><strong>${gpu.tempC} °C</strong></div>` : '<p class="sh-hint">No NVIDIA GPU detected via nvidia-smi on this machine. Inference may run on CPU.</p>';
    box.innerHTML = `${gpuBlock}
      ${shGauge('System RAM', hw.ram.total ? (hw.ram.used / hw.ram.total) * 100 : 0, `${shFmtBytes(hw.ram.used)} / ${shFmtBytes(hw.ram.total)}`)}
      ${hw.disk ? shGauge('Disk', hw.disk.total ? (hw.disk.used / hw.disk.total) * 100 : 0, `${shFmtBytes(hw.disk.used)} / ${shFmtBytes(hw.disk.total)}`) : ''}
      <div class="sh-minirow"><span>Models folder</span><strong>${hw.models.count} file(s) · ${shFmtBytes(hw.models.bytes)}</strong></div>
      <div class="sh-minirow"><span>CPU cores · uptime</span><strong>${hw.cpuCount} · ${Math.round(hw.uptimeSec / 3600)}h</strong></div>`;
  }
  function renderSelfhostMetrics(view, metrics, status) {
    const box = view.querySelector('#shMetrics');
    if (!box || !metrics) return;
    const speeds = metrics.speeds || {};
    const sleeping = metrics.asleep || status?.asleep;
    const countdown = sleeping ? 'asleep' : (metrics.sleepInSec == null ? 'auto-sleep off' : `sleeps in ${Math.floor(metrics.sleepInSec / 60)}:${String(metrics.sleepInSec % 60).padStart(2, '0')}`);
    box.innerHTML = `
      <div class="sh-statgrid">
        <div class="sh-stat"><strong>${metrics.queue?.active ?? metrics.activeGenerations ?? 0}</strong><span>active jobs</span></div>
        <div class="sh-stat"><strong>${metrics.totalGenerations ?? 0}</strong><span>generations</span></div>
        <div class="sh-stat"><strong>${speeds.tokensPerSec ?? '—'}</strong><span>tok / sec (last chat)</span></div>
        <div class="sh-stat"><strong>${speeds.lastImageSec ?? '—'}</strong><span>last image (s)</span></div>
      </div>
      <div class="sh-minirow"><span>Last chat</span><strong>${speeds.lastChatSec ? `${speeds.lastChatSec}s` : '—'}</strong></div>
      <div class="sh-minirow"><span>Last video</span><strong>${speeds.lastVideoSec ? `${speeds.lastVideoSec}s` : '—'}</strong></div>
      <div class="sh-minirow"><span>Power state</span><strong id="shSleepState">${sleeping ? 'asleep' : 'awake'} · ${countdown}</strong></div>`;
    const jobsBox = view.querySelector('#shJobs');
    if (jobsBox) {
      const jobs = metrics.jobs || [];
      jobsBox.innerHTML = jobs.length ? jobs.map(job => `
        <div class="sh-job">
          <div class="sh-job-head"><span>${esc(job.label)}</span><span class="sh-job-status">${esc(job.status)}</span></div>
          <div class="sh-bar"><span style="width:${job.progress || 0}%"></span></div>
          <span class="sh-hint">${job.total ? `${shFmtBytes(job.bytes)} / ${shFmtBytes(job.total)}` : job.type}${job.error ? ` · ${esc(job.error)}` : ''}</span>
        </div>`).join('') : '<p class="sh-hint">No download or pull jobs yet.</p>';
    }
  }
  function renderSelfhostModels(view, data) {
    const box = view.querySelector('#shModels');
    if (!box || !data) return;
    const rowFor = (m, engine) => `
      <div class="sh-model-row">
        <div class="sh-model-copy"><strong>${esc(m.name)}</strong><small>${esc(m.format || engine)} · ${m.size ? shFmtBytes(m.size) : 'size n/a'} · ${engine}${m.loaded ? ' · loaded' : ''}</small></div>
        <input class="sh-minutes" type="number" min="0" max="1440" value="${m.autoUnloadMinutes ?? ''}" placeholder="auto-unload min" aria-label="Auto-unload after minutes (blank = default)" ${m.loaded ? '' : 'disabled'}>
        ${m.loaded ? `<button type="button" class="sh-btn" data-sh-action="unload" data-name="${esc(m.name)}">Unload</button>` : `<button type="button" class="sh-btn sh-btn-primary" data-sh-action="load" data-name="${esc(m.name)}" data-engine="${engine}">Load</button>`}
        <button type="button" class="sh-btn sh-btn-danger" data-sh-action="delete" data-name="${esc(m.name)}" data-engine="${engine}">Delete</button>
      </div>`;
    const files = (data.files || []).map(m => rowFor(m, 'file')).join('');
    const ollama = (data.ollamaRunning ? (data.ollamaModels || []) : []).map(m => rowFor(m, 'ollama')).join('');
    box.innerHTML = (files || ollama) ? files + ollama : '<p class="sh-hint">No local model files yet. Download a GGUF/Safetensors file above, add a folder under Projects, or pull an Ollama model.</p>';
    const dir = view.querySelector('#shModelsDir');
    if (dir) dir.textContent = data.files ? `${data.files.length} file model(s)${data.ollamaRunning ? ` · ${data.ollamaModels.length} Ollama model(s)` : ' · Ollama offline'}` : '';
  }
  function renderSelfhostKeys(view, data) {
    const box = view.querySelector('#shKeys');
    if (!box || !data) return;
    box.innerHTML = (data.keys || []).length ? data.keys.map(k => `
      <div class="sh-key-row">
        <div class="sh-model-copy"><strong>${esc(k.name)}</strong><small>${esc(k.prefix)} · created ${new Date(k.createdAt).toLocaleDateString()}${k.lastUsedAt ? ` · last used ${new Date(k.lastUsedAt).toLocaleString()}` : ' · never used'}</small></div>
        <span class="sh-badge">${esc(k.role)}</span>
        ${k.revoked ? '<span class="sh-badge revoked">revoked</span>' : `<button type="button" class="sh-btn sh-btn-danger" data-sh-action="revoke" data-id="${esc(k.id)}">Revoke</button>`}
      </div>`).join('') : '<p class="sh-hint">No local API keys yet. Generate one to connect third-party apps or coding tools to this server.</p>';
  }
  async function refreshSelfhost(view) {
    if (!view.isConnected) { stopSelfhostPolling(); return; }
    const settled = await Promise.allSettled([
      selfhostFetch('/api/selfhost/status'),
      selfhostFetch('/api/selfhost/hardware'),
      selfhostFetch('/api/selfhost/metrics'),
      selfhostFetch('/api/selfhost/models'),
      selfhostFetch('/api/selfhost/keys'),
      selfhostFetch('/api/selfhost/settings'),
      selfhostFetch('/api/mcp/servers')
    ]);
    if (!view.isConnected) return;
    if (settled.some(r => r.status === 'rejected' && /Authentication required/.test(r.reason.message))) { renderSelfhostGate(view); return; }
    const [status, hardware, metrics, models, keys, settings, mcpData] = settled.map(r => r.status === 'fulfilled' ? r.value : null);
    renderSelfhostEngines(view, status);
    renderSelfhostHardware(view, hardware);
    renderSelfhostMetrics(view, metrics, status);
    renderSelfhostModels(view, models);
    renderSelfhostKeys(view, keys);
    const mcpSummary = view.querySelector('#shMcpSummary');
    if (mcpSummary && mcpData) {
      const servers = mcpData.servers || [];
      const connected = servers.filter(s => s.status === 'connected');
      const toolCount = connected.reduce((n, s) => n + (s.tools?.length || 0), 0);
      const keenable = servers.find(s => s.name === 'Keenable Web Search');
      mcpSummary.textContent = `${connected.length}/${servers.length} MCP server(s) connected · ${toolCount} tool(s) available in chat${keenable ? ` · Keenable: ${keenable.status}` : ' · Keenable not added yet'}.`;
    }
    if (settings) {
      const active = document.activeElement;
      const setVal = (id, value) => { const el = view.querySelector(id); if (el && el !== active) el.checked = value; };
      const setNum = (id, value) => { const el = view.querySelector(id); if (el && el !== active) el.value = value; };
      setVal('#shRequireAuth', Boolean(settings.requireAuth));
      setVal('#shAutoSleep', Boolean(settings.autoSleep));
      setNum('#shIdleMinutes', settings.idleMinutes);
      setNum('#shAutoUnload', settings.autoUnloadMinutes);
    }
    const sleepState = view.querySelector('#shPowerState');
    if (sleepState && status) sleepState.textContent = status.asleep ? 'asleep' : 'awake';
  }

  function renderSelfhostConsole(view, auth) {
    view.innerHTML = `
      <div class="sh-pagehead"><div><span class="sh-kicker">Self-Host Console</span><h1>Your server, your models</h1><p>Engines, GPU memory, model files, API keys, and power controls for this machine.</p></div><span class="studio-tag" id="shPowerState">${auth.authenticated ? 'admin' : 'local'}</span></div>
      <section class="sh-card"><div class="sh-card-head"><h2>Backend engines</h2><button type="button" class="sh-btn" data-sh="refresh">Refresh</button></div><div class="sh-engines" id="shEngines"><p class="sh-hint">Probing engines…</p></div></section>
      <div class="sh-grid">
        <section class="sh-card"><h2>Hardware &amp; resources</h2><div id="shHardware"><p class="sh-hint">Reading telemetry…</p></div></section>
        <section class="sh-card"><h2>Queue &amp; speed</h2><div id="shMetrics"><p class="sh-hint">Collecting metrics…</p></div></section>
      </div>
      <section class="sh-card">
        <div class="sh-card-head"><h2>Model hub &amp; downloader</h2><span class="sh-hint" id="shModelsDir"></span></div>
        <form class="sh-rowform" id="shDownloadForm">
          <input id="shDownloadUrl" type="url" placeholder="Paste a Hugging Face file URL (…/resolve/main/model.gguf) or any direct .gguf/.safetensors link" aria-label="Model download URL">
          <button type="submit" class="sh-btn sh-btn-primary">Download</button>
        </form>
        <form class="sh-rowform" id="shPullForm">
          <input id="shPullModel" type="text" placeholder="Ollama model to pull, e.g. llama3.1:8b or qwen2.5-coder:7b" aria-label="Ollama model name">
          <button type="submit" class="sh-btn">Pull with Ollama</button>
        </form>
        <div id="shJobs" class="sh-jobs"><p class="sh-hint">No download or pull jobs yet.</p></div>
        <div id="shModels"><p class="sh-hint">Loading local models…</p></div>
      </section>
      <section class="sh-card">
        <h2>Connect a local engine to the workspace</h2>
        <p class="sh-hint">Opens the provider dialog pre-filled for a local endpoint. Local engines need no cloud key when the server allows private endpoints.</p>
        <div class="sh-btnrow">
          <button type="button" class="sh-btn" data-sh-preset="Ollama (local)">Ollama · localhost:11434</button>
          <button type="button" class="sh-btn" data-sh-preset="LM Studio (local)">LM Studio · localhost:1234</button>
          <button type="button" class="sh-btn" data-sh-preset="Custom OpenAI-compatible" data-sh-base="http://localhost:8000/v1">vLLM · localhost:8000</button>
        </div>
        <p class="sh-hint">ComfyUI is probed above for health; drive image generation through a ComfyUI OpenAI-compatible gateway connected as a provider.</p>
      </section>
      <section class="sh-card">
        <h2>MCP servers</h2>
        <p class="sh-hint" id="shMcpSummary">Loading MCP status…</p>
        <div class="sh-btnrow">
          <button type="button" class="sh-btn sh-btn-primary" id="shOpenMcp">Open MCP page</button>
          <button type="button" class="sh-btn" id="shConnectKeenable">Connect Keenable</button>
        </div>
      </section>
      <div class="sh-grid">
        <section class="sh-card">
          <h2>Local API keys</h2>
          <p class="sh-hint">Keys let third-party apps and coding tools call this server's OpenAI-compatible endpoints. The full key is shown once, right after creation.</p>
          <form class="sh-rowform" id="shKeyForm">
            <input id="shKeyName" type="text" maxlength="80" placeholder="Key name, e.g. laptop-cursor" aria-label="API key name">
            <select id="shKeyRole" aria-label="API key role"><option value="user">user — can generate</option><option value="viewer">viewer — read only</option><option value="admin">admin — full control</option></select>
            <button type="submit" class="sh-btn sh-btn-primary">Generate key</button>
          </form>
          <div class="sh-newkey" id="shNewKey" hidden></div>
          <div id="shKeys"><p class="sh-hint">Loading keys…</p></div>
        </section>
        <section class="sh-card">
          <h2>Authentication, roles &amp; power</h2>
          ${auth.configured ? `<p class="sh-hint">Admin password is configured${auth.authenticated && auth.via === 'session' ? ' and you are signed in as admin' : ''}.</p><button type="button" class="sh-btn" id="shLogout">Log out</button>` : `<form class="sh-rowform" id="shSetupForm"><input id="shSetupPw" type="password" autocomplete="new-password" placeholder="Create admin password (8+ chars)" aria-label="Admin password"><button type="submit" class="sh-btn sh-btn-primary">Set password</button></form><p class="sh-hint">Until a password is set, this console is open to anyone who can reach the server (loopback by default).</p>`}
          <label class="sh-check"><input type="checkbox" id="shRequireAuth"> Require authentication for generation endpoints</label>
          <label class="sh-check"><input type="checkbox" id="shAutoSleep"> Auto-sleep GPU server when idle</label>
          <div class="sh-fieldrow">
            <label>Idle before sleep (min)<input type="number" id="shIdleMinutes" min="1" max="1440" value="30"></label>
            <label>Auto-unload loaded models (min, 0 = never)<input type="number" id="shAutoUnload" min="0" max="1440" value="15"></label>
          </div>
          <div class="sh-btnrow">
            <button type="button" class="sh-btn sh-btn-primary" id="shSaveSettings">Save settings</button>
            <button type="button" class="sh-btn" id="shSleepNow">Sleep now</button>
            <button type="button" class="sh-btn" id="shWake">Wake</button>
          </div>
          <p class="sh-hint">Monthly spend caps for cloud providers live in the workspace sidebar (Usage estimates). Auto-sleep here stops local generations until you wake the server.</p>
        </section>
      </div>`;
    const act = async (fn, okMsg) => { try { const out = await fn(); if (okMsg) toast(okMsg(out)); await refreshSelfhost(view); } catch (error) { toast(error.message); } };
    view.addEventListener('click', event => {
      const preset = event.target.closest('[data-sh-preset]');
      if (preset) {
        const select = $('#providerSelect');
        if (select) {
          select.value = preset.dataset.shPreset;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          const base = $('#customBaseUrl');
          if (base && preset.dataset.shBase) base.value = preset.dataset.shBase;
          const nameInput = $('#customProviderName');
          if (nameInput && preset.dataset.shPreset === 'Custom OpenAI-compatible') nameInput.value = 'vLLM (local)';
        }
        $('#providerModal')?.classList.add('open');
        return;
      }
      if (event.target.closest('[data-sh="refresh"]')) { refreshSelfhost(view).catch(() => {}); return; }
      const engineBtn = event.target.closest('[data-sh-engine]');
      if (engineBtn) { act(async () => selfhostFetch('/api/selfhost/engines/restart', { method: 'POST', body: JSON.stringify({ name: engineBtn.dataset.shEngine }) }), () => 'Engine restart command sent'); return; }
      const actionBtn = event.target.closest('[data-sh-action]');
      if (!actionBtn) return;
      const { shAction, name, engine, id } = actionBtn.dataset;
      if (shAction === 'load') {
        const row = actionBtn.closest('.sh-model-row');
        const minutes = row?.querySelector('.sh-minutes');
        const mins = minutes && minutes.value !== '' ? Number(minutes.value) : undefined;
        act(async () => selfhostFetch('/api/selfhost/models/load', { method: 'POST', body: JSON.stringify({ name, autoUnloadMinutes: mins }) }), out => out.note || `Loaded ${name}`);
      } else if (shAction === 'unload') {
        act(async () => selfhostFetch('/api/selfhost/models/unload', { method: 'POST', body: JSON.stringify({ name }) }), () => `Unloaded ${name}`);
      } else if (shAction === 'delete') {
        if (!confirm(`Delete ${name}? This removes the ${engine === 'ollama' ? 'model from Ollama' : 'model file from disk'}.`)) return;
        act(async () => selfhostFetch('/api/selfhost/models/delete', { method: 'POST', body: JSON.stringify({ name, engine }) }), () => `Deleted ${name}`);
      } else if (shAction === 'revoke') {
        act(async () => selfhostFetch('/api/selfhost/keys/revoke', { method: 'POST', body: JSON.stringify({ id }) }), () => 'API key revoked');
      }
    });
    view.querySelector('#shDownloadForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const url = view.querySelector('#shDownloadUrl').value.trim();
      if (!url) { toast('Paste a model file URL first'); return; }
      act(async () => selfhostFetch('/api/selfhost/download', { method: 'POST', body: JSON.stringify({ url }) }), () => 'Download started — watch progress below');
      event.target.reset();
    });
    view.querySelector('#shPullForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const model = view.querySelector('#shPullModel').value.trim();
      if (!model) { toast('Enter an Ollama model name first'); return; }
      act(async () => selfhostFetch('/api/selfhost/models/pull', { method: 'POST', body: JSON.stringify({ model }) }), () => 'Ollama pull started');
      event.target.reset();
    });
    view.querySelector('#shKeyForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const name = view.querySelector('#shKeyName').value.trim() || 'API key';
      const role = view.querySelector('#shKeyRole').value;
      act(async () => {
        const out = await selfhostFetch('/api/selfhost/keys', { method: 'POST', body: JSON.stringify({ name, role }) });
        const box = view.querySelector('#shNewKey');
        if (box) { box.hidden = false; box.innerHTML = `<span>Copy this key now — it will not be shown again:</span><code>${esc(out.key)}</code>`; }
        event.target.reset();
        return out;
      });
    });
    view.querySelector('#shSetupForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        await selfhostFetch('/api/selfhost/auth/setup', { method: 'POST', body: JSON.stringify({ password: view.querySelector('#shSetupPw').value }) });
        toast('Admin password set — you are signed in');
        renderSelfhostPage();
      } catch (error) { toast(error.message); }
    });
    view.querySelector('#shLogout')?.addEventListener('click', () => act(async () => selfhostFetch('/api/selfhost/auth/logout', { method: 'POST', body: '{}' }), () => 'Signed out'));
    view.querySelector('#shSaveSettings')?.addEventListener('click', () => act(async () => selfhostFetch('/api/selfhost/settings', { method: 'POST', body: JSON.stringify({ requireAuth: view.querySelector('#shRequireAuth').checked, autoSleep: view.querySelector('#shAutoSleep').checked, idleMinutes: Number(view.querySelector('#shIdleMinutes').value), autoUnloadMinutes: Number(view.querySelector('#shAutoUnload').value) }) }), () => 'Self-host settings saved'));
    view.querySelector('#shSleepNow')?.addEventListener('click', () => act(async () => selfhostFetch('/api/selfhost/sleep', { method: 'POST', body: '{}' }), () => 'Server put to sleep'));
    view.querySelector('#shWake')?.addEventListener('click', () => act(async () => selfhostFetch('/api/selfhost/wake', { method: 'POST', body: '{}' }), () => 'Server awake'));
    view.querySelector('#shOpenMcp')?.addEventListener('click', () => { navigateTo('mcp'); });
    view.querySelector('#shConnectKeenable')?.addEventListener('click', async () => {
      try { const s = await connectKeenableMcp(); toast(`Keenable connected — ${(s.tools || []).length} tools available`); await refreshSelfhost(view); }
      catch (error) { toast(/method not allowed/i.test(error.message) ? 'Server process is outdated — restart it with “npm start”, then try again.' : error.message); }
    });
    refreshSelfhost(view).catch(() => {});
    selfhostPollTimer = setInterval(() => { refreshSelfhost(view).catch(() => {}); }, 2500);
  }

  function renderSelfhostPage() {
    const view = prepareStudioView('selfhost-view');
    $('#topMode').textContent = 'Self-Host console';
    view.innerHTML = '<div class="sh-loading">Loading self-host console…</div>';
    (async () => {
      let auth;
      try { auth = await selfhostFetch('/api/selfhost/auth/status'); }
      catch { if (view.isConnected) view.innerHTML = '<div class="sh-card"><h2>Server unreachable</h2><p class="sh-hint">Start the server with <code>npm start</code>, then reopen this page.</p></div>'; return; }
      if (!view.isConnected) return;
      if (auth.configured && !auth.authenticated) { renderSelfhostGate(view); return; }
      renderSelfhostConsole(view, auth);
    })();
  }

  const CREDIT_PACKAGES_UI = [
    { id: 'starter', name: 'Starter', priceUsd: 5, credits: 500, bonusCredits: 0, blurb: 'Try it out' },
    { id: 'creator', name: 'Creator', priceUsd: 10, credits: 1100, bonusCredits: 100, blurb: 'Most popular' },
    { id: 'pro', name: 'Pro', priceUsd: 25, credits: 2750, bonusCredits: 250, blurb: 'For builders' },
    { id: 'studio', name: 'Studio', priceUsd: 50, credits: 6000, bonusCredits: 1000, blurb: 'Best value' },
    { id: 'scale', name: 'Scale', priceUsd: 100, credits: 13000, bonusCredits: 3000, blurb: 'Teams & heavy use' }
  ];
  let selectedCreditPackage = 'creator';
  let creditsModalEl = null;
  async function syncCreditsAccount() {
    try {
      const acc = await selfhostFetch('/api/credits/account');
      if (acc && typeof acc.balanceUsd === 'number') { setBalance(acc.balanceUsd); updateSidebarCredits(); return acc; }
    } catch { /* keep the locally cached balance */ }
    return null;
  }
  function ensureCreditsModal() {
    if (creditsModalEl) return creditsModalEl;
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'creditsModal';
    modal.innerHTML = `<div class="provider-modal credits-modal">
      <button type="button" class="modal-close" id="creditsClose" aria-label="Close">×</button>
      <span class="modal-icon">$</span>
      <h2>AI Credits</h2>
      <p>Prepaid balance for AI usage on this server. Credits never expire. If you connect your own provider keys, that provider still bills you separately — credits track usage estimated in this app.</p>
      <div class="credits-balance"><span>Current balance</span><strong id="creditsBalanceNow">$0.00</strong><small id="creditsCountNow">0 credits</small></div>
      <div class="credits-packages" id="creditsPackages"></div>
      <div class="credits-success" id="creditsSuccess" hidden></div>
      <form id="creditsPayForm">
        <label for="creditCardNumber">Card number</label>
        <input id="creditCardNumber" inputmode="numeric" placeholder="4242 4242 4242 4242" autocomplete="cc-number">
        <div class="credits-pay-row">
          <label>Expiry<input id="creditCardExpiry" placeholder="12/28" maxlength="5" autocomplete="cc-exp"></label>
          <label>CVC<input id="creditCardCvc" inputmode="numeric" maxlength="4" placeholder="123" autocomplete="cc-csc"></label>
          <label>Name<input id="creditCardName" placeholder="Name on card" autocomplete="cc-name"></label>
        </div>
        <button type="submit" class="modal-submit" id="creditsPayBtn">Pay</button>
        <span class="modal-security">Demo checkout — no real payment is processed and no card data leaves this app. Test card 4242 4242 4242 4242 works.</span>
      </form>
      <h3 class="credits-history-title">Recent activity</h3>
      <div class="credits-history" id="creditsHistory"><p class="no-models">Loading…</p></div>
    </div>`;
    document.body.append(modal);
    creditsModalEl = modal;
    modal.querySelector('#creditsClose').onclick = () => modal.classList.remove('open');
    modal.addEventListener('click', event => { if (event.target === modal) modal.classList.remove('open'); });
    modal.querySelector('#creditsPackages').addEventListener('click', event => {
      const card = event.target.closest('[data-credit-pack]');
      if (!card) return;
      selectedCreditPackage = card.dataset.creditPack;
      renderCreditsPackages(modal, null);
    });
    modal.querySelector('#creditCardNumber').addEventListener('input', event => {
      const digits = event.target.value.replace(/\D/g, '').slice(0, 16);
      event.target.value = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
    });
    modal.querySelector('#creditsPayForm').onsubmit = async event => {
      event.preventDefault();
      const number = modal.querySelector('#creditCardNumber').value.replace(/\D/g, '');
      const expiry = modal.querySelector('#creditCardExpiry').value.trim();
      const cvc = modal.querySelector('#creditCardCvc').value.replace(/\D/g, '');
      const pack = (window.__creditPackages || CREDIT_PACKAGES_UI).find(p => p.id === selectedCreditPackage) || CREDIT_PACKAGES_UI[1];
      if (number.length < 12) { toast('Enter a valid card number (test card 4242 4242 4242 4242 works)'); return; }
      if (!/^\d{2}\/\d{2}$/.test(expiry)) { toast('Enter expiry as MM/YY'); return; }
      if (cvc.length < 3) { toast('Enter the 3-digit CVC'); return; }
      const payBtn = modal.querySelector('#creditsPayBtn');
      payBtn.disabled = true;
      payBtn.textContent = 'Processing…';
      await new Promise(r => setTimeout(r, 850));
      try {
        const acc = await selfhostFetch('/api/credits/purchase', { method: 'POST', body: JSON.stringify({ packageId: pack.id, paymentLast4: number.slice(-4) }) });
        setBalance(acc.balanceUsd);
        updateSidebarCredits();
        renderCreditsModal(modal, acc);
        const success = modal.querySelector('#creditsSuccess');
        success.hidden = false;
        success.textContent = `Added ${pack.credits.toLocaleString()} credits ($${pack.priceUsd.toFixed(2)} pack). New balance: $${acc.balanceUsd.toFixed(2)}.`;
        toast('Credits purchased');
      } catch (error) {
        toast(/method not allowed/i.test(error.message) ? 'Server process is outdated — restart it with “npm start”, then try again.' : error.message);
      } finally {
        payBtn.disabled = false;
        renderCreditsPayLabel(modal);
      }
    };
    return modal;
  }
  function renderCreditsPayLabel(modal) {
    const pack = (window.__creditPackages || CREDIT_PACKAGES_UI).find(p => p.id === selectedCreditPackage) || CREDIT_PACKAGES_UI[1];
    const btn = modal.querySelector('#creditsPayBtn');
    if (btn && !btn.disabled) btn.textContent = `Pay $${pack.priceUsd.toFixed(2)} · get ${pack.credits.toLocaleString()} credits`;
  }
  function renderCreditsPackages(modal, packages) {
    const list = packages || window.__creditPackages || CREDIT_PACKAGES_UI;
    modal.querySelector('#creditsPackages').innerHTML = list.map(p => `
      <button type="button" class="credit-pack ${p.id === selectedCreditPackage ? 'selected' : ''}" data-credit-pack="${esc(p.id)}">
        ${p.bonusCredits ? `<span class="credit-pack-bonus">+${p.bonusCredits} free</span>` : ''}
        <strong>${esc(p.name)}</strong>
        <span class="credit-pack-credits">${p.credits.toLocaleString()} credits</span>
        <span class="credit-pack-price">$${p.priceUsd.toFixed(2)}</span>
        <small>${esc(p.blurb || '')}</small>
      </button>`).join('');
    renderCreditsPayLabel(modal);
  }
  function renderCreditsModal(modal, acc) {
    if (acc?.packages) window.__creditPackages = acc.packages;
    const balanceEl = modal.querySelector('#creditsBalanceNow');
    const countEl = modal.querySelector('#creditsCountNow');
    if (acc && typeof acc.balanceUsd === 'number') {
      balanceEl.textContent = `$${acc.balanceUsd.toFixed(2)}`;
      countEl.textContent = `${acc.balanceCredits.toLocaleString()} credits`;
    } else {
      balanceEl.textContent = `$${balance.toFixed(2)}`;
      countEl.textContent = `${Math.round(balance * 100).toLocaleString()} credits (cached)`;
    }
    renderCreditsPackages(modal, acc?.packages);
    const history = modal.querySelector('#creditsHistory');
    const txns = acc?.transactions || [];
    history.innerHTML = txns.length ? txns.map(t => `
      <div class="credits-txn">
        <span class="credits-txn-copy"><strong>${esc(t.label || t.type)}</strong><small>${new Date(t.at).toLocaleString()} · balance $${((t.balanceAfter || 0) / 100).toFixed(2)}</small></span>
        <span class="credits-txn-amount ${t.credits >= 0 ? 'plus' : 'minus'}">${t.credits >= 0 ? '+' : ''}${t.credits.toLocaleString()}</span>
      </div>`).join('') : '<p class="no-models">No credit activity yet.</p>';
  }
  async function openCreditsModal() {
    const modal = ensureCreditsModal();
    modal.classList.add('open');
    renderCreditsModal(modal, null);
    const acc = await syncCreditsAccount();
    if (acc) renderCreditsModal(modal, acc);
    else {
      try { const full = await selfhostFetch('/api/credits/account'); renderCreditsModal(modal, full); } catch { renderCreditsModal(modal, null); }
    }
  }
  const balanceButtonEl = $('#balanceButton');
  if (balanceButtonEl) { balanceButtonEl.title = 'AI credits — click to buy a package'; balanceButtonEl.onclick = () => openCreditsModal(); }
  const usageCardEl = $('.usage-card');
  if (usageCardEl) {
    const buyBtn = document.createElement('button');
    buyBtn.type = 'button';
    buyBtn.className = 'buy-credits-btn';
    buyBtn.textContent = 'Buy AI credits';
    buyBtn.onclick = () => openCreditsModal();
    usageCardEl.append(buyBtn);
  }
  syncCreditsAccount();

  const MCP_TEMPLATE_GROUPS = ['Foundation — inference engines', 'Coding & reverse engineering', 'Web & browser automation', 'Workflow & system automation', 'Database & persistent memory', 'Image, video & 3D generation'];
  const MCP_TEMPLATES = [
    { name: 'Ollama (local LLM)', category: 'Foundation — inference engines', desc: 'Free open-weight models (Qwen3, Llama 3.3, DeepSeek…) served by Ollama on this machine.', action: 'provider', preset: 'Ollama (local)' },
    { name: 'LM Studio (local)', category: 'Foundation — inference engines', desc: 'Local GGUF models via LM Studio’s OpenAI-compatible server.', action: 'provider', preset: 'LM Studio (local)' },
    { name: 'vLLM (local serving)', category: 'Foundation — inference engines', desc: 'High-throughput OpenAI-compatible serving for tool-calling models.', action: 'provider', preset: 'Custom OpenAI-compatible', providerName: 'vLLM (local)', baseUrl: 'http://localhost:8000/v1' },
    { name: 'llama.cpp (local)', category: 'Foundation — inference engines', desc: 'Run GGUF models with llama-server -m model.gguf --port 8080.', action: 'provider', preset: 'Custom OpenAI-compatible', providerName: 'llama.cpp (local)', baseUrl: 'http://localhost:8080/v1' },
    { name: 'Keenable Web Search', category: 'Web & browser automation', desc: 'Hosted live web search + page fetch. See the featured card above — no key needed.', transport: 'http', command: '', args: [], url: 'https://api.keenable.ai/mcp', headers: { 'X-API-Key': 'keen_<your_key>' }, approval: 'auto' },
    { name: 'Serena — semantic coding', category: 'Coding & reverse engineering', desc: 'Symbol-level code search, editing and refactoring across large repos. Needs uv; first run downloads language servers.', transport: 'stdio', command: 'uvx', args: ['-p', '3.13', '--from', 'git+https://github.com/oraios/serena', 'serena', 'start-mcp-server', '--context', 'ide-assistant', '--project', 'C:\\path\\to\\project'], env: { SERENA_USAGE_REPORTING: 'false' }, approval: 'ask' },
    { name: 'Git (local repos)', category: 'Coding & reverse engineering', desc: 'Local Git history, diffs, branches and commits — no GitHub token.', transport: 'stdio', command: 'uvx', args: ['mcp-server-git', '--repository', 'C:\\path\\to\\repo'], approval: 'ask' },
    { name: 'Filesystem (folder access)', category: 'Coding & reverse engineering', desc: 'Read/write files inside one allowed folder you choose.', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Users\\user\\Documents'], approval: 'ask' },
    { name: 'GhidraMCP (binary RE)', category: 'Coding & reverse engineering', desc: 'Reverse-engineer binaries via Ghidra. Install the GhidraMCP extension in Ghidra and keep it running (port 8080).', transport: 'stdio', command: 'uvx', args: ['--python', '3.13', '--from', 'ghidra-mcp[headless] @ git+https://github.com/LaurieWired/GhidraMCP', 'ghidra-mcp', '--ghidra-server', 'http://127.0.0.1:8080/'], approval: 'ask' },
    { name: 'JADX MCP (Android APK)', category: 'Coding & reverse engineering', desc: 'Decompile and inspect APKs via JADX. Clone jadx-mcp-server and install the JADX plugin (jadx plugins --install "github:zinja-coder:jadx-ai-mcp") first.', transport: 'stdio', command: 'uv', args: ['--directory', 'C:\\path\\to\\jadx-mcp-server', 'run', 'jadx_mcp_server.py'], approval: 'ask' },
    { name: 'Everything (test server)', category: 'Coding & reverse engineering', desc: 'Reference server exercising every MCP feature (tools, resources, prompts).', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-everything'], approval: 'auto' },
    { name: 'Sequential thinking', category: 'Coding & reverse engineering', desc: 'Structured step-by-step reasoning tool for complex problems.', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], approval: 'auto' },
    { name: 'Playwright (browser control)', category: 'Web & browser automation', desc: 'Microsoft Playwright: drive Chromium/Firefox — click, fill forms, test web apps, scrape dynamic pages.', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'], approval: 'ask' },
    { name: 'Fetch (web pages)', category: 'Web & browser automation', desc: 'Fetch pages as clean markdown locally — no paid scraping API.', transport: 'stdio', command: 'uvx', args: ['mcp-server-fetch'], approval: 'auto' },
    { name: 'n8n workflow automation', category: 'Workflow & system automation', desc: 'Build, validate and run n8n workflows. Self-host n8n free (Docker); docs tools work without a key.', transport: 'stdio', command: 'npx', args: ['-y', 'n8n-mcp'], env: { MCP_MODE: 'stdio', LOG_LEVEL: 'error', DISABLE_CONSOLE_OUTPUT: 'true', N8N_API_URL: 'http://localhost:5678', N8N_API_KEY: 'your-n8n-api-key' }, approval: 'ask' },
    { name: 'Docker MCP gateway', category: 'Workflow & system automation', desc: 'Docker MCP Toolkit gateway: container/log/deployment tools from your catalog profile (needs Docker Desktop).', transport: 'stdio', command: 'docker', args: ['mcp', 'gateway', 'run'], approval: 'ask' },
    { name: 'SQLite (local database)', category: 'Database & persistent memory', desc: 'Query and manage a local SQLite database file.', transport: 'stdio', command: 'uvx', args: ['mcp-server-sqlite', '--db-path', 'C:\\path\\to\\data.db'], approval: 'ask' },
    { name: 'PostgreSQL (self-hosted)', category: 'Database & persistent memory', desc: 'Read-only SQL against a self-hosted PostgreSQL (connection string is the only argument).', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://user:pass@localhost:5432/dbname'], approval: 'ask' },
    { name: 'Memory (knowledge graph)', category: 'Database & persistent memory', desc: 'Persistent local knowledge graph so the agent remembers facts and preferences across chats.', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], env: { MEMORY_FILE_PATH: 'C:\\path\\to\\memory.jsonl' }, approval: 'auto' },
    { name: 'ComfyUI generation', category: 'Image, video & 3D generation', desc: 'Drive your local ComfyUI (Flux, Wan, HunyuanVideo): pip install comfy-mcp "comfy-cli>=1.14.0", install + launch ComfyUI first (or let the agent install it).', transport: 'stdio', command: 'uvx', args: ['comfy-mcp'], env: { COMFY_BIN: '' }, approval: 'ask' },
    { name: 'Image Gen (Pollinations, keyless)', category: 'Image, video & 3D generation', desc: 'Free keyless image generation via Pollinations.ai by default. Clone the repo and pip install -e . first; optional paid providers via env keys.', transport: 'stdio', command: 'python', args: ['-m', 'image_gen_mcp.server'], cwd: 'C:\\path\\to\\image-gen-mcp', env: { IMAGE_GEN_OUTPUT_DIR: 'C:\\path\\to\\generated-images' }, approval: 'auto' },
    { name: 'FFmpeg video editing', category: 'Image, video & 3D generation', desc: 'Timeline video editing (trim, stitch, render, subtitles) — clone + npm install + npm run build; needs ffmpeg/ffprobe in PATH.', transport: 'stdio', command: 'node', args: ['C:\\path\\to\\mnehmos.ffmpeg-llm.mcp\\dist\\index.js'], env: { OPENROUTER_API_KEY: '' }, approval: 'ask' },
    { name: 'Blender 3D', category: 'Image, video & 3D generation', desc: 'Procedural 3D scenes and renders via Blender — run uvx mcp-for-blender install-addon, enable it in Blender, and keep Blender open.', transport: 'stdio', command: 'uvx', args: ['mcp-for-blender'], approval: 'ask' },
    { name: 'YANTRA itself (diagnostics)', category: 'Workflow & system automation', desc: 'This server’s own health, engines, hardware and model tools for other agents.', transport: 'stdio', command: 'node', args: ['server.js', '--mcp'], approval: 'auto' },
    { name: 'Remote HTTP server', category: 'Workflow & system automation', desc: 'Any Streamable HTTP MCP endpoint (URL + optional headers).', transport: 'http', command: '', args: [], url: 'http://localhost:8000/mcp', approval: 'ask' }
  ];
  let mcpPollTimer = null;
  let mcpEditingId = null;
  let mcpApprovalId = null;
  function stopMcpPolling() {
    if (mcpPollTimer) { clearInterval(mcpPollTimer); mcpPollTimer = null; }
  }
  async function connectKeenableMcp() {
    const servers = (await selfhostFetch('/api/mcp/servers')).servers || [];
    const existing = servers.find(s => s.name === 'Keenable Web Search');
    const saved = await selfhostFetch('/api/mcp/servers', { method: 'POST', body: JSON.stringify({
      id: existing?.id, name: 'Keenable Web Search', transport: 'http',
      url: existing?.url || 'https://api.keenable.ai/mcp',
      headers: existing?.headers || {},
      approval: existing?.approval || 'auto', timeoutSec: existing?.timeoutSec || 60, autoStart: true, autoRestart: false
    }) });
    const connected = await selfhostFetch('/api/mcp/connect', { method: 'POST', body: JSON.stringify({ id: saved.server.id }) });
    await refreshMcpToolCache().catch(() => {});
    return connected.server;
  }
  function toggleMcpChat() {
    const on = localStorage.getItem('yantra_mcp_enabled') !== 'true';
    localStorage.setItem('yantra_mcp_enabled', String(on));
    syncMcpToggle();
    if (on) refreshMcpToolCache().catch(() => {});
    toast(on ? 'MCP tools enabled in chat' : 'MCP tools disabled in chat');
    return on;
  }
  async function refreshMcpToolCache() {
    const data = await selfhostFetch('/api/mcp/servers');
    const tools = [];
    for (const server of data.servers || []) {
      if (server.status !== 'connected') continue;
      for (const tool of server.tools || []) tools.push({ serverId: server.id, tool: tool.name });
    }
    mcpToolCache = tools;
    return tools;
  }
  function ensureMcpApprovalModal() {
    let modal = $('#mcpApprovalModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'mcpApprovalModal';
    modal.innerHTML = `<div class="provider-modal"><span class="modal-icon">⧉</span><h2>Approve MCP tool call</h2><p id="mcpApprText">The model wants to run a tool on a connected MCP server.</p><pre class="mcp-appr-args" id="mcpApprArgs"></pre><div class="prompt-modal-actions"><button type="button" class="modal-submit" id="mcpApprAllow">Allow once</button><button type="button" class="tool-button" id="mcpApprDeny">Deny</button></div></div>`;
    document.body.append(modal);
    const decide = async allow => {
      const id = mcpApprovalId;
      modal.classList.remove('open');
      mcpApprovalId = null;
      if (id) { try { await selfhostFetch('/api/mcp/approvals/decide', { method: 'POST', body: JSON.stringify({ id, allow }) }); } catch (error) { toast(error.message); } }
    };
    modal.querySelector('#mcpApprAllow').onclick = () => decide(true);
    modal.querySelector('#mcpApprDeny').onclick = () => decide(false);
    return modal;
  }
  async function pollMcpApprovals() {
    if (localStorage.getItem('yantra_mcp_enabled') !== 'true') return;
    const data = await selfhostFetch('/api/mcp/approvals');
    const pending = (data.approvals || [])[0];
    const modal = ensureMcpApprovalModal();
    if (pending) {
      mcpApprovalId = pending.id;
      modal.querySelector('#mcpApprText').textContent = `${pending.serverName || 'MCP server'} wants to run ${pending.tool}.`;
      modal.querySelector('#mcpApprArgs').textContent = JSON.stringify(pending.args, null, 2);
      modal.classList.add('open');
    } else if (modal.classList.contains('open')) {
      modal.classList.remove('open');
      mcpApprovalId = null;
    }
  }
  function mcpParseKv(text, separator) {
    const out = {};
    for (const line of String(text || '').split('\n')) {
      const idx = line.indexOf(separator);
      if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    return out;
  }
  function renderMcpServersList(view, servers) {
    const box = view.querySelector('#mcpServers');
    if (!box) return;
    const connected = servers.filter(s => s.status === 'connected');
    const toolCount = connected.reduce((n, s) => n + (s.tools?.length || 0), 0);
    const pill = view.querySelector('#mcpSummary');
    if (pill) pill.textContent = `${connected.length}/${servers.length} connected · ${toolCount} tools`;
    box.innerHTML = servers.length ? servers.map(s => `
      <div class="sh-model-row mcp-server-row">
        <span class="engine-dot ${s.status === 'connected' ? 'on' : ''}"></span>
        <div class="sh-model-copy">
          <strong>${esc(s.name)}</strong>
          <small>${s.transport === 'http' ? esc(s.url || '') : esc([s.command, ...(s.args || [])].join(' '))}</small>
          <small>${esc(s.status)}${s.serverInfo ? ` · ${esc(s.serverInfo.name || '')} ${esc(s.serverInfo.version || '')}` : ''} · ${s.tools?.length || 0} tools · approval: ${esc(s.approval || 'ask')}${s.lastError && s.status !== 'connected' ? ` · ${esc(s.lastError)}` : ''}</small>
        </div>
        ${s.status === 'connected' ? `<button type="button" class="sh-btn" data-mcp-disconnect="${esc(s.id)}">Disconnect</button>` : `<button type="button" class="sh-btn sh-btn-primary" data-mcp-connect="${esc(s.id)}">Connect</button>`}
        <button type="button" class="sh-btn" data-mcp-edit="${esc(s.id)}">Edit</button>
        <button type="button" class="sh-btn sh-btn-danger" data-mcp-delete="${esc(s.id)}">Delete</button>
      </div>`).join('') : '<p class="sh-hint">No MCP servers yet. Add one above — try the Everything test server template, or YANTRA itself.</p>';
    const select = view.querySelector('#mcpInspectSelect');
    if (select) {
      const previous = select.value;
      select.innerHTML = connected.length ? connected.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') : '<option value="">No connected servers</option>';
      if (connected.some(s => s.id === previous)) select.value = previous;
    }
    const keenable = (servers || []).find(s => s.name === 'Keenable Web Search');
    const keenableStatus = view.querySelector('#keenableStatus');
    if (keenableStatus) keenableStatus.textContent = keenable ? (keenable.status === 'connected' ? `connected · ${(keenable.tools || []).length} tools` : keenable.status) : 'not added';
    renderMcpInspector(view, servers);
  }
  function renderMcpInspector(view, servers) {
    const select = view.querySelector('#mcpInspectSelect');
    const server = (servers || []).find(s => s.id === select?.value);
    const toolsBox = view.querySelector('#mcpToolsList');
    const resourcesBox = view.querySelector('#mcpResourcesList');
    const promptsBox = view.querySelector('#mcpPromptsList');
    if (!toolsBox) return;
    if (!server) {
      toolsBox.innerHTML = resourcesBox.innerHTML = promptsBox.innerHTML = '<p class="sh-hint">Connect a server to inspect its tools, resources, and prompts.</p>';
      return;
    }
    toolsBox.innerHTML = (server.tools || []).length ? server.tools.map(t => `
      <button type="button" class="mcp-tool-row" data-mcp-tool="${esc(t.name)}" data-mcp-server="${esc(server.id)}">
        <span class="sh-model-copy"><strong>${esc(t.name)}</strong><small>${esc(t.description || 'No description')}</small></span>
      </button>`).join('') : '<p class="sh-hint">This server exposes no tools.</p>';
    resourcesBox.innerHTML = (server.resources || []).length ? server.resources.map(r => `
      <div class="mcp-res-row"><span class="sh-model-copy"><strong>${esc(r.name || r.uri)}</strong><small>${esc(r.uri)}${r.mimeType ? ` · ${esc(r.mimeType)}` : ''}</small></span><button type="button" class="sh-btn" data-mcp-resource="${esc(r.uri)}" data-mcp-server="${esc(server.id)}">Read &amp; insert</button></div>`).join('') : '<p class="sh-hint">No resources exposed.</p>';
    promptsBox.innerHTML = (server.prompts || []).length ? server.prompts.map(p => `
      <div class="mcp-res-row"><span class="sh-model-copy"><strong>${esc(p.name)}</strong><small>${esc(p.description || '')}</small></span><button type="button" class="sh-btn" data-mcp-prompt="${esc(p.name)}" data-mcp-server="${esc(server.id)}">Use prompt</button></div>`).join('') : '<p class="sh-hint">No prompts exposed.</p>';
  }
  async function refreshMcpPage(view) {
    if (!view.isConnected) { stopMcpPolling(); return; }
    try {
      const data = await selfhostFetch('/api/mcp/servers');
      if (!view.isConnected) return;
      renderMcpServersList(view, data.servers || []);
      refreshMcpToolCache().catch(() => {});
    } catch (error) {
      const box = view.querySelector('#mcpServers');
      if (box && /Authentication required/.test(error.message)) box.innerHTML = '<p class="sh-hint">Sign-in required. Log in on the <a href="/selfhost">Self-Host console</a>, then return here.</p>';
    }
  }
  function syncSetupRemoteLine() {
    const el = document.querySelector('#setupRemoteLine');
    if (!el) return;
    const remote = yantraRemote();
    const mode = localStorage.getItem('yantra_setup_mode') || 'third-party';
    el.textContent = mode === 'cloud' ? (remote ? `Remote: ${remote.baseUrl.replace(/^https?:\/\//, '')}` : 'Cloud: not connected') : `Mode: ${mode}`;
  }

  let hostedCatalog = { providers: [], models: [] };
  async function loadHostedCatalog(force) {
    if (!force && loadHostedCatalog._at && Date.now() - loadHostedCatalog._at < 15000) return hostedCatalog;
    try { const res = await fetch('/api/hosted/catalog'); if (res.ok) { hostedCatalog = await res.json(); loadHostedCatalog._at = Date.now(); } } catch {}
    return hostedCatalog;
  }
  function hostedModelLabel(m) { const p=m.pricing||{}; if(m.kind==='image') return `${m.name} - ${p.creditsPerImage||0} cr/image`; if(m.kind==='video') return `${m.name} - ${p.creditsPerSecond||0} cr/sec`; return `${m.name} - ${p.creditsPer1kInputTokens||0}/${p.creditsPer1kOutputTokens||0} cr per 1k tok`; }
  function syncHostedModelUi() {
    const host = document.getElementById('modelMenu'); if (!host) return;
    const mode = localStorage.getItem('yantra_setup_mode') || 'hosted';
    if (mode === 'hosted' && !hostedCatalog.models.length && !loadHostedCatalog._pending && Date.now() > (loadHostedCatalog._retryAt || 0)) {
      loadHostedCatalog._pending = true;
      loadHostedCatalog(true).then(() => { loadHostedCatalog._pending = false; if (!hostedCatalog.models.length) loadHostedCatalog._retryAt = Date.now() + 30000; afterHostedCatalog(); });
    }
    let panel = document.getElementById('hostedModelPanel');
    if (mode !== 'hosted') { if (panel) panel.hidden = true; host.querySelectorAll('.section,.row,.field,.custom-fields').forEach(el => { if (el.id !== 'hostedModelPanel') el.style.removeProperty('display'); }); return; }
    host.querySelectorAll('.section,.row,.field,.custom-fields').forEach(el => { if (el.id !== 'hostedModelPanel') el.style.display = 'none'; });
    if (!panel) { panel = document.createElement('div'); panel.id='hostedModelPanel'; panel.className='field'; host.appendChild(panel); }
    panel.hidden = false;
    const activeKind = window.getActiveModality ? window.getActiveModality() : 'chat';
    const kind = (activeKind === 'image' || activeKind === 'video') ? activeKind : 'chat';
    const models = (hostedCatalog.models || []).filter(m => m.kind === kind);
    const selected = localStorage.getItem('yantra_hosted_model_' + kind) || '';
    panel.innerHTML = `<label>YANTRA hosted model</label>
      <select id="hostedModelSelect" ${models.length ? '' : 'disabled'}>${models.length ? models.map(m => `<option value="${m.id}" ${m.id===selected?'selected':''}>${hostedModelLabel(m)}</option>`).join('') : '<option value="">No hosted models configured by admin</option>'}</select>
      <div class="hint">${models.length ? 'Credits charged by admin pricing. No API key needed.' : 'Ask an admin to add providers and models in Admin - Hosted models.'}</div>`;
    panel.querySelector('#hostedModelSelect')?.addEventListener('change', e => { const m=(hostedCatalog.models||[]).find(x=>x.id===e.target.value); if(m) localStorage.setItem('yantra_hosted_model_'+m.kind,m.id); });
  }
  window.syncHostedModelUi = syncHostedModelUi;
  window.getSelectedHostedModel = function(kind='chat') { const mode = localStorage.getItem('yantra_setup_mode') || 'hosted'; if (mode !== 'hosted') return null; const id = localStorage.getItem('yantra_hosted_model_' + kind) || ''; const list = (hostedCatalog.models||[]).filter(m=>m.kind===kind && m.enabled!==false); return list.find(m=>m.id===id) || list[0] || null; };
  window.loadHostedCatalog = loadHostedCatalog;
  window.getSetupMode = function() { return localStorage.getItem('yantra_setup_mode') || 'hosted'; };
  window.getActiveModality = function() {
    const route = document.body.dataset.route || 'chat';
    if (route === 'image' || route === 'video') return route;
    const seg = (window.location.pathname || '').split('/').filter(Boolean);
    const code = SETUP_CODES[window.getSetupMode()];
    const idx = code ? seg.indexOf(code) : -1;
    const candidate = idx >= 0 ? seg[idx + 1] : seg[0];
    return candidate === 'image' || candidate === 'video' ? candidate : 'chat';
  };

  const SETUP_SIDEBAR_META = {
    hosted: { kicker: 'Setup 01 · YANTRA Hosted', title: 'Account & credits' },
    'third-party': { kicker: 'Setup 02 · Third Party API', title: 'AI providers' },
    local: { kicker: 'Setup 03 · Local Hosting', title: 'Local engines' },
    cloud: { kicker: 'Setup 04 · Cloud Self-Hosting', title: 'Remote server' }
  };
  const SETUP_SIDEBAR_NOTES = {
    hosted: ['Usage uses credits', 'Credits are deducted from your hosted balance at admin pricing. Estimates stay on this device.'],
    'third-party': ['Usage is estimated', 'Provider usage reports are authoritative. Set a local cap to get an extra warning before generating.'],
    local: ['Local usage is estimated', 'Local engines do not charge per token. Estimates are stored on this device.'],
    cloud: ['Usage is estimated', 'Your cloud provider bills the remote server. Usage reports are authoritative.']
  };
  let setupSidebarKey = '';
  let sidebarLocalRequest = 0;

  function bindSidebarNav(box) {
    box.querySelectorAll('[data-sidebar-nav]').forEach(btn => {
      btn.onclick = () => navigateTo(btn.dataset.sidebarNav);
    });
  }

  function hostedModelCounts() {
    const models = (hostedCatalog.models || []).filter(m => m.enabled !== false);
    const count = kind => models.filter(m => m.kind === kind).length;
    return { total: models.length, chat: count('chat'), image: count('image'), video: count('video') };
  }

  function sidebarHostedModelsMarkup() {
    const counts = hostedModelCounts();
    if (!counts.total) {
      return {
        label: 'None configured',
        body: '<p class="setup-sidebar-note">No hosted models yet. Ask an admin to add providers and models in Admin → Hosted models.</p>'
      };
    }
    return {
      label: `${counts.total} model${counts.total === 1 ? '' : 's'}`,
      body: `<div class="sidebar-pill-row">
        <span class="sidebar-pill"><strong>${counts.chat}</strong>Chat</span>
        <span class="sidebar-pill"><strong>${counts.image}</strong>Image</span>
        <span class="sidebar-pill"><strong>${counts.video}</strong>Video</span>
      </div>`
    };
  }

  function updateSidebarCredits() {
    const box = document.getElementById('setupSidebar');
    if (!box) return;
    const balanceEl = box.querySelector('[data-sidebar-balance]');
    const creditsEl = box.querySelector('[data-sidebar-credits]');
    if (balanceEl) balanceEl.textContent = `$${balance.toFixed(2)}`;
    if (creditsEl) creditsEl.textContent = `${Math.round(balance * 100).toLocaleString()} credits`;
  }

  function updateSidebarHostedCatalog() {
    const box = document.getElementById('setupSidebar');
    if (!box || box.dataset.mode !== 'hosted') return;
    const countEl = box.querySelector('#sidebarHostedCount');
    const breakdownEl = box.querySelector('#sidebarHostedBreakdown');
    const info = sidebarHostedModelsMarkup();
    if (countEl) countEl.textContent = info.label;
    if (breakdownEl) breakdownEl.innerHTML = info.body;
  }

  function renderHostedSidebar(box) {
    const user = currentUser;
    const legacy = !user && currentAuthInfo?.legacyAdmin;
    const models = sidebarHostedModelsMarkup();
    let account;
    if (user) {
      account = `
        <div class="setup-sidebar-card">
          <div class="setup-sidebar-head">
            <span class="setup-sidebar-title">Account</span>
            <button type="button" class="setup-sidebar-link" data-sidebar-nav="account">Manage</button>
          </div>
          <div class="sidebar-account">
            <span class="account-avatar small">${esc(authInitials(user))}</span>
            <span class="sidebar-account-copy"><strong>${esc(user.name)}</strong><small>${esc(user.email)} · ${esc(user.role)}</small></span>
          </div>
          <div class="sidebar-credit-box">
            <div class="sidebar-kv"><span>Credits balance</span><strong data-sidebar-balance>$0.00</strong></div>
            <div class="sidebar-kv"><span>Credits</span><strong data-sidebar-credits>0 credits</strong></div>
          </div>
          <div class="setup-sidebar-actions">
            <button type="button" class="sidebar-btn primary" data-sidebar-buy>Buy credits</button>
            <button type="button" class="sidebar-btn" data-sidebar-nav="account">Account</button>
            ${user.role === 'admin' ? '<button type="button" class="sidebar-btn" data-sidebar-nav="admin">Admin console</button>' : ''}
          </div>
        </div>`;
    } else if (legacy) {
      account = `
        <div class="setup-sidebar-card">
          <div class="setup-sidebar-head"><span class="setup-sidebar-title">Admin session</span><span class="setup-sidebar-pill">Legacy</span></div>
          <p class="setup-sidebar-note">Signed in with the legacy admin password. Sign in with an account to track credits and profile details.</p>
          <div class="setup-sidebar-actions">
            <button type="button" class="sidebar-btn primary" data-sidebar-nav="login">Sign in</button>
            <button type="button" class="sidebar-btn" data-sidebar-nav="admin">Admin console</button>
          </div>
        </div>`;
    } else {
      account = `
        <div class="setup-sidebar-card">
          <div class="setup-sidebar-head"><span class="setup-sidebar-title">Account</span><span class="setup-sidebar-pill warn">Not signed in</span></div>
          <p class="setup-sidebar-note">Sign in to use admin-managed models with your credits. New accounts get 50 free credits.</p>
          <div class="setup-sidebar-actions">
            <button type="button" class="sidebar-btn primary" data-sidebar-nav="login">Sign in</button>
            <button type="button" class="sidebar-btn" data-sidebar-nav="signup">Create account</button>
          </div>
        </div>`;
    }
    box.innerHTML = `${account}
      <div class="setup-sidebar-card">
        <div class="setup-sidebar-head"><span class="setup-sidebar-title">Hosted models</span><span class="setup-sidebar-pill" id="sidebarHostedCount">${esc(models.label)}</span></div>
        <div id="sidebarHostedBreakdown">${models.body}</div>
        <p class="setup-sidebar-note">Admin-managed models with no API key needed — usage comes out of your credit balance.</p>
      </div>`;
    bindSidebarNav(box);
    box.querySelector('[data-sidebar-buy]')?.addEventListener('click', () => openCreditsModal());
    updateSidebarCredits();
    if (!(hostedCatalog.models || []).length) loadHostedCatalog().then(updateSidebarHostedCatalog);
    if (user) syncCreditsAccount().then(updateSidebarCredits);
  }

  function renderLocalSidebar(box) {
    box.innerHTML = `
      <div class="setup-sidebar-card">
        <div class="setup-sidebar-head">
          <span class="setup-sidebar-title">This machine</span>
          <span class="setup-sidebar-head-actions">
            <span class="setup-sidebar-pill" id="sidebarLocalPill">Checking…</span>
            <button type="button" class="setup-sidebar-link" id="sidebarLocalRefresh">Refresh</button>
          </span>
        </div>
        <div class="sidebar-remote-url" title="Local server address">${esc(location.host || 'localhost')}</div>
        <div class="sidebar-engine-list" id="sidebarLocalEngines"><p class="setup-sidebar-note">Checking local engines…</p></div>
        <p class="setup-sidebar-note" id="sidebarLocalNote">Runs on this machine through the Self-Host console. No per-token billing.</p>
        <div class="setup-sidebar-actions">
          <button type="button" class="sidebar-btn primary" data-sidebar-nav="selfhost">Self-Host console</button>
          <button type="button" class="sidebar-btn" data-sidebar-nav="mcp">MCP servers</button>
        </div>
      </div>`;
    bindSidebarNav(box);
    box.querySelector('#sidebarLocalRefresh').onclick = () => loadSidebarLocalStatus(box, true);
    loadSidebarLocalStatus(box);
  }

  async function loadSidebarLocalStatus(box, manual) {
    const list = box.querySelector('#sidebarLocalEngines');
    const note = box.querySelector('#sidebarLocalNote');
    if (!list) return;
    const requestId = ++sidebarLocalRequest;
    if (manual) list.innerHTML = '<p class="setup-sidebar-note">Checking local engines…</p>';
    try {
      const status = await selfhostFetch('/api/selfhost/status');
      if (requestId !== sidebarLocalRequest || box.dataset.mode !== 'local' || !box.isConnected) return;
      const rows = [['Ollama', status.ollama], ['vLLM', status.vllm], ['ComfyUI', status.comfyui]];
      const running = rows.filter(([, engine]) => engine?.running).length;
      list.innerHTML = rows.map(([name, engine]) => `
        <div class="sidebar-engine-row">
          <span class="engine-dot ${engine?.running ? 'on' : 'off'}"></span>
          <strong>${name}</strong>
          <span class="sidebar-engine-state">${engine?.running ? `${engine.latencyMs} ms` : 'offline'}</span>
        </div>`).join('');
      if (note) note.textContent = status.asleep ? 'Server is asleep — wake it in the Self-Host console.' : 'Runs on this machine through the Self-Host console. No per-token billing.';
      const pill = box.querySelector('#sidebarLocalPill');
      if (pill) {
        pill.textContent = status.asleep ? 'Asleep' : `${running}/3 running`;
        pill.className = `setup-sidebar-pill ${status.asleep ? '' : running ? 'ok' : 'warn'}`;
      }
    } catch (error) {
      if (requestId !== sidebarLocalRequest || box.dataset.mode !== 'local' || !box.isConnected) return;
      list.innerHTML = `<p class="setup-sidebar-note">${/Authentication required/i.test(error.message) ? 'Sign in on the Self-Host console to see live engine status.' : esc(error.message)}</p>`;
      const pill = box.querySelector('#sidebarLocalPill');
      if (pill) { pill.textContent = 'Unavailable'; pill.className = 'setup-sidebar-pill warn'; }
    }
  }

  function renderCloudSidebar(box) {
    const remote = yantraRemote();
    if (!remote) {
      box.innerHTML = `
        <div class="setup-sidebar-card">
          <div class="setup-sidebar-head"><span class="setup-sidebar-title">Remote server</span><span class="setup-sidebar-pill warn">Not connected</span></div>
          <p class="setup-sidebar-note">Point this app at YANTRA on a cloud GPU. Chat, studios and the Self-Host console then use that server.</p>
          <div class="setup-sidebar-actions">
            <button type="button" class="sidebar-btn primary" data-sidebar-nav="cloud">Configure cloud server</button>
          </div>
        </div>`;
      bindSidebarNav(box);
      return;
    }
    const base = remote.baseUrl.replace(/\/+$/, '');
    box.innerHTML = `
      <div class="setup-sidebar-card">
        <div class="setup-sidebar-head"><span class="setup-sidebar-title">Remote server</span><span class="setup-sidebar-pill" id="sidebarCloudStatus">Saved</span></div>
        <div class="sidebar-remote-url" title="${esc(remote.baseUrl)}">${esc(remote.baseUrl.replace(/^https?:\/\//, ''))}</div>
        <div class="sidebar-kv"><span>Access key</span><strong>${remote.apiKey ? 'Saved' : 'Not set'}</strong></div>
        <p class="setup-sidebar-note" id="sidebarCloudNote">Cloud mode routes API calls to this server. Test the connection or open its console.</p>
        <div class="setup-sidebar-actions">
          <button type="button" class="sidebar-btn primary" id="sidebarCloudTest">Test connection</button>
          <button type="button" class="sidebar-btn" data-sidebar-nav="cloud">Configure</button>
          <button type="button" class="sidebar-btn" id="sidebarCloudConsole">Console ↗</button>
        </div>
      </div>`;
    bindSidebarNav(box);
    const statusEl = box.querySelector('#sidebarCloudStatus');
    const noteEl = box.querySelector('#sidebarCloudNote');
    const testBtn = box.querySelector('#sidebarCloudTest');
    testBtn.onclick = async () => {
      const previous = testBtn.textContent;
      testBtn.disabled = true;
      testBtn.textContent = 'Testing…';
      if (statusEl) { statusEl.textContent = 'Checking'; statusEl.className = 'setup-sidebar-pill'; }
      try {
        const { auth } = await testRemoteConnection(remote.baseUrl, remote.apiKey || '');
        const rejected = Boolean(auth && auth.requireAuth && auth.authenticated === false);
        if (statusEl) {
          statusEl.textContent = rejected ? (remote.apiKey ? 'Key rejected' : 'Key required') : 'Connected';
          statusEl.className = `setup-sidebar-pill ${rejected ? 'warn' : 'ok'}`;
        }
        if (noteEl) noteEl.textContent = rejected
          ? (remote.apiKey ? 'Server reachable, but the saved API key was not accepted.' : 'Server reachable, but it requires an API key. Add one in Configure.')
          : `Reachable${auth?.requireAuth ? ' · authenticated' : ''} · checked ${new Date().toLocaleTimeString()}`;
      } catch (error) {
        if (statusEl) { statusEl.textContent = 'Unreachable'; statusEl.className = 'setup-sidebar-pill warn'; }
        if (noteEl) noteEl.textContent = error.message;
      } finally {
        testBtn.disabled = false;
        testBtn.textContent = previous;
      }
    };
    box.querySelector('#sidebarCloudConsole').onclick = () => window.open(`${base}/selfhost`, '_blank', 'noopener');
  }

  function renderSetupSidebar(mode, force) {
    const panel = document.getElementById('settingsPanel');
    if (panel) panel.dataset.setup = mode;
    const meta = SETUP_SIDEBAR_META[mode] || SETUP_SIDEBAR_META.hosted;
    const kicker = document.getElementById('panelKicker');
    const title = document.getElementById('panelTitle');
    if (kicker) kicker.textContent = meta.kicker;
    if (title) title.textContent = meta.title;
    const note = SETUP_SIDEBAR_NOTES[mode] || SETUP_SIDEBAR_NOTES.hosted;
    const costTitle = document.getElementById('costNoteTitle');
    const costText = document.getElementById('costNoteText');
    if (costTitle) costTitle.textContent = note[0];
    if (costText) costText.textContent = note[1];
    const box = document.getElementById('setupSidebar');
    if (!box) return;
    if (mode === 'third-party') {
      box.hidden = true; box.innerHTML = ''; box.removeAttribute('data-mode'); setupSidebarKey = 'third-party';
      return;
    }
    const route = document.body.dataset.route || '';
    const routeKey = mode === 'local' ? (route === 'selfhost' ? 'console' : 'workspace') : 'main';
    const key = `${mode}|${routeKey}`;
    if (!force && setupSidebarKey === key && box.dataset.mode === mode) return;
    setupSidebarKey = key;
    box.hidden = false;
    box.dataset.mode = mode;
    if (mode === 'hosted') renderHostedSidebar(box);
    else if (mode === 'local') renderLocalSidebar(box);
    else if (mode === 'cloud') renderCloudSidebar(box);
    else { box.hidden = true; box.innerHTML = ''; }
  }
  window.refreshSetupSidebar = force => renderSetupSidebar(localStorage.getItem('yantra_setup_mode') || 'hosted', force !== false);

  function applySetupFeatureVisibility(modeArg) {
    const mode = modeArg || localStorage.getItem('yantra_setup_mode') || 'hosted';
    const allowed = new Set(SETUP_FEATURES[mode] || SETUP_FEATURES.hosted);
    const hosted = mode === 'hosted';
    document.querySelectorAll('.sidebar .nav-item').forEach(el => {
      const key = el.dataset.mode || el.dataset.page || '';
      if (!key) return;
      const hide = !allowed.has(key);
      el.hidden = hide;
      if (hide) el.classList.remove('active');
    });
    const libItems = [...document.querySelectorAll('.library-nav .nav-item')];
    const libNav = document.querySelector('.library-nav');
    const libLabel = [...document.querySelectorAll('.sidebar .nav-label')].find(el => el.textContent.trim() === 'Library');
    const anyLib = libItems.some(el => !el.hidden);
    if (libNav) libNav.hidden = !anyLib;
    if (libLabel) libLabel.hidden = !anyLib;
    document.querySelectorAll('[data-hosted-hide]').forEach(el => { el.hidden = hosted; });
    document.querySelectorAll('[data-setup-panel]').forEach(el => { el.hidden = el.dataset.setupPanel !== mode; });
    ['toolsToggle', 'webSearchToggle', 'compareToggle'].forEach(id => { const el = document.getElementById(id); if (el) el.hidden = hosted; });
    const mcpWrap = document.getElementById('mcpQuickWrap');
    if (mcpWrap) mcpWrap.hidden = !allowed.has('mcp');
    renderSetupSidebar(mode);
  }
  window.featureAllowed = featureAllowed;

  function updateBalanceVisibility() {
    const mode = localStorage.getItem('yantra_setup_mode') || 'hosted';
    const show = mode === 'hosted';
    const b = document.getElementById('balanceButton');
    if (b) b.hidden = !show;
    const help = document.querySelector('.help-button');
    if (help) help.hidden = show; // in hosted mode credits are shown instead
  }
  window.updateBalanceVisibility = updateBalanceVisibility;
  updateBalanceVisibility();
  function setSetupMode(mode, fromRoute) {
    localStorage.setItem('yantra_setup_mode', mode);
    document.body.dataset.setup = mode;
    const shell = document.querySelector('.app-shell');
    shell?.classList.toggle('route-hosted', mode === 'hosted');
    shell?.classList.toggle('route-thirdparty', mode === 'third-party');
    shell?.classList.toggle('route-local', mode === 'local');
    shell?.classList.toggle('route-cloudmode', mode === 'cloud');
    shell?.classList.toggle('setup-yh', mode === 'hosted');
    shell?.classList.toggle('setup-tpa', mode === 'third-party');
    shell?.classList.toggle('setup-lh', mode === 'local');
    shell?.classList.toggle('setup-csh', mode === 'cloud');
    const bc = document.querySelector('.breadcrumbs strong');
    if (bc) { const names = { hosted:'YANTRA Hosted', 'third-party':'Third Party API', local:'Local Hosting', cloud:'Cloud Self-Hosting' }; bc.textContent = names[mode] || 'AI Workspace'; }
    const banner = document.getElementById('setupModeBanner');
    if (banner) {
      const copy = { hosted:['YANTRA Hosted mode','Using admin-managed models. Credits apply. No API key needed.'], 'third-party':['Third Party API mode','Using your own provider keys. Billing goes to your provider.'], local:['Local Hosting mode','Using local engines on this machine/server.'], cloud:['Cloud Self-Hosting mode','Using your connected remote YANTRA server.'] }[mode] || ['YANTRA',''];
      banner.innerHTML = `<strong>${copy[0]}</strong><span>${copy[1]}</span>`; banner.hidden = false;
    }
    document.querySelectorAll('[data-setup-enter]').forEach(btn => btn.textContent = (btn.dataset.setupEnter === mode) ? 'Active — open' : btn.dataset.setupLabel);
    document.querySelectorAll('[data-setup-mode]').forEach(btn => {
      const active = btn.dataset.setupMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('.setup-card').forEach(card => card.classList.toggle('active', card.dataset.setupCard === mode));
    document.body.classList.toggle('setup-hosted', mode === 'hosted');
    syncSetupRemoteLine();
    syncHostedModelUi();
    updateBalanceVisibility();
    applySetupFeatureVisibility(mode);
  }
  function enterSetup(mode) {
    setSetupMode(mode);
    const names = { hosted:'YANTRA Hosted', 'third-party':'Third Party API', local:'Local Hosting', cloud:'Cloud Self-Hosting' };
    if (typeof toast === 'function') toast(`${names[mode] || mode} setup selected`);
    loadHostedCatalog(true).then(syncHostedModelUi);
    navigateTo('setup-landing', { mode });
  }
  async function testRemoteConnection(baseUrl, apiKey) {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) throw new Error('Enter a valid http(s) server URL.');
    const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
    const healthRes = await nativeFetch(`${base}/api/health`, { headers }).catch(() => null);
    if (!healthRes || !healthRes.ok) throw new Error('Could not reach that server. Check the URL, port, and that it is running.');
    const health = await healthRes.json().catch(() => ({}));
    let auth = null;
    try { const r = await nativeFetch(`${base}/api/selfhost/auth/status`, { headers }); if (r.ok) auth = await r.json(); } catch { /* optional */ }
    return { health, auth, base };
  }
  function renderCloudPage() {
    const view = prepareStudioView('cloud-view');
    $('#topMode').textContent = 'Cloud Self-Hosting';
    const remote = yantraRemote();
    const mode = localStorage.getItem('yantra_setup_mode') || 'third-party';
    view.innerHTML = `
      <div class="sh-pagehead"><div><span class="sh-kicker">Setup 03 · Cloud Self Hosting</span><h1>Your GPU server, anywhere</h1><p>Run YANTRA on a cloud GPU (or any remote machine), then drive it from here: chat, studios, and the Self-Host console all talk to that server instead of this one.</p></div><span class="studio-tag" id="cloudStatusPill">${mode === 'cloud' && remote ? 'connected' : 'not connected'}</span></div>
      <section class="sh-card">
        <h2>Connect a remote YANTRA server</h2>
        <p class="sh-hint">On the remote machine run <code>npm start</code> (default port 4173), expose it over HTTPS (reverse proxy or tunnel), then paste its URL here. If that server configured an admin password or a Local API Key (Self-Host console → API keys, role user/admin), paste the key too — generation endpoints require it when auth is on.</p>
        <form id="cloudForm">
          <label class="mcp-label">Remote server URL<input id="cloudUrl" type="url" placeholder="https://gpu.example.com or http://203.0.113.10:4173" value="${esc(remote?.baseUrl || '')}"></label>
          <label class="mcp-label">API key (optional)<input id="cloudKey" type="password" placeholder="yant_… from the remote Self-Host console" autocomplete="off"></label>
          <div class="sh-btnrow">
            <button type="button" class="sh-btn" id="cloudTest">Test connection</button>
            <button type="submit" class="sh-btn sh-btn-primary" id="cloudConnect">Connect &amp; use remote</button>
            <button type="button" class="sh-btn sh-btn-danger" id="cloudDisconnect" ${remote ? '' : 'disabled'}>Disconnect</button>
          </div>
        </form>
        <pre class="mcp-play-result" id="cloudTestResult" hidden></pre>
        <div class="sh-minirow"><span>Current setup</span><strong>${mode === 'cloud' && remote ? `cloud · ${esc(remote.baseUrl)}` : mode}</strong></div>
      </section>
      <section class="sh-card">
        <h2>Drive remote engines directly</h2>
        <p class="sh-hint">Prefer to keep this browser app local and point it at raw engines on your cloud GPU? These open the provider dialog pre-filled from the URL above:</p>
        <div class="sh-btnrow">
          <button type="button" class="sh-btn" data-cloud-preset="11434">Ollama on the cloud GPU</button>
          <button type="button" class="sh-btn" data-cloud-preset="8000">vLLM on the cloud GPU</button>
          <button type="button" class="sh-btn" id="cloudOpenConsole" ${remote ? '' : 'disabled'}>Open remote console ↗</button>
        </div>
        <p class="sh-hint">Costs stay on your cloud provider — set the monthly cap in the sidebar (Usage estimates) and consider the auto-sleep guardrail in the remote Self-Host console so an idle GPU does not keep billing.</p>
      </section>`;
    const resultBox = view.querySelector('#cloudTestResult');
    const showResult = text => { resultBox.hidden = false; resultBox.textContent = text; };
    view.querySelector('#cloudTest').onclick = async () => {
      showResult('Testing…');
      try {
        const { health, auth } = await testRemoteConnection(view.querySelector('#cloudUrl').value, view.querySelector('#cloudKey').value.trim());
        showResult(`Connected to ${view.querySelector('#cloudUrl').value.trim()}\nHealth: ${JSON.stringify(health, null, 2)}\nAuth: ${auth ? `configured=${auth.configured} authenticated=${auth.authenticated} requireAuth=${auth.requireAuth}` : 'status unavailable'}`);
      } catch (error) { showResult(`Error: ${error.message}`); }
    };
    view.querySelector('#cloudForm').onsubmit = async event => {
      event.preventDefault();
      const baseUrl = view.querySelector('#cloudUrl').value.trim().replace(/\/+$/, '');
      const apiKey = view.querySelector('#cloudKey').value.trim();
      try {
        showResult('Testing connection…');
        const { health } = await testRemoteConnection(baseUrl, apiKey);
        localStorage.setItem('yantra_remote_host', JSON.stringify({ baseUrl, ...(apiKey ? { apiKey } : {}) }));
        setSetupMode('cloud');
        window.refreshSetupSidebar?.(true);
        showResult(`Connected to ${baseUrl}\n${JSON.stringify(health, null, 2)}\n\nThis app now talks to that server. Open the Self-Host console to manage it remotely.`);
        toast('Cloud self-hosting connected');
        const pill = view.querySelector('#cloudStatusPill');
        if (pill) pill.textContent = 'connected';
        view.querySelector('#cloudOpenConsole').disabled = false;
        view.querySelector('#cloudDisconnect').disabled = false;
      } catch (error) { showResult(`Error: ${error.message}`); }
    };
    view.querySelector('#cloudDisconnect').onclick = () => {
      localStorage.removeItem('yantra_remote_host');
      setSetupMode('local');
      toast('Cloud server disconnected — back to this machine');
      renderCloudPage();
    };
    view.querySelector('#cloudOpenConsole').onclick = () => {
      const current = yantraRemote();
      if (current) window.open(`${current.baseUrl}/selfhost`, '_blank', 'noopener');
    };
    view.querySelectorAll('[data-cloud-preset]').forEach(btn => {
      btn.onclick = () => {
        const raw = view.querySelector('#cloudUrl').value.trim();
        let origin = '';
        try { const u = new URL(raw); origin = `${u.protocol}//${u.hostname}`; } catch { toast('Enter the remote server URL first'); return; }
        const port = btn.dataset.cloudPreset;
        const select = $('#providerSelect');
        if (!select) return;
        select.value = 'Custom OpenAI-compatible';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        const nameInput = $('#customProviderName');
        if (nameInput) nameInput.value = port === '11434' ? 'Ollama (cloud GPU)' : 'vLLM (cloud GPU)';
        const baseField = $('#customBaseUrl');
        if (baseField) baseField.value = `${origin}:${port}/v1`;
        $('#providerModal')?.classList.add('open');
      };
    });
  }

  function renderMcpGallery(view) {
    const box = view.querySelector('#mcpGallery');
    if (!box) return;
    box.innerHTML = MCP_TEMPLATE_GROUPS.map(group => {
      const items = MCP_TEMPLATES.map((t, i) => ({ t, i })).filter(({ t }) => t.category === group);
      if (!items.length) return '';
      return `<div class="mcp-gal-group"><h3>${esc(group)}</h3><div class="mcp-gal-grid">${items.map(({ t, i }) => `
        <div class="mcp-gal-card">
          <strong>${esc(t.name)}</strong>
          <p>${esc(t.desc || '')}</p>
          <code>${esc(t.action === 'provider' ? (t.baseUrl || t.preset) : [t.command, ...(t.args || [])].filter(Boolean).join(' ') || t.url || '')}</code>
          <button type="button" class="sh-btn ${t.action === 'provider' ? '' : 'sh-btn-primary'}" data-template-apply="${i}">${t.action === 'provider' ? 'Use engine' : 'Use template'}</button>
        </div>`).join('')}</div></div>`;
    }).join('');
  }
  function renderMcpPage() {
    const view = prepareStudioView('mcp-view');
    $('#topMode').textContent = 'MCP servers';
    view.innerHTML = `
      <div class="sh-pagehead"><div><span class="sh-kicker">Model Context Protocol</span><h1>MCP servers</h1><p>Connect tool servers (stdio or HTTP) and let the model call them mid-chat — with per-server approval gates.</p></div><span class="studio-tag" id="mcpSummary">loading</span></div>
      <section class="sh-card keenable-card">
        <div class="sh-card-head"><h2>Keenable Web Search</h2><span class="sh-badge" id="keenableStatus">not added</span></div>
        <p class="sh-hint">Live web search (<code>search_web_pages</code>) and clean-markdown page fetch (<code>fetch_page_content</code>) from Keenable's own index, over hosted Streamable HTTP. No account or API key needed to start — add a free key from <a href="https://app.keenable.ai" target="_blank" rel="noopener noreferrer">app.keenable.ai</a> to lift the shared rate limit (100k-request signup bonus). Leave the key blank for the keyless public tier.</p>
        <div class="sh-rowform">
          <select id="keenableEndpoint" aria-label="Keenable endpoint">
            <option value="https://api.keenable.ai/mcp">Default endpoint (key or keyless)</option>
            <option value="https://api.keenable.ai/mcp-public">Keyless public endpoint</option>
          </select>
          <input id="keenableKey" type="password" placeholder="Optional API key (keen_…)" aria-label="Keenable API key" autocomplete="off">
          <select id="keenableApproval" aria-label="Keenable approval mode"><option value="auto">Auto-allow tools</option><option value="ask">Ask before each call</option></select>
          <button type="button" class="sh-btn sh-btn-primary" id="keenableConnect">Connect Keenable</button>
        </div>
        <form class="sh-rowform" id="keenableTestForm">
          <input id="keenableQuery" type="text" placeholder="Try it: search the web, e.g. latest MCP specification news" aria-label="Test search query">
          <button type="submit" class="sh-btn">Search test</button>
        </form>
        <pre class="mcp-play-result" id="keenableTestResult" hidden></pre>
      </section>
      <section class="sh-card">
        <h2 id="mcpFormTitle">Add an MCP server</h2>
        <div id="mcpGallery"><p class="sh-hint">Loading templates…</p></div>
        <form id="mcpForm">
          <div class="mcp-fields">
            <label>Name<input id="mcpName" type="text" placeholder="e.g. Filesystem" required></label>
            <label>Transport<select id="mcpTransport"><option value="stdio">stdio (local process)</option><option value="http">HTTP (remote URL)</option></select></label>
            <label>Approval mode<select id="mcpApproval"><option value="ask">Ask before each call</option><option value="auto">Auto-allow calls</option><option value="block">Block tool calls</option></select></label>
            <label class="mcp-wide mcp-stdio-row">Command<input id="mcpCommand" type="text" placeholder="npx -y @modelcontextprotocol/server-filesystem"></label>
            <label class="mcp-wide mcp-stdio-row">Arguments (one per line)<textarea id="mcpArgs" rows="2" placeholder="-y&#10;@modelcontextprotocol/server-filesystem&#10;C:\path\to\folder"></textarea></label>
            <label class="mcp-stdio-row">Environment (KEY=value per line)<textarea id="mcpEnv" rows="2" placeholder="API_KEY=…"></textarea></label>
            <label class="mcp-stdio-row">Working directory<input id="mcpCwd" type="text" placeholder="Optional"></label>
            <label class="mcp-wide mcp-http-row" hidden>Server URL<input id="mcpUrl" type="url" placeholder="http://localhost:8000/mcp"></label>
            <label class="mcp-wide mcp-http-row" hidden>Headers (Key: Value per line)<textarea id="mcpHeaders" rows="2" placeholder="Authorization: Bearer …"></textarea></label>
            <label>Timeout (seconds)<input id="mcpTimeout" type="number" min="5" max="600" value="30"></label>
            <label>Allow only these tools (comma-separated, blank = all)<input id="mcpToolsAllow" type="text" placeholder="read_file, list_dir"></label>
            <label>Deny these tools (comma-separated)<input id="mcpToolsDeny" type="text" placeholder="delete_file"></label>
          </div>
          <label class="sh-check"><input type="checkbox" id="mcpAutoStart"> Connect automatically when YANTRA starts</label>
          <label class="sh-check"><input type="checkbox" id="mcpAutoRestart"> Restart if the process exits (up to 5 times)</label>
          <div class="sh-btnrow"><button type="submit" class="sh-btn sh-btn-primary" id="mcpSave">Save server</button><button type="button" class="sh-btn" id="mcpReset">New server</button></div>
        </form>
      </section>
      <section class="sh-card"><div class="sh-card-head"><h2>Servers</h2><button type="button" class="sh-btn" id="mcpRefresh">Refresh</button></div><div id="mcpServers"><p class="sh-hint">Loading servers…</p></div></section>
      <div class="sh-grid">
        <section class="sh-card">
          <h2>Inspector</h2>
          <label class="mcp-label">Connected server<select id="mcpInspectSelect" aria-label="Connected MCP server"></select></label>
          <h3 class="mcp-sub">Tools — click to try in the playground</h3>
          <div id="mcpToolsList"><p class="sh-hint">Loading…</p></div>
          <h3 class="mcp-sub">Resources</h3>
          <div id="mcpResourcesList"></div>
          <h3 class="mcp-sub">Prompts</h3>
          <div id="mcpPromptsList"></div>
        </section>
        <section class="sh-card">
          <h2>Tool playground</h2>
          <label class="mcp-label">Tool name<input id="mcpPlayTool" type="text" placeholder="tool_name"></label>
          <label class="mcp-label">Arguments (JSON)<textarea id="mcpPlayArgs" rows="4" placeholder="{&quot;path&quot;: &quot;C:\\\\file.txt&quot;}"></textarea></label>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" id="mcpPlayCall">Call tool</button></div>
          <pre class="mcp-play-result" id="mcpPlayResult">Call a tool to see its raw result here.</pre>
          <h2 class="mcp-sub">Chat integration</h2>
          <p class="sh-hint">Turn on the <strong>MCP</strong> button in the composer to offer connected tools to the model. Servers set to “Ask” pop up an approval dialog here in the app before anything runs; “Auto-allow” runs immediately; “Block” hides their tools from the model.</p>
          <div class="sh-btnrow"><button type="button" class="sh-btn" id="mcpChatTogglePage">Toggle MCP in chat</button></div>
          <h2 class="mcp-sub">YANTRA as an MCP server</h2>
          <p class="sh-hint">Other MCP clients (Claude Desktop, Cursor, agents) can monitor and manage this YANTRA instance. The <code>--mcp</code> stdio mode exposes health, engines, hardware, model list, load/unload.</p>
          <pre class="mcp-play-result">${esc(JSON.stringify({ mcpServers: { yantra: { command: 'node', args: ['server.js', '--mcp'], cwd: 'C:\\path\\to\\ASKDO' } } }, null, 2))}</pre>
        </section>
      </div>`;
    const field = id => view.querySelector(id);
    const syncTransport = () => {
      const http = field('#mcpTransport').value === 'http';
      view.querySelectorAll('.mcp-stdio-row').forEach(el => { el.hidden = http; });
      view.querySelectorAll('.mcp-http-row').forEach(el => { el.hidden = !http; });
    };
    const resetForm = () => {
      mcpEditingId = null;
      field('#mcpForm').reset();
      field('#mcpApproval').value = 'ask';
      field('#mcpTimeout').value = '30';
      field('#mcpFormTitle').textContent = 'Add an MCP server';
      field('#mcpSave').textContent = 'Save server';
      syncTransport();
    };
    const fillForm = server => {
      mcpEditingId = server.id;
      field('#mcpName').value = server.name || '';
      field('#mcpTransport').value = server.transport || 'stdio';
      field('#mcpApproval').value = server.approval || 'ask';
      field('#mcpCommand').value = server.command || '';
      field('#mcpArgs').value = (server.args || []).join('\n');
      field('#mcpEnv').value = Object.entries(server.env || {}).map(([k, v]) => `${k}=${v}`).join('\n');
      field('#mcpCwd').value = server.cwd || '';
      field('#mcpUrl').value = server.url || '';
      field('#mcpHeaders').value = Object.entries(server.headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
      field('#mcpTimeout').value = server.timeoutSec || 30;
      field('#mcpToolsAllow').value = (server.toolsAllow || []).join(', ');
      field('#mcpToolsDeny').value = (server.toolsDeny || []).join(', ');
      field('#mcpAutoStart').checked = Boolean(server.autoStart);
      field('#mcpAutoRestart').checked = Boolean(server.autoRestart);
      field('#mcpFormTitle').textContent = `Edit ${server.name}`;
      field('#mcpSave').textContent = 'Save changes';
      syncTransport();
    };
    field('#mcpTransport').onchange = syncTransport;
    field('#mcpReset').onclick = resetForm;
    const applyTemplate = template => {
      mcpEditingId = null;
      field('#mcpName').value = template.name.replace(/\s*\([^)]*\)\s*$/, '');
      field('#mcpTransport').value = template.transport || 'stdio';
      field('#mcpApproval').value = template.approval || 'ask';
      field('#mcpCommand').value = template.command || '';
      field('#mcpArgs').value = (template.args || []).join('\n');
      field('#mcpEnv').value = Object.entries(template.env || {}).map(([k, v]) => `${k}=${v}`).join('\n');
      field('#mcpCwd').value = template.cwd || '';
      field('#mcpUrl').value = template.url || '';
      field('#mcpHeaders').value = Object.entries(template.headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
      field('#mcpFormTitle').textContent = `Add: ${template.name}`;
      field('#mcpSave').textContent = 'Save server';
      syncTransport();
    };
    const applyEngineTemplate = template => {
      const select = $('#providerSelect');
      if (!select) return;
      select.value = template.preset;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      if (template.preset === 'Custom OpenAI-compatible') {
        const nameInput = $('#customProviderName');
        if (nameInput) nameInput.value = template.providerName || template.name;
        const baseField = $('#customBaseUrl');
        if (baseField) baseField.value = template.baseUrl || '';
      }
      $('#providerModal')?.classList.add('open');
    };
    renderMcpGallery(view);
    field('#mcpForm').onsubmit = async event => {
      event.preventDefault();
      const payload = {
        id: mcpEditingId || undefined,
        name: field('#mcpName').value.trim(),
        transport: field('#mcpTransport').value,
        command: field('#mcpCommand').value.trim(),
        args: field('#mcpArgs').value.split('\n').map(s => s.trim()).filter(Boolean),
        env: mcpParseKv(field('#mcpEnv').value, '='),
        cwd: field('#mcpCwd').value.trim(),
        url: field('#mcpUrl').value.trim(),
        headers: mcpParseKv(field('#mcpHeaders').value, ':'),
        timeoutSec: Number(field('#mcpTimeout').value) || 30,
        approval: field('#mcpApproval').value,
        autoStart: field('#mcpAutoStart').checked,
        autoRestart: field('#mcpAutoRestart').checked,
        toolsAllow: field('#mcpToolsAllow').value.split(',').map(s => s.trim()).filter(Boolean),
        toolsDeny: field('#mcpToolsDeny').value.split(',').map(s => s.trim()).filter(Boolean)
      };
      try {
        const out = await selfhostFetch('/api/mcp/servers', { method: 'POST', body: JSON.stringify(payload) });
        toast(`Saved MCP server ${out.server.name}`);
        const wasEditing = mcpEditingId;
        resetForm();
        await refreshMcpPage(view);
        if (payload.autoStart && out.server.id && !wasEditing) await selfhostFetch('/api/mcp/connect', { method: 'POST', body: JSON.stringify({ id: out.server.id }) }).catch(() => {});
        refreshMcpPage(view).catch(() => {});
      } catch (error) { toast(error.message); }
    };
    field('#mcpRefresh').onclick = () => refreshMcpPage(view).catch(() => {});
    field('#mcpInspectSelect').onchange = () => refreshMcpPage(view).catch(() => {});
    field('#mcpChatTogglePage').onclick = async () => {
      const on = localStorage.getItem('yantra_mcp_enabled') !== 'true';
      localStorage.setItem('yantra_mcp_enabled', String(on));
      syncMcpToggle();
      if (on) await refreshMcpToolCache().catch(() => {});
      toast(on ? 'MCP tools enabled in chat' : 'MCP tools disabled in chat');
    };
    field('#mcpPlayCall').onclick = async () => {
      const serverId = field('#mcpInspectSelect').value;
      const tool = field('#mcpPlayTool').value.trim();
      const resultBox = field('#mcpPlayResult');
      if (!serverId || !tool) { toast('Pick a connected server and a tool first'); return; }
      let args = {};
      try { args = JSON.parse(field('#mcpPlayArgs').value || '{}'); } catch { toast('Arguments must be valid JSON'); return; }
      const started = Date.now();
      resultBox.textContent = 'Calling…';
      try {
        const out = await selfhostFetch('/api/mcp/call', { method: 'POST', body: JSON.stringify({ serverId, tool, args }) });
        resultBox.textContent = `${out.text}\n\n(${Date.now() - started} ms)`;
      } catch (error) { resultBox.textContent = `Error: ${error.message}`; }
    };
    view.addEventListener('click', async event => {
      const templateBtn = event.target.closest('[data-template-apply]');
      if (templateBtn) {
        const template = MCP_TEMPLATES[Number(templateBtn.dataset.templateApply)];
        if (template?.action === 'provider') applyEngineTemplate(template);
        else if (template) { applyTemplate(template); field('#mcpFormTitle').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        return;
      }
      const connectBtn = event.target.closest('[data-mcp-connect]');
      const disconnectBtn = event.target.closest('[data-mcp-disconnect]');
      const editBtn = event.target.closest('[data-mcp-edit]');
      const deleteBtn = event.target.closest('[data-mcp-delete]');
      const toolBtn = event.target.closest('[data-mcp-tool]');
      const resourceBtn = event.target.closest('[data-mcp-resource]');
      const promptBtn = event.target.closest('[data-mcp-prompt]');
      const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); } catch (error) { toast(error.message); } await refreshMcpPage(view).catch(() => {}); };
      if (connectBtn) act(async () => selfhostFetch('/api/mcp/connect', { method: 'POST', body: JSON.stringify({ id: connectBtn.dataset.mcpConnect }) }), 'MCP server connected');
      else if (disconnectBtn) act(async () => selfhostFetch('/api/mcp/disconnect', { method: 'POST', body: JSON.stringify({ id: disconnectBtn.dataset.mcpDisconnect }) }), 'MCP server disconnected');
      else if (deleteBtn) { if (confirm('Delete this MCP server configuration?')) act(async () => selfhostFetch('/api/mcp/servers/remove', { method: 'POST', body: JSON.stringify({ id: deleteBtn.dataset.mcpDelete }) }), 'MCP server deleted'); }
      else if (editBtn) {
        try { const data = await selfhostFetch('/api/mcp/servers'); const server = (data.servers || []).find(s => s.id === editBtn.dataset.mcpEdit); if (server) { fillForm(server); field('#mcpFormTitle').scrollIntoView({ behavior: 'smooth', block: 'start' }); } } catch (error) { toast(error.message); }
      } else if (toolBtn) {
        field('#mcpInspectSelect').value = toolBtn.dataset.mcpServer;
        field('#mcpPlayTool').value = toolBtn.dataset.mcpTool;
        const data = await selfhostFetch('/api/mcp/servers').catch(() => null);
        const server = (data?.servers || []).find(s => s.id === toolBtn.dataset.mcpServer);
        const tool = (server?.tools || []).find(t => t.name === toolBtn.dataset.mcpTool);
        const skeleton = {};
        for (const key of Object.keys(tool?.inputSchema?.properties || {})) skeleton[key] = '';
        field('#mcpPlayArgs').value = JSON.stringify(skeleton, null, 2);
        field('#mcpPlayCall').scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (resourceBtn) {
        act(async () => {
          const out = await selfhostFetch('/api/mcp/resources/read', { method: 'POST', body: JSON.stringify({ serverId: resourceBtn.dataset.mcpServer, uri: resourceBtn.dataset.mcpResource }) });
          const text = (out.result?.contents || []).map(c => c.text || '').join('\n\n');
          const input = $('#promptInput');
          if (input && text) input.value = `${input.value}${input.value ? '\n\n' : ''}${text}`;
          toast('Resource inserted into the composer');
        });
      } else if (promptBtn) {
        act(async () => {
          const out = await selfhostFetch('/api/mcp/prompts/get', { method: 'POST', body: JSON.stringify({ serverId: promptBtn.dataset.mcpServer, name: promptBtn.dataset.mcpPrompt, arguments: {} }) });
          const text = (out.result?.messages || []).map(m => m.content?.text || '').join('\n\n');
          const input = $('#promptInput');
          if (input && text) input.value = `${input.value}${input.value ? '\n\n' : ''}${text}`;
          toast('Prompt inserted into the composer');
        });
      }
    });
    syncTransport();
    field('#keenableConnect').onclick = async () => {
      const btn = field('#keenableConnect');
      btn.disabled = true;
      try {
        const servers = (await selfhostFetch('/api/mcp/servers')).servers || [];
        const existing = servers.find(s => s.name === 'Keenable Web Search');
        const apiKey = field('#keenableKey').value.trim();
        const saved = await selfhostFetch('/api/mcp/servers', { method: 'POST', body: JSON.stringify({
          id: existing?.id, name: 'Keenable Web Search', transport: 'http',
          url: field('#keenableEndpoint').value,
          headers: apiKey ? { 'X-API-Key': apiKey } : {},
          approval: field('#keenableApproval').value, timeoutSec: 60, autoStart: true, autoRestart: false
        }) });
        const connected = await selfhostFetch('/api/mcp/connect', { method: 'POST', body: JSON.stringify({ id: saved.server.id }) });
        toast(`Keenable connected — ${(connected.server.tools || []).length} tools available (search_web_pages, fetch_page_content)`);
        await refreshMcpPage(view);
      } catch (error) { toast(/method not allowed/i.test(error.message) ? 'Server process is outdated — restart it with “npm start”, then try again.' : error.message); }
      finally { btn.disabled = false; }
    };
    field('#keenableTestForm').onsubmit = async event => {
      event.preventDefault();
      const query = field('#keenableQuery').value.trim();
      const out = field('#keenableTestResult');
      if (!query) return;
      const servers = (await selfhostFetch('/api/mcp/servers').catch(() => null))?.servers || [];
      const server = servers.find(s => s.name === 'Keenable Web Search' && s.status === 'connected');
      if (!server) { toast('Connect Keenable first'); return; }
      out.hidden = false;
      out.textContent = 'Searching…';
      try {
        const res = await selfhostFetch('/api/mcp/call', { method: 'POST', body: JSON.stringify({ serverId: server.id, tool: 'search_web_pages', args: { query } }) });
        out.textContent = res.text || JSON.stringify(res.result, null, 2);
      } catch (error) { out.textContent = `Error: ${error.message}`; }
    };
    refreshMcpPage(view).catch(() => {});
    mcpPollTimer = setInterval(() => { refreshMcpPage(view).catch(() => {}); }, 2500);
  }

  let currentUser = null;
  let currentAuthInfo = null;
  function authInitials(user) {
    const source = (user?.name || user?.email || 'User').trim();
    const parts = source.split(/\s+/);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || source[1] || '')).toUpperCase().slice(0, 2) || 'U';
  }
  function updateProfileButton() {
    window.currentUser = currentUser;
    window.currentAuthInfo = currentAuthInfo;
    const btn = $('#profileButton');
    if (!btn) return;
    const avatar = btn.querySelector('.avatar');
    const strong = btn.querySelector('.profile-copy strong');
    const small = btn.querySelector('.profile-copy small');
    if (currentUser) {
      if (avatar) avatar.textContent = authInitials(currentUser);
      if (strong) strong.textContent = currentUser.name;
      if (small) small.textContent = `${currentUser.email} · ${currentUser.role}`;
    } else if (currentAuthInfo?.legacyAdmin) {
      if (avatar) avatar.textContent = 'A';
      if (strong) strong.textContent = 'Admin';
      if (small) small.textContent = 'Legacy admin session';
    } else {
      if (avatar) avatar.textContent = '◉';
      if (strong) strong.textContent = 'Sign in';
      if (small) small.textContent = 'Access credits & keys';
    }
    if ((localStorage.getItem('yantra_setup_mode') || 'hosted') === 'hosted') renderSetupSidebar('hosted', true);
  }
  async function refreshAuthState() {
    try {
      const info = await selfhostFetch('/api/auth/me');
      currentAuthInfo = info;
      currentUser = info.user || null;
    } catch {
      currentAuthInfo = null;
      currentUser = null;
    }
    updateProfileButton();
    return currentAuthInfo;
  }
  function ensureProfileMenu() {
    let menu = $('#profileMenu');
    if (menu) return menu;
    menu = document.createElement('div');
    menu.className = 'profile-menu-pop';
    menu.id = 'profileMenu';
    menu.hidden = true;
    document.body.append(menu);
    return menu;
  }
  async function toggleProfileMenu() {
    const menu = ensureProfileMenu();
    if (!menu.hidden) { menu.hidden = true; return; }
    await refreshAuthState().catch(() => {});
    const btn = $('#profileButton');
    const rect = btn?.getBoundingClientRect();
    if (rect) { menu.style.left = `${Math.max(8, rect.left)}px`; menu.style.bottom = `${Math.max(8, window.innerHeight - rect.top + 8)}px`; }
    const item = (label, action, danger) => `<button type="button" class="profile-menu-item ${danger ? 'danger' : ''}" data-profile-action="${action}">${esc(label)}</button>`;
    const mode = localStorage.getItem('yantra_setup_mode') || 'hosted';
    const can = r => featureAllowed(r, mode);
    menu.innerHTML = currentUser ? `
      <div class="profile-menu-head"><strong>${esc(currentUser.name)}</strong><small>${esc(currentUser.email)} · ${esc(currentUser.role)}</small></div>
      ${item('My account', 'account')}
      ${mode === 'hosted' ? item('Buy AI credits', 'credits') : ''}
      ${currentUser.role === 'admin' && can('admin') ? item('Admin console', 'admin') : ''}
      ${can('mcp') ? item('MCP servers', 'mcp') : ''}
      ${item('Log out', 'logout', true)}` : `
      <div class="profile-menu-head"><strong>Not signed in</strong><small>Accounts keep your credits & keys</small></div>
      ${item('Sign in', 'login')}
      ${item('Create account', 'signup')}`;
    menu.hidden = false;
  }
  async function handleProfileMenuAction(action) {
    const menu = $('#profileMenu');
    if (menu) menu.hidden = true;
    if (action === 'account') navigateTo('account');
    else if (action === 'credits') openCreditsModal();
    else if (action === 'admin') navigateTo('admin');
    else if (action === 'mcp') navigateTo('mcp');
    else if (action === 'login') navigateTo('login');
    else if (action === 'signup') navigateTo('signup');
    else if (action === 'logout') {
      try { await selfhostFetch('/api/auth/logout', { method: 'POST', body: '{}' }); } catch { /* clear locally anyway */ }
      currentUser = null;
      currentAuthInfo = null;
      updateProfileButton();
      toast('Signed out');
      if (['#account', '#admin'].some(r => location.hash.startsWith(r))) navigateTo('home');
      else renderHomePage();
    }
  }
  function authNextPath() {
    const raw = new URLSearchParams((window.location.search.split('?')[1] || window.location.hash.split('?')[1] || '')).get('next') || '';
    if (['/admin', '/account', '/selfhost', '/mcp', '/cloud', '/home', '/chat', '/image', '/video', '/usage'].includes(raw)) return raw;
    return pathFor(window.getSetupMode && window.getSetupMode() === 'hosted' ? (window.getActiveModality ? window.getActiveModality() : 'chat') : 'setup-landing');
  }
  function goAuthNext() {
    const target = authNextPath();
    const parts = target.split('/').filter(Boolean);
    const pfx = SETUP_PREFIXES[parts[0]];
    const route = pfx ? parts[1] : parts[0];
    navigateTo(routeNames.includes(route) ? route : 'setup-landing');
  }
  async function requireAccountUser(next) {
    const info = await refreshAuthState();
    if (!info?.user) { window.history.pushState({},'',`${pathFor('login')}?next=${encodeURIComponent(next)}`); applyRoute(); return null; }
    return info;
  }
  function authCardShell(view, title, subtitle) {
    view.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-brand"><span class="brand-mark">y<span>.</span></span><span class="brand-name">yantra</span></div>
        <form class="auth-card" id="authCardForm">
          <h1>${title}</h1>
          <p class="auth-sub">${subtitle}</p>
          <div class="auth-error" id="authError" hidden></div>
          <div id="authFields"></div>
          <button type="submit" class="modal-submit" id="authSubmit">Continue</button>
          <div id="authExtra"></div>
        </form>
      </div>`;
  }
  function renderLoginPage() {
    const view = prepareStudioView('auth-view usage-view');
    $('#topMode').textContent = 'Sign in';
    authCardShell(view, 'Welcome back', 'Sign in to sync your credits, keys, and settings across devices.');
    const fields = view.querySelector('#authFields');
    fields.innerHTML = `
      <label>Email<input id="loginEmail" type="email" autocomplete="email" placeholder="you@example.com" required></label>
      <label>Password<input id="loginPassword" type="password" autocomplete="current-password" placeholder="Your password" required></label>`;
    const submit = view.querySelector('#authSubmit');
    submit.textContent = 'Sign in';
    const extra = view.querySelector('#authExtra');
    extra.innerHTML = `
      <div class="auth-links"><a href="/signup">New here? Create an account</a><button type="button" class="auth-linklike" id="forgotToggle">Forgot password?</button></div>
      <div id="forgotBox" hidden>
        <label>Reset by email<input id="forgotEmail" type="email" placeholder="you@example.com"></label>
        <button type="button" class="sh-btn" id="forgotSend">Send reset instructions</button>
        <div id="forgotResult"></div>
        <div id="resetForm" hidden>
          <label>Reset token<input id="resetToken" type="text" placeholder="Token from the reset email"></label>
          <label>New password<input id="resetPassword" type="password" autocomplete="new-password" placeholder="At least 8 characters"></label>
          <button type="button" class="sh-btn sh-btn-primary" id="resetSubmit">Set new password</button>
        </div>
      </div>`;
    (async () => {
      const info = await refreshAuthState();
      if (info?.user || info?.legacyAdmin) { goAuthNext(); return; }
      view.querySelector('#loginEmail')?.focus();
    })();
    view.querySelector('#authCardForm').onsubmit = async event => {
      event.preventDefault();
      const errorBox = view.querySelector('#authError');
      errorBox.hidden = true;
      submit.disabled = true;
      submit.textContent = 'Signing in…';
      try {
        await selfhostFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: view.querySelector('#loginEmail').value.trim(), password: view.querySelector('#loginPassword').value }) });
        await refreshAuthState();
        toast('Signed in');
        goAuthNext();
      } catch (error) {
        errorBox.hidden = false;
        errorBox.textContent = error.message;
        submit.disabled = false;
        submit.textContent = 'Sign in';
      }
    };
    extra.querySelector('#forgotToggle').onclick = () => { extra.querySelector('#forgotBox').hidden = !extra.querySelector('#forgotBox').hidden; };
    extra.querySelector('#forgotSend').onclick = async () => {
      const email = extra.querySelector('#forgotEmail').value.trim();
      const result = extra.querySelector('#forgotResult');
      try {
        const out = await selfhostFetch('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
        if (out.devResetToken) {
          result.innerHTML = `<p class="auth-note">Dev mode: use this reset token (in production this is emailed, never shown):</p><code class="auth-token">${esc(out.devResetToken)}</code>`;
          const form = extra.querySelector('#resetForm');
          form.hidden = false;
          extra.querySelector('#resetToken').value = out.devResetToken;
        } else {
          result.innerHTML = '<p class="auth-note">If that account exists, reset instructions were sent by email.</p>';
        }
      } catch (error) { result.innerHTML = `<p class="auth-note">Error: ${esc(error.message)}</p>`; }
    };
    extra.querySelector('#resetSubmit').onclick = async () => {
      try {
        await selfhostFetch('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: extra.querySelector('#resetToken').value.trim(), newPassword: extra.querySelector('#resetPassword').value }) });
        toast('Password reset — sign in with the new password');
        extra.querySelector('#forgotBox').hidden = true;
      } catch (error) { toast(error.message); }
    };
  }
  function renderSignupPage() {
    const view = prepareStudioView('auth-view usage-view');
    $('#topMode').textContent = 'Create account';
    authCardShell(view, 'Create your account', 'Free forever plan with 50 welcome credits. The first account on this server becomes the admin.');
    const fields = view.querySelector('#authFields');
    fields.innerHTML = `
      <label>Full name<input id="signupName" type="text" autocomplete="name" placeholder="Ada Lovelace" required></label>
      <label>Email<input id="signupEmail" type="email" autocomplete="email" placeholder="you@example.com" required></label>
      <label>Password<input id="signupPassword" type="password" autocomplete="new-password" placeholder="At least 8 characters" required></label>
      <div class="pw-strength"><div class="pw-bar"><span id="pwBarFill"></span></div><small id="pwLabel">Use 12+ characters with mixed case, a digit, and a symbol</small></div>
      <label>Confirm password<input id="signupConfirm" type="password" autocomplete="new-password" placeholder="Repeat password" required></label>
      <label class="auth-terms"><input type="checkbox" id="signupTerms" required> I agree to use this workspace responsibly (AI outputs can be wrong — verify important facts).</label>`;
    const submit = view.querySelector('#authSubmit');
    submit.textContent = 'Create account · get 100 credits';
    view.querySelector('#authExtra').innerHTML = '<div class="auth-links"><a href="/login">Already have an account? Sign in</a></div>';
    const pwInput = view.querySelector('#signupPassword');
    pwInput.addEventListener('input', () => {
      const v = pwInput.value;
      let score = 0;
      if (v.length >= 8) score += 1;
      if (v.length >= 12) score += 1;
      if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score += 1;
      if (/\d/.test(v) || /[^A-Za-z0-9]/.test(v)) score += 1;
      view.querySelector('#pwBarFill').style.width = `${score * 25}%`;
      view.querySelector('#pwLabel').textContent = score <= 1 ? 'Weak — add length and variety' : score === 2 ? 'Fair' : score === 3 ? 'Strong' : 'Excellent';
    });
    view.querySelector('#authCardForm').onsubmit = async event => {
      event.preventDefault();
      const errorBox = view.querySelector('#authError');
      errorBox.hidden = true;
      const password = pwInput.value;
      if (password !== view.querySelector('#signupConfirm').value) { errorBox.hidden = false; errorBox.textContent = 'Passwords do not match.'; return; }
      if (!view.querySelector('#signupTerms').checked) { errorBox.hidden = false; errorBox.textContent = 'Please accept the terms to continue.'; return; }
      submit.disabled = true;
      submit.textContent = 'Creating account…';
      try {
        const out = await selfhostFetch('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: view.querySelector('#signupName').value.trim(), email: view.querySelector('#signupEmail').value.trim(), password }) });
        await refreshAuthState();
        toast(out.user?.role === 'admin' ? 'Admin account created — welcome!' : 'Account created — 50 welcome credits added');
        goAuthNext();
      } catch (error) {
        errorBox.hidden = false;
        errorBox.textContent = error.message;
        submit.disabled = false;
        submit.textContent = 'Create account · get 50 credits';
      }
    };
  }
  function renderAccountPage() {
    const view = prepareStudioView('account-view usage-view');
    $('#topMode').textContent = 'My account';
    view.innerHTML = '<div class="sh-loading">Loading your account…</div>';
    (async () => {
      const info = await requireAccountUser('/account');
      if (!info || !view.isConnected) return;
      const user = info.user;
      const modeNow = localStorage.getItem('yantra_setup_mode') || 'hosted';
      const showCredits = modeNow === 'hosted';
      const showAdmin = featureAllowed('admin', modeNow);
      let credits = null;
      let keys = [];
      let sessions = [];
      if (showCredits) try { credits = await selfhostFetch('/api/credits/account'); } catch { /* offline */ }
      try { keys = (await selfhostFetch('/api/selfhost/keys')).keys || []; } catch { /* ignore */ }
      try { sessions = (await selfhostFetch('/api/auth/sessions')).sessions || []; } catch { /* ignore */ }
      if (!view.isConnected) return;
      view.innerHTML = `
        <div class="sh-pagehead"><div><span class="sh-kicker">Your account</span><h1>${esc(user.name)}</h1><p>${esc(user.email)} · ${esc(user.role)} account · member since ${new Date(user.createdAt).toLocaleDateString()}</p></div><span class="studio-tag">${esc(user.role)}</span></div>
        <div class="sh-grid">
          <section class="sh-card">
            <h2>Profile</h2>
            <div class="account-profile"><span class="account-avatar">${esc(authInitials(user))}</span><div><strong>${esc(user.name)}</strong><small>${esc(user.email)}</small></div></div>
            <form class="sh-rowform" id="accountNameForm"><input id="accountName" type="text" value="${esc(user.name)}" aria-label="Display name"><button type="submit" class="sh-btn">Save name</button></form>
            <div class="sh-minirow"><span>Role</span><strong>${esc(user.role)}</strong></div>
            <div class="sh-minirow"><span>Status</span><strong>${esc(user.status)}</strong></div>
            ${user.role === 'admin' && showAdmin ? '<div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" id="accountOpenAdmin">Open Admin console</button></div>' : ''}
          </section>
          <section class="sh-card">
            <h2>Security</h2>
            <form id="accountPwForm">
              <label class="mcp-label">Current password<input id="accountCurrentPw" type="password" autocomplete="current-password"></label>
              <label class="mcp-label">New password<input id="accountNewPw" type="password" autocomplete="new-password" placeholder="At least 8 characters"></label>
              <button type="submit" class="sh-btn sh-btn-primary">Change password</button>
            </form>
            <h3 class="mcp-sub">Active sessions</h3>
            <div id="accountSessions">${sessions.length ? sessions.map(s => `<div class="sh-key-row"><span class="sh-model-copy"><strong>${s.current ? 'This device' : 'Session'}</strong><small>${esc(s.ua || 'Unknown device')} · ${esc(s.ip || '')} · ${new Date(s.createdAt).toLocaleString()}</small></span>${s.current ? '<span class="sh-badge">current</span>' : `<button type="button" class="sh-btn sh-btn-danger" data-session-revoke="${esc(s.id)}">Revoke</button>`}</div>`).join('') : '<p class="sh-hint">No active sessions listed.</p>'}</div>
          </section>
        </div>
        ${showCredits ? `<section class="sh-card">
          <h2>My credit wallet</h2>
          <div class="credits-balance"><span>Current balance</span><strong>${credits ? `$${credits.balanceUsd.toFixed(2)}` : `$${balance.toFixed(2)}`}</strong><small>${credits ? `${credits.balanceCredits.toLocaleString()} credits` : 'cached balance'}</small></div>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" id="accountBuyCredits">Buy credits</button></div>
          <h3 class="mcp-sub">Recent activity</h3>
          <div class="credits-history">${credits?.transactions?.length ? credits.transactions.map(t => `<div class="credits-txn"><span class="credits-txn-copy"><strong>${esc(t.label || t.type)}</strong><small>${new Date(t.at).toLocaleString()} · balance $${((t.balanceAfter || 0) / 100).toFixed(2)}</small></span><span class="credits-txn-amount ${t.credits >= 0 ? 'plus' : 'minus'}">${t.credits >= 0 ? '+' : ''}${t.credits.toLocaleString()}</span></div>`).join('') : '<p class="sh-hint">No credit activity yet.</p>'}</div>
        </section>` : ''}
        <section class="sh-card">
          <h2>My API keys</h2>
          <p class="sh-hint">Keys let third-party apps call this server with your account’s role and credit balance.</p>
          <form class="sh-rowform" id="accountKeyForm">
            <input id="accountKeyName" type="text" maxlength="80" placeholder="Key name, e.g. my-laptop" aria-label="API key name">
            <select id="accountKeyRole" aria-label="API key role"><option value="user">user — can generate</option><option value="viewer">viewer — read only</option>${user.role === 'admin' ? '<option value="admin">admin — full control</option>' : ''}</select>
            <button type="submit" class="sh-btn sh-btn-primary">Generate key</button>
          </form>
          <div class="sh-newkey" id="accountNewKey" hidden></div>
          <div id="accountKeys">${keys.length ? keys.map(k => `<div class="sh-key-row"><span class="sh-model-copy"><strong>${esc(k.name)}</strong><small>${esc(k.prefix)} · created ${new Date(k.createdAt).toLocaleDateString()}${k.lastUsedAt ? ` · last used ${new Date(k.lastUsedAt).toLocaleString()}` : ' · never used'}</small></span><span class="sh-badge">${esc(k.role)}</span>${k.revoked ? '<span class="sh-badge revoked">revoked</span>' : `<button type="button" class="sh-btn sh-btn-danger" data-key-revoke="${esc(k.id)}">Revoke</button>`}</div>`).join('') : '<p class="sh-hint">No API keys yet.</p>'}</div>
        </section>
        <section class="sh-card sh-danger-zone">
          <h2>Danger zone</h2>
          <p class="sh-hint">Delete your account, sessions, and credit wallet. This cannot be undone.${user.role === 'admin' ? ' As the admin you may need to promote another user first.' : ''}</p>
          <form class="sh-rowform" id="accountDeleteForm"><input id="accountDeletePw" type="password" placeholder="Confirm with your password" aria-label="Password to delete account"><button type="submit" class="sh-btn sh-btn-danger">Delete my account</button></form>
        </section>`;
      view.querySelector('#accountNameForm').onsubmit = async event => {
        event.preventDefault();
        try { const out = await selfhostFetch('/api/auth/update-profile', { method: 'POST', body: JSON.stringify({ name: view.querySelector('#accountName').value.trim() }) }); currentUser = out.user; updateProfileButton(); toast('Profile saved'); renderAccountPage(); }
        catch (error) { toast(error.message); }
      };
      view.querySelector('#accountPwForm').onsubmit = async event => {
        event.preventDefault();
        try { await selfhostFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: view.querySelector('#accountCurrentPw').value, newPassword: view.querySelector('#accountNewPw').value }) }); toast('Password changed'); event.target.reset(); }
        catch (error) { toast(error.message); }
      };
      view.querySelector('#accountBuyCredits')?.addEventListener('click', () => openCreditsModal());
      view.querySelector('#accountOpenAdmin')?.addEventListener('click', () => { navigateTo('admin'); });
      view.querySelector('#accountKeyForm').onsubmit = async event => {
        event.preventDefault();
        try {
          const out = await selfhostFetch('/api/selfhost/keys', { method: 'POST', body: JSON.stringify({ name: view.querySelector('#accountKeyName').value.trim() || 'API key', role: view.querySelector('#accountKeyRole').value }) });
          const box = view.querySelector('#accountNewKey');
          box.hidden = false;
          box.innerHTML = `<span>Copy this key now — it will not be shown again:</span><code>${esc(out.key)}</code>`;
          event.target.reset();
          renderAccountPage();
        } catch (error) { toast(error.message); }
      };
      view.querySelector('#accountDeleteForm').onsubmit = async event => {
        event.preventDefault();
        if (!confirm('Delete your account permanently?')) return;
        try {
          await selfhostFetch('/api/auth/delete-account', { method: 'POST', body: JSON.stringify({ password: view.querySelector('#accountDeletePw').value }) });
          currentUser = null; currentAuthInfo = null; updateProfileButton();
          toast('Account deleted');
          navigateTo('home');
        } catch (error) { toast(error.message); }
      };
      view.addEventListener('click', async event => {
        const revokeKey = event.target.closest('[data-key-revoke]');
        const revokeSession = event.target.closest('[data-session-revoke]');
        try {
          if (revokeKey) await selfhostFetch('/api/selfhost/keys/revoke', { method: 'POST', body: JSON.stringify({ id: revokeKey.dataset.keyRevoke }) });
          else if (revokeSession) await selfhostFetch('/api/auth/sessions/revoke', { method: 'POST', body: JSON.stringify({ id: revokeSession.dataset.sessionRevoke }) });
          else return;
          toast('Revoked');
          renderAccountPage();
        } catch (error) { toast(error.message); }
      });
    })();
  }
  async function renderAdminHosted(view) {
    const section = view.querySelector('#adminHostedSection');
    if (!section) return;
    let current = { providers: [], models: [] };
    let editingProviderId = null;
    let editingModelId = null;
    const pForm = section.querySelector('#hostedProviderForm');
    const mForm = section.querySelector('#hostedModelForm');
    const hpSubmit = section.querySelector('#hpSubmit');
    const hmSubmit = section.querySelector('#hmSubmit');
    const hpCancel = section.querySelector('#hpCancel');
    const hmCancel = section.querySelector('#hmCancel');
    const resetProviderForm = () => {
      editingProviderId = null;
      pForm.reset();
      const keyInput = section.querySelector('#hpApiKey');
      keyInput.placeholder = 'API key';
      keyInput.required = true;
      if (hpSubmit) hpSubmit.textContent = 'Add provider';
      if (hpCancel) hpCancel.hidden = true;
    };
    const resetModelForm = () => {
      editingModelId = null;
      mForm.reset();
      if (hmSubmit) hmSubmit.textContent = 'Add model';
      if (hmCancel) hmCancel.hidden = true;
    };
    const draw = data => {
      current = { providers: data.providers || [], models: data.models || [] };
      const providers = current.providers, models = current.models;
      const psel = section.querySelector('#hmProvider');
      const keepProvider = editingModelId ? (models.find(m => m.id === editingModelId)?.providerId || psel.value) : psel.value;
      psel.innerHTML = providers.map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.type)})</option>`).join('') || '<option value="">Add a provider first</option>';
      if (keepProvider && providers.some(p => p.id === keepProvider)) psel.value = keepProvider;
      section.querySelector('#hostedProviders').innerHTML = providers.map(p => `
        <div class="sh-key-row">
          <span class="sh-model-copy"><strong>${esc(p.name)}</strong><small>${esc(p.type)}${p.baseUrl ? ' - ' + esc(p.baseUrl) : ''} - ${p.hasKey ? 'key ' + esc(p.apiKey) : 'no key'} - ${p.enabled ? 'enabled' : 'disabled'}</small></span>
          <input class="sh-minutes hp-key-input" type="password" placeholder="Replace API key" aria-label="New key for ${esc(p.name)}">
          <button type="button" class="sh-btn" data-hp-edit="${esc(p.id)}">Edit</button>
          <button type="button" class="sh-btn" data-hp-toggle="${esc(p.id)}" data-enabled="${p.enabled ? '1' : '0'}">${p.enabled ? 'Disable' : 'Enable'}</button>
          <button type="button" class="sh-btn sh-btn-danger" data-hp-delete="${esc(p.id)}">Delete</button>
        </div>`).join('') || '<p class="sh-hint">No hosted providers yet.</p>';
      section.querySelector('#hostedModels').innerHTML = models.map(m => {
        const pr = m.pricing || {}, kind = m.kind;
        const price = kind === 'image' ? `${pr.creditsPerImage || 0} cr/image` : kind === 'video' ? `${pr.creditsPerSecond || 0} cr/sec` : `${pr.creditsPer1kInputTokens || 0}/${pr.creditsPer1kOutputTokens || 0} cr per 1k tok`;
        return `<div class="sh-key-row">
          <span class="sh-model-copy"><strong>${esc(m.name)}</strong><small>${esc(m.modelId)} - ${esc(providers.find(p => p.id === m.providerId)?.name || 'Unknown provider')} - ${esc(kind)} - ${price} - ${m.enabled ? 'enabled' : 'disabled'}</small></span>
          <input class="sh-minutes hm-price-in" type="number" min="0" step="0.01" value="${pr.creditsPer1kInputTokens || 0}" title="Credits per 1k input tokens" aria-label="Credits per 1k input tokens for ${esc(m.name)}">
          <input class="sh-minutes hm-price-out" type="number" min="0" step="0.01" value="${pr.creditsPer1kOutputTokens || 0}" title="Credits per 1k output tokens" aria-label="Credits per 1k output tokens for ${esc(m.name)}">
          <input class="sh-minutes hm-price-img" type="number" min="0" step="0.01" value="${pr.creditsPerImage || 0}" title="Credits per image" aria-label="Credits per image for ${esc(m.name)}">
          <input class="sh-minutes hm-price-sec" type="number" min="0" step="0.01" value="${pr.creditsPerSecond || 0}" title="Credits per second" aria-label="Credits per second for ${esc(m.name)}">
          <button type="button" class="sh-btn" data-hm-edit="${esc(m.id)}">Edit</button>
          <button type="button" class="sh-btn" data-hm-save="${esc(m.id)}">Save price</button>
          <button type="button" class="sh-btn" data-hm-toggle="${esc(m.id)}" data-enabled="${m.enabled ? '1' : '0'}">${m.enabled ? 'Disable' : 'Enable'}</button>
          <button type="button" class="sh-btn sh-btn-danger" data-hm-delete="${esc(m.id)}">Delete</button>
        </div>`;
      }).join('') || '<p class="sh-hint">No hosted models yet.</p>';
    };
    const refresh = async () => { try { draw(await selfhostFetch('/api/admin/hosted')); } catch (e) { toast(e.message); } };
    await refresh();
    section.querySelector('#hostedRefresh').onclick = refresh;
    hpCancel.onclick = resetProviderForm;
    hmCancel.onclick = resetModelForm;
    pForm.onsubmit = async event => {
      event.preventDefault();
      const payload = { name: section.querySelector('#hpName').value.trim(), type: section.querySelector('#hpType').value, baseUrl: section.querySelector('#hpBaseUrl').value.trim(), apiKey: section.querySelector('#hpApiKey').value.trim() };
      try {
        if (editingProviderId) {
          await selfhostFetch('/api/admin/hosted/providers/update', { method: 'POST', body: JSON.stringify({ id: editingProviderId, ...payload, apiKey: payload.apiKey || undefined }) });
          toast('Hosted provider updated');
        } else {
          await selfhostFetch('/api/admin/hosted/providers', { method: 'POST', body: JSON.stringify(payload) });
          toast('Hosted provider added');
        }
        resetProviderForm(); await refresh(); loadHostedCatalog(true).then(syncHostedModelUi);
      } catch (e) { toast(e.message); }
    };
    mForm.onsubmit = async event => {
      event.preventDefault();
      const payload = { name: section.querySelector('#hmName').value.trim(), modelId: section.querySelector('#hmModelId').value.trim(), providerId: section.querySelector('#hmProvider').value, kind: section.querySelector('#hmKind').value, pricing: { creditsPer1kInputTokens: section.querySelector('#hmIn').value, creditsPer1kOutputTokens: section.querySelector('#hmOut').value, creditsPerImage: section.querySelector('#hmImg').value, creditsPerSecond: section.querySelector('#hmSec').value } };
      try {
        if (editingModelId) {
          await selfhostFetch('/api/admin/hosted/models/update', { method: 'POST', body: JSON.stringify({ id: editingModelId, ...payload }) });
          toast('Hosted model updated');
        } else {
          await selfhostFetch('/api/admin/hosted/models', { method: 'POST', body: JSON.stringify(payload) });
          toast('Hosted model added');
        }
        resetModelForm(); await refresh(); loadHostedCatalog(true).then(syncHostedModelUi);
      } catch (e) { toast(e.message); }
    };
    section.addEventListener('click', async event => {
      const btn = event.target.closest('button[data-hp-edit],button[data-hp-toggle],button[data-hp-delete],button[data-hm-edit],button[data-hm-save],button[data-hm-toggle],button[data-hm-delete]');
      if (!btn) return;
      try {
        const row = btn.closest('.sh-key-row');
        if (btn.dataset.hpEdit) {
          const p = current.providers.find(x => x.id === btn.dataset.hpEdit);
          if (!p) return;
          editingProviderId = p.id;
          section.querySelector('#hpName').value = p.name || '';
          section.querySelector('#hpType').value = p.type || 'openai';
          section.querySelector('#hpBaseUrl').value = p.baseUrl || '';
          const keyInput = section.querySelector('#hpApiKey');
          keyInput.value = '';
          keyInput.required = false;
          keyInput.placeholder = 'New API key (leave blank to keep current)';
          if (hpSubmit) hpSubmit.textContent = 'Save changes';
          if (hpCancel) hpCancel.hidden = false;
          section.querySelector('#hpName').focus();
          return;
        }
        if (btn.dataset.hmEdit) {
          const m = current.models.find(x => x.id === btn.dataset.hmEdit);
          if (!m) return;
          editingModelId = m.id;
          const psel = section.querySelector('#hmProvider');
          if (m.providerId && [...psel.options].some(o => o.value === m.providerId)) psel.value = m.providerId;
          section.querySelector('#hmName').value = m.name || '';
          section.querySelector('#hmModelId').value = m.modelId || '';
          section.querySelector('#hmKind').value = m.kind || 'chat';
          const pr = m.pricing || {};
          section.querySelector('#hmIn').value = pr.creditsPer1kInputTokens ?? 0;
          section.querySelector('#hmOut').value = pr.creditsPer1kOutputTokens ?? 0;
          section.querySelector('#hmImg').value = pr.creditsPerImage ?? 0;
          section.querySelector('#hmSec').value = pr.creditsPerSecond ?? 0;
          if (hmSubmit) hmSubmit.textContent = 'Save changes';
          if (hmCancel) hmCancel.hidden = false;
          section.querySelector('#hmName').focus();
          return;
        }
        if (btn.dataset.hpToggle) await selfhostFetch('/api/admin/hosted/providers/update', { method: 'POST', body: JSON.stringify({ id: btn.dataset.hpToggle, enabled: btn.dataset.enabled !== '1', apiKey: row.querySelector('.hp-key-input')?.value.trim() || undefined }) });
        else if (btn.dataset.hpDelete) {
          if (!confirm('Delete this provider and all its hosted models?')) return;
          await selfhostFetch('/api/admin/hosted/providers/delete', { method: 'POST', body: JSON.stringify({ id: btn.dataset.hpDelete }) });
          if (editingProviderId === btn.dataset.hpDelete) resetProviderForm();
          if (editingModelId && !current.models.some(m => m.id === editingModelId && m.providerId !== btn.dataset.hpDelete)) resetModelForm();
        }
        else if (btn.dataset.hmSave) await selfhostFetch('/api/admin/hosted/models/update', { method: 'POST', body: JSON.stringify({ id: btn.dataset.hmSave, pricing: { creditsPer1kInputTokens: row.querySelector('.hm-price-in').value, creditsPer1kOutputTokens: row.querySelector('.hm-price-out').value, creditsPerImage: row.querySelector('.hm-price-img').value, creditsPerSecond: row.querySelector('.hm-price-sec').value } }) });
        else if (btn.dataset.hmToggle) await selfhostFetch('/api/admin/hosted/models/update', { method: 'POST', body: JSON.stringify({ id: btn.dataset.hmToggle, enabled: btn.dataset.enabled !== '1' }) });
        else if (btn.dataset.hmDelete) {
          await selfhostFetch('/api/admin/hosted/models/delete', { method: 'POST', body: JSON.stringify({ id: btn.dataset.hmDelete }) });
          if (editingModelId === btn.dataset.hmDelete) resetModelForm();
        }
        toast('Hosted configuration updated'); await refresh(); loadHostedCatalog(true).then(syncHostedModelUi);
      } catch (e) { toast(e.message); }
    });
  }
  function renderAdminPage() {
    const view = prepareStudioView('admin-view usage-view');
    $('#topMode').textContent = 'Admin console';
    view.innerHTML = '<div class="sh-loading">Loading admin console…</div>';
    (async () => {
      const info = await refreshAuthState();
      if (!info?.user) { window.history.pushState({},'','/login?next=%2Fadmin'); applyRoute(); return; }
      if (!view.isConnected) return;
      if (info.user.role !== 'admin') {
        view.innerHTML = `<div class="sh-card"><h2>Admin access required</h2><p class="sh-hint">Signed in as ${esc(info.user.email)} (${esc(info.user.role)}). Ask an admin to promote your account.</p><div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" id="adminGoAccount">Go to my account</button></div></div>`;
        view.querySelector('#adminGoAccount').onclick = () => { navigateTo('account'); };
        return;
      }
      let data = null;
      try { data = await selfhostFetch('/api/admin/users'); } catch (error) { view.innerHTML = `<div class="sh-card"><h2>Could not load users</h2><p class="sh-hint">${esc(error.message)}</p></div>`; return; }
      if (!view.isConnected) return;
      const stats = data.stats || {};
      const statCard = (value, label) => `<div class="sh-stat"><strong>${value}</strong><span>${label}</span></div>`;
      view.innerHTML = `
        <div class="sh-pagehead"><div><span class="sh-kicker">Admin console</span><h1>Users &amp; access</h1><p>Every account, role, and credit wallet on this server.</p></div><span class="studio-tag">admin</span></div>
        <div class="sh-statgrid admin-stats">
          ${statCard(stats.totalUsers ?? 0, 'Users')}
          ${statCard(stats.admins ?? 0, 'Admins')}
          ${statCard(stats.signups7d ?? 0, 'Signups (7d)')}
          ${statCard(`$${((stats.creditsOutstanding || 0) / 100).toFixed(2)}`, 'Credits outstanding')}
        </div>
        <section class="sh-card">
          <h2>Create user</h2>
          <form class="sh-rowform" id="adminCreateForm">
            <input id="adminNewName" type="text" placeholder="Full name" required aria-label="New user name">
            <input id="adminNewEmail" type="email" placeholder="email@example.com" required aria-label="New user email">
            <input id="adminNewPassword" type="text" placeholder="Temporary password (8+)" required aria-label="Temporary password">
            <select id="adminNewRole" aria-label="Role"><option value="user">user</option><option value="admin">admin</option></select>
            <button type="submit" class="sh-btn sh-btn-primary">Create user</button>
          </form>
          <div class="sh-newkey" id="adminTempResult" hidden></div>
        </section>
        <section class="sh-card">
          <div class="sh-card-head"><h2>All users</h2><button type="button" class="sh-btn" id="adminRefresh">Refresh</button></div>
          <div id="adminUsers">${(data.users || []).map(u => `
            <div class="sh-key-row admin-user-row">
              <span class="account-avatar small">${esc(authInitials(u))}</span>
              <span class="sh-model-copy"><strong>${esc(u.name)}${u.id === info.user.id ? ' (you)' : ''}</strong><small>${esc(u.email)} · joined ${new Date(u.createdAt).toLocaleDateString()}${u.lastLoginAt ? ` · last login ${new Date(u.lastLoginAt).toLocaleString()}` : ''}</small></span>
              <span class="sh-badge">${esc(u.role)}</span>
              <span class="sh-badge ${u.status === 'active' ? '' : 'revoked'}">${esc(u.status)}</span>
              <span class="admin-credits" title="Credit balance">$${(u.creditsBalance / 100).toFixed(2)}</span>
              <input class="sh-minutes admin-credit-input" type="number" step="1" placeholder="± credits" aria-label="Credit adjustment amount">
              <button type="button" class="sh-btn" data-admin-credits="${esc(u.id)}">Apply</button>
              <select class="admin-role-select" data-admin-role="${esc(u.id)}" aria-label="Role for ${esc(u.email)}"><option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option></select>
              <button type="button" class="sh-btn" data-admin-toggle-status="${esc(u.id)}" data-admin-status="${esc(u.status)}">${u.status === 'active' ? 'Suspend' : 'Activate'}</button>
              <button type="button" class="sh-btn" data-admin-reset="${esc(u.id)}">Reset password</button>
              <button type="button" class="sh-btn sh-btn-danger" data-admin-delete="${esc(u.id)}">Delete</button>
            </div>`).join('') || '<p class="sh-hint">No users yet.</p>'}
          </div>
        </section>
        <section class="sh-card" id="adminHostedSection">
          <div class="sh-card-head"><h2>YANTRA Hosted providers &amp; models</h2><button type="button" class="sh-btn" id="hostedRefresh">Refresh</button></div>
          <p class="sh-hint">Admin-managed provider keys and credit pricing. Users in YANTRA Hosted mode never enter API keys.</p>
          <h3>Hosted providers</h3>
          <form class="sh-rowform" id="hostedProviderForm">
            <input id="hpName" type="text" placeholder="Provider name" required aria-label="Hosted provider name">
            <select id="hpType" aria-label="Provider type"><option value="openai">OpenAI-compatible</option><option value="anthropic">Anthropic</option><option value="google">Google AI</option></select>
            <input id="hpBaseUrl" type="text" placeholder="Base URL (optional)" aria-label="Base URL">
            <input id="hpApiKey" type="password" placeholder="API key" required aria-label="API key">
            <button type="submit" class="sh-btn sh-btn-primary" id="hpSubmit">Add provider</button>
            <button type="button" class="sh-btn" id="hpCancel" hidden>Cancel</button>
          </form>
          <div id="hostedProviders"></div>
          <h3>Hosted models &amp; credit pricing</h3>
          <form class="sh-rowform" id="hostedModelForm">
            <input id="hmName" type="text" placeholder="Display name" required aria-label="Model display name">
            <input id="hmModelId" type="text" placeholder="Provider model id" required aria-label="Provider model id">
            <select id="hmProvider" aria-label="Hosted provider"></select>
            <select id="hmKind" aria-label="Modality"><option value="chat">chat</option><option value="image">image</option><option value="video">video</option></select>
            <input id="hmIn" type="number" min="0" step="0.01" placeholder="cr / 1k in" aria-label="Credits per 1k input tokens">
            <input id="hmOut" type="number" min="0" step="0.01" placeholder="cr / 1k out" aria-label="Credits per 1k output tokens">
            <input id="hmImg" type="number" min="0" step="0.01" placeholder="cr / image" aria-label="Credits per image">
            <input id="hmSec" type="number" min="0" step="0.01" placeholder="cr / sec" aria-label="Credits per second">
            <button type="submit" class="sh-btn sh-btn-primary" id="hmSubmit">Add model</button>
            <button type="button" class="sh-btn" id="hmCancel" hidden>Cancel</button>
          </form>
          <div id="hostedModels"></div>
        </section>
        <section class="sh-card">
          <h2>Authentication settings</h2>
          <p class="sh-hint">When “require authentication” is on, generation endpoints need a signed-in session or a local API key. Legacy single-password admin login (Self-Host console) keeps working alongside accounts.</p>
          <label class="sh-check"><input type="checkbox" id="adminRequireAuth"> Require authentication for generation endpoints</label>
          <div class="sh-btnrow"><button type="button" class="sh-btn sh-btn-primary" id="adminSaveAuth">Save auth settings</button></div>
          <div class="sh-minirow"><span>Active sessions (all users)</span><strong>${stats.activeSessions ?? 0}</strong></div>
        </section>`;
      const reload = () => renderAdminPage();
      view.querySelector('#adminRefresh').onclick = reload;
      renderAdminHosted(view);
      view.querySelector('#adminCreateForm').onsubmit = async event => {
        event.preventDefault();
        try {
          await selfhostFetch('/api/admin/users', { method: 'POST', body: JSON.stringify({ name: view.querySelector('#adminNewName').value.trim(), email: view.querySelector('#adminNewEmail').value.trim(), password: view.querySelector('#adminNewPassword').value, role: view.querySelector('#adminNewRole').value }) });
          toast('User created');
          reload();
        } catch (error) { toast(error.message); }
      };
      try { const settings = await selfhostFetch('/api/selfhost/settings'); const toggle = view.querySelector('#adminRequireAuth'); if (toggle) toggle.checked = Boolean(settings.requireAuth); } catch { /* ignore */ }
      view.querySelector('#adminSaveAuth').onclick = async () => {
        try { await selfhostFetch('/api/selfhost/settings', { method: 'POST', body: JSON.stringify({ requireAuth: view.querySelector('#adminRequireAuth').checked }) }); toast('Auth settings saved'); }
        catch (error) { toast(error.message); }
      };
      view.addEventListener('change', async event => {
        const select = event.target.closest('[data-admin-role]');
        if (!select) return;
        try { await selfhostFetch('/api/admin/users/update', { method: 'POST', body: JSON.stringify({ id: select.dataset.adminRole, role: select.value }) }); toast('Role updated'); reload(); }
        catch (error) { toast(error.message); reload(); }
      });
      view.addEventListener('click', async event => {
        const creditsBtn = event.target.closest('[data-admin-credits]');
        const statusBtn = event.target.closest('[data-admin-toggle-status]');
        const resetBtn = event.target.closest('[data-admin-reset]');
        const deleteBtn = event.target.closest('[data-admin-delete]');
        try {
          if (creditsBtn) {
            const row = creditsBtn.closest('.admin-user-row');
            const amount = Math.round(Number(row.querySelector('.admin-credit-input').value) || 0);
            if (!amount) { toast('Enter a credit amount first'); return; }
            await selfhostFetch('/api/admin/users/credits', { method: 'POST', body: JSON.stringify({ id: creditsBtn.dataset.adminCredits, amountCredits: amount, reason: 'Admin adjustment' }) });
            toast('Credits adjusted');
          } else if (statusBtn) {
            await selfhostFetch('/api/admin/users/update', { method: 'POST', body: JSON.stringify({ id: statusBtn.dataset.adminToggleStatus, status: statusBtn.dataset.adminStatus === 'active' ? 'suspended' : 'active' }) });
            toast('User status updated');
          } else if (resetBtn) {
            const out = await selfhostFetch('/api/admin/users/reset-password', { method: 'POST', body: JSON.stringify({ id: resetBtn.dataset.adminReset }) });
            const box = view.querySelector('#adminTempResult');
            if (box) { box.hidden = false; box.innerHTML = `<span>Temporary password for ${esc(out.user.email)} (shown once):</span><code>${esc(out.temporaryPassword)}</code>`; }
            return;
          } else if (deleteBtn) {
            if (!confirm('Delete this user and their credit wallet?')) return;
            await selfhostFetch('/api/admin/users/delete', { method: 'POST', body: JSON.stringify({ id: deleteBtn.dataset.adminDelete }) });
            toast('User deleted');
          } else return;
          reload();
        } catch (error) { toast(error.message); }
      });
    })();
  }

  const profileButtonEl = $('#profileButton');
  if (profileButtonEl) profileButtonEl.onclick = () => toggleProfileMenu().catch(() => {});
  document.addEventListener('click', event => {
    const menu = $('#profileMenu');
    if (menu && !menu.hidden && !event.target.closest('#profileMenu') && !event.target.closest('#profileButton')) menu.hidden = true;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { const menu = $('#profileMenu'); if (menu) menu.hidden = true; }
  });
  document.addEventListener('click', event => {
    const item = event.target.closest('[data-profile-action]');
    if (item) handleProfileMenuAction(item.dataset.profileAction).catch(() => {});
  });
  refreshAuthState().catch(() => {});
  function afterHostedCatalog() {
    syncHostedModelUi();
    if (typeof renderModels === 'function') renderModels();
    if (['image', 'video'].includes(document.body.dataset.route) && typeof renderStudio === 'function') renderStudio();
    updateSidebarHostedCatalog();
  }
  loadHostedCatalog().then(afterHostedCatalog);

  let editingLocalProvider = null;
  function providerModalReset() {
    editingLocalProvider = null;
    const modal = document.getElementById('providerModal');
    if (!modal) return;
    const title = modal.querySelector('h2'); if (title) title.textContent = 'Connect a provider';
    const btn = modal.querySelector('#saveProvider'); if (btn) { btn.textContent = 'Test and save key'; btn.disabled = false; }
    const sel = modal.querySelector('#providerSelect');
    if (sel) { sel.disabled = false; sel.value = 'OpenAI'; if (typeof providerFields === 'function') providerFields(); syncCustomProviderFields(); }
    const key = modal.querySelector('#apiKeyInput'); if (key) { key.value = ''; key.placeholder = 'Paste your API key'; }
    const base = modal.querySelector('#customBaseUrl'); if (base) base.value = '';
    const customModel = modal.querySelector('#customModel'); if (customModel) customModel.value = '';
    const customName = modal.querySelector('#customProviderName'); if (customName) { customName.disabled = false; customName.value = ''; }
    const customFormat = modal.querySelector('#customFormat'); if (customFormat) customFormat.value = 'openai';
    providerStatus.textContent = ''; providerStatus.dataset.kind = '';
    saveAnyway.hidden = true; saveAnyway.onclick = null;
  }
  function decorateProviderCards() {
    document.querySelectorAll('#providerList .provider-card').forEach(card => {
      const name = card.dataset.provider || '';
      if (!name || card.querySelector('.provider-edit')) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'provider-edit';
      btn.dataset.edit = name;
      btn.title = `Edit ${name}`;
      btn.setAttribute('aria-label', `Edit ${name}`);
      btn.textContent = '✎';
      card.querySelector('.provider-remove')?.before(btn);
    });
  }
  function openLocalProviderEdit(name) {
    const p = getProviders().find(x => x.name === name);
    if (!p) { toast('Provider not found'); return; }
    const modal = document.getElementById('providerModal');
    if (!modal) return;
    const sel = modal.querySelector('#providerSelect');
    const fixed = [...sel.options].some(o => o.value === p.name) && p.name !== 'Custom OpenAI-compatible';
    providerModalReset();
    editingLocalProvider = p.name;
    sel.value = fixed ? p.name : 'Custom OpenAI-compatible';
    sel.disabled = true;
    sel.dispatchEvent(new Event('change'));
    const customName = modal.querySelector('#customProviderName');
    if (customName) { customName.value = fixed ? '' : p.name; customName.disabled = true; }
    const customFormat = modal.querySelector('#customFormat');
    if (customFormat) customFormat.value = p.format || 'openai';
    const customModel = modal.querySelector('#customModel');
    if (customModel) customModel.value = fixed ? '' : (p.models || []).map(m => m.id).join(', ');
    const base = modal.querySelector('#customBaseUrl'); if (base) base.value = p.baseUrl || '';
    const key = modal.querySelector('#apiKeyInput'); if (key) { key.value = ''; key.placeholder = 'New API key (leave blank to keep current)'; }
    const title = modal.querySelector('h2'); if (title) title.textContent = `Edit ${p.name}`;
    const btn = modal.querySelector('#saveProvider'); if (btn) btn.textContent = 'Save provider changes';
    providerStatus.textContent = ''; providerStatus.dataset.kind = '';
    saveAnyway.hidden = true;
    modal.classList.add('open');
    key?.focus();
  }
  async function saveLocalProviderEdit() {
    const originalName = editingLocalProvider;
    if (!originalName) return;
    const existing = getProviders().find(x => x.name === originalName);
    if (!existing) { toast('Provider not found'); providerModalReset(); return; }
    const modal = document.getElementById('providerModal');
    const selected = modal.querySelector('#providerSelect').value;
    const custom = selected === 'Custom OpenAI-compatible';
    const displayName = custom ? (modal.querySelector('#customProviderName')?.value.trim() || existing.name) : selected;
    const localPreset = providerPresets[selected]?.local === true;
    const key = modal.querySelector('#apiKeyInput').value.trim() || existing.key || '';
    const baseUrl = modal.querySelector('#customBaseUrl').value.trim() || (custom ? '' : (existing.baseUrl || ''));
    const customModel = modal.querySelector('#customModel')?.value.trim() || '';
    const customModels = customModel.split(/[,\n]/).map(value => value.trim()).filter(Boolean);
    const customFormat = modal.querySelector('#customFormat')?.value || 'openai';
    const report = (text, kind) => { providerStatus.textContent = text; providerStatus.dataset.kind = kind || ''; };
    saveAnyway.hidden = true; saveAnyway.onclick = null;
    if (!key && !localPreset) { report('Enter the provider API key.', 'error'); toast('Enter the provider API key'); return; }
    if (custom && (!displayName || !baseUrl || !customModels.length)) { report('Enter a provider name, base URL and at least one model.', 'error'); toast('Fill in provider name, base URL and models'); return; }
    const [fallbackIcon, fallbackCls] = providerBadges[selected] || [existing.icon || '◈', existing.cls || 'logo-google'];
    const icon = existing.icon || fallbackIcon;
    const cls = existing.cls || fallbackCls;
    const candidateModel = custom ? customModels[0] : (existing.models?.[0]?.id || catalog[selected]?.[0]?.[0] || '');
    const candidate = custom
      ? { provider: selected, model: candidateModel, apiKey: key, baseUrl, format: customFormat }
      : { provider: selected, model: candidateModel, apiKey: key, ...(providerPresets[selected] && baseUrl ? { baseUrl } : {}) };
    const btn = modal.querySelector('#saveProvider');
    btn.disabled = true; btn.textContent = 'Testing provider key…';
    report('Testing key and listing models…', 'pending');
    const storeEdited = models => {
      const connected = getProviders().map(x => x.name === originalName ? { name: displayName, key, baseUrl, ...(custom ? { format: customFormat } : {}), icon, cls, models } : x);
      localStorage.setItem('yantra_providers', JSON.stringify(connected));
      if (typeof window.renderProviders === 'function') window.renderProviders();
      providerModalReset();
      modal.classList.remove('open');
      toast(`${displayName} updated · ${models.length} model${models.length === 1 ? '' : 's'}`);
    };
    const existingModels = existing.models || [];
    const fallback = (catalog[selected] || []).map(entry => entry[0]);
    const buildModels = listed => {
      const ids = custom
        ? [...new Set(customModels)].slice(0, 300)
        : [...new Set(existingModels.length ? existingModels.map(m => m.id) : (listed.length ? listed : fallback))].slice(0, 300);
      return ids.map(id => ({ id, name: prettyModelName(id), icon, cls }));
    };
    try {
      const checked = await api('/api/test', candidate);
      const listed = Array.isArray(checked.models) ? checked.models.filter(id => typeof id === 'string' && id) : [];
      const models = buildModels(listed);
      if (!models.length) throw Error('No usable models were reported by this provider.');
      storeEdited(models);
    } catch (error) {
      report(`${error.message} You can fix the details and retry, or save the provider unverified.`, 'error');
      toast(`Key test failed: ${error.message}`);
      const unverified = buildModels([]);
      if (unverified.length) {
        saveAnyway.hidden = false;
        saveAnyway.onclick = () => storeEdited(unverified);
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save provider changes'; }
    }
  }
  document.addEventListener('click', event => {
    const editBtn = event.target.closest('#providerList [data-edit]');
    if (editBtn) {
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
      openLocalProviderEdit(editBtn.dataset.edit);
      return;
    }
    const saveBtn = event.target.closest('#providerModal #saveProvider');
    if (saveBtn && editingLocalProvider) {
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
      saveLocalProviderEdit();
    }
  }, true);
  document.addEventListener('click', event => {
    if (event.target.closest('#modalClose') || event.target.id === 'providerModal' || event.target.closest('#addProvider')) providerModalReset();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && editingLocalProvider) providerModalReset();
  }, true);
  if (typeof renderProviders === 'function') {
    const originalRenderProviders = window.renderProviders || renderProviders;
    window.renderProviders = function advancedRenderProviders() {
      const result = originalRenderProviders();
      decorateProviderCards();
      return result;
    };
    decorateProviderCards();
  }

  const libraryLabel = document.createElement('div');
  libraryLabel.className = 'nav-label';
  libraryLabel.textContent = 'Library';
  const libraryNav = document.createElement('nav');
  libraryNav.className = 'main-nav library-nav';
  libraryNav.setAttribute('aria-label', 'Library');
  const agentNav = document.createElement('button');
  agentNav.type = 'button';
  agentNav.className = 'nav-item';
  agentNav.dataset.page = 'agent';
  const agentIcon = document.createElement('span');
  agentIcon.className = 'nav-icon';
  agentIcon.textContent = '⟐';
  agentNav.append(agentIcon, document.createTextNode(' Agent'));
  const usageNav = document.createElement('button');
  usageNav.type = 'button';
  usageNav.className = 'nav-item';
  usageNav.dataset.page = 'usage';
  const usageIcon = document.createElement('span');
  usageIcon.className = 'nav-icon';
  usageIcon.textContent = '◔';
  usageNav.append(usageIcon, document.createTextNode(' Usage'));
  const modelsNav = document.createElement('button');
  modelsNav.type = 'button';
  modelsNav.className = 'nav-item';
  modelsNav.dataset.page = 'models';
  const modelsIcon = document.createElement('span');
  modelsIcon.className = 'nav-icon';
  modelsIcon.textContent = '▤';
  modelsNav.append(modelsIcon, document.createTextNode(' Models'));
  const promptsNav = document.createElement('button');
  promptsNav.type = 'button';
  promptsNav.className = 'nav-item';
  promptsNav.dataset.page = 'prompts';
  const promptsIcon = document.createElement('span');
  promptsIcon.className = 'nav-icon';
  promptsIcon.textContent = '❞';
  promptsNav.append(promptsIcon, document.createTextNode(' Prompts'));
  const memoryNav = document.createElement('button');
  memoryNav.type = 'button';
  memoryNav.className = 'nav-item';
  memoryNav.dataset.page = 'memory';
  const memoryIcon = document.createElement('span');
  memoryIcon.className = 'nav-icon';
  memoryIcon.textContent = '◈';
  memoryNav.append(memoryIcon, document.createTextNode(' Memory'));
  const councilNav = document.createElement('button');
  councilNav.type = 'button';
  councilNav.className = 'nav-item';
  councilNav.dataset.page = 'council';
  const councilIcon = document.createElement('span');
  councilIcon.className = 'nav-icon';
  councilIcon.textContent = '⌘';
  councilNav.append(councilIcon, document.createTextNode(' Council'));
  const batchNav = document.createElement('button');
  batchNav.type = 'button';
  batchNav.className = 'nav-item';
  batchNav.dataset.page = 'batch';
  const batchIcon = document.createElement('span');
  batchIcon.className = 'nav-icon';
  batchIcon.textContent = '▦';
  batchNav.append(batchIcon, document.createTextNode(' Batch'));
  const canvasNav = document.createElement('button');
  canvasNav.type = 'button';
  canvasNav.className = 'nav-item';
  canvasNav.dataset.page = 'canvas';
  const canvasIcon = document.createElement('span');
  canvasIcon.className = 'nav-icon';
  canvasIcon.textContent = '▤';
  canvasNav.append(canvasIcon, document.createTextNode(' Canvas'));
  const selfhostNav = document.createElement('button');
  selfhostNav.type = 'button';
  selfhostNav.className = 'nav-item';
  selfhostNav.dataset.page = 'selfhost';
  const selfhostIcon = document.createElement('span');
  selfhostIcon.className = 'nav-icon';
  selfhostIcon.textContent = '⬢';
  selfhostNav.append(selfhostIcon, document.createTextNode(' Self-host console'));
  const mcpNav = document.createElement('button');
  mcpNav.type = 'button';
  mcpNav.className = 'nav-item';
  mcpNav.dataset.page = 'mcp';
  const mcpNavIcon = document.createElement('span');
  mcpNavIcon.className = 'nav-icon';
  mcpNavIcon.textContent = '⧉';
  mcpNav.append(mcpNavIcon, document.createTextNode(' MCP servers'));
  libraryNav.append(agentNav, usageNav, modelsNav, promptsNav, memoryNav, councilNav, batchNav, canvasNav, selfhostNav, mcpNav);
  $('#historyList')?.after(libraryLabel, libraryNav);
  agentNav.onclick = () => { navigateTo('agent'); };
  usageNav.onclick = () => { navigateTo('usage'); };
  modelsNav.onclick = () => { navigateTo('models'); };
  promptsNav.onclick = () => { navigateTo('prompts'); };
  memoryNav.onclick = () => { navigateTo('memory'); };
  councilNav.onclick = () => { navigateTo('council'); };
  batchNav.onclick = () => { navigateTo('batch'); };
  canvasNav.onclick = () => { navigateTo('canvas'); };
  selfhostNav.onclick = () => { navigateTo('selfhost'); };
  mcpNav.onclick = () => { navigateTo('mcp'); };

  const projectsNav = document.createElement('button');
  projectsNav.type = 'button';
  projectsNav.className = 'nav-item';
  projectsNav.dataset.page = 'projects';
  const projectsIcon = document.createElement('span');
  projectsIcon.className = 'nav-icon';
  projectsIcon.textContent = '▣';
  projectsNav.append(projectsIcon, document.createTextNode(' Projects'));
  $('.main-nav')?.append(projectsNav);
  projectsNav.onclick = () => { navigateTo('projects'); };

  const routeNames = ['home', 'chat', 'image', 'video', 'selfhost', 'cloud', 'mcp', 'login', 'signup', 'account', 'admin', 'usage', 'models', 'prompts', 'projects', 'memory', 'council', 'batch', 'canvas', 'agent'];
  const SETUP_PREFIXES = { yh: 'hosted', tpa: 'third-party', lh: 'local', csh: 'cloud' };
  const SETUP_CODES = { hosted: 'yh', 'third-party': 'tpa', local: 'lh', cloud: 'csh' };
  function prefixForMode(mode) { return SETUP_CODES[mode] || 'yh'; }
  function modeForPrefix(pfx) { return SETUP_PREFIXES[String(pfx || '').toLowerCase()] || null; }
  let appliedRoute = null;
  function parseRoute() {
    const rawHash = window.location.hash || '';
    const hash = rawHash.toLowerCase();
    const rawPath = window.location.pathname || '/';
    const parts = rawPath.split('/').filter(Boolean);
    const first = (parts[0] || '').toLowerCase();
    if (hash.startsWith('#/chat/')) return { route: 'chat', param: decodeURIComponent(rawHash.slice(7)).replace(/\/+$/, ''), mode: null, migrate: true };
    if (hash === '#/chat' || hash === '#chat') return { route: 'chat', param: null, mode: null, migrate: true };
    const cleanHash = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
    if (routeNames.includes(cleanHash)) return { route: cleanHash, param: null, mode: null, migrate: true };
    if (modeForPrefix(first)) {
      const mode = modeForPrefix(first);
      const page = (parts[1] || '').toLowerCase();
      const param = parts[2] ? decodeURIComponent(parts[2]) : null;
      if (!page) return { route: 'setup-landing', param: null, mode };
      if (routeNames.includes(page)) return { route: page, param: page === 'chat' ? param : null, mode };
      return { route: 'setup-landing', param: null, mode };
    }
    if (parts.length === 0 && !hash && !window.location.search) return { route: 'home', param: null, mode: null, migrate: false };
    if (parts[0] && routeNames.includes(parts[0].toLowerCase())) {
      const route = parts[0].toLowerCase();
      return { route, param: route === 'chat' && parts[1] ? decodeURIComponent(parts[1]) : null, mode: null, migrate: true };
    }
    const q = new URLSearchParams(window.location.search); const id = q.get('id');
    if (id) return { route: 'chat', param: id, mode: null, migrate: true };
    return { route: 'home', param: null, mode: null, migrate: true };
  }
  const currentRoute = () => parseRoute().route;
  const routeKeyFor = (route, param) => (route === 'chat' ? `chat/${param || activeSessionId || ''}` : route) + '|' + (localStorage.getItem('yantra_setup_mode') || 'hosted');
  function updateNavActive(route) {
    const activeKey = route === 'setup-landing' ? 'home' : route;
    $$('.nav-item').forEach(item => {
      const key = item.dataset.mode || item.dataset.page;
      item.classList.toggle('active', key === activeKey && !item.hidden);
    });
  }
  function applyShellRoute(route) {
    const shell = $('.app-shell');
    const mode = localStorage.getItem('yantra_setup_mode') || 'hosted';
    shell?.classList.toggle('route-home', route === 'home' || route === 'setup-landing' || route === 'login' || route === 'signup');
    shell?.classList.toggle('route-selfhost', route === 'selfhost' || route === 'mcp' || route === 'account' || route === 'admin');
    shell?.classList.toggle('route-cloud', route === 'cloud');
    shell?.classList.toggle('route-mcp', route === 'mcp');
    shell?.classList.toggle('route-hosted', mode === 'hosted');
    shell?.classList.toggle('route-thirdparty', mode === 'third-party');
    shell?.classList.toggle('route-local', mode === 'local');
    shell?.classList.toggle('setup-yh', mode === 'hosted');
    shell?.classList.toggle('setup-tpa', mode === 'third-party');
    shell?.classList.toggle('setup-lh', mode === 'local');
    shell?.classList.toggle('setup-csh', mode === 'cloud');
    document.body.dataset.setup = mode;
    document.body.dataset.route = route;
    applySetupFeatureVisibility(mode);
    if (route !== 'selfhost') stopSelfhostPolling();
    if (route !== 'mcp') stopMcpPolling();
  }
  function pathFor(route, chatId, modeOverride) {
    const m = modeOverride || localStorage.getItem('yantra_setup_mode') || 'hosted';
    const pfx = prefixForMode(m);
    if (route === 'home') return '/';
    if (route === 'setup-landing') return `/${pfx}/`;
    const tail = route === 'chat' ? (chatId ? `/${encodeURIComponent(chatId)}` : '') : '';
    return `/${pfx}/${route}${tail}/`;
  }
  function handleChatRoute(param) {
    if (param) {
      if (sessions[param]) { if (param !== activeSessionId) loadSession(param); }
      else {
        toast('That chat link is invalid or the chat was deleted.');
        const first = Object.values(sessions).sort((a, b) => b.updated - a.updated)[0];
        window.history.replaceState(null, '', first ? pathFor('chat', first.id) : pathFor('chat'));
        if (first && first.id !== activeSessionId) loadSession(first.id);
      }
    } else if (activeSessionId && sessions[activeSessionId]) {
      window.history.replaceState(null, '', pathFor('chat', activeSessionId));
    }
    setMode('chat');
  }
  const originalSetMode = setMode;
  window.setMode = function advancedSetMode(next) {
    originalSetMode(next);
    appliedRoute = routeKeyFor(next);
    applyShellRoute(next);
    updateNavActive(next);
    const target = pathFor(next, next === 'chat' ? activeSessionId : null);
    if (window.location.pathname !== target) window.history.pushState(null, '', target);
  };
  function navigateTo(route, opts = {}) {
    const r = typeof route === 'string' ? route : 'home';
    const p = r === 'chat' ? (opts.chatId || activeSessionId || null) : null;
    const target = pathFor(r, p, opts.mode);
    if (window.location.pathname !== target) window.history.pushState({}, '', target);
    applyRoute();
  }
  window.navigateTo = navigateTo;
  window.setupPathFor = pathFor;
  function applyRoute() {
    const r = parseRoute();
    if (r.mode) setSetupMode(r.mode, true);
    const { route, param } = r;
    const modeNow = localStorage.getItem('yantra_setup_mode') || 'hosted';
    if (!featureAllowed(route, modeNow)) {
      const label = ROUTE_LABELS[route] || 'That feature';
      toast(`${label} isn't part of the ${SETUP_NAMES[modeNow] || 'current'} setup.`);
      window.history.replaceState({}, '', pathFor('setup-landing'));
      appliedRoute = null;
      updateNavActive('setup-landing');
      applyShellRoute('setup-landing');
      renderSetupLandingPage();
      return;
    }
    if (r.migrate) window.history.replaceState({}, '', pathFor(route, param));
    const key = routeKeyFor(route, param);
    updateNavActive(route);
    applyShellRoute(route);
    if (typeof syncHostedModelUi === 'function') syncHostedModelUi();
    if (key === appliedRoute && !(route === 'chat' && param && param !== activeSessionId)) return;
    appliedRoute = key;
    if (route === 'setup-landing') renderSetupLandingPage();
    else if (route === 'home') renderHomePage();
    else if (route === 'selfhost') renderSelfhostPage();
    else if (route === 'cloud') renderCloudPage();
    else if (route === 'login') renderLoginPage();
    else if (route === 'signup') renderSignupPage();
    else if (route === 'account') renderAccountPage();
    else if (route === 'admin') renderAdminPage();
    else if (route === 'mcp') renderMcpPage();
    else if (route === 'usage') renderUsagePage();
    else if (route === 'models') renderModelsPage();
    else if (route === 'prompts') renderPromptsPage();
    else if (route === 'projects') renderProjectsPage();
    else if (route === 'memory') renderMemoryPage();
    else if (route === 'council') renderCouncilPage();
    else if (route === 'batch') renderBatchPage();
    else if (route === 'canvas') renderCanvasPage();
    else if (route === 'agent') renderAgentPage();
    else if (route === 'chat') handleChatRoute(param);
    else setMode(route);
  }
  window.addEventListener('popstate', applyRoute);
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#/')) {
      const clean = href.replace(/^#\/?/, '').replace(/\/+$/, '');
      const [r, id] = clean.split('/');
      if (routeNames.includes(r)) { e.preventDefault(); navigateTo(r, { chatId: id ? decodeURIComponent(id) : null }); }
      return;
    }
    if (!href.startsWith('/')) return;
    const parts = href.split(/[?#]/)[0].split('/').filter(Boolean);
    if (!parts.length || SETUP_PREFIXES[parts[0].toLowerCase()] || parts[0] === 'api') return;
    const r = parts[0].toLowerCase();
    if (routeNames.includes(r)) { e.preventDefault(); navigateTo(r, { chatId: r === 'chat' && parts[1] ? decodeURIComponent(parts[1]) : null }); }
  });
  setTimeout(applyRoute, 0);

  const homeNav = document.createElement('button');
  homeNav.type = 'button';
  homeNav.className = 'nav-item';
  homeNav.dataset.page = 'home';
  const homeIcon = document.createElement('span');
  homeIcon.className = 'nav-icon';
  homeIcon.textContent = '⌂';
  homeNav.append(homeIcon, document.createTextNode(' Home'));
  $('.main-nav')?.prepend(homeNav);
  homeNav.onclick = () => { navigateTo('setup-landing'); };

  const setupBox = document.createElement('div');
  setupBox.className = 'setup-switcher';
  setupBox.innerHTML = '<div class="nav-label">Setup</div><div class="setup-btns">' +
    [['hosted','YANTRA Hosted'],['third-party', 'Third Party API'], ['local', 'Local Hosting'], ['cloud', 'Cloud Self-Hosting']].map(([value, label]) => `<button type="button" class="setup-btn" data-setup-mode="${value}" aria-pressed="false">${label}</button>`).join('') +
    '</div><div class="setup-remote" id="setupRemoteLine"></div>';
  $('#historyList')?.after(setupBox);
  setupBox.querySelectorAll('[data-setup-mode]').forEach(btn => {
    btn.onclick = () => enterSetup(btn.dataset.setupMode);
  });
  setSetupMode(localStorage.getItem('yantra_setup_mode') || 'hosted');

  const menuToggle = document.createElement('button');
  menuToggle.type = 'button';
  menuToggle.className = 'icon-button menu-toggle';
  menuToggle.id = 'menuToggle';
  menuToggle.textContent = '☰';
  menuToggle.title = 'Toggle sidebar';
  menuToggle.setAttribute('aria-label', 'Toggle sidebar');
  $('.topbar')?.prepend(menuToggle);
  const sidebarCollapseBtn = document.createElement('button');
  sidebarCollapseBtn.type = 'button';
  sidebarCollapseBtn.className = 'icon-button sidebar-collapse-btn';
  sidebarCollapseBtn.id = 'sidebarCollapseToggle';
  sidebarCollapseBtn.textContent = '«';
  sidebarCollapseBtn.title = 'Collapse sidebar';
  sidebarCollapseBtn.setAttribute('aria-expanded', 'true');
  sidebarCollapseBtn.setAttribute('aria-label', 'Collapse sidebar');
  $('.breadcrumbs')?.before(sidebarCollapseBtn);
  function setSidebarCollapsed(collapsed) {
    document.querySelector('.app-shell')?.classList.toggle('sidebar-collapsed', collapsed);
    localStorage.setItem('yantra_sidebar_collapsed', String(collapsed));
    sidebarCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
    sidebarCollapseBtn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    sidebarCollapseBtn.title = collapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)';
    sidebarCollapseBtn.textContent = collapsed ? '»' : '«';
    document.querySelectorAll('.sidebar .nav-item').forEach(el => { el.title = collapsed ? el.textContent.trim() : ''; });
  }
  sidebarCollapseBtn.onclick = () => setSidebarCollapsed(!document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed'));
  setSidebarCollapsed(localStorage.getItem('yantra_sidebar_collapsed') === 'true');
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b' && !event.altKey) {
      event.preventDefault();
      setSidebarCollapsed(!document.querySelector('.app-shell')?.classList.contains('sidebar-collapsed'));
    }
  });
  const historyToggleBtn = document.createElement('button');
  historyToggleBtn.type = 'button';
  historyToggleBtn.className = 'history-toggle';
  historyToggleBtn.textContent = '⌄';
  historyToggleBtn.title = 'Collapse recent sessions';
  historyToggleBtn.setAttribute('aria-label', 'Collapse recent sessions');
  $('#clearHistory')?.before(historyToggleBtn);
  function setHistoryCollapsed(collapsed) {
    document.querySelector('.sidebar')?.classList.toggle('history-collapsed', collapsed);
    localStorage.setItem('yantra_history_collapsed', String(collapsed));
    historyToggleBtn.title = collapsed ? 'Expand recent sessions' : 'Collapse recent sessions';
    historyToggleBtn.setAttribute('aria-label', historyToggleBtn.title);
    historyToggleBtn.setAttribute('aria-expanded', String(!collapsed));
  }
  historyToggleBtn.onclick = () => setHistoryCollapsed(!document.querySelector('.sidebar')?.classList.contains('history-collapsed'));
  setHistoryCollapsed(localStorage.getItem('yantra_history_collapsed') === 'true');
  const sidebarScrim = document.createElement('button');
  sidebarScrim.type = 'button';
  sidebarScrim.className = 'sidebar-scrim';
  sidebarScrim.setAttribute('aria-label', 'Close sidebar');
  sidebarScrim.onclick = () => $('.sidebar')?.classList.remove('open');
  document.body.append(sidebarScrim);
  menuToggle.onclick = () => $('.sidebar')?.classList.toggle('open');
  $('.sidebar')?.addEventListener('click', event => {
    if (event.target.closest('.nav-item')) $('.sidebar')?.classList.remove('open');
  });

  const settingsToggle = document.createElement('button');
  settingsToggle.type = 'button';
  settingsToggle.className = 'icon-button';
  settingsToggle.id = 'settingsToggle';
  settingsToggle.textContent = '☷';
  settingsToggle.title = 'Toggle settings sidebar';
  settingsToggle.setAttribute('aria-label', 'Toggle settings sidebar');
  themeButton.after(settingsToggle);
  function applySettingsCollapse(collapsed) {
    $('.app-shell')?.classList.toggle('settings-collapsed', collapsed);
  }
  applySettingsCollapse(localStorage.getItem('yantra_settings_collapsed') === '1');
  settingsToggle.onclick = () => {
    if (window.matchMedia('(max-width: 850px)').matches) {
      $('#settingsPanel').classList.toggle('open');
      return;
    }
    const collapsed = !$('.app-shell').classList.contains('settings-collapsed');
    applySettingsCollapse(collapsed);
    localStorage.setItem('yantra_settings_collapsed', collapsed ? '1' : '0');
  };

  let memories = loadJSON('yantra_memory', []);
  function saveMemories() {
    try { localStorage.setItem('yantra_memory', JSON.stringify(memories.slice(0, 200))); } catch { toast('Could not save memory'); }
  }
  function memoryContext(limit = 4000) {
    if (!memories.length || localStorage.getItem('yantra_memory_off') === '1') return '';
    const sorted = [...memories].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);
    let text = '';
    for (const memory of sorted) {
      if (text.length + memory.text.length > limit) break;
      text += `- ${memory.text}\n`;
    }
    return text ? `Memory about the user (use when relevant):\n${text}\n` : '';
  }

  let pendingExtraContext = '';
  const originalApiBody = apiBody;
  window.apiBody = function advancedApiBody(extra = {}) {
    const body = originalApiBody(extra);
    const context = [memoryContext(), pendingExtraContext].filter(Boolean).join('\n\n');
    if (context) body.system = [body.system, context].filter(Boolean).join('\n\n');
    return body;
  };

  const originalSelectModel = selectModel;
  window.selectModel = function advancedSelectModel(model) {
    originalSelectModel(model);
    if (model?.model) localStorage.setItem('yantra_model', JSON.stringify({ provider: model.provider, model: model.model }));
  };
  function restoreSelectedModel() {
    const saved = loadJSON('yantra_model', null);
    if (!saved) return;
    const provider = getProviders().find(item => item.name === saved.provider);
    const entry = provider?.models.find(item => item.id === saved.model);
    if (entry) selectedModel = { provider: provider.name, ...entry, detail: 'Connected · provider billing applies' };
  }

  function speakText(markdown) {
    if (!('speechSynthesis' in window)) return;
    const plain = String(markdown).replace(/```[\s\S]*?```/g, ' code block ').replace(/[#*_>`~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!plain) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(plain));
  }
  const voiceButton = document.createElement('button');
  voiceButton.type = 'button';
  voiceButton.className = 'tool-button';
  voiceButton.id = 'voiceButton';
  voiceButton.title = 'Dictate with your voice';
  voiceButton.innerHTML = '<span>◉</span> <span>Voice</span>';
  const speakButton = document.createElement('button');
  speakButton.type = 'button';
  speakButton.className = 'tool-button';
  speakButton.id = 'speakButton';
  speakButton.title = 'Read answers aloud';
  speakButton.innerHTML = '<span>♪</span> <span>Speak</span>';
  $('.tool-divider')?.before(voiceButton, speakButton);
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  voiceButton.onclick = () => {
    if (!SpeechRecognitionCtor) { toast('Speech recognition is not supported in this browser'); return; }
    if (recognition) { recognition.stop(); return; }
    const input = $('#promptInput');
    recognition = new SpeechRecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';
    let base = input.value;
    recognition.onstart = () => voiceButton.classList.add('listening');
    recognition.onresult = event => {
      let finalText = '', interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      if (finalText) base = `${base}${base && !base.endsWith(' ') ? ' ' : ''}${finalText}`;
      input.value = (base + interim).trimStart();
      input.dispatchEvent(new Event('input'));
    };
    const finish = () => { recognition = null; voiceButton.classList.remove('listening'); };
    recognition.onend = finish;
    recognition.onerror = finish;
    try { recognition.start(); } catch { finish(); }
  };
  let attachedFiles = [];
  const attachInput = $('#imageInput');
  let attachIntent = 'files';
  if ($('#attachButton')) $('#attachButton').onclick = () => { attachIntent = 'files'; attachInput.click(); };
  if ($('#referenceButton')) $('#referenceButton').onclick = () => { attachIntent = 'reference'; attachInput.click(); };
  if (attachInput) {
    attachInput.multiple = true;
    attachInput.accept = 'image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.markdown,.json,.csv,.tsv,.xml,.yaml,.yml,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.rb,.go,.rs,.java,.kt,.c,.h,.cpp,.hpp,.cs,.php,.sh,.ps1,.sql,.html,.css,.scss,.ini,.toml,.log';
  }
  const fileChips = document.createElement('div');
  fileChips.id = 'fileChips';
  fileChips.className = 'file-chips';
  fileChips.hidden = true;
  $('#projectContext')?.after(fileChips);
  function renderFileChips() {
    fileChips.replaceChildren();
    fileChips.hidden = !attachedFiles.length;
    attachedFiles.forEach((file, index) => {
      const chip = document.createElement('span');
      chip.className = 'file-chip';
      const label = document.createElement('span');
      label.textContent = file.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove ${file.name}`);
      remove.onclick = () => { attachedFiles.splice(index, 1); renderFileChips(); };
      chip.append(label, remove);
      fileChips.append(chip);
    });
  }
  function base64FromBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    return btoa(binary);
  }
  async function readAttachment(file) {
    if (/^image\//.test(file.type)) {
      const data = await fileData(file);
      return { kind: 'image', name: file.name, mime: data.mime, data: data.data };
    }
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      if (file.size > 8 * 1024 * 1024) throw Error('PDFs must be 8 MB or smaller.');
      return { kind: 'document', name: file.name, mime: 'application/pdf', data: base64FromBuffer(await file.arrayBuffer()) };
    }
    if (file.size > 512 * 1024) throw Error(`${file.name} is larger than 512 KB.`);
    const text = await file.text();
    if (text.includes('\u0000')) throw Error(`${file.name} looks like a binary file.`);
    return { kind: 'text', name: file.name, text: text.slice(0, 12000) };
  }
  if (attachInput) attachInput.onchange = async event => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length) return;
    if (attachIntent === 'reference') { showReference(files[0]); return; }
    for (const file of files) {
      if (attachedFiles.length >= 6) { toast('Up to 6 attachments per message'); break; }
      try {
        const attachment = await readAttachment(file);
        if (!attachedFiles.some(item => item.name === attachment.name && (item.text || item.data) === (attachment.text || attachment.data))) attachedFiles.push(attachment);
      } catch (error) { toast(error.message); }
    }
    renderFileChips();
  };

  const toolChips = document.createElement('div');
  toolChips.className = 'file-chips tool-chips';
  toolChips.hidden = true;
  fileChips.after(toolChips);
  function refreshToolBadge() {
    const active = [];
    if ($('#webSearchToggle').getAttribute('aria-pressed') === 'true') active.push('Web search');
    if ($('#toolsToggle').getAttribute('aria-pressed') === 'true') active.push('Tools');
    if ($('#jsonModeToggle').getAttribute('aria-pressed') === 'true') active.push('JSON mode');
    if ($('#compareToggle').getAttribute('aria-pressed') === 'true') active.push('Compare');
    toolChips.replaceChildren(...active.map(label => {
      const chip = document.createElement('span');
      chip.className = 'file-chip tool-chip';
      chip.textContent = label;
      return chip;
    }));
    toolChips.hidden = !active.length;
    const more = $('#moreComposerOptions');
    if (more) more.dataset.active = String(Boolean(active.length));
  }
  for (const id of ['webSearchToggle', 'toolsToggle', 'jsonModeToggle', 'compareToggle']) {
    $(`#${id}`)?.addEventListener('click', refreshToolBadge);
  }
  refreshToolBadge();

  const speakEnabled = () => localStorage.getItem('yantra_speak') === '1';
  const syncSpeakButton = () => speakButton.classList.toggle('active', speakEnabled());
  speakButton.onclick = () => {
    localStorage.setItem('yantra_speak', speakEnabled() ? '0' : '1');
    syncSpeakButton();
    if (!speakEnabled()) window.speechSynthesis?.cancel();
  };
  syncSpeakButton();

  async function compressConversation() {
    if (busy) { toast('Wait for the current response to finish'); return; }
    const session = sessions[activeSessionId];
    if (!session || session.messages.length < 6) { toast('Start a longer conversation first'); return; }
    if (!selectedModel) { $('#providerModal').classList.add('open'); toast('Connect a provider key first'); return; }
    busy = true;
    try {
      const transcript = session.messages.map(message => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.content}`).join('\n\n').slice(-24000);
      const result = await api('/api/chat', apiBody({ messages: [{ role: 'user', content: [{ type: 'text', text: `Compress this conversation into a dense briefing that keeps goals, decisions, file names, code identifiers and open questions.\n\n${transcript}` }] }], temperature: 0.2, maxTokens: 1200 }));
      if (!result.text) throw Error('The model returned no summary.');
      session.messages = [
        { role: 'assistant', content: `Summary of the earlier conversation:\n\n${result.text}`, meta: { model: selectedModel.name, summary: true, time: Date.now() } },
        ...session.messages.slice(-4),
      ];
      persistSessions();
      renderConversation();
      toast('Conversation compressed');
    } catch (error) { toast(`Compression failed: ${error.message}`); }
    finally { busy = false; }
  }

  function renderMemoryPage() {
    const view = preparePage('Memory');
    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'memory-toggle';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = localStorage.getItem('yantra_memory_off') !== '1';
    toggle.onchange = () => {
      if (toggle.checked) localStorage.removeItem('yantra_memory_off');
      else localStorage.setItem('yantra_memory_off', '1');
      toast(toggle.checked ? 'Memory enabled' : 'Memory disabled');
    };
    toggleLabel.append(toggle, document.createTextNode(' Use saved memories in chats'));
    const form = document.createElement('form');
    form.className = 'prompt-form';
    const input = document.createElement('input');
    input.id = 'memoryInput';
    input.placeholder = 'Something to remember, e.g. "I work in TypeScript and prefer concise answers"';
    input.maxLength = 2000;
    const add = document.createElement('button');
    add.type = 'submit';
    add.textContent = 'Add memory';
    form.append(input, add);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      memories.unshift({ id: crypto.randomUUID(), text: value.slice(0, 2000), createdAt: Date.now(), pinned: false });
      saveMemories();
      input.value = '';
      renderList();
      toast('Memory saved');
    });
    const list = document.createElement('div');
    list.className = 'prompt-rows';
    function renderList() {
      list.replaceChildren();
      if (!memories.length) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = 'No memories yet. Add one above or use "⌘ Remember" on any answer.';
        list.append(empty);
        return;
      }
      for (const memory of memories) {
        const row = document.createElement('div');
        row.className = 'prompt-row';
        const copy = document.createElement('div');
        copy.className = 'prompt-row-copy';
        const strong = document.createElement('strong');
        strong.textContent = memory.text.slice(0, 90);
        const small = document.createElement('small');
        small.textContent = `${memory.pinned ? 'Pinned · ' : ''}${new Date(memory.createdAt).toLocaleDateString()}`;
        copy.append(strong, small);
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.textContent = memory.pinned ? 'Unpin' : 'Pin';
        pin.onclick = () => { memory.pinned = !memory.pinned; saveMemories(); renderList(); };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.onclick = () => { memories = memories.filter(item => item !== memory); saveMemories(); renderList(); };
        row.append(copy, pin, remove);
        list.append(row);
      }
    }
    const clearAll = document.createElement('button');
    clearAll.type = 'button';
    clearAll.className = 'memory-clear';
    clearAll.textContent = 'Clear all';
    clearAll.onclick = () => {
      if (!memories.length) return;
      if (!confirm(`Delete all ${memories.length} memories?`)) return;
      memories = [];
      saveMemories();
      renderList();
      toast('Memories cleared');
    };
    const memoryHead = document.createElement('div');
    memoryHead.className = 'memory-head';
    memoryHead.append(toggleLabel, clearAll);
    view.append(pageHeading('Library', 'Memory', 'Facts the assistant should remember across chats. Stored only on this device.', 'Local'), memoryHead, form, list);
    renderList();
  }

  let councilDraft = '';
  let councilAnswers = [];
  let councilVerdict = '';
  let councilBusy = false;
  function renderCouncilPage() {
    const view = preparePage('Council');
    const models = allModels().filter(item => !isNonChatModel(item.model));
    const form = document.createElement('div');
    form.className = 'council-form';
    const modelList = document.createElement('div');
    modelList.className = 'council-models';
    const chosen = new Set(models.slice(0, 3).map(item => `${item.provider}|${item.model}`));
    for (const model of models) {
      const label = document.createElement('label');
      label.className = 'council-model';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = `${model.provider}|${model.model}`;
      checkbox.checked = chosen.has(checkbox.value);
      checkbox.onchange = () => { if (checkbox.checked) chosen.add(checkbox.value); else chosen.delete(checkbox.value); };
      const span = document.createElement('span');
      span.textContent = `${model.provider} · ${model.name}`;
      label.append(checkbox, span);
      modelList.append(label);
    }
    const prompt = document.createElement('textarea');
    prompt.className = 'council-prompt';
    prompt.rows = 4;
    prompt.placeholder = 'Ask the council…';
    prompt.value = councilDraft;
    councilDraft = '';
    const judgeSelect = document.createElement('select');
    judgeSelect.className = 'council-judge';
    for (const model of models) judgeSelect.append(new Option(`Judge: ${model.provider} · ${model.name}`, `${model.provider}|${model.model}`));
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'studio-submit council-run';
    run.textContent = 'Run council';
    const warning = document.createElement('p');
    warning.className = 'studio-hint';
    warning.textContent = 'Every selected model is called once, then the judge. Your providers bill you for each call.';
    const results = document.createElement('div');
    results.className = 'council-results';
    function renderResults() {
      results.replaceChildren();
      for (const answer of councilAnswers) {
        const card = document.createElement('article');
        card.className = 'council-card';
        const head = document.createElement('header');
        const strong = document.createElement('strong');
        strong.textContent = `${answer.provider} · ${answer.name}`;
        const meta = document.createElement('span');
        meta.textContent = answer.error ? 'Failed' : `${answer.ms} ms · $${answer.cost.toFixed(6)} est.`;
        head.append(strong, meta);
        const body = document.createElement('div');
        body.className = 'council-answer markdown';
        if (answer.error) { body.textContent = answer.error; body.classList.add('council-error'); }
        else body.append(markdownToFragment(answer.text));
        card.append(head, body);
        results.append(card);
      }
      if (councilVerdict) {
        const card = document.createElement('article');
        card.className = 'council-card council-verdict';
        const head = document.createElement('header');
        const strong = document.createElement('strong');
        strong.textContent = 'Council verdict';
        head.append(strong);
        const body = document.createElement('div');
        body.className = 'council-answer markdown';
        body.append(markdownToFragment(councilVerdict));
        card.append(head, body);
        results.append(card);
      }
    }
    run.onclick = async () => {
      if (councilBusy) { toast('Council is already running'); return; }
      const text = prompt.value.trim();
      if (!text) { toast('Enter a prompt for the council'); return; }
      const picked = models.filter(model => chosen.has(`${model.provider}|${model.model}`));
      if (picked.length < 2) { toast('Pick at least two models'); return; }
      councilBusy = true;
      run.disabled = true;
      councilAnswers = [];
      councilVerdict = '';
      results.replaceChildren();
      const loading = document.createElement('div');
      loading.className = 'command-empty';
      loading.textContent = `Asking ${picked.length} models…`;
      results.append(loading);
      try {
        const settled = await Promise.allSettled(picked.map(async entry => {
          const credential = getProviders().find(provider => provider.name === entry.provider);
          if (!credential) throw Error('Provider is no longer connected.');
          const started = performance.now();
          const response = await api('/api/chat', { provider: entry.provider, model: entry.model, apiKey: credential.key, ...(credential.baseUrl ? { baseUrl: credential.baseUrl } : {}), ...(credential.format ? { format: credential.format } : {}), messages: [{ role: 'user', content: [{ type: 'text', text }] }], temperature: 0.7, maxTokens: 1200 });
          return { provider: entry.provider, name: entry.name, text: response.text || '', ms: Math.round(performance.now() - started), cost: estimateDollars(response.usage?.input || 0, response.usage?.output || 0, entry.model) };
        }));
        councilAnswers = settled.map((outcome, index) => outcome.status === 'fulfilled' ? outcome.value : { provider: picked[index].provider, name: picked[index].name, error: outcome.reason?.message || 'Request failed', ms: 0, cost: 0 });
        const usable = councilAnswers.filter(answer => !answer.error);
        if (!usable.length) throw Error('Every model failed. Check your provider keys.');
        renderResults();
        const [judgeProvider, judgeModel] = judgeSelect.value.split('|');
        const judgeCredential = getProviders().find(provider => provider.name === judgeProvider);
        if (judgeCredential) {
          const waiting = document.createElement('div');
          waiting.className = 'command-empty';
          waiting.textContent = 'Judge is writing a verdict…';
          results.append(waiting);
          const judgePrompt = `You are the judge of a model council. The user asked:\n\n${text}\n\nAnswers:\n\n${usable.map(answer => `### ${answer.provider} · ${answer.name}\n${answer.text}`).join('\n\n')}\n\nWrite three short sections: Consensus, Disagreements, Most reliable answer (and why).`;
          const verdict = await api('/api/chat', { provider: judgeProvider, model: judgeModel, apiKey: judgeCredential.key, ...(judgeCredential.baseUrl ? { baseUrl: judgeCredential.baseUrl } : {}), ...(judgeCredential.format ? { format: judgeCredential.format } : {}), messages: [{ role: 'user', content: [{ type: 'text', text: judgePrompt }] }], temperature: 0.3, maxTokens: 1000 });
          councilVerdict = verdict.text || '';
        }
        renderResults();
      } catch (error) {
        results.replaceChildren();
        const fail = document.createElement('div');
        fail.className = 'request-error';
        fail.textContent = error.message;
        results.append(fail);
      } finally { councilBusy = false; run.disabled = false; }
    };
    renderResults();
    form.append(modelList, prompt, judgeSelect, run, warning);
    view.append(pageHeading('Workspace', 'Council', 'Ask several models at once and let a judge compare their answers.', 'Multi-model'), form, results);
  }

  const batchState = { running: false, stop: false, items: [], files: 0 };
  function renderBatchPage() {
    const view = preparePage('Batch');
    const form = document.createElement('div');
    form.className = 'batch-form';
    const projectSelect = document.createElement('select');
    projectSelect.className = 'council-judge';
    const modelSelect = document.createElement('select');
    modelSelect.className = 'council-judge';
    const filter = document.createElement('input');
    filter.placeholder = 'Extensions, e.g. .js,.ts (empty = all text files)';
    const template = document.createElement('textarea');
    template.className = 'council-prompt';
    template.rows = 4;
    template.value = 'Review this file and list concrete improvements.\n\nFile: {{file}}\n\n{{content}}';
    const actions = document.createElement('div');
    actions.className = 'studio-actions';
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'studio-submit';
    start.textContent = 'Start batch';
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'studio-stop';
    stop.textContent = 'Stop';
    stop.hidden = true;
    const exportJson = document.createElement('button');
    exportJson.type = 'button';
    exportJson.className = 'project-browse';
    exportJson.textContent = 'Export JSON';
    const exportMd = document.createElement('button');
    exportMd.type = 'button';
    exportMd.className = 'project-browse';
    exportMd.textContent = 'Export Markdown';
    actions.append(start, stop, exportJson, exportMd);
    const progress = document.createElement('div');
    progress.className = 'batch-progress';
    const results = document.createElement('div');
    results.id = 'batchResults';
    results.className = 'batch-results';
    form.append(projectSelect, modelSelect, filter, template, actions, progress);
    view.append(pageHeading('Workspace', 'Batch', 'Run one prompt across many project files and collect the results.', 'Bulk'), form, results);

    (async () => {
      try {
        const projects = (await (await fetch('/api/projects')).json()).projects || [];
        for (const root of projects) projectSelect.append(new Option(root.split(/[\\/]/).filter(Boolean).pop() || root, root));
        if (!projects.length) projectSelect.append(new Option('No projects registered', ''));
      } catch { projectSelect.append(new Option('Could not load projects', '')); }
    })();
    for (const entry of allModels().filter(item => !isNonChatModel(item.model))) modelSelect.append(new Option(`${entry.provider} · ${entry.name}`, entry.model));

    function renderResults() {
      results.replaceChildren();
      if (!batchState.items.length) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = 'Results will appear here as each file finishes.';
        results.append(empty);
        return;
      }
      for (const item of batchState.items) {
        const card = document.createElement('div');
        card.className = 'batch-item';
        const head = document.createElement('div');
        head.className = 'batch-item-head';
        const name = document.createElement('strong');
        name.textContent = item.file;
        const status = document.createElement('span');
        status.className = `batch-status batch-${item.status}`;
        status.textContent = item.status;
        head.append(name, status);
        card.append(head);
        if (item.output) {
          const body = document.createElement('div');
          body.className = 'batch-output markdown';
          body.append(markdownToFragment(item.output));
          card.append(body);
        }
        if (item.error) {
          const error = document.createElement('div');
          error.className = 'request-error';
          error.textContent = item.error;
          card.append(error);
        }
        results.append(card);
      }
    }
    async function collectFiles(root, extensions, limit = 100) {
      const files = [];
      const queue = ['.'];
      while (queue.length && files.length < limit) {
        const dir = queue.shift();
        const data = await fetch(`/api/projects/tree?root=${encodeURIComponent(root)}&dir=${encodeURIComponent(dir)}`).then(response => response.json());
        if (!data.entries) continue;
        for (const entry of data.entries) {
          const relative = dir === '.' ? entry.name : `${dir}/${entry.name}`;
          if (entry.type === 'dir') queue.push(relative);
          else if (!extensions.length || extensions.some(extension => entry.name.toLowerCase().endsWith(extension))) files.push(relative);
        }
      }
      return files.slice(0, limit);
    }
    start.onclick = async () => {
      if (batchState.running) return;
      const root = projectSelect.value;
      if (!root) { toast('Register a project first'); return; }
      const entry = allModels().find(item => item.model === modelSelect.value);
      const credential = entry && getProviders().find(provider => provider.name === entry.provider);
      if (!entry || !credential) { toast('Connect a provider first'); return; }
      const promptTemplate = template.value;
      if (!promptTemplate.trim()) { toast('Write a prompt template'); return; }
      const extensions = filter.value.split(/[,\s]+/).map(value => value.trim().toLowerCase()).filter(Boolean);
      batchState.running = true;
      batchState.stop = false;
      batchState.items = [];
      start.disabled = true;
      stop.hidden = false;
      progress.textContent = 'Collecting files…';
      try {
        const files = await collectFiles(root, extensions);
        if (!files.length) { toast('No matching files found'); return; }
        batchState.files = files.length;
        for (let index = 0; index < files.length; index += 1) {
          if (batchState.stop) break;
          const file = files[index];
          const item = { file, status: 'running', output: '', error: '' };
          batchState.items.push(item);
          renderResults();
          progress.textContent = `${index + 1} / ${files.length} · ${file}`;
          try {
            const data = await fetch(`/api/projects/file?root=${encodeURIComponent(root)}&path=${encodeURIComponent(file)}`).then(response => response.json());
            if (data.error) throw Error(data.error);
            const prompt = promptTemplate.replaceAll('{{file}}', file).replaceAll('{{content}}', data.content);
            const response = await api('/api/chat', { provider: entry.provider, model: entry.model, apiKey: credential.key, ...(credential.baseUrl ? { baseUrl: credential.baseUrl } : {}), ...(credential.format ? { format: credential.format } : {}), messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }], temperature: 0.4, maxTokens: 1200 });
            item.output = response.text || '';
            item.status = 'done';
            item.usage = response.usage;
          } catch (error) {
            item.status = 'error';
            item.error = error.message;
          }
          renderResults();
        }
        progress.textContent = batchState.stop ? 'Stopped.' : `Finished ${batchState.items.length} file${batchState.items.length === 1 ? '' : 's'}.`;
      } finally {
        batchState.running = false;
        batchState.stop = false;
        start.disabled = false;
        stop.hidden = true;
      }
    };
    stop.onclick = () => { batchState.stop = true; progress.textContent = 'Stopping after the current file…'; };
    exportJson.onclick = () => {
      if (!batchState.items.length) { toast('Run a batch first'); return; }
      const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), items: batchState.items }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'yantra-batch-results.json';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    exportMd.onclick = () => {
      if (!batchState.items.length) { toast('Run a batch first'); return; }
      const markdown = batchState.items.map(item => `## ${item.file}\n\n${item.output || `_${item.error || item.status}_`}`).join('\n\n');
      const blob = new Blob([markdown], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'yantra-batch-results.md';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    renderResults();
  }

  function renderCanvasPage() {
    const view = preparePage('Canvas');
    let artifacts = loadJSON('yantra_artifacts', []);
    let currentId = null;
    const title = document.createElement('input');
    title.className = 'canvas-title';
    title.placeholder = 'Artifact title';
    const editor = document.createElement('textarea');
    editor.className = 'canvas-editor';
    editor.placeholder = 'Write or paste markdown / code…';
    const preview = document.createElement('div');
    preview.className = 'canvas-preview markdown';
    const toolbar = document.createElement('div');
    toolbar.className = 'studio-actions canvas-actions';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'studio-submit';
    save.textContent = 'Save version';
    const send = document.createElement('button');
    send.type = 'button';
    send.className = 'project-browse';
    send.textContent = 'Send to chat';
    toolbar.append(save, send);
    const layout = document.createElement('div');
    layout.className = 'canvas-layout';
    const editorPane = document.createElement('div');
    editorPane.className = 'canvas-pane';
    const previewPane = document.createElement('div');
    previewPane.className = 'canvas-pane';
    editorPane.append(editor);
    previewPane.append(preview);
    const versions = document.createElement('div');
    versions.className = 'canvas-versions';
    layout.append(editorPane, previewPane);
    view.append(pageHeading('Library', 'Canvas', 'Draft an artifact with live preview, save versions, and send it to chat.', 'Artifacts'), title, toolbar, layout, versions);
    const updatePreview = () => preview.replaceChildren(markdownToFragment(editor.value));
    function renderVersions() {
      versions.replaceChildren();
      if (!artifacts.length) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = 'No saved versions yet.';
        versions.append(empty);
        return;
      }
      for (const artifact of artifacts) {
        const row = document.createElement('div');
        row.className = 'prompt-row';
        const copy = document.createElement('div');
        copy.className = 'prompt-row-copy';
        const strong = document.createElement('strong');
        strong.textContent = artifact.title;
        const small = document.createElement('small');
        small.textContent = `${new Date(artifact.updated).toLocaleString()} · ${artifact.content.length} chars`;
        copy.append(strong, small);
        const open = document.createElement('button');
        open.type = 'button';
        open.textContent = 'Open';
        open.onclick = () => { currentId = artifact.id; title.value = artifact.title; editor.value = artifact.content; updatePreview(); };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.onclick = () => { artifacts = artifacts.filter(item => item !== artifact); localStorage.setItem('yantra_artifacts', JSON.stringify(artifacts)); renderVersions(); };
        row.append(copy, open, remove);
        versions.append(row);
      }
    }
    editor.addEventListener('input', updatePreview);
    save.onclick = () => {
      const content = editor.value;
      if (!content.trim()) { toast('Write something first'); return; }
      const artifact = { id: currentId || crypto.randomUUID(), title: title.value.trim() || 'Untitled artifact', content, updated: Date.now() };
      const index = artifacts.findIndex(item => item.id === artifact.id);
      if (index >= 0) artifacts[index] = artifact; else artifacts.unshift(artifact);
      artifacts = artifacts.slice(0, 50);
      currentId = artifact.id;
      localStorage.setItem('yantra_artifacts', JSON.stringify(artifacts));
      renderVersions();
      toast('Version saved');
    };
    send.onclick = () => {
      if (!editor.value.trim()) { toast('Write something first'); return; }
      const input = $('#promptInput');
      input.value = `Artifact: ${title.value.trim() || 'Untitled'}\n\n${editor.value}`;
      navigateTo('chat');
      input.focus();
      input.dispatchEvent(new Event('input'));
    };
    updatePreview();
    renderVersions();
  }

  const AGENT_TOOLS = new Set(['list_files', 'read_file', 'write_file', 'run_command', 'finish']);
  const AGENT_TOOL_ALIASES = {
    list: 'list_files', ls: 'list_files', list_files: 'list_files', listfiles: 'list_files',
    read: 'read_file', read_file: 'read_file', open_file: 'read_file', view_file: 'read_file',
    write: 'write_file', write_file: 'write_file', create_file: 'write_file', edit_file: 'write_file', save_file: 'write_file',
    run: 'run_command', command: 'run_command', run_command: 'run_command', bash: 'run_command', shell: 'run_command', exec: 'run_command',
    finish: 'finish', done: 'finish', answer: 'finish'
  };
  function agentLoadList(key, limit) {
    const list = loadJSON(key, []);
    return Array.isArray(list) ? list.filter(item => item && typeof item === 'object').slice(0, limit) : [];
  }
  function agentParseAction(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const unfenced = raw.replace(/^```(?:json|JSON)?\s*/, '').replace(/```\s*$/, '').trim();
    const candidates = [unfenced];
    const start = unfenced.indexOf('{'), end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) candidates.push(unfenced.slice(start, end + 1));
    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch { /* try the next candidate */ }
    }
    return null;
  }
  function agentArg(action, ...keys) {
    for (const key of keys) {
      const value = action?.[key];
      if (typeof value === 'string') return value;
    }
    return '';
  }
  function agentNormalizeAction(action) {
    const tool = AGENT_TOOL_ALIASES[String(action.tool || action.action || action.name || '').toLowerCase().trim()] || '';
    const normalized = {
      tool,
      thought: agentArg(action, 'thought', 'reasoning', 'reason', 'plan').trim(),
      dir: agentArg(action, 'dir', 'directory', 'folder', 'path') || '.',
      path: agentArg(action, 'path', 'file', 'filename'),
      content: agentArg(action, 'content', 'text', 'code', 'file_content', 'body'),
      command: agentArg(action, 'command', 'cmd', 'shell'),
      summary: agentArg(action, 'summary', 'result', 'message', 'answer')
    };
    if (!AGENT_TOOLS.has(normalized.tool)) normalized.tool = '';
    return normalized;
  }
  async function agentProjectGet(route, params) {
    const response = await fetch(`${route}?${new URLSearchParams(params)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = Error(data.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  }
  async function agentReadMaybe(root, file) {
    try { return (await agentProjectGet('/api/projects/file', { root, path: file })).content; }
    catch (error) { if (error.status === 404) return ''; throw error; }
  }
  function agentClip(text, limit) {
    const value = String(text || '');
    return value.length > limit ? `${value.slice(0, limit)}… [${value.length - limit} more chars]` : value;
  }
  function agentObservation(step) {
    const args = step.tool === 'list_files' ? `dir="${step.dir}"`
      : step.tool === 'read_file' ? `path="${step.path}"`
      : step.tool === 'write_file' ? `path="${step.path}" (${step.content.length} chars)`
      : step.tool === 'run_command' ? `command="${step.command}"`
      : 'summary';
    const body = agentClip(step.output || step.error || '', 2400);
    return `#${step.n} ${step.tool} ${args} → ${step.status}${body ? `\n${body}` : ''}`;
  }
  function agentPrompt(context) {
    const { task, rootName, steps, index, maxSteps } = context;
    const observed = steps.slice(-8).map(agentObservation).join('\n\n') || '(nothing yet)';
    return [
      'You are YANTRA Agent, an autonomous assistant that completes tasks inside a local project folder by taking one small step at a time.',
      `Project folder: ${rootName}`,
      'Reply with ONE JSON object and nothing else - no markdown fences, no prose outside the JSON.',
      'Schema: {"thought":"one short sentence","tool":"list_files|read_file|write_file|run_command|finish", ...arguments}',
      'Arguments:',
      '  list_files: {"dir":"relative/folder"}. Use "." for the project root.',
      '  read_file: {"path":"relative/file"}',
      '  write_file: {"path":"relative/file","content":"THE COMPLETE new file content"}. Never send a fragment or a diff.',
      '  run_command: {"command":"one shell command run in the project root"}. No interactive or long-running commands.',
      '  finish: {"summary":"what changed and how you verified it"}',
      'Rules: inspect before editing, keep steps small, use relative paths inside the project, and call finish when the task is done or blocked.',
      '',
      `TASK: ${task}`,
      '',
      'WORK SO FAR:',
      observed,
      '',
      index >= maxSteps ? `This is the final step (${index}/${maxSteps}). Reply with tool "finish" and your summary.` : `Next action (step ${index} of ${maxSteps}):`
    ].join('\n');
  }
  function renderAgentPage() {
    const view = preparePage('Agent');
    const taskInput = document.createElement('textarea');
    taskInput.className = 'agent-task';
    taskInput.rows = 3;
    taskInput.placeholder = 'Describe the outcome, e.g. "Add a README section documenting the test command, then run the tests."';
    const projectSelect = document.createElement('select');
    projectSelect.className = 'council-judge agent-field';
    const modelSelect = document.createElement('select');
    modelSelect.className = 'council-judge agent-field';
    const stepsInput = document.createElement('input');
    stepsInput.type = 'number';
    stepsInput.min = '1';
    stepsInput.max = '20';
    stepsInput.value = '8';
    stepsInput.className = 'agent-steps';
    stepsInput.title = 'Maximum number of agent steps';
    const review = document.createElement('input');
    review.type = 'checkbox';
    review.checked = true;
    review.id = 'agentReview';
    const reviewLabel = document.createElement('label');
    reviewLabel.className = 'agent-review';
    reviewLabel.htmlFor = 'agentReview';
    reviewLabel.append(review, document.createTextNode(' Review edits and commands'));
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'studio-submit';
    start.textContent = 'Run agent';
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'studio-stop';
    stop.textContent = 'Stop';
    stop.hidden = true;
    const actions = document.createElement('div');
    actions.className = 'studio-actions agent-actions';
    actions.append(reviewLabel, stepsInput, start, stop);
    const controls = document.createElement('div');
    controls.className = 'agent-controls';
    controls.append(projectSelect, modelSelect);
    const form = document.createElement('div');
    form.className = 'agent-form';
    form.append(taskInput, controls, actions);
    const summary = document.createElement('div');
    summary.className = 'agent-summary';
    summary.hidden = true;
    const timeline = document.createElement('div');
    timeline.className = 'agent-timeline';
    const recipeRow = document.createElement('div');
    recipeRow.className = 'agent-recipes';
    const recipeSelect = document.createElement('select');
    recipeSelect.className = 'council-judge agent-field';
    const saveRecipe = document.createElement('button');
    saveRecipe.type = 'button';
    saveRecipe.className = 'project-browse';
    saveRecipe.textContent = 'Save recipe';
    const deleteRecipe = document.createElement('button');
    deleteRecipe.type = 'button';
    deleteRecipe.className = 'project-browse';
    deleteRecipe.textContent = 'Delete recipe';
    recipeRow.append(recipeSelect, saveRecipe, deleteRecipe);
    const history = document.createElement('div');
    history.className = 'agent-history';
    const heading = pageHeading('Workspace', 'Agent', 'One task in, a sequence of real steps out: it inspects your project, edits files, runs commands and reports what changed.', 'Autonomous');
    const historyTitle = document.createElement('div');
    historyTitle.className = 'setting-title';
    historyTitle.innerHTML = '<strong>Recent runs</strong><span>Saved in this browser</span>';
    view.append(heading, form, recipeRow, summary, timeline, historyTitle, history);
    taskInput.focus();

    const state = { running: false, stop: false, steps: [], controller: null, tokens: 0, summary: '', started: 0, entry: null, root: '', task: '' };
    let modelEntries = [];

    function buildModelEntries() {
      const entries = [];
      const hostedChat = (hostedCatalog.models || []).filter(model => model.kind === 'chat' && model.enabled !== false);
      for (const model of hostedChat) entries.push({ kind: 'hosted', modelId: model.id, name: model.name, provider: 'YANTRA Hosted' });
      for (const entry of allModels()) {
        if (isNonChatModel(entry.model)) continue;
        const credential = getProviders().find(provider => provider.name === entry.provider);
        if (!credential) continue;
        entries.push({ kind: 'provider', modelId: entry.model, name: entry.name, provider: entry.provider, credential });
      }
      return entries;
    }
    function refreshModels() {
      modelEntries = buildModelEntries();
      const previous = modelSelect.value;
      modelSelect.replaceChildren();
      if (!modelEntries.length) modelSelect.append(new Option('Connect a provider or log in for hosted models', ''));
      modelEntries.forEach((entry, index) => modelSelect.append(new Option(`${entry.provider} · ${entry.name}`, String(index))));
      if (previous && modelEntries[Number(previous)]) modelSelect.value = previous;
    }
    function agentBody(entry, text, maxTokens) {
      const base = { messages: [{ role: 'user', content: [{ type: 'text', text }] }], temperature: 0.2, maxTokens };
      if (entry.kind === 'hosted') return { hostedModelId: entry.modelId, ...base };
      const credential = entry.credential || {};
      return { provider: entry.provider, model: entry.modelId, apiKey: credential.key, ...(credential.baseUrl ? { baseUrl: credential.baseUrl } : {}), ...(credential.format ? { format: credential.format } : {}), ...base };
    }

    function statusLabel(step) {
      if (step.status === 'waiting') return 'needs review';
      if (step.status === 'running') return 'running';
      if (step.status === 'rejected') return 'rejected';
      if (step.status === 'error') return 'failed';
      return 'done';
    }
    function renderTimeline() {
      timeline.replaceChildren();
      if (!state.steps.length) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = state.running ? 'The agent is thinking…' : 'Steps will appear here. The agent can list and read files, write files, run commands and finish.';
        timeline.append(empty);
        return;
      }
      for (const step of state.steps) {
        const card = document.createElement('div');
        card.className = `agent-step agent-step-${step.status}`;
        const head = document.createElement('div');
        head.className = 'agent-step-head';
        const index = document.createElement('span');
        index.className = 'agent-step-index';
        index.textContent = `#${step.n}`;
        const tool = document.createElement('span');
        tool.className = 'agent-tool';
        tool.textContent = step.tool || 'invalid reply';
        const target = document.createElement('code');
        target.className = 'agent-target';
        target.textContent = step.tool === 'list_files' ? `${step.dir || '.'}/`
          : step.tool === 'read_file' || step.tool === 'write_file' ? step.path
          : step.tool === 'run_command' ? step.command
          : '';
        const status = document.createElement('span');
        status.className = `agent-status agent-status-${step.status}`;
        status.textContent = statusLabel(step);
        head.append(index, tool, target, status);
        card.append(head);
        if (step.thought) {
          const thought = document.createElement('p');
          thought.className = 'agent-thought';
          thought.textContent = step.thought;
          card.append(thought);
        }
        if (step.tool === 'write_file' && typeof step.before === 'string' && step.status !== 'running') {
          const pre = document.createElement('pre');
          pre.className = 'diff-view agent-diff';
          let rows = lineDiff(step.before, step.content);
          if (rows.length > 400) rows = [...rows.slice(0, 400), { type: 'same', text: `… ${rows.length - 400} more diff lines` }];
          for (const row of rows) {
            const line = document.createElement('div');
            line.className = `diff-line diff-${row.type}`;
            line.textContent = `${row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '} ${row.text}`;
            pre.append(line);
          }
          card.append(pre);
        }
        if (step.status === 'waiting') {
          const bar = document.createElement('div');
          bar.className = 'diff-head agent-approve';
          const label = document.createElement('span');
          label.textContent = step.tool === 'run_command' ? 'Run this command in the project?' : 'Apply this file change?';
          const reject = document.createElement('button');
          reject.type = 'button';
          reject.textContent = 'Reject';
          reject.onclick = () => step._resolve?.(false);
          const approve = document.createElement('button');
          approve.type = 'button';
          approve.textContent = 'Approve';
          approve.onclick = () => step._resolve?.(true);
          bar.append(label, reject, approve);
          card.append(bar);
        }
        if (step.error) {
          const error = document.createElement('div');
          error.className = 'request-error';
          error.textContent = step.error;
          card.append(error);
        } else if (step.output && step.tool !== 'finish') {
          const details = document.createElement('details');
          details.className = 'agent-output';
          const summaryEl = document.createElement('summary');
          summaryEl.textContent = `${step.tool === 'run_command' ? 'Output' : 'Result'} · ${step.output.length} chars`;
          const pre = document.createElement('pre');
          pre.textContent = agentClip(step.output, 6000);
          details.append(summaryEl, pre);
          if (step.status === 'ok' && step.tool === 'run_command') details.open = true;
          card.append(details);
        }
        timeline.append(card);
      }
      if (state.running) {
        const pulse = document.createElement('div');
        pulse.className = 'agent-pulse';
        pulse.textContent = 'Working…';
        timeline.append(pulse);
      }
      scrollTimeline();
    }
    function scrollTimeline() { timeline.scrollTop = timeline.scrollHeight; }    function setSummary(text) {
      state.summary = text || '';
      summary.hidden = !text;
      summary.textContent = text || '';
    }
    function awaitApproval(step) {
      step.status = 'waiting';
      renderTimeline();
      return new Promise(resolve => {
        step._resolve = approved => {
          step._resolve = null;
          step.status = approved ? 'running' : 'rejected';
          renderTimeline();
          resolve(approved);
        };
      });
    }
    async function executeStep(entry, step) {
      const root = state.root;
      if (step.tool === 'list_files') {
        const data = await agentProjectGet('/api/projects/tree', { root, dir: step.dir || '.' });
        const lines = (data.entries || []).slice(0, 120).map(entryItem => entryItem.type === 'dir' ? `${entryItem.name}/` : `${entryItem.name} (${entryItem.size}b)`);
        step.output = `${data.dir || '.'}:\n${lines.join('\n') || '(empty folder)'}`;
        return;
      }
      if (step.tool === 'read_file') {
        if (!step.path) throw Error('The agent did not name a file to read.');
        const data = await agentProjectGet('/api/projects/file', { root, path: step.path });
        step.output = `File ${data.path} (${data.size} bytes):\n${agentClip(data.content, 12000)}`;
        return;
      }
      if (step.tool === 'write_file') {
        if (!step.path) throw Error('The agent did not name a file to write.');
        if (!step.content) throw Error('The agent returned an empty file. Nothing was written.');
        if (step.content.length > 200000) throw Error('The file is larger than 200 KB. Ask the agent for a smaller change.');
        step.before = typeof step.before === 'string' ? step.before : await agentReadMaybe(root, step.path);
        if (review.checked) {
          const approved = await awaitApproval(step);
          if (!approved) { step.status = 'rejected'; step.output = 'The user rejected this change. Take a different approach.'; return; }
        }
        const result = await api('/api/projects', { action: 'write', root, path: step.path, content: step.content, create: true });
        step.output = `${result.created ? 'Created' : 'Updated'} ${result.path} (${result.size} bytes).`;
        return;
      }
      if (step.tool === 'run_command') {
        if (!step.command) throw Error('The agent did not provide a command.');
        if (review.checked) {
          const approved = await awaitApproval(step);
          if (!approved) { step.status = 'rejected'; step.output = 'The user rejected this command. Take a different approach.'; return; }
        }
        const result = await api('/api/projects', { action: 'run', root, command: step.command, timeoutMs: 45000 });
        const parts = [`exit ${result.code}${result.timedOut ? ' (timed out)' : ''} in ${result.durationMs}ms`];
        if (result.stdout) parts.push(result.stdout.trim());
        if (result.stderr) parts.push(`stderr:\n${result.stderr.trim()}`);
        if (result.truncated) parts.push('(output truncated)');
        step.output = parts.join('\n');
        if (!result.ok) step.error = `Command failed with exit code ${result.code}${result.timedOut ? ' (timed out)' : ''}.`;
        return;
      }
      throw Error(`Unknown tool "${step.tool}".`);
    }
    function persistRun(finished) {
      if (!state.steps.length) return;
      const runs = agentLoadList('yantra_agent_runs', 20);
      runs.unshift({
        id: crypto.randomUUID(),
        task: state.task,
        root: state.root,
        model: state.entry ? `${state.entry.provider} · ${state.entry.name}` : '',
        started: state.started,
        finished,
        summary: state.summary,
        tokens: state.tokens,
        steps: state.steps.map(step => ({
          n: step.n, tool: step.tool, dir: step.dir, path: step.path, command: step.command,
          thought: step.thought, status: step.status, output: step.output || '', error: step.error || '',
          content: step.tool === 'write_file' ? step.content.slice(0, 4000) : undefined,
          before: step.tool === 'write_file' && typeof step.before === 'string' ? step.before.slice(0, 4000) : undefined
        }))
      });
      localStorage.setItem('yantra_agent_runs', JSON.stringify(runs.slice(0, 20)));
      renderHistory();
    }
    function renderHistory() {
      history.replaceChildren();
      const runs = agentLoadList('yantra_agent_runs', 12);
      if (!runs.length) {
        const empty = document.createElement('div');
        empty.className = 'command-empty';
        empty.textContent = 'Finished runs are kept here so you can review what the agent did.';
        history.append(empty);
        return;
      }
      for (const run of runs) {
        const row = document.createElement('div');
        row.className = 'prompt-row agent-run';
        const copy = document.createElement('div');
        copy.className = 'prompt-row-copy';
        const title = document.createElement('strong');
        title.textContent = run.task || '(untitled task)';
        const meta = document.createElement('small');
        meta.textContent = `${new Date(run.finished || run.started || Date.now()).toLocaleString()} · ${run.steps?.length || 0} steps${run.tokens ? ` · ${run.tokens} tokens` : ''}${run.root ? ` · ${run.root.split(/[\\/]/).filter(Boolean).pop()}` : ''}`;
        copy.append(title, meta);
        const show = document.createElement('button');
        show.type = 'button';
        show.textContent = 'Review';
        show.onclick = () => {
          state.steps = (run.steps || []).map(step => ({ ...step }));
          state.running = false;
          setSummary(run.summary || '');
          renderTimeline();
          toast('Showing a saved run');
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.onclick = () => {
          localStorage.setItem('yantra_agent_runs', JSON.stringify(agentLoadList('yantra_agent_runs', 20).filter(item => item.id !== run.id)));
          renderHistory();
        };
        row.append(copy, show, remove);
        history.append(row);
      }
    }
    function renderRecipes() {
      const recipes = agentLoadList('yantra_agent_recipes', 10);
      recipeSelect.replaceChildren(new Option(recipes.length ? 'Load a saved recipe…' : 'No saved recipes yet', ''));
      recipes.forEach((recipe, index) => recipeSelect.append(new Option((recipe.task || '').slice(0, 60), String(index))));
      recipeSelect._recipes = recipes;
    }

    refreshModels();
    renderTimeline();
    renderHistory();
    renderRecipes();
    (async () => {
      try {
        const projects = (await (await fetch('/api/projects')).json()).projects || [];
        for (const root of projects) projectSelect.append(new Option(root.split(/[\\/]/).filter(Boolean).pop() || root, root));
        if (!projects.length) projectSelect.append(new Option('No projects registered', ''));
        const savedForm = loadJSON('yantra_agent_form', null);
        if (savedForm?.root && projects.includes(savedForm.root)) projectSelect.value = savedForm.root;
      } catch { projectSelect.append(new Option('Could not load projects', '')); }
    })();
    loadHostedCatalog().then(refreshModels);

    recipeSelect.onchange = () => {
      const recipe = recipeSelect._recipes?.[Number(recipeSelect.value)];
      if (!recipe) return;
      taskInput.value = recipe.task || '';
      if (recipe.root && [...projectSelect.options].some(option => option.value === recipe.root)) projectSelect.value = recipe.root;
    };
    saveRecipe.onclick = () => {
      if (!taskInput.value.trim()) { toast('Write a task first'); return; }
      const recipes = agentLoadList('yantra_agent_recipes', 10).filter(recipe => recipe.task !== taskInput.value.trim());
      recipes.unshift({ id: crypto.randomUUID(), task: taskInput.value.trim(), root: projectSelect.value || '', createdAt: Date.now() });
      localStorage.setItem('yantra_agent_recipes', JSON.stringify(recipes.slice(0, 10)));
      renderRecipes();
      toast('Recipe saved');
    };
    deleteRecipe.onclick = () => {
      const recipe = recipeSelect._recipes?.[Number(recipeSelect.value)];
      if (!recipe) { toast('Choose a recipe to delete'); return; }
      localStorage.setItem('yantra_agent_recipes', JSON.stringify(agentLoadList('yantra_agent_recipes', 10).filter(item => item.id !== recipe.id)));
      renderRecipes();
      toast('Recipe deleted');
    };

    start.onclick = async () => {
      if (state.running) return;
      const task = taskInput.value.trim();
      if (!task) { toast('Describe the task first'); taskInput.focus(); return; }
      const root = projectSelect.value;
      if (!root) { toast('Register a project first, then pick it here'); return; }
      const entry = modelEntries[Number(modelSelect.value)];
      if (!entry) { toast('Choose a chat model first'); return; }
      const maxSteps = Math.min(20, Math.max(1, Number(stepsInput.value) || 8));
      state.running = true;
      state.stop = false;
      state.steps = [];
      state.tokens = 0;
      state.started = Date.now();
      state.entry = entry;
      state.root = root;
      state.task = task;
      state.controller = new AbortController();
      setSummary('');
      localStorage.setItem('yantra_agent_form', JSON.stringify({ root }));
      start.disabled = true;
      stop.hidden = false;
      renderTimeline();
      try {
        for (let index = 1; index <= maxSteps; index += 1) {
          if (state.stop) break;
          const prompt = agentPrompt({ task, rootName: root.split(/[\\/]/).filter(Boolean).pop() || root, steps: state.steps, index, maxSteps });
          const reply = await api('/api/chat', agentBody(entry, prompt, 1600), state.controller.signal);
          state.tokens += (Number(reply.usage?.input) || 0) + (Number(reply.usage?.output) || 0);
          const action = agentParseAction(reply.text);
          if (!action) {
            const step = { n: index, tool: 'invalid reply', thought: '', status: 'error', error: `The model did not return JSON. It said: ${agentClip(reply.text, 500)}` };
            state.steps.push(step);
            renderTimeline();
            break;
          }
          const normalized = agentNormalizeAction(action);
          const step = { n: index, ...normalized, status: 'running', output: '', error: '' };
          if (normalized.tool === 'finish') {
            step.status = 'ok';
            step.output = normalized.summary || 'Finished.';
            state.steps.push(step);
            setSummary(step.output);
            renderTimeline();
            break;
          }
          if (!normalized.tool) {
            step.tool = 'invalid reply';
            step.status = 'error';
            step.error = `The model used an unknown tool: ${agentClip(String(action.tool || action.action || ''), 60)}`;
            state.steps.push(step);
            renderTimeline();
            break;
          }
          state.steps.push(step);
          renderTimeline();
          try {
            await executeStep(entry, step);
            if (step.status !== 'rejected') step.status = 'ok';
          } catch (error) {
            step.status = 'error';
            step.error = error.name === 'AbortError' ? 'Stopped.' : error.message;
          }
          renderTimeline();
          if (step.status === 'error' && errorIsFatal(step)) break;
          if (index === maxSteps && !state.steps.some(item => item.tool === 'finish')) {
            setSummary(`Reached the ${maxSteps}-step limit. Review the steps above or raise the limit and run again.`);
          }
        }
        if (state.stop) setSummary('Stopped before finishing.');
      } catch (error) {
        const stopped = error.name === 'AbortError';
        toast(stopped ? 'Agent stopped' : error.message);
        if (!stopped) setSummary(`Run failed: ${error.message}`);
        else setSummary('Stopped before finishing.');
      } finally {
        state.running = false;
        state.controller = null;
        start.disabled = false;
        stop.hidden = true;
        renderTimeline();
        persistRun(Date.now());
      }
    };
    function errorIsFatal(step) {
      return /outside the project folder|larger than|not registered/i.test(step.error || '');
    }
    stop.onclick = () => {
      if (!state.running) return;
      state.stop = true;
      for (const step of state.steps) step._resolve?.(false);
      state.controller?.abort();
      stop.hidden = true;
    };
  }

  function lineDiff(before, after) {
    const a = String(before).split('\n');
    const b = String(after).split('\n');
    if (a.length * b.length > 4000000) {
      return [...a.map(text => ({ type: 'del', text })), ...b.map(text => ({ type: 'add', text }))];
    }
    const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = b.length - 1; j >= 0; j -= 1) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const rows = [];
    let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { rows.push({ type: 'same', text: a[i] }); i += 1; j += 1; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { rows.push({ type: 'del', text: a[i] }); i += 1; }
      else { rows.push({ type: 'add', text: b[j] }); j += 1; }
    }
    while (i < a.length) rows.push({ type: 'del', text: a[i++] });
    while (j < b.length) rows.push({ type: 'add', text: b[j++] });
    const merged = [];
    for (const row of rows) {
      const last = merged[merged.length - 1];
      if (row.type === 'same' && last?.type === 'same') last.text += `\n${row.text}`;
      else merged.push({ ...row });
    }
    return merged;
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  document.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (event.target?.id === 'promptInput' && !slashMenu.hidden) {
      if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); moveSlash(1); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); moveSlash(-1); return; }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hideSlash(); return; }
      if (event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); completeSlash(); return; }
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); runSlash(); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && event.target?.id === 'promptInput') {
      event.preventDefault();
      event.stopPropagation();
      streamSend();
      return;
    }
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      event.stopPropagation();
      togglePalette();
      return;
    }
    if (mod && event.shiftKey && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      event.stopPropagation();
      newSession();
      return;
    }
    if (mod && event.shiftKey && event.key.toLowerCase() === 't') {
      event.preventDefault();
      event.stopPropagation();
      toggleTheme();
      return;
    }
    if (event.key === 'Escape' && !palette.hidden) {
      event.stopPropagation();
      closePalette();
    }
  }, true);

  function upgradeComposer() {
    const more = $('#advancedOptions');
    if (more) {
      for (const selector of ['#referenceButton', '#voiceButton', '#speakButton', '#settingsButton']) {
        const node = $(selector);
        if (node) more.append(node);
      }
      if (!$('#autoWebToggle')) {
        const label = document.createElement('label');
        label.className = 'auto-title-option';
        const toggle = document.createElement('input');
        toggle.type = 'checkbox';
        toggle.id = 'autoWebToggle';
        toggle.checked = localStorage.getItem('yantra_auto_web') !== '0';
        toggle.onchange = () => localStorage.setItem('yantra_auto_web', toggle.checked ? '1' : '0');
        label.append(toggle, document.createTextNode(' Auto web for current events'));
        more.append(label);
      }
    }
    $('.tool-divider')?.remove();
  }
  upgradeComposer();
  restoreSelectedModel();
  renderProviders();
  renderHistory();
  renderConversation();
  updateMeter();
})();
