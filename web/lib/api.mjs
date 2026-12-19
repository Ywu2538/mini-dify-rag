/** Module 3b Step 3: Tenant-aware browser API client for Mini-Dify REST & SSE endpoints. */
export function createApiClient({ baseUrl = '', getUserId = () => 'user-a', fetchImpl = globalThis.fetch } = {}) {
  function headers(extra = {}) {
    return { 'X-User-Id': String(getUserId() || 'user-a'), ...extra };
  }

  async function requestJson(urlPath, options = {}) {
    const res = await fetchImpl(`${baseUrl}${urlPath}`, {
      ...options,
      headers: headers(options.headers),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  return {
    checkHealth: () => requestJson('/api/health', { method: 'GET' }),
    listKbs: () => requestJson('/api/kb', { method: 'GET' }),
    createKb: (name) =>
      requestJson('/api/kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      }),
    listDocuments: (kbId) => requestJson(`/api/kb/${encodeURIComponent(kbId)}/documents`, { method: 'GET' }),
    uploadDocument: (kbId, { name, content }) =>
      requestJson(`/api/kb/${encodeURIComponent(kbId)}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, content }),
      }),
    getDocument: (kbId, docId) =>
      requestJson(`/api/kb/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(docId)}`, { method: 'GET' }),
    async openChatStream(kbId, query, signal) {
      const res = await fetchImpl(`${baseUrl}/api/kb/${encodeURIComponent(kbId)}/chat`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
        body: JSON.stringify({ query }),
        signal,
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || err.error || `SSE 请求失败 HTTP ${res.status}`);
      }
      return res.body;
    },
  };
}
