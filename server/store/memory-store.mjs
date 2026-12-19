/** Deterministic multi-tenant transactional in-memory store for offline verification & local dev. */
export function createMemoryStore() {
  let state = {
    knowledgeBases: new Map(),
    documents: new Map(),
    dedupIndex: new Map(),
    chunks: [],
  };

  function cloneState(s) {
    return {
      knowledgeBases: new Map(s.knowledgeBases),
      documents: new Map(s.documents),
      dedupIndex: new Map(s.dedupIndex),
      chunks: s.chunks.map((c) => ({ ...c })),
    };
  }

  return {
    createKb({ id, userId, name }) {
      const kbId = id || `kb_${state.knowledgeBases.size + 1}`;
      const record = { id: kbId, userId, name, createdAt: new Date().toISOString() };
      state.knowledgeBases.set(kbId, record);
      return record;
    },
    listKbs(userId) {
      return [...state.knowledgeBases.values()]
        .filter((kb) => kb.userId === userId)
        .map((kb) => ({
          ...kb,
          docCount: [...state.documents.values()].filter((d) => d.userId === userId && d.kbId === kb.id).length,
        }));
    },
    getKb(kbId) {
      return state.knowledgeBases.get(kbId) ?? null;
    },
    findDocByHash(userId, kbId, sha256) {
      const id = state.dedupIndex.get(`${userId}:${kbId}:${sha256}`);
      return id ? state.documents.get(id) ?? null : null;
    },
    getDoc(userId, kbId, docId) {
      const doc = state.documents.get(docId);
      if (!doc || doc.userId !== userId || doc.kbId !== kbId) return null;
      return doc;
    },
    listDocs(userId, kbId) {
      return [...state.documents.values()].filter((d) => d.userId === userId && d.kbId === kbId);
    },
    listChunks(userId, kbId) {
      return state.chunks.filter((c) => c.userId === userId && c.kbId === kbId);
    },
    async transaction(fn) {
      const snapshot = cloneState(state);
      const tx = {
        insertDocument(doc) {
          state.documents.set(doc.id, doc);
          state.dedupIndex.set(`${doc.userId}:${doc.kbId}:${doc.contentSha256}`, doc.id);
        },
        insertChunk(chunk) {
          state.chunks.push(chunk);
        },
      };
      try {
        return await fn(tx);
      } catch (err) {
        state = snapshot;
        throw err;
      }
    },
  };
}
