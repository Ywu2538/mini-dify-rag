import http from 'node:http';
import { checkHealth } from './health.mjs';
import { createMemoryStore } from './store/memory-store.mjs';
import { ingestDocument } from './routes/documents.mjs';
import { retrieveForTenant, streamChatSse } from './routes/chat.mjs';

const store = createMemoryStore();

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/health') {
      const out = await checkHealth();
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
      return;
    }

    const userId = req.headers['x-user-id'];
    if (!userId || typeof userId !== 'string') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 'UNAUTHORIZED', message: 'Authentication required' }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/kb') {
      const body = await readJson(req);
      const kb = store.createKb({ userId, name: String(body.name || 'Default KB') });
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify(kb));
      return;
    }

    const docMatch = url.pathname.match(/^\/api\/kb\/([^/]+)\/documents$/);
    if (req.method === 'POST' && docMatch) {
      const body = await readJson(req);
      const out = await ingestDocument({ userId, kbId: docMatch[1], name: body.name, content: body.content, store });
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
      return;
    }

    const retMatch = url.pathname.match(/^\/api\/kb\/([^/]+)\/retrieve$/);
    if (req.method === 'POST' && retMatch) {
      const body = await readJson(req);
      const out = retrieveForTenant({ userId, kbId: retMatch[1], query: body.query, store });
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
      return;
    }

    const chatMatch = url.pathname.match(/^\/api\/kb\/([^/]+)\/chat$/);
    if (req.method === 'POST' && chatMatch) {
      const body = await readJson(req);
      const result = retrieveForTenant({ userId, kbId: chatMatch[1], query: body.query, store });
      if (result.status !== 200) {
        res.writeHead(result.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: 'FORBIDDEN_OR_NOT_FOUND', message: result.error }));
        return;
      }
      const ac = new AbortController();
      req.on('close', () => ac.abort());
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const tokens = result.abstained
        ? ['当前知识库未检索到可靠依据，为避免幻觉已触发诚实拒答。']
        : [`根据知识库命中片段 [1]：`, result.citations[0].excerpt.slice(0, 120)];
      await streamChatSse({ citations: result.citations, tokens, signal: ac.signal, write: (f) => res.write(f), abstained: result.abstained });
      res.end();
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'Route not found' }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 3000);
  createAppServer().listen(port, () => console.log(`Mini-Dify server listening on http://127.0.0.1:${port}`));
}
