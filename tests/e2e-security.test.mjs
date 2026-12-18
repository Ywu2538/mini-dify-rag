import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../server/store/memory-store.mjs';
import { ingestDocument, MAX_DOC_BYTES } from '../server/routes/documents.mjs';
import { retrieveForTenant, streamChatSse } from '../server/routes/chat.mjs';
import { splitHighlight } from '../web/lib/highlight.mjs';

test('Step 1: User B cannot retrieve or upload into User A knowledge base (IDOR blocked)', async () => {
  const store = createMemoryStore();
  const kbA = store.createKb({ id: 'kb-a', userId: 'user-a', name: 'Tenant A Secret KB' });
  await ingestDocument({
    userId: 'user-a',
    kbId: kbA.id,
    name: 'secret.md',
    content: '机密内部代号 ALPHA-9921 仅限用户 A 访问，不可跨租户泄露。',
    store,
  });

  const stolen = retrieveForTenant({ userId: 'user-b', kbId: kbA.id, query: 'ALPHA-9921', store });
  assert.ok([403, 404].includes(stolen.status));
  assert.equal(stolen.citations.length, 0);
  assert.ok(!JSON.stringify(stolen).includes('ALPHA-9921'));

  const hijackUpload = await ingestDocument({
    userId: 'user-b',
    kbId: kbA.id,
    name: 'evil.md',
    content: 'unauthorized write',
    store,
  });
  assert.ok([403, 404].includes(hijackUpload.status));
});

test('Step 2: Reject oversized (>10MB) file, illegal suffix (.exe), and empty KB abstains honestly', async () => {
  const store = createMemoryStore();
  const kb = store.createKb({ id: 'kb-empty', userId: 'user-a', name: 'Empty KB' });

  const badExt = await ingestDocument({ userId: 'user-a', kbId: kb.id, name: 'payload.exe', content: 'binary', store });
  assert.equal(badExt.status, 400);

  const huge = await ingestDocument({
    userId: 'user-a',
    kbId: kb.id,
    name: 'huge.md',
    content: 'a'.repeat(MAX_DOC_BYTES + 1),
    store,
  });
  assert.equal(huge.status, 400);

  const emptyAns = retrieveForTenant({ userId: 'user-a', kbId: kb.id, query: '什么是 RRF？', store });
  assert.equal(emptyAns.status, 200);
  assert.equal(emptyAns.abstained, true);
  assert.deepEqual(emptyAns.citations, []);
});

test('Step 3: XSS payload remains plain text in highlight slicing & SSE stops immediately on AbortController', async () => {
  const xssDoc = '前置说明 <script>alert(1)</script> 命中段落后文';
  const sliced = splitHighlight(xssDoc, 5, 30);
  assert.equal(sliced.before + sliced.match + sliced.after, xssDoc);
  assert.equal(sliced.match, '<script>alert(1)</script>');

  const ac = new AbortController();
  const frames = [];
  const res = await streamChatSse({
    citations: [{ num: 1, doc: 'rag.md', charStart: 0, charEnd: 10 }],
    tokens: ['第一段', '第二段', '第三段'],
    signal: ac.signal,
    write(frame) {
      frames.push(frame);
      if (frames.length === 2) ac.abort();
    },
  });
  assert.equal(res.aborted, true);
  assert.equal(frames.length, 2);
  assert.ok(!frames.some((f) => f.startsWith('event: done')));
});
