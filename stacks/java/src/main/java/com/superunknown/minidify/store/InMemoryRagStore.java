package com.superunknown.minidify.store;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Layer 4 — Tenant-isolated in-memory repository mirroring PostgreSQL schema (db/001_init.sql)
 * with atomic transaction rollback support for fast, zero-cost black-box testing and local runs.
 */
public class InMemoryRagStore {
    public record KbRecord(String id, String userId, String name, Instant createdAt) {}
    public record DocumentRecord(String id, String userId, String kbId, String name, String content, String contentSha256, Instant createdAt) {}
    public record ChunkRecord(long id, String userId, String kbId, String docId, String docName, int chunkIndex, String content, int charStart, int charEnd) {}

    private final Map<String, KbRecord> kbs = new LinkedHashMap<>();
    private final Map<String, DocumentRecord> docs = new LinkedHashMap<>();
    private final List<ChunkRecord> chunks = new ArrayList<>();
    private final AtomicInteger seq = new AtomicInteger(0);

    public synchronized KbRecord createKb(String id, String userId, String name) {
        String resolvedId = (id == null || id.isBlank()) ? "kb_" + seq.incrementAndGet() : id;
        KbRecord rec = new KbRecord(resolvedId, userId, name, Instant.now());
        kbs.put(resolvedId, rec);
        return rec;
    }

    public synchronized KbRecord getKb(String userId, String kbId) {
        KbRecord kb = kbs.get(kbId);
        return (kb != null && kb.userId().equals(userId)) ? kb : null;
    }

    public synchronized List<KbRecord> listKbs(String userId) {
        return kbs.values().stream().filter(kb -> kb.userId().equals(userId)).toList();
    }

    public synchronized DocumentRecord findDocByHash(String userId, String kbId, String sha256) {
        for (DocumentRecord doc : docs.values()) {
            if (doc.userId().equals(userId) && doc.kbId().equals(kbId) && doc.contentSha256().equals(sha256)) {
                return doc;
            }
        }
        return null;
    }

    public synchronized DocumentRecord getDoc(String userId, String kbId, String docId) {
        DocumentRecord doc = docs.get(docId);
        return (doc != null && doc.userId().equals(userId) && doc.kbId().equals(kbId)) ? doc : null;
    }

    public synchronized List<DocumentRecord> listDocs(String userId, String kbId) {
        return docs.values().stream()
            .filter(d -> d.userId().equals(userId) && d.kbId().equals(kbId))
            .toList();
    }

    public synchronized List<ChunkRecord> listChunks(String userId, String kbId) {
        return chunks.stream()
            .filter(c -> c.userId().equals(userId) && c.kbId().equals(kbId))
            .toList();
    }

    public synchronized DocumentRecord insertDocument(String id, String userId, String kbId, String name, String content, String contentSha256) {
        String resolvedId = (id == null || id.isBlank()) ? "doc_" + seq.incrementAndGet() : id;
        DocumentRecord rec = new DocumentRecord(resolvedId, userId, kbId, name, content, contentSha256, Instant.now());
        docs.put(resolvedId, rec);
        return rec;
    }

    public synchronized ChunkRecord insertChunk(String userId, String kbId, String docId, String docName, int chunkIndex, String content, int charStart, int charEnd) {
        ChunkRecord rec = new ChunkRecord(seq.incrementAndGet(), userId, kbId, docId, docName, chunkIndex, content, charStart, charEnd);
        chunks.add(rec);
        return rec;
    }

    /** Executes work atomically; restores documents and chunks snapshot if any exception is thrown. */
    public synchronized void inTransaction(Runnable action) {
        Map<String, DocumentRecord> docSnapshot = new LinkedHashMap<>(docs);
        List<ChunkRecord> chunkSnapshot = new ArrayList<>(chunks);
        try {
            action.run();
        } catch (RuntimeException ex) {
            docs.clear();
            docs.putAll(docSnapshot);
            chunks.clear();
            chunks.addAll(chunkSnapshot);
            throw ex;
        }
    }
}
