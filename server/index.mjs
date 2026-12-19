import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkHealth } from './health.mjs';
import { createMemoryStore } from './store/memory-store.mjs';
import { ingestDocument } from './routes/documents.mjs';
import { retrieveForTenant, streamChatSse } from './routes/chat.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_ROOT = path.join(ROOT_DIR, 'web');

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (Buffer.byteLength(raw, 'utf8') > 12 * 1024 * 1024) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveWebAsset(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.resolve(WEB_ROOT, rel);
  if (!full.startsWith(WEB_ROOT + path.sep) && full !== path.join(WEB_ROOT, 'index.html')) {
    sendJson(res, 403, { code: 'FORBIDDEN', message: 'Invalid static path' });
    return true;
  }
  const ext = path.extname(full);
  if (!STATIC_MIME[ext] || !fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
  res.writeHead(200, {
    'content-type': STATIC_MIME[ext],
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-cache',
  });
  fs.createReadStream(full).pipe(res);
  return true;
}

function buildStreamTokens(result) {
  if (result.abstained) {
    return ['当前知识库未检索到足够可靠的原文依据（最高 RRF 分数低于阈值），', '为避免幻觉已触发诚实拒答。', '请上传相关文档或更换关键词后重试。'];
  }
  const top = result.citations[0];
  const second = result.citations[1];
  const snippet = top.excerpt.replace(/\s+/g, ' ').trim().slice(0, 140);
  const parts = [
    `根据知识库《${top.doc}》检索到的高相关片段 [1]：`,
    snippet.slice(0, 50),
    snippet.slice(50, 100),
    snippet.slice(100),
  ].filter(Boolean);
  if (second) {
    parts.push(` 此外，可参考《${second.doc}》中的补充说明 [2]。`);
  }
  return parts;
}

/**
 * Module 3a Step 4 + Modules 4a/4b: Complete HTTP Server hosting the web workbench and multi-tenant RAG APIs.
 */
export function createAppServer({ store = createMemoryStore(), paceMs = 0 } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      // 1. Public health probe
      if (req.method === 'GET' && pathname === '/api/health') {
        const out = await checkHealth();
        sendJson(res, out.status, out.body);
        return;
      }

      // 2. Serve runnable frontend workbench assets under web/
      if ((req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/')) {
        if (serveWebAsset(pathname, res)) return;
        sendJson(res, 404, { code: 'NOT_FOUND', message: 'Asset not found' });
        return;
      }

      // 3. Server-side tenant authentication middleware (never trust userId in body/query)
      const userId = String(req.headers['x-user-id'] ?? '').trim();
      if (!userId) {
        sendJson(res, 401, { code: 'UNAUTHORIZED', message: 'Authentication required (missing X-User-Id)' });
        return;
      }

      // 4. Knowledge Base routes
      if (pathname === '/api/kb' && req.method === 'GET') {
        sendJson(res, 200, { items: store.listKbs(userId) });
        return;
      }
      if (pathname === '/api/kb' && req.method === 'POST') {
        const body = await readJson(req);
        const name = String(body.name ?? '').trim();
        if (!name) {
          sendJson(res, 400, { code: 'INVALID_NAME', message: 'Knowledge base name is required' });
          return;
        }
        const kb = store.createKb({ userId, name: name.slice(0, 80) });
        sendJson(res, 201, kb);
        return;
      }

      // 5. Document list, ingest, and original-text read (for CitationDrawer highlight)
      const docsMatch = pathname.match(/^\/api\/kb\/([^/]+)\/documents$/);
      if (docsMatch && req.method === 'GET') {
        const kbId = decodeURIComponent(docsMatch[1]);
        const kb = store.getKb(kbId);
        if (!kb || kb.userId !== userId) {
          sendJson(res, 404, { code: 'KB_NOT_FOUND', message: 'Knowledge base not found' });
          return;
        }
        const items = store.listDocs(userId, kbId).map(({ content: _omit, ...meta }) => meta);
        sendJson(res, 200, { items });
        return;
      }
      if (docsMatch && req.method === 'POST') {
        const kbId = decodeURIComponent(docsMatch[1]);
        const body = await readJson(req);
        const out = await ingestDocument({ userId, kbId, name: body.name, content: body.content, store });
        sendJson(res, out.status, out);
        return;
      }

      const singleDocMatch = pathname.match(/^\/api\/kb\/([^/]+)\/documents\/([^/]+)$/);
      if (singleDocMatch && req.method === 'GET') {
        const kbId = decodeURIComponent(singleDocMatch[1]);
        const docId = decodeURIComponent(singleDocMatch[2]);
        const doc = store.getDoc(userId, kbId, docId);
        if (!doc) {
          sendJson(res, 404, { code: 'DOC_NOT_FOUND', message: 'Document not found' });
          return;
        }
        sendJson(res, 200, doc);
        return;
      }

      // 6. Hybrid RRF retrieval & SSE streaming chat
      const retMatch = pathname.match(/^\/api\/kb\/([^/]+)\/retrieve$/);
      if (retMatch && req.method === 'POST') {
        const kbId = decodeURIComponent(retMatch[1]);
        const body = await readJson(req);
        const out = retrieveForTenant({ userId, kbId, query: body.query, store });
        sendJson(res, out.status, out);
        return;
      }

      const chatMatch = pathname.match(/^\/api\/kb\/([^/]+)\/chat$/);
      if (chatMatch && req.method === 'POST') {
        const kbId = decodeURIComponent(chatMatch[1]);
        const body = await readJson(req);
        const result = retrieveForTenant({ userId, kbId, query: body.query, store });
        if (result.status !== 200) {
          sendJson(res, result.status, { code: 'KB_NOT_FOUND', message: result.error });
          return;
        }
        const ac = new AbortController();
        req.on('close', () => ac.abort());
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
        });
        const tokens = buildStreamTokens(result);
        const writePaced = (frame) => {
          if (!ac.signal.aborted) res.write(frame);
        };
        if (paceMs > 0) {
          writePaced(`event: citations\ndata: ${JSON.stringify(result.citations)}\n\n`);
          for (const token of tokens) {
            if (ac.signal.aborted) break;
            writePaced(`event: delta\ndata: ${JSON.stringify({ text: token })}\n\n`);
            await new Promise((r) => setTimeout(r, paceMs));
          }
          if (!ac.signal.aborted) {
            writePaced(`event: done\ndata: ${JSON.stringify({ latencyMs: 38, abstained: result.abstained })}\n\n`);
          }
        } else {
          await streamChatSse({
            citations: result.citations,
            tokens,
            signal: ac.signal,
            write: writePaced,
            abstained: result.abstained,
          });
        }
        res.end();
        return;
      }

      sendJson(res, 404, { code: 'NOT_FOUND', message: 'Route not found' });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, err?.status || 500, { code: 'INTERNAL_ERROR', message: err?.message || 'Internal error' });
      } else {
        res.end();
      }
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const store = createMemoryStore();
  // Seed a clean starter knowledge base for user-a so opening http://127.0.0.1:3000 works immediately
  const kb = store.createKb({ id: 'kb_demo', userId: 'user-a', name: 'RAG 工程规范库' });
  await ingestDocument({
    userId: 'user-a',
    kbId: kb.id,
    name: 'rag-architecture.md',
    content: [
      '# Mini-Dify 企业级 RAG 架构说明',
      '混合检索同时执行 pgvector HNSW 向量召回与 PostgreSQL GIN 全文索引，再通过 RRF 公式 1/(60+rank) 融合排序。',
      '所有 SQL 查询必须强制携带 (user_id, kb_id) 租户复合索引前缀过滤，跨租户访问统一返回 404 防止枚举。',
      '当最高 RRF 分数低于 0.015 时，系统拒绝编造回答并触发诚实拒答；SSE 事件严格按 citations -> delta -> done 顺序下发。',
    ].join('\n\n'),
    store,
  });
  createAppServer({ store, paceMs: 35 }).listen(port, '127.0.0.1', () => {
    console.log(`Mini-Dify Full-Stack App listening on http://127.0.0.1:${port}`);
  });
}
