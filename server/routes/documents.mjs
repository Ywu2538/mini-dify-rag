import { createHash, randomUUID } from 'node:crypto';
import { splitChunks } from '../rag/chunker.mjs';

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXT = /\.(md|txt)$/i;

/** Module 4a Steps 2 & 3: Idempotent SHA-256 deduplication + atomic transactional chunk ingest. */
export async function ingestDocument({ userId, kbId, name, content, store, onInsertChunk }) {
  if (!userId || !kbId) return { status: 400, error: 'missing_tenant_or_kb' };
  const kb = store.getKb(kbId);
  if (!kb || kb.userId !== userId) return { status: 404, error: 'kb_not_found' };
  if (!ALLOWED_EXT.test(String(name ?? ''))) return { status: 400, error: 'unsupported_file_type' };
  const raw = String(content ?? '');
  if (!raw.trim()) return { status: 400, error: 'empty_content' };
  if (Buffer.byteLength(raw, 'utf8') > MAX_DOC_BYTES) return { status: 400, error: 'file_too_large' };

  const contentSha256 = createHash('sha256').update(raw, 'utf8').digest('hex');
  const existing = store.findDocByHash(userId, kbId, contentSha256);
  if (existing) {
    return { status: 200, deduplicated: true, docId: existing.id, chunkCount: existing.chunkCount };
  }

  const chunks = splitChunks(raw, 400, 60);
  const docId = `doc_${randomUUID().slice(0, 8)}`;

  await store.transaction(async (tx) => {
    tx.insertDocument({
      id: docId,
      userId,
      kbId,
      name,
      content: raw,
      contentSha256,
      chunkCount: chunks.length,
      createdAt: new Date().toISOString(),
    });
    for (const chunk of chunks) {
      const record = {
        id: `${docId}#${chunk.index}`,
        userId,
        kbId,
        docId,
        docName: name,
        ...chunk,
      };
      if (onInsertChunk) await onInsertChunk(record);
      tx.insertChunk(record);
    }
  });

  return { status: 201, deduplicated: false, docId, chunkCount: chunks.length };
}
