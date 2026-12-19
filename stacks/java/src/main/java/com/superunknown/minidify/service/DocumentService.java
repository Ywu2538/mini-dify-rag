package com.superunknown.minidify.service;

import com.superunknown.minidify.rag.Chunker;
import com.superunknown.minidify.store.InMemoryRagStore;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

/**
 * Layer 2 — Document ingestion service: tenant validation, .md/.txt whitelist, <=10MB check,
 * (userId, kbId, contentSha256) idempotent deduplication, and atomic single-transaction persistence.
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
        if (store.getKb(userId, kbId) == null) {
            return new IngestResult(404, false, null, 0, "知识库不存在或无权访问");
        }
        String safeName = name == null ? "" : name.trim();
        String lowerName = safeName.toLowerCase(Locale.ROOT);
        if (!lowerName.endsWith(".md") && !lowerName.endsWith(".txt")) {
            return new IngestResult(400, false, null, 0, "仅支持 .md 与 .txt 文档格式");
        }
        String body = content == null ? "" : content;
        byte[] utf8 = body.getBytes(StandardCharsets.UTF_8);
        if (utf8.length > MAX_DOC_BYTES) {
            return new IngestResult(400, false, null, 0, "文档大小超过 10MB 上限");
        }

        String sha256 = sha256Hex(utf8);
        InMemoryRagStore.DocumentRecord existing = store.findDocByHash(userId, kbId, sha256);
        if (existing != null) {
            return new IngestResult(200, true, existing.id(), 0, null);
        }

        List<Chunker.TextChunk> chunks = Chunker.splitChunks(body, 400, 60);
        AtomicReference<String> createdDocId = new AtomicReference<>();
        store.inTransaction(() -> {
            InMemoryRagStore.DocumentRecord doc = store.insertDocument(null, userId, kbId, safeName, body, sha256);
            createdDocId.set(doc.id());
            for (Chunker.TextChunk chunk : chunks) {
                if (onInsertChunk != null) {
                    onInsertChunk.accept(chunk);
                }
                store.insertChunk(userId, kbId, doc.id(), doc.name(), chunk.index(), chunk.content(), chunk.charStart(), chunk.charEnd());
            }
        });
        return new IngestResult(201, false, createdDocId.get(), chunks.size(), null);
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
