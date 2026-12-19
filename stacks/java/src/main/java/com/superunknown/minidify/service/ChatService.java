package com.superunknown.minidify.service;

import com.superunknown.minidify.store.InMemoryRagStore;
import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * Layer 2 — Tenant-isolated hybrid retrieval + honest abstention + SSE streaming service.
 * TODO (hybrid-search-sse-api --stack=java --step=2 & --step=3): implement retrieveForTenant and streamChatSse.
 */
public class ChatService {
    public static final double MIN_RRF_SCORE = 0.015;

    public record Citation(int num, String docId, String doc, int charStart, int charEnd, String excerpt, double score) {}
    public record RetrieveResult(int status, boolean abstained, List<Citation> citations, String error) {}
    public record StreamResult(boolean aborted) {}

    public RetrieveResult retrieveForTenant(String userId, String kbId, String query, InMemoryRagStore store) {
        throw new UnsupportedOperationException("TODO: implement ChatService.retrieveForTenant (hybrid-search-sse-api --stack=java --step=2)");
    }

    public StreamResult streamChatSse(
        List<Citation> citations,
        List<String> tokens,
        BooleanSupplier isAborted,
        Consumer<String> write
    ) {
        throw new UnsupportedOperationException("TODO: implement ChatService.streamChatSse (hybrid-search-sse-api --stack=java --step=3)");
    }
}
