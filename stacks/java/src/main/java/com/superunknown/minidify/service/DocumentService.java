package com.superunknown.minidify.service;

import com.superunknown.minidify.rag.Chunker;
import com.superunknown.minidify.store.InMemoryRagStore;
import java.util.function.Consumer;

/**
 * Layer 2 — Document ingestion service: tenant validation, format/size whitelist, SHA-256 deduplication,
 * and atomic single-transaction chunk persistence.
 * TODO (rag-ingest-api --stack=java --step=2 & --step=3): implement ingestDocument.
 */
public class DocumentService {
    public static final int MAX_DOC_BYTES = 10 * 1024 * 1024;

    public record IngestResult(int status, boolean deduplicated, String docId, int chunkCount, String error) {}

    public IngestResult ingestDocument(String userId, String kbId, String name, String content, InMemoryRagStore store) {
        return ingestDocument(userId, kbId, name, content, store, null);
    }

    public IngestResult ingestDocument(
        String userId,
        String kbId,
        String name,
        String content,
        InMemoryRagStore store,
        Consumer<Chunker.TextChunk> onInsertChunk
    ) {
        throw new UnsupportedOperationException("TODO: implement DocumentService.ingestDocument (rag-ingest-api --stack=java --step=2/3)");
    }
}
