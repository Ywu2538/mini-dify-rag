import { mergeRrf } from '../rag/rrf.mjs';

export const MIN_RRF_SCORE = 0.015;

function tokenize(text) {
  const lower = String(text ?? '').toLowerCase();
  const latin = lower.match(/[a-z0-9_.-]{2,}/g) ?? [];
  const cjkRuns = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  const cjkBigrams = [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length - 1; i += 1) cjkBigrams.push(run.slice(i, i + 2));
  }
  return [...new Set([...latin, ...cjkBigrams])];
}

function charTrigrams(text) {
  const clean = String(text ?? '').toLowerCase().replace(/\s+/g, '');
  const out = new Set();
  for (let i = 0; i <= clean.length - 2; i += 1) out.add(clean.slice(i, i + 2));
  return out;
}

/** Module 4b Step 2: Strict tenant-isolated hybrid retrieval with low-score honest abstention. */
export function retrieveForTenant({ userId, kbId, query, store, topK = 5 }) {
  const kb = store.getKb(kbId);
  if (!kb || kb.userId !== userId) {
    return { status: 404, abstained: true, citations: [], hits: [], error: 'kb_not_found' };
  }

  const chunks = store.listChunks(userId, kbId);
  if (!chunks.length) {
    return { status: 200, abstained: true, citations: [], hits: [], reason: 'empty_kb' };
  }

  const qTokens = tokenize(query);
  const qGrams = charTrigrams(query);

  const kwScored = chunks
    .map((c) => {
      const hay = c.content.toLowerCase();
      const hits = qTokens.filter((t) => hay.includes(t)).length;
      return { chunk: c, score: hits };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const vecScored = chunks
    .map((c) => {
      const cGrams = charTrigrams(c.content);
      let overlap = 0;
      for (const g of qGrams) if (cGrams.has(g)) overlap += 1;
      const denom = Math.max(1, Math.sqrt(qGrams.size * Math.max(1, cGrams.size)));
      return { chunk: c, score: overlap / denom };
    })
    .filter((x) => x.score >= 0.08)
    .sort((a, b) => b.score - a.score);

  const merged = mergeRrf(
    vecScored.slice(0, 20).map((x) => x.chunk.id),
    kwScored.slice(0, 20).map((x) => x.chunk.id),
    60,
  );

  if (!merged.length || merged[0].score < MIN_RRF_SCORE) {
    return { status: 200, abstained: true, citations: [], hits: [], reason: 'low_confidence' };
  }

  const byId = new Map(chunks.map((c) => [c.id, c]));
  const topHits = merged.slice(0, topK).map((m, idx) => {
    const c = byId.get(m.id);
    return {
      num: idx + 1,
      id: m.id,
      docId: c.docId,
      doc: c.docName,
      charStart: c.charStart,
      charEnd: c.charEnd,
      excerpt: c.content,
      rrf: Number(m.score.toFixed(4)),
    };
  });

  return { status: 200, abstained: false, citations: topHits, hits: topHits };
}

export function formatSseFrame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Module 4b Step 3: SSE frame stream (citations -> delta -> done) with AbortSignal stop-loss. */
export async function streamChatSse({ citations = [], tokens = [], signal, write, latencyMs = 38, abstained = false }) {
  if (signal?.aborted) return { aborted: true, framesSent: 0 };
  let framesSent = 0;
  write(formatSseFrame('citations', citations));
  framesSent += 1;

  for (const text of tokens) {
    if (signal?.aborted) return { aborted: true, framesSent };
    write(formatSseFrame('delta', { text }));
    framesSent += 1;
    await Promise.resolve();
  }

  if (signal?.aborted) return { aborted: true, framesSent };
  write(formatSseFrame('done', { latencyMs, abstained }));
  framesSent += 1;
  return { aborted: false, framesSent };
}
