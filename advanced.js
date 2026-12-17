(() => {
  'use strict';

  const $adv = (selector, root = document) => root.querySelector(selector);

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
    const text = document.createElement('div');
    text.className = 'assistant-text streaming-text';
    const streamText = document.createElement('span');
    streamText.className = 'stream-text';
    const cursor = document.createElement('span');
    cursor.className = 'stream-cursor';
    text.append(streamText, cursor);
    content.append(header, text);
    row.append(avatar, content);
    convo.append(row);
    convo.scrollTop = convo.scrollHeight;
    return { row, text, streamText, time };
  }

  async function streamChatRequest(body, signal, onDelta) {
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
    const result = { text: '', usage: null, model: null };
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
      } else if (event === 'done') {
        result.usage = parsed.usage;
        result.model = parsed.model;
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
    if (!selectedModel) {
      $('#providerModal').classList.add('open');
      toast('Connect a provider key first');
      return;
    }
    if (selectedModel.model.includes('veo')) { toast('Use Veo 3 from Video studio.'); return; }
    if (selectedModel.model.includes('image') || selectedModel.model.includes('imagen')) { toast('Use image models from Image studio.'); return; }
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
    if (!webOn && text && localStorage.getItem('yantra_auto_web') !== '0' && looksCurrent(text)) {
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
    const node = createStreamRow(selectedModel.name);
    try {
      const streamBody = apiBody({ messages, temperature: settings.temperature, maxTokens: settings.maxTokens, system: settings.system });
      const streamCredential = selectedCredential();
      if (streamCredential?.format) streamBody.format = streamCredential.format;
      const attempts = [streamBody];
      if (localStorage.getItem('yantra_fallback') !== '0') {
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
            (chunk) => { node.streamText.textContent += chunk; scrollIfNearBottom(); },
          );
          break;
        } catch (error) {
          if (controller.signal.aborted || attempt === attempts.length - 1) throw error;
        }
      }
      if (!result.text) throw Error('Provider returned an empty response.');
      const cost = addUsage({ usage: result.usage || {} });
      const info = {
        model: selectedModel.name,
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
        persistMessage('assistant', partial, { model: selectedModel.name, interrupted: true });
        appendMessage('assistant', partial, { model: selectedModel.name });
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
  $('.tool-divider')?.before(folderWrap);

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
  folderSearch.addEventListener('input', () => renderFolderItems(folderSearch.value.trim().toLowerCase()));
  manageProjects.onclick = () => { closeFolderMenu(); window.location.hash = '#/projects'; };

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
    { name: '/models', description: 'Browse all models', run: () => { window.location.hash = '#/models'; } },
    { name: '/folder', description: 'Attach a project folder', run: () => { folderMenu.classList.add('open'); folderButton.setAttribute('aria-expanded', 'true'); renderFolderItems(''); } },
    { name: '/projects', description: 'Open the Projects page', run: () => { window.location.hash = '#/projects'; } },
    { name: '/prompts', description: 'Open the Prompts page', run: () => { window.location.hash = '#/prompts'; } },
    { name: '/usage', description: 'Open the Usage page', run: () => { window.location.hash = '#/usage'; } },
    { name: '/image', description: 'Open the Image studio', run: () => { window.location.hash = '#/image'; } },
    { name: '/video', description: 'Open the Video studio', run: () => { window.location.hash = '#/video'; } },
    { name: '/settings', description: 'Open the settings sidebar', run: () => { $('#settingsPanel').classList.add('open'); } },
    { name: '/theme', description: 'Toggle light/dark theme', run: () => toggleTheme() },
    { name: '/web', description: 'Toggle provider web search', run: () => { $('#webSearchToggle').click(); } },
    { name: '/compress', description: 'Summarize this chat to save context', run: () => compressConversation() },
    { name: '/memory', description: 'Open the Memory page', run: () => { window.location.hash = '#/memory'; } },
    { name: '/council', description: 'Ask several models at once', run: () => { window.location.hash = '#/council'; } },
    { name: '/export', description: 'Export the current chat', run: () => exportCurrent() },
    { name: '/import', description: 'Import chats from a file', run: () => $('#importChatsFile').click() },
    { name: '/compare', description: 'Compare two models', run: () => $('#compareToggle').click() },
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
    slashItems = slashCommands.filter(command => command.name.slice(1).startsWith(query) || command.name.slice(1).includes(query));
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
    { label: 'Connect a provider', run: () => $('#providerModal').classList.add('open') },
    { label: 'Open settings panel', run: () => $('#settingsPanel').classList.add('open') },
    { label: 'Open models page', run: () => { window.location.hash = '#/models'; } },
    { label: 'Open prompts page', run: () => { window.location.hash = '#/prompts'; } },
    { label: 'Open projects page', run: () => { window.location.hash = '#/projects'; } },
    { label: 'Switch to chat', run: () => setMode('chat') },
    { label: 'Switch to image studio', run: () => setMode('image') },
    { label: 'Switch to video studio', run: () => setMode('video') },
    { label: 'Export all chats (JSON)', run: () => exportAll() },
    { label: 'Export current chat (Markdown)', run: exportMarkdown },
    { label: 'Delete current conversation', run: () => deleteCurrent() },
    { label: 'Usage breakdown', run: () => { window.location.hash = '#/usage'; } },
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
      if (baseLabel) baseLabel.textContent = 'Compatible API base URL';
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
      if (baseField) baseField.value = '';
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
    if (!key) { report('Enter the provider API key.', 'error'); toast('Enter the provider API key'); return; }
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
    menu.querySelectorAll('.model-search, .no-models').forEach(node => node.remove());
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
          <p>Describe it, choose a provider, generate. Your provider bills you directly.</p>
        </div>
        <span class="studio-tag">${image ? 'Image generation' : 'Video generation'}</span>
      </div>
      <div class="studio-grid">
        <div class="studio-controls">
          <div class="studio-field">
            <label for="studioProvider">Provider</label>
            <select id="studioProvider"></select>
          </div>
          <div class="studio-row">
            <div class="studio-field"><label for="studioModel">Model</label><select id="studioModel"></select></div>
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
            <div class="studio-reference"><span>＄</span><span>Charged by your chosen AI provider. Check their pricing and balance.</span></div>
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
    function currentProvider() {
      return connectedProviders().find(provider => provider.name === providerSelect.value);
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
      const models = [...(provider?.models || [])].filter(model => modelCapabilities(model.id, provider)[outputKey]);
      const previous = modelSelect.value;
      models.sort((a, b) => Number(pattern.test(b.id)) - Number(pattern.test(a.id)));
      modelSelect.replaceChildren();
      for (const model of models) modelSelect.append(new Option(model.name, model.id));
      if (models.some(model => model.id === previous)) modelSelect.value = previous;
      modelSelect.disabled = !models.length;
      syncCapability();
    }
    function syncCapability() {
      const provider = currentProvider();
      const modelId = modelSelect.value;
      const anthropicLike = provider && (provider.name === 'Anthropic' || provider.format === 'anthropic');
      const likely = modelId && pattern.test(modelId);
      generateButton.disabled = Boolean(busy) || !provider || !modelId || Boolean(anthropicLike);
      hint.dataset.kind = 'capability';
      if (!connectedProviders().length) hint.textContent = 'Connect a provider to start generating.';
      else if (anthropicLike) hint.textContent = `This provider does not support ${image ? 'image' : 'video'} generation. Choose another provider.`;
      else if (modelId && !likely) hint.textContent = `Heads up: "${modelId}" may not be a ${image ? 'image' : 'video'} model. If generation fails, try another model.`;
      else hint.textContent = image ? 'Tip: mention style, lighting and composition for better results.' : 'Tip: video generation can take a few minutes. Keep this tab open.';
    }
    function fillProviders() {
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
      p.textContent = connectedProviders().length ? 'Generated media will appear here.' : 'Connect and test a provider key to begin.';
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
        return { kind: 'image', src, data: first.data || null, mime: first.mime || 'image/png', model: `${providerSelect.value} · ${model.name}`, prompt, time: Date.now(), filename: 'yantra-image.png' };
      }
      if (!result.video?.data) throw Error('Provider returned no playable video.');
      return { kind: 'video', src: `data:${result.video.mime};base64,${result.video.data}`, model: `${providerSelect.value} · ${model.name}`, prompt, time: Date.now(), filename: 'yantra-video.mp4' };
    }

    async function runStudio() {
      if (busy) return;
      const prompt = promptEl.value.trim();
      if (!prompt) { toast('Add a prompt before generating'); promptEl.focus(); return; }
      const provider = currentProvider();
      const model = provider?.models.find(entry => entry.id === modelSelect.value);
      if (!provider || !model) { toast('Connect a provider and choose a model'); return; }
      selectedModel = { provider: provider.name, ...model, detail: 'Connected · provider billing applies' };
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
        const body = {
          provider: provider.name,
          model: model.id,
          apiKey: provider.key,
          ...(provider.baseUrl ? { baseUrl: provider.baseUrl } : {}),
          prompt,
          aspectRatio: ratioSelect.value,
          ...(image ? { size: sizeForRatio(ratioSelect.value) } : {}),
          ...(studioReference ? { reference: { mime: studioReference.mime, data: studioReference.data } } : {}),
        };
        const result = await api(image ? '/api/image' : '/api/video', body, controller.signal);
        addUsage(result);
        studioOutputState[outputKey].unshift(resultItem(result, model, prompt));
        if (studioOutputState[outputKey].length > 6) studioOutputState[outputKey].pop();
        renderOutput();
        hint.textContent = `Done in ${Math.round((Date.now() - started) / 1000)}s. ${image ? 'Image' : 'Video'} added to the output.`;
        toast('Generation complete. Provider usage is billed directly.');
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
      row.onclick = () => { loadSession(item.id); window.location.hash = '#/chat'; };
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
            window.location.hash = '#/chat';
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
          window.location.hash = '#/chat';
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
        council.onclick = () => { councilDraft = prompt.content; window.location.hash = '#/council'; };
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
        window.location.hash = '#/chat';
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
          attach.onclick = () => { attachProject(root); window.location.hash = '#/chat'; };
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

  const libraryLabel = document.createElement('div');
  libraryLabel.className = 'nav-label';
  libraryLabel.textContent = 'Library';
  const libraryNav = document.createElement('nav');
  libraryNav.className = 'main-nav library-nav';
  libraryNav.setAttribute('aria-label', 'Library');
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
  libraryNav.append(usageNav, modelsNav, promptsNav, memoryNav, councilNav, batchNav, canvasNav);
  $('.recent-label')?.before(libraryLabel, libraryNav);
  usageNav.onclick = () => { window.location.hash = '#/usage'; };
  modelsNav.onclick = () => { window.location.hash = '#/models'; };
  promptsNav.onclick = () => { window.location.hash = '#/prompts'; };
  memoryNav.onclick = () => { window.location.hash = '#/memory'; };
  councilNav.onclick = () => { window.location.hash = '#/council'; };
  batchNav.onclick = () => { window.location.hash = '#/batch'; };
  canvasNav.onclick = () => { window.location.hash = '#/canvas'; };

  const projectsNav = document.createElement('button');
  projectsNav.type = 'button';
  projectsNav.className = 'nav-item';
  projectsNav.dataset.page = 'projects';
  const projectsIcon = document.createElement('span');
  projectsIcon.className = 'nav-icon';
  projectsIcon.textContent = '▣';
  projectsNav.append(projectsIcon, document.createTextNode(' Projects'));
  $('.main-nav')?.append(projectsNav);
  projectsNav.onclick = () => { window.location.hash = '#/projects'; };

  const routeNames = ['chat', 'image', 'video', 'usage', 'models', 'prompts', 'projects', 'memory', 'council', 'batch', 'canvas'];
  let appliedRoute = null;
  const currentRoute = () => {
    const value = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
    return routeNames.includes(value) ? value : 'chat';
  };
  function updateNavActive(route) {
    $$('.nav-item').forEach(item => {
      const key = item.dataset.mode || item.dataset.page;
      item.classList.toggle('active', key === route);
    });
  }
  const originalSetMode = setMode;
  window.setMode = function advancedSetMode(next) {
    originalSetMode(next);
    appliedRoute = next;
    updateNavActive(next);
    const target = `#/${next}`;
    if (window.location.hash !== target) window.history.pushState(null, '', target);
  };
  function applyRoute() {
    const route = currentRoute();
    updateNavActive(route);
    if (route === appliedRoute) return;
    appliedRoute = route;
    if (route === 'usage') renderUsagePage();
    else if (route === 'models') renderModelsPage();
    else if (route === 'prompts') renderPromptsPage();
    else if (route === 'projects') renderProjectsPage();
    else if (route === 'memory') renderMemoryPage();
    else if (route === 'council') renderCouncilPage();
    else if (route === 'batch') renderBatchPage();
    else if (route === 'canvas') renderCanvasPage();
    else setMode(route);
  }
  window.addEventListener('hashchange', applyRoute);
  window.addEventListener('popstate', applyRoute);
  if (!window.location.hash) window.history.replaceState(null, '', '#/chat');
  if (currentRoute() !== 'chat') setTimeout(applyRoute, 0);
  else { appliedRoute = 'chat'; updateNavActive('chat'); }

  const menuToggle = document.createElement('button');
  menuToggle.type = 'button';
  menuToggle.className = 'icon-button menu-toggle';
  menuToggle.id = 'menuToggle';
  menuToggle.textContent = '☰';
  menuToggle.title = 'Toggle sidebar';
  menuToggle.setAttribute('aria-label', 'Toggle sidebar');
  $('.topbar')?.prepend(menuToggle);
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
      window.location.hash = '#/chat';
      input.focus();
      input.dispatchEvent(new Event('input'));
    };
    updatePreview();
    renderVersions();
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
