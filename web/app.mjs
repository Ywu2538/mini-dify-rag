import { createApiClient } from './lib/api.mjs';
import { createChatStreamController } from './lib/sse.mjs';
import { splitHighlight } from './lib/highlight.mjs';

const SAMPLE_DOC_NAME = 'security-and-eval.md';
const SAMPLE_DOC_CONTENT = [
  '# 企业级知识库安全与评测规范',
  '水平越权（IDOR）防线：后端必须从服务端认证上下文读取 user_id，严禁信任前端传入的 userId，跨租户访问知识库统一返回 404。',
  '前端防 XSS 规范：展示文档原文高亮时只允许使用 splitHighlight 切分纯文本与 <mark> 文本节点，严禁把未转义 HTML 注入 DOM。',
  '离线质量门禁：构建 20 题确定性评测集，要求 Recall@5 >= 0.85 且对无依据问题 100% 触发诚实拒答。',
].join('\n\n');

/** Module 4c Step 4: Complete XSS-safe runnable Mini-Dify Workbench UI (zero innerHTML). */
export function mountWorkbench(doc = globalThis.document) {
  const tenantSelect = doc.getElementById('tenant-select');
  const healthPill = doc.getElementById('health-pill');
  const kbForm = doc.getElementById('kb-form');
  const kbInput = doc.getElementById('kb-name-input');
  const kbList = doc.getElementById('kb-list');
  const kbCount = doc.getElementById('kb-count');
  const docList = doc.getElementById('doc-list');
  const docCount = doc.getElementById('doc-count');
  const docFileInput = doc.getElementById('doc-file-input');
  const loadSampleBtn = doc.getElementById('load-sample-doc');
  const uploadStatus = doc.getElementById('upload-status');
  const activeKbTitle = doc.getElementById('active-kb-title');
  const stateBadge = doc.getElementById('stream-state-badge');
  const messagesEl = doc.getElementById('chat-messages');
  const chatForm = doc.getElementById('chat-form');
  const chatInput = doc.getElementById('chat-input');
  const sendBtn = doc.getElementById('chat-send-btn');
  const stopBtn = doc.getElementById('chat-stop-btn');
  const citeDocName = doc.getElementById('citation-doc-name');
  const citeRange = doc.getElementById('citation-range');
  const citeBody = doc.getElementById('citation-body');
  const citeCloseBtn = doc.getElementById('citation-close-btn');

  let activeKbId = null;
  const streamCtrl = createChatStreamController();
  const api = createApiClient({ getUserId: () => tenantSelect?.value || 'user-a' });

  function setStreamUi(state) {
    stateBadge.textContent = state;
    stateBadge.className = `state-badge state-${state}`;
    const streaming = state === 'streaming';
    stopBtn.hidden = !streaming;
    sendBtn.disabled = streaming;
  }

  function clearNode(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function renderCitationDrawer(docName, fullText, charStart, charEnd) {
    citeDocName.textContent = docName;
    citeRange.textContent = `字符区间 ${charStart}..${charEnd} · 零 innerHTML 纯文本高亮`;
    citeCloseBtn.hidden = false;
    clearNode(citeBody);
    const { before, match, after } = splitHighlight(fullText, charStart, charEnd);
    const p = doc.createElement('p');
    p.appendChild(doc.createTextNode(before));
    const mark = doc.createElement('mark');
    mark.textContent = match;
    p.appendChild(mark);
    p.appendChild(doc.createTextNode(after));
    citeBody.appendChild(p);
  }

  function resetCitationDrawer() {
    citeDocName.textContent = '原文引用定位';
    citeRange.textContent = '点击回答中的 [1] 角标查看精确片段';
    citeCloseBtn.hidden = true;
    clearNode(citeBody);
    const p = doc.createElement('p');
    p.className = 'drawer-placeholder';
    p.textContent = '这里会通过纯文本切片（before / <mark>match</mark> / after）精准高亮命中原文，零 innerHTML 彻底防 XSS。';
    citeBody.appendChild(p);
  }

  async function openCitation(citation) {
    if (!activeKbId) return;
    if (citation.docId) {
      try {
        const full = await api.getDocument(activeKbId, citation.docId);
        renderCitationDrawer(full.name, full.content, citation.charStart, citation.charEnd);
        return;
      } catch { /* fallback to excerpt */ }
    }
    renderCitationDrawer(citation.doc || 'chunk', citation.excerpt || '', 0, (citation.excerpt || '').length);
  }

  function appendMessage(role, text) {
    const bubble = doc.createElement('div');
    bubble.className = `msg msg-${role}`;
    const body = doc.createElement('div');
    body.textContent = text;
    bubble.appendChild(body);
    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return { bubble, body };
  }

  function attachCitations(bubble, citations) {
    if (!citations.length) return;
    const row = doc.createElement('div');
    row.className = 'msg-citations';
    for (const c of citations) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'cite-pill';
      btn.setAttribute('aria-label', `查看引用 ${c.num}：${c.doc}`);
      btn.textContent = `[${c.num}] ${c.doc} (${c.charStart}-${c.charEnd})`;
      btn.addEventListener('click', () => { void openCitation(c); });
      row.appendChild(btn);
    }
    bubble.appendChild(row);
  }

  async function refreshDocs() {
    clearNode(docList);
    if (!activeKbId) {
      docCount.textContent = '0';
      return;
    }
    const { items } = await api.listDocuments(activeKbId);
    docCount.textContent = String(items.length);
    for (const d of items) {
      const li = doc.createElement('li');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'item-btn';
      const title = doc.createElement('span');
      title.textContent = d.name;
      const meta = doc.createElement('span');
      meta.className = 'item-meta';
      meta.textContent = `${d.chunkCount} 块`;
      btn.appendChild(title);
      btn.appendChild(meta);
      btn.addEventListener('click', async () => {
        const full = await api.getDocument(activeKbId, d.id);
        renderCitationDrawer(full.name, full.content, 0, Math.min(80, full.content.length));
      });
      li.appendChild(btn);
      docList.appendChild(li);
    }
  }

  async function refreshKbs() {
    const { items } = await api.listKbs();
    kbCount.textContent = String(items.length);
    clearNode(kbList);
    if (!items.some((k) => k.id === activeKbId)) {
      activeKbId = items[0]?.id ?? null;
    }
    const activeKb = items.find((k) => k.id === activeKbId) ?? null;
    activeKbTitle.textContent = activeKb ? `知识库：${activeKb.name}` : '当前租户暂无知识库，请先新建';
    for (const kb of items) {
      const li = doc.createElement('li');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = kb.id === activeKbId ? 'item-btn is-active' : 'item-btn';
      const nameSpan = doc.createElement('span');
      nameSpan.textContent = kb.name;
      const countSpan = doc.createElement('span');
      countSpan.className = 'item-meta';
      countSpan.textContent = `${kb.docCount} 篇`;
      btn.appendChild(nameSpan);
      btn.appendChild(countSpan);
      btn.addEventListener('click', () => {
        activeKbId = kb.id;
        void refreshKbs();
      });
      li.appendChild(btn);
      kbList.appendChild(li);
    }
    await refreshDocs();
  }

  async function refreshHealth() {
    try {
      const h = await api.checkHealth();
      healthPill.textContent = h.ok ? `服务健康 · MockLLM=${h.mockLlm ? 'ON' : 'OFF'}` : '数据库异常';
      healthPill.className = h.ok ? 'health-pill is-ok' : 'health-pill is-err';
    } catch {
      healthPill.textContent = '后端未连通';
      healthPill.className = 'health-pill is-err';
    }
  }

  kbForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = kbInput.value.trim();
    if (!name) return;
    const kb = await api.createKb(name);
    kbInput.value = '';
    activeKbId = kb.id;
    uploadStatus.textContent = `已创建知识库「${kb.name}」`;
    await refreshKbs();
  });

  docFileInput.addEventListener('change', async () => {
    const file = docFileInput.files?.[0];
    if (!file || !activeKbId) return;
    try {
      const content = await file.text();
      const res = await api.uploadDocument(activeKbId, { name: file.name, content });
      uploadStatus.textContent = res.deduplicated
        ? `已幂等去重：${file.name}（未重复入库）`
        : `已入库：${file.name}（切分为 ${res.chunkCount} 块）`;
      await refreshKbs();
    } catch (err) {
      uploadStatus.textContent = `上传失败：${err.message}`;
    } finally {
      docFileInput.value = '';
    }
  });

  loadSampleBtn.addEventListener('click', async () => {
    if (!activeKbId) {
      const kb = await api.createKb('默认技术知识库');
      activeKbId = kb.id;
    }
    const res = await api.uploadDocument(activeKbId, { name: SAMPLE_DOC_NAME, content: SAMPLE_DOC_CONTENT });
    uploadStatus.textContent = res.deduplicated
      ? `示例文档已在库中（幂等去重）`
      : `已导入示例文档（${res.chunkCount} 个分块）`;
    await refreshKbs();
  });

  tenantSelect.addEventListener('change', () => {
    activeKbId = null;
    uploadStatus.textContent = '';
    clearNode(messagesEl);
    resetCitationDrawer();
    void refreshKbs();
  });

  citeCloseBtn.addEventListener('click', resetCitationDrawer);
  stopBtn.addEventListener('click', () => {
    streamCtrl.stop();
    setStreamUi('aborted');
  });

  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = chatInput.value.trim();
    if (!query || !activeKbId) return;
    chatInput.value = '';
    appendMessage('user', query);
    const { bubble, body } = appendMessage('assistant', '检索知识库中…');
    setStreamUi('streaming');

    let latestCitations = [];
    const pollTimer = setInterval(() => {
      const snap = streamCtrl.getSnapshot();
      if (snap.text) body.textContent = snap.text;
      if (snap.citations.length) latestCitations = snap.citations;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }, 30);

    try {
      const snap = await streamCtrl.run((signal) => api.openChatStream(activeKbId, query, signal));
      clearInterval(pollTimer);
      body.textContent = snap.text || '（未收到回答内容）';
      latestCitations = snap.citations.length ? snap.citations : latestCitations;
      attachCitations(bubble, latestCitations);
      if (snap.state === 'aborted') {
        const note = doc.createElement('div');
        note.className = 'msg-note';
        note.textContent = '已手动停止生成，以上部分回答已保留。';
        bubble.appendChild(note);
      } else if (snap.state === 'error') {
        const note = doc.createElement('div');
        note.className = 'msg-note';
        note.textContent = '连接异常中断，请检查后端服务后重试。';
        bubble.appendChild(note);
      }
      setStreamUi(snap.state);
    } catch (err) {
      clearInterval(pollTimer);
      body.textContent = `请求失败：${err.message}`;
      setStreamUi('error');
    }
  });

  void refreshHealth();
  void refreshKbs();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  mountWorkbench(document);
}
