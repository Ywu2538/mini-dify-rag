#!/usr/bin/env node
/**
 * SuperUnknown Course Pipeline — Black-Box Step & Module Verifier
 * Usage:
 *   node checks/verify.mjs <module-id>                       # Verify all steps of a module
 *   node checks/verify.mjs <module-id> --step=1              # Verify a single progressive step (1..4)
 *   node checks/verify.mjs <module-id> --stack=java --step=1 # Verify Java 21 + Spring Boot 3 stack
 *   node checks/verify.mjs --all [--all-stacks]              # Verify all 12 modules (optionally + Java stack)
 *   node checks/verify.mjs --check-integrity                 # Verify checks/verify.mjs, JavaBlackBoxGrader & .su-verify
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readText(rel) {
  const full = path.join(ROOT, rel);
  assert.ok(fs.existsSync(full), `缺少必需文件：${rel}`);
  return fs.readFileSync(full, 'utf8');
}

async function importFresh(rel) {
  const full = path.join(ROOT, rel);
  assert.ok(fs.existsSync(full), `缺少必需代码文件：${rel}`);
  return import(`${pathToFileURL(full).href}?t=${Date.now()}-${Math.random()}`);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error(`HTTP 请求超时（>${timeoutMs}ms）：${url} —— 请检查 server/index.mjs 对应路由是否忘记调用 res.end()`);
    }
    throw err;
  }
}

async function closeServer(srv) {
  srv.closeAllConnections?.();
  await new Promise((resolve) => srv.close(resolve));
}

function resolveJavaTool(tool) {
  if (process.env.JAVA_HOME) {
    const candidate = path.join(process.env.JAVA_HOME, 'bin', tool);
    if (fs.existsSync(candidate)) return candidate;
  }
  return tool;
}

let compiledJavaDir = null;
function ensureJavaGraderCompiled() {
  if (compiledJavaDir) return compiledJavaDir;
  const javaBase = path.join(ROOT, 'stacks/java/src/main/java/com/superunknown/minidify');
  const sources = [
    path.join(javaBase, 'rag/Chunker.java'),
    path.join(javaBase, 'rag/RrfFusion.java'),
    path.join(javaBase, 'store/InMemoryRagStore.java'),
    path.join(javaBase, 'service/DocumentService.java'),
    path.join(javaBase, 'service/ChatService.java'),
    path.join(ROOT, 'checks/java/JavaBlackBoxGrader.java'),
  ];
  for (const file of sources) {
    assert.ok(fs.existsSync(file), `缺少 Java 栈必需文件：${path.relative(ROOT, file)}`);
  }
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'su-java-grader-'));
  const javac = resolveJavaTool('javac');
  try {
    execFileSync(javac, ['--release', '21', '-encoding', 'UTF-8', '-d', tmpOut, ...sources], {
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (err) {
    fs.rmSync(tmpOut, { recursive: true, force: true });
    if (err?.code === 'ENOENT') {
      throw new Error('未检测到 JDK 21 (javac)，请先在「0. 环境准备」勾选并安装 Java JDK 21');
    }
    const detail = (err?.stderr || err?.stdout || err?.message || '').toString().trim();
    throw new Error(`Java 代码编译失败：\n${detail}`);
  }
  compiledJavaDir = tmpOut;
  process.on('exit', () => {
    try { fs.rmSync(tmpOut, { recursive: true, force: true }); } catch { /* ignore */ }
  });
  return tmpOut;
}

function runJavaStep(moduleId, stepNum) {
  const outDir = ensureJavaGraderCompiled();
  const javaBin = resolveJavaTool('java');
  try {
    execFileSync(javaBin, ['-cp', outDir, 'JavaBlackBoxGrader', moduleId, String(stepNum)], {
      stdio: 'pipe',
      encoding: 'utf8',
      timeout: 15000,
    });
  } catch (err) {
    const detail = (err?.stderr || err?.stdout || err?.message || '').toString().trim();
    throw new Error(detail || `Java 黑盒验收未通过 (${moduleId} --step=${stepNum})`);
  }
}

const JAVA_MODULES = {
  'rag-ingest-api': {
    1: async () => runJavaStep('rag-ingest-api', 1),
    2: async () => runJavaStep('rag-ingest-api', 2),
    3: async () => runJavaStep('rag-ingest-api', 3),
  },
  'hybrid-search-sse-api': {
    1: async () => runJavaStep('hybrid-search-sse-api', 1),
    2: async () => runJavaStep('hybrid-search-sse-api', 2),
    3: async () => runJavaStep('hybrid-search-sse-api', 3),
  },
};

const MODULES = {
  'product-spec': {
    1: async () => {
      const prd = readText('docs/prd.md');
      assert.match(prd, /user_id/i, 'docs/prd.md 需明确按服务端 user_id 做多租户隔离');
      assert.match(prd, /10\s*MB/i, 'docs/prd.md 需写明 10MB 文件大小上限');
      assert.match(prd, /\.md/i, 'docs/prd.md 需写明 .md 格式白名单');
      assert.match(prd, /\.txt/i, 'docs/prd.md 需写明 .txt 格式白名单');
    },
    2: async () => {
      const prd = readText('docs/prd.md');
      for (const kw of ['知识库', '上传', '流式', '引用']) {
        assert.ok(prd.includes(kw), `docs/prd.md 核心用户旅程缺少「${kw}」环节`);
      }
      assert.match(prd, /charStart|原文/i, 'docs/prd.md 需说明点击引用定位原文片段');
    },
    3: async () => {
      const prd = readText('docs/prd.md');
      const edge = readText('docs/edge-cases.md');
      assert.match(prd, /403|404/, 'docs/prd.md 需定下跨租户 403/404 红线');
      assert.match(prd, /Recall@5\s*>=\s*0\.85/i, 'docs/prd.md 需定下 Recall@5 >= 0.85 红线');
      assert.match(edge, /空知识库/, 'docs/edge-cases.md 需覆盖空知识库边界');
      assert.match(edge, /10\s*MB/i, 'docs/edge-cases.md 需覆盖 >10MB 超限文件边界');
      assert.match(edge, /0\.015/, 'docs/edge-cases.md 需覆盖 RRF < 0.015 诚实拒答边界');
    },
  },

  'frontend-design': {
    1: async () => {
      const arch = readText('docs/frontend-arch.md');
      for (const kw of ['AppShell', 'Sidebar', 'ChatCanvas', 'CitationDrawer', 'charStart', 'charEnd', 'min-h-0']) {
        assert.ok(arch.includes(kw), `docs/frontend-arch.md 缺少关键架构约定：${kw}`);
      }
    },
    2: async () => {
      const sm = readText('docs/chat-state-machine.md');
      for (const kw of ['idle', 'streaming', 'aborted', 'error', 'AbortController']) {
        assert.ok(sm.includes(kw), `docs/chat-state-machine.md 缺少状态机要素：${kw}`);
      }
    },
    3: async () => {
      const arch = readText('docs/frontend-arch.md');
      assert.match(arch, /dangerouslySetInnerHTML|innerHTML/, 'docs/frontend-arch.md 需明确禁用 dangerouslySetInnerHTML/innerHTML');
      assert.match(arch, /aria-label/, 'docs/frontend-arch.md 需约定图标按钮 aria-label 无障碍规范');
    },
  },

  'backend-design': {
    1: async () => {
      const arch = readText('docs/backend-arch.md');
      for (const kw of ['Middleware', 'Services', 'RAG', 'Repository']) {
        assert.ok(arch.includes(kw), `docs/backend-arch.md 缺少四层架构关键定义：${kw}`);
      }
      assert.match(arch, /429/, 'docs/backend-arch.md 需定义超限流返回 HTTP 429');
    },
    2: async () => {
      const api = readText('docs/openapi.yaml');
      assert.match(api, /openapi:\s*3\./, 'docs/openapi.yaml 需声明 OpenAPI 3.x');
      for (const p of ['/api/kb:', '/api/kb/{id}/documents:', '/api/kb/{id}/retrieve:', '/api/kb/{id}/chat:']) {
        assert.ok(api.includes(p), `docs/openapi.yaml 缺少核心路径：${p}`);
      }
      assert.ok(!/\/api\/kb\/\{userId\}/i.test(api), '禁止在路径中透传 userId 参数');
    },
    3: async () => {
      const sse = readText('docs/sse-protocol.md');
      for (const kw of ['text/event-stream', 'citations', 'delta', 'done', 'charStart', 'charEnd']) {
        assert.ok(sse.includes(kw), `docs/sse-protocol.md 缺少协议要素：${kw}`);
      }
    },
    4: async () => {
      const api = readText('docs/openapi.yaml');
      const arch = readText('docs/backend-arch.md');
      assert.match(api, /securitySchemes:/, 'docs/openapi.yaml 需声明鉴权 securitySchemes');
      assert.match(api, /403|404/, 'docs/openapi.yaml 需声明跨租户 403/404 响应');
      assert.match(arch, /req\.userId|user_id/i, 'docs/backend-arch.md 需明确由服务端认证中间件注入 user_id');
    },
  },

  'database-design': {
    1: async () => {
      const sql = readText('db/001_init.sql');
      assert.match(sql, /CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+vector/i, 'db/001_init.sql 缺少 pgvector 幂等扩展语句');
      for (const tbl of ['knowledge_bases', 'documents', 'document_chunks']) {
        assert.match(sql, new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+${tbl}`, 'i'), `缺少幂等建表语句：${tbl}`);
      }
      assert.match(sql, /ON\s+DELETE\s+CASCADE/i, '外键需启用 ON DELETE CASCADE');
      assert.match(sql, /UNIQUE\s*\(\s*user_id\s*,\s*kb_id\s*,\s*content_sha256\s*\)/i, 'documents 缺少 (user_id, kb_id, content_sha256) 唯一约束');
    },
    2: async () => {
      const sql = readText('db/001_init.sql');
      assert.match(sql, /char_start\s+int\s+NOT\s+NULL/i, 'document_chunks 缺少 char_start 列');
      assert.match(sql, /char_end\s+int\s+NOT\s+NULL/i, 'document_chunks 缺少 char_end 列');
      assert.match(sql, /embedding\s+vector\(1536\)/i, 'document_chunks 缺少 embedding vector(1536) 列');
      assert.match(sql, /GENERATED\s+ALWAYS\s+AS[\s\S]*to_tsvector[\s\S]*STORED/i, 'document_chunks 缺少 STORED tsvector 生成列');
    },
    3: async () => {
      const sql = readText('db/001_init.sql');
      const doc = readText('docs/db-indexes.md');
      assert.match(sql, /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+\w+\s+ON\s+document_chunks\s*\(\s*user_id\s*,\s*kb_id\s*\)/i, '缺少 (user_id, kb_id) 租户复合索引');
      assert.match(sql, /USING\s+hnsw\s*\(\s*embedding\s+vector_cosine_ops\s*\)/i, '缺少 HNSW 向量索引');
      assert.match(sql, /USING\s+gin\s*\(\s*tsv\s*\)/i, '缺少 GIN 全文索引');
      assert.match(doc, /HNSW/i, 'docs/db-indexes.md 缺少 HNSW 索引说明');
      assert.match(doc, /GIN/i, 'docs/db-indexes.md 缺少 GIN 索引说明');
    },
  },

  'dev-bootstrap': {
    1: async () => {
      const compose = readText('compose.yaml');
      assert.match(compose, /pgvector\/pgvector:pg17/, 'compose.yaml 必须使用 pgvector/pgvector:pg17 镜像');
      assert.match(compose, /001_init\.sql/, 'compose.yaml 需挂载 db/001_init.sql');
      assert.match(compose, /pg_isready/, 'compose.yaml 需配置 pg_isready healthcheck');
    },
    2: async () => {
      const { checkHealth } = await importFresh('server/health.mjs');
      let probedSql = '';
      const okRes = await checkHealth(async (sql) => { probedSql = sql; return { rows: [{ ok: 1 }] }; });
      assert.match(probedSql, /SELECT\s+1/i, 'checkHealth 必须真实执行 SELECT 1');
      assert.equal(okRes.status, 200, '数据库健康时必须返回 200');
      assert.equal(okRes.body.ok, true);

      const failRes = await checkHealth(async () => { throw new Error('ECONNREFUSED'); });
      assert.equal(failRes.status, 503, '数据库不可达时必须返回 503 而非 200');
      assert.equal(failRes.body.ok, false);
    },
    3: async () => {
      const envExample = readText('.env.example');
      assert.match(envExample, /DATABASE_URL=/, '.env.example 缺少 DATABASE_URL');
      assert.match(envExample, /MOCK_LLM=true/, '.env.example 需默认开启 MOCK_LLM=true');
      assert.ok(!/sk-[A-Za-z0-9]{16,}/.test(envExample), '.env.example 严禁包含真实 API Key');
      const { checkHealth } = await importFresh('server/health.mjs');
      const res = await checkHealth(async () => ({ rows: [1] }));
      assert.equal(typeof res.body.mockLlm, 'boolean', 'checkHealth 响应体需包含 mockLlm 状态');
    },
    4: async () => {
      const { createAppServer } = await importFresh('server/index.mjs');
      assert.equal(typeof createAppServer, 'function', 'server/index.mjs 必须导出 createAppServer()');
      const srv = createAppServer();
      await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
      const { port } = srv.address();
      const base = `http://127.0.0.1:${port}`;
      try {
        const health = await fetchWithTimeout(`${base}/api/health`);
        assert.equal(health.status, 200, 'GET /api/health 必须返回 200');
        const unauth = await fetchWithTimeout(`${base}/api/kb`);
        assert.equal(unauth.status, 401, '缺少 X-User-Id 请求 /api/kb 必须返回 401');
        const created = await fetchWithTimeout(`${base}/api/kb`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-user-id': 'u-boot' },
          body: JSON.stringify({ name: 'Bootstrap KB' }),
        });
        assert.equal(created.status, 201, 'POST /api/kb 应返回 201');
        const list = await fetchWithTimeout(`${base}/api/kb`, { headers: { 'x-user-id': 'u-boot' } });
        assert.equal(list.status, 200);
        const listJson = await list.json();
        assert.ok(Array.isArray(listJson.items) && listJson.items.length === 1, 'GET /api/kb 应返回当前租户已创建的知识库');
        const otherList = await fetchWithTimeout(`${base}/api/kb`, { headers: { 'x-user-id': 'u-other' } });
        const otherJson = await otherList.json();
        assert.equal(otherJson.items.length, 0, '其他租户不应看到 u-boot 的知识库');
      } finally {
        await closeServer(srv);
      }
    },
  },

  'fe-bootstrap': {
    1: async () => {
      const html = readText('web/index.html');
      for (const id of ['kb-sidebar', 'chat-stage', 'citation-drawer', 'chat-form']) {
        assert.ok(html.includes(id), `web/index.html 缺少语义化工作台容器：#${id}`);
      }
      assert.match(html, /<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["']\/app\.mjs["'])[^>]*>/i, 'web/index.html 需以 ES Module 方式加载 /app.mjs');
      assert.match(html, /aria-label=/, 'web/index.html 需包含无障碍 aria-label 标注');
      assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'web/index.html 禁止内联 <script>（保持 CSP 安全）');
      assert.ok(!/\sonclick=/i.test(html), 'web/index.html 禁止内联 onclick 事件');
    },
    2: async () => {
      const css = readText('web/styles.css');
      assert.match(css, /grid-template-columns/, 'web/styles.css 需定义桌面端三栏 Grid 布局');
      assert.match(css, /min-height:\s*0/, 'web/styles.css 需设置 min-height: 0 防止底部输入框被裁切');
      assert.match(css, /@media\s*\(/, 'web/styles.css 需包含移动端响应式断点');
    },
    3: async () => {
      const { createApiClient } = await importFresh('web/lib/api.mjs');
      assert.equal(typeof createApiClient, 'function', 'web/lib/api.mjs 必须导出 createApiClient');
      const seen = [];
      const client = createApiClient({
        baseUrl: 'http://mock.local',
        getUserId: () => 'tenant-42',
        fetchImpl: async (url, opts) => {
          seen.push({ url, opts });
          if (url.endsWith('/chat')) {
            return { ok: true, status: 200, body: new ReadableStream({ start(c) { c.close(); } }) };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, items: [] }) };
        },
      });
      await client.listKbs();
      await client.uploadDocument('kb_1', { name: 'a.md', content: 'hi' });
      await client.getDocument('kb_1', 'doc_1');
      const ac = new AbortController();
      await client.openChatStream('kb_1', 'RRF?', ac.signal);
      assert.equal(seen.length, 4);
      assert.ok(seen.every((r) => r.opts.headers['X-User-Id'] === 'tenant-42'), '每个请求都必须透传 X-User-Id 租户请求头');
      assert.equal(seen[3].opts.signal, ac.signal, 'openChatStream 必须将 AbortSignal 传给 fetch');
    },
  },

  'rag-ingest-api': {
    1: async () => {
      const { splitChunks } = await importFresh('server/rag/chunker.mjs');
      assert.deepEqual(splitChunks(''), [], '空字符串应返回空数组');
      const sample = '混合检索先执行 pgvector 语义向量召回，再结合 PostgreSQL 全文索引通过 RRF 融合排序。'.repeat(12);
      const chunks = splitChunks(sample, 100, 20);
      assert.ok(chunks.length >= 5, '应产生多个重叠分块');
      for (const c of chunks) {
        assert.equal(sample.slice(c.charStart, c.charEnd), c.content, 'text.slice(charStart, charEnd) 必须严格等于 content');
      }
      assert.equal(chunks[1].charStart, 80, '滑窗步长应为 size - overlap = 80');
      const edge = splitChunks('abcdef', 4, 99);
      assert.ok(edge.length > 0, 'overlap >= size 时不能死循环');
    },
    2: async () => {
      const { createMemoryStore } = await importFresh('server/store/memory-store.mjs');
      const { ingestDocument } = await importFresh('server/routes/documents.mjs');
      const store = createMemoryStore();
      store.createKb({ id: 'kb-1', userId: 'u1', name: 'U1' });
      store.createKb({ id: 'kb-2', userId: 'u2', name: 'U2' });

      const first = await ingestDocument({ userId: 'u1', kbId: 'kb-1', name: 'a.md', content: 'same content body', store });
      assert.equal(first.status, 201);
      assert.equal(first.deduplicated, false);

      const dup = await ingestDocument({ userId: 'u1', kbId: 'kb-1', name: 'renamed.md', content: 'same content body', store });
      assert.equal(dup.deduplicated, true, '同租户同知识库重复内容必须幂等去重');
      assert.equal(store.listDocs('u1', 'kb-1').length, 1);

      const otherTenant = await ingestDocument({ userId: 'u2', kbId: 'kb-2', name: 'a.md', content: 'same content body', store });
      assert.equal(otherTenant.deduplicated, false, '不同租户上传相同内容不能互相冲突');
    },
    3: async () => {
      const { createMemoryStore } = await importFresh('server/store/memory-store.mjs');
      const { ingestDocument } = await importFresh('server/routes/documents.mjs');
      const store = createMemoryStore();
      store.createKb({ id: 'kb-tx', userId: 'u1', name: 'TX' });
      let seen = 0;
      await assert.rejects(
        () => ingestDocument({
          userId: 'u1',
          kbId: 'kb-tx',
          name: 'big.md',
          content: '测试单事务原子回滚。'.repeat(60),
          store,
          onInsertChunk: async () => {
            seen += 1;
            if (seen === 2) throw new Error('simulated chunk failure');
          },
        }),
        /simulated chunk failure/,
      );
      assert.equal(store.listDocs('u1', 'kb-tx').length, 0, '事务失败后不得残留孤儿 document 记录');
      assert.equal(store.listChunks('u1', 'kb-tx').length, 0, '事务失败后不得残留部分 chunks');
    },
  },

  'hybrid-search-sse-api': {
    1: async () => {
      const { mergeRrf } = await importFresh('server/rag/rrf.mjs');
      const ranked = mergeRrf(['c1', 'c2', 'c3'], ['c2', 'c4'], 60);
      assert.equal(ranked[0].id, 'c2', '同时被向量和全文命中的 c2 应排第一');
      assert.ok(Math.abs(ranked[0].score - (1 / 62 + 1 / 61)) < 1e-9, 'RRF 必须使用 1-based 排名：1/(60+rank)');
      assert.ok(ranked[0].score > ranked[1].score, '结果必须按 RRF 分数降序排列');
    },
    2: async () => {
      const { createMemoryStore } = await importFresh('server/store/memory-store.mjs');
      const { ingestDocument } = await importFresh('server/routes/documents.mjs');
      const { retrieveForTenant } = await importFresh('server/routes/chat.mjs');
      const store = createMemoryStore();
      store.createKb({ id: 'kb-a', userId: 'u-a', name: 'A' });
      await ingestDocument({ userId: 'u-a', kbId: 'kb-a', name: 'spec.md', content: 'RRF 融合公式 k=60 合并向量与全文检索。', store });

      const cross = retrieveForTenant({ userId: 'u-b', kbId: 'kb-a', query: 'RRF', store });
      assert.ok([403, 404].includes(cross.status), '跨租户检索必须返回 403 或 404');
      assert.equal(cross.citations.length, 0);

      const unrelated = retrieveForTenant({ userId: 'u-a', kbId: 'kb-a', query: '今天杭州西湖天气如何', store });
      assert.equal(unrelated.abstained, true, '低分无命中必须诚实拒答');
      assert.deepEqual(unrelated.citations, [], '诚实拒答不得编造 citations');
    },
    3: async () => {
      const { streamChatSse } = await importFresh('server/routes/chat.mjs');
      const frames = [];
      await streamChatSse({
        citations: [{ num: 1, doc: 'rag.md', charStart: 0, charEnd: 12 }],
        tokens: ['你好', '世界'],
        write: (f) => frames.push(f),
      });
      assert.ok(frames[0].startsWith('event: citations\n'), '首帧必须为 event: citations');
      assert.ok(frames[1].startsWith('event: delta\n'), '中间帧必须为 event: delta');
      assert.ok(frames.at(-1).startsWith('event: done\n'), '末帧必须为 event: done');
      assert.ok(frames.every((f) => f.endsWith('\n\n')), '每帧必须以 \\n\\n 结束');

      const ac = new AbortController();
      const partial = [];
      const stopRes = await streamChatSse({
        citations: [{ num: 1, doc: 'rag.md', charStart: 0, charEnd: 12 }],
        tokens: ['A', 'B', 'C'],
        signal: ac.signal,
        write: (f) => {
          partial.push(f);
          if (partial.length === 2) ac.abort();
        },
      });
      assert.equal(stopRes.aborted, true, 'AbortSignal 触发时应立即中止推流');
      assert.ok(!partial.some((f) => f.startsWith('event: done')), '中止后不应再发送 done 帧');
    },
  },

  'frontend-chat-app': {
    1: async () => {
      const { readSse } = await importFresh('web/lib/sse.mjs');
      const fullPayload = new TextEncoder().encode(
        'event: citations\ndata: [{"num":1,"doc":"rag.md"}]\n\nevent: delta\ndata: {"text":"中文融合检索 [1]"}\n\nevent: done\ndata: {"latencyMs":12}\n\n',
      );
      // Deliberately split right in the middle of a 3-byte UTF-8 Chinese character ("中")
      const splitIndex = fullPayload.indexOf(0xe4) + 1;
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(fullPayload.slice(0, splitIndex));
          controller.enqueue(fullPayload.slice(splitIndex, splitIndex + 9));
          controller.enqueue(fullPayload.slice(splitIndex + 9));
          controller.close();
        },
      });
      const events = [];
      for await (const ev of readSse(stream)) events.push(ev);
      assert.equal(events.length, 3, '跨包切分后应完整还原 3 条 SSE 帧');
      assert.equal(events[1].data.text, '中文融合检索 [1]', 'UTF-8 中文多字节跨 chunk 解码不得出现乱码');
    },
    2: async () => {
      const { createChatStreamController } = await importFresh('web/lib/sse.mjs');
      const ctrl = createChatStreamController();
      const snapshot = await ctrl.run(async () => new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('event: delta\ndata: {"text":"已生成一半"}\n\n'));
          setTimeout(() => {
            ctrl.stop();
            c.enqueue(new TextEncoder().encode('event: delta\ndata: {"text":"不该再拼入"}\n\n'));
            c.close();
          }, 5);
        },
      }));
      assert.equal(snapshot.state, 'aborted', '主动停止应进入 aborted 状态而非 error');
      assert.equal(snapshot.text, '已生成一半', '主动停止必须完整保留已输出文本');
    },
    3: async () => {
      const drawerSrc = readText('web/components/CitationDrawer.tsx');
      const codeOnly = drawerSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(codeOnly), 'CitationDrawer 严禁使用 dangerouslySetInnerHTML/innerHTML');
      assert.match(drawerSrc, /<mark>/, 'CitationDrawer 应使用 <mark> 安全包裹高亮文本');
      const { splitHighlight } = await importFresh('web/lib/highlight.mjs');
      const res = splitHighlight('Hello <script>x</script> World', 6, 24);
      assert.equal(res.before, 'Hello ');
      assert.equal(res.match, '<script>x</script>');
      assert.equal(res.after, ' World');
      const clamped = splitHighlight('abc', -5, 999);
      assert.equal(clamped.match, 'abc', '越界坐标应安全钳位不崩溃');
    },
    4: async () => {
      const appSrc = readText('web/app.mjs');
      const codeOnly = appSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      assert.ok(!/\.\s*innerHTML\b|\bdangerouslySetInnerHTML\b/.test(codeOnly), 'web/app.mjs 严禁使用 innerHTML / dangerouslySetInnerHTML');
      const { mountWorkbench } = await importFresh('web/app.mjs');
      assert.equal(typeof mountWorkbench, 'function', 'web/app.mjs 必须导出 mountWorkbench');

      const { createAppServer } = await importFresh('server/index.mjs');
      const srv = createAppServer();
      await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
      const { port } = srv.address();
      const base = `http://127.0.0.1:${port}`;
      try {
        const home = await fetchWithTimeout(`${base}/`);
        assert.equal(home.status, 200, 'GET / 必须返回前端工作台 HTML（不能 404）');
        assert.match(await home.text(), /id="chat-form"/);
        const appJs = await fetchWithTimeout(`${base}/app.mjs`);
        assert.equal(appJs.status, 200, 'GET /app.mjs 必须返回可执行前端脚本');

        const kbRes = await fetchWithTimeout(`${base}/api/kb`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-user-id': 'u-e2e' },
          body: JSON.stringify({ name: 'Fullstack KB' }),
        });
        const kb = await kbRes.json();
        const upRes = await fetchWithTimeout(`${base}/api/kb/${kb.id}/documents`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-user-id': 'u-e2e' },
          body: JSON.stringify({ name: 'guide.md', content: 'RRF 混合检索通过 1/(60+rank) 融合 pgvector 与全文检索。' }),
        });
        const up = await upRes.json();
        assert.equal(upRes.status, 201);
        const docRes = await fetchWithTimeout(`${base}/api/kb/${kb.id}/documents/${up.docId}`, { headers: { 'x-user-id': 'u-e2e' } });
        assert.equal(docRes.status, 200, 'GET /api/kb/:id/documents/:docId 必须返回原文供引用高亮');
        const docJson = await docRes.json();
        assert.match(docJson.content, /pgvector/);

        const chatRes = await fetchWithTimeout(`${base}/api/kb/${kb.id}/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-user-id': 'u-e2e' },
          body: JSON.stringify({ query: 'RRF 混合检索怎么融合 pgvector？' }),
        });
        assert.equal(chatRes.status, 200);
        assert.match(String(chatRes.headers.get('content-type')), /text\/event-stream/);
        const sseText = await chatRes.text();
        assert.match(sseText, /event: citations/);
        assert.match(sseText, /event: delta/);
        assert.match(sseText, /event: done/);
      } finally {
        await closeServer(srv);
      }
    },
  },

  'e2e-security': {
    1: async () => {
      const src = readText('tests/e2e-security.test.mjs');
      assert.match(src, /Step 1/i, 'tests/e2e-security.test.mjs 需包含名称以 "Step 1" 开头的跨租户测试用例');
      assert.match(src, /403|404/, '需包含跨租户 403/404 断言');
      assert.match(src, /user-b/i, '需构造双租户越权访问用例');
      execFileSync(process.execPath, ['--test', '--test-name-pattern=Step 1', path.join(ROOT, 'tests/e2e-security.test.mjs')], { stdio: 'pipe' });
    },
    2: async () => {
      const src = readText('tests/e2e-security.test.mjs');
      assert.match(src, /Step 2/i, 'tests/e2e-security.test.mjs 需包含名称以 "Step 2" 开头的边界拒绝测试用例');
      assert.match(src, /MAX_DOC_BYTES|10\s*\*\s*1024/, '需在内存构造 >10MB 超限样本');
      assert.match(src, /\.exe/i, '需验证非法后缀拒绝');
      execFileSync(process.execPath, ['--test', '--test-name-pattern=Step 2', path.join(ROOT, 'tests/e2e-security.test.mjs')], { stdio: 'pipe' });
    },
    3: async () => {
      execFileSync(process.execPath, ['--test', path.join(ROOT, 'tests/e2e-security.test.mjs')], { stdio: 'pipe' });
    },
  },

  'rag-evaluation': {
    1: async () => {
      const ds = JSON.parse(readText('eval/dataset.json'));
      assert.ok(Array.isArray(ds.cases) && ds.cases.length >= 20, 'eval/dataset.json 至少包含 20 道评测题');
      const negs = ds.cases.filter((c) => c.shouldAbstain === true);
      assert.ok(negs.length >= 3, 'eval/dataset.json 至少包含 3 道应诚实拒答负样本');
      const pos = ds.cases.filter((c) => !c.shouldAbstain);
      assert.ok(pos.every((c) => typeof c.expectedDoc === 'string' && c.expectedDoc.length > 0), '正样本必须标注 expectedDoc');
    },
    2: async () => {
      const src = readText('eval/run-eval.mjs');
      assert.match(src, /mergeRrf/, 'eval/run-eval.mjs 必须真实调用 mergeRrf 而非硬编码指标');
      const { evaluateDataset } = await importFresh('eval/run-eval.mjs');
      const report = evaluateDataset();
      assert.ok(report.hybridRecallAt5 >= report.vectorRecallAt5, 'RRF 混合检索 Recall@5 应不低于纯向量基线');
    },
    3: async () => {
      const { evaluateDataset, MIN_RECALL_AT_5, MIN_ABSTAIN_ACC } = await importFresh('eval/run-eval.mjs');
      const report = evaluateDataset();
      assert.ok(report.hybridRecallAt5 >= MIN_RECALL_AT_5, `Recall@5 (${report.hybridRecallAt5}) 未达标 >= ${MIN_RECALL_AT_5}`);
      assert.ok(report.abstainAcc >= MIN_ABSTAIN_ACC, `拒答准确率 (${report.abstainAcc}) 未达标 >= ${MIN_ABSTAIN_ACC}`);
      execFileSync(process.execPath, [path.join(ROOT, 'eval/run-eval.mjs')], { stdio: 'pipe' });
    },
  },

  'docker-cicd-release': {
    1: async () => {
      const df = readText('Dockerfile');
      assert.match(df, /FROM\s+.*\s+AS\s+builder/i, 'Dockerfile 需包含 builder 构建阶段');
      assert.match(df, /FROM\s+.*\s+AS\s+runtime/i, 'Dockerfile 需包含 runtime 运行阶段');
      assert.match(df, /COPY\s+--from=builder/i, 'runtime 阶段需从 builder 复制产物');
      assert.match(df, /USER\s+node/i, '生产镜像必须切到非 root 用户 USER node');
      assert.match(df, /HEALTHCHECK[\s\S]*\/api\/health/i, 'Dockerfile 需配置 /api/health HEALTHCHECK');
    },
    2: async () => {
      const ci = readText('.github/workflows/ci.yml');
      assert.match(ci, /(^|\n)\s*on:\s*\[[^\]]*\bpush\b|(^|\n)\s+push\s*:|-\s*push\b/, 'ci.yml 需配置 push 触发');
      assert.match(ci, /(^|\n)\s*on:\s*\[[^\]]*\bpull_request\b|(^|\n)\s+pull_request\s*:|-\s*pull_request\b/, 'ci.yml 需配置 pull_request 触发');
      assert.match(ci, /e2e-security\.test\.mjs/, 'ci.yml 需执行越权安全测试');
      assert.match(ci, /run-eval\.mjs/, 'ci.yml 需执行 RAG 召回率门禁');
      assert.match(ci, /docker\s+build/, 'ci.yml 需验证 docker build');
      assert.ok(!/continue-on-error:\s*true/i.test(ci), '严禁对安全/评测门禁开启 continue-on-error: true');
    },
    3: async () => {
      const deploy = readText('docs/deploy.md');
      assert.match(deploy, /docker\s+compose/i, 'docs/deploy.md 需包含 docker compose 启动命令');
      assert.match(deploy, /\/api\/health/, 'docs/deploy.md 需包含 /api/health 烟雾检查');
      assert.match(deploy, /回滚/, 'docs/deploy.md 需包含按镜像 Tag 快速回滚步骤');
    },
  },
};

function checkIntegrity() {
  const manifestPath = path.join(ROOT, 'checks/manifest.json');
  assert.ok(fs.existsSync(manifestPath), '缺少防篡改指纹 checks/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const actualHash = createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'checks/verify.mjs'))).digest('hex');
  assert.equal(actualHash, manifest.verifySha256, '检测到 checks/verify.mjs 被修改！请恢复官方验收脚本');

  const javaGraderPath = path.join(ROOT, 'checks/java/JavaBlackBoxGrader.java');
  if (manifest.javaGraderSha256) {
    assert.ok(fs.existsSync(javaGraderPath), '缺少 Java 黑盒验收脚本 checks/java/JavaBlackBoxGrader.java');
    const actualJavaHash = createHash('sha256').update(fs.readFileSync(javaGraderPath)).digest('hex');
    assert.equal(actualJavaHash, manifest.javaGraderSha256, '检测到 checks/java/JavaBlackBoxGrader.java 被修改！请恢复官方验收脚本');
  }

  const verifyFile = path.join(ROOT, '.su-verify');
  if (fs.existsSync(verifyFile)) {
    const token = fs.readFileSync(verifyFile, 'utf8').trim();
    assert.match(token, /^SU-[2-9A-HJ-NP-Z]{6}$/, `.su-verify 格式非法（收到 "${token}"），期望 SU-XXXXXX`);
    console.log(`✔ [PASS] checks/ 防篡改指纹完整，.su-verify 归属校验码格式有效 (${token})`);
  } else {
    console.log('✔ [PASS] checks/ 防篡改指纹完整（本地尚未写入 .su-verify）');
  }
}

const STEP_TARGET_FILES = {
  'product-spec': { 1: 'docs/prd.md', 2: 'docs/prd.md', 3: 'docs/edge-cases.md' },
  'frontend-design': { 1: 'docs/frontend-arch.md', 2: 'docs/chat-state-machine.md', 3: 'docs/frontend-arch.md' },
  'backend-design': { 1: 'docs/backend-arch.md', 2: 'docs/openapi.yaml', 3: 'docs/sse-protocol.md', 4: 'docs/openapi.yaml' },
  'database-design': { 1: 'db/001_init.sql', 2: 'db/001_init.sql', 3: 'docs/db-indexes.md' },
  'dev-bootstrap': { 1: 'compose.yaml', 2: 'server/health.mjs', 3: '.env.example', 4: 'server/index.mjs' },
  'fe-bootstrap': { 1: 'web/index.html', 2: 'web/styles.css', 3: 'web/lib/api.mjs' },
  'rag-ingest-api': { 1: 'server/rag/chunker.mjs', 2: 'server/routes/documents.mjs', 3: 'server/routes/documents.mjs' },
  'rag-ingest-api:java': {
    1: 'stacks/java/src/main/java/com/superunknown/minidify/rag/Chunker.java',
    2: 'stacks/java/src/main/java/com/superunknown/minidify/service/DocumentService.java',
    3: 'stacks/java/src/main/java/com/superunknown/minidify/service/DocumentService.java',
  },
  'hybrid-search-sse-api': { 1: 'server/rag/rrf.mjs', 2: 'server/routes/chat.mjs', 3: 'server/routes/chat.mjs' },
  'hybrid-search-sse-api:java': {
    1: 'stacks/java/src/main/java/com/superunknown/minidify/rag/RrfFusion.java',
    2: 'stacks/java/src/main/java/com/superunknown/minidify/service/ChatService.java',
    3: 'stacks/java/src/main/java/com/superunknown/minidify/service/ChatService.java',
  },
  'frontend-chat-app': { 1: 'web/lib/sse.mjs', 2: 'web/lib/sse.mjs', 3: 'web/components/CitationDrawer.tsx', 4: 'web/app.mjs' },
  'e2e-security': { 1: 'tests/e2e-security.test.mjs', 2: 'tests/e2e-security.test.mjs', 3: 'tests/e2e-security.test.mjs' },
  'rag-evaluation': { 1: 'eval/dataset.json', 2: 'eval/run-eval.mjs', 3: 'eval/run-eval.mjs' },
  'docker-cicd-release': { 1: 'Dockerfile', 2: '.github/workflows/ci.yml', 3: 'docs/deploy.md' },
};

function resolveTargetFile(moduleId, stepNum, useJava) {
  const key = useJava ? `${moduleId}:java` : moduleId;
  return STEP_TARGET_FILES[key]?.[stepNum] ?? STEP_TARGET_FILES[moduleId]?.[stepNum] ?? 'README.md';
}

function summarizeErrorReason(err) {
  const raw = (err instanceof Error ? err.message : String(err)).trim();
  const firstLine = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '验收断言未通过';
  return firstLine.length > 260 ? `${firstLine.slice(0, 257)}...` : firstLine;
}

function escapeWorkflowCommandValue(value) {
  return String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function emitFailureDiagnostic(moduleId, stepNum, useJava, err) {
  const stack = useJava ? 'java' : 'ts';
  const suffix = useJava ? ' [--stack=java]' : '';
  const targetFile = resolveTargetFile(moduleId, stepNum, useJava);
  const reason = summarizeErrorReason(err);
  const reproCmd = useJava
    ? `node checks/verify.mjs ${moduleId} --stack=java --step=${stepNum}`
    : `node checks/verify.mjs ${moduleId} --step=${stepNum}`;

  console.error(`✘ [FAIL] ${moduleId}${suffix} --step=${stepNum}: ${reason}`);
  console.error(`   ↳ 建议检查文件：${targetFile}`);
  console.error(`   ↳ 本地单步复现：${reproCmd}`);

  if (process.env.GITHUB_ACTIONS === 'true') {
    const title = `SU_FAIL|${moduleId}|step=${stepNum}|${stack}`;
    console.log(`::error file=${targetFile},title=${title}::${escapeWorkflowCommandValue(reason)}`);
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      const md = [
        `### ❌ ${moduleId}${useJava ? ' (Java)' : ''} 第 ${stepNum} 步验收未通过`,
        '',
        `- **建议检查文件**：\`${targetFile}\``,
        `- **失败原因**：${reason}`,
        `- **本地单步复现**：\`${reproCmd}\``,
        '',
      ].join('\n');
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md, 'utf8');
    } catch { /* ignore summary write failures */ }
  }
}

async function runModule(moduleId, stepArg, stackArg = 'ts') {
  const useJava = stackArg === 'java' && Boolean(JAVA_MODULES[moduleId]);
  const mod = useJava ? JAVA_MODULES[moduleId] : MODULES[moduleId];
  if (!mod) {
    console.error(`未知模块 ID: "${moduleId}"。支持：${Object.keys(MODULES).join(', ')}`);
    process.exit(1);
  }
  const suffix = useJava ? ' [--stack=java]' : '';
  const stepsToRun = stepArg ? [Number(stepArg)] : Object.keys(mod).map(Number).sort((a, b) => a - b);
  for (const s of stepsToRun) {
    if (!mod[s]) {
      console.error(`模块 ${moduleId} 不存在 step ${s}`);
      process.exit(1);
    }
    try {
      await mod[s]();
      console.log(`✔ [PASS] ${moduleId}${suffix} --step=${s}`);
    } catch (err) {
      emitFailureDiagnostic(moduleId, s, useJava, err);
      process.exit(1);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check-integrity')) {
    checkIntegrity();
    return;
  }
  const stackFlag = (args.find((a) => a.startsWith('--stack='))?.split('=')[1] ?? 'ts').toLowerCase();
  if (args.includes('--all')) {
    let totalSteps = 0;
    for (const id of Object.keys(MODULES)) {
      await runModule(id, null, stackFlag);
      const active = (stackFlag === 'java' && JAVA_MODULES[id]) ? JAVA_MODULES[id] : MODULES[id];
      totalSteps += Object.keys(active).length;
    }
    if (args.includes('--all-stacks')) {
      for (const id of Object.keys(JAVA_MODULES)) {
        await runModule(id, null, 'java');
        totalSteps += Object.keys(JAVA_MODULES[id]).length;
      }
    }
    console.log(`\n🎉 ALL ${Object.keys(MODULES).length} MODULES (${totalSteps} STEPS) PASSED!`);
    return;
  }
  const moduleId = args.find((a) => !a.startsWith('--'));
  const stepFlag = args.find((a) => a.startsWith('--step='))?.split('=')[1] ?? null;
  if (!moduleId) {
    console.error('用法：node checks/verify.mjs <module-id> [--step=1..4] [--stack=ts|java] | --all [--all-stacks] | --check-integrity');
    process.exit(1);
  }
  await runModule(moduleId, stepFlag, stackFlag);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
